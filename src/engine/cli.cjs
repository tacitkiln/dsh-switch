"use strict";
process.noAsar = true;
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { inside,layout,probeVault } = require("./core/layout.cjs");
const { loadConfig,discover } = require("./core/config.cjs");
const { isDshRunning,pidAlive } = require("./core/process.cjs");
const { acquire,assertAuthority } = require("./core/lock.cjs");
const { moveAside,stat,isFile,readJsonStrict,writeJsonAtomic,fail,appendLog } = require("./core/atomic-fs.cjs");
const { inspectProvenance,qualify } = require("./core/provenance.cjs");
const { inspect,prepareIntents,readIntents,newJournal,assertOfficialCommitted,assertPurgedReady } = require("./core/state.cjs");
const { official,patched,repair,quiescent } = require("./build/adopt.cjs");
const { assertBuildUserAreaAllowed,profileStatus } = require("./core/plugin.cjs");
const { beginBoot,consume,waitBoot } = require("./core/receipt.cjs");
const { exportDiagnostics } = require("./diag-export.cjs");
const { buildImage,requireBuildExtension,verified,matchInputs } = require("./build/build.cjs");
const { manifestName } = require("./core/guard.cjs");
const { verification } = require("./core/verification.cjs");
const { digest,sha256 } = require("./core/fingerprint.cjs");

