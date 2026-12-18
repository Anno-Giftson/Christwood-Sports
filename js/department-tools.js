(function (global) {
  "use strict";

  function toCents(value) {
    const amount = Number(value);
    return Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100)) : 0;
  }

  function formatCurrency(cents) {
    const amount = Number(cents || 0) / 100;
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 2
    }).format(amount);
  }

  function sumBy(rows, key) {
    return (Array.isArray(rows) ? rows : []).reduce((total, row) => total + Number(row?.[key] || 0), 0);
  }

  function officialAssignmentTotal(row) {
    return Number(row?.fee_cents || 0) + Number(row?.mileage_cents || 0);
  }

  function budgetTotals(entries) {
    const rows = Array.isArray(entries) ? entries : [];
    const approved = rows.filter(row => row.status === "approved").reduce((total, row) => total + Number(row.amount_cents || 0), 0);
    const settled = rows.filter(row => row.status === "settled").reduce((total, row) => total + Number(row.amount_cents || 0), 0);
    const pending = rows.filter(row => row.status === "pending").reduce((total, row) => total + Number(row.amount_cents || 0), 0);
    const rejected = rows.filter(row => row.status === "rejected").reduce((total, row) => total + Number(row.amount_cents || 0), 0);
    return {
      approved,
      settled,
      pending,
      rejected,
      committed: approved + settled,
      total: rows.reduce((total, row) => total + Number(row.amount_cents || 0), 0)
    };
  }

  function certificationState(row, today = new Date()) {
    const status = String(row?.status || "current");
    if (status === "waived") return "waived";
    if (status === "pending") return "pending";
    if (status === "expired") return "expired";
    if (!row?.expires_on) return "current";
    const expiry = new Date(`${row.expires_on}T23:59:59`);
    if (Number.isNaN(expiry.getTime())) return "current";
    const days = Math.ceil((expiry.getTime() - today.getTime()) / 86400000);
    if (days < 0) return "expired";
    if (days <= 60) return "expiring";
    return "current";
  }

  function certificationLabel(state) {
    return {
      current: "Current",
      expiring: "Expiring soon",
      expired: "Expired",
      pending: "Pending",
      waived: "Waived"
    }[state] || "Current";
  }

  function parseClipTimestamp(value) {
    const text = String(value || "").trim();
    if (!text) return 0;
    const parts = text.split(":").map(part => Number(part));
    if (parts.some(part => !Number.isFinite(part) || part < 0)) return 0;
    if (parts.length === 1) return Math.floor(parts[0]);
    if (parts.length === 2) return Math.floor(parts[0] * 60 + parts[1]);
    if (parts.length === 3) return Math.floor(parts[0] * 3600 + parts[1] * 60 + parts[2]);
    return 0;
  }

  function formatClipTimestamp(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    return hours
      ? `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
      : `${minutes}:${String(secs).padStart(2, "0")}`;
  }

  function buildRecapDraft({ teamName, opponent, homeAway, scoreUs, scoreThem, date, location, notes }) {
    const team = String(teamName || "Christwood").trim();
    const rival = String(opponent || "the opponent").trim();
    const venue = String(location || "").trim();
    const when = String(date || "").trim();
    const hasScore = scoreUs !== "" && scoreUs != null && scoreThem !== "" && scoreThem != null &&
      Number.isFinite(Number(scoreUs)) && Number.isFinite(Number(scoreThem));
    const us = Number(scoreUs);
    const them = Number(scoreThem);
    const result = hasScore ? (us > them ? "defeated" : us < them ? "fell to" : "drew with") : "faced";
    const score = hasScore ? ` ${us}-${them}` : "";
    const where = venue ? ` at ${venue}` : "";
    const dateText = when ? ` on ${when}` : "";
    const opening = `Christwood ${team} ${result} ${rival}${score}${dateText}${where}.`;
    const detail = String(notes || "").trim();
    const closing = hasScore
      ? us > them
        ? "The team returns to action next week."
        : us < them
          ? "The team will regroup for the next contest."
          : "The team will look to build on the result."
      : "";
    return [opening, detail, closing].filter(Boolean).join(" ");
  }

  function buildSocialPost({ teamName, opponent, scoreUs, scoreThem, date, homeAway }) {
    const team = String(teamName || "Christwood").trim();
    const rival = String(opponent || "Opponent").trim();
    const hasScore = scoreUs !== "" && scoreUs != null && scoreThem !== "" && scoreThem != null;
    const score = hasScore ? ` ${Number(scoreUs)}-${Number(scoreThem)}` : "";
    const prefix = hasScore ? "Final" : "Game day";
    const dateText = date ? ` · ${date}` : "";
    return `${prefix}: Christwood ${team}${score} vs ${rival}${dateText}${homeAway ? ` · ${homeAway}` : ""}\n#ChristwoodAthletics #GoChristwood`;
  }

  function recruitingChecklistProgress(items) {
    const rows = Array.isArray(items) ? items : [];
    if (!rows.length) return { done: 0, total: 0, percent: 0 };
    const done = rows.filter(item => item.completed === true).length;
    return { done, total: rows.length, percent: Math.round((done / rows.length) * 100) };
  }

  function alumniSummary(rows) {
    const list = Array.isArray(rows) ? rows : [];
    return {
      total: list.length,
      engaged: list.filter(row => row.engagement_status === "engaged").length,
      boosters: list.filter(row => row.booster === true).length,
      consenting: list.filter(row => row.consent_to_contact !== false).length,
      classes: [...new Set(list.map(row => row.graduation_year).filter(Boolean))].length
    };
  }

  function normalizeExternalUrl(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    try {
      const url = new URL(text);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch {
      return "";
    }
  }

  function scoreboardEmbedCode(origin) {
    const base = String(origin || "").replace(/\/+$/, "");
    return `<iframe src="${base}/scoreboard.html" title="Christwood Athletics scoreboard" loading="lazy" style="width:100%;height:640px;border:0;border-radius:16px;overflow:hidden" referrerpolicy="no-referrer"></iframe>`;
  }

  global.DepartmentTools = {
    toCents,
    formatCurrency,
    sumBy,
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
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
