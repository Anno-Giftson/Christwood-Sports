// Advanced admin/coach panels. Loaded after advanced-core.js.
(function () {
  "use strict";
  const AF = window.AdvancedFeatures;
  if (!AF) return;
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const isAd = () => currentSession?.role === "AD";
  const isStaff = () => ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(currentSession?.role);
  const canManage = teamId => isAd() || (typeof canStaffManageTeam === "function" && canStaffManageTeam(currentSession, teamId));
  const teams = () => (state.teams || []);
  const teamName = teamId => teams().find(team => team.id === teamId)?.name || teamId || "Program";
  const formatDate = value => {
    if (!value) return "";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  const selectedTeam = () => $("af-team-selector")?.value || teams()[0]?.id || "";
  const afState = AF.state;
  const staffTeams = () => teams().filter(team => canManage(team.id));
  const rosterFor = teamId => teams().find(team => team.id === teamId)?.roster || [];
  const formatDateTime = value => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };
  const publicStorageUrl = (bucket, path) => {
    const base = state?.supabaseConfig?.url || (typeof SUPABASE_DEFAULT !== "undefined" ? SUPABASE_DEFAULT.url : "");
    return `${base}/storage/v1/object/public/${bucket}/${String(path || "").split("/").map(encodeURIComponent).join("/")}`;
  };
  let awardTypesCache = [];
  let volunteerProofData = new Map();
  let volunteerProofKeys = [];
  const photoTeamById = new Map();

  function downloadCsv(filename, rows) {
    const formatCell = typeof TeamOperationsTools !== "undefined" && typeof TeamOperationsTools.formatCsvCell === "function"
      ? TeamOperationsTools.formatCsvCell
      : cell => `"${String(cell ?? "").replace(/"/g, '""')}"`;
    const csv = rows.map(row => row.map(formatCell).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const progressCategories = {
    general: "General",
    performance: "Performance",
    behavior: "Behavior",
    attendance: "Attendance",
    wellbeing: "Wellbeing",
    academic: "Academic"
  };
  const progressStatuses = {
    excellent: "Excellent",
    on_track: "On track",
    needs_support: "Needs support",
    injured: "Injured",
    watch: "Watch"
  };
  const progressStatusClasses = {
    excellent: "bg-emerald-100 text-emerald-800",
    on_track: "bg-sky-100 text-sky-800",
    needs_support: "bg-amber-100 text-amber-800",
    injured: "bg-rose-100 text-rose-800",
    watch: "bg-violet-100 text-violet-800"
  };

  const adminTabs = [
    { id: "today", label: "Today", adOnly: false, roles: ["AD", "COACH"] },
    { id: "reports", label: "Season Reports", adOnly: true, roles: ["AD"] },
    { id: "privacy", label: "Consent & Privacy", adOnly: false, roles: ["AD", "COACH"] },
    { id: "notifications", label: "Notification Center", adOnly: true },
    { id: "dataquality", label: "Data Quality", adOnly: true },
    { id: "rollover", label: "Season Rollover", adOnly: true },
    { id: "forms", label: "Forms", adOnly: false },
    { id: "sportpages", label: "Sports Pages & Team Ops", adOnly: false, roles: ["AD", "COACH"] },
    { id: "attendance", label: "Attendance", adOnly: false },
    { id: "gameday", label: "Game Day", adOnly: false },
    { id: "tryouts", label: "Tryouts", adOnly: false },
    { id: "bigevents", label: "Events", adOnly: false },
    { id: "progress", label: "Student Progress", adOnly: false },
    { id: "volunteers", label: "Volunteers", adOnly: false },
    { id: "availability", label: "Availability", adOnly: false },
    { id: "facilities", label: "Facilities", adOnly: false },
    { id: "parents", label: "Parents", adOnly: true },
    { id: "photos", label: "Photos", adOnly: false },
    { id: "awards", label: "Awards & Honors", adOnly: true },
    { id: "honors", label: "Honors", adOnly: true },
    { id: "schoolsettings", label: "School Settings", adOnly: true, roles: ["AD"] },
    { id: "access", label: "Access & Permissions", adOnly: true },
    { id: "sis", label: "SIS Sync", adOnly: true, roles: ["AD"] },
    { id: "staffdirectory", label: "Staff Directory", adOnly: false, roles: ["AD", "COACH"] },
    { id: "administration", label: "Administration", adOnly: true, roles: ["AD"] },
    { id: "safety", label: "Safety & Eligibility", adOnly: false, roles: ["AD", "COACH"] },
    { id: "nurse", label: "Physicals", adOnly: false, roles: ["AD", "NURSE"] },
    { id: "matchprep", label: "Match Prep", adOnly: false, roles: ["AD", "COACH"] },
    { id: "gamedaylive", label: "Game Day Live", adOnly: false, roles: ["AD", "COACH"] },
    { id: "analytics", label: "Engagement", adOnly: true, roles: ["AD"] },
    { id: "opsdesk", label: "Operations Desk", adOnly: true, roles: ["AD"] },
    { id: "supervisor", label: "Supervision", adOnly: false, roles: ["AD", "COACH", "NURSE", "SUPERVISOR", "PARENT", "STUDENT"] },
    { id: "compliance", label: "Compliance Center", adOnly: false, roles: ["AD", "COACH", "NURSE"] },
    { id: "safetyops", label: "Safety & Weather", adOnly: false, roles: ["AD", "COACH", "NURSE", "SUPERVISOR"] },
    { id: "gatepass", label: "Gate Passes", adOnly: false, roles: ["AD", "COACH", "SUPERVISOR"] },
    { id: "officials", label: "Officials", adOnly: false, roles: ["AD", "COACH"] },
    { id: "budget", label: "Budget & Purchasing", adOnly: true, roles: ["AD"] },
    { id: "certifications", label: "Coach Certifications", adOnly: false, roles: ["AD", "COACH"] },
    { id: "recruiting", label: "Recruiting", adOnly: false, roles: ["AD", "COACH"] },
    { id: "film", label: "Film Room", adOnly: false, roles: ["AD", "COACH"] },
    { id: "alumni", label: "Alumni & Boosters", adOnly: true, roles: ["AD"] },
    { id: "publictools", label: "Public Scoreboard", adOnly: true, roles: ["AD"] }
  ];
  AF.adminTabIds = () => adminTabs.map(tab => tab.id);

  function panel(title, subtitle, body) {
    return `<div class="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(title)}</h2>
          <p class="text-xs text-slate-500 mt-1">${esc(subtitle)}</p>
        </div>
      </div>
      ${body}
    </div>`;
  }

  function teamOptions(includeAll = false, selectedId = "", teamIds = null) {
    const allowed = Array.isArray(teamIds) ? new Set(teamIds.map(String)) : null;
    const options = teams()
      .filter(team => !allowed || allowed.has(String(team.id)))
      .map(team => `<option value="${esc(team.id)}" ${team.id === selectedId ? "selected" : ""}>${esc(team.name)}</option>`)
      .join("");
    return `${includeAll ? `<option value="">All sports</option>` : ""}${options}`;
  }

  function staffTeamOptions(selectedId = "") {
    return staffTeams().map(team => `<option value="${esc(team.id)}" ${team.id === selectedId ? "selected" : ""}>${esc(team.name)}</option>`).join("");
  }

  const supervisorAllowsTab = tab => {
    const features = window.SupervisorOps?.featuresForTab?.(tab) || [];
    return currentSession?.supervisorActive === true &&
      features.some(feature => currentSession.supervisorFeatures?.includes(feature));
  };

  AF.injectAdminTabs = function () {
    const adminView = $("admin-view");
    const panelHost = $("admin-panels") || adminView;
    if (!adminView || !panelHost) return;
    adminTabs.forEach(tab => {
      if (!$(`admin-panel-${tab.id}`)) {
        const section = document.createElement("div");
        section.id = `admin-panel-${tab.id}`;
        section.className = "hidden space-y-6";
        panelHost.appendChild(section);
      }
    });
    if (typeof window.renderAdminNav === "function") window.renderAdminNav();
  };

  AF.onAdminTab = function (tab) {
    if (!adminTabs.some(item => item.id === tab)) return;
    const config = adminTabs.find(item => item.id === tab);
    if (currentSession?.role === "NURSE" && tab !== "nurse") {
      toast("This section is not available for your role.", "error");
      return;
    }
    if (tab === "nurse" && !(currentSession?.role === "NURSE" || (currentSession?.role === "AD" && currentSession?.nurseAccess === true))) {
      toast("Physicals access has not been granted to this account.", "error");
      return;
    }
    const supervisorAllowed = supervisorAllowsTab(tab);
    const recruiterAllowed = currentSession?.recruiterAccess === true && tab === "recruiting";
    if (!supervisorAllowed && !recruiterAllowed && config?.adOnly && !isAd()) {
      toast("Only an Athletic Director can access this section.", "error");
      return;
    }
    if (!supervisorAllowed && !recruiterAllowed && Array.isArray(config?.roles) && !config.roles.includes(currentSession?.role)) {
      toast("This section is not available for your role.", "error");
      return;
    }
    const panelElement = $(`admin-panel-${tab}`);
    if (panelElement) panelElement.classList.remove("hidden");
    const renderers = {
      today: () => window.TodayCenter?.renderPanel?.(),
      reports: () => window.ReportCenter?.renderPanel?.(),
      privacy: () => window.ConsentCenter?.renderPanel?.(),
      notifications: () => window.AdminProductivity?.renderNotificationCenter(),
      dataquality: () => window.AdminProductivity?.renderDataQualityPanel(),
      rollover: () => window.AdminProductivity?.renderRolloverPanel(),
      forms: renderFormsPanel,
      sportpages: renderSportPagesPanel,
      attendance: renderAttendancePanel,
      gameday: renderGameDayPanel,
      tryouts: renderTryoutsPanel,
      bigevents: () => window.EventPlanner?.renderAdminPanel(),
      progress: renderProgressPanel,
      volunteers: renderVolunteersPanel,
      availability: renderAvailabilityPanel,
      facilities: renderFacilitiesPanel,
      parents: renderParentsPanel,
      photos: renderPhotosPanel,
      awards: renderAwardsPanel,
      honors: renderHonorsPanel,
      schoolsettings: () => renderSettingsPanel("school"),
      access: renderAccessPanel,
      staffdirectory: () => window.StaffDirectory?.renderStaffDirectoryPanel?.({}),
      administration: () => window.StaffDirectory?.renderAdministrationPanel?.({}),
      safety: () => window.HealthGameday?.renderSafetyPanel?.(),
      nurse: () => window.HealthGameday?.renderNursePanel?.(),
      matchprep: () => window.HealthGameday?.renderMatchPrepPanel?.(),
      gamedaylive: () => window.HealthGameday?.renderGameDayLivePanel?.(),
      analytics: () => window.HealthGameday?.renderEngagementPanel?.(),
      opsdesk: () => window.AthleticsOps?.renderPanel?.(),
      supervisor: () => window.SupervisorOps?.renderAdminSupervisorPanel?.(),
      compliance: () => window.SupervisorOps?.renderCompliancePanel?.(),
      safetyops: () => window.SupervisorOps?.renderSafetyOpsPanel?.(),
      gatepass: () => window.SupervisorOps?.renderGatePassPanel?.(),
      officials: () => window.DepartmentOps?.renderOfficials?.(),
      budget: () => window.DepartmentOps?.renderBudget?.(),
      certifications: () => window.DepartmentOps?.renderCertifications?.(),
      recruiting: () => window.DepartmentOps?.renderRecruiting?.(),
      film: () => window.DepartmentOps?.renderFilm?.(),
      alumni: () => window.DepartmentOps?.renderAlumni?.(),
      publictools: () => window.DepartmentOps?.renderPublicTools?.(),
      sis: () => renderSisSyncPanel()
    };
    renderers[tab]?.();
  };

  async function renderSisSyncPanel() {
    const target = $("admin-panel-sis");
    if (!target || !supabaseClient) return;
    const { data, error } = await supabaseClient.from("csw_sis_sync_settings").select("*").eq("id", true).maybeSingle();
    if (error) {
      target.innerHTML = panel("SIS / Google Classroom Sync", "Import rosters and academic eligibility flags.", `<p class="text-sm text-rose-700">Could not load SIS settings: ${esc(error.message)}</p>`);
      return;
    }
    const settings = data || { provider: "csv", csv_url: "", google_classroom_course_id: "" };
    target.innerHTML = panel("SIS / Google Classroom Sync", "Import student rosters and academic eligibility flags from a SIS export, Google Classroom CSV, or published Google Sheet.", `
      <form onsubmit="AdvancedFeatures.saveSisSettings(event)" class="grid sm:grid-cols-2 gap-3">
        <label class="text-[10px] font-bold uppercase text-slate-600">Provider
          <select name="provider" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
            <option value="csv" ${settings.provider === "csv" ? "selected" : ""}>SIS / CSV export</option>
            <option value="google_classroom" ${settings.provider === "google_classroom" ? "selected" : ""}>Google Classroom export</option>
          </select>
        </label>
        <label class="text-[10px] font-bold uppercase text-slate-600">Classroom course ID (optional)
          <input name="google_classroom_course_id" maxlength="200" value="${esc(settings.google_classroom_course_id || "")}" placeholder="Classroom course ID" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        </label>
        <label class="sm:col-span-2 text-[10px] font-bold uppercase text-slate-600">CSV URL (published SIS or Google Sheets CSV)
          <input name="csv_url" type="url" maxlength="2000" value="${esc(settings.csv_url || "")}" placeholder="https://.../export.csv" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        </label>
        <label class="sm:col-span-2 text-[10px] font-bold uppercase text-slate-600">Or upload a CSV now
          <input id="sis-sync-file" type="file" accept=".csv,text/csv" class="mt-1 block w-full text-xs" />
        </label>
        <div class="sm:col-span-2 flex flex-wrap items-center gap-2">
          <button type="submit" class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Save settings</button>
          <button type="button" onclick="AdvancedFeatures.runSisSync()" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Sync now</button>
          <span class="text-[11px] text-slate-500">${settings.last_sync_at ? `Last sync ${esc(formatDateTime(settings.last_sync_at))}: ${esc(settings.last_sync_status || "")} ${esc(settings.last_sync_message || "")}` : "No sync has run yet."}</span>
        </div>
      </form>
      <div class="mt-5 rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs text-slate-700">
        <p><strong>Expected columns:</strong> Email, Name (or First Name / Last Name), Grade, Academic Eligible (yes/no), Teams (optional, semicolon separated).</p>
        <p class="mt-1">The sync updates academic eligibility flags and creates missing student accounts when you are signed in as an AD. Physical and medical fields are never imported from SIS.</p>
      </div>
      <div id="sis-sync-result" class="mt-4"></div>
    `);
  }

  AF.saveSisSettings = async function (event) {
    event.preventDefault();
    const form = event.target;
    const { error } = await supabaseClient.from("csw_sis_sync_settings").upsert({
      id: true,
      provider: form.elements.provider.value,
      csv_url: form.elements.csv_url.value.trim().slice(0, 2000),
      google_classroom_course_id: form.elements.google_classroom_course_id.value.trim().slice(0, 200),
      updated_by: currentSession?.id || null,
      updated_at: new Date().toISOString()
    }, { onConflict: "id" });
    if (error) return toast("Could not save SIS settings: " + error.message, "error");
    toast("SIS settings saved.", "success");
    renderSisSyncPanel();
  };

  AF.runSisSync = async function () {
    if (!window.OperationsTools?.mapSisRows) return toast("SIS import tools are not loaded.", "error");
    const file = $("sis-sync-file")?.files?.[0];
    let text = "";
    if (file) {
      text = await file.text();
    } else {
      const { data: settings } = await supabaseClient.from("csw_sis_sync_settings").select("csv_url").eq("id", true).maybeSingle();
      const url = settings?.csv_url || "";
      if (!url) return toast("Add a CSV URL or choose a file first.", "error");
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        text = await response.text();
      } catch (error) {
        return toast("Could not download the SIS CSV. Check the URL or upload the file instead. " + (error.message || ""), "error");
      }
    }
    const rows = window.OperationsTools.mapSisRows(text);
    if (!rows.length) return toast("No valid student rows were found in that CSV.", "error");
    const resultBox = $("sis-sync-result");
    if (resultBox) resultBox.innerHTML = `<p class="text-xs text-slate-500">Syncing ${rows.length} row(s)...</p>`;
    let created = 0;
    let failed = 0;
    if (!Array.isArray(state.studentDirectory)) state.studentDirectory = [];
    const existing = new Set(state.studentDirectory.map(student => String(student.email || "").toLowerCase()));
    for (const row of rows) {
      if (existing.has(row.student_email)) continue;
      try {
        const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
          body: { role: "STUDENT", email: row.student_email, fullName: row.student_name || row.student_email, grade: row.grade || "9" }
        });
        if (error || !data?.accountId) {
          failed += 1;
          continue;
        }
        state.studentDirectory.push({ id: data.accountId, name: row.student_name || row.student_email, email: row.student_email, grade: row.grade || "9" });
        existing.add(row.student_email);
        created += 1;
      } catch {
        failed += 1;
      }
    }
    const { data: syncedCount, error } = await supabaseClient.rpc("upsert_csw_sis_eligibility", { p_rows: rows });
    if (error) {
      if (resultBox) resultBox.innerHTML = `<p class="text-sm text-rose-700">Could not sync eligibility: ${esc(error.message)}</p>`;
      return;
    }
    await supabaseClient.from("csw_sis_sync_settings").update({
      last_sync_at: new Date().toISOString(),
      last_sync_status: failed ? "partial" : "success",
      last_sync_message: `${Number(syncedCount || 0)} eligibility row(s), ${created} new account(s)${failed ? `, ${failed} failed` : ""}.`,
      updated_at: new Date().toISOString()
    }).eq("id", true);
    if (resultBox) resultBox.innerHTML = `<p class="text-sm text-emerald-700">Synced ${Number(syncedCount || 0)} eligibility row(s), created ${created} account(s)${failed ? `, ${failed} failed` : ""}.</p>`;
    toast("SIS sync complete.", "success");
    if (window.OperationsTools?.loadEligibility) void window.OperationsTools.loadEligibility(supabaseClient, true);
  };

  AF.renderAdminExtras = function () {
    AF.injectAdminTabs();
    const adminView = $("admin-view");
    if (!adminView || adminView.classList.contains("hidden")) return;
    adminTabs.forEach(tab => {
      const panelElement = $(`admin-panel-${tab.id}`);
      if (!panelElement) return;
      if (currentSession?.role === "NURSE" && tab.id !== "nurse") panelElement.classList.add("hidden");
      if (tab.id === "nurse" && !(currentSession?.role === "NURSE" || (currentSession?.role === "AD" && currentSession?.nurseAccess === true))) panelElement.classList.add("hidden");
      if (tab.adOnly && !isAd()) panelElement.classList.add("hidden");
      if (Array.isArray(tab.roles) && !tab.roles.includes(currentSession?.role) && !supervisorAllowsTab(tab.id)) panelElement.classList.add("hidden");
      if (!panelElement.classList.contains("hidden")) {
        const renderers = {
          today: () => window.TodayCenter?.renderPanel?.(),
          reports: () => window.ReportCenter?.renderPanel?.(),
          privacy: () => window.ConsentCenter?.renderPanel?.(),
          forms: renderFormsPanel,
          attendance: renderAttendancePanel,
          gameday: renderGameDayPanel,
          tryouts: renderTryoutsPanel,
          bigevents: () => window.EventPlanner?.renderAdminPanel(),
          progress: renderProgressPanel,
          volunteers: renderVolunteersPanel,
          availability: renderAvailabilityPanel,
          facilities: renderFacilitiesPanel,
          parents: renderParentsPanel,
          photos: renderPhotosPanel,
          awards: renderAwardsPanel,
          honors: renderHonorsPanel,
          schoolsettings: () => renderSettingsPanel("school"),
          access: renderAccessPanel,
          staffdirectory: () => window.StaffDirectory?.renderStaffDirectoryPanel?.({}),
          administration: () => window.StaffDirectory?.renderAdministrationPanel?.({}),
          safety: () => window.HealthGameday?.renderSafetyPanel?.(),
          nurse: () => window.HealthGameday?.renderNursePanel?.(),
          matchprep: () => window.HealthGameday?.renderMatchPrepPanel?.(),
          gamedaylive: () => window.HealthGameday?.renderGameDayLivePanel?.(),
          analytics: () => window.HealthGameday?.renderEngagementPanel?.(),
      opsdesk: () => window.AthleticsOps?.renderPanel?.(),
          supervisor: () => window.SupervisorOps?.renderAdminSupervisorPanel?.(),
          compliance: () => window.SupervisorOps?.renderCompliancePanel?.(),
          safetyops: () => window.SupervisorOps?.renderSafetyOpsPanel?.(),
          gatepass: () => window.SupervisorOps?.renderGatePassPanel?.(),
          sis: () => renderSisSyncPanel()
        };
        renderers[tab.id]?.();
      }
    });
    if (typeof window.renderAdminNav === "function") window.renderAdminNav();
  };

  // ---------- Forms review, duplication, templates ----------
  function allowedForms() {
    return (state.teamForms || []).filter(form => canManage(form.teamId));
  }

  function renderSportPagesPanel() {
    const target = $("admin-panel-sportpages");
    if (!target) return;
    const supervisorOnly = currentSession?.supervisorActive === true && !["AD", "COACH"].includes(currentSession?.role);
    if (supervisorOnly) {
      const assigned = Array.isArray(currentSession.assignedTeamIds) ? currentSession.assignedTeamIds.filter(Boolean).map(String) : [];
      const available = (assigned.length ? teams().filter(team => assigned.includes(String(team.id))) : teams())
        .slice()
        .sort((left, right) => left.name.localeCompare(right.name));
      if (!available.length) {
        target.innerHTML = panel("Sports Pages & Team Ops", "Player stats, practice plans, equipment, team page settings, and announcements for your assigned programs.", `<div class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">No programs are assigned to your account yet.</div>`);
        return;
      }
      const selected = available.some(team => team.id === afState.sportPageTeamId) ? afState.sportPageTeamId : available[0].id;
      afState.sportPageTeamId = selected;
      target.innerHTML = panel("Sports Pages & Team Ops", "Player stats, practice plans, equipment, team page settings, and announcements for your assigned programs.", `<div id="sport-page-team-ops"></div>`);
      void renderTeamOpsPanel({
        targetId: "sport-page-team-ops",
        teamId: selected,
        hideTeamSelector: available.length === 1,
        title: "Player Stats & Team Operations",
        teamIds: available.map(team => team.id)
      });
      return;
    }
    const teams = staffTeams().slice().sort((left, right) => left.name.localeCompare(right.name));
    if (!teams.length) {
      target.innerHTML = panel("Sports Pages & Team Ops", "Pick a sport and edit its public page and team operations.", `<div class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">No programs are assigned to your account yet.</div>`);
      return;
    }
    const selected = teams.some(team => team.id === afState.sportPageTeamId) ? afState.sportPageTeamId : teams[0].id;
    afState.sportPageTeamId = selected;
    target.innerHTML = panel("Sports Pages & Team Ops", "Pick a sport to edit its public page, player stats, practice plans, equipment, team page, and announcements.", `
      <div class="space-y-6">
      <div class="rounded-2xl border border-sky-200 bg-sky-50 p-4">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <label class="block flex-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">Sport
            <select id="sport-page-team-selector" onchange="AdvancedFeatures.selectSportPageTeam(this.value)" class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-bold text-christwood-blue">
              ${teams.map(team => `<option value="${esc(team.id)}" ${team.id === selected ? "selected" : ""}>${esc(team.name)}</option>`).join("")}
            </select>
          </label>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="AdvancedFeatures.toggleSportPageLiveEdit()" class="rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-sky-700">Live edit</button>
            <button type="button" onclick="openTeamPagePreview(document.getElementById('sport-page-team-selector').value)" class="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">Preview public page</button>
          </div>
        </div>
      </div>

      <form onsubmit="saveSportPageBasics(event)" class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Page basics</h3>
        <p class="mt-1 text-xs text-slate-500">These values appear in the public program header and overview.</p>
        <div class="mt-4 grid gap-4 sm:grid-cols-3">
          <label class="block text-[11px] font-bold uppercase tracking-wide text-slate-600">Head coach
            <select id="sport-page-coach" class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"></select>
          </label>
          <label class="block text-[11px] font-bold uppercase tracking-wide text-slate-600">Season record
            <input id="sport-page-record" required maxlength="40" placeholder="0-0-0" class="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </label>
          <label class="block text-[11px] font-bold uppercase tracking-wide text-slate-600">Contact email
            <input id="sport-page-email" type="email" required maxlength="320" class="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </label>
          <label class="sm:col-span-3 block text-[11px] font-bold uppercase tracking-wide text-slate-600">Public overview / welcome message
            <textarea id="sport-page-bio" rows="3" maxlength="4000" class="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"></textarea>
          </label>
        </div>
        <div class="mt-4 flex justify-end">
          <button type="submit" class="rounded-xl bg-christwood-blue px-5 py-2.5 text-sm font-bold text-white hover:bg-christwood-royal">Save page basics</button>
        </div>
      </form>

      <form onsubmit="saveSportPagePublic(event)" class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Public page content</h3>
        <p class="mt-1 text-xs text-slate-500">Only enter information intended for public release. Do not include private selections, family details, medical information, or eligibility decisions.</p>
        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <label class="block text-[11px] font-bold uppercase tracking-wide text-slate-600">Classification
            <select id="sport-page-classification" class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm">
              <option value="">Not specified</option>
              <option value="Boys">Boys</option>
              <option value="Girls">Girls</option>
              <option value="Co-ed">Co-ed</option>
              <option value="Unified">Unified</option>
              <option value="Open">Open</option>
              <option value="Other">Other / confirm</option>
            </select>
          </label>
          <label class="block text-[11px] font-bold uppercase tracking-wide text-slate-600">Team level
            <input id="sport-page-level" maxlength="80" placeholder="e.g., Senior School, Middle School" class="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </label>
          <label class="sm:col-span-2 block text-[11px] font-bold uppercase tracking-wide text-slate-600">Public practice locations
            <textarea id="sport-page-practice-locations" rows="2" maxlength="2000" class="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"></textarea>
          </label>
          <label class="sm:col-span-2 block text-[11px] font-bold uppercase tracking-wide text-slate-600">Public tryout dates, locations, and instructions
            <textarea id="sport-page-tryout-details" rows="3" maxlength="4000" class="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"></textarea>
          </label>
          <label class="sm:col-span-2 block text-[11px] font-bold uppercase tracking-wide text-slate-600">Public resource links (one per line: label | web address)
            <textarea id="sport-page-resources" rows="3" maxlength="4000" placeholder="Team handbook | https://school-approved.example/handbook" class="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"></textarea>
          </label>
        </div>
        <div class="mt-4 flex justify-end">
          <button type="submit" class="rounded-xl bg-christwood-blue px-5 py-2.5 text-sm font-bold text-white hover:bg-christwood-royal">Save public content</button>
        </div>
      </form>

      <div id="sport-page-team-ops" class="mt-6"></div>
      </div>
    `);
    if (typeof loadSportPageEditor === "function") loadSportPageEditor();
    void renderTeamOpsPanel({
      targetId: "sport-page-team-ops",
      teamId: selected,
      hideTeamSelector: true,
      title: "Player Stats & Team Operations",
      teamIds: teams.map(team => team.id)
    });
  }

  AF.selectSportPageTeam = function (teamId) {
    afState.sportPageTeamId = teamId;
    if (typeof selectSportPageTeam === "function") selectSportPageTeam(teamId);
    void renderTeamOpsPanel({
      targetId: "sport-page-team-ops",
      teamId,
      hideTeamSelector: true,
      title: "Player Stats & Team Operations",
      teamIds: staffTeams().map(team => team.id)
    });
  };

  function sportPageLiveTeam() {
    const teamId = $("sport-page-team-selector")?.value || afState.sportPageTeamId;
    return teams().find(team => team.id === teamId) || null;
  }

  function sportPageLiveElement(id) {
    return $("admin-panel-sportpages")?.querySelector(`#${id}`) || null;
  }

  function sportPageLiveValue(id) {
    return sportPageLiveElement(id)?.value ?? "";
  }

  function sportPageLiveCoach() {
    const select = sportPageLiveElement("sport-page-coach");
    return select?.selectedOptions?.[0]?.textContent?.trim() || "";
  }

  function sportPageLiveLevel() {
    return sportPageLiveValue("sport-page-level").trim();
  }

  function sportPageLiveSeason() {
    const team = sportPageLiveTeam();
    const season = typeof window.PortalTools?.formatSeason === "function" ? window.PortalTools.formatSeason(team?.season) : "";
    return `${season}${sportPageLiveLevel() ? ` • ${sportPageLiveLevel()}` : ""} Program`;
  }

  function sportPageLiveProgramDetails() {
    return {
      practiceLocations: sportPageLiveValue("sport-page-practice-locations"),
      tryoutDetails: sportPageLiveValue("sport-page-tryout-details"),
      resources: sportPageLiveValue("sport-page-resources")
    };
  }

  function sportPageLiveFields() {
    return [
      { key: "record", selector: "#admin-panel-sportpages #sport-page-record", label: "Season record", value: sportPageLiveValue("sport-page-record") },
      { key: "bio", selector: "#admin-panel-sportpages #sport-page-bio", label: "Public overview", value: sportPageLiveValue("sport-page-bio") },
      { key: "coach", selector: "#admin-panel-sportpages #sport-page-coach", label: "Head coach", value: sportPageLiveCoach() },
      { key: "email", selector: "#admin-panel-sportpages #sport-page-email", label: "Contact email", value: sportPageLiveValue("sport-page-email") },
      { key: "classification", selector: "#admin-panel-sportpages #sport-page-classification", label: "Classification", value: sportPageLiveValue("sport-page-classification") },
      { key: "level", selector: "#admin-panel-sportpages #sport-page-level", label: "Team level", value: sportPageLiveLevel() },
      { key: "seasonLabel", selector: "#admin-panel-sportpages #sport-page-level", label: "Team level", value: sportPageLiveSeason() },
      { key: "practiceLocations", selector: "#admin-panel-sportpages #sport-page-practice-locations", label: "Practice locations", value: sportPageLiveValue("sport-page-practice-locations") },
      { key: "tryoutDetails", selector: "#admin-panel-sportpages #sport-page-tryout-details", label: "Tryout information", value: sportPageLiveValue("sport-page-tryout-details") },
      { key: "resources", selector: "#admin-panel-sportpages #sport-page-resources", label: "Resource links", value: sportPageLiveValue("sport-page-resources") }
    ];
  }

  function sportPageLiveMessages(key, target) {
    const caret = typeof target.selectionStart === "number" ? target.selectionStart : null;
    if (key === "record") return [{ field: "record", value: target.value, caret, focus: true }];
    if (key === "bio") return [{ field: "bio", value: target.value, caret, focus: true }];
    if (key === "email") return [{ field: "email", value: target.value, focus: true }];
    if (key === "coach") return [{ field: "coach", value: sportPageLiveCoach(), focus: true }];
    if (key === "classification") return [{ field: "classification", value: target.value, focus: true }];
    if (key === "level") return [
      { field: "level", value: target.value, caret, focus: true },
      { field: "seasonLabel", value: sportPageLiveSeason(), focus: false }
    ];
    if (["practiceLocations", "tryoutDetails", "resources"].includes(key)) {
      return [{ field: "programDetails", value: sportPageLiveProgramDetails(), focus: true }];
    }
    return [];
  }

  AF.toggleSportPageLiveEdit = function () {
    if (!window.LiveEditPreview) {
      toast("Live edit is unavailable right now.", "error");
      return;
    }
    if (window.LiveEditPreview.isOpen()) {
      window.LiveEditPreview.close();
      return;
    }
    const team = sportPageLiveTeam();
    if (!team) {
      toast("Choose a program before opening live edit.", "info");
      return;
    }
    const url = new URL(`${window.location.origin}${window.location.pathname}${window.location.search}`);
    url.searchParams.delete("pane");
    url.searchParams.delete("adminTab");
    url.searchParams.set("preview", "1");
    url.searchParams.set("liveedit", "1");
    url.hash = `team/${encodeURIComponent(team.id)}`;
    const publicUrl = new URL(url.href);
    publicUrl.searchParams.delete("preview");
    publicUrl.searchParams.delete("liveedit");
    window.LiveEditPreview.open({
      kind: "sport-page",
      title: `${team.name} — live`,
      url: url.href,
      openUrl: publicUrl.href,
      getFields: sportPageLiveFields,
      getMessages: sportPageLiveMessages
    });
  };

  async function renderFormsPanel() {
    const target = $("admin-panel-forms");
    if (!target) return;
    target.innerHTML = `<p class="text-sm text-slate-500">Loading forms...</p>`;
    const forms = allowedForms();
    const templates = await loadFormTemplates();
    target.innerHTML = panel("Forms & Response Review", "Review submissions, set deadlines and total caps, duplicate forms, and save reusable templates.", `
      <div class="flex flex-wrap items-end gap-2 mb-4">
        <label class="text-xs font-bold uppercase text-slate-600">Program
          <select id="af-form-team" class="block mt-1 px-3 py-2 rounded-xl border border-slate-300 text-xs">${teamOptions()}</select>
        </label>
        <button type="button" onclick="AdvancedFeatures.openNewFormFromTemplate()" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">New Form from Template</button>
      </div>
      <div class="space-y-3">
        ${forms.length ? forms.map(form => {
          const responses = form.responses || [];
          const open = responses.filter(item => !item.status || item.status === "new" || item.status === "in_review").length;
          const approved = responses.filter(item => item.status === "approved").length;
          return `<div class="rounded-xl border border-slate-200 p-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">${esc(teamName(form.teamId))}</div>
                <div class="font-bold text-slate-900">${esc(form.title)}</div>
                <div class="text-[11px] text-slate-500 mt-1">${responses.length} response(s) · ${open} open · ${approved} approved${form.totalLimit ? ` · cap ${form.totalLimit}` : ""}${form.closesAt ? ` · closes ${esc(formatDate(form.closesAt))}` : ""}</div>
              </div>
              <div class="flex flex-wrap gap-2">
                <button type="button" onclick="AdvancedFeatures.openFormReview('${esc(form.id)}')" class="px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-xs font-bold">Review</button>
                <button type="button" onclick="AdvancedFeatures.duplicateTeamForm('${esc(form.id)}')" class="px-3 py-1.5 rounded-lg bg-sky-100 text-christwood-blue text-xs font-bold">Duplicate</button>
                <button type="button" onclick="AdvancedFeatures.saveFormAsTemplate('${esc(form.id)}')" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">Save as Template</button>
              </div>
            </div>
          </div>`;
        }).join("") : `<p class="text-sm text-slate-500">No forms are available for your assigned sports.</p>`}
      </div>
      <div class="mt-6">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-2">Saved Templates</h3>
        <div class="grid md:grid-cols-2 gap-3">
          ${templates.length ? templates.map(template => `<div class="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-3">
            <div>
              <div class="font-bold text-sm text-slate-900">${esc(template.name)}</div>
              <div class="text-[11px] text-slate-500">${(template.questions || []).length} question(s)${template.team_id ? ` · ${esc(teamName(template.team_id))}` : ""}</div>
            </div>
            <div class="flex gap-2">
              <button type="button" onclick="AdvancedFeatures.createFormFromTemplate('${esc(template.id)}')" class="px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-xs font-bold">Use</button>
              <button type="button" onclick="AdvancedFeatures.deleteFormTemplate('${esc(template.id)}')" class="text-xs font-bold text-rose-600">Delete</button>
            </div>
          </div>`).join("") : `<p class="text-xs text-slate-500">No saved templates yet.</p>`}
        </div>
      </div>
    `);
  }

  async function loadFormTemplates() {
    if (!supabaseClient) return [];
    const { data, error } = await supabaseClient.from("csw_form_templates")
      .select("id, team_id, name, description, questions, is_shared, created_by, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      console.warn("Could not load form templates:", error.message);
      return [];
    }
    return data || [];
  }

  AF.duplicateTeamForm = async function (formId) {
    const form = (state.teamForms || []).find(item => item.id === formId);
    if (!form || !canManage(form.teamId)) return;
    const copy = {
      ...JSON.parse(JSON.stringify(form)),
      id: `form-${Date.now()}`,
      title: `${form.title} (Copy)`,
      responses: [],
      createdAt: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    };
    const cloud = await saveTeamFormToCloud(copy);
    if (!cloud.ok) return toast("Could not duplicate the form: " + (cloud.error?.message || "cloud unavailable."), "error");
    state.teamForms.unshift(copy);
    if (typeof saveLocalCache === "function") saveLocalCache();
    toast("Form duplicated.", "success");
    renderFormsPanel();
  };

  AF.saveFormAsTemplate = async function (formId) {
    const form = (state.teamForms || []).find(item => item.id === formId);
    if (!form || !supabaseClient) return;
    const name = await AdvancedFeatures.askText({
      title: "Save Form Template",
      label: "Template name",
      value: `${form.title} Template`
    });
    if (!name) return;
    const { error } = await supabaseClient.from("csw_form_templates").insert({
      team_id: form.teamId,
      name: name.trim().slice(0, 120),
      description: form.description || "",
      questions: form.questions || [],
      created_by: currentSession.id
    });
    if (error) return toast("Could not save template: " + error.message, "error");
    toast("Form saved as a template.", "success");
    renderFormsPanel();
  };

  AF.createFormFromTemplate = async function (templateId) {
    const templates = await loadFormTemplates();
    const template = templates.find(item => item.id === templateId);
    if (!template) return toast("Template not found.", "error");
    const teamId = $("af-form-team")?.value || selectedTeam();
    const form = {
      id: `form-${Date.now()}`,
      teamId,
      title: template.name,
      audience: "PUBLIC",
      description: template.description || "",
      submissionLimit: 0,
      totalLimit: 0,
      opensAt: "",
      closesAt: "",
      privateUploads: false,
      questions: template.questions || [],
      responses: [],
      createdAt: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    };
    const cloud = await saveTeamFormToCloud(form);
    if (!cloud.ok) return toast("Could not create the form: " + (cloud.error?.message || "cloud unavailable."), "error");
    state.teamForms.unshift(form);
    if (typeof saveLocalCache === "function") saveLocalCache();
    toast("Form created from template. Edit it in Programs.", "success");
    renderFormsPanel();
  };

  AF.deleteFormTemplate = async function (templateId) {
    if (!supabaseClient || !(await appConfirm({ title: "Delete template?", message: "Delete this saved form template?", confirmLabel: "Delete" }))) return;
    const { error } = await supabaseClient.from("csw_form_templates").delete().eq("id", templateId);
    if (error) return toast("Could not delete template: " + error.message, "error");
    renderFormsPanel();
  };

  AF.openNewFormFromTemplate = async function () {
    const templates = await loadFormTemplates();
    if (!templates.length) return toast("No saved templates yet.", "info");
    const templateId = await AdvancedFeatures.askText({
      title: "New Form From Template",
      label: "Choose a template",
      options: templates.map(template => ({ value: template.id, label: template.name }))
    });
    if (!templateId) return;
    AF.createFormFromTemplate(templateId);
  };

  AF.openFormReview = function (formId) {
    const form = (state.teamForms || []).find(item => item.id === formId);
    if (!form) return;
    const responses = form.responses || [];
    const questions = (form.questions || []).map(question => typeof question === "string" ? question : question.label);
    const body = `
      <div class="space-y-3">
        ${responses.length ? responses.map((response, index) => {
          const id = response.id || "";
          const status = response.status || "new";
          return `<div class="rounded-xl border border-slate-200 p-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div class="font-bold text-sm text-slate-900">${esc(response.submittedBy || "Visitor")}</div>
                <div class="text-[11px] text-slate-500">${esc(response.submittedAt || "")}</div>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <select id="af-review-status-${esc(id || index)}" class="px-2 py-1 rounded-lg border border-slate-300 text-[11px] font-bold">
                  ${[["new", "New"], ["in_review", "In review"], ["approved", "Approved"], ["needs_info", "Needs info"], ["denied", "Denied"]].map(([value, label]) => `<option value="${value}" ${status === value ? "selected" : ""}>${label}</option>`).join("")}
                </select>
                <button type="button" onclick="AdvancedFeatures.saveFormReview('${esc(formId)}', '${esc(id)}', '${esc(id || index)}')" class="px-3 py-1 rounded-lg bg-christwood-blue text-white text-[11px] font-bold">Save Review</button>
              </div>
            </div>
            <div class="grid sm:grid-cols-2 gap-2 mt-3">
              ${questions.map(question => `<div class="text-xs"><span class="font-bold text-slate-600">${esc(question)}:</span> <span class="text-slate-800">${esc(response.answers?.[question] || "")}</span></div>`).join("")}
            </div>
            <div class="grid sm:grid-cols-2 gap-2 mt-3">
              <input id="af-review-notes-${esc(id || index)}" value="${esc(response.reviewNotes || "")}" maxlength="2000" placeholder="Internal review notes" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <input id="af-review-followup-${esc(id || index)}" type="datetime-local" value="${esc(response.followUpAt ? String(response.followUpAt).slice(0, 16) : "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            </div>
          </div>`;
        }).join("") : `<p class="text-sm text-slate-500">No responses yet.</p>`}
      </div>`;
    const modal = document.createElement("div");
    modal.id = "af-form-review-modal";
    modal.className = "fixed inset-0 z-[120] bg-slate-900/60 p-4 overflow-y-auto";
    modal.innerHTML = `<div class="max-w-4xl mx-auto bg-white rounded-2xl p-5 shadow-2xl my-8">
      <div class="flex items-start justify-between gap-3 mb-4">
        <div><h2 class="font-display text-2xl font-bold text-christwood-blue uppercase">${esc(form.title)}</h2><p class="text-xs text-slate-500">Review responses and keep internal notes. Notes are never shown publicly.</p></div>
        <button type="button" onclick="document.getElementById('af-form-review-modal').remove()" class="text-slate-400 text-2xl">&times;</button>
      </div>
      ${body}
    </div>`;
    document.body.appendChild(modal);
  };

  AF.saveFormReview = async function (formId, responseId, index) {
    if (!supabaseClient || !responseId) return toast("This response has no database ID.", "error");
    const status = $(`af-review-status-${index}`)?.value || "new";
    const notes = $(`af-review-notes-${index}`)?.value.trim() || "";
    const followUp = $(`af-review-followup-${index}`)?.value || null;
    const reviewForm = (state.teamForms || []).find(item => item.id === formId);
    const reviewSent = await AF.guardFeatureAction(
      "forms_review",
      reviewForm?.teamId || "",
      "form_review",
      `Review ${reviewForm?.title || "form"} response`,
      { responseId, status, notes, followUp: followUp ? new Date(followUp).toISOString() : "" }
    );
    if (reviewSent) return;
    const { error } = await supabaseClient.from("csw_team_form_submissions").update({
      status,
      review_notes: notes || null,
      follow_up_at: followUp ? new Date(followUp).toISOString() : null,
      reviewer_id: currentSession.id,
      reviewed_at: new Date().toISOString()
    }).eq("id", responseId);
    if (error) return toast("Could not save review: " + error.message, "error");
    const form = (state.teamForms || []).find(item => item.id === formId);
    const response = (form?.responses || []).find(item => item.id === responseId);
    if (response) {
      response.status = status;
      response.reviewNotes = notes;
      response.followUpAt = followUp;
    }
    toast("Review saved.", "success");
  };

  // ---------- Attendance mode ----------
  async function renderAttendancePanel() {
    const target = $("admin-panel-attendance");
    if (!target) return;
    const practiceOptions = (state.practices || []).filter(item => canManage(item.teamId)).slice(0, 100);
    let queued = 0;
    try {
      const queue = JSON.parse(localStorage.getItem(afState.offlineQueueKey) || "[]");
      queued = Array.isArray(queue) ? queue.length : 0;
    } catch {
      queued = 0;
    }
    target.innerHTML = panel("Attendance Mode", "Turn this device into a check-in kiosk. Students can tap their name, or scan the QR code on their own phone.", `
      <div class="grid md:grid-cols-3 gap-3">
        <label class="text-xs font-bold uppercase text-slate-600">Sport
          <select id="af-attendance-team" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm">${teamOptions()}</select>
        </label>
        <label class="text-xs font-bold uppercase text-slate-600">Practice (required)
          <select id="af-attendance-practice" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm">
            <option value="">Select a practice</option>
            ${practiceOptions.map(item => `<option value="${esc(item.id)}" data-team="${esc(item.teamId)}">${esc(teamName(item.teamId))} · ${esc(formatDate(item.date))}</option>`).join("")}
          </select>
        </label>
        <label class="text-xs font-bold uppercase text-slate-600">Contest (optional)
          <select id="af-attendance-game" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm">
            <option value="">No linked contest</option>
            ${(state.games || []).filter(item => canManage(item.teamId)).slice(0, 100).map(item => `<option value="${esc(item.id)}" data-team="${esc(item.teamId)}">${esc(teamName(item.teamId))} · ${esc(item.opponent)} · ${esc(formatDate(item.date))}</option>`).join("")}
          </select>
        </label>
      </div>
      <div class="flex flex-wrap items-center gap-3 mt-4">
        <button type="button" onclick="AdvancedFeatures.startAttendanceFromPanel()" class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Start Attendance Mode</button>
        <label class="flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" id="af-attendance-lock" ${afState.preferences.attendance_lock !== false ? "checked" : ""} class="rounded" /> Lock page and tab switching until a coach/AD password is entered</label>
      </div>
      <p class="text-[11px] text-slate-500 mt-3">The browser cannot block the operating system's app switcher, but this mode blocks portal navigation, browser back, and page unload. Switching away is detected and the device stays locked.</p>
      <div class="mt-4 rounded-xl border ${queued ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-slate-50"} p-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="text-xs font-bold uppercase text-slate-600">Offline check-in queue</div>
            <div class="text-sm text-slate-700 mt-1"><strong>${queued}</strong> check-in${queued === 1 ? "" : "s"} waiting to sync · ${navigator.onLine ? "Online" : "Offline"}</div>
          </div>
          <button type="button" onclick="AdvancedFeatures.syncOfflineAttendance()" ${queued ? "" : "disabled"} class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold disabled:opacity-50">Sync Now</button>
        </div>
      </div>
    `);
    target.insertAdjacentHTML("beforeend", window.OfflineCoach?.cardHtml?.() || "");
  }

  AF.syncOfflineAttendance = async function () {
    if (!AF.flushAttendanceQueue) return toast("Offline sync is unavailable.", "error");
    const result = await AF.flushAttendanceQueue();
    if (!result || !result.synced) {
      toast(result?.remaining ? "Still offline; check-ins remain queued." : "No queued check-ins to sync.", "info");
    }
    renderAttendancePanel();
  };

  AF.startAttendanceFromPanel = function () {
    const teamId = $("af-attendance-team")?.value;
    const practiceId = $("af-attendance-practice")?.value || "";
    const gameId = $("af-attendance-game")?.value || "";
    const lock = $("af-attendance-lock")?.checked !== false;
    afState.preferences.attendance_lock = lock;
    AF.savePreferences({ attendance_lock: lock });
    AF.startAttendanceMode(teamId, practiceId, gameId);
  };

  // ---------- Game-day live scoring ----------
  async function renderGameDayPanel() {
    const target = $("admin-panel-gameday");
    if (!target) return;
    const games = (state.games || []).filter(game => canManage(game.teamId)).slice(0, 100);
    const { data: liveRows } = await supabaseClient.from("csw_live_games").select("*").eq("is_live", true).order("updated_at", { ascending: false });
    const managedTeamIds = [...new Set(games.map(game => game.teamId))];
    const weatherResult = managedTeamIds.length
      ? await supabaseClient.from("csw_weather_decisions").select("*").in("team_id", managedTeamIds).order("decision_date", { ascending: false }).limit(30)
      : { data: [] };
    const latestWeather = (weatherResult.data || []).reduce((map, row) => {
      if (!map[row.team_id]) map[row.team_id] = row;
      return map;
    }, {});
    const weatherCards = Object.values(latestWeather).map(row => window.OperationsTools?.weatherCard?.(row, { teamName: teamName(row.team_id) }) || "").join("");
    let queuedScores = 0;
    try {
      const queue = JSON.parse(localStorage.getItem(afState.liveScoreQueueKey) || "[]");
      queuedScores = Array.isArray(queue) ? queue.length : 0;
    } catch {
      queuedScores = 0;
    }
    target.innerHTML = panel("Game Day Live Scoring", "Update the score from the sideline. The public site shows a live card until you finalize the contest.", `
      ${weatherCards ? `<div class="mb-4 grid lg:grid-cols-2 gap-3">${weatherCards}</div>` : ""}
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border ${queuedScores ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-slate-50"} p-3 text-xs">
        <span><strong>${queuedScores}</strong> score update${queuedScores === 1 ? "" : "s"} waiting to sync · ${navigator.onLine ? "Online" : "Offline"}</span>
        <button type="button" onclick="AdvancedFeatures.flushLiveScoreQueue()" ${queuedScores ? "" : "disabled"} class="px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-[10px] font-bold disabled:opacity-50">Sync scores</button>
      </div>
      <div class="grid md:grid-cols-2 gap-3">
        <label class="text-xs font-bold uppercase text-slate-600">Contest
          <select id="af-live-game" onchange="AdvancedFeatures.loadLiveGameForm()" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm">
            <option value="">Choose a contest</option>
            ${games.map(game => `<option value="${esc(game.id)}">${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent)} · ${esc(formatDate(game.date))}</option>`).join("")}
          </select>
        </label>
        <div class="text-xs text-slate-500 self-end">${liveRows?.length ? `${liveRows.length} live contest(s)` : "No live contests"}</div>
      </div>
      <div id="af-live-score-form" class="mt-4 grid sm:grid-cols-4 gap-3"></div>
      <div class="mt-4 flex flex-wrap gap-2">
        <button type="button" onclick="AdvancedFeatures.saveLiveScore()" class="px-4 py-2.5 rounded-xl bg-christwood-blue text-white text-sm font-bold">Update Live Score</button>
        <button type="button" onclick="AdvancedFeatures.finalizeLiveScore()" class="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold">Finalize &amp; Post Result</button>
      </div>
      <div class="mt-5">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-2">Currently Live</h3>
        <div class="space-y-2">
          ${(liveRows || []).length ? liveRows.map(row => `<div class="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-3">
            <div><div class="font-bold text-sm">${esc(teamName(row.team_id))}</div><div class="text-[11px] text-slate-500">${esc(row.period || "")} ${esc(row.clock || "")}</div></div>
            <div class="font-display text-xl font-bold">${row.home_score} – ${row.away_score}</div>
          </div>`).join("") : `<p class="text-xs text-slate-500">Nothing is live right now.</p>`}
        </div>
      </div>

      <div class="mt-6 grid lg:grid-cols-2 gap-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Bus RSVPs</h3>
            <button type="button" onclick="AdvancedFeatures.exportTravelManifest()" class="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-700">Export manifest</button>
          </div>
          <select id="af-travel-game" onchange="AdvancedFeatures.loadTravelForGame()" class="mt-2 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
            <option value="">Choose a contest</option>
            ${games.map(game => `<option value="${esc(game.id)}">${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent)} · ${esc(formatDate(game.date))}</option>`).join("")}
          </select>
          <div id="af-travel-manifest" class="mt-3 text-xs text-slate-500">Choose a contest to view bus RSVPs.</div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Game-day Volunteers</h3>
          <select id="af-volunteer-game" onchange="AdvancedFeatures.loadTravelForGame()" class="mt-2 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
            <option value="">Choose a contest</option>
            ${games.map(game => `<option value="${esc(game.id)}">${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent)} · ${esc(formatDate(game.date))}</option>`).join("")}
          </select>
          <form onsubmit="AdvancedFeatures.assignGameVolunteer(event)" class="grid sm:grid-cols-2 gap-2 mt-2">
            <input name="name" required maxlength="160" placeholder="Volunteer name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="email" type="email" maxlength="320" placeholder="Email (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="role" maxlength="80" placeholder="Role (gate, scorebook...)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="phone" maxlength="100" placeholder="Phone (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <button type="submit" class="sm:col-span-2 px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Assign volunteer</button>
          </form>
          <div id="af-game-volunteer-list" class="mt-3 text-xs text-slate-500">Choose a contest to view volunteers.</div>
        </div>
      </div>
    `);
    setTimeout(() => AF.loadTravelForGame(), 0);
    target.insertAdjacentHTML("beforeend", window.OfflineCoach?.cardHtml?.() || "");
    target.insertAdjacentHTML("beforeend", window.GameDayLive?.adminTools?.() || "");
  }

  AF.loadLiveGameForm = function () {
    const gameId = $("af-live-game")?.value;
    const form = $("af-live-score-form");
    if (!form) return;
    if (!gameId) {
      form.innerHTML = "";
      return;
    }
    const game = (state.games || []).find(item => String(item.id) === String(gameId));
    form.innerHTML = `
      <label class="text-xs font-bold uppercase text-slate-600">Christwood
        <input id="af-live-home" type="number" min="0" max="999" value="${Number(game?.cswScore) || 0}" class="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-lg font-bold text-center" />
      </label>
      <label class="text-xs font-bold uppercase text-slate-600">Opponent
        <input id="af-live-away" type="number" min="0" max="999" value="${Number(game?.oppScore) || 0}" class="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-lg font-bold text-center" />
      </label>
      <label class="text-xs font-bold uppercase text-slate-600">Period / Half
        <input id="af-live-period" maxlength="40" placeholder="e.g. 2nd Half" class="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
      </label>
      <label class="text-xs font-bold uppercase text-slate-600">Clock / Note
        <input id="af-live-clock" maxlength="20" placeholder="e.g. 12:40" class="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
      </label>`;
  };

  AF.saveLiveScore = async function () {
    const gameId = $("af-live-game")?.value;
    const game = (state.games || []).find(item => String(item.id) === String(gameId));
    if (!game) return toast("Choose a contest.", "error");
    const payload = {
      p_game_id: game.id,
      p_team_id: game.teamId,
      p_home_score: Number($("af-live-home")?.value || 0),
      p_away_score: Number($("af-live-away")?.value || 0),
      p_period: $("af-live-period")?.value || "",
      p_clock: $("af-live-clock")?.value || "",
      p_is_live: true,
      p_note: ""
    };
    const enqueue = () => {
      try {
        const queue = JSON.parse(localStorage.getItem(afState.liveScoreQueueKey) || "[]");
        queue.push({ ...payload, queuedAt: new Date().toISOString() });
        localStorage.setItem(afState.liveScoreQueueKey, JSON.stringify(queue.slice(-200)));
      } catch {
        // The queue is best-effort; the score form remains on screen.
      }
    };
    if (!navigator.onLine) {
      enqueue();
      toast("Offline: score saved on this device and will sync when the connection returns.", "info");
      return;
    }
    const { error } = await supabaseClient.rpc("upsert_live_game", payload);
    if (error) {
      if (/fetch|network|failed to fetch/i.test(error.message || "")) {
        enqueue();
        return toast("Connection lost: score saved on this device and will sync later.", "info");
      }
      return toast("Could not update the live score: " + error.message, "error");
    }
    toast("Live score updated.", "success");
    renderGameDayPanel();
    AF.loadLiveGames(true);
  };

  AF.flushLiveScoreQueue = async function () {
    if (!navigator.onLine) return toast("Still offline; score updates remain queued.", "info");
    let queue = [];
    try {
      queue = JSON.parse(localStorage.getItem(afState.liveScoreQueueKey) || "[]");
    } catch {
      queue = [];
    }
    if (!Array.isArray(queue) || !queue.length) return toast("No queued score updates.", "info");
    const remaining = [];
    let synced = 0;
    for (const item of queue) {
      const { queuedAt, ...payload } = item;
      const { error } = await supabaseClient.rpc("upsert_live_game", payload);
      if (error) remaining.push(item);
      else synced += 1;
    }
    localStorage.setItem(afState.liveScoreQueueKey, JSON.stringify(remaining));
    toast(synced ? `${synced} score update${synced === 1 ? "" : "s"} synced.` : "No score updates synced.", synced ? "success" : "error");
    renderGameDayPanel();
    AF.loadLiveGames(true);
  };

  AF.finalizeLiveScore = async function () {
    const gameId = $("af-live-game")?.value;
    if (!gameId) return toast("Choose a contest.", "error");
    if (!(await appConfirm({ title: "Finalize this contest?", message: "This posts the score as final on the public site and stops the live card.", confirmLabel: "Finalize" }))) return;
    await AF.saveLiveScore();
    const { error } = await supabaseClient.rpc("finalize_live_game", { p_game_id: gameId });
    if (error) return toast("Could not finalize: " + error.message, "error");
    const game = (state.games || []).find(item => String(item.id) === String(gameId));
    if (game) {
      game.status = "Final";
      game.cswScore = Number($("af-live-home")?.value || 0);
      game.oppScore = Number($("af-live-away")?.value || 0);
      if (typeof sendPushNotification === "function") {
        const team = teams().find(item => item.id === game.teamId);
        void sendPushNotification({
          type: "score",
          teamId: game.teamId,
          teamName: team?.name || "Christwood",
          opponent: game.opponent,
          date: game.date,
          status: "Final",
          score: `${game.cswScore} - ${game.oppScore}`
        });
      }
    }
    toast("Contest finalized.", "success");
    renderGameDayPanel();
    if (typeof renderPublicPortal === "function") renderPublicPortal();
    AF.loadLiveGames(true);
  };

  AF.loadTravelForGame = async function () {
    const travelGameId = $("af-travel-game")?.value || "";
    const volunteerGameId = $("af-volunteer-game")?.value || "";
    if (travelGameId) {
      const target = $("af-travel-manifest");
      if (target) target.innerHTML = `<p class="text-xs text-slate-500">Loading bus RSVPs...</p>`;
      const [rsvpResult, consentResult] = await Promise.all([
        supabaseClient.from("csw_game_rsvps").select("*").eq("game_id", travelGameId).order("student_name"),
        supabaseClient.from("csw_travel_consents")
          .select("student_email,student_name,guardian_name,transport_mode,signed_at,authorized_pickups")
          .eq("game_id", travelGameId)
          .order("student_name")
      ]);
      const { data, error } = rsvpResult;
      const consents = consentResult.data || [];
      if (error) {
        if (target) target.innerHTML = `<p class="text-xs text-rose-600">Could not load bus RSVPs.</p>`;
      } else {
        const rows = data || [];
        const riding = rows.filter(row => row.status === "riding").length;
        const notRiding = rows.filter(row => row.status === "not_riding").length;
        const pending = rows.filter(row => row.status === "pending").length;
        if (target) target.innerHTML = `
          <div class="flex flex-wrap gap-2 mb-2">
            <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">${riding} riding</span>
            <span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">${notRiding} not riding</span>
            <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">${pending} pending</span>
            <span class="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold">${consents.length} travel consent${consents.length === 1 ? "" : "s"}</span>
          </div>
          ${rows.length ? `<div class="overflow-x-auto"><table class="w-full text-left text-[11px]"><thead class="text-[9px] uppercase text-slate-500"><tr><th class="py-1">Athlete</th><th>Status</th><th>Carpool</th><th>Travel consent</th><th>Pickup</th><th>Check-in</th><th>Notes</th></tr></thead><tbody class="divide-y divide-slate-200">${rows.map(row => {
            const consent = consents.find(item => String(item.student_email).toLowerCase() === String(row.student_email).toLowerCase());
            return `<tr><td class="py-1 font-bold">${esc(row.student_name || row.student_email)}</td><td>${esc(row.status)}</td><td>${esc(row.carpool_role === "can_drive" ? `Can drive (${Number(row.seats_available || 0)} seats)` : row.carpool_role === "need_ride" ? "Needs a ride" : "—")}</td><td>${consent ? `<span class="font-bold text-emerald-700">Signed</span> · ${esc(consent.guardian_name || "")}` : `<span class="font-bold text-amber-700">Awaiting</span>`}</td><td>${esc(row.pickup_point || "")}</td><td>${row.checked_in_at ? `<span class="font-bold text-emerald-700">In ${esc(formatDate(row.checked_in_at))}</span>${row.checked_out_at ? `<span class="block text-slate-500">Out ${esc(formatDate(row.checked_out_at))}</span>` : `<button type="button" onclick="AdvancedFeatures.setTripCheckin('${esc(travelGameId)}','${esc(row.student_email)}','out')" class="ml-1 text-[10px] font-bold text-sky-700">Check out</button>`}` : `<button type="button" onclick="AdvancedFeatures.setTripCheckin('${esc(travelGameId)}','${esc(row.student_email)}','in')" class="text-[10px] font-bold text-emerald-700">Check in</button>`}</td><td>${esc(row.notes || "")}</td></tr>`;
          }).join("")}</tbody></table></div>` : `<p class="text-[11px] text-slate-500">No bus RSVPs yet.</p>`}
          ${consents.length ? `<div class="mt-3 overflow-x-auto"><div class="text-[10px] font-bold uppercase text-slate-500 mb-1">Signed travel consents</div><table class="w-full text-left text-[11px]"><thead class="text-[9px] uppercase text-slate-500"><tr><th class="py-1">Athlete</th><th>Guardian</th><th>Transport</th><th>Authorized pickups</th><th>Signed</th></tr></thead><tbody class="divide-y divide-slate-200">${consents.map(consent => `<tr><td class="py-1 font-bold">${esc(consent.student_name || consent.student_email)}</td><td>${esc(consent.guardian_name || "")}</td><td>${esc(String(consent.transport_mode || "").replace(/_/g, " "))}</td><td>${esc((consent.authorized_pickups || []).map(person => `${person.name || ""}${person.phone ? ` (${person.phone})` : ""}`).join(", ") || "—")}</td><td>${esc(formatDate(consent.signed_at))}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
      }
    }
    if (volunteerGameId) {
      const target = $("af-game-volunteer-list");
      if (target) target.innerHTML = `<p class="text-xs text-slate-500">Loading volunteers...</p>`;
      const { data, error } = await supabaseClient.from("csw_game_volunteers").select("*").eq("game_id", volunteerGameId).order("created_at");
      if (error) {
        if (target) target.innerHTML = `<p class="text-xs text-rose-600">Could not load game-day volunteers.</p>`;
      } else if (target) {
        const rows = data || [];
        target.innerHTML = rows.length ? rows.map(row => `<div class="rounded-lg bg-slate-50 p-2 flex flex-wrap items-center justify-between gap-2">
          <div><span class="font-bold">${esc(row.name)}</span>${row.role ? ` · ${esc(row.role)}` : ""}${row.email ? ` · ${esc(row.email)}` : ""}</div>
          <div class="flex items-center gap-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${row.status === "confirmed" ? "bg-emerald-100 text-emerald-800" : row.status === "declined" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"}">${esc(row.status)}</span>
            <button type="button" onclick="AdvancedFeatures.setGameVolunteerStatus('${esc(row.id)}', 'confirmed')" class="text-emerald-700 font-bold text-[10px]">Confirm</button>
            <button type="button" onclick="AdvancedFeatures.setGameVolunteerStatus('${esc(row.id)}', 'declined')" class="text-rose-600 font-bold text-[10px]">Decline</button>
          </div>
        </div>`).join("") : `<p class="text-[11px] text-slate-500">No volunteers assigned yet.</p>`;
      }
    }
  };

  AF.assignGameVolunteer = async function (event) {
    event.preventDefault();
    const gameId = $("af-volunteer-game")?.value;
    const game = (state.games || []).find(item => String(item.id) === String(gameId));
    if (!game) return toast("Choose a contest first.", "error");
    const form = event.target;
    const email = form.elements.email.value.trim().toLowerCase();
    if (!email) return toast("Enter the volunteer email so clearance can be verified.", "error");
    const { data: clearanceRows, error: clearanceError } = await supabaseClient.from("csw_volunteer_signups")
      .select("clearance_status,clearance_expires_on,availability")
      .eq("team_id", game.teamId)
      .ilike("email", email)
      .order("created_at", { ascending: false })
      .limit(1);
    if (clearanceError) return toast("Could not check volunteer clearance: " + clearanceError.message, "error");
    const clearance = clearanceRows?.[0];
    const expired = clearance?.clearance_expires_on && new Date(`${clearance.clearance_expires_on}T23:59:59`) < new Date();
    if (!clearance || clearance.clearance_status !== "verified" || expired) {
      return toast("This volunteer is not cleared for game-day assignment. Verify clearance in Volunteers first.", "error");
    }
    const { error } = await supabaseClient.from("csw_game_volunteers").insert({
      game_id: game.id,
      team_id: game.teamId,
      name: form.elements.name.value.trim(),
      email,
      role: form.elements.role.value.trim(),
      phone: form.elements.phone.value.trim(),
      status: "assigned",
      clearance_status: "verified",
      clearance_expires_on: clearance.clearance_expires_on || null,
      clearance_verified_at: new Date().toISOString(),
      availability: clearance.availability || "",
      assigned_by: currentSession.id
    });
    if (error) return toast("Could not assign the volunteer: " + error.message, "error");
    form.reset();
    await AF.loadTravelForGame();
    toast("Volunteer assigned.", "success");
  };

  AF.setGameVolunteerStatus = async function (id, status) {
    const { error } = await supabaseClient.from("csw_game_volunteers").update({ status }).eq("id", id);
    if (error) return toast("Could not update the volunteer: " + error.message, "error");
    await AF.loadTravelForGame();
  };

  AF.exportTravelManifest = async function () {
    const gameId = $("af-travel-game")?.value;
    const game = (state.games || []).find(item => String(item.id) === String(gameId));
    if (!game) return toast("Choose a contest first.", "error");
    const { data, error } = await supabaseClient.from("csw_game_rsvps").select("*").eq("game_id", game.id).order("student_name");
    if (error) return toast("Could not load the travel manifest.", "error");
    const rows = [["Contest", "Date", "Student", "Email", "Status", "Carpool role", "Seats", "Pickup point", "Notes"]];
    (data || []).forEach(row => rows.push([
      game.opponent || "",
      game.date || "",
      row.student_name || "",
      row.student_email || "",
      row.status || "",
      row.carpool_role || "none",
      row.seats_available || 0,
      row.pickup_point || "",
      row.notes || ""
    ]));
    downloadCsv(`christwood-travel-${String(game.opponent || "contest").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${game.date || ""}.csv`, rows);
  };

  // ---------- Tryout templates and evaluations ----------
  const builtInTryoutTemplates = {
    general: {
      name: "General Athletic Evaluation",
      criteria: [
        { key: "athleticism", label: "Athleticism / movement", max: 5, weight: 1 },
        { key: "skill", label: "Sport skill", max: 5, weight: 1 },
        { key: "game_iq", label: "Game awareness", max: 5, weight: 1 },
        { key: "coachability", label: "Coachability", max: 5, weight: 1 },
        { key: "effort", label: "Effort / attitude", max: 5, weight: 1 }
      ]
    },
    football: {
      name: "Football Tryout",
      criteria: [
        { key: "first_touch", label: "First touch", max: 5, weight: 1 },
        { key: "passing", label: "Passing", max: 5, weight: 1 },
        { key: "movement", label: "Movement off the ball", max: 5, weight: 1 },
        { key: "defending", label: "Defending", max: 5, weight: 1 },
        { key: "fitness", label: "Fitness", max: 5, weight: 1 }
      ]
    },
    basketball: {
      name: "Basketball Tryout",
      criteria: [
        { key: "shooting", label: "Shooting", max: 5, weight: 1 },
        { key: "ball_handling", label: "Ball handling", max: 5, weight: 1 },
        { key: "defense", label: "Defense", max: 5, weight: 1 },
        { key: "decision", label: "Decision making", max: 5, weight: 1 },
        { key: "athleticism", label: "Athleticism", max: 5, weight: 1 }
      ]
    },
    volleyball: {
      name: "Volleyball Tryout",
      criteria: [
        { key: "serve", label: "Serve", max: 5, weight: 1 },
        { key: "pass", label: "Pass / receive", max: 5, weight: 1 },
        { key: "attack", label: "Attack", max: 5, weight: 1 },
        { key: "block", label: "Block / defense", max: 5, weight: 1 },
        { key: "communication", label: "Communication", max: 5, weight: 1 }
      ]
    },
    archery: {
      name: "Archery Tryout",
      criteria: [
        { key: "form", label: "Form / technique", max: 5, weight: 1 },
        { key: "accuracy", label: "Accuracy", max: 5, weight: 1 },
        { key: "consistency", label: "Consistency", max: 5, weight: 1 },
        { key: "safety", label: "Safety habits", max: 5, weight: 1 },
        { key: "focus", label: "Focus / composure", max: 5, weight: 1 }
      ]
    },
    athletics: {
      name: "Track & Field Tryout",
      criteria: [
        { key: "speed", label: "Speed", max: 5, weight: 1 },
        { key: "endurance", label: "Endurance", max: 5, weight: 1 },
        { key: "technique", label: "Event technique", max: 5, weight: 1 },
        { key: "strength", label: "Strength / power", max: 5, weight: 1 },
        { key: "coachability", label: "Coachability", max: 5, weight: 1 }
      ]
    }
  };

  function builtInTemplateKeyForTeam(teamId) {
    const name = teamName(teamId).toLowerCase();
    if (name.includes("football")) return "football";
    if (name.includes("basketball")) return "basketball";
    if (name.includes("volleyball")) return "volleyball";
    if (name.includes("archery")) return "archery";
    if (name.includes("athletics")) return "athletics";
    return "general";
  }

  async function loadTryoutTemplates(teamId) {
    const rows = [];
    Object.entries(builtInTryoutTemplates).forEach(([key, value]) => {
      rows.push({ id: `builtin:${key}`, name: value.name, criteria: value.criteria, builtin: true });
    });
    if (!supabaseClient) return rows;
    const { data } = await supabaseClient.from("csw_tryout_templates")
      .select("id, team_id, name, criteria, is_shared, created_by")
      .order("created_at", { ascending: false })
      .limit(100);
    (data || []).forEach(row => rows.push({ ...row, builtin: false }));
    return rows;
  }

  async function renderTryoutsPanel() {
    const target = $("admin-panel-tryouts");
    if (!target) return;
    const teamId = $("af-tryout-team")?.value || selectedTeam();
    const templates = await loadTryoutTemplates(teamId);
    const selectedTemplateId = $("af-tryout-template")?.value || `builtin:${builtInTemplateKeyForTeam(teamId)}`;
    const template = templates.find(item => item.id === selectedTemplateId) || templates[0];
    let evaluations = [];
    if (supabaseClient) {
      const query = supabaseClient.from("csw_tryout_evaluations")
        .select("id, team_id, template_id, student_email, student_name, scores, notes, status, updated_at")
        .eq("team_id", teamId)
        .order("updated_at", { ascending: false })
        .limit(200);
      const { data } = await query;
      evaluations = (data || []).filter(row => !template?.builtin ? row.template_id === template?.id : !row.template_id);
    }
    const criteria = template?.criteria || builtInTryoutTemplates.general.criteria;
    const scoreFor = (evaluation, key) => Number(evaluation.scores?.[key] || 0);
    const weighted = evaluation => {
      const totalWeight = criteria.reduce((sum, item) => sum + (Number(item.weight) || 1), 0) || 1;
      return criteria.reduce((sum, item) => sum + scoreFor(evaluation, item.key) * (Number(item.weight) || 1), 0) / totalWeight;
    };
    target.innerHTML = panel("Tryout Evaluation", "Choose a template, edit the rubric, score candidates, and mark selections. Selections are private to staff.", `
      <div class="grid md:grid-cols-3 gap-3">
        <label class="text-xs font-bold uppercase text-slate-600">Sport
          <select id="af-tryout-team" onchange="AdvancedFeatures.renderTryoutsPanel()" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm">${teamOptions()}</select>
        </label>
        <label class="text-xs font-bold uppercase text-slate-600">Template
          <select id="af-tryout-template" onchange="AdvancedFeatures.renderTryoutsPanel()" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm">
            ${templates.map(item => `<option value="${esc(item.id)}" ${item.id === template?.id ? "selected" : ""}>${esc(item.name)}${item.builtin ? " (built-in)" : ""}</option>`).join("")}
          </select>
        </label>
        <div class="flex items-end gap-2">
          <button type="button" onclick="AdvancedFeatures.editTryoutTemplate('${esc(template?.id || "")}')" class="px-3 py-2.5 rounded-xl bg-sky-100 text-christwood-blue text-xs font-bold">Edit Template</button>
          <button type="button" onclick="AdvancedFeatures.newTryoutTemplate()" class="px-3 py-2.5 rounded-xl bg-christwood-blue text-white text-xs font-bold">New Template</button>
        </div>
      </div>

      <form onsubmit="AdvancedFeatures.addTryoutCandidate(event)" class="grid sm:grid-cols-4 gap-2 mt-4">
        <input name="name" required maxlength="200" placeholder="Candidate name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="email" type="email" required maxlength="320" placeholder="Student email" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Add Candidate</button>
      </form>

      <div class="overflow-x-auto mt-5 border border-slate-200 rounded-xl">
        <table class="w-full text-left text-xs">
          <thead class="bg-slate-100 text-[10px] uppercase text-slate-600">
            <tr><th class="p-2">Candidate</th>${criteria.map(item => `<th class="p-2">${esc(item.label)}</th>`).join("")}<th class="p-2">Avg</th><th class="p-2">Status</th><th class="p-2">Save</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-200">
            ${evaluations.length ? evaluations.map(evaluation => `<tr>
              <td class="p-2 min-w-[10rem]"><div class="font-bold text-slate-900">${esc(evaluation.student_name || evaluation.student_email)}</div><div class="text-[10px] text-slate-500">${esc(evaluation.student_email)}</div></td>
              ${criteria.map(item => `<td class="p-2"><input id="af-score-${esc(evaluation.id)}-${esc(item.key)}" type="number" min="0" max="${Number(item.max) || 5}" step="0.5" value="${scoreFor(evaluation, item.key)}" class="w-16 px-2 py-1 rounded-lg border border-slate-300 text-center font-bold" /></td>`).join("")}
              <td class="p-2 font-bold">${weighted(evaluation).toFixed(2)}</td>
              <td class="p-2"><select id="af-tryout-status-${esc(evaluation.id)}" class="px-2 py-1 rounded-lg border border-slate-300 text-[11px] font-bold">
                ${[["pending", "Pending"], ["selected", "Selected"], ["waitlist", "Waitlist"], ["not_selected", "Not selected"]].map(([value, label]) => `<option value="${value}" ${evaluation.status === value ? "selected" : ""}>${label}</option>`).join("")}
              </select></td>
              <td class="p-2"><button type="button" onclick="AdvancedFeatures.saveTryoutEvaluation('${esc(evaluation.id)}')" class="px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-[11px] font-bold">Save</button></td>
            </tr>`).join("") : `<tr><td colspan="${criteria.length + 4}" class="p-4 text-slate-500">No candidates yet. Add a candidate above.</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="mt-3 flex gap-2">
        <button type="button" onclick="AdvancedFeatures.exportTryoutsCsv()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Export CSV</button>
      </div>
    `);
  }
  AF.renderTryoutsPanel = renderTryoutsPanel;

  AF.addTryoutCandidate = async function (event) {
    event.preventDefault();
    const teamId = $("af-tryout-team")?.value;
    const templateValue = $("af-tryout-template")?.value || "";
    const templateId = templateValue.startsWith("builtin:") ? null : templateValue;
    const form = event.target;
    const { error } = await supabaseClient.from("csw_tryout_evaluations").insert({
      team_id: teamId,
      template_id: templateId,
      student_email: form.elements.email.value.trim().toLowerCase(),
      student_name: form.elements.name.value.trim(),
      evaluator_id: currentSession.id,
      scores: {},
      status: "pending"
    });
    if (error) return toast("Could not add candidate: " + error.message, "error");
    form.reset();
    renderTryoutsPanel();
  };

  AF.saveTryoutEvaluation = async function (id) {
    const teamId = $("af-tryout-team")?.value;
    const templates = await loadTryoutTemplates(teamId);
    const templateValue = $("af-tryout-template")?.value || "";
    const template = templates.find(item => item.id === templateValue);
    const criteria = template?.criteria || builtInTryoutTemplates.general.criteria;
    const scores = {};
    criteria.forEach(item => {
      const value = Number($(`af-score-${id}-${item.key}`)?.value || 0);
      scores[item.key] = Math.max(0, Math.min(Number(item.max) || 5, value));
    });
    const { error } = await supabaseClient.from("csw_tryout_evaluations").update({
      scores,
      status: $(`af-tryout-status-${id}`)?.value || "pending",
      updated_at: new Date().toISOString()
    }).eq("id", id);
    if (error) return toast("Could not save evaluation: " + error.message, "error");
    toast("Evaluation saved.", "success");
    renderTryoutsPanel();
  };

  AF.editTryoutTemplate = async function (templateId) {
    const teamId = $("af-tryout-team")?.value || selectedTeam();
    const templates = await loadTryoutTemplates(teamId);
    const template = templates.find(item => item.id === templateId);
    const criteria = template?.criteria || builtInTryoutTemplates.general.criteria;
    const name = await AdvancedFeatures.askText({
      title: "Tryout Template",
      label: "Template name",
      value: template?.name || "Custom Tryout Template"
    });
    if (!name) return;
    const criteriaText = await AdvancedFeatures.askText({
      title: "Evaluation Criteria",
      label: "One criterion per line: label | max | weight",
      multiline: true,
      value: criteria.map(item => `${item.label} | ${item.max} | ${item.weight}`).join("\n")
    });
    if (!criteriaText) return;
    const parsed = criteriaText.split("\n").map((line, index) => {
      const [label, max, weight] = line.split("|").map(value => value.trim());
      if (!label) return null;
      return {
        key: `criterion_${index}_${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 24)}`,
        label: label.slice(0, 80),
        max: Number(max) || 5,
        weight: Number(weight) || 1
      };
    }).filter(Boolean);
    if (!parsed.length) return toast("Add at least one criterion.", "error");
    if (template && !template.builtin) {
      const { error } = await supabaseClient.from("csw_tryout_templates").update({
        name: name.trim(), criteria: parsed, updated_at: new Date().toISOString()
      }).eq("id", template.id);
      if (error) return toast("Could not update template: " + error.message, "error");
    } else {
      const { error } = await supabaseClient.from("csw_tryout_templates").insert({
        team_id: teamId,
        name: name.trim(),
        criteria: parsed,
        created_by: currentSession.id
      });
      if (error) return toast("Could not create template: " + error.message, "error");
    }
    toast("Tryout template saved.", "success");
    renderTryoutsPanel();
  };

  AF.newTryoutTemplate = function () {
    AF.editTryoutTemplate("");
  };

  AF.exportTryoutsCsv = async function () {
    const teamId = $("af-tryout-team")?.value;
    const { data } = await supabaseClient.from("csw_tryout_evaluations")
      .select("student_name, student_email, scores, notes, status, updated_at")
      .eq("team_id", teamId);
    if (!data?.length) return toast("No evaluations to export.", "info");
    const rows = [["Name", "Email", "Scores", "Status", "Updated"]];
    data.forEach(row => rows.push([row.student_name, row.student_email, JSON.stringify(row.scores || {}), row.status, row.updated_at]));
    const csv = rows.map(row => row.map(value => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "Christwood_Tryout_Evaluations.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  // ---------- Team operations: stats, practice plans, equipment, awards ----------
  function statTemplateFor(teamId) {
    const name = teamName(teamId).toLowerCase();
    if (name.includes("football")) return [
      { key: "goals", label: "Goals" }, { key: "assists", label: "Assists" },
      { key: "saves", label: "Saves" }, { key: "tackles", label: "Tackles" }
    ];
    if (name.includes("basketball")) return [
      { key: "points", label: "Points" }, { key: "rebounds", label: "Rebounds" },
      { key: "assists", label: "Assists" }, { key: "steals", label: "Steals" }
    ];
    if (name.includes("volleyball")) return [
      { key: "kills", label: "Kills" }, { key: "aces", label: "Aces" },
      { key: "blocks", label: "Blocks" }, { key: "digs", label: "Digs" }
    ];
    if (name.includes("archery")) return [
      { key: "score", label: "Score" }, { key: "bullseyes", label: "Bullseyes" }
    ];
    return [
      { key: "personal_best", label: "Personal best" }, { key: "events", label: "Events" }
    ];
  }

  async function renderTeamOpsPanel(options = {}) {
    const targetId = options.targetId || afState.opsTargetId || "sport-page-team-ops";
    const target = $(targetId);
    if (!target) return;
    const teamId = options.teamId || $("af-ops-team")?.value || $("sport-page-team-selector")?.value || afState.opsTeamId || selectedTeam();
    const teamIds = options.teamIds || afState.opsTeamIds || null;
    afState.opsTargetId = targetId;
    afState.opsTeamId = teamId;
    if (options.teamIds) afState.opsTeamIds = options.teamIds;
    afState.opsTitle = options.title || afState.opsTitle || "Sports Pages & Team Ops";
    const renderSeq = (afState.opsRenderSeq || 0) + 1;
    afState.opsRenderSeq = renderSeq;
    const statsTemplate = statTemplateFor(teamId);
    const team = teams().find(item => item.id === teamId);
    const roster = team?.roster || [];
    const results = await Promise.all([
      supabaseClient.from("csw_player_stats").select("*").eq("team_id", teamId),
      supabaseClient.from("csw_practice_plans").select("*").eq("team_id", teamId).order("plan_date", { ascending: false }).limit(30),
      supabaseClient.from("csw_equipment").select("*").eq("team_id", teamId).order("updated_at", { ascending: false }).limit(100),
      supabaseClient.from("csw_equipment_checkouts").select("*").eq("team_id", teamId).is("returned_at", null).order("checked_out_at", { ascending: false }).limit(100),
      supabaseClient.from("csw_equipment_damage_reports").select("*").eq("team_id", teamId).order("created_at", { ascending: false }).limit(100),
      supabaseClient.from("csw_equipment_purchase_requests").select("*").eq("team_id", teamId).order("created_at", { ascending: false }).limit(100),
      supabaseClient.from("csw_team_pages").select("*").eq("team_id", teamId).maybeSingle(),
      supabaseClient.from("csw_team_announcements").select("*").eq("team_id", teamId).order("pinned", { ascending: false }).order("published_at", { ascending: false }).limit(50)
    ]);
    if (afState.opsRenderSeq !== renderSeq) return;
    const [statsResult, plansResult, equipmentResult, checkoutsResult, damageResult, purchaseResult, teamPageResult, announcementsResult] = results;
    const stats = statsResult.data || [];
    const plans = plansResult.data || [];
    const equipment = equipmentResult.data || [];
    const checkouts = checkoutsResult.data || [];
    const damageReports = damageResult.data || [];
    const purchases = purchaseResult.data || [];
    const teamPage = teamPageResult.data || {};
    const announcements = announcementsResult.data || [];
    const openCheckoutFor = equipmentId => checkouts.find(row => row.equipment_id === equipmentId);
    const statFor = (email, key) => stats.find(row => String(row.student_email).toLowerCase() === String(email).toLowerCase())?.stats?.[key] ?? "";
    const labelFor = key => (Array.isArray(team?.statLabels) ? team.statLabels.find(item => item?.key === key)?.label : "") || statsTemplate.find(item => item.key === key)?.label || key;
    target.innerHTML = panel(afState.opsTitle, "Player stats, public stat leaders, practice plans, equipment, team page settings, and announcements for the selected program.", `
      ${options.hideTeamSelector ? "" : `<label class="text-xs font-bold uppercase text-slate-600">Sport
        <select id="af-ops-team" onchange="AdvancedFeatures.renderTeamOpsPanel()" class="block mt-1 px-3 py-2.5 rounded-xl border border-slate-300 text-sm">${teamOptions(false, teamId, teamIds)}</select>
      </label>`}

      <div class="${options.hideTeamSelector ? "" : "mt-6"}">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Player Stats</h3>
        <div class="flex flex-wrap items-center gap-3 mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <label class="flex items-center gap-2 text-xs font-bold text-slate-700"><input type="checkbox" id="af-public-stats" ${team?.publicStats ? "checked" : ""} onchange="AdvancedFeatures.togglePublicStats(this.checked)" class="rounded" /> Show stat leaders on the public sport page</label>
          <button type="button" onclick="AdvancedFeatures.saveStatLabels()" class="px-3 py-1.5 rounded-lg bg-sky-100 text-christwood-blue text-[11px] font-bold">Save public labels</button>
        </div>
        <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-2">
          ${statsTemplate.map(item => `<label class="text-[10px] font-bold uppercase text-slate-500">${esc(item.key)}
            <input id="af-stat-label-${esc(item.key)}" maxlength="80" value="${esc(labelFor(item.key))}" class="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-normal normal-case" />
          </label>`).join("")}
        </div>
        <div class="overflow-x-auto mt-2 border border-slate-200 rounded-xl">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Athlete</th>${statsTemplate.map(item => `<th class="p-2">${esc(item.label)}</th>`).join("")}</tr></thead>
            <tbody class="divide-y divide-slate-200">
              ${roster.length ? roster.map(player => `<tr>
                <td class="p-2"><div class="font-bold">${esc(player.name || player.email)}</div><div class="text-[10px] text-slate-500">${esc(player.email)}</div></td>
                ${statsTemplate.map(item => `<td class="p-2"><input id="af-stat-${esc(player.email)}-${esc(item.key)}" type="number" min="0" step="0.1" value="${esc(statFor(player.email, item.key))}" class="w-20 px-2 py-1 rounded-lg border border-slate-300 text-center" /></td>`).join("")}
              </tr>`).join("") : `<tr><td colspan="${statsTemplate.length + 1}" class="p-4 text-slate-500">Add athletes to the roster first.</td></tr>`}
            </tbody>
          </table>
        </div>
        <button type="button" onclick="AdvancedFeatures.savePlayerStats()" class="mt-3 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save Stats</button>
      </div>

      <div class="mt-6 grid lg:grid-cols-2 gap-4">
        <div>
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Practice Plans</h3>
          <div class="flex flex-wrap items-center gap-2 mt-2">
            <select id="af-practice-template" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">
              <option value="">Start from a template...</option>
              <option value="fundamentals">Fundamentals &amp; footwork</option>
              <option value="gameprep">Game preparation</option>
              <option value="recovery">Recovery &amp; mobility</option>
              <option value="conditioning">Conditioning circuit</option>
            </select>
            <button type="button" onclick="AdvancedFeatures.applyPracticeTemplate()" class="px-3 py-2 rounded-xl bg-sky-100 text-christwood-blue text-xs font-bold">Use template</button>
          </div>
          <form id="af-practice-plan-form" onsubmit="AdvancedFeatures.savePracticePlan(event)" class="grid sm:grid-cols-2 gap-2 mt-2">
            <input name="title" required maxlength="160" placeholder="Session title" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="date" type="date" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="focus" maxlength="500" placeholder="Focus" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <textarea name="drills" rows="3" placeholder="Drills, one per line" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <textarea name="notes" rows="2" placeholder="Notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Save Plan</button>
          </form>
          <div class="space-y-3 mt-3">${plans.map(plan => `<div class="rounded-xl border border-slate-200 p-3"><div class="flex justify-between gap-2"><div class="font-bold text-sm">${esc(plan.title)}</div><button type="button" onclick="AdvancedFeatures.deletePracticePlan('${esc(plan.id)}')" class="text-xs text-rose-600">Delete</button></div><div class="text-[11px] text-slate-500">${esc(formatDate(plan.plan_date))}${plan.focus ? ` · ${esc(plan.focus)}` : ""}</div>${(plan.drills || []).length ? `<ul class="list-disc pl-4 mt-1 text-xs text-slate-700">${plan.drills.map(drill => `<li>${esc(drill)}</li>`).join("")}</ul>` : ""}</div>`).join("") || `<p class="text-xs text-slate-500">No plans yet.</p>`}</div>
        </div>

        <div>
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Equipment &amp; Jerseys</h3>
          <div class="flex justify-end mt-1">
            <button type="button" onclick="AdvancedFeatures.sendEquipmentReminders()" class="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-800 text-[11px] font-bold">Send overdue reminders</button>
          </div>
          <form onsubmit="AdvancedFeatures.saveEquipment(event)" class="grid sm:grid-cols-2 gap-2 mt-2">
            <input name="name" required maxlength="160" placeholder="Item name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="category" maxlength="80" placeholder="Category" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="size" maxlength="80" placeholder="Size" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="uniform_number" maxlength="40" placeholder="Uniform / asset #" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="condition" maxlength="120" placeholder="Condition" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="maintenance_due_on" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="replacement_cost" type="number" min="0" step="0.01" placeholder="Replacement cost" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="quantity" type="number" min="0" value="1" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="min_quantity" type="number" min="0" value="0" placeholder="Low-stock threshold" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="assigned_to" maxlength="200" placeholder="Assigned to" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="available">Available</option><option value="checked_out">Checked out</option><option value="maintenance">Maintenance</option><option value="retired">Retired</option></select>
            <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Add Equipment</button>
          </form>
          <div class="space-y-3 mt-3">${equipment.map(item => {
            const checkout = openCheckoutFor(item.id);
            return `<div class="rounded-xl border border-slate-200 p-3">
              <div class="flex items-start justify-between gap-2">
                <div><div class="font-bold text-sm">${esc(item.name)}</div><div class="text-[11px] text-slate-500">${esc(item.category || "")}${item.size ? ` · ${esc(item.size)}` : ""}${item.uniform_number ? ` · #${esc(item.uniform_number)}` : ""} · Qty ${item.quantity}${Number(item.min_quantity || 0) > 0 ? ` (low at ${item.min_quantity})` : ""} · ${esc(item.status)}${item.condition ? ` · ${esc(item.condition)}` : ""}${item.maintenance_due_on ? ` · service ${esc(formatDate(item.maintenance_due_on))}` : ""}${item.assigned_to ? ` · ${esc(item.assigned_to)}` : ""}</div></div>
                <button type="button" onclick="AdvancedFeatures.deleteEquipment('${esc(item.id)}')" class="text-xs text-rose-600">Delete</button>
              </div>
              <div class="flex flex-wrap items-center gap-2 mt-2">
                ${item.quantity > 0 ? `<button type="button" onclick="AdvancedFeatures.checkoutEquipment('${esc(item.id)}')" class="px-2 py-1 rounded-lg bg-christwood-blue text-white text-[10px] font-bold">Check out</button>` : ""}
                ${checkout ? `<button type="button" onclick="AdvancedFeatures.returnEquipment('${esc(checkout.id)}')" class="px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-bold">Return</button><span class="text-[10px] text-slate-500">with ${esc(checkout.assigned_to || checkout.assignee_email || "staff")}${checkout.due_at ? ` · due ${esc(formatDate(checkout.due_at))}` : ""}</span>` : ""}
                ${Number(item.quantity || 0) <= Number(item.min_quantity || 0) ? `<button type="button" onclick="AdvancedFeatures.requestEquipmentPurchase('${esc(item.id)}')" class="px-2 py-1 rounded-lg bg-amber-100 text-amber-800 text-[10px] font-bold">Request purchase</button>` : ""}
                <span class="text-[10px] text-slate-500">${damageReports.filter(report => report.equipment_id === item.id && report.status !== "closed").length ? `⚠ ${damageReports.filter(report => report.equipment_id === item.id && report.status !== "closed").length} open damage report(s)` : ""}${purchases.filter(request => request.equipment_id === item.id && !["received", "cancelled"].includes(request.status)).length ? ` · purchase ${esc(purchases.find(request => request.equipment_id === item.id && !["received", "cancelled"].includes(request.status))?.status || "")}` : ""}</span>
              </div>
              <details class="mt-2 rounded-lg border border-rose-200 bg-rose-50/50 p-2">
                <summary class="cursor-pointer text-[10px] font-bold uppercase text-rose-700">Report damage</summary>
                <form onsubmit="AdvancedFeatures.saveEquipmentDamage(event, '${esc(item.id)}', '${esc(teamId)}')" class="grid sm:grid-cols-2 gap-2 mt-2">
                  <input name="condition" maxlength="200" placeholder="Condition (torn, cracked...)" class="px-2 py-1.5 rounded-lg border border-slate-300 text-[11px]" />
                  <input name="replacement_cost" type="number" min="0" step="0.01" placeholder="Replacement cost" class="px-2 py-1.5 rounded-lg border border-slate-300 text-[11px]" />
                  <input name="photo" type="file" accept="image/*,application/pdf" class="sm:col-span-2 text-[11px]" />
                  <textarea name="notes" rows="2" maxlength="2000" placeholder="Damage notes" class="sm:col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 text-[11px]"></textarea>
                  <button type="submit" class="sm:col-span-2 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-[10px] font-bold">Save damage report</button>
                </form>
              </details>
            </div>`;
          }).join("") || `<p class="text-xs text-slate-500">No equipment yet.</p>`}</div>
        </div>
      </div>

      <div class="mt-6 rounded-xl border border-slate-200 p-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Student Team Page</h3>
        <p class="text-xs text-slate-600 mt-1">Choose what athletes see when they open this sport from My Sports, and post announcements that stay separate from team chat.</p>
        <form onsubmit="AdvancedFeatures.saveTeamPageSettings(event, '${esc(teamId)}')" class="mt-3 space-y-3">
          <label class="block text-[10px] font-bold uppercase text-slate-600">Page intro
            <textarea name="intro" rows="2" maxlength="1000" placeholder="A short welcome for athletes and families" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">${esc(teamPage.intro || "")}</textarea>
          </label>
          <div class="grid sm:grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <label class="flex items-start gap-2"><input type="checkbox" name="show_roster" ${teamPage.show_roster !== false ? "checked" : ""} class="rounded mt-0.5" /> Roster tab</label>
            <label class="flex items-start gap-2"><input type="checkbox" name="show_announcements" ${teamPage.show_announcements !== false ? "checked" : ""} class="rounded mt-0.5" /> Announcements tab</label>
            <label class="flex items-start gap-2"><input type="checkbox" name="show_schedule" ${teamPage.show_schedule !== false ? "checked" : ""} class="rounded mt-0.5" /> Schedule tab</label>
            <label class="flex items-start gap-2"><input type="checkbox" name="show_stats" ${teamPage.show_stats !== false ? "checked" : ""} class="rounded mt-0.5" /> Points &amp; stats tab</label>
          </div>
          <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save Team Page</button>
        </form>
        <div class="mt-5 border-t border-slate-200 pt-4">
          <h4 class="font-display text-base font-bold uppercase text-christwood-blue">Team announcements</h4>
          <form onsubmit="AdvancedFeatures.postTeamAnnouncement(event, '${esc(teamId)}')" class="mt-2 space-y-2">
            <input name="title" required maxlength="160" placeholder="Announcement title" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <textarea name="body" required rows="3" maxlength="4000" placeholder="What should athletes know?" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="flex items-center gap-2 text-xs font-bold text-slate-700"><input type="checkbox" name="pinned" class="rounded" /> Pin to top</label>
              <button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Post Announcement</button>
            </div>
          </form>
          <div class="mt-3 space-y-3">
            ${announcements.length ? announcements.map(item => `<div class="rounded-xl border border-slate-200 bg-white p-3">
              <div class="flex items-start justify-between gap-2">
                <div><div class="font-bold text-sm text-slate-900">${item.pinned ? `<span class="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">Pinned</span>` : ""}${esc(item.title)}</div>
                <div class="text-[10px] text-slate-500">${esc(item.posted_by_name || "Coach")} · ${esc(formatDate(item.published_at))}</div></div>
                <button type="button" onclick="AdvancedFeatures.deleteTeamAnnouncement('${esc(item.id)}', '${esc(teamId)}')" class="text-[10px] font-bold text-rose-600">Delete</button>
              </div>
              <p class="mt-1 text-xs text-slate-600 whitespace-pre-line">${esc(item.body)}</p>
            </div>`).join("") : `<p class="text-xs text-slate-500">No team announcements yet.</p>`}
          </div>
        </div>
      </div>

      <div class="mt-6 rounded-xl border border-sky-200 bg-sky-50 p-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Awards &amp; Recognition</h3>
        <p class="text-xs text-slate-600 mt-1">Awards, certificates, and Student Athlete of the Week selections are managed by the Athletic Director in the Awards section.</p>
      </div>
    `);
  }
  AF.renderTeamOpsPanel = renderTeamOpsPanel;

  AF.saveTeamPageSettings = async function (event, teamId) {
    event.preventDefault();
    if (!isAd() && !canManage(teamId)) return toast("You can only edit your assigned teams.", "error");
    const form = event.target;
    const payload = {
      team_id: teamId,
      intro: String(form.elements.intro?.value || "").trim().slice(0, 1000),
      show_roster: Boolean(form.elements.show_roster?.checked),
      show_announcements: Boolean(form.elements.show_announcements?.checked),
      show_schedule: Boolean(form.elements.show_schedule?.checked),
      show_stats: Boolean(form.elements.show_stats?.checked),
      updated_by: currentSession?.id || null,
      updated_at: new Date().toISOString()
    };
    const { error } = await supabaseClient.from("csw_team_pages").upsert(payload, { onConflict: "team_id" });
    if (error) return toast("Could not save the team page: " + error.message, "error");
    toast("Team page settings saved.", "success");
    renderTeamOpsPanel();
  };

  AF.postTeamAnnouncement = async function (event, teamId) {
    event.preventDefault();
    if (!isAd() && !canManage(teamId)) return toast("You can only post for your assigned teams.", "error");
    const form = event.target;
    const title = String(form.elements.title?.value || "").trim();
    const body = String(form.elements.body?.value || "").trim();
    if (!title || !body) return toast("Add a title and message.", "error");
    const { error } = await supabaseClient.from("csw_team_announcements").insert({
      team_id: teamId,
      title: title.slice(0, 160),
      body: body.slice(0, 4000),
      pinned: Boolean(form.elements.pinned?.checked),
      posted_by: currentSession?.id || null,
      posted_by_name: currentSession?.name || ""
    });
    if (error) return toast("Could not post the announcement: " + error.message, "error");
    toast("Announcement posted to the student team page.", "success");
    renderTeamOpsPanel();
  };

  AF.deleteTeamAnnouncement = async function (id, teamId) {
    if (!isAd() && !canManage(teamId)) return toast("You can only manage your assigned teams.", "error");
    if (typeof appConfirm === "function" && !(await appConfirm({
      title: "Delete announcement?",
      message: "Athletes will no longer see this announcement on the team page.",
      confirmLabel: "Delete",
      tone: "warning"
    }))) return;
    const { error } = await supabaseClient.from("csw_team_announcements").delete().eq("id", id);
    if (error) return toast("Could not delete the announcement: " + error.message, "error");
    toast("Announcement deleted.", "success");
    renderTeamOpsPanel();
  };

  AF.savePlayerStats = async function () {
    const teamId = $("af-ops-team")?.value;
    const team = teams().find(item => item.id === teamId);
    const template = statTemplateFor(teamId);
    const rows = (team?.roster || []).map(player => {
      const stats = {};
      template.forEach(item => {
        const value = $(`af-stat-${player.email}-${item.key}`)?.value;
        stats[item.key] = value === "" ? 0 : Number(value) || 0;
      });
      return {
        team_id: teamId,
        game_id: "",
        student_email: player.email,
        student_name: player.name,
        stats,
        updated_by: currentSession.id,
        updated_at: new Date().toISOString()
      };
    }).filter(row => row.student_email);
    if (!rows.length) return toast("No roster athletes to save.", "info");
    const { error } = await supabaseClient.from("csw_player_stats").upsert(rows, { onConflict: "team_id,game_id,student_email" });
    if (error) return toast("Could not save stats: " + error.message, "error");
    toast("Player stats saved.", "success");
  };

  AF.applyPracticeTemplate = function () {
    const key = $("af-practice-template")?.value;
    const form = $("af-practice-plan-form");
    if (!key || !form) return;
    const templates = {
      fundamentals: {
        title: "Fundamentals & footwork",
        focus: "Movement quality, first touch, and repeatable technique",
        drills: ["Dynamic warm-up", "Technique ladder", "Partner passing", "Small-sided game"],
        notes: "Keep reps short and correct. Finish with a competitive game."
      },
      gameprep: {
        title: "Game preparation",
        focus: "Shape, set pieces, and scouting reminders",
        drills: ["Activation", "Pattern play", "Set-piece rehearsal", "Walkthrough"],
        notes: "Confirm travel, uniform, and hydration plan."
      },
      recovery: {
        title: "Recovery & mobility",
        focus: "Low-impact movement and soft-tissue care",
        drills: ["Easy bike or jog", "Mobility circuit", "Stretching", "Breathing reset"],
        notes: "Keep intensity low. Check in with anyone carrying an injury."
      },
      conditioning: {
        title: "Conditioning circuit",
        focus: "Aerobic base and change-of-direction",
        drills: ["Warm-up", "Shuttle runs", "Cone agility", "Interval circuit", "Cool-down"],
        notes: "Adjust volume for athletes playing multiple sports."
      }
    };
    const template = templates[key];
    if (!template) return;
    form.elements.title.value = template.title;
    if (!form.elements.date.value) form.elements.date.value = new Date().toISOString().slice(0, 10);
    form.elements.focus.value = template.focus;
    form.elements.drills.value = template.drills.join("\n");
    form.elements.notes.value = template.notes;
    toast("Practice template loaded.", "success");
  };

  AF.savePracticePlan = async function (event) {
    event.preventDefault();
    const teamId = $("af-ops-team")?.value;
    const form = event.target;
    const drills = form.elements.drills.value.split("\n").map(item => item.trim()).filter(Boolean).slice(0, 40);
    const { error } = await supabaseClient.from("csw_practice_plans").insert({
      team_id: teamId,
      title: form.elements.title.value.trim(),
      plan_date: form.elements.date.value,
      focus: form.elements.focus.value.trim(),
      drills,
      notes: form.elements.notes.value.trim(),
      created_by: currentSession.id
    });
    if (error) return toast("Could not save practice plan: " + error.message, "error");
    form.reset();
    renderTeamOpsPanel();
  };

  AF.deletePracticePlan = async function (id) {
    if (!(await appConfirm({ title: "Delete practice plan?", message: "Delete this practice plan?", confirmLabel: "Delete" }))) return;
    await supabaseClient.from("csw_practice_plans").delete().eq("id", id);
    renderTeamOpsPanel();
  };

  AF.saveEquipment = async function (event) {
    event.preventDefault();
    const teamId = $("af-ops-team")?.value;
    const form = event.target;
    const { error } = await supabaseClient.from("csw_equipment").insert({
      team_id: teamId,
      name: form.elements.name.value.trim(),
      category: form.elements.category.value.trim(),
      size: form.elements.size.value.trim(),
      quantity: Number(form.elements.quantity.value) || 0,
      min_quantity: Number(form.elements.min_quantity.value) || 0,
      assigned_to: form.elements.assigned_to.value.trim(),
      status: form.elements.status.value,
      uniform_number: form.elements.uniform_number.value.trim(),
      condition: form.elements.condition.value.trim(),
      maintenance_due_on: form.elements.maintenance_due_on.value || null,
      replacement_cost_cents: form.elements.replacement_cost.value === "" ? null : Math.round(Number(form.elements.replacement_cost.value) * 100),
      updated_by: currentSession.id
    });
    if (error) return toast("Could not add equipment: " + error.message, "error");
    form.reset();
    renderTeamOpsPanel();
  };

  AF.deleteEquipment = async function (id) {
    if (!(await appConfirm({ title: "Delete equipment?", message: "Delete this equipment record and its checkout history?", confirmLabel: "Delete" }))) return;
    await supabaseClient.from("csw_equipment").delete().eq("id", id);
    renderTeamOpsPanel();
  };

  AF.togglePublicStats = function (enabled) {
    const teamId = $("af-ops-team")?.value;
    const team = teams().find(item => item.id === teamId);
    if (!team) return;
    team.publicStats = Boolean(enabled);
    persistState();
    toast(enabled ? "Public stat leaders enabled for this sport." : "Public stat leaders hidden.", "success");
  };

  AF.saveStatLabels = function () {
    const teamId = $("af-ops-team")?.value;
    const team = teams().find(item => item.id === teamId);
    if (!team) return;
    team.statLabels = statTemplateFor(teamId).map(item => ({
      key: item.key,
      label: $(`af-stat-label-${item.key}`)?.value.trim() || item.label
    }));
    persistState();
    toast("Public stat labels saved.", "success");
    renderTeamOpsPanel();
  };

  AF.checkoutEquipment = async function (id) {
    const assignedTo = await appPrompt({
      title: "Check out equipment",
      label: "Assigned to",
      placeholder: "Athlete or staff name",
      confirmLabel: "Next"
    });
    if (assignedTo === null) return;
    const assigneeEmail = await appPrompt({
      title: "Check out equipment",
      message: "Optional. Add an email to send overdue reminders.",
      label: "Assignee email",
      placeholder: "name@example.com",
      required: false,
      confirmLabel: "Next"
    });
    if (assigneeEmail === null) return;
    const dueDate = await appPrompt({
      title: "Check out equipment",
      message: "Optional return date in YYYY-MM-DD format.",
      label: "Due date",
      placeholder: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      required: false,
      confirmLabel: "Check out"
    });
    if (dueDate === null) return;
    let dueAt = null;
    if (dueDate) {
      const parsed = new Date(`${dueDate}T17:00:00`);
      if (Number.isNaN(parsed.getTime())) return toast("Use a due date like 2026-12-18.", "error");
      dueAt = parsed.toISOString();
    }
    const { error } = await supabaseClient.rpc("csw_checkout_equipment", {
      p_equipment_id: id,
      p_assigned_to: assignedTo,
      p_assignee_email: assigneeEmail || "",
      p_due_at: dueAt,
      p_notes: ""
    });
    if (error) return toast("Could not check out equipment: " + error.message, "error");
    toast("Equipment checked out.", "success");
    renderTeamOpsPanel();
  };

  AF.returnEquipment = async function (checkoutId) {
    const condition = await appPrompt({
      title: "Return equipment",
      message: "Optionally note the condition when it came back.",
      label: "Condition",
      required: false,
      confirmLabel: "Return"
    });
    if (condition === null) return;
    const { error } = await supabaseClient.rpc("csw_return_equipment", {
      p_checkout_id: checkoutId,
      p_condition: condition || "",
      p_notes: ""
    });
    if (error) return toast("Could not return equipment: " + error.message, "error");
    const returnStatus = /lost/i.test(condition || "") ? "lost" : /damag|broken|torn|crack|ripped/i.test(condition || "") ? "damaged" : "returned";
    await supabaseClient.from("csw_equipment_checkouts").update({ return_status: returnStatus }).eq("id", checkoutId);
    toast(returnStatus === "returned" ? "Equipment returned." : `Equipment returned and marked ${returnStatus}.`, "success");
    renderTeamOpsPanel();
  };

  AF.saveEquipmentDamage = async function (event, equipmentId, teamId) {
    event.preventDefault();
    const form = event.target;
    const file = form.elements.photo?.files?.[0];
    let photoPath = null;
    let photoName = "";
    if (file) {
      const safeName = String(file.name || "photo").replace(/[^A-Za-z0-9._-]/g, "-").slice(-120);
      photoPath = `${teamId}/${equipmentId}/${Date.now()}-${safeName}`;
      const upload = await supabaseClient.storage.from("equipment-damage").upload(photoPath, file, { upsert: false });
      if (upload.error) return toast("Could not upload the damage photo: " + upload.error.message, "error");
      photoName = file.name || safeName;
    }
    const { error } = await supabaseClient.from("csw_equipment_damage_reports").insert({
      equipment_id: equipmentId,
      team_id: teamId,
      reported_by: currentSession?.id || null,
      condition: form.elements.condition.value.trim().slice(0, 200),
      damage_notes: form.elements.notes.value.trim().slice(0, 2000),
      photo_path: photoPath,
      photo_name: photoName,
      replacement_cost_cents: form.elements.replacement_cost.value === "" ? null : Math.round(Number(form.elements.replacement_cost.value) * 100),
      status: "open"
    });
    if (error) return toast("Could not save the damage report: " + error.message, "error");
    toast("Damage report saved.", "success");
    renderTeamOpsPanel();
  };

  AF.requestEquipmentPurchase = async function (equipmentId) {
    const item = (state.teams || []).flatMap(team => team.equipment || []).find(row => row.id === equipmentId);
    const quantity = await appPrompt({
      title: "Request equipment purchase",
      message: "How many units should the Athletics office order?",
      label: "Quantity",
      placeholder: "1",
      confirmLabel: "Next"
    });
    if (quantity === null) return;
    const notes = await appPrompt({
      title: "Request equipment purchase",
      label: "Notes",
      required: false,
      confirmLabel: "Submit request"
    });
    if (notes === null) return;
    const teamId = $("af-ops-team")?.value || "";
    const equipmentRow = await supabaseClient.from("csw_equipment").select("id,team_id,name,replacement_cost_cents").eq("id", equipmentId).maybeSingle();
    if (equipmentRow.error || !equipmentRow.data) return toast("Could not find this equipment item.", "error");
    const { error } = await supabaseClient.from("csw_equipment_purchase_requests").insert({
      equipment_id: equipmentId,
      team_id: equipmentRow.data.team_id,
      item_name: equipmentRow.data.name,
      quantity: Math.max(1, Number(quantity) || 1),
      estimated_cost_cents: equipmentRow.data.replacement_cost_cents,
      status: "requested",
      notes: String(notes || "").slice(0, 2000),
      requested_by: currentSession?.id || null
    });
    if (error) return toast("Could not create the purchase request: " + error.message, "error");
    await supabaseClient.from("csw_equipment").update({ purchase_status: "requested" }).eq("id", equipmentId);
    toast("Purchase request created.", "success");
    renderTeamOpsPanel();
  };

  AF.sendEquipmentReminders = async function () {
    const teamId = $("af-ops-team")?.value;
    if (!teamId) return;
    const { data, error } = await supabaseClient.rpc("csw_send_equipment_overdue_reminders", { p_team_id: teamId });
    if (error) return toast("Could not send reminders: " + error.message, "error");
    toast(data ? `${data} overdue reminder(s) sent.` : "No overdue equipment needs a reminder.", "success");
  };

  // ---------- Awards, certificates, and student progress ----------
  async function loadAwardTypes() {
    const { data, error } = await supabaseClient
      .from("csw_award_types")
      .select("*")
      .eq("active", true)
      .order("is_custom", { ascending: true })
      .order("name", { ascending: true });
    if (error) {
      console.warn("Could not load award types:", error.message);
      return [];
    }
    return data || [];
  }

  function awardTemplateText(type, studentName, teamNameValue) {
    const template = type?.template_message || "Dear {student_name},\n\nCongratulations on receiving {award} for {team}.\n\n— Christwood Athletics";
    return template
      .replaceAll("{student_name}", studentName || "{student_name}")
      .replaceAll("{award}", type?.name || "this award")
      .replaceAll("{team}", teamNameValue || "your team");
  }

  AF.applyAwardTemplate = function ({ force = false } = {}) {
    const messageField = $("af-award-message");
    if (!messageField) return;
    const type = awardTypesCache.find(item => item.id === $("af-award-type")?.value);
    if (!type) return;
    const student = $("af-award-student")?.selectedOptions?.[0];
    const studentName = student?.dataset?.name || "";
    const teamId = $("af-awards-team")?.value || "";
    const rendered = awardTemplateText(type, studentName, teamName(teamId));
    if (force || !messageField.value.trim() || messageField.dataset.autoTemplate !== "false") {
      messageField.value = rendered;
      messageField.dataset.autoTemplate = "true";
      return;
    }
    messageField.value = messageField.value
      .replaceAll("{student_name}", studentName || "{student_name}")
      .replaceAll("{award}", type.name)
      .replaceAll("{team}", teamName(teamId));
  };

  async function renderAwardsPanel() {
    const target = $("admin-panel-awards");
    if (!target || !isAd()) return;
    const teamId = $("af-awards-team")?.value || selectedTeam();
    const team = teams().find(item => item.id === teamId);
    const roster = rosterFor(teamId).filter(player => player.email);
    const [types, awardsResult] = await Promise.all([
      loadAwardTypes(),
      teamId
        ? supabaseClient.from("csw_awards")
          .select("id,team_id,award_type_id,student_email,student_name,award,season,award_year,message,certificate_path,certificate_file_name,certificate_mime,sent_at,created_at")
          .eq("team_id", teamId)
          .order("award_year", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(200)
        : Promise.resolve({ data: [] })
    ]);
    awardTypesCache = types;
    let awards = awardsResult.data || [];
    if (awards.length) {
      const { data: noteRows } = await supabaseClient.rpc("csw_award_internal_notes", {
        p_award_ids: awards.map(award => award.id)
      });
      const notesById = new Map((noteRows || []).map(row => [row.award_id, row.internal_notes]));
      awards = awards.map(award => ({ ...award, notes: notesById.get(award.id) || "" }));
    }
    const relevantTypes = types.filter(type => !type.team_id || type.team_id === teamId);
    const selectedTypeId = $("af-award-type")?.value || "";
    const selectedStudent = $("af-award-student")?.value || "";
    target.innerHTML = panel("Awards & Certificates", "Only an Athletic Director can select Student Athlete of the Week and other awards. Send a certificate, add a message, and keep every award in Past rewards.", `
      <label class="text-xs font-bold uppercase text-slate-600">Sport
        <select id="af-awards-team" onchange="AdvancedFeatures.renderAwardsPanel()" class="block mt-1 px-3 py-2.5 rounded-xl border border-slate-300 text-sm">${teamOptions(false, teamId)}</select>
      </label>

      <div class="mt-5 grid lg:grid-cols-2 gap-4">
        <div>
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Send an award</h3>
          <form onsubmit="AdvancedFeatures.createAward(event)" class="space-y-3 mt-2">
            <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Award
              <select id="af-award-type" name="award_type_id" required onchange="AdvancedFeatures.applyAwardTemplate()" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
                <option value="">Choose an award</option>
                ${relevantTypes.map(type => `<option value="${esc(type.id)}" ${type.id === selectedTypeId ? "selected" : ""}>${esc(type.name)}${type.team_id ? "" : " · School-wide"}</option>`).join("")}
              </select>
            </label>
            <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Student
              <select id="af-award-student" name="student_email" required onchange="AdvancedFeatures.applyAwardTemplate()" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
                <option value="">Choose an athlete</option>
                ${roster.map(player => `<option value="${esc(player.email)}" data-name="${esc(player.name || player.email)}" ${String(player.email).toLowerCase() === String(selectedStudent).toLowerCase() ? "selected" : ""}>${esc(player.name || player.email)}${player.grade ? ` · Grade ${esc(player.grade)}` : ""}</option>`).join("")}
              </select>
            </label>
            ${roster.length ? "" : `<p class="text-[11px] text-amber-700">Add athletes to this team roster before sending an award.</p>`}
            <div class="grid grid-cols-2 gap-2">
              <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Season
                <input name="season" maxlength="80" value="${esc(team?.season || "")}" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              </label>
              <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Year
                <input name="year" type="number" min="1900" max="2200" value="${new Date().getFullYear()}" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              </label>
            </div>
            <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Certificate message
              <textarea id="af-award-message" name="message" rows="7" maxlength="4000" oninput="this.dataset.autoTemplate='false'" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" placeholder="Dear {student_name}, ..."></textarea>
            </label>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" onclick="AdvancedFeatures.applyAwardTemplate({ force: true })" class="px-3 py-1.5 rounded-lg bg-sky-100 text-christwood-blue text-xs font-bold">Use template</button>
              <span class="text-[11px] text-slate-500">Placeholders: {student_name}, {award}, {team}</span>
            </div>
            <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Internal notes (optional)
              <textarea name="notes" rows="2" maxlength="2000" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" placeholder="Private notes for the athletics office"></textarea>
            </label>
            <label class="block text-[11px] font-bold uppercase tracking-wider text-slate-600">Certificate file (optional)
              <input id="af-award-certificate" type="file" accept=".pdf,image/jpeg,image/png,image/webp" class="mt-1 block w-full text-xs text-slate-600" />
            </label>
            <p class="text-[11px] text-slate-500">PDF or image up to 5 MB. The award is saved to Past rewards and the student receives a portal notification.</p>
            <button type="submit" class="w-full px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">Save &amp; Send Award</button>
          </form>
        </div>

        <div>
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Create a custom award</h3>
          <p class="text-xs text-slate-500 mt-1">Add a school or program-specific award. It appears in the award picker for this sport.</p>
          <form onsubmit="AdvancedFeatures.saveAwardType(event)" class="space-y-2 mt-2">
            <input name="name" required maxlength="160" placeholder="Custom award name" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <textarea name="template" rows="5" maxlength="4000" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" placeholder="Dear {student_name}, congratulations on receiving {award} for {team}."></textarea>
            <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Create custom award</button>
          </form>

          <div class="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Award templates available</div>
            <div class="mt-2 flex flex-wrap gap-1.5">
              ${relevantTypes.map(type => `<span class="px-2 py-1 rounded-full ${type.is_custom ? "bg-violet-100 text-violet-800" : "bg-white text-slate-700 border border-slate-200"} text-[10px] font-bold">${esc(type.name)}</span>`).join("") || `<span class="text-[11px] text-slate-500">No award templates yet.</span>`}
            </div>
          </div>
        </div>
      </div>

      <div class="mt-7">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Past rewards</h3>
        <div class="space-y-2 mt-2">
          ${awards.length ? awards.map(award => `<div class="rounded-xl border border-slate-200 p-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">${esc(teamName(award.team_id))}</div>
                <div class="font-bold text-sm text-slate-900">${esc(award.student_name)} · ${esc(award.award)}</div>
                <div class="text-[11px] text-slate-500">${award.award_year}${award.season ? ` · ${esc(award.season)}` : ""}${award.sent_at ? ` · Sent ${esc(formatDateTime(award.sent_at))}` : " · Not sent"}</div>
                ${award.message ? `<p class="text-xs text-slate-600 mt-2 whitespace-pre-line">${esc(award.message)}</p>` : ""}
                ${award.notes ? `<p class="text-[11px] text-slate-500 mt-1">Internal: ${esc(award.notes)}</p>` : ""}
              </div>
              <div class="flex flex-wrap gap-2">
                ${award.certificate_path ? `<button type="button" onclick="AdvancedFeatures.openAwardCertificate('${esc(award.certificate_path)}')" class="px-3 py-1.5 rounded-lg bg-sky-100 text-christwood-blue text-xs font-bold">View certificate</button>` : ""}
                <button type="button" onclick="AdvancedFeatures.resendAward('${esc(award.id)}')" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">${award.sent_at ? "Resend" : "Send"}</button>
                <button type="button" onclick="AdvancedFeatures.deleteAwardRecord('${esc(award.id)}','${esc(award.certificate_path || "")}')" class="px-3 py-1.5 rounded-lg bg-rose-100 text-rose-700 text-xs font-bold">Delete</button>
              </div>
            </div>
          </div>`).join("") : `<p class="text-sm text-slate-500">No awards for this sport yet.</p>`}
        </div>
      </div>
    `);
    AF.applyAwardTemplate();
    await renderHonorsPanel();
    const honorsPanel = $("admin-panel-honors");
    const honorsCard = honorsPanel?.firstElementChild;
    if (honorsCard) {
      honorsCard.classList.add("mt-6");
      target.appendChild(honorsCard);
    }
  }
  AF.renderAwardsPanel = renderAwardsPanel;

  AF.saveAwardType = async function (event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can create awards.", "error");
    const form = event.target;
    const teamId = $("af-awards-team")?.value || "";
    const name = form.elements.name.value.trim();
    const template = form.elements.template.value.trim();
    if (!name) return toast("Add a custom award name.", "error");
    const { data, error } = await supabaseClient.from("csw_award_types").insert({
      team_id: teamId || null,
      name,
      description: "Custom award",
      template_message: template,
      is_custom: true,
      created_by: currentSession.id
    }).select("*").single();
    if (error) return toast("Could not create the custom award: " + error.message, "error");
    form.reset();
    await renderAwardsPanel();
    if ($("af-award-type")) {
      $("af-award-type").value = data.id;
      AF.applyAwardTemplate({ force: true });
    }
    toast("Custom award created.", "success");
  };

  AF.createAward = async function (event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can send awards.", "error");
    const form = event.target;
    const teamId = $("af-awards-team")?.value || "";
    const type = awardTypesCache.find(item => item.id === $("af-award-type")?.value);
    const student = $("af-award-student")?.selectedOptions?.[0];
    const studentEmail = String(student?.value || "").trim().toLowerCase();
    const studentName = student?.dataset?.name || "";
    if (!teamId || !type) return toast("Choose a sport and an award.", "error");
    if (!studentEmail) return toast("Choose an athlete.", "error");
    const awardYear = Number(form.elements.year.value) || new Date().getFullYear();
    if (awardYear < 1900 || awardYear > 2200) return toast("Choose a valid award year.", "error");
    const message = form.elements.message.value.trim();
    if (message.length > 4000) return toast("Keep the certificate message under 4,000 characters.", "error");

    const { data: award, error } = await supabaseClient.from("csw_awards").insert({
      team_id: teamId,
      award_type_id: type.id,
      student_email: studentEmail,
      student_name: studentName || studentEmail,
      award: type.name,
      season: form.elements.season.value.trim(),
      award_year: awardYear,
      notes: form.elements.notes.value.trim(),
      message,
      created_by: currentSession.id
    }).select("id,team_id,award_type_id,student_email,student_name,award,season,award_year,message,certificate_path,certificate_file_name,certificate_mime,sent_at,created_at").single();
    if (error) return toast("Could not save the award: " + error.message, "error");

    const file = $("af-award-certificate")?.files?.[0];
    if (file) {
      const allowed = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
      if (!allowed.has(file.type)) {
        await supabaseClient.from("csw_awards").delete().eq("id", award.id);
        return toast("Upload a PDF, JPEG, PNG, or WebP certificate.", "error");
      }
      if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
        await supabaseClient.from("csw_awards").delete().eq("id", award.id);
        return toast("Choose a certificate file smaller than 5 MB.", "error");
      }
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "certificate";
      const path = `${award.id}/${crypto.randomUUID()}-${safeName}`;
      const upload = await supabaseClient.storage.from("award-certificates").upload(path, file, {
        contentType: file.type,
        upsert: false
      });
      if (upload.error) {
        await supabaseClient.from("csw_awards").delete().eq("id", award.id);
        return toast("Could not upload the certificate: " + upload.error.message, "error");
      }
      const { error: updateError } = await supabaseClient.from("csw_awards").update({
        certificate_path: path,
        certificate_file_name: file.name.slice(0, 255),
        certificate_mime: file.type
      }).eq("id", award.id);
      if (updateError) {
        await supabaseClient.storage.from("award-certificates").remove([path]);
        await supabaseClient.from("csw_awards").delete().eq("id", award.id);
        return toast("Could not attach the certificate: " + updateError.message, "error");
      }
    }

    const { data: sendData, error: sendError } = await supabaseClient.rpc("csw_send_award_notification", {
      p_award_id: award.id
    });
    if (sendError) {
      toast("Award saved, but the notification could not be sent: " + sendError.message, "error");
    } else if (sendData?.notified) {
      toast("Award sent and the student was notified.", "success");
    } else {
      toast("Award saved. The student has no portal profile to notify.", "info");
    }
    form.reset();
    await renderAwardsPanel();
  };

  AF.openAwardCertificate = function (path) {
    if (!path) return;
    window.open(publicStorageUrl("award-certificates", path), "_blank", "noopener");
  };

  AF.resendAward = async function (id) {
    const { data, error } = await supabaseClient.rpc("csw_send_award_notification", { p_award_id: id });
    if (error) return toast("Could not send the award: " + error.message, "error");
    toast(data?.notified ? "Award notification sent." : "Award marked as sent. The student has no portal profile.", "success");
    await renderAwardsPanel();
  };

  AF.deleteAwardRecord = async function (id, certificatePath = "") {
    if (!(await appConfirm({ title: "Delete award?", message: "Delete this award and its certificate record?", confirmLabel: "Delete" }))) return;
    if (certificatePath) await supabaseClient.storage.from("award-certificates").remove([certificatePath]);
    const { error } = await supabaseClient.from("csw_awards").delete().eq("id", id);
    if (error) return toast("Could not delete the award: " + error.message, "error");
    await renderAwardsPanel();
  };

  async function renderProgressPanel() {
    const target = $("admin-panel-progress");
    if (!target) return;
    if (!isStaff()) return;
    const allowedTeams = staffTeams();
    if (!allowedTeams.length) {
      target.innerHTML = panel("Student Progress", "Track performance, notes, and checklist progress for your teams.", `<p class="text-sm text-slate-500">You do not have an assigned team yet. Ask an Athletic Director to assign one.</p>`);
      return;
    }
    const previousTeam = $("af-progress-team")?.value || "";
    const teamId = allowedTeams.some(team => team.id === previousTeam) ? previousTeam : allowedTeams[0].id;
    const team = teams().find(item => item.id === teamId);
    const roster = rosterFor(teamId).filter(player => player.email);
    const [notesResult, checklistsResult] = await Promise.all([
      supabaseClient.from("csw_progress_notes")
        .select("*")
        .eq("team_id", teamId)
        .order("created_at", { ascending: false })
        .limit(300),
      supabaseClient.from("csw_progress_checklists")
        .select("*")
        .eq("team_id", teamId)
        .order("created_at", { ascending: false })
    ]);
    const notes = notesResult.data || [];
    const checklists = checklistsResult.data || [];
    let marks = [];
    if (checklists.length) {
      const { data } = await supabaseClient.from("csw_progress_checklist_marks")
        .select("*")
        .in("checklist_id", checklists.map(checklist => checklist.id));
      marks = data || [];
    }
    const latestNoteFor = email => notes.find(note => String(note.student_email).toLowerCase() === String(email).toLowerCase());
    const markFor = (checklistId, email, itemKey) => marks.find(mark =>
      mark.checklist_id === checklistId
      && String(mark.student_email).toLowerCase() === String(email).toLowerCase()
      && mark.item_key === itemKey
    );
    const doneFor = (checklist, email) => (checklist.items || []).filter(item => markFor(checklist.id, email, item.key)?.done).length;

    target.innerHTML = panel("Student Progress", "Private notes, current status, and checklist progress for coaches and ADs. Coaches only see students on their assigned teams.", `
      <label class="text-xs font-bold uppercase text-slate-600">Team
        <select id="af-progress-team" onchange="AdvancedFeatures.renderProgressPanel()" class="block mt-1 px-3 py-2.5 rounded-xl border border-slate-300 text-sm">${staffTeamOptions(teamId)}</select>
      </label>

      ${roster.length ? `<div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-3 mt-4">
        ${roster.map(player => {
          const latest = latestNoteFor(player.email);
          const status = latest?.status || "on_track";
          const checklistSummary = checklists.map(checklist => `${checklist.title}: ${doneFor(checklist, player.email)}/${(checklist.items || []).length}`).join(" · ");
          return `<div class="rounded-xl border border-slate-200 p-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="font-bold text-sm text-slate-900 truncate">${esc(player.name || player.email)}</div>
                <div class="text-[10px] text-slate-500 truncate">${esc(player.email)}${player.grade ? ` · Grade ${esc(player.grade)}` : ""}</div>
              </div>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${progressStatusClasses[status] || progressStatusClasses.on_track}">${esc(progressStatuses[status] || "On track")}</span>
            </div>
            <p class="text-xs text-slate-600 mt-2 line-clamp-2">${latest ? esc(latest.note) : "No progress notes yet."}</p>
            ${checklistSummary ? `<div class="text-[10px] text-slate-500 mt-2">${esc(checklistSummary)}</div>` : ""}
          </div>`;
        }).join("")}
      </div>` : `<p class="text-sm text-slate-500 mt-4">Add athletes to this team roster before tracking progress.</p>`}

      <div class="mt-6 grid lg:grid-cols-2 gap-4">
        <div>
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Add a progress note</h3>
          <form onsubmit="AdvancedFeatures.saveProgressNote(event)" class="space-y-2 mt-2">
            <select name="student_email" required class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
              <option value="">Choose an athlete</option>
              ${roster.map(player => `<option value="${esc(player.email)}" data-name="${esc(player.name || player.email)}">${esc(player.name || player.email)}</option>`).join("")}
            </select>
            <div class="grid grid-cols-2 gap-2">
              <select name="category" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">
                ${Object.entries(progressCategories).map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join("")}
              </select>
              <select name="status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">
                ${Object.entries(progressStatuses).map(([value, label]) => `<option value="${esc(value)}" ${value === "on_track" ? "selected" : ""}>${esc(label)}</option>`).join("")}
              </select>
            </div>
            <textarea name="note" required maxlength="4000" rows="3" placeholder="What did you observe? Add a private note for coaches and ADs." class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save note</button>
          </form>

          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mt-6">Recent notes</h3>
          <div class="space-y-2 mt-2">
            ${notes.length ? notes.map(note => `<div class="rounded-xl border border-slate-200 p-3">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <div class="font-bold text-xs text-slate-900">${esc(note.student_name || note.student_email)}</div>
                  <div class="text-[10px] text-slate-500">${esc(progressCategories[note.category] || note.category)} · ${esc(formatDateTime(note.created_at))}</div>
                </div>
                <button type="button" onclick="AdvancedFeatures.deleteProgressNote('${esc(note.id)}')" class="text-[11px] font-bold text-rose-600">Delete</button>
              </div>
              <p class="text-xs text-slate-700 mt-1 whitespace-pre-line">${esc(note.note)}</p>
              <span class="inline-block mt-2 px-2 py-0.5 rounded-full text-[10px] font-bold ${progressStatusClasses[note.status] || progressStatusClasses.on_track}">${esc(progressStatuses[note.status] || "On track")}</span>
            </div>`).join("") : `<p class="text-xs text-slate-500">No progress notes yet.</p>`}
          </div>
        </div>

        <div>
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Add a checklist</h3>
          <form onsubmit="AdvancedFeatures.saveProgressChecklist(event)" class="space-y-2 mt-2">
            <input name="title" required maxlength="160" placeholder="Checklist title" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <textarea name="description" rows="2" maxlength="2000" placeholder="What is this checklist for?" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <textarea name="items" required rows="5" placeholder="One item per line. Example: Attends every practice; Completes warm-up" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Create checklist</button>
          </form>

          <div class="space-y-2 mt-4">
            ${checklists.length ? checklists.map(checklist => `<div class="rounded-xl border border-slate-200 p-3">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <div class="font-bold text-sm text-slate-900">${esc(checklist.title)}</div>
                  <div class="text-[10px] text-slate-500">${(checklist.items || []).length} item(s)${checklist.description ? ` · ${esc(checklist.description)}` : ""}</div>
                </div>
                <button type="button" onclick="AdvancedFeatures.deleteProgressChecklist('${esc(checklist.id)}')" class="text-[11px] font-bold text-rose-600">Delete</button>
              </div>
            </div>`).join("") : `<p class="text-xs text-slate-500">No checklists yet.</p>`}
          </div>
        </div>
      </div>

      <div class="mt-7">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Checklist progress</h3>
        ${checklists.length ? checklists.map(checklist => `<div class="mt-4 rounded-xl border border-slate-200 p-3">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="font-bold text-sm text-slate-900">${esc(checklist.title)}</div>
              ${checklist.description ? `<div class="text-[11px] text-slate-500">${esc(checklist.description)}</div>` : ""}
            </div>
          </div>
          <div class="overflow-x-auto mt-3">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Athlete</th>${(checklist.items || []).map(item => `<th class="p-2">${esc(item.label)}</th>`).join("")}<th class="p-2">Done</th></tr></thead>
              <tbody class="divide-y divide-slate-200">
                ${roster.length ? roster.map(player => {
                  const done = doneFor(checklist, player.email);
                  const total = (checklist.items || []).length;
                  return `<tr>
                    <td class="p-2"><div class="font-bold">${esc(player.name || player.email)}</div><div class="text-[10px] text-slate-500">${esc(player.email)}</div></td>
                    ${(checklist.items || []).map(item => `<td class="p-2 text-center"><input type="checkbox" ${markFor(checklist.id, player.email, item.key)?.done ? "checked" : ""} onchange="AdvancedFeatures.toggleProgressMark('${esc(checklist.id)}','${esc(player.email)}','${esc(item.key)}', this)" class="rounded" aria-label="${esc(player.name || player.email)}: ${esc(item.label)}" /></td>`).join("")}
                    <td class="p-2 font-bold ${done === total ? "text-emerald-700" : "text-slate-600"}">${done}/${total}</td>
                  </tr>`;
                }).join("") : `<tr><td colspan="${(checklist.items || []).length + 2}" class="p-3 text-slate-500">Add athletes to the roster first.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>`).join("") : `<p class="text-sm text-slate-500 mt-2">Create a checklist to start tracking progress.</p>`}
      </div>
    `);
  }
  AF.renderProgressPanel = renderProgressPanel;

  AF.saveProgressNote = async function (event) {
    event.preventDefault();
    if (!isStaff()) return toast("Only coaches and ADs can track student progress.", "error");
    const form = event.target;
    const teamId = $("af-progress-team")?.value;
    const student = form.elements.student_email.selectedOptions?.[0];
    const email = String(student?.value || "").trim().toLowerCase();
    const name = student?.dataset?.name || "";
    if (!teamId || !email) return toast("Choose a team and an athlete.", "error");
    const { error } = await supabaseClient.rpc("csw_save_progress_note", {
      p_team_id: teamId,
      p_student_email: email,
      p_student_name: name,
      p_category: form.elements.category.value,
      p_status: form.elements.status.value,
      p_note: form.elements.note.value.trim()
    });
    if (error) return toast("Could not save the progress note: " + error.message, "error");
    form.reset();
    await renderProgressPanel();
    toast("Progress note saved.", "success");
  };

  AF.deleteProgressNote = async function (id) {
    if (!(await appConfirm({ title: "Delete progress note?", message: "Delete this private progress note?", confirmLabel: "Delete" }))) return;
    const { error } = await supabaseClient.rpc("csw_delete_progress_note", { p_note_id: id });
    if (error) return toast("Could not delete the note: " + error.message, "error");
    await renderProgressPanel();
  };

  AF.saveProgressChecklist = async function (event) {
    event.preventDefault();
    if (!isStaff()) return toast("Only coaches and ADs can manage checklists.", "error");
    const form = event.target;
    const teamId = $("af-progress-team")?.value;
    const items = form.elements.items.value.split("\n").map(line => line.trim()).filter(Boolean).slice(0, 50)
      .map((label, index) => ({ key: `item_${index + 1}`, label: label.slice(0, 200) }));
    if (!teamId || !items.length) return toast("Choose a team and add at least one checklist item.", "error");
    const { error } = await supabaseClient.rpc("csw_save_progress_checklist", {
      p_checklist_id: null,
      p_team_id: teamId,
      p_title: form.elements.title.value.trim(),
      p_description: form.elements.description.value.trim(),
      p_items: items
    });
    if (error) return toast("Could not create the checklist: " + error.message, "error");
    form.reset();
    await renderProgressPanel();
    toast("Checklist created.", "success");
  };

  AF.deleteProgressChecklist = async function (id) {
    if (!(await appConfirm({ title: "Delete checklist?", message: "Delete this checklist and all of its student progress?", confirmLabel: "Delete" }))) return;
    const { error } = await supabaseClient.rpc("csw_delete_progress_checklist", { p_checklist_id: id });
    if (error) return toast("Could not delete the checklist: " + error.message, "error");
    await renderProgressPanel();
  };

  AF.toggleProgressMark = async function (checklistId, email, itemKey, input) {
    const { error } = await supabaseClient.rpc("csw_set_progress_mark", {
      p_checklist_id: checklistId,
      p_student_email: email,
      p_item_key: itemKey,
      p_done: Boolean(input?.checked),
      p_note: ""
    });
    if (error) {
      if (input) input.checked = !input.checked;
      return toast("Could not update checklist progress: " + error.message, "error");
    }
    await renderProgressPanel();
  };

  async function renderAvailabilityPanel() {
    const target = $("admin-panel-availability");
    if (!target || !supabaseClient) return;
    target.innerHTML = panel("Game & Practice Availability", "Family RSVPs for upcoming contests and practices. Responses save as soon as a family taps a button.", `<p class="text-sm text-slate-500">Loading availability...</p>`);
    const { data, error } = await supabaseClient
      .from("csw_event_availability")
      .select("event_type,event_id,team_id,student_email,student_name,status,note,updated_at")
      .order("updated_at", { ascending: false })
      .limit(1000);
    if (error) {
      target.innerHTML = panel("Game & Practice Availability", "Family RSVPs for upcoming contests and practices.", `<p class="text-sm text-rose-700">Could not load availability: ${esc(error.message)}</p>`);
      return;
    }
    const rows = (data || []).filter(row => canManage(row.team_id));
    const events = new Map();
    rows.forEach(row => {
      const key = `${row.event_type}:${row.event_id}`;
      if (!events.has(key)) events.set(key, { type: row.event_type, id: row.event_id, teamId: row.team_id, rows: [] });
      events.get(key).rows.push(row);
    });
    const eventLabel = event => {
      if (event.type === "game") {
        const game = (state.games || []).find(row => String(row.id) === String(event.id));
        return game ? `${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "Contest"} · ${formatDate(game.date)}` : "Contest";
      }
      const practice = (state.practices || []).find(row => String(row.id) === String(event.id));
      return practice ? `Practice · ${formatDate(practice.date)}${practice.time ? ` · ${practice.time}` : ""}` : "Practice";
    };
    const groups = [...events.values()].sort((left, right) => String(right.rows[0]?.updated_at || "").localeCompare(String(left.rows[0]?.updated_at || "")));
    target.innerHTML = panel("Game & Practice Availability", "Family RSVPs for upcoming contests and practices. Responses save as soon as a family taps a button.", `
      <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div class="flex flex-wrap gap-2 text-[10px] font-bold">
          <span class="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-800">${rows.filter(row => row.status === "available").length} available</span>
          <span class="rounded-full bg-rose-100 px-2.5 py-1 text-rose-800">${rows.filter(row => row.status === "unavailable").length} unavailable</span>
          <span class="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800">${rows.filter(row => row.status === "late").length} late</span>
        </div>
        <button type="button" onclick="AdvancedFeatures.renderAvailabilityPanel()" class="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">Refresh</button>
      </div>
      <div class="space-y-3">
        ${groups.length ? groups.map(event => `<div class="rounded-xl border border-slate-200 p-4">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div><div class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">${esc(teamName(event.teamId))} · ${event.type === "game" ? "Contest" : "Practice"}</div><div class="font-bold text-slate-900">${esc(eventLabel(event))}</div></div>
            <div class="flex flex-wrap gap-1 text-[10px] font-bold">
              <span class="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">${event.rows.filter(row => row.status === "available").length} available</span>
              <span class="rounded-full bg-rose-100 px-2 py-0.5 text-rose-800">${event.rows.filter(row => row.status === "unavailable").length} unavailable</span>
              <span class="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">${event.rows.filter(row => row.status === "late").length} late</span>
            </div>
          </div>
          <div class="mt-2 divide-y divide-slate-100">
            ${event.rows.map(row => `<div class="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs"><div><span class="font-bold text-slate-800">${esc(row.student_name || row.student_email)}</span>${row.note ? `<span class="text-slate-500"> · ${esc(row.note)}</span>` : ""}</div><span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${row.status === "available" ? "bg-emerald-100 text-emerald-800" : row.status === "unavailable" ? "bg-rose-100 text-rose-800" : row.status === "late" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}">${esc(row.status)}</span></div>`).join("")}
          </div>
        </div>`).join("") : `<p class="text-sm text-slate-500">No family availability responses yet.</p>`}
      </div>
    `);
  }
  AF.renderAvailabilityPanel = renderAvailabilityPanel;

  // ---------- Volunteers and transport ----------
  async function renderVolunteersPanel() {
    const target = $("admin-panel-volunteers");
    if (!target) return;
    const [eventsResult, signupsResult] = await Promise.all([
      supabaseClient.from("csw_volunteer_events").select("*").order("event_date", { ascending: false }).limit(100),
      supabaseClient.from("csw_volunteer_signups").select("*").order("created_at", { ascending: false }).limit(500)
    ]);
    const events = (eventsResult.data || []).filter(event => canManage(event.team_id));
    const signups = (signupsResult.data || []).filter(signup => canManage(signup.team_id));
    const eventById = new Map(events.map(event => [String(event.id), event]));
    const proofs = new Map();
    signups.forEach(signup => {
      const hours = Number(signup.hours || 0);
      const key = String(signup.email || signup.name || "").trim().toLowerCase();
      if (!key || hours <= 0) return;
      const event = eventById.get(String(signup.event_id));
      const entry = proofs.get(key) || {
        volunteerName: signup.name || signup.email || "Volunteer",
        volunteerEmail: signup.email || "",
        totalHours: 0,
        rows: []
      };
      entry.totalHours += hours;
      entry.rows.push({
        eventDate: event?.event_date || "",
        eventTitle: event?.title || "Volunteer event",
        role: signup.role || "",
        hours
      });
      proofs.set(key, entry);
    });
    volunteerProofData = proofs;
    volunteerProofKeys = [...proofs.keys()];
    const proofRows = volunteerProofKeys.map((key, index) => {
      const proof = proofs.get(key);
      return `<tr>
        <td class="p-2"><div class="font-bold text-slate-900">${esc(proof.volunteerName)}</div><div class="text-[10px] text-slate-500">${esc(proof.volunteerEmail || "No email on file")}</div></td>
        <td class="p-2 text-[11px] text-slate-600">${proof.rows.length} shift${proof.rows.length === 1 ? "" : "s"}</td>
        <td class="p-2 font-bold text-christwood-blue">${Number(proof.totalHours).toFixed(2)}</td>
        <td class="p-2"><div class="flex flex-wrap gap-1">
          <button type="button" onclick="AdvancedFeatures.downloadVolunteerProof(${index})" class="rounded-lg bg-christwood-blue px-2 py-1 text-[10px] font-bold text-white">Download PDF</button>
          <button type="button" onclick="AdvancedFeatures.sendVolunteerProof(${index})" class="rounded-lg bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800">Send PDF</button>
        </div></td>
      </tr>`;
    }).join("");
    target.innerHTML = panel("Volunteers & Transport", "Post snack, gate, carpool, and travel needs. Confirm signups, send reminders, and record volunteer hours.", `
      <div class="flex justify-end mb-2">
        <button type="button" onclick="AdvancedFeatures.exportVolunteerHours()" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700">Export volunteer hours CSV</button>
      </div>
      <form onsubmit="AdvancedFeatures.saveVolunteerEvent(event)" class="grid sm:grid-cols-6 gap-2">
        <select name="team_id" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${teamOptions()}</select>
        <input name="title" required maxlength="160" placeholder="Event title" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="date" type="date" required min="${new Date().toISOString().slice(0, 10)}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="location" maxlength="500" placeholder="Location" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="roles" maxlength="500" placeholder="Roles, comma separated" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="notes" maxlength="2000" placeholder="Notes" class="sm:col-span-5 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Post Event</button>
      </form>
      ${proofs.size ? `<div class="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div><h3 class="font-display text-base font-bold uppercase text-christwood-blue">Volunteer proof letters</h3><p class="mt-1 text-[11px] text-slate-600">After you save hours, download a signed PDF for each volunteer or send it from a phone with the share sheet.</p></div>
          <span class="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-800">${proofs.size} volunteer${proofs.size === 1 ? "" : "s"}</span>
        </div>
        <div class="mt-3 overflow-x-auto" tabindex="0" role="region" aria-label="Volunteer proof letters">
          <table class="w-full min-w-[560px] text-left text-xs">
            <thead class="bg-emerald-100/70 text-[10px] uppercase tracking-wider text-emerald-900"><tr><th class="p-2">Volunteer</th><th class="p-2">Shifts</th><th class="p-2">Hours</th><th class="p-2">Proof</th></tr></thead>
            <tbody class="divide-y divide-emerald-100">${proofRows}</tbody>
          </table>
        </div>
      </div>` : ""}
      <div class="space-y-3 mt-5">
        ${events.length ? events.map(event => {
          const eventSignups = signups.filter(signup => signup.event_id === event.id);
          return `<div class="rounded-xl border border-slate-200 p-4">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div><div class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">${esc(teamName(event.team_id))}</div><div class="font-bold text-slate-900">${esc(event.title)}</div><div class="text-[11px] text-slate-500">${esc(formatDate(event.event_date))}${event.location ? ` · ${esc(event.location)}` : ""}</div></div>
              <div class="flex items-center gap-3">
                <button type="button" onclick="HealthGameday.openVolunteerCheckin('${esc(event.id)}')" class="text-xs font-bold text-christwood-blue">Check-in QR</button>
                <button type="button" onclick="AdvancedFeatures.deleteVolunteerEvent('${esc(event.id)}')" class="text-xs text-rose-600">Delete</button>
              </div>
            </div>
            <div class="mt-3 space-y-2">
              ${eventSignups.length ? eventSignups.map(signup => `<div class="rounded-lg bg-slate-50 p-2 space-y-2 text-xs">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div><span class="font-bold">${esc(signup.name)}</span> · ${esc(signup.email)}${signup.phone ? ` · ${esc(signup.phone)}` : ""}${signup.role ? ` · ${esc(signup.role)}` : ""}</div>
                  <div class="flex items-center gap-2">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${signup.status === "confirmed" ? "bg-emerald-100 text-emerald-800" : signup.status === "declined" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"}">${esc(signup.status)}</span>
                    <button type="button" onclick="AdvancedFeatures.setVolunteerSignupStatus('${esc(signup.id)}', 'confirmed')" class="text-emerald-700 font-bold">Confirm</button>
                    <button type="button" onclick="AdvancedFeatures.setVolunteerSignupStatus('${esc(signup.id)}', 'declined')" class="text-rose-600 font-bold">Decline</button>
                  </div>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <label class="flex items-center gap-1 font-bold text-slate-600">Hours
                    <input id="vol-hours-${esc(signup.id)}" type="number" min="0" max="1000" step="0.25" value="${Number(signup.hours || 0)}" class="w-20 rounded-lg border border-slate-300 px-2 py-1 text-xs font-normal" />
                  </label>
                  <button type="button" onclick="AdvancedFeatures.saveVolunteerHours('${esc(signup.id)}')" class="px-2 py-1 rounded-lg bg-christwood-blue text-white text-[10px] font-bold">Save hours</button>
                  <select onchange="AdvancedFeatures.setVolunteerClearance('${esc(signup.id)}', this.value)" class="px-2 py-1 rounded-lg border border-slate-300 text-[10px] font-bold">
                    ${["not_required", "pending", "verified", "rejected", "expired"].map(status => `<option value="${status}" ${(signup.clearance_status || "not_required") === status ? "selected" : ""}>${esc(status.replace(/_/g, " "))}</option>`).join("")}
                  </select>
                  <label class="flex items-center gap-1 text-[10px] font-bold text-slate-600"><input type="checkbox" ${signup.training_completed ? "checked" : ""} onchange="AdvancedFeatures.setVolunteerTraining('${esc(signup.id)}', this.checked)" class="rounded" /> Training</label>
                  <label class="flex items-center gap-1 text-[10px] font-bold text-slate-600">Expires
                    <input id="vol-expiry-${esc(signup.id)}" type="date" value="${esc(signup.clearance_expires_on || "")}" class="rounded-lg border border-slate-300 px-2 py-1 text-xs font-normal" />
                  </label>
                  <input id="vol-availability-${esc(signup.id)}" maxlength="500" value="${esc(signup.availability || "")}" placeholder="Availability" class="w-36 rounded-lg border border-slate-300 px-2 py-1 text-xs" />
                  <input id="vol-doc-${esc(signup.id)}" type="file" accept="application/pdf,image/*" class="max-w-[12rem] text-[10px]" />
                  <button type="button" onclick="AdvancedFeatures.saveVolunteerClearanceDetails('${esc(signup.id)}', '${esc(signup.team_id)}')" class="px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-bold">Save clearance</button>
                  <button type="button" onclick="AdvancedFeatures.sendVolunteerReminder('${esc(signup.id)}', '${esc(signup.team_id)}', '${esc(signup.email)}', '${esc(event.title)}', '${esc(formatDate(event.event_date))}')" class="px-2 py-1 rounded-lg bg-sky-100 text-christwood-blue text-[10px] font-bold">${signup.reminder_sent_at ? "Remind again" : "Send reminder"}</button>
                  ${Number(signup.hours || 0) > 0 ? `<span class="text-[10px] font-bold text-emerald-700">Completed</span>` : ""}
                </div>
              </div>`).join("") : `<p class="text-[11px] text-slate-500">No signups yet.</p>`}
            </div>
          </div>`;
        }).join("") : `<p class="text-sm text-slate-500">No volunteer events posted.</p>`}
      </div>
    `);
  }
  AF.renderVolunteersPanel = renderVolunteersPanel;

  AF.saveVolunteerEvent = async function (event) {
    event.preventDefault();
    const form = event.target;
    const roles = form.elements.roles.value.split(",").map(item => item.trim()).filter(Boolean).slice(0, 20);
    const { error } = await supabaseClient.from("csw_volunteer_events").insert({
      team_id: form.elements.team_id.value,
      title: form.elements.title.value.trim(),
      event_date: form.elements.date.value,
      location: form.elements.location.value.trim(),
      roles,
      notes: form.elements.notes.value.trim(),
      created_by: currentSession.id
    });
    if (error) return toast("Could not post volunteer event: " + error.message, "error");
    form.reset();
    await renderVolunteersPanel();
    await AF.loadPublicExtras(true);
  };

  AF.setVolunteerSignupStatus = async function (id, status) {
    const { error } = await supabaseClient.from("csw_volunteer_signups").update({ status }).eq("id", id);
    if (error) return toast("Could not update signup: " + error.message, "error");
    renderVolunteersPanel();
  };

  AF.saveVolunteerClearanceDetails = async function (id, teamId) {
    const expiry = $(`vol-expiry-${id}`)?.value || null;
    const availability = $(`vol-availability-${id}`)?.value.trim() || "";
    const file = $(`vol-doc-${id}`)?.files?.[0];
    const patch = { clearance_expires_on: expiry, availability, clearance_notes: "" };
    if (file) {
      const safeName = String(file.name || "clearance").replace(/[^A-Za-z0-9._-]/g, "-").slice(-120);
      const path = `${teamId}/${id}/${Date.now()}-${safeName}`;
      const upload = await supabaseClient.storage.from("volunteer-clearances").upload(path, file, { upsert: false });
      if (upload.error) return toast("Could not upload the clearance document: " + upload.error.message, "error");
      patch.clearance_document_path = path;
      patch.clearance_document_name = file.name || safeName;
    }
    const { error } = await supabaseClient.from("csw_volunteer_signups").update(patch).eq("id", id);
    if (error) return toast("Could not save volunteer clearance: " + error.message, "error");
    toast("Volunteer clearance details saved.", "success");
    renderVolunteersPanel();
  };

  AF.setVolunteerClearance = async function (id, status) {
    const { error } = await supabaseClient.from("csw_volunteer_signups").update({ clearance_status: status }).eq("id", id);
    if (error) return toast("Could not update volunteer clearance: " + error.message, "error");
    toast("Volunteer clearance updated.", "success");
    renderVolunteersPanel();
  };

  AF.setVolunteerTraining = async function (id, completed) {
    const { error } = await supabaseClient.from("csw_volunteer_signups").update({ training_completed: Boolean(completed) }).eq("id", id);
    if (error) return toast("Could not update training status: " + error.message, "error");
    renderVolunteersPanel();
  };

  AF.saveVolunteerHours = async function (id) {
    const input = $(`vol-hours-${id}`);
    const hours = Number(input?.value);
    if (!Number.isFinite(hours) || hours < 0 || hours > 1000) {
      return toast("Enter volunteer hours between 0 and 1000.", "error");
    }
    const { error } = await supabaseClient.from("csw_volunteer_signups").update({
      hours,
      completed_at: hours > 0 ? new Date().toISOString() : null
    }).eq("id", id);
    if (error) return toast("Could not save volunteer hours: " + error.message, "error");
    toast("Volunteer hours saved.", "success");
    renderVolunteersPanel();
  };

  function volunteerProofPayload(index) {
    const key = volunteerProofKeys[index];
    const proof = key ? volunteerProofData.get(key) : null;
    if (!proof) return null;
    return {
      ...proof,
      issuedBy: currentSession?.name || "Athletics Office",
      issuedAt: new Date()
    };
  }

  AF.downloadVolunteerProof = function (index) {
    const proof = volunteerProofPayload(index);
    if (!proof) return toast("Volunteer proof data is no longer available. Refresh and try again.", "error");
    if (!window.VolunteerProof) return toast("The PDF helper did not load. Refresh the page.", "error");
    window.VolunteerProof.download(proof);
    toast("Volunteer proof PDF downloaded.", "success");
  };

  AF.sendVolunteerProof = async function (index) {
    const proof = volunteerProofPayload(index);
    if (!proof) return toast("Volunteer proof data is no longer available. Refresh and try again.", "error");
    if (!window.VolunteerProof) return toast("The PDF helper did not load. Refresh the page.", "error");
    const shared = await window.VolunteerProof.send(proof);
    if (shared) toast("Volunteer proof sent.", "success");
    else toast("PDF downloaded. Attach it to the email that just opened.", "info");
  };

  AF.sendVolunteerReminder = async function (id, teamId, email, eventTitle, eventDate) {
    const { data, error } = await supabaseClient.rpc("csw_send_volunteer_reminder", { p_signup_id: id });
    if (error) return toast("Could not send the reminder: " + error.message, "error");
    if (typeof sendPushNotification === "function") {
      void sendPushNotification({
        type: "volunteer_reminder",
        signupId: id,
        teamId,
        email,
        title: "Volunteer reminder",
        body: `${eventTitle || "Your volunteer shift"}${eventDate ? ` on ${eventDate}` : ""}.`
      });
    }
    toast(data ? "Reminder sent in the portal and by push." : "Reminder recorded. This volunteer has no portal account yet.", "success");
    renderVolunteersPanel();
  };

  AF.exportVolunteerHours = async function () {
    const [eventsResult, signupsResult] = await Promise.all([
      supabaseClient.from("csw_volunteer_events").select("*").limit(500),
      supabaseClient.from("csw_volunteer_signups").select("*").order("created_at", { ascending: true }).limit(2000)
    ]);
    if (eventsResult.error || signupsResult.error) {
      return toast("Could not load volunteer hours.", "error");
    }
    const events = (eventsResult.data || []).filter(event => canManage(event.team_id));
    const signups = (signupsResult.data || []).filter(signup => canManage(signup.team_id));
    const eventById = new Map(events.map(event => [event.id, event]));
    const rows = [["Team", "Event", "Event date", "Volunteer", "Email", "Phone", "Role", "Status", "Hours", "Completed at"]];
    signups.forEach(signup => {
      const event = eventById.get(signup.event_id);
      rows.push([
        teamName(signup.team_id),
        event?.title || "",
        event?.event_date || "",
        signup.name || "",
        signup.email || "",
        signup.phone || "",
        signup.role || "",
        signup.status || "",
        Number(signup.hours || 0),
        signup.completed_at ? new Date(signup.completed_at).toLocaleString() : ""
      ]);
    });
    downloadCsv(`christwood-volunteer-hours-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  AF.deleteVolunteerEvent = async function (id) {
    if (!(await appConfirm({ title: "Delete volunteer event?", message: "Delete this event and its signups?", confirmLabel: "Delete" }))) return;
    await supabaseClient.from("csw_volunteer_events").delete().eq("id", id);
    await renderVolunteersPanel();
    await AF.loadPublicExtras(true);
  };

  // ---------- Facilities ----------
  async function renderFacilitiesPanel() {
    const target = $("admin-panel-facilities");
    if (!target) return;
    const [facilitiesResult, bookingsResult] = await Promise.all([
      supabaseClient.from("csw_facilities").select("*").order("name").limit(100),
      supabaseClient.from("csw_facility_bookings").select("*").order("starts_at", { ascending: true }).limit(200)
    ]);
    const facilities = facilitiesResult.data || [];
    const bookings = (bookingsResult.data || []).filter(booking => canManage(booking.team_id));
    target.innerHTML = panel("Facilities & Field Bookings", "Block gym, field, and court time. Approved bookings cannot overlap.", `
      ${isAd() ? `<form onsubmit="AdvancedFeatures.saveFacility(event)" class="grid sm:grid-cols-5 gap-2">
        <input name="name" required maxlength="160" placeholder="Facility name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="location" maxlength="500" placeholder="Location" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="capacity" type="number" min="0" placeholder="Capacity" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="description" maxlength="2000" placeholder="Description" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <button type="submit" class="sm:col-span-5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Add Facility</button>
      </form>` : ""}
      <form onsubmit="AdvancedFeatures.saveFacilityBooking(event)" class="grid sm:grid-cols-6 gap-2 mt-4">
        <select name="facility_id" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${facilities.map(facility => `<option value="${esc(facility.id)}">${esc(facility.name)}</option>`).join("")}</select>
        <select name="team_id" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${teamOptions()}</select>
        <input name="title" required maxlength="160" placeholder="Booking title" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="starts_at" type="datetime-local" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="ends_at" type="datetime-local" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Request</button>
      </form>
      <div class="space-y-2 mt-5">
        ${bookings.length ? bookings.map(booking => {
          const facility = facilities.find(item => item.id === booking.facility_id);
          const conflict = booking.status !== "cancelled" && bookings.some(other =>
            other.id !== booking.id &&
            other.facility_id === booking.facility_id &&
            other.status !== "cancelled" &&
            new Date(other.starts_at) < new Date(booking.ends_at) &&
            new Date(other.ends_at) > new Date(booking.starts_at)
          );
          return `<div class="rounded-xl border ${conflict ? "border-amber-300 bg-amber-50/40" : "border-slate-200"} p-3 flex flex-wrap items-center justify-between gap-2">
            <div><div class="font-bold text-sm">${esc(booking.title)}</div><div class="text-[11px] text-slate-500">${esc(facility?.name || "Facility")} · ${esc(teamName(booking.team_id))} · ${esc(formatDate(booking.starts_at))} ${new Date(booking.starts_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}–${new Date(booking.ends_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>${conflict ? `<div class="text-[10px] font-bold text-amber-800 mt-1">Overlaps another request for this facility.</div>` : ""}</div>
            <div class="flex items-center gap-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${booking.status === "approved" ? "bg-emerald-100 text-emerald-800" : booking.status === "cancelled" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"}">${esc(booking.status)}</span>
              ${booking.status !== "approved" ? `<button type="button" onclick="AdvancedFeatures.setFacilityBookingStatus('${esc(booking.id)}', 'approved')" class="text-xs font-bold text-emerald-700">Approve</button>` : ""}
              ${booking.status !== "cancelled" ? `<button type="button" onclick="AdvancedFeatures.setFacilityBookingStatus('${esc(booking.id)}', 'cancelled')" class="text-xs font-bold text-rose-600">Cancel</button>` : ""}
            </div>
          </div>`;
        }).join("") : `<p class="text-sm text-slate-500">No facility bookings yet.</p>`}
      </div>
    `);
  }
  AF.renderFacilitiesPanel = renderFacilitiesPanel;

  AF.saveFacility = async function (event) {
    event.preventDefault();
    const form = event.target;
    const { error } = await supabaseClient.from("csw_facilities").insert({
      name: form.elements.name.value.trim(),
      location: form.elements.location.value.trim(),
      capacity: form.elements.capacity.value ? Number(form.elements.capacity.value) : null,
      description: form.elements.description.value.trim()
    });
    if (error) return toast("Could not add facility: " + error.message, "error");
    form.reset();
    renderFacilitiesPanel();
  };

  AF.saveFacilityBooking = async function (event) {
    event.preventDefault();
    const form = event.target;
    const startsAt = new Date(form.elements.starts_at.value);
    const endsAt = new Date(form.elements.ends_at.value);
    if (!(endsAt > startsAt)) return toast("The end time must be after the start time.", "error");

    const { data: overlapping } = await supabaseClient
      .from("csw_facility_bookings")
      .select("id,status,title,starts_at,ends_at")
      .eq("facility_id", form.elements.facility_id.value)
      .neq("status", "cancelled")
      .lt("starts_at", endsAt.toISOString())
      .gt("ends_at", startsAt.toISOString());
    if ((overlapping || []).some(row => row.status === "approved")) {
      return toast("That facility is already approved for this time. Choose another slot.", "error");
    }
    if ((overlapping || []).length) {
      const proceed = await appConfirm({
        title: "Overlapping request",
        message: "Another pending request already covers this time. Submit this request anyway?",
        confirmLabel: "Submit anyway"
      });
      if (!proceed) return;
    }

    const { error } = await supabaseClient.from("csw_facility_bookings").insert({
      facility_id: form.elements.facility_id.value,
      team_id: form.elements.team_id.value,
      title: form.elements.title.value.trim(),
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      status: isAd() ? "approved" : "pending",
      requested_by: currentSession.id
    });
    if (error) return toast("Could not book facility: " + error.message, "error");
    form.reset();
    renderFacilitiesPanel();
  };

  AF.setFacilityBookingStatus = async function (id, status) {
    const { error } = await supabaseClient.from("csw_facility_bookings").update({ status }).eq("id", id);
    if (error) return toast("Could not update booking: " + error.message, "error");
    renderFacilitiesPanel();
  };

  // ---------- Parent accounts ----------
    async function renderParentsPanel() {
      const target = $("admin-panel-parents");
      if (!target || !isAd()) return;
      const [profilesResult, linksResult] = await Promise.all([
        supabaseClient.from("csw_parent_profiles").select("id,email,full_name,phone,created_at").order("created_at", { ascending: false }).limit(200),
        supabaseClient.from("csw_parent_links").select("id,parent_id,student_email,relationship,created_at").order("created_at", { ascending: false }).limit(500)
      ]);
      const profiles = profilesResult.data || [];
      const links = linksResult.data || [];
      target.innerHTML = panel("Parent & Guardian Accounts", "Create a parent login and link it to one or more student emails. Parents see schedules, forms, attendance, and a private family chat. Linking the same parent to more than one student marks those students as siblings.", `
        <form onsubmit="AdvancedFeatures.inviteParent(event)" class="grid sm:grid-cols-5 gap-2">
          <input name="fullName" required maxlength="200" placeholder="Parent name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="email" type="email" required maxlength="320" placeholder="Parent email" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="phone" maxlength="100" placeholder="Phone" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="studentEmails" required maxlength="1000" placeholder="Student email(s), comma separated" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <button type="submit" class="sm:col-span-5 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Create Parent Account</button>
        </form>
        <p class="text-[11px] text-slate-500 mt-2">A temporary password is shown once after creation. Give it to the parent privately; they must change it at first sign-in. No email is sent.</p>
        <div class="flex flex-wrap items-center gap-2 mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <label class="flex items-center gap-2 text-xs font-bold text-slate-600"><input type="checkbox" onchange="AdvancedFeatures.toggleAllParentSelection(this.checked)" class="rounded" /> Select all</label>
          <span id="parent-selection-count" class="text-xs font-bold text-slate-500">0 selected</span>
          <button type="button" onclick="AdvancedFeatures.bulkParentAction('password')" class="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-800 text-xs font-bold">Set Temporary Passwords</button>
          <button type="button" onclick="AdvancedFeatures.bulkParentAction('unlink')" class="px-3 py-1.5 rounded-lg bg-sky-100 text-christwood-blue text-xs font-bold">Remove Links</button>
          <button type="button" onclick="AdvancedFeatures.bulkParentAction('delete')" class="px-3 py-1.5 rounded-lg bg-rose-100 text-rose-700 text-xs font-bold">Delete Accounts</button>
        </div>
        <div class="space-y-3 mt-3">
          ${profiles.length ? profiles.map(profile => {
            const parentLinks = links.filter(link => link.parent_id === profile.id);
            const siblingLabel = parentLinks.length > 1
              ? `${parentLinks.length} students · siblings linked`
              : `${parentLinks.length} student linked`;
            return `<div class="rounded-xl border border-slate-200 p-4">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="flex items-start gap-3">
                  <input type="checkbox" class="parent-select-checkbox mt-1 rounded" value="${esc(profile.id)}" onchange="AdvancedFeatures.updateParentSelectionCount()" aria-label="Select ${esc(profile.full_name)}" />
                  <div><div class="font-bold text-slate-900">${esc(profile.full_name)}</div><div class="text-[11px] text-slate-500">${esc(profile.email)}${profile.phone ? ` · ${esc(profile.phone)}` : ""}</div></div>
                </div>
                <div class="flex flex-wrap items-center gap-3">
                  <span class="rounded-full bg-sky-50 border border-sky-200 px-2.5 py-1 text-[10px] font-bold uppercase text-christwood-blue">${esc(siblingLabel)}</span>
                  <button type="button" onclick="AdvancedFeatures.setParentTemporaryPassword('${esc(profile.id)}','${esc(profile.full_name || profile.email)}','${esc(profile.email)}')" class="text-xs font-bold text-sky-700 hover:underline">Set Temp Password</button>
                  <button type="button" onclick="AdvancedFeatures.removeParentLink('${esc(profile.id)}')" class="text-xs text-rose-600">Remove all links</button>
                </div>
              </div>
              <div class="flex flex-wrap gap-2 mt-2">${parentLinks.map(link => `<span class="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-sky-100 text-christwood-blue text-[11px] font-bold">${esc(link.student_email)}<button type="button" onclick="AdvancedFeatures.unlinkParentStudent('${esc(profile.id)}','${esc(link.student_email)}')" title="Unlink ${esc(link.student_email)}" aria-label="Unlink ${esc(link.student_email)}" class="text-rose-700 hover:text-rose-900">×</button></span>`).join("") || `<span class="text-[11px] text-slate-500">No students linked.</span>`}</div>
              <form onsubmit="AdvancedFeatures.linkParentStudent(event, '${esc(profile.id)}')" class="flex flex-wrap gap-2 mt-2">
                <input name="studentEmail" type="email" required maxlength="320" placeholder="Link another student email" class="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                <button type="submit" class="px-3 py-2 rounded-xl bg-sky-50 text-christwood-blue border border-sky-200 text-xs font-bold">Link Student</button>
              </form>
              <details class="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <summary class="cursor-pointer text-xs font-bold text-slate-700">Edit parent contact info</summary>
                <form onsubmit="AdvancedFeatures.saveParentContact(event, '${esc(profile.id)}')" class="grid sm:grid-cols-4 gap-2 mt-3">
                  <input name="fullName" required maxlength="200" value="${esc(profile.full_name || "")}" placeholder="Parent name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                  <input name="email" type="email" required maxlength="320" value="${esc(profile.email || "")}" placeholder="Parent email" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                  <input name="phone" maxlength="100" value="${esc(profile.phone || "")}" placeholder="Phone" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                  <button type="submit" class="px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save Contact</button>
                </form>
              </details>
            </div>`;
          }).join("") : `<p class="text-sm text-slate-500">No parent accounts yet.</p>`}
        </div>
      `);
      AF.updateParentSelectionCount();
    }
    AF.renderParentsPanel = renderParentsPanel;

    AF.saveParentContact = async function (event, parentId) {
      event.preventDefault();
      if (!isAd()) return toast("Only an Athletic Director can edit parent contact info.", "error");
      const form = event.target;
      const fullName = form.elements.fullName.value.trim();
      const email = form.elements.email.value.trim().toLowerCase();
      const phone = form.elements.phone.value.trim();
      if (!fullName || !email) return toast("Enter the parent name and email.", "error");
      const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
        body: { action: "update-parent", userId: parentId, fullName, email, phone }
      });
      if (error) return toast("Could not save parent contact info: " + (data?.error || error.message), "error");
      if (data?.error) return toast(data.error, "error");
      toast("Parent contact info updated.", "success");
      await renderParentsPanel();
    };

    AF.linkParentStudent = async function (event, parentId) {
      event.preventDefault();
      if (!isAd()) return toast("Only an Athletic Director can edit parent links.", "error");
      const form = event.target;
      const email = form.elements.studentEmail.value.trim().toLowerCase();
      if (!email) return toast("Enter a student email.", "error");
      const { data: student, error: studentError } = await supabaseClient
        .from("csw_profiles")
        .select("id,email,role")
        .eq("role", "STUDENT")
        .ilike("email", email)
        .maybeSingle();
      if (studentError) return toast("Could not check the student email: " + studentError.message, "error");
      if (!student) return toast("No student account uses that email.", "error");
      const { error } = await supabaseClient.from("csw_parent_links").upsert({
        parent_id: parentId,
        student_email: email,
        relationship: "Guardian"
      }, { onConflict: "parent_id,student_email" });
      if (error) return toast("Could not link the student: " + error.message, "error");
      const { data: parentProfile } = await supabaseClient.from("csw_parent_profiles")
        .select("email")
        .eq("id", parentId)
        .maybeSingle();
      if (parentProfile?.email) {
        await supabaseClient.from("csw_student_contacts")
          .update({ parent_id: parentId })
          .eq("student_email", email)
          .eq("email", parentProfile.email.toLowerCase());
      }
      toast("Student linked. Siblings are grouped automatically.", "success");
      await renderParentsPanel();
    };

    AF.unlinkParentStudent = async function (parentId, studentEmail) {
      if (!isAd()) return toast("Only an Athletic Director can edit parent links.", "error");
      if (!(await appConfirm({
        title: "Unlink this student?",
        message: `Remove ${studentEmail} from this parent account? The parent login and other student links stay active.`,
        confirmLabel: "Unlink Student"
      }))) return;
      const { error } = await supabaseClient.from("csw_parent_links")
        .delete()
        .eq("parent_id", parentId)
        .eq("student_email", studentEmail);
      if (error) return toast("Could not unlink the student: " + error.message, "error");
      await supabaseClient.from("csw_student_contacts")
        .update({ parent_id: null })
        .eq("parent_id", parentId)
        .eq("student_email", studentEmail);
      toast("Student unlinked.", "success");
      await renderParentsPanel();
    };

  AF.inviteParent = async function (event) {
    event.preventDefault();
    const form = event.target;
    const studentEmails = form.elements.studentEmails.value.split(",").map(item => item.trim().toLowerCase()).filter(Boolean);
    if (!studentEmails.length) return toast("Add at least one student email.", "error");
    const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
      body: {
        role: "PARENT",
        email: form.elements.email.value.trim().toLowerCase(),
        fullName: form.elements.fullName.value.trim(),
        phone: form.elements.phone.value.trim(),
        studentEmails
      }
    });
    if (error) return toast("Could not create parent account: " + (data?.error || error.message), "error");
    if (data?.error) return toast(data.error, "error");
    const parentName = form.elements.fullName.value.trim();
    const parentEmail = form.elements.email.value.trim().toLowerCase();
    form.reset();
    await renderParentsPanel();
    if (data?.temporaryPassword) {
      showStudentCredentialsModal({
        title: "Parent account created",
        credentials: [{ name: parentName, email: parentEmail, password: data.temporaryPassword }],
        note: "Give this temporary password to the parent privately. They must change it at first sign-in. No email was sent."
      });
    } else {
      toast("Existing parent account linked. Use Set Temp Password to issue a new password.", "info");
    }
  };

  AF.setParentTemporaryPassword = async function (parentId, name, email) {
    if (!isAd()) return toast("Only an Athletic Director can set parent passwords.", "error");
    if (!(await appConfirm({
      title: "Set a temporary password?",
      message: `Generate a new temporary password for ${name}? Their current password will stop working immediately. They must change it at first sign-in.`,
      confirmLabel: "Generate Password",
      tone: "warning"
    }))) return;
    const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
      body: { action: "set-password", userId: parentId }
    });
    if (error) return toast("Could not set the temporary password: " + (data?.error || error.message), "error");
    if (!data?.temporaryPassword) return toast(data?.error || "The temporary password was not returned.", "error");
    showStudentCredentialsModal({
      title: "Parent temporary password ready",
      credentials: [{ name, email, password: data.temporaryPassword }],
      note: "Give this password to the parent privately. They must change it at first sign-in."
    });
  };

  AF.removeParentLink = async function (parentId) {
    if (!(await appConfirm({ title: "Remove parent links?", message: "Remove all student links from this parent account? The login remains active.", confirmLabel: "Remove Links" }))) return;
    const { error } = await supabaseClient.from("csw_parent_links").delete().eq("parent_id", parentId);
    if (error) return toast("Could not remove links: " + error.message, "error");
    await supabaseClient.from("csw_student_contacts").update({ parent_id: null }).eq("parent_id", parentId);
    renderParentsPanel();
  };

  AF.getSelectedParentIds = function () {
    return [...document.querySelectorAll(".parent-select-checkbox:checked")].map(input => input.value);
  };

  AF.updateParentSelectionCount = function () {
    const count = AF.getSelectedParentIds().length;
    const label = document.getElementById("parent-selection-count");
    if (label) label.textContent = `${count} selected`;
  };

  AF.toggleAllParentSelection = function (checked) {
    document.querySelectorAll(".parent-select-checkbox").forEach(input => {
      input.checked = checked;
    });
    AF.updateParentSelectionCount();
  };

  AF.bulkParentAction = async function (action) {
    if (!isAd()) return toast("Only an Athletic Director can manage parent accounts.", "error");
    const ids = AF.getSelectedParentIds();
    if (!ids.length) return toast("Select at least one parent account.", "error");
    const { data: profiles, error: profileError } = await supabaseClient
      .from("csw_parent_profiles").select("id,email,full_name").in("id", ids);
    if (profileError) return toast("Could not load selected parents: " + profileError.message, "error");
    const selected = profiles || [];

    if (action === "password") {
      if (!(await appConfirm({
        title: "Set temporary passwords?",
        message: `Generate new temporary passwords for ${selected.length} selected parent account(s)? Their current passwords will stop working immediately.`,
        confirmLabel: "Generate Passwords",
        tone: "warning"
      }))) return;
      const credentials = [];
      const failures = [];
      for (const profile of selected) {
        const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
          body: { action: "set-password", userId: profile.id }
        });
        if (error || !data?.temporaryPassword) failures.push(profile.email);
        else credentials.push({ name: profile.full_name || profile.email, email: profile.email, password: data.temporaryPassword });
      }
      if (credentials.length) {
        showStudentCredentialsModal({
          title: "Parent temporary passwords ready",
          credentials,
          note: "Give each password to the parent privately. They must change it at first sign-in."
        });
      }
      if (failures.length) toast(`Could not set passwords for: ${failures.join(", ")}`, "error");
      return;
    }

    if (action === "unlink") {
      if (!(await appConfirm({
        title: "Remove selected parent links?",
        message: `Remove all student links from ${selected.length} selected parent account(s)? The logins remain active.`,
        confirmLabel: "Remove Links"
      }))) return;
      const { error } = await supabaseClient.from("csw_parent_links").delete().in("parent_id", ids);
      if (error) return toast("Could not remove parent links: " + error.message, "error");
      toast(`Removed student links for ${selected.length} parent(s).`, "success");
      renderParentsPanel();
      return;
    }

    if (action === "delete") {
      if (typeof requireAdPassword !== "function") return toast("AD password verification is unavailable.", "error");
      const names = selected.slice(0, 6).map(profile => profile.full_name || profile.email).join(", ");
      if (!(await requireAdPassword({
        title: "Delete selected parent accounts?",
        message: `Permanently delete ${selected.length} parent account(s): ${names}${selected.length > 6 ? "…" : ""}. Their student links and Auth logins will also be removed.`,
        confirmLabel: "Delete Parent Accounts"
      }))) return;
      let deleted = 0;
      const failures = [];
      for (const profile of selected) {
        const { error } = await supabaseClient.rpc("admin_delete_user", { target_id: profile.id });
        if (error) failures.push(profile.email);
        else deleted++;
      }
      toast(`Deleted ${deleted} parent account(s)${failures.length ? `; failed: ${failures.join(", ")}` : ""}.`, failures.length ? "error" : "success");
      renderParentsPanel();
    }
  };

  // ---------- Family photo moderation ----------
  async function renderPhotosPanel() {
    const target = $("admin-panel-photos");
    if (!target) return;
    const { data } = await supabaseClient.from("csw_photo_submissions").select("*").order("created_at", { ascending: false }).limit(200);
    const photos = (data || []).filter(photo => canManage(photo.team_id));
    photoTeamById.clear();
    photos.forEach(photo => photoTeamById.set(String(photo.id), String(photo.team_id || "")));
    const uploadTeams = staffTeams().filter(team => AF.featureLevel("photos_review", team.id) === "full");
    target.innerHTML = panel("Family Photo Submissions", "Add photos directly to the public gallery, or approve and reject family uploads. Select several to review them together.", `
      <div class="rounded-xl border border-slate-200 bg-white p-3">
        <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Add a family photo</h3>
        <p class="text-[11px] text-slate-500 mt-1">Upload an official photo or video straight to the public Family Photos gallery.</p>
        ${uploadTeams.length ? `<form onsubmit="AdvancedFeatures.handleStaffPhotoUpload(event)" class="grid sm:grid-cols-2 lg:grid-cols-6 gap-2 mt-3">
          <select name="team_id" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${uploadTeams.map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}</select>
          <input name="file" type="file" accept="image/*,video/mp4,video/quicktime" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="caption" maxlength="500" placeholder="Caption (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="album" maxlength="120" placeholder="Album (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="athlete_emails" maxlength="1000" placeholder="Tag athletes (emails, comma separated)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <button type="submit" class="px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Add photo</button>
        </form>` : `<p class="text-[11px] text-amber-700 mt-2">Adding photos requires full photo review access. Ask an AD for access.</p>`}
      </div>
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 mt-3 flex flex-wrap items-center gap-2">
        <label class="flex items-center gap-2 text-xs font-bold text-slate-700"><input type="checkbox" id="photo-select-all" onchange="AdvancedFeatures.toggleAllPhotos(this)" class="rounded" /> Select all</label>
        <span id="photo-selection-count" class="text-xs font-bold text-slate-500">0 selected</span>
        <button type="button" onclick="AdvancedFeatures.setPhotoStatusBulk('approved')" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">Approve selected</button>
        <button type="button" onclick="AdvancedFeatures.setPhotoStatusBulk('rejected')" class="px-3 py-1.5 rounded-lg bg-rose-100 text-rose-700 text-[11px] font-bold">Reject selected</button>
        <button type="button" onclick="AdvancedFeatures.setPhotoAlbumBulk()" class="px-3 py-1.5 rounded-lg bg-sky-100 text-christwood-blue text-[11px] font-bold">Set album</button>
        <button type="button" onclick="AdvancedFeatures.deletePhotoSubmissionsBulk()" class="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 text-[11px] font-bold">Delete selected</button>
      </div>
      <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
        ${photos.length ? photos.map(photo => {
          const url = `${state.supabaseConfig.url}/storage/v1/object/public/photo-submissions/${String(photo.storage_path).split("/").map(encodeURIComponent).join("/")}`;
          const media = photo.media_type === "video"
            ? `<video src="${esc(url)}" class="w-full h-36 object-cover bg-slate-900 pointer-events-none"></video>`
            : `<img src="${esc(url)}" alt="" class="w-full h-36 object-cover" />`;
          return `<div class="rounded-xl border border-slate-200 overflow-hidden bg-white">
            <div class="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
              <label class="flex items-center gap-2 text-[10px] font-bold uppercase text-slate-600"><input type="checkbox" class="photo-select-checkbox rounded" value="${esc(photo.id)}" onchange="AdvancedFeatures.updatePhotoSelectionCount()" /> Select</label>
              <div class="flex items-center gap-2">
                ${photo.consent_ok === false ? `<span class="text-[9px] font-bold uppercase text-rose-700">Consent hold</span>` : ""}
                <span class="text-[10px] font-bold uppercase text-christwood-royal">${esc(photo.status)}</span>
              </div>
            </div>
            <button type="button" onclick="AdvancedFeatures.openPhotoSubmission(this)" data-photo-url="${esc(url)}" data-photo-type="${esc(photo.media_type)}" class="block w-full cursor-zoom-in bg-slate-900" aria-label="View ${esc(photo.media_type)} submission full size">${media}</button>
            <div class="p-3">
              <div class="text-[10px] font-bold uppercase text-christwood-royal">${esc(teamName(photo.team_id))}${photo.album ? ` · ${esc(photo.album)}` : ""}</div>
              <div class="text-xs text-slate-700 mt-1">${esc(photo.caption || "No caption")}</div>
              <div class="text-[10px] text-slate-500 mt-1">${esc(photo.submitted_by || "")}</div>
              ${photo.rejection_reason ? `<div class="text-[10px] text-rose-700 mt-1">Reason: ${esc(photo.rejection_reason)}</div>` : ""}
              <div class="flex flex-wrap gap-2 mt-2">
                ${photo.status !== "approved" ? `<button type="button" onclick="AdvancedFeatures.setPhotoStatus('${esc(photo.id)}', 'approved')" class="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">Approve</button>` : ""}
                ${photo.status !== "rejected" ? `<button type="button" onclick="AdvancedFeatures.setPhotoStatus('${esc(photo.id)}', 'rejected')" class="px-2 py-1 rounded-lg bg-rose-100 text-rose-700 text-[10px] font-bold">Reject</button>` : ""}
                <button type="button" onclick="AdvancedFeatures.setPhotoAlbum('${esc(photo.id)}')" class="text-[10px] font-bold text-christwood-royal">Album</button>
                <button type="button" onclick="AdvancedFeatures.deletePhotoSubmission('${esc(photo.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button>
              </div>
            </div>
          </div>`;
        }).join("") : `<p class="text-sm text-slate-500">No family photo submissions yet.</p>`}
      </div>
    `);
  }
  AF.renderPhotosPanel = renderPhotosPanel;

  AF.handleStaffPhotoUpload = async function (event) {
    event.preventDefault();
    if (!supabaseClient || !currentSession) return toast("Sign in to add family photos.", "error");
    const form = event.target;
    const teamId = form.elements.team_id.value;
    const file = form.elements.file.files?.[0];
    if (!teamId || !file) return toast("Choose a sport and a photo or video.", "error");
    if (!canManage(teamId)) return toast("You can only add photos for your assigned teams.", "error");
    if (AF.featureLevel("photos_review", teamId) !== "full") return toast("Adding photos requires full photo review access. Ask an AD.", "error");
    if (file.size > 25 * 1024 * 1024) return toast("Choose a file smaller than 25 MB.", "error");
    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/quicktime"];
    if (!allowedTypes.includes(file.type)) return toast("Choose a JPG, PNG, WebP, GIF, MP4, or MOV file.", "error");
    const extension = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6);
    const path = `${teamId}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${extension}`;
    const upload = await supabaseClient.storage.from("photo-submissions").upload(path, file, { contentType: file.type, upsert: false });
    if (upload.error) return toast("Could not upload the file: " + upload.error.message, "error");
    const submissionId = crypto.randomUUID();
    const athleteEmails = String(form.elements.athlete_emails?.value || "")
      .split(/[,;\n]/)
      .map(value => value.trim().toLowerCase())
      .filter(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
      .slice(0, 40);
    const { error } = await supabaseClient.from("csw_photo_submissions").insert({
      id: submissionId,
      team_id: teamId,
      storage_path: path,
      caption: String(form.elements.caption.value || "").trim().slice(0, 500),
      album: String(form.elements.album.value || "").trim().slice(0, 120),
      athlete_emails: athleteEmails,
      media_type: file.type.startsWith("video/") ? "video" : "image",
      submitted_by: currentSession.name || "Athletics staff",
      status: "approved",
      reviewed_by: currentSession.id,
      reviewed_at: new Date().toISOString()
    });
    if (error) {
      await supabaseClient.storage.from("photo-submissions").remove([path]);
      return toast("Could not add the photo: " + error.message, "error");
    }
    form.reset();
    toast("Family photo added to the public gallery.", "success");
    renderPhotosPanel();
    AF.loadPublicExtras(true);
  };

  AF.updatePhotoSelectionCount = function () {
    const count = document.querySelectorAll(".photo-select-checkbox:checked").length;
    const label = $("photo-selection-count");
    if (label) label.textContent = `${count} selected`;
    const all = $("photo-select-all");
    const boxes = document.querySelectorAll(".photo-select-checkbox");
    if (all) all.checked = boxes.length > 0 && count === boxes.length;
  };

  AF.toggleAllPhotos = function (checkbox) {
    document.querySelectorAll(".photo-select-checkbox").forEach(box => { box.checked = Boolean(checkbox?.checked); });
    AF.updatePhotoSelectionCount();
  };

  function selectedPhotoIds() {
    return [...document.querySelectorAll(".photo-select-checkbox:checked")].map(box => box.value);
  }

  function requireFullPhotoReview(teamIds) {
    const denied = (teamIds || []).some(teamId => AF.featureLevel("photos_review", teamId) !== "full");
    if (denied) toast("Album changes and deletions require full photo review access. Ask an AD.", "error");
    return !denied;
  }

  AF.setPhotoStatusBulk = async function (status) {
    const ids = selectedPhotoIds();
    if (!ids.length) return toast("Select at least one photo.", "error");
    let reason = "";
    if (status === "rejected") {
      const entered = await appPrompt({
        title: "Reject selected photos",
        message: "Optionally add a reason. The reason is visible only to staff.",
        label: "Rejection reason",
        required: false,
        confirmLabel: "Reject"
      });
      if (entered === null) return;
      reason = entered || "";
    }
    const teamIds = [...new Set(ids.map(id => photoTeamById.get(String(id))).filter(Boolean))];
    const limitedTeamId = teamIds.find(teamId => AF.featureLevel("photos_review", teamId) === "limited") || "";
    if (limitedTeamId && teamIds.length > 1) {
      return toast("Select photos from one sport at a time.", "error");
    }
    const reviewSent = await AF.guardFeatureAction(
      "photos_review",
      limitedTeamId || teamIds[0] || "",
      "photo_status",
      `Review ${ids.length} photo submission(s)`,
      { photoIds: ids, status, reason }
    );
    if (reviewSent) return;
    const { error } = await supabaseClient.from("csw_photo_submissions").update({
      status,
      rejection_reason: status === "rejected" ? reason.slice(0, 500) : "",
      reviewed_by: currentSession.id,
      reviewed_at: new Date().toISOString()
    }).in("id", ids);
    if (error) return toast("Could not update photos: " + error.message, "error");
    toast(`${ids.length} photo(s) updated.`, "success");
    renderPhotosPanel();
    AF.loadPublicExtras(true);
  };

  AF.setPhotoAlbumBulk = async function () {
    const ids = selectedPhotoIds();
    if (!ids.length) return toast("Select at least one photo.", "error");
    const teamIds = [...new Set(ids.map(id => photoTeamById.get(String(id))).filter(Boolean))];
    if (!requireFullPhotoReview(teamIds)) return;
    const album = await appPrompt({
      title: "Set photo album",
      message: "Give these photos an album name. Leave it blank to remove the album.",
      label: "Album name",
      required: false,
      confirmLabel: "Save album"
    });
    if (album === null) return;
    const { error } = await supabaseClient.from("csw_photo_submissions").update({ album: String(album).slice(0, 120) }).in("id", ids);
    if (error) return toast("Could not update the album: " + error.message, "error");
    renderPhotosPanel();
    AF.loadPublicExtras(true);
  };

  AF.deletePhotoSubmissionsBulk = async function () {
    const ids = selectedPhotoIds();
    if (!ids.length) return toast("Select at least one photo.", "error");
    const teamIds = [...new Set(ids.map(id => photoTeamById.get(String(id))).filter(Boolean))];
    if (!requireFullPhotoReview(teamIds)) return;
    if (!(await appConfirm({ title: "Delete selected photos?", message: `Delete ${ids.length} submission(s) and their files?`, confirmLabel: "Delete" }))) return;
    const { data } = await supabaseClient.from("csw_photo_submissions").select("storage_path").in("id", ids);
    const paths = (data || []).map(row => row.storage_path).filter(Boolean);
    if (paths.length) await supabaseClient.storage.from("photo-submissions").remove(paths);
    const { error } = await supabaseClient.from("csw_photo_submissions").delete().in("id", ids);
    if (error) return toast("Could not delete photos: " + error.message, "error");
    renderPhotosPanel();
    AF.loadPublicExtras(true);
  };

  AF.openPhotoSubmission = function (trigger) {
    if (!trigger) return;
    const url = trigger.dataset.photoUrl || "";
    const type = trigger.dataset.photoType === "video" ? "video" : "image";
    if (!url) return;
    AF.closePhotoPreview();
    const previousOverflow = document.body.style.overflow;
    const overlay = document.createElement("div");
    overlay.id = "photo-review-lightbox";
    overlay.className = "fixed inset-0 z-[220] flex items-center justify-center bg-slate-950/95 p-4";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Photo submission preview");
    overlay.dataset.previousOverflow = previousOverflow;
    overlay.onclick = () => AF.closePhotoPreview();
    overlay.innerHTML = `
      <button type="button" onclick="AdvancedFeatures.closePhotoPreview()" aria-label="Close preview" class="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-2xl font-bold text-white hover:bg-white/25">×</button>
      <div class="flex max-h-full max-w-full flex-col items-center gap-3" onclick="event.stopPropagation()">
        ${type === "video"
          ? `<video src="${esc(url)}" controls autoplay playsinline class="max-h-[88vh] max-w-[94vw] rounded-xl shadow-2xl"></video>`
          : `<img src="${esc(url)}" alt="Photo submission" class="max-h-[88vh] max-w-[94vw] rounded-xl object-contain shadow-2xl" />`}
        <p class="text-[11px] font-semibold text-slate-300">Click outside or press Esc to close</p>
      </div>`;
    document.body.appendChild(overlay);
    const onKey = event => {
      if (event.key === "Escape") AF.closePhotoPreview();
    };
    document.addEventListener("keydown", onKey);
    overlay._onKey = onKey;
    document.body.style.overflow = "hidden";
  };

  AF.closePhotoPreview = function () {
    const overlay = $("photo-review-lightbox");
    if (!overlay) return;
    if (overlay._onKey) document.removeEventListener("keydown", overlay._onKey);
    const previousOverflow = overlay.dataset.previousOverflow || "";
    overlay.remove();
    document.body.style.overflow = previousOverflow;
  };

  AF.setPhotoStatus = async function (id, status) {
    let reason = "";
    if (status === "rejected") {
      const entered = await appPrompt({
        title: "Reject photo",
        message: "Optionally add a reason. The reason is visible only to staff.",
        label: "Rejection reason",
        required: false,
        confirmLabel: "Reject"
      });
      if (entered === null) return;
      reason = entered || "";
    }
    const reviewSent = await AF.guardFeatureAction(
      "photos_review",
      photoTeamById.get(String(id)) || "",
      "photo_status",
      `Review photo submission`,
      { photoId: id, status, reason }
    );
    if (reviewSent) return;
    const { error } = await supabaseClient.from("csw_photo_submissions").update({
      status,
      rejection_reason: status === "rejected" ? reason.slice(0, 500) : "",
      reviewed_by: currentSession.id,
      reviewed_at: new Date().toISOString()
    }).eq("id", id);
    if (error) return toast("Could not update photo: " + error.message, "error");
    renderPhotosPanel();
    AF.loadPublicExtras(true);
  };

  AF.setPhotoAlbum = async function (id) {
    if (!requireFullPhotoReview([photoTeamById.get(String(id)) || ""])) return;
    const album = await appPrompt({
      title: "Set photo album",
      message: "Give this photo an album name. Leave it blank to remove the album.",
      label: "Album name",
      required: false,
      confirmLabel: "Save album"
    });
    if (album === null) return;
    const { error } = await supabaseClient.from("csw_photo_submissions").update({ album: String(album).slice(0, 120) }).eq("id", id);
    if (error) return toast("Could not update the album: " + error.message, "error");
    renderPhotosPanel();
    AF.loadPublicExtras(true);
  };

  AF.deletePhotoSubmission = async function (id) {
    if (!requireFullPhotoReview([photoTeamById.get(String(id)) || ""])) return;
    if (!(await appConfirm({ title: "Delete photo?", message: "Delete this submission and its file?", confirmLabel: "Delete" }))) return;
    const { data } = await supabaseClient.from("csw_photo_submissions").select("storage_path").eq("id", id).maybeSingle();
    if (data?.storage_path) await supabaseClient.storage.from("photo-submissions").remove([data.storage_path]);
    await supabaseClient.from("csw_photo_submissions").delete().eq("id", id);
    renderPhotosPanel();
    AF.loadPublicExtras(true);
  };

  // ---------- Alumni and Hall of Fame ----------
  async function renderHonorsPanel() {
    const target = $("admin-panel-honors");
    if (!target || !isAd() || !supabaseClient) return;
    const { data } = await supabaseClient.from("csw_alumni_honors").select("*").order("graduation_year", { ascending: false }).limit(200);
    const honors = data || [];
    target.innerHTML = panel("Alumni & Hall of Fame", "Add alumni, team honors, and legacy recognition for the public honors page.", `
      <form onsubmit="AdvancedFeatures.saveAlumniHonor(event)" class="grid sm:grid-cols-6 gap-2">
        <input name="name" required maxlength="200" placeholder="Name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="year" type="number" min="1900" max="2200" placeholder="Graduation year" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="sport" maxlength="160" placeholder="Sport" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="honor" maxlength="300" placeholder="Honor" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="photo" maxlength="2000" placeholder="Photo URL (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <textarea name="bio" maxlength="4000" rows="2" placeholder="Bio" class="sm:col-span-5 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
        <button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Add</button>
      </form>
      <div class="space-y-2 mt-4">
        ${honors.length ? honors.map(item => `<div class="rounded-xl border border-slate-200 p-3 flex items-center justify-between gap-2"><div><div class="font-bold text-sm">${esc(item.name)}</div><div class="text-[11px] text-slate-500">${item.graduation_year || ""}${item.sport ? ` · ${esc(item.sport)}` : ""}${item.honor ? ` · ${esc(item.honor)}` : ""}</div></div><button type="button" onclick="AdvancedFeatures.deleteAlumniHonor('${esc(item.id)}')" class="text-xs text-rose-600">Delete</button></div>`).join("") : `<p class="text-sm text-slate-500">No alumni honors yet.</p>`}
      </div>
    `);
  }
  AF.renderHonorsPanel = renderHonorsPanel;

  AF.saveAlumniHonor = async function (event) {
    event.preventDefault();
    const form = event.target;
    const { error } = await supabaseClient.from("csw_alumni_honors").insert({
      name: form.elements.name.value.trim(),
      graduation_year: form.elements.year.value ? Number(form.elements.year.value) : null,
      sport: form.elements.sport.value.trim(),
      honor: form.elements.honor.value.trim(),
      photo_url: form.elements.photo.value.trim(),
      bio: form.elements.bio.value.trim()
    });
    if (error) return toast("Could not add honor: " + error.message, "error");
    form.reset();
    renderAwardsPanel();
    AF.loadPublicExtras(true);
  };

  AF.deleteAlumniHonor = async function (id) {
    if (!(await appConfirm({ title: "Delete honor?", message: "Delete this alumni honor?", confirmLabel: "Delete" }))) return;
    await supabaseClient.from("csw_alumni_honors").delete().eq("id", id);
    renderAwardsPanel();
    AF.loadPublicExtras(true);
  };

  // ---------- Access & permissions ----------
  function featureLabel(key) {
    return window.FeatureAccessTools?.getFeature(key)?.label || key;
  }

  function accessLevelLabel(level) {
    return level === "limited" ? "Limited · review required" : "Full access";
  }

  async function renderAccessPanel() {
    const target = $("admin-panel-access");
    if (!target) return;
    if (!isAd()) {
      target.innerHTML = panel("Access & Permissions", "Only an Athletic Director can manage delegated access.", `<p class="text-sm text-slate-500">This section is restricted to the Athletic Director.</p>`);
      return;
    }
    target.innerHTML = `<p class="text-sm text-slate-500">Loading access settings...</p>`;
    const [profilesResult, parentsResult, grantsResult, requests] = await Promise.all([
      supabaseClient.from("csw_profiles").select("id, email, full_name, role").in("role", ["AD", "COACH", "STUDENT", "SUPERVISOR"]).order("full_name"),
      supabaseClient.from("csw_parent_profiles").select("id, email, full_name").order("full_name"),
      supabaseClient.from("csw_feature_access").select("user_id, feature_key, access_level, team_id, expires_at").order("created_at", { ascending: false }),
      supabaseClient.rpc("get_csw_access_requests", { p_status: "pending", p_team_id: null }).then(({ data }) => data || [])
    ]);
    if (profilesResult.error) {
      target.innerHTML = panel("Access & Permissions", "Delegated access", `<p class="text-sm text-rose-700">Could not load people: ${esc(profilesResult.error.message)}</p>`);
      return;
    }
    const profiles = [
      ...(profilesResult.data || []),
      ...((parentsResult.data || []).map(parent => ({ ...parent, role: "PARENT" })))
    ];
    const profileById = new Map(profiles.map(profile => [profile.id, profile]));
    const grants = (grantsResult.data || []).map(grant => ({
      ...grant,
      profile: profileById.get(grant.user_id)
    }));
    const features = window.FeatureAccessTools?.grantableFeatures("AD") || [];
    const sensitive = (window.FeatureAccessTools?.CATALOG || []).filter(feature => feature.sensitive);
    const pending = Array.isArray(requests) ? requests : [];
    const fullAccess = profiles.filter(profile => profile.role === "AD");
    const grantableProfiles = profiles.filter(profile => profile.role !== "AD");

    target.innerHTML = panel("Access & Permissions", "Give staff or students access to specific tools. Sensitive tools stay AD-only, and limited access requires review before it takes effect.", `
      <div class="grid sm:grid-cols-3 gap-3 mb-5">
        <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-christwood-blue">${grants.length}</div><div class="text-[11px] font-bold uppercase text-slate-500">Active grants</div></div>
        <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-700">${pending.length}</div><div class="text-[11px] font-bold uppercase text-slate-500">Waiting for review</div></div>
        <div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="text-2xl font-bold text-slate-700">${sensitive.length}</div><div class="text-[11px] font-bold uppercase text-slate-500">AD-only tools</div></div>
      </div>

      <div class="rounded-xl border border-slate-200 p-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Grant access</h3>
        <div class="grid lg:grid-cols-5 gap-3">
          <label class="lg:col-span-2 text-[11px] font-bold uppercase text-slate-600">Person
            <select id="af-access-user" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
              ${grantableProfiles.length
                ? grantableProfiles.map(profile => `<option value="${esc(profile.id)}">${esc(profile.full_name || profile.email)} · ${esc(profile.role)}</option>`).join("")
                : `<option value="">No accounts available</option>`}
            </select>
          </label>
          <label class="text-[11px] font-bold uppercase text-slate-600">Feature
            <select id="af-access-feature" onchange="AdvancedFeatures.updateAccessFeatureOptions()" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
              ${features.map(feature => `<option value="${esc(feature.key)}" data-limited="${feature.limited ? "true" : "false"}">${esc(feature.label)}</option>`).join("")}
            </select>
          </label>
          <label class="text-[11px] font-bold uppercase text-slate-600">Access
            <select id="af-access-level" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
              <option value="full">Full access</option>
              <option value="limited">Limited · review required</option>
            </select>
          </label>
          <label class="text-[11px] font-bold uppercase text-slate-600">Sport scope
            <select id="af-access-team" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
              <option value="">All sports</option>
              ${teams().map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}
            </select>
          </label>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 mt-3">
          <p class="text-[11px] text-slate-500">AD accounts already have full access. Grants add specific tools for coaches or students; limited access sends changes to the review queue instead of applying them immediately.</p>
          <button type="button" onclick="AdvancedFeatures.grantFeatureAccess()" ${grantableProfiles.length ? "" : "disabled"} class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold disabled:opacity-50">Grant Access</button>
        </div>
      </div>

      <div class="grid lg:grid-cols-2 gap-4 mt-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Current access</h3>
          <div class="space-y-2 max-h-[26rem] overflow-y-auto">
            ${fullAccess.length ? `<div class="mb-2">
              <div class="text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">Athletic Directors · full access</div>
              <div class="space-y-2">
                ${fullAccess.map(profile => `<div class="rounded-xl border border-sky-200 bg-sky-50 p-3">
                  <div class="text-sm font-bold text-slate-900">${esc(profile.full_name || profile.email)}</div>
                  <div class="text-[11px] text-slate-500">Full access · All sports · AD account</div>
                </div>`).join("")}
              </div>
            </div>` : ""}
            ${grants.length ? `<div>
              <div class="text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">Delegated grants</div>
              <div class="space-y-2">
                ${grants.map(grant => `<div class="rounded-xl border border-slate-200 p-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div class="text-sm font-bold text-slate-900">${esc(grant.profile?.full_name || grant.profile?.email || grant.user_id)}</div>
                    <div class="text-[11px] text-slate-500">${esc(featureLabel(grant.feature_key))} · ${esc(accessLevelLabel(grant.access_level))}${grant.team_id ? ` · ${esc(teamName(grant.team_id))}` : " · all sports"}${grant.expires_at ? ` · ends ${esc(formatDateTime(grant.expires_at))}` : ""}</div>
                  </div>
                  <button type="button" onclick="AdvancedFeatures.revokeFeatureAccess('${esc(grant.user_id)}', '${esc(grant.feature_key)}', '${esc(grant.team_id || "")}')" class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">Revoke</button>
                </div>`).join("")}
              </div>
            </div>` : `<p class="text-xs text-slate-500">No delegated grants yet.</p>`}
          </div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Review queue</h3>
          <div class="space-y-2 max-h-[26rem] overflow-y-auto">
            ${pending.length ? pending.map(request => `<div class="rounded-xl border border-amber-200 bg-amber-50 p-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div class="text-sm font-bold text-slate-900">${esc(request.summary)}</div>
                  <div class="text-[11px] text-slate-600">${esc(request.requestedByName || request.requestedByEmail || "Staff")} · ${esc(featureLabel(request.featureKey))}${request.teamId ? ` · ${esc(teamName(request.teamId))}` : ""}</div>
                </div>
                <div class="flex gap-1">
                  <button type="button" onclick="AdvancedFeatures.reviewAccessRequest('${esc(request.id)}', 'approved')" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">Approve</button>
                  <button type="button" onclick="AdvancedFeatures.reviewAccessRequest('${esc(request.id)}', 'rejected')" class="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-bold">Reject</button>
                </div>
              </div>
            </div>`).join("") : `<p class="text-xs text-slate-500">Nothing is waiting for review.</p>`}
          </div>
        </div>
      </div>

      <div class="rounded-xl border border-slate-200 p-4 mt-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-2">AD-only tools</h3>
        <p class="text-[11px] text-slate-500 mb-2">These tools can never be delegated because they can create accounts, remove data, or change the portal itself.</p>
        <div class="flex flex-wrap gap-2">
          ${sensitive.map(feature => `<span class="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-600">${esc(feature.label)}</span>`).join("")}
        </div>
      </div>
    `);
    AF.updateAccessFeatureOptions();
  }
  AF.renderAccessPanel = renderAccessPanel;

  AF.updateAccessFeatureOptions = function () {
    const featureSelect = $("af-access-feature");
    const levelSelect = $("af-access-level");
    if (!featureSelect || !levelSelect) return;
    const definition = window.FeatureAccessTools?.getFeature(featureSelect.value);
    const limitedOption = levelSelect.querySelector('option[value="limited"]');
    const allowLimited = Boolean(definition?.limited);
    if (limitedOption) {
      limitedOption.disabled = !allowLimited;
      limitedOption.textContent = allowLimited ? "Limited · review required" : "Limited (not available)";
    }
    if (!allowLimited && levelSelect.value === "limited") levelSelect.value = "full";
  };

  AF.grantFeatureAccess = async function () {
    if (!isAd()) return toast("Only an Athletic Director can grant access.", "error");
    const userId = $("af-access-user")?.value || "";
    const feature = $("af-access-feature")?.value || "";
    const level = $("af-access-level")?.value || "full";
    const teamId = $("af-access-team")?.value || null;
    if (!userId || !feature) return toast("Choose a person and a feature.", "error");
    const { error } = await supabaseClient.rpc("grant_csw_feature_access", {
      p_user_id: userId,
      p_feature_key: feature,
      p_access_level: level,
      p_team_id: teamId
    });
    if (error) return toast("Could not grant access: " + error.message, "error");
    toast("Access granted.", "success");
    renderAccessPanel();
  };

  AF.revokeFeatureAccess = async function (userId, feature, teamId = "") {
    if (!isAd()) return;
    if (!(await appConfirm({ title: "Revoke access?", message: `Remove ${featureLabel(feature)} access from this person?`, confirmLabel: "Revoke" }))) return;
    const { error } = await supabaseClient.rpc("revoke_csw_feature_access", {
      p_user_id: userId,
      p_feature_key: feature,
      p_team_id: teamId || null
    });
    if (error) return toast("Could not revoke access: " + error.message, "error");
    toast("Access revoked.", "success");
    renderAccessPanel();
  };

  AF.reviewAccessRequest = async function (requestId, status) {
    if (!requestId) return;
    const notes = await appPrompt({
      title: status === "approved" ? "Approve request" : "Reject request",
      message: "Add an optional note for the person who requested this change.",
      label: "Review note",
      required: false,
      confirmLabel: status === "approved" ? "Approve" : "Reject"
    });
    if (notes === null) return;
    const { data, error } = await supabaseClient.rpc("review_csw_access_request", {
      p_request_id: requestId,
      p_status: status,
      p_notes: notes || null
    });
    if (error) return toast("Could not save the review: " + error.message, "error");
    toast(status === "approved"
      ? (data?.applied ? "Request approved and applied." : "Request approved. Apply it manually if needed.")
      : "Request rejected.", status === "approved" ? "success" : "info");
    renderAccessPanel();
  };

  // ---------- Settings, retention, audit ----------
  async function renderSettingsPanel(sectionOverride = "personal", targetId = "") {
    const section = sectionOverride === "school" && isAd() ? "school" : "personal";
    const target = $(targetId || (section === "school" ? "admin-panel-schoolsettings" : "admin-panel-settings"));
    if (!target) return;
    await AF.loadPreferences();
    const prefs = AF.state.preferences.notification_preferences || {};
    const retention = isAd() && supabaseClient ? (await supabaseClient.rpc("get_csw_retention_stats")).data || {} : null;
    const digest = await AF.loadWeeklyDigest();
    const [{ data: school }, { data: myProfile }] = supabaseClient
      ? await Promise.all([
          supabaseClient.from("csw_school_settings").select("attendance_unmarked_status, student_avatar_updates_enabled, coach_avatar_updates_enabled, student_profile_updates_enabled, coach_profile_updates_enabled, staff_profile_updates_enabled").eq("id", "primary").maybeSingle(),
          currentSession ? supabaseClient.from("csw_profiles").select("headline,bio,links").eq("id", currentSession.id).maybeSingle() : Promise.resolve({ data: null })
        ])
      : [{ data: null }, { data: null }];
    const unmarkedStatus = school?.attendance_unmarked_status || "Absent";
    const studentAvatarUpdates = school?.student_avatar_updates_enabled !== false;
    const coachAvatarUpdates = school?.coach_avatar_updates_enabled !== false;
    const studentProfileUpdates = school?.student_profile_updates_enabled !== false;
    const coachProfileUpdates = school?.coach_profile_updates_enabled !== false;
    const staffProfileUpdates = school?.staff_profile_updates_enabled !== false;
    const role = currentSession?.role || "";
    const canEditMyProfile = role === "STUDENT" ? studentProfileUpdates : role === "COACH" ? coachProfileUpdates : staffProfileUpdates;
    const schoolCard = isAd() ? `
      <div id="school-settings-card" class="hidden bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">School Athletics Identity</h2>
        <p class="text-xs text-slate-500 mt-1">These labels appear across the public portal. Only Athletic Directors can change them.</p>
        <form onsubmit="saveSchoolSettings(event)" class="grid sm:grid-cols-2 gap-4 mt-4">
          <label class="block text-xs font-bold uppercase text-slate-600">Conference name
            <input id="edit-school-conference" type="text" required maxlength="120" placeholder="Chennai District" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
          </label>
          <label class="block text-xs font-bold uppercase text-slate-600">Division / category
            <input id="edit-school-division" type="text" required maxlength="80" placeholder="Senior School" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
          </label>

          <div class="sm:col-span-2 border-t border-slate-200 pt-4">
            <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">School Calendar &amp; Automation</h3>
            <p class="text-xs text-slate-500 mt-1">Set the school year and each season's rollover date and time. When automation is on, the background job archives due seasons and promotes students after the school year ends.</p>
          </div>
          <label class="block text-xs font-bold uppercase text-slate-600">School year starts
            <input id="edit-school-year-start" type="date" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
          </label>
          <label class="block text-xs font-bold uppercase text-slate-600">School year ends
            <input id="edit-school-year-end" type="date" class="block mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
          </label>
          <div class="sm:col-span-2">
            <div class="text-xs font-bold uppercase text-slate-600">Automatic season rollover</div>
            <p class="text-[11px] text-slate-500 mt-1">Set a month, day, and time for each season. When automation is enabled, the rollover runs on the first check after that date and time. Each season can use its own schedule.</p>
            <div id="season-rollover-fields" class="space-y-3 mt-2"></div>
          </div>
          <div class="sm:col-span-2 grid sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <label class="flex items-start gap-2 text-xs font-bold text-slate-700"><input id="edit-automation-enabled" type="checkbox" class="mt-0.5 rounded" /><span>Enable automatic season rollover</span></label>
            <label class="flex items-start gap-2 text-xs font-bold text-slate-700"><input id="edit-auto-archive" type="checkbox" class="mt-0.5 rounded" /><span>Archive sports when a season rolls over</span></label>
            <label class="flex items-start gap-2 text-xs font-bold text-slate-700"><input id="edit-auto-promote" type="checkbox" class="mt-0.5 rounded" /><span>Promote students after school year end</span></label>
            <label class="block text-[11px] font-bold uppercase text-slate-600">Time zone
              <select id="edit-automation-timezone" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-normal"></select>
            </label>
          </div>
          <div class="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
            <p id="school-automation-status" class="text-[11px] text-slate-500">Automation has not run yet.</p>
            <button type="button" onclick="runSchoolAutomation({force:true})" class="px-3 py-2 rounded-xl bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold">Run due automation now</button>
          </div>
          <div class="sm:col-span-2 border-t border-slate-200 pt-4">
            <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Recruiting Privacy</h3>
            <p class="text-xs text-slate-500 mt-1">Choose the default audience for new recruiting profiles. Each profile can override this on the Recruiting page.</p>
            <label class="block mt-3 text-xs font-bold uppercase text-slate-600">Default recruiting profile visibility
              <select id="edit-recruiting-visibility" class="mt-1 block w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm">
                <option value="admins">Athletic Directors only</option>
                <option value="staff">Athletic Directors and Coaches</option>
                <option value="student">Athletic Directors, Coaches, and the student</option>
                <option value="recruiters">Athletic Directors and assigned recruiters</option>
                <option value="all">Everyone listed above</option>
              </select>
            </label>
          </div>
          <div class="sm:col-span-2 flex justify-end">
            <button type="submit" class="px-5 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white font-bold text-sm">Save School Settings</button>
          </div>
        </form>
      </div>
    ` : "";
    const passwordCard = `
      <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">My Staff Account</span>
            <h2 class="font-display text-lg font-bold uppercase text-christwood-blue">Change My Portal Password</h2>
            <p class="mt-0.5 text-xs text-slate-500">Use at least 8 characters with lowercase, uppercase, number, and symbol.</p>
          </div>
          <form onsubmit="handleStaffSelfPasswordReset(event)" class="flex flex-wrap items-center gap-2.5">
            <input type="password" id="staff-current-self-pass" required autocomplete="current-password" placeholder="Current password" class="rounded-xl border border-slate-300 px-3.5 py-2 text-xs" />
            <input type="password" id="staff-new-self-pass" required minlength="8" placeholder="New password" title="At least 8 characters with lowercase, uppercase, number, and symbol." class="rounded-xl border border-slate-300 px-3.5 py-2 text-xs" />
            <button type="submit" class="shrink-0 rounded-xl bg-christwood-blue px-4 py-2 text-xs font-bold text-white transition hover:bg-christwood-royal">Update My Password</button>
          </form>
        </div>
      </div>`;
    const profileCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">My Profile</h3>
        <p class="text-xs text-slate-500 mt-1">${role === "STUDENT" ? "Update the photo shown across your athlete portal." : "Update the photo shown in the staff directory and across the portal."}</p>
        <div id="settings-profile-photo-card" class="mt-4"></div>
      </div>`;
    const studentProfileCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Athlete Portfolio</h3>
        <p class="text-xs text-slate-500 mt-1">Your Athletic Director controls which profile and portfolio fields you can change.</p>
        <div id="student-settings-athlete-profile" class="mt-4"><p class="text-xs text-slate-500">Loading your athlete profile...</p></div>
      </div>`;
    const studentPasswordCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <span class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">Account Security</span>
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Reset Portal Password</h3>
        <p class="text-xs text-slate-500 mt-1">Use at least 8 characters with lowercase, uppercase, number, and symbol. The Athletic Director is notified of the change.</p>
        <form onsubmit="handleStudentSelfPasswordReset(event)" class="mt-3 flex flex-wrap items-center gap-2.5">
          <input type="password" id="stu-current-self-pass" required autocomplete="current-password" placeholder="Current password" class="px-3.5 py-2 rounded-xl border border-slate-300 text-xs" />
          <input type="password" id="stu-new-self-pass" required minlength="8" placeholder="New password" title="At least 8 characters with lowercase, uppercase, number, and symbol." class="px-3.5 py-2 rounded-xl border border-slate-300 text-xs" />
          <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold transition shrink-0">Update Password</button>
        </form>
      </div>`;
    const profileDetailsCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">About Me</h3>
        <p class="text-xs text-slate-500 mt-1">Add a headline, bio, and links that appear on your profile card.</p>
        ${canEditMyProfile ? `<form onsubmit="AdvancedFeatures.saveMyProfile(event)" class="mt-4 space-y-3">
          <label class="block text-[10px] font-bold uppercase text-slate-600">Headline
            <input name="headline" maxlength="200" value="${esc(myProfile?.headline || "")}" placeholder="Coach, teacher, or athlete motto" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
          </label>
          <label class="block text-[10px] font-bold uppercase text-slate-600">Bio
            <textarea name="bio" rows="4" maxlength="4000" placeholder="Tell the athletics community about yourself" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">${esc(myProfile?.bio || "")}</textarea>
          </label>
          <label class="block text-[10px] font-bold uppercase text-slate-600">Links
            <textarea name="links" rows="3" maxlength="2000" placeholder="One URL per line" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">${esc(myProfile?.links || "")}</textarea>
          </label>
          <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save My Profile</button>
        </form>` : `<p class="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">The Athletic Director has turned off profile editing for your group.</p>`}
      </div>`;
    const commandCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Command Center View</h3>
            <p class="text-xs text-slate-500 mt-1">Choose your layout, accent color, density, and style. This only changes your own workspace.</p>
          </div>
          <span class="px-2.5 py-0.5 rounded-md bg-sky-50 text-christwood-royal border border-sky-200 text-[10px] font-extrabold uppercase tracking-wider">Personal</span>
        </div>
        <div id="workspace-settings-summary" data-workspace-summary class="mt-4"></div>
      </div>`;
    const navigationCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue mb-2">Admin Sidebar Headings</h3>
        <p class="text-xs text-slate-600">Choose how section headings such as Overview and People behave in the React admin sidebar. This only changes your own workspace.</p>
        <label class="block mt-4 font-bold uppercase text-slate-600 text-xs">Section headings
          <select id="af-nav-group-mode" onchange="AdvancedFeatures.setNavGroupMode(this)" class="block mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white">
            ${Object.entries(window.WorkspacePreferences?.NAV_GROUP_MODES || {}).map(([key, item]) => `<option value="${esc(key)}" ${window.WorkspacePreferences?.state?.navGroupMode === key ? "selected" : ""}>${esc(item.label)}</option>`).join("")}
          </select>
        </label>
        <p data-nav-group-hint class="text-[11px] text-slate-500 mt-2">${esc(window.WorkspacePreferences?.NAV_GROUP_MODES?.[window.WorkspacePreferences?.state?.navGroupMode]?.hint || "Start with section headings collapsed and open only what you need.")}</p>
      </div>`;
    const notificationsCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue mb-3">Notifications</h3>
        <div class="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-xs text-slate-700">
          ${[["announcements", "Announcements"], ["schedule", "Schedule changes"], ["scores", "Final scores"], ["forms", "New form responses"], ["photos", "Photo submissions"], ["chat", "Team chat"], ["volunteer", "Volunteer needs"], ["travel", "Bus and travel updates"], ["equipment", "Equipment reminders"], ["awards", "Awards"]].map(([key, label]) => `<label class="flex items-center gap-2.5"><input type="checkbox" data-pref="${key}" ${prefs[key] !== false ? "checked" : ""} class="rounded" /> ${label}</label>`).join("")}
        </div>
        <label class="block mt-4 font-bold uppercase text-slate-600 text-xs">Digest
          <select id="af-digest-frequency" class="block mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
            <option value="instant" ${prefs.digest === "instant" ? "selected" : ""}>Instant</option>
            <option value="weekly" ${prefs.digest === "weekly" || !prefs.digest ? "selected" : ""}>Weekly</option>
            <option value="off" ${prefs.digest === "off" ? "selected" : ""}>Off</option>
          </select>
        </label>
        <div class="grid grid-cols-2 gap-3 mt-4">
          <label class="font-bold uppercase text-slate-600 text-xs">Quiet from<input id="af-quiet-start" type="time" value="${esc(prefs.quietStart || "21:00")}" class="block mt-1.5 w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs" /></label>
          <label class="font-bold uppercase text-slate-600 text-xs">Quiet until<input id="af-quiet-end" type="time" value="${esc(prefs.quietEnd || "07:00")}" class="block mt-1.5 w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs" /></label>
        </div>
        <button type="button" onclick="AdvancedFeatures.saveSettings()" class="mt-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save Notification Settings</button>
      </div>`;
    const attendancePersonalCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue mb-3">Attendance Lock</h3>
        <label class="flex items-start gap-2.5 text-xs text-slate-700"><input type="checkbox" id="af-attendance-lock-setting" ${AF.state.preferences.attendance_lock !== false ? "checked" : ""} class="rounded mt-0.5" /> Lock portal navigation, browser back, and page unload while attendance mode is open. A coach/AD password is required to exit.</label>
        <p class="text-[11px] text-slate-500 mt-2">The operating system's app switcher cannot be blocked by a web page. Switching away is detected and the device stays locked when you return.</p>
        <button type="button" onclick="AdvancedFeatures.saveSettings()" class="mt-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save Attendance Lock</button>
      </div>`;
    const digestCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue mb-2">This Week's Digest</h3>
        <div class="text-xs text-slate-700 space-y-2">
          <div><span class="font-bold">${digest?.games?.length || 0}</span> contest(s), <span class="font-bold">${digest?.practices?.length || 0}</span> practice(s), <span class="font-bold">${digest?.forms?.length || 0}</span> open form(s).</div>
          ${(digest?.games || []).slice(0, 5).map(game => `<div>• ${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent || "Opponent")} · ${esc(formatDate(game.date))}</div>`).join("")}
        </div>
      </div>`;
    const attendanceDefaultCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue mb-2">Attendance Default</h3>
        <label class="block text-xs font-bold uppercase text-slate-600">When an athlete is not marked
          <select id="af-attendance-unmarked-setting" class="mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white">
            ${["Absent", "Tardy", "Excused", "Present"].map(status => `<option value="${status}" ${unmarkedStatus === status ? "selected" : ""}>Mark ${status.toLowerCase()}</option>`).join("")}
          </select>
        </label>
        <p class="text-[11px] text-slate-500 mt-2">Applies when a coach or attendance leader applies a session.</p>
        <button type="button" onclick="AdvancedFeatures.saveSettings()" class="mt-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save Attendance Default</button>
      </div>`;
    const photoPermissionsCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue mb-2">Profile Photo Permissions</h3>
        <p class="text-xs text-slate-600">Control whether students and coaches can change their own profile picture. Athletic Directors can always update staff photos from the Staff Directory.</p>
        <div class="mt-4 space-y-3 text-xs text-slate-700">
          <label class="flex items-start gap-2.5"><input type="checkbox" id="af-student-avatar-updates" ${studentAvatarUpdates ? "checked" : ""} class="rounded mt-0.5" /> Students can update their own profile photo.</label>
          <label class="flex items-start gap-2.5"><input type="checkbox" id="af-coach-avatar-updates" ${coachAvatarUpdates ? "checked" : ""} class="rounded mt-0.5" /> Coaches can update their own profile photo.</label>
        </div>
        <button type="button" onclick="AdvancedFeatures.saveSettings()" class="mt-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save Photo Permissions</button>
      </div>`;
    const profilePermissionsCard = `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue mb-2">Profile Editing Permissions</h3>
        <p class="text-xs text-slate-600">Control which groups can edit their headline, bio, and links. Photos have separate controls above.</p>
        <div class="mt-4 space-y-3 text-xs text-slate-700">
          <label class="flex items-start gap-2.5"><input type="checkbox" id="af-student-profile-updates" ${studentProfileUpdates ? "checked" : ""} class="rounded mt-0.5" /> Students can edit their own profile.</label>
          <label class="flex items-start gap-2.5"><input type="checkbox" id="af-coach-profile-updates" ${coachProfileUpdates ? "checked" : ""} class="rounded mt-0.5" /> Coaches can edit their own profile.</label>
          <label class="flex items-start gap-2.5"><input type="checkbox" id="af-staff-profile-updates" ${staffProfileUpdates ? "checked" : ""} class="rounded mt-0.5" /> AD, nurse, and supervisor accounts can edit their own profile.</label>
        </div>
        <button type="button" onclick="AdvancedFeatures.saveSettings()" class="mt-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save Profile Permissions</button>
      </div>`;
    const retentionCard = isAd() ? `
      <div class="rounded-xl border border-slate-200 p-5">
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue mb-2">Retention &amp; Audit</h3>
        <div class="grid sm:grid-cols-3 gap-3 text-xs text-slate-700">
          <div class="rounded-lg bg-slate-50 p-3"><div class="font-bold text-lg">${retention?.formSubmissionsOlderThanYear ?? "-"}</div><div>form responses older than 1 year</div></div>
          <div class="rounded-lg bg-slate-50 p-3"><div class="font-bold text-lg">${retention?.chatMessagesOlderThanYear ?? "-"}</div><div>chat messages older than 1 year</div></div>
          <div class="rounded-lg bg-slate-50 p-3"><div class="font-bold text-lg">${retention?.auditRowsOlderThanYear ?? "-"}</div><div>audit rows older than 1 year</div></div>
        </div>
        <div class="flex flex-wrap gap-2 mt-4">
          <button type="button" onclick="AdvancedFeatures.purgeOldForms()" class="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">Purge Form Responses Older Than 1 Year</button>
          <button type="button" onclick="AdvancedFeatures.purgeReadNotifications()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Clear Read Notifications</button>
          <button type="button" onclick="AdvancedFeatures.exportAuditCsv()" class="px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Export Audit CSV</button>
        </div>
        <div class="flex flex-wrap gap-2 mt-4">
          <input id="af-audit-filter" placeholder="Filter audit by action, entity, or record" class="flex-1 min-w-[12rem] px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <button type="button" onclick="AdvancedFeatures.filterAudit()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Filter</button>
        </div>
        <div id="af-audit-results" class="mt-3"></div>
      </div>` : "";
    const isStudent = role === "STUDENT";
    const personalSection = isStudent ? `
      <div class="space-y-5">
        ${profileCard}
        ${studentProfileCard}
        ${studentPasswordCard}
      </div>` : `
      <div class="space-y-5">
        ${profileCard}
        ${profileDetailsCard}
        ${passwordCard}
        ${commandCard}
        ${navigationCard}
        <div class="grid lg:grid-cols-2 gap-5">
          ${notificationsCard}
          ${attendancePersonalCard}
        </div>
        ${digestCard}
      </div>`;
    const schoolSection = isAd() ? `
      <div class="space-y-5">
        ${schoolCard}
        <div class="grid lg:grid-cols-2 gap-5">
          ${attendanceDefaultCard}
          ${photoPermissionsCard}
          ${profilePermissionsCard}
        </div>
        ${retentionCard}
      </div>` : "";
    target.innerHTML = panel(
      section === "school" ? "School Settings" : "Personal Settings",
      section === "school" ? "School-wide defaults for the athletics portal." : isStudent ? "Your profile, portfolio, and sign-in." : "Your account, profile, notifications, and workspace preferences.",
      section === "school" ? schoolSection : personalSection
    );
    window.WorkspacePreferences?.renderSettingsSummary?.("workspace-settings-summary");
    if (section === "personal") {
      window.ProfilePhoto?.renderSettingsCard?.();
      if (isStudent) window.AthleteProfile?.renderStudentCard?.("student-settings-athlete-profile");
    } else renderSchoolIdentity();
  }
  AF.renderSettingsPanel = renderSettingsPanel;

  AF.openPersonalSettings = async function () {
    if (!currentSession) return toast("Sign in to open your personal settings.", "error");
    const modal = $("personal-settings-modal");
    if (!modal) return;
    modal.classList.remove("hidden");
    document.body.classList.add("overflow-hidden");
    await renderSettingsPanel("personal", "personal-settings-modal-body");
  };

  AF.closePersonalSettings = function () {
    $("personal-settings-modal")?.classList.add("hidden");
    document.body.classList.remove("overflow-hidden");
  };

  AF.saveMyProfile = async function (event) {
    event.preventDefault();
    if (!supabaseClient || !currentSession) return toast("Sign in to update your profile.", "error");
    const form = event.target;
    const payload = {
      p_headline: String(form.elements.headline?.value || "").trim(),
      p_bio: String(form.elements.bio?.value || "").trim(),
      p_links: String(form.elements.links?.value || "").trim()
    };
    const { error } = await supabaseClient.rpc("update_my_profile", payload);
    if (error) return toast("Could not update your profile: " + error.message, "error");
    toast("Profile updated.", "success");
    await renderSettingsPanel("personal", "personal-settings-modal-body");
  };

  AF.setNavGroupMode = function (select) {
    const mode = select?.value;
    window.WorkspacePreferences?.setNavGroupMode?.(mode);
    const hint = document.querySelector("[data-nav-group-hint]");
    if (hint) hint.textContent = window.WorkspacePreferences?.NAV_GROUP_MODES?.[mode]?.hint || "";
  };

  AF.saveSettings = async function () {
    const prefs = { ...(AF.state.preferences.notification_preferences || {}) };
    document.querySelectorAll("[data-pref]").forEach(input => { prefs[input.getAttribute("data-pref")] = input.checked; });
    const digestEl = $("af-digest-frequency");
    const quietStartEl = $("af-quiet-start");
    const quietEndEl = $("af-quiet-end");
    if (digestEl) prefs.digest = digestEl.value || "weekly";
    if (quietStartEl) prefs.quietStart = quietStartEl.value || "21:00";
    if (quietEndEl) prefs.quietEnd = quietEndEl.value || "07:00";
    const lockEl = $("af-attendance-lock-setting");
    const preferencePatch = { notification_preferences: prefs };
    if (lockEl) preferencePatch.attendance_lock = lockEl.checked;
    const ok = await AF.savePreferences(preferencePatch);
    const unmarkedEl = $("af-attendance-unmarked-setting");
    const studentAvatarEl = $("af-student-avatar-updates");
    const coachAvatarEl = $("af-coach-avatar-updates");
    const studentProfileEl = $("af-student-profile-updates");
    const coachProfileEl = $("af-coach-profile-updates");
    const staffProfileEl = $("af-staff-profile-updates");
    if (ok && isAd() && (unmarkedEl || studentAvatarEl || coachAvatarEl || studentProfileEl || coachProfileEl || staffProfileEl)) {
      const schoolPatch = { id: "primary", updated_at: new Date().toISOString() };
      if (unmarkedEl) schoolPatch.attendance_unmarked_status = ["Present", "Tardy", "Excused", "Absent"].includes(unmarkedEl.value) ? unmarkedEl.value : "Absent";
      if (studentAvatarEl) schoolPatch.student_avatar_updates_enabled = studentAvatarEl.checked;
      if (coachAvatarEl) schoolPatch.coach_avatar_updates_enabled = coachAvatarEl.checked;
      if (studentProfileEl) schoolPatch.student_profile_updates_enabled = studentProfileEl.checked;
      if (coachProfileEl) schoolPatch.coach_profile_updates_enabled = coachProfileEl.checked;
      if (staffProfileEl) schoolPatch.staff_profile_updates_enabled = staffProfileEl.checked;
      const { error } = await supabaseClient.from("csw_school_settings").upsert(schoolPatch, { onConflict: "id" });
      if (error) return toast("Settings saved, but the school-wide options were not: " + error.message, "error");
      void window.ProfilePhoto?.loadPermissions?.(true);
    }
    if (ok) toast("Settings saved.", "success");
  };

  AF.loadWeeklyDigest = async function () {
    if (!supabaseClient || !currentSession) return null;
    const { data, error } = await supabaseClient.rpc("get_csw_weekly_digest");
    if (error) {
      console.warn("Could not load weekly digest:", error.message);
      return null;
    }
    return data || {};
  };

  AF.purgeOldForms = async function () {
    if (!isAd()) return;
    if (!(await appConfirm({ title: "Purge old form responses?", message: "Delete team form responses older than one year? This cannot be undone.", confirmLabel: "Purge Responses", tone: "warning" }))) return;
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - 1);
    const { data, error } = await supabaseClient.rpc("purge_old_form_submissions", { p_before: cutoff.toISOString() });
    if (error) return toast("Could not purge responses: " + error.message, "error");
    toast(`${data || 0} response(s) purged.`, "success");
    renderSettingsPanel("school");
  };

  AF.purgeReadNotifications = async function () {
    const { data, error } = await supabaseClient.rpc("purge_read_notifications");
    if (error) return toast("Could not clear notifications: " + error.message, "error");
    toast(`${data || 0} read notification(s) cleared.`, "success");
    AF.loadNotifications();
  };

  AF.filterAudit = async function () {
    const target = $("af-audit-results");
    if (!target || !isAd()) return;
    const filter = ($("af-audit-filter")?.value || "").trim();
    let query = supabaseClient.from("csw_audit_log")
      .select("id,actor_id,action,entity,record_id,team_id,occurred_at")
      .order("occurred_at", { ascending: false })
      .limit(100);
    if (filter) query = query.or(`action.ilike.%${filter}%,entity.ilike.%${filter}%,record_id.ilike.%${filter}%`);
    const { data, error } = await query;
    if (error) {
      target.innerHTML = `<p class="text-xs text-rose-700">${esc(error.message)}</p>`;
      return;
    }
    target.innerHTML = `<div class="overflow-x-auto"><table class="w-full text-left text-xs"><thead class="text-[10px] uppercase text-slate-500"><tr><th class="py-1 pr-2">When</th><th class="py-1 pr-2">Action</th><th class="py-1 pr-2">Entity</th><th class="py-1">Record</th></tr></thead><tbody>${(data || []).map(row => `<tr class="border-t border-slate-100"><td class="py-1 pr-2">${esc(formatDate(row.occurred_at))}</td><td class="py-1 pr-2">${esc(row.action)}</td><td class="py-1 pr-2">${esc(row.entity)}</td><td class="py-1">${esc(row.record_id || "")}</td></tr>`).join("") || `<tr><td colspan="4" class="py-2 text-slate-500">No matching entries.</td></tr>`}</tbody></table></div>`;
  };

  AF.exportAuditCsv = async function () {
    if (!isAd()) return;
    const { data, error } = await supabaseClient.from("csw_audit_log")
      .select("occurred_at,actor_id,action,entity,record_id,team_id")
      .order("occurred_at", { ascending: false })
      .limit(1000);
    if (error) return toast("Could not export audit log: " + error.message, "error");
    const rows = [["Occurred At", "Actor", "Action", "Entity", "Record", "Team"]];
    (data || []).forEach(row => rows.push([row.occurred_at, row.actor_id, row.action, row.entity, row.record_id, row.team_id]));
    const csv = rows.map(row => row.map(value => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "Christwood_Audit_Log.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  window.openPersonalSettings = () => AF.openPersonalSettings();
  window.closePersonalSettings = () => AF.closePersonalSettings();
})();
