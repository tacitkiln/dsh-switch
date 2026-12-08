"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { readJsonStrict,writeJsonAtomic,fail } = require("../core/atomic-fs.cjs");
const { assertBuildUserAreaAllowed } = require("../core/plugin.cjs");
const { assertAuthority } = require("../core/lock.cjs");
function patchKey(id) {
  if (typeof id !== "string" && typeof id !== "number") fail("PATCH_REPORT_INVALID");
  return String(id);
}
function assess(report,patches,summary) {
  if (!Array.isArray(report) || !Array.isArray(patches)) fail("PLUGIN_LOAD_FAILED");
  const declared = new Map(patches.map(p=>[patchKey(p?.id ?? p?.patch_id),p]));
  const rows = new Map(report.map(r=>[patchKey(r?.patch_id ?? r?.id),r]));
  if (rows.size !== report.length || declared.size !== patches.length || [...rows.keys()].some(id=>!declared.has(id))) fail("PATCH_REPORT_INVALID");
  const counts = { applied:0,already:0,disabled:0,na:0,skipped:0 };
  const drift = [];
  if (summary) {
    const result = summary(report,patches);
    if (!Array.isArray(result?.failed) || result.failed.length) fail("PATCH_HARD_FAILURE");
  }
  for (const [id,row] of rows) {
    const patch = declared.get(id);
    if (!summary && !["applied","already","missing_file","skipped","na","off","disabled"].includes(row.status) &&
        !(row.status === "pattern_not_found" && !patch.strictFiles && (patch.optional || patch.layoutSoft))) fail("PATCH_HARD_FAILURE");
    const key = row.status === "off" ? "disabled" : row.status;
    if (Object.hasOwn(counts,key)) counts[key]++;
    if (!patch.optional && (row.status === "missing_file" || row.missing > 0)) {
      drift.push({patch_id:id,name:patch.name ?? id,
        target_files:patch.target_files ?? (patch.file ? [patch.file] : patch.rel ? [patch.rel] : []),
        missing_count:row.missing || 1,expected_anchor_hint:patch.expected_anchor_hint ?? patch.desc ?? ""});
    }
  }
  const eligible = patches.length-counts.disabled-counts.na-counts.skipped;
  if (eligible <= 0 || (counts.applied+counts.already)/eligible < 0.5) fail("PATCH_HIT_RATE_LOW");
  return { declared:patches.length,counts,drift };
}
async function run(job) {
  assertAuthority(job.state,process.env.DSH_SWITCH_TX_TOKEN,process.env.DSH_SWITCH_TX_PARENT_PID);
  assertBuildUserAreaAllowed(job.dshHome);
  delete process.env.DSH_SWITCH_TX_TOKEN;
  delete process.env.DSH_SWITCH_TX_PARENT_PID;
  const pluginDir = path.join(job.stage,"plugin");
  const core = await import(pathToFileURL(path.join(pluginDir,"lib/core.js")).href);
  let patches = core.ALL_PATCHES;
  if (!patches && fs.existsSync(path.join(pluginDir,"lib/patches/index.mjs"))) {
    patches = (await import(pathToFileURL(path.join(pluginDir,"lib/patches/index.mjs")).href)).ALL_PATCHES;
  }
  if (!Array.isArray(patches) || typeof core.applyPatches !== "function") fail("PLUGIN_LOAD_FAILED");
  const appDir = path.join(job.stage,"resources","app");
  const aiBase = path.join(appDir,"dsh","node_modules","@deepseek-ai");
  const target = fs.existsSync(aiBase) ? aiBase : appDir;
  const report = await core.applyPatches(target,undefined,{surface:"desktop"});
  return assess(report,patches,core.summarizeApplyReport);
}
if (require.main === module) {
  const stage = process.cwd();
  const job = readJsonStrict(path.join(stage,"job.json")).data;
  run({...job,stage}).then(data=>writeJsonAtomic(path.join(stage,"result.json"),{data})).catch(error=>{
    writeJsonAtomic(path.join(stage,"result.json"),{code:error.code || "PLUGIN_LOAD_FAILED"});
    process.exitCode=1;
  });
}
module.exports = { assess };

