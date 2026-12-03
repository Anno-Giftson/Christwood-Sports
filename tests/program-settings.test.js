const assert = require("node:assert/strict");
const test = require("node:test");
const { parseResourceLinks } = require("../js/program-settings.js");

test("parses multiple public links and normalizes whitespace", () => {
  const result = parseResourceLinks("  Handbook  | https://school.example/handbook \n Calendar | https://school.example/calendar ");

  assert.equal(result.valid, true);
  assert.deepEqual(result.links, [
    { label: "Handbook", url: "https://school.example/handbook" },
    { label: "Calendar", url: "https://school.example/calendar" }
  ]);
});

test("rejects malformed or unsafe public resource URLs", () => {
  for (const value of [
    "Handbook https://school.example",
    "Handbook | javascript:alert(1)",
    "Handbook | http://school.example",
    "Handbook | https://user:password@school.example"
  ]) {
    assert.equal(parseResourceLinks(value).valid, false, value);
  }
});

test("ignores blank lines and permits an empty resource list", () => {
  assert.deepEqual(parseResourceLinks("\n  \n"), { valid: true, error: "", links: [] });
});
