"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { digest } = require("./fingerprint.cjs");
const { ensureDir, fail, stat,readJsonStrict,writeJsonAtomic } = require("./atomic-fs.cjs");

function inside(base, child) {
  const rel = path.relative(base, child);
  return !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep);
}
function localStateRoot(env = process.env) {
  const user = env.USERNAME || env.USERPROFILE;
  if (!env.LOCALAPPDATA) fail("STATE_ROOT_UNAVAILABLE");
  if (/^[\\/]{2}/.test(path.resolve(env.LOCALAPPDATA))) {
    if (!env.ProgramData || /^[\\/]{2}/.test(path.resolve(env.ProgramData))) fail("STATE_ROOT_UNAVAILABLE");
    return { root: path.join(env.ProgramData, "DSH Switch", digest(user).slice(0, 12)), code: "STATE_ROOT_UNC_FALLBACK" };
  }
  return { root: path.join(env.LOCALAPPDATA, "DSH Switch") };
}
function volume(dir, getStat) {
  let parent = dir;
  while (!fs.existsSync(parent) && path.dirname(parent) !== parent) parent = path.dirname(parent);
  return getStat(parent).dev;
}
function layout(cfg, getStat = fs.statSync) {
  const { exe, dshHome } = cfg;
  const stateRoot = cfg.stateRoot ?? localStateRoot().root;
  if (![exe, dshHome, stateRoot].every(p => typeof p === "string" && path.isAbsolute(p))) fail("UNSAFE_PATH");
  const install = path.dirname(exe);
  const resources = path.join(install, "resources");
  for (const [a,b] of [[install,stateRoot],[install,dshHome],[stateRoot,dshHome]]) {
    if (inside(a,b) || inside(b,a)) fail("UNSAFE_PATH");
  }
  const profile = cfg.profile ?? "desktop";
  if (!/^[a-zA-Z0-9_-][\w.-]*$/.test(profile) || /[.]$/.test(profile)) fail("UNSAFE_PATH");
  const profileDir = path.join(dshHome, "profiles", profile);
  let vaultRoot = stateRoot;
  let fallbackVault;
  if (volume(resources, getStat) !== volume(stateRoot, getStat)) {
    const id = digest(stateRoot).slice(0,12) + "-" + digest(exe.toLowerCase()).slice(0,12);
    vaultRoot = path.join(path.parse(install).root, "DSH-Switch-Vault", id);
    fallbackVault = path.join(path.dirname(install), ".dsh-switch-vault", id);
    const saved = readJsonStrict(path.join(stateRoot,"state","vault.json")).data;
    if ((saved?.installExe === exe && saved.vaultRoot === fallbackVault) ||
        (!saved && fs.existsSync(fallbackVault) && !fs.existsSync(vaultRoot))) {
      [vaultRoot, fallbackVault] = [fallbackVault, vaultRoot];
    }
  }
  const state = path.join(stateRoot, "state");
  const gate = path.join(resources, "app");
  return Object.assign({ exe, install, resources, stateRoot, vaultRoot, fallbackVault, state, dshHome, profileDir, gate,
    gateManifest: path.join(gate, "dsh-switch", "manifest.json"), unpacked: path.join(resources,"app.asar.unpacked"),
    asar: path.join(resources,"app.asar"), asarOff: path.join(resources,"app.asar.dshswitch-off"),
    updateYml: path.join(resources,"app-update.yml"), updateYmlOff: path.join(resources,"app-update.yml.dshswitch-off")
  }, Object.fromEntries(["journal","desired","provenance","boot-intent"].map(key => [key, path.join(state,key+".json")])));
}
function probeVault(lay) {
  if (!stat(lay.resources)?.isDirectory() || path.relative(lay.resources, fs.realpathSync(lay.resources))) fail("UNSAFE_PATH");
  for (const vault of [lay.vaultRoot, lay.fallbackVault].filter(Boolean)) {
    if (inside(lay.install,vault) || inside(lay.dshHome,vault)) fail("UNSAFE_PATH");
    const name = ".rename-test-" + randomUUID();
    const a = path.join(vault, name), b = path.join(lay.resources, name);
    try {
      ensureDir(vault);
      fs.mkdirSync(a);
      fs.renameSync(a,b);
      fs.renameSync(b,a);
      fs.rmdirSync(a);
      if (lay.fallbackVault) writeJsonAtomic(path.join(lay.state,"vault.json"),{installExe:lay.exe,vaultRoot:vault});
      lay.vaultRoot = vault;
      return;
    } catch (error) {
      for (const testDir of [a,b]) {
        try { if (stat(testDir)?.isDirectory()) fs.rmdirSync(testDir); }
        catch (cleanupError) {
          if (!["EACCES","EPERM","ENOENT"].includes(cleanupError.code)) throw cleanupError;
        }
      }
      if (fs.existsSync(path.join(vault,"images")) || fs.existsSync(lay.journal)) throw error;
    }
  }
  fail("VAULT_RENAME_FAILED");
}
module.exports = { inside, localStateRoot, layout, probeVault };

