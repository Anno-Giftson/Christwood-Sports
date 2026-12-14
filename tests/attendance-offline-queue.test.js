const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("js/admin-portal.js", "utf8");

function loadOfflinePortal() {
  const noop = () => {};
  const store = new Map();
  const document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: noop,
    createElement: () => ({ classList: { add: noop, remove: noop, toggle: noop }, style: {}, appendChild: noop, addEventListener: noop }),
    body: { appendChild: noop }
  };
  const context = {
    console,
    document,
    window: null,
    navigator: { onLine: false },
    localStorage: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: key => store.delete(key)
    },
    sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    currentSession: { id: "offline-test", role: "AD", name: "Test AD" },
    state: {
      teams: [{ id: "t1", name: "Football", roster: [{ name: "Athlete", email: "athlete@example.com", number: "7" }] }],
      practices: [{ id: "p1", teamId: "t1", date: "2026-12-14", time: "4:00 PM", location: "Main Ground", attendance: {} }]
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    escapeHtml: value => String(value ?? ""),
    showToast: noop,
    appConfirm: async () => false,
    supabaseClient: null
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(source, context, { filename: "js/admin-portal.js" });
  context.renderAdminPractices = () => {};
  context.renderAttendanceSummary = () => {};
  context.canStaffManageTeam = () => true;
  context.TeamOperationsTools = { isAttendanceStatus: status => ["Present", "Tardy", "Excused", "Absent"].includes(status) };
  return context;
}

test("offline attendance changes are queued and applied locally", async () => {
  const context = loadOfflinePortal();
  await context.setPracticeAttendance("p1", "Athlete@Example.com", "Present");
  assert.equal(context.state.practices[0].attendance["athlete@example.com"], "Present");
  const queue = JSON.parse(context.localStorage.getItem("christwood-offline-attendance:offline-test"));
  assert.equal(queue.length, 1);
  assert.equal(queue[0].practiceId, "p1");
  assert.equal(queue[0].teamId, "t1");
  assert.equal(queue[0].email, "athlete@example.com");
  assert.equal(queue[0].status, "Present");
});

test("offline attendance clears the queued mark when set back to unmarked", async () => {
  const context = loadOfflinePortal();
  await context.setPracticeAttendance("p1", "athlete@example.com", "Present");
  await context.setPracticeAttendance("p1", "athlete@example.com", "");
  assert.equal(context.state.practices[0].attendance["athlete@example.com"], undefined);
  const queue = JSON.parse(context.localStorage.getItem("christwood-offline-attendance:offline-test"));
  assert.equal(queue.length, 1);
  assert.equal(queue[0].status, "");
});
