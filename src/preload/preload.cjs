"use strict";
const { contextBridge, ipcRenderer } = require("electron");
const langs = ["en", "zh-CN", "fr", "ru", "es"];
const modes = ["official", "patched", "rescue", "prune", "export"];
function oneOf(value, options) {
  if (!options.includes(value)) throw new TypeError("Invalid option");
  return value;
}
// Expose named operations only. Neither renderer-provided channels nor URLs cross the bridge.
contextBridge.exposeInMainWorld("dsh", {
  initialize: () => ipcRenderer.invoke("switch:init"),
  snapshot: (view = "home") => ipcRenderer.invoke("switch:snapshot", oneOf(view, ["home", "tools"])),
  action: (name, digest = null) => {
    if (digest !== null && (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest))) throw new TypeError("Invalid fingerprint");
    return ipcRenderer.invoke("switch:action", oneOf(name, modes), digest);
  },
  browse: () => ipcRenderer.invoke("switch:browse"),
  language: lang => ipcRenderer.invoke("switch:language", oneOf(lang, langs)),
  autoClose: enabled => {
    if (typeof enabled !== "boolean") throw new TypeError("Expected boolean");
    return ipcRenderer.invoke("switch:autoClose", enabled);
  },
  update: () => ipcRenderer.invoke("switch:update"),
  openLink: kind => ipcRenderer.invoke("switch:link", oneOf(kind, ["reference", "release", "repository"])),
  onProgress: callback => {
    if (typeof callback !== "function") throw new TypeError("Expected callback");
    const listener = (_event, value) => callback(value);
    ipcRenderer.on("switch:progress", listener);
    return () => ipcRenderer.removeListener("switch:progress", listener);
  }
});
