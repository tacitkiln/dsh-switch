"use strict";

const fs = require("node:fs");
const path = require("node:path");

// Examine directory entries only. A dangling link at a protected name also counts.
function inspectEntry(base, ...parts) {
  let location = base;
  for (let index = 0; index <= parts.length; index++) {
    const entry = fs.lstatSync(location, { throwIfNoEntry: false });
    if (!entry) return undefined;
    if (index === parts.length) return entry;
    if (!entry.isDirectory()) throw new Error("User area contains an unverifiable parent directory");
    location = path.join(location, parts[index]);
  }
}

function fail(code, params = {}) {
  throw Object.assign(new Error(code), { code, params });
}

function assertBuildUserAreaAllowed(dshHome) {
  if (typeof dshHome !== "string" || !path.isAbsolute(dshHome)) fail("USER_AREA_UNVERIFIED");
  const warnings = [];
  let blocked;
  try {
    if (inspectEntry(dshHome, ".agent-presets", "liangshen")) {
      blocked = "liangshen";
    } else {
      const profiles = inspectEntry(dshHome, "profiles");
      if (profiles && !profiles.isDirectory()) throw new Error("Invalid profiles directory");
      const list = profiles ? fs.readdirSync(path.join(dshHome, "profiles"), { withFileTypes: true }) : [];
      for (const profile of list) {
        if (profile.isSymbolicLink()) throw new Error("Linked profile directory");
        if (profile.isDirectory() && inspectEntry(dshHome, "profiles", profile.name, "node_modules", "@earendil-works", "pi-ai")) {
          blocked = "pi-ai";
          break;
        }
      }
    }
    if (!blocked) {
      for (const parts of [["prompt-inject.md"], [".agent-presets", "unrestricted"]]) {
        if (inspectEntry(dshHome, ...parts)) {
          warnings.push({ code: "USER_AREA_NOTICE", params: { entry: parts.join("/") } });
        }
      }
    }
  } catch {
    fail("USER_AREA_UNVERIFIED");
  }
  if (blocked) fail("USER_AREA_BLOCKED", { entry: blocked });
  return { warnings };
}

const { isFile, readJsonStrict, writeJsonAtomic, writeAtomic, retain, ensureDir } = require("./atomic-fs.cjs");
const { randomUUID } = require("node:crypto");
const family = /^dsh-purge(-[a-z0-9._-]+)?$/i;
function discoverExtensions(profileDir) {
  const modules = path.join(profileDir,"node_modules");
  const parent = fs.lstatSync(modules,{throwIfNoEntry:false});
  if (!parent) return [];
  if (!parent.isDirectory()) fail("PROFILE_UNKNOWN");
  const found = [];
  for (const name of fs.readdirSync(modules).sort().filter(name=>family.test(name))) {
    const dir = path.join(modules,name);
    const result = readJsonStrict(path.join(dir,"package.json"));
    if (result.kind === "transient_io" || result.kind === "corrupt") fail("PROFILE_UNKNOWN");
    if (result.data?.name === name && typeof result.data.version === "string" && isFile(path.join(dir,"lib","core.js"))) {
      found.push({ name, version:result.data.version, dir });
    }
  }
  return found;
}
function stamp(file) {
  const st = fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
  return st ? [String(st.mtimeNs),String(st.size),String(st.ino)].join(":") : null;
}
function profileStatus(lay) {
  const file = path.join(lay.profileDir,"package.json");
  try {
    const before = stamp(file);
    const extensions = discoverExtensions(lay.profileDir);
    const result = readJsonStrict(file);
    if (result.kind === "missing") return { status:"pristine", extensions, file, before };
    const pkg = result.data;
    const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
    if (result.kind !== "ok" || !object(pkg) || ("dsh" in pkg && !object(pkg.dsh)) ||
        (pkg.dsh && "profile" in pkg.dsh && !object(pkg.dsh.profile))) fail("PROFILE_UNKNOWN");
    const profile = pkg.dsh?.profile ?? {};
    for (const field of ["plugins","bundles"]) if (field in profile && !Array.isArray(profile[field])) fail("PROFILE_UNKNOWN");
    const bundles = profile.bundles ?? [], plugins = profile.plugins ?? [];
    const names = [...new Set([...bundles,...plugins].filter(n=>typeof n === "string" && family.test(n)))];
    if (names.length > 1) return { status:"unknown",code:"MANAGED_EXTENSION_CONFLICT" };
    const name = names[0];
    const paths = [path.join(lay.profileDir,"node_modules"),path.join(lay.gate,"node_modules"),
      path.join(lay.gate,"dsh","node_modules"),path.join(lay.unpacked,"node_modules"),path.join(lay.unpacked,"dsh","node_modules")];
    const present = name && paths.some(base=>fs.statSync(path.join(base,name),{throwIfNoEntry:false})?.isDirectory());
    return { status:!name ? "off" : !present ? "stale_bundle" : bundles.includes(name) ? "on" : "residue",
      pkg,name,extensions,file,before };
  } catch { return {status:"unknown",code:"PROFILE_UNKNOWN"}; }
}
function setActivation(lay,name,beforeWrite = () => {}) {
  if (name && !family.test(name)) fail("PROFILE_UNKNOWN");
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = profileStatus(lay);
    if (r.status === "unknown") fail(r.code);
    if (!name && ["off","pristine"].includes(r.status)) return r;
    if (name && r.name === name && r.status === "on") return r;
    if (name && !r.extensions.some(ext=>ext.name === name)) fail("EXTENSION_NOT_FOUND");
    const pkg = r.pkg ?? {};
    pkg.dsh ??= {};
    pkg.dsh.profile ??= {};
    const p = pkg.dsh.profile;
    const other = n => typeof n !== "string" || !family.test(n);
    p.bundles = (p.bundles ?? []).filter(other);
    if (name) p.bundles.push(name);
    if (p.plugins) p.plugins = p.plugins.filter(other);
    let raw;
    if (r.before) {
      if (fs.statSync(r.file).size > 512*1024) fail("PROFILE_BACKUP_TOO_LARGE");
      raw = fs.readFileSync(r.file);
      if (raw.length > 512*1024) fail("PROFILE_BACKUP_TOO_LARGE");
    }
    beforeWrite(attempt);
    if (stamp(r.file) !== r.before) continue;
    if (raw) {
      const dir = path.join(lay.state,"backups");
      ensureDir(dir);
      const backup = "profile-package-" + Date.now() + "-" + randomUUID() + ".json";
      writeAtomic(path.join(dir,backup),raw);
      retain(dir,"profile-package-",10,new Set([backup]));
    }
    if (stamp(r.file) !== r.before) continue;
    writeJsonAtomic(r.file,pkg);
    const after = profileStatus(lay);
    if (name ? after.status !== "on" || after.name !== name : after.status !== "off") fail("PROFILE_UNKNOWN");
    return after;
  }
  fail("PROFILE_CONCURRENT_MODIFICATION");
}
function siblingWarnings(lay) {
  const parent = path.dirname(lay.profileDir);
  if (!fs.existsSync(parent)) return [];
  const names = fs.readdirSync(parent,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name)
    .filter(name=>path.join(parent,name) !== lay.profileDir && ["on","stale_bundle","residue"].includes(
      profileStatus({...lay,profileDir:path.join(parent,name)}).status));
  return names.length ? [{code:"OTHER_PROFILE_EXTENSION_ACTIVE",params:{profiles:names}}] : [];
}
module.exports = { assertBuildUserAreaAllowed, discoverExtensions, profileStatus, setActivation, siblingWarnings, family };
