const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function load(role = "AD") {
  const store = new Map();
  const context = vm.createContext({
    console,
    currentSession: { id: "user-1", role },
    localStorage: {
      getItem(key) { return store.has(key) ? store.get(key) : null; },
      setItem(key, value) { store.set(key, String(value)); },
      removeItem(key) { store.delete(key); }
    }
  });
  const source = fs.readFileSync(path.join(__dirname, "..", "js", "whats-new.js"), "utf8");
  vm.runInContext(source, context, { filename: "js/whats-new.js" });
  return { tools: context.WhatsNew, store };
}

test("what's new updates are filtered to what each role can use", () => {
  const ad = load("AD").tools;
  const coach = load("COACH").tools;
  const student = load("STUDENT").tools;

  assert.equal(ad.updatesForRole("AD").length, ad.UPDATES.length);
  assert.ok(coach.updatesForRole("COACH").some(update => update.id === "officials"));
  assert.ok(!coach.updatesForRole("COACH").some(update => update.id === "alumni"));
  assert.ok(student.updatesForRole("STUDENT").some(update => update.id === "scoreboard"));
  assert.ok(!student.updatesForRole("STUDENT").some(update => update.id === "budget"));
});

test("what's new copy avoids code and database language", () => {
  const { tools } = load("AD");
  const copy = JSON.stringify(tools.UPDATES).toLowerCase();
  for (const term of ["migration", "rls", "sql", "service worker", "javascript", "api", "schema", "deploy"]) {
    assert.ok(!copy.includes(term), `copy should not mention ${term}`);
  }
});

test("what's new remembers dismissal per version and user", () => {
  const { tools, store } = load("COACH");
  assert.equal(tools.hasSeen(), false);
  tools.markSeen();
  assert.equal(tools.hasSeen(), true);
  assert.ok([...store.keys()][0].includes(tools.VERSION));
  assert.ok([...store.keys()][0].includes("user-1"));
  tools.reset();
  assert.equal(tools.hasSeen(), false);
});
