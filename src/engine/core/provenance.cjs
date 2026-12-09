"use strict";
const path = require("node:path");
const { moveExclusive } = require("./win-helper.cjs");
const { inspectArchive } = require("./asar.cjs");
const { inspectHandoff } = require("./handoff.cjs");
const { hostIdentity, sameHost, identityKey } = require("./fingerprint.cjs");
const { fail, readJsonStrict, stat, isFile, writeJsonAtomic } = require("./atomic-fs.cjs");

function inspectProvenance(lay, options = {}) {
  const scan = inspectHandoff(lay, options);
  const blocked = reason => ({ level:"unverified_blocked", ...reason, scan });
  if (scan.status === "waiting") return blocked({code:"HANDOFF_ACTIVE"});
  const record = readJsonStrict(lay.provenance,b => typeof b?.installExe === "string" &&
    ["installer_verified","local_baseline_verified","user_confirmed_local"].includes(b.level) &&
    typeof b.updateYmlPresent === "boolean" &&
    ["asar_sha256","exe_sha256","unpacked_sha256"].every(k=>/^[a-f0-9]{64}$/.test(b.source?.[k])));
  if (["corrupt","transient_io"].includes(record.kind)) return blocked({code:"PROVENANCE_UNREADABLE"});
  let candidates = scan.candidates;
  const known = record.data?.installExe === lay.exe ? record.data : null;
  let extra;
  if (known && candidates.length === 2 && [lay.asar,lay.asarOff].every(p=>candidates.includes(p)) &&
      sameHost(hostIdentity(lay.asar,lay,options.memo),known.source)) {
    extra = lay.asarOff;
    candidates = [lay.asar];
  }
  if (scan.invalid.length || candidates.length !== 1)
    return blocked(candidates.length ? {code:"ARCHIVE_AMBIGUOUS"} : {code:"ARCHIVE_MISSING"});
  const archive = candidates[0];
  let source, cacheKey;
  try {
    cacheKey = identityKey(archive,lay);
    if (options.useCache && known?.cacheKey === cacheKey) source = known.source;
    else {
      inspectArchive(archive,lay.unpacked);
      source = hostIdentity(archive,lay,options.memo);
      if (identityKey(archive,lay) !== cacheKey) return blocked({code:"HOST_CHANGED"});
    }
  } catch (error) {
    return blocked(error.code && !error.syscall && !error.code.startsWith("ERR_")
      ? {code:error.code} : {code:"PROVENANCE_UNREADABLE"});
  }
  const bound = !!known && sameHost(known.source,source);
  let level = "user_confirmed_local";
  if (bound) level = known.level;
  else if (scan.status !== "abandoned" && (archive === lay.asar || scan.handoff_digest_matched)) level = "local_baseline_verified";
  const needsConfirmation = (level === "user_confirmed_local" && !bound) || scan.status === "abandoned";
  return { level, source, cacheKey, archive, extra, needsConfirmation, scan, bound,
    updateYmlPresent: bound ? known.updateYmlPresent : !!(stat(lay.updateYml) || stat(lay.updateYmlOff)) };
}
function qualify(lay,proof,confirmation) {
  if (proof.level === "unverified_blocked") fail(proof.code);
  if (proof.needsConfirmation && confirmation !== proof.source.asar_sha256) fail("PROVENANCE_CONFIRMATION_REQUIRED");
  return { installExe:lay.exe, source:proof.source, cacheKey:proof.cacheKey, level:proof.level, updateYmlPresent:proof.updateYmlPresent };
}
function recordBaseline(lay,record) { writeJsonAtomic(lay.provenance,record); }
function checkUpdate(lay, baseline, paused) {
  const on = isFile(lay.updateYml), off = isFile(lay.updateYmlOff);
  if (paused ? stat(lay.updateYml) || (!!baseline.updateYmlPresent !== off) || (!!stat(lay.updateYmlOff) !== off) :
    stat(lay.updateYmlOff) || (!!baseline.updateYmlPresent !== on) || (!!stat(lay.updateYml) !== on)) fail("UPDATE_CHANNEL_CONFLICT");
}
function setUpdate(lay,baseline,paused) {
  const from = paused ? lay.updateYml : lay.updateYmlOff, to = paused ? lay.updateYmlOff : lay.updateYml;
  if (stat(from)) {
    if (!isFile(from) || stat(to)) fail("UPDATE_CHANNEL_CONFLICT");
    moveExclusive(from,to);
  }
  checkUpdate(lay,baseline,paused);
}
module.exports = { inspectProvenance, qualify, recordBaseline, checkUpdate, setUpdate };

