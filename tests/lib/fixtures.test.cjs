"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const { spawnSync } = require("node:child_process");
const { archiveBytes } = require("./asar-pack.cjs");
const { syntheticHost, syntheticExtension } = require("./fixtures.cjs");
const { extractArchive } = require("../../src/engine/core/asar.cjs");
const { importsIn, localeLeaves, verifyDictionaries, verifyUserData } = require("../../scripts/check-compliance.cjs");

const root = process.env.DSH_SWITCH_TEST_ROOT;

test("home, application data, working directory and temporary files are isolated", () => {
  assert.equal(process.cwd(), root);
  const directories = [os.tmpdir(), os.homedir(), process.env.DSH_HOME, process.env.LOCALAPPDATA];
  for (const dir of directories) {
    assert.equal(path.dirname(dir), root);
    assert.ok(fs.lstatSync(dir).isDirectory());
  }
});

test("write interception checks lexical escapes, numeric open flags and link sources", async () => {
  const outside = path.join(root, "..", "outside-" + process.pid);
  assert.throws(() => fs.writeFileSync(outside, "x"), { code: "TEST_BOUNDARY" });
  assert.throws(() => fs.openSync(outside, fs.constants.O_CREAT | fs.constants.O_WRONLY),
    { code: "TEST_BOUNDARY" });
  assert.throws(() => fs.linkSync(outside, path.join(root, "link")), { code: "TEST_BOUNDARY" });
  await assert.rejects(async () => fs.promises.rename(outside, path.join(root, "copy")),
    { code: "TEST_BOUNDARY" });
  assert.equal(fs.existsSync(outside), false);
});

for (const lookup of ["realpathSync", "statSync"]) {
  test("write guard validates the parent when a lock disappears during " + lookup, t => {
    const dir = fs.mkdtempSync(path.join(root, "guard-race-"));
    const lock = path.join(dir, "lock.reclaim"), owner = path.join(dir, "owner");
    fs.writeFileSync(lock, "stale");
    fs.writeFileSync(owner, "successor");
    let removed = false, checkedParent = false;
    for (const name of ["realpathSync", "statSync"]) {
      const original = fs[name];
      t.mock.method(fs, name, (file, ...args) => {
        if (name === lookup && file === lock && !removed) {
          removed = true;
          fs.unlinkSync(lock);
        }
        if (name === "realpathSync" && file === dir) checkedParent = true;
        return original(file, ...args);
      });
    }
    if (lookup === "realpathSync") fs.linkSync(owner, lock);
    else fs.writeFileSync(lock, "successor");
    assert.ok(removed && checkedParent);
    assert.equal(fs.readFileSync(lock, "utf8"), "successor");
  });
}

test("write guard refuses an unresolved junction even when its parent is allowed", () => {
  const dir = fs.mkdtempSync(path.join(root, "guard-junction-"));
  const target = path.join(dir, "target"), junction = path.join(dir, "junction");
  fs.mkdirSync(target);
  fs.symlinkSync(target, junction, "junction");
  fs.rmdirSync(target);
  assert.throws(() => fs.mkdirSync(path.join(junction, "child")), { code: "TEST_BOUNDARY" });
});

test("synthetic archives use aligned offsets, independent bytes and separate unpacked data", () => {
  const a = syntheticHost();
  const b = syntheticHost();
  const bytes = fs.readFileSync(a.asar);
  const jsonLength = bytes.readUInt32LE(12);
  const header = JSON.parse(bytes.toString("utf8", 16, 16 + jsonLength));
  const dataOffset = 8 + bytes.readUInt32LE(4);
  const entry = header.files.lib.files["main.cjs"];
  const start = dataOffset + Number(entry.offset);
  assert.equal(dataOffset % 4, 0);
  assert.equal(bytes.subarray(start, start + entry.size).toString(), "module.exports = 7;\n");
  assert.equal(header.files.lib.files["alias.cjs"].link, "lib/main.cjs");
  assert.equal(fs.statSync(path.join(a.unpacked, "native.node")).size, header.files["native.node"].size);
  fs.writeFileSync(b.asar, "changed");
  assert.deepEqual(fs.readFileSync(a.asar), bytes);
  const duplicate = '{"files":{"x":{"size":1},"x":{"size":2}}}';
  assert.equal(archiveBytes(duplicate).toString("utf8", 16, 16 + duplicate.length), duplicate);
});

