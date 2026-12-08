"use strict";
let dictionary;
function tr(key, params = {}) {
  const phrase = dictionary?.ui[key];
  return (phrase ?? dictionary?.ui.unknown ?? "").replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
}
function translate(dict, lang) {
  dictionary = dict;
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll("[data-t]")) el.textContent = tr(el.dataset.t);
  for (const el of document.querySelectorAll("[data-label]")) {
    el.title = tr(el.dataset.label);
    el.setAttribute("aria-label", el.title);
  }
}
function friendly(code) {
  return dictionary.errors[code] ?? dictionary.shell[code] ?? dictionary.errors.ENGINE_FAILURE;
}
