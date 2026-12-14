const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
require("../js/auth-policy.js");

const {
  MODES,
  normalizeEmailOtpMode,
  shouldSendEmailOtp,
  canFallbackToPassword,
  isEmailDeliveryError,
  describeEmailFailure,
  validatePassword
} = globalThis.AuthPolicyTools;

test("unknown email OTP modes fail closed", () => {
  assert.equal(normalizeEmailOtpMode(""), "required");
  assert.equal(normalizeEmailOtpMode("unexpected"), "required");
  assert.equal(normalizeEmailOtpMode(null), "required");
});

test("email OTP modes are normalized", () => {
  assert.equal(normalizeEmailOtpMode(" FALLBACK "), "fallback");
  assert.equal(normalizeEmailOtpMode("disabled"), "disabled");
  assert.equal(normalizeEmailOtpMode("required"), "required");
});

test("email OTP is skipped only in disabled mode", () => {
  assert.equal(shouldSendEmailOtp("required"), true);
  assert.equal(shouldSendEmailOtp("fallback"), true);
  assert.equal(shouldSendEmailOtp("disabled"), false);
});

test("password fallback is available only in fallback mode", () => {
  assert.equal(canFallbackToPassword("required"), false);
  assert.equal(canFallbackToPassword("fallback"), true);
  assert.equal(canFallbackToPassword("disabled"), false);
});

test("Supabase delivery failures are recognized", () => {
  assert.equal(isEmailDeliveryError({ status: 500, message: "Error sending magic link email" }), true);
  assert.equal(isEmailDeliveryError({ status: 429, message: "Email rate limit exceeded" }), true);
  assert.equal(isEmailDeliveryError({ message: "Error sending magic link email" }), true);
  assert.equal(isEmailDeliveryError({ status: 400, message: "Invalid login credentials" }), false);
});

test("email failure guidance names the SMTP fix", () => {
  const message = describeEmailFailure({ message: "Error sending magic link email" });
  assert.match(message, /Error sending magic link email/);
  assert.match(message, /SMTP/);
  assert.match(message, /Athletic Director/);
});

test("password validation enforces the Supabase policy", () => {
  assert.equal(validatePassword("Aa1!aaaa"), "");
  assert.match(validatePassword("Aa1!aaa"), /at least 8 characters/);
  assert.match(validatePassword("AA1!AAAA"), /lowercase letter/);
  assert.match(validatePassword("aa1!aaaa"), /uppercase letter/);
  assert.match(validatePassword("Aaa!aaaa"), /number/);
  assert.match(validatePassword("Aa11aaaa"), /symbol/);
  assert.match(validatePassword(""), /at least 8 characters/);
});

test("the shipped default email OTP mode is valid", () => {
  const source = fs.readFileSync(path.join(__dirname, "../js/app-state.js"), "utf8");
  const context = vm.createContext({
    document: { title: "", addEventListener() {} },
    window: { location: { search: "" } }
  });
  vm.runInContext(`${source}\n;globalThis.__mode = AUTH_EMAIL_OTP_MODE;`, context);
  assert.ok(Object.values(MODES).includes(context.__mode));
});

test("a deployment can override the email OTP mode before app-state loads", () => {
  const source = fs.readFileSync(path.join(__dirname, "../js/app-state.js"), "utf8");
  const context = vm.createContext({
    document: { title: "", addEventListener() {} },
    window: { location: { search: "" }, CHRISTWOOD_AUTH_EMAIL_OTP_MODE: "required" }
  });
  vm.runInContext(`${source}\n;globalThis.__mode = AUTH_EMAIL_OTP_MODE;`, context);
  assert.equal(context.__mode, "required");
});
