const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const jsFiles = fs.readdirSync(path.join(root, "js")).filter(file => file.endsWith(".js"));

test("no placeholder coach names ship in the portal", () => {
  for (const file of ["index.html", ...jsFiles.map(name => path.join("js", name))]) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    assert.doesNotMatch(source, /Coach TBD/, file);
    assert.doesNotMatch(source, /coach:\s*"Wow"/, file);
    assert.doesNotMatch(source, /coach:\s*"Super"/, file);
  }
});

test("default programs start with an empty coach field", () => {
  const source = fs.readFileSync(path.join(root, "js/app-state.js"), "utf8");
  const defaults = source.match(/const DEFAULT_TEAMS = \[[\s\S]*?\];/);
  assert.ok(defaults, "DEFAULT_TEAMS should exist");
  assert.doesNotMatch(defaults[0], /coach:\s*"[^"]+"/);
});
