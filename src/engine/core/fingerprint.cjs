"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function digest(data) { return crypto.createHash("sha256").update(data).digest("hex"); }
function sha256(file) {
  if (!fs.lstatSync(file).isFile()) throw new Error("Expected a regular file");
  const fd = fs.openSync(file, "r");
  const hash = crypto.createHash("sha256");
  const buffer = Buffer.allocUnsafe(128 * 1024);
  try {
    const initial = fs.fstatSync(fd,{bigint:true});
    for (let n; (n = fs.readSync(fd, buffer)) > 0;) hash.update(buffer.subarray(0, n));
    const final = fs.lstatSync(file,{bigint:true});
    if (!final.isFile() || initial.ino !== final.ino || initial.dev !== final.dev ||
        initial.size !== final.size || initial.mtimeNs !== final.mtimeNs || initial.ctimeNs !== final.ctimeNs) {
      throw Object.assign(new Error("Input changed while hashing"),{code:"HOST_CHANGED"});
    }
  } finally { fs.closeSync(fd); }
  return hash.digest("hex");
}
function treeFingerprint(dir, exclude = []) {
  const table = Object.create(null);
  const ignored = new Set(exclude);
  function walk(parent, rel) {
    for (const name of fs.readdirSync(parent).sort()) {
      const file = path.join(parent, name);
      const key = rel ? rel + "/" + name : name;
      if (ignored.has(key)) continue;
      const st = fs.lstatSync(file);
      if (st.isDirectory()) walk(file, key);
      else table[key] = sha256(file);
    }
  }
  if (!fs.lstatSync(dir).isDirectory()) throw new Error("Expected a regular directory");
  walk(dir, "");
  return { table, final_sha256: digest(JSON.stringify(table)) };
}
function hostIdentity(archive, lay) {
  return { asar_sha256: sha256(archive), asar_size: fs.statSync(archive).size,
    exe_sha256: sha256(lay.exe), unpacked_sha256: fs.existsSync(lay.unpacked) ?
      treeFingerprint(lay.unpacked).final_sha256 : digest("{}") };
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
module.exports = { digest, sha256, treeFingerprint, hostIdentity, sameHost, identityKey };

