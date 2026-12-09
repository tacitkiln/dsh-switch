"use strict";
const appVersion = require("./core/version.cjs");
const os = require("node:os");
const { writeAtomic } = require("./core/atomic-fs.cjs");
const allowedStates = new Set(["OFFICIAL","PURGED","STALE","FOREIGN","SWITCHING","BUILDING","NO_ASAR"]);
const levels = new Set(["installer_verified","local_baseline_verified","user_confirmed_local","unverified_blocked"]);
function crc32(buffer) {
  let crc = -1;
  for (const b of buffer) {
    crc ^= b;
    for (let i=0;i<8;i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
}
function zipJson(data) {
  const name=Buffer.from("diagnostics.json"), body=Buffer.from(JSON.stringify(data,null,2));
  const local=Buffer.alloc(30), central=Buffer.alloc(46), end=Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20,4);
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20,4); central.writeUInt16LE(20,6);
  const checksum=crc32(body);
  for (const [head,offset] of [[local,14],[central,16]]) {
    head.writeUInt32LE(checksum,offset);
    head.writeUInt32LE(body.length,offset+4); head.writeUInt32LE(body.length,offset+8);
    head.writeUInt16LE(name.length,offset+12);
  }
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1,8); end.writeUInt16LE(1,10);
  end.writeUInt32LE(central.length+name.length,12); end.writeUInt32LE(local.length+name.length+body.length,16);
  return Buffer.concat([local,name,body,central,name,end]);
}
function sanitized(status,manifest,knownCodes) {
  const r=status.readiness ?? {};
  const counts = Object.create(null);
  for (const {code} of r.blockers ?? []) if (knownCodes.has(code)) counts[code] = (counts[code] ?? 0)+1;
  const ready = {};
  for (const key of ["canLaunchOfficial","canLaunchPatched","canAdopt","layoutClean","layoutConflict"]) ready[key]=r[key]===true;
  return {appVersion,windowsBuild:os.release().match(/^\d+(?:\.\d+){0,3}/)?.[0],
    state:allowedStates.has(status.state) ? status.state : null, readiness:ready,
    provenance:levels.has(r.provenanceLevel) ? r.provenanceLevel : null,errors:counts,
    pathCategories:["<DSH_INSTALL>","<DSH_HOME>","<STATE_ROOT>","<VAULT_ROOT>"],
    extensionVersion:/^\d+\.\d+\.\d+$/.test(manifest?.extension?.version) ? manifest.extension.version : null,
    drift:(Array.isArray(manifest?.extension?.drift) ? manifest.extension.drift : []).filter(row=>row && typeof row==="object" && !Array.isArray(row)).slice(0,512).map((row,i)=>({index:i+1,
      missing:Number.isSafeInteger(row.missing_count) ? row.missing_count : null,
      targets:Array.isArray(row.target_files) ? row.target_files.length : 0}))};
}
function exportDiagnostics(file,status,manifest,codes) { writeAtomic(file,zipJson(sanitized(status,manifest,codes))); }
module.exports={ sanitized,exportDiagnostics };

