"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { app, dialog, shell } = require("electron");
const appRoot = path.join(process.env.DSH_SWITCH_TEST_ROOT,"app");
const feed = require(path.join(appRoot,"src/main/update-check.cjs"));
const root = process.env.DSH_SWITCH_TEST_ROOT;
if (!root || path.dirname(process.env.LOCALAPPDATA) !== root) throw new Error("Isolated profile required");
const stateRoot = path.join(process.env.LOCALAPPDATA, "DSH Switch");
const cfg = JSON.parse(fs.readFileSync(path.join(stateRoot, "config.json")));
for (const target of [cfg.exe, cfg.dshHome, cfg.stateRoot]) {
  assert.ok(path.resolve(target).startsWith(root + path.sep));
}
app.setPath("appData", process.env.APPDATA);
app.setPath("crashDumps", path.join(root, "crash"));
const zip = path.join(root, "diagnostics.zip");
dialog.showSaveDialog = async () => ({ canceled: false, filePath: zip });
const requests = [], opened = [];
const checkUpdate = feed.checkUpdate;
feed.checkUpdate = current => checkUpdate(current, undefined, url => {
  requests.push(url.href);
  return { tag_name: "v" + current };
});
shell.openExternal = async url => { opened.push(url); };
const limit = setTimeout(() => { console.error("Smoke deadline exceeded"); app.exit(1); }, 150000);
app.once("browser-window-created", (_event, win) => {
  const errors = [];
  win.webContents.on("console-message", details => {
    if (details.level === "error") errors.push(details.message);
  });
  win.webContents.on("preload-error", (_e, _path, error) => errors.push(String(error)));
  win.webContents.once("did-finish-load", async () => {
    const js = code => win.webContents.executeJavaScript(code);
    async function until(code) {
      const deadline = performance.now()+60000;
      while (performance.now()<deadline) {
        if (await js(code)) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      const details = await js("document.querySelector('.feedback').textContent");
      throw new Error("Window condition timed out: " + code + "\n" + details);
    }
    try {
      assert.equal(app.getPath("userData"), path.join(stateRoot, "electron-userdata"));
      assert.notEqual(app.getPath("userData"), path.join(process.env.APPDATA, "DeepSeek Harness"));
      assert.equal(win.webContents.getLastWebPreferences().sandbox, true);
      assert.equal(win.webContents.getLastWebPreferences().contextIsolation, true);
      assert.equal(win.webContents.getLastWebPreferences().nodeIntegration, false);
      assert.equal(await js("typeof require + '/' + typeof process"), "undefined/undefined");
      await until("!document.getElementById('official').disabled && !document.getElementById('patched').disabled");
      assert.equal(await js("document.querySelectorAll('#actions button').length"), 3);
      assert.equal(await js("document.documentElement.lang"), "en");
      assert.equal(await js("document.getElementById('mode').textContent"), "Official Mode");
      const picture = await win.webContents.capturePage();
      assert.ok(!picture.isEmpty());
      fs.writeFileSync(path.join(root, "home.png"), picture.toPNG());
      // The synthetic executable is deliberately not a PE. A failed graphical launch
      // must return the engine verdict, restore Official Mode and keep this window open.
      assert.deepEqual(await js("window.dsh.autoClose(true)"), { ok: true });
      await js("document.getElementById('patched').click()");
      await until("!document.getElementById('progress').hidden");
      await until("document.getElementById('raw').textContent.includes('OFFICIAL_LAUNCH_FAILED') && !document.getElementById('official').disabled");
      assert.equal(await js("document.getElementById('mode').textContent"), "Official Mode");
      assert.equal(await js("JSON.parse(document.getElementById('raw').textContent).result.rolledBack"), true);
      const protectedDir = path.join(cfg.dshHome, ".agent-presets", "liangshen");
      fs.mkdirSync(protectedDir, { recursive: true });
      await js("document.getElementById('refresh').click()");
      await until("document.getElementById('patched').disabled && !document.getElementById('rescue').disabled && !document.getElementById('official').disabled");
      await js("document.getElementById('toolsNav').click()");
      await until("document.querySelector('#checks [data-verdict=pass]')");
      assert.equal(await js("document.querySelectorAll('#checks li').length"), 8);
      assert.equal(await js("document.querySelector('#driftTable tbody').rows.length"), 1);
      await js("document.getElementById('export').click()");
      await until("document.getElementById('message').textContent === 'Diagnostic ZIP saved.'");
      assert.equal(fs.readFileSync(zip).readUInt32LE(), 0x04034b50);
      await js("document.getElementById('settingsNav').click()");
      assert.equal(await js("document.querySelectorAll('#language option').length"), 5);
      const { about, hasReference } = await js("window.dsh.initialize()");
      assert.equal(about.version, require("../../package.json").version);
      assert.equal(about.author, "TacitKiln");
      assert.equal(about.hasRepository, true);
      assert.equal(hasReference, false);
      assert.equal(await js("document.getElementById('reference').hidden"), true);
      assert.equal(await js("document.getElementById('aboutVersion').textContent"), "DSH Switch v" + about.version);
      for (const id of ["aboutAuthorLabel", "aboutAuthor"]) {
        assert.equal(await js("document.getElementById('" + id + "').hidden"), !about.author);
      }
      assert.equal(await js("document.getElementById('aboutAuthor').textContent"), about.author ?? "");
      assert.equal(await js("document.getElementById('repository').hidden"), !about.hasRepository);
      assert.deepEqual(requests, []);
      await js("document.getElementById('update').click()");
      await until("document.getElementById('updateStatus').textContent === 'You have the current release.'");
      assert.deepEqual(requests, ["https://api.github.com/repos/tacitkiln/dsh-switch/releases/latest"]);
      win.setContentSize(480, win.getContentSize()[1]);
      for (const lang of ["fr", "ru", "es", "zh-CN", "en"]) {
        await js("document.getElementById('language').value=" + JSON.stringify(lang) + ";document.getElementById('language').dispatchEvent(new Event('change'))");
        await until("document.documentElement.lang===" + JSON.stringify(lang));
        await js("document.getElementById('toolsNav').click()");
        await until("!document.getElementById('tools').hidden && document.querySelector('#checks [data-verdict=pass]')");
        const rows = await js(`Array.from(document.querySelectorAll('#checks li'), row => {
          const desc = row.querySelector('small'), badge = row.querySelector('.verdict');
          return { text: desc.textContent, fits: desc.scrollWidth <= desc.clientWidth,
            rightAligned: Math.abs(badge.getBoundingClientRect().right - row.getBoundingClientRect().right) < 1 };
        })`);
        const ui = require("../../locales/" + lang + ".json").ui;
        const ids = ["layout", "provenance", "hostIdentity", "extensionInputs", "guardAndTree", "profile", "updateChannel", "processVisibility"];
        assert.deepEqual(rows.map(row => row.text), ids.map(id => ui[id + "Desc"]));
        for (const row of rows) assert.ok(row.fits && row.rightAligned, lang + ": " + row.text);
        await js("document.getElementById('settingsNav').click()");
        await until("!document.getElementById('settings').hidden");
      }
      assert.deepEqual(await js("window.dsh.openLink('repository')"), { ok: true });
      assert.deepEqual(await js("window.dsh.openLink('release')"), { ok: true });
      assert.deepEqual(await js("window.dsh.openLink('reference')"), { ok:false, code:"ENGINE_FAILURE", params:{operation:"link"} });
      assert.deepEqual(opened, ["https://github.com/tacitkiln/dsh-switch", "https://github.com/tacitkiln/dsh-switch/releases"]);
      assert.equal(await js("(() => { try { window.dsh.action('uninstall'); } catch { return true; } return false; })()"), true);
      await js("document.querySelector('#settings .back').click()");
      // An unbound local candidate must trigger one digest-specific confirmation.
      const archive = path.join(path.dirname(cfg.exe), "resources", "app.asar");
      const backup = archive + ".bak";
      const rawFs = require("original-fs");
      rawFs.renameSync(archive, backup);
      // Model a previously unbound installation by giving the fixture a new identity.
      rawFs.appendFileSync(cfg.exe, "fixture revision");
      await js("document.getElementById('refresh').click()");
      await until("document.getElementById('origin').textContent === 'Local copy awaiting confirmation'");
      await js("document.getElementById('official').click()");
      await until("document.getElementById('confirmDialog').open && !document.getElementById('confirmDetails').hidden");
      await js("document.querySelector('dialog button[value=cancel]').click()");
      await until("!document.getElementById('confirmDialog').open && !document.getElementById('rescue').disabled");
      assert.ok(rawFs.existsSync(backup));
      await js("document.getElementById('rescue').click()");
      await until("document.getElementById('confirmDialog').open");
      await js("document.querySelector('dialog button[value=yes]').click()");
      await until("document.getElementById('message').textContent === 'Official Mode restored'");
      assert.ok(rawFs.existsSync(archive));
      assert.equal(rawFs.existsSync(backup), false);
      assert.equal(await js("document.getElementById('origin').textContent"), "User-confirmed local match");
      assert.deepEqual(errors, []);
      clearTimeout(limit);
      console.log("DESKTOP_SMOKE_PASS");
      app.exit(0);
    } catch (error) { console.error(error); app.exit(1); }
  });
});
require(path.join(appRoot,require("../../package.json").main));
