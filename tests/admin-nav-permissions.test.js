const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("js/admin-portal.js", "utf8");

function loadAdminPortal(role) {
  const noop = () => {};
  const classList = { add: noop, remove: noop, toggle: noop, contains: () => false };
  const document = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: noop,
    createElement: () => ({
      classList: { ...classList },
      style: {},
      appendChild: noop,
      setAttribute: noop,
      addEventListener: noop
    }),
    body: { appendChild: noop, insertAdjacentHTML: noop, classList: { ...classList } }
  };
  const context = {
    console,
    document,
    window: null,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    currentSession: { id: "nav-test", role, nurseAccess: false, supervisorFeatures: [] },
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
  return context;
}

test("admin tab permission export evaluates the original permission function", () => {
  const context = loadAdminPortal("AD");
  assert.equal(typeof context.isAdminTabAllowed, "function");
  assert.equal(context.isAdminTabAllowed("dashboard"), true);
  assert.equal(context.isAdminTabAllowed("nurse"), false);
});

test("coach tab permissions still hide AD-only sections", () => {
  const context = loadAdminPortal("COACH");
  assert.equal(context.isAdminTabAllowed("dashboard"), false);
  assert.equal(context.isAdminTabAllowed("games"), true);
});

test("Team Ops is merged into the Sports Pages tab", () => {
  const context = loadAdminPortal("COACH");
  const config = context.getAdminNavConfig();
  const programs = config.groups.find(group => group.id === "programs");
  assert.ok(programs);
  assert.ok(programs.tabs.includes("sportpages"));
  assert.equal(programs.tabs.includes("teamops"), false);
  assert.equal(config.meta.teamops, undefined);
  assert.equal(context.isAdminTabAllowed("sportpages"), true);
  assert.equal(context.isAdminTabAllowed("teamops"), false);
});

test("Sports Pages renders Team Ops inline and no longer registers a Team Ops tab", () => {
  const advancedAdmin = fs.readFileSync("js/advanced-admin.js", "utf8");
  assert.match(advancedAdmin, /id="sport-page-team-ops"/);
  assert.match(advancedAdmin, /renderTeamOpsPanel\(\{\s*targetId: "sport-page-team-ops"/);
  assert.doesNotMatch(advancedAdmin, /\{ id: "teamops", label: "Team Ops"/);
});


