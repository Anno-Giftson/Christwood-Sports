const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/team-operations.js");

const {
  isAttendanceStatus,
  formatCsvCell,
  summarizeAttendance,
  getRosterGroups,
  validateRosterGroupName,
  getRosterGroupEntries
} = globalThis.TeamOperationsTools;

test("attendance accepts only the configured status values", () => {
  assert.equal(isAttendanceStatus("Present"), true);
  assert.equal(isAttendanceStatus("Unmarked"), false);
  assert.equal(isAttendanceStatus("Medical"), false);
});

test("unmarked sessions are not counted as present or in the attendance percentage", () => {
  const [summary] = summarizeAttendance(
    [{ name: "Sample Student", email: "SAMPLE@example.test" }],
    [
      { attendance: {} },
      { attendance: { "sample@example.test": "Absent" } },
      { attendance: { "sample@example.test": "Present" } }
    ]
  );

  assert.equal(summary.unmarked, 1);
  assert.equal(summary.present, 1);
  assert.equal(summary.absent, 1);
  assert.equal(summary.percentage, 50);
});

test("attendance percentage is unavailable until a session is marked", () => {
  const [summary] = summarizeAttendance(
    [{ name: "Sample Student", email: "sample@example.test" }],
    [{ attendance: {} }]
  );

  assert.equal(summary.unmarked, 1);
  assert.equal(summary.percentage, null);
});

test("CSV cells neutralize spreadsheet formulas and preserve quoting", () => {
  assert.equal(formatCsvCell("=HYPERLINK(\"https://example.test\")"), "\"'=HYPERLINK(\"\"https://example.test\"\")\"");
  assert.equal(formatCsvCell("Normal, value"), "\"Normal, value\"");
  assert.equal(formatCsvCell(" \t@SUM(A1:A2)"), "\"' \t@SUM(A1:A2)\"");
});

test("roster tab names are trimmed, unique per sport, and length-limited", () => {
  const groups = [{ id: "g-varsity", name: "Varsity" }];
  assert.deepEqual(validateRosterGroupName(groups, "  Junior   Varsity "), { valid: true, name: "Junior Varsity" });
  assert.equal(validateRosterGroupName(groups, "varsity").valid, false);
  assert.equal(validateRosterGroupName(groups, "VARSITY", "g-varsity").valid, true);
  assert.equal(validateRosterGroupName(groups, "   ").valid, false);
  assert.equal(validateRosterGroupName(groups, "All").valid, false);
  assert.equal(validateRosterGroupName(groups, "x".repeat(41)).valid, false);
});

test("roster tabs ignore malformed groups", () => {
  assert.deepEqual(getRosterGroups({ rosterGroups: [{ id: "g1", name: "JV" }, { id: "", name: "Bad" }, null, { id: "g2", name: " " }] }),
    [{ id: "g1", name: "JV" }]);
  assert.deepEqual(getRosterGroups({}), []);
});

test("roster tab entries keep original roster indexes and treat unknown tabs as unassigned", () => {
  const groups = [{ id: "g-varsity", name: "Varsity" }, { id: "g-jv", name: "JV" }];
  const roster = [
    { email: "a@example.test", groupId: "g-varsity" },
    { email: "b@example.test" },
    { email: "c@example.test", groupId: "g-jv" },
    { email: "d@example.test", groupId: "g-deleted" }
  ];

  assert.deepEqual(getRosterGroupEntries(roster, groups, "g-jv").map(entry => entry.index), [2]);
  assert.deepEqual(getRosterGroupEntries(roster, groups, "unassigned").map(entry => entry.index), [1, 3]);
  assert.equal(getRosterGroupEntries(roster, groups, "all").length, 4);
});

test("roster save payload sends only projected athlete fields and valid tab assignments", () => {
  const payload = TeamOperationsTools.toRosterSavePayload({
    id: "team-a",
    rosterVersion: 3,
    rosterGroups: [{ id: "g1", name: "  Varsity  ", extra: true }, { id: "", name: "Bad" }],
    roster: [
      { name: "Alex", email: "alex@example.test", number: "7", title: "Leader", groupId: "g1", studentId: "s1" },
      { name: "Sam", email: "sam@example.test", groupId: "missing" },
      { name: "No email" }
    ]
  });
  assert.deepEqual(payload, {
    p_team_id: "team-a",
    p_expected_version: 3,
    p_roster_groups: [{ id: "g1", name: "Varsity" }],
    p_roster: [
      { name: "Alex", grade: undefined, number: "7", position: undefined, title: "Leader", email: "alex@example.test", groupId: "g1" },
      { name: "Sam", grade: undefined, number: undefined, position: undefined, title: undefined, email: "sam@example.test" }
    ]
  });
});
