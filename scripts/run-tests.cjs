"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const project = path.resolve(__dirname, "..");
const suite = process.argv[2];
const inventory = {
  scaffold: ["lib/fixtures.test.cjs"],
  unit: [
    "lib/fixtures.test.cjs", "unit/archive.test.cjs", "unit/user-area.test.cjs", "unit/handoff.test.cjs",
    "unit/build.test.cjs", "unit/profile.test.cjs", "unit/journal.test.cjs",
    "unit/boot.test.cjs", "unit/operations.test.cjs", "unit/identity.test.cjs", "unit/desktop.test.cjs",
    "unit/icon-assets.test.cjs"
  ],
  shell: ["shell/desktop.test.cjs"],
  artifact: [
    "artifact/runtime.test.cjs", "artifact/launch.test.cjs",
    "artifact/packaging.test.cjs", "artifact/uninstall.test.cjs"
  ]
};
if (!Object.hasOwn(inventory, suite)) throw new Error("Unknown test suite");
const files = inventory[suite].map(name => path.join(project, "tests", name));
const missing = files.filter(file => !fs.statSync(file, { throwIfNoEntry: false })?.isFile());
for (const file of missing) console.error("Missing required test file: " + path.relative(project, file));
const present = files.filter(file => !missing.includes(file));
if (!present.length) process.exit(1);

const scratch = path.join(project, ".scratch");
fs.mkdirSync(scratch, { recursive: true });
if (fs.realpathSync(scratch) !== path.join(fs.realpathSync(project), ".scratch")) {
  throw new Error("Test scratch directory resolves outside the project");
}
const root = fs.mkdtempSync(path.join(scratch, suite + "-"));
const env = {};
for (const name of ["SystemRoot", "ComSpec", "PATH", "PATHEXT", "PROCESSOR_ARCHITECTURE"]) {
  if (process.env[name]) env[name] = process.env[name];
}
for (const name of ["TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "ProgramData", "DSH_HOME"]) {
  env[name] = path.join(root, name.toLowerCase());
  fs.mkdirSync(env[name]);
}
env.HOME = env.USERPROFILE;
env.DSH_SWITCH_TEST_ROOT = root;
const guard = path.join(project, "tests", "lib", "fs-guard.cjs");
env.NODE_OPTIONS = '--require "' + guard.replaceAll("\\", "/") + '"';
try {
  if (suite === "artifact") {
    // Native executables do not inherit the Node filesystem guard. Give each
    // run independent distribution copies as well as its own Windows profile.
    const version = require("../package.json").version;
    const copies = path.join(root,"distribution");
    fs.mkdirSync(copies);
    for (const name of ["win-unpacked","DSH-Switch-Setup-"+version+"-win-x64.exe",
      "DSH-Switch-"+version+"-win-x64-portable.zip"]) {
      fs.cpSync(path.join(project,"dist",name),path.join(copies,name),{recursive:true,errorOnExist:true,force:false});
    }
  }
  const result = spawnSync(process.execPath, [
    "--require", guard, "--test", "--test-concurrency=1", "--test-reporter=tap", ...present
  ], { cwd: root, env, windowsHide: true, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  process.stdout.write(result.stdout || "");
  process.stderr.write(result.stderr || "");
  if (result.error) throw result.error;
  const output = result.stdout || "";
  const passes = Number(/^# pass (\d+)$/m.exec(output)?.[1]);
  const unexecuted = /^# (?:skipped|todo|cancelled) [1-9]/m.test(output);
  if (missing.length || result.status !== 0 || !(passes > 0) || unexecuted) process.exitCode = 1;
} finally {
  const actual = fs.realpathSync(root);
  if (actual !== root || path.dirname(actual) !== scratch) throw new Error("Unexpected cleanup target");
  fs.rmSync(actual, { recursive: true, force: true });
}
