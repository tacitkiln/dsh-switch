"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { inspectHeader } = require("./asar.cjs");
const { sha256 } = require("./fingerprint.cjs");
const { readJsonStrict, stat } = require("./atomic-fs.cjs");
const { pidAlive } = require("./process.cjs");
const terminal = new Set(["complete","failed","expired","already_unsealed"]);

function scanEntries(lay) {
  const candidates = [], invalid = [];
  for (const name of fs.readdirSync(lay.resources).sort()) {
    if (name.toLowerCase() === "default_app.asar") continue;
    if (/(?:\.purge-handoff\.json|\.rename-pending|\.log|\.tmp)$/i.test(name)) continue;
    const file = path.join(lay.resources,name);
    const st = stat(file);
    if (!st) return null;
    if (!st.isFile()) {
      if (/^app\.asar(?:$|[.-])/i.test(name) && name !== "app.asar.unpacked") invalid.push(file);
      continue;
    }
    const fd = fs.openSync(file,"r"), head = Buffer.alloc(4);
    try { fs.readSync(fd,head,0,4,0); } finally { fs.closeSync(fd); }
    if (head.readUInt32LE() !== 4 && !/^app\.asar(?:$|[.-])/i.test(name)) continue;
    try { inspectHeader(file); candidates.push(file); }
    catch { invalid.push(file); }
  }
  return { candidates, invalid };
}
function enumerate(lay) {
  for (let attempt=0; attempt<2; attempt++) {
    try {
      const entries = scanEntries(lay);
      if (entries) return entries;
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  return {candidates:[],invalid:[],status:"waiting"};
}
function inspectHandoff(lay,{alive = pidAlive, now = Date.now()} = {}) {
  const file = path.join(lay.resources,"app.asar.purge-handoff.json");
  const pending = path.join(lay.resources,"app.asar.rename-pending");
  const r = readJsonStrict(file);
  const scan = enumerate(lay);
  const result = { status:"idle", ...scan, handoff_digest_matched:false };
  if (scan.status==="waiting") return result;
  if (r.kind === "missing" && !stat(pending)) return result;
  if (r.kind !== "ok" || !r.data || typeof r.data !== "object") return {...result,status:"waiting"};
  const h = r.data;
  if (stat(pending)) {
    try {
      const token = readJsonStrict(pending).data?.token ?? fs.readFileSync(pending,"utf8").trim();
      if (!token || h.token !== token || !terminal.has(h.phase)) return {...result,status:"waiting"};
    } catch (error) { if (error.code!=="ENOENT") throw error; }
  }
  const living = alive(h.helperPid ?? h.pid);
  if (!terminal.has(h.phase)) {
    const start = typeof h.startedAt === "number" ? h.startedAt : Date.parse(h.startedAt);
    const age = now - (Number.isFinite(start) ? start : stat(file)?.mtimeMs);
    return {...result,status:living === false && age > 120000 ? "abandoned" : "waiting"};
  }
  if (h.phase === "already_unsealed") return living === false ? {...result,...enumerate(lay)} : {...result,status:"waiting"};
  if (h.phase === "complete" && typeof h.backup === "string") {
    const backup = path.resolve(lay.resources,h.backup);
    if (scan.candidates.includes(backup) && sha256(backup) === String(h.archive_sha256).toLowerCase()) {
      result.handoff_digest_matched = true;
    }
  }
  return result;
}
module.exports = { enumerate, inspectHandoff };

