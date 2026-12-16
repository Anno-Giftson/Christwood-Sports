const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const classList = () => ({ add() {}, remove() {}, toggle() {}, contains: () => false });
const bar = { innerHTML: "", querySelector: () => null, classList: classList() };
const store = new Map();
const elements = new Map();
const adminView = { classList: classList(), insertBefore: element => remember(element) };
const adminLayout = { classList: classList() };
const browserView = { classList: classList(), appendChild: element => remember(element) };
const remember = element => {
  if (element?.id) elements.set(element.id, element);
};
const panels = {
  appendChild: remember,
  style: {},
  dataset: {},
  offsetParent: {},
  addEventListener() {},
  getBoundingClientRect: () => ({ width: 800, height: 600, right: 1000, bottom: 700 })
};

global.document = {
  getElementById: id => {
    if (id === "admin-browser-bar") return bar;
    if (id === "admin-panels") return panels;
    if (id === "admin-view") return adminView;
    if (id === "admin-layout") return adminLayout;
    if (id === "admin-browser-view") return browserView;
    return elements.get(id) || null;
  },
  createElement: () => ({
    id: "",
    className: "",
    innerHTML: "",
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    appendChild: remember,
    insertBefore: remember,
    addEventListener() {},
    remove() {},
    querySelector: () => null,
    querySelectorAll: () => []
  }),
  addEventListener() {},
  body: { appendChild: remember, insertAdjacentHTML() {} }
};
global.localStorage = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value)
};
global.window = globalThis;
global.location = { href: "https://example.test/portal/", origin: "https://example.test" };
const messageListeners = [];
global.addEventListener = (type, listener) => {
  if (type === "message") messageListeners.push(listener);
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
    games: { label: "Games & Contests" },
    archives: { label: "Archives" }
  }
});
global.isAdminTabAllowed = () => true;
global.switchAdminTab = () => {};

require("../js/admin-workspace.js");
const workspace = global.window.AdminWorkspace;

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

test("browser tabs expose per-tab and per-pane refresh controls", () => {
  try {
    workspace.applyViewMode("browser");
    workspace.openTab("dashboard");
    workspace.openTab("students");
    assert.match(bar.innerHTML, /admin-browser-tab-refresh/);
    assert.match(bar.innerHTML, /aria-label="Refresh tab"/);
    workspace.openSplitView("students", "left");
    const shell = elements.get("admin-split-shell");
    assert.match(shell.innerHTML, /aria-label="Refresh left pane"/);
    assert.match(shell.innerHTML, /aria-label="Refresh right pane"/);
  } finally {
    workspace.closeSplitView();
  }
});

test("tabs can be reordered", () => {
  workspace.applyViewMode("browser");
  workspace.openTab("dashboard");
  workspace.openTab("students");
  workspace.openTab("games");
  const games = workspace.state.tabs.find(entry => entry.tab === "games");
  const dashboard = workspace.state.tabs.find(entry => entry.tab === "dashboard");
  workspace.moveTab(games.id, dashboard.id);
  const order = workspace.state.tabs.map(entry => entry.tab);
  assert.ok(order.indexOf("games") < order.indexOf("dashboard"));
});

test("split view keeps the browser tab strip visible", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "css", "app.css"), "utf8");
  const splitRules = [...css.matchAll(/#admin-view\.admin-workspace-split[^{]+\{[^}]*\}/g)].map(match => match[0]);
  assert.ok(splitRules.some(rule => rule.includes("#admin-layout")));
  assert.ok(splitRules.every(rule => !rule.includes("#admin-browser-bar")));
});

test("browser full screen toggles and persists", () => {
  const key = "christwood-admin-workspace:browser-bar-test";
  workspace.applyViewMode("browser");
  if (workspace.state.browserFullscreen) workspace.toggleBrowserFullscreen();
  workspace.toggleBrowserFullscreen();
  assert.equal(workspace.state.browserFullscreen, true);
  assert.match(bar.innerHTML, /aria-label="Exit full screen"/);
  assert.equal(JSON.parse(store.get(key)).browserFullscreen, true);
  workspace.toggleBrowserFullscreen();
  assert.equal(workspace.state.browserFullscreen, false);
  assert.match(bar.innerHTML, /aria-label="Full screen"/);
  assert.equal(JSON.parse(store.get(key)).browserFullscreen, false);
});

