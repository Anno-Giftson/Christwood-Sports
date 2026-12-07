const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/admin-productivity.js");

const {
  normalizeSearchText,
  scoreMatch,
  buildPaletteResults,
  computeDataQualityIssues
} = globalThis.AdminProductivity;

const groups = [
  { id: "people", label: "People", tabs: ["students", "staff", "parents"] },
  { id: "schedule", label: "Schedule & Game Day", tabs: ["games"] }
];
const meta = {
  students: { label: "Student Directory", adOnly: true },
  staff: { label: "Staff Accounts", adOnly: true },
  parents: { label: "Parents", adOnly: true },
  games: { label: "Schedules & Scores", adOnly: false }
};

test("search text is trimmed and lowercased", () => {
  assert.equal(normalizeSearchText("  Jordan VANCE "), "jordan vance");
  assert.equal(normalizeSearchText(null), "");
});

test("search scoring prefers exact and prefix matches", () => {
  assert.ok(scoreMatch("Jordan Vance", "jordan") > scoreMatch("Jordan Vance", "vance"));
  assert.equal(scoreMatch("Jordan Vance", "zzz"), 0);
});

test("command palette filters AD-only sections for coaches", () => {
  const state = {
    studentDirectory: [{ id: "s1", name: "Jordan Vance", email: "jordan@example.test", grade: "11" }],
    staffUsers: [{ id: "u1", name: "Coach Taylor", email: "coach@example.test", role: "COACH" }],
    teams: [{ id: "t1", name: "Football", season: "Fall", coach: "Coach Taylor" }],
    games: [{ id: "g1", teamId: "t1", opponent: "Northside", date: "2026-09-01", time: "4:00 PM", status: "Upcoming" }]
  };
  const coachResults = buildPaletteResults("", { role: "COACH", groups, meta, state });
  assert.ok(coachResults.some(result => result.tab === "games"));
  assert.ok(!coachResults.some(result => result.tab === "students"));

  const adResults = buildPaletteResults("jordan", { role: "AD", groups, meta, state });
  assert.equal(adResults[0].title, "Jordan Vance");
  assert.equal(adResults[0].action, "student");
});

test("command palette finds teams and contests by opponent", () => {
  const state = {
    teams: [{ id: "t1", name: "Football", season: "Fall", coach: "Coach Taylor" }],
    games: [{ id: "g1", teamId: "t1", opponent: "Northside", date: "2026-09-01", time: "4:00 PM", status: "Upcoming" }]
  };
  const results = buildPaletteResults("northside", { role: "AD", groups, meta, state });
  assert.equal(results.length, 1);
  assert.equal(results[0].action, "game");
});

test("data quality finds duplicate emails, empty rosters, and unlinked parents", () => {
  const issues = computeDataQualityIssues({
    students: [
      { id: "s1", name: "A", email: "same@example.test", grade: "9" },
      { id: "s2", name: "B", email: "SAME@example.test", grade: "10" },
      { id: "s3", name: "C", email: "", grade: "" }
    ],
    staff: [{ id: "u1", name: "Coach", email: "coach@example.test", role: "COACH" }],
    teams: [{ id: "t1", name: "Football", coach: "", roster: [] }],
    games: [{ id: "g1", teamId: "t1", time: "" }],
    announcements: [],
    parentProfiles: [{ id: "p1", email: "parent@example.test" }],
    parentLinks: [],
    photoSubmissions: [{ id: "ph1", status: "pending" }],
    formResponses: [{ id: "r1", status: "new" }]
  });
  const byId = new Map(issues.map(issue => [issue.id, issue]));
  assert.equal(byId.get("duplicate-student-emails").count, 1);
  assert.equal(byId.get("students-missing-email").count, 1);
  assert.equal(byId.get("students-missing-grade").count, 1);
  assert.equal(byId.get("teams-empty-roster").count, 1);
  assert.equal(byId.get("teams-missing-coach").count, 1);
  assert.equal(byId.get("parents-without-links").count, 1);
  assert.equal(byId.get("pending-photos").count, 1);
  assert.equal(byId.get("open-form-responses").count, 1);
});

test("data quality returns no issues for a clean data set", () => {
  const issues = computeDataQualityIssues({
    students: [{ id: "s1", name: "A", email: "a@example.test", grade: "9" }],
    staff: [{ id: "u1", name: "Coach", email: "coach@example.test", role: "COACH", phone: "555-0100" }],
    teams: [{ id: "t1", name: "Football", coach: "Coach", roster: [{ email: "a@example.test" }] }],
    games: [{ id: "g1", teamId: "t1", time: "4:00 PM" }],
    announcements: [],
    parentProfiles: [{ id: "p1", email: "parent@example.test" }],
    parentLinks: [{ parent_id: "p1", student_email: "a@example.test" }],
    photoSubmissions: [],
    formResponses: []
  });
  assert.deepEqual(issues, []);
});
