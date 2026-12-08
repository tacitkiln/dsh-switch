"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { assertBuildUserAreaAllowed } = require("../../src/engine/core/plugin.cjs");
const { syntheticHost } = require("../lib/fixtures.cjs");

test("an empty synthetic user area is inspected without creating state", () => {
  const { root } = syntheticHost();
  const fresh = path.join(root, "fresh-home");
  assert.deepEqual(assertBuildUserAreaAllowed(fresh), { warnings: [] });
  assert.equal(fs.existsSync(fresh), false);
});

test("both protected markers refuse a build, including a package in a sibling profile", t => {
  const read = t.mock.method(fs, "readFileSync");
  for (const [parts, entry] of [
    [[".agent-presets", "liangshen"], "liangshen"],
    [["profiles", "sibling", "node_modules", "@earendil-works", "pi-ai"], "pi-ai"]
  ]) {
    const { dshHome } = syntheticHost();
    const dir = path.join(dshHome, ...parts);
    fs.mkdirSync(dir, { recursive: true });
    const count = read.mock.callCount();
    assert.throws(() => assertBuildUserAreaAllowed(dshHome), { code: "USER_AREA_BLOCKED", params: { entry } });
    assert.equal(read.mock.callCount(), count);
    assert.deepEqual(fs.readdirSync(dir), []);
  }
});

test("both warning-only markers are reported without reading or modifying their contents", t => {
  const { dshHome } = syntheticHost();
  fs.mkdirSync(path.join(dshHome, ".agent-presets", "unrestricted"), { recursive: true });
  fs.writeFileSync(path.join(dshHome, "prompt-inject.md"), "Synthetic marker.\n");
  const read = t.mock.method(fs, "readFileSync", () => assert.fail("Unexpected content read"));
  assert.deepEqual(assertBuildUserAreaAllowed(dshHome).warnings, [
    { code: "USER_AREA_NOTICE", params: { entry: "prompt-inject.md" } },
    { code: "USER_AREA_NOTICE", params: { entry: ".agent-presets/unrestricted" } }
  ]);
  assert.equal(read.mock.callCount(), 0);
});

test("a failed profile scan blocks the build without treating an unreadable directory as absent", t => {
  const { dshHome } = syntheticHost();
  t.mock.method(fs, "readdirSync", () => { throw Object.assign(new Error("Busy"), { code: "EBUSY" }); });
  assert.throws(() => assertBuildUserAreaAllowed(dshHome), { code: "USER_AREA_UNVERIFIED" });
});
