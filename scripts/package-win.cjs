"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const scratch = path.join(root, ".scratch");
fs.mkdirSync(scratch, { recursive: true });
if (fs.realpathSync(scratch) !== path.join(fs.realpathSync(root), ".scratch")) throw Error("Invalid build scratch");
const session = fs.mkdtempSync(path.join(scratch, "package-"));
const env = { ...process.env };
for (const name of ["TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "ProgramData", "DSH_HOME"]) {
  env[name] = path.join(session, name.toLowerCase());
  fs.mkdirSync(env[name], { recursive: true });
}
env.HOME = env.USERPROFILE;
env.ELECTRON_BUILDER_CACHE = path.join(scratch, "builder-cache");
env.ELECTRON_BUILDER_COMPRESSION_LEVEL ??= "3";
env.npm_config_cache = path.join(scratch, "npm-cache");
env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
env.DSH_PACKAGE_SESSION = session;
delete env.NODE_OPTIONS;
const compiler = path.join(env.SystemRoot, "Microsoft.NET/Framework64/v4.0.30319/csc.exe");
function run(exe, args) {
  const p = spawnSync(exe, args, { cwd: root, env, stdio: "inherit", windowsHide: true });
  if (p.error) throw p.error;
  if (p.status !== 0) throw Error(path.basename(exe) + " failed: " + p.status);
}
let preserveSession = false;
function publish() {
  const version = require("../package.json").version;
  const names = ["win-unpacked", "DSH-Switch-Setup-" + version + "-win-x64.exe",
    "DSH-Switch-" + version + "-win-x64-portable.zip"];
  const dist = path.join(root,"dist");
  fs.mkdirSync(dist,{recursive:true});
  if (fs.realpathSync(dist) !== dist) throw Error("Invalid artifact destination");
  const changes = [];
  const rollback = path.join(session,"previous");
  fs.mkdirSync(rollback);
  for (const name of names) fs.statSync(path.join(session,"out",name));
  try {
    for (const name of names) {
      const target = path.join(dist,name);
      const change = {name, saved:false, swapped:false};
      changes.push(change);
      if (fs.existsSync(target)) {
        if (fs.realpathSync(target) !== target) throw Error("Linked artifact destination");
        fs.renameSync(target,path.join(rollback,name));
        change.saved = true;
      }
      fs.renameSync(path.join(session,"out",name),target);
      change.swapped = true;
    }
  } catch (error) {
    for (const {name,swapped,saved} of changes.reverse()) {
      try {
        if (swapped) fs.renameSync(path.join(dist,name),path.join(session,"out",name));
        if (saved) fs.renameSync(path.join(rollback,name),path.join(dist,name));
      } catch { preserveSession = true; }
    }
    if (preserveSession) console.error("Incomplete rollback. Backups retained in " + path.basename(session) + "/previous.");
    throw error;
  }
}
try {
  require("./build-native.cjs").compileHelper(path.join(session,"win-helper.exe"),env);
  fs.writeFileSync(path.join(session,"helper-locator.cjs"),[
    '"use strict";', 'const path = require("node:path");',
    'module.exports = { packaged: true, helperPath: () => path.resolve(__dirname, "../win-helper.exe") };', ""
  ].join("\n"));
  run(compiler, ["/debug-", "/nologo", "/target:exe", "/platform:x64", "/optimize+",
    "/reference:System.Web.Extensions.dll", "/reference:System.Runtime.Serialization.dll",
    "/out:" + path.join(session, "Gate.exe"), path.join(root,"installer","Gate.cs")]);
  const translations = [];
  for (const [lang, id] of Object.entries({ en:1033, "zh-CN":2052, fr:1036, ru:1049, es:3082 })) {
    const dict = require(path.join(root, "locales", lang + ".json")).installer;
    for (const [key, value] of Object.entries(dict)) {
      if (!/^[a-zA-Z]+$/.test(key) || /["$\r\n]/.test(value)) throw Error("Invalid installer string " + key);
      translations.push("LangString dsh_" + key + " " + id + ' "' + value + '"');
    }
  }
  fs.writeFileSync(path.join(session, "strings.nsh"), "\ufeff" + translations.join("\r\n"));
  run(process.execPath, [require.resolve("electron-builder/cli.js"), "--config", "scripts/builder.cjs",
    "--win", "nsis", "zip", "--x64", "--publish", "never"]);
  publish();
} finally {
  if (path.dirname(fs.realpathSync(session)) !== scratch) throw Error("Unexpected build cleanup target");
  if (!preserveSession) fs.rmSync(session, { recursive: true, force: true });
}
