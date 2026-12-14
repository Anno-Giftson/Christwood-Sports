const test = require("node:test");
const assert = require("node:assert/strict");

const bar = { innerHTML: "", querySelector: () => null };
const store = new Map();

global.document = {
  getElementById: id => (id === "admin-browser-bar" ? bar : null),
  addEventListener() {},
  body: { insertAdjacentHTML() {} }
};
global.localStorage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value)
};
global.currentSession = { id: "browser-bar-test", role: "AD" };
global.getAdminNavConfig = () => ({
  groups: [{ id: "overview", label: "Overview", tabs: ["dashboard", "students"] }],
  meta: {
    dashboard: { label: "Dashboard" },
    students: { label: "Student Directory" }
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

  assert.match(bar.innerHTML, /admin-browser-shell/);
  assert.match(bar.innerHTML, /admin-browser-tab is-active/);
  assert.match(bar.innerHTML, /role="tab"/);
  assert.match(bar.innerHTML, /aria-selected="true"/);
  assert.match(bar.innerHTML, /admin-browser-tab-close/);
  assert.match(bar.innerHTML, /admin-workspace-newtab-btn/);
  assert.match(bar.innerHTML, /New tab/);
  assert.match(bar.innerHTML, /Student Directory/);
});
