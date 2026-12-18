const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

function zAfter(source, marker, label) {
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `missing marker for ${label}`);
  const snippet = source.slice(start, start + 600);
  const match = snippet.match(/z-\[(\d+)\]/) || snippet.match(/z-index:\s*(\d+)/) || snippet.match(/zIndex\s*=\s*"(\d+)"/);
  assert.ok(match, `missing z-index after ${label}`);
  return Number(match[1]);
}

test("nested and global overlays stay above their parent dialogs", () => {
  const index = read("index.html");
  const css = read("css/app.css");
  const eventPlanner = read("js/event-planner.js");
  const advancedCore = read("js/advanced-core.js");
  const adminProductivity = read("js/admin-productivity.js");
  const profilePhoto = read("js/profile-photo.js");
  const adminConfirm = read("js/admin-confirm.js");

  const tiers = {
    settings: zAfter(index, 'id="personal-settings-modal"', "My Settings"),
    workspace: zAfter(read("js/workspace-preferences.js"), 'id="workspace-prefs-modal"', "Customize view"),
    profilePhoto: zAfter(profilePhoto, 'overlay.className = "fixed inset-0 z-[400]', "profile photo"),
    whatsNew: zAfter(css, ".csw-whats-new {", "What's New"),
    eventPlanner: zAfter(index, 'id="event-planner-modal"', "Event Planner"),
    eventShare: zAfter(eventPlanner, "function openShareSettings()", "Event Planner share settings"),
    eventQr: zAfter(eventPlanner, 'overlay.id = "big-event-qr-dialog"', "Event Planner QR"),
    growth: zAfter(css, ".csw-growth {", "Growth Suite"),
    nestedGrowth: zAfter(css, ".csw-growth--nested {", "nested Growth Suite"),
    search: zAfter(index, 'id="global-search-modal"', "global search"),
    chatSearch: zAfter(index, 'id="chat-search-modal"', "chat search"),
    commandPalette: zAfter(adminProductivity, 'wrapper.id = "admin-command-palette"', "command palette"),
    urgent: zAfter(index, 'id="urgent-announcement-modal"', "urgent announcement"),
    kiosk: zAfter(advancedCore, 'id="attendance-kiosk"', "attendance kiosk"),
    attendanceQr: zAfter(advancedCore, 'modal.id = "attendance-qr-modal"', "attendance QR"),
    attendancePassword: zAfter(advancedCore, 'modal.id = "attendance-password-modal"', "attendance password"),
    attendanceLock: zAfter(advancedCore, 'overlay.id = "attendance-lock-screen"', "attendance lock"),
    attendanceRestore: zAfter(advancedCore, 'overlay.id = "attendance-restore-overlay"', "attendance restore"),
    attendanceCrossTab: zAfter(advancedCore, 'overlay.id = "attendance-cross-tab-lock"', "attendance cross-tab lock"),
    confirm: zAfter(adminConfirm, 'overlay.id = "app-confirm-dialog"', "confirm dialog"),
    toast: zAfter(index, 'id="toast-container"', "toast container")
  };

  assert.ok(tiers.workspace > tiers.settings, "Customize view must sit above My Settings");
  assert.ok(tiers.profilePhoto > tiers.settings, "Profile photo editor must sit above My Settings");
  assert.ok(tiers.eventShare > tiers.eventPlanner, "Event share settings must sit above Event Planner");
  assert.ok(tiers.eventQr > tiers.eventShare, "Event QR must sit above share settings");

  for (const key of ["settings", "workspace", "profilePhoto", "whatsNew", "growth", "nestedGrowth"]) {
    assert.ok(tiers.search > tiers[key], `Search must sit above ${key}`);
    assert.ok(tiers.commandPalette > tiers[key], `Command palette must sit above ${key}`);
  }
  assert.ok(tiers.chatSearch > tiers.settings, "Chat search must sit above My Settings");
  assert.ok(tiers.urgent > tiers.search, "Urgent announcement must sit above search");
  assert.ok(tiers.urgent > tiers.commandPalette, "Urgent announcement must sit above command palette");
  assert.ok(tiers.urgent > tiers.nestedGrowth, "Urgent announcement must sit above the Growth Suite");

  assert.ok(tiers.kiosk > tiers.nestedGrowth, "Attendance mode must sit above the Growth Suite");
  assert.ok(tiers.attendanceQr > tiers.kiosk, "Attendance QR must sit above the kiosk");
  assert.ok(tiers.attendancePassword > tiers.attendanceQr, "Attendance password must sit above the QR");
  assert.ok(tiers.attendanceLock > tiers.attendancePassword, "Attendance lock must sit above the password prompt");
  assert.ok(tiers.attendanceRestore > tiers.attendanceLock, "Attendance restore must sit above the lock");
  assert.ok(tiers.attendanceCrossTab > tiers.attendanceRestore, "Cross-tab lock must sit above attendance restore");

  assert.ok(tiers.confirm > tiers.attendanceCrossTab, "Confirm must sit above attendance mode");
  assert.ok(tiers.confirm > tiers.nestedGrowth, "Confirm must sit above the Growth Suite");
  assert.ok(tiers.toast > tiers.confirm, "Toasts must sit above confirmations");
  assert.ok(tiers.toast > tiers.nestedGrowth, "Toasts must sit above the Growth Suite");
  assert.ok(tiers.toast > tiers.whatsNew, "Toasts must sit above What's New");
  assert.ok(tiers.toast > tiers.profilePhoto, "Toasts must sit above profile editing");
});
