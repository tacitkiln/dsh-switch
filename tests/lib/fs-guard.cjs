"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { fileURLToPath } = require("node:url");

const sandbox = process.env.DSH_SWITCH_TEST_ROOT;
if (!sandbox) throw new Error("An isolated test root is required.");
const root = fs.realpathSync(sandbox);

function allowed(candidate) {
  const relative = path.relative(root, candidate);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

function deny(operation) {
  throw Object.assign(new Error("Test write boundary rejected " + operation), { code: "TEST_BOUNDARY" });
}

function check(value, operation, inPlace = false) {
  if (value instanceof URL) value = fileURLToPath(value);
  if (Buffer.isBuffer(value)) value = value.toString();
  if (typeof value !== "string") deny(operation);
  const target = path.resolve(value);
  if (!allowed(target)) deny(operation);
  let ancestor = target;
  let retriedAncestor;
  for (;;) {
    if (fs.lstatSync(ancestor, { throwIfNoEntry: false })) {
      try {
        if (!allowed(fs.realpathSync(ancestor))) deny(operation);
        if (ancestor === target && inPlace) {
          const stat = fs.statSync(target);
          if (stat.nlink > 1 && !stat.isDirectory()) deny(operation);
        }
        return;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        // A replacement or dangling link still needs validation at this name.
        if (fs.lstatSync(ancestor, { throwIfNoEntry: false })) {
          if (retriedAncestor === ancestor) deny(operation);
          retriedAncestor = ancestor;
          continue;
        }
      }
    }
    const parent = path.dirname(ancestor);
    if (ancestor === root || parent === ancestor) deny(operation);
    ancestor = parent;
  }
}

function writeFlags(flags) {
  if (typeof flags === "string") return /[aw+]/.test(flags);
  const c = fs.constants;
  return Boolean(flags & (c.O_WRONLY | c.O_RDWR | c.O_CREAT | c.O_TRUNC | c.O_APPEND));
}

function protect(object, name, validate) {
  const original = object[name];
  if (!original) return;
  object[name] = function guarded(...args) {
    validate(args, name);
    return original.apply(this, args);
  };
}

const content = ([file], op) => check(file, op, true);
const entry = ([file], op) => check(file, op);
const verifyOpen = ([file, flags], op) => { if (writeFlags(flags)) check(file, op, true); };
const operations = {
  open: verifyOpen, writeFile: content, appendFile: content, truncate: content,
  chmod: content, chown: content, utimes: content, lutimes: content,
  mkdir: entry, mkdtemp: entry, rm: entry, rmdir: entry, unlink: entry,
  rename: ([src, dst], op) => { check(src, op); check(dst, op); },
  copyFile: ([, dst], op) => check(dst, op, true),
  cp: ([src, dst], op) => { check(src, op); check(dst, op, true); },
  link: ([src, dst], op) => { check(src, op); check(dst, op); },
  symlink: ([src, dst], op) => { check(dst, op); check(path.resolve(path.dirname(dst), src), op); }
};
for (const [name, validate] of Object.entries(operations)) {
  protect(fs, name, validate);
  protect(fs, name + "Sync", validate);
  protect(fsp, name, validate);
}
protect(fs, "createWriteStream", content);
require("node:module").syncBuiltinESMExports();
