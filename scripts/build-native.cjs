"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { ensureDir } = require("../src/engine/core/atomic-fs.cjs");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const source = path.join(root, "native", "WinHelper.cs");
const devHelper = path.join(root, ".scratch/native/win-helper.exe");

function compileHelper(out = devHelper, env = process.env) {
  ensureDir(path.dirname(out));
  const built = fs.lstatSync(out, { throwIfNoEntry: false });
  if (built?.isFile() && built.size && built.mtimeMs > fs.statSync(source).mtimeMs) return;
  if (built && !built.isFile()) throw new Error("Invalid native helper destination");
  const work = fs.mkdtempSync(path.join(path.dirname(out),"compile-"));
  const temporary = path.join(work,"win-helper.exe");
  const compiler = path.join(env.SystemRoot, "Microsoft.NET/Framework64/v4.0.30319/csc.exe");
  try {
    const result = spawnSync(compiler, ["/nologo", "/target:exe", "/platform:x64", "/optimize+", "/debug-",
      "/reference:System.Web.Extensions.dll", "/out:" + temporary, source],
      { cwd: root, env, windowsHide: true, stdio: "inherit" });
    if (result.error || result.status !== 0) throw new Error("Native helper compilation failed");
    fs.renameSync(temporary,out);
  } finally {
    try { fs.rmSync(temporary,{force:true}); fs.rmdirSync(work); } catch {}
  }
}
if (require.main === module) compileHelper();
module.exports = { compileHelper };
