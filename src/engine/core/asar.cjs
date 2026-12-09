"use strict";

const fs = require("node:fs");
const path = require("node:path");

const headerLimit = 64 * 1024 * 1024;
const imageLimit = 2 * 1024 ** 3;
const chunkSize = 128 * 1024;

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

function invalid(message) {
  fail("ASAR_INVALID", message);
}

function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validComponent(name) {
  return typeof name === "string" && name.length > 0 && name.length <= 255 &&
    !/[<>:"/\\|?*\u0000-\u001f]|[ .]$/u.test(name) &&
    !/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i.test(name);
}

function exactRead(fd, buffer, position) {
  let offset = 0;
  while (offset < buffer.length) {
    const n = fs.readSync(fd, buffer, offset, buffer.length - offset, position + offset);
    if (n === 0) invalid("Unexpected end of archive");
    offset += n;
  }
  return buffer;
}

function parseHeader(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { invalid("Invalid archive directory JSON"); }
  // JSON.parse keeps only the last duplicate member. Inspect key tokens in the original text.
  const frames = [];
  const tokens = /"(?:\\[\s\S]|[^"\\])*"\s*(:)?|[{}\[\]]/g;
  for (const match of text.matchAll(tokens)) {
    const token = match[0];
    if (token === "{" || token === "[") {
      if (frames.length >= 512) invalid("Archive directory nesting limit exceeded");
      frames.push(token === "{" ? new Set() : null);
    } else if (token === "}" || token === "]") frames.pop();
    else if (match[1]) {
      const key = JSON.parse(token.slice(0, -1).trimEnd());
      const members = frames.at(-1);
      if (members.has(key)) invalid("Duplicate archive directory member");
      members.add(key);
    }
  }
  return parsed;
}

function readDirectory(fd) {
  const size = fs.fstatSync(fd).size;
  const prefix = exactRead(fd, Buffer.alloc(16), 0);
  const headerSize = prefix.readUInt32LE(4);
  const length = prefix.readUInt32LE(12);
  const dataOffset = 8 + headerSize;
  if (prefix.readUInt32LE(0) !== 4 || headerSize < 8 || headerSize > headerLimit ||
      dataOffset > size || prefix.readUInt32LE(8) + 4 !== headerSize || !length ||
      length > headerSize - 8 || headerSize - 8 - length > 3) invalid("Invalid archive header bounds");
  const bytes = exactRead(fd, Buffer.alloc(length), 16);
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { invalid("Invalid UTF-8 in archive header"); }
  const header = parseHeader(text);
  if (!object(header) || !object(header.files)) invalid("Missing root directory");
  const entries = new Map();
  let projected = 0;
  function addDirectory(files, parent) {
    const names = new Set();
    for (const [name, entry] of Object.entries(files)) {
      if (!validComponent(name) || !object(entry)) invalid("Invalid archive entry");
      const key = name.normalize("NFC").toUpperCase();
      if (names.has(key)) invalid("Multiple entries resolve to the same Windows path");
      names.add(key);
      const rel = parent ? parent + "/" + name : name;
      if (Object.hasOwn(entry, "files")) {
        if (!object(entry.files) || "link" in entry || "offset" in entry || "size" in entry) {
          invalid("Invalid archive directory");
        }
        entries.set(rel, { rel, kind: "directory" });
        addDirectory(entry.files, rel);
      } else if (Object.hasOwn(entry, "link")) {
        if (Object.hasOwn(entry, "offset") || Object.hasOwn(entry, "size") || entry.unpacked ||
            typeof entry.link !== "string" || !entry.link.split("/").every(validComponent)) {
          fail("ASAR_LINK_UNRESOLVED", "Invalid archive link target");
        }
        entries.set(rel, { rel, kind: "link", link: entry.link });
      } else {
        if (!Number.isSafeInteger(entry.size) || entry.size < 0) invalid("Invalid file size");
        if ("unpacked" in entry && typeof entry.unpacked !== "boolean") invalid("Invalid unpacked flag");
        const file = { rel, kind: entry.unpacked ? "unpacked" : "packed", size: entry.size };
        if (!entry.unpacked) {
          const value = entry.offset;
          if (!(typeof value === "number" || (typeof value === "string" && /^(0|[1-9]\d*)$/.test(value)))) {
            invalid("Invalid packed file offset");
          }
          const n = Number(value);
          if (!Number.isSafeInteger(n) || n < 0 || n > size - dataOffset - entry.size) invalid("File exceeds archive bounds");
          file.position = dataOffset + n;
        }
        projected += file.size;
        if (projected > imageLimit) invalid("Expanded archive exceeds the size limit");
        entries.set(rel, file);
      }
    }
  }
  addDirectory(header.files, "");
  for (const entry of entries.values()) {
    if (entry.kind !== "link") continue;
    const visited = new Set();
    let target = entry;
    while (target?.kind === "link" && !target.target) {
      if (visited.has(target)) fail("ASAR_LINK_UNRESOLVED", "Archive link cycle");
      visited.add(target);
      target = entries.get(target.link);
    }
    target = target?.target ?? target;
    if (!target || target.kind === "directory") fail("ASAR_LINK_UNRESOLVED", "Missing archive file link target");
    for (const node of visited) node.target = target;
    projected += target.size;
    if (projected > imageLimit) invalid("Expanded links exceed the size limit");
  }
  return { entries, projected };
}

