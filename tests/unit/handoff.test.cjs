"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {fixture,save}=require("../lib/engine-fixture.cjs");
const {enumerate,inspectHandoff}=require("../../src/engine/core/handoff.cjs");
const {inspectProvenance}=require("../../src/engine/core/provenance.cjs");
const {inspect}=require("../../src/engine/core/state.cjs");
const {sha256,treeFingerprint}=require("../../src/engine/core/fingerprint.cjs");
test("only Electron's default_app.asar is excluded from content-based archive detection",()=>{
  for (const name of ["default_app.asar","Default_App.ASAR"]) {
    const {lay}=fixture();
    fs.copyFileSync(lay.asar,path.join(lay.resources,name));
    assert.deepEqual(enumerate(lay),{candidates:[lay.asar],invalid:[]});
    const other=path.join(lay.resources,"default_app.asar.backup");
    fs.copyFileSync(lay.asar,other);
    assert.deepEqual(enumerate(lay),{candidates:[lay.asar,other],invalid:[]});
    assert.equal(inspectProvenance(lay).code,"ARCHIVE_AMBIGUOUS");
  }
});
test("in-place, foreign gate and legacy archive have distinct evidence and adoption gates", async()=>{
  const {lay,call}=fixture();
  assert.equal(inspect(lay).state,"OFFICIAL");
  assert.equal(inspectProvenance(lay).level,"local_baseline_verified");
  fs.mkdirSync(lay.gate);fs.writeFileSync(path.join(lay.gate,"legacy"),"unique");
  assert.equal(inspect(lay).state,"FOREIGN");
  const bak=lay.asar+".bak";fs.renameSync(lay.asar,bak);
  assert.equal(inspectProvenance(lay).needsConfirmation,true);
  const before=treeFingerprint(lay.install);
  await assert.rejects(call("rescue"),{code:"PROVENANCE_CONFIRMATION_REQUIRED"});
  assert.deepEqual(treeFingerprint(lay.install),before);
  await call("rescue",{confirmation:sha256(bak)});
  const q=path.join(lay.vaultRoot,"quarantine");
  assert.equal(fs.readFileSync(path.join(q,fs.readdirSync(q)[0],"legacy"),"utf8"),"unique");
});
test("complete handoff binds actual digest and exact enumerated backup; metadata never counts",()=>{
  const {lay}=fixture(), bak=lay.asar+".purge-123.bak", h=lay.asar+".purge-handoff.json";
  fs.renameSync(lay.asar,bak);
  const info={phase:"complete",token:"one",backup:path.basename(bak),archive_sha256:sha256(bak).toUpperCase()};
  for(const name of [h+".launch.log",h+".broker.log"]) fs.copyFileSync(bak,name);
  save(lay.asar+".rename-pending",{token:"one"});save(h,info);
  const scan=inspectHandoff(lay);
  assert.deepEqual(scan.candidates,[bak]);assert.equal(scan.handoff_digest_matched,true);
  assert.equal(inspectProvenance(lay).needsConfirmation,false);
  for(const change of [{archive_sha256:"0".repeat(64)},{backup:"../unbound"}]){
    save(h,{...info,...change});assert.equal(inspectHandoff(lay).handoff_digest_matched,false);
  }
});
test("handoff blocks active or unverified helpers, distinguishes abandonment and re-enumerates after exit",()=>{
  const {lay}=fixture(), h=lay.asar+".purge-handoff.json";
  for(const phase of ["starting","moving"]){
    save(h,{phase,helperPid:123,startedAt:100,token:"one"});
    for(const alive of [true,null]) assert.equal(inspectHandoff(lay,{alive:()=>alive}).status,"waiting");
    assert.equal(inspectHandoff(lay,{alive:()=>false,now:121000}).status,"abandoned");
  }
  save(h,{phase:"already_unsealed",helperPid:123,token:"one"});
  const bak=lay.asar+".bak";fs.renameSync(lay.asar,bak);
  assert.deepEqual(inspectHandoff(lay,{alive:()=>false}).candidates,[bak]);
  save(lay.asar+".rename-pending",{token:"two"});
  assert.equal(inspectHandoff(lay).status,"waiting");
});
test("two first-inspection candidates or no archive preserve every byte and create no state",async()=>{
  for(const copies of [0,2]){
    const {lay,call}=fixture();
    fs.mkdirSync(lay.gate);fs.writeFileSync(path.join(lay.gate,"only-copy"),"unique");
    if(copies===0) fs.unlinkSync(lay.asar);else fs.copyFileSync(lay.asar,lay.asar+".bak");
    if (copies===0) assert.equal(inspect(lay).state,"NO_ASAR");
    const before=treeFingerprint(lay.install);
    await assert.rejects(call("rescue"),{code:copies ? "ARCHIVE_AMBIGUOUS":"ARCHIVE_MISSING"});
    assert.deepEqual(treeFingerprint(lay.install),before);assert.deepEqual(fs.readdirSync(lay.stateRoot),[]);
  }
});

