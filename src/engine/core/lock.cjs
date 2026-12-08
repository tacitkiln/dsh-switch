"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { ensureDir, fail, stat, readJsonStrict, writeJsonAtomic } = require("./atomic-fs.cjs");
const { pidAlive } = require("./process.cjs");

function acquire(state, action, alive = pidAlive) {
  ensureDir(state);
  const lock = path.join(state,"lock"), reclaim = lock + ".reclaim";
  const owner = {pid:process.pid,ownerId:randomUUID(),startedAt:Date.now(),action};
  const tmp = path.join(state,"lock.tmp-" + owner.pid + "-" + owner.ownerId);
  writeJsonAtomic(tmp,owner);
  function link(dest) {
    try { fs.linkSync(tmp,dest); return true; }
    catch (e) { if (e.code === "EEXIST") return false; throw e; }
  }
  function deadOwner(file) {
    const entry = stat(file);
    const record = readJsonStrict(file).data;
    if (!entry?.isFile() || !record?.ownerId || !Number.isFinite(record.startedAt) ||
        Date.now()-record.startedAt < 1000 || alive(record.pid) !== false) fail("LOCK_BUSY");
    return { ino:entry.ino,ownerId:record.ownerId };
  }
  function reclaimDeadOwner(file) {
    const observed = deadOwner(file);
    const guard = file+".reclaim";
    if (!link(guard)) {
      // A reclaimer can itself crash while holding its short-lived guard.
      reclaimDeadOwner(guard);
      if (!link(guard)) fail("LOCK_BUSY");
    }
    try {
      const current = deadOwner(file);
      if (current.ino !== observed.ino || current.ownerId !== observed.ownerId) fail("LOCK_BUSY");
      try { fs.unlinkSync(file); }
      catch (e) { if (e.code === "ENOENT") fail("LOCK_BUSY"); throw e; }
    } finally {
      try { fs.unlinkSync(guard); }
      catch (e) { if (e.code !== "ENOENT") throw e; }
    }
  }
  try {
    if (stat(reclaim)) reclaimDeadOwner(reclaim);
    if (!link(lock)) {
      reclaimDeadOwner(lock);
      if (!link(lock)) fail("LOCK_BUSY");
    }
    return { ...owner,release() {
      if (readJsonStrict(lock).data?.ownerId === owner.ownerId) fs.unlinkSync(lock);
    }};
  } finally { try { fs.unlinkSync(tmp); } catch (e) { if (e.code !== "ENOENT") throw e; } }
}
function assertAuthority(state, token, pid, alive = pidAlive) {
  const record = readJsonStrict(path.join(state,"lock")).data;
  if (!token || record?.ownerId !== token || record.pid !== Number(pid) || alive(record.pid) !== true) fail("TX_OWNER_LOST");
}
module.exports = { acquire, assertAuthority };

