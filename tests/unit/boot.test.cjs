"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {randomUUID}=require("node:crypto");
const {fixture,json}=require("../lib/engine-fixture.cjs");
const {runGuard}=require("../../src/engine/core/guard.cjs");
const {beginBoot,waitBoot,writeReceipt,receiptFile}=require("../../src/engine/core/receipt.cjs");
const {appendLog}=require("../../src/engine/core/atomic-fs.cjs");
const {newJournal}=require("../../src/engine/core/state.cjs");
test("start rolls a refused image back through the Official commit contract before relaunch",async()=>{
  const {lay,call}=fixture("fixed");
  let pids=[], launches=0;
  const result=await call("start",{mode:"patched"},{
    running:()=>pids,
    spawnHost:(current,env)=>{
      launches++;
      assert.equal(current.exe,lay.exe);
      if(launches===2) {
        assert.ok(fs.existsSync(lay.asar));
        assert.equal(fs.existsSync(lay.gate),false);
        assert.equal(json(lay.desired).mode,"official");
        assert.equal(fs.existsSync(lay.journal),false);
        assert.deepEqual(env,{});
        return {pid:382};
      }
      pids=[381];
      const intent=json(lay["boot-intent"]);
      assert.equal(env.DSH_SWITCH_BOOT_ID,intent.boot_id);
      writeReceipt(lay.state,{boot_id:intent.boot_id,image_id:intent.image_id,pid:381,status:"REFUSE",code:"IMAGE_DIRTY"});
      return {pid:381,kill:()=>{
        assert.equal(json(lay.journal).op,"rollback-to-official");
        assert.equal(fs.existsSync(lay["boot-intent"]),false);
        assert.ok(fs.existsSync(lay.gate));pids=[];
      }};
    }
  });
  assert.equal(launches,2);
  assert.equal(result.rolledBack,true);assert.equal(result.finalState,"OFFICIAL");
  assert.equal(result.launched,true);assert.equal(result.ok,false);assert.equal(result.code,"IMAGE_DIRTY");
});
test("a dead launch owner leaves a recoverable boot intent and recovery does not start another patched process",async()=>{
  const {lay,call}=fixture("community");
  await call("adopt",{mode:"patched"});
  const m=json(lay.gateManifest), stale=beginBoot(lay,m.imageId,m.source);
  await assert.rejects(call("start",{mode:"keep"},{running:()=>[51]}),{code:"BOOT_IN_PROGRESS"});
  assert.equal(json(lay["boot-intent"]).boot_id,stale.boot_id);
  let spawns=0;
  const result=await call("start",{mode:"keep"},{spawnHost:()=>spawns++});
  assert.equal(result.code,"BOOT_INTERRUPTED");assert.equal(result.finalState,"OFFICIAL");assert.equal(spawns,0);
  assert.equal(fs.existsSync(lay["boot-intent"]),false);assert.equal(fs.existsSync(lay.journal),false);
});
function clock() {
  let time=0;
  return {now:()=>time,pause:async ms=>{time+=ms;}};
}
test("spawn errors restore Official mode and report whether its relaunch succeeded",async()=>{
  for (const officialStarts of [true,false]) {
    const {lay,call}=fixture("fixed");
    const requests=[];
    const result=await call("start",{mode:"patched"},{spawnHost:(_lay,env)=>{
      if (env.DSH_SWITCH_BOOT_ID) {
        requests.push("patched");
        throw new Error("synthetic spawn error");
      }
      requests.push("official");
      assert.equal(json(lay.desired).mode,"official");
      assert.equal(fs.existsSync(lay["boot-intent"]),false);
      assert.equal(fs.existsSync(lay.journal),false);
      if (!officialStarts) throw new Error("synthetic Official launch error");
      return {pid:165};
    }});
    assert.deepEqual(requests,["patched","official"]);
    assert.equal(result.rolledBack,true);
    assert.equal(result.finalState,"OFFICIAL");
    assert.equal(result.launched,officialStarts);
    assert.equal(result.ok,false);
    assert.equal(result.code,officialStarts ? "BOOT_SPAWN_FAILED" : "OFFICIAL_LAUNCH_FAILED");
  }
});
test("an empty process list cannot authorize rollback when the child is alive or its exit is unknown",async()=>{
  for (const living of [true,null]) {
    const {lay}=fixture();
    const intent=beginBoot(lay,"fixture-image",{});
    let moves=0;
    writeReceipt(lay.state,{boot_id:intent.boot_id,image_id:intent.image_id,pid:17,status:"REFUSE",code:"TAMPERED"});
    await assert.rejects(waitBoot({lay,pid:17,intent,running:()=>[],ownedAlive:()=>living,...clock(),
      recordRollback:()=>newJournal(lay,"rollback-to-official"),rollback:()=>moves++}),{code:"ROLLBACK_PROCESS_BUSY"});
    assert.equal(moves,0);
    assert.equal(json(lay.journal).op,"rollback-to-official");
  }
});
test("a damaged manifest emits a refusal bound to the launcher's intent for that installation",async()=>{
  const {lay,call}=fixture("community");
  await call("use",{mode:"patched"});
  const m=json(lay.gateManifest), intent=beginBoot(lay,m.imageId,m.source);
  fs.writeFileSync(lay.gateManifest,"{");
  runGuard(lay.gate,lay.exe,{DSH_SWITCH_STATE_ROOT:lay.stateRoot,DSH_SWITCH_BOOT_ID:intent.boot_id});
  const refusal=json(receiptFile(lay.state,intent.boot_id));
  assert.equal(refusal.status,"REFUSE");
  assert.equal(refusal.code,"IMAGE_DIRTY");
  assert.equal(refusal.image_id,intent.image_id);
  assert.equal(refusal.boot_id,intent.boot_id);
  assert.equal(refusal.pid,process.pid);
});
test("guard receipts survive log rotation; removable runtime additions never enter baseline",async()=>{
  const {lay,call}=fixture("fixed");await call("adopt",{mode:"patched"});
  const m=json(lay.gateManifest), intent=beginBoot(lay,m.imageId,m.source);
  const env={DSH_SWITCH_STATE_ROOT:lay.stateRoot,DSH_SWITCH_BOOT_ID:intent.boot_id};
  const extra=path.join(lay.gate,"ui/title.dshpurge.bak"), raw=fs.readFileSync(lay.gateManifest);
  fs.writeFileSync(extra,"copy");assert.equal(runGuard(lay.gate,lay.exe,env).runtime_delta_count,1);
  fs.unlinkSync(extra);assert.equal(runGuard(lay.gate,lay.exe,env).runtime_delta_count,0);
  assert.deepEqual(fs.readFileSync(lay.gateManifest),raw);
  for(let i=0;i<270;i++) appendLog(path.join(lay.state,"logs","guard.log"),"x".repeat(4095));
  assert.ok(fs.existsSync(path.join(lay.state,"logs","guard.log.2")));
  const result=await waitBoot({lay,intent,pid:process.pid,running:()=>[process.pid],...clock()});
  assert.equal(result.code,"LAUNCHED_VERIFIED");assert.equal(fs.existsSync(lay["boot-intent"]),false);
  const direct=runGuard(lay.gate,lay.exe,{DSH_SWITCH_STATE_ROOT:lay.stateRoot});
  assert.equal(direct.status,"PASS");assert.equal(json(receiptFile(lay.state,null,process.pid)).boot_id,null);
});
test("guard classifies host change, schema corruption and unexpected content separately",async()=>{
  for(const code of ["HOST_CHANGED","IMAGE_DIRTY","TAMPERED"]){
    const {lay,call}=fixture("plus");await call("adopt",{mode:"patched"});
    if(code==="HOST_CHANGED") fs.appendFileSync(lay.exe,"changed");
    if(code==="IMAGE_DIRTY") fs.writeFileSync(lay.gateManifest,"{");
    if(code==="TAMPERED") fs.writeFileSync(path.join(lay.gate,"unexpected"),"x");
    const r=runGuard(lay.gate,lay.exe,{DSH_SWITCH_STATE_ROOT:lay.stateRoot});
    assert.equal(r.status,"REFUSE");assert.equal(r.code,code);
    assert.equal(json(receiptFile(lay.state,null,process.pid)).code,code);
  }
});
test("receipts bind launch ID, image and PID; timeout never rolls back while a process lives",async()=>{
  const {lay}=fixture();
  const intent=beginBoot(lay,"image",{asar_sha256:"fixture"});
  assert.throws(()=>beginBoot(lay,"other",{}),{code:"BOOT_IN_PROGRESS"});
  const other=randomUUID();
  for(const [id,image,pid] of [[other,"image",17],[intent.boot_id,"different",17],[intent.boot_id,"image",18]]){
    writeReceipt(lay.state,{boot_id:id,image_id:image,pid,status:"PASS"});
    const r=await waitBoot({lay,intent,pid:17,running:()=>[17],...clock()});
    assert.deepEqual(r,{ok:false,launched:true,code:"UNVERIFIED_RUNNING"});
  }
  assert.ok(fs.existsSync(receiptFile(lay.state,other)));
});
test("a PASS followed by a single-instance exit preserves layout without rollback",async()=>{
  const {lay}=fixture(), intent=beginBoot(lay,"image",{});let calls=0;
  writeReceipt(lay.state,{boot_id:intent.boot_id,image_id:"image",pid:17,status:"PASS"});
  const result=await waitBoot({lay,intent,pid:17,running:()=>++calls===1?[17,18]:[18],...clock()});
  assert.equal(result.code,"ALREADY_RUNNING_UNVERIFIED");assert.equal(fs.existsSync(lay.journal),false);
});
test("refusal persists rollback intent before cleanup and cannot move files until all PIDs exit",async()=>{
  for(const disposition of ["exit","busy","unknown"]){
    const {lay}=fixture(), intent=beginBoot(lay,"image",{});let killed=false,moves=0;
    writeReceipt(lay.state,{boot_id:intent.boot_id,image_id:"image",pid:17,status:"REFUSE",code:"HOST_CHANGED"});
    const opts={lay,intent,pid:17,...clock(),running:()=>killed?(disposition==="exit"?[]:disposition==="busy"?[19]:null):[17],
      recordRollback:()=>{assert.ok(fs.existsSync(lay["boot-intent"]));newJournal(lay,"rollback-to-official");},
      terminate:()=>{assert.equal(json(lay.journal).op,"rollback-to-official");assert.equal(fs.existsSync(lay["boot-intent"]),false);killed=true;},
      rollback:()=>{assert.deepEqual(opts.running(),[]);moves++;}};
    if(disposition==="exit") {
      const r=await waitBoot(opts);assert.equal(r.rolledBack,true);assert.equal(r.ok,false);assert.equal(moves,1);
    } else {
      await assert.rejects(waitBoot(opts),{code:"ROLLBACK_PROCESS_BUSY"});assert.equal(moves,0);assert.ok(fs.existsSync(lay.journal));
    }
  }
});

