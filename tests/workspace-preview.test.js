const test = require("node:test");
const assert = require("node:assert/strict");

const elements = new Map();
const body = {
  innerHTML: "",
  querySelector: () => null
};
const modal = {
  classList: { add() {}, remove() {}, toggle() {}, contains: () => true },
  addEventListener() {}
};
const saved = { textContent: "" };
elements.set("workspace-prefs-body", body);
elements.set("workspace-prefs-modal", modal);
elements.set("workspace-prefs-saved", saved);

global.document = {
  getElementById: id => elements.get(id) || null,
  querySelectorAll: () => [],
  addEventListener() {},
  documentElement: { dataset: {}, style: { setProperty() {} }, classList: { contains: () => false } },
  body: { insertAdjacentHTML() {} }
};
const store = new Map();
global.localStorage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value)
};
global.currentSession = { id: "preview-test", role: "AD" };
global.AdminWorkspace = { applyViewMode() {} };
global.AdvancedFeatures = {
  loadPreferences: async () => ({}),
  savePreferences: async () => true
};

require("../js/workspace-preferences.js");
const prefs = globalThis.WorkspacePreferences;

test("preview reflects the selected density and style", async () => {
  await prefs.save({ density: "tight", style: "casual" });
  prefs.openSettings();
  const html = body.innerHTML;

  assert.match(html, /Tight · Casual/);
  assert.match(html, /padding:0\.5rem/);
  assert.match(html, /border-radius:1\.25rem/);
  assert.match(html, /text-transform:none/);
});

test("preview changes again for spacious minimal", async () => {
  await prefs.save({ density: "spacious", style: "minimal" });
  prefs.openSettings();
  const html = body.innerHTML;

  assert.match(html, /Spacious · Minimal/);
  assert.match(html, /padding:1\.5rem/);
  assert.match(html, /border-radius:0\.5rem/);
  assert.match(html, /box-shadow:none/);
});

test("preview uses a dark surface and readable text in dark mode", async () => {
  const root = global.document.documentElement;
  const original = root.classList;
  root.classList = { contains: name => name === "dark" };
  try {
    await prefs.save({ accent: "blue", density: "comfortable", style: "professional" });
    prefs.openSettings();
    const html = body.innerHTML;

    assert.match(html, /background:#0f172a/);
    assert.match(html, /background:#111827/);
    assert.match(html, /background:#0b1220/);
    assert.match(html, /color:#e2e8f0/);
    assert.match(html, /color:#93c5fd/);
    assert.doesNotMatch(html, /background:#ffffff/);
  } finally {
    root.classList = original;
  }
});