function launch(lay,extra={},spawnChild=spawn) {
  const env={...process.env,DSH_HOME:lay.dshHome};
  for (const key of ["ELECTRON_RUN_AS_NODE","DSH_SWITCH_TX_TOKEN","DSH_SWITCH_TX_PARENT_PID","DSH_SWITCH_BOOT_ID","DSH_SWITCH_STATE_ROOT"]) delete env[key];
  Object.assign(env,extra);
  for (const key of Object.keys(env)) if (key.toUpperCase()==="DSH_SWITCH_PROCESS_QUERY") delete env[key];
  return spawnChild(lay.exe,[],{env,cwd:lay.install,detached:true,stdio:"ignore",windowsHide:false});
}
function spawnGraphical(lay,env) {
  const child=launch(lay,env);
  return new Promise((resolve,reject)=>{
    let exited=false;
    child.once("exit",()=>{exited=true;});
    child.once("error",error=>{exited=true;reject(error);});
    child.ownedAlive=id=>(exited || child.exitCode!==null || child.signalCode!==null) ? false : pidAlive(id);
    child.once("spawn",()=>{child.unref();resolve(child);});
  });
}
function prune(lay) {
  const intents=readIntents(lay);
  if (Object.values(intents).some(r=>["corrupt","transient_io"].includes(r.kind))) fail("INTENT_RETRY");
  const sub=intents.journal.data?.substep;
  const keep=sub ? [sub.targetPath,sub.stagePath,sub.tombstonePath].map(p=>path.resolve(p)) : [];
  const removed=[];
  for (const dir of ["images",".staging"]) {
    const base=path.join(lay.vaultRoot,dir);
    if (!stat(base)?.isDirectory() || path.relative(base,fs.realpathSync(base))) continue;
    for(const name of fs.readdirSync(base)) {
      const target=path.join(base,name);
      if (keep.some(p=>inside(target,p)) || !stat(target)?.isDirectory()) continue;
      if (dir === ".staging") {
        const pid=/^(\d+)-[a-f0-9-]{36}$/.exec(name)?.[1];
        if (!pid || pidAlive(Number(pid)) !== false) continue;
      } else if (/^purged-[a-f0-9]{12,64}$/.test(name)) {
        const m=readJsonStrict(path.join(target,manifestName)).data;
        if (!verified(target) || m?.imageId !== name) continue;
        const inputs=matchInputs(m,lay);
        if (inputs.match || inputs.indeterminate) continue;
      } else {
        const id = /^\.tombstone-[\w-]+-(purged-[a-f0-9]{12,64})$/.exec(name)?.[1];
        if (!id || !verified(target,undefined,id) || !verified(path.join(base,id),undefined,id)) continue;
      }
      fs.rmSync(target,{recursive:true}); removed.push(name);
    }
  }
  return removed;
}
function uninstallCheck(lay,memo) {
  const s=inspect(lay,{memo}), p=profileStatus(lay);
  if (s.proof.level==="unverified_blocked" || s.proof.needsConfirmation || p.status==="unknown") return "UNRECOVERABLE";
  try {assertOfficialCommitted(lay,undefined,memo); if(readIntents(lay).journal.kind==="missing") return "CLEAN_OFFICIAL";} catch {}
  return "NEEDS_RESTORE";
}
// Only discard reproducible, verified images and Switch's own rotated logs.
function removeUninstallCache(lay) {
  const images=path.join(lay.vaultRoot,"images"), logs=path.join(lay.state,"logs");
  for (const dir of [images,logs]) {
    if (!stat(dir)?.isDirectory() || path.relative(dir,fs.realpathSync(dir))) continue;
    for (const name of fs.readdirSync(dir)) {
      const file=path.join(dir,name);
      if (dir===logs && /^(switch|guard)\.log(?:\.[12])?$/.test(name) && isFile(file)) fs.unlinkSync(file);
      if (dir===images && /^purged-[a-f0-9]{12,64}$/.test(name) && stat(file)?.isDirectory() &&
          verified(file,undefined,name)) fs.rmSync(file,{recursive:true});
    }
  }
}
async function execute(action,options={},deps={}) {
  const memo=new Map();
  const cfg=options.cfg ?? loadConfig(options.stateRoot);
  if (!cfg.exe) {
    const candidates=discover(cfg);
    if (action==="uninstall-check" && candidates.length!==1) return {ok:true,data:{classification:"UNRECOVERABLE",reason:"INSTALL_SELECTION_REQUIRED",binding:digest(JSON.stringify(candidates))}};
    if(candidates.length!==1) fail("INSTALL_SELECTION_REQUIRED",{count:candidates.length});
    cfg.exe=candidates[0];
  }
  const lay=layout(cfg);
  if (!isFile(lay.exe) || !stat(lay.resources)?.isDirectory()) {
    if (action==="uninstall-check") return {ok:true,data:{classification:"UNRECOVERABLE",reason:"INSTALL_MISSING",binding:digest(JSON.stringify([lay.exe,lay.dshHome,lay.profileDir]))}};
    fail("INSTALL_MISSING");
  }
  const running=deps.running ?? isDshRunning;
  if (["status","doctor","verify"].includes(action)) {
    const obs={};
    const data=inspect(lay,{memo,useCache:action==="status"},obs);
    const pids=running(lay.exe);
    if (action!=="status") data.checklist=verification(lay,data,pids,obs);
    if (action==="verify" && data.checklist.some(item=>["fail","unknown"].includes(item.status))) {
      return {ok:false,finalState:data.state,code:"VERIFICATION_INCOMPLETE",data};
    }
    return {ok:true,finalState:data.state,data,running:pids};
  }
  if (action==="uninstall-check" || options.uninstallBinding) {
    const binding=digest(JSON.stringify([lay.exe,lay.dshHome,lay.profileDir,sha256(lay.exe,memo)]));
    if (action==="uninstall-check") return {ok:true,data:{classification:uninstallCheck(lay,memo),binding}};
    if (binding!==options.uninstallBinding) fail("HOST_CHANGED");
  }
  if (options.readOnly) fail("READ_ONLY_ACTION");
  const mode=options.mode ?? "keep";
  if (!["keep","official","purged","patched"].includes(mode)) fail("INVALID_ACTION");
  if (action==="export") {
    if (typeof options.output !== "string" || !path.isAbsolute(options.output) ||
        path.extname(options.output).toLowerCase() !== ".zip" ||
        [lay.install,lay.dshHome,lay.stateRoot,lay.vaultRoot].some(dir=>inside(dir,options.output))) fail("EXPORT_PATH_INVALID");
    const catalog=[path.join(__dirname,"../../locales/en.json"),path.join(__dirname,"../locales/en.json")].find(isFile);
    const en=catalog && readJsonStrict(catalog).data;
    exportDiagnostics(options.output,inspect(lay,{memo}),readJsonStrict(lay.gateManifest).data,new Set(Object.keys(en?.errors ?? {})));
    return {ok:true};
  }
  if (!["start","use","adopt","build","repair","rescue","prune","uninstall"].includes(action)) fail("INVALID_ACTION");
  if (action==="use" || action==="adopt") {if(mode==="keep") fail("INVALID_ACTION");}
  if (["purged","patched"].includes(mode) || action==="build") assertBuildUserAreaAllowed(lay.dshHome);
  const proof=inspectProvenance(lay,{memo});
  qualify(lay,proof,options.confirmation);
  const intents=readIntents(lay);
  if (Object.values(intents).some(r=>r.kind==="transient_io")) fail("INTENT_RETRY");
  const pendingBoot=readJsonStrict(lay["boot-intent"]);
  if (pendingBoot.kind==="transient_io") fail("INTENT_RETRY");
  if (action==="start" && pendingBoot.kind!=="missing") {
    const writer=readJsonStrict(path.join(lay.state,"lock")).data;
    const processes=running(lay.exe);
    if ((writer && pidAlive(writer.pid)!==false) || !processes || processes.length) fail("BOOT_IN_PROGRESS");
  }
  const uninstallHandoff=action==="uninstall" && options.internal;
  const inherited=options.internal && (["build","repair"].includes(action) || uninstallHandoff) && process.env.DSH_SWITCH_TX_TOKEN;
  if (uninstallHandoff && (!inherited || !options.uninstallBinding ||
      readJsonStrict(path.join(lay.state,"lock")).data?.action!=="nsis-uninstall")) fail("TX_OWNER_LOST");
  let owner;
  if (inherited) {
    owner={ownerId:inherited,pid:Number(process.env.DSH_SWITCH_TX_PARENT_PID),release(){}};
    assertAuthority(lay.state,owner.ownerId,owner.pid);
  } else owner=acquire(lay.state,action);
  const ctx={memo,lay,running,owner,assertOwner:()=>assertAuthority(lay.state,owner.ownerId,owner.pid),onStage:deps.onStage};
  const spawnHost=deps.spawnHost ?? spawnGraphical;
  try {
    if (action==="prune") {
      quiescent(ctx);
      return {ok:true,data:{removed:prune(lay)}};
    }
    const status=inspect(lay,{memo});
    if (action==="start" && mode==="keep" &&
      (!["OFFICIAL","PURGED"].includes(status.state) || !status.readiness.layoutClean || status.readiness.layoutConflict)) fail("KEEP_NOT_READY");
    const intents=readIntents(lay);
    const pending=readJsonStrict(lay["boot-intent"]);
    if (pending.kind==="transient_io" || Object.values(intents).some(r=>r.kind==="transient_io")) fail("INTENT_RETRY");
    const requestedMode=mode==="keep" ? status.state.toLowerCase() : mode==="patched" ? "purged" : mode;
    const fastLaunch=action==="start" && pending.kind==="missing" && status.state.toLowerCase()===requestedMode &&
      intents.desired.data?.mode===requestedMode && intents.journal.kind==="missing" &&
      (requestedMode==="official" ? status.readiness.canLaunchOfficial : status.readiness.canLaunchPatched);
    if (!fastLaunch) {
      quiescent(ctx);
      probeVault(lay);
    }
    let previous=prepareIntents(lay);
    appendLog(path.join(lay.state,"logs","switch.log"),JSON.stringify({at:Date.now(),action,mode,state:status.state}));
    const validPending = pending.kind==="ok" && pending.data?.installExe===lay.exe &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(pending.data.boot_id);
    if (pending.kind!=="missing" && !validPending) {
      if (action!=="rescue") fail("BOOT_INTENT_INVALID");
      quiescent(ctx);
      qualify(lay,inspectProvenance(lay,{memo}),options.confirmation);
      moveAside(lay["boot-intent"],path.join(lay.vaultRoot,"quarantine"),"boot-intent-corrupt");
    } else if (validPending) {
      quiescent(ctx);
      previous ??= newJournal(lay,"rollback-to-official");
      consume(lay,pending.data);
      const recovered=repair(ctx,previous,options);
      if (!recovered.ok || action==="start") return {code:"BOOT_INTERRUPTED",...recovered,ok:false};
      if (["repair","rescue","uninstall"].includes(action)) {
        if (uninstallHandoff) {
          assertOfficialCommitted(lay,undefined,memo);
          if (options.pruneCache) removeUninstallCache(lay);
        }
        return recovered;
      }
      previous=undefined;
    }
    if ((!inherited && previous) || action==="repair") {
      const result=repair(ctx,previous,options);
      if (!result.ok || action==="repair") return result;
    }
    if (action==="rescue" || action==="uninstall") {
      const result=official(ctx,options);
      const intent=readJsonStrict(lay["boot-intent"]).data;
      if (intent) consume(lay,intent);
      if (uninstallHandoff) {
        assertOfficialCommitted(lay,undefined,memo);
        if (options.pruneCache) removeUninstallCache(lay);
      }
      return result;
    }
    if (action==="build") {
      const verifiedProof=inspectProvenance(lay,{memo});
      qualify(lay,verifiedProof,options.confirmation);
      requireBuildExtension(lay.profileDir);
      if (!previous || !inherited) newJournal(lay,"publish-image");
      const image=buildImage(ctx,verifiedProof);
      return {ok:true,imageId:image.imageId,data:{imageId:image.imageId}};
    }
    const target=requestedMode;
    if (!fastLaunch) ctx.onStage?.(target==="official" ? "restore" : "prepare");
    const result=fastLaunch ? {ok:true,finalState:status.state} :
      target==="official" ? official(ctx,options) : patched(ctx,options);
    if (action!=="start") return result;
    if (target==="official") {
      assertOfficialCommitted(lay,undefined,memo);
      await spawnHost(lay,{});
      return {...result,launched:true};
    }
    const manifest=assertPurgedReady(lay,undefined,memo);
    ctx.onStage?.("boot");
    const intent=beginBoot(lay,manifest.imageId,manifest.source);
    async function restoreAndRelaunch(code = "BOOT_SPAWN_FAILED") {
      const restored=official(ctx,{...options,resume:true});
      try {
        await spawnHost(lay,{});
        return {...restored,ok:false,rolledBack:true,launched:true,code};
      } catch {
        return {...restored,ok:false,rolledBack:true,launched:false,code:"OFFICIAL_LAUNCH_FAILED",params:{cause:code}};
      }
    }
    let child;
    try {child=await spawnHost(lay,{DSH_SWITCH_BOOT_ID:intent.boot_id,DSH_SWITCH_STATE_ROOT:lay.stateRoot});}
    catch {
      newJournal(lay,"rollback-to-official");
      consume(lay,intent);
      return await restoreAndRelaunch();
    }
    const waited=await waitBoot({lay,intent,pid:child.pid,running,ownedAlive:deps.ownedAlive ?? child.ownedAlive ?? pidAlive,
      recordRollback:()=>newJournal(lay,"rollback-to-official"),
      terminate:()=>child.kill(),rollback:restoreAndRelaunch});
    return {...result,...waited};
  } finally {owner.release();}
}
function parseArgs(args) {
  const [action,...rest]=args, options={};
  for (let i=0;i<rest.length;i++) {
    const key=rest[i];
    if(key==="--read-only") options.readOnly=true;
    else if(key==="--internal") options.internal=true;
    else if(key==="--prune-cache" && action==="uninstall") options.pruneCache=true;
    else if(key==="--expected-install" && action==="uninstall" && /^[a-f0-9]{64}$/.test(rest[i+1])) options.uninstallBinding=rest[++i];
    else if(key==="--deep" && action==="doctor") options.deep=true;
    else if(key==="--json-events") continue;
    else if(["--mode","--state-root","--confirm-sha256","--output"].includes(key) && i+1<rest.length) {
      options[{"--mode":"mode","--state-root":"stateRoot","--confirm-sha256":"confirmation","--output":"output"}[key]]=rest[++i];
    } else fail("INVALID_ACTION");
  }
  return {action,options};
}
async function main(args=process.argv.slice(2)) {
  let requestedAction=args[0] ?? "unknown",result;
  const emit=obj=>process.stdout.write(JSON.stringify(obj)+"\n");
  try {
    const {action,options}=parseArgs(args);
    if (action==="start") requestedAction="start-"+(options.mode ?? "keep").replace("patched","purged");
    if (args.includes("--json-events")) emit({type:"progress",stage:"inspect"});
    result=await execute(action,options,{onStage:stage=>{
      if (args.includes("--json-events")) emit({type:"progress",stage});
    }});
    if (args.includes("--json-events")) for(const warning of result.warnings ?? []) emit({type:"warn",...warning});
  } catch(error) {
    result=!error.syscall && /^[A-Z][A-Z0-9_]+$/.test(error.code) && !error.code.startsWith("ERR_")
      ? {ok:false,code:error.code,params:error.params ?? {}}
      : {ok:false,code:"ENGINE_FAILURE",params:{subcode:error.code ?? "UNKNOWN"}};
  }
  emit({type:"result",requestedAction,finalState:null,launched:false,rolledBack:false,code:null,params:{},data:null,...result});
  if (!result.ok) process.exitCode=1;
}
module.exports={execute,launch,uninstallCheck,prune,main};
if (require.main===module) main();

