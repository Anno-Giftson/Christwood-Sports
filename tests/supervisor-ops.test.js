const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/supervisor-ops.js");

const {
  featureForTab,
  featuresForTab,
  featureLabel,
  assignmentState,
  verificationLabel,
  complianceStatus,
  heatGuidance,
  lightningGuidance,
  aqiGuidance,
  makePassCode
} = globalThis.SupervisorTools;

test("supervisor tabs map to delegated feature keys", () => {
  assert.equal(featureForTab("attendance"), "attendance_mode");
  assert.equal(featureForTab("forms"), "forms_review");
  assert.equal(featureForTab("sportpages"), "teamops");
  assert.deepEqual(featuresForTab("facilities"), ["facilities"]);
  assert.deepEqual(featuresForTab("sportpages"), ["teamops", "equipment"]);
  assert.equal(featureForTab("unknown"), "");
  assert.equal(featureLabel("game_scores"), "Games & Contests");
  assert.equal(featureLabel("equipment"), "Equipment");
});

test("assignment state respects time windows and revocation", () => {
  const now = new Date("2026-12-07T12:00:00Z");
  const base = { status: "active", startsAt: "2026-12-07T10:00:00Z", endsAt: "2026-12-07T14:00:00Z" };
  assert.equal(assignmentState(base, now), "active");
  assert.equal(assignmentState({ ...base, startsAt: "2026-12-08T10:00:00Z" }, now), "upcoming");
  assert.equal(assignmentState({ ...base, endsAt: "2026-12-07T11:00:00Z" }, now), "completed");
  assert.equal(assignmentState({ ...base, status: "revoked" }, now), "revoked");
});

test("verification labels cover every stored status", () => {
  assert.equal(verificationLabel("verified"), "Verified");
  assert.equal(verificationLabel("pending"), "Waiting for AD review");
  assert.equal(verificationLabel("rejected"), "Rejected");
  assert.equal(verificationLabel("expired"), "Expired");
  assert.equal(verificationLabel(""), "No certificate submitted");
});

test("compliance status flags missing, expiring, and complete records", () => {
  const today = new Date("2026-12-07T12:00:00Z");
  const complete = {
    physical_status: "current",
    physical_expires_on: "2027-06-01",
    media_consent: true,
    emergency_contact_name: "Parent",
    emergency_contact_phone: "555-0100",
    formsRequired: 2,
    formsSubmitted: 2
  };
  assert.equal(complianceStatus(complete, today).level, "green");
  assert.equal(complianceStatus({ ...complete, physical_expires_on: "2026-12-20" }, today).level, "amber");
  assert.equal(complianceStatus({ ...complete, physical_status: "expired" }, today).level, "red");
  assert.equal(complianceStatus({ ...complete, emergency_contact_phone: "" }, today).level, "amber");
  assert.equal(complianceStatus({ ...complete, formsSubmitted: 1 }, today).level, "amber");
  assert.equal(complianceStatus({ ...complete, media_consent: false }, today).level, "amber");
});

test("weather guidance escalates heat, lightning, and air quality", () => {
  assert.equal(heatGuidance(28).action, "proceed");
  assert.equal(heatGuidance(33).action, "modify");
  assert.equal(heatGuidance(36).action, "delay");
  assert.equal(heatGuidance(41).action, "stop");
  assert.equal(lightningGuidance(20).action, "proceed");
  assert.equal(lightningGuidance(12).action, "delay");
  assert.equal(lightningGuidance(8).action, "stop");
  assert.equal(aqiGuidance(80).action, "proceed");
  assert.equal(aqiGuidance(120).action, "modify");
  assert.equal(aqiGuidance(180).action, "stop");
});

test("gate pass codes are unique and readable", () => {
  const first = makePassCode();
  const second = makePassCode();
  assert.match(first, /^CSW-[A-Z0-9]+-[A-Z0-9]{6}$/);
  assert.notEqual(first, second);
});
