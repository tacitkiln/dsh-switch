"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { retryTransient, stat, isFile, ensureDir, readJsonStrict, writeJsonAtomic, fail, moveAside, snapshot } = require("../core/atomic-fs.cjs");
const { sha256,digest,treeFingerprint,hostIdentity,sameHost } = require("../core/fingerprint.cjs");
const { extractArchive } = require("../core/asar.cjs");
const { discoverExtensions,assertBuildUserAreaAllowed } = require("../core/plugin.cjs");
const { manifestName,entryMarker,validateImage } = require("../core/guard.cjs");
const { fuseStatus } = require("../core/config.cjs");
const { inside } = require("../core/layout.cjs");

function packageMetadata(file) {
  const result = readJsonStrict(file);
  if (result.kind === "transient_io") throw Object.assign(new Error("Package metadata is inaccessible"),
    {code:result.rawError,syscall:"read"});
  return result.data;
}
function resolveDependency(dep, fromDir, profileDir) {
  if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9_-][a-z0-9._-]*$/i.test(dep) || dep.includes("..")) fail("PLUGIN_LOAD_FAILED",{subcode:"INVALID_NAME"});
  const paths = [fromDir,profileDir];
  try { return path.dirname(require.resolve(dep + "/package.json",{paths})); }
  catch (error) {
    if (!["MODULE_NOT_FOUND","ERR_PACKAGE_PATH_NOT_EXPORTED"].includes(error.code)) throw error;
    try {
      let dir = path.dirname(require.resolve(dep,{paths}));
      while (path.dirname(dir) !== dir) {
        if (packageMetadata(path.join(dir,"package.json"))?.name === dep) return dir;
        dir = path.dirname(dir);
      }
    } catch (fallback) { if (fallback.code !== "MODULE_NOT_FOUND") throw fallback; }
    fail("PLUGIN_LOAD_FAILED",{subcode:"MISSING_DEPENDENCY",module:dep});
  }
}
function included(dir,file) {
  const parts = path.relative(dir,file).toLowerCase().split(path.sep);
  return !parts.includes(".git") && !["node_modules","test","tests"].includes(parts[0]);
}
function copyPackage(dir,to) {
  fs.cpSync(dir,to,{recursive:true,dereference:true,errorOnExist:true,force:false,filter:file=>included(dir,file)});
}
function packageHashes(dir,prefix,hashes) {
  const parents = new Set();
  function scan(parent) {
    const real = fs.realpathSync(parent);
    if (parents.has(real)) fail("PLUGIN_LOAD_FAILED");
    parents.add(real);
    for (const name of fs.readdirSync(parent).sort()) {
      const file = path.join(parent,name);
      if (!included(dir,file)) continue;
      if (fs.statSync(file).isDirectory()) scan(file);
      else hashes.push([prefix + path.relative(dir,file).split(path.sep).join("/"),sha256(fs.realpathSync(file))]);
    }
    parents.delete(real);
  }
  scan(dir);
}
function extensionInputs(ext,profileDir,dest) {
  const visited = new Set(), placed = new Map(), hashes = [];
  const source = fs.realpathSync(ext.dir);
  if (dest) copyPackage(source,dest);
  const root = dest ?? source;
  function walk(root) {
    const dir = fs.realpathSync(root);
    if (visited.has(dir)) return;
    visited.add(dir);
    const meta = packageMetadata(path.join(dir,"package.json"));
    if (!meta) fail("PLUGIN_LOAD_FAILED");
    for (const dep of Object.keys(meta.dependencies ?? {}).sort()) {
      const resolved = fs.realpathSync(resolveDependency(dep,dir,profileDir));
      const file = path.join(resolved,"package.json");
      const pkg = packageMetadata(file);
      if (pkg?.name !== dep || !pkg.version) fail("PLUGIN_LOAD_FAILED",{module:dep});
      const previous = placed.get(dep);
      if (previous && previous.version !== pkg.version) fail("PLUGIN_LOAD_FAILED",{subcode:"DEPS_VERSION_CONFLICT",module:dep});
      if (!previous) {
        placed.set(dep,{version:pkg.version,realpath:resolved});
        const target = dest ? path.join(dest,"node_modules",dep) : resolved;
        if (dest) copyPackage(resolved,target);
        packageHashes(target,"node_modules/"+dep+"/",hashes);
      }
      walk(resolved);
    }
  }
  walk(ext.dir);
  packageHashes(root,"",hashes);
  const meta = packageMetadata(path.join(root,"package.json"));
  if (!meta) fail("PLUGIN_LOAD_FAILED");
  hashes.sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
  return {package:meta.name,version:meta.version,core_sha256:sha256(path.join(root,"lib","core.js")),
    deps_digest:digest(JSON.stringify(hashes))};
}
function matchInputs(manifest,lay) {
  const fields = {};
  try {
    const ext = discoverExtensions(lay.profileDir).find(e=>e.name === manifest.extension.package);
    if (!ext) return {match:false,indeterminate:false,code:"EXTENSION_INPUT_CHANGED",fields};
    const current = extensionInputs(ext,lay.profileDir);
    for (const key of Object.keys(current)) fields[key] = current[key] === manifest.extension[key];
    if (Object.values(fields).every(Boolean)) return {match:true,fields};
  } catch (error) {
    if (error.code !== "PLUGIN_LOAD_FAILED") return {match:false,indeterminate:true,code:"EXTENSION_INPUT_CHANGED",fields};
  }
  return {match:false,indeterminate:false,code:"EXTENSION_INPUT_CHANGED",fields};
}
function prologueEnd(body) {
  const hashbang = /^#![^\r\n]*(?:\r\n|[\r\n]|$)/.exec(body);
  let end = hashbang?.[0].length ?? 0;
  const trivia = /\s+|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\//y;
  const literal = /"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'/y;
  function skipTrivia(offset) {
    trivia.lastIndex = offset;
    while (trivia.exec(body)) offset = trivia.lastIndex;
    return offset;
  }
  for (;;) {
    literal.lastIndex = skipTrivia(end);
    if (!literal.exec(body)) break;
    const after = literal.lastIndex, next = skipTrivia(after);
    if (body[next] === ";") end = next+1;
    else {
      // Automatic semicolon insertion only ends a directive at a statement boundary.
      if (next < body.length && (!/[\r\n\u2028\u2029]/.test(body.slice(after,next)) ||
          /^[([.+*/%<>=?!&|^\x60,-]|^(?:in|instanceof)\b/.test(body.slice(next)))) break;
      end = after;
    }
    if (body.startsWith("\r\n",end)) end += 2;
    else if (body[end] === "\n" || body[end] === "\r") end++;
  }
  return end;
}
function injectGuard(app) {
  // A staged extension may have replaced an extracted directory or installed a link.
  function check(file) {
    const st = fs.lstatSync(file);
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(file)) check(path.join(file,name));
    } else if (!st.isFile() || st.nlink !== 1) fail("UNSAFE_PATH");
  }
  check(app);
  const pkg = readJsonStrict(path.join(app,"package.json")).data;
  const rel = pkg.main.replace(/^\.\//,""), file = path.join(app,rel);
  if (!inside(app,file) || !isFile(file)) fail("ENTRY_MODULE_KIND_UNKNOWN");
  const kind = path.extname(file);
  if (![".cjs",".mjs",".js"].includes(kind)) fail("ENTRY_MODULE_KIND_UNKNOWN");
  const dir = path.join(app,"dsh-switch");
  fs.mkdirSync(dir);
  for (const name of ["guard","fingerprint","atomic-fs","receipt"]) {
    fs.copyFileSync(path.join(__dirname,"../core",name+".cjs"),path.join(dir,name === "guard" ? "verify.cjs" : name+".cjs"));
  }
  fs.writeFileSync(path.join(dir,"guard.cjs"),[
    '"use strict";','const previous = process.noAsar;','process.noAsar = true;',
    'const path = require("node:path");',
    'try { if (require("./verify.cjs").runGuard(path.dirname(__dirname),process.execPath).status !== "PASS") process.exit(42); }',
    'finally { process.noAsar = previous; }'
  ].join("\n"));
  let target = path.relative(path.dirname(file),path.join(dir,"guard.cjs")).replaceAll("\\","/");
  if (!target.startsWith(".")) target = "./"+target;
  const spec = JSON.stringify(target);
  const line = kind === ".mjs" || (kind === ".js" && pkg.type === "module") ? "import "+spec+";" : "require("+spec+");";
  const body = fs.readFileSync(file,"utf8");
  const end = prologueEnd(body);
  let prefix = body.slice(0,end);
  const rest = body.slice(end);
  if (prefix && !/[\r\n]$/.test(prefix)) prefix += "\n";
  if (prefix.length + entryMarker.length > 400) fail("ENTRY_MODULE_KIND_UNKNOWN");
  fs.writeFileSync(file,prefix+entryMarker+"\n"+line+"\n"+rest);
  return {entry:rel,entry_marker:entryMarker};
}
function verified(dir,expected,imageId) {
  try {
    if (!stat(dir)?.isDirectory()) return false;
    const manifest = readJsonStrict(path.join(dir,manifestName)).data;
    if (imageId !== undefined && manifest?.imageId !== imageId) return false;
    validateImage(dir,manifest);
    return !expected || manifest.final_sha256 === expected;
  } catch { return false; }
}
function validatePaths(lay,s) {
  const images = path.join(lay.vaultRoot,"images"), staging = path.join(lay.vaultRoot,".staging");
  if (typeof s?.stagePath !== "string") fail("JOURNAL_INVALID");
  const resources = path.dirname(s.stagePath), session = path.dirname(resources);
  if (s?.type !== "publish-image" || typeof s.committed !== "boolean" ||
      typeof s.tombstonePath !== "string" ||
      !/^purged-[a-f0-9]{12,64}$/.test(s.imageId) || s.targetPath !== path.join(images,s.imageId) ||
      path.dirname(s.tombstonePath) !== images || !/^\.tombstone-[\w-]+$/.test(path.basename(s.tombstonePath)) ||
      !path.basename(s.tombstonePath).endsWith("-"+s.imageId) ||
      !inside(staging,s.stagePath) || path.basename(s.stagePath) !== "app" ||
      path.basename(resources) !== "resources" || path.dirname(session) !== staging ||
      path.resolve(s.stagePath) !== s.stagePath || !/^[a-f0-9]{64}$/.test(s.expectedFinalSha256)) fail("JOURNAL_INVALID");
  for (const file of [images,staging,session,resources,s.targetPath,s.stagePath,s.tombstonePath].filter(p=>stat(p))) {
    if (path.relative(fs.realpathSync(file),file)) fail("UNSAFE_PATH");
  }
}
function publish(ctx,stagePath,manifest) {
  const {lay,assertOwner} = ctx;
  const images = path.join(lay.vaultRoot,"images");
  ensureDir(images);
  const id = manifest.imageId;
  const s = {type:"publish-image",imageId:id,targetPath:path.join(images,id),stagePath,
    tombstonePath:path.join(images,".tombstone-"+randomUUID()+"-"+id),expectedFinalSha256:manifest.final_sha256,committed:false};
  validatePaths(lay,s);
  if (!verified(stagePath,s.expectedFinalSha256,id)) fail("IMAGE_DIRTY");
  const journal = readJsonStrict(lay.journal).data;
  if (journal?.installExe !== lay.exe || journal.vaultRoot !== lay.vaultRoot) fail("JOURNAL_INVALID");
  assertOwner();
  journal.substep = s;
  writeJsonAtomic(lay.journal,journal);
  ctx.onStage?.("before-tombstone");
  assertOwner();
  if (stat(s.targetPath)) fs.renameSync(s.targetPath,s.tombstonePath);
  ctx.onStage?.("after-tombstone");
  assertOwner();
  fs.renameSync(stagePath,s.targetPath);
  ctx.onStage?.("after-publish");
  if (!verified(s.targetPath,s.expectedFinalSha256,id)) fail("IMAGE_DIRTY");
  assertOwner();
  s.committed = true;
  writeJsonAtomic(lay.journal,journal);
  cleanTombstone(lay,s);
  if (journal.op === "publish-image") fs.unlinkSync(lay.journal);
  return s.targetPath;
}
function cleanTombstone(lay,s) {
  if (stat(s.tombstonePath)) {
    if (verified(s.tombstonePath,undefined,s.imageId)) fs.rmSync(s.tombstonePath,{recursive:true});
    else moveAside(s.tombstonePath,path.join(lay.vaultRoot,"quarantine"),"foreign-image");
  }
}
function recoverPublish(lay,journal) {
  const s = journal.substep;
  validatePaths(lay,s);
  if (verified(s.targetPath,s.expectedFinalSha256,s.imageId)) { cleanTombstone(lay,s); return; }
  if (verified(s.targetPath) && !verified(s.targetPath,undefined,s.imageId)) fail("PUBLISH_RECOVERY_AMBIGUOUS");
  if (verified(s.tombstonePath,undefined,s.imageId)) {
    if (stat(s.targetPath)) moveAside(s.targetPath,path.join(lay.vaultRoot,"quarantine"),"foreign-image");
    fs.renameSync(s.tombstonePath,s.targetPath);
    return;
  }
  if (!stat(s.tombstonePath) && verified(s.targetPath,undefined,s.imageId)) return;
  if (!stat(s.targetPath) && !stat(s.tombstonePath) && verified(s.stagePath,s.expectedFinalSha256,s.imageId)) {
    fs.renameSync(s.stagePath,s.targetPath);
    return;
  }
  fail("PUBLISH_RECOVERY_AMBIGUOUS");
}
function previousDrift(lay,extensionName) {
  const images = path.join(lay.vaultRoot,"images");
  const files = [lay.gateManifest];
  if (stat(images)?.isDirectory()) {
    for (const id of fs.readdirSync(images)) {
      if (/^purged-[a-f0-9]{12,64}$/.test(id)) files.push(path.join(images,id,manifestName));
    }
  }
  const previous = files.map(file=>readJsonStrict(file).data)
    .filter(m=>m?.schema?.major===2 && m.extension?.package===extensionName && Array.isArray(m.extension.drift))
    .sort((a,b)=>(b.built_at ?? 0)-(a.built_at ?? 0))[0];
  return previous ? previous.extension.drift.length : null;
}
function requireBuildExtension(profileDir) {
  const list = discoverExtensions(profileDir);
  if (list.length !== 1) fail(list.length ? "MANAGED_EXTENSION_CONFLICT" : "EXTENSION_NOT_FOUND");
  return list[0];
}
function buildImage(ctx,proof) {
  const {lay,owner,assertOwner} = ctx;
  assertOwner();
  assertBuildUserAreaAllowed(lay.dshHome);
  if (fuseStatus(lay.exe,ctx.memo) !== "allowed") fail("HOST_FUSE_BLOCKED");
  const ext = requireBuildExtension(lay.profileDir);
  const stage = path.join(lay.vaultRoot,".staging",process.pid+"-"+randomUUID());
  const app = path.join(stage,"resources","app");
  ensureDir(path.join(stage,"fakehome"));
  try {
    ensureDir(path.dirname(app));
    extractArchive(proof.archive,lay.unpacked,app,projected => {
      const disk = fs.statfsSync(lay.vaultRoot,{bigint:true});
      if (disk.bavail*disk.bsize < BigInt(proof.source.asar_size + 2*projected + 256*1024**2)) fail("DISK_SPACE_LOW");
    });
    const inputs = extensionInputs(ext,lay.profileDir,path.join(stage,"plugin"));
    writeJsonAtomic(path.join(stage,"job.json"),{state:lay.state,dshHome:lay.dshHome});
    const bundled = path.join(lay.resources,"runtime/primary-runtime/dependencies/node/bin/node.exe");
    const runtime = isFile(bundled) ? bundled : process.execPath;
    const env = {...process.env,DSH_HOME:path.join(stage,"fakehome"),DSH_SURFACE:"desktop",
      DSH_SWITCH_TX_TOKEN:owner.ownerId,DSH_SWITCH_TX_PARENT_PID:String(owner.pid)};
    for (const key of Object.keys(env)) if (key.toUpperCase() === "DSH_SWITCH_PROCESS_QUERY") delete env[key];
    if (runtime === bundled) delete env.ELECTRON_RUN_AS_NODE;
    else if (process.versions.electron) env.ELECTRON_RUN_AS_NODE="1";
    const result = spawnSync(runtime,[path.join(__dirname,"staged-child.cjs")],{env,cwd:stage,stdio:"ignore",timeout:120000,windowsHide:true});
    const output = readJsonStrict(path.join(stage,"result.json")).data;
    if (result.status !== 0 || !output?.data) {
      const codes = ["PATCH_HARD_FAILURE","PATCH_HIT_RATE_LOW","PATCH_REPORT_INVALID","USER_AREA_BLOCKED","TX_OWNER_LOST"];
      fail(codes.includes(output?.code) ? output.code : "PLUGIN_LOAD_FAILED");
    }
    const pkg = readJsonStrict(path.join(app,"package.json")).data;
    const guard = injectGuard(app);
    const tree = treeFingerprint(app);
    const imageId = "purged-"+digest(JSON.stringify([proof.source,inputs])).slice(0,24);
    const previous = previousDrift(lay,ext.name);
    const current = output.data.drift.length;
    const drift_trend = {previous,current,delta:previous===null ? null : current-previous};
    const manifest = {schema:{major:2,minor:0},built_at:Date.now(),state_root:lay.stateRoot,imageId,
      source:{...proof.source,dsh_version:pkg.version ?? null},
      extension:{...inputs,...output.data,drift_trend},guard,tree,final_sha256:tree.final_sha256};
    writeJsonAtomic(path.join(app,manifestName),manifest);
    if (!sameHost(hostIdentity(proof.archive,lay,ctx.memo),proof.source) || !matchInputs(manifest,lay).match) fail("BUILD_INPUT_CHANGED");
    assertBuildUserAreaAllowed(lay.dshHome);
    const target = publish(ctx,app,manifest);
    try { retryTransient(() => fs.rmSync(stage,{recursive:true}),{allowNotEmpty:true}); } catch {}
    return {imageId,target,manifest};
  } catch (error) {
    const failure = error.code ? {code:error.code} : {code:"BUILD_FAILED"};
    try { snapshot(path.join(lay.state,"logs"),"purged-attempt-failed-",failure,32768,10); } catch {}
    throw error;
  }
}
module.exports = { validatePaths, buildImage,requireBuildExtension,extensionInputs,matchInputs,injectGuard,publish,recoverPublish,verified };