test("browser panel size is restored after reload", () => {
  const key = "christwood_admin_panel_size_v1:browser-bar-test";
  store.set(key, JSON.stringify({ width: 777, height: 555 }));
  workspace.applyViewMode("browser");
  assert.equal(panels.style.width, "777px");
  assert.equal(panels.style.height, "555px");
  workspace.applyViewMode("classic");
  assert.equal(panels.style.width, "");
  assert.equal(panels.style.height, "");
  store.delete(key);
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

test("split view embeds the two selected tabs side by side", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openSplitView("students", "left");
    const shell = elements.get("admin-split-shell");
    assert.ok(shell);
    assert.match(shell.innerHTML, /admin-split-grid/);
    assert.match(shell.innerHTML, /adminTab=students&amp;pane=1/);
    assert.match(shell.innerHTML, /adminTab=games&amp;pane=1/);
    workspace.closeSplitView();
    assert.match(shell.innerHTML, /^$/);
  } finally {
    global.window = previousWindow;
  }
});

test("split view renders as one combined tab in the strip", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openSplitView("students", "left");
    const studentId = workspace.state.tabs.find(entry => entry.tab === "students").id;
    const gamesId = workspace.state.tabs.find(entry => entry.tab === "games").id;
    const html = bar.innerHTML;
    assert.match(html, /data-split-tab="1"/);
    assert.match(html, /Student Directory \+ Games &amp; Contests/);
    assert.ok(!html.includes(`data-tab-id="${studentId}"`));
    assert.ok(!html.includes(`data-tab-id="${gamesId}"`));
    workspace.closeSplitView();
    assert.ok(!bar.innerHTML.includes('data-split-tab="1"'));
    assert.ok(bar.innerHTML.includes(`data-tab-id="${studentId}"`));
    assert.ok(bar.innerHTML.includes(`data-tab-id="${gamesId}"`));
  } finally {
    global.window = previousWindow;
  }
});

test("new tab page renders when the pane runs in classic mode", () => {
  workspace.applyViewMode("classic");
  workspace.onAdminTabChanged("newtab");
  assert.match(elements.get("admin-panel-newtab").innerHTML, /Search pages/);
  workspace.applyViewMode("browser");
});

test("split state is persisted and cleared with the split", () => {
  const key = "christwood-admin-workspace:browser-bar-test";
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openSplitView("students", "left");
    const saved = JSON.parse(store.get(key));
    assert.equal(saved.splitOpen, true);
    assert.equal(saved.splitActive, true);
    assert.equal(saved.splitLeftTab, "students");
    assert.equal(saved.splitRightTab, "games");
    workspace.closeSplitView();
    const closed = JSON.parse(store.get(key));
    assert.equal(closed.splitOpen, false);
    assert.equal(closed.splitActive, false);
    assert.equal(closed.splitLeftTab, "");
    assert.equal(closed.splitRightTab, "");
  } finally {
    global.window = previousWindow;
  }
});

test("switching tabs keeps the split tab grouped", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openSplitView("students", "left");
    assert.equal(workspace.state.splitOpen, true);
    assert.equal(workspace.state.splitActive, true);
    assert.match(bar.innerHTML, /Student Directory \+ Games/);
    workspace.openTab("dashboard");
    assert.equal(workspace.state.splitOpen, true);
    assert.equal(workspace.state.splitActive, false);
    assert.equal(workspace.state.splitLeftTab, "students");
    assert.equal(workspace.state.splitRightTab, "games");
    assert.match(bar.innerHTML, /class="admin-browser-tab\s+is-split"/);
    assert.match(elements.get("admin-split-shell").innerHTML, /admin-split-left/);
    workspace.activateSplit();
    assert.equal(workspace.state.splitActive, true);
    assert.ok(bar.innerHTML.includes("is-active is-split"));
    workspace.closeSplitView();
    assert.equal(workspace.state.splitOpen, false);
    assert.ok(!bar.innerHTML.includes("data-split-tab"));
  } finally {
    workspace.closeSplitView();
    global.window = previousWindow;
  }
});

