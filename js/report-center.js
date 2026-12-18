// Season-end report pack: one printable PDF-style report and a summary CSV.
// All figures come from existing portal data; nothing is written back.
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
  const money = cents => (root.DepartmentTools?.formatCurrency ? root.DepartmentTools.formatCurrency(cents) : `$${(Number(cents || 0) / 100).toFixed(2)}`);
  const formatDate = value => {
    if (!value) return "";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const reportState = { data: null, season: "ALL" };

  function seasonOptions() {
    const names = [...new Set([
      ...(appState()?.seasons || []).map(season => season.name).filter(Boolean),
      ...teams().map(team => team.season).filter(Boolean)
    ])];
    return `<option value="ALL">All seasons</option>${names.map(name => `<option value="${esc(name)}" ${reportState.season === name ? "selected" : ""}>${esc(name)}</option>`).join("")}`;
  }

  function selectedTeams() {
    return teams()
      .filter(team => canManage(team.id))
      .filter(team => reportState.season === "ALL" || team.season === reportState.season);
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

  function scoreFor(game) {
    const csw = Number(game.cswScore);
    const opp = Number(game.oppScore);
    if (!Number.isFinite(csw) || !Number.isFinite(opp)) return null;
    if (csw > opp) return "W";
    if (csw < opp) return "L";
    return "T";
  }

  async function collectReport() {
    const teamRows = selectedTeams();
    const teamIds = teamRows.map(team => String(team.id));
    const warnings = [];
    const games = (appState()?.games || []).filter(game => teamIds.includes(String(game.teamId)));
    const practices = (appState()?.practices || []).filter(practice => teamIds.includes(String(practice.teamId)));
    const finalGames = games.filter(game => game.status === "Final");
    const [practiceAttendance, gameAttendance, eligibility, injuries, awards, budgets, budgetEntries, volunteerSignups, forms] = await Promise.all([
      teamIds.length
        ? safeQuery("Practice attendance", () => db().from("csw_practice_attendance").select("team_id,status").in("team_id", teamIds).limit(5000), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Game attendance", () => db().from("csw_game_attendance").select("team_id,status").in("team_id", teamIds).limit(5000), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Eligibility", () => db().from("csw_athlete_eligibility")
          .select("student_email,student_name,grade,team_ids,physical_status,physical_expires_on,media_consent,academic_eligible")
          .overlaps("team_ids", teamIds)
          .limit(2000), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Injury reports", () => db().from("csw_injury_reports")
          .select("team_id,student_name,incident_date,incident_type,severity,status,return_to_play_date")
          .in("team_id", teamIds)
          .limit(2000), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Awards", () => db().from("csw_awards")
          .select("team_id,student_name,award,season,award_year")
          .in("team_id", teamIds)
          .limit(2000), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Budgets", () => db().from("csw_budgets")
          .select("id,team_id,season,academic_year,amount_cents")
          .in("team_id", teamIds)
          .limit(500), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Budget entries", () => db().from("csw_budget_entries")
          .select("team_id,entry_type,amount_cents,status")
          .in("team_id", teamIds)
          .limit(2000), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Volunteer hours", () => db().from("csw_volunteer_signups")
          .select("team_id,name,email,hours,status")
          .in("team_id", teamIds)
          .limit(2000), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Form submissions", () => db().from("csw_team_form_submissions")
          .select("team_id,status,created_at")
          .in("team_id", teamIds)
          .limit(2000), warnings)
        : Promise.resolve([])
    ]);

    return {
      generatedAt: new Date(),
      season: reportState.season,
      teamRows,
      teamIds,
      games,
      practices,
      finalGames,
      practiceAttendance,
      gameAttendance,
      eligibility,
      injuries,
      awards,
      budgets,
      budgetEntries,
      volunteerSignups,
      forms,
      warnings
    };
  }

  function attendanceSummary(rows) {
    const counts = { Present: 0, Tardy: 0, Excused: 0, Absent: 0 };
    rows.forEach(row => {
      if (Object.prototype.hasOwnProperty.call(counts, row.status)) counts[row.status] += 1;
    });
    const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
    return { ...counts, total, rate: total ? ((counts.Present + counts.Tardy) / total) * 100 : 0 };
  }

  function summarizeByTeam(rows, statusKey = "status") {
    const map = new Map();
    rows.forEach(row => {
      const key = String(row.team_id || "");
      if (!map.has(key)) map.set(key, { Present: 0, Tardy: 0, Excused: 0, Absent: 0, total: 0 });
      const bucket = map.get(key);
      if (Object.prototype.hasOwnProperty.call(bucket, row[statusKey])) bucket[row[statusKey]] += 1;
      bucket.total += 1;
    });
    return map;
  }

  function reportHtml(data) {
    const teamRows = data.teamRows;
    const practice = attendanceSummary(data.practiceAttendance);
    const games = attendanceSummary(data.gameAttendance);
    const eligibility = data.eligibility;
    const physicalCurrent = eligibility.filter(row => row.physical_status === "current").length;
    const physicalExpired = eligibility.filter(row => row.physical_status === "expired").length;
    const physicalPending = eligibility.filter(row => row.physical_status === "pending").length;
    const mediaWithheld = eligibility.filter(row => row.media_consent === false).length;
    const academicIneligible = eligibility.filter(row => row.academic_eligible === false).length;
    const injuriesOpen = data.injuries.filter(row => ["open", "monitoring", "return_to_play"].includes(row.status)).length;
    const budgetTotal = data.budgets.reduce((sum, row) => sum + Number(row.amount_cents || 0), 0);
    const budgetSpent = data.budgetEntries
      .filter(row => ["approved", "settled"].includes(row.status))
      .reduce((sum, row) => sum + Number(row.amount_cents || 0), 0);
    const budgetPending = data.budgetEntries
      .filter(row => row.status === "pending")
      .reduce((sum, row) => sum + Number(row.amount_cents || 0), 0);
    const volunteerHours = data.volunteerSignups.reduce((sum, row) => sum + Number(row.hours || 0), 0);
    const volunteerPeople = new Set(data.volunteerSignups.map(row => String(row.email || row.name || "").toLowerCase()).filter(Boolean)).size;
    const formsPending = data.forms.filter(row => !row.status || row.status === "new" || row.status === "in_review").length;
    const record = data.finalGames.reduce((acc, game) => {
      const result = scoreFor(game);
      if (result) acc[result] += 1;
      return acc;
    }, { W: 0, L: 0, T: 0 });

    const teamRowsHtml = teamRows.map(team => {
      const teamGames = data.games.filter(game => String(game.teamId) === String(team.id));
      const teamFinals = teamGames.filter(game => game.status === "Final");
      const wins = teamFinals.filter(game => scoreFor(game) === "W").length;
      const losses = teamFinals.filter(game => scoreFor(game) === "L").length;
      const ties = teamFinals.filter(game => scoreFor(game) === "T").length;
      const teamPractice = summarizeByTeam(data.practiceAttendance).get(String(team.id)) || { total: 0, Present: 0, Tardy: 0 };
      const rate = teamPractice.total ? (((teamPractice.Present + teamPractice.Tardy) / teamPractice.total) * 100).toFixed(0) : "—";
      return `<tr><td>${esc(team.name)}</td><td>${esc(team.season || "—")}</td><td>${(team.roster || []).length}</td><td>${teamGames.length}</td><td>${wins}-${losses}${ties ? `-${ties}` : ""}</td><td>${rate}${rate === "—" ? "" : "%"}</td></tr>`;
    }).join("");

    const awardsHtml = data.awards.length
      ? data.awards.slice(0, 80).map(row => `<tr><td>${esc(teamName(row.team_id))}</td><td>${esc(row.student_name)}</td><td>${esc(row.award)}</td><td>${esc(row.season || "—")}</td><td>${esc(row.award_year || "")}</td></tr>`).join("")
      : `<tr><td colspan="5">No awards recorded for this season.</td></tr>`;

    const injuryHtml = data.injuries.length
      ? data.injuries.slice(0, 80).map(row => `<tr><td>${esc(teamName(row.team_id))}</td><td>${esc(row.student_name)}</td><td>${esc(formatDate(row.incident_date))}</td><td>${esc(row.incident_type)}</td><td>${esc(row.severity)}</td><td>${esc(row.status)}</td></tr>`).join("")
      : `<tr><td colspan="6">No injury reports recorded for this season.</td></tr>`;

    return `<!doctype html><html><head><meta charset="utf-8"><title>Christwood Season Report Pack</title><style>
      body{font-family:ui-sans-serif,system-ui,sans-serif;padding:28px;color:#0f172a;line-height:1.45;max-width:1000px;margin:0 auto}
      h1{font-size:24px;margin:0;color:#0b2341;text-transform:uppercase;letter-spacing:.04em}
      h2{font-size:14px;margin:22px 0 7px;color:#004088;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid #cbd5e1;padding-bottom:4px}
      .meta{color:#64748b;font-size:11px;margin:4px 0 18px}
      .kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0 4px}
      .kpi{border:1px solid #cbd5e1;border-radius:8px;padding:8px;background:#f8fafc}
      .kpi b{display:block;font-size:17px;color:#0b2341}.kpi span{font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:#64748b}
      table{width:100%;border-collapse:collapse;font-size:10px;margin-top:4px}
      th,td{border:1px solid #cbd5e1;padding:5px;text-align:left;vertical-align:top}
      th{background:#f1f5f9;font-size:9px;text-transform:uppercase;letter-spacing:.04em}
      .note{font-size:10px;color:#64748b;margin-top:4px}
      .sign{margin-top:28px;display:flex;gap:40px}.sign div{flex:1;border-top:1px solid #0f172a;padding-top:4px;font-size:10px;color:#475569}
      @media print{body{padding:0}.kpis{grid-template-columns:repeat(4,1fr)}}
    </style></head><body>
      <h1>Christwood School</h1>
      <div class="meta">Athletics Department · No 23, Vengadamangalam Main Road, Ponmar, Chennai 600 048<br>
      Season-end report pack · ${esc(data.season === "ALL" ? "All seasons" : data.season)} · Generated ${esc(data.generatedAt.toLocaleString())} · Prepared by ${esc(session()?.name || "Athletics Office")}</div>

      <div class="kpis">
        <div class="kpi"><b>${teamRows.length}</b><span>Programs</span></div>
        <div class="kpi"><b>${teamRows.reduce((sum, team) => sum + (team.roster || []).length, 0)}</b><span>Roster entries</span></div>
        <div class="kpi"><b>${data.finalGames.length}</b><span>Final contests</span></div>
        <div class="kpi"><b>${record.W}-${record.L}${record.T ? `-${record.T}` : ""}</b><span>Win-loss record</span></div>
      </div>

      <h2>Program participation</h2>
      <table><thead><tr><th>Program</th><th>Season</th><th>Roster</th><th>Games</th><th>Record</th><th>Practice attendance</th></tr></thead><tbody>${teamRowsHtml || `<tr><td colspan="6">No programs match this report.</td></tr>`}</tbody></table>

      <h2>Attendance</h2>
      <table><thead><tr><th>Type</th><th>Present</th><th>Tardy</th><th>Excused</th><th>Absent</th><th>Total</th><th>Attendance rate</th></tr></thead><tbody>
        <tr><td>Practices</td><td>${practice.Present}</td><td>${practice.Tardy}</td><td>${practice.Excused}</td><td>${practice.Absent}</td><td>${practice.total}</td><td>${practice.rate.toFixed(1)}%</td></tr>
        <tr><td>Games</td><td>${games.Present}</td><td>${games.Tardy}</td><td>${games.Excused}</td><td>${games.Absent}</td><td>${games.total}</td><td>${games.rate.toFixed(1)}%</td></tr>
      </tbody></table>
      <p class="note">Attendance rate counts Present and Tardy as attended.</p>

      <h2>Eligibility and consent</h2>
      <table><thead><tr><th>Metric</th><th>Count</th></tr></thead><tbody>
        <tr><td>Eligibility records</td><td>${eligibility.length}</td></tr>
        <tr><td>Physical current</td><td>${physicalCurrent}</td></tr>
        <tr><td>Physical expired</td><td>${physicalExpired}</td></tr>
        <tr><td>Physical pending</td><td>${physicalPending}</td></tr>
        <tr><td>Media consent withheld</td><td>${mediaWithheld}</td></tr>
        <tr><td>Academic ineligible</td><td>${academicIneligible}</td></tr>
      </tbody></table>

      <h2>Safety</h2>
      <table><thead><tr><th>Program</th><th>Athlete</th><th>Date</th><th>Incident</th><th>Severity</th><th>Status</th></tr></thead><tbody>${injuryHtml}</tbody></table>
      <p class="note">Open, monitoring, and return-to-play cases: ${injuriesOpen}.</p>

      <h2>Awards</h2>
      <table><thead><tr><th>Program</th><th>Athlete</th><th>Award</th><th>Season</th><th>Year</th></tr></thead><tbody>${awardsHtml}</tbody></table>

      <h2>Budget</h2>
      <table><thead><tr><th>Budgeted</th><th>Approved / settled spend</th><th>Pending requests</th><th>Remaining</th></tr></thead><tbody>
        <tr><td>${money(budgetTotal)}</td><td>${money(budgetSpent)}</td><td>${money(budgetPending)}</td><td>${money(budgetTotal - budgetSpent - budgetPending)}</td></tr>
      </tbody></table>

      <h2>Volunteers and forms</h2>
      <table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody>
        <tr><td>Volunteer hours</td><td>${volunteerHours.toFixed(2)}</td></tr>
        <tr><td>Volunteers with recorded hours</td><td>${volunteerPeople}</td></tr>
        <tr><td>Form submissions</td><td>${data.forms.length}</td></tr>
        <tr><td>Form submissions waiting for review</td><td>${formsPending}</td></tr>
      </tbody></table>

      <div class="sign"><div>Athletic Director</div><div>Date</div></div>
      <p class="note">This report was generated from the Christwood Athletics Portal. Empty sections mean no records were posted for the selected season.</p>
    </body></html>`;
  }

  function printReport() {
    const data = reportState.data;
    if (!data) return toast("Load the report before printing.", "error");
    const win = window.open("", "_blank");
    if (!win) return toast("Allow pop-ups to print the report.", "error");
    win.document.write(reportHtml(data));
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 300);
  }

  function csvRows(data) {
    const rows = [["Section", "Team", "Item", "Value 1", "Value 2", "Value 3"]];
    data.teamRows.forEach(team => {
      rows.push(["Participation", team.name, "Roster", (team.roster || []).length, team.season || "", ""]);
    });
    const practice = attendanceSummary(data.practiceAttendance);
    rows.push(["Attendance", "All", "Practices", practice.Present, practice.Tardy, `${practice.Excused} excused / ${practice.Absent} absent`]);
    const games = attendanceSummary(data.gameAttendance);
    rows.push(["Attendance", "All", "Games", games.Present, games.Tardy, `${games.Excused} excused / ${games.Absent} absent`]);
    data.finalGames.forEach(game => {
      rows.push(["Result", teamName(game.teamId), `${formatDate(game.date)} ${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || ""}`, game.cswScore ?? "", game.oppScore ?? "", scoreFor(game) || ""]);
    });
    data.awards.forEach(row => rows.push(["Award", teamName(row.team_id), row.student_name, row.award, row.season || "", row.award_year || ""]));
    data.injuries.forEach(row => rows.push(["Safety", teamName(row.team_id), row.student_name, row.incident_type, row.severity, row.status]));
    rows.push(["Budget", "All", "Budgeted", (data.budgets.reduce((sum, row) => sum + Number(row.amount_cents || 0), 0) / 100).toFixed(2), "", ""]);
    rows.push(["Volunteers", "All", "Hours", data.volunteerSignups.reduce((sum, row) => sum + Number(row.hours || 0), 0).toFixed(2), "", ""]);
    return rows;
  }

  function downloadCsv() {
    const data = reportState.data;
    if (!data) return toast("Load the report before exporting.", "error");
    const rows = csvRows(data);
    const csv = rows.map(row => row.map(cell => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `christwood-season-report-${todayIso()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderPreview(data) {
    const teamRows = data.teamRows;
    const practice = attendanceSummary(data.practiceAttendance);
    const games = attendanceSummary(data.gameAttendance);
    const withheld = data.eligibility.filter(row => row.media_consent === false).length;
    const openInjuries = data.injuries.filter(row => ["open", "monitoring", "return_to_play"].includes(row.status)).length;
    const volunteerHours = data.volunteerSignups.reduce((sum, row) => sum + Number(row.hours || 0), 0);
    const pendingForms = data.forms.filter(row => !row.status || row.status === "new" || row.status === "in_review").length;
    return `<div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div class="text-[10px] font-bold uppercase text-slate-500">Programs</div><div class="text-2xl font-extrabold text-christwood-blue">${teamRows.length}</div><div class="text-[11px] text-slate-500">${teamRows.reduce((sum, team) => sum + (team.roster || []).length, 0)} roster entries</div></div>
      <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div class="text-[10px] font-bold uppercase text-slate-500">Attendance</div><div class="text-2xl font-extrabold text-christwood-blue">${practice.rate.toFixed(0)}%</div><div class="text-[11px] text-slate-500">${practice.total} practice marks · ${games.total} game marks</div></div>
      <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div class="text-[10px] font-bold uppercase text-slate-500">Safety</div><div class="text-2xl font-extrabold text-christwood-blue">${openInjuries}</div><div class="text-[11px] text-slate-500">open or monitoring cases</div></div>
      <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div class="text-[10px] font-bold uppercase text-slate-500">Volunteers</div><div class="text-2xl font-extrabold text-christwood-blue">${volunteerHours.toFixed(1)}</div><div class="text-[11px] text-slate-500">hours recorded</div></div>
    </div>
    <div class="mt-4 grid gap-3 lg:grid-cols-2">
      <div class="rounded-2xl border border-slate-200 p-4 text-xs text-slate-600">
        <div class="font-bold uppercase tracking-wider text-slate-500">Included in the pack</div>
        <ul class="mt-2 list-disc space-y-1 pl-4">
          <li>Program participation and records</li>
          <li>Practice and game attendance</li>
          <li>Eligibility, physicals, and media consent</li>
          <li>Injury and return-to-play summary</li>
          <li>Awards, budget, volunteer hours, and forms</li>
        </ul>
      </div>
      <div class="rounded-2xl border border-slate-200 p-4 text-xs text-slate-600">
        <div class="font-bold uppercase tracking-wider text-slate-500">Before you publish</div>
        <ul class="mt-2 list-disc space-y-1 pl-4">
          <li>Media consent withheld: <strong>${withheld}</strong></li>
          <li>Forms waiting for review: <strong>${pendingForms}</strong></li>
          <li>Warnings: <strong>${data.warnings.length}</strong></li>
        </ul>
        ${data.warnings.length ? `<div class="mt-2 rounded-lg bg-amber-50 p-2 text-[10px] text-amber-900">${data.warnings.map(item => esc(item)).join("<br>")}</div>` : ""}
      </div>
    </div>`;
  }

  async function renderPanel() {
    const target = $("admin-panel-reports");
    if (!target) return;
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500 shadow-sm">Building the season-end report pack…</div>`;
    reportState.data = await collectReport();
    target.innerHTML = `
      <div class="space-y-5">
        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Season-End Report Pack</h2>
              <p class="mt-1 max-w-2xl text-xs text-slate-500">A single printable report for leadership, plus a CSV summary. It reads the programs, schedules, attendance, eligibility, safety, awards, budget, volunteer, and form records already in the portal.</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" onclick="ReportCenter.printReport()" class="rounded-xl bg-christwood-blue px-4 py-2.5 text-xs font-bold text-white hover:bg-christwood-royal">Print / Save PDF</button>
              <button type="button" onclick="ReportCenter.downloadCsv()" class="rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-200">Download CSV</button>
            </div>
          </div>
          <div class="mt-4 flex flex-wrap items-end gap-3">
            <label class="text-[11px] font-bold uppercase tracking-wider text-slate-500">Season
              <select id="report-season" onchange="ReportCenter.setSeason(this.value)" class="mt-1 block min-w-[12rem] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-normal normal-case tracking-normal text-slate-800">
                ${seasonOptions()}
              </select>
            </label>
            <button type="button" onclick="ReportCenter.renderPanel()" class="rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200">Refresh data</button>
            <span class="text-[11px] text-slate-500">Generated ${esc(reportState.data.generatedAt.toLocaleString())} · ${esc(session()?.name || "Athletics Office")}</span>
          </div>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          ${renderPreview(reportState.data)}
        </div>
        ${reportState.data.warnings.length ? `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-[11px] text-amber-900"><div class="font-bold uppercase tracking-wider">Some sections could not load</div><ul class="mt-1 list-disc pl-4">${reportState.data.warnings.map(item => `<li>${esc(item)}</li>`).join("")}</ul><p class="mt-1">The report still includes every section that loaded successfully.</p></div>` : ""}
      </div>`;
  }

  function setSeason(value) {
    reportState.season = value || "ALL";
    renderPanel();
  }

  root.ReportCenter = { renderPanel, printReport, downloadCsv, setSeason };
})(typeof window !== "undefined" ? window : globalThis);
