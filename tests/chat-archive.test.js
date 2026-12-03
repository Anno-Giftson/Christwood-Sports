const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/chat-archive.js"), "utf8");
const context = vm.createContext({ console, URL, Blob, document: {}, currentSession: { role: "AD" } });
vm.runInContext(`${source}\n;globalThis.__archive = { chatArchiveMatchesFilters, chatArchiveRangeLabel };`, context);
const archive = context.__archive;

const row = {
  academic_year: "2026-2027",
  season: "Fall",
  channel_name: "Football (Official Team)",
  team_name: "Football",
  channel_type: "TEAM",
  first_message_at: "2026-09-01T12:00:00Z",
  last_message_at: "2026-10-15T12:00:00Z"
};

test("chat archive filters combine school year, season, and search", () => {
  assert.equal(archive.chatArchiveMatchesFilters(row, "", "", ""), true);
  assert.equal(archive.chatArchiveMatchesFilters(row, "2026-2027", "", ""), true);
  assert.equal(archive.chatArchiveMatchesFilters(row, "2025-2026", "", ""), false);
  assert.equal(archive.chatArchiveMatchesFilters(row, "", "Fall", ""), true);
  assert.equal(archive.chatArchiveMatchesFilters(row, "", "Spring", ""), false);
  assert.equal(archive.chatArchiveMatchesFilters(row, "", "", "football"), true);
  assert.equal(archive.chatArchiveMatchesFilters(row, "", "", "volleyball"), false);
});

test("chat archive date range shows both ends when they differ", () => {
  assert.match(archive.chatArchiveRangeLabel(row), /Sep 1, 2026/);
  assert.match(archive.chatArchiveRangeLabel(row), /Oct 15, 2026/);
});
