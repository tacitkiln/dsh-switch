"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {spawn}=require("node:child_process");
const {once}=require("node:events");
const {profile,install,uninstall,engine,openDialog,snapshot,compile,unpacked,project,languages,run,success}=require("./artifacts.cjs");
const {syntheticExtension}=require("../lib/fixtures.cjs");
const {assertOfficialCommitted}=require("../../src/engine/core/state.cjs");
const {acquire}=require("../../src/engine/core/lock.cjs");
const words=require("../../locales/en.json").installer;

function prepare(mode) {
  const p=profile();
  syntheticExtension(p.cfg.profileDir,"fixed");
  install(p);
  const result=engine(p,p.dir,"use",["--mode",mode]);
  assert.equal(result.ok,true,JSON.stringify(result));
  return p;
}
function protectedFiles(p) {
  return [p.lay.install,p.lay.dshHome,p.lay.stateRoot];
}
function kept(p) {
  const files=["quarantine/unique","tool/unique","backups/unique"].map(name=>path.join(p.lay.stateRoot,name));
  for (const file of files) { fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file,"preserved"); }
  return ()=>files.forEach(file=>assert.equal(fs.readFileSync(file,"utf8"),"preserved"));
}
function removed(p) {
  assert.equal(fs.existsSync(p.exe),false);
  assert.equal(fs.existsSync(p.script),false);
  assert.equal(fs.existsSync(path.join(p.dir,"resources/uninstall.nsis")),false);
  assert.equal(fs.existsSync(p.dir),false);
  assert.equal(fs.existsSync(path.join(p.lay.state,"lock")),false);
  for (const dir of [p.desktop,p.menu]) assert.deepEqual(fs.readdirSync(dir),[]);
}
function documentEscape(p,status,lang="en") {
  const report=JSON.parse(fs.readFileSync(path.join(p.lay.state,"uninstall-incomplete.json")));
  assert.equal(report.classification,status);
  assert.equal(report.language,lang);
  assert.equal(report.guide,"RECOVERY."+lang+".txt");
  for (const lang of languages) {
    const name="RECOVERY."+lang+".txt";
    assert.deepEqual(fs.readFileSync(path.join(p.lay.state,name)),fs.readFileSync(path.join(project,"installer/offline-recovery",name)));
  }
}
test("a real in-place installer upgrade skips all three gates and preserves host, profile and Switch state byte-for-byte",()=>{
  const p=prepare("purged"), retain=kept(p);
  const before=snapshot(protectedFiles(p));
  install(p);
  assert.deepEqual(snapshot(protectedFiles(p)),before);
  retain();
});
test("cancelling the actual restore confirmation produces zero host, profile or Switch-state writes",async t=>{
  const p=prepare("purged"), before=snapshot(protectedFiles(p)), dlg=openDialog(p);
  t.after(()=>dlg.child.kill());
  dlg.ui("ready",words.restore);
  dlg.ui("cancel",words.restore);
  assert.notEqual(await dlg.done,0);
  assert.deepEqual(snapshot(protectedFiles(p)),before);
  assert.ok(fs.existsSync(p.exe));
});
test("a switch during the clean confirmation is reverified and restored under the NSIS lock before removal",async t=>{
  const p=prepare("official"), retain=kept(p), dlg=openDialog(p);
  t.after(()=>dlg.child.kill());
  dlg.ui("ready",words.clean);
  assert.equal(engine(p,p.dir,"use",["--mode","purged"]).ok,true);
  assert.ok(fs.existsSync(p.lay.gateManifest));
  dlg.ui("accept",words.clean);
  dlg.ui("ready","Close");
  assert.equal(fs.existsSync(p.exe),false);
  const contender=engine(p,unpacked,"use",["--mode","purged"]);
  assert.equal(contender.ok,false);
  assert.equal(contender.code,"LOCK_BUSY",JSON.stringify(contender));
  assertOfficialCommitted(p.lay);
  dlg.ui("accept","Close");
  assert.equal(await dlg.done,0);
  assertOfficialCommitted(p.lay);
  removed(p); retain();
});
test("normal silent uninstall restores an active patched image and retains all recovery data",()=>{
  const p=prepare("purged"), retain=kept(p);
  const arch=fs.readFileSync(p.lay.asarOff);
  const result=uninstall(p);
  assert.equal(result.status,0,result.stderr);
  removed(p); retain();
  assertOfficialCommitted(p.lay);
  assert.deepEqual(fs.readFileSync(p.lay.asar),arch);
  assert.ok(fs.existsSync(path.join(p.lay.state,"logs/switch.log")));
});
test("uninstall refuses a live writer and preserves its lock and original data",()=>{
  const p=prepare("purged"),lock=acquire(p.lay.state,"competing-switch");
  try {
    const before=snapshot(protectedFiles(p));
    assert.notEqual(uninstall(p,["/S","--keep-recovery"]).status,0);
    assert.deepEqual(snapshot(protectedFiles(p)),before);
    assert.ok(fs.existsSync(p.exe));
  } finally {lock.release();}
});
test("the cache checkbox removes verified images and Switch logs while keeping unknown files and originals",async t=>{
  const p=prepare("purged"), retain=kept(p), dlg=openDialog(p);
  t.after(()=>dlg.child.kill());
  const log=path.join(p.lay.state,"logs/switch.log");
  const evidence=path.join(p.lay.state,"logs/keep.txt");
  fs.writeFileSync(evidence,"operator notes");
  const id=JSON.parse(fs.readFileSync(p.lay.gateManifest)).imageId;
  assert.ok(fs.existsSync(log));
  dlg.ui("toggle",words.cache);
  dlg.ui("accept",words.restore);
  dlg.ui("accept","Close");
  assert.equal(await dlg.done,0);
  assertOfficialCommitted(p.lay);
  assert.equal(fs.existsSync(path.join(p.lay.vaultRoot,"images",id)),false);
  assert.equal(fs.existsSync(log),false);
  assert.equal(fs.readFileSync(evidence,"utf8"),"operator notes");
  removed(p); retain();
});
test("a running graphical host blocks removal even with escape consent",async()=>{
  const p=profile(),exe=compile(p,"RunningFixture","MockHost.cs","winexe");
  fs.copyFileSync(exe,p.cfg.exe);
  install(p);
  const child=spawn(p.cfg.exe,[],{env:{...p.env,DSHS_WAIT:"1"},cwd:p.home});
  const exit=once(child,"exit");
  await once(child,"spawn");
  try {
    const arch=fs.readFileSync(p.lay.asar);
    assert.notEqual(uninstall(p,["/S","--keep-recovery"]).status,0);
    assert.deepEqual(fs.readFileSync(p.lay.asar),arch);
    assert.ok(fs.existsSync(p.exe));
    assert.equal(fs.existsSync(path.join(p.lay.state,"lock")),false);
  } finally { if (child.exitCode===null && child.signalCode===null) { child.kill(); await exit; } }
});
test("a real 60-second hung restore is terminated and reaped before abort; original binaries and recovery data survive",()=>{
  const p=prepare("purged"), retain=kept(p), marker=path.join(p.home,"restore.pid");
  const original=fs.readFileSync(p.cli,"utf8");
  fs.writeFileSync(p.cli,'if (process.argv[2]==="uninstall") { require("node:fs").writeFileSync('+
    JSON.stringify(marker)+',String(process.pid) + "\\n" + String(Date.now())); setInterval(()=>{},1000); } else {\n'+original+'\n}');
  const before=snapshot([p.lay.install,p.lay.dshHome]), start=Date.now();
  assert.notEqual(uninstall(p).status,0);
  const finished = Date.now();
  const [pidText, startedText] = fs.readFileSync(marker,"utf8").split("\n");
  const pid = Number(pidText);
  const workerStarted = Number(startedText);
  const totalElapsed = finished - start;
  const workerElapsed = finished - workerStarted;
  assert.ok(Number.isInteger(pid) && pid > 0);
  assert.ok(Number.isFinite(workerStarted) && workerStarted >= start);
  assert.ok(totalElapsed >= 59000 && totalElapsed < 150000,
    "Unexpected total hung-uninstall duration: " + totalElapsed + " ms (worker " + workerElapsed + " ms)");
  assert.ok(workerElapsed >= 45000 && workerElapsed < 80000,
    "Unexpected hung-worker duration: " + workerElapsed + " ms (total " + totalElapsed + " ms)");
  assert.ok(fs.existsSync(p.exe));
  assert.throws(()=>process.kill(pid,0),{code:"ESRCH"});
  assert.deepEqual(snapshot([p.lay.install,p.lay.dshHome]),before);
  assert.equal(fs.existsSync(path.join(p.lay.state,"lock")),false);
  retain();
});
for (const [damage,lang,lcid] of [
  ["missing executable","en",1033],["missing CLI","zh-CN",2052],["invalid NDJSON","fr",1036],
  ["missing helper","en",1033],["abnormal exit","ru",1049],["unrecoverable archive","es",3082]
]) {
  test(damage+" requires consent and preserves all five embedded guides, marker and protected data",()=>{
    const p=profile(), retain=kept(p);
    install(p);
    success(run(compile(p,"SelectLanguage","Registration.cs"),[path.join(p.home,"profile.hiv"),String(lcid)],p.env));
    if (damage==="missing executable") fs.unlinkSync(p.exe);
    if (damage==="missing CLI") fs.unlinkSync(p.cli);
    if (damage==="missing helper") fs.unlinkSync(path.join(p.dir,"resources/engine/win-helper.exe"));
    if (damage==="invalid NDJSON") fs.writeFileSync(p.cli,'console.log("{invalid");');
    if (damage==="abnormal exit") fs.appendFileSync(p.cli,'\nprocess.on("beforeExit",()=>{process.exitCode=9;});');
    if (damage==="unrecoverable archive") fs.unlinkSync(p.lay.asar);
    const before=snapshot(protectedFiles(p));
    assert.notEqual(uninstall(p).status,0);
    assert.deepEqual(snapshot(protectedFiles(p)),before);
    assert.ok(fs.existsSync(p.script));
    const confirmed=uninstall(p,["/S","--keep-recovery"]);
    assert.equal(confirmed.status,0,confirmed.stderr);
    removed(p); retain();
    documentEscape(p,damage.startsWith("missing")?"UNRECOVERABLE_BINARY_MISSING":
      damage==="unrecoverable archive"?"UNRECOVERABLE":"UNRECOVERABLE_CHECK_FAILED",lang);
  });
}
test("interactive binary-only consent still protects the host if the missing CLI returns during the dialog",async t=>{
  const p=profile();
  install(p);
  const cli=fs.readFileSync(p.cli);
  fs.unlinkSync(p.cli);
  const untouched=snapshot([p.lay.install,p.lay.dshHome]);
  const dlg=openDialog(p);
  t.after(()=>dlg.child.kill());
  dlg.ui("blocked",words.escape);
  fs.writeFileSync(p.cli,cli);
  dlg.ui("toggle",words.escape);
  dlg.ui("accept",words.unrecoverable);
  dlg.ui("accept","Close");
  assert.equal(await dlg.done,0);
  removed(p); documentEscape(p,"UNRECOVERABLE_BINARY_MISSING");
  const record=JSON.parse(fs.readFileSync(path.join(p.lay.state,"uninstall-incomplete.json")));
  assert.equal(record.recheck,"NEEDS_RESTORE");
  assert.equal(record.layout.archivePresent,true);
  assert.deepEqual(snapshot([p.lay.install,p.lay.dshHome]),untouched);
});
test("uninstall preserves an unknown file nested inside the installation",()=>{
  const p=prepare("official");
  const file=path.join(p.dir,"resources","operator.bin");
  const bytes=Buffer.from([0,255,17,91,0]);
  fs.writeFileSync(file,bytes);
  assert.equal(uninstall(p).status,0);
  assert.deepEqual(fs.readFileSync(file),bytes);
  assert.equal(fs.existsSync(p.exe),false);
});
