"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { archiveBytes, packFiles } = require("../lib/asar-pack.cjs");
const { syntheticHost } = require("../lib/fixtures.cjs");
const { inspectArchive, extractArchive } = require("../../src/engine/core/asar.cjs");

function hash(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function invalidHeader(header, code = "ASAR_INVALID") {
  const host = syntheticHost();
  const archive = path.join(host.root, "candidate");
  const output = path.join(host.root, "stage");
  fs.writeFileSync(archive, archiveBytes(header));
  const before = hash(archive);
  assert.throws(() => extractArchive(archive, host.unpacked, output), { code });
  assert.equal(fs.existsSync(output), false);
  assert.equal(hash(archive), before);
}

test("inspection and extraction preserve the archive and materialize independent file links", () => {
  const host = syntheticHost();
  const before = hash(host.asar);
  const plan = inspectArchive(host.asar, host.unpacked);
  assert.equal(plan.main, "lib/main.cjs");
  const output = path.join(host.root, "stage");
  assert.equal(extractArchive(host.asar, host.unpacked, output).projected, plan.projected);
  const main = path.join(output, "lib", "main.cjs");
  const alias = path.join(output, "lib", "alias.cjs");
  assert.deepEqual(fs.readFileSync(alias), fs.readFileSync(main));
  assert.ok(fs.lstatSync(alias).isFile());
  fs.writeFileSync(alias, "independent");
  assert.equal(fs.readFileSync(main, "utf8"), "module.exports = 7;\n");
  assert.equal(fs.readFileSync(path.join(output, "native.node"), "utf8"), "fixture");
  assert.throws(() => extractArchive(host.asar, host.unpacked, output), { code: "EEXIST" });
  assert.equal(fs.readFileSync(alias, "utf8"), "independent");
  assert.equal(hash(host.asar), before);
});

test("packed ranges reject invalid numbers, unsafe integers and reads beyond EOF", () => {
  for (const entry of [
    { size: 1, offset: "0" }, { size: 0, offset: "1" }, { size: 0, offset: -1 },
    { size: -1, offset: "0" }, { size: 1.5, offset: "0" }, { size: 0, offset: "0x00" },
    { size: 0, offset: "9007199254740992" }, { size: 0, offset: "" }, { size: 1, offset: null }
  ]) invalidHeader({ files: { test: entry } });
});

test("archive names reject traversal, Windows aliases, normalized collisions and raw duplicate keys", () => {
  const file = { size: 0, offset: "0" };
  for (const name of ["..", "/root", "\\root", "x/y", "C:drive", "x\u0000y", "file:stream", "NUL.txt", "file."]) {
    invalidHeader({ files: { [name]: file } });
  }
  invalidHeader({ files: { "main.js": file, "Main.js": file } });
  invalidHeader({ files: { "\u00e9": file, "e\u0301": file } });
  invalidHeader('{"files":{"abc":{"size":0,"offset":"0"},"\\u0061bc":{"size":0,"offset":"0"}}}');
});

test("links reject escaping, absolute, missing, cyclic and directory targets", () => {
  for (const target of ["../outside", "a/../../outside", "..\\outside", "/root", "C:/absolute", "missing"]) {
    invalidHeader({ files: { file: { link: target } } }, "ASAR_LINK_UNRESOLVED");
  }
  invalidHeader({ files: { a: { link: "b" }, b: { link: "a" } } }, "ASAR_LINK_UNRESOLVED");
  invalidHeader({ files: { dir: { files: {} }, alias: { link: "dir" } } }, "ASAR_LINK_UNRESOLVED");
});

test("projected size includes unpacked files and every materialized link", () => {
  invalidHeader({ files: { huge: { unpacked: true, size: 2 * 1024 ** 3 + 1 } } });
  invalidHeader({ files: { big: { unpacked: true, size: 1024 ** 3 }, a: { link: "big" }, b: { link: "a" } } });
});

test("offline unpacked validation rejects extra files, native count changes and packed collisions", () => {
  for (const extra of ["extra.dat", "extra.node", "package.json"]) {
    const h = syntheticHost();
    fs.writeFileSync(path.join(h.unpacked, extra), "");
    assert.throws(() => inspectArchive(h.asar, h.unpacked), { code: "UNPACKED_MISMATCH" });
  }
  const h = syntheticHost();
  const native = path.join(h.unpacked, "native.node");
  fs.writeFileSync(native, "bad size");
  assert.throws(() => inspectArchive(h.asar, h.unpacked), { code: "UNPACKED_MISMATCH" });
  fs.unlinkSync(native);
  assert.throws(() => inspectArchive(h.asar, h.unpacked), { code: "UNPACKED_MISMATCH" });
});

test("unpacked trees reject directory junctions even when the contents match", () => {
  const h = syntheticHost();
  const original = path.join(h.root, "other-tree");
  fs.renameSync(h.unpacked, original);
  fs.symlinkSync(original, h.unpacked, "junction");
  assert.throws(() => inspectArchive(h.asar, h.unpacked), { code: "UNPACKED_MISMATCH" });
});

test("desktop entry and chunk-spanning host injection markers are verified before staging", () => {
  const h = syntheticHost();
  const unpacked = path.join(h.root, "absent");
  const archive = path.join(h.root, "marked");
  packFiles(archive, {
    "package.json": '{"main":"./lib/app.js"}',
    "lib/app.js": " ".repeat(128 * 1024 - 3) + "[dsh-purge]"
  });
  assert.throws(() => inspectArchive(archive, unpacked), { code: "ASAR_INJECTION_MARKER" });
  const incomplete = path.join(h.root, "incomplete");
  packFiles(incomplete, { "package.json": '{"main":"missing.cjs"}' });
  assert.throws(() => inspectArchive(incomplete, unpacked), { code: "ASAR_INVALID" });
});

test("invalid Pickle bounds and truncated headers fail before output creation", () => {
  const h = syntheticHost();
  const original = fs.readFileSync(h.asar);
  for (const [index, value] of [[0, 3], [4, 65 * 1024 ** 2], [8, 1], [12, 0xffffffff]]) {
    const bytes = Buffer.from(original);
    bytes.writeUInt32LE(value, index);
    fs.writeFileSync(h.asar, bytes);
    assert.throws(() => inspectArchive(h.asar, h.unpacked), { code: "ASAR_INVALID" });
  }
  fs.writeFileSync(h.asar, original.subarray(0, 8));
  assert.throws(() => inspectArchive(h.asar, h.unpacked), { code: "ASAR_INVALID" });
});
test("the streaming fuse reader handles offsets on both sides of a chunk boundary",()=>{
  const {exe}=syntheticHost(), memo=new Map();
  const {fuseStatus}=require("../../src/engine/core/config.cjs");
  const marker=Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");
  for (const offset of [131072-32,131072-34,131072-1]) {
    for (const [flag,want] of [[48,"allowed"],[49,"asar_only"]]) {
      const wire=Buffer.concat([Buffer.alloc(offset),marker,Buffer.from([1,6,48,48,48,48,48,flag])]);
      fs.writeFileSync(exe,wire);
      assert.equal(fuseStatus(exe,memo),want);
      fs.appendFileSync(exe,marker);
      assert.equal(fuseStatus(exe,memo),"unknown");
      fs.writeFileSync(exe,wire.subarray(0,-1));
      assert.equal(fuseStatus(exe,memo),"unknown");
    }
  }
});
