"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const { layout } = require("../engine/core/layout.cjs");
const { profileStatus } = require("../engine/core/plugin.cjs");
const { sameHost } = require("../engine/core/fingerprint.cjs");
const { readJsonStrict } = require("../engine/core/atomic-fs.cjs");

async function usage(root) {
  const dirs = [root];
  let bytes = 0;
  try {
    if (path.relative(root, await fs.realpath(root))) return null;
    while (dirs.length) {
      const dir = dirs.pop();
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory() && !entry.isSymbolicLink()) dirs.push(file);
        else if (entry.isFile()) bytes += (await fs.lstat(file)).size;
      }
    }
    return bytes;
  } catch (error) {
    return error.code === "ENOENT" && error.path === root ? 0 : null;
  }
}
async function desktopState(config, tools, host) {
  if (!config.exe) return { extensions: [] };
  const lay = layout(config);
  const profile = profileStatus(lay);
  const extensions = (profile.extensions ?? []).map(({ name, version }) => ({ name, version }));
  const active = readJsonStrict(lay.gateManifest).data;
  const images = path.join(lay.vaultRoot, "images");
  let manifest = active;
  if (tools && !manifest) {
    try {
      if (!path.relative(images, await fs.realpath(images))) {
        const entries = await fs.readdir(images, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory() || !/^purged-[a-f0-9]{12,64}$/.test(entry.name)) continue;
          const cached = readJsonStrict(path.join(images, entry.name, "dsh-switch/manifest.json")).data;
          if (cached?.imageId === entry.name && (!host || sameHost(cached.source, host)) &&
              extensions.some(e => e.name === cached.extension?.package) &&
              (!manifest || cached.built_at > manifest.built_at)) manifest = cached;
        }
      }
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  const drift = Array.isArray(manifest?.extension?.drift) ? manifest.extension.drift : null;
  const info = { extensions, profileKnown: profile.status !== "unknown", drift, cached: !!manifest && !active,
    trend: manifest?.extension?.drift_trend ?? null };
  if (tools) [info.images, info.quarantine] = await Promise.all([usage(images), usage(path.join(lay.vaultRoot, "quarantine"))]);
  return info;
}
module.exports = { desktopState, usage };
