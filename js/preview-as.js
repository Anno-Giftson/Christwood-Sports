(function () {
  "use strict";

  const root = typeof window !== "undefined" ? window : globalThis;
  const READ_ONLY_RPC_PREFIXES = ["get_", "list_", "admin_get_"];
  const TABLE_WRITE_METHODS = new Set(["insert", "update", "upsert", "delete"]);
  const STORAGE_WRITE_METHODS = new Set(["upload", "remove", "update", "move", "copy"]);
  const ROLE_LABELS = { COACH: "Coach", STUDENT: "Student", PARENT: "Parent" };

  let originalSession = null;
  let originalClient = null;
  let originalState = null;
  let originalStudentTeamIds = null;
  let originalParentTeamIds = null;
  let originalParentDashboard = null;
  let originalFetch = null;
  let lastBlockedToastAt = 0;

  function $(id) {
    return typeof document !== "undefined" ? document.getElementById(id) : null;
  }

  function getState() {
    return typeof state !== "undefined" ? state : (root.state || {});
  }

  function getSession() {
    return typeof currentSession !== "undefined" ? currentSession : (root.currentSession || null);
  }

  function setSession(session) {
    currentSession = session;
  }

  function clone(value) {
    try {
      return typeof structuredClone === "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
    } catch {
      return JSON.parse(JSON.stringify(value));
    }
  }

  function previewState() {
    return root.cswPreviewState || { active: false, allowWrites: false };
  }

  function isActive() {
    return Boolean(previewState().active);
  }

  function canWrite() {
    return !isActive();
  }

  root.cswPreviewActive = isActive;
  root.cswPreviewCanWrite = canWrite;

  function toast(message, tone = "info") {
    if (typeof root.showToast === "function") root.showToast(message, tone);
  }

  function showBlockedToast() {
    const now = Date.now();
    if (now - lastBlockedToastAt < 2500) return;
    lastBlockedToastAt = now;
    toast("Preview mode is read-only. Changes are not saved.", "info");
  }

  function isReadOnlyRpc(name) {
    const normalized = String(name || "").toLowerCase();
    return READ_ONLY_RPC_PREFIXES.some(prefix => normalized.startsWith(prefix));
  }

  function isBlockedRequest(url, method = "GET") {
    const verb = String(method || "GET").toUpperCase();
    if (verb === "GET" || verb === "HEAD") return false;
    let path = "";
    try {
      path = new URL(String(url || ""), root.location?.href || "https://example.invalid").pathname;
    } catch {
      return false;
    }
    const rpcMatch = path.match(/\/rest\/v1\/rpc\/([^/?#]+)/);
    if (rpcMatch) {
      const name = decodeURIComponent(rpcMatch[1]).toLowerCase();
      return !isReadOnlyRpc(name);
    }
    if (/\/auth\/v1\//.test(path)) return false;
    if (/\/storage\/v1\/object\/(list|sign|public|authenticated)\//.test(path)) return false;
    if (/\/storage\/v1\/object\//.test(path)) return true;
    if (/\/functions\/v1\//.test(path)) return true;
    return /\/rest\/v1\//.test(path);
  }

  function installFetchGuard() {
    if (originalFetch || typeof root.fetch !== "function") return;
    originalFetch = root.fetch.bind(root);
    root.fetch = async function (input, init = {}) {
      if (!isActive()) return originalFetch(input, init);
      const url = typeof input === "string" ? input : (input?.url || "");
      const method = init?.method || input?.method || "GET";
      if (!isBlockedRequest(url, method)) return originalFetch(input, init);
      showBlockedToast();
      const body = JSON.stringify({
        code: "42501",
        message: "Preview mode is read-only. Changes are not saved."
      });
      if (typeof Response === "function") {
        return new Response(body, {
          status: 403,
          statusText: "Forbidden",
          headers: { "Content-Type": "application/json" }
        });
      }
      return Promise.resolve({ ok: false, status: 403, json: async () => JSON.parse(body) });
    };
  }

  function removeFetchGuard() {
    if (!originalFetch) return;
    root.fetch = originalFetch;
    originalFetch = null;
  }

  function blockedError() {
    return {
      code: "42501",
      message: "Preview mode is read-only. Changes are not saved.",
      details: null,
      hint: null
    };
  }

  function blockedQuery() {
    const result = { data: null, error: blockedError(), status: 403, count: null };
    const query = new Proxy({}, {
      get(_target, prop) {
        if (prop === "then") return (onFulfilled, onRejected) => Promise.resolve(result).then(onFulfilled, onRejected);
        if (prop === "catch") return onRejected => Promise.resolve(result).catch(onRejected);
        if (prop === "finally") return onFinally => Promise.resolve(result).finally(onFinally);
        if (prop === "toString") return () => "[preview blocked query]";
        return () => query;
      }
    });
    return query;
  }

  function guardBuilder(builder) {
    if (!builder || (typeof builder !== "object" && typeof builder !== "function")) return builder;
    return new Proxy(builder, {
      get(target, prop) {
        if (TABLE_WRITE_METHODS.has(prop)) {
          return (...args) => {
            if (!canWrite()) {
              showBlockedToast();
              return blockedQuery();
            }
            return guardBuilder(target[prop](...args));
          };
        }
        const value = Reflect.get(target, prop, target);
        if (typeof value !== "function") return value;
        if (prop === "then" || prop === "catch" || prop === "finally") return value.bind(target);
        return (...args) => {
          const result = value.apply(target, args);
          return result && (typeof result === "object" || typeof result === "function")
            ? guardBuilder(result)
            : result;
        };
      }
    });
  }

  function guardBucket(bucket) {
    return new Proxy(bucket, {
      get(target, prop) {
        if (STORAGE_WRITE_METHODS.has(prop)) {
          return (...args) => {
            if (!canWrite()) {
              showBlockedToast();
              return Promise.resolve({ data: null, error: blockedError() });
            }
            return target[prop](...args);
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  }

  function guardStorage(storage) {
    return new Proxy(storage, {
      get(target, prop) {
        if (prop === "from") return bucket => guardBucket(target.from(bucket));
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  }

  function guardFunctions(functions) {
    return new Proxy(functions, {
      get(target, prop) {
        if (prop === "invoke") {
          return (...args) => {
            if (!canWrite()) {
              showBlockedToast();
              return Promise.resolve({ data: null, error: blockedError() });
            }
            return target.invoke(...args);
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  }

  function guardClient(client) {
    return new Proxy(client, {
      get(target, prop) {
        if (prop === "from") return (...args) => guardBuilder(target.from(...args));
        if (prop === "rpc") {
          return (name, params, options) => {
            if (!canWrite() && !isReadOnlyRpc(name)) {
              showBlockedToast();
              return blockedQuery();
            }
            return guardBuilder(target.rpc(name, params, options));
          };
        }
        if (prop === "storage") return guardStorage(target.storage);
        if (prop === "functions") return guardFunctions(target.functions);
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  }

  function installClientGuard() {
    if (originalClient || typeof supabaseClient === "undefined" || !supabaseClient) return;
    originalClient = supabaseClient;
    supabaseClient = guardClient(originalClient);
  }

  function removeClientGuard() {
    if (!originalClient) return;
    supabaseClient = originalClient;
    originalClient = null;
  }

  function teamFor(teamId) {
    return (getState().teams || []).find(team => String(team.id) === String(teamId)) || null;
  }

  function studentsForTeam(teamId) {
    const team = teamFor(teamId);
    if (!team) return [];
    const byEmail = new Map();
    const directory = (getState().studentDirectory || []);
    (team.roster || []).forEach(player => {
      const email = String(player?.email || "").trim().toLowerCase();
      if (!email) return;
      const match = directory.find(student => String(student.email || "").trim().toLowerCase() === email);
      byEmail.set(email, {
        id: match?.id || `preview-student:${email}`,
        name: player.name || match?.name || email,
        email: player.email || match?.email || email,
        grade: player.grade || match?.grade || "",
        teamId: team.id
      });
    });
    directory
      .filter(student => (Array.isArray(student.teamIds) && student.teamIds.includes(team.id)) || student.teamId === team.id)
      .forEach(student => {
        const email = String(student.email || "").trim().toLowerCase();
        if (!email || byEmail.has(email)) return;
        byEmail.set(email, {
          id: student.id || `preview-student:${email}`,
          name: student.name || email,
          email: student.email || email,
          grade: student.grade || "",
          teamId: team.id
        });
      });
    return [...byEmail.values()].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }

  function teamIdsForStudent(email) {
    const lower = String(email || "").trim().toLowerCase();
    if (!lower) return [];
    const validTeamIds = new Set((getState().teams || []).map(team => String(team.id)));
    const ids = new Set();
    (getState().teams || []).forEach(team => {
      if ((team.roster || []).some(player => String(player.email || "").trim().toLowerCase() === lower)) {
        ids.add(String(team.id));
      }
    });
    (getState().studentDirectory || []).forEach(student => {
      if (String(student.email || "").trim().toLowerCase() !== lower) return;
      if (student.teamId) ids.add(String(student.teamId));
      (Array.isArray(student.teamIds) ? student.teamIds : []).forEach(id => {
        if (id) ids.add(String(id));
      });
    });
    return [...ids].filter(id => validTeamIds.has(id));
  }

  function ensureModal() {
    if ($("admin-preview-as-modal")) return;
    document.body.insertAdjacentHTML("beforeend", `
      <div id="admin-preview-as-modal" class="hidden fixed inset-0 z-[140] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
        <div class="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
          <div class="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <span class="text-[11px] font-extrabold uppercase tracking-widest text-violet-700">AD Preview</span>
              <h2 class="font-display text-2xl font-bold text-christwood-blue uppercase mt-1">Preview a portal</h2>
              <p class="text-xs text-slate-500 mt-1">Choose a sport and portal. Preview mode is read-only.</p>
            </div>
            <button type="button" onclick="AdminPreview.close()" aria-label="Close preview settings" class="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 text-xl leading-none">&times;</button>
          </div>
          <div class="space-y-4 pt-4">
            <label class="block text-[11px] font-bold uppercase tracking-wide text-slate-600">Sport
              <select id="admin-preview-sport" onchange="AdminPreview.syncForm()" class="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800"></select>
            </label>
            <label class="block text-[11px] font-bold uppercase tracking-wide text-slate-600">View as
              <select id="admin-preview-role" onchange="AdminPreview.syncForm()" class="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800">
                <option value="COACH">Coach</option>
                <option value="STUDENT">Student-Athlete</option>
                <option value="PARENT">Parent / Guardian</option>
              </select>
            </label>
            <label id="admin-preview-student-wrap" class="block text-[11px] font-bold uppercase tracking-wide text-slate-600">Student
              <select id="admin-preview-student" class="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800"></select>
              <span id="admin-preview-student-note" class="mt-1 block text-[10px] font-normal normal-case tracking-normal text-slate-500"></span>
            </label>
            <p class="text-[11px] text-slate-500">Preview mode swaps your session temporarily and blocks every save. Your AD session is restored when you exit.</p>
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
              <button type="button" onclick="AdminPreview.exit()" class="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50">Exit preview</button>
              <button type="button" onclick="AdminPreview.start()" class="px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-sm font-bold">Start preview</button>
            </div>
          </div>
        </div>
      </div>`);
    $("admin-preview-as-modal")?.addEventListener("click", event => {
      if (event.target.id === "admin-preview-as-modal") close();
    });
  }

  function fillSportOptions() {
    const select = $("admin-preview-sport");
    if (!select) return;
    const current = select.value;
    const teams = [...(getState().teams || [])].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    select.innerHTML = teams.length
      ? teams.map(team => `<option value="${escapeAttr(team.id)}">${escapeHtml(team.name || "Program")}${team.season ? ` · ${escapeHtml(team.season)}` : ""}</option>`).join("")
      : `<option value="">No sports available</option>`;
    if (current && teams.some(team => String(team.id) === current)) select.value = current;
  }

  function fillStudentOptions() {
    const select = $("admin-preview-student");
    const note = $("admin-preview-student-note");
    const teamId = $("admin-preview-sport")?.value || "";
    if (!select) return;
    const current = select.value;
    const students = studentsForTeam(teamId);
    select.innerHTML = students.length
      ? students.map(student => `<option value="${escapeAttr(student.email)}">${escapeHtml(student.name || student.email)}${student.grade ? ` · Grade ${escapeHtml(student.grade)}` : ""}</option>`).join("")
      : `<option value="">No athletes on this roster</option>`;
    if (current && students.some(student => student.email === current)) select.value = current;
    if (note) {
      note.textContent = students.length
        ? `${students.length} athlete${students.length === 1 ? "" : "s"} available for this sport.`
        : "Add athletes in Roster & Player Info before previewing a student or parent.";
    }
  }

  function preferredPreviewTeamId(teams) {
    const valid = new Set((teams || []).map(team => String(team.id)));
    if (typeof activeSportPageId !== "undefined" && activeSportPageId && valid.has(String(activeSportPageId))) {
      return String(activeSportPageId);
    }
    const withRoster = (teams || []).find(team => (team.roster || []).length > 0);
    if (withRoster) return String(withRoster.id);
    const rosterSelect = $("admin-roster-team-selector");
    if (rosterSelect?.value && valid.has(String(rosterSelect.value))) return String(rosterSelect.value);
    return teams?.[0] ? String(teams[0].id) : "";
  }

  function syncForm() {
    const role = $("admin-preview-role")?.value || "COACH";
    const needsStudent = role === "STUDENT";
    $("admin-preview-student-wrap")?.classList.toggle("hidden", !needsStudent);
    if (needsStudent) {
      fillStudentOptions();
    } else {
      const note = $("admin-preview-student-note");
      if (note) note.textContent = role === "PARENT"
        ? "Parent preview uses a sample family so no real student name or contact is shown."
        : "";
    }
  }

  function open() {
    const session = getSession();
    if (!isActive() && session?.role !== "AD") {
      toast("Only the Athletic Director can preview another portal.", "error");
      return;
    }
    ensureModal();
    fillSportOptions();
    if (isActive()) {
      const preview = previewState();
      const sport = $("admin-preview-sport");
      const role = $("admin-preview-role");
      const student = $("admin-preview-student");
      if (sport && preview.teamId) sport.value = preview.teamId;
      if (role && preview.role) role.value = preview.role;
      syncForm();
      if (student && preview.studentEmail) student.value = preview.studentEmail;
    } else {
      const sport = $("admin-preview-sport");
      const teams = [...(getState().teams || [])];
      const preferred = preferredPreviewTeamId(teams);
      if (sport && preferred) sport.value = preferred;
      syncForm();
    }
    $("admin-preview-as-modal")?.classList.remove("hidden");
  }

  function close() {
    $("admin-preview-as-modal")?.classList.add("hidden");
  }

  function selectedStudent(teamId) {
    const email = $("admin-preview-student")?.value || "";
    return studentsForTeam(teamId).find(student => student.email === email) || null;
  }

  function buildSession(role, team, student, studentTeamIds = []) {
    if (role === "STUDENT") {
      return {
        id: student.id,
        role: "STUDENT",
        name: student.name,
        email: student.email,
        grade: student.grade || "",
        assignedTeamIds: studentTeamIds.length ? studentTeamIds : [team.id],
        teamId: team.id,
        mustChangePassword: false,
        preview: true
      };
    }
    if (role === "PARENT") {
      return {
        id: "preview-parent:sample",
        role: "PARENT",
        name: "Preview Parent",
        email: "preview.parent@christwood.local",
        assignedTeamIds: [team.id],
        teamId: team.id,
        mustChangePassword: false,
        preview: true
      };
    }
    return {
      id: `preview-coach:${team.id}`,
      role: "COACH",
      name: team.coach || "Coach Preview",
      email: team.email || "coach.preview@christwood.local",
      assignedTeamIds: [team.id],
      teamId: team.id,
      mustChangePassword: false,
      preview: true
    };
  }

  function buildParentDashboard(team, student) {
    const games = (getState().games || []).filter(game => String(game.teamId) === String(team.id));
    const practices = (getState().practices || []).filter(practice => String(practice.teamId) === String(team.id));
    const forms = (getState().teamForms || []).filter(form => String(form.teamId) === String(team.id));
    return {
      teams: [{ ...team, roster: [] }],
      teamIds: [team.id],
      games,
      practices,
      forms,
      attendance: [],
      students: [{
        id: student.id,
        name: student.name,
        email: student.email,
        grade: student.grade || ""
      }]
    };
  }

  function restoreState() {
    if (!originalState) return;
    const current = getState();
    Object.keys(current).forEach(key => delete current[key]);
    Object.assign(current, clone(originalState));
    current.studentTeamIds = clone(originalStudentTeamIds || []);
    current.parentTeamIds = clone(originalParentTeamIds || []);
  }

  function start(options = {}) {
    const session = getSession();
    if (!isActive() && session?.role !== "AD") {
      toast("Only the Athletic Director can preview another portal.", "error");
      return;
    }
    const teamId = options.teamId || $("admin-preview-sport")?.value || "";
    const role = options.role || $("admin-preview-role")?.value || "COACH";
    const team = teamFor(teamId);
    if (!team) {
      toast("Choose a sport to preview.", "error");
      return;
    }
    let student = options.student || null;
    let studentTeamIds = [];
    if (role === "STUDENT") {
      student = student || selectedStudent(teamId);
      if (!student) {
        toast("Choose an athlete on this roster to preview the student portal.", "error");
        return;
      }
      studentTeamIds = teamIdsForStudent(student.email);
    } else if (role === "PARENT") {
      student = {
        id: "preview-student:sample",
        name: "Sample Athlete",
        email: "sample.athlete@preview.christwood.local",
        grade: "10"
      };
    }
    if (role === "COACH" && root.parent && root.parent !== root) {
      try {
        root.parent.postMessage({
          type: "csw-preview-coach-shell",
          role,
          teamId: team.id,
          teamName: team.name || "",
          coachName: team.coach || "Coach Preview",
          coachEmail: team.email || ""
        }, root.location.origin);
      } catch (error) {}
    }
    if (isActive()) {
      restoreState();
    } else {
      originalSession = getSession();
      originalState = clone(getState());
      originalStudentTeamIds = clone(originalState.studentTeamIds || []);
      originalParentTeamIds = clone(originalState.parentTeamIds || []);
      originalParentDashboard = root.AdvancedFeatures?.state?.parentDashboard || null;
    }

    root.cswPreviewState = {
      active: true,
      allowWrites: false,
      role,
      teamId: team.id,
      studentEmail: student?.email || "",
      studentName: student?.name || "",
      startedAt: Date.now()
    };
    installFetchGuard();
    installClientGuard();

    const stateRef = getState();
    stateRef.studentTeamIds = role === "STUDENT"
      ? (studentTeamIds.length ? studentTeamIds : [team.id])
      : [];
    stateRef.parentTeamIds = role === "PARENT" ? [team.id] : [];
    root.cswPreviewParentDashboard = role === "PARENT" ? buildParentDashboard(team, student) : null;
    root.cswPreviewFamilyChat = role === "PARENT" ? {
      familyId: "preview-family",
      familyName: "Preview Family",
      members: [
        { name: "Preview Parent", email: "preview.parent@christwood.local", role: "PARENT" },
        { name: student.name, email: student.email, role: "STUDENT" }
      ],
      messages: [{
        id: "preview-family-message",
        senderName: "Preview Parent",
        senderEmail: "preview.parent@christwood.local",
        message: "This is a sample family chat. No real student name or contact is shown.",
        createdAt: new Date().toISOString()
      }]
    } : null;
    setSession(buildSession(role, team, student, studentTeamIds));

    close();
    updateBanner();
    if (typeof switchMainView === "function") {
      switchMainView(role === "COACH" ? "admin" : role === "STUDENT" ? "student" : "parent", true);
    }
    if (typeof renderAll === "function") renderAll();
    toast(role === "PARENT"
      ? "Previewing Parent view with a sample family."
      : `Previewing ${ROLE_LABELS[role]} view${student ? ` as ${student.name}` : ""}.`, "success");
  }

  function exit({ silent = false } = {}) {
    if (!isActive()) {
      close();
      return;
    }
    restoreState();
    if (originalSession) setSession(originalSession);
    root.cswPreviewParentDashboard = null;
    root.cswPreviewFamilyChat = null;
    if (root.AdvancedFeatures?.state) {
      root.AdvancedFeatures.state.parentDashboard = originalParentDashboard;
      root.AdvancedFeatures.state.parentDashboardUserId = "";
    }
    root.cswPreviewState = { active: false, allowWrites: false };
    removeClientGuard();
    removeFetchGuard();
    updateBanner();
    close();
    const search = String(root.location?.search || "");
    const returnMatch = search.match(/[?&]previewReturn=([^&]*)/);
    const returnTo = returnMatch ? decodeURIComponent(returnMatch[1]) : "";
    if (!silent && returnTo) {
      root.location.href = returnTo;
      return;
    }
    if (typeof switchMainView === "function") switchMainView("admin", true);
    if (typeof renderAll === "function") renderAll();
    if (!silent) toast("Preview ended. You are back in the AD portal.", "success");
  }

  function updateBanner() {
    if (!isActive()) {
      $("admin-preview-banner")?.classList.add("hidden");
      return;
    }
    let banner = $("admin-preview-banner");
    if (!banner) {
      document.body.insertAdjacentHTML("beforeend", `<div id="admin-preview-banner" class="fixed bottom-4 left-1/2 z-[130] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 rounded-2xl border border-violet-300 bg-white p-3 shadow-2xl"></div>`);
      banner = $("admin-preview-banner");
    }
    const preview = previewState();
    const team = teamFor(preview.teamId);
    const who = preview.studentName || team?.name || "this program";
    banner.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <div class="text-[10px] font-extrabold uppercase tracking-widest text-violet-700">Preview mode</div>
        <div class="text-xs font-bold text-slate-800">${escapeHtml(ROLE_LABELS[preview.role] || "Portal")} view · ${escapeHtml(team?.name || "Sport")}${preview.studentName ? ` · ${escapeHtml(who)}` : ""}</div>
        <div class="text-[10px] text-slate-500">Read-only preview. Changes are discarded when you exit.</div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" onclick="AdminPreview.open()" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50">Change</button>
        <button type="button" onclick="AdminPreview.exit()" class="rounded-lg bg-violet-700 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-violet-800">Exit preview</button>
      </div>
    </div>`;
    banner.classList.remove("hidden");
  }

  function escapeHtml(value) {
    if (typeof root.escapeHtml === "function") return root.escapeHtml(value);
    return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function escapeAttr(value) {
    return escapeHtml(value);
  }

  function autoStartFromQuery() {
    const params = new URLSearchParams(root.location.search || "");
    const role = params.get("previewRole") || "";
    if (!["COACH", "STUDENT", "PARENT"].includes(role)) return false;
    const teamId = params.get("previewTeam") || "";
    if (!teamId || isActive()) return false;
    const session = getSession();
    if (!session || session.role !== "AD") return false;
    if (!(getState().teams || []).some(team => String(team.id) === String(teamId))) return false;
    let student = null;
    if (role === "STUDENT") {
      const email = String(params.get("previewStudent") || "").trim().toLowerCase();
      const students = studentsForTeam(teamId);
      student = students.find(item => String(item.email || "").trim().toLowerCase() === email) || students[0] || null;
      if (!student) return false;
    }
    start({ role, teamId, student });
    return true;
  }

  if (root.location?.search) {
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (autoStartFromQuery() || attempts > 120) clearInterval(timer);
    }, 250);
  }

  root.AdminPreview = {
    open,
    close,
    start,
    exit,
    syncForm,
    isActive,
    canWrite,
    _test: { isBlockedRequest, isReadOnlyRpc, studentsForTeam, teamIdsForStudent, preferredPreviewTeamId, installFetchGuard, removeFetchGuard, installClientGuard, removeClientGuard }
  };
})();
