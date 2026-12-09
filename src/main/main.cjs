"use strict";
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, session } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { localStateRoot } = require("../engine/core/layout.cjs");
const { loadConfig, saveConfig, discover } = app.isPackaged
  ? require(path.join(process.resourcesPath,"engine/core/config.cjs")) : require("../engine/core/config.cjs");
const { ensureDir, readJsonStrict, writeJsonAtomic } = require("../engine/core/atomic-fs.cjs");
const { runEngine, stopEngines } = require("./runner.cjs");
const { desktopState } = require("./desktop-state.cjs");
const { available, isVerifiedLaunch } = require("./actions.cjs");
const { externalLink, checkUpdate } = require("./update-check.cjs");

const { root: stateRoot, code: storageNotice } = localStateRoot();
app.setName("DSH Switch");
ensureDir(path.join(stateRoot, "electron-userdata"));
app.setPath("userData", path.join(stateRoot, "electron-userdata"));
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
else start();

function start() {
  const root = path.resolve(__dirname, "../..");
  const entry = path.join(root, "src/renderer/index.html");
  const page = pathToFileURL(entry).href;
  const cli = app.isPackaged ? path.join(process.resourcesPath, "engine/cli.cjs") : path.join(root, "src/engine/cli.cjs");
  const languages = ["en", "zh-CN", "fr", "ru", "es"];
  const settingsFile = path.join(stateRoot, "desktop.json");
  const saved = readJsonStrict(settingsFile).data;
  const prefs = { language: languages.includes(saved?.language) ? saved.language : "en", autoClose: saved?.autoClose === true };
  const dictionaries = new Map(languages.map(lang =>
    [lang, JSON.parse(fs.readFileSync(path.join(root, "locales", lang + ".json"), "utf8"))]));
  const dictionary = lang => dictionaries.get(lang);
  const snapshots = new Map();
  let configGen = 0;
  app.on("before-quit", stopEngines);
  const texts = () => dictionary(prefs.language).ui;
  let win, active = false, selection;
  const { version, author: packageAuthor } = require("../../package.json");
  const authorName = typeof packageAuthor === "string" ? packageAuthor : packageAuthor?.name;
  const author = typeof authorName === "string" ? authorName.trim() || null : null;
  function config() {
    const cfg = loadConfig(stateRoot);
    if (!cfg.exe) {
      const found = discover(cfg);
      if (found.length === 1) cfg.exe = found[0];
    }
    return cfg;
  }
  function invoke(name, fn) {
    ipcMain.handle("switch:" + name, async (event, ...args) => {
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
          event.senderFrame.url !== page) throw new Error("Untrusted frame");
      try { return await fn(...args); }
      catch (error) { return { ok: false, code: error.code ?? "ENGINE_FAILURE", params: { operation: name } }; }
    });
  }
  function engine(cfg, action, options = {}, onEvent) {
    return runEngine({ cli, stateRoot, exe: cfg.exe, action, ...options }, onEvent);
  }
  async function snapshot(view) {
    if (!["home", "tools"].includes(view)) throw new Error("Invalid view");
    const cfg = config();
    let result = { ok: false, code: "INSTALL_SELECTION_REQUIRED" };
    if (cfg.exe) {
      try { result = await engine(cfg, view === "tools" ? "doctor" : "status"); }
      catch (error) { result = { ok: false, code: error.code ?? "ENGINE_PROTOCOL_INVALID" }; }
    }
    let info = {};
    if (result.data) {
      try { info = await desktopState(cfg, view === "tools", result.data.proof.source); }
      catch (error) { info = { profileKnown: false, error: error.code ?? "ENGINE_FAILURE" }; }
    }
    const data = result.data;
    return { ...result, data: data && {
      state: data.state, readiness: data.readiness, inputMatch: data.inputMatch,
      level: data.proof.needsConfirmation ? "pending" : data.proof.level,
      digest: data.proof.needsConfirmation ? data.proof.source?.asar_sha256 : null,
      channel: data.proof.updateYmlPresent, checklist: data.checklist
    }, exe: cfg.exe ?? null, info, storageNotice,
    allowed: Object.fromEntries(["official", "patched", "rescue"].map(a => [a, available(a, data, cfg.exe)])) };
  }
  invoke("init", () => ({ prefs, dict: dictionary(prefs.language), version,
    about: { version, author, hasRepository: !!externalLink("repository") },
    endonyms: Object.fromEntries(languages.map(lang => [lang, dictionary(lang).ui.endonym])),
    hasReference: !!externalLink("reference") }));
  invoke("snapshot", view => {
    const gen = configGen;
    const key = gen + "/" + view;
    if (!snapshots.has(key)) {
      snapshots.set(key, snapshot(view).then(data => {
        if (gen === configGen) selection = data.exe;
        return data;
      }).finally(() => snapshots.delete(key)));
    }
    return snapshots.get(key);
  });
  invoke("language", lang => {
    if (!languages.includes(lang)) throw new Error("Invalid language");
    writeJsonAtomic(settingsFile, { ...prefs, language: lang });
    prefs.language = lang;
    return { ok: true, dict: dictionary(lang) };
  });
  invoke("autoClose", enabled => {
    if (typeof enabled !== "boolean") throw new Error("Invalid setting");
    writeJsonAtomic(settingsFile, { ...prefs, autoClose: enabled });
    prefs.autoClose = enabled;
    return { ok: true };
  });
  invoke("browse", async () => {
    if (active) return { ok: false, code: "LOCK_BUSY" };
    const pick = await dialog.showOpenDialog(win, { title: texts().browse, properties: ["openFile"],
      filters: [{ name: "DSH", extensions: ["exe"] }] });
    if (pick.canceled) return { ok: true, canceled: true };
    const exe = pick.filePaths[0];
    if (active || !path.isAbsolute(exe) || !/\.exe$/i.test(exe) || !fs.lstatSync(exe).isFile() ||
        !fs.statSync(path.join(path.dirname(exe), "resources"), { throwIfNoEntry: false })?.isDirectory())
      return { ok: false, code: "INSTALL_MISSING" };
    saveConfig({ ...loadConfig(stateRoot), exe });
    configGen++;
    selection = exe;
    return { ok: true };
  });
  invoke("action", async (name, confirmation) => {
    if (!["official", "patched", "rescue", "prune", "export"].includes(name) ||
        (confirmation !== null && (typeof confirmation !== "string" || !/^[a-f0-9]{64}$/.test(confirmation))))
      return { ok: false, code: "INVALID_ACTION" };
    if (active) return { ok: false, code: "LOCK_BUSY" };
    configGen++;
    active = true;
    try {
      const cfg = config();
      if (!cfg.exe || cfg.exe !== selection) return { ok: false, code: "INSTALL_SELECTION_REQUIRED" };
      // Pin auto-discovery to the installation displayed to the user for the entire command.
      if (!loadConfig(stateRoot).exe) saveConfig(cfg);
      let output;
      if (name === "export") {
        const pick = await dialog.showSaveDialog(win, { title: texts().export, defaultPath: "DSH-Switch-diagnostics.zip",
          filters: [{ name: "ZIP", extensions: ["zip"] }] });
        if (pick.canceled) return { ok: true, canceled: true };
        output = pick.filePath;
      }
      const startMode = ["official", "patched"].includes(name);
      if (startMode) {
        const status = await engine(cfg, "status");
        if (!status.ok) return status;
        if (!available(name, status.data, cfg.exe)) return { ok: false, code: "KEEP_NOT_READY" };
      }
      const result = await engine(cfg, startMode ? "start" : name, {
        mode: startMode ? name : undefined, confirmation, output
      }, row => { if (!win.isDestroyed()) win.webContents.send("switch:progress", row); });
      if (prefs.autoClose && isVerifiedLaunch(name, result)) setImmediate(() => win.close());
      return result;
    } finally { active = false; configGen++; }
  });
  invoke("update", async () => {
    try { return { ok: true, ...await checkUpdate(version) }; }
    catch { return { ok: false, code: "updateFailed" }; }
  });
  invoke("link", async kind => {
    const reference = externalLink(kind);
    if (!reference || new URL(reference).origin !== "https://github.com") throw new Error("Invalid external link");
    await shell.openExternal(reference);
    return { ok: true };
  });
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    nativeTheme.themeSource = "system";
    session.defaultSession.setPermissionCheckHandler(() => false);
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, respond) => respond(false));
    win = new BrowserWindow({ width: 480, height: 560, minWidth: 400, minHeight: 460, maxWidth: 1000, maxHeight: 1200,
      title: "DSH Switch", icon: path.join(root, "assets/icons/icon.ico"), autoHideMenuBar: true, show: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#191c21" : "#f4f6f8",
      webPreferences: { preload: path.join(root, "src/preload/preload.cjs"), sandbox: true,
        contextIsolation: true, nodeIntegration: false, webviewTag: false }
    });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", event => event.preventDefault());
    win.webContents.on("will-attach-webview", event => event.preventDefault());
    win.on("close", event => { if (active) event.preventDefault(); });
    win.once("ready-to-show", () => win.show());
    await win.loadFile(entry);
  }).catch(error => { console.error(error.message); app.exit(1); });
  app.on("window-all-closed", () => app.quit());
}
