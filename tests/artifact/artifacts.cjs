"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync, spawn } = require("node:child_process");
const { syntheticHost } = require("../lib/fixtures.cjs");
const { saveConfig } = require("../../src/engine/core/config.cjs");
const { layout } = require("../../src/engine/core/layout.cjs");
const { decodeEvents } = require("../../src/engine/core/events.cjs");
const root = fs.realpathSync(process.env.DSH_SWITCH_TEST_ROOT);
assert.equal(path.dirname(process.env.USERPROFILE),root);
const project = path.resolve(__dirname,"../.."), version = require("../../package.json").version;
const dist = path.join(root,"distribution");
const zip = path.join(dist,"DSH-Switch-" + version + "-win-x64-portable.zip");
const setup = path.join(dist,"DSH-Switch-Setup-" + version + "-win-x64.exe");
const unpacked = path.join(dist,"win-unpacked");
const languages = ["en","es","fr","ru","zh-CN"];
const ps = path.join(process.env.SystemRoot,"System32/WindowsPowerShell/v1.0/powershell.exe");
function run(exe, args, env, timeout = 120000) {
  const p = spawnSync(exe,args,{cwd:root,env,timeout,windowsHide:true,encoding:"utf8"});
  if (p.error) throw p.error;
  assert.notEqual(p.status,null,exe + " terminated: " + p.signal);
  return p;
}
function success(p) { assert.equal(p.status,0,p.stdout + p.stderr); return p.stdout; }
function profile() {
  const home = fs.mkdtempSync(path.join(root,"profile-"));
  const env = {...process.env,DSH_SWITCH_TEST_ROOT:home};
  delete env.NODE_OPTIONS;
  for (const key of Object.keys(env)) if (key.toUpperCase()==="DSH_SWITCH_PROCESS_QUERY") delete env[key];
  for (const name of ["TEMP","TMP","USERPROFILE","LOCALAPPDATA","APPDATA","ProgramData","DSH_HOME"]) {
    env[name] = path.join(home,name.toLowerCase());
    fs.mkdirSync(env[name]);
  }
  env.HOME = env.USERPROFILE;
  fs.writeFileSync(path.join(home,"private-profile.marker"),"1");
  const cfg = syntheticHost({},home);
  cfg.stateRoot = path.join(env.LOCALAPPDATA,"DSH Switch");
  saveConfig(cfg);
  const lay = layout(cfg);
  const dir = path.join(env.LOCALAPPDATA,"Programs","DSH Switch");
  return { home,env,cfg,lay,dir,exe:path.join(dir,"DSH Switch.exe"),cli:path.join(dir,"resources/engine/cli.cjs"),
    script:path.join(dir,"Uninstall DSH Switch.ps1"), desktop:path.join(env.USERPROFILE,"Desktop"),
    menu:path.join(env.USERPROFILE,"Start Menu/Programs") };
}
function install(p) {
  // Run a real setup image; the private profile guard must fail closed before registry or shortcut writes.
  success(run(setup,["/S"],p.env,240000));
  assert.ok(fs.statSync(path.join(p.home,"profile.hiv")).size > 0);
  assert.ok(fs.statSync(p.exe).isFile());
}
function uninstall(p,args = ["/S"]) {
  return run(ps,["-NoLogo","-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",p.script,...args],p.env,240000);
}
function engine(p,dir,action,args=[],extra={}) {
  const result=run(path.join(dir,"DSH Switch.exe"),[path.join(dir,"resources/engine/cli.cjs"),action,
    "--json-events","--state-root",p.lay.stateRoot,...args],{...p.env,...extra,ELECTRON_RUN_AS_NODE:"1"});
  return decodeEvents(result.stdout,result.status);
}
function compile(p,name,source,target="exe") {
  const compiler=path.join(process.env.SystemRoot,"Microsoft.NET/Framework64/v4.0.30319/csc.exe");
  const exe=path.join(p.home,name+".exe");
  success(run(compiler,["/nologo","/optimize+","/target:"+target,"/out:"+exe,path.join(__dirname,source)],p.env));
  return exe;
}
function snapshot(dirs) {
  const items = [];
  function visit(file) {
    const st=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
    if (!st) return;
    items.push([file,st.mtimeNs.toString(),st.ctimeNs.toString(),st.isFile() ?
      crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") : "dir"]);
    if (st.isDirectory()) for (const name of fs.readdirSync(file).sort()) visit(path.join(file,name));
  }
  dirs.forEach(visit);
  return items;
}
async function waitFor(fn) {
  const until=Date.now()+20000;
  while (Date.now()<until) { if (fn()) return; await new Promise(resolve=>setTimeout(resolve,50)); }
  throw Error("Timed out waiting for fixture evidence");
}
function openDialog(p) {
  const helper=compile(p,"dialog","Dialog.cs");
  const copy=path.join(p.home,"uninstall-ui.exe");
  fs.copyFileSync(path.join(p.dir,"resources/uninstall.nsis"),copy);
  const child=spawn(copy,["_?="+p.dir],{env:p.env,cwd:p.home,windowsHide:false,stdio:"ignore",windowsVerbatimArguments:true});
  const limit=setTimeout(()=>child.kill(),95000);
  const done=new Promise((resolve,reject)=>{child.once("error",reject);child.once("exit",resolve);})
    .finally(()=>clearTimeout(limit));
  return { child,done, ui:(...args)=>success(run(helper,[String(child.pid),...args],p.env,60000)) };
}
module.exports={root,project,unpacked,zip,setup,languages,ps,run,success,profile,install,uninstall,engine,compile,snapshot,waitFor,openDialog};
