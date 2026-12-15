const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("js/advanced-core.js", "utf8");

function loadPortal({ role = "AD" } = {}) {
  const calls = [];
  const context = {
    console,
    URL,
    currentSession: { id: "user-1", role, email: "staff@example.com" },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    location: { href: "https://example.test/portal/", origin: "https://example.test", search: "", hash: "", pathname: "/portal/" },
    navigator: { userAgent: "node" },
    document: {
      readyState: "loading",
      addEventListener: () => {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ classList: { add() {}, remove() {} }, style: {}, appendChild() {} }),
      body: { classList: { add() {}, remove() {} } }
    },
    switchMainView: view => calls.push(`view:${view}`),
    switchAdminTab: tab => calls.push(`tab:${tab}`),
    scrollToSection: id => calls.push(`scroll:${id}`),
    openChannelFromNotification: id => calls.push(`chat:${id}`),
    openEditGame: id => calls.push(`game:${id}`),
    handlePushAction: (action, channel) => calls.push(`push:${action}:${channel || ""}`),
    escapeHtml: value => String(value ?? ""),
    setTimeout: callback => { callback(); return 0; },
    clearTimeout: () => {},
    supabaseClient: null
  };
  context.window = context;
  context.window.location = context.location;
  vm.createContext(context);
  vm.runInContext(source, context, { filename: "js/advanced-core.js" });
  return { calls, context };
}

test("announcement notifications open the public announcements section", () => {
  const { calls, context } = loadPortal();
  context.AdvancedFeatures.navigateNotificationLink("#announcements-section");
  assert.deepEqual(calls, ["view:public", "scroll:announcements-section"]);
});

test("game notifications open the specific contest for staff", () => {
  const { calls, context } = loadPortal();
  context.AdvancedFeatures.navigateNotificationLink("./?game=abc-123");
  assert.deepEqual(calls, ["view:admin", "tab:games", "game:abc-123"]);
});

test("chat notifications open the referenced channel", () => {
  const { calls, context } = loadPortal();
  context.AdvancedFeatures.navigateNotificationLink("./?chat=team%3Afall-fb-b");
  assert.deepEqual(calls, ["chat:team:fall-fb-b"]);
});

test("push landing links reuse the push router", () => {
  const { calls, context } = loadPortal();
  context.AdvancedFeatures.navigateNotificationLink("./?push=news");
  assert.deepEqual(calls, ["push:news:"]);
});