test("an initial empty snapshot cannot verify a PASS using a later PID",async()=>{
  const {lay}=fixture(),intent=beginBoot(lay,"image",{});
  writeReceipt(lay.state,{...intent,pid:17,status:"PASS"});
  let calls=0;
  const timer=clock();
  const result=await waitBoot({lay,intent,pid:17,ownedAlive:()=>true,running:()=>++calls===1?[]:[17],
    ...timer,timeout:450});
  assert.equal(result.code,"UNVERIFIED_RUNNING");
  const next=beginBoot(lay,"image",{});
  writeReceipt(lay.state,{...next,pid:17,status:"PASS"});
  calls=0;
  await assert.rejects(waitBoot({lay,intent:next,pid:17,running:()=>++calls===1?[]:[17],...clock(),
    recordRollback:()=>{},terminate:()=>{},rollback:()=>assert.fail()}),{code:"ROLLBACK_PROCESS_BUSY"});
});
test("unknown owned liveness cannot establish a PASS exit or authorize rollback",async()=>{
  const {lay}=fixture(),intent=beginBoot(lay,"image",{});
  writeReceipt(lay.state,{...intent,pid:17,status:"PASS"});
  let calls=0;
  const result=await waitBoot({lay,intent,pid:17,running:()=>++calls===1?[17]:[],ownedAlive:()=>null,...clock()});
  assert.equal(result.code,"UNVERIFIED_RUNNING");
});
test("verification rechecks both the intent and receipt after the stabilization delay",async()=>{
  for (const subject of ["intent","receipt"]) {
    const {lay}=fixture(),intent=beginBoot(lay,"image",{});
    writeReceipt(lay.state,{...intent,pid:17,status:"PASS"});
    const timer=clock();
    const result=await waitBoot({lay,intent,pid:17,running:()=>[17],...timer,timeout:800,
      pause:async ms=>{
        await timer.pause(ms);
        if (subject==="intent") fs.writeFileSync(lay["boot-intent"],JSON.stringify({...intent,boot_id:randomUUID()}));
        else writeReceipt(lay.state,{...intent,pid:18,status:"PASS"});
      }});
    assert.equal(result.code,"UNVERIFIED_RUNNING");
  }
});
test("only boot intent cleanup failure invalidates a verified launch",async t=>{
  for (const subject of ["intent","receipt"]) {
    const {lay}=fixture(),intent=beginBoot(lay,"image",{});
    writeReceipt(lay.state,{...intent,pid:17,status:"PASS"});
    const blocked=subject==="intent"?lay["boot-intent"]:receiptFile(lay.state,intent.boot_id);
    const remove=fs.rmSync;
    const mock=t.mock.method(fs,"rmSync",(file,opts)=>{
      if (file===blocked) throw Object.assign(new Error(),{code:"EBUSY"});
      return remove(file,opts);
    });
    try {
      const result=waitBoot({lay,intent,pid:17,running:()=>[17],...clock()});
      if (subject==="intent") await assert.rejects(result,{code:"EBUSY"});
      else assert.equal((await result).code,"LAUNCHED_VERIFIED");
    } finally { mock.mock.restore(); }
  }
});
