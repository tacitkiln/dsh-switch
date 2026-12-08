"use strict";

const fs = require("node:fs");

// Chromium Pickle pads the string payload to a four-byte boundary.
function archiveBytes(header, data = Buffer.alloc(0)) {
  const json = Buffer.from(typeof header === "string" ? header : JSON.stringify(header));
  const padded = Math.ceil(json.length / 4) * 4;
  const prefix = Buffer.alloc(16 + padded);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(8 + padded, 4);
  prefix.writeUInt32LE(4 + padded, 8);
  prefix.writeUInt32LE(json.length, 12);
  json.copy(prefix, 16);
  return Buffer.concat([prefix, data]);
}

function packFiles(file, entries) {
  const header = { files: Object.create(null) };
  const chunks = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const parts = name.split("/");
    let directory = header;
    for (const part of parts.slice(0, -1)) {
      directory.files[part] ??= { files: Object.create(null) };
      directory = directory.files[part];
    }
    let entry = content;
    if (typeof content === "string" || Buffer.isBuffer(content)) {
      const data = Buffer.from(content);
      entry = { size: data.length, offset: String(offset) };
      chunks.push(data);
      offset += data.length;
    }
    directory.files[parts.at(-1)] = entry;
  }
  fs.writeFileSync(file, archiveBytes(header, Buffer.concat(chunks)), { flag: "wx" });
}

module.exports = { archiveBytes, packFiles };
