const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/event-planner.js"), "utf8");
const context = vm.createContext({
  console,
  window: {},
  crypto: { randomUUID: () => "test-id" },
  setTimeout,
  clearTimeout
});
vm.runInContext(source, context);
const planner = context.window.EventPlanner;

test("planner parses 12-hour and 24-hour times", () => {
  assert.equal(planner.parseTimeValue("4:00 PM"), 16 * 60);
  assert.equal(planner.parseTimeValue("09:15"), 9 * 60 + 15);
  assert.equal(planner.parseTimeValue("12:30 AM"), 30);
  assert.equal(planner.parseTimeValue(""), null);
});

test("planner normalizes start times from the first start time and durations", () => {
  const items = planner.normalizeItems([
    { title: "Warm-up", startTime: "09:00", durationMinutes: 30 },
    { title: "Drills", durationMinutes: 45 },
    { title: "Scrimmage", startTime: "11:00", durationMinutes: 20 }
  ], "09:00");

  assert.deepEqual(items.map(item => item.startTime), ["09:00", "09:30", "10:15"]);
  assert.deepEqual(items.map(item => item.durationMinutes), [30, 45, 20]);
});

test("planner recalculates times after items are reordered", () => {
  const items = planner.normalizeItems([
    { title: "First", startTime: "09:00", durationMinutes: 30 },
    { title: "Second", startTime: "09:30", durationMinutes: 45 }
  ], "09:00");

  const reordered = [items[1], items[0]];
  planner.normalizeItems(reordered, "09:00");

  assert.deepEqual(reordered.map(item => item.title), ["Second", "First"]);
  assert.deepEqual(reordered.map(item => item.startTime), ["09:00", "09:45"]);
});

test("planner uses the event start time when no item times exist", () => {
  const items = planner.normalizeItems([
    { title: "Arrive", durationMinutes: 15 },
    { title: "Start", durationMinutes: 60 }
  ], "3:15 PM");

  assert.deepEqual(items.map(item => item.startTime), ["15:15", "15:30"]);
  assert.equal(planner.timeRange(items[0].startTime, items[0].durationMinutes), "3:15 PM – 3:30 PM");
});
