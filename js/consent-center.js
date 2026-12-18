// Unified consent and privacy register. It consolidates media consent,
// travel consent, outreach consent, and retention checks in one AD/coach view.
(function (root) {
  "use strict";

  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const session = () => (typeof currentSession !== "undefined" ? currentSession : null);
  const appState = () => (typeof state !== "undefined" ? state : null);
  const db = () => (typeof supabaseClient !== "undefined" ? supabaseClient : null);
  const isAd = () => session()?.role === "AD";
  const canManage = teamId => isAd() || (typeof canStaffManageTeam === "function" && canStaffManageTeam(session(), teamId));
  const teams = () => appState()?.teams || [];
  const teamName = teamId => teams().find(team => String(team.id) === String(teamId))?.name || teamId || "Program";
  const localIso = (date = new Date()) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  const formatDate = value => {
    if (!value) return "";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  const badge = (text, tone = "slate") => {
    const tones = {
      slate: "bg-slate-100 text-slate-700",
      sky: "bg-sky-100 text-sky-800",
      emerald: "bg-emerald-100 text-emerald-800",
      amber: "bg-amber-100 text-amber-800",
      rose: "bg-rose-100 text-rose-800"
    };
    return `<span class="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${tones[tone] || tones.slate}">${esc(text)}</span>`;
  };
  const centerState = { data: null };

  function managedTeams() {
    return teams().filter(team => canManage(team.id));
  }

  function rosterEmails(teamRows = managedTeams()) {
    return [...new Set(teamRows.flatMap(team => (team.roster || [])
      .map(player => String(player.email || "").toLowerCase().trim())
      .filter(email => email.includes("@"))))];
  }

  function teamRosterEmails(teamId) {
    const team = teams().find(row => String(row.id) === String(teamId));
    return (team?.roster || []).map(player => String(player.email || "").toLowerCase().trim()).filter(email => email.includes("@"));
  }

  async function safeQuery(label, query, warnings) {
    try {
      const result = await query();
      if (result?.error) throw result.error;
      return result?.data || [];
    } catch (error) {
      warnings.push(`${label}: ${error?.message || "could not load"}`);
      return [];
    }
  }

  async function safeCount(label, query, warnings) {
    try {
      const result = await query();
      if (result?.error) throw result.error;
      return Number(result?.count || 0);
    } catch (error) {
      warnings.push(`${label}: ${error?.message || "could not count"}`);
      return null;
    }
  }

  async function collectData() {
    const teamRows = managedTeams();
    const teamIds = teamRows.map(team => String(team.id));
    const emails = rosterEmails(teamRows);
    const warnings = [];
    const today = localIso();
    const oneYearAgo = new Date(Date.now() - 365 * 86400000).toISOString();

    const [eligibility, travelConsents, alumni] = await Promise.all([
      emails.length
        ? safeQuery("Eligibility", () => db().from("csw_athlete_eligibility")
          .select("student_email,student_name,grade,team_ids,physical_status,physical_expires_on,media_consent,consent_recorded_at,emergency_contact_name,emergency_contact_phone")
          .in("student_email", emails)
          .limit(2000), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Travel consents", () => db().from("csw_travel_consents")
          .select("game_id,team_id,student_email,student_name,guardian_name,transport_mode,authorized_pickups,signed_at")
          .in("team_id", teamIds)
          .limit(3000), warnings)
        : Promise.resolve([]),
      isAd()
        ? safeQuery("Alumni outreach consent", () => db().from("csw_alumni_contacts")
          .select("full_name,email,consent_to_contact,engagement_status")
          .limit(2000), warnings)
        : Promise.resolve([])
    ]);

    const [oldFormSubmissions, oldPageSubmissions] = isAd()
      ? await Promise.all([
        safeCount("Old form submissions", () => db().from("csw_team_form_submissions")
          .select("id", { count: "exact", head: true })
          .lt("created_at", oneYearAgo), warnings),
        safeCount("Old page submissions", () => db().from("csw_custom_page_submissions")
          .select("id", { count: "exact", head: true })
          .lt("created_at", oneYearAgo), warnings)
      ])
      : [null, null];

    const upcomingAwayGames = (appState()?.games || [])
      .filter(game => teamIds.includes(String(game.teamId)))
      .filter(game => game.homeAway === "Away" && game.date && game.date >= today && game.status !== "Cancelled")
      .sort((left, right) => String(left.date).localeCompare(String(right.date)));

    const consentKeys = new Set(travelConsents.map(row => `${String(row.game_id)}::${String(row.student_email).toLowerCase()}`));
    const missingTravel = [];
    upcomingAwayGames.forEach(game => {
      const participants = Array.isArray(game.participants) && game.participants.length
        ? game.participants.map(email => String(email).toLowerCase())
        : teamRosterEmails(game.teamId);
      participants.forEach(email => {
        if (!consentKeys.has(`${String(game.id)}::${email}`)) {
          missingTravel.push({
            gameId: game.id,
            teamId: game.teamId,
            date: game.date,
            opponent: game.opponent || "Away contest",
            email
          });
        }
      });
    });

    return {
      teamRows,
      teamIds,
      emails,
      eligibility,
      travelConsents,
      alumni,
      oldFormSubmissions,
      oldPageSubmissions,
      upcomingAwayGames,
      missingTravel,
      warnings
    };
  }

  function travelCountsFor(email) {
    const key = String(email).toLowerCase();
    return centerState.data.travelConsents.filter(row => String(row.student_email).toLowerCase() === key).length;
  }

  function renderSummary(data) {
    const withheld = data.eligibility.filter(row => row.media_consent === false).length;
    const missingEligibility = Math.max(0, data.emails.length - data.eligibility.length);
    const alumniOptOut = data.alumni.filter(row => row.consent_to_contact === false).length;
    const missingTravel = data.missingTravel.length;
    return `<div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div class="rounded-2xl border border-rose-200 bg-rose-50 p-4"><div class="text-[10px] font-bold uppercase text-rose-700">Media consent withheld</div><div class="text-2xl font-extrabold text-rose-900">${withheld}</div><div class="text-[11px] text-rose-700">Do not publish photos of these athletes.</div></div>
      <div class="rounded-2xl border border-amber-200 bg-amber-50 p-4"><div class="text-[10px] font-bold uppercase text-amber-700">Travel consent missing</div><div class="text-2xl font-extrabold text-amber-900">${missingTravel}</div><div class="text-[11px] text-amber-700">Upcoming away-game participants without a signed form.</div></div>
      <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div class="text-[10px] font-bold uppercase text-slate-500">No eligibility record</div><div class="text-2xl font-extrabold text-christwood-blue">${missingEligibility}</div><div class="text-[11px] text-slate-500">Rostered athletes with no physical/consent record.</div></div>
      <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div class="text-[10px] font-bold uppercase text-slate-500">Outreach opt-outs</div><div class="text-2xl font-extrabold text-christwood-blue">${isAd() ? alumniOptOut : "—"}</div><div class="text-[11px] text-slate-500">Alumni/booster contacts who opted out.</div></div>
    </div>`;
  }

  function renderAthleteRegister(data) {
    if (!data.eligibility.length) {
      return `<p class="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">No eligibility records are visible for your programs. Add physicals and consent in the Physicals / Safety section.</p>`;
    }
    return `<div class="overflow-x-auto" tabindex="0" role="region" aria-label="Athlete consent register">
      <table class="w-full min-w-[760px] text-left text-xs">
        <thead class="bg-slate-100 text-[10px] uppercase tracking-wider text-slate-600"><tr><th class="p-2">Athlete</th><th class="p-2">Grade</th><th class="p-2">Media consent</th><th class="p-2">Recorded</th><th class="p-2">Physical</th><th class="p-2">Emergency contact</th><th class="p-2">Travel forms</th></tr></thead>
        <tbody class="divide-y divide-slate-200">
          ${data.eligibility.map(row => {
            const travel = travelCountsFor(row.student_email);
            return `<tr>
              <td class="p-2"><div class="font-bold text-slate-900">${esc(row.student_name || row.student_email)}</div><div class="text-[10px] text-slate-500">${esc(row.student_email)}</div></td>
              <td class="p-2">${esc(row.grade || "—")}</td>
              <td class="p-2">${row.media_consent === false ? badge("Withheld", "rose") : badge("Allowed", "emerald")}</td>
              <td class="p-2 text-[11px] text-slate-600">${esc(formatDate(row.consent_recorded_at) || "—")}</td>
              <td class="p-2">${badge(row.physical_status || "pending", row.physical_status === "current" ? "emerald" : row.physical_status === "expired" ? "rose" : "amber")}<div class="mt-0.5 text-[10px] text-slate-500">${esc(formatDate(row.physical_expires_on) || "No expiry")}</div></td>
              <td class="p-2 text-[11px] text-slate-600">${esc(row.emergency_contact_name || "—")}${row.emergency_contact_phone ? `<div class="text-[10px]">${esc(row.emergency_contact_phone)}</div>` : ""}</td>
              <td class="p-2">${badge(`${travel} signed`, travel ? "emerald" : "slate")}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>`;
  }

  function renderMissingTravel(data) {
    if (!data.missingTravel.length) {
      return `<p class="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">Every listed participant on an upcoming away trip has a travel consent on file.</p>`;
    }
    return `<div class="overflow-x-auto" tabindex="0" role="region" aria-label="Missing travel consents">
      <table class="w-full min-w-[620px] text-left text-xs">
        <thead class="bg-slate-100 text-[10px] uppercase tracking-wider text-slate-600"><tr><th class="p-2">Date</th><th class="p-2">Program</th><th class="p-2">Contest</th><th class="p-2">Athlete</th></tr></thead>
        <tbody class="divide-y divide-slate-200">
          ${data.missingTravel.map(row => `<tr><td class="p-2">${esc(formatDate(row.date))}</td><td class="p-2">${esc(teamName(row.teamId))}</td><td class="p-2">@ ${esc(row.opponent)}</td><td class="p-2 font-bold">${esc(row.email)}</td></tr>`).join("")}
        </tbody>
      </table>
    </div>`;
  }

  function renderAlumni(data) {
    if (!isAd()) return `<p class="text-sm text-slate-500">Alumni outreach consent is visible to Athletic Directors.</p>`;
    if (!data.alumni.length) return `<p class="text-sm text-slate-500">No alumni or booster contacts recorded.</p>`;
    const optedOut = data.alumni.filter(row => row.consent_to_contact === false);
    return `<div class="grid gap-3 sm:grid-cols-2">
      <div class="rounded-xl border border-slate-200 p-3"><div class="text-[10px] font-bold uppercase text-slate-500">Contacts</div><div class="text-xl font-extrabold text-christwood-blue">${data.alumni.length}</div></div>
      <div class="rounded-xl border border-rose-200 bg-rose-50 p-3"><div class="text-[10px] font-bold uppercase text-rose-700">Opted out</div><div class="text-xl font-extrabold text-rose-900">${optedOut.length}</div></div>
    </div>
    ${optedOut.length ? `<div class="mt-3 overflow-x-auto" tabindex="0" role="region" aria-label="Alumni outreach opt-outs"><table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase tracking-wider text-slate-600"><tr><th class="p-2">Name</th><th class="p-2">Email</th><th class="p-2">Status</th></tr></thead><tbody class="divide-y divide-slate-200">${optedOut.map(row => `<tr><td class="p-2 font-bold">${esc(row.full_name)}</td><td class="p-2">${esc(row.email || "—")}</td><td class="p-2">${badge(row.engagement_status || "new", "slate")}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
  }

  function renderRetention(data) {
    if (!isAd()) return `<p class="text-sm text-slate-500">Retention counts are visible to Athletic Directors.</p>`;
    return `<div class="grid gap-3 sm:grid-cols-2">
      <div class="rounded-xl border border-slate-200 p-3"><div class="text-[10px] font-bold uppercase text-slate-500">Form submissions older than 1 year</div><div class="text-xl font-extrabold text-christwood-blue">${data.oldFormSubmissions ?? "—"}</div><p class="mt-1 text-[11px] text-slate-500">Review in Data Quality before deleting.</p></div>
      <div class="rounded-xl border border-slate-200 p-3"><div class="text-[10px] font-bold uppercase text-slate-500">Page submissions older than 1 year</div><div class="text-xl font-extrabold text-christwood-blue">${data.oldPageSubmissions ?? "—"}</div><p class="mt-1 text-[11px] text-slate-500">Review in Data Quality before deleting.</p></div>
    </div>`;
  }

  function checklistButton(tab, label) {
    return `<button type="button" onclick="switchAdminTab('${esc(tab)}', { scroll: true })" class="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-[11px] font-bold text-slate-700 hover:border-christwood-royal hover:text-christwood-royal">${esc(label)}</button>`;
  }

  function downloadRegister() {
    const data = centerState.data;
    if (!data) return toast("Load the register before exporting.", "error");
    const rows = [["Athlete", "Email", "Grade", "Teams", "Media consent", "Consent recorded", "Physical status", "Physical expires", "Emergency contact", "Emergency phone", "Travel forms signed"]];
    data.eligibility.forEach(row => {
      rows.push([
        row.student_name || "",
        row.student_email || "",
        row.grade || "",
        (row.team_ids || []).map(teamName).join("; "),
        row.media_consent === false ? "withheld" : "allowed",
        row.consent_recorded_at || "",
        row.physical_status || "",
        row.physical_expires_on || "",
        row.emergency_contact_name || "",
        row.emergency_contact_phone || "",
        travelCountsFor(row.student_email)
      ]);
    });
    const csv = rows.map(row => row.map(cell => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `christwood-consent-register-${localIso()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printRegister() {
    const data = centerState.data;
    if (!data) return toast("Load the register before printing.", "error");
    const win = window.open("", "_blank");
    if (!win) return toast("Allow pop-ups to print the register.", "error");
    const rows = data.eligibility.map(row => `<tr><td>${esc(row.student_name || row.student_email)}</td><td>${esc(row.grade || "—")}</td><td>${row.media_consent === false ? "Withheld" : "Allowed"}</td><td>${esc(formatDate(row.consent_recorded_at) || "—")}</td><td>${esc(row.physical_status || "pending")}</td><td>${esc(formatDate(row.physical_expires_on) || "—")}</td><td>${travelCountsFor(row.student_email)}</td></tr>`).join("");
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Christwood Consent Register</title><style>
      body{font-family:ui-sans-serif,system-ui,sans-serif;padding:28px;color:#0f172a}
      h1{font-size:22px;color:#0b2341;text-transform:uppercase;margin:0}
      .meta{font-size:11px;color:#64748b;margin:4px 0 18px}
      table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:left}th{background:#f1f5f9;font-size:10px;text-transform:uppercase}
      @media print{body{padding:0}}
    </style></head><body><h1>Christwood School · Consent Register</h1><div class="meta">Athletics Department · Generated ${esc(new Date().toLocaleString())} · ${esc(session()?.name || "Athletics Office")}</div>
    <table><thead><tr><th>Athlete</th><th>Grade</th><th>Media consent</th><th>Recorded</th><th>Physical</th><th>Expires</th><th>Travel forms</th></tr></thead><tbody>${rows || `<tr><td colspan="7">No records.</td></tr>`}</tbody></table></body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 300);
  }

  async function renderPanel() {
    const target = $("admin-panel-privacy");
    if (!target) return;
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500 shadow-sm">Loading the consent register…</div>`;
    centerState.data = await collectData();
    const data = centerState.data;
    target.innerHTML = `
      <div class="space-y-5">
        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Consent &amp; Privacy Center</h2>
              <p class="mt-1 max-w-2xl text-xs text-slate-500">One register for media consent, travel consent, outreach consent, and retention checks. It shows the current records; changes still happen in the section that owns each consent.</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" onclick="ConsentCenter.downloadRegister()" class="rounded-xl bg-christwood-blue px-4 py-2.5 text-xs font-bold text-white hover:bg-christwood-royal">Download register CSV</button>
              <button type="button" onclick="ConsentCenter.printRegister()" class="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-200">Print register</button>
              <button type="button" onclick="ConsentCenter.renderPanel()" class="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-200">Refresh</button>
            </div>
          </div>
        </div>

        ${renderSummary(data)}

        <div class="grid gap-4 xl:grid-cols-2">
          <section class="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 class="font-display text-base font-bold uppercase text-christwood-blue">Athlete consent register</h3>
            <p class="mt-1 text-[11px] text-slate-500">Media consent is the publication gate. A withheld consent means no public photo or video should be published.</p>
            <div class="mt-3">${renderAthleteRegister(data)}</div>
          </section>
          <section class="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 class="font-display text-base font-bold uppercase text-christwood-blue">Travel consent gaps</h3>
            <p class="mt-1 text-[11px] text-slate-500">Participants on upcoming away contests without a signed travel consent.</p>
            <div class="mt-3">${renderMissingTravel(data)}</div>
          </section>
        </div>

        <div class="grid gap-4 xl:grid-cols-3">
          <section class="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-1">
            <h3 class="font-display text-base font-bold uppercase text-christwood-blue">Outreach consent</h3>
            <p class="mt-1 text-[11px] text-slate-500">Alumni and booster contact permissions.</p>
            <div class="mt-3">${renderAlumni(data)}</div>
          </section>
          <section class="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-1">
            <h3 class="font-display text-base font-bold uppercase text-christwood-blue">Retention watch</h3>
            <p class="mt-1 text-[11px] text-slate-500">Records older than one year that may need review.</p>
            <div class="mt-3">${renderRetention(data)}</div>
          </section>
          <section class="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-1">
            <h3 class="font-display text-base font-bold uppercase text-christwood-blue">Privacy checklist</h3>
            <p class="mt-1 text-[11px] text-slate-500">Open the section that owns each action.</p>
            <div class="mt-3 grid gap-2">
              ${checklistButton(isAd() ? "nurse" : "safety", "Review physicals & media consent")}
              ${checklistButton("gameday", "Review travel consent & bus list")}
              ${checklistButton("students", "Open student directory")}
              ${isAd() ? checklistButton("access", "Review access & permissions") : ""}
              ${isAd() ? checklistButton("dataquality", "Review data quality & retention") : ""}
            </div>
          </section>
        </div>

        ${data.warnings.length ? `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-[11px] text-amber-900"><div class="font-bold uppercase tracking-wider">Some data could not load</div><ul class="mt-1 list-disc pl-4">${data.warnings.map(item => `<li>${esc(item)}</li>`).join("")}</ul></div>` : ""}
      </div>`;
  }

  root.ConsentCenter = { renderPanel, downloadRegister, printRegister };
})(typeof window !== "undefined" ? window : globalThis);
