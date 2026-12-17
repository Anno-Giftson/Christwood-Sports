const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const test = require("node:test");

const source = fs.readFileSync("js/supervisor-ops.js", "utf8");
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  document: { getElementById: () => null },
  currentSession: null,
  state: { teams: [] }
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
vm.runInNewContext(source, sandbox, { filename: "supervisor-ops.js" });
const parse = text => JSON.parse(JSON.stringify(sandbox.SupervisorOps.parseGatePassRows(text)));

test("gate pass CSV import reads a plain three-column file", () => {
  const rows = parse("Name,Email,Notes\nJane Doe,jane@example.com,Volunteer\nJohn Smith,john@example.com,Guest");
  assert.deepEqual(rows, [
    { name: "Jane Doe", email: "jane@example.com", notes: "Volunteer" },
    { name: "John Smith", email: "john@example.com", notes: "Guest" }
  ]);
});

test("gate pass CSV import maps Google Forms headers and ignores the timestamp", () => {
  const rows = parse('Timestamp,Full Name,Email Address,Organization\n2026-12-01 09:00,Jane Doe,JANE@example.com,Boosters');
  assert.deepEqual(rows, [
    { name: "Jane Doe", email: "jane@example.com", notes: "Boosters" }
  ]);
});

test("gate pass CSV import accepts names without email and ignores duplicate rows", () => {
  const rows = parse("Name,Email\nJane Doe,\nJane Doe,\nJohn Smith,");
  assert.deepEqual(rows, [
    { name: "Jane Doe", email: "", notes: "" },
    { name: "John Smith", email: "", notes: "" }
  ]);
});
