"use strict";
const https = require("node:https");

// The release repository backs manual update checks. The reference link stays hidden.
const repositories = Object.freeze({ release: "tacitkiln/dsh-switch", reference: null });
function validRepo(slug) {
  return typeof slug === "string" && /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9][a-z0-9._-]{0,99}$/i.test(slug);
}
function externalLink(kind, config = repositories) {
  if (!["release", "reference", "repository"].includes(kind)) return null;
  const slug = kind === "reference" ? config.reference : config.release;
  if (!validRepo(slug)) return null;
  return "https://github.com/" + slug + (kind === "release" ? "/releases" : "");
}
function readRelease(url) {
  return new Promise((resolve, reject) => {
    if (url.origin !== "https://api.github.com" || url.username || url.password) return reject(new Error("Invalid feed"));
    const req = https.get(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": "DSH-Switch" } }, res => {
      res.on("error", reject);
      if (res.statusCode !== 200) {
        res.resume();
        if (res.statusCode === 404) resolve(null);
        else reject(new Error("Release feed unavailable"));
        return;
      }
      const chunks = [];
      let size = 0;
      res.on("data", chunk => {
        size += chunk.length;
        if (size > 1024 * 1024) req.destroy(new Error("Release response too large"));
        else chunks.push(chunk);
      });
      res.on("end", () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch (error) { reject(error); }
      });
    });
    req.once("error", reject);
    const timer = setTimeout(() => req.destroy(new Error("Release check timed out")), 8000);
    req.once("close", () => clearTimeout(timer));
  });
}
function parts(version) {
  if (typeof version !== "string" || !/^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(version)) throw new Error("Invalid version");
  return version.replace(/^v/, "").split(".").map(Number);
}
async function checkUpdate(current, slug = repositories.release, transport = readRelease) {
  if (slug === null) return { status: "unconfigured" };
  if (!validRepo(slug)) throw new Error("Invalid repository");
  const row = await transport(new URL("https://api.github.com/repos/" + slug + "/releases/latest"));
  if (row === null || row.draft === true || row.prerelease === true) return { status: "noRelease" };
  const a = parts(current), b = parts(row.tag_name);
  const delta = b.map((n, i) => n - a[i]).find(n => n !== 0) ?? 0;
  return { status: delta > 0 ? "available" : "current", version: b.join(".") };
}
module.exports = { repositories, externalLink, checkUpdate };
