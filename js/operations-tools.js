(function (root) {
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
  }

  function parseDate(value) {
    if (!value) return null;
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function daysUntil(value, today = new Date()) {
    const date = parseDate(value);
    if (!date) return null;
    return Math.ceil((date - today) / 86400000);
  }

  function complianceStatus(row = {}, today = new Date()) {
    const reasons = [];
    let level = "green";
    const bump = next => {
      if (next === "red") level = "red";
      else if (next === "amber" && level !== "red") level = "amber";
    };
    const days = daysUntil(row.physical_expires_on || row.physicalExpiresOn, today);
    if (!row.physical_status || row.physical_status === "pending") {
      reasons.push("Physical not recorded");
      bump("red");
    } else if (row.physical_status === "expired" || (days !== null && days < 0)) {
      reasons.push("Physical expired");
      bump("red");
    } else if (days !== null && days <= 60) {
      const reminderWindow = days <= 7 ? "7-day" : days <= 30 ? "30-day" : "60-day";
      reasons.push(`Physical expires in ${days} day${days === 1 ? "" : "s"} (${reminderWindow} reminder)`);
      bump("amber");
    }
    if (row.academic_eligible === false || row.academicEligible === false) {
      reasons.push("Academic eligibility flag");
      bump("red");
    }
    if (row.media_consent === false) {
      reasons.push("Media consent withheld");
      bump("amber");
    }
    if (!(row.emergency_contact_name && row.emergency_contact_phone) && row.emergencyContactConfirmed !== true) {
      reasons.push("Emergency contact missing");
      bump("red");
    }
    if (Number(row.formsRequired || 0) > Number(row.formsSubmitted || 0)) {
      reasons.push(`${Number(row.formsRequired) - Number(row.formsSubmitted)} form(s) outstanding`);
      bump("amber");
    }
    const payment = row.paymentStatus || row.payment_status || "";
    if (payment === "overdue") {
      reasons.push("Payment overdue");
      bump("amber");
    } else if (payment === "unpaid" || payment === "partial") {
      reasons.push("Payment outstanding");
      bump("amber");
    }
    const volunteer = row.volunteerClearance || row.volunteer_clearance || "";
    if (volunteer === "expired" || volunteer === "rejected") {
      reasons.push("Volunteer clearance needs attention");
      bump("amber");
    }
    return {
      level,
      label: level === "red" ? "Not cleared" : level === "amber" ? "Expiring / attention" : "Cleared",
      days,
      reasons
    };
  }

  const eligibilityCache = { rows: [], loadedAt: 0, promise: null, client: null };

  function normalizeRows(rows) {
    return (Array.isArray(rows) ? rows : []).map(row => {
      const status = complianceStatus(row);
      return { ...row, _status: status, _email: String(row.student_email || row.studentEmail || "").toLowerCase() };
    });
  }

  async function loadEligibility(client, force = false) {
    if (!client) return eligibilityCache.rows;
    if (!force && eligibilityCache.client === client && Date.now() - eligibilityCache.loadedAt < 60000) {
      return eligibilityCache.rows;
    }
    if (eligibilityCache.promise) return eligibilityCache.promise;
    eligibilityCache.client = client;
    eligibilityCache.promise = (async () => {
      const { data, error } = await client.from("csw_athlete_eligibility").select("*");
      if (error) return eligibilityCache.rows;
      eligibilityCache.rows = normalizeRows(data);
      eligibilityCache.loadedAt = Date.now();
      return eligibilityCache.rows;
    })().finally(() => {
      eligibilityCache.promise = null;
    });
    return eligibilityCache.promise;
  }

  function eligibilityFor(email) {
    const key = String(email || "").toLowerCase();
    if (!key) return null;
    return eligibilityCache.rows.find(row => row._email === key) || null;
  }

  function badge(row, options = {}) {
    if (!row) {
      return `<span class="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase text-slate-600">${escapeHtml(options.emptyLabel || "No physical record")}</span>`;
    }
    const status = row._status || complianceStatus(row);
    const tone = status.level === "red"
      ? "bg-rose-100 text-rose-800 border-rose-200"
      : status.level === "amber"
        ? "bg-amber-100 text-amber-800 border-amber-200"
        : "bg-emerald-100 text-emerald-800 border-emerald-200";
    const detail = status.days !== null && status.days >= 0 && status.days <= 60
      ? ` · ${status.days}d`
      : "";
    return `<span title="${escapeHtml(status.reasons.join("; ") || "Cleared")}" class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${tone}">${escapeHtml(status.label)}${escapeHtml(detail)}</span>`;
  }

  function safeEmbedUrl(value) {
    try {
      const url = new URL(String(value || "").trim());
      if (url.protocol !== "https:") return "";
      const host = url.hostname.toLowerCase();
      const allowed = host === "www.youtube.com" || host === "youtube.com" ||
        host === "www.youtube-nocookie.com" || host === "player.vimeo.com" ||
        host === "vimeo.com" || host.endsWith(".cloudflarestream.com") ||
        host.endsWith(".facebook.com") || host === "www.facebook.com";
      return allowed ? url.toString() : "";
    } catch {
      return "";
    }
  }

  function parseCsvLine(line) {
    const values = [];
    let current = "";
    let quoted = false;
    for (let index = 0; index < String(line || "").length; index += 1) {
      const char = line[index];
      if (char === '"') {
        if (quoted && line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = !quoted;
        }
      } else if (char === "," && !quoted) {
        values.push(current);
        current = "";
      } else {
        current += char;
      }
    }
    values.push(current);
    return values.map(value => value.trim());
  }

  function parseCsv(text) {
    const lines = String(text || "").split(/\r?\n/).filter(line => line.trim());
    if (lines.length < 2) return [];
    const headers = parseCsvLine(lines[0]).map(header => header.toLowerCase().replace(/[^a-z0-9]/g, ""));
    return lines.slice(1).map(line => {
      const columns = parseCsvLine(line);
      const row = {};
      headers.forEach((header, index) => { row[header] = columns[index] || ""; });
      return row;
    });
  }

  function csvValue(row, names) {
    for (const name of names) {
      if (row[name] !== undefined && row[name] !== "") return row[name];
    }
    return "";
  }

  function mapSisRows(text) {
    return parseCsv(text).map(row => {
      const email = csvValue(row, ["email", "studentemail", "mail", "schoolemail"]).toLowerCase();
      const first = csvValue(row, ["firstname", "first"]);
      const last = csvValue(row, ["lastname", "last"]);
      const name = csvValue(row, ["studentname", "fullname", "name"]) || `${first} ${last}`.trim();
      const grade = csvValue(row, ["grade", "gradelevel", "gr"]).replace(/[^0-9]/g, "");
      const eligibilityRaw = csvValue(row, ["academiceligible", "eligible", "eligibility", "academicstatus"]).toLowerCase();
      const academic = !["false", "no", "0", "ineligible", "not eligible"].includes(eligibilityRaw);
      const teamIds = csvValue(row, ["teamids", "teams", "sport", "sports"]).split(/[;|]/).map(value => value.trim()).filter(Boolean);
      return { student_email: email, student_name: name, grade, academic_eligible: academic, team_ids: teamIds };
    }).filter(row => row.student_email.includes("@"));
  }

  function printDocument(title, bodyHtml) {
    const win = window.open("", "_blank");
    if (!win) return false;
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
      <style>
        body{font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;margin:28px;line-height:1.45}
        h1{font-size:22px;margin:0 0 4px;color:#123c69}h2{font-size:14px;text-transform:uppercase;letter-spacing:.08em;margin:20px 0 6px;color:#123c69}
        table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 7px;text-align:left;vertical-align:top}
        th{background:#f1f5f9}.muted{color:#64748b;font-size:12px}.signature{margin-top:28px;border-top:1px solid #94a3b8;padding-top:6px;width:55%}
        @media print{body{margin:12mm}.no-print{display:none}}
      </style></head><body>${bodyHtml}</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
    return true;
  }

  function heatGuidance(heatIndexC) {
    const value = Number(heatIndexC);
    if (!Number.isFinite(value)) return { level: "unknown", action: "proceed", text: "Enter a heat index to see guidance." };
    if (value >= 40) return { level: "red", action: "stop", text: "Chennai extreme heat: stop outdoor activity and move indoors." };
    if (value >= 35) return { level: "red", action: "delay", text: "Delay or shorten activity; mandatory water breaks every 15 minutes." };
    if (value >= 32) return { level: "amber", action: "modify", text: "Modify activity: shade, extra water, and frequent rest." };
    return { level: "green", action: "proceed", text: "Routine heat range. Keep water available." };
  }

  function lightningGuidance(distanceKm) {
    const value = Number(distanceKm);
    if (!Number.isFinite(value)) return { level: "unknown", action: "proceed", text: "Enter lightning distance to see guidance." };
    if (value <= 10) return { level: "red", action: "stop", text: "Lightning within 10 km: clear the field and shelter for 30 minutes." };
    if (value <= 15) return { level: "amber", action: "delay", text: "Lightning close: pause activity and monitor." };
    return { level: "green", action: "proceed", text: "No immediate lightning threat recorded." };
  }

  function aqiGuidance(aqi) {
    const value = Number(aqi);
    if (!Number.isFinite(value)) return { level: "unknown", action: "proceed", text: "Enter AQI to see guidance." };
    if (value > 150) return { level: "red", action: "stop", text: "AQI unhealthy: move activity indoors or cancel." };
    if (value > 100) return { level: "amber", action: "modify", text: "AQI elevated: reduce intense outdoor exertion." };
    return { level: "green", action: "proceed", text: "AQI acceptable for outdoor activity." };
  }

  function weatherCard(decision, options = {}) {
    if (!decision) {
      return `<div class="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">No weather decision recorded for this team today. <button type="button" onclick="switchAdminTab('safetyops')" class="font-bold text-christwood-royal hover:underline">Open Safety &amp; Weather</button></div>`;
    }
    const heat = heatGuidance(decision.heat_index_c);
    const lightning = lightningGuidance(decision.lightning_distance_km);
    const aqi = aqiGuidance(decision.aqi);
    const countdown = lightningCountdown(decision.lightning_distance_km, decision.updated_at || decision.created_at);
    const action = String(decision.action || "proceed");
    const tone = action === "stop" ? "border-rose-200 bg-rose-50 text-rose-800" : action === "proceed" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800";
    return `<div class="rounded-xl border ${tone} p-4 text-xs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div><div class="text-[10px] font-bold uppercase tracking-wider">Chennai game-day safety card</div><div class="font-display text-lg font-bold uppercase mt-0.5">${escapeHtml(action)}</div></div>
        <button type="button" onclick="switchAdminTab('safetyops')" class="rounded-lg border border-current/30 px-2.5 py-1 text-[10px] font-bold">Record / view decisions</button>
      </div>
      <div class="grid sm:grid-cols-3 gap-2 mt-3">
        <div>${badge({ physical_status: "current", _status: { level: heat.level, label: heat.level, reasons: [heat.text], days: null } })}<div class="mt-1">${escapeHtml(heat.text)}</div></div>
        <div>${badge({ physical_status: "current", _status: { level: lightning.level, label: lightning.level, reasons: [lightning.text], days: null } })}<div class="mt-1">${escapeHtml(lightning.text)}${countdown ? ` · ${escapeHtml(countdown)}` : ""}</div></div>
        <div>${badge({ physical_status: "current", _status: { level: aqi.level, label: aqi.level, reasons: [aqi.text], days: null } })}<div class="mt-1">${escapeHtml(aqi.text)}</div></div>
      </div>
      <div class="mt-2 text-[10px] opacity-80">${decision.recorded_by_name ? `Recorded by ${escapeHtml(decision.recorded_by_name)}` : "Recorder not shown"}${decision.notes ? ` · ${escapeHtml(decision.notes)}` : ""}${options.teamName ? ` · ${escapeHtml(options.teamName)}` : ""}</div>
    </div>`;
  }

  function lightningCountdown(distanceKm, decisionAt) {
    const distance = Number(distanceKm);
    if (!Number.isFinite(distance) || distance > 15) return "";
    const start = decisionAt ? new Date(decisionAt) : new Date();
    const end = new Date(start.getTime() + 30 * 60000);
    const remaining = Math.max(0, Math.ceil((end - new Date()) / 60000));
    return `${remaining} min shelter window remaining`;
  }

  root.OperationsTools = {
    escapeHtml,
    parseDate,
    daysUntil,
    complianceStatus,
    normalizeRows,
    loadEligibility,
    eligibilityFor,
    badge,
    safeEmbedUrl,
    parseCsvLine,
    parseCsv,
    mapSisRows,
    printDocument,
    lightningCountdown,
    heatGuidance,
    lightningGuidance,
    aqiGuidance,
    weatherCard
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
