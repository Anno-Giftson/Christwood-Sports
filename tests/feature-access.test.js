const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/feature-access.js");

const {
  levelFor,
  canGrant,
  isSensitive,
  grantableFeatures
} = globalThis.FeatureAccessTools;

test("ADs always have full access, including sensitive tools", () => {
  assert.equal(levelFor({ role: "AD", feature: "student_directory" }), "full");
  assert.equal(levelFor({ role: "AD", feature: "attendance_mode", grants: [] }), "full");
});

test("sensitive features cannot be delegated", () => {
  assert.equal(isSensitive("student_directory"), true);
  assert.equal(isSensitive("chat_archives"), true);
  assert.equal(levelFor({ role: "COACH", feature: "student_directory", grants: [{ feature_key: "student_directory", access_level: "full" }] }), "");
  assert.equal(canGrant({ role: "AD", feature: "student_directory", level: "full" }), false);
  assert.equal(grantableFeatures("AD").some(feature => feature.sensitive), false);
});

test("explicit grants override the role baseline and can be scoped to one sport", () => {
  const grants = [{ feature_key: "game_scores", access_level: "limited", team_id: "fall-fb-b" }];
  assert.equal(levelFor({ role: "COACH", feature: "game_scores", teamId: "fall-fb-b", grants }), "limited");
  assert.equal(levelFor({ role: "COACH", feature: "game_scores", teamId: "win-bball-b", grants }), "full");
});

test("coaches can only grant limited student access for sports they manage", () => {
  const base = { role: "COACH", feature: "attendance_mode", level: "limited", targetRole: "STUDENT", managedTeam: true };
  assert.equal(canGrant(base), true);
  assert.equal(canGrant({ ...base, level: "full" }), false);
  assert.equal(canGrant({ ...base, managedTeam: false }), false);
  assert.equal(canGrant({ ...base, targetRole: "COACH" }), false);
  assert.equal(canGrant({ ...base, feature: "game_scores" }), false);
  assert.equal(canGrant({ ...base, role: "AD" }), true);
});

test("supervisors can receive delegated equipment access", () => {
  const future = new Date(Date.now() + 86400000).toISOString();
  assert.equal(levelFor({ role: "SUPERVISOR", feature: "equipment", grants: [{ feature_key: "equipment", access_level: "full", expires_at: future }] }), "full");
  assert.equal(levelFor({ role: "SUPERVISOR", feature: "equipment", grants: [] }), "");
});

test("expired grants no longer grant access", () => {
  const past = new Date(Date.now() - 86400000).toISOString();
  const future = new Date(Date.now() + 86400000).toISOString();
  assert.equal(levelFor({ role: "PARENT", feature: "game_scores", grants: [{ feature_key: "game_scores", access_level: "full", expires_at: past }] }), "");
  assert.equal(levelFor({ role: "PARENT", feature: "game_scores", grants: [{ feature_key: "game_scores", access_level: "full", expires_at: future }] }), "full");
});
