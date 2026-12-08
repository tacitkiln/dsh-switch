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
function isDshRunning(exe, run) {
  try {
    const rows = powershell(`
      $name = [System.IO.Path]::GetFileNameWithoutExtension($env:DSHS_QUERY_NAME)
      ConvertTo-Json -Compress -InputObject @(
        foreach ($p in [System.Diagnostics.Process]::GetProcessesByName($name)) {
          try {
            try {
              $exePath = [string]$p.MainModule.FileName
            } catch {
              # Preserve the row so an unreadable process makes the inquiry inconclusive.
              $exePath = ''
            }
            [pscustomobject]@{ ProcessId = $p.Id; ExecutablePath = $exePath }
          } finally {
            $p.Dispose()
          }
        }
      )`, { DSHS_QUERY_NAME: path.basename(exe) }, run);
    if (!Array.isArray(rows) || rows.some(r => typeof r?.ExecutablePath !== "string" || !path.isAbsolute(r.ExecutablePath) ||
      !Number.isInteger(r.ProcessId) || r.ProcessId <= 0 || r.ProcessId > 0xffffffff)) return null;
    return rows.filter(r => path.resolve(r.ExecutablePath).toLowerCase() === path.resolve(exe).toLowerCase()).map(r=>r.ProcessId);
  } catch { return null; }
}
function pidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try { process.kill(pid,0); return true; } catch (e) { return e.code === "ESRCH" ? false : null; }
}
module.exports = { powershell, isDshRunning, pidAlive };

