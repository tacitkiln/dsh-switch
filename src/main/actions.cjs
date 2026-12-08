"use strict";
function available(action, status, selected) {
  const r = status?.readiness;
  if (action === "rescue") return Boolean(selected);
  if (action === "official") return r?.canLaunchOfficial === true || r?.canAdopt === true;
  if (action === "patched") {
    const blocked = r?.blockers?.some(b => ["USER_AREA_BLOCKED", "USER_AREA_UNVERIFIED", "HOST_FUSE_BLOCKED"].includes(b.code));
    return !blocked && (r?.canLaunchPatched === true || r?.canAdopt === true);
  }
  return false;
}
function isVerifiedLaunch(name, result) {
  if (!result.ok || !result.launched || result.rolledBack || result.warnings?.length) return false;
  if (name === "official") return result.finalState === "OFFICIAL" &&
    !["ALREADY_RUNNING_UNVERIFIED", "UNVERIFIED_RUNNING"].includes(result.code);
  return name === "patched" && result.finalState === "PURGED" && result.code === "LAUNCHED_VERIFIED";
}
module.exports = { available, isVerifiedLaunch };
