const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const chatSource = fs.readFileSync(path.join(__dirname, "../js/chat.js"), "utf8");
const advancedSource = fs.readFileSync(path.join(__dirname, "../js/chat-advanced.js"), "utf8");
const context = vm.createContext({
  console,
  Intl,
  Date,
  URL,
  Blob,
  document: {},
  currentSession: { role: "AD", email: "ad@example.com" }
});
vm.runInContext(`${chatSource}\n${advancedSource}\n;globalThis.__chatAdvanced = {
  validateChatAttachment,
  isChatQuietNow,
  chatPlainMessage,
  chatCsvEscape,
  chatMaskModerationTerm,
  getAccessibleChatChannels,
  getUnreadCountForChannel,
  extractChatMentionEmails
};`, context);
const chat = context.__chatAdvanced;

test("chat attachments enforce supported types and size limits", () => {
  assert.equal(chat.validateChatAttachment({ name: "photo.jpg", type: "image/jpeg", size: 5 * 1024 * 1024 }).ok, true);
  assert.equal(chat.validateChatAttachment({ name: "clip.mp4", type: "video/mp4", size: 70 * 1024 * 1024 }).ok, true);
  assert.equal(chat.validateChatAttachment({ name: "photo.jpg", type: "image/jpeg", size: 16 * 1024 * 1024 }).ok, false);
  assert.equal(chat.validateChatAttachment({ name: "clip.mp4", type: "video/mp4", size: 76 * 1024 * 1024 }).ok, false);
  assert.equal(chat.validateChatAttachment({ name: "notes.txt", type: "text/plain", size: 10 }).ok, false);
});

test("quiet hours block students and staff-only mode always blocks them", () => {
  assert.equal(chat.isChatQuietNow({ staffOnlyMode: true }), true);
  assert.equal(chat.isChatQuietNow({ quietHoursEnabled: false }), false);

  vm.runInContext("chatSchoolMinutes = () => 22 * 60;", context);
  assert.equal(chat.isChatQuietNow({ quietHoursEnabled: true, quietStart: "21:00", quietEnd: "06:00" }), true);
  assert.equal(chat.isChatQuietNow({ quietHoursEnabled: true, quietStart: "08:00", quietEnd: "15:00" }), false);

  vm.runInContext("chatSchoolMinutes = () => 7 * 60;", context);
  assert.equal(chat.isChatQuietNow({ quietHoursEnabled: true, quietStart: "21:00", quietEnd: "06:00" }), false);
  assert.equal(chat.isChatQuietNow({ quietHoursEnabled: true, quietStart: "06:00", quietEnd: "08:00" }), true);
});

test("chat helpers strip media tags and escape CSV values", () => {
  assert.equal(chat.chatPlainMessage("Practice moved [MEDIA:image:chat-media/a/b.jpg]"), "Practice moved");
  assert.equal(chat.chatCsvEscape('He said "go"'), '"He said ""go"""');
  assert.equal(chat.chatCsvEscape("plain"), "plain");
});

test("moderation terms are masked before display", () => {
  const masked = chat.chatMaskModerationTerm("alpha beta");
  assert.equal(masked, "a**** b***");
  assert.equal(masked.includes("alpha"), false);
  assert.equal(masked.includes("beta"), false);
});


test("parents receive no team chat channels or unread counts", () => {
  vm.runInContext('currentSession = { role: "PARENT", email: "parent@example.com" };', context);
  assert.deepEqual(Array.from(chat.getAccessibleChatChannels()), []);
  assert.equal(chat.getUnreadCountForChannel("team:anything"), 0);
});

test("chat mentions extract unique email addresses", () => {
  assert.deepEqual(
    Array.from(chat.extractChatMentionEmails("Hi @coach@example.com and @AD@example.com, cc @coach@example.com")),
    ["coach@example.com", "ad@example.com"]
  );
  assert.deepEqual(Array.from(chat.extractChatMentionEmails("No mentions here")), []);
});
