"use strict";
const test=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {project,zip,setup,unpacked,profile,install,run,success,languages,ps,compile}=require("./artifacts.cjs");
const {sha256}=require("../../src/engine/core/fingerprint.cjs");
require("../unit/icon-assets.test.cjs");
function verifyHelper(base) {
  const pe=fs.readFileSync(path.join(base,"resources/engine/win-helper.exe"));
  assert.equal(pe.readUInt16LE(),0x5a4d);
  const offset=pe.readUInt32LE(0x3c);
  assert.equal(pe.readUInt32LE(offset),0x4550);
  assert.equal(pe.readUInt16LE(offset+4),0x8664);
  const fd=fs.openSync(path.join(base,"resources/app.asar"),"r");
  try {
    const head=Buffer.alloc(16);
    assert.equal(fs.readSync(fd,head,0,16,0),16);
    const length=head.readUInt32LE(12);
    assert.ok(length>0 && length<=64*1024*1024);
    const bytes=Buffer.alloc(length);
    assert.equal(fs.readSync(fd,bytes,0,length,16),length);
    function scan(entries) {
      for (const [name,entry] of Object.entries(entries)) {
        assert.doesNotMatch(name,/\.(?:cs|pdb)$/i);
        if (entry.files) scan(entry.files);
      }
    }
    scan(JSON.parse(bytes).files);
  } finally { fs.closeSync(fd); }
}
test("the installer and packaged executable embed all seven layers of the original product icon",()=>{
  const ico=fs.readFileSync(path.join(project,"assets/icons/icon.ico"));
  for (const exe of [setup,path.join(unpacked,"DSH Switch.exe")]) {
    const pe=fs.readFileSync(exe);
    for (let i=0;i<7;i++) {
      const entry=6+16*i, start=ico.readUInt32LE(entry+12), size=ico.readUInt32LE(entry+8);
      assert.ok(pe.includes(ico.subarray(start,start+size)),path.basename(exe)+" icon layer "+i);
    }
  }
});
test("the portable ZIP contains the complete unpacked app and five independent recovery guides",()=>{
  const p=profile(), dest=path.join(p.home,"portable");
  success(run("7z",["x","-y","-o"+dest,zip],p.env));
  function tree(base,sub="") {
    return fs.readdirSync(path.join(base,sub),{withFileTypes:true}).flatMap(x=>{
      const rel=path.join(sub,x.name);
      return x.isDirectory()?tree(base,rel):[rel];
    }).sort();
  }
  assert.deepEqual(tree(dest),tree(unpacked));
  for (const dir of [dest,unpacked]) {
    verifyHelper(dir);
    for (const file of tree(dir)) assert.doesNotMatch(file,/\.(?:cs|pdb)$/i);
  }
  assert.deepEqual(fs.readdirSync(path.join(dest,"locales")).sort(),["en-US.pak","es.pak","fr.pak","ru.pak","zh-CN.pak"]);
  for (const file of tree(unpacked)) assert.equal(sha256(path.join(dest,file)),sha256(path.join(unpacked,file)),file);
  const guides=path.join(dest,"offline-recovery");
  assert.deepEqual(fs.readdirSync(guides).sort(),languages.map(l=>"RECOVERY."+l+".txt"));
  for (const lang of languages) {
    const name="RECOVERY."+lang+".txt";
    assert.deepEqual(fs.readFileSync(path.join(guides,name)),fs.readFileSync(path.join(project,"installer/offline-recovery",name)));
  }
});
test("the per-user installer creates exactly one named desktop link and its Start Menu entry in the private profile",()=>{
  const p=profile();
  install(p);
  for (const dir of [p.desktop,p.menu]) {
    assert.deepEqual(fs.readdirSync(dir),["DSH Switch.lnk"]);
  }
  const links=success(run(ps,["-NoProfile","-NonInteractive","-Command",
    "$w=New-Object -ComObject WScript.Shell; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); " +
    "$w.CreateShortcut($env:DSHS_DESKTOP).TargetPath; $w.CreateShortcut($env:DSHS_MENU).TargetPath"],
    {...p.env,DSHS_DESKTOP:path.join(p.desktop,"DSH Switch.lnk"),DSHS_MENU:path.join(p.menu,"DSH Switch.lnk")}));
  assert.deepEqual(links.trimEnd().toLowerCase().split(/\r?\n/),[p.exe.toLowerCase(),p.exe.toLowerCase()]);
  verifyHelper(p.dir);
  for (const l of languages) assert.ok(fs.existsSync(path.join(p.dir,"offline-recovery/RECOVERY."+l+".txt")));
  assert.equal(sha256(p.exe),sha256(path.join(unpacked,"DSH Switch.exe")));
  const registration=success(run(compile(p,"ReadRegistration","Registration.cs"),[path.join(p.home,"profile.hiv")],p.env));
  const [name,dir,quiet]=registration.trimEnd().split(/\r?\n/);
  assert.equal(name,"DSH Switch");
  assert.equal(dir,p.dir);
  assert.ok(quiet.endsWith('-File "'+p.script+'" /S'),quiet);
});
