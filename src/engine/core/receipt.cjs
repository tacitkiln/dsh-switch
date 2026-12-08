"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { ensureDir, readJsonStrict, writeJsonAtomic, retain, fail, stat } = require("./atomic-fs.cjs");
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function receiptFile(state,id,pid) {
  if (id && !uuid.test(id)) fail("BOOT_ID_INVALID");
  return path.join(state,"receipts",(id || "no-launcher-" + pid) + ".json");
}
function writeReceipt(state,receipt) {
  const file = receiptFile(state,receipt.boot_id,receipt.pid), dir = path.dirname(file);
  ensureDir(dir);
  for (const name of fs.readdirSync(dir)) {
    if (!/^(?:[a-f\d-]{36}|no-launcher-\d+)\.json$/i.test(name)) continue;
    const item = path.join(dir,name), st = stat(item);
    if (st?.isFile() && Date.now()-st.mtimeMs > 300000) fs.rmSync(item,{force:true});
  }
  const active = readJsonStrict(path.join(state,"boot-intent.json")).data?.boot_id;
  const keep = new Set([path.basename(file)]);
  if (uuid.test(active)) keep.add(active+".json");
  if (Buffer.byteLength(JSON.stringify(receipt)) > 8192) receipt = {...receipt,params:{}};
  writeJsonAtomic(file,receipt);
  retain(dir,/^(?:[a-f\d-]{36}|no-launcher-\d+)\.json$/i,128,keep);
}
function beginBoot(lay,image,source) {
  if (stat(lay["boot-intent"])) fail("BOOT_IN_PROGRESS");
  const intent = {boot_id:randomUUID(),image_id:image,installExe:lay.exe,asarSha256:source.asar_sha256,startedAt:Date.now()};
  writeJsonAtomic(lay["boot-intent"],intent);
  return intent;
}
function consume(lay,intent) {
  if (readJsonStrict(lay["boot-intent"]).data?.boot_id === intent.boot_id) fs.rmSync(lay["boot-intent"],{force:true});
  fs.rmSync(receiptFile(lay.state,intent.boot_id),{force:true});
}
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function waitBoot({lay,intent,pid,running,rollback,recordRollback,terminate,
  ownedAlive=()=>false,now=Date.now,pause=sleep,timeout=45000}) {
  const deadline = now()+timeout;
  let code;
  do {
    const row = readJsonStrict(receiptFile(lay.state,intent.boot_id)).data;
    const matches = row?.boot_id === intent.boot_id && row.image_id === intent.image_id && row.pid === pid;
    const pids = running(lay.exe);
    if (matches && row.status === "REFUSE") { code = row.code; break; }
    if (pids && !pids.includes(pid) && ownedAlive(pid) === false) {
      if (pids.length) { consume(lay,intent); return {ok:false,launched:false,code:"ALREADY_RUNNING_UNVERIFIED"}; }
      code = "BOOT_EXITED"; break;
    }
    if (pids && matches && row.status === "PASS") {
      await pause(500);
      const again = running(lay.exe);
      if (again?.includes(pid)) { consume(lay,intent); return {ok:true,launched:true,code:"LAUNCHED_VERIFIED"}; }
      if (again && !again.includes(pid) && ownedAlive(pid) === false) {
        if (again.length) {
          consume(lay,intent);
          return {ok:false,launched:false,code:"ALREADY_RUNNING_UNVERIFIED"};
        }
        code="BOOT_EXITED";
        break;
      }
    }
    if (now() >= deadline) {
      consume(lay,intent);
      return {ok:false,launched:!!pids?.length || ownedAlive(pid)===true,code:"UNVERIFIED_RUNNING"};
    }
    await pause(200);
  } while (true);
  recordRollback(code);
  consume(lay,intent);
  if (running(lay.exe)?.includes(pid)) terminate(pid);
  const end = now()+15000;
  while (true) {
    const rows = running(lay.exe);
    if (rows && !rows.length && ownedAlive(pid) === false) break;
    if (rows === null || now() >= end) fail("ROLLBACK_PROCESS_BUSY");
    await pause(250);
  }
  const launch = await rollback(code);
  return {ok:false,launched:true,rolledBack:true,finalState:"OFFICIAL",code,...launch};
}
module.exports = { writeReceipt, receiptFile, beginBoot, consume, waitBoot };

