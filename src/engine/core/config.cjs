"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { isFile,readJsonStrict,writeJsonAtomic,fail } = require("./atomic-fs.cjs");
const { localStateRoot,layout } = require("./layout.cjs");
const { powershell } = require("./process.cjs");
function fuseStatus(exe) {
  const bytes = fs.readFileSync(exe);
  const marker = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");
  const pos = bytes.indexOf(marker), start = pos + marker.length;
  if (pos < 0 || bytes.indexOf(marker,start) >= 0 || bytes[start] !== 1 || bytes[start+1] <= 5 ||
      start+2+bytes[start+1] > bytes.length) return "unknown";
  return ({48:"allowed",49:"asar_only"})[bytes[start+7]] ?? "unknown";
}
function loadConfig(stateRoot = localStateRoot().root) {
  const result = readJsonStrict(path.join(stateRoot,"config.json"));
  if (result.kind === "missing") {
    const home = process.env.DSH_HOME?.trim();
    const dshHome = home && path.isAbsolute(home) ? path.resolve(home) : path.join(process.env.USERPROFILE,".dsh");
    return { stateRoot, dshHome };
  }
  if (result.kind !== "ok" || !result.data || typeof result.data !== "object") fail("CONFIG_UNREADABLE");
  return { ...result.data,stateRoot };
}
function saveConfig(config) {
  layout(config);
  writeJsonAtomic(path.join(config.stateRoot,"config.json"),config);
}
function discover(config,query = powershell) {
  if (typeof config.exe === "string" && isFile(config.exe)) return [config.exe];
  const paths = [path.join(process.env.LOCALAPPDATA,"Programs","DeepSeek Harness","DeepSeek Harness.exe")];
  const registry = "ConvertTo-Json -Compress -InputObject @(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'DeepSeek Harness' } | Select-Object InstallLocation,DisplayIcon)";
  try {
    for (const row of query(registry,{})) {
      if (row.InstallLocation) paths.push(path.join(row.InstallLocation,"DeepSeek Harness.exe"));
      if (row.DisplayIcon) paths.push(row.DisplayIcon.replace(/,\s*-?\d+$/,"").replace(/^"|"$/g,""));
    }
  } catch { /* The file picker also works when registry access is unavailable. */ }
  return [...new Map(paths.filter(p=>path.isAbsolute(p) && isFile(p) && /\.exe$/i.test(p)).map(p=>[p.toLowerCase(),p])).values()];
}
module.exports = { fuseStatus,loadConfig,saveConfig,discover };

