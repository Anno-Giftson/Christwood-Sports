// Athlete profiles and portfolios. ADs control whether students and parents
// may change profile details, portfolio content, and photos, and can require
// review before a change is published.
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const session = () => (typeof currentSession !== "undefined" ? currentSession : null);
  const sb = () => (typeof supabaseClient !== "undefined" ? supabaseClient : null);
  const appState = () => (typeof state !== "undefined" ? state : {});
  const isAd = () => session()?.role === "AD";
  const isStaff = () => ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(session()?.role);

  const state = {
    settings: {},
    profiles: [],
    requests: [],
    loaded: false,
    editingEmail: "",
    parentStudents: []
  };

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  function formatDate(value) {
    if (!value) return "Not set";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function teamName(id) {
    return (appState().teams || []).find(team => team.id === id)?.name || "Program";
  }

  function profileFor(email) {
    const key = String(email || "").toLowerCase();
    return state.profiles.find(profile => String(profile.student_email || "").toLowerCase() === key) || null;
  }

  function studentFor(email) {
    const key = String(email || "").toLowerCase();
    return (appState().studentDirectory || []).find(student => String(student.email || "").toLowerCase() === key) || null;
  }

  function emptyProfile(email = "") {
    const student = studentFor(email);
    return {
      student_email: String(email || "").toLowerCase(),
      student_name: student?.name || session()?.name || "",
      grade: student?.grade || "",
      bio: "",
      achievements: "",
      sports: [],
      photo_url: "",
      portfolio: {},
      visibility: "staff"
    };
  }

  function portfolioFields(profile) {
    const portfolio = profile?.portfolio && typeof profile.portfolio === "object" ? profile.portfolio : {};
    return {
      headline: portfolio.headline || "",
      stats: portfolio.stats || "",
      links: portfolio.links || "",
      highlightUrl: portfolio.highlightUrl || "",
      academicNote: portfolio.academicNote || ""
    };
  }

  async function loadSettings() {
    if (!sb()) return {};
    const { data } = await sb().from("csw_school_settings")
      .select("student_avatar_updates_enabled,student_profile_updates_enabled,student_portfolio_updates_enabled,student_profile_requires_approval,student_portfolio_public_default")
      .eq("id", "primary")
      .maybeSingle();
    state.settings = data || {};
    return state.settings;
  }

  async function loadProfiles() {
    if (!sb()) return [];
    const { data, error } = await sb().from("csw_athlete_profiles")
      .select("id,student_email,student_name,grade,bio,achievements,sports,photo_url,portfolio,visibility,updated_at")
      .order("student_name", { ascending: true })
      .limit(1000);
    if (error) {
      console.warn("Could not load athlete profiles:", error.message);
      return [];
    }
    state.profiles = data || [];
    return state.profiles;
  }

  async function loadRequests() {
    if (!sb() || !isAd()) return [];
    const { data, error } = await sb().from("csw_athlete_profile_requests")
      .select("id,student_email,requested_by,payload,status,created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      console.warn("Could not load profile requests:", error.message);
      return [];
    }
    state.requests = data || [];
    return state.requests;
  }

  async function loadAll() {
    await Promise.all([loadSettings(), loadProfiles(), loadRequests()]);
    state.loaded = true;
  }

  function payloadFromForm(form) {
    const data = new FormData(form);
    const payload = {
      bio: String(data.get("bio") || "").trim().slice(0, 4000),
      achievements: String(data.get("achievements") || "").trim().slice(0, 8000),
      sports: String(data.get("sports") || "").split(",").map(value => value.trim()).filter(Boolean).slice(0, 30),
      visibility: data.get("visibility") === "public" ? "public" : "staff",
      portfolio: {
        headline: String(data.get("headline") || "").trim().slice(0, 200),
        stats: String(data.get("stats") || "").trim().slice(0, 2000),
        links: String(data.get("links") || "").trim().slice(0, 2000),
        highlightUrl: String(data.get("highlightUrl") || "").trim().slice(0, 2000),
        academicNote: String(data.get("academicNote") || "").trim().slice(0, 1000)
      }
    };
    return payload;
  }

  function profileForm(profile, options = {}) {
    const p = { ...emptyProfile(profile?.student_email), ...(profile || {}) };
    const portfolio = portfolioFields(p);
    const admin = options.admin === true;
    const parent = options.parent === true;
    return `<form id="${parent ? "athlete-parent-profile-form" : "athlete-profile-form"}" onsubmit="${parent ? "AthleteProfile.saveParentProfile(event)" : "AthleteProfile.saveProfile(event)"}" class="space-y-3">
      <input type="hidden" name="student_email" value="${esc(p.student_email)}" />
      ${admin ? `<div class="grid sm:grid-cols-2 gap-2">
        <label class="text-[10px] font-bold uppercase text-slate-600">Student
          <select name="student_email_select" onchange="AthleteProfile.chooseStudent(this.value)" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
            <option value="">Choose a student</option>
            ${(appState().studentDirectory || []).slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""))).map(student => `<option value="${esc(student.email)}" ${String(student.email).toLowerCase() === String(p.student_email).toLowerCase() ? "selected" : ""}>${esc(student.name || student.email)} · ${esc(student.grade || "No grade")}</option>`).join("")}
          </select>
        </label>
        <label class="text-[10px] font-bold uppercase text-slate-600">Visibility
          <select name="visibility" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
            <option value="staff" ${p.visibility !== "public" ? "selected" : ""}>Staff only</option>
            <option value="public" ${p.visibility === "public" ? "selected" : ""}>Public portfolio</option>
          </select>
        </label>
      </div>` : `<input type="hidden" name="visibility" value="${p.visibility === "public" ? "public" : "staff"}" />`}
      <div class="grid sm:grid-cols-2 gap-2">
        <label class="text-[10px] font-bold uppercase text-slate-600">Sports
          <input name="sports" value="${esc((p.sports || []).join(", "))}" placeholder="Football, Athletics" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
        </label>
        <label class="text-[10px] font-bold uppercase text-slate-600">Portfolio headline
          <input name="headline" maxlength="200" value="${esc(portfolio.headline)}" placeholder="Season highlight or personal motto" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
        </label>
      </div>
      <label class="block text-[10px] font-bold uppercase text-slate-600">Bio
        <textarea name="bio" rows="3" maxlength="4000" placeholder="Short athlete biography" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">${esc(p.bio || "")}</textarea>
      </label>
      <label class="block text-[10px] font-bold uppercase text-slate-600">Achievements
        <textarea name="achievements" rows="3" maxlength="8000" placeholder="Awards, records, personal bests" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">${esc(p.achievements || "")}</textarea>
      </label>
      <div class="grid sm:grid-cols-2 gap-2">
        <label class="text-[10px] font-bold uppercase text-slate-600">Stats / season summary
          <textarea name="stats" rows="2" maxlength="2000" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">${esc(portfolio.stats)}</textarea>
        </label>
        <label class="text-[10px] font-bold uppercase text-slate-600">Links
          <textarea name="links" rows="2" maxlength="2000" placeholder="One URL per line" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">${esc(portfolio.links)}</textarea>
        </label>
      </div>
      <div class="grid sm:grid-cols-2 gap-2">
        <label class="text-[10px] font-bold uppercase text-slate-600">Highlight video URL
          <input name="highlightUrl" type="url" maxlength="2000" value="${esc(portfolio.highlightUrl)}" placeholder="https://..." class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
        </label>
        <label class="text-[10px] font-bold uppercase text-slate-600">Academic / eligibility note
          <input name="academicNote" maxlength="1000" value="${esc(portfolio.academicNote)}" placeholder="Optional public-safe note" class="mt-1 block w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
        </label>
      </div>
      ${p.photo_url ? `<p class="text-[11px] text-slate-500">Current photo: <a href="${esc(p.photo_url)}" target="_blank" rel="noopener" class="font-bold text-christwood-royal underline">open</a></p>` : ""}
      <button type="submit" class="w-full px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">${admin ? "Save athlete profile" : "Submit profile update"}</button>
      ${!admin && state.settings.student_profile_requires_approval !== false ? `<p class="text-[10px] text-slate-500 text-center">The Athletic Director reviews profile changes before they are published.</p>` : ""}
    </form>`;
  }

  function profileCard(profile, options = {}) {
    const portfolio = portfolioFields(profile);
    return `<div class="rounded-xl border border-slate-200 bg-white p-4">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div><div class="font-display text-lg font-bold text-christwood-blue">${esc(profile.student_name || profile.student_email)}</div><div class="text-[11px] text-slate-500">${esc(profile.student_email)}${profile.grade ? ` · Grade ${esc(profile.grade)}` : ""}</div></div>
        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${profile.visibility === "public" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}">${profile.visibility === "public" ? "Public" : "Staff only"}</span>
      </div>
      ${portfolio.headline ? `<p class="mt-2 text-sm font-semibold text-slate-800">${esc(portfolio.headline)}</p>` : ""}
      ${profile.bio ? `<p class="mt-1 text-xs text-slate-600 whitespace-pre-line">${esc(profile.bio)}</p>` : ""}
      ${(profile.sports || []).length ? `<div class="mt-2 flex flex-wrap gap-1">${profile.sports.map(sport => `<span class="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 text-[10px] font-bold">${esc(sport)}</span>`).join("")}</div>` : ""}
      ${profile.achievements ? `<div class="mt-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-900 whitespace-pre-line">${esc(profile.achievements)}</div>` : ""}
      ${portfolio.stats ? `<div class="mt-2 text-[11px] text-slate-600"><span class="font-bold uppercase text-[9px] text-slate-500">Stats</span><div class="whitespace-pre-line">${esc(portfolio.stats)}</div></div>` : ""}
      ${portfolio.highlightUrl ? `<a href="${esc(portfolio.highlightUrl)}" target="_blank" rel="noopener noreferrer" class="mt-2 inline-block text-[11px] font-bold text-christwood-royal underline">Watch highlight ↗</a>` : ""}
      ${options.admin ? `<div class="mt-3 flex flex-wrap gap-2"><button type="button" onclick="AthleteProfile.editProfile('${esc(profile.student_email)}')" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">Edit profile</button></div>` : ""}
    </div>`;
  }

  function renderAdminSection() {
    if (!isAd()) return `<div class="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">Athlete profile controls are available to the Athletic Director.</div>`;
    const s = state.settings;
    const editing = state.editingEmail ? profileFor(state.editingEmail) || emptyProfile(state.editingEmail) : null;
    return `
      <div class="grid lg:grid-cols-2 gap-4">
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Self-service permissions</h3>
          <p class="mt-1 text-[11px] text-slate-500">Choose what students and parents may change. When review is on, changes wait for an AD.</p>
          <form onsubmit="AthleteProfile.saveSettings(event)" class="mt-3 space-y-2 text-xs">
            <label class="flex items-start gap-2"><input type="checkbox" name="profile" ${s.student_profile_updates_enabled !== false ? "checked" : ""} class="mt-0.5 rounded" /> Students and parents can update bio, sports, and profile details.</label>
            <label class="flex items-start gap-2"><input type="checkbox" name="portfolio" ${s.student_portfolio_updates_enabled !== false ? "checked" : ""} class="mt-0.5 rounded" /> Students and parents can update portfolio fields.</label>
            <label class="flex items-start gap-2"><input type="checkbox" name="photo" ${s.student_avatar_updates_enabled !== false ? "checked" : ""} class="mt-0.5 rounded" /> Students can change their own profile photo.</label>
            <label class="flex items-start gap-2"><input type="checkbox" name="approval" ${s.student_profile_requires_approval !== false ? "checked" : ""} class="mt-0.5 rounded" /> Require AD review before a student or parent change is published.</label>
            <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save permissions</button>
          </form>
        </div>
        <div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Pending profile changes</h3>
          <div class="mt-3 space-y-2 max-h-72 overflow-y-auto">
            ${state.requests.length ? state.requests.map(request => {
              const profile = profileFor(request.student_email) || emptyProfile(request.student_email);
              return `<div class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px]">
                <div class="flex flex-wrap items-center justify-between gap-2"><span class="font-bold text-slate-900">${esc(profile.student_name || request.student_email)}</span><span class="text-slate-500">${esc(formatDate(request.created_at))}</span></div>
                <pre class="mt-2 max-h-32 overflow-auto rounded bg-white/70 p-2 text-[10px] text-slate-600 whitespace-pre-wrap">${esc(JSON.stringify(request.payload, null, 2))}</pre>
                <div class="mt-2 flex gap-2"><button type="button" onclick="AthleteProfile.reviewRequest('${esc(request.id)}', 'approved')" class="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold">Approve</button><button type="button" onclick="AthleteProfile.reviewRequest('${esc(request.id)}', 'rejected')" class="px-3 py-1 rounded-lg bg-rose-100 text-rose-700 font-bold">Reject</button></div>
              </div>`;
            }).join("") : `<p class="text-xs text-slate-500">No pending changes.</p>`}
          </div>
        </div>
      </div>
      <div class="mt-4 rounded-xl border border-slate-200 p-4">
        <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">${editing ? "Edit athlete profile" : "Open an athlete profile"}</h3>
        ${editing ? `<div class="mt-3">${profileForm(editing, { admin: true })}</div>` : `<p class="mt-2 text-xs text-slate-500">Choose a student below to edit their profile and portfolio.</p>`}
      </div>
      <div class="mt-4 grid md:grid-cols-2 gap-3">
        ${state.profiles.length ? state.profiles.map(profile => profileCard(profile, { admin: true })).join("") : `<p class="text-xs text-slate-500">No athlete profiles have been created yet.</p>`}
      </div>
    `;
  }

  async function renderAdminPanel(targetId = "opsdesk-profiles") {
    const target = $(targetId);
    if (!target) return;
    target.innerHTML = `<p class="text-sm text-slate-500">Loading athlete profiles...</p>`;
    if (!sb()) {
      target.innerHTML = `<p class="text-sm text-amber-700">The cloud connection is not ready.</p>`;
      return;
    }
    await loadAll();
    target.innerHTML = renderAdminSection();
  }

  function ensureStudentCard() {
    if (!session() || session().role !== "STUDENT") return null;
    const photoCard = $("student-profile-photo-card");
    if (!photoCard) return null;
    let card = $("student-athlete-profile-card");
    if (!card) {
      card = document.createElement("div");
      card.id = "student-athlete-profile-card";
      card.className = "bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm mb-8";
      photoCard.insertAdjacentElement("afterend", card);
    }
    return card;
  }

  async function renderStudentCard() {
    const card = ensureStudentCard();
    if (!card || !sb()) return;
    card.innerHTML = `<p class="text-xs text-slate-500">Loading your athlete profile...</p>`;
    await loadSettings();
    await loadProfiles();
    const profile = profileFor(session()?.email) || emptyProfile(session()?.email);
    const canEdit = state.settings.student_profile_updates_enabled !== false || state.settings.student_portfolio_updates_enabled !== false;
    card.innerHTML = `<div class="flex flex-wrap items-start justify-between gap-3">
      <div><span class="text-xs font-bold uppercase tracking-wider text-christwood-royal">Athlete Portfolio</span><h2 class="font-display text-xl font-bold text-christwood-blue uppercase">My Profile & Portfolio</h2><p class="text-xs text-slate-500 mt-0.5">${canEdit ? "Your Athletic Director controls which parts you can change." : "Profile editing is currently turned off by the Athletic Director."}</p></div>
      ${profile.visibility === "public" ? `<span class="px-2 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">Public portfolio</span>` : ""}
    </div>
    <div class="mt-4">${canEdit ? profileForm(profile) : profileCard(profile)}</div>`;
  }

  async function renderParentCards(students = []) {
    if (!session() || session().role !== "PARENT" || !sb()) return;
    let host = $("parent-athlete-profiles");
    const dashboard = $("parent-dashboard-content");
    if (!dashboard) return;
    if (!host) {
      host = document.createElement("div");
      host.id = "parent-athlete-profiles";
      host.className = "space-y-4";
      dashboard.appendChild(host);
    }
    state.parentStudents = students;
    await loadSettings();
    await loadProfiles();
    const emails = students.map(student => String(student.email || "").toLowerCase()).filter(Boolean);
    let rtp = [];
    if (emails.length) {
      const { data } = await sb().from("csw_return_to_play_cases")
        .select("id,student_email,student_name,stage,doctor_clearance,parent_signoff,coach_ack,status,expected_return,notes")
        .in("student_email", emails)
        .neq("status", "closed")
        .order("created_at", { ascending: false });
      rtp = data || [];
    }
    host.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-2"><div><h3 class="font-display text-xl font-bold text-christwood-blue uppercase">Athlete Portfolios</h3><p class="text-xs text-slate-500 mt-0.5">Update your child's profile when the Athletic Director allows it. Return-to-play sign-off appears here.</p></div></div>
      <div class="mt-4 grid md:grid-cols-2 gap-3">
        ${students.map(student => {
          const profile = profileFor(student.email) || emptyProfile(student.email);
          const caseRow = rtp.find(row => String(row.student_email || "").toLowerCase() === String(student.email || "").toLowerCase());
          const canEdit = state.settings.student_profile_updates_enabled !== false || state.settings.student_portfolio_updates_enabled !== false;
          return `<div class="space-y-2">
            ${canEdit ? `<div class="rounded-xl border border-slate-200 p-3">${profileForm(profile, { parent: true })}</div>` : profileCard(profile)}
            ${caseRow ? `<div class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
              <div class="font-bold uppercase tracking-wide">Return-to-play · Stage ${Number(caseRow.stage) || 0}/5</div>
              <div class="mt-1">Doctor clearance: ${caseRow.doctor_clearance ? "Yes" : "Pending"} · Coach acknowledgment: ${caseRow.coach_ack ? "Yes" : "Pending"}</div>
              ${caseRow.parent_signoff ? `<div class="mt-2 font-bold text-emerald-700">Parent sign-off recorded</div>` : `<button type="button" onclick="AthleteProfile.signRtp('${esc(caseRow.id)}')" class="mt-2 px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold">Sign parent acknowledgment</button>`}
            </div>` : ""}
          </div>`;
        }).join("") || `<p class="text-xs text-slate-500">No linked students.</p>`}
      </div>
    </div>`;
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!sb()) return toast("The cloud connection is unavailable.", "error");
    const form = event.target;
    const email = String(form.elements.student_email?.value || session()?.email || "").toLowerCase();
    const payload = payloadFromForm(form);
    if (!email) return toast("Choose a student first.", "error");
    if (isAd()) {
      const { error } = await sb().from("csw_athlete_profiles").upsert({
        student_email: email,
        student_name: profileFor(email)?.student_name || studentFor(email)?.name || "",
        grade: profileFor(email)?.grade || studentFor(email)?.grade || "",
        ...payload,
        updated_by: session()?.id || null,
        updated_at: new Date().toISOString()
      }, { onConflict: "student_email" });
      if (error) return toast("Could not save the profile: " + error.message, "error");
      toast("Athlete profile saved.", "success");
      state.editingEmail = email;
      await loadProfiles();
      const host = $("opsdesk-profiles");
      if (host) renderAdminPanel();
      return;
    }
    const { data, error } = await sb().rpc("submit_csw_athlete_profile_change", { p_student_email: email, p_payload: payload });
    if (error) return toast("Could not submit the profile update: " + error.message, "error");
    if (data?.status === "pending") toast("Profile update submitted for Athletic Director review.", "success");
    else toast("Profile updated.", "success");
    await renderStudentCard();
  }

  async function saveParentProfile(event) {
    event.preventDefault();
    if (!sb()) return toast("The cloud connection is unavailable.", "error");
    const form = event.target;
    const email = String(form.querySelector('[name="student_email"]')?.value || "").toLowerCase();
    const payload = payloadFromForm(form);
    const { data, error } = await sb().rpc("submit_csw_athlete_profile_change", { p_student_email: email, p_payload: payload });
    if (error) return toast("Could not submit the profile update: " + error.message, "error");
    toast(data?.status === "pending" ? "Update submitted for Athletic Director review." : "Profile updated.", "success");
  }

  async function saveSettings(event) {
    event.preventDefault();
    if (!isAd() || !sb()) return;
    const form = event.target;
    const payload = {
      student_profile_updates_enabled: form.elements.profile.checked,
      student_portfolio_updates_enabled: form.elements.portfolio.checked,
      student_avatar_updates_enabled: form.elements.photo.checked,
      student_profile_requires_approval: form.elements.approval.checked
    };
    const { error } = await sb().from("csw_school_settings").update(payload).eq("id", "primary");
    if (error) return toast("Could not save permissions: " + error.message, "error");
    state.settings = { ...state.settings, ...payload };
    toast("Profile permissions saved.", "success");
    await renderAdminPanel();
  }

  async function reviewRequest(id, status) {
    if (!isAd() || !sb()) return;
    const { error } = await sb().rpc("review_csw_athlete_profile_change", { p_request_id: id, p_status: status, p_review_note: "" });
    if (error) return toast("Could not review the request: " + error.message, "error");
    toast(`Profile change ${status}.`, "success");
    await loadRequests();
    await loadProfiles();
    await renderAdminPanel();
  }

  async function signRtp(id) {
    if (!sb()) return;
    const { error } = await sb().rpc("csw_parent_sign_return_to_play", { p_case_id: id });
    if (error) return toast("Could not sign the return-to-play form: " + error.message, "error");
    toast("Parent acknowledgment signed.", "success");
    await renderParentCards(state.parentStudents || []);
  }

  function editProfile(email) {
    state.editingEmail = String(email || "");
    const target = $("opsdesk-profiles");
    if (target) renderAdminPanel();
  }

  function chooseStudent(email) {
    if (!email) return;
    state.editingEmail = String(email).toLowerCase();
    const target = $("opsdesk-profiles");
    if (target) renderAdminPanel();
  }

  const AthleteProfile = {
    state,
    loadSettings,
    loadProfiles,
    loadRequests,
    renderAdminPanel,
    renderStudentCard,
    renderParentCards,
    saveProfile,
    saveParentProfile,
    saveSettings,
    reviewRequest,
    signRtp,
    editProfile,
    chooseStudent,
    profileFor
  };

  window.AthleteProfile = AthleteProfile;
})();
