// Safety, eligibility, match prep, game-day status, photo consent,
// volunteer QR check-in, and engagement reporting.
(function () {
  "use strict";

  const HG = window.HealthGameday = window.HealthGameday || {};
  const AF = window.AdvancedFeatures;
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const role = () => currentSession?.role || "";
  const isAd = () => role() === "AD";
  const isNurse = () => role() === "NURSE";
  const isCoach = () => role() === "COACH";
  const isStaff = () => ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(role());
  const canManage = teamId => isAd() || (isCoach() && typeof canStaffManageTeam === "function" && canStaffManageTeam(currentSession, teamId));
  const teams = () => (typeof state !== "undefined" ? state.teams || [] : []);
  const teamName = teamId => teams().find(team => team.id === teamId)?.name || teamId || "Program";
  const staffTeams = () => teams().filter(team => canManage(team.id));
  const rosterFor = teamId => teams().find(team => team.id === teamId)?.roster || [];
  const today = () => new Date().toISOString().slice(0, 10);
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
  const parseEmailList = value => [...new Set(String(value || "").split(/[,;\n]/).map(item => item.trim().toLowerCase()).filter(item => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item)))].slice(0, 40);
  const rosterNameByEmail = email => {
    const lower = String(email || "").toLowerCase();
    for (const team of teams()) {
      const player = (team.roster || []).find(row => String(row.email || "").toLowerCase() === lower);
      if (player) return player.name || email;
    }
    return email;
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

  function teamOptions(includeAll = false, selectedId = "") {
    return `${includeAll ? `<option value="">All sports</option>` : ""}${teams().map(team => `<option value="${esc(team.id)}" ${team.id === selectedId ? "selected" : ""}>${esc(team.name)}</option>`).join("")}`;
  }

  function staffTeamOptions(selectedId = "") {
    return staffTeams().map(team => `<option value="${esc(team.id)}" ${team.id === selectedId ? "selected" : ""}>${esc(team.name)}</option>`).join("");
  }

  function statusBadge(status) {
    const tone = status === "closed" || status === "expired" || status === "severe"
      ? "bg-rose-100 text-rose-800"
      : status === "delayed" || status === "pending" || status === "monitoring"
        ? "bg-amber-100 text-amber-800"
        : "bg-emerald-100 text-emerald-800";
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${tone}">${esc(status || "open")}</span>`;
  }

  function emptyRow(message, columns) {
    return `<tr><td colspan="${columns}" class="py-4 px-3 text-xs text-slate-500 text-center">${esc(message)}</td></tr>`;
  }

  async function countRows(table, apply) {
    if (!supabaseClient) return 0;
    let query = supabaseClient.from(table).select("*", { count: "exact", head: true });
    if (apply) query = apply(query);
    const { count, error } = await query;
    return error ? 0 : Number(count || 0);
  }

  async function loadEligibility() {
    if (!supabaseClient) return [];
    const { data, error } = await supabaseClient.from("csw_athlete_eligibility").select("*").order("student_name", { ascending: true });
    if (error) return [];
    return (data || []).filter(row => isAd() || isNurse() || (Array.isArray(row.team_ids) && row.team_ids.some(canManage)));
  }

  async function loadInjuries() {
    if (!supabaseClient) return [];
    const { data, error } = await supabaseClient.rpc("get_csw_injury_availability");
    if (!error) {
      return (Array.isArray(data) ? data : [])
        .filter(row => isAd() || isNurse() || canManage(row.teamId || row.team_id))
        .map(row => ({
          ...row,
          team_id: row.teamId || row.team_id,
          student_name: row.studentName || row.student_name,
          student_email: row.studentEmail || row.student_email,
          incident_date: row.incidentDate || row.incident_date,
          incident_type: row.incidentType || row.incident_type,
          body_area: row.bodyArea || row.body_area,
          parent_notified: row.parentNotified ?? row.parent_notified,
          return_to_play_date: row.returnToPlayDate || row.return_to_play_date,
          reported_by_name: row.reportedByName || row.reported_by_name
        }));
    }
    console.warn("Could not load injury availability:", error.message);
    return [];
  }

  async function loadLineups() {
    if (!supabaseClient) return [];
    const { data, error } = await supabaseClient.from("csw_team_lineups").select("*").order("updated_at", { ascending: false }).limit(100);
    if (error) return [];
    return (data || []).filter(row => isAd() || canManage(row.team_id));
  }

  async function loadScouting() {
    if (!supabaseClient) return [];
    const { data, error } = await supabaseClient.from("csw_opponent_scouting").select("*").order("updated_at", { ascending: false }).limit(100);
    if (error) return [];
    return (data || []).filter(row => isAd() || canManage(row.team_id));
  }

  async function loadVenueStatuses() {
    if (!supabaseClient) return [];
    const { data, error } = await supabaseClient.from("csw_venue_status").select("*").order("updated_at", { ascending: false }).limit(100);
    return error ? [] : data || [];
  }

  async function loadMatchDay() {
    if (!supabaseClient) return [];
    const { data, error } = await supabaseClient.from("csw_match_day").select("*").order("updated_at", { ascending: false }).limit(100);
    if (error) return [];
    return (data || []).filter(row => isAd() || canManage(row.team_id));
  }

  let lineupCache = [];
  let scoutingCache = [];
  let venueCache = [];
  let matchDayCache = [];
  let nurseView = "list";
  let nurseSelectedId = "";
  let nurseCalendarMonth = new Date().toISOString().slice(0, 7);
  let nurseRows = [];
  let publicLoadedAt = 0;
  let editingLineupId = "";
  let editingScoutingId = "";
  let editingVenueId = "";
  let eligibilityAutoSyncPromise = null;
  let eligibilityAutoSyncAt = 0;

  // ---------- Safety & eligibility ----------
  async function renderSafetyPanel() {
    const target = $("admin-panel-safety");
    if (!target || !supabaseClient) return;
    if (isAd()) await HG.autoSyncEligibility();
    const [eligibility, injuries] = await Promise.all([loadEligibility(), loadInjuries()]);
    const physicalCurrent = eligibility.filter(row => row.physical_status === "current").length;
    const consentHold = eligibility.filter(row => row.media_consent === false).length;
    target.innerHTML = panel("Safety & Eligibility", "Log injuries and incidents, track physical clearance, and manage media consent.", `
      <div class="grid sm:grid-cols-3 gap-3 mb-4">
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-[10px] font-bold uppercase text-emerald-700">Physicals current</div><div class="font-display text-2xl font-bold text-emerald-800">${physicalCurrent}</div></div>
        <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-[10px] font-bold uppercase text-amber-700">Physicals pending / expired</div><div class="font-display text-2xl font-bold text-amber-800">${eligibility.length - physicalCurrent}</div></div>
        <div class="rounded-xl bg-rose-50 border border-rose-200 p-3"><div class="text-[10px] font-bold uppercase text-rose-700">Photo consent holds</div><div class="font-display text-2xl font-bold text-rose-800">${consentHold}</div></div>
      </div>
      <div class="grid xl:grid-cols-2 gap-5">
        <div class="space-y-4">
          <div class="rounded-xl border border-slate-200 p-4">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Log injury or incident</h3>
            <form onsubmit="HealthGameday.saveInjury(event)" class="grid sm:grid-cols-2 gap-2 mt-3">
              <select name="team_id" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${staffTeamOptions()}</select>
              <input name="student_name" required maxlength="200" placeholder="Athlete name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <input name="student_email" type="email" maxlength="320" placeholder="Athlete email (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <input name="incident_date" type="date" required value="${today()}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <select name="incident_type" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option>Injury</option><option>Illness</option><option>Concussion check</option><option>Other</option></select>
              <input name="body_area" maxlength="120" placeholder="Body area" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <select name="severity" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="minor">Minor</option><option value="moderate">Moderate</option><option value="severe">Severe</option></select>
              <select name="status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="open">Open</option><option value="monitoring">Monitoring</option><option value="return_to_play">Return to play</option><option value="closed">Closed</option></select>
              <input name="mechanism" maxlength="500" placeholder="Mechanism (e.g. collision, fall)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <select name="availability" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="available">Available</option><option value="limited">Limited</option><option value="out">Out</option><option value="return_to_play_pending">Return-to-play pending</option></select>
              ${isAd() || isNurse() ? `<textarea name="treatment" rows="2" maxlength="2000" placeholder="Treatment given (medical staff only)" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
              <textarea name="notes" rows="2" maxlength="2000" placeholder="Medical notes (medical staff only)" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>` : `<p class="sm:col-span-2 text-[10px] text-slate-500">Diagnosis, treatment, and medical notes are entered by the nurse. Coaches see playing availability only.</p>`}
              <label class="sm:col-span-2 flex items-center gap-2 text-xs font-bold text-slate-600"><input type="checkbox" name="parent_notified" class="rounded" /> Parent or guardian notified</label>
              <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold">Save incident</button>
            </form>
          </div>
          <div class="rounded-xl border border-slate-200 p-4">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Recent injuries & incidents</h3>
            <div class="overflow-x-auto mt-3">
              <table class="w-full text-left text-[11px]"><thead class="text-[9px] uppercase text-slate-500"><tr><th class="py-1">Athlete</th><th>Date</th><th>Availability</th><th>Status</th><th>Notify</th><th></th></tr></thead><tbody class="divide-y divide-slate-200">
                ${injuries.length ? injuries.map(row => {
                  const availability = row.availability || row.availability_status || "available";
                  const medical = row.medical || null;
                  return `<tr>
                  <td class="py-2 pr-2"><div class="font-bold text-slate-800">${esc(row.student_name || row.studentName || rosterNameByEmail(row.student_email || row.studentEmail))}</div><div class="text-slate-500">${esc(teamName(row.team_id || row.teamId))} · ${esc(row.severity || "")} ${esc(row.body_area || row.bodyArea || "")}</div>${row.mechanism ? `<div class="text-[10px] text-slate-500">${esc(row.mechanism)}</div>` : ""}${medical ? `<div class="mt-1 text-[10px] text-rose-700">${esc(medical.diagnosis || "")}${medical.treatment ? ` · ${esc(medical.treatment)}` : ""}</div>` : ""}</td>
                  <td class="py-2 pr-2 whitespace-nowrap">${esc(formatDate(row.incident_date || row.incidentDate))}</td>
                  <td class="py-2 pr-2"><span class="px-2 py-0.5 rounded-full text-[9px] font-bold ${availability === "available" ? "bg-emerald-100 text-emerald-800" : availability === "limited" ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800"}">${esc(String(availability).replace(/_/g, " "))}</span></td>
                  <td class="py-2 pr-2"><select onchange="HealthGameday.updateInjuryStatus('${esc(row.id)}', this.value)" class="px-2 py-1 rounded-lg border border-slate-300 text-[10px]">${["open", "monitoring", "return_to_play", "closed"].map(value => `<option value="${value}" ${row.status === value ? "selected" : ""}>${value.replace(/_/g, " ")}</option>`).join("")}</select></td>
                  <td class="py-2 pr-2"><input type="checkbox" ${row.parent_notified || row.parentNotified ? "checked" : ""} onchange="HealthGameday.toggleInjuryParent('${esc(row.id)}', this.checked)" class="rounded" /></td>
                  <td class="py-2"><button type="button" onclick="HealthGameday.deleteInjury('${esc(row.id)}')" class="text-rose-600 font-bold">Delete</button></td>
                </tr>`;
                }).join("") : emptyRow("No injury reports yet.", 6)}
              </tbody></table>
            </div>
          </div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Eligibility & media consent</h3>
            ${isAd() ? `<button type="button" onclick="HealthGameday.syncEligibility()" class="px-3 py-1.5 rounded-lg bg-sky-100 text-christwood-blue text-[10px] font-bold">Refresh student list</button>` : ""}
          </div>
          <p class="text-[11px] text-slate-500 mt-1">Physical status is updated in the Physicals view. Students are added to that list automatically; Refresh copies any missing students or roster athletes. It does not upload medical records. Media consent controls whether tagged photos can appear publicly.</p>
          <div class="overflow-x-auto mt-3 max-h-[560px] overflow-y-auto">
            <table class="w-full text-left text-[11px]"><thead class="sticky top-0 bg-white text-[9px] uppercase text-slate-500"><tr><th class="py-1">Athlete</th><th>Physical</th><th>Expires</th><th>Consent</th></tr></thead><tbody class="divide-y divide-slate-200">
              ${eligibility.length ? eligibility.map(row => `<tr>
                <td class="py-2 pr-2"><div class="font-bold text-slate-800">${esc(row.student_name || row.student_email)}</div><div class="text-slate-500">${esc((row.team_ids || []).map(teamName).join(", ") || row.student_email)}</div></td>
                <td class="py-2 pr-2">${statusBadge(row.physical_status)}</td>
                <td class="py-2 pr-2 whitespace-nowrap">${esc(formatDate(row.physical_expires_on) || "—")}</td>
                <td class="py-2"><label class="flex items-center gap-1 text-[10px] font-bold ${row.media_consent === false ? "text-rose-700" : "text-emerald-700"}"><input type="checkbox" ${row.media_consent !== false ? "checked" : ""} ${isAd() ? "" : "disabled"} onchange="HealthGameday.setMediaConsent('${esc(row.id)}', this.checked)" class="rounded" />${row.media_consent === false ? "No" : "Yes"}</label></td>
              </tr>`).join("") : emptyRow("No eligibility records yet. Students are added automatically; an AD can use Refresh student list if someone is missing.", 4)}
            </tbody></table>
          </div>
        </div>
      </div>
    `);
  }
  HG.renderSafetyPanel = renderSafetyPanel;

  HG.saveInjury = async function (event) {
    event.preventDefault();
    const form = event.target;
    if (!supabaseClient) return toast("The portal is not connected right now.", "error");
    const teamId = form.elements.team_id.value;
    if (!canManage(teamId)) return toast("You can only log incidents for your assigned sports.", "error");
    const payload = {
      team_id: teamId,
      student_name: form.elements.student_name.value.trim().slice(0, 200),
      student_email: form.elements.student_email.value.trim().toLowerCase().slice(0, 320),
      incident_date: form.elements.incident_date.value || today(),
      incident_type: form.elements.incident_type.value,
      body_area: form.elements.body_area.value.trim().slice(0, 120),
      severity: form.elements.severity.value,
      status: form.elements.status?.value || "open",
      availability: form.elements.availability?.value || "available",
      mechanism: form.elements.mechanism?.value.trim().slice(0, 500) || "",
      parent_notified: form.elements.parent_notified.checked,
      reported_by: currentSession?.id || null,
      reported_by_name: currentSession?.name || ""
    };
    if (!payload.student_name) return toast("Enter the athlete name.", "error");
    const { data, error } = await supabaseClient.from("csw_injury_reports").insert(payload).select("id").single();
    if (error) return toast("Could not save the incident: " + error.message, "error");
    if ((isAd() || isNurse()) && data?.id) {
      await supabaseClient.from("csw_injury_medical").upsert({
        injury_id: data.id,
        mechanism: payload.mechanism,
        treatment: form.elements.treatment?.value.trim().slice(0, 2000) || "",
        medical_notes: form.elements.notes?.value.trim().slice(0, 4000) || "",
        nurse_clearance_status: payload.availability === "available" ? "cleared" : "pending",
        nurse_cleared_by: currentSession?.id || null,
        nurse_cleared_at: payload.availability === "available" ? new Date().toISOString() : null
      }, { onConflict: "injury_id" });
    }
    toast("Injury or incident saved.", "success");
    renderSafetyPanel();
  };

  HG.updateInjuryStatus = async function (id, status) {
    const { error } = await supabaseClient.from("csw_injury_reports").update({ status }).eq("id", id);
    if (error) return toast("Could not update the incident: " + error.message, "error");
    toast("Incident status updated.", "success");
    renderSafetyPanel();
  };

  HG.toggleInjuryParent = async function (id, checked) {
    const { error } = await supabaseClient.from("csw_injury_reports").update({ parent_notified: Boolean(checked) }).eq("id", id);
    if (error) return toast("Could not update the notification flag: " + error.message, "error");
  };

  HG.deleteInjury = async function (id) {
    if (typeof appConfirm === "function" && !(await appConfirm({ title: "Delete incident?", message: "Remove this injury or incident record?", confirmLabel: "Delete" }))) return;
    const { error } = await supabaseClient.from("csw_injury_reports").delete().eq("id", id);
    if (error) return toast("Could not delete the incident: " + error.message, "error");
    renderSafetyPanel();
  };

  function eligibilityRowsFromState() {
    const byEmail = new Map();
    (state.studentDirectory || []).forEach(student => {
      const email = String(student.email || "").trim().toLowerCase();
      if (!email) return;
      byEmail.set(email, {
        student_email: email,
        student_name: student.name || email,
        grade: student.grade || "",
        team_ids: [...new Set((student.teamIds || []).filter(Boolean))]
      });
    });
    teams().forEach(team => {
      (team.roster || []).forEach(player => {
        const email = String(player.email || "").trim().toLowerCase();
        if (!email) return;
        const row = byEmail.get(email) || { student_email: email, student_name: player.name || email, grade: player.grade || "", team_ids: [] };
        if (player.name && (!row.student_name || row.student_name === email)) row.student_name = player.name;
        if (!row.grade && player.grade) row.grade = player.grade;
        if (!row.team_ids.includes(team.id)) row.team_ids.push(team.id);
        byEmail.set(email, row);
      });
    });
    return [...byEmail.values()];
  }

  async function writeEligibilityRows(rows) {
    const { error } = await supabaseClient.from("csw_athlete_eligibility").upsert(rows, { onConflict: "student_email" });
    return error;
  }

  HG.autoSyncEligibility = async function ({ force = false } = {}) {
    if (!isAd() || !supabaseClient) return 0;
    if (eligibilityAutoSyncPromise) return eligibilityAutoSyncPromise;
    if (!force && Date.now() - eligibilityAutoSyncAt < 15000) return 0;
    eligibilityAutoSyncPromise = (async () => {
      const rows = eligibilityRowsFromState();
      if (!rows.length) return 0;
      const error = await writeEligibilityRows(rows);
      if (error) {
        console.warn("Could not auto-sync student eligibility:", error.message);
        return 0;
      }
      eligibilityAutoSyncAt = Date.now();
      return rows.length;
    })().finally(() => {
      eligibilityAutoSyncPromise = null;
    });
    return eligibilityAutoSyncPromise;
  };

  HG.syncEligibility = async function () {
    if (!isAd()) return toast("Only an Athletic Director can sync eligibility records.", "error");
    const rows = eligibilityRowsFromState();
    if (!rows.length) return toast("No students or roster athletes with email addresses were found.", "error");
    const error = await writeEligibilityRows(rows);
    if (error) return toast("Could not sync eligibility records: " + error.message, "error");
    eligibilityAutoSyncAt = Date.now();
    toast(`${rows.length} student athlete record${rows.length === 1 ? "" : "s"} refreshed. Existing physical dates and notes were kept.`, "success");
    renderSafetyPanel();
    if (!$("admin-panel-nurse")?.classList.contains("hidden")) renderNursePanel();
  };

  HG.setMediaConsent = async function (id, checked) {
    if (!isAd()) return toast("Only an Athletic Director can change media consent.", "error");
    const { error } = await supabaseClient.from("csw_athlete_eligibility").update({
      media_consent: Boolean(checked),
      consent_recorded_at: new Date().toISOString()
    }).eq("id", id);
    if (error) return toast("Could not update media consent: " + error.message, "error");
    toast(checked ? "Media consent recorded." : "Media consent withdrawn. Tagged photos will be hidden.", "success");
    renderSafetyPanel();
  };

  // ---------- Nurse physicals ----------
  function nurseStatusChip(status = "") {
    const meta = {
      current: ["Cleared", "border-emerald-200 bg-emerald-100 text-emerald-800"],
      pending: ["Pending", "border-amber-200 bg-amber-100 text-amber-800"],
      expired: ["Not cleared", "border-rose-200 bg-rose-100 text-rose-800"],
      waived: ["Waived", "border-sky-200 bg-sky-100 text-sky-800"]
    }[status] || ["Pending", "border-amber-200 bg-amber-100 text-amber-800"];
    return `<span class="inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${meta[1]}">${meta[0]}</span>`;
  }

  function nurseCalendarHtml(selectedDate = "") {
    const [year, month] = nurseCalendarMonth.split("-").map(Number);
    const first = new Date(year, month - 1, 1);
    const monthLabel = first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const daysInMonth = new Date(year, month, 0).getDate();
    const todayValue = today();
    const cells = [];
    for (let index = 0; index < first.getDay(); index += 1) cells.push('<span class="h-8"></span>');
    for (let day = 1; day <= daysInMonth; day += 1) {
      const value = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const selected = value === selectedDate;
      const isToday = value === todayValue;
      const tone = selected
        ? "border-christwood-blue bg-christwood-blue text-white"
        : isToday
          ? "border-christwood-blue bg-sky-50 text-christwood-blue"
          : "border-transparent text-slate-700 hover:bg-slate-100";
      cells.push(`<button type="button" data-nurse-calendar-day="${value}" onclick="HealthGameday.pickNurseDate('${value}')" class="h-9 rounded-lg border text-xs font-semibold ${tone}">${day}</button>`);
    }
    return `<div id="nurse-calendar" class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div class="mb-3 flex items-center justify-between">
        <button type="button" onclick="HealthGameday.shiftNurseCalendar(-1)" class="rounded-lg px-2.5 py-1.5 text-base font-bold text-slate-600 hover:bg-slate-100">‹</button>
        <div class="text-sm font-bold uppercase text-slate-700">${esc(monthLabel)}</div>
        <button type="button" onclick="HealthGameday.shiftNurseCalendar(1)" class="rounded-lg px-2.5 py-1.5 text-base font-bold text-slate-600 hover:bg-slate-100">›</button>
      </div>
      <div class="grid grid-cols-7 gap-1.5 text-center text-[10px] font-bold uppercase text-slate-400">${["S", "M", "T", "W", "T", "F", "S"].map(day => `<span>${day}</span>`).join("")}</div>
      <div class="mt-2 grid grid-cols-7 gap-1.5">${cells.join("")}</div>
      <p class="mt-3 text-[11px] leading-5 text-slate-500">Click a date to set the physical date. Expiry moves to one year later.</p>
    </div>`;
  }

  function renderNurseListView(rows) {
    return `<div class="overflow-x-auto">
      <table class="w-full text-left text-xs"><thead class="text-[9px] uppercase text-slate-500"><tr><th class="py-2 pr-2">Athlete</th><th>Status</th><th>Physical date</th><th>Expires</th><th>Notes</th><th></th></tr></thead><tbody class="divide-y divide-slate-200">
        ${rows.length ? rows.map(row => {
          const formId = `physical-form-${row.id}`;
          return `<tr>
          <td class="py-2 pr-2"><div class="font-bold text-slate-800">${esc(row.student_name || row.student_email)}</div><div class="text-[10px] text-slate-500">${esc((row.team_ids || []).map(teamName).join(", ") || row.student_email)}</div></td>
          <td class="py-2 pr-2"><select form="${esc(formId)}" name="physical_status" class="px-2 py-1 rounded-lg border border-slate-300 text-[10px]">${[["pending", "Pending"], ["current", "Cleared"], ["expired", "Not cleared"], ["waived", "Waived"]].map(([value, label]) => `<option value="${value}" ${row.physical_status === value ? "selected" : ""}>${label}</option>`).join("")}</select></td>
          <td class="py-2 pr-2 whitespace-nowrap"><input form="${esc(formId)}" name="physical_date" type="date" value="${esc(row.physical_date || "")}" class="px-2 py-1 rounded-lg border border-slate-300 text-[10px]" /></td>
          <td class="py-2 pr-2 whitespace-nowrap"><input form="${esc(formId)}" name="physical_expires_on" type="date" value="${esc(row.physical_expires_on || "")}" class="px-2 py-1 rounded-lg border border-slate-300 text-[10px]" /></td>
          <td class="py-2 pr-2 max-w-xs"><input form="${esc(formId)}" name="notes" maxlength="2000" value="${esc(row.notes || "")}" placeholder="Notes" class="w-full px-2 py-1 rounded-lg border border-slate-300 text-[10px]" /></td>
          <td class="py-2"><form id="${esc(formId)}" onsubmit="HealthGameday.savePhysical(event, '${esc(row.id)}')"><button type="submit" class="px-2 py-1 rounded-lg bg-christwood-blue text-white text-[10px] font-bold">Save</button></form></td>
        </tr>`;
        }).join("") : emptyRow("No students in the Physicals list yet. The list updates automatically. If a student was just added, an Athletic Director can click Refresh student list.", 6)}
      </tbody></table>
    </div>`;
  }

  function renderNurseStudentEditor(row) {
    const status = row.physical_status || "pending";
    const physicalDate = row.physical_date || "";
    const choices = [
      ["current", "Cleared", "Can play"],
      ["pending", "Pending", "Waiting on paperwork"],
      ["expired", "Not cleared", "Cannot play"],
      ["waived", "Waived", "Approved exception"]
    ].map(([value, label, detail]) => `
      <label class="cursor-pointer">
        <input type="radio" name="physical_status" value="${value}" ${status === value ? "checked" : ""} class="peer sr-only" />
        <span class="flex h-full flex-col rounded-xl border-2 border-slate-200 bg-white p-4 transition peer-checked:border-christwood-blue peer-checked:bg-sky-50 peer-checked:ring-2 peer-checked:ring-sky-200">
          <span class="text-sm font-bold text-slate-900">${label}</span>
          <span class="mt-1 text-[11px] leading-5 text-slate-500">${detail}</span>
        </span>
      </label>`).join("");
    return `<div class="rounded-2xl border border-slate-200 bg-slate-50 p-5">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2"><h3 class="font-display text-2xl font-bold uppercase text-christwood-blue">${esc(row.student_name || row.student_email)}</h3>${nurseStatusChip(status)}</div>
          <p class="mt-1 text-xs text-slate-500">${esc(row.student_email)}${row.grade ? ` · Grade ${esc(row.grade)}` : ""} · ${esc((row.team_ids || []).map(teamName).join(", ") || "Unassigned")}</p>
        </div>
        <button type="button" onclick="HealthGameday.nextNurseAthlete('${esc(row.id)}')" class="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100">Next student →</button>
      </div>
      <form onsubmit="HealthGameday.saveNursePhysical(event, '${esc(row.id)}')" class="mt-5 grid gap-5 2xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="space-y-5">
          <div>
            <div class="text-xs font-bold uppercase text-slate-600">Physical status</div>
            <div class="mt-2 grid grid-cols-2 gap-3 2xl:grid-cols-4">${choices}</div>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="block text-[10px] font-bold uppercase text-slate-600">Physical date
              <input id="nurse-physical-date" name="physical_date" type="date" value="${esc(physicalDate)}" onchange="HealthGameday.syncNurseExpiry(this.value)" class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm" />
            </label>
            <label class="block text-[10px] font-bold uppercase text-slate-600">Expires on
              <input id="nurse-physical-expiry" name="physical_expires_on" type="date" value="${esc(row.physical_expires_on || "")}" class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm" />
            </label>
          </div>
          <div class="grid gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 sm:grid-cols-2">
            <div class="sm:col-span-2 text-[10px] font-bold uppercase text-sky-900">Emergency contact</div>
            <label class="block text-[10px] font-bold uppercase text-sky-900">Name
              <input name="emergency_contact_name" maxlength="160" value="${esc(row.emergency_contact_name || "")}" placeholder="Parent / guardian" class="mt-1.5 w-full rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-sm normal-case" />
            </label>
            <label class="block text-[10px] font-bold uppercase text-sky-900">Phone
              <input name="emergency_contact_phone" type="tel" maxlength="40" value="${esc(row.emergency_contact_phone || "")}" placeholder="Phone number" class="mt-1.5 w-full rounded-xl border border-sky-200 bg-white px-3 py-2.5 text-sm normal-case" />
            </label>
          </div>
          <label class="block text-[10px] font-bold uppercase text-slate-600">Notes
            <textarea name="notes" rows="4" maxlength="2000" placeholder="Physical notes" class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm normal-case">${esc(row.notes || "")}</textarea>
          </label>
          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <button type="button" onclick="HealthGameday.cancelNurseEdit('${esc(row.id)}')" class="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100">Cancel</button>
            <div class="flex flex-wrap gap-2">
              <button type="submit" name="action" value="save" class="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100">Save</button>
              <button type="submit" name="action" value="next" class="rounded-xl bg-christwood-blue px-4 py-2.5 text-xs font-bold text-white hover:bg-christwood-royal">Save &amp; next →</button>
            </div>
          </div>
        </div>
        <div class="max-w-sm">${nurseCalendarHtml(physicalDate)}</div>
      </form>
    </div>`;
  }

  function renderNurseUpdateView(rows) {
    const selected = rows.find(row => row.id === nurseSelectedId) || rows[0] || null;
    if (selected && !nurseSelectedId) nurseSelectedId = selected.id;
    const list = rows.map(row => {
      const query = `${row.student_name || ""} ${row.student_email || ""} ${(row.team_ids || []).map(teamName).join(" ")}`.toLowerCase();
      return `<button type="button" data-nurse-student-row data-nurse-search="${esc(query)}" onclick="HealthGameday.selectNurseAthlete('${esc(row.id)}')" class="w-full rounded-xl border p-3.5 text-left transition ${selected?.id === row.id ? "border-christwood-blue bg-sky-50 shadow-sm" : "border-slate-200 bg-white hover:bg-slate-50"}">
        <div class="flex items-center justify-between gap-2"><span class="text-sm font-bold text-slate-900">${esc(row.student_name || row.student_email)}</span>${nurseStatusChip(row.physical_status)}</div>
        <div class="mt-1 text-[11px] text-slate-500">${esc(row.grade ? `Grade ${row.grade}` : "")}${row.grade && row.team_ids?.length ? " · " : ""}${esc((row.team_ids || []).map(teamName).join(", "))}</div>
      </button>`;
    }).join("");
    return `<div class="grid gap-5 xl:grid-cols-[18rem_minmax(0,1fr)]">
      <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4">
        <label class="block text-[10px] font-bold uppercase text-slate-600">Find student
          <input oninput="HealthGameday.filterNurseStudents(this.value)" placeholder="Name, email, or sport" class="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs" />
        </label>
        <div class="mt-3 max-h-[34rem] space-y-2 overflow-y-auto">${list || `<p class="text-xs text-slate-500">No students in the Physicals list yet.</p>`}</div>
      </div>
      <div>${selected ? renderNurseStudentEditor(selected) : `<div class="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Select a student to update their physical.</div>`}</div>
    </div>`;
  }

  async function renderNursePanel() {
    const target = $("admin-panel-nurse");
    if (!target || !supabaseClient) return;
    if (isAd()) await HG.autoSyncEligibility();
    const [rows, injuries] = await Promise.all([loadEligibility(), loadInjuries()]);
    nurseRows = rows;
    if (nurseView === "update") {
      if (!rows.some(row => row.id === nurseSelectedId)) nurseSelectedId = rows[0]?.id || "";
      const selectedRow = rows.find(row => row.id === nurseSelectedId);
      if (selectedRow?.physical_date) nurseCalendarMonth = selectedRow.physical_date.slice(0, 7);
    }
    const current = rows.filter(row => row.physical_status === "current").length;
    const expired = rows.filter(row => row.physical_status === "expired").length;
    const pending = rows.filter(row => row.physical_status === "pending").length;
    target.innerHTML = panel("Physicals", "Update physical clearance status only. Actual physical documents and medical records stay outside the portal.", `
      <div class="rounded-xl border border-sky-200 bg-sky-50 p-3 mb-4 text-xs text-slate-700">
        <p><strong>How this list works:</strong> Student accounts are added automatically, along with roster athletes. It does not upload physical documents or medical records. Existing physical dates and notes are kept.</p>
        <p class="mt-1">If a student was just added and is not showing yet, an Athletic Director can refresh the list. Nurses and Athletic Directors with Physicals access can update physical status, dates, and notes. Other staff cannot open this section.</p>
        ${isAd() ? `<button type="button" onclick="HealthGameday.syncEligibility()" class="mt-2 px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-[10px] font-bold">Refresh student list</button>` : `<p class="mt-2 font-bold text-sky-900">New students appear automatically. Ask an Athletic Director if someone is missing.</p>`}
      </div>
      <div class="grid sm:grid-cols-4 gap-3 mb-4">
        <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-[10px] font-bold uppercase text-sky-700">Total athletes</div><div class="font-display text-2xl font-bold text-sky-800">${rows.length}</div></div>
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-[10px] font-bold uppercase text-emerald-700">Current</div><div class="font-display text-2xl font-bold text-emerald-800">${current}</div></div>
        <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-[10px] font-bold uppercase text-amber-700">Pending</div><div class="font-display text-2xl font-bold text-amber-800">${pending}</div></div>
        <div class="rounded-xl bg-rose-50 border border-rose-200 p-3"><div class="text-[10px] font-bold uppercase text-rose-700">Expired</div><div class="font-display text-2xl font-bold text-rose-800">${expired}</div></div>
      </div>
      <div class="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div class="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1">
          <button type="button" onclick="HealthGameday.setNurseView('list')" class="rounded-lg px-3 py-1.5 text-[11px] font-bold ${nurseView === "list" ? "bg-white text-christwood-blue shadow-sm" : "text-slate-600"}">List view</button>
          <button type="button" onclick="HealthGameday.setNurseView('update')" class="rounded-lg px-3 py-1.5 text-[11px] font-bold ${nurseView === "update" ? "bg-white text-christwood-blue shadow-sm" : "text-slate-600"}">Nurse update view</button>
        </div>
        <p class="max-w-xl text-xs leading-5 text-slate-500">${nurseView === "update" ? "Pick a student, click a date, choose a status, then save and move to the next person." : "Edit each row directly, or switch to the update view for a guided workflow."}</p>
      </div>
      ${nurseView === "update" ? renderNurseUpdateView(rows) : renderNurseListView(rows)}
      <div class="mt-6 rounded-xl border border-slate-200 p-4">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Injury medical detail &amp; return-to-play clearance</h3>
        <p class="text-[11px] text-slate-500 mt-1">Diagnosis, treatment, and medical notes are visible to nurses and ADs only. Coaches see playing availability only.</p>
        <div class="space-y-3 mt-3">
          ${injuries.length ? injuries.map(row => {
            const medical = row.medical || {};
            const availability = row.availability || "available";
            return `<details class="rounded-xl border border-slate-200 bg-slate-50 p-3" ${availability !== "available" ? "open" : ""}>
              <summary class="cursor-pointer text-xs font-bold text-slate-800">${esc(row.student_name || row.studentName || row.student_email || row.studentEmail)} · ${esc(teamName(row.team_id || row.teamId))} · ${esc(formatDate(row.incident_date || row.incidentDate))} · ${esc(availability.replace(/_/g, " "))}</summary>
              <form onsubmit="HealthGameday.saveInjuryMedical(event, '${esc(row.id)}')" class="grid sm:grid-cols-2 gap-2 mt-3">
                <input name="diagnosis" maxlength="2000" value="${esc(medical.diagnosis || "")}" placeholder="Diagnosis" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                <textarea name="treatment" rows="2" maxlength="2000" placeholder="Treatment" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs">${esc(medical.treatment || "")}</textarea>
                <textarea name="medical_notes" rows="2" maxlength="4000" placeholder="Medical notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs">${esc(medical.medicalNotes || "")}</textarea>
                <label class="text-[10px] font-bold uppercase text-slate-600">Follow-up date<input name="follow_up_on" type="date" value="${esc(medical.followUpOn || row.followUpOn || "")}" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" /></label>
                <label class="text-[10px] font-bold uppercase text-slate-600">Availability<select name="availability" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">${["available", "limited", "out", "return_to_play_pending"].map(value => `<option value="${value}" ${availability === value ? "selected" : ""}>${value.replace(/_/g, " ")}</option>`).join("")}</select></label>
                <textarea name="follow_up_note" rows="2" maxlength="2000" placeholder="Clearance note" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs">${esc(medical.followUpNote || "")}</textarea>
                <button type="submit" class="sm:col-span-2 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save medical detail &amp; clearance</button>
              </form>
            </details>`;
          }).join("") : `<p class="text-xs text-slate-500">No injury reports yet.</p>`}
        </div>
      </div>
    `);
  }
  HG.renderNursePanel = renderNursePanel;

  HG.setNurseView = function (view) {
    nurseView = view === "update" ? "update" : "list";
    if (nurseView === "update" && !nurseSelectedId && nurseRows.length) nurseSelectedId = nurseRows[0].id;
    renderNursePanel();
  };

  HG.selectNurseAthlete = function (id) {
    nurseSelectedId = id;
    const row = nurseRows.find(item => item.id === id);
    if (row?.physical_date) nurseCalendarMonth = row.physical_date.slice(0, 7);
    renderNursePanel();
  };

  HG.cancelNurseEdit = function (id) {
    const row = nurseRows.find(item => item.id === id);
    if (!row) return;
    const form = document.querySelector(`#admin-panel-nurse form[onsubmit*="${id}"]`);
    if (form) form.reset();
    const date = row.physical_date || "";
    const dateInput = $("nurse-physical-date");
    if (dateInput) dateInput.value = date;
    const expiryInput = $("nurse-physical-expiry");
    if (expiryInput) expiryInput.value = row.physical_expires_on || "";
    nurseCalendarMonth = date ? date.slice(0, 7) : today().slice(0, 7);
    const calendar = $("nurse-calendar");
    if (calendar) calendar.outerHTML = nurseCalendarHtml(date);
    toast("Changes discarded.");
  };

  HG.nextNurseAthlete = function (id) {
    const index = nurseRows.findIndex(item => item.id === id);
    if (index < 0) return;
    const next = nurseRows[index + 1] || nurseRows[0];
    if (!next) return;
    if (index === nurseRows.length - 1 && nurseRows.length > 1) toast("Back to the first student.");
    HG.selectNurseAthlete(next.id);
  };

  HG.filterNurseStudents = function (value) {
    const query = String(value || "").trim().toLowerCase();
    document.querySelectorAll("[data-nurse-student-row]").forEach(row => {
      row.classList.toggle("hidden", Boolean(query) && !String(row.dataset.nurseSearch || "").includes(query));
    });
  };

  HG.pickNurseDate = function (date) {
    const dateInput = $("nurse-physical-date");
    if (dateInput) dateInput.value = date;
    HG.syncNurseExpiry(date);
    nurseCalendarMonth = String(date).slice(0, 7);
    const calendar = $("nurse-calendar");
    if (calendar) calendar.outerHTML = nurseCalendarHtml(date);
  };

  HG.shiftNurseCalendar = function (delta) {
    const [year, month] = nurseCalendarMonth.split("-").map(Number);
    const next = new Date(year, month - 1 + Number(delta || 0), 1);
    nurseCalendarMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
    const calendar = $("nurse-calendar");
    if (calendar) calendar.outerHTML = nurseCalendarHtml($("nurse-physical-date")?.value || "");
  };

  HG.syncNurseExpiry = function (value) {
    const expiry = $("nurse-physical-expiry");
    if (!expiry || !value) return;
    const date = new Date(`${value}T12:00:00`);
    if (Number.isNaN(date.getTime())) return;
    date.setFullYear(date.getFullYear() + 1);
    expiry.value = date.toISOString().slice(0, 10);
  };

  HG.saveNursePhysical = async function (event, id) {
    event.preventDefault();
    if (!isAd() && !isNurse()) return toast("Only a nurse or Athletic Director can update physical status.", "error");
    if (!supabaseClient) return toast("The cloud connection is unavailable; physical status was not saved.", "error");
    const form = event.target;
    const physicalDate = form.elements.physical_date.value || null;
    let expires = form.elements.physical_expires_on.value || null;
    if (form.elements.physical_status.value === "current" && physicalDate && !expires) {
      const next = new Date(`${physicalDate}T12:00:00`);
      next.setFullYear(next.getFullYear() + 1);
      expires = next.toISOString().slice(0, 10);
    }
    const emergencyName = form.elements.emergency_contact_name.value.trim();
    const emergencyPhone = form.elements.emergency_contact_phone.value.trim();
    const payload = {
      physical_status: form.elements.physical_status.value,
      physical_date: physicalDate,
      physical_expires_on: expires,
      notes: form.elements.notes.value.trim().slice(0, 2000)
    };
    if (emergencyName || emergencyPhone) {
      payload.emergency_contact_name = emergencyName.slice(0, 160);
      payload.emergency_contact_phone = emergencyPhone.slice(0, 40);
    }
    const { error } = await supabaseClient.from("csw_athlete_eligibility").update(payload).eq("id", id);
    if (error) return toast("Could not update physical status: " + error.message, "error");
    await window.OperationsTools?.loadEligibility?.(supabaseClient, true);
    const row = nurseRows.find(item => item.id === id);
    toast(`Physical updated${row ? ` for ${row.student_name || row.student_email}` : ""}.`, "success");
    if ((event.submitter?.value || "save") === "next") {
      const index = nurseRows.findIndex(item => item.id === id);
      const next = nurseRows[index + 1] || nurseRows[0];
      if (next) {
        nurseSelectedId = next.id;
        if (next.physical_date) nurseCalendarMonth = next.physical_date.slice(0, 7);
      }
    }
    await renderNursePanel();
  };

  HG.saveInjuryMedical = async function (event, injuryId) {
    event.preventDefault();
    if (!isAd() && !isNurse()) return toast("Only a nurse or Athletic Director can update medical detail.", "error");
    const form = event.target;
    const availability = form.elements.availability.value;
    const { error } = await supabaseClient.from("csw_injury_medical").upsert({
      injury_id: injuryId,
      diagnosis: form.elements.diagnosis.value.trim().slice(0, 2000),
      treatment: form.elements.treatment.value.trim().slice(0, 2000),
      medical_notes: form.elements.medical_notes.value.trim().slice(0, 4000),
      follow_up_on: form.elements.follow_up_on.value || null,
      follow_up_note: form.elements.follow_up_note.value.trim().slice(0, 2000),
      nurse_clearance_status: availability === "available" ? "cleared" : "pending",
      nurse_cleared_by: currentSession?.id || null,
      nurse_cleared_at: new Date().toISOString()
    }, { onConflict: "injury_id" });
    if (error) return toast("Could not save medical detail: " + error.message, "error");
    const cleared = await supabaseClient.rpc("clear_csw_injury_return_to_play", {
      p_injury_id: injuryId,
      p_availability: availability,
      p_note: form.elements.follow_up_note.value.trim().slice(0, 2000)
    });
    if (cleared.error) return toast("Medical detail saved, but clearance failed: " + cleared.error.message, "error");
    toast("Medical detail and return-to-play status saved.", "success");
    renderNursePanel();
  };

  HG.savePhysical = async function (event, id) {
    event.preventDefault();
    if (!isAd() && !isNurse()) return toast("Only a nurse or Athletic Director can update physical status.", "error");
    if (!supabaseClient) return toast("The cloud connection is unavailable; physical status was not saved.", "error");
    const form = event.target;
    const { error } = await supabaseClient.from("csw_athlete_eligibility").update({
      physical_status: form.elements.physical_status.value,
      physical_date: form.elements.physical_date.value || null,
      physical_expires_on: form.elements.physical_expires_on.value || null,
      notes: form.elements.notes.value.trim().slice(0, 2000)
    }).eq("id", id);
    if (error) return toast("Could not update physical status: " + error.message, "error");
    await window.OperationsTools?.loadEligibility?.(supabaseClient, true);
    toast("Physical status updated.", "success");
    renderNursePanel();
  };

  // ---------- Lineups, depth charts, and scouting ----------
  function gameOptions(selectedId = "") {
    const games = (typeof state !== "undefined" ? state.games || [] : [])
      .filter(game => canManage(game.teamId))
      .slice()
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    return `<option value="">No specific game</option>${games.map(game => `<option value="${esc(game.id)}" ${String(game.id) === String(selectedId) ? "selected" : ""}>${esc(teamName(game.teamId))} · ${esc(game.opponent || "Opponent")} · ${esc(formatDate(game.date))}</option>`).join("")}`;
  }

  function rosterOptions(selectedEmail = "") {
    const teamId = $("lineup-team")?.value || "";
    return `<option value="">Unassigned</option>${rosterFor(teamId).map(player => {
      const selected = String(player.email || "").toLowerCase() === String(selectedEmail || "").toLowerCase();
      const eligibility = window.OperationsTools?.eligibilityFor(player.email);
      const status = eligibility?._status || null;
      const blocked = status && status.level === "red" && !selected;
      const suffix = status ? ` · ${status.label}${status.days !== null && status.days >= 0 && status.days <= 60 ? ` (${status.days}d)` : ""}` : "";
      return `<option value="${esc(player.email || "")}" ${selected ? "selected" : ""} ${blocked ? "disabled" : ""}>${esc(player.name || player.email || "Athlete")}${player.number ? ` #${esc(player.number)}` : ""}${esc(suffix)}</option>`;
    }).join("")}`;
  }

  function buildLineupSlots(fillPositions = []) {
    const host = $("lineup-slots");
    if (!host) return;
    const positions = String($("lineup-positions")?.value || "")
      .split(",")
      .map(item => item.trim())
      .filter(Boolean)
      .slice(0, 30);
    host.innerHTML = positions.length
      ? positions.map((position, index) => {
          const email = fillPositions[index]?.email || "";
          return `<label class="block text-[10px] font-bold uppercase text-slate-600">${esc(position)}
          <div class="mt-1 flex items-center gap-2">
            <select data-lineup-slot data-position="${esc(position)}" onchange="HealthGameday.updateSlotBadge(this)" class="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-slate-300 text-xs">${rosterOptions(email)}</select>
            <span data-slot-badge>${email ? (window.OperationsTools?.badge?.(window.OperationsTools.eligibilityFor(email)) || "") : ""}</span>
          </div>
        </label>`;
        }).join("")
      : `<p class="text-[11px] text-slate-500">Add positions above, then build the lineup slots.</p>`;
  }
  HG.buildLineupSlots = buildLineupSlots;
  HG.updateSlotBadge = function (select) {
    const badgeHost = select?.parentElement?.querySelector("[data-slot-badge]");
    if (!badgeHost) return;
    const eligibility = window.OperationsTools?.eligibilityFor(select.value);
    badgeHost.innerHTML = select.value ? (window.OperationsTools?.badge?.(eligibility) || "") : "";
  };

  async function renderMatchPrepPanel() {
    const target = $("admin-panel-matchprep");
    if (!target || !supabaseClient) return;
    [lineupCache, scoutingCache] = await Promise.all([loadLineups(), loadScouting()]);
    if (window.OperationsTools) await window.OperationsTools.loadEligibility(supabaseClient);
    target.innerHTML = panel("Match Prep", "Build starting lineups, depth charts, and opponent scouting notes for your programs.", `
      <div class="grid xl:grid-cols-2 gap-5">
        <div class="rounded-xl border border-slate-200 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Lineup & depth chart</h3>
            <button type="button" onclick="HealthGameday.resetLineupForm()" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">New lineup</button>
          </div>
          <form onsubmit="HealthGameday.saveLineup(event)" class="space-y-2 mt-3">
            <input type="hidden" name="lineup_id" value="" />
            <div class="grid sm:grid-cols-2 gap-2">
              <select id="lineup-team" name="team_id" onchange="HealthGameday.buildLineupSlots()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${staffTeamOptions()}</select>
              <select id="lineup-game" name="game_id" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${gameOptions()}</select>
              <input name="name" maxlength="120" value="Starting lineup" placeholder="Lineup name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <input id="lineup-formation" name="formation" maxlength="80" value="4-4-2" placeholder="Formation" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            </div>
            <div class="flex gap-2">
              <input id="lineup-positions" name="positions" maxlength="500" value="GK, LB, CB, CB, RB, LM, CM, CM, RM, ST, ST" placeholder="Positions, comma separated" class="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <button type="button" onclick="HealthGameday.buildLineupSlots()" class="px-3 py-2 rounded-xl bg-sky-100 text-christwood-blue text-xs font-bold">Build slots</button>
            </div>
            <div id="lineup-slots" class="grid sm:grid-cols-2 gap-2"></div>
            <textarea name="depth_chart" rows="3" maxlength="3000" placeholder="Depth chart order, one athlete per line" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <textarea name="notes" rows="2" maxlength="2000" placeholder="Lineup notes" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="w-full px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save lineup</button>
          </form>
          <div class="mt-4 space-y-2">
            ${lineupCache.length ? lineupCache.map(row => `<div class="rounded-lg bg-slate-50 border border-slate-200 p-2 text-[11px]">
              <div class="flex flex-wrap items-center justify-between gap-2"><div><span class="font-bold">${esc(row.name)}</span> · ${esc(teamName(row.team_id))}${row.game_id ? ` · ${esc((state.games || []).find(game => String(game.id) === String(row.game_id))?.opponent || "Game")}` : ""}</div><div class="flex gap-2"><button type="button" onclick="HealthGameday.editLineup('${esc(row.id)}')" class="text-christwood-royal font-bold">Edit</button><button type="button" onclick="HealthGameday.deleteLineup('${esc(row.id)}')" class="text-rose-600 font-bold">Delete</button></div></div>
              <div class="text-slate-500">${esc(row.formation || "")} · ${(Array.isArray(row.positions) ? row.positions.length : 0)} slots · updated ${esc(formatDateTime(row.updated_at))}</div>
            </div>`).join("") : `<p class="text-[11px] text-slate-500">No saved lineups yet.</p>`}
          </div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Opponent scouting</h3>
            <button type="button" onclick="HealthGameday.resetScoutingForm()" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">New note</button>
          </div>
          <form onsubmit="HealthGameday.saveScouting(event)" class="space-y-2 mt-3">
            <input type="hidden" name="scouting_id" value="" />
            <div class="grid sm:grid-cols-2 gap-2">
              <select name="team_id" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${staffTeamOptions()}</select>
              <input name="opponent" required maxlength="160" placeholder="Opponent" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <input name="last_played" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <input name="formation" maxlength="80" placeholder="Their formation" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            </div>
            <textarea name="strengths" rows="2" maxlength="3000" placeholder="Strengths" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <textarea name="weaknesses" rows="2" maxlength="3000" placeholder="Weaknesses" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <textarea name="key_players" rows="2" maxlength="2000" placeholder="Key players" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <textarea name="notes" rows="2" maxlength="3000" placeholder="Game plan notes" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="w-full px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save scouting note</button>
          </form>
          <div class="mt-4 space-y-2">
            ${scoutingCache.length ? scoutingCache.map(row => `<div class="rounded-lg bg-slate-50 border border-slate-200 p-2 text-[11px]">
              <div class="flex flex-wrap items-center justify-between gap-2"><div><span class="font-bold">${esc(row.opponent)}</span> · ${esc(teamName(row.team_id))}</div><div class="flex gap-2"><button type="button" onclick="HealthGameday.editScouting('${esc(row.id)}')" class="text-christwood-royal font-bold">Edit</button><button type="button" onclick="HealthGameday.deleteScouting('${esc(row.id)}')" class="text-rose-600 font-bold">Delete</button></div></div>
              <div class="text-slate-500">${esc(row.formation || "")}${row.last_played ? ` · last played ${esc(formatDate(row.last_played))}` : ""}</div>
              ${row.weaknesses ? `<div class="text-slate-600 mt-1"><span class="font-bold">Weaknesses:</span> ${esc(row.weaknesses)}</div>` : ""}
            </div>`).join("") : `<p class="text-[11px] text-slate-500">No scouting notes yet.</p>`}
          </div>
        </div>
      </div>
    `);
    buildLineupSlots();
  }
  HG.renderMatchPrepPanel = renderMatchPrepPanel;

  HG.saveLineup = async function (event) {
    event.preventDefault();
    const form = event.target;
    const teamId = form.elements.team_id.value;
    if (!canManage(teamId)) return toast("You can only save lineups for your assigned sports.", "error");
    const slots = [...document.querySelectorAll("#lineup-slots [data-lineup-slot]")].map(select => ({
      position: select.dataset.position || "",
      email: select.value || "",
      name: select.value ? rosterNameByEmail(select.value) : ""
    }));
    const blocked = slots.filter(slot => slot.email && window.OperationsTools?.eligibilityFor(slot.email)?._status?.level === "red");
    if (blocked.length) {
      return toast(`${blocked.map(slot => slot.name || slot.email).join(", ")} ${blocked.length === 1 ? "is" : "are"} not cleared to play.`, "error");
    }
    const depth = form.elements.depth_chart.value.split("\n").map(item => item.trim()).filter(Boolean).slice(0, 60).map(item => ({ email: item, name: rosterNameByEmail(item) }));
    const payload = {
      team_id: teamId,
      game_id: form.elements.game_id.value || null,
      name: form.elements.name.value.trim().slice(0, 120) || "Starting lineup",
      formation: form.elements.formation.value.trim().slice(0, 80),
      positions: slots,
      depth_chart: depth,
      notes: form.elements.notes.value.trim().slice(0, 2000),
      updated_by: currentSession?.id || null
    };
    const id = form.elements.lineup_id.value;
    const result = id
      ? await supabaseClient.from("csw_team_lineups").update(payload).eq("id", id)
      : await supabaseClient.from("csw_team_lineups").insert(payload);
    if (result.error) return toast("Could not save the lineup: " + result.error.message, "error");
    toast("Lineup saved.", "success");
    renderMatchPrepPanel();
  };

  HG.editLineup = function (id) {
    const row = lineupCache.find(item => String(item.id) === String(id));
    if (!row) return;
    editingLineupId = id;
    const form = document.querySelector("#admin-panel-matchprep form[onsubmit='HealthGameday.saveLineup(event)']");
    if (!form) return;
    form.elements.lineup_id.value = id;
    form.elements.team_id.value = row.team_id;
    form.elements.game_id.value = row.game_id || "";
    form.elements.name.value = row.name || "Starting lineup";
    form.elements.formation.value = row.formation || "";
    form.elements.positions.value = (Array.isArray(row.positions) ? row.positions : []).map(slot => slot.position).join(", ");
    form.elements.depth_chart.value = (Array.isArray(row.depth_chart) ? row.depth_chart : []).map(item => item.email || item.name || "").join("\n");
    form.elements.notes.value = row.notes || "";
    buildLineupSlots(Array.isArray(row.positions) ? row.positions : []);
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  HG.resetLineupForm = function () {
    editingLineupId = "";
    const form = document.querySelector("#admin-panel-matchprep form[onsubmit='HealthGameday.saveLineup(event)']");
    if (!form) return;
    form.reset();
    form.elements.lineup_id.value = "";
    form.elements.name.value = "Starting lineup";
    form.elements.formation.value = "4-4-2";
    form.elements.positions.value = "GK, LB, CB, CB, RB, LM, CM, CM, RM, ST, ST";
    buildLineupSlots();
  };

  HG.deleteLineup = async function (id) {
    if (typeof appConfirm === "function" && !(await appConfirm({ title: "Delete lineup?", message: "Remove this saved lineup?", confirmLabel: "Delete" }))) return;
    const { error } = await supabaseClient.from("csw_team_lineups").delete().eq("id", id);
    if (error) return toast("Could not delete the lineup: " + error.message, "error");
    renderMatchPrepPanel();
  };

  HG.saveScouting = async function (event) {
    event.preventDefault();
    const form = event.target;
    const teamId = form.elements.team_id.value;
    if (!canManage(teamId)) return toast("You can only save scouting notes for your assigned sports.", "error");
    const payload = {
      team_id: teamId,
      opponent: form.elements.opponent.value.trim().slice(0, 160),
      last_played: form.elements.last_played.value || null,
      formation: form.elements.formation.value.trim().slice(0, 80),
      strengths: form.elements.strengths.value.trim().slice(0, 3000),
      weaknesses: form.elements.weaknesses.value.trim().slice(0, 3000),
      key_players: form.elements.key_players.value.trim().slice(0, 2000),
      notes: form.elements.notes.value.trim().slice(0, 3000),
      updated_by: currentSession?.id || null
    };
    if (!payload.opponent) return toast("Enter the opponent name.", "error");
    const id = form.elements.scouting_id.value;
    const result = id
      ? await supabaseClient.from("csw_opponent_scouting").update(payload).eq("id", id)
      : await supabaseClient.from("csw_opponent_scouting").upsert(payload, { onConflict: "team_id,opponent" });
    if (result.error) return toast("Could not save the scouting note: " + result.error.message, "error");
    toast("Scouting note saved.", "success");
    renderMatchPrepPanel();
  };

  HG.editScouting = function (id) {
    const row = scoutingCache.find(item => String(item.id) === String(id));
    if (!row) return;
    editingScoutingId = id;
    const form = document.querySelector("#admin-panel-matchprep form[onsubmit='HealthGameday.saveScouting(event)']");
    if (!form) return;
    form.elements.scouting_id.value = id;
    form.elements.team_id.value = row.team_id;
    form.elements.opponent.value = row.opponent || "";
    form.elements.last_played.value = row.last_played || "";
    form.elements.formation.value = row.formation || "";
    form.elements.strengths.value = row.strengths || "";
    form.elements.weaknesses.value = row.weaknesses || "";
    form.elements.key_players.value = row.key_players || "";
    form.elements.notes.value = row.notes || "";
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  HG.resetScoutingForm = function () {
    editingScoutingId = "";
    const form = document.querySelector("#admin-panel-matchprep form[onsubmit='HealthGameday.saveScouting(event)']");
    if (!form) return;
    form.reset();
    form.elements.scouting_id.value = "";
  };

  HG.deleteScouting = async function (id) {
    if (typeof appConfirm === "function" && !(await appConfirm({ title: "Delete scouting note?", message: "Remove this opponent note?", confirmLabel: "Delete" }))) return;
    const { error } = await supabaseClient.from("csw_opponent_scouting").delete().eq("id", id);
    if (error) return toast("Could not delete the scouting note: " + error.message, "error");
    renderMatchPrepPanel();
  };

  // ---------- Field status and match day ----------
  function venueTeamOptions(selected = []) {
    return (isAd() ? teams() : staffTeams()).map(team => `<option value="${esc(team.id)}" ${selected.includes(team.id) ? "selected" : ""}>${esc(team.name)}</option>`).join("");
  }

  async function renderGameDayLivePanel() {
    const target = $("admin-panel-gamedaylive");
    if (!target || !supabaseClient) return;
    [venueCache, matchDayCache] = await Promise.all([loadVenueStatuses(), loadMatchDay()]);
    target.innerHTML = panel("Game Day Live", "Set field and venue status, broadcast rainouts, and add live stream links for match-day pages.", `
      <div class="grid xl:grid-cols-2 gap-5">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Field & venue status</h3>
          <p class="text-[11px] text-slate-500 mt-1">Status appears in the public banner. Broadcast sends a push alert to affected families.</p>
          <form onsubmit="HealthGameday.saveVenueStatus(event)" class="space-y-2 mt-3">
            <input type="hidden" name="venue_id" value="" />
            <div class="grid sm:grid-cols-2 gap-2">
              <input name="venue" required maxlength="200" placeholder="Venue or field" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <select name="status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="open">Open</option><option value="delayed">Delayed</option><option value="closed">Closed</option></select>
            </div>
            <select name="team_ids" multiple size="4" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">${venueTeamOptions()}</select>
            <input name="message" maxlength="1000" placeholder="Public message, e.g. moved indoors" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <button type="submit" class="w-full px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save venue status</button>
          </form>
          <div class="space-y-2 mt-4">
            ${venueCache.length ? venueCache.map(row => `<div class="rounded-lg bg-slate-50 border border-slate-200 p-2 text-[11px]">
              <div class="flex flex-wrap items-center justify-between gap-2"><div class="font-bold">${esc(row.venue)} ${statusBadge(row.status)}</div><div class="flex gap-2"><button type="button" onclick="HealthGameday.editVenue('${esc(row.id)}')" class="text-christwood-royal font-bold">Edit</button><button type="button" onclick="HealthGameday.deleteVenueStatus('${esc(row.id)}')" class="text-rose-600 font-bold">Delete</button></div></div>
              <div class="text-slate-500">${esc((row.team_ids || []).map(teamName).join(", ") || "All sports")}${row.message ? ` · ${esc(row.message)}` : ""}</div>
              <button type="button" onclick="HealthGameday.broadcastFieldStatus('${esc(row.id)}')" class="mt-2 px-3 py-1 rounded-lg bg-amber-100 text-amber-800 text-[10px] font-bold">Broadcast update</button>
            </div>`).join("") : `<p class="text-[11px] text-slate-500">No venue statuses set.</p>`}
          </div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Match-day stream & notes</h3>
          <p class="text-[11px] text-slate-500 mt-1">Featured games appear on the public Match Day section with live score and stream link.</p>
          <form onsubmit="HealthGameday.saveMatchDay(event)" class="space-y-2 mt-3">
            <select name="game_id" required class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs">${gameOptions()}</select>
            <input name="stream_url" type="url" maxlength="1000" placeholder="https://... live stream link" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="stream_embed_url" type="url" maxlength="1000" placeholder="Optional YouTube / Vimeo embed URL" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <textarea name="notes" rows="2" maxlength="2000" placeholder="Match-day notes" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <label class="flex items-center gap-2 text-xs font-bold text-slate-600"><input type="checkbox" name="featured" class="rounded" /> Feature on public Match Day</label>
            <button type="submit" class="w-full px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save match-day page</button>
          </form>
          <div class="space-y-2 mt-4">
            ${matchDayCache.length ? matchDayCache.map(row => {
              const game = (state.games || []).find(item => String(item.id) === String(row.game_id));
              return `<div class="rounded-lg bg-slate-50 border border-slate-200 p-2 text-[11px]">
                <div class="flex flex-wrap items-center justify-between gap-2"><div><span class="font-bold">${esc(teamName(row.team_id))}</span> · ${esc(game?.opponent || "Game")} ${row.featured ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">FEATURED</span>` : ""}</div><div class="flex gap-2"><button type="button" onclick="HealthGameday.editMatchDay('${esc(row.game_id)}')" class="text-christwood-royal font-bold">Edit</button><button type="button" onclick="HealthGameday.deleteMatchDay('${esc(row.game_id)}')" class="text-rose-600 font-bold">Delete</button></div></div>
                <div class="text-slate-500">${esc(formatDate(game?.date))}${row.stream_url ? ` · ${esc(row.stream_url)}` : ""}${row.stream_embed_url ? " · embedded player" : ""}</div>
                ${row.notes ? `<div class="text-slate-600 mt-1">${esc(row.notes)}</div>` : ""}
              </div>`;
            }).join("") : `<p class="text-[11px] text-slate-500">No match-day pages yet.</p>`}
          </div>
        </div>
      </div>
      ${window.GameDayLive?.adminTools?.() || ""}
    `);
  }
  HG.renderGameDayLivePanel = renderGameDayLivePanel;

  HG.saveVenueStatus = async function (event) {
    event.preventDefault();
    const form = event.target;
    const teamIds = [...form.elements.team_ids.selectedOptions].map(option => option.value).filter(Boolean);
    const payload = {
      venue: form.elements.venue.value.trim().slice(0, 200),
      team_ids: teamIds,
      status: form.elements.status.value,
      message: form.elements.message.value.trim().slice(0, 1000),
      updated_by: currentSession?.id || null
    };
    if (!payload.venue) return toast("Enter a venue name.", "error");
    const id = form.elements.venue_id.value;
    const result = id
      ? await supabaseClient.from("csw_venue_status").update(payload).eq("id", id)
      : await supabaseClient.from("csw_venue_status").upsert(payload, { onConflict: "venue" });
    if (result.error) return toast("Could not save venue status: " + result.error.message, "error");
    toast("Venue status saved.", "success");
    renderGameDayLivePanel();
    loadPublic(true);
  };

  HG.editVenue = function (id) {
    const row = venueCache.find(item => String(item.id) === String(id));
    if (!row) return;
    const form = document.querySelector("#admin-panel-gamedaylive form[onsubmit='HealthGameday.saveVenueStatus(event)']");
    if (!form) return;
    form.elements.venue_id.value = id;
    form.elements.venue.value = row.venue || "";
    form.elements.status.value = row.status || "open";
    form.elements.message.value = row.message || "";
    [...form.elements.team_ids.options].forEach(option => {
      option.selected = (row.team_ids || []).includes(option.value);
    });
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  HG.deleteVenueStatus = async function (id) {
    if (typeof appConfirm === "function" && !(await appConfirm({ title: "Delete venue status?", message: "Remove this field status from the public banner?", confirmLabel: "Delete" }))) return;
    const { error } = await supabaseClient.from("csw_venue_status").delete().eq("id", id);
    if (error) return toast("Could not delete venue status: " + error.message, "error");
    renderGameDayLivePanel();
    loadPublic(true);
  };

  HG.broadcastFieldStatus = async function (id) {
    const row = venueCache.find(item => String(item.id) === String(id));
    if (!row) return;
    if (typeof sendPushNotification !== "function") return toast("Push alerts are not available right now.", "error");
    const title = `Field update: ${row.venue}`;
    const body = `${String(row.status || "open").toUpperCase()}${row.message ? ` — ${row.message}` : ""}`;
    if (isAd()) {
      await sendPushNotification({ type: "announcement", title, body, audienceRoles: ["PUBLIC"], urgent: row.status !== "open" });
      toast("Field update sent to all push subscribers.", "success");
      return;
    }
    const teamIds = (row.team_ids || []).filter(canManage);
    if (!teamIds.length) return toast("This venue is not linked to one of your assigned sports.", "error");
    for (const teamId of teamIds) {
      await sendPushNotification({
        type: "schedule",
        teamId,
        teamName: teamName(teamId),
        opponent: row.venue,
        status: String(row.status || "").toUpperCase(),
        location: row.venue,
        date: "",
        time: "",
        homeAway: ""
      });
    }
    toast("Field update sent to your team subscribers.", "success");
  };

  HG.saveMatchDay = async function (event) {
    event.preventDefault();
    const form = event.target;
    const gameId = form.elements.game_id.value;
    const game = (state.games || []).find(item => String(item.id) === String(gameId));
    if (!game) return toast("Choose a game.", "error");
    if (!canManage(game.teamId)) return toast("You can only manage match-day pages for your assigned sports.", "error");
    const payload = {
      game_id: gameId,
      team_id: game.teamId,
      stream_url: form.elements.stream_url.value.trim().slice(0, 1000),
      stream_embed_url: form.elements.stream_embed_url?.value.trim().slice(0, 1000) || "",
      notes: form.elements.notes.value.trim().slice(0, 2000),
      featured: form.elements.featured.checked,
      updated_by: currentSession?.id || null
    };
    const { error } = await supabaseClient.from("csw_match_day").upsert(payload, { onConflict: "game_id" });
    if (error) return toast("Could not save match-day page: " + error.message, "error");
    toast("Match-day page saved.", "success");
    renderGameDayLivePanel();
    loadPublic(true);
  };

  HG.editMatchDay = function (gameId) {
    const row = matchDayCache.find(item => String(item.game_id) === String(gameId));
    const game = (state.games || []).find(item => String(item.id) === String(gameId));
    if (!row || !game) return;
    const form = document.querySelector("#admin-panel-gamedaylive form[onsubmit='HealthGameday.saveMatchDay(event)']");
    if (!form) return;
    form.elements.game_id.value = gameId;
    form.elements.stream_url.value = row.stream_url || "";
    if (form.elements.stream_embed_url) form.elements.stream_embed_url.value = row.stream_embed_url || "";
    form.elements.notes.value = row.notes || "";
    form.elements.featured.checked = row.featured === true;
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  HG.deleteMatchDay = async function (gameId) {
    if (typeof appConfirm === "function" && !(await appConfirm({ title: "Delete match-day page?", message: "Remove this stream link and note?", confirmLabel: "Delete" }))) return;
    const { error } = await supabaseClient.from("csw_match_day").delete().eq("game_id", gameId);
    if (error) return toast("Could not delete match-day page: " + error.message, "error");
    renderGameDayLivePanel();
    loadPublic(true);
  };

  // ---------- AD engagement dashboard ----------
  async function renderEngagementPanel() {
    const target = $("admin-panel-analytics");
    if (!target || !supabaseClient) return;
    const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
    const since7 = new Date(Date.now() - 7 * 86400000).toISOString();
    const [
      eligibilityCount, currentPhysicals, consentHolds, openInjuries,
      pendingPhotos, approvedPhotos, formResponses, rsvps,
      volunteerEvents, volunteerSignups, confirmedSignups
    ] = await Promise.all([
      countRows("csw_athlete_eligibility"),
      countRows("csw_athlete_eligibility", query => query.eq("physical_status", "current")),

      countRows("csw_athlete_eligibility", query => query.eq("media_consent", false)),
      countRows("csw_injury_reports", query => query.in("status", ["open", "monitoring"])),
      countRows("csw_photo_submissions", query => query.eq("status", "pending")),
      countRows("csw_photo_submissions", query => query.eq("status", "approved")),
      countRows("csw_team_form_submissions"),
      countRows("csw_game_rsvps"),
      countRows("csw_volunteer_events"),
      countRows("csw_volunteer_signups"),
      countRows("csw_volunteer_signups", query => query.eq("status", "confirmed"))
    ]);
    const { data: events } = await supabaseClient.from("csw_portal_events").select("event_type, path, created_at").gte("created_at", since7).limit(5000);
    const eventCounts = new Map();
    (events || []).forEach(event => eventCounts.set(event.event_type, (eventCounts.get(event.event_type) || 0) + 1));
    const { data: attendance } = await supabaseClient.from("csw_practice_attendance").select("status").gte("updated_at", since30).limit(5000);
    const present = (attendance || []).filter(row => row.status === "present").length;
    const absent = (attendance || []).filter(row => row.status === "absent").length;
    const attendanceRate = present + absent ? Math.round((present / (present + absent)) * 100) : 0;
    const upcomingGames = (state.games || []).filter(game => String(game.status || "").toLowerCase() !== "final" && String(game.date || "") >= today()).length;
    const volunteerFill = volunteerSignups ? Math.round((confirmedSignups / volunteerSignups) * 100) : 0;
    const pageViews = eventCounts.get("public_view") || 0;
    const matchViews = eventCounts.get("match_day_view") || 0;
    const topPaths = [...(events || []).reduce((map, event) => {
      const key = event.path || "/";
      map.set(key, (map.get(key) || 0) + 1);
      return map;
    }, new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    target.innerHTML = panel("Engagement Dashboard", "A quick read on safety compliance, family participation, and portal usage.", `
      <div class="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div class="rounded-xl bg-sky-50 border border-sky-200 p-4"><div class="text-[10px] font-bold uppercase text-sky-700">Public views · 7 days</div><div class="font-display text-3xl font-bold text-sky-900">${pageViews}</div><div class="text-[10px] text-sky-700 mt-1">${matchViews} match-day views</div></div>
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-4"><div class="text-[10px] font-bold uppercase text-emerald-700">Physicals current</div><div class="font-display text-3xl font-bold text-emerald-900">${currentPhysicals}/${eligibilityCount}</div><div class="text-[10px] text-emerald-700 mt-1">${eligibilityCount ? Math.round((currentPhysicals / eligibilityCount) * 100) : 0}% compliant</div></div>
        <div class="rounded-xl bg-amber-50 border border-amber-200 p-4"><div class="text-[10px] font-bold uppercase text-amber-700">Open injuries</div><div class="font-display text-3xl font-bold text-amber-900">${openInjuries}</div><div class="text-[10px] text-amber-700 mt-1">${consentHolds} photo consent holds</div></div>
        <div class="rounded-xl bg-violet-50 border border-violet-200 p-4"><div class="text-[10px] font-bold uppercase text-violet-700">Upcoming games</div><div class="font-display text-3xl font-bold text-violet-900">${upcomingGames}</div><div class="text-[10px] text-violet-700 mt-1">${rsvps} family RSVPs</div></div>
      </div>
      <div class="grid lg:grid-cols-2 gap-4 mt-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Participation</h3>
          <div class="space-y-3 mt-3">
            <div><div class="flex justify-between text-[11px] font-bold text-slate-600"><span>Practice attendance · 30 days</span><span>${attendanceRate}%</span></div><div class="h-2 rounded-full bg-slate-100 mt-1"><div class="h-2 rounded-full bg-emerald-500" style="width:${attendanceRate}%"></div></div><div class="text-[10px] text-slate-500 mt-1">${present} present · ${absent} absent</div></div>
            <div><div class="flex justify-between text-[11px] font-bold text-slate-600"><span>Volunteer signups confirmed</span><span>${volunteerFill}%</span></div><div class="h-2 rounded-full bg-slate-100 mt-1"><div class="h-2 rounded-full bg-sky-500" style="width:${volunteerFill}%"></div></div><div class="text-[10px] text-slate-500 mt-1">${confirmedSignups}/${volunteerSignups} confirmed · ${volunteerEvents} events</div></div>
            <div><div class="flex justify-between text-[11px] font-bold text-slate-600"><span>Forms completed</span><span>${formResponses}</span></div><div class="flex justify-between text-[11px] font-bold text-slate-600 mt-2"><span>Photos pending review</span><span>${pendingPhotos}</span></div><div class="flex justify-between text-[11px] font-bold text-slate-600 mt-2"><span>Approved photos</span><span>${approvedPhotos}</span></div></div>
          </div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Top public paths · 7 days</h3>
          <div class="space-y-2 mt-3">
            ${topPaths.length ? topPaths.map(([path, count]) => `<div class="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-[11px]"><span class="truncate text-slate-700">${esc(path)}</span><span class="font-bold text-christwood-blue">${count}</span></div>`).join("") : `<p class="text-[11px] text-slate-500">No page-view events recorded yet.</p>`}
          </div>
          <button type="button" onclick="HealthGameday.renderEngagementPanel()" class="mt-3 w-full px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Refresh dashboard</button>
        </div>
      </div>
    `);
  }
  HG.renderEngagementPanel = renderEngagementPanel;
  // ---------- Public field status and match-day page ----------
  function ensurePublicHooks() {
    const publicView = $("public-view");
    if (!publicView) return;
    if (!$("field-status-banner")) {
      publicView.insertAdjacentHTML("afterbegin", `<div id="field-status-banner" class="hidden border-b border-slate-200 bg-white"><div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5"></div></div>`);
    }
    if (!$("match-day-section")) {
      const host = $("game-day-section");
      const markup = `<section id="match-day-section" class="hidden py-8 sm:py-10 bg-slate-950 text-white border-b border-slate-800">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
            <div>
              <span class="text-xs font-bold uppercase tracking-widest text-sky-300">Follow the action</span>
              <h2 class="font-display text-3xl sm:text-4xl font-bold uppercase mt-1">Match Day</h2>
              <p class="text-sm text-slate-300 mt-1">Live scores, stream links, and field updates for featured contests.</p>
            </div>
          </div>
          <div id="match-day-list" class="grid md:grid-cols-2 xl:grid-cols-3 gap-4"></div>
        </div>
      </section>`;
      if (host) host.insertAdjacentHTML("afterend", markup);
      else publicView.insertAdjacentHTML("beforeend", markup);
    }
  }

  async function loadPublic(force = false) {
    if (!supabaseClient) return;
    if (!force && Date.now() - publicLoadedAt < 45_000) return;
    publicLoadedAt = Date.now();
    const [venueResult, matchResult, liveResult] = await Promise.all([
      supabaseClient.from("csw_venue_status").select("id, venue, team_ids, status, message, updated_at").order("updated_at", { ascending: false }).limit(100),
      supabaseClient.from("csw_match_day").select("game_id, team_id, stream_url, stream_embed_url, notes, featured, updated_at").order("updated_at", { ascending: false }).limit(100),
      supabaseClient.from("csw_live_games").select("game_id, team_id, home_score, away_score, period, clock, note, updated_at").eq("is_live", true).limit(20)
    ]);
    renderFieldStatus(venueResult.data || []);
    renderPublicMatchDay(matchResult.data || [], liveResult.data || []);
    if (!$("public-view")?.classList.contains("hidden")) {
      try {
        if (!sessionStorage.getItem("csw_public_view_tracked")) {
          sessionStorage.setItem("csw_public_view_tracked", "1");
          trackEvent("public_view", location.pathname);
        }
      } catch {
        trackEvent("public_view", location.pathname);
      }
    }
  }
  HG.loadPublic = loadPublic;

  function renderFieldStatus(rows) {
    const banner = $("field-status-banner");
    if (!banner) return;
    const visible = (rows || []).filter(row => row.status !== "open" || row.message);
    if (!visible.length) {
      banner.classList.add("hidden");
      return;
    }
    banner.classList.remove("hidden");
    banner.firstElementChild.innerHTML = `<div class="flex flex-wrap items-center gap-2">${visible.map(row => `<span class="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-700"><span class="font-bold text-slate-900">${esc(row.venue)}</span>${statusBadge(row.status)}${row.message ? `<span>${esc(row.message)}</span>` : ""}<span class="text-slate-400">${esc(formatDateTime(row.updated_at))}</span></span>`).join("")}</div>`;
  }

  function renderPublicMatchDay(rows, liveRows) {
    const section = $("match-day-section");
    const list = $("match-day-list");
    if (!section || !list) return;
    const games = typeof state !== "undefined" ? state.games || [] : [];
    const liveByGame = new Map((liveRows || []).map(row => [String(row.game_id), row]));
    const visible = (rows || []).map(row => ({
      row,
      game: games.find(game => String(game.id) === String(row.game_id))
    })).filter(item => item.game).sort((a, b) => {
      const liveA = liveByGame.has(String(a.row.game_id)) ? 1 : 0;
      const liveB = liveByGame.has(String(b.row.game_id)) ? 1 : 0;
      if (liveA !== liveB) return liveB - liveA;
      if (Boolean(a.row.featured) !== Boolean(b.row.featured)) return a.row.featured ? -1 : 1;
      return String(a.game.date || "").localeCompare(String(b.game.date || ""));
    }).slice(0, 6);
    if (!visible.length) {
      section.classList.add("hidden");
      return;
    }
    section.classList.remove("hidden");
    list.innerHTML = visible.map(({ row, game }) => {
      const live = liveByGame.get(String(row.game_id));
      const score = live
        ? `${Number(live.home_score) || 0} - ${Number(live.away_score) || 0}`
        : (game.status === "Final" && game.cswScore != null ? `${game.cswScore} - ${game.oppScore}` : "");
      return `<article class="rounded-2xl bg-white/10 border border-white/15 p-4 shadow-lg">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10px] font-extrabold uppercase tracking-wider ${live ? "text-red-300" : "text-sky-300"}">${live ? "● Live now" : row.featured ? "Featured contest" : "Upcoming"}</span>
          <span class="text-[10px] text-slate-300">${esc(game.homeAway === "Away" ? "Away" : "Home")}</span>
        </div>
        <h3 class="font-display text-lg font-bold text-white mt-2">${esc(teamName(game.teamId))}</h3>
        <p class="text-sm text-slate-200">${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent || "Opponent")}</p>
        <p class="text-[11px] text-slate-400 mt-1">${esc(formatDate(game.date))}${game.time ? ` · ${esc(game.time)}` : ""}${game.location ? ` · ${esc(game.location)}` : ""}</p>
        ${score ? `<div class="font-display text-3xl font-bold text-white mt-3">${esc(score)}</div><div class="text-[10px] text-sky-200">${esc(live?.period || game.status || "")}${live?.clock ? ` · ${esc(live.clock)}` : ""}</div>` : ""}
        ${live?.note ? `<p class="text-[11px] text-sky-100 mt-2">${esc(live.note)}</p>` : ""}
        ${row.notes ? `<p class="text-[11px] text-slate-300 mt-2">${esc(row.notes)}</p>` : ""}
        ${(() => {
          const embed = window.OperationsTools?.safeEmbedUrl?.(row.stream_embed_url) || "";
          if (embed) {
            return `<div class="mt-3 aspect-video overflow-hidden rounded-xl border border-white/15 bg-black"><iframe src="${esc(embed)}" title="Live stream" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen class="h-full w-full"></iframe></div>`;
          }
          return row.stream_url ? `<a href="${esc(row.stream_url)}" target="_blank" rel="noopener noreferrer" onclick="HealthGameday.trackEvent('match_day_view', location.pathname)" class="inline-flex items-center gap-2 mt-3 px-3 py-2 rounded-xl bg-sky-400 text-slate-950 text-xs font-bold">Watch stream</a>` : "";
        })()}
        <button type="button" onclick="GameDayLive.open('${esc(row.game_id)}')" class="mt-3 ml-2 inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/15 text-white text-xs font-bold">Open game-day page</button>
      </article>`;
    }).join("");
  }

  async function trackEvent(eventType, path = location.pathname, metadata = {}) {
    if (!supabaseClient) return;
    try {
      await supabaseClient.from("csw_portal_events").insert({ event_type: eventType, path: String(path || "").slice(0, 500), metadata });
    } catch {
      // Analytics must never interrupt the public portal.
    }
  }
  HG.trackEvent = trackEvent;

  // ---------- Volunteer QR check-in ----------
  HG.openVolunteerCheckin = async function (eventId) {
    if (!supabaseClient) return toast("The portal is not connected right now.", "error");
    const { data: event, error } = await supabaseClient.from("csw_volunteer_events").select("id,title,event_date,checkin_token,team_id").eq("id", eventId).maybeSingle();
    if (error || !event) return toast("Could not load this volunteer event.", "error");
    if (!event.checkin_token) return toast("This event does not have a check-in code yet. Save it again after the migration is applied.", "error");
    const url = new URL(location.href);
    url.hash = `volunteer-checkin=${encodeURIComponent(event.checkin_token)}`;
    const checkinUrl = url.href;
    document.getElementById("volunteer-qr-modal")?.remove();
    const wrap = document.createElement("div");
    wrap.id = "volunteer-qr-modal";
    wrap.className = "fixed inset-0 z-[70] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4";
    wrap.innerHTML = `<div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl">
      <div class="flex items-start justify-between gap-3">
        <div><span class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">Volunteer check-in</span><h2 class="font-display text-xl font-bold text-christwood-blue uppercase mt-1">${esc(event.title)}</h2><p class="text-xs text-slate-500 mt-1">${esc(formatDate(event.event_date))} · ${esc(teamName(event.team_id))}</p></div>
        <button type="button" onclick="HealthGameday.closeVolunteerQr()" class="text-slate-400 hover:text-slate-700 text-xl" aria-label="Close">×</button>
      </div>
      <div id="volunteer-qr-image" class="mt-4 flex items-center justify-center min-h-56 rounded-xl border border-slate-200 bg-slate-50 p-3"><span class="text-xs text-slate-500">Generating QR code...</span></div>
      <p class="text-[11px] text-slate-500 mt-3">Volunteers scan this code, enter the email they used to sign up, and check in or out. The QR link is private to this event.</p>
      <input id="volunteer-qr-link" readonly value="${esc(checkinUrl)}" class="mt-3 w-full px-3 py-2 rounded-xl border border-slate-300 text-[11px] font-mono text-slate-600" />
      <button type="button" onclick="HealthGameday.copyVolunteerQrLink()" class="mt-2 w-full px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Copy check-in link</button>
    </div>`;
    document.body.appendChild(wrap);
    if (window.QRCode?.toDataURL) {
      try {
        const dataUrl = await window.QRCode.toDataURL(checkinUrl, { width: 240, margin: 1, color: { dark: "#0f172a", light: "#ffffff" } });
        const host = $("volunteer-qr-image");
        if (host) host.innerHTML = `<img src="${dataUrl}" alt="Volunteer check-in QR code" class="w-56 h-56" />`;
      } catch {
        const host = $("volunteer-qr-image");
        if (host) host.innerHTML = `<a href="${esc(checkinUrl)}" class="text-xs font-bold text-christwood-blue break-all">${esc(checkinUrl)}</a>`;
      }
    } else {
      const host = $("volunteer-qr-image");
      if (host) host.innerHTML = `<a href="${esc(checkinUrl)}" class="text-xs font-bold text-christwood-blue break-all">${esc(checkinUrl)}</a>`;
    }
  };

  HG.closeVolunteerQr = function () {
    document.getElementById("volunteer-qr-modal")?.remove();
  };

  HG.copyVolunteerQrLink = async function () {
    const input = $("volunteer-qr-link");
    if (!input) return;
    try {
      await navigator.clipboard.writeText(input.value);
      toast("Check-in link copied.", "success");
    } catch {
      input.select();
      document.execCommand("copy");
      toast("Check-in link copied.", "success");
    }
  };

  function routeVolunteerCheckin() {
    const match = /^#volunteer-checkin=(.+)$/.exec(location.hash || "");
    if (!match) {
      document.getElementById("volunteer-checkin-view")?.remove();
      return;
    }
    const token = decodeURIComponent(match[1]);
    if ($("volunteer-checkin-view")) return;
    const wrap = document.createElement("div");
    wrap.id = "volunteer-checkin-view";
    wrap.className = "fixed inset-0 z-[75] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto";
    wrap.innerHTML = `<div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl my-8">
      <div class="flex items-start justify-between gap-3">
        <div><span class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">Christwood Athletics</span><h2 class="font-display text-2xl font-bold text-christwood-blue uppercase mt-1">Volunteer check-in</h2></div>
        <button type="button" onclick="HealthGameday.closeVolunteerCheckin()" class="text-slate-400 hover:text-slate-700 text-xl" aria-label="Close">×</button>
      </div>
      <p class="text-xs text-slate-500 mt-2">Enter the email you used when you signed up. Check in when you arrive and check out when you leave.</p>
      <form onsubmit="HealthGameday.submitVolunteerCheckin(event, '${esc(token)}')" class="space-y-3 mt-4">
        <input name="email" type="email" required maxlength="320" placeholder="Volunteer email" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" />
        <div class="grid grid-cols-2 gap-2">
          <button type="submit" name="action" value="checkin" class="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold">Check in</button>
          <button type="submit" name="action" value="checkout" class="px-4 py-2.5 rounded-xl bg-christwood-blue text-white text-xs font-bold">Check out</button>
        </div>
      </form>
      <div id="volunteer-checkin-result" class="hidden mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"></div>
    </div>`;
    document.body.appendChild(wrap);
    trackEvent("volunteer_signup", location.pathname, { source: "qr" });
  }
  HG.routeVolunteerCheckin = routeVolunteerCheckin;

  HG.closeVolunteerCheckin = function () {
    document.getElementById("volunteer-checkin-view")?.remove();
    if (/^#volunteer-checkin=/.test(location.hash || "")) history.replaceState(null, "", location.pathname + location.search);
  };

  HG.submitVolunteerCheckin = async function (event, token) {
    event.preventDefault();
    const form = event.target;
    const action = event.submitter?.value || "checkin";
    const email = form.elements.email.value.trim().toLowerCase();
    if (!email) return;
    const { data, error } = await supabaseClient.rpc("volunteer_checkin_by_token", {
      p_token: token,
      p_email: email,
      p_action: action
    });
    const result = $("volunteer-checkin-result");
    if (error) {
      if (result) {
        result.className = "mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800";
        result.textContent = error.message || "Could not complete check-in.";
        result.classList.remove("hidden");
      }
      return;
    }
    if (result) {
      result.className = "mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800";
      result.textContent = action === "checkin"
        ? `Welcome, ${data?.name || "volunteer"}! You are checked in.`
        : `Thanks, ${data?.name || "volunteer"}! Checked out${Number(data?.hours || 0) > 0 ? ` · ${Number(data.hours).toFixed(2)} hours recorded` : ""}.`;
      result.classList.remove("hidden");
    }
    form.elements.email.value = "";
  };

  // ---------- Bootstrap ----------
  function init() {
    ensurePublicHooks();
    routeVolunteerCheckin();
    loadPublic(true);
    window.addEventListener("hashchange", () => {
      routeVolunteerCheckin();
      loadPublic(true);
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) loadPublic(true);
    });
    setInterval(() => {
      if (!$("public-view")?.classList.contains("hidden")) loadPublic();
    }, 60_000);
    if (AF) {
      const originalRenderAll = AF.renderAll;
      if (typeof originalRenderAll === "function" && !originalRenderAll.__healthGamedayWrapped) {
        AF.renderAll = function () {
          const result = originalRenderAll.apply(this, arguments);
          setTimeout(() => loadPublic(true), 0);
          return result;
        };
        AF.renderAll.__healthGamedayWrapped = true;
      }
      const originalLoadPublicExtras = AF.loadPublicExtras;
      if (typeof originalLoadPublicExtras === "function" && !originalLoadPublicExtras.__healthGamedayWrapped) {
        AF.loadPublicExtras = async function () {
          const result = await originalLoadPublicExtras.apply(this, arguments);
          await loadPublic(true);
          return result;
        };
        AF.loadPublicExtras.__healthGamedayWrapped = true;
      }
    }
  }

  HG.init = init;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();



