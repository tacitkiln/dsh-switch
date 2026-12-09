"use strict";
const test=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {unpacked,profile,compile,engine,waitFor}=require("./artifacts.cjs");
test("packaged start launches a Windows GUI executable with explicit DSH_HOME and without engine authority",async()=>{
  const p=profile(), record=path.join(p.home,"graphical-launch.txt");
  const exe=compile(p,"GraphicalFixture","MockHost.cs","winexe");
  fs.copyFileSync(exe,p.lay.exe);
  const press=engine(p,unpacked,"start",["--mode","official"],{
    DSH_SWITCH_TX_TOKEN:"must-not-survive",DSH_HOME:path.join(p.home,"decoy"),DSHS_LAUNCH_RECORD:record
  });
  assert.equal(press.ok,true,JSON.stringify(press));
  assert.equal(press.launched,true);
  await waitFor(()=>fs.existsSync(record) && fs.readFileSync(record,"utf8").includes(p.cfg.dshHome));
  assert.deepEqual(fs.readFileSync(record,"utf8").trimEnd().split(/\r?\n/),["absent","absent",p.cfg.dshHome]);
});
test("the packaged engine uses its own helper and reports an inconclusive snapshot when it is missing",async()=>{
  const p=profile();
  const {install}=require("./artifacts.cjs");
  install(p);
  fs.copyFileSync(compile(p,"FixtureHost","MockHost.cs","winexe"),p.lay.exe);
  const env={DSH_SWITCH_PROCESS_QUERY:path.join(p.home,"missing-helper.exe")};
  const status=()=>engine(p,p.dir,"status",["--read-only"],env);
  const child=require("node:child_process").spawn(p.lay.exe,[],{env:{...p.env,DSHS_WAIT:"1"},windowsHide:true});
  const {once}=require("node:events");
  const exit=once(child,"exit");
  await once(child,"spawn");
  try { assert.deepEqual(status().running,[child.pid]); }
  finally { if (child.exitCode===null && child.signalCode===null) { child.kill(); await exit; } }
  assert.deepEqual(status().running,[]);
  fs.unlinkSync(path.join(p.dir,"resources/engine/win-helper.exe"));
  assert.equal(status().running,null);
});
