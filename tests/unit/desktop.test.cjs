"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { eventReader, launchSpec } = require("../../src/main/runner.cjs");
const { available, isVerifiedLaunch } = require("../../src/main/actions.cjs");
const { externalLink, checkUpdate } = require("../../src/main/update-check.cjs");
const { desktopState } = require("../../src/main/desktop-state.cjs");
const { fixture } = require("../lib/engine-fixture.cjs");
const terminal = { type: "result", ok: true, requestedAction: "doctor", finalState: "OFFICIAL",
  launched: false, rolledBack: false, code: null, params: {}, data: null };
const line = row => JSON.stringify(row) + "\n";

test("desktop runner streams split UTF-8 and waits for a matching terminal status", () => {
  const warnings = [], read = eventReader("doctor", row => warnings.push(row));
  const warning = { type: "warn", code: "USER_AREA_NOTICE", params: { entry: "caf\u00e9" } };
  for (const byte of Buffer.from(line(warning) + line(terminal))) read.feed(Buffer.from([byte]));
  assert.deepEqual(read.finish(0), terminal);
  assert.deepEqual(warnings, [warning]);
  const failed = eventReader("doctor");
  failed.feed(Buffer.from(line({ ...terminal, ok: false, code: "ENGINE_FAILURE" })));
  assert.equal(failed.finish(1).code, "ENGINE_FAILURE");
});

test("truncated, malformed, duplicate, extra, mismatched and unsuccessful streams fail closed", () => {
  for (const [text, code] of [
    ["", 0], [line(terminal).trimEnd(), 0], [line(terminal) + "\n", 0], [line(terminal) + line(terminal), 0],
    ["invalid\n", 0], [line({ type: "progress" }), 0], [line({ ...terminal, rolledBack: 0 }), 0],
    [line({ ...terminal, requestedAction: "start-official" }), 0], [line(terminal), 1], [line(terminal), null],
    [line({ type: "progress", stage: "inspect" }), 0], [Buffer.from([0xff, 10]), 0]
  ]) {
    const read = eventReader("doctor");
    assert.throws(() => { read.feed(Buffer.from(text)); read.finish(code); }, { code: "ENGINE_PROTOCOL_INVALID" });
  }
});

test("runtime selection scopes the Electron switch and transaction variables to their proper child", () => {
  const { cfg } = fixture();
  const bundled = path.join(path.dirname(cfg.exe), "resources/runtime/primary-runtime/dependencies/node/bin/node.exe");
  const env = { ELECTRON_RUN_AS_NODE: "old", DSH_SWITCH_TX_TOKEN: "private" };
  const options = { action: "build", cli: "cli.cjs", runtime: "switch.exe", exe: cfg.exe, stateRoot: cfg.stateRoot, env };
  assert.equal(launchSpec(options).env.ELECTRON_RUN_AS_NODE, "1");
  fs.mkdirSync(path.dirname(bundled), { recursive: true }); fs.writeFileSync(bundled, "fixture");
  const build = launchSpec(options);
  assert.equal(build.command, bundled); assert.deepEqual(build.env, {});
  const doctor = launchSpec({ ...options, action: "doctor" });
  assert.equal(doctor.command, "switch.exe"); assert.ok(doctor.args.includes("--read-only"));
  assert.deepEqual(env, { ELECTRON_RUN_AS_NODE: "old", DSH_SWITCH_TX_TOKEN: "private" });
});

test("mode eligibility preserves adoption, changed-input rebuilds and independent Official recovery", () => {
  const status = { readiness: { canLaunchOfficial: false, canLaunchPatched: false, canAdopt: true, blockers: [] } };
  for (const code of ["USER_AREA_BLOCKED", "HOST_FUSE_BLOCKED", "USER_AREA_UNVERIFIED"]) {
    status.readiness.blockers = [{ code }];
    assert.equal(available("official", status, true), true);
    assert.equal(available("patched", status, true), false);
    assert.equal(available("rescue", status, true), true);
  }
  status.readiness.blockers = [{ code: "EXTENSION_INPUT_CHANGED" }];
  assert.equal(available("patched", status, true), true);
  status.readiness.canAdopt = false;
  assert.equal(available("official", status, true), false);
  status.readiness.canLaunchOfficial = true;
  assert.equal(available("official", status, true), true);
  assert.equal(available("rescue", null, true), true);
  assert.equal(available("rescue", null, false), false);
});

