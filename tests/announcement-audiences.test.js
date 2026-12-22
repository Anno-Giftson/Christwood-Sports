const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const core = fs.readFileSync("js/core.js", "utf8");
const portal = fs.readFileSync("js/public-portal.js", "utf8");
const advancedCore = fs.readFileSync("js/advanced-core.js", "utf8");
const index = fs.readFileSync("index.html", "utf8");
const emailFunction = fs.readFileSync("supabase/functions/announcement-email/index.ts", "utf8");
const migration = fs.readFileSync("supabase/migrations/20261231210000_announcement_audiences.sql", "utf8");

function loadAudienceMatcher() {
  const start = core.indexOf("function announcementAudienceMatches");
  const end = core.indexOf("function announcementGradeMatches", start);
  assert.ok(start >= 0 && end > start, "announcementAudienceMatches should be present");
  const context = { currentSession: null };
  vm.runInNewContext(core.slice(start, end), context);
  return context.announcementAudienceMatches;
}

test("announcement audiences support students, parents, coaches, staff, and ADs", () => {
  const matches = loadAudienceMatcher();
  const announcement = roles => ({ audienceRoles: roles });

  assert.equal(matches(announcement(["STUDENTS"]), { role: "STUDENT" }), true);
  assert.equal(matches(announcement(["STUDENTS"]), { role: "COACH" }), false);
  assert.equal(matches(announcement(["PARENTS"]), { role: "PARENT" }), true);
  assert.equal(matches(announcement(["COACHES"]), { role: "COACH" }), true);
  assert.equal(matches(announcement(["COACHES"]), { role: "AD" }), false);
  assert.equal(matches(announcement(["ADMINS"]), { role: "AD" }), true);
  assert.equal(matches(announcement(["STAFF"]), { role: "COACH" }), true);
  assert.equal(matches(announcement(["STAFF"]), { role: "NURSE" }), true);
  assert.equal(matches(announcement(["PUBLIC"]), null), true);
  assert.equal(matches(announcement(["STUDENTS"]), null), false);
});

test("announcement composer exposes multiple audiences and email delivery", () => {
  for (const audience of ["PUBLIC", "STUDENTS", "PARENTS", "COACHES", "STAFF", "ADMINS"]) {
    assert.match(index, new RegExp(`name="news-audience-role" value="${audience}"`));
  }
  assert.match(index, /id="news-send-inapp" checked/);
  assert.match(index, /id="news-send-email"/);
  assert.match(portal, /selectedAnnouncementAudienceRoles/);
  assert.match(portal, /functions\.invoke\("announcement-email"/);
  assert.match(portal, /channels: Array\.isArray\(channels\)/);
  assert.match(portal, /onclick="sendAnnouncementInApp/);
  assert.match(portal, /onclick="emailAnnouncement/);
  assert.match(emailFunction, /COACHES/);
  assert.match(emailFunction, /ADMINS/);
  assert.match(emailFunction, /csw_parent_profiles/);
  assert.match(emailFunction, /csw_user_notifications/);
  assert.match(emailFunction, /kind: "inbox"/);
  assert.match(emailFunction, /channels\.includes\("inapp"\)/);
  assert.match(advancedCore, /\["inbox", "Inbox"\]/);
  assert.match(migration, /'COACHES' = ANY \(p_roles\)/);
  assert.match(migration, /'ADMINS' = ANY \(p_roles\)/);
});
