const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "js", "admin-confirm.js"), "utf8");

function loadHelper(session, onToast) {
  const window = {};
  const context = vm.createContext({
    currentSession: session,
    document: {},
    window,
    showToast: onToast,
    setTimeout
  });
  vm.runInContext(source, context);
  return window.requireAdPassword;
}

test("password re-authentication rejects non-AD users", async () => {
  let toast = null;
  const requireAdPassword = loadHelper({ role: "COACH", email: "coach@example.com" }, (message, type) => {
    toast = { message, type };
  });

  assert.equal(await requireAdPassword({}), false);
  assert.match(toast.message, /Only an Athletic Director/);
  assert.equal(toast.type, "error");
});

test("password re-authentication rejects an AD session without an email", async () => {
  let toast = null;
  const requireAdPassword = loadHelper({ role: "AD" }, (message, type) => {
    toast = { message, type };
  });

  assert.equal(await requireAdPassword({}), false);
  assert.match(toast.message, /email is missing/);
});
