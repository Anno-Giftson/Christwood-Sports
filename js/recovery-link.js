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
    const hasToken = !!(
      hash.get("access_token") || query.get("access_token") ||
      hash.get("token_hash") || query.get("token_hash")
    );
    return {
      isRecovery: hasCode || hasToken || (!!(error || errorCode) && (!type || type === "recovery")),
      hasError: !!(error || errorCode),
      message: get("error_description") || error || errorCode,
      tokenHash: get("token_hash")
    };
  }

  global.RecoveryLinkTools = { parseRecoveryLinkState };
})(typeof globalThis !== "undefined" ? globalThis : this);
