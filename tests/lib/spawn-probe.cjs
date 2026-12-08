"use strict";

const fs = require("node:fs");
const path = require("node:path");

// Run as a mock child. Each appended line records exactly one invocation.
const root = process.env.DSH_SWITCH_TEST_ROOT;
if (!root) throw new Error("An isolated test root is required.");
const fields = [
  "DSH_HOME", "ELECTRON_RUN_AS_NODE", "DSH_SWITCH_TX_TOKEN",
  "DSH_SWITCH_TX_PARENT_PID", "DSH_SWITCH_BOOT_ID", "DSH_SWITCH_STATE_ROOT"
];
const env = Object.fromEntries(fields.map(key => [key, process.env[key] ?? null]));
const record = { pid: process.pid, args: process.argv.slice(2), env };
fs.appendFileSync(path.join(root, "launches.ndjson"), JSON.stringify(record) + "\n");
