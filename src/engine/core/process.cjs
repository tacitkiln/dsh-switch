"use strict";
const path = require("node:path");
const { spawnSync } = require("node:child_process");
function powershell(script, env, run = spawnSync) {
  const exe = path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const prelude = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); ";
  const args = ["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(prelude + script,"utf16le").toString("base64")];
  const r = run(exe,args,{env:{...process.env,...env},windowsHide:true,timeout:30000,encoding:"utf8"});
  if (r.status !== 0 || r.error) throw new Error("Process inquiry failed");
  return JSON.parse(r.stdout.trim());
}
const { queryProcesses: isDshRunning } = require("./win-helper.cjs");
function pidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try { process.kill(pid,0); return true; } catch (e) { return e.code === "ESRCH" ? false : null; }
}
module.exports = { powershell, isDshRunning, pidAlive };