test("auto-close accepts only a clean verified launch in the requested mode", () => {
  const official = { ok: true, launched: true, finalState: "OFFICIAL", code: null };
  const patched = { ...official, finalState: "PURGED", code: "LAUNCHED_VERIFIED", warnings: [] };
  for (const [name, success] of [["official", official], ["patched", patched]]) {
    assert.equal(isVerifiedLaunch(name, success), true);
    for (const change of [{ ok: false }, { launched: false }, { rolledBack: true },
      { warnings: [{ code: "USER_AREA_NOTICE" }] }, { code: "ALREADY_RUNNING_UNVERIFIED" }, { code: "UNVERIFIED_RUNNING" }]) {
      assert.equal(isVerifiedLaunch(name, { ...success, ...change }), false);
    }
  }
  assert.equal(isVerifiedLaunch("patched", { ...patched, code: null }), false);
  assert.equal(isVerifiedLaunch("patched", { ...patched, finalState: "OFFICIAL" }), false);
  assert.equal(isVerifiedLaunch("official", patched), false);
  assert.equal(isVerifiedLaunch("rescue", official), false);
});

test("manual release checks use the configured repository and ignore response-supplied links", async () => {
  const unexpected = () => assert.fail("Unexpected transport call");
  assert.deepEqual(await checkUpdate("1.0.0", null, unexpected), { status: "unconfigured" });
  assert.equal(externalLink("reference"), null);
  assert.equal(externalLink("repository"), "https://github.com/tacitkiln/dsh-switch");
  assert.equal(externalLink("release"), "https://github.com/tacitkiln/dsh-switch/releases");
  for (const slug of ["a/../b", "a@b/c", "https://github.com/a/b", "a/b?x", "a/b/c", "a/%2f"]) {
    await assert.rejects(checkUpdate("1.0.0", slug, unexpected));
    assert.equal(externalLink("release", { release: slug }), null);
    assert.equal(externalLink("repository", { release: slug }), null);
  }
  const cfg = { release: "test-owner/test-repo" };
  assert.equal(externalLink("release", cfg), "https://github.com/test-owner/test-repo/releases");
  assert.equal(externalLink("repository", cfg), "https://github.com/test-owner/test-repo");
  for (const [tag, status] of [["v1.10.0", "available"], ["1.2.0", "current"], ["0.99.0", "current"]]) {
    assert.equal((await checkUpdate("1.2.0", cfg.release, url => {
      assert.equal(url.href, "https://api.github.com/repos/test-owner/test-repo/releases/latest");
      return { tag_name: tag, html_url: "https://example.invalid" };
    })).status, status);
  }
  assert.deepEqual(await checkUpdate("1.0.0", cfg.release, () => null), { status: "noRelease" });
  await assert.rejects(checkUpdate("1.0.0", cfg.release, () => ({ tag_name: "bad" })));
});

test("Tools surfaces real active and cached drift, protected storage and extension identity", async () => {
  const { cfg, lay, call } = fixture("community");
  const dir = path.join(lay.vaultRoot, "quarantine");
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, "original"), "keep");
  await call("adopt", { mode: "patched" });
  const info = await desktopState(cfg, true);
  assert.equal(info.quarantine, 4);
  assert.equal(info.extensions.length, 1);
  assert.equal(info.drift[0].patch_id, "subtitle");
  assert.equal(info.trend.current, 1);
  await call("rescue"); await call("prune");
  const cached = await desktopState(cfg, true);
  assert.equal(cached.cached, true); assert.ok(cached.images > 0);
  assert.equal(cached.quarantine, 4);
  assert.deepEqual(cached.drift, info.drift);
});
