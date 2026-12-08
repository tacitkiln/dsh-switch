"use strict";
const test=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), crypto=require("node:crypto");
const {unpacked,profile,run,success,engine}=require("./artifacts.cjs");
test("the packaged Windows x64 executable has the v1 RunAsNode fuse enabled",()=>{
  const b=fs.readFileSync(path.join(unpacked,"DSH Switch.exe"));
  assert.equal(b.readUInt16LE(b.readUInt32LE(60)+4),0x8664);
  const wire=Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");
  const index=b.indexOf(wire);
  assert.ok(index>=0);
  assert.equal(b.indexOf(wire,index+1),-1);
  assert.equal(b[index+wire.length],1);
  assert.ok(b[index+wire.length+1]>0);
  assert.equal(b[index+wire.length+2],49);
});
test("packaged engine hashes an independent external ASAR as raw bytes and exports using its external locales",()=>{
  const p=profile(), dir=path.join(unpacked,"resources"), archive=path.join(p.home,"external.asar");
  fs.copyFileSync(path.join(dir,"app.asar"),archive);
  const script=path.join(p.home,"hash.cjs");
  fs.writeFileSync(script,'require(process.argv[2]); if (process.noAsar !== true) throw Error("ASAR virtualization");' +
    'process.stdout.write(require(process.argv[3]).sha256(process.argv[4]));');
  const output=success(run(path.join(unpacked,"DSH Switch.exe"),[script,path.join(dir,"engine/cli.cjs"),
    path.join(dir,"engine/core/fingerprint.cjs"),archive],{...p.env,ELECTRON_RUN_AS_NODE:"1"}));
  assert.equal(output,crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex"));
  fs.unlinkSync(p.lay.asar);
  const report=path.join(p.home,"diagnostics.zip");
  assert.equal(engine(p,unpacked,"export",["--output",report]).ok,true);
  assert.ok(fs.readFileSync(report).includes(Buffer.from("ARCHIVE_MISSING")));
});
