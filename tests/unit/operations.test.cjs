"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {fork,spawnSync}=require("node:child_process"),{once}=require("node:events");
const {fixture,json,save}=require("../lib/engine-fixture.cjs");
const {acquire,assertAuthority}=require("../../src/engine/core/lock.cjs");
const {publish}=require("../../src/engine/build/build.cjs");
const {newJournal}=require("../../src/engine/core/state.cjs");
const {layout,localStateRoot}=require("../../src/engine/core/layout.cjs");
const {isDshRunning}=require("../../src/engine/core/process.cjs");
const {appendLog,snapshot}=require("../../src/engine/core/atomic-fs.cjs");
const {exportDiagnostics}=require("../../src/engine/diag-export.cjs");
const {decodeEvents}=require("../../src/engine/core/events.cjs");
test("simultaneous stale-lock reclaimers elect one successor and cannot delete its lock",async t=>{
  const {lay}=fixture();const lock=path.join(lay.state,"lock");
  save(lock,{pid:2147483600,startedAt:0,ownerId:"stale",action:"test"});
  const children=[0,1].map(()=>fork(path.join(__dirname,"../lib/lock-worker.cjs"),{silent:true,windowsHide:true,execArgv:[]}));
  t.after(()=>children.forEach(p=>{if(p.exitCode===null && p.connected)p.kill();}));
  const replies=children.map(c=>once(c,"message"));
  children.forEach(c=>c.send(lay.state));
  const rows=(await Promise.all(replies)).map(([r])=>r);
  const i=rows.findIndex(r=>r.ownerId);assert.ok(i>=0);assert.equal(rows[1-i].code,"LOCK_BUSY");
  assert.equal(json(lock).ownerId,rows[i].ownerId);
  assert.throws(()=>acquire(lay.state,"late"),{code:"LOCK_BUSY"});
  const finished=once(children[i],"exit");children[i].send("release");await finished;
  assert.equal(fs.existsSync(lock),false);
});
test("a reclaimer crash remains recoverable and an unverified reclaimer retains its guard",()=>{
  const {lay}=fixture();
  const lock=path.join(lay.state,"lock");
  const guard=lock+".reclaim";
  save(lock,{pid:31,startedAt:0,ownerId:"old-owner"});
  save(guard,{pid:32,startedAt:0,ownerId:"interrupted-reclaimer"});
  const old=fs.readFileSync(lock),reclaimer=fs.readFileSync(guard);
  assert.throws(()=>acquire(lay.state,"repair",pid=>pid===32 ? null : false),{code:"LOCK_BUSY"});
  assert.deepEqual(fs.readFileSync(lock),old);
  assert.deepEqual(fs.readFileSync(guard),reclaimer);
  const successor=acquire(lay.state,"repair",pid=>![31,32].includes(pid));
  try {
    assert.equal(json(lock).ownerId,successor.ownerId);
    assert.equal(fs.existsSync(guard),false);
    assert.equal(fs.existsSync(guard+".reclaim"),false);
    assert.throws(()=>acquire(lay.state,"competing-writer"),{code:"LOCK_BUSY"});
  } finally {successor.release();}
});
test("a crashed parent revokes child publish authority before the target rename",async()=>{
  const {lay,call}=fixture("fixed");const result=await call("build");await call("rescue");
  const target=path.join(lay.vaultRoot,"images",result.imageId);
  const stage=path.join(lay.vaultRoot,".staging","test","resources","app");
  fs.cpSync(target,stage,{recursive:true});
  const m=json(path.join(stage,"dsh-switch/manifest.json"));
  const lock=acquire(lay.state,"parent");
  try {
    newJournal(lay,"publish-image");let alive=true;
    assert.throws(()=>publish({lay,assertOwner:()=>assertAuthority(lay.state,lock.ownerId,lock.pid,()=>alive),
      onStage:s=>{if(s==="after-tombstone")alive=false;}},stage,m),{code:"TX_OWNER_LOST"});
    const s=json(lay.journal).substep;assert.equal(s.committed,false);assert.ok(fs.existsSync(s.stagePath));assert.ok(fs.existsSync(s.tombstonePath));
  } finally {lock.release();}
  await call("repair");assert.ok(fs.existsSync(target));
});
test("volume identity uses stat.dev and a UNC state path chooses a hashed local fallback",()=>{
  const {cfg}=fixture();
  const lay=layout(cfg,dir=>({dev:dir===cfg.resources ? 2 : 1}));
  assert.notEqual(lay.vaultRoot,lay.stateRoot);
  assert.ok(!lay.vaultRoot.startsWith(lay.install));
  const unc=localStateRoot({LOCALAPPDATA:"\\\\fixture-server\\share",ProgramData:cfg.root,USERNAME:"fixture"});
  assert.equal(unc.code,"STATE_ROOT_UNC_FALLBACK");assert.match(unc.root,/[a-f0-9]{12}$/);
});
test("real process query quickly returns an empty array for an absent executable",()=>{
  const absent=path.join(process.cwd(),`DSH missing.${process.pid}.exe`);
  const start=performance.now();
  assert.deepEqual(isDshRunning(absent),[]);
  const elapsed=performance.now()-start;
  assert.ok(elapsed<10000,`Absent process query took ${elapsed.toFixed(0)} ms`);
});
test("real process query finds the current Node process by executable path",()=>{
  const pids=isDshRunning(process.execPath);
  assert.ok(Array.isArray(pids));
  assert.ok(pids.includes(process.pid));
});
test("PowerShell process query includes unreadable paths and mismatched installs cannot hide them",()=>{
  const {lay}=fixture();
  const run=rows=>(exe,args,opts)=>{
    assert.equal(exe,path.join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe"));
    assert.equal(opts.windowsHide,true);
    const script=Buffer.from(args.at(-1),"base64").toString("utf16le");
    assert.equal(opts.env.DSHS_QUERY_NAME,path.basename(lay.exe));
    assert.match(script,/\[System\.IO\.Path\]::GetFileNameWithoutExtension\(\$env:DSHS_QUERY_NAME\)/);
    assert.match(script,/\[System\.Diagnostics\.Process\]::GetProcessesByName\(/);
    assert.doesNotMatch(script,/Get-CimInstance|Get-WmiObject/i);
    assert.doesNotMatch(script,/Where-Object\s*\{\s*\$_\.ExecutablePath/);
    return {status:0,stdout:JSON.stringify(rows)};
  };
  const valid={ProcessId:14,ExecutablePath:lay.exe};
  const other={ProcessId:15,ExecutablePath:path.join(path.dirname(lay.exe),"other",path.basename(lay.exe))};
  assert.equal(isDshRunning(lay.exe,run([valid,{...valid,ExecutablePath:""}])),null);
  assert.deepEqual(isDshRunning(lay.exe,run([other,{...valid,ExecutablePath:lay.exe.toUpperCase()}])),[14]);
  assert.deepEqual(isDshRunning(lay.exe,run([])),[]);
  for (const ExecutablePath of [null,"   ","relative.exe"]) {
    assert.equal(isDshRunning(lay.exe,run([{...valid,ExecutablePath}])),null);
  }
  for (const ProcessId of [null,"14",0,-1,1.5,2**32]) {
    assert.equal(isDshRunning(lay.exe,run([{...other,ProcessId}])),null);
  }
  for (const result of [{status:1,stdout:"[]"}, {status:null,error:{code:"ETIMEDOUT"},stdout:"[]"},
    {status:0,stdout:"["}, {status:0,stdout:"{}"}]) {
    assert.equal(isDshRunning(lay.exe,()=>result),null);
  }
});
test("UTF-8 ring, failure snapshots and profile backups have bounded sizes and counts",()=>{
  const {lay}=fixture(),logs=path.join(lay.state,"logs"),file=path.join(logs,"switch.log");
  for(let i=0;i<550;i++) appendLog(file,"\u{1F30A}".repeat(2000));
  assert.deepEqual(fs.readdirSync(logs).sort(),["switch.log","switch.log.1","switch.log.2"]);
  for(const name of fs.readdirSync(logs)){
    const bytes=fs.readFileSync(path.join(logs,name));assert.ok(bytes.length<=512*1024);
    const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    for(const line of text.trimEnd().split("\n")) assert.ok(Buffer.byteLength(line)<=4095);
  }
  for(let i=0;i<15;i++) snapshot(logs,"guard-refused-",{msg:"x".repeat(30000)},16384,3);
  const snapshots=fs.readdirSync(logs).filter(p=>p.startsWith("guard-refused-"));assert.equal(snapshots.length,3);
  for(const name of snapshots) assert.ok(fs.statSync(path.join(logs,name)).size<=16384);
});
test("diagnostic ZIP projects allowlisted fields and rejects injected names, paths and credentials",()=>{
  const {lay}=fixture(),out=path.join(lay.stateRoot,"report.zip");
  const leak="PrivateUser-SecretToken-\\\\fixture-server\\s";
  exportDiagnostics(out,{state:"OFFICIAL",env:leak,readiness:{blockers:[{code:leak},{code:"IMAGE_DIRTY",params:{leak}}]}},
    {extension:{version:leak,drift:[{patch_id:leak,name:leak,target_files:[leak],missing_count:2}]}},new Set(["IMAGE_DIRTY"]));
  const bytes=fs.readFileSync(out);assert.equal(bytes.readUInt32LE(),0x04034b50);
  for(const needle of ["PrivateUser","SecretToken","fixture-server"]) assert.equal(bytes.includes(Buffer.from(needle)),false);
  const start=30+bytes.readUInt16LE(26);
  const data=JSON.parse(bytes.toString("utf8",start,start+bytes.readUInt32LE(18)));
  assert.deepEqual(data.errors,{IMAGE_DIRTY:1});assert.equal(data.drift[0].missing,2);
});
test("deep verification reports eight disk, profile and process dimensions without writing state",async()=>{
  const {lay,call}=fixture();
  const report=await call("verify",{readOnly:true});
  assert.equal(report.ok,true);assert.equal(report.data.checklist.length,8);
  assert.equal(report.data.checklist.find(r=>r.id==="guardAndTree").status,"na");
  const unknown=await call("verify",{readOnly:true},{running:()=>null});
  assert.equal(unknown.ok,false);assert.equal(unknown.code,"VERIFICATION_INCOMPLETE");
  assert.equal(unknown.data.checklist.find(r=>r.id==="processVisibility").status,"unknown");
  assert.deepEqual(fs.readdirSync(lay.stateRoot),[]);
});
test("CLI emits one terminal event on success and failure; malformed or truncated output is rejected",()=>{
  const {lay,cfg}=fixture();save(path.join(cfg.stateRoot,"config.json"),cfg);
  const cli=path.join(__dirname,"../../src/engine/cli.cjs");
  for(const [cmd,status] of [["uninstall-check",0],["rescue",1]]){
    const r=spawnSync(process.execPath,[cli,cmd,"--state-root",lay.stateRoot,"--json-events","--read-only"],{encoding:"utf8",windowsHide:true});
    assert.equal(r.status,status);const final=decodeEvents(r.stdout,status);
    assert.equal(final.requestedAction,cmd);assert.equal(fs.existsSync(lay.state),false);
    for(const corrupt of [r.stdout.slice(0,-1),r.stdout+r.stdout,"{}\n","{oops}\n"]) assert.throws(()=>decodeEvents(corrupt,status),{code:"ENGINE_PROTOCOL_INVALID"});
    assert.throws(()=>decodeEvents(r.stdout,9),{code:"ENGINE_PROTOCOL_INVALID"});
  }
});

