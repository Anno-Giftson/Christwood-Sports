(function (global) {
  "use strict";

  const FEATURE_TAB = {
    attendance_mode: "attendance",
    game_scores: "games",
    team_roster: "rosters",
    forms_review: "forms",
    photos_review: "photos",
    volunteers: "volunteers",
    tryouts: "tryouts",
    teamops: "teamops",
    facilities: "facilities",
    equipment: "teamops",
    progress_notes: "progress",
    media: "media",
    announcements: "news",
    awards: "awards",
    honors: "honors",
    pages: "pages",
    notifications: "notifications"
  };

  const TAB_FEATURE = {
    gameday: "game_scores",
    gamedaylive: "game_scores",
    safetyops: "game_scores",
    gatepass: "game_scores",
    matchprep: "team_roster"
  };

  const FEATURE_LABELS = {
    attendance_mode: "Attendance",
    game_scores: "Schedules & Scores",
    team_roster: "Programs & Rosters",
    forms_review: "Forms Review",
    photos_review: "Photo Review",
    volunteers: "Volunteers",
    tryouts: "Tryouts",
    teamops: "Team Ops",
    facilities: "Facilities",
    equipment: "Equipment",
    progress_notes: "Student Progress",
    media: "Photos & Media",
    announcements: "Announcements",
    awards: "Awards",
    honors: "Honors",
    pages: "Pages",
    notifications: "Notifications"
  };

  const $ = id => document.getElementById(id);
  const esc = value => (typeof global.escapeHtml === "function"
    ? global.escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof global.showToast === "function" ? global.showToast(message, tone) : console.log(message));
  const isAd = () => global.currentSession?.role === "AD";
  const supervisorTeamIds = () => {
    const session = global.currentSession;
    if (!session || (session.role !== "SUPERVISOR" && session.supervisorActive !== true)) return null;
    return Array.isArray(session.assignedTeamIds) && session.assignedTeamIds.length ? session.assignedTeamIds : null;
  };
  const teamAllowed = teamId => {
    const assigned = supervisorTeamIds();
    return !assigned || !teamId || assigned.includes(teamId);
  };
  const teams = () => {
    const all = global.state?.teams || [];
    const assigned = supervisorTeamIds();
    return assigned ? all.filter(team => assigned.includes(team.id)) : all;
  };
  const teamName = teamId => teams().find(team => team.id === teamId)?.name || teamId || "All sports";
  const formatDate = value => {
    if (!value) return "";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  const formatDateTime = value => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };
  const dateInputValue = value => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const offset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 16);
  };
  const unique = values => [...new Set((values || []).filter(Boolean))];

  function featuresForTab(tab) {
    const explicit = TAB_FEATURE[tab] ? [TAB_FEATURE[tab]] : [];
    const mapped = Object.keys(FEATURE_TAB).filter(key => FEATURE_TAB[key] === tab);
    return unique([...explicit, ...mapped]);
  }

  function featureForTab(tab) {
    return featuresForTab(tab)[0] || "";
  }

  function featureLabel(key) {
    return FEATURE_LABELS[key] || String(key || "").replace(/_/g, " ");
  }

  function assignmentState(assignment, now = new Date()) {
    if (!assignment) return "missing";
    if (assignment.status === "revoked") return "revoked";
    const start = new Date(assignment.startsAt || assignment.starts_at);
    const end = new Date(assignment.endsAt || assignment.ends_at);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "unknown";
    if (now >= start && now < end && assignment.status !== "completed") return "active";
    if (now < start) return "upcoming";
    return "completed";
  }

  function verificationLabel(status) {
    return {
      not_submitted: "No certificate submitted",
      pending: "Waiting for AD review",
      verified: "Verified",
      rejected: "Rejected",
      expired: "Expired"
    }[status] || "No certificate submitted";
  }

  function complianceStatus(row = {}, today = new Date()) {
    const issues = [];
    let level = "green";
    const bump = next => {
      if (next === "red") level = "red";
      else if (next === "amber" && level !== "red") level = "amber";
    };
    const expiry = row.physical_expires_on ? new Date(`${row.physical_expires_on}T12:00:00`) : null;
    const days = expiry ? Math.ceil((expiry - today) / 86400000) : null;
    if (!row.physical_status || row.physical_status === "pending") {
      issues.push("Physical not recorded");
      bump("red");
    } else if (row.physical_status === "expired" || (days !== null && days < 0)) {
      issues.push("Physical expired");
      bump("red");
    } else if (days !== null && days <= 30) {
      issues.push(`Physical expires in ${days} day${days === 1 ? "" : "s"}`);
      bump("amber");
    }
    if (row.media_consent === false) {
      issues.push("Media consent withheld");
      bump("amber");
    }
    if (!row.emergency_contact_name || !row.emergency_contact_phone) {
      issues.push("Emergency contact missing");
      bump("red");
    }
    if (Number(row.formsRequired || 0) > Number(row.formsSubmitted || 0)) {
      issues.push(`${Number(row.formsRequired) - Number(row.formsSubmitted)} form(s) outstanding`);
      bump("amber");
    }
    return { level, issues };
  }

  function heatGuidance(heatIndexC) {
    const value = Number(heatIndexC);
    if (!Number.isFinite(value)) return { level: "unknown", action: "proceed", text: "Enter a heat index to see guidance." };
    if (value >= 40) return { level: "red", action: "stop", text: "Stop outdoor activity. Move indoors or postpone." };
    if (value >= 35) return { level: "red", action: "delay", text: "Delay or shorten activity. Add mandatory water breaks." };
    if (value >= 32) return { level: "amber", action: "modify", text: "Modify activity: extra water, shade, and frequent rest." };
    return { level: "green", action: "proceed", text: "Heat index is in the routine range. Keep water available." };
  }

  function lightningGuidance(distanceKm) {
    const value = Number(distanceKm);
    if (!Number.isFinite(value)) return { level: "unknown", action: "proceed", text: "Enter lightning distance to see guidance." };
    if (value <= 10) return { level: "red", action: "stop", text: "Lightning is within 10 km. Clear the field and shelter." };
    if (value <= 15) return { level: "amber", action: "delay", text: "Lightning is close. Pause activity and monitor." };
    return { level: "green", action: "proceed", text: "No immediate lightning threat recorded." };
  }

  function aqiGuidance(aqi) {
    const value = Number(aqi);
    if (!Number.isFinite(value)) return { level: "unknown", action: "proceed", text: "Enter AQI to see guidance." };
    if (value > 150) return { level: "red", action: "stop", text: "AQI is unhealthy. Move activity indoors or cancel." };
    if (value > 100) return { level: "amber", action: "modify", text: "AQI is elevated. Reduce intense outdoor exertion." };
    return { level: "green", action: "proceed", text: "AQI is acceptable for outdoor activity." };
  }

  function makePassCode() {
    const random = Math.random().toString(36).slice(2, 8).toUpperCase();
    return `CSW-${Date.now().toString(36).toUpperCase()}-${random}`;
  }

  global.SupervisorTools = {
    FEATURE_TAB,
    FEATURE_LABELS,
    featureForTab,
    featuresForTab,
    featureLabel,
    assignmentState,
    verificationLabel,
    complianceStatus,
    heatGuidance,
    lightningGuidance,
    aqiGuidance,
    makePassCode
  };

  const state = {
    workspace: null,
    directory: [],
    assignments: [],
    verifications: [],
    loading: false,
    complianceRows: [],
    complianceTeam: "",
    complianceLevel: "all",
    complianceQuery: "",
    safetyVenues: [],
    safetyWeather: [],
    safetyInjuries: [],
    gateEvents: [],
    gatePasses: [],
    gateEventId: "",
    refreshing: null
  };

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

  function chip(label, tone = "slate") {
    const classes = {
      green: "bg-emerald-100 text-emerald-800 border-emerald-200",
      amber: "bg-amber-100 text-amber-800 border-amber-200",
      red: "bg-rose-100 text-rose-800 border-rose-200",
      sky: "bg-sky-100 text-christwood-blue border-sky-200",
      slate: "bg-slate-100 text-slate-700 border-slate-200",
      violet: "bg-violet-100 text-violet-800 border-violet-200"
    }[tone] || "bg-slate-100 text-slate-700 border-slate-200";
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wide ${classes}">${esc(label)}</span>`;
  }

  async function refreshSession() {
    if (!global.supabaseClient || !global.currentSession) return null;
    if (state.refreshing) return state.refreshing;
    state.refreshing = (async () => {
      try {
        const { data, error } = await global.supabaseClient.rpc("get_my_csw_supervisor_workspace");
        if (error) {
          console.warn("Could not load supervisor workspace:", error.message);
          global.currentSession.supervisorActive = false;
          global.currentSession.supervisorAssignments = [];
          global.currentSession.supervisorFeatures = [];
          global.currentSession.supervisorVerification = { status: "not_submitted" };
          if (global.currentSession.role === "SUPERVISOR") global.currentSession.assignedTeamIds = [];
          if (typeof global.updateAuthUI === "function") global.updateAuthUI();
          return null;
        }
        state.workspace = data || null;
        const assignments = Array.isArray(data?.assignments) ? data.assignments : [];
        const active = assignments.filter(item => item.isActive);
        global.currentSession.supervisorAssignments = assignments;
        global.currentSession.supervisorActive = active.length > 0;
        global.currentSession.supervisorFeatures = unique(active.flatMap(item => item.features || []));
        if (active.length) {
          const scopedTeams = unique(active.map(item => item.teamId).filter(Boolean));
          global.currentSession.assignedTeamIds = active.some(item => !item.teamId)
            ? (global.state?.teams || []).map(team => team.id)
            : scopedTeams;
        } else if (global.currentSession.role === "SUPERVISOR") {
          global.currentSession.assignedTeamIds = [];
        }
        global.currentSession.supervisorVerification = data?.verification || { status: "not_submitted" };
        if (typeof global.updateAuthUI === "function") global.updateAuthUI();
        global.AdvancedFeatures?.loadFeatureAccess?.(true);
        return data;
      } catch (error) {
        console.warn("Supervisor workspace refresh skipped:", error);
        return null;
      } finally {
        state.refreshing = null;
      }
    })();
    return state.refreshing;
  }

  async function loadAdminSupervisorData() {
    const client = global.supabaseClient;
    if (!client) return;
    const [directoryResult, assignmentsResult, verificationsResult] = await Promise.all([
      client.rpc("get_csw_supervisor_directory"),
      client.rpc("get_csw_supervisor_assignments"),
      client.from("csw_supervisor_verifications").select("*").order("submitted_at", { ascending: false })
    ]);
    if (directoryResult.error) throw directoryResult.error;
    if (assignmentsResult.error) throw assignmentsResult.error;
    state.directory = Array.isArray(directoryResult.data) ? directoryResult.data : [];
    state.assignments = Array.isArray(assignmentsResult.data) ? assignmentsResult.data : [];
    state.verifications = verificationsResult.error ? [] : (verificationsResult.data || []);
  }

  function supervisorAccountOptions(selectedId = "") {
    return state.directory
      .filter(person => person.role !== "AD")
      .map(person => `<option value="${esc(person.userId)}" ${person.userId === selectedId ? "selected" : ""}>${esc(person.name || person.email)} · ${esc(person.role)}${person.verificationStatus === "verified" ? " · verified" : ""}</option>`)
      .join("");
  }

  function verificationRow(person) {
    const verification = state.verifications.find(item => item.user_id === person.userId);
    const status = person.verificationStatus || verification?.status || "not_submitted";
    const tone = status === "verified" ? "green" : status === "pending" ? "amber" : status === "rejected" ? "red" : "slate";
    const actions = [];
    if (verification?.document_path) {
      actions.push(`<button type="button" onclick="SupervisorOps.openVerificationFile('${esc(person.userId)}')" class="text-[10px] font-bold text-sky-700 hover:underline">View file</button>`);
    }
    if (status === "pending") {
      actions.push(`<button type="button" onclick="SupervisorOps.reviewVerification('${esc(person.userId)}', 'verified')" class="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">Approve</button>`);
      actions.push(`<button type="button" onclick="SupervisorOps.reviewVerification('${esc(person.userId)}', 'rejected')" class="px-2 py-1 rounded-lg bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-bold">Reject</button>`);
    }
    return `<div class="rounded-xl border border-slate-200 p-3 flex flex-wrap items-start justify-between gap-2">
      <div>
        <div class="text-sm font-bold text-slate-900">${esc(person.name || person.email)}</div>
        <div class="text-[11px] text-slate-500">${esc(person.email)} · ${esc(person.role)} · ${person.activeAssignments || 0} active assignment${Number(person.activeAssignments || 0) === 1 ? "" : "s"}</div>
        <div class="flex flex-wrap items-center gap-2 mt-1">${chip(verificationLabel(status), tone)}${person.verificationExpiresOn ? `<span class="text-[10px] text-slate-500">Expires ${esc(formatDate(person.verificationExpiresOn))}</span>` : ""}</div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        ${actions.join("")}
        <button type="button" onclick="SupervisorOps.prefillAssignment('${esc(person.userId)}')" class="px-2 py-1 rounded-lg bg-sky-100 text-christwood-blue text-[10px] font-bold">Assign</button>
      </div>
    </div>`;
  }

  function assignmentCard(assignment, showActions = true) {
    const status = assignmentState(assignment);
    const tone = status === "active" ? "green" : status === "upcoming" ? "sky" : status === "revoked" ? "red" : "slate";
    return `<div class="rounded-xl border border-slate-200 p-3">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div class="text-sm font-bold text-slate-900">${esc(assignment.title || "Supervision")}</div>
          <div class="text-[11px] text-slate-500">${esc(assignment.name || assignment.email || "")} · ${esc(teamName(assignment.teamId))}</div>
          <div class="text-[11px] text-slate-500">${esc(formatDateTime(assignment.startsAt))} – ${esc(formatDateTime(assignment.endsAt))}</div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${chip(status, tone)}
          ${showActions && status !== "revoked" ? `<button type="button" onclick="SupervisorOps.revokeAssignment('${esc(assignment.id)}')" class="text-[10px] font-bold text-rose-600 hover:underline">Revoke</button>` : ""}
        </div>
      </div>
      <div class="flex flex-wrap gap-1.5 mt-2">${(assignment.features || []).map(feature => chip(featureLabel(feature), "violet")).join("")}</div>
      ${assignment.notes ? `<p class="text-[11px] text-slate-600 mt-2">${esc(assignment.notes)}</p>` : ""}
    </div>`;
  }

  function renderAdminSupervisorHtml() {
    const pending = state.directory.filter(person => person.verificationStatus === "pending");
    const verified = state.directory.filter(person => person.verificationStatus === "verified");
    const active = state.assignments.filter(item => item.isActive);
    const upcoming = state.assignments.filter(item => assignmentState(item) === "upcoming");
    return `
      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${active.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Active assignments</div></div>
        <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-christwood-blue">${upcoming.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Upcoming</div></div>
        <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-700">${pending.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Certificates to review</div></div>
        <div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="text-2xl font-bold text-slate-700">${verified.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Verified people</div></div>
      </div>

      <div class="grid lg:grid-cols-2 gap-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Create a supervisor account</h3>
          <p class="text-[11px] text-slate-500 mb-3">Dedicated supervisor accounts can sign in without parent links or coach permissions. They only see the supervision work you assign.</p>
          <form onsubmit="SupervisorOps.createSupervisorAccount(event)" class="grid sm:grid-cols-2 gap-2">
            <input name="fullName" required maxlength="200" placeholder="Full name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="email" required type="email" maxlength="320" placeholder="Email" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="phone" required maxlength="100" placeholder="Phone" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Create account</button>
          </form>
        </div>

        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Assign supervision</h3>
          <p class="text-[11px] text-slate-500 mb-3">Only people with an approved certificate can receive a time-limited assignment. Access ends automatically at the end time.</p>
          <form onsubmit="SupervisorOps.createAssignment(event)" class="grid sm:grid-cols-2 gap-2">
            <label class="sm:col-span-2 text-[10px] font-bold uppercase text-slate-600">Person
              <select name="userId" id="supervisor-assign-user" required class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">${supervisorAccountOptions() || `<option value="">No accounts available</option>`}</select>
            </label>
            <input name="title" required maxlength="160" placeholder="Assignment title" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="teamId" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">All sports</option>${teams().map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}</select>
            <input name="startsAt" type="datetime-local" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="endsAt" type="datetime-local" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <div class="sm:col-span-2 grid sm:grid-cols-2 gap-1 rounded-xl border border-slate-200 p-2">
              ${Object.entries(FEATURE_LABELS).map(([key, label]) => `<label class="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"><input type="checkbox" name="features" value="${esc(key)}" class="rounded" /> ${esc(label)}</label>`).join("")}
            </div>
            <textarea name="notes" rows="2" maxlength="2000" placeholder="Instructions for this supervisor" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Create time-limited assignment</button>
          </form>
        </div>
      </div>

      <div class="grid lg:grid-cols-2 gap-4 mt-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Certificate review</h3>
          <div class="space-y-2 max-h-[28rem] overflow-y-auto">
            ${state.directory.length ? state.directory.filter(person => person.role !== "AD").map(verificationRow).join("") : `<p class="text-xs text-slate-500">No accounts yet. Create a supervisor account or invite a parent first.</p>`}
          </div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Assignments</h3>
          <div class="space-y-2 max-h-[28rem] overflow-y-auto">
            ${state.assignments.length ? state.assignments.map(item => assignmentCard(item)).join("") : `<p class="text-xs text-slate-500">No supervision assignments yet.</p>`}
          </div>
        </div>
      </div>
    `;
  }

  async function renderAdminSupervisorPanel() {
    const target = $("admin-panel-supervisor");
    if (!target) return;
    target.innerHTML = panel("Supervision", "Create supervisor accounts, review background certificates, and grant time-limited access to selected tools.", `<p class="text-sm text-slate-500">Loading supervision settings...</p>`);
    if (!global.supabaseClient || !global.currentSession) return;
    if (!isAd()) return renderSupervisorWorkspacePanel();
    try {
      await loadAdminSupervisorData();
      target.innerHTML = panel("Supervision", "Create supervisor accounts, review background certificates, and grant time-limited access to selected tools.", renderAdminSupervisorHtml());
    } catch (error) {
      target.innerHTML = panel("Supervision", "Supervisor management", `<p class="text-sm text-rose-700">Could not load supervision settings: ${esc(error.message || error)}</p>`);
    }
  }

  function verificationPanel(verification = {}) {
    const status = verification.status || "not_submitted";
    const tone = status === "verified" ? "green" : status === "pending" ? "amber" : status === "rejected" ? "red" : "slate";
    return `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Background verification</h3>
          <p class="text-xs text-slate-500 mt-1">Upload a private certificate, clearance letter, or background-check document. Only you and the Athletic Director can open it.</p>
        </div>
        ${chip(verificationLabel(status), tone)}
      </div>
      ${verification.documentName ? `<p class="text-[11px] text-slate-600 mt-3">On file: ${esc(verification.documentName)}${verification.expiresOn ? ` · expires ${esc(formatDate(verification.expiresOn))}` : ""}</p>` : ""}
      ${verification.reviewNotes ? `<p class="text-[11px] text-rose-700 mt-2">Review note: ${esc(verification.reviewNotes)}</p>` : ""}
      <form onsubmit="SupervisorOps.uploadVerification(event)" class="grid sm:grid-cols-2 gap-2 mt-4">
        <input name="document" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <select name="documentType" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">
          <option value="background_check">Background check</option>
          <option value="certificate">Certificate</option>
          <option value="clearance_letter">Clearance letter</option>
          <option value="training">Training record</option>
        </select>
        <input name="issuedOn" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <input name="expiresOn" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Submit for AD review</button>
      </form>
      <p class="text-[10px] text-slate-500 mt-2">Files are stored in a private bucket. Uploads are limited to PDF, JPG, PNG, and WebP under 10 MB.</p>
    </div>`;
  }

  function workspaceAssignmentCard(assignment) {
    const status = assignmentState(assignment);
    const features = (assignment.features || []).filter(feature => FEATURE_TAB[feature]);
    return `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">${esc(teamName(assignment.teamId))}</div>
          <h3 class="font-display text-xl font-bold text-christwood-blue">${esc(assignment.title || "Supervision")}</h3>
          <p class="text-xs text-slate-500">${esc(formatDateTime(assignment.startsAt))} – ${esc(formatDateTime(assignment.endsAt))}</p>
        </div>
        ${chip(status, status === "active" ? "green" : status === "upcoming" ? "sky" : "slate")}
      </div>
      ${assignment.notes ? `<p class="text-xs text-slate-600 mt-2">${esc(assignment.notes)}</p>` : ""}
      <div class="flex flex-wrap gap-1.5 mt-3">${features.map(feature => chip(featureLabel(feature), "violet")).join("") || `<span class="text-[11px] text-slate-500">No tools attached.</span>`}</div>
      <div class="flex flex-wrap gap-2 mt-4">
        ${features.map(feature => {
          const tab = FEATURE_TAB[feature];
          return `<button type="button" onclick="switchAdminTab('${esc(tab)}')" class="px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">${esc(featureLabel(feature))}</button>`;
        }).join("")}
      </div>
    </div>`;
  }

  function renderWorkspaceHtml() {
    const data = state.workspace || {};
    const assignments = Array.isArray(data.assignments) ? data.assignments : [];
    const active = assignments.filter(item => assignmentState(item) === "active");
    const upcoming = assignments.filter(item => assignmentState(item) === "upcoming");
    if (global.currentSession) {
      const scopedTeams = unique(active.map(item => item.teamId).filter(Boolean));
      global.currentSession.assignedTeamIds = active.some(item => !item.teamId)
        ? (global.state?.teams || []).map(team => team.id)
        : scopedTeams;
    }
    const verification = data.verification || { status: "not_submitted" };
    return `
      <div class="grid sm:grid-cols-3 gap-3 mb-5">
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${active.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Active now</div></div>
        <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-christwood-blue">${upcoming.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Upcoming</div></div>
        <div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="text-sm font-bold text-slate-800">${esc(verificationLabel(verification.status))}</div><div class="text-[10px] font-bold uppercase text-slate-500">Verification</div></div>
      </div>

      ${active.length ? `<div class="grid lg:grid-cols-2 gap-4">${active.map(workspaceAssignmentCard).join("")}</div>` : `<div class="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
        <div class="mx-auto w-12 h-12 rounded-full bg-white border border-slate-200 flex items-center justify-center text-2xl">🛡️</div>
        <h3 class="font-display text-xl font-bold text-slate-900 mt-3">You don't have any supervising work to do right now.</h3>
        <p class="text-sm text-slate-600 mt-1">An Athletic Director will assign supervision work with a start and end time. Check back later or contact the Athletics office.</p>
        ${upcoming.length ? `<p class="text-xs font-semibold text-sky-700 mt-3">Next assignment: ${esc(upcoming[0].title)} · starts ${esc(formatDateTime(upcoming[0].startsAt))}</p>` : ""}
      </div>`}

      <div class="mt-4">${verificationPanel(verification)}</div>
    `;
  }

  async function renderSupervisorWorkspacePanel() {
    const target = $("admin-panel-supervisor");
    if (!target) return;
    target.innerHTML = panel("Supervision", "Your time-limited supervision work", `<p class="text-sm text-slate-500">Loading your supervision work...</p>`);
    const data = await refreshSession();
    if (!data) {
      target.innerHTML = panel("Supervision", "Your time-limited supervision work", `<div class="rounded-xl border border-dashed border-slate-300 p-8 text-center">
        <p class="font-semibold text-slate-800">You don't have any supervising work to do right now.</p>
        <p class="text-xs text-slate-500 mt-1">Ask the Athletic Director to assign supervision work to this account.</p>
      </div>`);
      return;
    }
    target.innerHTML = panel("Supervision", "Your time-limited supervision work", renderWorkspaceHtml());
  }

  async function renderAdminSupervisorPanelSafe() {
    if (!isAd()) return renderSupervisorWorkspacePanel();
    return renderAdminSupervisorPanel();
  }

  async function createSupervisorAccount(event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can create supervisor accounts.", "error");
    const form = event.target;
    const body = {
      role: "SUPERVISOR",
      fullName: form.elements.fullName.value.trim(),
      email: form.elements.email.value.trim().toLowerCase(),
      phone: form.elements.phone.value.trim()
    };
    const { data, error } = await global.supabaseClient.functions.invoke("admin-provision-account", { body });
    if (error) return toast("Could not create supervisor account: " + (data?.error || error.message), "error");
    if (data?.error) return toast(data.error, "error");
    form.reset();
    await renderAdminSupervisorPanel();
    if (data?.temporaryPassword && typeof global.showStudentCredentialsModal === "function") {
      global.showStudentCredentialsModal({
        title: "Supervisor account created",
        credentials: [{ name: body.fullName, email: body.email, password: data.temporaryPassword }],
        note: "Give this temporary password to the supervisor privately. They must change it at first sign-in."
      });
    } else {
      toast("Supervisor account created.", "success");
    }
  }

  async function uploadVerification(event) {
    event.preventDefault();
    const form = event.target;
    const file = form.elements.document?.files?.[0];
    if (!file) return toast("Choose a certificate file.", "error");
    if (file.size > 10 * 1024 * 1024) return toast("Verification files must be 10 MB or smaller.", "error");
    if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return toast("Use a PDF, JPG, PNG, or WebP file.", "error");
    }
    const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, "-").slice(-120);
    const path = `${global.currentSession.id}/${Date.now()}-${safeName}`;
    const upload = await global.supabaseClient.storage.from("supervisor-verifications").upload(path, file, { contentType: file.type, upsert: true });
    if (upload.error) return toast("Could not upload the certificate: " + upload.error.message, "error");
    const { error } = await global.supabaseClient.rpc("submit_csw_supervisor_verification", {
      p_document_path: path,
      p_document_name: file.name.slice(0, 260),
      p_document_type: form.elements.documentType.value,
      p_issued_on: form.elements.issuedOn.value || null,
      p_expires_on: form.elements.expiresOn.value || null
    });
    if (error) return toast("Could not submit the certificate: " + error.message, "error");
    toast("Certificate submitted. The Athletic Director will review it.", "success");
    await refreshSession();
    await renderSupervisorWorkspacePanel();
  }

  async function openVerificationFile(userId) {
    const row = state.verifications.find(item => item.user_id === userId);
    if (!row?.document_path) return toast("No certificate file is on record.", "info");
    const { data, error } = await global.supabaseClient.storage.from("supervisor-verifications").createSignedUrl(row.document_path, 300);
    if (error || !data?.signedUrl) return toast("Could not open the certificate: " + (error?.message || "permission denied."), "error");
    global.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function reviewVerification(userId, status) {
    if (!isAd()) return;
    const note = typeof global.appPrompt === "function"
      ? await global.appPrompt({ title: status === "verified" ? "Approve certificate" : "Reject certificate", message: "Add an optional review note.", label: "Review note", required: false, confirmLabel: status === "verified" ? "Approve" : "Reject" })
      : "";
    if (note === null) return;
    const { error } = await global.supabaseClient.rpc("review_csw_supervisor_verification", {
      p_user_id: userId,
      p_status: status,
      p_notes: note || ""
    });
    if (error) return toast("Could not review the certificate: " + error.message, "error");
    toast(status === "verified" ? "Certificate approved." : "Certificate rejected.", status === "verified" ? "success" : "info");
    await renderAdminSupervisorPanel();
  }

  function prefillAssignment(userId) {
    const select = $("supervisor-assign-user");
    if (select) {
      select.value = userId;
      select.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    const form = select?.closest("form");
    if (form?.elements.title) form.elements.title.focus();
  }

  async function createAssignment(event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can assign supervision.", "error");
    const form = event.target;
    const features = [...form.querySelectorAll('input[name="features"]:checked')].map(input => input.value);
    if (!features.length) return toast("Choose at least one supervised feature.", "error");
    const startsAt = form.elements.startsAt.value ? new Date(form.elements.startsAt.value).toISOString() : "";
    const endsAt = form.elements.endsAt.value ? new Date(form.elements.endsAt.value).toISOString() : "";
    if (!startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)) return toast("Choose a valid start and end time.", "error");
    const { error } = await global.supabaseClient.rpc("create_csw_supervisor_assignment", {
      p_user_id: form.elements.userId.value,
      p_title: form.elements.title.value.trim(),
      p_team_id: form.elements.teamId.value || null,
      p_features: features,
      p_starts_at: startsAt,
      p_ends_at: endsAt,
      p_notes: form.elements.notes.value.trim()
    });
    if (error) return toast("Could not create the assignment: " + error.message, "error");
    form.reset();
    toast("Supervision assignment created.", "success");
    await renderAdminSupervisorPanel();
  }

  async function revokeAssignment(id) {
    if (!isAd()) return;
    if (typeof global.appConfirm === "function" && !(await global.appConfirm({ title: "Revoke supervision?", message: "This immediately removes the supervisor's access to the assigned tools.", confirmLabel: "Revoke" }))) return;
    const { error } = await global.supabaseClient.rpc("revoke_csw_supervisor_assignment", { p_assignment_id: id });
    if (error) return toast("Could not revoke the assignment: " + error.message, "error");
    toast("Supervision assignment revoked.", "success");
    await renderAdminSupervisorPanel();
  }

  function formsSummaryFor(eligibility) {
    const teamIds = eligibility.team_ids || [];
    const forms = (global.state?.teamForms || []).filter(form => teamIds.includes(form.teamId));
    const email = String(eligibility.student_email || "").toLowerCase();
    const name = String(eligibility.student_name || "").toLowerCase();
    const submitted = forms.filter(form => (form.responses || []).some(response => {
      const who = String(response.submittedBy || "").toLowerCase();
      return (email && who.includes(email)) || (name && who.includes(name));
    })).length;
    return { required: forms.length, submitted };
  }

  function complianceTone(level) {
    return level === "red" ? "red" : level === "amber" ? "amber" : "green";
  }

  function filteredComplianceRows() {
    const query = state.complianceQuery.trim().toLowerCase();
    return state.complianceRows.filter(row => {
      if (state.complianceTeam && !(row.team_ids || []).includes(state.complianceTeam)) return false;
      if (state.complianceLevel !== "all" && row._status.level !== state.complianceLevel) return false;
      if (query && !`${row.student_name} ${row.student_email}`.toLowerCase().includes(query)) return false;
      return true;
    });
  }

  function renderComplianceHtml() {
    const rows = filteredComplianceRows();
    const red = state.complianceRows.filter(row => row._status.level === "red").length;
    const amber = state.complianceRows.filter(row => row._status.level === "amber").length;
    const green = state.complianceRows.filter(row => row._status.level === "green").length;
    return `
      <div class="grid sm:grid-cols-3 gap-3 mb-5">
        <div class="rounded-xl bg-rose-50 border border-rose-200 p-3"><div class="text-2xl font-bold text-rose-700">${red}</div><div class="text-[10px] font-bold uppercase text-slate-500">Not cleared</div></div>
        <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-700">${amber}</div><div class="text-[10px] font-bold uppercase text-slate-500">Needs attention</div></div>
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-700">${green}</div><div class="text-[10px] font-bold uppercase text-slate-500">Cleared</div></div>
      </div>
      <div class="flex flex-wrap items-end gap-2 mb-3">
        <label class="text-[10px] font-bold uppercase text-slate-600">Sport
          <select id="compliance-team-filter" onchange="SupervisorOps.setComplianceFilter('team', this.value)" class="mt-1 block px-3 py-2 rounded-xl border border-slate-300 text-xs">
            <option value="">All sports</option>
            ${teams().map(team => `<option value="${esc(team.id)}" ${state.complianceTeam === team.id ? "selected" : ""}>${esc(team.name)}</option>`).join("")}
          </select>
        </label>
        <label class="text-[10px] font-bold uppercase text-slate-600">Status
          <select id="compliance-level-filter" onchange="SupervisorOps.setComplianceFilter('level', this.value)" class="mt-1 block px-3 py-2 rounded-xl border border-slate-300 text-xs">
            <option value="all" ${state.complianceLevel === "all" ? "selected" : ""}>All</option>
            <option value="red" ${state.complianceLevel === "red" ? "selected" : ""}>Not cleared</option>
            <option value="amber" ${state.complianceLevel === "amber" ? "selected" : ""}>Needs attention</option>
            <option value="green" ${state.complianceLevel === "green" ? "selected" : ""}>Cleared</option>
          </select>
        </label>
        <label class="text-[10px] font-bold uppercase text-slate-600 flex-1 min-w-[12rem]">Search
          <input id="compliance-search" value="${esc(state.complianceQuery)}" oninput="SupervisorOps.setComplianceFilter('query', this.value)" placeholder="Name or email" class="mt-1 block w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        </label>
        <button type="button" onclick="SupervisorOps.exportCompliance()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Export CSV</button>
      </div>
      <div class="overflow-x-auto border border-slate-200 rounded-xl">
        <table class="w-full text-left text-xs">
          <thead class="bg-slate-100 text-[10px] uppercase text-slate-600">
            <tr><th class="p-2">Athlete</th><th class="p-2">Sport</th><th class="p-2">Physical</th><th class="p-2">Emergency</th><th class="p-2">Media</th><th class="p-2">Forms</th><th class="p-2">Status</th><th class="p-2">Action</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-200">
            ${rows.length ? rows.map(row => `<tr>
              <td class="p-2"><div class="font-bold text-slate-900">${esc(row.student_name || row.student_email)}</div><div class="text-[10px] text-slate-500">${esc(row.student_email)}${row.grade ? ` · Grade ${esc(row.grade)}` : ""}</div></td>
              <td class="p-2 text-[11px]">${esc((row.team_ids || []).map(teamName).join(", ") || "Unassigned")}</td>
              <td class="p-2 text-[11px]">${esc(row.physical_status || "pending")}${row.physical_expires_on ? `<div class="text-[10px] text-slate-500">${esc(formatDate(row.physical_expires_on))}</div>` : ""}</td>
              <td class="p-2 text-[11px]">${row.emergency_contact_name && row.emergency_contact_phone ? `${esc(row.emergency_contact_name)}<div class="text-[10px] text-slate-500">${esc(row.emergency_contact_phone)}</div>` : `<span class="text-rose-700 font-bold">Missing</span>`}</td>
              <td class="p-2 text-[11px]">${row.media_consent === false ? `<span class="text-amber-700 font-bold">Withheld</span>` : `<span class="text-emerald-700 font-bold">Allowed</span>`}</td>
              <td class="p-2 text-[11px]">${Number(row.formsSubmitted || 0)}/${Number(row.formsRequired || 0)}</td>
              <td class="p-2">${chip(row._status.level === "red" ? "Not cleared" : row._status.level === "amber" ? "Attention" : "Cleared", complianceTone(row._status.level))}<div class="text-[10px] text-slate-500 mt-1">${esc(row._status.issues.join(" · ") || "No issues")}</div></td>
              <td class="p-2"><button type="button" onclick="switchAdminTab('nurse')" class="text-[10px] font-bold text-sky-700 hover:underline">Physicals</button> · <button type="button" onclick="switchAdminTab('forms')" class="text-[10px] font-bold text-sky-700 hover:underline">Forms</button></td>
            </tr>`).join("") : `<tr><td colspan="8" class="p-6 text-center text-slate-500">No athletes match these filters.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  async function renderCompliancePanel() {
    const target = $("admin-panel-compliance");
    if (!target) return;
    target.innerHTML = panel("Athlete Compliance Center", "One view of physicals, emergency contacts, media consent, and required forms.", `<p class="text-sm text-slate-500">Loading compliance records...</p>`);
    if (!global.supabaseClient) return;
    const { data, error } = await global.supabaseClient.from("csw_athlete_eligibility").select("*").order("student_name", { ascending: true });
    if (error) {
      target.innerHTML = panel("Athlete Compliance Center", "One view of physicals, emergency contacts, media consent, and required forms.", `<p class="text-sm text-rose-700">Could not load compliance records: ${esc(error.message)}</p>`);
      return;
    }
    state.complianceRows = (data || []).map(row => {
      const forms = formsSummaryFor(row);
      const enriched = { ...row, ...forms };
      enriched._status = complianceStatus(enriched);
      return enriched;
    });
    target.innerHTML = panel("Athlete Compliance Center", "One view of physicals, emergency contacts, media consent, and required forms.", renderComplianceHtml());
  }

  function setComplianceFilter(kind, value) {
    if (kind === "team") state.complianceTeam = value;
    if (kind === "level") state.complianceLevel = value;
    if (kind === "query") state.complianceQuery = value;
    const target = $("admin-panel-compliance");
    if (target) target.innerHTML = panel("Athlete Compliance Center", "One view of physicals, emergency contacts, media consent, and required forms.", renderComplianceHtml());
    const input = $("compliance-search");
    if (kind === "query" && input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  function exportCompliance() {
    const rows = filteredComplianceRows();
    const header = ["Athlete", "Email", "Grade", "Sports", "Physical status", "Physical expires", "Emergency contact", "Emergency phone", "Media consent", "Forms submitted", "Forms required", "Status", "Issues"];
    const body = rows.map(row => [
      row.student_name, row.student_email, row.grade, (row.team_ids || []).map(teamName).join("; "),
      row.physical_status, row.physical_expires_on, row.emergency_contact_name, row.emergency_contact_phone,
      row.media_consent === false ? "Withheld" : "Allowed", row.formsSubmitted, row.formsRequired,
      row._status.level, row._status.issues.join("; ")
    ]);
    const csv = [header, ...body].map(line => line.map(value => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `athlete-compliance-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function weatherTone(level) {
    return level === "red" ? "red" : level === "amber" ? "amber" : level === "green" ? "green" : "slate";
  }

  function renderSafetyOpsHtml() {
    const heat = heatGuidance($("weather-heat")?.value);
    const lightning = lightningGuidance($("weather-lightning")?.value);
    const aqi = aqiGuidance($("weather-aqi")?.value);
    return `
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div class="text-[11px] text-slate-600">${navigator.onLine ? "Online. Save a packet before travel so the safety board works without a signal." : "Offline. Showing the last saved game-day packet where available."}</div>
        <button type="button" onclick="SupervisorOps.cacheGameDayPacket()" class="px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-[10px] font-bold">Save game-day packet offline</button>
      </div>
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Venue safety packet</h3>
          <p class="text-[11px] text-slate-500 mb-3">Keep AED location, nearest hospital, emergency contact, and shelter instructions ready for game day.</p>
          <form onsubmit="SupervisorOps.saveVenuePacket(event)" class="grid sm:grid-cols-2 gap-2">
            <input name="venue" required maxlength="200" placeholder="Venue" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="open">Open</option><option value="delayed">Delayed</option><option value="closed">Closed</option></select>
            <input name="aedLocation" maxlength="300" placeholder="AED location" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="nearestHospital" maxlength="300" placeholder="Nearest hospital" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="emergencyPhone" maxlength="80" placeholder="Emergency phone" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="shelterNotes" maxlength="1000" placeholder="Shelter / lightning plan" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <textarea name="safetyNotes" rows="2" maxlength="2000" placeholder="Other safety notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Save venue packet</button>
          </form>
          <div class="space-y-2 mt-3 max-h-56 overflow-y-auto">
            ${state.safetyVenues.length ? state.safetyVenues.map(venue => `<div class="rounded-xl bg-slate-50 border border-slate-200 p-2 text-[11px]">
              <div class="flex flex-wrap items-center justify-between gap-2"><span class="font-bold text-slate-900">${esc(venue.venue)}</span>${chip(venue.status, venue.status === "open" ? "green" : venue.status === "delayed" ? "amber" : "red")}</div>
              <div class="text-slate-600 mt-1">AED: ${esc(venue.aed_location || "Not set")} · Hospital: ${esc(venue.nearest_hospital || "Not set")} · Emergency: ${esc(venue.emergency_phone || "Not set")}</div>
            </div>`).join("") : `<p class="text-xs text-slate-500">No venue packets yet.</p>`}
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Weather & heat decision</h3>
          <p class="text-[11px] text-slate-500 mb-3">Record the conditions and the action taken. The guidance updates as you type.</p>
          <form onsubmit="SupervisorOps.saveWeatherDecision(event)" class="grid sm:grid-cols-2 gap-2">
            <select name="teamId" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${teams().map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}</select>
            <input name="venue" maxlength="200" placeholder="Venue" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="decisionDate" type="date" required value="${new Date().toISOString().slice(0, 10)}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="action" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="proceed">Proceed</option><option value="modify">Modify</option><option value="delay">Delay</option><option value="stop">Stop</option></select>
            <input id="weather-heat" name="heatIndexC" type="number" step="0.1" placeholder="Heat index °C" oninput="SupervisorOps.updateWeatherGuidance()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input id="weather-lightning" name="lightningDistanceKm" type="number" step="0.1" placeholder="Lightning distance km" oninput="SupervisorOps.updateWeatherGuidance()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input id="weather-aqi" name="aqi" type="number" min="0" max="1000" placeholder="AQI" oninput="SupervisorOps.updateWeatherGuidance()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <textarea name="notes" rows="2" maxlength="2000" placeholder="Decision notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <div id="weather-guidance" class="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] space-y-1">
              <div>${chip(heat.level, weatherTone(heat.level))} ${esc(heat.text)}</div>
              <div>${chip(lightning.level, weatherTone(lightning.level))} ${esc(lightning.text)}</div>
              <div>${chip(aqi.level, weatherTone(aqi.level))} ${esc(aqi.text)}</div>
            </div>
            <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Record decision</button>
          </form>
          <div class="space-y-2 mt-3 max-h-56 overflow-y-auto">
            ${state.safetyWeather.length ? state.safetyWeather.map(item => `<div class="rounded-xl border border-slate-200 p-2 text-[11px]">
              <div class="flex flex-wrap items-center justify-between gap-2"><span class="font-bold">${esc(formatDate(item.decision_date))} · ${esc(teamName(item.team_id))}</span>${chip(item.action, item.action === "proceed" ? "green" : item.action === "stop" ? "red" : "amber")}</div>
              <div class="text-slate-600">${item.heat_index_c !== null ? `Heat ${esc(item.heat_index_c)}°C · ` : ""}${item.lightning_distance_km !== null ? `Lightning ${esc(item.lightning_distance_km)} km · ` : ""}${item.aqi !== null ? `AQI ${esc(item.aqi)}` : ""}</div>
              ${item.notes ? `<div class="text-slate-500 mt-1">${esc(item.notes)}</div>` : ""}
            </div>`).join("") : `<p class="text-xs text-slate-500">No weather decisions recorded.</p>`}
          </div>
        </div>
      </div>

      <div class="rounded-xl border border-slate-200 p-4 mt-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Return-to-play board</h3>
        <div class="overflow-x-auto border border-slate-200 rounded-xl">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Athlete</th><th class="p-2">Sport</th><th class="p-2">Incident</th><th class="p-2">Severity</th><th class="p-2">Status</th><th class="p-2">Return date</th></tr></thead>
            <tbody class="divide-y divide-slate-200">
              ${state.safetyInjuries.length ? state.safetyInjuries.map(item => `<tr>
                <td class="p-2 font-bold">${esc(item.student_name || item.student_email)}</td>
                <td class="p-2 text-[11px]">${esc(teamName(item.team_id))}</td>
                <td class="p-2 text-[11px]">${esc(formatDate(item.incident_date))} · ${esc(item.incident_type)} ${item.body_area ? `· ${esc(item.body_area)}` : ""}</td>
                <td class="p-2">${chip(item.severity, item.severity === "severe" ? "red" : item.severity === "moderate" ? "amber" : "slate")}</td>
                <td class="p-2">
                  <select onchange="SupervisorOps.updateInjuryStatus('${esc(item.id)}', this.value)" class="px-2 py-1 rounded-lg border border-slate-300 text-[11px]">
                    ${["open", "monitoring", "return_to_play", "closed"].map(status => `<option value="${status}" ${item.status === status ? "selected" : ""}>${esc(status.replace(/_/g, " "))}</option>`).join("")}
                  </select>
                </td>
                <td class="p-2 text-[11px]">${esc(item.return_to_play_date ? formatDate(item.return_to_play_date) : "—")}</td>
              </tr>`).join("") : `<tr><td colspan="6" class="p-6 text-center text-slate-500">No injury reports on file.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function renderSafetyOpsPanel() {
    const target = $("admin-panel-safetyops");
    if (!target) return;
    target.innerHTML = panel("Safety & Weather", "Venue safety packets, heat and lightning decisions, and return-to-play status.", `<p class="text-sm text-slate-500">Loading safety records...</p>`);
    if (!global.supabaseClient) return;
    const [venues, weather, injuries] = await Promise.all([
      global.supabaseClient.from("csw_venue_status").select("*").order("venue"),
      global.supabaseClient.from("csw_weather_decisions").select("*").order("decision_date", { ascending: false }).limit(30),
      global.supabaseClient.from("csw_injury_reports").select("*").order("incident_date", { ascending: false }).limit(30)
    ]);
    if (venues.error || weather.error || injuries.error) {
      const message = venues.error?.message || weather.error?.message || injuries.error?.message || "Unknown error";
      target.innerHTML = panel("Safety & Weather", "Venue safety packets, heat and lightning decisions, and return-to-play status.", `<p class="text-sm text-rose-700">Could not load safety records: ${esc(message)}</p>`);
      return;
    }
    state.safetyVenues = venues.data || [];
    state.safetyWeather = (weather.data || []).filter(item => teamAllowed(item.team_id));
    state.safetyInjuries = (injuries.data || []).filter(item => teamAllowed(item.team_id));
    target.innerHTML = panel("Safety & Weather", "Venue safety packets, heat and lightning decisions, and return-to-play status.", renderSafetyOpsHtml());
  }

  function updateWeatherGuidance() {
    const target = $("weather-guidance");
    if (!target) return;
    const heat = heatGuidance($("weather-heat")?.value);
    const lightning = lightningGuidance($("weather-lightning")?.value);
    const aqi = aqiGuidance($("weather-aqi")?.value);
    target.innerHTML = `<div>${chip(heat.level, weatherTone(heat.level))} ${esc(heat.text)}</div>
      <div>${chip(lightning.level, weatherTone(lightning.level))} ${esc(lightning.text)}</div>
      <div>${chip(aqi.level, weatherTone(aqi.level))} ${esc(aqi.text)}</div>`;
  }

  function cacheGameDayPacket() {
    try {
      localStorage.setItem("csw_gameday_packet_v1", JSON.stringify({
        savedAt: new Date().toISOString(),
        venues: state.safetyVenues,
        weather: state.safetyWeather,
        injuries: state.safetyInjuries,
        teams: teams().map(team => ({ id: team.id, name: team.name, roster: team.roster || [] }))
      }));
      toast("Game-day packet saved for offline use.", "success");
    } catch (error) {
      toast("Could not save the offline packet: " + (error.message || error), "error");
    }
  }

  async function saveVenuePacket(event) {
    event.preventDefault();
    const form = event.target;
    const payload = {
      venue: form.elements.venue.value.trim(),
      status: form.elements.status.value,
      aed_location: form.elements.aedLocation.value.trim(),
      nearest_hospital: form.elements.nearestHospital.value.trim(),
      emergency_phone: form.elements.emergencyPhone.value.trim(),
      shelter_notes: form.elements.shelterNotes.value.trim(),
      safety_notes: form.elements.safetyNotes.value.trim(),
      updated_by: global.currentSession.id,
      updated_at: new Date().toISOString()
    };
    const { error } = await global.supabaseClient.from("csw_venue_status").upsert(payload, { onConflict: "venue" });
    if (error) return toast("Could not save the venue packet: " + error.message, "error");
    toast("Venue safety packet saved.", "success");
    await renderSafetyOpsPanel();
  }

  async function saveWeatherDecision(event) {
    event.preventDefault();
    const form = event.target;
    const payload = {
      team_id: form.elements.teamId.value,
      venue: form.elements.venue.value.trim(),
      decision_date: form.elements.decisionDate.value,
      heat_index_c: form.elements.heatIndexC.value === "" ? null : Number(form.elements.heatIndexC.value),
      lightning_distance_km: form.elements.lightningDistanceKm.value === "" ? null : Number(form.elements.lightningDistanceKm.value),
      aqi: form.elements.aqi.value === "" ? null : Number(form.elements.aqi.value),
      action: form.elements.action.value,
      notes: form.elements.notes.value.trim(),
      recorded_by: global.currentSession.id
    };
    const { error } = await global.supabaseClient.from("csw_weather_decisions").insert(payload);
    if (error) return toast("Could not record the weather decision: " + error.message, "error");
    toast("Weather decision recorded.", "success");
    await renderSafetyOpsPanel();
  }

  async function updateInjuryStatus(id, status) {
    const injury = state.safetyInjuries.find(item => item.id === id);
    if (!injury || !teamAllowed(injury.team_id)) return toast("That athlete is outside your supervision.", "error");
    const { error } = await global.supabaseClient.from("csw_injury_reports").update({
      status,
      return_to_play_date: status === "return_to_play" ? new Date().toISOString().slice(0, 10) : null,
      updated_at: new Date().toISOString()
    }).eq("id", id);
    if (error) return toast("Could not update the injury status: " + error.message, "error");
    toast("Return-to-play status updated.", "success");
    await renderSafetyOpsPanel();
  }

  function renderGatePassHtml() {
    const passes = state.gatePasses;
    return `
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Issue a gate pass</h3>
          <p class="text-[11px] text-slate-500 mb-3">Create a unique pass for a worker, volunteer, or guest. The QR code can be scanned at the gate.</p>
          <form onsubmit="SupervisorOps.createGatePass(event)" class="grid sm:grid-cols-2 gap-2">
            <label class="sm:col-span-2 text-[10px] font-bold uppercase text-slate-600">Event
              <select name="eventId" id="gate-pass-event" onchange="SupervisorOps.selectGateEvent(this.value)" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
                ${state.gateEvents.length ? state.gateEvents.map(event => `<option value="${esc(event.id)}" ${state.gateEventId === event.id ? "selected" : ""}>${esc(event.title)}${event.event_date ? ` · ${esc(formatDate(event.event_date))}` : ""}</option>`).join("") : `<option value="">No big events available</option>`}
              </select>
            </label>
            <input name="holderName" required maxlength="160" placeholder="Pass holder name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="holderEmail" type="email" maxlength="320" placeholder="Email (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="teamId" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${isAd() ? `<option value="">No sport scope</option>` : ""}${teams().map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}</select>
            <input name="notes" maxlength="1000" placeholder="Notes" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Issue pass</button>
          </form>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Check in a pass</h3>
          <p class="text-[11px] text-slate-500 mb-3">Scan or type the pass code. A used pass cannot be checked in twice.</p>
          <form onsubmit="SupervisorOps.checkInGatePass(event)" class="flex flex-wrap gap-2">
            <input name="passCode" required maxlength="80" placeholder="CSW-..." class="flex-1 min-w-[12rem] px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
            <button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Check in</button>
          </form>
          <div id="gate-pass-result" class="mt-3"></div>
        </div>
      </div>

      <div class="rounded-xl border border-slate-200 p-4 mt-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Passes for this event</h3>
        <div class="overflow-x-auto border border-slate-200 rounded-xl">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Holder</th><th class="p-2">Code</th><th class="p-2">Status</th><th class="p-2">Issued</th><th class="p-2">QR</th></tr></thead>
            <tbody class="divide-y divide-slate-200">
              ${passes.length ? passes.map(item => `<tr>
                <td class="p-2"><div class="font-bold">${esc(item.holder_name)}</div><div class="text-[10px] text-slate-500">${esc(item.holder_email || "")}</div></td>
                <td class="p-2 font-mono text-[10px]">${esc(item.pass_code)}</td>
                <td class="p-2">${chip(item.status, item.status === "issued" ? "green" : item.status === "used" ? "slate" : "red")}</td>
                <td class="p-2 text-[11px]">${esc(formatDateTime(item.issued_at))}</td>
                <td class="p-2"><button type="button" onclick="SupervisorOps.showGatePassQr('${esc(item.id)}')" class="text-[10px] font-bold text-sky-700 hover:underline">Show QR</button></td>
              </tr>`).join("") : `<tr><td colspan="5" class="p-6 text-center text-slate-500">No gate passes issued for this event.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function renderGatePassPanel() {
    const target = $("admin-panel-gatepass");
    if (!target) return;
    target.innerHTML = panel("Gate Passes", "Issue QR gate passes and check guests in at the gate.", `<p class="text-sm text-slate-500">Loading events...</p>`);
    if (!global.supabaseClient) return;
    const { data, error } = await global.supabaseClient.rpc("list_csw_big_events");
    if (error) {
      target.innerHTML = panel("Gate Passes", "Issue QR gate passes and check guests in at the gate.", `<p class="text-sm text-rose-700">Could not load events: ${esc(error.message)}</p>`);
      return;
    }
    state.gateEvents = Array.isArray(data) ? data : [];
    if (!state.gateEvents.length) {
      target.innerHTML = panel("Gate Passes", "Issue QR gate passes and check guests in at the gate.", `<p class="text-sm text-slate-500">Create a big event first, then issue gate passes here.</p>`);
      return;
    }
    if (!state.gateEventId || !state.gateEvents.some(event => event.id === state.gateEventId)) {
      state.gateEventId = state.gateEvents[0].id;
    }
    const passes = await global.supabaseClient.from("csw_gate_passes").select("*").eq("event_id", state.gateEventId).order("issued_at", { ascending: false }).limit(200);
    state.gatePasses = passes.error ? [] : (passes.data || []).filter(item => teamAllowed(item.team_id));
    target.innerHTML = panel("Gate Passes", "Issue QR gate passes and check guests in at the gate.", renderGatePassHtml());
  }

  async function selectGateEvent(eventId) {
    state.gateEventId = eventId;
    const passes = await global.supabaseClient.from("csw_gate_passes").select("*").eq("event_id", eventId).order("issued_at", { ascending: false }).limit(200);
    state.gatePasses = passes.error ? [] : (passes.data || []);
    await renderGatePassPanel();
  }

  async function createGatePass(event) {
    event.preventDefault();
    const form = event.target;
    const eventId = form.elements.eventId.value;
    if (!eventId) return toast("Choose a big event first.", "error");
    const payload = {
      event_id: eventId,
      team_id: form.elements.teamId.value || null,
      holder_name: form.elements.holderName.value.trim(),
      holder_email: form.elements.holderEmail.value.trim().toLowerCase(),
      pass_code: makePassCode(),
      issued_by: global.currentSession.id,
      notes: form.elements.notes.value.trim()
    };
    const { error } = await global.supabaseClient.from("csw_gate_passes").insert(payload);
    if (error) return toast("Could not issue the gate pass: " + error.message, "error");
    form.elements.holderName.value = "";
    form.elements.holderEmail.value = "";
    toast("Gate pass issued.", "success");
    await selectGateEvent(eventId);
  }

  async function checkInGatePass(event) {
    event.preventDefault();
    const form = event.target;
    const code = form.elements.passCode.value.trim();
    if (!code) return;
    const { data, error } = await global.supabaseClient.rpc("check_in_csw_gate_pass", { p_pass_code: code });
    const result = $("gate-pass-result");
    if (error) {
      if (result) result.innerHTML = `<div class="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">${esc(error.message)}</div>`;
      return;
    }
    if (result) {
      result.innerHTML = data?.ok
        ? `<div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800 font-bold">Checked in: ${esc(data.holderName)}</div>`
        : `<div class="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">${esc(data?.reason === "already_used" ? "This pass was already used." : data?.reason === "revoked" ? "This pass was revoked." : "This pass cannot be used.")}</div>`;
    }
    form.reset();
    await selectGateEvent(state.gateEventId);
  }

  async function showGatePassQr(passId) {
    const item = state.gatePasses.find(pass => pass.id === passId);
    if (!item) return;
    const modal = document.createElement("div");
    modal.className = "fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/70 p-4";
    modal.innerHTML = `<div class="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl">
      <div class="flex items-start justify-between gap-2">
        <div><h3 class="font-display text-xl font-bold text-christwood-blue">${esc(item.holder_name)}</h3><p class="text-xs text-slate-500">${esc(item.pass_code)}</p></div>
        <button type="button" class="text-slate-500 text-xl" data-close-qr>&times;</button>
      </div>
      <div id="gate-pass-qr-image" class="mt-4 flex items-center justify-center min-h-[12rem] text-xs text-slate-500">Generating QR...</div>
    </div>`;
    document.body.appendChild(modal);
    modal.querySelector("[data-close-qr]").onclick = () => modal.remove();
    modal.addEventListener("click", event => { if (event.target === modal) modal.remove(); });
    if (global.QRCode?.toDataURL) {
      const url = await global.QRCode.toDataURL(JSON.stringify({ code: item.pass_code, event: item.event_id }), { width: 240, margin: 1 });
      const target = modal.querySelector("#gate-pass-qr-image");
      if (target) target.innerHTML = `<img src="${url}" alt="Gate pass QR code" class="w-60 h-60" />`;
    }
  }

  global.SupervisorOps = {
    refreshSession,
    renderAdminSupervisorPanel: renderAdminSupervisorPanelSafe,
    renderSupervisorWorkspacePanel,
    renderCompliancePanel,
    renderSafetyOpsPanel,
    renderGatePassPanel,
    setComplianceFilter,
    exportCompliance,
    updateWeatherGuidance,
    cacheGameDayPacket,
    saveVenuePacket,
    saveWeatherDecision,
    updateInjuryStatus,
    createSupervisorAccount,
    uploadVerification,
    openVerificationFile,
    reviewVerification,
    prefillAssignment,
    createAssignment,
    revokeAssignment,
    selectGateEvent,
    createGatePass,
    checkInGatePass,
    showGatePassQr
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