test("three synthetic extension fixtures expose the expected static layouts", () => {
  for (const branch of ["community", "fixed", "plus"]) {
    const { profileDir } = syntheticHost();
    const dir = syntheticExtension(profileDir, branch);
    const metadata = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    assert.equal(metadata.type, "module");
    assert.match(metadata.name, /^dsh-purge(-[a-z0-9._-]+)?$/i);
    assert.equal(metadata.name, "dsh-purge-fixture-" + branch);
    const core = fs.readFileSync(path.join(dir, "lib", "core.js"), "utf8");
    assert.match(core, /export function applyPatches/);
    assert.equal(core.includes("export const ALL_PATCHES"), branch !== "community");
    assert.equal(fs.existsSync(path.join(dir, "lib", "patches", "index.mjs")), branch === "community");
  }
});

test("each fixture edits a staged title, reports a missing subtitle and preserves official bytes", async () => {
  for (const branch of ["community", "fixed", "plus"]) {
    const host = syntheticHost();
    const original = fs.readFileSync(host.asar);
    const image = path.join(host.root, "stage");
    extractArchive(host.asar, host.unpacked, image);
    const dir = syntheticExtension(host.profileDir, branch);
    assert.throws(() => require.resolve("fixture-title/package.json", { paths: [dir] }),
      { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
    assert.equal(path.basename(require.resolve("fixture-title", { paths: [dir] })), "title.mjs");
    const core = await import(pathToFileURL(path.join(dir, "lib", "core.js")).href);
    const declared = core.ALL_PATCHES ?? (await import(pathToFileURL(path.join(dir, "lib", "patches", "index.mjs")).href)).ALL_PATCHES;
    const rows = core.applyPatches(image);
    assert.deepEqual(rows, [
      { patch_id: "title", status: "applied" },
      { patch_id: "subtitle", status: "missing_file", missing: 1 }
    ]);
    assert.equal(declared.find(p => p.patch_id === "subtitle").optional, branch === "plus");
    assert.equal(core.summarizeApplyReport(rows, declared).failed.length, 0);
    assert.equal(fs.readFileSync(path.join(image, "ui", "title.txt"), "utf8"), "Custom fixture title\n");
    assert.equal(core.applyPatches(image)[0].status, "already");
    fs.writeFileSync(path.join(image, "ui", "title.txt"), "Changed fixture input");
    const failed = core.summarizeApplyReport(core.applyPatches(image), declared).failed;
    assert.deepEqual(failed, [{ patch_id: "title", status: "pattern_not_found" }]);
    assert.deepEqual(fs.readFileSync(host.asar), original);
  }
});

test("a future fixture can omit the optional report summarizer", async () => {
  const { profileDir } = syntheticHost();
  const dir = syntheticExtension(profileDir, "fixed", { summary: false });
  const core = await import(pathToFileURL(path.join(dir, "lib", "core.js")).href);
  assert.equal(typeof core.applyPatches, "function");
  assert.ok(Array.isArray(core.ALL_PATCHES));
  assert.equal(core.summarizeApplyReport, undefined);
});

test("append-only launch probe distinguishes launches and records only selected environment fields", () => {
  const probe = path.join(__dirname, "spawn-probe.cjs");
  for (const arg of ["one", "two"]) {
    const child = spawnSync(process.execPath, ["--require", path.join(__dirname, "fs-guard.cjs"), probe, arg], {
      env: { ...process.env, SAMPLE_PRIVATE_TOKEN: "private-fixture" }, windowsHide: true
    });
    assert.equal(child.status, 0, child.stderr?.toString());
  }
  const log = fs.readFileSync(path.join(root, "launches.ndjson"), "utf8");
  const records = log.trimEnd().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(records.map(record => record.args), [["one"], ["two"]]);
  assert.equal(records[0].env.DSH_HOME, process.env.DSH_HOME);
  assert.doesNotMatch(log, /private-fixture/);
});

test("static import checks detect third-party specifiers and reject opaque calls", () => {
  assert.deepEqual(importsIn('const p = require("fs-extra"); import "side-effect";'),
    ["fs-extra", "side-effect"]);
  assert.deepEqual(importsIn('import fs from "node:fs";'), ["node:fs"]);
  assert.throws(() => importsIn("require(dynamicName)"), /specifier/);
});

test("only the materializer can use explicit search roots for dynamic metadata resolution", () => {
  const build = "src/engine/build/build.cjs";
  const resolve = 'require.resolve(dep + "/package.json", { paths: [fromDir, profileDir] });';
  assert.deepEqual(importsIn(resolve, build), []);
  assert.deepEqual(importsIn("require.resolve(dep, { paths });", build), []);
  assert.throws(() => importsIn(resolve, "src/engine/cli.cjs"), /specifier/);
  assert.throws(() => importsIn("require.resolve(dep);", build), /specifier/);
  assert.throws(() => importsIn("require(require.resolve(dep, { paths }));", build), /specifier/);
  assert.deepEqual(importsIn('require.resolve("engine-dependency");', build), ["engine-dependency"]);
});

test("only the staged child may import either contract entry by file URL", () => {
  const child = "src/engine/build/staged-child.cjs";
  const good = 'import(pathToFileURL(path.join(pluginDir, "lib", "core.js")).href)';
  assert.deepEqual(importsIn(good, child), []);
  assert.deepEqual(importsIn(good.replace('"core.js"', '"patches","index.mjs"'), child), []);
  for (const bad of [
    good.replace("core.js", "../outside.js"), good.replace("core.js", "another.js"),
    good.replace("pluginDir", "userChoice"), "import(arbitraryURL)", "import(\nuserChoice\n)"
  ]) assert.throws(() => importsIn(bad, child), /specifier/);
  assert.throws(() => importsIn(good, "src/engine/core/asar.cjs"), /specifier/);
  assert.deepEqual(importsIn('/* require("unused") */ const s = \'import("unused")\';'), []);
  assert.deepEqual(importsIn('export { title } from "external"; module.require("another");'), ["external", "another"]);
});

test("the userData gate rejects initialization after the single-instance lock", () => {
  const name = 'app.setName("DSH Switch");';
  const setup = 'app.setPath("userData", path.join(stateRoot, "electron-userdata"));';
  const lock = "app.requestSingleInstanceLock();";
  verifyUserData([name, setup, lock].join("\n"));
  assert.throws(() => verifyUserData([name, lock, setup].join("\n")), /ordered/);
  assert.throws(() => verifyUserData([name, setup.replace("electron-userdata", "DeepSeek Harness"), lock].join("\n")),
    /assignment/);
});

test("dictionary checks catch missing translations, altered parameters and unused codes", () => {
  const dir = fs.mkdtempSync(path.join(root, "dictionary-"));
  const message = { title: "File is busy", body: "Reading {file} failed.", action: "Retry." };
  const document = { errors: { FILE_BUSY: message } };
  const save = (language, data) => fs.writeFileSync(path.join(dir, language + ".json"), JSON.stringify(data));
  for (const lang of ["en", "es", "fr", "ru", "zh-CN"]) save(lang, document);
  verifyDictionaries(dir, new Set(["FILE_BUSY"]));
  assert.deepEqual(localeLeaves(message).body, ["{file}"]);
  assert.throws(() => verifyDictionaries(dir, new Set()), /catalog mismatch/);
  save("ru", { errors: { FILE_BUSY: { ...message, body: "Reading failed." } } });
  assert.throws(() => verifyDictionaries(dir, new Set(["FILE_BUSY"])), /ru/);
  fs.unlinkSync(path.join(dir, "ru.json"));
  assert.throws(() => verifyDictionaries(dir, new Set(["FILE_BUSY"])));
});
