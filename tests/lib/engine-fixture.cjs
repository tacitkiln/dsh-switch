"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { syntheticHost, syntheticExtension } = require("./fixtures.cjs");
const { layout } = require("../../src/engine/core/layout.cjs");
const { execute } = require("../../src/engine/cli.cjs");
const { writeJsonAtomic } = require("../../src/engine/core/atomic-fs.cjs");
function fixture(branch,extraFiles) {
  const cfg = syntheticHost(extraFiles), lay = layout(cfg);
  const ext = branch && syntheticExtension(cfg.profileDir,branch);
  const deps = {running:()=>[],spawnHost:async()=>{throw new Error("Unexpected launch");}};
  const call=(action,options={},overrides={})=>execute(action,{cfg,...options},{...deps,...overrides});
  return { cfg,lay,ext,call,profile:path.join(lay.profileDir,"package.json") };
}
function json(file) {return JSON.parse(fs.readFileSync(file,"utf8"));}
module.exports = {fixture,json,save:writeJsonAtomic};

