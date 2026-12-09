"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {fixture,json,save}=require("../lib/engine-fixture.cjs");
const {prepareIntents}=require("../../src/engine/core/state.cjs");
const {verified,recoverPublish}=require("../../src/engine/build/build.cjs");
test("publish recovery requires the exact resources/app depth and real staging ancestors",()=>{
  const {lay}=fixture();
  const staging=path.join(lay.vaultRoot,".staging"),session=path.join(staging,"session");
  const images=path.join(lay.vaultRoot,"images"),imageId="purged-"+"a".repeat(24);
  const sub={type:"publish-image",committed:false,imageId,expectedFinalSha256:"b".repeat(64),
    targetPath:path.join(images,imageId),tombstonePath:path.join(images,".tombstone-fixture-"+imageId)};
  const recover=stagePath=>recoverPublish(lay,{substep:{...sub,stagePath}});
  for (const stagePath of [path.join(session,"app"),path.join(session,"other","app"),
    path.join(session,"extra","resources","app"),path.join(session,"resources","other"),
    path.join(lay.stateRoot,"outside","resources","app")]) {
    assert.throws(()=>recover(stagePath),{code:"JOURNAL_INVALID"});
  }
  fs.mkdirSync(session,{recursive:true});
  fs.symlinkSync(lay.resources,path.join(session,"resources"),"junction");
  assert.throws(()=>recover(path.join(session,"resources","app")),{code:"UNSAFE_PATH"});
});
test("prune keeps a dead writer's pending session and removes an unreferenced session with the same PID",async()=>{
  const {spawnSync}=require("node:child_process"),{randomUUID}=require("node:crypto");
  const {cfg,lay,call}=fixture("fixed");
  const child=spawnSync(process.execPath,["-e",`
    const {execute}=require(process.argv[1]);
    execute("build",{cfg:JSON.parse(process.argv[2])},{
      running:()=>[],
      onStage(point){ if (point==="before-tombstone") process.exit(23); }
    }).catch(error=>{ console.error(error); process.exitCode=1; });
  `,require.resolve("../../src/engine/cli.cjs"),JSON.stringify(cfg)],{encoding:"utf8",windowsHide:true});
  assert.equal(child.status,23,child.stderr);
  const sub=json(lay.journal).substep;
  const staging=path.join(lay.vaultRoot,".staging");
  const [session,...rest]=path.relative(staging,sub.stagePath).split(path.sep);
  assert.equal(session.split("-")[0],String(child.pid));
  assert.deepEqual(rest,["resources","app"]);
  const orphan=child.pid+"-"+randomUUID();
  fs.mkdirSync(path.join(staging,orphan));
  // A newly orphaned write lock has a one-second grace period before acquisition.
  const lock=json(path.join(lay.state,"lock"));
  assert.equal(lock.pid,child.pid);
  await require("node:timers/promises").setTimeout(Math.max(0,lock.startedAt+1010-Date.now()));
  assert.deepEqual((await call("prune")).data.removed,[orphan]);
  assert.equal(fs.existsSync(path.join(staging,orphan)),false);
  assert.ok(verified(sub.stagePath,sub.expectedFinalSha256,sub.imageId));
  assert.equal((await call("repair")).ok,true);
  assert.ok(verified(sub.targetPath,sub.expectedFinalSha256,sub.imageId));
});
test("corrupt intents survive replacement byte-for-byte and require review after repair",async t=>{
  const {lay,call}=fixture();await call("rescue");
  const rename=fs.renameSync;
  let expected;
  t.mock.method(fs,"renameSync",function(from,to){
    if(to===lay.journal && expected) {
      const j=json(from);
      if(j.op==="corrupt-recovery") assert.deepEqual(fs.readFileSync(path.join(lay.state,j.corruptRef)),expected);
    }
    return rename.call(this,from,to);
  });
  for(const key of ["journal","desired","journal","desired"]){
    expected=Buffer.from([0xff,0,0x7b]);fs.writeFileSync(lay[key],expected);
    const r=await call("repair");
    assert.equal(r.ok,false);assert.equal(r.code,"NEEDS_USER_REVIEW");assert.equal(json(lay.desired).mode,"official");
    assert.equal(fs.readdirSync(lay.state).filter(n=>n.startsWith(key+".json.corrupt-")).length,1);
  }
});
test("transient intent read errors preserve originals and abort before replacement",t=>{
  const {lay}=fixture();save(lay.journal,{schema:2,op:"adopt-official",installExe:lay.exe,vaultRoot:lay.vaultRoot});
  fs.writeFileSync(lay.desired,"bad");
  const read=fs.readFileSync;
  t.mock.method(fs,"readFileSync",function(file,...args){
    if(file===lay.journal) throw Object.assign(new Error(),{code:"EBUSY"});
    return read.call(this,file,...args);
  });
  assert.throws(()=>prepareIntents(lay),{code:"INTENT_RETRY"});
  assert.deepEqual(fs.readdirSync(lay.state).sort(),["desired.json","journal.json"]);
});
test("a corrupt desired mode retains the interrupted publish record until the old image is restored",async()=>{
  const {lay,call}=fixture("fixed");
  const first=await call("build");
  const target=path.join(lay.vaultRoot,"images",first.imageId);
  const manifestPath=path.join(target,"dsh-switch","manifest.json");
  const original=fs.readFileSync(manifestPath);
  await assert.rejects(call("build",{},{onStage:stage=>{
    if (stage==="after-tombstone") throw new Error("interrupted");
  }}),/interrupted/);
  const pending=json(lay.journal).substep;
  assert.equal(fs.existsSync(target),false);
  fs.writeFileSync(lay.desired,"damaged desired mode");
  const recovered=await call("repair");
  assert.equal(recovered.code,"NEEDS_USER_REVIEW");
  assert.equal(recovered.ok,false);
  assert.equal(recovered.finalState,"OFFICIAL");
  assert.deepEqual(fs.readFileSync(manifestPath),original);
  assert.equal(fs.existsSync(pending.tombstonePath),false);
  const archived=fs.readdirSync(lay.state).filter(name=>name.startsWith("desired.json.corrupt-"));
  assert.equal(archived.length,1);
  assert.equal(fs.readFileSync(path.join(lay.state,archived[0]),"utf8"),"damaged desired mode");
  assert.equal((await call("repair")).ok,true);
});
test("repair preserves both staged and tombstoned images when the tombstone belongs to a different image",async()=>{
  const {lay,call}=fixture("fixed");
  await call("build");
  await assert.rejects(call("build",{},{onStage:stage=>{
    if (stage==="after-tombstone") throw new Error("interrupted");
  }}),/interrupted/);
  const before=fs.readFileSync(lay.journal);
  const pending=json(lay.journal).substep;
  const old=path.join(pending.tombstonePath,"dsh-switch","manifest.json");
  save(old,{...json(old),imageId:"purged-"+"a".repeat(24)});
  const raw=fs.readFileSync(old);
  await assert.rejects(call("repair"),{code:"PUBLISH_RECOVERY_AMBIGUOUS"});
  assert.deepEqual(fs.readFileSync(lay.journal),before);
  assert.deepEqual(fs.readFileSync(old),raw);
  assert.ok(verified(pending.stagePath,pending.expectedFinalSha256,pending.imageId));
  assert.equal(fs.existsSync(pending.targetPath),false);
});
test("a corrupt desired mode cannot replace a pending journal for a different installation",()=>{
  const {lay}=fixture();
  save(lay.journal,{schema:2,op:"adopt-official",vaultRoot:lay.vaultRoot,installExe:lay.exe+".other"});
  fs.writeFileSync(lay.desired,"bad");
  const original=fs.readFileSync(lay.journal);
  assert.throws(()=>prepareIntents(lay),{code:"JOURNAL_INVALID"});
  assert.deepEqual(fs.readFileSync(lay.journal),original);
  assert.equal(fs.readFileSync(lay.desired,"utf8"),"bad");
});
test("reusing an active image commits the requested mode when desired state differs",async()=>{
  const {lay,call}=fixture("plus");
  const initial=await call("use",{mode:"patched"});
  save(lay.desired,{mode:"official"});
  const activated=await call("use",{mode:"patched"});
  assert.equal(activated.imageId,initial.imageId);
  assert.equal(json(lay.desired).mode,"purged");
  assert.equal(fs.existsSync(lay.journal),false);
});
for(const point of ["before-tombstone","after-tombstone","after-publish"]) test("nested journal survives interruption "+point,async()=>{
  const {lay,call}=fixture("fixed");
  fs.mkdirSync(lay.gate);fs.writeFileSync(path.join(lay.gate,"original"),"preserve");
  const first=await call("adopt",{mode:"patched"});
  await call("rescue");
  const q=path.join(lay.vaultRoot,"quarantine"), original=path.join(q,fs.readdirSync(q)[0],"original");
  await assert.rejects(call("adopt",{mode:"patched",forceBuild:true},{onStage:stage=>{if(stage===point) throw new Error("simulated interruption");}}),/simulated interruption/);
  const j=json(lay.journal);assert.equal(j.op,"adopt-patched");assert.equal(j.substep.imageId,first.imageId);
  const referenced=[j.substep.targetPath,j.substep.stagePath,j.substep.tombstonePath].map(p=>[p,fs.existsSync(p)]);
  await call("prune");
  for(const [p,exists] of referenced) assert.equal(fs.existsSync(p),exists);
  for(let i=0;i<2;i++) assert.equal((await call("repair")).ok,true);
  await call("prune");
  assert.ok(verified(path.join(lay.vaultRoot,"images",first.imageId)));
  assert.equal(fs.readFileSync(original,"utf8"),"preserve");
});
test("keep refuses all ambiguous layouts, interrupted switches and builds with zero launches",async()=>{
  for(const scenario of ["foreign","no-asar","stale","off-only","duplicate","conflict","switching","building"]){
    const {lay,call}=fixture("fixed");await call("rescue");let spawns=0;
    if(["foreign","stale","conflict"].includes(scenario)) fs.mkdirSync(lay.gate);
    if(scenario==="conflict" || scenario==="stale") save(lay.gateManifest,{schema:{major:9}});
    if(scenario==="off-only" || scenario==="stale") fs.renameSync(lay.asar,lay.asarOff);
    if(scenario==="duplicate") fs.copyFileSync(lay.asar,lay.asarOff);
    if(scenario==="no-asar") fs.unlinkSync(lay.asar);
    if(["switching","building"].includes(scenario)) save(lay.journal,{schema:2,op:scenario==="switching"?"switch-official":"publish-image",installExe:lay.exe,vaultRoot:lay.vaultRoot});
    await assert.rejects(call("start",{mode:"keep"},{spawnHost:()=>spawns++}),e=>["KEEP_NOT_READY","ARCHIVE_MISSING"].includes(e.code));
    assert.equal(spawns,0,scenario);
  }
});
test("both corrupt intent backups survive the same recovery",()=>{
  const {lay}=fixture();
  fs.mkdirSync(lay.state,{recursive:true});
  for (const name of ["journal","desired"]) fs.writeFileSync(lay[name],name+"!");
  prepareIntents(lay);
  for (const name of ["journal","desired"]) {
    const file=fs.readdirSync(lay.state).find(file=>file.startsWith(name+".json.corrupt-"));
    assert.equal(fs.readFileSync(path.join(lay.state,file),"utf8"),name+"!");
  }
});
test("repair rejects a changed candidate and validates committed journal paths",async()=>{
  const {lay,call}=fixture("fixed");
  await call("use",{mode:"patched"});
  const manifest=json(lay.gateManifest);
  const {newJournal}=require("../../src/engine/core/state.cjs");
  newJournal(lay,"adopt-patched",{candidate:{sha256:"0".repeat(64)}});
  const before=fs.readFileSync(lay.journal);
  await assert.rejects(call("repair"),{code:"HOST_CHANGED"});
  assert.deepEqual(fs.readFileSync(lay.journal),before);
  newJournal(lay,"adopt-patched",{substep:{committed:true,imageId:manifest.imageId,expectedFinalSha256:manifest.final_sha256}});
  await assert.rejects(call("repair"),{code:"JOURNAL_INVALID"});
});
test("transient retries are bounded and cleanup preserves the primary write failure",t=>{
  const {retryTransient,writeAtomic}=require("../../src/engine/core/atomic-fs.cjs");
  for (const code of ["EPERM","EBUSY","ENOENT","EEXIST","EXDEV"]) {
    let tries=0;
    const run=()=>retryTransient(()=>{ if (++tries===1) throw Object.assign(new Error(),{code}); },{delays:[0]});
    if (["EPERM","EBUSY"].includes(code)) { run(); assert.equal(tries,2); }
    else { assert.throws(run,{code}); assert.equal(tries,1); }
  }
  const {lay}=fixture();
  t.mock.method(fs,"renameSync",()=>{throw Object.assign(new Error(),{code:"ENOSPC"});});
  t.mock.method(fs,"rmSync",()=>{throw Object.assign(new Error(),{code:"EIO"});});
  assert.throws(()=>writeAtomic(lay.desired,"x"),{code:"ENOSPC"});
});
test("rescue quarantines corrupt boot intents without trusting a receipt filename",async()=>{
  for (const bytes of ["{",JSON.stringify({boot_id:"../../desired",installExe:"other"})]) {
    const {lay,call}=fixture("fixed");
    await call("use",{mode:"patched"});
    fs.writeFileSync(lay["boot-intent"],bytes);
    await assert.rejects(call("rescue",{},{running:()=>null}),{code:"DSH_NOT_STOPPED"});
    assert.equal(fs.readFileSync(lay["boot-intent"],"utf8"),bytes);
    assert.equal((await call("rescue")).finalState,"OFFICIAL");
    const dir=path.join(lay.vaultRoot,"quarantine");
    const kept=fs.readdirSync(dir).find(name=>name.startsWith("boot-intent-corrupt-"));
    assert.equal(fs.readFileSync(path.join(dir,kept),"utf8"),bytes);
    assert.equal(fs.existsSync(lay["boot-intent"]),false);
  }
});
