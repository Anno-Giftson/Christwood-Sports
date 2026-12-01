const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/team-operations.js");

const { isAttendanceStatus, formatCsvCell, summarizeAttendance } = globalThis.TeamOperationsTools;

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
