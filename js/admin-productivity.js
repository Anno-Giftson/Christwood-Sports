// Admin productivity helpers: command palette, data quality, notifications,
// season rollover, and dashboard quick actions.
(function () {
  "use strict";
  const root = typeof window !== "undefined" ? window : globalThis;
  const getState = () => (typeof state !== "undefined" ? state : (root.state || {}));
  const getSession = () => (typeof currentSession !== "undefined" ? currentSession : (root.currentSession || null));
  const getSupabase = () => (typeof supabaseClient !== "undefined" ? supabaseClient : (root.supabaseClient || null));
  const $ = id => (typeof document !== "undefined" ? document.getElementById(id) : null);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const isAd = () => getSession()?.role === "AD";
  const isStaff = () => ["AD", "COACH"].includes(getSession()?.role);

  function normalizeSearchText(value) {
    return String(value ?? "").trim().toLowerCase();
  }

  function scoreMatch(text, query) {
    const haystack = normalizeSearchText(text);
    if (!query) return 0;
    if (haystack === query) return 100;
    if (haystack.startsWith(query)) return 80;
    if (haystack.split(/\s+/).some(word => word.startsWith(query))) return 60;
    return haystack.includes(query) ? 40 : 0;
  }

  function buildPaletteResults(query, options = {}) {
    const q = normalizeSearchText(query);
    const role = options.role || "";
    const ad = role === "AD";
    const groups = Array.isArray(options.groups) ? options.groups : [];
    const meta = options.meta || {};
    const appState = options.state || {};
    const allowedTeamIds = options.allowedTeamIds ? new Set(options.allowedTeamIds) : null;
    const results = [];

    const add = (item, text) => {
      const score = scoreMatch(text, q);
      if (q && !score) return;
      results.push({ ...item, score });
    };

    groups.forEach(group => {
      (group.tabs || []).forEach(tab => {
        const tabMeta = meta[tab];
        if (!tabMeta || (tabMeta.adOnly && !ad)) return;
        add({
          type: "section",
          id: `section:${tab}`,
          title: tabMeta.label,
          subtitle: group.label,
          tab,
          action: "section"
        }, `${tabMeta.label} ${group.label} ${tab}`);
      });
    });

    const actions = [
      { id: "add-contest", title: "Add a contest", subtitle: "Games & Contests", tab: "games", action: "add-contest", adOnly: false },
      { id: "register-student", title: "Register a student", subtitle: "Student Directory", tab: "students", action: "register-student", adOnly: true },
      { id: "send-announcement", title: "Publish an announcement", subtitle: "Announcements", tab: "news", action: "send-announcement", adOnly: true },
      { id: "import-roster", title: "Import a roster spreadsheet", subtitle: "Student Directory", tab: "students", action: "import-roster", adOnly: true },
      { id: "review-forms", title: "Review form responses", subtitle: "Forms", tab: "forms", action: "review-forms", adOnly: false },
      { id: "review-photos", title: "Review photo submissions", subtitle: "Photos", tab: "photos", action: "review-photos", adOnly: false },
      { id: "open-data-quality", title: "Open Data Quality", subtitle: "Find incomplete records", tab: "dataquality", action: "open-data-quality", adOnly: true },
      { id: "open-rollover", title: "Open Season Rollover", subtitle: "Promote, archive, and reset", tab: "rollover", action: "open-rollover", adOnly: true }
    ];
    actions.forEach(action => {
      if (action.adOnly && !ad) return;
      add({ ...action, type: "action", id: `action:${action.id}` }, `${action.title} ${action.subtitle}`);
    });

    if (ad) {
      (appState.studentDirectory || []).forEach(student => {
        add({
          type: "student",
          id: `student:${student.id}`,
          title: student.name || student.email || "Student",
          subtitle: `${student.email || ""}${student.grade ? ` · ${String(student.grade).startsWith("Grade") || ["Graduated", "Archived"].includes(String(student.grade)) ? student.grade : `Grade ${student.grade}`}` : ""}`,
          tab: "students",
          action: "student",
          targetId: student.id,
          email: student.email
        }, `${student.name} ${student.email} ${student.grade}`);
      });
      (appState.staffUsers || []).forEach(staff => {
        add({
          type: "staff",
          id: `staff:${staff.id}`,
          title: staff.name || staff.email || "Staff",
          subtitle: `${staff.email || ""} · ${staff.role || "Staff"}`,
          tab: "staff",
          action: "staff",
          targetId: staff.id
        }, `${staff.name} ${staff.email} ${staff.role}`);
      });
    }

    (appState.teams || []).forEach(team => {
      if (allowedTeamIds && !allowedTeamIds.has(team.id)) return;
      add({
        type: "team",
        id: `team:${team.id}`,
        title: team.name || "Program",
        subtitle: `${team.season || ""}${team.coach ? ` · ${team.coach}` : ""}`,
        tab: "teams",
        action: "team",
        targetId: team.id
      }, `${team.name} ${team.coach} ${team.season}`);
    });

    (appState.games || []).forEach(game => {
      if (allowedTeamIds && !allowedTeamIds.has(game.teamId)) return;
      const team = (appState.teams || []).find(item => item.id === game.teamId);
      add({
        type: "game",
        id: `game:${game.id}`,
        title: `${team?.name || "Team"} ${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "Opponent"}`,
        subtitle: `${game.date || ""}${game.time ? ` · ${game.time}` : ""}${game.status ? ` · ${game.status}` : ""}`,
        tab: "games",
        action: "game",
        targetId: game.id
      }, `${team?.name} ${game.opponent} ${game.date} ${game.status}`);
    });

    if (ad) {
      (options.customPages || []).forEach(page => {
        add({
          type: "page",
          id: `page:${page.id}`,
          title: page.title || "Custom page",
          subtitle: `#page/${page.slug || ""} · ${page.status || "draft"}`,
          tab: "pages",
          action: "page",
          targetId: page.id
        }, `${page.title} ${page.slug} ${page.summary} ${page.status}`);
      });
    }

    results.sort((a, b) => b.score - a.score || String(a.title).localeCompare(String(b.title)));
    return results.slice(0, 40);
  }

  function cssEscape(value) {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(String(value));
    return String(value).replace(/["\\]/g, "\\$&");
  }

  function highlightElement(element) {
    if (!element) return;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    element.classList.add("ring-2", "ring-amber-400", "bg-amber-50");
    setTimeout(() => element.classList.remove("ring-2", "ring-amber-400", "bg-amber-50"), 2600);
  }

  function navigateToTab(tab) {
    if (typeof switchMainView === "function") switchMainView("admin");
    if (tab && typeof switchAdminTab === "function") switchAdminTab(tab);
  }

  // ---------- Command palette ----------
  let paletteModal = null;
  let paletteResults = [];
  let paletteActiveIndex = 0;

  function ensurePalette() {
    if (paletteModal || typeof document === "undefined") return paletteModal;
    const wrapper = document.createElement("div");
    wrapper.id = "admin-command-palette";
    wrapper.className = "fixed inset-0 z-[260] hidden items-start justify-center bg-slate-950/60 p-4 pt-[10vh]";
    wrapper.innerHTML = `
      <div class="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl" role="dialog" aria-modal="true" aria-label="Admin command palette">
        <div class="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
          <span class="text-slate-400">⌘</span>
          <input id="admin-command-input" type="search" autocomplete="off" placeholder="Search sections, students, staff, teams, games, pages, or actions…"
            class="w-full border-0 bg-transparent text-sm outline-none placeholder:text-slate-400" />
          <kbd class="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">Esc</kbd>
        </div>
        <div id="admin-command-results" class="max-h-[55vh] overflow-y-auto p-2"></div>
        <div class="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-[10px] text-slate-500">
          <span>↑↓ navigate · Enter open</span>
          <span>Ctrl/Cmd + K</span>
        </div>
      </div>`;
    document.body.appendChild(wrapper);
    wrapper.addEventListener("mousedown", event => {
      if (event.target === wrapper) closeCommandPalette();
    });
    const input = wrapper.querySelector("#admin-command-input");
    input.addEventListener("input", () => {
      paletteActiveIndex = 0;
      renderCommandPaletteResults(input.value);
    });
    input.addEventListener("keydown", handlePaletteKeydown);
    paletteModal = wrapper;
    return wrapper;
  }

  function openCommandPalette() {
    if (!isStaff()) {
      toast("Sign in as a coach or Athletic Director to use the command palette.", "error");
      return;
    }
    const modal = ensurePalette();
    if (!modal) return;
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    const input = $("admin-command-input");
    if (input) {
      input.value = "";
      paletteActiveIndex = 0;
      setTimeout(() => input.focus(), 0);
    }
    renderCommandPaletteResults("");
  }

  function closeCommandPalette() {
    if (!paletteModal) return;
    paletteModal.classList.add("hidden");
    paletteModal.classList.remove("flex");
  }

  function handlePaletteKeydown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeCommandPalette();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Enter") {
      runPaletteAction(paletteActiveIndex);
      return;
    }
    const delta = event.key === "ArrowDown" ? 1 : -1;
    if (!paletteResults.length) return;
    paletteActiveIndex = (paletteActiveIndex + delta + paletteResults.length) % paletteResults.length;
    renderCommandPaletteResults($("admin-command-input")?.value || "");
  }

  function currentPaletteResults(query) {
    const config = typeof root.getAdminNavConfig === "function"
      ? root.getAdminNavConfig()
      : { groups: [], meta: {} };
    const session = getSession();
    let allowedTeamIds = null;
    if (session?.role === "COACH" && typeof getCoachTeamIds === "function") {
      allowedTeamIds = getCoachTeamIds(session);
    }
    return buildPaletteResults(query, {
      role: session?.role || "",
      groups: config.groups,
      meta: config.meta,
      state: getState(),
      customPages: typeof customPages !== "undefined" ? customPages : [],
      allowedTeamIds
    });
  }

  function renderCommandPaletteResults(query) {
    const container = $("admin-command-results");
    if (!container) return;
    paletteResults = currentPaletteResults(query);
    if (!paletteResults.length) {
      container.innerHTML = `<p class="px-4 py-8 text-center text-sm text-slate-500">No matches found.</p>`;
      return;
    }
    if (paletteActiveIndex >= paletteResults.length) paletteActiveIndex = 0;
    const typeLabel = { section: "Section", action: "Action", student: "Student", staff: "Staff", team: "Program", game: "Contest", page: "Page" };
    container.innerHTML = paletteResults.map((result, index) => `
      <button type="button" data-palette-index="${index}"
        class="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left ${index === paletteActiveIndex ? "bg-sky-50 ring-1 ring-sky-200" : "hover:bg-slate-50"}">
        <span class="min-w-0">
          <span class="block truncate text-sm font-bold text-slate-800">${esc(result.title)}</span>
          <span class="block truncate text-[11px] text-slate-500">${esc(result.subtitle || "")}</span>
        </span>
        <span class="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500">${esc(typeLabel[result.type] || result.type)}</span>
      </button>`).join("");
    container.querySelectorAll("[data-palette-index]").forEach(button => {
      button.addEventListener("click", () => runPaletteAction(Number(button.dataset.paletteIndex)));
    });
    container.querySelector(`[data-palette-index="${paletteActiveIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function runPaletteAction(index) {
    const result = paletteResults[index];
    if (!result) return;
    closeCommandPalette();
    navigateToTab(result.tab);
    setTimeout(() => {
      if (result.action === "add-contest") $("new-game-opponent")?.focus();
      else if (result.action === "register-student") $("new-stu-name")?.focus();
      else if (result.action === "send-announcement") $("news-title")?.focus();
      else if (result.action === "import-roster") $("bulk-stu-csv-input")?.scrollIntoView({ behavior: "smooth", block: "center" });
      else if (result.action === "student") {
        const search = $("student-search");
        if (search) search.value = result.email || result.title || "";
        if (typeof renderStudentDirectoryTable === "function") renderStudentDirectoryTable();
        highlightElement($("admin-students-tbody"));
      } else if (result.action === "staff") {
        highlightElement(document.querySelector(`tr[data-staff-id="${cssEscape(result.targetId)}"]`));
      } else if (result.action === "team") {
        const selector = $("admin-team-selector");
        if (selector) selector.value = result.targetId;
        if (typeof loadAdminTeamEditor === "function") loadAdminTeamEditor();
        highlightElement(selector?.closest(".bg-white") || selector);
      } else if (result.action === "game") {
        highlightElement(document.querySelector(`tr[data-game-id="${cssEscape(result.targetId)}"]`));
      } else if (result.action === "page") {
        highlightElement(document.querySelector(`[data-page-id="${cssEscape(result.targetId)}"]`) ||
          document.querySelector(`[data-ui-action="editCustomPage"][data-page-id="${cssEscape(result.targetId)}"]`));
      }
    }, 80);
  }

  // ---------- Quick actions ----------
  function quickAction(action) {
    if (!isStaff()) return;
    const tabByAction = {
      "add-contest": "games",
      "register-student": "students",
      "send-announcement": "news",
      "import-roster": "students",
      "review-forms": "forms",
      "review-photos": "photos",
      "open-data-quality": "dataquality",
      "open-rollover": "rollover"
    };
    navigateToTab(tabByAction[action]);
    setTimeout(() => {
      if (action === "add-contest") $("new-game-opponent")?.focus();
      else if (action === "register-student") $("new-stu-name")?.focus();
      else if (action === "send-announcement") $("news-title")?.focus();
      else if (action === "import-roster") $("bulk-stu-csv-input")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }

  // ---------- Data quality ----------
  function computeDataQualityIssues(data = {}) {
    const students = Array.isArray(data.students) ? data.students : [];
    const staff = Array.isArray(data.staff) ? data.staff : [];
    const teams = Array.isArray(data.teams) ? data.teams : [];
    const games = Array.isArray(data.games) ? data.games : [];
    const announcements = Array.isArray(data.announcements) ? data.announcements : [];
    const parentProfiles = Array.isArray(data.parentProfiles) ? data.parentProfiles : [];
    const parentLinks = Array.isArray(data.parentLinks) ? data.parentLinks : [];
    const photoSubmissions = Array.isArray(data.photoSubmissions) ? data.photoSubmissions : [];
    const formResponses = Array.isArray(data.formResponses) ? data.formResponses : [];
    const equipment = Array.isArray(data.equipment) ? data.equipment : [];
    const overdueCheckouts = Array.isArray(data.overdueCheckouts) ? data.overdueCheckouts : [];
    const volunteerSignups = Array.isArray(data.volunteerSignups) ? data.volunteerSignups : [];
    const volunteerEvents = Array.isArray(data.volunteerEvents) ? data.volunteerEvents : [];
    const issues = [];
    const add = (id, label, count, tab, detail, severity = "medium") => {
      if (count > 0) issues.push({ id, label, count, tab, detail, severity });
    };

    add("students-missing-email", "Students missing an email", students.filter(s => !String(s.email || "").trim()).length, "students", "Profiles without an email cannot receive password recovery.", "high");
    add("students-missing-grade", "Students missing a grade", students.filter(s => !String(s.grade || "").trim()).length, "students", "Set a grade so promotions and grade filters work.", "high");
    const duplicateStudents = duplicateEmailCount(students);
    add("duplicate-student-emails", "Duplicate student emails", duplicateStudents, "students", "The same email appears on more than one student profile.", "high");
    add("staff-missing-phone", "Staff missing a phone number", staff.filter(s => ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(s.role) && !String(s.phone || "").trim()).length, "staff", "Coaches, nurses, and ADs should have a contact phone on file.", "medium");
    const duplicateStaff = duplicateEmailCount(staff);
    add("duplicate-staff-emails", "Duplicate staff emails", duplicateStaff, "staff", "The same email appears on more than one staff account.", "high");
    add("teams-missing-coach", "Programs without a head coach", teams.filter(t => !String(t.coach || "").trim()).length, "teams", "Add a coach name or assign a staff account.", "medium");
    add("teams-empty-roster", "Programs with an empty roster", teams.filter(t => !Array.isArray(t.roster) || t.roster.length === 0).length, "teams", "Empty rosters cannot be used for attendance or game-day check-in.", "medium");
    const studentEmails = new Set(students.map(s => normalizeSearchText(s.email)).filter(Boolean));
    const rosterEmails = new Set();
    teams.forEach(team => (team.roster || []).forEach(entry => {
      const email = normalizeSearchText(entry.email);
      if (email) rosterEmails.add(email);
    }));
    const rosterWithoutAccount = [...rosterEmails].filter(email => !studentEmails.has(email)).length;
    add("roster-without-account", "Roster names without a student account", rosterWithoutAccount, "students", "These roster emails have no matching student profile.", "medium");
    add("games-missing-time", "Contests missing a start time", games.filter(g => !String(g.time || "").trim()).length, "games", "Add a time so families see the correct start time.", "low");
    const now = new Date();
    const expired = announcements.filter(item => {
      if (typeof isAnnouncementExpired === "function") return isAnnouncementExpired(item, now);
      const value = item.expiresAt || item.expires_at;
      return value && new Date(value) < now;
    }).length;
    add("expired-announcements", "Expired announcements still stored", expired, "news", "Expired items no longer show publicly but can be cleaned up.", "low");
    const linkedParents = new Set(parentLinks.map(link => link.parent_id).filter(Boolean));
    add("parents-without-links", "Parent accounts without student links", parentProfiles.filter(parent => !linkedParents.has(parent.id)).length, "parents", "These parents can sign in but cannot see a student.", "medium");
    add("pending-photos", "Photo submissions waiting for review", photoSubmissions.filter(photo => (photo.status || "pending") === "pending").length, "photos", "Review or reject pending family photo submissions.", "medium");
    add("open-form-responses", "Form responses waiting for review", formResponses.filter(response => !response.status || ["new", "in_review"].includes(response.status)).length, "forms", "Open responses need a decision or follow-up.", "medium");
    add("low-stock-equipment", "Equipment at or below its low-stock threshold", equipment.filter(item => Number(item.min_quantity || 0) > 0 && Number(item.quantity || 0) <= Number(item.min_quantity || 0) && item.status !== "retired").length, "teamops", "Reorder or reassign equipment before the next contest.", "medium");
    add("overdue-equipment", "Equipment checkouts past due", overdueCheckouts.length, "teamops", "Send reminders or mark the items returned.", "high");
    const eventDateById = new Map(volunteerEvents.map(event => [event.id, event.event_date]));
    const today = new Date().toISOString().slice(0, 10);
    const staleVolunteerSignups = volunteerSignups.filter(signup => {
      const eventDate = eventDateById.get(signup.event_id);
      return signup.status !== "declined" && !signup.completed_at && eventDate && eventDate < today;
    }).length;
    add("volunteer-hours-missing", "Past volunteer shifts without hours logged", staleVolunteerSignups, "volunteers", "Log hours or mark the volunteer as not completed.", "medium");
    return issues;
  }

  function duplicateEmailCount(rows) {
    const counts = new Map();
    rows.forEach(row => {
      const email = normalizeSearchText(row.email);
      if (email) counts.set(email, (counts.get(email) || 0) + 1);
    });
    return [...counts.values()].filter(count => count > 1).length;
  }

  async function loadDataQualityData() {
    const appState = getState();
    const sb = getSupabase();
    const formResponses = (appState.teamForms || []).flatMap(form =>
      (form.responses || []).map(response => ({ ...response, formTitle: form.title || "Form" }))
    );
    let parentProfiles = [];
    let parentLinks = [];
    let photoSubmissions = [];
    let equipment = [];
    let overdueCheckouts = [];
    let volunteerSignups = [];
    let volunteerEvents = [];
    if (sb) {
      const [profilesResult, linksResult, photosResult, equipmentResult, checkoutsResult, signupsResult, eventsResult] = await Promise.all([
        sb.from("csw_parent_profiles").select("id,email,full_name").limit(500),
        sb.from("csw_parent_links").select("parent_id,student_email").limit(1000),
        sb.from("csw_photo_submissions").select("id,status,team_id").limit(500),
        sb.from("csw_equipment").select("id,name,quantity,min_quantity,status,team_id").limit(500),
        sb.from("csw_equipment_checkouts").select("id,due_at,returned_at,equipment_id,team_id").is("returned_at", null).lt("due_at", new Date().toISOString()).limit(500),
        sb.from("csw_volunteer_signups").select("id,event_id,status,completed_at,team_id").limit(1000),
        sb.from("csw_volunteer_events").select("id,event_date,team_id").limit(500)
      ]);
      parentProfiles = profilesResult.data || [];
      parentLinks = linksResult.data || [];
      photoSubmissions = photosResult.data || [];
      equipment = equipmentResult.data || [];
      overdueCheckouts = checkoutsResult.data || [];
      volunteerSignups = signupsResult.data || [];
      volunteerEvents = eventsResult.data || [];
    }
    return {
      students: appState.studentDirectory || [],
      staff: appState.staffUsers || [],
      teams: appState.teams || [],
      games: appState.games || [],
      announcements: appState.announcements || [],
      parentProfiles,
      parentLinks,
      photoSubmissions,
      equipment,
      overdueCheckouts,
      volunteerSignups,
      volunteerEvents,
      formResponses
    };
  }

  let lastDataQualityIssues = [];

  async function renderDataQualityPanel() {
    const target = $("admin-panel-dataquality");
    if (!target || !isAd()) return;
    target.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm"><p class="text-sm text-slate-500">Checking records…</p></div>`;
    const data = await loadDataQualityData();
    lastDataQualityIssues = computeDataQualityIssues(data);
    const high = lastDataQualityIssues.filter(issue => issue.severity === "high");
    const medium = lastDataQualityIssues.filter(issue => issue.severity === "medium");
    const low = lastDataQualityIssues.filter(issue => issue.severity === "low");
    const section = (title, issues, tone) => issues.length ? `
      <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">${esc(title)}</h3>
        <div class="space-y-2">
          ${issues.map(issue => `
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
              <div>
                <div class="text-sm font-bold text-slate-800">${esc(issue.label)} <span class="ml-1 rounded-full ${tone} px-2 py-0.5 text-[11px] font-bold">${issue.count}</span></div>
                <div class="text-[11px] text-slate-500 mt-0.5">${esc(issue.detail)}</div>
              </div>
              <button type="button" onclick="AdminProductivity.openIssue('${esc(issue.tab)}')" class="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold text-slate-700">Open</button>
            </div>`).join("")}
        </div>
      </div>` : "";
    target.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Data Quality Center</h2>
            <p class="text-xs text-slate-500 mt-1">Find incomplete profiles, duplicate emails, empty rosters, and review queues before they cause problems.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" onclick="AdminProductivity.exportDataQualityCsv()" class="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700">Export Report</button>
            <button type="button" onclick="AdminProductivity.renderDataQualityPanel()" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-xs font-bold">Refresh</button>
          </div>
        </div>
        <div class="mt-4 grid sm:grid-cols-3 gap-3">
          <div class="rounded-xl bg-rose-50 border border-rose-200 p-3"><div class="text-2xl font-display font-bold text-rose-700">${high.reduce((sum, issue) => sum + issue.count, 0)}</div><div class="text-[11px] font-bold uppercase text-rose-700">High priority records</div></div>
          <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-display font-bold text-amber-700">${medium.reduce((sum, issue) => sum + issue.count, 0)}</div><div class="text-[11px] font-bold uppercase text-amber-700">Medium priority records</div></div>
          <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-display font-bold text-christwood-blue">${low.reduce((sum, issue) => sum + issue.count, 0)}</div><div class="text-[11px] font-bold uppercase text-christwood-blue">Low priority records</div></div>
        </div>
      </div>
      ${lastDataQualityIssues.length ? section("High Priority", high, "bg-rose-100 text-rose-700") + section("Medium Priority", medium, "bg-amber-100 text-amber-800") + section("Low Priority", low, "bg-sky-100 text-christwood-blue") : `<div class="bg-emerald-50 rounded-2xl border border-emerald-200 p-6 text-sm font-semibold text-emerald-800">No data quality issues found. The records look clean.</div>`}`;
  }

  function openIssue(tab) {
    if (tab) navigateToTab(tab);
  }

  function exportDataQualityCsv() {
    if (!lastDataQualityIssues.length) return toast("There are no data quality issues to export.", "info");
    downloadCsv("christwood-data-quality.csv", [
      ["Issue", "Count", "Severity", "Section", "Detail"],
      ...lastDataQualityIssues.map(issue => [issue.label, issue.count, issue.severity, issue.tab, issue.detail])
    ]);
  }

  // ---------- Notification center ----------
  let lastNotificationRows = [];
  const NOTIFICATION_CENTER_LOG_COLLAPSED_KEY = "christwood_notification_center_log_collapsed";

  function setNotificationCenterLogCollapsed(collapsed, persist = true) {
    const body = $("notification-center-log-body");
    const button = $("notification-center-log-toggle");
    if (!body || !button) return;
    body.classList.toggle("hidden", collapsed);
    button.textContent = collapsed ? "Expand" : "Collapse";
    button.setAttribute("aria-expanded", String(!collapsed));
    if (persist) {
      try {
        localStorage.setItem(NOTIFICATION_CENTER_LOG_COLLAPSED_KEY, collapsed ? "1" : "0");
      } catch {
        // Storage can be unavailable in private browsing; keep the in-memory state.
      }
    }
  }

  function restoreNotificationCenterLogState() {
    let collapsed = false;
    try {
      collapsed = localStorage.getItem(NOTIFICATION_CENTER_LOG_COLLAPSED_KEY) === "1";
    } catch {
      collapsed = false;
    }
    setNotificationCenterLogCollapsed(collapsed, false);
  }

  function toggleNotificationCenterLog(expand) {
    const body = $("notification-center-log-body");
    if (!body) return;
    const collapsed = typeof expand === "boolean" ? !expand : !body.classList.contains("hidden");
    setNotificationCenterLogCollapsed(collapsed);
  }

  function filteredNotificationRows() {
    const channel = normalizeSearchText($("notification-channel-filter")?.value || "");
    const status = $("notification-status-filter")?.value || "all";
    return (getState().notificationLogs || []).filter(log => {
      if (channel && !normalizeSearchText(log.channel).includes(channel)) return false;
      if (status !== "all" && (log.status || "accepted") !== status) return false;
      return true;
    });
  }

  function renderNotificationTable() {
    const target = $("admin-notification-center-table");
    if (!target) return;
    lastNotificationRows = filteredNotificationRows();
    if (!lastNotificationRows.length) {
      target.innerHTML = `<p class="text-xs text-slate-500">No notification attempts match the current filters.</p>`;
      return;
    }
    const formatTime = value => typeof formatStorageDate === "function" ? formatStorageDate(value) : new Date(value).toLocaleString();
    target.innerHTML = `<div class="overflow-x-auto"><table class="w-full text-left text-xs">
      <thead><tr class="border-b border-slate-200 text-[10px] uppercase text-slate-500"><th class="py-1.5 pr-2">Time</th><th class="py-1.5 pr-2">Channel</th><th class="py-1.5 pr-2">Action</th><th class="py-1.5 pr-2">Recipients</th><th class="py-1.5 pr-2">Status</th><th class="py-1.5">Detail</th></tr></thead>
      <tbody>${lastNotificationRows.slice(0, 100).map(log => `<tr class="border-b border-slate-100 align-top">
        <td class="py-2 pr-2 whitespace-nowrap">${esc(formatTime(log.at))}</td>
        <td class="py-2 pr-2">${esc(log.channel || "")}</td>
        <td class="py-2 pr-2">${esc(log.action || "")}</td>
        <td class="py-2 pr-2">${esc(log.recipientCount || 0)}</td>
        <td class="py-2 pr-2"><span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${log.status === "failed" ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-800"}">${esc(log.status || "accepted")}</span></td>
        <td class="py-2 text-slate-500 break-words">${esc(log.message || "")}</td>
      </tr>`).join("")}</tbody></table></div>`;
  }

  async function renderNotificationCenter() {
    const target = $("admin-panel-notifications");
    if (!target || !isAd()) return;
    const appState = getState();
    const sb = getSupabase();
    let pendingPhotos = 0;
    if (sb) {
      const { count } = await sb.from("csw_photo_submissions").select("id", { count: "exact", head: true }).eq("status", "pending");
      pendingPhotos = count || 0;
    }
    const formResponses = (appState.teamForms || []).flatMap(form => form.responses || []);
    const openForms = formResponses.filter(response => !response.status || ["new", "in_review"].includes(response.status)).length;
    const scheduleChanges = (appState.games || []).filter(game => ["Postponed", "Cancelled"].includes(game.status));
    const failedLogs = (appState.notificationLogs || []).filter(log => log.status === "failed");
    const channels = [...new Set((appState.notificationLogs || []).map(log => log.channel).filter(Boolean))].sort();
    target.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Notification Center</h2>
            <p class="text-xs text-slate-500 mt-1">Delivery history, review queues, and schedule changes in one place. Delivery is not guaranteed.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" onclick="AdminProductivity.retryFailedNotifications()" ${failedLogs.length ? "" : "disabled"} class="px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold disabled:opacity-40">Retry failed (${failedLogs.length})</button>
            <button type="button" onclick="AdminProductivity.renderNotificationCenter()" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-xs font-bold">Refresh</button>
          </div>
        </div>
        <div class="mt-4 grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <button type="button" onclick="AdminProductivity.openIssue('photos')" class="text-left rounded-xl bg-amber-50 border border-amber-200 p-4"><div class="text-2xl font-display font-bold text-amber-700">${pendingPhotos}</div><div class="text-[11px] font-bold uppercase text-amber-700">Photos awaiting review</div></button>
          <button type="button" onclick="AdminProductivity.openIssue('forms')" class="text-left rounded-xl bg-sky-50 border border-sky-200 p-4"><div class="text-2xl font-display font-bold text-christwood-blue">${openForms}</div><div class="text-[11px] font-bold uppercase text-christwood-blue">Open form responses</div></button>
          <button type="button" onclick="AdminProductivity.openIssue('games')" class="text-left rounded-xl bg-rose-50 border border-rose-200 p-4"><div class="text-2xl font-display font-bold text-rose-700">${scheduleChanges.length}</div><div class="text-[11px] font-bold uppercase text-rose-700">Postponed or cancelled</div></button>
          <button type="button" onclick="AdminProductivity.openIssue('dashboard')" class="text-left rounded-xl bg-slate-50 border border-slate-200 p-4"><div class="text-2xl font-display font-bold text-slate-700">${failedLogs.length}</div><div class="text-[11px] font-bold uppercase text-slate-600">Failed deliveries</div></button>
        </div>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div class="flex flex-wrap items-end justify-between gap-3 mb-3">
          <div>
            <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Delivery Log</h3>
            <p class="text-xs text-slate-500 mt-1">Filter by channel or status, then export the visible rows.</p>
          </div>
          <div class="flex flex-wrap items-end gap-2">
            <label class="text-[11px] font-bold uppercase text-slate-600">Channel
              <input id="notification-channel-filter" type="search" oninput="AdminProductivity.renderNotificationTable()" list="notification-channel-options" placeholder="All channels" class="block mt-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-normal" />
              <datalist id="notification-channel-options">${channels.map(channel => `<option value="${esc(channel)}"></option>`).join("")}</datalist>
            </label>
            <label class="text-[11px] font-bold uppercase text-slate-600">Status
              <select id="notification-status-filter" onchange="AdminProductivity.renderNotificationTable()" class="block mt-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-normal">
                <option value="all">All statuses</option><option value="accepted">Accepted</option><option value="failed">Failed</option>
              </select>
            </label>
            <button type="button" id="notification-center-log-toggle" onclick="AdminProductivity.toggleNotificationCenterLog()" aria-expanded="true" aria-controls="notification-center-log-body" class="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700">Collapse</button>
            <button type="button" onclick="AdminProductivity.exportNotificationLogCsv()" class="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700">Export CSV</button>
          </div>
        </div>
        <div id="notification-center-log-body">
          <div id="admin-notification-center-table"></div>
        </div>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mb-3">Schedule Changes</h3>
        <div class="space-y-2">
          ${scheduleChanges.length ? scheduleChanges.slice(0, 20).map(game => {
            const team = (appState.teams || []).find(item => item.id === game.teamId);
            return `<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
              <div><div class="text-sm font-bold text-slate-800">${esc(team?.name || "Team")} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent || "Opponent")}</div><div class="text-[11px] text-slate-500">${esc(game.date || "")} · ${esc(game.time || "Time TBD")}</div></div>
              <span class="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">${esc(game.status)}</span>
            </div>`;
          }).join("") : `<p class="text-xs text-slate-500">No postponed or cancelled contests.</p>`}
        </div>
      </div>`;
    renderNotificationTable();
    restoreNotificationCenterLogState();
  }

  function exportNotificationLogCsv() {
    if (!lastNotificationRows.length) return toast("There are no notification log rows to export.", "info");
    downloadCsv("christwood-notification-log.csv", [
      ["Time", "Channel", "Action", "Recipients", "Status", "Detail"],
      ...lastNotificationRows.map(log => [log.at, log.channel, log.action, log.recipientCount, log.status, log.message])
    ]);
  }

  async function retryFailedNotifications() {
    if (typeof isAd === "function" && !isAd()) return toast("Only an Athletic Director can retry notifications.", "error");
    const failed = (getState().notificationLogs || []).filter(log => log.status === "failed");
    if (!failed.length) return toast("There are no failed notifications to retry.", "info");
    if (typeof window.retryNotificationLog !== "function") return toast("Retry is not available in this browser session.", "error");
    if (!(await appConfirm({
      title: "Retry failed notifications?",
      message: `Retry ${failed.length} failed delivery attempt${failed.length === 1 ? "" : "s"}? Attempts without saved retry details are skipped.`,
      confirmLabel: "Retry Failed",
      tone: "primary",
      icon: "↻"
    }))) return;
    let retried = 0;
    let skipped = 0;
    let failedAgain = 0;
    for (const log of failed) {
      const result = await window.retryNotificationLog(log.id);
      if (result === null) skipped += 1;
      else if (result) retried += 1;
      else failedAgain += 1;
    }
    await renderNotificationCenter();
    if (typeof renderAdminDashboard === "function") renderAdminDashboard();
    const details = [
      `${retried} retried`,
      failedAgain ? `${failedAgain} still failing` : "",
      skipped ? `${skipped} skipped (no retry details)` : ""
    ].filter(Boolean).join(", ");
    toast(`Notification retry finished: ${details}.`, retried ? "success" : "info");
  }

  // ---------- Season rollover ----------
  function renderRolloverPanel() {
    const target = $("admin-panel-rollover");
    if (!target || !isAd()) return;
    const appState = getState();
    const students = appState.studentDirectory || [];
    const gradeCounts = ["9", "10", "11", "12"].map(grade => [grade, students.filter(student => String(student.grade) === grade).length]);
    const graduated = students.filter(student => String(student.grade) === "Graduated").length;
    const seasons = typeof getSeasonList === "function" ? getSeasonList() : [];
    const season = $("rollover-season")?.value || seasons[0]?.name || "Fall";
    const seasonTeamCount = (appState.teams || []).filter(team => team.season === season).length;
    const year = $("rollover-year")?.value || (typeof currentAcademicYear === "function" ? currentAcademicYear() : "");
    target.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Season Rollover</h2>
            <p class="text-xs text-slate-500 mt-1">Run the end-of-season steps in one guided pass. Each step is optional; the portal asks for your AD password once.</p>
          </div>
          <button type="button" onclick="AdminProductivity.renderRolloverPanel()" class="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700">Refresh Counts</button>
        </div>
        <div class="mt-4 grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
          ${gradeCounts.map(([grade, count]) => `<div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="text-xl font-display font-bold text-slate-800">${count}</div><div class="text-[11px] font-bold uppercase text-slate-500">Grade ${grade}</div></div>`).join("")}
          <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-xl font-display font-bold text-amber-700">${graduated}</div><div class="text-[11px] font-bold uppercase text-amber-700">Graduated</div></div>
        </div>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-3">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Choose Steps</h3>
        <label class="flex items-start gap-3 rounded-xl border border-slate-200 p-3"><input id="rollover-step-promote" type="checkbox" class="mt-1 rounded" /><span><span class="block text-sm font-bold text-slate-800">Promote all students</span><span class="block text-[11px] text-slate-500">Grades 9–11 move up one grade; Grade 12 becomes Graduated.</span></span></label>
        <label class="flex items-start gap-3 rounded-xl border border-slate-200 p-3"><input id="rollover-step-archive-graduated" type="checkbox" class="mt-1 rounded" /><span><span class="block text-sm font-bold text-slate-800">Archive graduated students</span><span class="block text-[11px] text-slate-500">Keep profiles and history while blocking sign-in. ${graduated} account(s) are currently Graduated.</span></span></label>
        <div class="rounded-xl border border-slate-200 p-3">
          <label class="flex items-start gap-3"><input id="rollover-step-archive-season" type="checkbox" class="mt-1 rounded" /><span><span class="block text-sm font-bold text-slate-800">Archive a completed sports season</span><span class="block text-[11px] text-slate-500">Saves every program in the selected season for the academic year.</span></span></label>
          <div class="grid sm:grid-cols-2 gap-2 mt-3 ml-7">
            <label class="text-[11px] font-bold uppercase text-slate-600">Season
              <select id="rollover-season" class="block mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-normal">${seasons.map(item => `<option value="${esc(item.name)}" ${item.name === season ? "selected" : ""}>${esc(item.name)}</option>`).join("")}</select>
            </label>
            <label class="text-[11px] font-bold uppercase text-slate-600">Academic year
              <input id="rollover-year" type="text" value="${esc(year)}" placeholder="2026-2027" pattern="[0-9]{4}-[0-9]{4}" class="block mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-normal" />
            </label>
          </div>
          <p class="text-[11px] text-slate-500 mt-2 ml-7">${seasonTeamCount} program(s) currently use the selected season.</p>
        </div>
        <label class="flex items-start gap-3 rounded-xl border border-slate-200 p-3"><input id="rollover-step-archive-chat" type="checkbox" class="mt-1 rounded" /><span><span class="block text-sm font-bold text-slate-800">Archive chat history</span><span class="block text-[11px] text-slate-500">Create a private AD-only snapshot of non-direct team and group messages for the selected season and year.</span></span></label>
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2">
          <button type="button" onclick="exportPortalBackup()" class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold">Download Data Backup First</button>
          <button type="button" onclick="AdminProductivity.runRollover()" class="px-5 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-sm font-bold">Run Selected Steps</button>
        </div>
        <p class="text-[11px] text-slate-500">The rollover does not delete students, teams, or messages. Deletion stays in the Student Directory and Archives tools.</p>
      </div>`;
  }

  async function runRollover() {
    if (!isAd()) return toast("Only an Athletic Director can run the season rollover.", "error");
    const promote = $("rollover-step-promote")?.checked;
    const archiveGraduated = $("rollover-step-archive-graduated")?.checked;
    const archiveSeason = $("rollover-step-archive-season")?.checked;
    const archiveChat = $("rollover-step-archive-chat")?.checked;
    if (!promote && !archiveGraduated && !archiveSeason && !archiveChat) {
      return toast("Choose at least one rollover step.", "error");
    }
    const season = $("rollover-season")?.value || "Fall";
    const chatSeason = ["Fall", "Winter", "Spring"].includes(season) ? season : "";
    const year = String($("rollover-year")?.value || "").trim();
    if ((archiveSeason || archiveChat) && !/^\d{4}-\d{4}$/.test(year)) {
      return toast("Enter the academic year in YYYY-YYYY format.", "error");
    }
    const appState = getState();
    const seasonTeams = (appState.teams || []).filter(team => team.season === season);
    if (archiveSeason && !seasonTeams.length) {
      return toast(`No programs use ${season} right now.`, "info");
    }
    const summary = [
      promote ? "promote all students" : "",
      archiveGraduated ? "archive graduated students" : "",
      archiveSeason ? `archive ${seasonTeams.length} ${season} program(s) for ${year}` : "",
      archiveChat ? `archive chat history for ${season} ${year}` : ""
    ].filter(Boolean).join(", ");
    if (!(await requireAdPassword({
      title: "Run the season rollover?",
      message: `This will ${summary}. You can review the results after each step.`,
      confirmLabel: "Run Rollover",
      tone: "warning"
    }))) return;

    const results = [];
    if (promote) {
      const result = await promoteStudentGrades({ skipConfirm: true });
      results.push(`Promoted ${result?.updated || 0} student(s)${result?.failures?.length ? ` (${result.failures.length} failed)` : ""}.`);
    }
    if (archiveGraduated) {
      const result = await archiveAllGraduatedStudents({ skipConfirm: true });
      results.push(`Archived ${result?.archived || 0} graduated account(s).`);
    }
    if (archiveSeason) {
      const archived = await archiveTeams(seasonTeams, year, null);
      results.push(archived ? `Archived ${seasonTeams.length} ${season} program(s).` : "Season archive did not complete.");
    }
    if (archiveChat) {
      const sb = getSupabase();
      if (!sb) {
        results.push("Chat archive skipped because the portal is offline.");
      } else if (!chatSeason) {
        results.push("Chat archive skipped because custom seasons do not have a fixed date range.");
      } else {
        const { data, error } = await sb.rpc("admin_archive_chat_period", { p_academic_year: year, p_season: chatSeason });
        results.push(error ? `Chat archive failed: ${error.message}` : `Archived ${data?.archives || 0} chat conversation(s) and ${data?.messages || 0} message(s).`);
      }
    }
    toast(results.join(" "), "success");
    renderRolloverPanel();
    if (typeof renderAdminDashboard === "function") renderAdminDashboard();
  }

  // ---------- CSV helpers ----------
  function csvCell(value) {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function downloadCsv(filename, rows) {
    const text = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    if (typeof downloadTextFile === "function") {
      downloadTextFile(filename, text, "text/csv;charset=utf-8");
      return;
    }
    if (typeof document === "undefined") return;
    const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  const API = {
    normalizeSearchText,
    scoreMatch,
    buildPaletteResults,
    computeDataQualityIssues,
    openCommandPalette,
    closeCommandPalette,
    quickAction,
    openIssue,
    renderDataQualityPanel,
    exportDataQualityCsv,
    renderNotificationCenter,
    renderNotificationTable,
    toggleNotificationCenterLog,
    exportNotificationLogCsv,
    retryFailedNotifications,
    renderRolloverPanel,
    runRollover
  };
  root.AdminProductivity = API;

  if (typeof document !== "undefined") {
    document.addEventListener("keydown", event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (paletteModal && !paletteModal.classList.contains("hidden")) closeCommandPalette();
        else openCommandPalette();
      }
    });
  }
})();
