"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function digest(data) { return crypto.createHash("sha256").update(data).digest("hex"); }
function statKey(file, st) {
  return [path.resolve(file), st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join("|");
}
function sha256(file, memo) {
  const before = fs.lstatSync(file, { bigint: true });
  if (!before.isFile()) throw new Error("Expected a regular file");
  const key = statKey(file, before);
  if (memo instanceof Map && memo.has(key)) return memo.get(key);
  const fd = fs.openSync(file, "r");
  try {
    const check = st => {
      if (!st?.isFile() || statKey(file, st) !== key) {
        throw Object.assign(new Error("Input changed while hashing"), { code:"HOST_CHANGED" });
      }
    };
    check(fs.fstatSync(fd, { bigint: true }));
    const hash = crypto.createHash("sha256");
    const buffer = Buffer.allocUnsafe(128 * 1024);
    for (let n; (n = fs.readSync(fd, buffer)) > 0;) hash.update(buffer.subarray(0, n));
    check(fs.lstatSync(file, { bigint: true, throwIfNoEntry: false }));
    const value = hash.digest("hex");
    if (memo instanceof Map) memo.set(key, value);
    return value;
  } finally { fs.closeSync(fd); }
}
function treeFingerprint(dir, exclude = [], memo) {
  const table = Object.create(null);
  const ignored = new Set(exclude);
  function walk(parent, rel) {
    for (const name of fs.readdirSync(parent).sort()) {
      const file = path.join(parent, name);
      const key = rel ? rel + "/" + name : name;
      if (ignored.has(key)) continue;
      const st = fs.lstatSync(file);
      if (st.isDirectory()) walk(file, key);
      else table[key] = sha256(file, memo);
    }
  }
  if (!fs.lstatSync(dir).isDirectory()) throw new Error("Expected a regular directory");
  walk(dir, "");
  return { table, final_sha256: digest(JSON.stringify(table)) };
}
function hostIdentity(archive, lay, memo) {
  return { asar_sha256: sha256(archive, memo), asar_size: fs.statSync(archive).size,
    exe_sha256: sha256(lay.exe, memo), unpacked_sha256: fs.existsSync(lay.unpacked) ?
      treeFingerprint(lay.unpacked, [], memo).final_sha256 : digest("{}") };
}
function sameHost(a, b) {
  return ["asar_sha256", "exe_sha256", "unpacked_sha256"].every(key => typeof a?.[key] === "string" && a[key] === b?.[key]);
}
function identityKey(archive,lay) {
  const entries = [];
  function record(file,name) {
    const s = fs.lstatSync(file,{bigint:true});
    if (!s.isFile() && !s.isDirectory()) throw new Error("Unexpected link in host identity");
    entries.push([name,s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs,s.birthtimeNs].map(String));
    if (s.isDirectory()) for (const child of fs.readdirSync(file).sort()) record(path.join(file,child),name+"/"+child);
  }
  record(archive,"archive");
  record(lay.exe,"exe");
  if (fs.lstatSync(lay.unpacked,{throwIfNoEntry:false})) record(lay.unpacked,"unpacked");
  return digest(JSON.stringify(entries));
}
module.exports = { statKey, digest, sha256, treeFingerprint, hostIdentity, sameHost, identityKey };

