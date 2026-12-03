const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const jsDir = path.join(__dirname, "..", "js");

test("browser code uses the in-app confirm dialog instead of native confirm, prompt, or alert", () => {
  const offenders = [];
  for (const name of fs.readdirSync(jsDir).filter(file => file.endsWith(".js"))) {
    const source = fs.readFileSync(path.join(jsDir, name), "utf8");
    if (/\bconfirm\s*\(/.test(source)) offenders.push(`${name}: confirm()`);
    if (/\bprompt\s*\(/.test(source)) offenders.push(`${name}: prompt()`);
    if (/\balert\s*\(/.test(source)) offenders.push(`${name}: alert()`);
  }
  assert.deepEqual(offenders, []);
});
