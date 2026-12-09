"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { isFile,readJsonStrict,writeJsonAtomic,fail } = require("./atomic-fs.cjs");
const { localStateRoot,layout } = require("./layout.cjs");
const { discoverRegistry } = require("./win-helper.cjs");
const { statKey } = require("./fingerprint.cjs");
const marker = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");
function fuseStatus(exe, memo) {
  const before = fs.lstatSync(exe, { bigint:true });
  if (!before.isFile()) return "unknown";
  const key = "fuse|" + statKey(exe,before);
  if (memo instanceof Map && memo.has(key)) return memo.get(key);
  const fd = fs.openSync(exe,"r");
  try {
    const same = st => st?.isFile() && "fuse|" + statKey(exe,st) === key;
    if (!same(fs.fstatSync(fd,{bigint:true}))) return "unknown";
    const chunk = 128 * 1024, bytes = Buffer.allocUnsafe(chunk + marker.length - 1);
    const offsets = new Set();
    let position = 0, tail = 0;
    for (;;) {
      const count = fs.readSync(fd,bytes,tail,chunk,position);
      if (!count) break;
      const window = bytes.subarray(0,tail+count);
      for (let i = window.indexOf(marker); i !== -1; i = window.indexOf(marker,i+1)) offsets.add(position-tail+i);
      position += count;
      tail = Math.min(marker.length-1,window.length);
      window.copy(bytes,0,window.length-tail);
    }
    function read(length, start) {
      const data = Buffer.alloc(length);
      for (let n = 0; n < length;) {
        const got = fs.readSync(fd,data,n,length-n,start+n);
        if (!got) return [];
        n += got;
      }
      return data;
    }
    let result = "unknown";
    if (offsets.size === 1) {
      const start = offsets.values().next().value + marker.length;
      const [version,len] = read(2,start);
      if (version === 1 && len > 5 && start+2+len <= position)
        result = ({48:"allowed",49:"asar_only"})[read(1,start+7)[0]] ?? "unknown";
    }
    if (!same(fs.lstatSync(exe,{bigint:true,throwIfNoEntry:false}))) return "unknown";
    if (memo instanceof Map) memo.set(key,result);
    return result;
  } finally { fs.closeSync(fd); }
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
function discover(config,query) {
  if (typeof config.exe === "string" && isFile(config.exe)) return [config.exe];
  const paths = [path.join(process.env.LOCALAPPDATA,"Programs","DeepSeek Harness","DeepSeek Harness.exe")];
  if (!query && process.env.DSH_SWITCH_TEST_ROOT) {
    try {
      const root = fs.realpathSync(process.env.DSH_SWITCH_TEST_ROOT);
      const inside = p => {
        const rel = path.relative(root,p);
        return !!rel && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel);
      };
      const candidate = paths[0];
      if (inside(candidate) && inside(fs.realpathSync(candidate)) && isFile(candidate)) return paths;
    } catch { /* No accessible isolated installation. */ }
    return [];
  }
  const registry = "ConvertTo-Json -Compress -InputObject @(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'DeepSeek Harness' } | Select-Object InstallLocation,DisplayIcon)";
  try {
    for (const row of (query ? query(registry,{}) : discoverRegistry())) {
      if (row.InstallLocation) paths.push(path.join(row.InstallLocation,"DeepSeek Harness.exe"));
      if (row.DisplayIcon) paths.push(row.DisplayIcon.replace(/,\s*-?\d+$/,"").replace(/^"|"$/g,""));
    }
  } catch { /* The file picker also works when registry access is unavailable. */ }
  return [...new Map(paths.filter(p=>path.isAbsolute(p) && isFile(p) && /\.exe$/i.test(p)).map(p=>[p.toLowerCase(),p])).values()];
}
module.exports = { fuseStatus,loadConfig,saveConfig,discover };