test("closing the active tab falls back to the split tab", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openSplitView("students", "left");
    workspace.openTab("dashboard");
    assert.equal(workspace.state.splitActive, false);
    workspace.closeTab(workspace.state.activeId);
    assert.equal(workspace.state.splitOpen, true);
    const activeEntry = workspace.state.tabs.find(entry => entry.id === workspace.state.activeId);
    assert.ok(activeEntry);
    assert.ok(activeEntry.id !== workspace.state.splitLeftId && activeEntry.id !== workspace.state.splitRightId);
  } finally {
    workspace.closeSplitView();
    global.window = previousWindow;
  }
});

test("pane iframes do not overwrite the parent workspace state", () => {
  const key = "christwood-admin-workspace:browser-bar-test";
  const original = store.get(key);
  store.set(key, JSON.stringify({ marker: "parent" }));
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/?pane=1#view/admin", search: "?pane=1" } };
  try {
    workspace.openTab("dashboard");
  } finally {
    global.window = previousWindow;
  }
  assert.equal(store.get(key), JSON.stringify({ marker: "parent" }));
  if (original === undefined) store.delete(key);
  else store.set(key, original);
});

test("address bar changes the active tab by key or label", () => {
  workspace.applyViewMode("browser");
  workspace.openTab("dashboard");
  assert.match(bar.innerHTML, /admin-address-input/);
  assert.match(bar.innerHTML, /value="dashboard"/);
  assert.equal(workspace.navigateActiveTab("games"), true);
  assert.equal(workspace.state.tabs.find(entry => entry.id === workspace.state.activeId).tab, "games");
  assert.equal(workspace.navigateActiveTab("Student Directory"), true);
  assert.equal(workspace.state.tabs.find(entry => entry.id === workspace.state.activeId).tab, "students");
  assert.equal(workspace.navigateActiveTab("not a real page"), false);
  assert.equal(workspace.state.tabs.find(entry => entry.id === workspace.state.activeId).tab, "students");
});

test("address bar suggests matching pages", () => {
  const students = workspace.addressSuggestions("stud");
  assert.ok(students.some(result => result.tab === "students"));
  assert.ok(workspace.addressSuggestions("gam").some(result => result.tab === "games"));
  assert.ok(workspace.addressSuggestions("new").some(result => result.tab === "newtab"));
  assert.deepEqual(workspace.addressSuggestions("zzzz"), []);
});

test("embedded pane navigation updates the parent split tab", () => {
  try {
    workspace.applyViewMode("browser");
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openSplitView("students", "left");

    const leftWindow = {};
    const rightWindow = {};
    const addressHost = { innerHTML: "" };
    const leftFrame = { contentWindow: leftWindow, dataset: { tab: "students" }, title: "" };
    const rightFrame = { contentWindow: rightWindow, dataset: { tab: "games" }, title: "" };
    elements.set("admin-split-left", leftFrame);
    elements.set("admin-split-right", rightFrame);
    const shell = elements.get("admin-split-shell");
    shell.querySelector = selector => selector.includes('[data-split-address="left"]') ? addressHost : null;

    assert.equal(messageListeners.length, 1);
    messageListeners[0]({
      origin: "https://example.test",
      source: leftWindow,
      data: { type: "csw-admin-tab-change", tab: "archives" }
    });

    assert.equal(workspace.state.splitLeftTab, "archives");
    assert.equal(workspace.state.tabs.find(entry => entry.id === workspace.state.splitLeftId).tab, "archives");
    assert.equal(leftFrame.dataset.tab, "archives");
    assert.match(addressHost.innerHTML, /value="archives"/);
    assert.match(bar.innerHTML, /Archives \+ Games &amp; Contests/);
  } finally {
    workspace.closeSplitView();
    elements.delete("admin-split-left");
    elements.delete("admin-split-right");
    const shell = elements.get("admin-split-shell");
    if (shell) shell.querySelector = () => null;
  }
});

test("embedded pane shortcut opens a standalone new tab", () => {
  try {
    workspace.applyViewMode("browser");
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openSplitView("students", "left");

    const leftWindow = {};
    const rightWindow = {};
    const leftFrame = { contentWindow: leftWindow, dataset: { tab: "students" }, title: "" };
    const rightFrame = { contentWindow: rightWindow, dataset: { tab: "games" }, title: "" };
    elements.set("admin-split-left", leftFrame);
    elements.set("admin-split-right", rightFrame);
    const tabsBefore = workspace.state.tabs.length;

    messageListeners[0]({
      origin: "https://example.test",
      source: rightWindow,
      data: { type: "csw-admin-shortcut", shortcut: "new-tab" }
    });

    const state = workspace.state;
    assert.equal(state.splitActive, false);
    assert.equal(state.splitOpen, true);
    assert.equal(state.tabs.length, tabsBefore + 1);
    assert.equal(state.tabs.find(entry => entry.id === state.activeId)?.tab, "newtab");
    assert.match(bar.innerHTML, /New tab/);
  } finally {
    workspace.closeSplitView();
    elements.delete("admin-split-left");
    elements.delete("admin-split-right");
  }
});

