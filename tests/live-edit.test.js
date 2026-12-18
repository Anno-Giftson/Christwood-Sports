const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("live edit bridge streams field changes into the public page", () => {
  const source = read("js/live-edit.js");
  assert.match(source, /csw-live-edit-init/);
  assert.match(source, /csw-live-edit-field/);
  assert.match(source, /data-live-field/);
  assert.match(source, /postMessage/);
  assert.match(source, /scrollIntoView/);
  assert.match(source, /csw-live-caret/);
  assert.match(source, /csw-live-focus-box/);
  assert.match(source, /csw-live-edit-scroll/);
  assert.match(source, /csw-live-edit-scroll-user/);
  assert.match(source, /data-live-edit-follow/);
  assert.match(source, /#public-big-event-title/);
  assert.match(source, /targets\.find\(isVisible\)/);
  assert.match(source, /csw-live-edit-view/);
  assert.match(source, /csw-live-edit-anchor/);
  assert.match(source, /csw-live-edit-program/);
  assert.match(source, /data-live-anchor/);
  assert.match(source, /focusAnchor/);
  assert.match(source, /showProgram/);
  assert.match(source, /scrollContext/);
  assert.match(source, /programTitle:/);
  assert.match(source, /data-live-reveal/);
});

test("big events and sports pages expose live edit controls", () => {
  const eventPlanner = read("js/event-planner.js");
  const advancedAdmin = read("js/advanced-admin.js");
  const index = read("index.html");

  assert.match(eventPlanner, /EventPlanner\.toggleLiveEdit = toggleLiveEdit/);
  assert.match(eventPlanner, /data-live-field="\$\{key\}"/);
  assert.match(advancedAdmin, /AF\.toggleSportPageLiveEdit = function/);
  assert.match(index, /<script src="\.\/js\/live-edit\.js"(?: defer)?><\/script>/);
  assert.match(index, /data-live-field="record"/);
  assert.doesNotMatch(index, /id="sport-page-title"[^>]*data-live-field="title"/);
  assert.match(index, /data-live-anchor="hero"/);
  assert.match(eventPlanner, /data-live-anchor="programs"/);
  assert.match(eventPlanner, /data-live-anchor="checklist"/);
  assert.match(eventPlanner, /data-live-anchor="team"/);
  assert.match(eventPlanner, /Lead: /);
  assert.match(eventPlanner, /id="big-event-program-title"/);
  assert.match(eventPlanner, /data-live-field="programTitle"/);
  assert.match(eventPlanner, /bigEventServerTimer = null/);
  assert.match(eventPlanner, /data-live-anchor="program-\$\{esc\(item\.id\)\}"/);
  assert.match(eventPlanner, /LiveEditPreview\?\.showProgram/);
  assert.match(eventPlanner, /LiveEditPreview\?\.clearProgram/);
  assert.doesNotMatch(eventPlanner, /\/ data-live-anchor/);
});

test("the service worker caches the live edit script", () => {
  const serviceWorker = read("sw.js");
  assert.match(serviceWorker, /\.\/js\/live-edit\.js/);
  assert.match(serviceWorker, /christwood-shell-v\d+/);
});
