"use strict";
const path = require("node:path");
const { spawnSync } = require("node:child_process");
function powershell(script, env, run = spawnSync) {
  const exe = path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const prelude = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); ";
  const args = ["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(prelude + script,"utf16le").toString("base64")];
  const r = run(exe,args,{env:{...process.env,...env},windowsHide:true,timeout:12000,encoding:"utf8"});
  if (r.status !== 0 || r.error) throw new Error("Process inquiry failed");
  return JSON.parse(r.stdout.trim());
}
function isDshRunning(exe, run) {
  try {
    const rows = powershell("ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq $env:DSHS_QUERY_NAME } | Select-Object ProcessId,ExecutablePath,CommandLine,CreationDate)",
      { DSHS_QUERY_NAME: path.basename(exe) }, run);
    if (!Array.isArray(rows) || rows.some(r => !r.ExecutablePath || !Number.isSafeInteger(r.ProcessId))) return null;
    return rows.filter(r => path.resolve(r.ExecutablePath).toLowerCase() === path.resolve(exe).toLowerCase()).map(r=>r.ProcessId);
  } catch { return null; }
}
function pidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try { process.kill(pid,0); return true; } catch (e) { return e.code === "ESRCH" ? false : null; }
}
module.exports = { powershell, isDshRunning, pidAlive };

