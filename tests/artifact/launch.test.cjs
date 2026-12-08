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