test("split view gives each pane its own address bar", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    workspace.applyViewMode("browser");
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openSplitView("students", "left");
    const html = elements.get("admin-split-shell").innerHTML;
    assert.equal((html.match(/admin-address-input/g) || []).length, 2);
    assert.match(html, /value="students"/);
    assert.match(html, /value="games"/);
    assert.ok(!bar.innerHTML.includes("admin-address-input"));
    assert.equal(workspace.navigateSplitPane("right", "newtab"), true);
    assert.equal(workspace.state.splitRightTab, "newtab");
    assert.match(elements.get("admin-split-shell").innerHTML, /value="newtab"/);
    assert.equal(workspace.navigateSplitPane("right", "not a real page"), false);
    assert.equal(workspace.state.splitRightTab, "newtab");
    workspace.closeSplitView();
  } finally {
    global.window = previousWindow;
  }
});

test("split view can replace one pane without losing the other", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openTab("dashboard");
    workspace.openSplitView("students", "left");
    workspace.openSplitView("games", "right");
    const html = elements.get("admin-split-shell").innerHTML;
    assert.ok(html.indexOf("adminTab=students&amp;pane=1") < html.indexOf("adminTab=games&amp;pane=1"));
    assert.ok(!html.includes("adminTab=teams&amp;pane=1"));
    workspace.closeSplitView();
  } finally {
    global.window = previousWindow;
  }
});

test("a new tab opens outside split view", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    workspace.openTab("students");
    workspace.openTab("games");
    workspace.openSplitView("students", "left");
    workspace.openNewTab();
    const state = workspace.state;
    assert.equal(state.splitActive, false);
    assert.equal(state.splitOpen, true);
    assert.equal(state.splitLeftTab, "students");
    assert.equal(state.splitRightTab, "games");
    assert.equal(state.tabs.find(entry => entry.id === state.activeId)?.tab, "newtab");
    assert.match(bar.innerHTML, /New tab/);
    assert.match(bar.innerHTML, /data-split-tab="1"/);
    workspace.closeSplitView();
  } finally {
    global.window = previousWindow;
  }
});

test("split view can show a new tab in both panes", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    workspace.openNewTab();
    workspace.openSplitView("newtab", "left");
    const html = elements.get("admin-split-shell").innerHTML;
    assert.equal((html.match(/adminTab=newtab&amp;pane=1/g) || []).length, 2);
    assert.match(bar.innerHTML, /data-split-tab="1"/);
    assert.match(bar.innerHTML, /New tab \+ New tab/);
    workspace.closeSplitView();
  } finally {
    global.window = previousWindow;
  }
});

test("a torn-off tab opens a draggable floating window", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" }, innerWidth: 1200, innerHeight: 800 };
  try {
    const id = workspace.openFloatingWindow("games");
    assert.ok(id);
    const win = elements.get(id);
    assert.ok(win);
    assert.match(win.innerHTML, /admin-floating-header/);
    assert.match(win.innerHTML, /adminTab=games&amp;pane=1/);
    assert.match(win.innerHTML, /Split right/);
    assert.match(win.innerHTML, /Open in browser tab/);
  } finally {
    global.window = previousWindow;
  }
});

test("admin tab URLs support pane embeds and direct browser tabs", () => {
  const previousWindow = global.window;
  global.window = { location: { href: "https://example.test/portal/" } };
  try {
    assert.equal(
      workspace.adminTabUrl("students"),
      "https://example.test/portal/?adminTab=students#view/admin"
    );
    assert.equal(
      workspace.adminTabUrl("students", { pane: true }),
      "https://example.test/portal/?adminTab=students&pane=1#view/admin"
    );
  } finally {
    global.window = previousWindow;
  }
});
