"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { packFiles } = require("./asar-pack.cjs");

function syntheticHost(extraFiles = {}) {
  const sandbox = process.env.DSH_SWITCH_TEST_ROOT;
  if (!sandbox) throw new Error("An isolated test root is required.");
  const root = fs.mkdtempSync(path.join(sandbox, "host-"));
  const resources = path.join(root, "install", "resources");
  const unpacked = path.join(resources, "app.asar.unpacked");
  const asar = path.join(resources, "app.asar");
  const exe = path.join(root, "install", "Fixture.exe");
  const dshHome = path.join(root, "home");
  const profileDir = path.join(dshHome, "profiles", "desktop");
  const stateRoot = path.join(root, "state");
  for (const dir of [unpacked, profileDir, stateRoot]) fs.mkdirSync(dir, { recursive: true });
  // This byte fixture contains a v1 fuse wire. It is not a PE binary.
  fs.writeFileSync(exe, Buffer.concat([Buffer.from("Synthetic fixture\ndL7pKGdnNz796PbbjQWNKmHXBZaB9tsX"),
    Buffer.from([1, 8]), Buffer.from("10000000")]));
  fs.writeFileSync(path.join(unpacked, "native.node"), "fixture");
  packFiles(asar, {
    "package.json": JSON.stringify({ name: "offline-fixture", main: "lib/main.cjs" }),
    "lib/main.cjs": "module.exports = 7;\n",
    "lib/alias.cjs": { link: "lib/main.cjs" },
    "ui/title.txt": "Original fixture title\n",
    "native.node": { unpacked: true, size: 7 },
    ...extraFiles
  });
  return { root, resources, unpacked, asar, exe, dshHome, profileDir, stateRoot };
}

function syntheticExtension(profileDir, branch, { summary = true } = {}) {
  const variants = ["community", "fixed", "plus"];
  if (!variants.includes(branch)) throw new Error("Unknown synthetic branch");
  const name = "dsh-purge-fixture-" + branch;
  const modules = path.join(profileDir, "node_modules");
  const dir = path.join(modules, name);
  const library = path.join(dir, "lib");
  fs.mkdirSync(path.join(library, "patches"), { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({
    name, version: "1.0." + variants.indexOf(branch), type: "module",
    dependencies: { "fixture-title": "1.0.0" }
  }));
  const dependency = path.join(modules, "fixture-title");
  fs.mkdirSync(dependency, { recursive: true });
  fs.writeFileSync(path.join(dependency, "package.json"), JSON.stringify({
    name: "fixture-title", version: "1.0.0", type: "module", exports: { ".": "./title.mjs" }
  }));
  fs.writeFileSync(path.join(dependency, "title.mjs"), "export const title = 'Custom fixture title\\n';\n");
  const patches = [
    { patch_id: "title", name: "Window title", target_files: ["ui/title.txt"], optional: false },
    { patch_id: "subtitle", name: "Window subtitle", target_files: ["ui/subtitle.txt"], optional: branch === "plus" }
  ];
  const declaration = "export const ALL_PATCHES = " + JSON.stringify(patches) + ";\n";
  const core = [
    'import fs from "node:fs";',
    'import path from "node:path";',
    'import { title } from "fixture-title";',
    branch === "community" ? 'import { ALL_PATCHES } from "./patches/index.mjs";' : declaration,
    "export function applyPatches(imageRoot) {",
    "  return ALL_PATCHES.map(({ patch_id, target_files }) => {",
    "    const file = path.join(imageRoot, target_files[0]);",
    '    if (!fs.existsSync(file)) return { patch_id, status: "missing_file", missing: 1 };',
    '    const value = fs.readFileSync(file, "utf8");',
    '    if (value === title) return { patch_id, status: "already" };',
    '    if (value !== "Original fixture title\\n") return { patch_id, status: "pattern_not_found" };',
    "    fs.writeFileSync(file, title);",
    '    return { patch_id, status: "applied" };',
    "  });",
    "}"
  ];
  if (summary) core.push(
    "export function summarizeApplyReport(rows) {",
    '  const pick = status => rows.filter(row => row.status === status);',
    '  return { applied: pick("applied"), already: pick("already"), soft: pick("missing_file"),',
    '    failed: rows.filter(row => !["applied", "already", "missing_file"].includes(row.status)) };',
    "}"
  );
  if (branch === "community") fs.writeFileSync(path.join(library, "patches", "index.mjs"), declaration);
  fs.writeFileSync(path.join(library, "core.js"), core.join("\n"));
  return dir;
}

module.exports = { syntheticHost, syntheticExtension };
