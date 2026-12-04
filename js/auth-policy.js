(function (root) {
  "use strict";

  const MODES = Object.freeze({
    REQUIRED: "required",
    FALLBACK: "fallback",
    DISABLED: "disabled"
  });

  const VALID_MODES = Object.values(MODES);

  function normalizeEmailOtpMode(value) {
    const mode = String(value || "").trim().toLowerCase();
    return VALID_MODES.includes(mode) ? mode : MODES.REQUIRED;
  }

  function shouldSendEmailOtp(mode) {
    return normalizeEmailOtpMode(mode) !== MODES.DISABLED;
  }

  function canFallbackToPassword(mode) {
    return normalizeEmailOtpMode(mode) === MODES.FALLBACK;
  }

  function isEmailDeliveryError(error) {
    const status = Number(error?.status ?? error?.statusCode ?? 0);
    if (status === 429 || status >= 500) return true;

    const message = String(error?.message || error || "").toLowerCase();
    return /(sending|send|smtp|mailer|magic link|email|rate limit|too many|econn|timeout)/.test(message);
  }

  function describeEmailFailure(error) {
    const base = String(error?.message || error || "The email could not be sent.").trim();
    return `${base} Supabase Auth email delivery may be unconfigured, rate-limited, or rejected by the mail provider. An Athletic Director should configure custom SMTP in Supabase Auth and verify the sender address.`;
  }

  root.AuthPolicyTools = {
    MODES,
    normalizeEmailOtpMode,
    shouldSendEmailOtp,
    canFallbackToPassword,
    isEmailDeliveryError,
    describeEmailFailure
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
