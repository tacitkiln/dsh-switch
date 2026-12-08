"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { syntheticHost, syntheticExtension } = require("../lib/fixtures.cjs");
const { saveConfig } = require("../../src/engine/core/config.cjs");

test("isolated Electron window, preload, localized controls, real engine IPC and recovery", () => {
  const cfg = syntheticHost();
  syntheticExtension(cfg.profileDir, "community");
  const root = process.env.DSH_SWITCH_TEST_ROOT;
  assert.equal(path.dirname(process.env.LOCALAPPDATA), root);
  const stateRoot = path.join(process.env.LOCALAPPDATA, "DSH Switch");
  saveConfig({ exe: cfg.exe, dshHome: cfg.dshHome, stateRoot });
  const childEnv = { ...process.env };
  delete childEnv.NODE_OPTIONS;
  delete childEnv.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(require("electron"), [
    "--disable-crash-reporter", "--user-data-dir=" + path.join(stateRoot, "electron-userdata"),
    path.join(__dirname, "smoke-main.cjs")
  ], { env: childEnv, windowsHide: true, timeout: 100000, encoding: "utf8" });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /DESKTOP_SMOKE_PASS/);
});
