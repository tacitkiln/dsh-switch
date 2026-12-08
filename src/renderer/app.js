"use strict";
const $ = id => document.getElementById(id);
const api = window.dsh;
const checkIds = ["layout", "provenance", "hostIdentity", "extensionInputs", "guardAndTree", "profile", "updateChannel", "processVisibility"];
const stages = { inspect: ["stageInspect", 12], restore: ["stageRestore", 48], prepare: ["stagePrepare", 28],
  "before-tombstone": ["stagePublish", 56], "after-tombstone": ["stagePublish", 64], "after-publish": ["stagePublish", 74], boot: ["stageBoot", 88] };
let state = {}, view = "home", busy = false, deciding = false, result, update, warnings = [], stage, started, generation = 0, poll;
function set(id, value) { $(id).textContent = value; }
function paragraph(parent, text) {
  const p = document.createElement("p");
  p.textContent = text;
  parent.append(p);
}
function bytes(size) {
  if (!Number.isFinite(size)) return tr("unknown");
  const unit = size >= 1048576 ? "megabyte" : size >= 1024 ? "kilobyte" : "byte";
  const divisor = unit === "megabyte" ? 1048576 : unit === "kilobyte" ? 1024 : 1;
  return new Intl.NumberFormat(document.documentElement.lang, { style: "unit", unit, maximumFractionDigits: 1 }).format(size / divisor);
}
function feedback() {
  const blockers = state.data?.readiness.blockers ?? [];
  const items = [...warnings];
  if (!result?.ok && result?.code) items.unshift(result);
  if (!state.ok && state.code) items.push(state);
  if (state.info?.error) items.push({ code: state.info.error });
  if (state.storageNotice) items.push({ code: state.storageNotice });
  if (!result?.ok) items.push(...blockers);
  const unique = [...new Map(items.map(x => [x.code, x])).values()];
  const first = unique[0];
  const messages = $("messages");
  messages.replaceChildren();
  const done = result?.ok && !result.canceled;
  let label = tr(state.data ? "ready" : "checking");
  if (done) label = tr(result.label, { count: result.data?.removed?.length ?? 0 });
  if (first && !done) label = friendly(first.code).title;
  if (busy) label = tr(stages[stage]?.[0] ?? "stageInspect");
  set("message", label);
  for (const item of unique) {
    const msg = friendly(item.code);
    if (item !== first || done || busy) paragraph(messages, msg.title);
    paragraph(messages, msg.body + " " + msg.action);
  }
  if (result?.rolledBack) paragraph(messages, tr("rolledBack"));
  $("wait").hidden = !state.data || !(state.running === null || state.running?.length > 0 || result?.code === "DSH_NOT_STOPPED");
  $("progress").hidden = !busy;
  $("progress").value = stages[stage]?.[1] ?? 5;
  set("elapsed", busy ? tr("elapsed", { seconds: Math.floor((Date.now() - started) / 1000) }) : "");
  const technical = { state: state.data?.state, blockers, warnings, result: result && {
    requestedAction: result.requestedAction, code: result.code, params: result.params, finalState: result.finalState,
    rolledBack: result.rolledBack, launched: result.launched
  }, error: state.ok === false ? state.code : undefined, inputs: state.data?.inputMatch?.fields };
  set("raw", JSON.stringify(technical, null, 2));
  $("detailBox").hidden = !state.data && !first && !result;
  document.querySelector(".feedback").dataset.tone = !result?.ok && result?.code ? "fail" : first ? "warn" : "ok";
}
function paint() {
  const d = state.data, info = state.info ?? {};
  const mode = d?.state === "OFFICIAL" && d.readiness.layoutClean ? "officialMode" :
    d?.state === "PURGED" ? "patchedMode" : state.ok === undefined ? "checking" : "attention";
  set("mode", tr(mode));
  set("origin", tr(d?.level ?? "unknown"));
  set("runningStatus", tr(Array.isArray(state.running) ? (state.running.length ? "running" : "stopped") : "unknown"));
  const verdict = id => d?.checklist?.find(item => item.id === id)?.status;
  const noImage = d?.state === "OFFICIAL" && d.readiness.layoutClean;
  const host = verdict("hostIdentity") ?? (d?.state === "PURGED" ? "pass" : noImage ? "na" : "unknown");
  const ext = verdict("extensionInputs") ?? (d?.inputMatch ? (d.inputMatch.match ? "pass" : "fail") : noImage ? "na" : "unknown");
  set("match", tr(host) + " / " + tr(ext));
  for (const name of ["official", "patched", "rescue"]) $(name).disabled = busy || deciding || !state.allowed?.[name];
  for (const name of ["prune", "export"]) $(name).disabled = busy || deciding || !state.exe;
  $("browse").disabled = $("refresh").disabled = busy;
  set("exe", state.exe ?? tr("none"));
  set("extensions", info.extensions?.length ? info.extensions.map(e => e.name + " " + e.version).join(", ") : tr(info.profileKnown === false ? "unknown" : "none"));
  set("images", bytes(info.images)); set("quarantine", bytes(info.quarantine));
  $("checks").replaceChildren(...checkIds.map(id => {
    const li = document.createElement("li"), status = document.createElement("span");
    const title = document.createElement("span"), description = document.createElement("small");
    title.textContent = tr(id);
    description.textContent = tr(id + "Desc");
    description.title = description.textContent;
    status.className = "verdict";
    status.dataset.verdict = verdict(id) ?? "unknown";
    status.textContent = tr(status.dataset.verdict);
    li.append(title, description, status);
    return li;
  }));
  const rows = info.drift ?? [];
  const trend = info.trend;
  const delta = trend?.delta;
  const trendText = trend ? tr(delta == null ? "firstBuild" : "trend",
    { current: trend.current, delta: delta > 0 ? "+" + delta : delta }) : "";
  set("trend", [info.cached ? tr("cachedReport") : "", trendText,
    !info.drift ? tr("noManifest") : rows.length ? "" : tr("noDrift")].filter(Boolean).join(" · "));
  $("driftTable").hidden = !rows.length;
  $("driftTable").tBodies[0].replaceChildren(...rows.map(row => {
    const line = document.createElement("tr");
    for (const value of [row?.name ?? row?.patch_id, Array.isArray(row?.target_files) ? row.target_files.join(", ") : null,
      row?.missing_count, row?.expected_anchor_hint]) {
      const cell = line.insertCell(); cell.textContent = value ?? "—";
    }
    return line;
  }));
  $("toolsNav").classList.toggle("notice", !!rows.length);
  $("settingsNav").classList.toggle("notice", update?.status === "available");
  $("releases").hidden = update?.status !== "available";
  set("updateStatus", update ? (update.ok ? tr(update.status, update) : Object.values(friendly(update.code)).join(" ")) : "");
  feedback();
}
async function refresh() {
  clearTimeout(poll);
  const id = ++generation;
  const data = await api.snapshot(view === "tools" ? "tools" : "home");
  if (id !== generation) return;
  state = data;
  paint();
  if (!busy && state.data && (!Array.isArray(state.running) || state.running.length)) {
    poll = setTimeout(() => refresh().catch(showFailure), 4000);
  }
}
async function navigate(name) {
  view = name;
  for (const id of ["home", "tools", "settings"]) $(id).hidden = id !== name;
  for (const id of ["tools", "settings"]) $(id + "Nav").setAttribute("aria-pressed", String(id === name));
  window.scrollTo(0, 0);
  await refresh();
}
function confirmAction(name, digest) {
  const needDigest = !!digest;
  if (!needDigest && !["rescue", "prune"].includes(name)) return Promise.resolve(true);
  const modal = $("confirmDialog"), proof = friendly("PROVENANCE_CONFIRMATION_REQUIRED");
  set("dialogTitle", needDigest ? proof.title : tr(name));
  set("dialogBody", [name === "rescue" ? tr("confirmRescue") : name === "prune" ? tr("confirmPrune") : "", needDigest ? proof.body : ""].filter(Boolean).join(" "));
  set("dialogAction", needDigest ? proof.action : "");
  $("confirmDetails").hidden = !needDigest;
  $("confirmDetails").open = false;
  set("confirmRaw", digest ? "SHA-256\n" + digest : "");
  modal.returnValue = "cancel";
  modal.showModal();
  return new Promise(resolve => modal.addEventListener("close", () => resolve(modal.returnValue === "yes"), { once: true }));
}
async function act(name) {
  if (busy || deciding) return;
  clearTimeout(poll);
  ++generation;
  const digest = name !== "export" && state.data?.readiness.blockers.some(b => b.code === "PROVENANCE_CONFIRMATION_REQUIRED") ? state.data.digest : null;
  deciding = true;
  paint();
  let accepted;
  try { accepted = await confirmAction(name, digest); }
  finally { deciding = false; }
  if (!accepted) { await refresh(); return; }
  busy = true; result = null; warnings = []; stage = "inspect"; started = Date.now();
  paint();
  const clock = setInterval(() => set("elapsed", tr("elapsed", { seconds: Math.floor((Date.now() - started) / 1000) })), 500);
  try {
    const response = await api.action(name, digest ?? null);
    result = response.canceled ? null : { ...response, label: ({ official: "launched", patched: "launched", rescue: "recovered", prune: "pruned", export: "exported" })[name] };
  } finally {
    clearInterval(clock); busy = false;
    await refresh();
  }
}
function showFailure(error) {
  result = { ok: false, code: "ENGINE_FAILURE", params: { detail: String(error?.message ?? error) } };
  if (dictionary) feedback();
}
function bind(id, event, callback) {
  $(id).addEventListener(event, () => Promise.resolve().then(callback).catch(showFailure));
}
async function init() {
  const setup = await api.initialize();
  translate(setup.dict, setup.prefs.language);
  for (const [lang, name] of Object.entries(setup.endonyms)) $("language").add(new Option(name, lang));
  $("language").value = setup.prefs.language;
  $("autoClose").checked = setup.prefs.autoClose;
  $("reference").hidden = !setup.hasReference;
  set("aboutVersion", "DSH Switch v" + setup.about.version);
  set("aboutAuthor", setup.about.author ?? "");
  $("aboutAuthorLabel").hidden = $("aboutAuthor").hidden = !setup.about.author;
  $("repository").hidden = !setup.about.hasRepository;
  for (const name of ["official", "patched", "rescue", "prune", "export"]) bind(name, "click", () => act(name));
  for (const name of ["tools", "settings"]) bind(name + "Nav", "click", () => navigate(view === name ? "home" : name));
  for (const btn of document.querySelectorAll(".back")) btn.onclick = () => navigate("home").catch(showFailure);
  bind("refresh", "click", () => { result = null; warnings = []; return refresh(); });
  bind("browse", "click", async () => {
    const r = await api.browse();
    if (!r.canceled) { result = r.ok ? null : r; warnings = []; await refresh(); }
  });
  bind("language", "change", async () => {
    const lang = $("language").value;
    const r = await api.language(lang);
    if (r.ok) translate(r.dict, lang);
    else { $("language").value = document.documentElement.lang; result = r; }
    paint();
  });
  bind("autoClose", "change", async () => {
    const r = await api.autoClose($("autoClose").checked);
    if (!r.ok) { $("autoClose").checked = !$("autoClose").checked; result = r; paint(); }
  });
  bind("update", "click", async () => {
    $("update").disabled = true;
    try { update = await api.update(); paint(); } finally { $("update").disabled = false; }
  });
  for (const [button, kind] of [["reference", "reference"], ["releases", "release"], ["repository", "repository"]]) bind(button, "click", async () => {
    const r = await api.openLink(kind); if (!r.ok) { result = r; paint(); }
  });
  api.onProgress(event => {
    if (!busy) return;
    if (event.type === "warn") warnings.push(event);
    if (event.type === "progress") stage = event.stage;
    feedback();
  });
  paint();
  await refresh();
}
init().catch(showFailure);
