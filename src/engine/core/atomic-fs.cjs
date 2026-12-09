"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function fail(code, params = {}) {
  throw Object.assign(new Error(code), { code, params });
}
const delayWord = new Int32Array(new SharedArrayBuffer(4));
function retryTransient(fn, { delays = [25, 50, 100, 200, 400], allowNotEmpty = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    try { return fn(); } catch (error) {
      if (attempt >= delays.length || (!["EBUSY","EPERM","EACCES"].includes(error.code) &&
          !(allowNotEmpty && error.code === "ENOTEMPTY"))) throw error;
      Atomics.wait(delayWord, 0, 0, delays[attempt]);
    }
  }
}
function stat(file) { return fs.lstatSync(file, { throwIfNoEntry: false }); }
function isFile(file) { return stat(file)?.isFile() === true; }
function ensureDir(dir) {
  let existing = path.resolve(dir);
  while (!stat(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
  if (!stat(existing)?.isDirectory() || path.relative(fs.realpathSync(existing), existing)) fail("UNSAFE_PATH");
  fs.mkdirSync(dir, { recursive: true });
  if (!stat(dir).isDirectory() || path.relative(fs.realpathSync(dir), path.resolve(dir))) fail("UNSAFE_PATH");
}
function readJsonStrict(file, valid = () => true) {
  let raw;
  try {
    if (!isFile(file)) return stat(file) ? { kind: "transient_io", rawError: "UNSAFE_PATH" } : { kind: "missing" };
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    return error.code === "ENOENT" ? { kind: "missing" } : { kind: "transient_io", rawError: error.code };
  }
  try {
    const data = JSON.parse(raw.replace(/^\uFEFF/, ""));
    if (!valid(data)) throw new Error("Invalid schema");
    return { kind: "ok", data };
  } catch (error) { return { kind: "corrupt", rawError: error.message }; }
}
function writeAtomic(file, data) {
  ensureDir(path.dirname(file));
  const tmp = file + ".tmp-" + randomUUID();
  const bytes = Buffer.from(data);
  const fd = fs.openSync(tmp, "wx", 0o600);
  try {
    try {
      let offset = 0;
      while (offset < bytes.length) {
        const n = fs.writeSync(fd, bytes, offset, bytes.length - offset);
        if (!n) fail("WRITE_INCOMPLETE");
        offset += n;
      }
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    retryTransient(() => fs.renameSync(tmp, file));
  } finally { try { retryTransient(() => fs.rmSync(tmp, { force: true })); } catch {} }
}
function writeJsonAtomic(file, data) { writeAtomic(file, JSON.stringify(data, null, 2) + "\n"); }
function bounded(text, limit) {
  const buffer = Buffer.from(text);
  if (buffer.length <= limit) return text;
  let end = limit;
  while (end && (buffer[end] & 0xc0) === 0x80) end--;
  return buffer.toString("utf8", 0, end);
}
function appendLog(file, text) {
  ensureDir(path.dirname(file));
  const line = bounded(String(text).replace(/[\r\n]+/g, " "), 4095) + "\n";
  if ((stat(file)?.size ?? 0) + Buffer.byteLength(line) > 512 * 1024) {
    if (isFile(file + ".1")) retryTransient(() => fs.renameSync(file + ".1", file + ".2"));
    if (isFile(file)) retryTransient(() => fs.renameSync(file, file + ".1"));
  }
  fs.appendFileSync(file, line);
}
function retain(dir, prefix, count, keep = new Set()) {
  const matches = name => prefix instanceof RegExp ? prefix.test(name) : name.startsWith(prefix);
  const files = fs.readdirSync(dir).filter(matches).map(name => ({ name, info: stat(path.join(dir, name)) }))
    .filter(row => row.info?.isFile()).sort((a,b) => b.info.mtimeMs - a.info.mtimeMs || (a.name < b.name ? 1 : -1))
    .map(row => row.name);
  let slots = Math.max(0, count - files.filter(name => keep.has(name)).length);
  for (const name of files) if (!keep.has(name) && slots-- <= 0) retryTransient(() => fs.unlinkSync(path.join(dir, name)));
}
function snapshot(dir, prefix, data, cap, count) {
  let value = JSON.stringify(data);
  if (Buffer.byteLength(value) > cap) value = JSON.stringify({ truncated: true });
  const name = prefix + Date.now() + "-" + randomUUID() + ".json";
  writeAtomic(path.join(dir, name), value);
  retain(dir, prefix, count, new Set([name]));
}
function moveAside(source, dir, prefix) {
  ensureDir(dir);
  const target = path.join(dir, prefix + "-" + Date.now() + "-" + randomUUID());
  retryTransient(() => fs.renameSync(source, target));
  return target;
}
module.exports = { retryTransient, fail, stat, isFile, ensureDir, readJsonStrict, writeAtomic, writeJsonAtomic, bounded, appendLog, retain, snapshot, moveAside };

