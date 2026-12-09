"use strict";
const { spawnSync } = require("node:child_process");
const { helperPath } = require("./helper-locator.cjs");
const { stat, isFile, fail, retryTransient } = require("./atomic-fs.cjs");

function invoke(command, env, run) {
  const helper = helperPath();
  if (!helper || !isFile(helper)) fail("ENGINE_FAILURE");
  const result = run(helper, [command], { env: { ...process.env, ...env }, windowsHide: true,
    timeout: 10000, maxBuffer: 4 * 1024 * 1024 });
  if (result.error || result.signal || result.status === null) fail("ENGINE_FAILURE");
  const output = typeof result.stdout === "string" ? result.stdout :
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(result.stdout);
  return { output, status: result.status };
}
function queryProcesses(exe, run = spawnSync) {
  try {
    const { output, status } = invoke("query-process", { DSHS_QUERY_EXE: exe }, run);
    const lines = output.split(/\r?\n/);
    if (status !== 0 || lines.pop() !== "" || lines.shift() !== "V1") return null;
    const end = /^END\t(\d+)$/.exec(lines.pop());
    if (!end || Number(end[1]) !== lines.length) return null;
    const seen = new Set(), matches = [];
    for (const line of lines) {
      const row = /^([MOU])\t(\d+)$/.exec(line);
      if (!row || row[1] === "U") return null;
      const pid = Number(row[2]);
      if (!Number.isInteger(pid) || pid < 1 || pid > 0xffffffff || seen.has(pid)) return null;
      seen.add(pid);
      if (row[1] === "M") matches.push(pid);
    }
    return matches;
  } catch { return null; }
}
function moveExclusive(src, dst, run = spawnSync) {
  let previous;
  const stopped = retryTransient(() => {
    if (previous) {
      try { if (!stat(src) || stat(dst)) return previous; }
      catch (error) { return error; }
    }
    const { output, status } = invoke("move-exclusive", { DSHS_MOVE_SRC: src, DSHS_MOVE_DST: dst }, run);
    if (status === 0 && output === "OK\n") return;
    if (status === 4 && output === "ERR\t5\n") fail("UNSAFE_PATH");
    const error = /^ERR\t(\d+)\n$/.exec(output);
    if (status !== 1 || !error) fail("ENGINE_FAILURE");
    const code = ({183:"EEXIST",80:"EEXIST",17:"EXDEV",2:"ENOENT",3:"ENOENT",5:"EPERM",32:"EBUSY",33:"EBUSY"})[error[1]];
    if (!code) fail("ENGINE_FAILURE");
    previous = Object.assign(new Error("Exclusive move failed"), { code, syscall:"MoveFileExW" });
    throw previous;
  });
  if (stopped) throw stopped;
}
function discoverRegistry(run = spawnSync) {
  const { output, status } = invoke("discover-dsh", {}, run);
  if (status !== 0) fail("ENGINE_FAILURE");
  const rows = JSON.parse(output);
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row.InstallLocation !== "string" ||
      typeof row.DisplayIcon !== "string")) fail("ENGINE_PROTOCOL_INVALID");
  return rows;
}
module.exports = { queryProcesses, moveExclusive, discoverRegistry };
