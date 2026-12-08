"use strict";
const { stat,readJsonStrict } = require("./atomic-fs.cjs");
const { checkUpdate } = require("./provenance.cjs");
const { sameHost } = require("./fingerprint.cjs");
const { profileStatus } = require("./plugin.cjs");
const { validateImage } = require("./guard.cjs");
const { matchInputs } = require("../build/build.cjs");

// Each result describes observable file, profile or process evidence.
function verification(lay,status,pids) {
  const {proof,readiness} = status;
  const manifest = readJsonStrict(lay.gateManifest).data;
  const gate = !!stat(lay.gate);
  const patched = !!manifest;
  const profile = profileStatus(lay);
  const verdict = yes => yes ? "pass" : "fail";
  const outcome = fn => {
    try { fn(); return "pass"; } catch { return "fail"; }
  };
  const trusted = proof.level !== "unverified_blocked" && !proof.needsConfirmation;
  const assumesOfficial = status.state === "OFFICIAL";
  let profileResult = "unknown";
  if (profile.status !== "unknown") {
    if (assumesOfficial) profileResult = verdict(["pristine","off"].includes(profile.status));
    else if (patched) profileResult = verdict(profile.status === "on" && profile.name === manifest.extension?.package);
  }
  const channel = !trusted ? "unknown" : outcome(()=>checkUpdate(lay,proof,patched));
  return [
    {id:"layout",status:verdict(readiness.layoutClean && !readiness.layoutConflict)},
    {id:"provenance",status:proof.needsConfirmation ? "unknown" : verdict(trusted)},
    {id:"hostIdentity",status:patched ? verdict(sameHost(manifest.source,proof.source)) : gate ? "unknown" : "na"},
    {id:"extensionInputs",status:patched ? verdict(matchInputs(manifest,lay).match) : gate ? "unknown" : "na"},
    {id:"guardAndTree",status:patched ? outcome(()=>validateImage(lay.gate,manifest,true)) : gate ? "unknown" : "na"},
    {id:"profile",status:profileResult},
    {id:"updateChannel",status:channel==="pass" && !proof.updateYmlPresent ? "na" : channel},
    {id:"processVisibility",status:pids===null ? "unknown" : "pass",count:pids?.length ?? null}
  ];
}
module.exports = { verification };

