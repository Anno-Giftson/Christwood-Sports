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
    teamops: "sportpages",
    facilities: "facilities",
    equipment: "sportpages",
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
    game_scores: "Games & Contests",
    team_roster: "Programs & Rosters",
    forms_review: "Forms Review",
    photos_review: "Photo Review",
    volunteers: "Volunteers",
    tryouts: "Tryouts",
    teamops: "Sports Pages & Team Ops",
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
  const isAd = () => currentSession?.role === "AD";
  const canUpdatePhysical = () => isAd() || currentSession?.role === "NURSE";
  const withTimeout = (promise, ms, message) => {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  };
  const supervisorTeamIds = () => {
    const session = currentSession;
    if (!session || (session.role !== "SUPERVISOR" && session.supervisorActive !== true)) return null;
    return Array.isArray(session.assignedTeamIds) && session.assignedTeamIds.length ? session.assignedTeamIds : null;
  };
  const teamAllowed = teamId => {
    const assigned = supervisorTeamIds();
    return !assigned || !teamId || assigned.includes(teamId);
  };
  const teams = () => {
    const all = state?.teams || [];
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

  function questionLabel(question) {
    return typeof question === "string" ? question : String(question?.label || "");
  }

  function answerText(value) {
    if (Array.isArray(value)) return value.map(answerText).filter(Boolean).join(", ");
    if (value && typeof value === "object") return Object.values(value).map(answerText).filter(Boolean).join(", ");
    return String(value ?? "");
  }

  function parseClockMinutes(value) {
    const match = String(value || "").match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2] || 0);
    const suffix = String(match[3] || "").toLowerCase();
    if (suffix === "pm" && hour < 12) hour += 12;
    if (suffix === "am" && hour === 12) hour = 0;
    if (!suffix && hour >= 1 && hour <= 7) hour += 12;
    if (hour > 23 || minute > 59) return null;
    return hour * 60 + minute;
  }

  function eventWindow(event, kind = "practice") {
    const date = String(event?.date || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const tokens = [...String(event?.time || "").matchAll(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/ig)].map(match => match[0]);
    const duration = kind === "practice" ? 120 : 180;
    let startMinutes = parseClockMinutes(tokens[0]);
    if (startMinutes === null) startMinutes = 16 * 60;
    let endMinutes = parseClockMinutes(tokens[1]);
    if (endMinutes === null || endMinutes <= startMinutes) endMinutes = startMinutes + duration;
    const start = new Date(`${date}T00:00:00`);
    start.setMinutes(startMinutes);
    const end = new Date(`${date}T00:00:00`);
    end.setMinutes(endMinutes);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
    return { startsAt: start.toISOString(), endsAt: end.toISOString() };
  }

  function scheduledSupervisionEvents() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const games = (state?.games || [])
      .filter(game => !["Cancelled", "Postponed"].includes(game.status))
      .map(game => ({ kind: "game", id: game.id, teamId: game.teamId, opponent: game.opponent || "", date: game.date, time: game.time || "", location: game.location || "" }));
    const practices = (state?.practices || [])
      .map(practice => ({ kind: "practice", id: practice.id, teamId: practice.teamId, opponent: "", date: practice.date, time: practice.time || "", location: practice.location || "" }));
    return [...games, ...practices]
      .filter(event => event.id && event.date && new Date(`${event.date}T23:59:59`) >= today)
      .sort((a, b) => {
        const aw = eventWindow(a, a.kind)?.startsAt || "";
        const bw = eventWindow(b, b.kind)?.startsAt || "";
        return aw.localeCompare(bw);
      })
      .slice(0, 60);
  }

  function eventLabel(event) {
    return event.kind === "practice" ? "Practice" : "Game / Contest";
  }

  function eventTitle(event) {
    const team = teamName(event.teamId);
    return event.kind === "practice"
      ? `${team} practice`
      : `${team}${event.opponent ? ` vs ${event.opponent}` : " game"}`;
  }

  function eventAssignments(event) {
    return (opsState.assignments || []).filter(assignment =>
      assignment.eventType === event.kind &&
      String(assignment.eventId) === String(event.id) &&
      assignmentState(assignment) !== "revoked"
    );
  }

  function supervisorResponseFor(userId, formId) {
    return (opsState.supervisorResponses || []).find(response =>
      String(response.userId) === String(userId) && String(response.formId) === String(formId)
    );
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
    } else if (row.physical_status === "current" && days !== null && days <= 60) {
      const reminderWindow = days <= 7 ? "7-day" : days <= 30 ? "30-day" : "60-day";
      issues.push(`Physical expires in ${days} day${days === 1 ? "" : "s"} (${reminderWindow} reminder)`);
      bump("amber");
    }
    if (row.media_consent === false) {
      issues.push("Media consent withheld");
      bump("amber");
    }
    const emergencyConfirmed = row.emergencyContactConfirmed === true ||
      Boolean(row.emergency_contact_name && row.emergency_contact_phone);
    if (!emergencyConfirmed) {
      issues.push("Emergency contact missing");
      bump("amber");
    }
    if (Number(row.formsRequired || 0) > Number(row.formsSubmitted || 0)) {
      issues.push(`${Number(row.formsRequired) - Number(row.formsSubmitted)} form(s) outstanding`);
      bump("amber");
    }
    if (row.academic_eligible === false || row.academicEligible === false) {
      issues.push("Academic eligibility flag");
      bump("red");
    }
    const payment = row.paymentStatus || row.payment_status || "";
    if (payment === "overdue") {
      issues.push("Payment overdue");
      bump("amber");
    } else if (payment === "unpaid" || payment === "partial") {
      issues.push("Payment outstanding");
      bump("amber");
    }
    const volunteer = row.volunteerClearance || row.volunteer_clearance || "";
    if (volunteer === "expired" || volunteer === "rejected") {
      issues.push("Volunteer clearance needs attention");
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

  const opsState = {
    workspace: null,
    directory: [],
    assignments: [],
    verifications: [],
    supervisorForms: [],
    supervisorResponses: [],
    loading: false,
    complianceRows: [],
    complianceTeam: "",
    complianceLevel: "all",
    complianceQuery: "",
    safetyVenues: [],
    safetyWeather: [],
    safetyInjuries: [],
    safetyTrends: null,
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
    if (!supabaseClient || !currentSession) return null;
    if (opsState.refreshing) return opsState.refreshing;
    opsState.refreshing = (async () => {
      try {
        const { data, error } = await supabaseClient.rpc("get_my_csw_supervisor_workspace");
        if (error) {
          console.warn("Could not load supervisor workspace:", error.message);
          currentSession.supervisorActive = false;
          currentSession.supervisorAssignments = [];
          currentSession.supervisorFeatures = [];
          currentSession.supervisorVerification = { status: "not_submitted" };
          if (currentSession.role === "SUPERVISOR") currentSession.assignedTeamIds = [];
          if (typeof global.updateAuthUI === "function") global.updateAuthUI();
          return null;
        }
        opsState.workspace = data || null;
        const assignments = Array.isArray(data?.assignments) ? data.assignments : [];
        const active = assignments.filter(item => item.isActive);
        currentSession.supervisorAssignments = assignments;
        currentSession.supervisorActive = active.length > 0;
        currentSession.supervisorFeatures = unique(active.flatMap(item => item.features || []));
        if (active.length) {
          const scopedTeams = unique(active.map(item => item.teamId).filter(Boolean));
          currentSession.assignedTeamIds = active.some(item => !item.teamId)
            ? (state?.teams || []).map(team => team.id)
            : scopedTeams;
        } else if (currentSession.role === "SUPERVISOR") {
          currentSession.assignedTeamIds = [];
        }
        currentSession.supervisorVerification = data?.verification || { status: "not_submitted" };
        if (typeof global.updateAuthUI === "function") global.updateAuthUI();
        global.AdvancedFeatures?.loadFeatureAccess?.(true);
        return data;
      } catch (error) {
        console.warn("Supervisor workspace refresh skipped:", error);
        return null;
      } finally {
        opsState.refreshing = null;
      }
    })();
    return opsState.refreshing;
  }

  async function loadAdminSupervisorData() {
    const client = supabaseClient;
    if (!client) return;
    const [directoryResult, assignmentsResult, verificationsResult] = await Promise.all([
      client.rpc("get_csw_supervisor_directory"),
      client.rpc("get_csw_supervisor_assignments"),
      client.from("csw_supervisor_verifications").select("*").order("submitted_at", { ascending: false })
    ]);
    if (directoryResult.error) throw directoryResult.error;
    if (assignmentsResult.error) throw assignmentsResult.error;
    opsState.directory = Array.isArray(directoryResult.data) ? directoryResult.data : [];
    opsState.assignments = Array.isArray(assignmentsResult.data) ? assignmentsResult.data : [];
    opsState.verifications = verificationsResult.error ? [] : (verificationsResult.data || []);
    await loadSupervisorIntakeData(true);
  }

  async function loadSupervisorIntakeData(includeAllResponses = false) {
    if (!supabaseClient || !currentSession) return;
    let formsQuery = supabaseClient.from("csw_supervisor_forms").select("*").order("created_at", { ascending: true });
    if (!includeAllResponses) formsQuery = formsQuery.eq("active", true);
    let responsesQuery = supabaseClient.from("csw_supervisor_form_responses").select("*").order("submitted_at", { ascending: false });
    if (!includeAllResponses) responsesQuery = responsesQuery.eq("user_id", currentSession.id);
    const [formsResult, responsesResult] = await Promise.all([formsQuery, responsesQuery]);
    if (formsResult.error) console.warn("Could not load supervisor intake forms:", formsResult.error.message);
    if (responsesResult.error) console.warn("Could not load supervisor intake responses:", responsesResult.error.message);
    opsState.supervisorForms = (formsResult.error ? [] : (formsResult.data || [])).map(form => ({
      id: form.id,
      title: form.title,
      description: form.description || "",
      questions: Array.isArray(form.questions) ? form.questions : [],
      active: form.active !== false,
      createdAt: form.created_at
    }));
    opsState.supervisorResponses = (responsesResult.error ? [] : (responsesResult.data || [])).map(response => ({
      id: response.id,
      formId: response.form_id,
      userId: response.user_id,
      answers: response.answers || {},
      submittedAt: response.submitted_at,
      updatedAt: response.updated_at
    }));
  }

  function supervisorAccountOptions(selectedId = "") {
    return opsState.directory
      .filter(person => person.role !== "AD")
      .map(person => `<option value="${esc(person.userId)}" ${person.userId === selectedId ? "selected" : ""}>${esc(person.name || person.email)} · ${esc(person.role)}${person.verificationStatus === "verified" ? " · verified" : ""}</option>`)
      .join("");
  }

  function verificationRow(person) {
    const verification = opsState.verifications.find(item => item.user_id === person.userId);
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
      </div>
    </div>`;
  }

  function supervisorFormsAdminHtml() {
    const forms = opsState.supervisorForms || [];
    return `<div class="rounded-xl border border-slate-200 p-4">
      <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Supervisor intake forms</h3>
      <p class="text-[11px] text-slate-500 mb-3">Create forms to collect contact details, availability, experience, and references. Supervisors complete them in their workspace; responses appear inside each event's supervision card.</p>
      <form onsubmit="SupervisorOps.createSupervisorForm(event)" class="space-y-2">
        <input name="title" required maxlength="160" placeholder="Form title, e.g. New supervisor intake" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        <textarea name="description" rows="2" maxlength="2000" placeholder="What this form is for" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
        <textarea name="questions" required rows="4" placeholder="One question per line, e.g. Phone number&#10;Availability this season&#10;Previous supervision experience" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
        <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Create intake form</button>
      </form>
      <div class="mt-3 space-y-2">
        ${forms.length ? forms.map(form => `<div class="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div><div class="text-xs font-bold text-slate-900">${esc(form.title)}</div><div class="text-[10px] text-slate-500">${form.questions.length} question(s)</div></div>
          <button type="button" onclick="SupervisorOps.deleteSupervisorForm('${esc(form.id)}')" class="text-[10px] font-bold text-rose-600 hover:underline">Delete</button>
        </div>`).join("") : `<p class="text-[11px] text-slate-500">No intake forms yet.</p>`}
      </div>
    </div>`;
  }

  function intakeResponsesHtml(userId) {
    const forms = opsState.supervisorForms || [];
    if (!forms.length) return `<p class="text-[10px] text-slate-500 mt-2">No intake forms have been created yet.</p>`;
    const rows = forms.map(form => ({ form, response: supervisorResponseFor(userId, form.id) }));
    const submitted = rows.filter(row => row.response).length;
    return `<details class="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
      <summary class="cursor-pointer text-[10px] font-bold text-sky-700">Intake responses (${submitted}/${rows.length})</summary>
      <div class="mt-2 space-y-2">
        ${rows.map(({ form, response }) => `<div class="rounded-lg border border-slate-200 bg-white p-2">
          <div class="flex flex-wrap items-center gap-2"><span class="text-[11px] font-bold text-slate-800">${esc(form.title)}</span>${chip(response ? "Submitted" : "Not submitted", response ? "green" : "amber")}</div>
          ${response ? form.questions.map(question => `<div class="text-[10px] text-slate-600 mt-1"><span class="font-bold">${esc(questionLabel(question))}:</span> ${esc(answerText(response.answers?.[questionLabel(question)]) || "—")}</div>`).join("") : `<p class="text-[10px] text-slate-500 mt-1">No response yet.</p>`}
        </div>`).join("")}
      </div>
    </details>`;
  }

  function eventAssignmentCard(assignment) {
    const status = assignmentState(assignment);
    const tone = status === "active" ? "green" : status === "upcoming" ? "sky" : status === "revoked" ? "red" : "slate";
    return `<div class="rounded-xl border border-slate-200 bg-white p-3">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div class="text-sm font-bold text-slate-900">${esc(assignment.name || assignment.email || "Supervisor")}</div>
          <div class="text-[11px] text-slate-500">${esc(assignment.email || "")}</div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${chip(status, tone)}
          ${status !== "revoked" ? `<button type="button" onclick="SupervisorOps.revokeAssignment('${esc(assignment.id)}')" class="text-[10px] font-bold text-rose-600 hover:underline">Revoke</button>` : ""}
        </div>
      </div>
      <div class="flex flex-wrap gap-1.5 mt-2">${(assignment.features || []).map(feature => chip(featureLabel(feature), "violet")).join("")}</div>
      ${assignment.notes ? `<p class="text-[11px] text-slate-600 mt-2">${esc(assignment.notes)}</p>` : ""}
      ${intakeResponsesHtml(assignment.userId)}
    </div>`;
  }

  function eventIntakeRosterHtml() {
    const forms = opsState.supervisorForms || [];
    const responses = opsState.supervisorResponses || [];
    if (!forms.length || !responses.length) return "";
    return `<details class="rounded-lg border border-slate-200 bg-white p-3">
      <summary class="cursor-pointer text-[10px] font-bold text-sky-700">Intake responses from all supervisors (${responses.length})</summary>
      <div class="mt-2 space-y-2">
        ${responses.map(response => {
          const form = forms.find(item => item.id === response.formId);
          const person = (opsState.directory || []).find(item => item.userId === response.userId);
          return `<div class="rounded-lg border border-slate-200 bg-slate-50 p-2">
            <div class="text-[11px] font-bold text-slate-800">${esc(person?.name || person?.email || response.userId)}</div>
            <div class="text-[10px] text-slate-500">${esc(form?.title || "Intake form")}${response.submittedAt ? ` · ${esc(formatDateTime(response.submittedAt))}` : ""}</div>
            ${form ? form.questions.map(question => `<div class="text-[10px] text-slate-600 mt-1"><span class="font-bold">${esc(questionLabel(question))}:</span> ${esc(answerText(response.answers?.[questionLabel(question)]) || "—")}</div>`).join("") : ""}
          </div>`;
        }).join("")}
      </div>
    </details>`;
  }

  function eventSupervisionCard(event) {
    const window = eventWindow(event, event.kind);
    const assignments = eventAssignments(event);
    const options = supervisorAccountOptions();
    const defaults = event.kind === "practice"
      ? ["attendance_mode", "team_roster", "facilities"]
      : ["game_scores", "team_roster", "facilities"];
    return `<details class="rounded-xl border border-slate-200 bg-slate-50/60">
      <summary class="cursor-pointer p-4 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          ${chip(eventLabel(event), event.kind === "practice" ? "sky" : "violet")}
          <span class="font-bold text-sm text-slate-900">${esc(eventTitle(event))}</span>
          <span class="text-[11px] text-slate-500">${esc(formatDate(event.date))}${event.time ? ` · ${esc(event.time)}` : ""}${event.location ? ` · ${esc(event.location)}` : ""}</span>
        </div>
        <span class="text-[11px] font-bold text-slate-600">${assignments.length} supervisor${assignments.length === 1 ? "" : "s"}</span>
      </summary>
      <div class="border-t border-slate-200 p-4 space-y-3">
        ${assignments.length ? assignments.map(eventAssignmentCard).join("") : `<p class="text-xs text-slate-500">No supervisors assigned to this event yet.</p>`}
        ${window ? `<form onsubmit="SupervisorOps.createEventAssignment(event)" data-event-type="${esc(event.kind)}" data-event-id="${esc(event.id)}" data-team-id="${esc(event.teamId || "")}" data-starts-at="${esc(window.startsAt)}" data-ends-at="${esc(window.endsAt)}" class="grid sm:grid-cols-2 gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3">
          <div class="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
            <div class="text-xs font-bold uppercase text-christwood-blue">Assign a supervisor</div>
            <div class="text-[10px] text-slate-500">${esc(formatDateTime(window.startsAt))} – ${esc(formatDateTime(window.endsAt))}</div>
          </div>
          <label class="text-[10px] font-bold uppercase text-slate-600">Person
            <select name="userId" required class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">${options || `<option value="">No accounts available</option>`}</select>
          </label>
          <label class="text-[10px] font-bold uppercase text-slate-600">Assignment title
            <input name="title" required maxlength="160" value="${esc(eventTitle(event))} supervision" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          </label>
          <details class="sm:col-span-2">
            <summary class="cursor-pointer text-[10px] font-bold text-slate-600">Tools this supervisor can access</summary>
            <div class="grid sm:grid-cols-2 gap-1 mt-2">
              ${Object.entries(FEATURE_LABELS).map(([key, label]) => `<label class="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"><input type="checkbox" name="features" value="${esc(key)}" ${defaults.includes(key) ? "checked" : ""} class="rounded" /> ${esc(label)}</label>`).join("")}
            </div>
          </details>
          <textarea name="notes" rows="2" maxlength="2000" placeholder="Instructions for this supervisor" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
          <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Assign supervisor</button>
        </form>` : `<p class="text-xs text-amber-700">Add a date and time to this event before assigning supervisors.</p>`}
        ${eventIntakeRosterHtml()}
      </div>
    </details>`;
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
    const pending = opsState.directory.filter(person => person.verificationStatus === "pending");
    const active = opsState.assignments.filter(item => item.isActive);
    const events = scheduledSupervisionEvents();
    const linked = opsState.assignments.filter(item => item.eventType && item.eventId && assignmentState(item) !== "revoked");
    const unlinked = opsState.assignments.filter(item => !(item.eventType && item.eventId) && assignmentState(item) !== "revoked");
    return `
      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${active.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Active assignments</div></div>
        <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-christwood-blue">${events.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Scheduled events</div></div>
        <div class="rounded-xl bg-violet-50 border border-violet-200 p-3"><div class="text-2xl font-bold text-violet-800">${opsState.supervisorForms.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Intake forms</div></div>
        <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-700">${pending.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Certificates to review</div></div>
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
        ${supervisorFormsAdminHtml()}
      </div>

      <div id="supervisor-events" class="rounded-xl border border-slate-200 p-4 mt-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Event supervision</h3>
            <p class="text-[11px] text-slate-500">Open a scheduled practice, game, or contest to assign supervisors. Background certificates are optional; intake responses appear inside each event.</p>
          </div>
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${events.length} event${events.length === 1 ? "" : "s"}</span>
        </div>
        ${events.length ? `<div class="space-y-3 mt-3">${events.map(eventSupervisionCard).join("")}</div>` : `<div class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center mt-3">
          <p class="text-sm font-semibold text-slate-800">No practices, games, or contests are scheduled.</p>
          <p class="text-xs text-slate-500 mt-1">Add an event in Schedule &amp; Game Day first, then assign supervisors here.</p>
        </div>`}
      </div>

      ${unlinked.length ? `<div class="rounded-xl border border-slate-200 p-4 mt-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-2">Other assignments</h3>
        <p class="text-[11px] text-slate-500 mb-3">These were created before event linking. They can still be revoked.</p>
        <div class="space-y-2">${unlinked.map(item => assignmentCard(item)).join("")}</div>
      </div>` : ""}

      <div class="grid lg:grid-cols-2 gap-4 mt-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Background certificates <span class="text-[10px] font-bold text-slate-500">(optional)</span></h3>
          <p class="text-[11px] text-slate-500 mb-3">Certificates are optional. Review them if a supervisor uploads one.</p>
          <div class="space-y-2 max-h-[28rem] overflow-y-auto">
            ${opsState.directory.length ? opsState.directory.filter(person => person.role !== "AD").map(verificationRow).join("") : `<p class="text-xs text-slate-500">No accounts yet. Create a supervisor account or invite a parent first.</p>`}
          </div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Event-linked assignments</h3>
          <div class="space-y-2 max-h-[28rem] overflow-y-auto">
            ${linked.length ? linked.map(item => assignmentCard(item)).join("") : `<p class="text-xs text-slate-500">No event-linked assignments yet. Open an event above to assign a supervisor.</p>`}
          </div>
        </div>
      </div>
    `;
  }

  async function renderAdminSupervisorPanel() {
    const target = $("admin-panel-supervisor");
    if (!target) return;
    target.innerHTML = panel("Supervision", "Create supervisor accounts, optional certificates, and assign supervisors inside scheduled practices, games, and contests.", `<p class="text-sm text-slate-500">Loading supervision settings...</p>`);
    if (!supabaseClient || !currentSession) return;
    if (!isAd()) return renderSupervisorWorkspacePanel();
    try {
      await loadAdminSupervisorData();
      target.innerHTML = panel("Supervision", "Create supervisor accounts, optional certificates, and assign supervisors inside scheduled practices, games, and contests.", renderAdminSupervisorHtml());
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
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Background verification <span class="text-[10px] font-bold text-slate-500">(optional)</span></h3>
          <p class="text-xs text-slate-500 mt-1">Optional. Upload a private certificate, clearance letter, or background-check document. Only you and the Athletic Director can open it.</p>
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

  function supervisorIntakeFormsHtml() {
    const forms = opsState.supervisorForms || [];
    return `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm mt-4">
      <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Supervisor intake forms</h3>
      <p class="text-xs text-slate-500 mt-1">Complete these so the Athletic Director has your contact, availability, and experience information. Responses appear inside the event supervision card.</p>
      ${forms.length ? `<div class="space-y-3 mt-3">
        ${forms.map(form => {
          const response = supervisorResponseFor(currentSession?.id, form.id);
          return `<form onsubmit="SupervisorOps.submitSupervisorIntakeForm(event, '${esc(form.id)}')" class="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div><div class="text-sm font-bold text-slate-900">${esc(form.title)}</div>${form.description ? `<div class="text-[11px] text-slate-500 mt-0.5">${esc(form.description)}</div>` : ""}</div>
              ${chip(response ? "Submitted" : "Not submitted", response ? "green" : "amber")}
            </div>
            ${form.questions.map(question => `<label class="block text-[10px] font-bold uppercase text-slate-600">${esc(questionLabel(question))}
              <textarea data-question="${esc(questionLabel(question))}" rows="2" maxlength="2000" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">${esc(answerText(response?.answers?.[questionLabel(question)]))}</textarea>
            </label>`).join("")}
            <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">${response ? "Update response" : "Submit response"}</button>
          </form>`;
        }).join("")}
      </div>` : `<p class="text-xs text-slate-500 mt-3">No intake forms have been created yet.</p>`}
    </div>`;
  }

  function renderWorkspaceHtml() {
    const data = opsState.workspace || {};
    const assignments = Array.isArray(data.assignments) ? data.assignments : [];
    const active = assignments.filter(item => assignmentState(item) === "active");
    const upcoming = assignments.filter(item => assignmentState(item) === "upcoming");
    if (currentSession) {
      const scopedTeams = unique(active.map(item => item.teamId).filter(Boolean));
      currentSession.assignedTeamIds = active.some(item => !item.teamId)
        ? (state?.teams || []).map(team => team.id)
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

      ${supervisorIntakeFormsHtml()}
      <div class="mt-4">${verificationPanel(verification)}</div>
    `;
  }

  async function renderSupervisorWorkspacePanel() {
    const target = $("admin-panel-supervisor");
    if (!target) return;
    target.innerHTML = panel("Supervision", "Your time-limited supervision work", `<p class="text-sm text-slate-500">Loading your supervision work...</p>`);
    const data = await refreshSession();
    await loadSupervisorIntakeData(false);
    if (!data) {
      target.innerHTML = panel("Supervision", "Your time-limited supervision work", `<div class="rounded-xl border border-dashed border-slate-300 p-8 text-center">
        <p class="font-semibold text-slate-800">You don't have any supervising work to do right now.</p>
        <p class="text-xs text-slate-500 mt-1">Ask the Athletic Director to assign supervision work to this account.</p>
      </div>${supervisorIntakeFormsHtml()}`);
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
    const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", { body });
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
    const path = `${currentSession.id}/${Date.now()}-${safeName}`;
    const upload = await supabaseClient.storage.from("supervisor-verifications").upload(path, file, { contentType: file.type, upsert: true });
    if (upload.error) return toast("Could not upload the certificate: " + upload.error.message, "error");
    const { error } = await supabaseClient.rpc("submit_csw_supervisor_verification", {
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
    const row = opsState.verifications.find(item => item.user_id === userId);
    if (!row?.document_path) return toast("No certificate file is on record.", "info");
    const { data, error } = await supabaseClient.storage.from("supervisor-verifications").createSignedUrl(row.document_path, 300);
    if (error || !data?.signedUrl) return toast("Could not open the certificate: " + (error?.message || "permission denied."), "error");
    global.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function reviewVerification(userId, status) {
    if (!isAd()) return;
    const note = typeof global.appPrompt === "function"
      ? await global.appPrompt({ title: status === "verified" ? "Approve certificate" : "Reject certificate", message: "Add an optional review note.", label: "Review note", required: false, confirmLabel: status === "verified" ? "Approve" : "Reject" })
      : "";
    if (note === null) return;
    const { error } = await supabaseClient.rpc("review_csw_supervisor_verification", {
      p_user_id: userId,
      p_status: status,
      p_notes: note || ""
    });
    if (error) return toast("Could not review the certificate: " + error.message, "error");
    toast(status === "verified" ? "Certificate approved." : "Certificate rejected.", status === "verified" ? "success" : "info");
    await renderAdminSupervisorPanel();
  }

  async function createSupervisorForm(event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can create supervisor intake forms.", "error");
    if (!supabaseClient) return toast("The cloud connection is unavailable.", "error");
    const form = event.target;
    const title = form.elements.title.value.trim().slice(0, 160);
    const description = form.elements.description.value.trim().slice(0, 2000);
    const questions = form.elements.questions.value.split(/\r?\n/)
      .map(question => question.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 40);
    if (!title || !questions.length) return toast("Enter a form title and at least one question.", "error");
    const { error } = await supabaseClient.from("csw_supervisor_forms").insert({
      title,
      description,
      questions,
      created_by: currentSession.id
    });
    if (error) return toast("Could not create the intake form: " + error.message, "error");
    toast("Supervisor intake form created.", "success");
    await renderAdminSupervisorPanel();
  }

  async function deleteSupervisorForm(id) {
    if (!isAd() || !supabaseClient) return;
    const confirmed = typeof global.appConfirm === "function"
      ? await global.appConfirm({ title: "Delete intake form?", message: "Delete this form and every supervisor response attached to it?", confirmLabel: "Delete" })
      : true;
    if (!confirmed) return;
    const { error } = await supabaseClient.from("csw_supervisor_forms").delete().eq("id", id);
    if (error) return toast("Could not delete the intake form: " + error.message, "error");
    toast("Supervisor intake form deleted.", "success");
    await renderAdminSupervisorPanel();
  }

  async function submitSupervisorIntakeForm(event, formId) {
    event.preventDefault();
    if (!supabaseClient || !currentSession) return toast("The cloud connection is unavailable.", "error");
    const form = event.target;
    const answers = {};
    form.querySelectorAll("[data-question]").forEach(input => {
      answers[input.dataset.question] = input.value.trim().slice(0, 2000);
    });
    const { error } = await supabaseClient.from("csw_supervisor_form_responses").upsert({
      form_id: formId,
      user_id: currentSession.id,
      answers,
      updated_at: new Date().toISOString()
    }, { onConflict: "form_id,user_id" });
    if (error) return toast("Could not save the intake form: " + error.message, "error");
    toast("Supervisor intake form saved.", "success");
    await loadSupervisorIntakeData(false);
    await renderSupervisorWorkspacePanel();
  }

  async function createEventAssignment(event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can assign supervision.", "error");
    if (!supabaseClient) return toast("The cloud connection is unavailable.", "error");
    const form = event.target;
    const features = [...form.querySelectorAll('input[name="features"]:checked')].map(input => input.value);
    if (!features.length) return toast("Choose at least one supervised tool.", "error");
    const userId = form.elements.userId.value;
    if (!userId) return toast("Choose a person to assign.", "error");
    const startsAt = form.dataset.startsAt || "";
    const endsAt = form.dataset.endsAt || "";
    if (!startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)) {
      return toast("This event does not have a valid start and end time.", "error");
    }
    const { error } = await supabaseClient.rpc("create_csw_supervisor_assignment", {
      p_user_id: userId,
      p_title: form.elements.title.value.trim(),
      p_team_id: form.dataset.teamId || null,
      p_features: features,
      p_starts_at: startsAt,
      p_ends_at: endsAt,
      p_notes: form.elements.notes.value.trim(),
      p_event_type: form.dataset.eventType || null,
      p_event_id: form.dataset.eventId || null
    });
    if (error) return toast("Could not create the assignment: " + error.message, "error");
    toast("Supervisor assigned to this event.", "success");
    await renderAdminSupervisorPanel();
  }

  async function revokeAssignment(id) {
    if (!isAd()) return;
    if (typeof global.appConfirm === "function" && !(await global.appConfirm({ title: "Revoke supervision?", message: "This immediately removes the supervisor's access to the assigned tools.", confirmLabel: "Revoke" }))) return;
    const { error } = await supabaseClient.rpc("revoke_csw_supervisor_assignment", { p_assignment_id: id });
    if (error) return toast("Could not revoke the assignment: " + error.message, "error");
    toast("Supervision assignment revoked.", "success");
    await renderAdminSupervisorPanel();
  }

  function formsSummaryFor(eligibility) {
    const teamIds = eligibility.team_ids || [];
    const now = new Date();
    const forms = (state?.teamForms || []).filter(form => teamIds.includes(form.teamId))
      .filter(form => form.requiredForCompliance !== false)
      .filter(form => !form.expiresAt || new Date(`${form.expiresAt}T23:59:59`) >= now)
      .filter(form => !form.closesAt || new Date(form.closesAt) >= now);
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

  function physicalStatusLabel(status = "") {
    return {
      current: "Cleared",
      pending: "Pending",
      expired: "Expired",
      waived: "Waived"
    }[String(status || "").toLowerCase()] || "Pending";
  }

  function physicalStatusTone(status = "") {
    return status === "current" ? "green" : status === "waived" ? "sky" : status === "expired" ? "red" : "amber";
  }

  function physicalStatusOptions(selected = "") {
    const value = String(selected || "pending");
    return ["pending", "current", "expired", "waived"].map(status =>
      `<option value="${status}" ${status === value ? "selected" : ""}>${status === "current" ? "Current / cleared" : status === "pending" ? "Pending" : status === "expired" ? "Expired" : "Waived"}</option>`
    ).join("");
  }

  function filteredComplianceRows() {
    const query = opsState.complianceQuery.trim().toLowerCase();
    return opsState.complianceRows.filter(row => {
      if (opsState.complianceTeam && !(row.team_ids || []).includes(opsState.complianceTeam)) return false;
      if (opsState.complianceLevel !== "all" && row._status.level !== opsState.complianceLevel) return false;
      if (query && !`${row.student_name} ${row.student_email}`.toLowerCase().includes(query)) return false;
      return true;
    });
  }

  function renderComplianceHtml() {
    const rows = filteredComplianceRows();
    const canEditEmergency = currentSession?.role === "AD";
    const red = opsState.complianceRows.filter(row => row._status.level === "red").length;
    const amber = opsState.complianceRows.filter(row => row._status.level === "amber").length;
    const green = opsState.complianceRows.filter(row => row._status.level === "green").length;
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
            ${teams().map(team => `<option value="${esc(team.id)}" ${opsState.complianceTeam === team.id ? "selected" : ""}>${esc(team.name)}</option>`).join("")}
          </select>
        </label>
        <label class="text-[10px] font-bold uppercase text-slate-600">Status
          <select id="compliance-level-filter" onchange="SupervisorOps.setComplianceFilter('level', this.value)" class="mt-1 block px-3 py-2 rounded-xl border border-slate-300 text-xs">
            <option value="all" ${opsState.complianceLevel === "all" ? "selected" : ""}>All</option>
            <option value="red" ${opsState.complianceLevel === "red" ? "selected" : ""}>Not cleared</option>
            <option value="amber" ${opsState.complianceLevel === "amber" ? "selected" : ""}>Needs attention</option>
            <option value="green" ${opsState.complianceLevel === "green" ? "selected" : ""}>Cleared</option>
          </select>
        </label>
        <label class="text-[10px] font-bold uppercase text-slate-600 flex-1 min-w-[12rem]">Search
          <input id="compliance-search" value="${esc(opsState.complianceQuery)}" oninput="SupervisorOps.setComplianceFilter('query', this.value)" placeholder="Name or email" class="mt-1 block w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        </label>
        <button type="button" onclick="SupervisorOps.exportCompliance()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Export CSV</button>
      </div>
      <p class="mb-2 text-[11px] text-slate-500">Add or edit an emergency contact from the <strong>Emergency</strong> column or the row action.</p>
      <div class="overflow-x-auto border border-slate-200 rounded-xl">
        <table class="w-full text-left text-xs">
          <thead class="bg-slate-100 text-[10px] uppercase text-slate-600">
            <tr><th class="p-2">Athlete</th><th class="p-2">Sport</th><th class="p-2">Physical</th><th class="p-2">Emergency</th><th class="p-2">Media</th><th class="p-2">Forms</th><th class="p-2">Fees</th><th class="p-2">Volunteer</th><th class="p-2">Status</th><th class="p-2">Action</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-200">
            ${rows.length ? rows.map(row => `<tr>
              <td class="p-2"><div class="font-bold text-slate-900">${esc(row.student_name || row.student_email)}</div><div class="text-[10px] text-slate-500">${esc(row.student_email)}${row.grade ? ` · Grade ${esc(row.grade)}` : ""}</div></td>
              <td class="p-2 text-[11px]">${esc((row.team_ids || []).map(teamName).join(", ") || "Unassigned")}</td>
              <td class="p-2 text-[11px]">${chip(physicalStatusLabel(row.physical_status), physicalStatusTone(row.physical_status))}${row.physical_expires_on ? `<div class="text-[10px] text-slate-500">Expires ${esc(formatDate(row.physical_expires_on))}</div>` : ""}</td>
              <td class="p-2 text-[11px]">${row.medicalDetail && row.emergency_contact_name && row.emergency_contact_phone ? `${esc(row.emergency_contact_name)}<div class="text-[10px] text-slate-500">${esc(row.emergency_contact_phone)}</div>${canEditEmergency ? `<button type="button" onclick="SupervisorOps.openEmergencyContactModal('${esc(row.id)}')" class="text-[10px] font-bold text-sky-700 hover:underline">Edit</button>` : ""}` : row.emergencyContactConfirmed ? `<span class="text-emerald-700 font-bold">Confirmed</span>${canEditEmergency ? `<button type="button" onclick="SupervisorOps.openEmergencyContactModal('${esc(row.id)}')" class="block text-[10px] font-bold text-sky-700 hover:underline">Add details</button>` : ""}` : canEditEmergency ? `<button type="button" onclick="SupervisorOps.openEmergencyContactModal('${esc(row.id)}')" class="rounded-lg bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-800 hover:bg-rose-200">Add emergency contact</button>` : `<span class="text-rose-700 font-bold">Missing</span>`}</td>
              <td class="p-2 text-[11px]">${row.media_consent === false ? `<span class="text-amber-700 font-bold">Withheld</span>` : `<span class="text-emerald-700 font-bold">Allowed</span>`}</td>
              <td class="p-2 text-[11px]">${Number(row.formsSubmitted || 0)}/${Number(row.formsRequired || 0)}</td>
              <td class="p-2 text-[11px]">${esc(row.paymentStatus || "not_required")}${row.paymentDueCents ? `<div class="text-[10px] text-slate-500">$${(row.paymentDueCents / 100).toFixed(2)} due</div>` : ""}</td>
              <td class="p-2 text-[11px]">${esc(String(row.volunteerClearance || "not_required").replace(/_/g, " "))}</td>
              <td class="p-2">${chip(row._status.level === "red" ? "Not cleared" : row._status.level === "amber" ? "Attention" : "Cleared", complianceTone(row._status.level))}<div class="text-[10px] text-slate-500 mt-1">${esc(row._status.issues.join(" · ") || "No issues")}</div></td>
              <td class="p-2">
                <div class="flex flex-wrap gap-1">
                  ${canUpdatePhysical() ? `<details class="w-full">
                    <summary class="cursor-pointer text-[10px] font-bold text-sky-700">Update physical</summary>
                    <form onsubmit="SupervisorOps.savePhysicalStatus(event, '${esc(row.id)}')" class="mt-1 space-y-1 min-w-[12rem]">
                      <select name="status" class="w-full px-2 py-1 rounded-lg border border-slate-300 text-[10px]">${physicalStatusOptions(row.physical_status)}</select>
                      <label class="block text-[9px] font-bold uppercase text-slate-500">Physical date<input name="date" type="date" value="${esc(row.physical_date || "")}" class="mt-0.5 w-full px-2 py-1 rounded-lg border border-slate-300 text-[10px]" /></label>
                      <label class="block text-[9px] font-bold uppercase text-slate-500">Expires on<input name="expires" type="date" value="${esc(row.physical_expires_on || "")}" class="mt-0.5 w-full px-2 py-1 rounded-lg border border-slate-300 text-[10px]" /></label>
                      <textarea name="notes" rows="2" maxlength="2000" placeholder="Physical notes" class="w-full px-2 py-1 rounded-lg border border-slate-300 text-[10px]">${esc(row.notes || "")}</textarea>
                      <button type="submit" class="w-full px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">Save physical</button>
                    </form>
                  </details>` : `<button type="button" onclick="switchAdminTab('nurse')" class="text-[10px] font-bold text-sky-700 hover:underline">Physicals</button>`}
                  ${canEditEmergency ? `<button type="button" onclick="SupervisorOps.openEmergencyContactModal('${esc(row.id)}')" class="text-[10px] font-bold text-emerald-700 hover:underline">${row.emergency_contact_name && row.emergency_contact_phone ? "Edit emergency contact" : "Add emergency contact"}</button>` : ""}
                  <button type="button" onclick="switchAdminTab('forms')" class="text-[10px] font-bold text-sky-700 hover:underline">Forms</button>
                </div>
              </td>
            </tr>`).join("") : `<tr><td colspan="10" class="p-6 text-center text-slate-500">No athletes match these filters.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  async function renderCompliancePanel() {
    const target = $("admin-panel-compliance");
    if (!target) return;
    const title = "Athlete Compliance Center";
    const description = "One view of physicals, emergency contacts, media consent, required forms, fees, and volunteer clearance.";
    const retry = `<button type="button" onclick="SupervisorOps.renderCompliancePanel()" class="mt-2 px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-xs font-bold">Retry</button>`;
    target.innerHTML = panel(title, description, `<p class="text-sm text-slate-500">Loading compliance records...</p>`);
    if (!supabaseClient) {
      target.innerHTML = panel(title, description, `<p class="text-sm text-amber-700">The cloud connection is still starting. Wait a moment and retry.</p>${retry}`);
      return;
    }
    let result;
    try {
      result = await withTimeout(
        supabaseClient.rpc("get_csw_athlete_compliance"),
        20000,
        "The compliance service did not respond. Check the connection and retry."
      );
    } catch (error) {
      target.innerHTML = panel(title, description, `<p class="text-sm text-rose-700">Could not load compliance records: ${esc(error.message)}</p>${retry}`);
      return;
    }
    if (result.error) {
      target.innerHTML = panel(title, description, `<p class="text-sm text-rose-700">Could not load compliance records: ${esc(result.error.message)}</p>${retry}`);
      return;
    }
    opsState.complianceRows = (Array.isArray(result.data) ? result.data : []).map(row => {
      const forms = formsSummaryFor({
        team_ids: row.teamIds || [],
        student_email: row.studentEmail,
        student_name: row.studentName
      });
      const enriched = {
        id: row.id,
        student_email: row.studentEmail,
        student_name: row.studentName,
        grade: row.grade,
        team_ids: row.teamIds || [],
        physical_status: row.physicalStatus,
        physical_date: row.physicalDate,
        physical_expires_on: row.physicalExpiresOn,
        media_consent: row.mediaConsent,
        emergency_contact_name: row.emergencyContactName || "",
        emergency_contact_phone: row.emergencyContactPhone || "",
        emergencyContactConfirmed: row.emergencyContactConfirmed === true,
        academic_eligible: row.academicEligible !== false,
        formsRequired: row.formsRequired ?? forms.required,
        formsSubmitted: row.formsSubmitted ?? forms.submitted,
        paymentStatus: row.paymentStatus || "not_required",
        paymentDueCents: Number(row.paymentDueCents || 0),
        volunteerClearance: row.volunteerClearance || "not_required",
        notes: row.notes || "",
        medicalDetail: row.medicalDetail === true
      };
      enriched._status = complianceStatus(enriched);
      return enriched;
    });
    target.innerHTML = panel(title, description, renderComplianceHtml());
  }

  async function savePhysicalStatus(event, id) {
    event.preventDefault();
    if (!canUpdatePhysical()) return toast("Only a nurse or Athletic Director can update physical status.", "error");
    if (!supabaseClient) return toast("The cloud connection is unavailable; physical status was not saved.", "error");
    const form = event.target;
    const silent = form.dataset.autosaveSilent === "1";
    const payload = {
      physical_status: form.elements.status.value,
      physical_date: form.elements.date.value || null,
      physical_expires_on: form.elements.expires.value || null,
      notes: form.elements.notes.value.trim().slice(0, 2000)
    };
    const { error } = await supabaseClient.from("csw_athlete_eligibility").update(payload).eq("id", id);
    if (error) return toast("Could not update physical status: " + error.message, "error");
    await window.OperationsTools?.loadEligibility?.(supabaseClient, true);
    if (silent) {
      const status = form.querySelector("[data-autosave-status]");
      if (status) status.textContent = "Saved";
      return;
    }
    toast("Physical status updated.", "success");
    await renderCompliancePanel();
  }

  function openEmergencyContactModal(id) {
    if (currentSession?.role !== "AD") return toast("Only an Athletic Director can update emergency contacts.", "error");
    const row = opsState.complianceRows.find(item => item.id === id);
    if (!row) return;
    document.getElementById("emergency-contact-modal")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "emergency-contact-modal";
    overlay.className = "fixed inset-0 z-[115] bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4";
    overlay.innerHTML = `
      <form onsubmit="SupervisorOps.saveEmergencyContact(event, '${esc(id)}')" role="dialog" aria-modal="true" aria-labelledby="emergency-contact-title" class="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div class="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div>
            <h3 id="emergency-contact-title" class="font-display text-lg font-bold uppercase text-christwood-blue">Emergency Contact</h3>
            <p class="mt-0.5 text-xs text-slate-500">Add the person coaches should call first.</p>
          </div>
          <button type="button" data-emergency-close aria-label="Close" class="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200">✕</button>
        </div>
        <div class="space-y-4 p-5">
          <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div class="font-bold text-sm text-slate-900">${esc(row.student_name || row.student_email)}</div>
            <div class="text-[11px] text-slate-500">${esc(row.student_email)}${row.grade ? ` · Grade ${esc(row.grade)}` : ""}</div>
            <div class="mt-1 text-[11px] font-semibold text-slate-600">${esc((row.team_ids || []).map(teamName).join(", ") || "Unassigned")}</div>
          </div>
          <label class="block text-xs font-bold uppercase text-slate-600">Contact name
            <input name="name" required maxlength="160" value="${esc(row.emergency_contact_name || "")}" placeholder="Parent / guardian name" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm normal-case" />
          </label>
          <label class="block text-xs font-bold uppercase text-slate-600">Phone number
            <input name="phone" type="tel" required maxlength="40" value="${esc(row.emergency_contact_phone || "")}" placeholder="Phone number" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm normal-case" />
          </label>
          <p class="rounded-xl border border-sky-200 bg-sky-50 p-3 text-[11px] leading-5 text-sky-900">This contact is available to coaches and game-day staff when they open the athlete's compliance record.</p>
        </div>
        <div class="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4">
          <button type="button" data-emergency-close class="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100">Cancel</button>
          <button type="submit" class="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700">Save emergency contact</button>
        </div>
      </form>`;
    document.body.appendChild(overlay);
    const close = () => {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
    };
    const onKey = event => { if (event.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    overlay.querySelectorAll("[data-emergency-close]").forEach(button => button.addEventListener("click", close));
    overlay.addEventListener("click", event => { if (event.target === overlay) close(); });
    overlay.querySelector('input[name="name"]')?.focus();
  }

  async function saveEmergencyContact(event, id) {
    event.preventDefault();
    if (currentSession?.role !== "AD") return toast("Only an Athletic Director can update emergency contacts.", "error");
    if (!supabaseClient) return toast("The cloud connection is unavailable; the emergency contact was not saved.", "error");
    const form = event.target;
    const silent = form.dataset.autosaveSilent === "1";
    const name = form.elements.name.value.trim();
    const phone = form.elements.phone.value.trim();
    if (!name || !phone) return toast("Enter an emergency contact name and phone number.", "error");
    const { error } = await supabaseClient.from("csw_athlete_eligibility").update({
      emergency_contact_name: name.slice(0, 160),
      emergency_contact_phone: phone.slice(0, 40)
    }).eq("id", id);
    if (error) return toast("Could not update the emergency contact: " + error.message, "error");
    await window.OperationsTools?.loadEligibility?.(supabaseClient, true);
    form.closest("#emergency-contact-modal")?.querySelector("[data-emergency-close]")?.click();
    if (silent) {
      const status = form.querySelector("[data-autosave-status]");
      if (status) status.textContent = "Saved";
      const row = opsState.complianceRows.find(item => item.id === id);
      if (row) {
        row.emergency_contact_name = name;
        row.emergency_contact_phone = phone;
        row.emergencyContactConfirmed = true;
      }
      return;
    }
    toast("Emergency contact saved.", "success");
    await renderCompliancePanel();
  }

  function setComplianceFilter(kind, value) {
    if (kind === "team") opsState.complianceTeam = value;
    if (kind === "level") opsState.complianceLevel = value;
    if (kind === "query") opsState.complianceQuery = value;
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
    const header = ["Athlete", "Email", "Grade", "Sports", "Physical status", "Physical expires", "Emergency contact", "Emergency phone", "Media consent", "Forms submitted", "Forms required", "Academic eligible", "Payment status", "Payment due (cents)", "Volunteer clearance", "Status", "Issues"];
    const body = rows.map(row => [
      row.student_name, row.student_email, row.grade, (row.team_ids || []).map(teamName).join("; "),
      row.physical_status, row.physical_expires_on, row.emergency_contact_name, row.emergency_contact_phone,
      row.media_consent === false ? "Withheld" : "Allowed", row.formsSubmitted, row.formsRequired,
      row.academic_eligible === false ? "No" : "Yes", row.paymentStatus, row.paymentDueCents,
      row.volunteerClearance, row._status.level, row._status.issues.join("; ")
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
      <div class="rounded-xl border border-slate-200 p-4 mb-4">
        <div class="flex flex-wrap items-end gap-2">
          <label class="text-[10px] font-bold uppercase text-slate-600">Team
            <select id="packet-team" onchange="SupervisorOps.refreshPacketGames()" class="mt-1 block px-3 py-2 rounded-xl border border-slate-300 text-xs">${teams().map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}</select>
          </label>
          <label class="text-[10px] font-bold uppercase text-slate-600">Contest
            <select id="packet-game" class="mt-1 block min-w-[16rem] px-3 py-2 rounded-xl border border-slate-300 text-xs"></select>
          </label>
          <button type="button" onclick="SupervisorOps.cacheGameDayPacket()" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-[10px] font-bold">Save packet offline</button>
          <button type="button" onclick="SupervisorOps.printGameDayPacket()" class="px-3 py-2 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">Print / view packet</button>
        </div>
        <p class="text-[10px] text-slate-500 mt-2">Includes roster emergency contacts, bus list, supervisors, venue, weather, injuries, and lineups. Saved to this device for offline use.</p>
      </div>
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
            <textarea name="evacuationNotes" rows="2" maxlength="1000" placeholder="Evacuation route and assembly point" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <textarea name="safetyNotes" rows="2" maxlength="2000" placeholder="Other safety notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Save venue packet</button>
          </form>
          <div class="space-y-2 mt-3 max-h-56 overflow-y-auto">
            ${opsState.safetyVenues.length ? opsState.safetyVenues.map(venue => `<div class="rounded-xl bg-slate-50 border border-slate-200 p-2 text-[11px]">
              <div class="flex flex-wrap items-center justify-between gap-2"><span class="font-bold text-slate-900">${esc(venue.venue)}</span>${chip(venue.status, venue.status === "open" ? "green" : venue.status === "delayed" ? "amber" : "red")}</div>
              <div class="text-slate-600 mt-1">AED: ${esc(venue.aed_location || "Not set")} · Hospital: ${esc(venue.nearest_hospital || "Not set")} · Emergency: ${esc(venue.emergency_phone || "Not set")}</div>
              ${venue.evacuation_notes ? `<div class="text-slate-600 mt-1">Evacuation: ${esc(venue.evacuation_notes)}</div>` : ""}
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
            <div class="sm:col-span-2 flex flex-wrap items-center gap-2"><button type="button" onclick="SupervisorOps.loadLiveWeather()" class="px-3 py-2 rounded-xl bg-sky-100 text-sky-800 text-xs font-bold">Use live Chennai weather</button><span class="text-[10px] text-slate-500">Heat index and AQI from Open-Meteo. Lightning distance remains manual.</span></div>
            <textarea name="notes" rows="2" maxlength="2000" placeholder="Decision notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <div id="weather-guidance" class="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] space-y-1">
              <div>${chip(heat.level, weatherTone(heat.level))} ${esc(heat.text)}</div>
              <div>${chip(lightning.level, weatherTone(lightning.level))} ${esc(lightning.text)}</div>
              <div>${chip(aqi.level, weatherTone(aqi.level))} ${esc(aqi.text)}</div>
            </div>
            <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Record decision</button>
          </form>
          <div class="space-y-2 mt-3 max-h-56 overflow-y-auto">
            ${opsState.safetyWeather.length ? opsState.safetyWeather.map(item => `<div class="rounded-xl border border-slate-200 p-2 text-[11px]">
              <div class="flex flex-wrap items-center justify-between gap-2"><span class="font-bold">${esc(formatDate(item.decision_date))} · ${esc(teamName(item.team_id))}</span>${chip(item.action, item.action === "proceed" ? "green" : item.action === "stop" ? "red" : "amber")}</div>
              <div class="text-slate-600">${item.heat_index_c !== null ? `Heat ${esc(item.heat_index_c)}°C · ` : ""}${item.lightning_distance_km !== null ? `Lightning ${esc(item.lightning_distance_km)} km · ` : ""}${item.aqi !== null ? `AQI ${esc(item.aqi)}` : ""}</div>
              ${item.recorded_by_name ? `<div class="text-slate-500 mt-1">Recorded by ${esc(item.recorded_by_name)}</div>` : ""}
              ${item.notes ? `<div class="text-slate-500 mt-1">${esc(item.notes)}</div>` : ""}
            </div>`).join("") : `<p class="text-xs text-slate-500">No weather decisions recorded.</p>`}
          </div>
        </div>
      </div>

      ${opsState.safetyTrends ? `<div class="rounded-xl border border-slate-200 p-4 mt-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Injury trends</h3>
        <div class="grid sm:grid-cols-3 gap-3 text-xs">
          <div><div class="text-[10px] font-bold uppercase text-slate-500">By severity</div><pre class="mt-1 whitespace-pre-wrap text-[11px] text-slate-700">${esc(JSON.stringify(opsState.safetyTrends.bySeverity || {}, null, 2))}</pre></div>
          <div><div class="text-[10px] font-bold uppercase text-slate-500">By status</div><pre class="mt-1 whitespace-pre-wrap text-[11px] text-slate-700">${esc(JSON.stringify(opsState.safetyTrends.byStatus || {}, null, 2))}</pre></div>
          <div><div class="text-[10px] font-bold uppercase text-slate-500">Last 6 months</div><pre class="mt-1 whitespace-pre-wrap text-[11px] text-slate-700">${esc(JSON.stringify(opsState.safetyTrends.byMonth || [], null, 2))}</pre></div>
        </div>
      </div>` : ""}

      <div class="rounded-xl border border-slate-200 p-4 mt-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Return-to-play board</h3>
        <div class="overflow-x-auto border border-slate-200 rounded-xl">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Athlete</th><th class="p-2">Sport</th><th class="p-2">Incident</th><th class="p-2">Severity</th><th class="p-2">Status</th><th class="p-2">Return date</th></tr></thead>
            <tbody class="divide-y divide-slate-200">
              ${opsState.safetyInjuries.length ? opsState.safetyInjuries.map(item => `<tr>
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
    if (!supabaseClient) return;
    const [venues, weather, injuries, trends] = await Promise.all([
      supabaseClient.from("csw_venue_status").select("*").order("venue"),
      supabaseClient.from("csw_weather_decisions").select("*").order("decision_date", { ascending: false }).limit(30),
      supabaseClient.rpc("get_csw_injury_availability"),
      isAd() ? supabaseClient.rpc("get_csw_injury_trends") : Promise.resolve({ data: null, error: null })
    ]);
    if (venues.error || weather.error || injuries.error) {
      const message = venues.error?.message || weather.error?.message || injuries.error?.message || "Unknown error";
      target.innerHTML = panel("Safety & Weather", "Venue safety packets, heat and lightning decisions, and return-to-play status.", `<p class="text-sm text-rose-700">Could not load safety records: ${esc(message)}</p>`);
      return;
    }
    opsState.safetyVenues = venues.data || [];
    opsState.safetyWeather = (weather.data || []).filter(item => teamAllowed(item.team_id));
    opsState.safetyInjuries = (injuries.data || [])
      .map(item => ({
        ...item,
        team_id: item.teamId || item.team_id,
        student_name: item.studentName || item.student_name,
        student_email: item.studentEmail || item.student_email,
        incident_date: item.incidentDate || item.incident_date,
        incident_type: item.incidentType || item.incident_type,
        body_area: item.bodyArea || item.body_area,
        return_to_play_date: item.returnToPlayDate || item.return_to_play_date
      }))
      .filter(item => teamAllowed(item.team_id));
    opsState.safetyTrends = trends.data || null;
    target.innerHTML = panel("Safety & Weather", "Venue safety packets, heat and lightning decisions, and return-to-play status.", renderSafetyOpsHtml());
    refreshPacketGames();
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

  function refreshPacketGames() {
    const teamId = $("packet-team")?.value || "";
    const host = $("packet-game");
    if (!host) return;
    const games = (state?.games || []).filter(game => game.teamId === teamId).sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    host.innerHTML = `<option value="">Whole team / no contest</option>${games.map(game => `<option value="${esc(game.id)}">${esc(game.homeAway === "Away" ? "@" : "vs")} ${esc(game.opponent || "Opponent")} · ${esc(formatDate(game.date))}</option>`).join("")}`;
  }

  async function buildGameDayPacket() {
    if (!supabaseClient) return null;
    const teamId = $("packet-team")?.value || teams()[0]?.id || "";
    const gameId = $("packet-game")?.value || "";
    const team = teams().find(item => item.id === teamId);
    const game = (state?.games || []).find(item => String(item.id) === String(gameId));
    const roster = team?.roster || [];
    const emails = roster.map(player => String(player.email || "").toLowerCase()).filter(Boolean);
    let assignmentRowsSource = opsState.assignments || [];
    if (!assignmentRowsSource.length && isAd()) {
      const assignmentResult = await supabaseClient.rpc("get_csw_supervisor_assignments");
      if (!assignmentResult.error) assignmentRowsSource = Array.isArray(assignmentResult.data) ? assignmentResult.data : [];
    }
    const assignments = assignmentRowsSource.filter(item => (!item.teamId || item.teamId === teamId) && assignmentState(item) !== "revoked");
    const [eligibilityResult, lineupsResult, rsvpsResult, volunteersResult] = await Promise.all([
      emails.length ? supabaseClient.from("csw_athlete_eligibility").select("student_email,student_name,emergency_contact_name,emergency_contact_phone,physical_status,physical_expires_on,media_consent,academic_eligible").in("student_email", emails) : { data: [] },
      supabaseClient.from("csw_team_lineups").select("*").eq("team_id", teamId).order("updated_at", { ascending: false }).limit(10),
      gameId ? supabaseClient.from("csw_game_rsvps").select("*").eq("game_id", gameId) : { data: [] },
      gameId ? supabaseClient.from("csw_game_volunteers").select("*").eq("game_id", gameId) : { data: [] }
    ]);
    const eligibilityByEmail = new Map((eligibilityResult.data || []).map(row => [String(row.student_email || "").toLowerCase(), row]));
    const venue = opsState.safetyVenues.find(item => (item.team_ids || []).includes(teamId)) || opsState.safetyVenues[0] || null;
    const weather = opsState.safetyWeather.find(item => item.team_id === teamId) || null;
    const injuries = opsState.safetyInjuries.filter(item => item.team_id === teamId);
    const packet = {
      version: 3,
      savedAt: new Date().toISOString(),
      team: { id: teamId, name: team?.name || "Team" },
      game: game ? { id: game.id, opponent: game.opponent, date: game.date, time: game.time, location: game.location, homeAway: game.homeAway } : null,
      venue,
      weather,
      injuries,
      roster: roster.map(player => {
        const eligibility = eligibilityByEmail.get(String(player.email || "").toLowerCase()) || {};
        return {
          name: player.name || player.email,
          email: player.email,
          number: player.number,
          emergencyName: eligibility.emergency_contact_name || "",
          emergencyPhone: eligibility.emergency_contact_phone || "",
          physicalStatus: eligibility.physical_status || "not recorded",
          physicalExpiresOn: eligibility.physical_expires_on || "",
          mediaConsent: eligibility.media_consent !== false,
          academicEligible: eligibility.academic_eligible !== false
        };
      }),
      bus: rsvpsResult.data || [],
      volunteers: volunteersResult.data || [],
      assignments,
      lineups: lineupsResult.data || []
    };
    return packet;
  }

  async function cacheGameDayPacket() {
    try {
      const packet = await buildGameDayPacket();
      if (!packet) return toast("The portal is not connected right now.", "error");
      localStorage.setItem("csw_gameday_packet_v3", JSON.stringify(packet));
      toast(`Game-day packet saved offline for ${packet.team.name}${packet.game ? ` vs ${packet.game.opponent}` : ""}.`, "success");
    } catch (error) {
      toast("Could not save the offline packet: " + (error.message || error), "error");
    }
  }

  function packetHtml(packet) {
    const venue = packet.venue || {};
    const weather = packet.weather || {};
    const game = packet.game;
    const rosterRows = (packet.roster || []).map(player => `<tr><td>${esc(player.name)}</td><td>${esc(player.number || "")}</td><td>${esc(player.emergencyName || "Missing")}<br><span class="muted">${esc(player.emergencyPhone || "")}</span></td><td>${esc(player.physicalStatus)}${player.physicalExpiresOn ? `<br><span class="muted">${esc(player.physicalExpiresOn)}</span>` : ""}</td><td>${player.academicEligible ? "Yes" : "No"}</td></tr>`).join("");
    const busRows = (packet.bus || []).map(row => `<tr><td>${esc(row.student_name || row.student_email)}</td><td>${esc(row.status)}</td><td>${esc(row.pickup_point || "")}</td></tr>`).join("");
    const volunteerRows = (packet.volunteers || []).map(row => `<tr><td>${esc(row.name)}</td><td>${esc(row.role || "")}</td><td>${esc(row.phone || "")}</td><td>${esc(row.clearance_status || "pending")}</td></tr>`).join("");
    const injuryRows = (packet.injuries || []).map(row => `<tr><td>${esc(row.student_name || row.student_email)}</td><td>${esc(row.availability || "available")}</td><td>${esc(row.incident_date || "")}</td><td>${esc(row.body_area || "")}</td></tr>`).join("");
    const lineupRows = (packet.lineups || []).map(row => `<tr><td>${esc(row.name)}</td><td>${(row.positions || []).map(slot => `${esc(slot.position)}: ${esc(slot.name || slot.email || "—")}`).join("; ")}</td></tr>`).join("");
    const assignmentRows = (packet.assignments || []).map(row => `<tr><td>${esc(row.name || row.email || "Supervisor")}</td><td>${esc(row.title || "Supervision")}</td><td>${esc(formatDateTime(row.startsAt))} – ${esc(formatDateTime(row.endsAt))}</td><td>${(row.features || []).map(feature => esc(featureLabel(feature))).join(", ")}</td></tr>`).join("");
    return `<h1>Christwood Athletics — Game-Day Safety Packet</h1>
      <div class="muted">${esc(packet.team?.name || "")}${game ? ` · ${esc(game.homeAway === "Away" ? "@" : "vs")} ${esc(game.opponent || "")} · ${esc(game.date || "")} ${esc(game.time || "")}` : " · Team packet"} · saved ${esc(formatDateTime(packet.savedAt))}</div>
      <h2>Venue</h2><table><tr><th>Venue</th><td>${esc(venue.venue || "Not set")}</td><th>Status</th><td>${esc(venue.status || "open")}</td></tr><tr><th>AED</th><td>${esc(venue.aed_location || "Not set")}</td><th>Nearest hospital</th><td>${esc(venue.nearest_hospital || "Not set")}</td></tr><tr><th>Emergency phone</th><td>${esc(venue.emergency_phone || "Not set")}</td><th>Shelter</th><td>${esc(venue.shelter_notes || "Not set")}</td></tr><tr><th>Evacuation</th><td colspan="3">${esc(venue.evacuation_notes || "Not set")}</td></tr></table>
      <h2>Weather decision</h2><p>${weather.action ? `<strong>${esc(weather.action)}</strong> · heat ${esc(weather.heat_index_c ?? "—")}°C · lightning ${esc(weather.lightning_distance_km ?? "—")} km · AQI ${esc(weather.aqi ?? "—")}` : "No weather decision recorded."} ${weather.recorded_by_name ? ` · recorded by ${esc(weather.recorded_by_name)}` : ""}</p>
      <h2>Roster emergency contacts</h2><table><thead><tr><th>Athlete</th><th>#</th><th>Emergency contact</th><th>Physical</th><th>Academic</th></tr></thead><tbody>${rosterRows || `<tr><td colspan="5">No roster athletes.</td></tr>`}</tbody></table>
      <h2>Bus list</h2><table><thead><tr><th>Athlete</th><th>Status</th><th>Pickup</th></tr></thead><tbody>${busRows || `<tr><td colspan="3">No bus RSVPs.</td></tr>`}</tbody></table>
      <h2>Supervisor assignments</h2><table><thead><tr><th>Name</th><th>Assignment</th><th>Window</th><th>Access</th></tr></thead><tbody>${assignmentRows || `<tr><td colspan="4">No supervisor assignments.</td></tr>`}</tbody></table>
      <h2>Game-day volunteers</h2><table><thead><tr><th>Name</th><th>Role</th><th>Phone</th><th>Clearance</th></tr></thead><tbody>${volunteerRows || `<tr><td colspan="4">No volunteers assigned.</td></tr>`}</tbody></table>
      <h2>Injury availability</h2><table><thead><tr><th>Athlete</th><th>Availability</th><th>Date</th><th>Body area</th></tr></thead><tbody>${injuryRows || `<tr><td colspan="4">No injuries on file.</td></tr>`}</tbody></table>
      <h2>Lineups</h2><table><thead><tr><th>Lineup</th><th>Positions</th></tr></thead><tbody>${lineupRows || `<tr><td colspan="2">No saved lineups.</td></tr>`}</tbody></table>`;
  }

  async function printGameDayPacket() {
    let packet = null;
    try {
      packet = JSON.parse(localStorage.getItem("csw_gameday_packet_v3") || "null");
    } catch {
      packet = null;
    }
    if (!packet) packet = await buildGameDayPacket();
    if (!packet) return toast("No game-day packet is available.", "error");
    if (!global.OperationsTools?.printDocument) return toast("Printing is not available in this browser.", "error");
    global.OperationsTools.printDocument("Christwood Game-Day Safety Packet", packetHtml(packet));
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
      evacuation_notes: form.elements.evacuationNotes.value.trim(),
      safety_notes: form.elements.safetyNotes.value.trim(),
      updated_by: currentSession.id,
      updated_at: new Date().toISOString()
    };
    const { error } = await supabaseClient.from("csw_venue_status").upsert(payload, { onConflict: "venue" });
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
      recorded_by: currentSession.id,
      recorded_by_name: currentSession.name || currentSession.email || "Staff"
    };
    const { error } = await supabaseClient.from("csw_weather_decisions").insert(payload);
    if (error) return toast("Could not record the weather decision: " + error.message, "error");
    toast("Weather decision recorded.", "success");
    await renderSafetyOpsPanel();
  }

  async function loadLiveWeather() {
    const heat = $("weather-heat");
    const aqi = $("weather-aqi");
    try {
      const [weatherResponse, airResponse] = await Promise.all([
        fetch("https://api.open-meteo.com/v1/forecast?latitude=13.0067&longitude=80.1744&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code&timezone=Asia%2FKolkata"),
        fetch("https://air-quality-api.open-meteo.com/v1/air-quality?latitude=13.0067&longitude=80.1744&current=us_aqi&timezone=Asia%2FKolkata")
      ]);
      if (!weatherResponse.ok) throw new Error(`Weather service returned HTTP ${weatherResponse.status}.`);
      const weather = await weatherResponse.json();
      const current = weather.current || {};
      if (heat && current.apparent_temperature != null) heat.value = Number(current.apparent_temperature).toFixed(1);
      if (airResponse.ok) {
        const air = await airResponse.json();
        const usAqi = air.current?.us_aqi;
        if (aqi && usAqi != null) aqi.value = String(Math.round(usAqi));
      }
      updateWeatherGuidance();
      toast(`Live Chennai weather loaded${current.apparent_temperature != null ? `: feels like ${Number(current.apparent_temperature).toFixed(1)}°C` : ""}. Review the guidance before recording.`, "success");
    } catch (error) {
      toast("Could not load live weather. Enter conditions manually. " + (error.message || ""), "error");
    }
  }

  async function updateInjuryStatus(id, status) {
    const injury = opsState.safetyInjuries.find(item => item.id === id);
    if (!injury || !teamAllowed(injury.team_id)) return toast("That athlete is outside your supervision.", "error");
    const { error } = await supabaseClient.from("csw_injury_reports").update({
      status,
      return_to_play_date: status === "return_to_play" ? new Date().toISOString().slice(0, 10) : null,
      updated_at: new Date().toISOString()
    }).eq("id", id);
    if (error) return toast("Could not update the injury status: " + error.message, "error");
    toast("Return-to-play status updated.", "success");
    await renderSafetyOpsPanel();
  }

  function renderGatePassHtml() {
    const passes = opsState.gatePasses;
    const issued = passes.filter(item => item.status === "issued").length;
    const used = passes.filter(item => (item.use_count || 0) > 0 || item.status === "used").length;
    const revoked = passes.filter(item => item.status === "revoked").length;
    const reusable = passes.filter(item => item.reentry_allowed && item.status !== "revoked").length;
    return `
      <div class="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3"><div class="font-display text-2xl font-bold text-slate-900">${passes.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Total passes</div></div>
        <div class="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><div class="font-display text-2xl font-bold text-emerald-800">${issued}</div><div class="text-[10px] font-bold uppercase text-emerald-700">Issued / valid</div></div>
        <div class="rounded-xl border border-sky-200 bg-sky-50 p-3"><div class="font-display text-2xl font-bold text-sky-800">${used}</div><div class="text-[10px] font-bold uppercase text-sky-700">Checked in</div></div>
        <div class="rounded-xl border border-amber-200 bg-amber-50 p-3"><div class="font-display text-2xl font-bold text-amber-800">${reusable}</div><div class="text-[10px] font-bold uppercase text-amber-700">Reentry allowed</div></div>
        <div class="rounded-xl border border-rose-200 bg-rose-50 p-3"><div class="font-display text-2xl font-bold text-rose-800">${revoked}</div><div class="text-[10px] font-bold uppercase text-rose-700">Revoked</div></div>
      </div>
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Issue a gate pass</h3>
          <p class="text-[11px] text-slate-500 mb-3">Gate passes are QR check-in passes for big events such as tournaments, banquets, and showcases — not regular season games.</p>
          <form onsubmit="SupervisorOps.createGatePass(event)" class="grid sm:grid-cols-2 gap-2">
            <label class="sm:col-span-2 text-[10px] font-bold uppercase text-slate-600">Event
              <select name="eventId" id="gate-pass-event" onchange="SupervisorOps.selectGateEvent(this.value)" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">
                ${opsState.gateEvents.length ? opsState.gateEvents.map(event => {
                  const eventDate = event.eventDate || event.event_date;
                  return `<option value="${esc(event.id)}" ${opsState.gateEventId === event.id ? "selected" : ""}>${esc(event.title)}${eventDate ? ` · ${esc(formatDate(eventDate))}` : ""}</option>`;
                }).join("") : `<option value="">No big events available</option>`}
              </select>
            </label>
            <input name="holderName" required maxlength="160" placeholder="Pass holder name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="holderEmail" type="email" maxlength="320" placeholder="Email (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="teamId" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${isAd() ? `<option value="">No sport scope</option>` : ""}${teams().map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}</select>
            <input name="notes" maxlength="1000" placeholder="Notes" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <label class="sm:col-span-2 flex items-start gap-2 text-xs text-slate-700"><input type="checkbox" name="reentryAllowed" class="mt-0.5 rounded" /><span>Allow reentry — the holder can scan the same pass again after leaving the venue.</span></label>
            <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Issue pass</button>
          </form>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-1">Check in a pass</h3>
          <p class="text-[11px] text-slate-500 mb-3">Scan or type the pass code. A non-reentry pass cannot be checked in twice; a reentry pass can be scanned again after the holder leaves.</p>
          <form onsubmit="SupervisorOps.checkInGatePass(event)" class="flex flex-wrap gap-2">
            <input id="gate-pass-code" name="passCode" required maxlength="80" placeholder="CSW-..." class="flex-1 min-w-[12rem] px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono" />
            <button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Check in</button>
            <button type="button" onclick="SupervisorOps.startGateCameraScan()" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Scan with camera</button>
          </form>
          <div id="gate-camera" class="hidden mt-3 rounded-xl border border-slate-300 bg-black p-2">
            <video id="gate-camera-video" playsinline muted class="w-full max-h-64 rounded-lg object-cover"></video>
            <div class="flex items-center justify-between gap-2 mt-2"><span class="text-[10px] text-slate-300">Point the camera at a QR pass.</span><button type="button" onclick="SupervisorOps.stopGateCameraScan()" class="px-2 py-1 rounded-lg bg-white text-slate-800 text-[10px] font-bold">Stop</button></div>
          </div>
          <div id="gate-pass-result" class="mt-3"></div>
        </div>
      </div>

      <div class="rounded-xl border border-slate-200 p-4 mt-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Bulk issue passes</h3>
            <p class="text-[11px] text-slate-500 mt-1">Paste rows from Google Forms or Google Sheets. In Forms, open Responses → Link to Sheets → File → Download → CSV, then upload or paste it here.</p>
          </div>
          <button type="button" onclick="SupervisorOps.downloadGatePassTemplate()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Download CSV template</button>
        </div>
        <form onsubmit="SupervisorOps.createGatePassesBulk(event)" class="grid lg:grid-cols-[1fr_18rem] gap-4 mt-3">
          <input type="hidden" name="eventId" value="${esc(opsState.gateEventId)}" />
          <div>
            <textarea id="gate-pass-bulk-text" name="rows" rows="7" oninput="SupervisorOps.previewGatePassBulk()" placeholder="Name,Email,Notes&#10;Jane Doe,jane@example.com,Volunteer&#10;John Smith,john@example.com,Guest" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"></textarea>
            <div class="flex flex-wrap items-center gap-2 mt-2">
              <input type="file" accept=".csv,text/csv" onchange="SupervisorOps.loadGatePassCsv(this)" class="text-[11px] text-slate-600" />
              <span id="gate-pass-bulk-preview" class="text-[11px] text-slate-500">Paste one person per row.</span>
            </div>
          </div>
          <div class="space-y-2">
            <label class="block text-[10px] font-bold uppercase text-slate-600">Sport scope
              <select name="teamId" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">${isAd() ? `<option value="">No sport scope</option>` : ""}${teams().map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}</select>
            </label>
            <label class="flex items-start gap-2 text-xs text-slate-700"><input type="checkbox" name="reentryAllowed" class="mt-0.5 rounded" /><span>Allow reentry for every imported pass.</span></label>
            <button type="submit" class="w-full px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Issue passes</button>
            <p class="text-[10px] text-slate-500">Up to 500 people per batch. Duplicate name/email rows are ignored.</p>
          </div>
        </form>
      </div>

      <div class="rounded-xl border border-slate-200 p-4 mt-4">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Passes for this event</h3>
          <div class="flex flex-wrap gap-2">
            <button type="button" onclick="SupervisorOps.revokeAllGatePasses()" class="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">Revoke all</button>
            <button type="button" onclick="SupervisorOps.clearGatePasses()" class="px-3 py-2 rounded-xl bg-rose-600 text-white text-[11px] font-bold">Clear all passes</button>
          </div>
        </div>
        <div class="overflow-x-auto border border-slate-200 rounded-xl">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Holder</th><th class="p-2">Code</th><th class="p-2">Status</th><th class="p-2">Reentry</th><th class="p-2">Entries</th><th class="p-2">Issued</th><th class="p-2">Actions</th></tr></thead>
            <tbody class="divide-y divide-slate-200">
              ${passes.length ? passes.map(item => `<tr>
                <td class="p-2"><div class="font-bold">${esc(item.holder_name)}</div><div class="text-[10px] text-slate-500">${esc(item.holder_email || "")}</div></td>
                <td class="p-2 font-mono text-[10px]">${esc(item.pass_code)}</td>
                <td class="p-2">${chip(item.status, item.status === "issued" ? "green" : item.status === "used" ? "slate" : "red")}</td>
                <td class="p-2">${item.reentry_allowed ? `<span class="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">Allowed</span>` : `<span class="text-[10px] text-slate-400">No</span>`}</td>
                <td class="p-2"><div class="font-bold">${Number(item.use_count || 0)}</div>${item.last_used_at ? `<div class="text-[10px] text-slate-500">${esc(formatDateTime(item.last_used_at))}</div>` : ""}</td>
                <td class="p-2 text-[11px]">${esc(formatDateTime(item.issued_at))}</td>
                <td class="p-2"><div class="flex flex-wrap gap-1.5">
                  <button type="button" onclick="SupervisorOps.showGatePassQr('${esc(item.id)}')" class="text-[10px] font-bold text-sky-700 hover:underline">QR</button>
                  ${item.status === "revoked"
                    ? `<button type="button" onclick="SupervisorOps.restoreGatePass('${esc(item.id)}')" class="text-[10px] font-bold text-emerald-700 hover:underline">Restore</button>`
                    : `<button type="button" onclick="SupervisorOps.toggleGatePassReentry('${esc(item.id)}')" class="text-[10px] font-bold text-amber-700 hover:underline">${item.reentry_allowed ? "Disable reentry" : "Allow reentry"}</button>
                       <button type="button" onclick="SupervisorOps.revokeGatePass('${esc(item.id)}')" class="text-[10px] font-bold text-rose-700 hover:underline">Revoke</button>`}
                  <button type="button" onclick="SupervisorOps.deleteGatePass('${esc(item.id)}')" class="text-[10px] font-bold text-slate-500 hover:underline">Delete</button>
                </div></td>
              </tr>`).join("") : `<tr><td colspan="7" class="p-6 text-center text-slate-500">No gate passes issued for this event.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function renderGatePassPanel() {
    const target = $("admin-panel-gatepass");
    if (!target) return;
    target.innerHTML = panel("Gate Passes", "Issue QR gate passes, import Google Forms responses, and manage entry or reentry at the gate.", `<p class="text-sm text-slate-500">Loading events...</p>`);
    if (!supabaseClient) return;
    const { data, error } = await supabaseClient.rpc("list_csw_big_events");
    if (error) {
      target.innerHTML = panel("Gate Passes", "Issue QR gate passes, import Google Forms responses, and manage entry or reentry at the gate.", `<p class="text-sm text-rose-700">Could not load events: ${esc(error.message)}</p>`);
      return;
    }
    opsState.gateEvents = Array.isArray(data) ? data : [];
    if (!opsState.gateEvents.length) {
      const emptyMessage = isAd()
        ? "No big events yet. Create one in Events first, then issue gate passes here."
        : "No big events are available to your account. Gate passes attach to a big event; ask an AD to create one or add your sport to the event.";
      target.innerHTML = panel("Gate Passes", "Issue QR gate passes, import Google Forms responses, and manage entry or reentry at the gate.", `
        <p class="text-sm text-slate-500">${esc(emptyMessage)}</p>
        <button type="button" onclick="switchAdminTab('bigevents')" class="mt-3 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Open Events</button>
      `);
      return;
    }
    if (!opsState.gateEventId || !opsState.gateEvents.some(event => event.id === opsState.gateEventId)) {
      opsState.gateEventId = opsState.gateEvents[0].id;
    }
    const passes = await supabaseClient.from("csw_gate_passes").select("*").eq("event_id", opsState.gateEventId).order("issued_at", { ascending: false }).limit(1000);
    opsState.gatePasses = passes.error ? [] : (passes.data || []).filter(item => teamAllowed(item.team_id));
    target.innerHTML = panel("Gate Passes", "Issue QR gate passes, import Google Forms responses, and manage entry or reentry at the gate.", renderGatePassHtml());
  }

  async function selectGateEvent(eventId) {
    opsState.gateEventId = eventId;
    const passes = await supabaseClient.from("csw_gate_passes").select("*").eq("event_id", eventId).order("issued_at", { ascending: false }).limit(1000);
    opsState.gatePasses = passes.error ? [] : (passes.data || []).filter(item => teamAllowed(item.team_id));
    await renderGatePassPanel();
  }

  async function createGatePass(event) {
    event.preventDefault();
    const form = event.target;
    const eventId = form.elements.eventId.value;
    if (!eventId) return toast("Choose a big event first.", "error");
    const teamId = form.elements.teamId.value || null;
    if (!isAd() && !teamId) return toast("Choose a sport scope for this gate pass.", "error");
    const payload = {
      event_id: eventId,
      team_id: teamId,
      holder_name: form.elements.holderName.value.trim(),
      holder_email: form.elements.holderEmail.value.trim().toLowerCase(),
      pass_code: makePassCode(),
      issued_by: currentSession.id,
      notes: form.elements.notes.value.trim(),
      reentry_allowed: !!form.elements.reentryAllowed?.checked
    };
    const { error } = await supabaseClient.from("csw_gate_passes").insert(payload);
    if (error) {
      const message = /row-level security/i.test(error.message)
        ? "You do not have permission to issue a pass for this event and sport. Ask an AD to add your sport to the event."
        : error.message;
      return toast("Could not issue the gate pass: " + message, "error");
    }
    form.elements.holderName.value = "";
    form.elements.holderEmail.value = "";
    toast("Gate pass issued.", "success");
    await selectGateEvent(eventId);
  }

  function parseGatePassRows(text) {
    const source = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    for (let index = 0; index < source.length; index += 1) {
      const character = source[index];
      if (quoted) {
        if (character === '"') {
          if (source[index + 1] === '"') {
            field += '"';
            index += 1;
          } else {
            quoted = false;
          }
        } else {
          field += character;
        }
      } else if (character === '"') {
        quoted = true;
      } else if (character === ",") {
        row.push(field);
        field = "";
      } else if (character === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += character;
      }
    }
    if (field.length || row.length) {
      row.push(field);
      rows.push(row);
    }
    const cleaned = rows
      .map(cells => cells.map(cell => String(cell || "").trim()))
      .filter(cells => cells.some(Boolean));
    if (!cleaned.length) return [];
    const header = cleaned[0].map(cell => cell.toLowerCase().replace(/\s+/g, " "));
    const hasHeader = header.some(cell => /^(timestamp|name|full name|holder|holder name|email|e-mail|email address|notes|comments|organization)$/.test(cell));
    let nameIndex = 0;
    let emailIndex = 1;
    let notesIndex = 2;
    let data = cleaned;
    if (hasHeader) {
      const find = patterns => header.findIndex(cell => patterns.some(pattern => pattern.test(cell)));
      nameIndex = find([/^full name$/, /^name$/, /holder/, /student name/]);
      emailIndex = find([/e-?mail/]);
      notesIndex = find([/note/, /comment/, /organization/, /company/, /role/]);
      if (nameIndex < 0) nameIndex = header.findIndex((cell, index) => index !== 0 && !/timestamp|date|time|e-?mail/.test(cell));
      data = cleaned.slice(1);
    }
    const seen = new Set();
    return data.map(cells => {
      const name = String(cells[nameIndex] || "").trim();
      const email = String(cells[emailIndex] || "").trim().toLowerCase();
      const notes = notesIndex >= 0 ? String(cells[notesIndex] || "").trim() : "";
      if (!name && !email) return null;
      const holder = name || email.split("@")[0];
      const key = `${holder.toLowerCase()}|${email}`;
      if (seen.has(key)) return null;
      seen.add(key);
      return {
        name: holder.slice(0, 160),
        email: email.slice(0, 320),
        notes: notes.slice(0, 1000)
      };
    }).filter(Boolean);
  }

  function previewGatePassBulk() {
    const target = $("gate-pass-bulk-preview");
    if (!target) return;
    const rows = parseGatePassRows($("gate-pass-bulk-text")?.value || "");
    if (!rows.length) {
      target.textContent = "No valid rows detected. Use one person per row.";
      return;
    }
    target.textContent = `${rows.length} pass(es) ready${rows.length > 500 ? " — reduce the list to 500 or fewer" : ""}.`;
  }

  async function loadGatePassCsv(input) {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return toast("Choose a CSV file smaller than 2 MB.", "error");
    try {
      const text = await file.text();
      const area = $("gate-pass-bulk-text");
      if (area) area.value = text;
      previewGatePassBulk();
      toast(`Loaded ${file.name}.`, "success");
    } catch (error) {
      toast("Could not read the CSV file: " + (error.message || "Unknown error"), "error");
    }
  }

  function downloadGatePassTemplate() {
    const csv = "Name,Email,Notes\nJane Doe,jane@example.com,Volunteer\nJohn Smith,john@example.com,Guest\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "gate-pass-import-template.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    global.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function createGatePassesBulk(event) {
    event.preventDefault();
    const form = event.target;
    const eventId = form.elements.eventId.value;
    if (!eventId) return toast("Choose a big event first.", "error");
    const teamId = form.elements.teamId.value || null;
    if (!isAd() && !teamId) return toast("Choose a sport scope for these gate passes.", "error");
    const rows = parseGatePassRows($("gate-pass-bulk-text")?.value || "");
    if (!rows.length) return toast("Paste at least one name or email address.", "error");
    if (rows.length > 500) return toast("Import 500 people or fewer at a time.", "error");
    const reentryAllowed = !!form.elements.reentryAllowed?.checked;
    const payloads = rows.map(row => ({
      event_id: eventId,
      team_id: teamId,
      holder_name: row.name,
      holder_email: row.email,
      pass_code: makePassCode(),
      issued_by: currentSession.id,
      notes: row.notes || "Imported from Google Forms/Sheets",
      reentry_allowed: reentryAllowed
    }));
    const { error } = await supabaseClient.from("csw_gate_passes").insert(payloads);
    if (error) {
      const message = /row-level security/i.test(error.message)
        ? "You do not have permission to issue passes for this event and sport. Ask an AD to add your sport to the event."
        : error.message;
      return toast("Could not issue the gate passes: " + message, "error");
    }
    const area = $("gate-pass-bulk-text");
    if (area) area.value = "";
    toast(`${rows.length} gate pass(es) issued.`, "success");
    await selectGateEvent(eventId);
  }

  function gatePassById(id) {
    const item = opsState.gatePasses.find(pass => pass.id === id);
    if (!item) return null;
    if (!teamAllowed(item.team_id)) {
      toast("That gate pass is outside your supervision.", "error");
      return null;
    }
    return item;
  }

  async function confirmGateAction(title, message, confirmLabel, tone = "warning") {
    if (typeof global.appConfirm === "function") {
      return global.appConfirm({ title, message, confirmLabel, tone });
    }
    toast("Could not open the confirmation dialog. Try again.", "error");
    return false;
  }

  async function saveGatePassPatch(id, patch, successMessage) {
    const { error } = await supabaseClient.from("csw_gate_passes").update(patch).eq("id", id);
    if (error) {
      const message = /row-level security/i.test(error.message)
        ? "You do not have permission to change this pass."
        : error.message;
      toast("Could not update the gate pass: " + message, "error");
      return false;
    }
    toast(successMessage, "success");
    await selectGateEvent(opsState.gateEventId);
    return true;
  }

  async function toggleGatePassReentry(id) {
    const item = gatePassById(id);
    if (!item) return;
    const allowed = !item.reentry_allowed;
    const patch = { reentry_allowed: allowed };
    if (allowed && item.status === "used") patch.status = "issued";
    if (!allowed && (item.use_count || 0) > 0) patch.status = "used";
    await saveGatePassPatch(id, patch, allowed ? "Reentry enabled for this pass." : "Reentry disabled for this pass.");
  }

  async function revokeGatePass(id) {
    const item = gatePassById(id);
    if (!item) return;
    if (!(await confirmGateAction("Revoke this pass?", `Revoke ${item.holder_name}'s gate pass?`, "Revoke"))) return;
    await saveGatePassPatch(id, { status: "revoked" }, "Gate pass revoked.");
  }

  async function restoreGatePass(id) {
    const item = gatePassById(id);
    if (!item) return;
    const status = (item.use_count || 0) > 0 && !item.reentry_allowed ? "used" : "issued";
    await saveGatePassPatch(id, { status }, "Gate pass restored.");
  }

  async function deleteGatePass(id) {
    const item = gatePassById(id);
    if (!item) return;
    if (!(await confirmGateAction("Delete this pass?", `Delete ${item.holder_name}'s gate pass permanently?`, "Delete", "danger"))) return;
    const { error } = await supabaseClient.from("csw_gate_passes").delete().eq("id", id);
    if (error) return toast("Could not delete the gate pass: " + error.message, "error");
    toast("Gate pass deleted.", "success");
    await selectGateEvent(opsState.gateEventId);
  }

  async function revokeAllGatePasses() {
    if (!opsState.gateEventId) return;
    if (!(await confirmGateAction("Revoke all passes?", "Revoke every pass for this event? Holders will not be able to enter.", "Revoke all"))) return;
    const { data, error } = await supabaseClient.from("csw_gate_passes")
      .update({ status: "revoked" })
      .eq("event_id", opsState.gateEventId)
      .neq("status", "revoked")
      .select("id");
    if (error) return toast("Could not revoke the passes: " + error.message, "error");
    toast(`${data?.length || 0} gate pass(es) revoked.`, "success");
    await selectGateEvent(opsState.gateEventId);
  }

  async function clearGatePasses() {
    if (!opsState.gateEventId) return;
    if (!(await confirmGateAction("Clear all passes?", "Delete every gate pass for this event? This cannot be undone.", "Clear all passes", "danger"))) return;
    const { data, error } = await supabaseClient.from("csw_gate_passes")
      .delete()
      .eq("event_id", opsState.gateEventId)
      .select("id");
    if (error) return toast("Could not clear the gate passes: " + error.message, "error");
    toast(`${data?.length || 0} gate pass(es) cleared.`, "success");
    await selectGateEvent(opsState.gateEventId);
  }

  let gateCameraStream = null;
  let gateCameraTimer = null;

  async function startGateCameraScan() {
    const host = $("gate-camera");
    const video = $("gate-camera-video");
    if (!host || !video) return;
    if (!("BarcodeDetector" in global)) {
      return toast("This browser does not support QR scanning. Type the pass code instead.", "error");
    }
    try {
      gateCameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      video.srcObject = gateCameraStream;
      await video.play();
      host.classList.remove("hidden");
      const detector = new global.BarcodeDetector({ formats: ["qr_code"] });
      gateCameraTimer = global.setInterval(async () => {
        try {
          const codes = await detector.detect(video);
          const value = codes?.[0]?.rawValue;
          if (!value) return;
          stopGateCameraScan();
          const input = $("gate-pass-code");
          if (input) input.value = value;
          const form = input?.closest("form");
          if (form) form.requestSubmit();
        } catch {
          // Keep scanning until a code is found or the user stops.
        }
      }, 700);
    } catch (error) {
      stopGateCameraScan();
      toast("Camera could not start: " + (error.message || error), "error");
    }
  }

  function stopGateCameraScan() {
    if (gateCameraTimer) global.clearInterval(gateCameraTimer);
    gateCameraTimer = null;
    if (gateCameraStream) gateCameraStream.getTracks().forEach(track => track.stop());
    gateCameraStream = null;
    $("gate-camera")?.classList.add("hidden");
  }

  async function checkInGatePass(event) {
    event.preventDefault();
    const form = event.target;
    const rawCode = form.elements.passCode.value.trim();
    if (!rawCode) return;
    let code = rawCode;
    try {
      const parsed = JSON.parse(rawCode);
      code = String(parsed.code || parsed.passCode || rawCode).trim();
    } catch {}
    const { data, error } = await supabaseClient.rpc("check_in_csw_gate_pass", { p_pass_code: code });
    const result = $("gate-pass-result");
    if (error) {
      if (result) result.innerHTML = `<div class="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">${esc(error.message)}</div>`;
      toast("Could not check in the pass: " + error.message, "error");
      return;
    }
    if (data?.ok) {
      const entries = Number(data.useCount || 1);
      const label = data.entryType === "reentry" ? "Reentry recorded" : "Checked in";
      const detail = data.reentryAllowed ? ` · ${entries} entr${entries === 1 ? "y" : "ies"} recorded; reentry allowed` : "";
      if (result) result.innerHTML = `<div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800 font-bold">${label}: ${esc(data.holderName)}${detail}</div>`;
      toast(`${label}: ${data.holderName}`, "success");
    } else {
      const message = data?.reason === "already_used"
        ? "This pass was already used and does not allow reentry."
        : data?.reason === "revoked"
          ? "This pass was revoked."
          : "This pass cannot be used.";
      if (result) result.innerHTML = `<div class="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">${esc(message)}</div>`;
      toast(message, "error");
    }
    form.reset();
    await selectGateEvent(opsState.gateEventId);
  }

  async function showGatePassQr(passId) {
    const item = opsState.gatePasses.find(pass => pass.id === passId);
    if (!item) return;
    const modal = document.createElement("div");
    modal.className = "fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/70 p-4";
    modal.innerHTML = `<div class="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl">
      <div class="flex items-start justify-between gap-2">
        <div><h3 class="font-display text-xl font-bold text-christwood-blue">${esc(item.holder_name)}</h3><p class="text-xs text-slate-500">${esc(item.pass_code)}</p><p class="text-[11px] text-slate-500 mt-1">${item.reentry_allowed ? "Reentry allowed" : "Single entry"} · ${Number(item.use_count || 0)} entr${Number(item.use_count || 0) === 1 ? "y" : "ies"} recorded</p></div>
        <button type="button" class="text-slate-500 text-xl" data-close-qr>&times;</button>
      </div>
      <div id="gate-pass-qr-image" class="mt-4 flex items-center justify-center min-h-[12rem] text-xs text-slate-500">Generating QR...</div>
    </div>`;
    document.body.appendChild(modal);
    modal.querySelector("[data-close-qr]").onclick = () => modal.remove();
    modal.addEventListener("click", event => { if (event.target === modal) modal.remove(); });
    const target = modal.querySelector("#gate-pass-qr-image");
    if (target) {
      const rendered = global.CswQr?.render(target, JSON.stringify({ code: item.pass_code, event: item.event_id }), { width: 240 });
      if (!rendered) {
        target.innerHTML = `<div class="text-center"><p class="text-xs text-slate-500">QR rendering is unavailable on this device.</p><p class="mt-2 font-mono text-sm font-bold text-slate-900 break-all">${esc(item.pass_code)}</p></div>`;
      }
    }
  }

  global.SupervisorOps = {
    refreshSession,
    renderAdminSupervisorPanel: renderAdminSupervisorPanelSafe,
    renderSupervisorWorkspacePanel,
    renderCompliancePanel,
    savePhysicalStatus,
    openEmergencyContactModal,
    saveEmergencyContact,
    renderSafetyOpsPanel,
    renderGatePassPanel,
    setComplianceFilter,
    exportCompliance,
    updateWeatherGuidance,
    loadLiveWeather,
    cacheGameDayPacket,
    refreshPacketGames,
    printGameDayPacket,
    startGateCameraScan,
    stopGateCameraScan,
    saveVenuePacket,
    saveWeatherDecision,
    updateInjuryStatus,
    createSupervisorAccount,
    uploadVerification,
    openVerificationFile,
    reviewVerification,
    createEventAssignment,
    createSupervisorForm,
    deleteSupervisorForm,
    submitSupervisorIntakeForm,
    revokeAssignment,
    selectGateEvent,
    createGatePass,
    createGatePassesBulk,
    parseGatePassRows,
    previewGatePassBulk,
    loadGatePassCsv,
    downloadGatePassTemplate,
    toggleGatePassReentry,
    revokeGatePass,
    restoreGatePass,
    deleteGatePass,
    revokeAllGatePasses,
    clearGatePasses,
    checkInGatePass,
    showGatePassQr
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
