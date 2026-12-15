const test = require("node:test");
const assert = require("node:assert/strict");

const bar = { innerHTML: "", querySelector: () => null };
const store = new Map();
const elements = new Map();
const panels = {
  appendChild(element) {
    if (element?.id) elements.set(element.id, element);
  }
};

global.document = {
  getElementById: id => {
    if (id === "admin-browser-bar") return bar;
    if (id === "admin-panels") return panels;
    return elements.get(id) || null;
  },
  createElement: () => ({ id: "", className: "", innerHTML: "", appendChild() {} }),
  addEventListener() {},
  body: { insertAdjacentHTML() {} }
};
global.localStorage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value)
};
global.currentSession = { id: "browser-bar-test", role: "AD" };
global.getAdminNavConfig = () => ({
  groups: [
    { id: "overview", label: "Overview", tabs: ["dashboard", "students"] },
    { id: "schedule", label: "Schedule & Game Day", tabs: ["games"] }
  ],
  meta: {
    newtab: { label: "New tab", hidden: true },
    dashboard: { label: "Dashboard" },
    students: { label: "Student Directory" },
    games: { label: "Games & Contests" }
  }
});
global.isAdminTabAllowed = () => true;
global.switchAdminTab = () => {};

require("../js/admin-workspace.js");
const workspace = globalThis.AdminWorkspace;

test("browser mode renders a Chrome-style tab strip with actions", () => {
  workspace.init();
  workspace.applyViewMode("browser");
  workspace.openTab("dashboard");
  workspace.openTab("students");
  workspace.openTab("games");

  assert.match(bar.innerHTML, /admin-browser-shell/);
  assert.match(bar.innerHTML, /admin-browser-tab is-active/);
  assert.match(bar.innerHTML, /role="tab"/);
  assert.match(bar.innerHTML, /aria-selected="true"/);
  assert.match(bar.innerHTML, /admin-browser-tab-close/);
  assert.match(bar.innerHTML, /admin-workspace-newtab-btn/);
  assert.match(bar.innerHTML, /New tab/);
  assert.match(bar.innerHTML, /AdminWorkspace\.openNewTab\(\)/);
  assert.match(bar.innerHTML, /Student Directory/);
  assert.match(bar.innerHTML, /Games &amp; Contests/);
  assert.match(bar.innerHTML, /admin-browser-tab-favicon" style="background:#0284c7"/);
  assert.match(bar.innerHTML, /admin-browser-tab-favicon" style="background:#059669"/);
});

test("browser mode opens an inline omnibox and pins tabs", () => {
  workspace.openOmnibox();
  assert.match(bar.innerHTML, /admin-browser-omnibox/);
  assert.match(bar.innerHTML, /Search tabs and sections/);
  assert.match(bar.innerHTML, /admin-browser-omnibox-results/);
  workspace.closeOmnibox();

  const students = workspace.state.tabs.find(entry => entry.tab === "students");
  workspace.pinTab(students.id, true);
  assert.match(bar.innerHTML, /is-pinned/);
  assert.match(bar.innerHTML, /is-pinned/);
  assert.equal(workspace.state.tabs.find(entry => entry.tab === "students").pinned, true);
});

test("new tab opens an in-app tab with a search page", () => {
  workspace.openNewTab();
  const entry = workspace.state.tabs.find(item => item.tab === "newtab");
  assert.ok(entry);
  assert.equal(workspace.state.activeId, entry.id);
  assert.match(bar.innerHTML, /New tab/);
  assert.match(elements.get("admin-panel-newtab").innerHTML, /Search pages/);
});
