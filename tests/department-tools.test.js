const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/department-tools.js");

const {
  toCents,
  formatCurrency,
  officialAssignmentTotal,
  budgetTotals,
  certificationState,
  certificationLabel,
  parseClipTimestamp,
  formatClipTimestamp,
  buildRecapDraft,
  buildSocialPost,
  recruitingChecklistProgress,
  alumniSummary,
  normalizeExternalUrl,
  scoreboardEmbedCode
} = globalThis.DepartmentTools;

test("department money helpers convert and total official pay", () => {
  assert.equal(toCents("125.50"), 12550);
  assert.equal(toCents("not a number"), 0);
  assert.equal(formatCurrency(12550), "$125.50");
  assert.equal(officialAssignmentTotal({ fee_cents: 5000, mileage_cents: 1250 }), 6250);
});

test("budget totals separate approved, settled, pending, and rejected entries", () => {
  const totals = budgetTotals([
    { status: "approved", amount_cents: 1000 },
    { status: "settled", amount_cents: 500 },
    { status: "pending", amount_cents: 250 },
    { status: "rejected", amount_cents: 100 }
  ]);
  assert.equal(totals.approved, 1000);
  assert.equal(totals.settled, 500);
  assert.equal(totals.pending, 250);
  assert.equal(totals.rejected, 100);
  assert.equal(totals.committed, 1500);
  assert.equal(totals.total, 1850);
});

test("certification status uses expiry windows", () => {
  const today = new Date("2026-12-07T12:00:00");
  assert.equal(certificationState({ expires_on: "2026-12-31" }, today), "expiring");
  assert.equal(certificationState({ expires_on: "2027-06-01" }, today), "current");
  assert.equal(certificationState({ expires_on: "2026-01-01" }, today), "expired");
  assert.equal(certificationState({ status: "pending", expires_on: "2027-01-01" }, today), "pending");
  assert.equal(certificationState({ status: "waived" }, today), "waived");
  assert.equal(certificationLabel("expiring"), "Expiring soon");
});

test("film clip timestamps parse and format", () => {
  assert.equal(parseClipTimestamp("1:23"), 83);
  assert.equal(parseClipTimestamp("01:02:03"), 3723);
  assert.equal(parseClipTimestamp("45"), 45);
  assert.equal(formatClipTimestamp(83), "1:23");
  assert.equal(formatClipTimestamp(3723), "1:02:03");
});

test("recap drafts describe wins, losses, and ties", () => {
  assert.match(buildRecapDraft({ teamName: "Football", opponent: "St. Joseph", scoreUs: 21, scoreThem: 14, date: "Dec 7", location: "Home" }), /defeated/);
  assert.match(buildRecapDraft({ teamName: "Football", opponent: "St. Joseph", scoreUs: 7, scoreThem: 14, date: "Dec 7" }), /fell to/);
  assert.match(buildRecapDraft({ teamName: "Football", opponent: "St. Joseph", scoreUs: 14, scoreThem: 14, date: "Dec 7" }), /drew with/);
  assert.match(buildRecapDraft({ teamName: "Football", opponent: "St. Joseph", notes: "Strong second half." }), /faced/);
});

test("social posts and embeds are safe and readable", () => {
  const post = buildSocialPost({ teamName: "Basketball", opponent: "St. Joseph", scoreUs: 55, scoreThem: 48, date: "Dec 7" });
  assert.match(post, /^Final: Christwood Basketball 55-48 vs St\. Joseph/);
  assert.match(post, /#ChristwoodAthletics/);
  assert.equal(normalizeExternalUrl("javascript:alert(1)"), "");
  assert.match(normalizeExternalUrl("https://example.com"), /^https:\/\/example\.com/);
  assert.match(scoreboardEmbedCode("https://example.com/"), /scoreboard\.html/);
});

test("recruiting progress and alumni summaries count correctly", () => {
  assert.deepEqual(recruitingChecklistProgress([{ completed: true }, { completed: false }, { completed: true }]), { done: 2, total: 3, percent: 67 });
  const summary = alumniSummary([
    { engagement_status: "engaged", booster: true, graduation_year: 2020, consent_to_contact: true },
    { engagement_status: "new", booster: false, graduation_year: 2021, consent_to_contact: false }
  ]);
  assert.equal(summary.total, 2);
  assert.equal(summary.engaged, 1);
  assert.equal(summary.boosters, 1);
  assert.equal(summary.consenting, 1);
  assert.equal(summary.classes, 2);
});
