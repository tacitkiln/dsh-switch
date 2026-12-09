"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {fixture,json,save}=require("../lib/engine-fixture.cjs");
const {matchInputs,verified}=require("../../src/engine/build/build.cjs");
const {sameHost}=require("../../src/engine/core/fingerprint.cjs");
test("host identity and changed extension version produce distinct exact image IDs",async()=>{
  const {lay,ext,call}=fixture("fixed");const old=await call("adopt",{mode:"patched"}), manifest=json(lay.gateManifest);
  const pkg=path.join(ext,"package.json");save(pkg,{...json(pkg),version:"2.1.0"});
  const match=matchInputs(manifest,lay);assert.equal(match.match,false);assert.equal(match.fields.version,false);assert.equal(match.fields.core_sha256,true);
  assert.equal((await call("status")).data.inputMatch.code,"EXTENSION_INPUT_CHANGED");
  const next=await call("adopt",{mode:"patched"});assert.notEqual(next.imageId,old.imageId);assert.ok(sameHost(manifest.source,json(lay.gateManifest).source));
  assert.deepEqual(json(lay.gateManifest).extension.drift_trend,{previous:1,current:1,delta:0});
  await call("rescue");
  const images=path.join(lay.vaultRoot,"images");
  assert.deepEqual(fs.readdirSync(images).sort(),[old.imageId,next.imageId].sort());
  for(const id of [old.imageId,next.imageId]) assert.ok(verified(path.join(images,id)));
});
test("read-only provenance polling never rewrites cache and detects a same-sized unpacked replacement",async()=>{
  const {lay,call}=fixture();await call("rescue");
  const old=fs.readFileSync(lay.provenance);
  const same=(await call("status",{readOnly:true})).data.proof;
  assert.equal(same.bound,true);assert.equal(json(lay.provenance).cacheKey,same.cacheKey);
  fs.writeFileSync(path.join(lay.unpacked,"native.node"),"changed");
  const changed=(await call("status",{readOnly:true})).data.proof;
  assert.equal(changed.bound,false);assert.notEqual(changed.source.unpacked_sha256,same.source.unpacked_sha256);
  assert.deepEqual(fs.readFileSync(lay.provenance),old);
});
test("digest changes invalidate a prior confirmed legacy backup binding",async()=>{
  const {lay,call}=fixture();
  const bak=lay.asar+".bak";fs.renameSync(lay.asar,bak);
  const digest=require("../../src/engine/core/fingerprint.cjs").sha256(bak);
  await call("rescue",{confirmation:digest});
  fs.renameSync(lay.asar,bak);fs.appendFileSync(lay.exe,"new host");
  await assert.rejects(call("rescue"),{code:"PROVENANCE_CONFIRMATION_REQUIRED"});
});
test("input identity covers copied patch and dependency code with four stable fields",async()=>{
  const {ext,lay,call}=fixture("community");
  const nested=path.join(ext,"lib","tests"), ignored=path.join(ext,"tests");
  for (const dir of [nested,ignored]) { fs.mkdirSync(dir); fs.writeFileSync(path.join(dir,"data"),"v1"); }
  const {extensionInputs}=require("../../src/engine/build/build.cjs");
  const stage=path.join(lay.stateRoot,"copy"), pkg=json(path.join(ext,"package.json"));
  extensionInputs({...pkg,dir:ext},lay.profileDir,stage);
  assert.equal(fs.readFileSync(path.join(stage,"lib/tests/data"),"utf8"),"v1");
  assert.equal(fs.existsSync(path.join(stage,"tests")),false);
  await call("adopt",{mode:"patched"});
  const manifest=json(lay.gateManifest);
  for (const file of [path.join(ext,"lib/patches/index.mjs"),path.join(lay.profileDir,"node_modules/fixture-title/title.mjs")]) {
    const raw=fs.readFileSync(file); fs.appendFileSync(file,"\n// changed");
    const result=matchInputs(manifest,lay);
    assert.deepEqual(result.fields,{package:true,version:true,core_sha256:true,deps_digest:false});
    assert.equal(result.indeterminate,false);
    fs.writeFileSync(file,raw);
  }
});
