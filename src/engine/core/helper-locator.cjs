"use strict";
const fs = require("node:fs");
const path = require("node:path");

function helperPath() {
  const root = process.env.DSH_SWITCH_TEST_ROOT;
  const override = process.env.DSH_SWITCH_PROCESS_QUERY;
  if (root && override) {
    try {
      if (!path.isAbsolute(override) || !fs.lstatSync(override).isFile()) return null;
      const file = fs.realpathSync(override);
      const rel = path.relative(fs.realpathSync(root), file);
      return rel && rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel) ? file : null;
    } catch { return null; }
  }
  return path.resolve(__dirname, "../../../.scratch/native/win-helper.exe");
}
module.exports = { packaged: false, helperPath };
