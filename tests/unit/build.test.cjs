"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {fixture,json,save}=require("../lib/engine-fixture.cjs");
const {syntheticExtension}=require("../lib/fixtures.cjs");
const {inspect}=require("../../src/engine/core/state.cjs");
const {assess}=require("../../src/engine/build/staged-child.cjs");
const {injectGuard}=require("../../src/engine/build/build.cjs");
const {discoverExtensions}=require("../../src/engine/core/plugin.cjs");
test("missing or conflicting build extensions leave Official Mode without a journal",async()=>{
  for (const action of ["adopt","use","build"]) {
    for (const conflict of [false,true]) {
      const {lay,call}=fixture(conflict ? "fixed" : undefined);
      if (conflict) syntheticExtension(lay.profileDir,"plus");
      const options=action==="build" ? {} : {mode:"patched"};
      const code=conflict ? "MANAGED_EXTENSION_CONFLICT" : "EXTENSION_NOT_FOUND";
      await assert.rejects(call(action,options),{code});
      assert.equal(fs.existsSync(lay.journal),false);
      assert.equal(inspect(lay).state,"OFFICIAL");
    }
  }
});
test("a matching cached image can be selected when a forced build has conflicting extensions",async()=>{
  const {lay,call}=fixture("fixed");
  const cached=await call("build");
  syntheticExtension(lay.profileDir,"plus");
  await assert.rejects(call("adopt",{mode:"patched",forceBuild:true}),{code:"MANAGED_EXTENSION_CONFLICT"});
  assert.equal(fs.existsSync(lay.journal),false);
  assert.equal(inspect(lay).state,"OFFICIAL");
  const adopted=await call("use",{mode:"patched"});
  assert.equal(adopted.imageId,cached.imageId);
  assert.equal(inspect(lay).state,"PURGED");
});
test("staged desktop extensions receive the extracted package scope or app root and desktop options",async()=>{
  const scope="dsh/node_modules/@deepseek-ai";
  for (const hasScope of [true,false]) {
    const {lay,ext,call}=fixture("fixed",hasScope ? {[scope+"/fixture/package.json"]:"{}"} : {});
    fs.writeFileSync(path.join(ext,"lib/core.js"),`
      import fs from "node:fs";
      import path from "node:path";
      export const ALL_PATCHES = [{patch_id:"contract"}];
      export async function applyPatches(target, selection, options) {
        const record = {relative:path.relative(process.cwd(),target), defaultSelection:selection===undefined, options};
        fs.writeFileSync(path.join(target,"invocation.json"),JSON.stringify(record));
        return [{patch_id:"contract",status:"applied"}];
      }
    `);
    const result=await call("build");
    const suffix=hasScope ? scope : "";
    const file=path.join(lay.vaultRoot,"images",result.imageId,suffix,"invocation.json");
    assert.deepEqual(json(file),{relative:path.join("resources","app",suffix),defaultSelection:true,options:{surface:"desktop"}});
  }
});
test("patch assessment joins numeric and string IDs and preserves both drift metadata formats",()=>{
  const patches=[
    {id:0,patch_id:"unused"},
    {id:1,file:"one.cjs",rel:"ignored.cjs",desc:"first anchor"},
    {id:2,rel:"two.cjs",name:"Second",desc:"second anchor"},
    {patch_id:"legacy",target_files:["old.cjs"],file:"ignored.cjs",expected_anchor_hint:"old anchor",desc:"ignored"}
  ];
  const report=[
    {patch_id:"0",status:"applied"},{patch_id:1,id:"unused",status:"missing_file"},
    {patch_id:"2",status:"already",missing:2},{id:"legacy",status:"applied",missing:1}
  ];
  const result=assess(report,patches);
  assert.deepEqual(result.counts,{applied:2,already:1,disabled:0,na:0,skipped:0});
  assert.deepEqual(result.drift,[
    {patch_id:"1",name:"1",target_files:["one.cjs"],missing_count:1,expected_anchor_hint:"first anchor"},
    {patch_id:"2",name:"Second",target_files:["two.cjs"],missing_count:2,expected_anchor_hint:"second anchor"},
    {patch_id:"legacy",name:"legacy",target_files:["old.cjs"],missing_count:1,expected_anchor_hint:"old anchor"}
  ]);
});
test("missing, duplicate normalized and undeclared patch IDs invalidate the report",()=>{
  const row={patch_id:"1",status:"applied"};
  for (const [report,patches] of [
    [[{status:"applied"}],[{}]], [[{status:"applied"}],[{id:"undefined"}]],
    [[{...row,patch_id:"undefined"}],[{id:undefined}]],
    [[row],[{id:1},{id:"1"}]], [[row,{...row,patch_id:1}],[{id:1}]], [[row],[{id:2}]]
  ]) assert.throws(()=>assess(report,patches),{code:"PATCH_REPORT_INVALID"});
});
for(const branch of ["community","fixed","plus"]) test("staged ESM dependency and declaration contract: "+branch,async()=>{
  const {lay,call}=fixture(branch), raw=fs.readFileSync(lay.asar);
  const result=await call("use",{mode:"patched"});
  const m=json(lay.gateManifest);
  assert.equal(m.imageId,result.imageId);assert.equal(m.extension.declared,2);
  assert.equal(m.extension.counts.applied,1);assert.match(m.extension.deps_digest,/^[a-f0-9]{64}$/);
  assert.deepEqual(m.extension.drift.map(d=>[d.patch_id,d.missing_count]),branch==="plus" ? [] : [["subtitle",1]]);
  assert.equal(fs.readFileSync(path.join(lay.gate,"ui/title.txt"),"utf8"),"Custom fixture title\n");
  assert.match(fs.readFileSync(path.join(lay.gate,"lib/main.cjs"),"utf8"),/require\("\.\.\/dsh-switch\/guard.cjs"\)/);
  await call("rescue");assert.deepEqual(fs.readFileSync(lay.asar),raw);
});
test("a dependency cycle terminates; a second version or a missing dependency publishes nothing",async()=>{
  for(const scenario of ["cycle","conflict","missing"]){
    const {lay,ext,call}=fixture("fixed"), meta=path.join(ext,"package.json"), m=json(meta);
    const modules=path.dirname(ext), title=path.join(modules,"fixture-title","package.json");
    const dep=path.join(modules,"fixture-other");
    save(path.join(dep,"package.json"),{name:"fixture-other",version:"1",dependencies:{"fixture-title":"1"}});
    m.dependencies["fixture-other"]="1";save(meta,m);
    if(scenario==="cycle") save(title,{...json(title),dependencies:{"fixture-other":"1"}});
    if(scenario==="conflict") save(path.join(dep,"node_modules","fixture-title","package.json"),{name:"fixture-title",version:"2"});
    if(scenario==="missing") {m.dependencies["fixture-missing"]="1";save(meta,m);}
    if(scenario==="cycle") assert.equal((await call("build")).ok,true);
    else {
      await assert.rejects(call("build"),{code:"PLUGIN_LOAD_FAILED",params:{subcode:scenario==="missing"?"MISSING_DEPENDENCY":"DEPS_VERSION_CONFLICT",module:scenario==="missing"?"fixture-missing":"fixture-title"}});
      assert.equal(fs.existsSync(path.join(lay.vaultRoot,"images")),false);assert.ok(fs.existsSync(lay.asar));
    }
  }
});
test("missing declaration, hard summary, and poor hit rate all refuse before publication",async()=>{
  for(const [scenario,code] of [["declaration","PLUGIN_LOAD_FAILED"],["summary","PATCH_HARD_FAILURE"],["rate","PATCH_HIT_RATE_LOW"]]){
    const {lay,ext,call}=fixture("fixed"), file=path.join(ext,"lib/core.js");
    const content=fs.readFileSync(file,"utf8");
    fs.writeFileSync(file,scenario==="declaration"?content.replace("export const ALL_PATCHES","const ALL_PATCHES"):
      scenario==="summary"?content.replace('failed: rows.filter','failed: [1], unused: rows.filter'):
      content.replace("status: \"applied\"","status: \"missing_file\""));
    await assert.rejects(call("build"),{code});assert.equal(fs.existsSync(lay.gate),false);
  }
});
test("fallback distinguishes soft targets, strict anchors, partial and unknown rows",()=>{
  const rows=[{patch_id:"a",status:"applied"},{patch_id:"b",status:"pattern_not_found"}];
  for(const flags of [{optional:true},{layoutSoft:true}]) assert.equal(assess(rows,[{patch_id:"a"},{patch_id:"b",...flags}]).declared,2);
  for(const status of ["pattern_not_found","partial","unknown"]){
    assert.throws(()=>assess([rows[0],{...rows[1],status}],[{patch_id:"a"},{patch_id:"b",strictFiles:true,optional:true}]),{code:"PATCH_HARD_FAILURE"});
  }
});
test("discovery cannot execute the extension and unknown entry types refuse injection",()=>{
  const {lay,ext}=fixture("plus"), marker=path.join(lay.stateRoot,"discovery-executed");
  fs.appendFileSync(path.join(ext,"lib/core.js"),"\nfs.writeFileSync("+JSON.stringify(marker)+",'unexpected');");
  assert.equal(discoverExtensions(lay.profileDir)[0].dir,ext);assert.equal(fs.existsSync(marker),false);
  for(const [main,type,expected] of [["main.mjs","commonjs","import"],["main.js","module","import"],["main.cjs","module","require"],["main.txt","module",null]]){
    const app=path.join(lay.stateRoot,main);fs.mkdirSync(app);save(path.join(app,"package.json"),{main,type});
    const entry=path.join(app,main);fs.writeFileSync(entry,"");
    if(expected){injectGuard(app);assert.match(fs.readFileSync(entry,"utf8").split("\n")[1],new RegExp("^"+expected));}
    else assert.throws(()=>injectGuard(app),{code:"ENTRY_MODULE_KIND_UNKNOWN"});
  }
});
test("CLI and internal staged-build entry enforce the hard refuse before loading any fixture code",()=>{
  const {spawnSync}=require("node:child_process");
  const {acquire}=require("../../src/engine/core/lock.cjs");
  const {cfg,lay}=fixture("fixed");save(path.join(lay.stateRoot,"config.json"),cfg);
  fs.mkdirSync(path.join(lay.dshHome,".agent-presets","liangshen"),{recursive:true});
  const cli=path.join(__dirname,"../../src/engine/cli.cjs");
  const external=spawnSync(process.execPath,[cli,"build","--state-root",lay.stateRoot,"--json-events"],{encoding:"utf8",windowsHide:true});
  assert.equal(external.status,1);assert.equal(JSON.parse(external.stdout.trimEnd().split("\n").at(-1)).code,"USER_AREA_BLOCKED");
  const owner=acquire(lay.state,"fixture");
  try {
    save(path.join(cfg.root,"job.json"),{state:lay.state,dshHome:lay.dshHome});
    const worker=path.join(__dirname,"../../src/engine/build/staged-child.cjs");
    const internal=spawnSync(process.execPath,[worker],{cwd:cfg.root,env:{...process.env,DSH_SWITCH_TX_TOKEN:owner.ownerId,DSH_SWITCH_TX_PARENT_PID:String(owner.pid)},windowsHide:true});
    assert.equal(internal.status,1);assert.equal(json(path.join(cfg.root,"result.json")).code,"USER_AREA_BLOCKED");
  } finally {owner.release();}
});
test("both user-area refusals apply at the command boundary and keep Official recovery available",async()=>{
  for(const segments of [[".agent-presets","liangshen"],["profiles","spare","node_modules","@earendil-works","pi-ai"]]){
    const {lay,call}=fixture("fixed");fs.mkdirSync(path.join(lay.dshHome,...segments),{recursive:true});
    await assert.rejects(call("build"),{code:"USER_AREA_BLOCKED"});
    assert.equal((await call("status",{readOnly:true})).data.readiness.canLaunchPatched,false);
    assert.equal((await call("rescue")).ok,true);
  }
});
test("guard injection preserves the interpreter line and strict mode prologue",()=>{
  const {cfg}=fixture(), app=path.join(cfg.root,"entry"), file=path.join(app,"main.cjs");
  fs.mkdirSync(app); save(path.join(app,"package.json"),{main:"main.cjs"});
  const prefix='#!/usr/bin/env node\r\n"use strict";\n';
  fs.writeFileSync(file,prefix+"void 0;\n");
  const {entry_marker}=injectGuard(app);
  assert.ok(fs.readFileSync(file,"utf8").startsWith(prefix+entry_marker+"\nrequire("));
});
test("the staged digest is frozen before a source mutation and publication is refused",async t=>{
  const {ext,call,lay}=fixture("fixed");
  const original=fs.cpSync;
  const patch=path.join(ext,"lib","extra.mjs");
  fs.writeFileSync(patch,"export default 1;");
  t.mock.method(fs,"cpSync",(src,dst,opts)=>{
    original(src,dst,opts);
    if (src===ext) fs.writeFileSync(patch,"export default 2;");
  });
  await assert.rejects(call("build"),{code:"BUILD_INPUT_CHANGED"});
  assert.equal(fs.existsSync(path.join(lay.vaultRoot,"images")),false);
});
