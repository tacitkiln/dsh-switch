"use strict";
{
  const shapes = {
    brand: '<path fill="currentColor" stroke="none" d="M2 10Q5 10 8 8l7-6q0 5-5 9l-3 2q-3 0-5-3Zm3 6q4-1 8-4l8-7q0 6-5 10l-6 5q-3 0-5-4Z"/>',
    tools: '<path d="M14 5a5 5 0 0 0-6 6l-5 5a2.5 2.5 0 0 0 4 4l5-5a5 5 0 0 0 6-6l-3 3-3-3 3-4Z"/>',
    settings: '<path d="m9 4 1-2h4l1 2 2 1 2-.2 2 3-1.2 2v3l1.2 2-2 3-2-.2-2 1-1 2h-4l-1-2-2-1-2 .2-2-3 1.2-2v-3L3 8l2-3 2 .2Z"/><circle cx="12" cy="11.5" r="3"/>',
    refresh: '<path d="M20 10a8 8 0 1 0-1 7M20 4v6h-6"/>',
    arrow: '<path d="m9 5 7 7-7 7"/>', back: '<path d="m12 5-7 7 7 7M5 12h15"/>',
    shield: '<path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Z"/><path d="m8 12 3 3 5-6"/>',
    unlock: '<rect x="4" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7a5 5 0 0 1 10 0M11.5 14v3"/>',
    recover: '<path d="M3 10a9 9 0 1 1 2 9M3 4v6h6M12 7v5l3 2"/>'
  };
  for (const node of document.querySelectorAll("[data-icon]")) {
    node.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + shapes[node.dataset.icon] + '</svg>';
  }
}
