"use strict";
const { fail } = require("./atomic-fs.cjs");
function decodeEvents(output,exitCode) {
  if (typeof output !== "string" || !output.endsWith("\n")) fail("ENGINE_PROTOCOL_INVALID");
  let result;
  for(const line of output.trimEnd().split(/\r?\n/)) {
    let row;
    try {row=JSON.parse(line);} catch {fail("ENGINE_PROTOCOL_INVALID");}
    if (result || !["warn","progress","result"].includes(row?.type)) fail("ENGINE_PROTOCOL_INVALID");
    if (row.type==="result") result=row;
  }
  if (typeof result?.ok !== "boolean" || typeof result.requestedAction !== "string" ||
      typeof result.launched !== "boolean" || typeof result.rolledBack !== "boolean" ||
      !["finalState","code","params","data"].every(key=>Object.hasOwn(result,key)) ||
      ![null,"OFFICIAL","PURGED","STALE","FOREIGN","SWITCHING","BUILDING","NO_ASAR"].includes(result.finalState) ||
      (result.code!==null && typeof result.code!=="string") ||
      !result.params || typeof result.params!=="object" || Array.isArray(result.params) ||
      exitCode !== (result.ok ? 0 : 1)) fail("ENGINE_PROTOCOL_INVALID");
  return result;
}
module.exports={decodeEvents};

