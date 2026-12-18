const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadCenter(file) {
  const source = fs.readFileSync(path.join(__dirname, "../js", file), "utf8");
  const window = {};
  const context = vm.createContext({ window, document: {}, console, URL, Blob, File, navigator: {} });
  vm.runInContext(source, context);
  return window;
}

test("Today, report, and consent centers expose their admin entry points", () => {
  assert.equal(typeof loadCenter("today-center.js").TodayCenter.renderPanel, "function");
  assert.equal(typeof loadCenter("report-center.js").ReportCenter.printReport, "function");
  assert.equal(typeof loadCenter("consent-center.js").ConsentCenter.downloadRegister, "function");
});
