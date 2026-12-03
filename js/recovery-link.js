(function (global) {
  "use strict";

  function parseRecoveryLinkState(hashValue, searchValue) {
    const parseParams = value => {
      try {
        return new URLSearchParams(String(value || "").replace(/^[#?]/, ""));
      } catch (error) {
        return new URLSearchParams();
      }
    };
    const hash = parseParams(hashValue);
    const query = parseParams(searchValue);
    const get = key => hash.get(key) || query.get(key) || "";
    const type = get("type");
    const error = get("error");
    const errorCode = get("error_code");
    const hasCode = !!hash.get("code") || !!query.get("code");
    const rawTokenHash = get("token_hash");
    const tokenHash = /^[A-Za-z0-9._~-]{20,4096}$/.test(rawTokenHash) ? rawTokenHash : "";
    const hasToken = !!(hash.get("access_token") || query.get("access_token") || tokenHash);
    return {
      isRecovery: hasCode || hasToken || (!!(error || errorCode) && (!type || type === "recovery")),
      hasError: !!(error || errorCode),
      message: get("error_description") || error || errorCode,
      tokenHash
    };
  }

  global.RecoveryLinkTools = { parseRecoveryLinkState };
})(typeof globalThis !== "undefined" ? globalThis : this);
