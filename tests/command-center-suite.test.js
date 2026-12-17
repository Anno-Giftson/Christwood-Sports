const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("js/command-center-suite.js", "utf8");

function loadSuite(overrides = {}) {
  const noop = () => {};
  const store = new Map();
  const context = {
    console,
    document: {
      readyState: "loading",
      addEventListener: noop,
      getElementById: () => null,
      createElement: () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, appendChild: noop, remove: noop, querySelector: () => null, addEventListener: noop }),
      body: { appendChild: noop }
    },
    navigator: { onLine: true },
    localStorage: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: key => store.delete(key)
    },
    currentSession: { id: "suite-test", role: "AD", name: "Test AD" },
    state: { teams: [], games: [], practices: [], announcements: [], studentDirectory: [], staffUsers: [], teamForms: [] },
    AdvancedFeatures: { state: { notifications: [], photoSubmissions: [], volunteerEvents: [], parentProfiles: [], parentLinks: [], formResponses: [], equipment: [], overdueCheckouts: [], volunteerSignups: [] } },
    escapeHtml: value => String(value ?? ""),
    showToast: noop,
    setTimeout,
    clearTimeout,
    ...overrides
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(source, context, { filename: "js/command-center-suite.js" });
  return context;
}

test("command center parses overlapping time windows", () => {
  const context = loadSuite();
  const { parseTimeRange, rangesOverlap } = context.CommandCenter._test;
  assert.equal(parseTimeRange("3:15 PM - 5:15 PM").join(","), "915,1035");
  assert.equal(rangesOverlap([960, 1080], [990, 1080]), true);
  assert.equal(rangesOverlap([960, 1020], [1020, 1080]), false);
});

test("conflict radar finds athlete, coach, and facility overlaps", () => {
  const context = loadSuite();
  const conflicts = context.CommandCenter._test.findSchedulingConflicts([
    { kind: "game", id: "g1", teamId: "t1", date: "2026-12-10", time: "4:00 PM", location: "Main Ground", label: "Football vs A", emails: ["athlete@example.com"] },
    { kind: "practice", id: "p1", teamId: "t2", date: "2026-12-10", time: "4:30 PM - 6:00 PM", location: "main ground", label: "Basketball practice", emails: ["athlete@example.com"] }
  ], [
    { id: "t1", coach: "Coach Rivera" },
    { id: "t2", coach: "Coach Rivera" }
  ]);
  assert.equal(conflicts.map(item => item.type).sort().join(","), "athlete,coach,facility");
});

test("action queue surfaces missing rosters and schedules", () => {
  const context = loadSuite();
  context.state = {
    teams: [{ id: "t1", name: "Football", roster: [], coach: "Coach Rivera", season: "Fall" }],
    games: [],
    announcements: [],
    studentDirectory: [],
    staffUsers: []
  };
  const items = context.CommandCenter._test.actionQueueItems();
  assert.ok(items.some(item => item.id === "missing-rosters"));
  assert.ok(items.some(item => item.id === "missing-schedules"));
});

test("empty My tasks view keeps the All and My tasks controls visible", () => {
  const target = { innerHTML: "" };
  const context = loadSuite();
  context.document.getElementById = id => id === "admin-dashboard-attention" ? target : null;

  context.CommandCenter.toggleMyTasks(true);
  assert.match(target.innerHTML, /No tasks are assigned to you yet/);
  assert.match(target.innerHTML, /CommandCenter\.toggleMyTasks\(false\)/);
  assert.match(target.innerHTML, /View all tasks/);

  context.CommandCenter.toggleMyTasks(false);
  assert.match(target.innerHTML, /Everything looks complete/);
  assert.match(target.innerHTML, /CommandCenter\.toggleMyTasks\(true\)/);
});

test("unified inbox aggregates notifications, photos, volunteers, forms, and scheduled announcements", () => {
  const context = loadSuite();
  context.state = {
    teams: [],
    games: [],
    practices: [],
    studentDirectory: [],
    staffUsers: [],
    announcements: [{ id: "a1", publishAt: "2099-01-01T10:00:00Z" }],
    teamForms: [{ id: "f1", status: "open" }]
  };
  context.AdvancedFeatures.state = {
    notifications: [{ id: "n1" }],
    photoSubmissions: [{ id: "p1", status: "pending" }],
    volunteerEvents: [{ id: "v1", event_date: "2099-01-01" }],
    parentProfiles: [],
    parentLinks: [],
    formResponses: [],
    equipment: [],
    overdueCheckouts: [],
    volunteerSignups: []
  };
  const items = context.CommandCenter._test.inboxItems();
  assert.equal(items.map(item => item.id).sort().join(","), "forms,notifications,photos,scheduled,volunteers");
});

test("action queue items can be claimed by the signed-in user", () => {
  const context = loadSuite();
  context.state = {
    teams: [{ id: "t1", name: "Football", roster: [], coach: "Coach Rivera", season: "Fall" }],
    games: [],
    announcements: [],
    studentDirectory: [],
    staffUsers: []
  };
  const item = context.CommandCenter._test.actionQueueItems().find(entry => entry.id === "missing-rosters");
  assert.ok(item);
  context.CommandCenter.assignActionToMe(item.id);
  const claimed = context.CommandCenter._test.actionQueueItems().find(entry => entry.id === item.id);
  assert.equal(claimed.assignedTo, "suite-test");
  assert.equal(claimed.assignedName, "Test AD");
  context.CommandCenter.unassignAction(item.id);
  const released = context.CommandCenter._test.actionQueueItems().find(entry => entry.id === item.id);
  assert.equal(released.assignedTo, "");
});
