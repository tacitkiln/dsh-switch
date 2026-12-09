"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { stat,isFile,fail,readJsonStrict,writeJsonAtomic,retain } = require("./atomic-fs.cjs");
const { inspectProvenance,checkUpdate } = require("./provenance.cjs");
const { sameHost } = require("./fingerprint.cjs");
const { profileStatus,assertBuildUserAreaAllowed } = require("./plugin.cjs");
const { fuseStatus } = require("./config.cjs");
const { validateImage } = require("./guard.cjs");
const { matchInputs } = require("../build/build.cjs");
const ops = ["switch-official","switch-purged","adopt-official","adopt-patched","publish-image","rollback-to-official","corrupt-recovery"];
function readIntents(lay) {
  return {
    journal:readJsonStrict(lay.journal,j=>j?.schema === 2 && ops.includes(j.op) &&
      (j.op === "corrupt-recovery" ? typeof j.corruptRef === "string" && /^(?:desired|journal)\.json\.corrupt-[\w-]+$/.test(j.corruptRef) :
        typeof j.installExe === "string" && typeof j.vaultRoot === "string")),
    desired:readJsonStrict(lay.desired,d=>["official","purged"].includes(d?.mode))
  };
}
function newJournal(lay,op,fields = {}) {
  const journal = {schema:2,txId:randomUUID(),op,installExe:lay.exe,vaultRoot:lay.vaultRoot,at:new Date().toISOString(),...fields};
  writeJsonAtomic(lay.journal,journal);
  return journal;
}
function prepareIntents(lay) {
  const intents = readIntents(lay);
  const entries = Object.entries(intents);
  if (entries.some(([,r])=>r.kind === "transient_io")) fail("INTENT_RETRY");
  const previous = intents.journal.data;
  function checkBinding(journal) {
    if (!journal) return;
    if ((journal.installExe !== undefined && journal.installExe !== lay.exe) ||
        (journal.vaultRoot !== undefined && journal.vaultRoot !== lay.vaultRoot)) fail("JOURNAL_INVALID");
    if (journal.op === "corrupt-recovery" && !isFile(path.join(lay.state,journal.corruptRef))) fail("JOURNAL_INVALID");
  }
  checkBinding(previous);
  const created = new Set();
  for (const [key,r] of entries) {
    if (r.kind !== "corrupt") continue;
    const name = key+".json.corrupt-"+Date.now()+"-"+randomUUID();
    const backup = path.join(lay.state,name);
    fs.copyFileSync(lay[key],backup,fs.constants.COPYFILE_EXCL);
    const fd = fs.openSync(backup,"r+");
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (!isFile(backup)) fail("JOURNAL_INVALID");
    const recovery = {target:"official",corruptRef:name};
    if (previous?.substep) recovery.substep = previous.substep;
    newJournal(lay,"corrupt-recovery",recovery);
    created.add(name);
  }
  if (created.size) retain(lay.state,/^(?:desired|journal)\.json\.corrupt-/,Math.max(2,created.size),created);
  const current = readIntents(lay);
  if (Object.values(current).some(r=>r.kind === "transient_io")) fail("INTENT_RETRY");
  if (current.journal.kind === "corrupt" ||
      (current.journal.kind === "missing" && entries.some(([key,r])=>r.kind === "corrupt" || (key === "journal" && r.kind === "ok")))) {
    fail("JOURNAL_INVALID");
  }
  checkBinding(current.journal.data);
  return current.journal.data;
}
function assertOfficialCommitted(lay, inspectedProof, memo, obs = {}) {
  if (!isFile(lay.asar) || stat(lay.gate) || stat(lay.asarOff)) fail("OFFICIAL_LAYOUT_INVALID");
  const proof = inspectedProof ?? inspectProvenance(lay,{memo});
  if (!proof.bound || proof.needsConfirmation || proof.level === "unverified_blocked") fail("PROVENANCE_UNVERIFIED");
  checkUpdate(lay,proof,false);
  const profile = obs.profile ??= profileStatus(lay);
  if (profile.code) fail(profile.code);
  if (!["off","pristine"].includes(profile.status)) fail("PROFILE_NOT_OFF");
}
function assertPurgedReady(lay, inspectedProof, memo, obs = {}) {
  if (stat(lay.asar) || !isFile(lay.asarOff) || !stat(lay.gate)?.isDirectory() || !isFile(lay.gateManifest)) fail("PATCHED_LAYOUT_INVALID");
  const manifest = (obs.manifest ?? readJsonStrict(lay.gateManifest)).data;
  if (manifest?.schema?.major !== 2) fail("IMAGE_DIRTY");
  const proof = inspectedProof ?? inspectProvenance(lay,{memo});
  if (!proof.bound || proof.needsConfirmation || !sameHost(manifest.source,proof.source)) fail("HOST_CHANGED");
  obs.gateChecked = false;
  validateImage(lay.gate,manifest,true);
  obs.gateChecked = true;
  checkUpdate(lay,proof,true);
  const profile = obs.profile ??= profileStatus(lay);
  if (profile.code) fail(profile.code);
  if (profile.status !== "on" || profile.name !== manifest.extension.package) fail("PROFILE_NOT_ON");
  return manifest;
}
function inspect(lay,options = {},obs = {}) {
  const gate = !!stat(lay.gate), on = isFile(lay.asar), off = !!stat(lay.asarOff);
  const manifest = obs.manifest = readJsonStrict(lay.gateManifest);
  obs.gate = gate;
  const proof = inspectProvenance(lay,options);
  const blockers = [];
  const block = (code,params={})=>blockers.push({code,params});
  const layoutConflict = gate && on && manifest.kind !== "missing";
  let state;
  let layoutClean = false;
  if (!proof.scan.candidates.length && !on && !off) state="NO_ASAR";
  else if (gate && manifest.kind === "missing") state="FOREIGN";
  else if (layoutConflict) { state="STALE"; block("GATE_ASAR_CONFLICT"); }
  else if (gate && off && manifest.kind === "ok") {
    try { assertPurgedReady(lay,proof,options.memo,obs); state="PURGED"; layoutClean=true; }
    catch (e) { state="STALE"; block(e.code ?? "IMAGE_DIRTY"); }
  } else if (gate) state = proof.scan.candidates.length ? "STALE" : "NO_ASAR";
  else if (on || off) {
    state="OFFICIAL";
    if (on && off) block("EXTRA_ASAR_OFF_PRESENT");
    else if (!on) block("ASAR_NOT_RESTORED");
    else layoutClean=true;
  } else state="NO_ASAR";
  if (proof.level === "unverified_blocked") block(proof.code);
  if (proof.needsConfirmation) block("PROVENANCE_CONFIRMATION_REQUIRED");
  const profile = obs.profile ??= profileStatus(lay);
  if (profile.status === "unknown") block(profile.code);
  let inputMatch;
  if (state === "PURGED") {
    inputMatch=obs.inputMatch=matchInputs(manifest.data,lay);
    if (!inputMatch.match) block("EXTENSION_INPUT_CHANGED");
  }
  const intents = readIntents(lay);
  if (intents.journal.kind === "ok") state = intents.journal.data.op === "publish-image" ? "BUILDING" : "SWITCHING";
  if (Object.values(intents).some(r=>["transient_io","corrupt"].includes(r.kind))) {state="SWITCHING";block("INTENT_REVIEW");}
  let canLaunchOfficial = state==="OFFICIAL" && layoutClean && !blockers.length;
  if (canLaunchOfficial && proof.bound) {
    try { assertOfficialCommitted(lay,proof,options.memo,obs); } catch(e) { canLaunchOfficial=false;block(e.code); }
  } else if (!["pristine","off"].includes(profile.status)) canLaunchOfficial=false;
  let canBuild = true;
  try { assertBuildUserAreaAllowed(lay.dshHome); } catch(e) { canBuild=false;block(e.code,e.params); }
  if (fuseStatus(lay.exe,options.memo) !== "allowed") {canBuild=false;block("HOST_FUSE_BLOCKED");}
  return { state,proof,inputMatch,readiness:{canLaunchOfficial,canLaunchPatched:state==="PURGED" && canBuild && !blockers.length,
    canAdopt:proof.level!=="unverified_blocked" && profile.status!=="unknown",layoutClean,layoutConflict,provenanceLevel:proof.level,blockers} };
}
function commit(lay,mode,memo) {
  if (mode === "official") assertOfficialCommitted(lay,undefined,memo);
  else assertPurgedReady(lay,undefined,memo);
  writeJsonAtomic(lay.desired,{mode});
  fs.rmSync(lay.journal,{force:true});
}
module.exports = { readIntents,newJournal,prepareIntents,assertOfficialCommitted,assertPurgedReady,inspect,commit };