function checkUnpacked(entries, base) {
  const declared = new Map([...entries].filter(([, entry]) => entry.kind === "unpacked"));
  const rootStat = fs.lstatSync(base, { throwIfNoEntry: false });
  function walk(dir, parent) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = parent ? parent + "/" + item.name : item.name;
      const file = path.join(dir, item.name);
      if (item.isDirectory()) {
        if (parent.split("/").length >= 256 || !validComponent(item.name)) invalid("Invalid unpacked directory");
        walk(file, rel);
      } else {
        const expected = declared.get(rel);
        if (!expected || !item.isFile() || fs.lstatSync(file).size !== expected.size) {
          fail("UNPACKED_MISMATCH", "Unexpected, linked or incorrectly sized unpacked file");
        }
        declared.delete(rel);
      }
    }
  }
  if (rootStat) {
    if (!rootStat.isDirectory()) fail("UNPACKED_MISMATCH", "Unpacked root is not a regular directory");
    walk(base, "");
  }
  if (declared.size) fail("UNPACKED_MISMATCH", "Declared unpacked files are missing");
}

function withFile(file, fn) {
  const initial = fs.lstatSync(file, { bigint: true });
  if (!initial.isFile()) invalid("Expected a regular file");
  const fd = fs.openSync(file, "r");
  try {
    const current = fs.fstatSync(fd, { bigint: true });
    if (current.dev !== initial.dev || current.ino !== initial.ino) invalid("File changed while opening");
    const result = fn(fd);
    const last = fs.fstatSync(fd, { bigint: true });
    if (last.mtimeNs !== current.mtimeNs || last.ctimeNs !== current.ctimeNs || last.size !== current.size) {
      invalid("Input changed during validation");
    }
    return result;
  } finally { fs.closeSync(fd); }
}

function chunks(archive, unpacked, entry, consume) {
  const file = entry.target ?? entry;
  function stream(fd, start) {
    const buffer = Buffer.alloc(Math.min(chunkSize, file.size));
    for (let offset = 0; offset < file.size; offset += buffer.length) {
      const part = buffer.subarray(0, Math.min(buffer.length, file.size - offset));
      consume(exactRead(fd, part, start + offset));
    }
  }
  if (file.kind === "unpacked") {
    withFile(path.join(unpacked, file.rel), fd => {
      if (fs.fstatSync(fd).size !== file.size) fail("UNPACKED_MISMATCH", "Unpacked file size changed");
      stream(fd, 0);
    });
  } else stream(archive, file.position);
}

function checkDesktop(fd, unpacked, entries) {
  const pkg = entries.get("package.json");
  if (!pkg || pkg.kind === "directory" || (pkg.target ?? pkg).size > 1024 * 1024) invalid("Invalid desktop package");
  const bytes = [];
  chunks(fd, unpacked, pkg, buffer => bytes.push(Buffer.from(buffer)));
  let metadata;
  try { metadata = JSON.parse(Buffer.concat(bytes).toString("utf8")); } catch { invalid("Invalid desktop package JSON"); }
  const main = typeof metadata?.main === "string" ? metadata.main.replace(/^\.\//, "") : "";
  if (!main.split("/").every(validComponent) || !entries.has(main) || entries.get(main).kind === "directory") {
    invalid("Missing desktop main entry");
  }
  const marker = Buffer.from("[dsh-purge]");
  for (const entry of entries.values()) {
    if (entry.kind === "directory" || (entry.rel !== main && !/\.(?:[cm]?js)$/i.test(entry.rel))) continue;
    let tail = Buffer.alloc(0);
    chunks(fd, unpacked, entry, part => {
      const combined = Buffer.concat([tail, part]);
      if (combined.includes(marker)) fail("ASAR_INJECTION_MARKER", "Found a known extension marker in host code");
      tail = Buffer.from(combined.subarray(-(marker.length - 1)));
    });
  }
  return main;
}

function inspectArchive(file, unpacked) {
  return withFile(file, fd => {
    const { entries, projected } = readDirectory(fd);
    checkUnpacked(entries, unpacked);
    const main = checkDesktop(fd, unpacked, entries);
    return { main, files: entries.size, projected };
  });
}

function extractArchive(file, unpacked, output, beforeExtract) {
  return withFile(file, fd => {
    const { entries, projected } = readDirectory(fd);
    checkUnpacked(entries, unpacked);
    checkDesktop(fd, unpacked, entries);
    beforeExtract?.(projected);
    // Only a newly created staging directory can receive extracted bytes.
    fs.mkdirSync(output);
    for (const entry of entries.values()) {
      const target = path.join(output, entry.rel);
      if (entry.kind === "directory") {
        fs.mkdirSync(target);
        continue;
      }
      const dest = fs.openSync(target, "wx");
      try {
        chunks(fd, unpacked, entry, buffer => {
          let written = 0;
          while (written < buffer.length) {
            const n = fs.writeSync(dest, buffer, written, buffer.length - written);
            if (!n) throw new Error("No progress writing staged file");
            written += n;
          }
        });
      } finally { fs.closeSync(dest); }
    }
    for (const entry of entries.values()) {
      if (entry.kind === "directory") continue;
      const actual = fs.lstatSync(path.join(output, entry.rel));
      if (!actual.isFile() || actual.size !== (entry.target ?? entry).size) invalid("Incomplete staged file");
    }
    return { files: entries.size, projected };
  });
}

function inspectHeader(file) {
  return withFile(file, fd => readDirectory(fd).projected);
}
module.exports = { inspectHeader, inspectArchive, extractArchive };
