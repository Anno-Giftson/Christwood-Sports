const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

require("../js/admin-workspace.js");
require("../js/workspace-preferences.js");

const prefs = globalThis.WorkspacePreferences;
const workspace = globalThis.AdminWorkspace;

test("workspace preferences keep supported layout, accent, density, style, and nav groups", () => {
  assert.deepEqual(
    prefs.normalize({ viewMode: "browser", accent: "teal", density: "compact", style: "casual", navGroupMode: "expanded" }),
    { viewMode: "browser", accent: "teal", density: "compact", style: "casual", navGroupMode: "expanded" }
  );
});

test("workspace preferences fall back to defaults for unknown values", () => {
  assert.deepEqual(
    prefs.normalize({ viewMode: "unknown", accent: "unknown", density: "unknown", style: "unknown" }),
    prefs.DEFAULTS
  );
  assert.deepEqual(prefs.normalize(null), prefs.DEFAULTS);
});

test("workspace preferences expose every command center layout", () => {
  assert.deepEqual(Object.keys(prefs.VIEW_MODES), ["classic", "browser", "focus", "launchpad"]);
  assert.equal(prefs.VIEW_MODES.classic.label, "Classic");
});

test("workspace preferences expose every sidebar heading mode", () => {
  assert.deepEqual(Object.keys(prefs.NAV_GROUP_MODES), ["collapsed", "active", "expanded"]);
  assert.equal(prefs.DEFAULTS.navGroupMode, "collapsed");
});

test("admin workspace opens tabs, navigates history, and closes tabs", () => {
  const store = new Map();
  global.localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value)
  };
  global.currentSession = { id: "workspace-test", role: "AD" };
  global.getAdminNavConfig = () => ({
    groups: [{ id: "overview", label: "Overview", tabs: ["dashboard", "games", "students"] }],
    meta: {
      dashboard: { label: "Dashboard" },
      games: { label: "Games & Contests" },
      students: { label: "Student Directory" }
    }
  });
  global.isAdminTabAllowed = () => true;
  const switches = [];
  global.switchAdminTab = (tab, options) => switches.push({ tab, options });

  workspace.applyViewMode("browser");
  workspace.openTab("dashboard");
  workspace.openTab("games");

  assert.equal(workspace.state.tabs.length, 2);
  assert.equal(workspace.state.activeId, workspace.state.tabs[1].id);
  assert.deepEqual(workspace.state.tabs.map(tab => tab.tab), ["dashboard", "games"]);
  assert.equal(workspace.state.history.length, 2);

  workspace.back();
  assert.equal(workspace.state.activeId, workspace.state.tabs[0].id);
  workspace.forward();
  assert.equal(workspace.state.activeId, workspace.state.tabs[1].id);

  workspace.openTab("games");
  assert.equal(workspace.state.tabs.length, 2);

  workspace.closeTab(workspace.state.activeId);
  assert.equal(workspace.state.tabs.length, 1);
  assert.equal(workspace.state.tabs[0].tab, "dashboard");
  assert.equal(workspace.state.activeId, workspace.state.tabs[0].id);

  assert.ok(switches.some(call => call.tab === "games"));
  assert.ok(store.get("christwood-admin-workspace:workspace-test"));
});

test("admin workspace ignores sections the current user cannot access", () => {
  global.currentSession = { id: "workspace-coach", role: "COACH" };
  global.isAdminTabAllowed = tab => tab === "games";
  const before = workspace.state.tabs.length;

  workspace.openTab("students");

  assert.equal(workspace.state.tabs.length, before);
});

test("admin workspace normalizes unknown view modes to classic", () => {
  workspace.applyViewMode("unsupported");
  assert.equal(workspace.state.mode, "classic");
});

test("personal settings exposes the sidebar heading preference", () => {
  const root = path.join(__dirname, "..");
  const admin = fs.readFileSync(path.join(root, "js", "advanced-admin.js"), "utf8");

  assert.match(admin, /id="af-nav-group-mode"/);
  assert.match(admin, /WorkspacePreferences\?\.setNavGroupMode/);
});

test("customize view stacks above the My Settings dialog", () => {
  const root = path.join(__dirname, "..");
  const preferences = fs.readFileSync(path.join(root, "js", "workspace-preferences.js"), "utf8");
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");

  assert.match(preferences, /id="workspace-prefs-modal"[^>]*z-\[260\]/);
  assert.match(index, /id="personal-settings-modal"[^>]*z-\[250\]/);
});
