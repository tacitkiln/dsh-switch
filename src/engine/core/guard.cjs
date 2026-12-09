"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { hostIdentity,sameHost,treeFingerprint,digest } = require("./fingerprint.cjs");
const { retryTransient,isFile,readJsonStrict,appendLog,snapshot,fail } = require("./atomic-fs.cjs");
const { writeReceipt } = require("./receipt.cjs");

const manifestName = "dsh-switch/manifest.json";
const entryMarker = "/* DSH Switch guard v2 */";
function validateImage(app,manifest,runtime=false) {
  if (manifest?.schema?.major !== 2 || !manifest.tree?.table ||
      manifest.final_sha256 !== digest(JSON.stringify(manifest.tree.table)) ||
      manifest.guard?.entry_marker !== entryMarker) fail("IMAGE_DIRTY");
  const rel = manifest.guard.entry;
  if (typeof rel !== "string" || rel.split("/").some(p=>!p || p === "." || p === ".." || /[\\:]/.test(p))) fail("IMAGE_DIRTY");
  const entry = path.join(app,rel);
  retryTransient(() => {
    if (!isFile(entry)) fail("IMAGE_DIRTY");
    const fd = fs.openSync(entry,"r");
    try {
      const bytes = Buffer.allocUnsafe(2048);
      let n = 0;
      while (n < bytes.length) {
        const got = fs.readSync(fd,bytes,n,bytes.length-n,n);
        if (!got) break;
        n += got;
      }
      if (!bytes.toString("utf8",0,n).slice(0,400).includes(entryMarker)) fail("IMAGE_DIRTY");
    } finally { fs.closeSync(fd); }
  });
  let actual;
  try { actual = retryTransient(() => treeFingerprint(app,[manifestName])); }
  catch { fail("TAMPERED"); }
  const original = manifest.tree.table;
  let count = 0;
  for (const [name,hash] of Object.entries(original)) {
    if (actual.table[name] === hash) continue;
    if (!(runtime && actual.table[name] && name === "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js")) fail("TAMPERED");
    count++;
  }
  const added = Object.keys(actual.table).filter(key=>!Object.hasOwn(original,key));
  if (added.length > 300 || added.some(key=>!runtime || !/\.dshpurge\.bak$|(?:^|\/)dsh-purge-[A-Za-z0-9._-]+\.(?:mjs|js)$/.test(key))) fail("TAMPERED");
  return count + added.length;
}
function runGuard(app,exe,env = process.env) {
  const resources = path.dirname(app);
  const manifest = readJsonStrict(path.join(app,manifestName)).data;
  const root = [env.DSH_SWITCH_STATE_ROOT,manifest?.state_root,env.LOCALAPPDATA && path.join(env.LOCALAPPDATA,"DSH Switch")]
    .find(p=>typeof p === "string" && path.isAbsolute(p) && !/^[\\/]{2}/.test(p));
  const state = root && path.join(root,"state");
  let code, count = 0;
  try {
    if (manifest?.schema?.major !== 2) fail("IMAGE_DIRTY");
    const archive = [path.join(resources,"app.asar"),path.join(resources,"app.asar.dshswitch-off")].find(isFile);
    let source;
    try { source = hostIdentity(archive,{exe,unpacked:path.join(resources,"app.asar.unpacked")}); }
    catch { fail("HOST_CHANGED"); }
    if (!sameHost(source,manifest.source)) fail("HOST_CHANGED");
    count = validateImage(app,manifest,true);
  } catch (error) { code = ["TAMPERED","HOST_CHANGED"].includes(error.code) ? error.code : "IMAGE_DIRTY"; }
  const bootId = env.DSH_SWITCH_BOOT_ID || null;
  let imageId = manifest?.imageId;
  if (code && bootId && state) {
    const intent = readJsonStrict(path.join(state,"boot-intent.json")).data;
    if (intent?.boot_id === bootId && intent.installExe === exe) imageId = intent.image_id;
  }
  const receipt = {boot_id:bootId,image_id:imageId ?? null,pid:process.pid,
    status:code ? "REFUSE" : "PASS", code:code ?? null,params:{},runtime_delta_count:count,at:Date.now()};
  if (state) {
    try { writeReceipt(state,receipt); } catch { /* The verdict is independent of storage. */ }
    try {
      const logs = path.join(state,"logs");
      if (code) snapshot(logs,"guard-refused-",receipt,16384,3);
      appendLog(path.join(logs,"guard.log"),JSON.stringify(receipt));
    } catch { /* Receipt storage and log storage degrade independently. */ }
  }
  return receipt;
}
module.exports = { manifestName,entryMarker,validateImage,runGuard };

