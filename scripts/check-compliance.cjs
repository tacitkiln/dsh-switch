"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { isBuiltin } = require("node:module");
const vm = require("node:vm");
const { parse } = require("acorn");

const root = path.resolve(__dirname, "..");
const languages = ["en", "es", "fr", "ru", "zh-CN"];
const sourceTrees = ["src", "scripts", "tests", "installer"];
const codeFile = /\.(?:cjs|mjs|js|ts|nsh|nsi|html|css|ps1|txt|json)$/i;
const ignored = new Set([".git", ".scratch", "node_modules", "dist"]);
const forbiddenText = [
  /[a-z]:[\\/]+users[\\/]/i, /[a-z]:[\\/]+\d{2}_projects\b/i,
  /(?:^|[\s"'(])(?:probe|research)[\\/]/im
];

function inventory(dir = root, base = "") {
  const output = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!base && ignored.has(item.name)) continue;
    const name = base + item.name;
    const file = path.join(dir, item.name);
    if (item.isSymbolicLink()) throw new Error("Unexpected source link: " + name);
    if (item.isDirectory()) output.push(...inventory(file, name + "/"));
    else if (item.isFile()) output.push(name);
    else throw new Error("Unexpected file type: " + name);
  }
  return output;
}

function member(node, property) {
  return node?.type === "MemberExpression" &&
    (node.computed ? node.property.value : node.property.name) === property;
}

function id(node, name) {
  return node?.type === "Identifier" && (name === undefined || node.name === name);
}

function lookupOnly(args) {
  const [dep, options] = args;
  if (args.length !== 2 || options?.type !== "ObjectExpression" || options.properties.length !== 1) return false;
  const prop = options.properties[0];
  if (prop.type !== "Property" || prop.computed || prop.key.name !== "paths" || prop.kind !== "init") return false;
  const roots = prop.value;
  if (!id(roots) && !(roots.type === "ArrayExpression" && roots.elements.length &&
      roots.elements.every(root => id(root)))) return false;
  return id(dep) || (dep.type === "BinaryExpression" && dep.operator === "+" &&
    id(dep.left) && dep.right.value === "/package.json");
}

function stagedFileURL(node) {
  if (!member(node, "href")) return false;
  const url = node.object;
  if (url.type !== "CallExpression" || !id(url.callee, "pathToFileURL") || url.arguments.length !== 1) return false;
  const join = url.arguments[0];
  if (join.type !== "CallExpression" || !member(join.callee, "join") || !id(join.callee.object, "path")) return false;
  const [base, ...parts] = join.arguments;
  if (!id(base, "pluginDir") || !parts.every(part => typeof part.value === "string")) return false;
  return ["lib/core.js", "lib/patches/index.mjs"].includes(parts.map(part => part.value).join("/"));
}

