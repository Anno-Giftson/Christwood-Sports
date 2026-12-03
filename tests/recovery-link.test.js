const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/recovery-link.js");

const { parseRecoveryLinkState } = globalThis.RecoveryLinkTools;

test("detects an implicit-flow recovery link", () => {
  const state = parseRecoveryLinkState(
    "#access_token=abc&expires_in=3600&refresh_token=def&token_type=bearer&type=recovery",
    ""
  );
  assert.equal(state.isRecovery, true);
  assert.equal(state.hasError, false);
});

test("detects a token_hash recovery link", () => {
  const token = "a".repeat(64);
  const state = parseRecoveryLinkState("", `?token_hash=${token}&type=recovery`);
  assert.equal(state.isRecovery, true);
  assert.equal(state.tokenHash, token);
});

test("ignores a malformed token_hash", () => {
  const state = parseRecoveryLinkState("", "?token_hash=abc123&type=recovery");
  assert.equal(state.isRecovery, false);
  assert.equal(state.tokenHash, "");
});

test("detects a PKCE recovery link", () => {
  const state = parseRecoveryLinkState("", "?code=abc123");
  assert.equal(state.isRecovery, true);
  assert.equal(state.hasError, false);
});

test("treats an expired recovery link as recovery with an error", () => {
  const state = parseRecoveryLinkState(
    "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
    ""
  );
  assert.equal(state.isRecovery, true);
  assert.equal(state.hasError, true);
  assert.match(state.message, /invalid or has expired/i);
});

test("does not treat a bare type=recovery marker as a reset link", () => {
  const state = parseRecoveryLinkState("#type=recovery", "");
  assert.equal(state.isRecovery, false);
});

test("ignores a normal page load", () => {
  const state = parseRecoveryLinkState("#team/fall-fb", "");
  assert.equal(state.isRecovery, false);
  assert.equal(state.hasError, false);
});

test("ignores unrelated auth errors such as a bad email OTP", () => {
  const state = parseRecoveryLinkState("#error=access_denied&error_code=otp_expired&type=email", "");
  assert.equal(state.isRecovery, false);
});
