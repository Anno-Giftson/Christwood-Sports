const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/push-notifications.js"), "utf8");

function load({ onLine = true, permission = "default", readyNever = false, immediateTimeout = false } = {}) {
  const button = {
    textContent: "🔔 Alerts: Off",
    title: "",
    classList: { add() {}, remove() {}, toggle() {} }
  };
  const toasts = [];
  const navigator = {
    onLine,
    userAgent: "push-test",
    serviceWorker: {
      controller: {},
      addEventListener() {},
      register: async () => ({}),
      getRegistration: async () => null,
      ready: readyNever ? new Promise(() => {}) : Promise.resolve({
        pushManager: {
          getSubscription: async () => null,
          subscribe: async () => ({ endpoint: "https://push.test/sub", toJSON: () => ({}) })
        }
      })
    }
  };
  const Notification = {
    permission,
    requestPermission: async () => "granted"
  };
  const window = { PushManager: function PushManager() {}, Notification, location: { href: "https://example.test/" }, addEventListener() {} };
  const document = { getElementById: id => (id === "btn-push-alerts" ? button : null) };
  const context = vm.createContext({
    console: { log: console.log, error: console.error, warn() {} },
    window,
    navigator,
    Notification,
    document,
    currentSession: { id: "ad-test", role: "AD" },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    showToast: (message, tone) => toasts.push({ message, tone }),
    setTimeout: immediateTimeout ? (callback => { callback(); return 0; }) : setTimeout,
    clearTimeout,
    URL,
    atob,
    Uint8Array,
    Promise
  });
  vm.runInContext(source, context, { filename: "js/push-notifications.js" });
  return { context, button, toasts };
}

test("enabling alerts while offline restores the button and explains why", async () => {
  const { context, button, toasts } = load({ onLine: false });

  await context.togglePushNotifications();

  assert.equal(button.textContent, "🔔 Alerts: Off");
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].message, /offline/i);
  assert.equal(toasts[0].tone, "error");
});

test("a stalled service worker cannot leave alerts stuck on working", async () => {
  const { context, button, toasts } = load({
    permission: "granted",
    readyNever: true,
    immediateTimeout: true
  });

  await context.togglePushNotifications();

  assert.equal(button.textContent, "🔔 Alerts: Off");
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].message, /check your connection/i);
  assert.equal(toasts[0].tone, "error");
});
