"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { decodeEvents } = require("../engine/core/events.cjs");

const children = new Set();
function stopEngines() {
  for (const child of children) child.kill();
}
function invalid() {
  return Object.assign(new Error("Invalid engine response"), { code: "ENGINE_PROTOCOL_INVALID" });
}

// A result becomes authoritative only after the child's stdout closes and its exit code agrees.
function eventReader(requested, onEvent = () => {}) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let tail = "", result, total = 0;
  function feed(bytes) {
    total += bytes.length;
    if (total > 8 * 1024 * 1024) throw invalid();
    let chunk;
    try { chunk = decoder.decode(bytes, { stream: true }); } catch { throw invalid(); }
    const lines = (tail + chunk).split("\n");
    tail = lines.pop();
    for (const line of lines) {
      let row;
      try { row = JSON.parse(line); } catch { throw invalid(); }
      if (result || !row || typeof row !== "object") throw invalid();
      if (row.type === "result") result = row;
      else if (row.type === "progress" && typeof row.stage === "string") onEvent(row);
      else if (row.type === "warn" && typeof row.code === "string") onEvent(row);
      else throw invalid();
    }
  }
  function finish(exitCode) {
    try { if (decoder.decode() || tail || result?.requestedAction !== requested) throw invalid(); }
    catch { throw invalid(); }
    return decodeEvents(JSON.stringify(result) + "\n", exitCode);
  }
  return { feed, finish };
}

function launchSpec({ action, mode, stateRoot, cli, exe, runtime = process.execPath, output, confirmation, env = process.env }) {
  const childEnv = { ...env };
  for (const key of ["ELECTRON_RUN_AS_NODE", "DSH_SWITCH_TX_TOKEN", "DSH_SWITCH_TX_PARENT_PID"]) delete childEnv[key];
  for (const key of Object.keys(childEnv)) if (key.toUpperCase() === "DSH_SWITCH_PROCESS_QUERY") delete childEnv[key];
  const bundled = exe && path.join(path.dirname(exe), "resources/runtime/primary-runtime/dependencies/node/bin/node.exe");
  const useBundled = action === "build" && bundled && fs.lstatSync(bundled, { throwIfNoEntry: false })?.isFile();
  if (!useBundled) childEnv.ELECTRON_RUN_AS_NODE = "1";
  const args = [cli, action, "--json-events", "--state-root", stateRoot];
  if (["status", "doctor", "verify"].includes(action)) args.push("--read-only");
  if (mode) args.push("--mode", mode);
  if (output) args.push("--output", output);
  if (confirmation) args.push("--confirm-sha256", confirmation);
  return { command: useBundled ? bundled : runtime, args, env: childEnv };
}

function runEngine(options, onEvent) {
  const { command, args, env } = launchSpec(options);
  const requested = options.action === "start" ? "start-" + (options.mode === "patched" ? "purged" : options.mode) : options.action;
  const reader = eventReader(requested, onEvent);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let error, settled = false;
    children.add(child);
    function settle(fn, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      children.delete(child);
      fn(value);
    }
    function abort(cause) {
      if (error) return;
      error = cause;
      child.kill();
    }
    const timer = setTimeout(() => abort(invalid()), ["status","doctor","verify"].includes(options.action) ? 45000 : 300000);
    child.stderr.resume();
    child.stdout.on("data", bytes => {
      if (!error) try { reader.feed(bytes); } catch (caught) { abort(caught); }
    });
    child.once("error", cause => settle(reject, error ?? cause));
    child.once("close", code => {
      try { if (error) throw error; settle(resolve, reader.finish(code)); } catch (caught) { settle(reject, caught); }
    });
  });
}
module.exports = { eventReader, launchSpec, runEngine, stopEngines };
