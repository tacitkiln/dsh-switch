"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { stat,isFile,ensureDir,readJsonStrict,moveAside,fail } = require("../core/atomic-fs.cjs");
const { assertBuildUserAreaAllowed,setActivation,profileStatus,siblingWarnings } = require("../core/plugin.cjs");
const { inspectHandoff } = require("../core/handoff.cjs");
const { inspectProvenance,qualify,recordBaseline,setUpdate } = require("../core/provenance.cjs");
const { newJournal,commit,assertPurgedReady } = require("../core/state.cjs");
const { sameHost } = require("../core/fingerprint.cjs");
const { fuseStatus } = require("../core/config.cjs");
const { manifestName } = require("../core/guard.cjs");
const { moveExclusive } = require("../core/win-helper.cjs");
const { validatePaths,buildImage,requireBuildExtension,matchInputs,recoverPublish,verified } = require("./build.cjs");

function quiescent(ctx) {
  ctx.assertOwner();
  const pids = ctx.running(ctx.lay.exe);
  if (!Array.isArray(pids) || pids.length) fail("DSH_NOT_STOPPED");
  if (inspectHandoff(ctx.lay).status === "waiting") fail("HANDOFF_ACTIVE");
}
function protectGate(lay) {
  if (!stat(lay.gate)) return;
  const manifest = readJsonStrict(lay.gateManifest).data;
  if (/^purged-[a-f0-9]{12,64}$/.test(manifest?.imageId) && verified(lay.gate)) {
    const images = path.join(lay.vaultRoot,"images");
    ensureDir(images);
    const target = path.join(images,manifest.imageId);
    if (!stat(target)) { moveExclusive(lay.gate,target); return; }
  }
  moveAside(lay.gate,path.join(lay.vaultRoot,"quarantine"),"adopted-legacy");
}
function official(ctx,options = {},candidate) {
  const { lay } = ctx;
  const proof = inspectProvenance(lay,{memo:ctx.memo});
  const baseline = qualify(lay,proof,options.confirmation);
  if (candidate?.sha256 !== undefined && candidate.sha256 !== proof.source.asar_sha256) fail("HOST_CHANGED");
  const profile = profileStatus(lay);
  if (profile.status === "unknown") fail(profile.code);
  const warnings = siblingWarnings(lay);
  quiescent(ctx);
  if (!options.resume) newJournal(lay,"adopt-official",{candidate:{path:proof.archive,sha256:proof.source.asar_sha256}});
  recordBaseline(lay,baseline);
  protectGate(lay);
  if (proof.extra) moveAside(proof.extra,path.join(lay.vaultRoot,"quarantine"),"purge-residue");
  if (proof.archive !== lay.asar) {
    if (stat(lay.asar)) fail("OFFICIAL_LAYOUT_INVALID");
    moveExclusive(proof.archive,lay.asar);
  }
  setUpdate(lay,baseline,false);
  setActivation(lay,null);
  if (proof.scan.status === "abandoned") {
    moveAside(path.join(lay.resources,"app.asar.purge-handoff.json"),path.join(lay.vaultRoot,"quarantine"),"purge-residue");
  }
  commit(lay,"official",ctx.memo);
  return {ok:true,finalState:"OFFICIAL",warnings};
}
function patched(ctx,options = {}) {
  const {lay} = ctx;
  const area = assertBuildUserAreaAllowed(lay.dshHome);
  if (fuseStatus(lay.exe,ctx.memo) !== "allowed") fail("HOST_FUSE_BLOCKED");
  const proof = inspectProvenance(lay,{memo:ctx.memo});
  const baseline = qualify(lay,proof,options.confirmation);
  const profile = profileStatus(lay);
  if (profile.status === "unknown") fail(profile.code);
  quiescent(ctx);
  if (!options.forceBuild && stat(lay.gateManifest)) {
    let current;
    try {
      current = assertPurgedReady(lay,undefined,ctx.memo);
    } catch (e) { if (e.code === "TAMPERED") throw e; }
    if (current && matchInputs(current,lay).match) {
      if (readJsonStrict(lay.desired).data?.mode !== "purged") {
        newJournal(lay,"switch-purged");
        commit(lay,"purged",ctx.memo);
      }
      return {ok:true,imageId:current.imageId,finalState:"PURGED",warnings:area.warnings};
    }
  }
  let image;
  const images = path.join(lay.vaultRoot,"images");
  if (!options.forceBuild && stat(images)?.isDirectory()) {
    for (const id of fs.readdirSync(images).filter(id=>/^purged-[a-f0-9]{12,64}$/.test(id))) {
      const target = path.join(images,id), manifest = readJsonStrict(path.join(target,manifestName)).data;
      if (manifest?.imageId === id && sameHost(manifest.source,proof.source) && matchInputs(manifest,lay).match && verified(target)) {
        image = {imageId:id,target,manifest}; break;
      }
    }
  }
  if (!image) requireBuildExtension(lay.profileDir);
  newJournal(lay,"adopt-patched",{candidate:{path:proof.archive,sha256:proof.source.asar_sha256}});
  image ??= buildImage(ctx,proof);
  const fresh = inspectProvenance(lay,{memo:ctx.memo});
  if (!sameHost(fresh.source,proof.source)) fail("HOST_CHANGED");
  assertBuildUserAreaAllowed(lay.dshHome);
  quiescent(ctx);
  recordBaseline(lay,baseline);
  protectGate(lay);
  if (proof.extra) moveAside(proof.extra,path.join(lay.vaultRoot,"quarantine"),"purge-residue");
  if (proof.archive !== lay.asarOff) {
    if (stat(lay.asarOff)) fail("PATCHED_LAYOUT_INVALID");
    moveExclusive(proof.archive,lay.asarOff);
  }
  moveExclusive(image.target,lay.gate);
  setUpdate(lay,baseline,true);
  setActivation(lay,image.manifest.extension.package);
  if (proof.scan.status === "abandoned") moveAside(path.join(lay.resources,"app.asar.purge-handoff.json"),path.join(lay.vaultRoot,"quarantine"),"purge-residue");
  commit(lay,"purged",ctx.memo);
  return {ok:true,finalState:"PURGED",imageId:image.imageId,warnings:area.warnings};
}
function repair(ctx,journal,options={}) {
  if (journal?.candidate && Object.hasOwn(journal.candidate,"sha256")) {
    const proof = inspectProvenance(ctx.lay,{memo:ctx.memo});
    if (!proof.source || proof.source.asar_sha256 !== journal.candidate.sha256) fail("HOST_CHANGED");
  }
  if (journal?.substep) {
    quiescent(ctx);
    const s = journal.substep;
    validatePaths(ctx.lay,s);
    const active = readJsonStrict(ctx.lay.gateManifest).data;
    if (!(s.committed && active?.imageId === s.imageId && verified(ctx.lay.gate,s.expectedFinalSha256))) recoverPublish(ctx.lay,journal);
  }
  const result = official(ctx,{...options,resume:!!journal},journal?.candidate);
  if (journal?.op === "corrupt-recovery") return {...result,ok:false,code:"NEEDS_USER_REVIEW"};
  return result;
}
module.exports = { quiescent,official,patched,repair };