function importsIn(source, file = "") {
  const ast = parse(source, { ecmaVersion: "latest", sourceType: "module", allowReturnOutsideFunction: true });
  const output = [];
  function literal(node) {
    if (node?.type !== "Literal" || typeof node.value !== "string") {
      throw new Error("An engine import requires an auditable module specifier");
    }
    output.push(node.value);
  }
  function visit(node) {
    if (!node?.type) return;
    if (node.type === "ImportExpression") {
      if (file !== "src/engine/build/staged-child.cjs" || !stagedFileURL(node.source)) literal(node.source);
    } else if (node.type === "ImportDeclaration" || (node.type.startsWith("Export") && node.source)) {
      literal(node.source);
    } else if (node.type === "CallExpression") {
      const fn = node.callee;
      if (id(fn, "require") || (member(fn, "require") && id(fn.object, "module"))) literal(node.arguments[0]);
      if (member(fn, "resolve") && id(fn.object, "require")) {
        if (file !== "src/engine/build/build.cjs" || !lookupOnly(node.arguments)) literal(node.arguments[0]);
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") visit(value);
    }
  }
  visit(ast);
  return output;
}

function localeLeaves(object, prefix = "") {
  const result = {};
  assert.ok(object && typeof object === "object" && !Array.isArray(object), "Invalid dictionary");
  for (const [key, value] of Object.entries(object)) {
    assert.ok(!key.includes("."), "Unexpected dot in dictionary key: " + key);
    const full = prefix + key;
    if (typeof value === "string") {
      assert.ok(value.trim(), "Empty translation: " + full);
      result[full] = [...new Set(value.match(/\{[A-Za-z_][A-Za-z0-9_]*\}/g) ?? [])].sort();
    } else Object.assign(result, localeLeaves(value, full + "."));
  }
  return result;
}

function verifyDictionaries(dir, codes) {
  assert.deepEqual(fs.readdirSync(dir).sort(), languages.map(lang => lang + ".json"));
  const read = lang => JSON.parse(fs.readFileSync(path.join(dir, lang + ".json"), "utf8"));
  const master = read("en");
  const leaves = localeLeaves(master);
  assert.ok(Object.keys(leaves).length > 0, "The English dictionary is empty");
  assert.deepEqual(Object.keys(master.errors).sort(), [...codes].sort(), "Error catalog mismatch");
  for (const code of codes) {
    assert.deepEqual(Object.keys(master.errors[code]).sort(), ["action", "body", "title"]);
  }
  for (const lang of languages) assert.deepEqual(localeLeaves(read(lang)), leaves, lang);
}

function verifyUserData(main) {
  const setup = main.match(/^\s*app\.setPath\(\s*["']userData["']\s*,\s*path\.join\(\s*stateRoot\s*,\s*["']electron-userdata["']\s*\)\s*\)/gm);
  const name = /\bapp\.setName\(\s*["']DSH Switch["']\s*\)/.exec(main);
  const lock = main.indexOf("app.requestSingleInstanceLock(");
  assert.equal(setup?.length, 1, "Expected one isolated userData assignment");
  assert.ok(name && lock > name.index && lock > main.indexOf(setup[0]), "Missing ordered userData setup");
  for (const parent of ["fixture-a", "fixture-b"]) {
    const stateRoot = path.resolve(parent, "Local", "DSH Switch");
    const calls = [];
    const app = { setPath: (key, value) => calls.push([key, value]) };
    vm.runInNewContext(setup[0], { app, stateRoot, path }, { timeout: 1000 });
    assert.deepEqual(calls, [["userData", path.join(stateRoot, "electron-userdata")]]);
    for (const location of ["Local", "Roaming"]) {
      assert.notEqual(calls[0][1].toLowerCase(), path.resolve(parent, location, "DeepSeek Harness").toLowerCase());
    }
  }
}

function run() {
  const names = inventory();
  const read = name => fs.readFileSync(path.join(root, name), "utf8");
  const engine = names.filter(name => name.startsWith("src/engine/") && codeFile.test(name));
  let passed = 0;
  let failed = 0;
  function gate(name, test) {
    try {
      test();
      console.log("PASS " + name);
      passed++;
    } catch (error) {
      console.error("FAIL " + name + "\n  " + error.message);
      failed++;
    }
  }
  gate("English source and installer text", () => {
    assert.equal(require("../src/engine/core/version.cjs"),require("../package.json").version);
    for (const name of names) {
      if (name.startsWith("native/") && /\.cs$/i.test(name)) assert.doesNotMatch(read(name), /[^\x00-\x7f]/, name);
      if (!sourceTrees.includes(name.split("/")[0]) || !codeFile.test(name)) continue;
      if (name === "installer/offline-recovery/RECOVERY.zh-CN.txt") continue;
      assert.doesNotMatch(read(name), /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/, name);
    }
  });
  gate("No private paths or field artifacts", () => {
    for (const name of names) {
      assert.doesNotMatch(name, /(?:^|\/)(?:probe|research)(?:\/|$)|\.asar(?:$|\.)/i, name);
      if (codeFile.test(name) || /\.(?:md|ya?ml|cs)$/i.test(name) || name === "LICENSE") {
        for (const pattern of forbiddenText) assert.doesNotMatch(read(name), pattern, name);
      }
    }
  });
  gate("Engine imports only built-ins and local engine modules", () => {
    assert.ok(engine.length, "Missing engine source tree");
    const base = path.join(root, "src", "engine");
    for (const name of engine) {
      for (const spec of importsIn(read(name), name)) {
        if (spec.startsWith("node:") && isBuiltin(spec)) continue;
        assert.match(spec, /^\.{1,2}\//, name + " imports " + spec);
        const file = require.resolve(path.resolve(root, path.dirname(name), spec));
        const rel = path.relative(base, fs.realpathSync(file));
        assert.ok(!rel.startsWith("..") && !path.isAbsolute(rel) && !rel.split(path.sep).includes("node_modules"),
          name + " imports outside the engine");
      }
    }
  });
  gate("Five complete dictionaries with matching placeholders and live error codes", () => {
    const codes = new Set();
    for (const name of engine) {
      const pattern = /\b(?:(?:fail|warn|block)\s*\(\s*|code\s*[:=]\s*)["']([A-Z][A-Z_0-9]+)["']/g;
      for (const match of read(name).matchAll(pattern)) codes.add(match[1]);
    }
    verifyDictionaries(path.join(root, "locales"), codes);
  });
  gate("Switch selects isolated userData before the single-instance lock", () => {
    verifyUserData(read("src/main/main.cjs"));
  });
  console.log("Compliance gates: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
}

if (require.main === module) run();
module.exports = { importsIn, localeLeaves, verifyDictionaries, verifyUserData };
