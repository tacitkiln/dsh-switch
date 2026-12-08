"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {fixture,json,save}=require("../lib/engine-fixture.cjs");
const {profileStatus,setActivation}=require("../../src/engine/core/plugin.cjs");
const {launch}=require("../../src/engine/cli.cjs");
const {layout}=require("../../src/engine/core/layout.cjs");
const {loadConfig}=require("../../src/engine/core/config.cjs");
test("layout selects the desktop profile by default and honors an explicit profile",()=>{
  const {cfg,lay}=fixture();
  assert.equal(lay.profileDir,path.join(cfg.dshHome,"profiles","desktop"));
  assert.equal(layout({...cfg,profile:"default"}).profileDir,path.join(cfg.dshHome,"profiles","default"));
});
test("missing config uses a trimmed absolute DSH_HOME or the isolated user profile fallback",t=>{
  const {cfg}=fixture();
  const previous=process.env.DSH_HOME;
  t.after(()=>{
    if (previous===undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME=previous;
  });
  process.env.DSH_HOME="  "+cfg.root+path.sep+"unused"+path.sep+".."+path.sep+"custom-home  ";
  assert.equal(loadConfig(cfg.stateRoot).dshHome,path.join(cfg.root,"custom-home"));
  for (const home of [undefined,"","  ","relative-home"]) {
    if (home===undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME=home;
    assert.equal(loadConfig(cfg.stateRoot).dshHome,path.join(process.env.USERPROFILE,".dsh"));
  }
  process.env.DSH_HOME=path.join(cfg.root,"other-home");
  save(path.join(cfg.stateRoot,"config.json"),cfg);
  assert.equal(loadConfig(cfg.stateRoot).dshHome,cfg.dshHome);
});
test("pristine Official launch binds exactly the checked DSH_HOME and accepts a missing update channel",async()=>{
  const {lay,call,profile}=fixture();
  let count=0;
  await call("start",{mode:"official"},{spawnHost:(lay,extra)=>launch(lay,extra,(exe,args,opts)=>{
    count++;assert.equal(opts.env.DSH_HOME,lay.dshHome);assert.notEqual(opts.env.DSH_HOME,process.env.DSH_HOME);
    for(const key of ["DSH_SWITCH_TX_TOKEN","ELECTRON_RUN_AS_NODE","DSH_SWITCH_BOOT_ID"]) assert.equal(opts.env[key],undefined);
    return {pid:123};
  })});
  assert.equal(count,1);assert.equal(fs.existsSync(profile),false);assert.equal(json(lay.provenance).updateYmlPresent,false);
});
test("a missing shell update file pauses and resumes only when the initial host had one",async()=>{
  const {lay,call}=fixture("community");
  fs.writeFileSync(lay.updateYml,"synthetic update channel");
  const result=await call("build");
  assert.ok(result.imageId);assert.equal(fs.existsSync(lay.gate),false);assert.equal(fs.existsSync(lay.asar),true);
  assert.equal(fs.existsSync(lay.journal),false);
  await call("use",{mode:"patched"});
  assert.equal(fs.existsSync(lay.updateYml),false);assert.equal(fs.readFileSync(lay.updateYmlOff,"utf8"),"synthetic update channel");
  await call("rescue");
  assert.equal(fs.existsSync(lay.updateYmlOff),false);assert.equal(fs.readFileSync(lay.updateYml,"utf8"),"synthetic update channel");
});
test("unknown or conflicting activation refuses launch without rewriting the profile",async()=>{
  const {profile,call,lay}=fixture();let count=0;
  for(const [bundles,code] of [["maybe","PROFILE_UNKNOWN"],[["dsh-purge-a","dsh-purge-b"],"MANAGED_EXTENSION_CONFLICT"]]){
    save(profile,{dsh:{profile:{bundles}}});
    const before=fs.readFileSync(profile);
    await assert.rejects(call("start",{mode:"official"},{spawnHost:()=>count++}),{code});
    assert.deepEqual(fs.readFileSync(profile),before);
  }
  fs.writeFileSync(profile,"{");assert.equal(profileStatus(lay).status,"unknown");assert.equal(count,0);
});
test("Official adoption, rescue and uninstall never load an extension; siblings only warn",async()=>{
  for(const action of ["adopt","rescue","uninstall"]){
    const {lay,ext,call,profile}=fixture("fixed");
    fs.writeFileSync(path.join(ext,"lib/core.js"),'throw new Error("An Official action must never load this module");');
    const name=path.basename(ext), pkg={dependencies:{[name]:"1"},other:17,dsh:{profile:{bundles:["a",name,"b",name],plugins:[name,"keep",name]}}};
    save(profile,pkg);
    const sibling=path.join(path.dirname(lay.profileDir),"other","package.json");save(sibling,pkg);
    const before=fs.readFileSync(sibling);
    const r=await call(action,{mode:"official"});
    assert.deepEqual(r.warnings,[{code:"OTHER_PROFILE_EXTENSION_ACTIVE",params:{profiles:["other"]}}]);
    assert.deepEqual(fs.readFileSync(sibling),before);
    assert.deepEqual(json(profile),{...pkg,dsh:{profile:{bundles:["a","b"],plugins:["keep"]}}});
    assert.equal(fs.existsSync(path.join(lay.vaultRoot,".staging")),false);
  }
});
test("stale bundles require absent package in both lookup trees; unknown scans fail closed",t=>{
  const {lay,profile}=fixture();const name="dsh-purge-fixture";
  save(profile,{dsh:{profile:{bundles:[name]}}});
  assert.equal(profileStatus(lay).status,"stale_bundle");
  fs.mkdirSync(path.join(lay.unpacked,"node_modules",name),{recursive:true});
  assert.equal(profileStatus(lay).status,"on");
  const modules=path.join(lay.profileDir,"node_modules");fs.mkdirSync(modules);
  const read=fs.readdirSync;
  t.mock.method(fs,"readdirSync",function(dir,...args){
    if(dir===modules) throw Object.assign(new Error(),{code:"EACCES"});
    return read.call(this,dir,...args);
  });
  assert.equal(profileStatus(lay).status,"unknown");
});
test("concurrent profile edits retry once, preserve outsider changes and reject a second race",()=>{
  for(const twice of [false,true]){
    const {lay,profile}=fixture();
    save(profile,{dsh:{profile:{bundles:["dsh-purge-a"]}}});
    const hook=attempt=>{if(attempt===0 || twice) save(profile,{...json(profile),external:"x".repeat(attempt+1)});};
    if(twice) assert.throws(()=>setActivation(lay,null,hook),{code:"PROFILE_CONCURRENT_MODIFICATION"});
    else {setActivation(lay,null,hook);assert.equal(json(profile).external,"x");}
  }
});
test("oversized profile edits abort and retain raw bytes; a required update channel cannot disappear",async()=>{
  const {lay,profile,call}=fixture();
  save(profile,{dsh:{profile:{bundles:["dsh-purge-x"]}},value:"p".repeat(512*1024)});
  const before=fs.readFileSync(profile);
  assert.throws(()=>setActivation(lay,null),{code:"PROFILE_BACKUP_TOO_LARGE"});
  assert.deepEqual(fs.readFileSync(profile),before);
  save(profile,{});fs.writeFileSync(lay.updateYml,"fixture");
  await call("rescue");fs.unlinkSync(lay.updateYml);
  await assert.rejects(call("start",{mode:"official"}),{code:"UPDATE_CHANNEL_CONFLICT"});
  assert.ok(fs.existsSync(lay.journal));
});

