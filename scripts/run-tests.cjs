"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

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
const tests = path.join(project, "tests");
function discover(dir) {
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry => {
    const file = path.join(dir,entry.name);
    if (entry.isDirectory()) return discover(file);
    return entry.isFile() && entry.name.endsWith(".test.cjs") ? [path.relative(tests,file).split(path.sep).join("/")] : [];
  });
}
const assigned = Object.values(inventory).flat();
const expected = new Set(assigned);
const actualFiles = new Set(discover(tests));
for (const name of new Set([...expected,...actualFiles])) {
  if (!expected.has(name) || !actualFiles.has(name)) throw new Error("Test inventory mismatch: " + name);
  const owners = Object.keys(inventory).filter(group=>inventory[group].includes(name));
  if (assigned.filter(item=>item===name).length !== 1 &&
      !(name === "lib/fixtures.test.cjs" && owners.join(",")==="scaffold,unit" &&
        assigned.filter(item=>item===name).length === 2)) throw new Error("Duplicate suite assignment: " + name);
}
const files = inventory[suite].map(name=>path.join(tests,name));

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
async function run() {
  try {
    if (suite === "unit" || suite === "shell") {
      const helper = path.join(root,"bin","win-helper.exe");
      require("./build-native.cjs").compileHelper(helper,env);
      env.DSH_SWITCH_PROCESS_QUERY = helper;
      if (suite === "shell") {
        // Exercise the normal dev locator after the IPC runner scrubs child overrides.
        const app = path.join(root,"app");
        for (const name of ["src","locales","assets/icons/icon.ico","package.json"]) {
          const to = path.join(app,name);
          fs.mkdirSync(path.dirname(to),{recursive:true});
          fs.cpSync(path.join(project,name),to,{recursive:true});
        }
        fs.mkdirSync(path.join(app,".scratch/native"),{recursive:true});
        fs.copyFileSync(helper,path.join(app,".scratch/native/win-helper.exe"));
      }
    }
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
    const child = spawn(process.execPath, [
      "--require", guard, "--test", "--test-concurrency=1", "--test-reporter=tap", ...files
    ], { cwd: root, env, windowsHide: true, stdio:["ignore","pipe","inherit"] });
    let passes = 0, unexecuted = false, tail = "";
    function line(value) {
      const pass = /^# pass (\d+)$/.exec(value);
      if (pass) passes = Number(pass[1]);
      if (/^# (?:skipped|todo|cancelled) [1-9]/.test(value)) unexecuted = true;
    }
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      process.stdout.write(chunk);
      const lines = (tail+chunk).split(/\r?\n/);
      tail = lines.pop();
      lines.forEach(line);
    });
    const status = await new Promise((resolve,reject)=>{
      child.once("error",reject);
      child.once("close",resolve);
    });
    if (tail) line(tail);
    if (status !== 0 || passes < 1 || unexecuted) process.exitCode = 1;
  } finally {
    const actual = fs.realpathSync(root);
    if (actual !== root || path.dirname(actual) !== scratch) throw new Error("Unexpected cleanup target");
    fs.rmSync(actual, { recursive: true, force: true, maxRetries:5, retryDelay:100 });
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
