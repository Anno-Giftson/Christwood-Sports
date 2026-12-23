    const privateRosterNotes = new Map();
    const rosterNoteDrafts = new Map();
    const privateAttendanceNotes = new Map();
    let privateNotesLoadedForUser = null;
    let privateNotesLoadingForUser = null;
    let privateNotesLoadRequest = 0;
    let storageCleanupScan = null;
    let storageCleanupBusy = false;
    const selectedStudentIds = new Set();
    let adminNavQuery = "";
    const STUDENT_DEMOTION_TARGETS = { "10": "9", "11": "10", "12": "11", "Graduated": "12" };

    const ADMIN_NAV_GROUPS = [
      { id: "overview", label: "Overview", tabs: ["today", "dashboard", "notifications"] },
      { id: "people", label: "People", tabs: ["students", "staff", "staffdirectory", "administration", "parents", "progress", "volunteers", "safety", "nurse", "compliance", "supervisor", "certifications", "alumni", "privacy"] },
      { id: "programs", label: "Programs & Teams", tabs: ["teams", "sportpages", "rosters", "bigevents", "tryouts", "matchprep", "awards", "recruiting", "film"] },
      { id: "schedule", label: "Schedule & Game Day", tabs: ["games", "practices", "attendance", "gameday", "gamedaylive", "excusals", "operations", "safetyops", "gatepass", "officials"] },
      { id: "content", label: "Content", tabs: ["news", "pages", "media", "photos", "forms"] },
      { id: "administration", label: "Administration", tabs: ["opsdesk", "facilities", "archives", "schoolsettings", "access", "sis", "dataquality", "rollover", "analytics", "budget", "publictools", "reports"] }
    ];

    const ADMIN_TAB_META = {
      newtab: { label: "New tab", adOnly: false, hidden: true },
      today: { label: "Today", adOnly: false, roles: ["AD", "COACH"] },
      reports: { label: "Season Reports", adOnly: true, roles: ["AD"] },
      privacy: { label: "Consent & Privacy", adOnly: false, roles: ["AD", "COACH"] },
      dashboard: { label: "Dashboard", adOnly: true },
      notifications: { label: "Notification Center", adOnly: true },
      dataquality: { label: "Data Quality", adOnly: true },
      rollover: { label: "Season Rollover", adOnly: true },
      students: { label: "Student Directory", adOnly: false, roles: ["AD", "COACH"] },
      staff: { label: "Staff Accounts", adOnly: true },
      staffdirectory: { label: "Staff Directory", adOnly: false, roles: ["AD", "COACH"] },
      administration: { label: "Administration", adOnly: true, roles: ["AD"] },
      parents: { label: "Parents", adOnly: true },
      volunteers: { label: "Volunteers", adOnly: false },
      teams: { label: "Programs", adOnly: false },
      sportpages: { label: "Sports Pages & Team Ops", adOnly: false, roles: ["AD", "COACH"] },
      rosters: { label: "Roster & Player Info", adOnly: false },
      bigevents: { label: "Events", adOnly: false },
      tryouts: { label: "Tryouts", adOnly: false },
      progress: { label: "Student Progress", adOnly: false },
      awards: { label: "Awards & Honors", adOnly: true },
      honors: { label: "Honors", adOnly: true },
      games: { label: "Games & Contests", adOnly: false },
      practices: { label: "Practices & Attendance", adOnly: false },
      attendance: { label: "Attendance", adOnly: false },
      gameday: { label: "Game Day", adOnly: false },
      excusals: { label: "Class Excusals", adOnly: false },
      operations: { label: "Bus & Weather", adOnly: true },
      news: { label: "Announcements", adOnly: true },
      pages: { label: "Pages", adOnly: true },
      media: { label: "Photos & Media", adOnly: false },
      photos: { label: "Photos", adOnly: false },
      forms: { label: "Forms", adOnly: false },
      facilities: { label: "Facilities", adOnly: false },
      archives: { label: "Archives", adOnly: true },
      schoolsettings: { label: "School Settings", adOnly: true, roles: ["AD"] },
      access: { label: "Access & Permissions", adOnly: true },
      sis: { label: "SIS Sync", adOnly: true, roles: ["AD"] },
      safety: { label: "Safety & Eligibility", adOnly: false, roles: ["AD", "COACH"] },
      nurse: { label: "Physicals", adOnly: false, roles: ["AD", "NURSE"] },
      matchprep: { label: "Match Prep", adOnly: false, roles: ["AD", "COACH"] },
      gamedaylive: { label: "Game Day Live", adOnly: false, roles: ["AD", "COACH"] },
      analytics: { label: "Engagement", adOnly: true, roles: ["AD"] },
      opsdesk: { label: "Operations Desk", adOnly: true, roles: ["AD"] },
      supervisor: { label: "Supervision", adOnly: false, roles: ["AD", "COACH", "NURSE", "SUPERVISOR", "PARENT", "STUDENT"] },
      compliance: { label: "Compliance Center", adOnly: false, roles: ["AD", "COACH", "NURSE"] },
      safetyops: { label: "Safety & Weather", adOnly: false, roles: ["AD", "COACH", "NURSE", "SUPERVISOR"] },
      gatepass: { label: "Gate Passes", adOnly: false, roles: ["AD", "COACH", "SUPERVISOR"] },
      officials: { label: "Officials", adOnly: false, roles: ["AD", "COACH"] },
      budget: { label: "Budget & Purchasing", adOnly: true, roles: ["AD"] },
      certifications: { label: "Coach Certifications", adOnly: false, roles: ["AD", "COACH"] },
      recruiting: { label: "Recruiting", adOnly: false, roles: ["AD", "COACH"] },
      film: { label: "Film Room", adOnly: false, roles: ["AD", "COACH"] },
      alumni: { label: "Alumni & Boosters", adOnly: true, roles: ["AD"] },
      publictools: { label: "Public Scoreboard", adOnly: true, roles: ["AD"] }
    };

    function getVisibleAdminTab() {
      const host = document.getElementById("admin-panels") || document.getElementById("admin-view");
      if (!host) return "";
      for (const panel of host.children) {
        if (panel.id?.startsWith("admin-panel-") && !panel.classList.contains("hidden")) {
          return panel.id.slice("admin-panel-".length);
        }
      }
      return "";
    }

    function getActiveAdminTab() {
      return getVisibleAdminTab() || "games";
    }

    function adminPinStorageKey() {
      return `christwood-admin-pins:${currentSession?.id || "guest"}`;
    }

    function adminTabStorageKey() {
      return `christwood-admin-tab:${currentSession?.id || "guest"}`;
    }

    function getStoredAdminTab() {
      try {
        let tab = localStorage.getItem(adminTabStorageKey()) || "";
        if (tab === "teamops") tab = "sportpages";
        return ADMIN_TAB_META[tab] ? tab : "";
      } catch {
        return "";
      }
    }

    function setStoredAdminTab(tab) {
      if (!tab || !ADMIN_TAB_META[tab]) return;
      try {
        localStorage.setItem(adminTabStorageKey(), tab);
      } catch {
        // The tab still works without persisted navigation state.
      }
    }

    function restoreLastAdminTab() {
      const tab = getStoredAdminTab();
      if (!tab || !isAdminTabAllowed(tab, currentSession?.role === "AD")) return false;
      if (!document.getElementById(`admin-panel-${tab}`)) return false;
      switchAdminTab(tab, { scroll: false, persist: false });
      return true;
    }

    function adminNavOpenStorageKey() {
      return `christwood-admin-nav-open:${currentSession?.id || "guest"}`;
    }

    function getStoredAdminNavOpenGroup() {
      try {
        return localStorage.getItem(adminNavOpenStorageKey());
      } catch {
        return null;
      }
    }

    function setStoredAdminNavOpenGroup(groupId) {
      try {
        localStorage.setItem(adminNavOpenStorageKey(), groupId || "");
      } catch {
        // Navigation still works without persisted group state.
      }
    }

    function getPinnedAdminTabs() {
      try {
        const parsed = JSON.parse(localStorage.getItem(adminPinStorageKey()) || "[]");
        if (!Array.isArray(parsed)) return [];
        return [...new Set(parsed.filter(tab => typeof tab === "string" && ADMIN_TAB_META[tab]))];
      } catch {
        return [];
      }
    }

    function adminRecentStorageKey() {
      return `christwood-admin-recent:${currentSession?.id || "guest"}`;
    }

    function getRecentAdminTabs() {
      try {
        const parsed = JSON.parse(localStorage.getItem(adminRecentStorageKey()) || "[]");
        if (!Array.isArray(parsed)) return [];
        return [...new Set(parsed.filter(tab => typeof tab === "string" && ADMIN_TAB_META[tab]))].slice(0, 5);
      } catch {
        return [];
      }
    }

    function recordRecentAdminTab(tab) {
      if (!tab || !ADMIN_TAB_META[tab]) return;
      const recent = [tab, ...getRecentAdminTabs().filter(item => item !== tab)];
      try {
        localStorage.setItem(adminRecentStorageKey(), JSON.stringify(recent.slice(0, 5)));
      } catch {
        // Recent sections are a convenience; navigation still works without storage.
      }
    }

    function hasNurseAccess() {
      return currentSession?.role === "NURSE" ||
        (currentSession?.role === "AD" && currentSession?.nurseAccess === true);
    }

    function isAdminTabAllowed(tab, isAd) {
      const meta = ADMIN_TAB_META[tab];
      if (!meta) return false;
      if (currentSession?.recruiterAccess) return tab === "recruiting";
      const supervisorFeatures = window.SupervisorOps?.featuresForTab?.(tab) || [];
      const hasSupervisorFeature = supervisorFeatures.some(feature => currentSession?.supervisorFeatures?.includes(feature));
      if (currentSession?.role === "SUPERVISOR") {
        if (tab === "supervisor") return true;
        return hasSupervisorFeature;
      }
      if (currentSession?.supervisorActive && (tab === "supervisor" || supervisorFeatures.length)) {
        if (tab === "supervisor") return true;
        if (hasSupervisorFeature) return true;
      }
      if (currentSession?.role === "NURSE") return tab === "nurse";
      if (tab === "nurse" && currentSession?.role === "AD") return currentSession.nurseAccess === true;
      if (Array.isArray(meta.roles) && !meta.roles.includes(currentSession?.role)) return false;
      return !meta.adOnly || isAd;
    }

    function renderAdminNavItem(tab, activeTab, pinned, groupLabel = "") {
      const meta = ADMIN_TAB_META[tab];
      if (!meta) return "";
      const isPinned = pinned || getPinnedAdminTabs().includes(tab);
      return `
        <div class="admin-nav-item-wrap">
          <button type="button" data-admin-tab="${tab}" onclick="switchAdminTab('${tab}')"
            class="admin-nav-item ${tab === activeTab ? "is-active" : ""}">
            <span class="admin-nav-item-label">${escapeHtml(meta.label)}</span>
            ${groupLabel ? `<span class="admin-nav-item-group">${escapeHtml(groupLabel)}</span>` : ""}
          </button>
          <button type="button" class="admin-nav-pin ${isPinned ? "is-pinned" : ""}" data-pin-tab="${tab}"
            onclick="togglePinnedAdminTab('${tab}')" aria-label="${isPinned ? "Unpin" : "Pin"} ${escapeHtml(meta.label)}"
            title="${isPinned ? "Unpin" : "Pin"} ${escapeHtml(meta.label)}">${isPinned ? "★" : "☆"}</button>
        </div>`;
    }

    function renderAdminNavSearchResults(query, activeTab, isAd) {
      const needle = query.toLowerCase();
      const matches = [];
      ADMIN_NAV_GROUPS.forEach(group => {
        group.tabs.forEach(tab => {
          if (!isAdminTabAllowed(tab, isAd)) return;
          const label = ADMIN_TAB_META[tab]?.label || "";
          if (label.toLowerCase().includes(needle) || group.label.toLowerCase().includes(needle)) {
            matches.push({ tab, group });
          }
        });
      });
      if (!matches.length) {
        return `<div class="admin-nav-search-empty">No sections match “${escapeHtml(query)}”.<br><button type="button" onclick="clearAdminNavSearch()" class="mt-2 text-[11px] font-bold text-christwood-blue hover:underline">Clear search</button></div>`;
      }
      return `<div class="admin-nav-search-results">
        <p class="admin-nav-pinned-label">Search results</p>
        ${matches.map(match => renderAdminNavItem(match.tab, activeTab, false, match.group.label)).join("")}
      </div>`;
    }

    function renderAdminNav() {
      const nav = document.getElementById("admin-nav");
      if (!nav) return;
      const isAd = currentSession?.role === "AD";
      const activeTab = getActiveAdminTab();
      const query = adminNavQuery.trim();
      let html = "";
      if (query) {
        html = renderAdminNavSearchResults(query, activeTab, isAd);
      } else {
        const activeGroupId = ADMIN_NAV_GROUPS.find(group => group.tabs.includes(activeTab))?.id || "";
        const defaultOpenGroupId = activeGroupId || ADMIN_NAV_GROUPS[0]?.id || "";
        const storedOpenGroup = getStoredAdminNavOpenGroup();
        const openGroupId = storedOpenGroup === null ? defaultOpenGroupId : storedOpenGroup;
        const pinnedTabs = getPinnedAdminTabs().filter(tab => tab !== "honors" && tab !== "newtab" && isAdminTabAllowed(tab, isAd));
        const recentTabs = getRecentAdminTabs().filter(tab => tab !== "honors" && tab !== "newtab" && isAdminTabAllowed(tab, isAd) && !pinnedTabs.includes(tab));
        const pinnedHtml = pinnedTabs.length ? `
          <div class="admin-nav-pinned">
            <p class="admin-nav-pinned-label">Pinned</p>
            ${pinnedTabs.map(tab => renderAdminNavItem(tab, activeTab, true)).join("")}
          </div>` : "";
        const recentHtml = recentTabs.length ? `
          <div class="admin-nav-pinned">
            <p class="admin-nav-pinned-label">Recent</p>
            ${recentTabs.map(tab => renderAdminNavItem(tab, activeTab, false)).join("")}
          </div>` : "";
        const groupHtml = ADMIN_NAV_GROUPS.map(group => {
          const tabs = group.tabs.filter(tab => isAdminTabAllowed(tab, isAd));
          if (!tabs.length) return "";
          const open = group.id === openGroupId;
          return `
            <details class="admin-nav-group" data-admin-group="${escapeHtml(group.id)}" ${open ? "open" : ""}>
              <summary class="admin-nav-group-summary">
                <span>${escapeHtml(group.label)}</span>
                <span class="admin-nav-group-count">${tabs.length}</span>
              </summary>
              <div class="admin-nav-items">
                ${tabs.map(tab => renderAdminNavItem(tab, activeTab, false)).join("")}
              </div>
            </details>`;
        }).join("");
        html = pinnedHtml + recentHtml + groupHtml;
      }
      nav.innerHTML = html || `<p class="px-3 py-2 text-xs text-slate-500">No sections available.</p>`;
      nav.querySelectorAll("details[data-admin-group]").forEach(details => {
        details.querySelector("summary")?.addEventListener("click", () => {
          details.dataset.userToggle = "1";
        });
        details.addEventListener("toggle", () => {
          if (details.dataset.userToggle === "1") {
            delete details.dataset.userToggle;
            setStoredAdminNavOpenGroup(details.open ? details.dataset.adminGroup : "");
          }
          if (!details.open) return;
          nav.querySelectorAll("details[data-admin-group]").forEach(other => {
            if (other !== details) other.open = false;
          });
        });
      });
    }

    function setAdminNavQuery(value) {
      adminNavQuery = String(value || "");
      const clear = document.getElementById("admin-nav-search-clear");
      if (clear) clear.classList.toggle("hidden", !adminNavQuery.trim());
      renderAdminNav();
    }

    function clearAdminNavSearch() {
      const input = document.getElementById("admin-nav-search");
      if (input) input.value = "";
      setAdminNavQuery("");
      input?.focus();
    }

    function handleAdminNavSearchKeydown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        clearAdminNavSearch();
        return;
      }
      if (event.key === "Enter") {
        const first = event.currentTarget.closest("aside")?.querySelector("#admin-nav [data-admin-tab]");
        if (first) {
          event.preventDefault();
          first.click();
        }
      }
    }

    window.setAdminNavQuery = setAdminNavQuery;
    window.clearAdminNavSearch = clearAdminNavSearch;
    window.handleAdminNavSearchKeydown = handleAdminNavSearchKeydown;

    document.addEventListener("keydown", event => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement;
      if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT" || active.isContentEditable)) return;
      const adminView = document.getElementById("admin-view");
      if (!adminView || adminView.classList.contains("hidden")) return;
      const search = document.getElementById("admin-nav-search");
      if (!search) return;
      event.preventDefault();
      search.focus();
      search.select();
    });

    function togglePinnedAdminTab(tab) {
      if (!ADMIN_TAB_META[tab]) return;
      const pinned = getPinnedAdminTabs();
      const next = pinned.includes(tab) ? pinned.filter(item => item !== tab) : [...pinned, tab];
      localStorage.setItem(adminPinStorageKey(), JSON.stringify(next));
      renderAdminNav();
      setAdminNavActive(getActiveAdminTab());
      showToast(next.includes(tab) ? `${ADMIN_TAB_META[tab].label} pinned.` : `${ADMIN_TAB_META[tab].label} unpinned.`, "info");
    }

    window.getAdminNavConfig = () => ({ groups: ADMIN_NAV_GROUPS, meta: ADMIN_TAB_META });
    window.togglePinnedAdminTab = togglePinnedAdminTab;
    const adminTabAllowedForSession = isAdminTabAllowed;
    window.isAdminTabAllowed = tab => adminTabAllowedForSession(tab, currentSession?.role === "AD");

    function setAdminNavActive(tab) {
      const nav = document.getElementById("admin-nav");
      if (!nav) return;
      nav.querySelectorAll("[data-admin-tab]").forEach(button => {
        button.classList.toggle("is-active", button.dataset.adminTab === tab);
      });
      const activeButton = nav.querySelector(`details[data-admin-group] [data-admin-tab="${tab}"]`) ||
        nav.querySelector(`[data-admin-tab="${tab}"]`);
      const activeGroupId = activeButton?.closest("details[data-admin-group]")?.dataset.adminGroup || "";
      const defaultOpenGroupId = activeGroupId || ADMIN_NAV_GROUPS[0]?.id || "";
      const storedOpenGroup = getStoredAdminNavOpenGroup();
      const openGroupId = storedOpenGroup === null ? defaultOpenGroupId : storedOpenGroup;
      nav.querySelectorAll("details[data-admin-group]").forEach(details => {
        details.open = details.dataset.adminGroup === openGroupId;
      });
    }

    function adminGreeting(name) {
      const firstName = String(name || "").trim().split(/\s+/)[0] || "there";
      const hour = new Date().getHours();
      const salutation = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
      return `${salutation}, ${firstName}`;
    }

    function renderAdminPortal() {
      if (!currentSession) return;
      document.getElementById("admin-preview-as-btn")?.classList.toggle("hidden", currentSession.role !== "AD");
      window.AdvancedFeatures?.injectAdminTabs?.();
      window.WorkspacePreferences?.refresh?.();
      window.AdminWorkspace?.init?.();
      if (currentSession.recruiterAccess) {
        renderSchoolIdentity();
        document.getElementById("admin-role-pill").textContent = "Recruiter";
        document.getElementById("admin-portal-heading").textContent = "Recruiter Portal";
        document.getElementById("admin-scope-subtitle").textContent = "Read-only access to shared recruiting profiles";
        document.getElementById("admin-preview-as-btn")?.classList.add("hidden");
        document.getElementById("staff-guide-btn")?.classList.add("hidden");
        document.querySelector('#admin-view button[onclick="switchMainView(\'chat\')"]')?.classList.add("hidden");
        renderAdminNav();
        switchAdminTab("recruiting", { scroll: false, persist: false });
        window.AdminWorkspace?.refresh?.();
        window.ProfilePhoto?.renderStaffCard?.();
        return;
      }
      if (currentSession.role === "SUPERVISOR") {
        renderSchoolIdentity();
        document.getElementById("admin-role-pill").textContent = "Supervisor";
        document.getElementById("admin-portal-heading").textContent = "Supervisor Workspace";
        document.getElementById("admin-scope-subtitle").textContent = "Time-limited supervision assignments";
        document.getElementById("staff-guide-btn")?.classList.add("hidden");
        document.querySelector('#admin-view button[onclick="switchMainView(\'chat\')"]')?.classList.add("hidden");
        renderAdminNav();
        const supervisorTab = isAdminTabAllowed("supervisor", false) ? "supervisor" : "supervisor";
        switchAdminTab(supervisorTab, { scroll: false, persist: false });
        window.AdminWorkspace?.refresh?.();
        window.ProfilePhoto?.renderStaffCard?.();
        return;
      }
      if (currentSession.supervisorActive && !["AD", "COACH", "NURSE"].includes(currentSession.role)) {
        renderSchoolIdentity();
        document.getElementById("admin-role-pill").textContent = "Supervisor";
        document.getElementById("admin-portal-heading").textContent = "Supervisor Workspace";
        document.getElementById("admin-scope-subtitle").textContent = "Time-limited supervision assignments";
        document.getElementById("staff-guide-btn")?.classList.add("hidden");
        document.querySelector('#admin-view button[onclick="switchMainView(\'chat\')"]')?.classList.add("hidden");
        renderAdminNav();
        switchAdminTab("supervisor", { scroll: false, persist: false });
        window.AdminWorkspace?.refresh?.();
        window.ProfilePhoto?.renderStaffCard?.();
        return;
      }
      if (currentSession.role === "NURSE") {
        renderSchoolIdentity();
        document.getElementById("admin-role-pill").textContent = "School Nurse";
        document.getElementById("admin-portal-heading").textContent = "School Nurse";
        document.getElementById("admin-scope-subtitle").textContent = "Physical status updates only";
        const guideButton = document.getElementById("staff-guide-btn");
        if (guideButton) guideButton.classList.add("hidden");
        document.querySelector('#admin-view button[onclick="switchMainView(\'chat\')"]')?.classList.add("hidden");
        const panelHost = document.getElementById("admin-panels");
        if (panelHost) {
          [...panelHost.children].forEach(panel => panel.classList.add("hidden"));
          document.getElementById("admin-panel-nurse")?.classList.remove("hidden");
        }
        renderAdminNav();
        setAdminNavActive("nurse");
        setStoredAdminTab("nurse");
        window.AdminWorkspace?.refresh?.();
        window.ProfilePhoto?.renderStaffCard?.();
        window.AdvancedFeatures?.onAdminTab?.("nurse");
        return;
      }
      const isAd = currentSession.role === "AD";
      renderSchoolIdentity();
      document.getElementById("staff-guide-btn")?.classList.remove("hidden");
      document.querySelector('#admin-view button[onclick="switchMainView(\'chat\')"]')?.classList.remove("hidden");

      document.getElementById("admin-role-pill").textContent = isAd ? "Athletic Director" : "Head Coach";
      document.getElementById("admin-portal-heading").textContent = adminGreeting(currentSession.name);

      const coachTeamIds = getCoachTeamIds(currentSession);
      const coachTeamNames = state.teams.filter(t => coachTeamIds.includes(t.id)).map(t => t.name);
      document.getElementById("admin-scope-subtitle").textContent = isAd
        ? "Full Department Access • All Sports Programs"
        : `Assigned Programs: ${coachTeamNames.join(", ") || "None"}`;
      const staffGuideButton = document.getElementById("staff-guide-btn");
      if (staffGuideButton) staffGuideButton.textContent = isAd ? "AD Guide" : "Coach Guide";

      if (!isAd) {
        ["dashboard", "notifications", "dataquality", "rollover", "operations", "news", "archives", "staff", "administration", "pages", "parents", "awards", "honors", "access", "nurse", "analytics", "reports"].forEach(tab => {
          document.getElementById(`admin-panel-${tab}`)?.classList.add("hidden");
        });
        ["admin-dashboard-kpis", "admin-dashboard-upcoming", "admin-dashboard-attention", "admin-notification-log", "admin-audit-log"].forEach(id => {
          const element = document.getElementById(id);
          if (element) element.innerHTML = "";
        });
      }
      document.getElementById("admin-panel-nurse")?.classList.toggle("hidden", !hasNurseAccess());
      renderAdminNav();
      window.ProfilePhoto?.renderStaffCard?.();
      document.getElementById("admin-season-archive-card")?.classList.toggle("hidden", !isAd);
      document.getElementById("schedule-csv-import-panel")?.classList.toggle("hidden", !isAd);
      document.getElementById("add-sport-details")?.classList.toggle("hidden", !isAd);
      document.getElementById("admin-seasons-card")?.classList.toggle("hidden", !isAd);
      document.getElementById("archive-selected-sport-btn")?.classList.toggle("hidden", !isAd);
      document.getElementById("delete-selected-sport-btn")?.classList.toggle("hidden", !isAd);
      const archiveYearInput = document.getElementById("archive-academic-year");
      if (archiveYearInput && !archiveYearInput.value) archiveYearInput.value = currentAcademicYear();

      populateAdminTeamDropdowns();
      renderAdminSeasons();
      renderAdminGamesTable();
      renderAdminPractices();
      renderAttendanceSummary();
      loadAdminTeamEditor();
      loadAdminRosterEditor();
      renderAdminExcusals();
      renderAdminMediaManager();

      syncStudentDirectoryPermissions();
      if (isAd) {
        renderArchiveEditorOptions();
        renderOperationsTab();
        renderStudentDirectoryTable();
        renderStudentViews();
        renderAdminNews();
        renderFamilyResourcesEditor();
        renderStaffDirectory();
        renderAdminPages();
        renderChatArchivePanel();
        if (typeof renderAdminDashboard === "function") renderAdminDashboard();
        setTimeout(() => maybeAutoArchiveEndedSports(), 0);
      } else {
        renderStudentDirectoryTable();
      }
      loadPrivateCoachNotes();
      loadPracticeOperations();
      const requestedTab = new URLSearchParams(window.location.search).get("adminTab") || "";
      const workspaceSplitActive = window.AdminWorkspace?.state?.splitActive === true;
      if (requestedTab && ADMIN_TAB_META[requestedTab] && isAdminTabAllowed(requestedTab, isAd)) {
        switchAdminTab(requestedTab, { scroll: false, persist: false });
      } else if (!workspaceSplitActive && !restoreLastAdminTab()) {
        switchAdminTab("today", { scroll: false, persist: false });
      }
      const requestedTeam = new URLSearchParams(window.location.search).get("team") || "";
      if (requestedTeam) {
        const teamSelect = document.getElementById("admin-team-selector");
        const rosterSelect = document.getElementById("admin-roster-team-selector");
        if (teamSelect) {
          teamSelect.value = requestedTeam;
          loadAdminTeamEditor();
        }
        if (rosterSelect) {
          rosterSelect.value = requestedTeam;
          loadAdminRosterEditor();
        }
      }
      window.AdminWorkspace?.refresh?.();
    }

    function syncStudentDirectoryPermissions() {
      const isAd = currentSession?.role === "AD";
      document.querySelectorAll("#admin-panel-students [data-ad-only]").forEach(element => {
        element.classList.toggle("hidden", !isAd);
      });
      document.getElementById("student-actions-header")?.classList.toggle("hidden", !isAd);
      document.getElementById("student-directory-readonly-note")?.classList.toggle("hidden", isAd);
    }

    function switchAdminTab(tab, options = {}) {
      if (tab === "honors") tab = "awards";
      if (tab === "teamops") tab = "sportpages";
      if (typeof window.isClassicAdminContext === "function" && !window.isClassicAdminContext() &&
          typeof window.openAdminWorkspace === "function") {
        window.openAdminWorkspace(tab, { switchOptions: options });
        return;
      }
      if (!isAdminTabAllowed(tab, currentSession?.role === "AD")) {
        showToast("This section is not available for your role.", "error");
        return;
      }
      window.AdminWorkspace?.deactivateSplitView?.();
      if (options.persist !== false && tab !== "newtab") setStoredAdminTab(tab);
      if (tab !== "newtab") recordRecentAdminTab(tab);
      const extraTabs = window.AdvancedFeatures?.adminTabIds?.() || [];
      const allTabs = ["newtab", "dashboard", "notifications", "dataquality", "rollover", "games", "practices", "teams", "sportpages", "teamops", "rosters", "pages", "excusals", "media", "operations", "students", "news", "archives", "staff", "supervisor", "compliance", "safetyops", "gatepass", "sis", ...extraTabs];
      allTabs.forEach(t => {
        const panel = document.getElementById(`admin-panel-${t}`);
        if (!panel) return;
        panel.classList.toggle("hidden", t !== tab);
      });
      const nav = document.getElementById("admin-nav");
      if (nav) renderAdminNav();
      setAdminNavActive(tab);
      if (tab === "media") renderAdminMediaManager();
      if (tab === "pages") renderAdminPages();
      if (tab === "teams") void renderAdminPayments();
      if (tab === "rosters") loadAdminRosterEditor();
      if (tab === "archives") {
        renderChatArchivePanel();
        renderArchiveEditorOptions();
      }
      if (tab === "students") {
        syncStudentDirectoryPermissions();
        renderStudentDirectoryTable();
      }
      if (tab === "staff") {
        renderStaffDirectory();
        refreshAccountHealth();
      }
      if (tab === "dashboard" && typeof renderAdminDashboard === "function") renderAdminDashboard();
      if (tab === "supervisor") window.SupervisorOps?.renderAdminSupervisorPanel?.();
      if (tab === "compliance") window.SupervisorOps?.renderCompliancePanel?.();
      if (tab === "safetyops") window.SupervisorOps?.renderSafetyOpsPanel?.();
      if (tab === "gatepass") window.SupervisorOps?.renderGatePassPanel?.();
      if (window.AdvancedFeatures?.onAdminTab) window.AdvancedFeatures.onAdminTab(tab);
      window.animateViewIn?.(document.getElementById(`admin-panel-${tab}`));
      if (options.scroll !== false) {
        const panel = document.getElementById(`admin-panel-${tab}`) || document.getElementById("admin-view");
        if (panel) {
          const headerHeight = document.querySelector("header")?.getBoundingClientRect().height || 0;
          const top = panel.getBoundingClientRect().top + window.scrollY - headerHeight - 12;
          const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
          window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? "auto" : "smooth" });
        }
      }
      const reactAdminLink = document.getElementById("classic-react-admin-link");
      if (reactAdminLink) reactAdminLink.href = `react-admin/shell.html?tab=${encodeURIComponent(tab)}`;
      window.AdminWorkspace?.onAdminTabChanged?.(tab, options);
      notifyParentTabChange(tab);
    }

    function notifyParentTabChange(tab) {
      if (window.parent === window) return;
      if (!document.documentElement.classList.contains("admin-pane-embed")) return;
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("adminTab", tab);
        window.history.replaceState(null, "", url);
        window.parent.postMessage({ type: "csw-admin-tab-change", tab }, window.location.origin);
      } catch (error) {
        console.info("Could not notify the workspace tab:", error?.message || error);
      }
    }

    function notifyParentShortcut(shortcut) {
      if (window.parent === window) return;
      if (!document.documentElement.classList.contains("admin-pane-embed")) return;
      window.parent.postMessage({ type: "csw-admin-shortcut", shortcut }, window.location.origin);
    }

    document.addEventListener("keydown", event => {
      if (window.parent === window) return;
      if (!document.documentElement.classList.contains("admin-pane-embed")) return;
      if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
      if (event.key?.toLowerCase?.() !== "t" && event.code !== "KeyT") return;
      if (event.target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      notifyParentShortcut("new-tab");
    }, true);

    function getArchivedTeamSnapshot(team) {
      return {
        id: team.id,
        name: team.name,
        season: team.season,
        coach: team.coach || "",
        record: team.record || "0-0",
        email: team.email || "",
        bio: team.bio || "",
        roster: (team.roster || []).map(student => ({
          name: student.name || "",
          grade: student.grade || "",
          number: student.number || "",
          position: student.position || ""
        }))
      };
    }

    function archiveTeamInMemory(team, academicYear) {
      const archiveId = `${academicYear}-${String(team.season).toLowerCase()}`;
      let archive = (state.archivedSports || []).find(item => item.id === archiveId);
      if (!archive) {
        archive = {
          id: archiveId,
          academicYear,
          season: team.season,
          teams: [],
          games: [],
          practices: [],
          teamPhotos: [],
          teamForms: [],
          announcements: []
        };
        state.archivedSports.push(archive);
      }

      const teamId = team.id;
      const replaceTeamRows = (rows, replacements) => [
        ...(rows || []).filter(row => row.teamId !== teamId),
        ...replacements
      ];
      archive.teams = [
        ...(archive.teams || []).filter(item => item.id !== teamId),
        getArchivedTeamSnapshot(team)
      ];
      archive.games = replaceTeamRows(archive.games, state.games
        .filter(game => game.teamId === teamId)
        .map(game => ({ ...game })));
      archive.practices = replaceTeamRows(archive.practices, state.practices
        .filter(practice => practice.teamId === teamId)
        .map(practice => ({
          id: practice.id,
          teamId: practice.teamId,
          date: practice.date,
          time: practice.time,
          location: practice.location
        })));
      archive.teamPhotos = replaceTeamRows(archive.teamPhotos, (state.teamPhotos || [])
        .filter(photo => photo.teamId === teamId && safePublicMediaUrl(photo.url))
        .map(photo => ({
          id: photo.id,
          teamId: photo.teamId,
          url: safePublicMediaUrl(photo.url),
          caption: photo.caption || "",
          mediaType: photo.mediaType || "image"
        })));
      archive.teamForms = replaceTeamRows(archive.teamForms, (state.teamForms || [])
        .filter(form => form.teamId === teamId && (!form.audience || form.audience === "PUBLIC"))
        .map(form => ({
          id: form.id,
          teamId: form.teamId,
          title: form.title,
          description: form.description || "",
          submissionLimit: Number(form.submissionLimit) || 0,
          questions: (form.questions || []).map(question => typeof question === "string" ? question : question.label || "")
        })));
      archive.announcements = [
        ...(archive.announcements || []).filter(item => item.teamId !== teamId),
        ...(state.announcements || []).filter(item => item.teamId === teamId).map(item => ({ ...item }))
      ];
      archive.archivedAt = new Date().toISOString();
      return archive;
    }

    async function saveArchiveChanges(message) {
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; archive changes were not saved online.", "error");
        return false;
      }
      state.archivedSports = sanitizeArchivedSports(state.archivedSports || []);
      persistState();
      clearTimeout(pushSyncTimer);
      const saved = await pushStateToSupabase();
      populateAdminTeamDropdowns();
      renderArchiveEditorOptions();
      renderStaffDirectory();
      renderPublicPortal();
      showToast(saved ? message : "Changes are saved on this device but could not be saved online.", saved ? "success" : "error");
      return saved;
    }

    async function archiveTeams(teams, academicYear, promptMessage) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can archive sports.", "error");
        return false;
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the archive was not saved online.", "error");
        return false;
      }
      if (!teams.length) {
        showToast("No sports were found to archive.", "error");
        return false;
      }
      if (!/^\d{4}-\d{4}$/.test(academicYear)) {
        showToast("Enter the academic year in YYYY-YYYY format.", "error");
        return false;
      }
      if (promptMessage && !(await appConfirm({
        title: "Archive this season?",
        message: promptMessage,
        confirmLabel: "Archive",
        tone: "warning",
        icon: "🗂️"
      }))) return false;
      teams.forEach(team => archiveTeamInMemory(team, academicYear));
      await saveArchiveChanges(`${teams.length} sport${teams.length === 1 ? "" : "s"} archived for ${academicYear}.`);
      return true;
    }

    async function archiveCompletedSeason() {
      const season = document.getElementById("archive-season-select").value;
      const academicYear = document.getElementById("archive-academic-year").value.trim();
      const teams = state.teams.filter(team => team.season === season);
      await archiveTeams(
        teams,
        academicYear,
        `Archive every ${season} sport for ${academicYear}? This archives all sports in that season only; it does not archive other seasons together.`
      );
    }

    async function archiveSelectedSport() {
      const team = state.teams.find(item => item.id === document.getElementById("admin-team-selector").value);
      if (!team) return;
      const year = document.getElementById("archive-academic-year").value.trim() || currentAcademicYear();
      await archiveTeams([team], year, `Archive only ${team.name} for ${year}? Other sports and seasons will not be archived.`);
    }

    async function deleteSelectedSport() {
      const team = state.teams.find(item => item.id === document.getElementById("admin-team-selector").value);
      if (!team) return;
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can delete a sport.", "error");
        return;
      }
      if (!supabaseClient || !navigator.onLine) {
        showToast("Reconnect to the internet before deleting a sport.", "error");
        return;
      }
      const confirmed = await requireAdPassword({
        title: `Delete ${team.name}?`,
        message: `This permanently deletes ${team.name}, its roster, games, practices, attendance, forms, planners, and settings. Archived history is kept separately. This cannot be undone.`,
        requireText: team.name,
        inputLabel: `Type ${team.name} exactly to confirm`,
        confirmLabel: "Delete Sport"
      });
      if (!confirmed) return;

      const { error } = await supabaseClient.rpc("delete_csw_sport", {
        p_team_id: team.id,
        p_confirmation: team.name
      });
      if (error) {
        console.error("Could not delete sport:", error);
        showToast("Could not delete this sport: " + error.message, "error");
        return;
      }

      state.teams = state.teams.filter(item => item.id !== team.id);
      state.games = (state.games || []).filter(item => item.teamId !== team.id);
      state.practices = (state.practices || []).filter(item => item.teamId !== team.id);
      state.teamPhotos = (state.teamPhotos || []).filter(item => item.teamId !== team.id);
      state.teamForms = (state.teamForms || []).filter(item => item.teamId !== team.id);
      state.excusals = (state.excusals || []).filter(item => item.teamId !== team.id);
      if (state.teamChatPermissions && typeof state.teamChatPermissions === "object") {
        delete state.teamChatPermissions[team.id];
      }
      if (state.teamChatSettings && typeof state.teamChatSettings === "object") {
        delete state.teamChatSettings[team.id];
      }
      saveLocalCache();
      populateAdminTeamDropdowns();
      renderAdminSeasons();
      renderAdminGamesTable();
      renderAdminPractices();
      renderAttendanceSummary();
      renderAdminMediaManager();
      renderPublicPortal();
      loadAdminTeamEditor();
      loadAdminRosterEditor();
      showToast(`${team.name} deleted permanently.`, "success");
    }

    async function archiveSingleSport(teamId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can archive sports.", "error");
        return;
      }
      const team = state.teams.find(item => item.id === teamId);
      if (!team) return;
      const year = document.getElementById("archive-academic-year")?.value.trim() || currentAcademicYear();
      await archiveTeams([team], year, `Archive only ${team.name} for ${year}? Other sports and seasons will not be archived.`);
    }

    let autoArchiveRunning = false;

    async function maybeAutoArchiveEndedSports() {
      if (autoArchiveRunning || !supabaseClient || !gamesDataLoaded ||
          !currentSession || currentSession.role !== "AD") return;
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const endedSports = state.teams.flatMap(team => {
        const games = state.games.filter(game => game.teamId === team.id);
        const ended = games.length > 0 &&
          games.every(game => ["Final", "Cancelled"].includes(game.status)) &&
          games.every(game => game.date && game.date < today);
        if (!ended) return [];
        const academicYear = academicYearForDate(games.reduce((latest, game) => game.date > latest ? game.date : latest, ""));
        const alreadyArchived = (state.archivedSports || [])
          .filter(archive => archive.academicYear === academicYear)
          .some(archive => (archive.teams || []).some(archivedTeam => archivedTeam.id === team.id));
        return alreadyArchived ? [] : [{ team, academicYear }];
      });
      if (!endedSports.length) return;

      autoArchiveRunning = true;
      try {
        endedSports.forEach(({ team, academicYear }) => archiveTeamInMemory(team, academicYear));
        const saved = await saveArchiveChanges(
          `Automatically archived ${endedSports.length} completed sport${endedSports.length === 1 ? "" : "s"} in the academic year of their final game.`
        );
        if (!saved) console.error("Automatic sport archives could not be published to the cloud.");
      } finally {
        autoArchiveRunning = false;
      }
    }

    function renderArchiveEditorOptions() {
      const select = document.getElementById("archive-editor-select");
      if (!select) return;
      const previous = select.value;
      const entries = (state.archivedSports || []).flatMap(archive =>
        (archive.teams || []).map(team => ({
          value: `${archive.id}::${team.id}`,
          label: `${archive.academicYear} • ${archive.season || ""} • ${team.name}`
        })));
      select.innerHTML = entries.length
        ? entries.map(entry => `<option value="${escapeHtml(entry.value)}">${escapeHtml(entry.label)}</option>`).join("")
        : `<option value="">No archived sports yet</option>`;
      if (entries.some(entry => entry.value === previous)) select.value = previous;
      loadArchiveForEditing();
    }

    function getSelectedArchiveEntry() {
      const value = document.getElementById("archive-editor-select")?.value || "";
      const separator = value.indexOf("::");
      if (separator < 0) return null;
      const archiveId = value.slice(0, separator);
      const teamId = value.slice(separator + 2);
      const archive = (state.archivedSports || []).find(item => item.id === archiveId);
      const team = archive?.teams?.find(item => item.id === teamId);
      return archive && team ? { archive, team } : null;
    }

    function loadArchiveForEditing() {
      const form = document.getElementById("archive-edit-form");
      const entry = getSelectedArchiveEntry();
      if (!form) return;
      form.classList.toggle("hidden", !entry);
      if (!entry) return;
      const { archive, team } = entry;
      document.getElementById("archive-edit-name").value = team.name || "";
      document.getElementById("archive-edit-season").value = archive.season || team.season || "";
      document.getElementById("archive-edit-coach").value = team.coach || "";
      document.getElementById("archive-edit-record").value = team.record || "";
      document.getElementById("archive-edit-email").value = team.email || "";
      document.getElementById("archive-edit-year").value = archive.academicYear || "";
      document.getElementById("archive-edit-bio").value = team.bio || "";
      document.getElementById("archive-edit-roster").value = (team.roster || [])
        .map(student => [student.name, student.grade, student.number, student.position].join(" | "))
        .join("\n");
      const games = (archive.games || []).filter(game => game.teamId === team.id);
      document.getElementById("archive-edit-games").innerHTML = games.length
        ? games.map((game, index) => `
          <div class="grid sm:grid-cols-2 lg:grid-cols-7 gap-2 rounded-lg border border-violet-200 bg-white p-3" data-archive-game="${escapeHtml(game.id)}">
            <label class="text-[11px] font-bold text-slate-600">Date<input data-field="date" type="date" value="${escapeHtml(game.date || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600">Opponent<input data-field="opponent" value="${escapeHtml(game.opponent || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600">Status<select data-field="status" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs"><option ${game.status === "Final" ? "selected" : ""}>Final</option><option ${game.status === "Upcoming" ? "selected" : ""}>Upcoming</option><option ${game.status === "Live" ? "selected" : ""}>Live</option><option ${game.status === "Cancelled" ? "selected" : ""}>Cancelled</option><option ${game.status === "Postponed" ? "selected" : ""}>Postponed</option></select></label>
            <label class="text-[11px] font-bold text-slate-600">Christwood score<input data-field="cswScore" type="number" value="${escapeHtml(game.cswScore ?? "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600">Opponent score<input data-field="oppScore" type="number" value="${escapeHtml(game.oppScore ?? "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600">Time<input data-field="time" value="${escapeHtml(game.time || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600">Location<input data-field="location" value="${escapeHtml(game.location || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
          </div>`).join("")
        : `<p class="text-xs text-slate-500">No games were included in this archive.</p>`;
      const practices = (archive.practices || []).filter(practice => practice.teamId === team.id);
      document.getElementById("archive-edit-practices").innerHTML = practices.length
        ? practices.map(practice => `
          <div class="grid sm:grid-cols-3 gap-2 rounded-lg border border-violet-200 bg-white p-3" data-archive-practice="${escapeHtml(practice.id)}">
            <label class="text-[11px] font-bold text-slate-600">Date<input data-field="date" type="date" value="${escapeHtml(practice.date || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600">Time<input data-field="time" value="${escapeHtml(practice.time || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600">Location<input data-field="location" value="${escapeHtml(practice.location || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
          </div>`).join("")
        : `<p class="text-xs text-slate-500">No practices were included in this archive.</p>`;
      const photos = (archive.teamPhotos || []).filter(photo => photo.teamId === team.id);
      document.getElementById("archive-edit-photos").innerHTML = photos.length
        ? photos.map(photo => `
          <div class="grid sm:grid-cols-2 gap-2 rounded-lg border border-violet-200 bg-white p-3" data-archive-photo="${escapeHtml(photo.id)}">
            <label class="text-[11px] font-bold text-slate-600">Caption<input data-field="caption" value="${escapeHtml(photo.caption || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600">Public file link<input data-field="url" type="url" value="${escapeHtml(photo.url || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
          </div>`).join("")
        : `<p class="text-xs text-slate-500">No photos or videos were included in this archive.</p>`;
      const forms = (archive.teamForms || []).filter(formItem => formItem.teamId === team.id);
      document.getElementById("archive-edit-forms").innerHTML = forms.length
        ? forms.map(formItem => `
          <div class="grid sm:grid-cols-2 gap-2 rounded-lg border border-violet-200 bg-white p-3" data-archive-form="${escapeHtml(formItem.id)}">
            <label class="text-[11px] font-bold text-slate-600">Form title<input data-field="title" value="${escapeHtml(formItem.title || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600">Description<input data-field="description" value="${escapeHtml(formItem.description || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            <label class="text-[11px] font-bold text-slate-600 sm:col-span-2">Questions (one per line)<textarea data-field="questions" rows="3" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs">${escapeHtml((formItem.questions || []).join("\n"))}</textarea></label>
          </div>`).join("")
        : `<p class="text-xs text-slate-500">No public forms were included in this archive.</p>`;
      const announcements = (archive.announcements || []).filter(item => item.teamId === team.id);
      document.getElementById("archive-edit-announcements").innerHTML = announcements.length
        ? announcements.map(item => `
          <div class="space-y-2 rounded-lg border border-violet-200 bg-white p-3" data-archive-announcement="${escapeHtml(item.id)}">
            <div class="grid sm:grid-cols-3 gap-2">
              <label class="text-[11px] font-bold text-slate-600">Title<input data-field="title" value="${escapeHtml(item.title || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
              <label class="text-[11px] font-bold text-slate-600">Category<input data-field="tag" value="${escapeHtml(item.tag || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
              <label class="text-[11px] font-bold text-slate-600">Date<input data-field="date" value="${escapeHtml(item.date || "")}" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs" /></label>
            </div>
            <label class="block text-[11px] font-bold text-slate-600">Announcement<textarea data-field="body" rows="2" class="block mt-1 w-full px-2 py-1.5 border rounded text-xs">${escapeHtml(item.body || "")}</textarea></label>
          </div>`).join("")
        : `<p class="text-xs text-slate-500">No announcements were included in this archive.</p>`;
    }

    async function saveArchivedSport(event) {
      event.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can edit archives.", "error");
        return;
      }
      const entry = getSelectedArchiveEntry();
      if (!entry) return;
      const { archive, team } = entry;
      const newYear = document.getElementById("archive-edit-year").value.trim();
      if (!/^\d{4}-\d{4}$/.test(newYear)) {
        showToast("Enter the academic year in YYYY-YYYY format.", "error");
        return;
      }
      const newId = `${newYear}-${String(archive.season).toLowerCase()}`;
      const conflictingArchive = (state.archivedSports || []).find(item => item.id === newId && item !== archive);
      if (conflictingArchive) {
        showToast("An archive already exists for that academic year and season. Choose another year.", "error");
        return;
      }
      const photoEdits = (archive.teamPhotos || []).filter(item => item.teamId === team.id).map(photo => {
        const row = [...document.querySelectorAll("#archive-edit-photos [data-archive-photo]")]
          .find(item => item.dataset.archivePhoto === photo.id);
        return { photo, row, url: row?.querySelector('[data-field="url"]').value.trim() || "" };
      });
      if (photoEdits.some(edit => !safePublicMediaUrl(edit.url))) {
        showToast("Archived file links must point to a public Christwood team-photos file.", "error");
        return;
      }
      team.name = document.getElementById("archive-edit-name").value.trim();
      team.coach = document.getElementById("archive-edit-coach").value.trim();
      team.record = document.getElementById("archive-edit-record").value.trim();
      team.email = document.getElementById("archive-edit-email").value.trim();
      team.bio = document.getElementById("archive-edit-bio").value.trim();
      team.roster = document.getElementById("archive-edit-roster").value.split(/\r?\n/)
        .map(line => line.split("|").map(part => part.trim()))
        .filter(parts => parts[0])
        .map(([name, grade = "", number = "", position = ""]) => ({ name, grade, number, position }));
      (archive.games || []).filter(game => game.teamId === team.id).forEach(game => {
        const row = [...document.querySelectorAll("#archive-edit-games [data-archive-game]")]
          .find(item => item.dataset.archiveGame === game.id);
        if (!row) return;
        game.date = row.querySelector('[data-field="date"]').value;
        game.opponent = row.querySelector('[data-field="opponent"]').value.trim();
        game.status = row.querySelector('[data-field="status"]').value;
        const cswScore = row.querySelector('[data-field="cswScore"]').value;
        const oppScore = row.querySelector('[data-field="oppScore"]').value;
        game.cswScore = cswScore === "" ? null : Number(cswScore);
        game.oppScore = oppScore === "" ? null : Number(oppScore);
        game.time = row.querySelector('[data-field="time"]').value.trim();
        game.location = row.querySelector('[data-field="location"]').value.trim();
      });
      (archive.practices || []).filter(practice => practice.teamId === team.id).forEach(practice => {
        const row = [...document.querySelectorAll("#archive-edit-practices [data-archive-practice]")]
          .find(item => item.dataset.archivePractice === practice.id);
        if (!row) return;
        practice.date = row.querySelector('[data-field="date"]').value;
        practice.time = row.querySelector('[data-field="time"]').value.trim();
        practice.location = row.querySelector('[data-field="location"]').value.trim();
      });
      photoEdits.forEach(({ photo, row, url }) => {
        photo.url = safePublicMediaUrl(url);
        photo.caption = row.querySelector('[data-field="caption"]').value.trim();
      });
      (archive.teamForms || []).filter(formItem => formItem.teamId === team.id).forEach(formItem => {
        const row = [...document.querySelectorAll("#archive-edit-forms [data-archive-form]")]
          .find(item => item.dataset.archiveForm === formItem.id);
        if (!row) return;
        formItem.title = row.querySelector('[data-field="title"]').value.trim();
        formItem.description = row.querySelector('[data-field="description"]').value.trim();
        formItem.questions = row.querySelector('[data-field="questions"]').value.split(/\r?\n/).map(question => question.trim()).filter(Boolean);
      });
      (archive.announcements || []).filter(item => item.teamId === team.id).forEach(item => {
        const row = [...document.querySelectorAll("#archive-edit-announcements [data-archive-announcement]")]
          .find(entry => entry.dataset.archiveAnnouncement === item.id);
        if (!row) return;
        item.title = row.querySelector('[data-field="title"]').value.trim();
        item.tag = row.querySelector('[data-field="tag"]').value.trim();
        item.date = row.querySelector('[data-field="date"]').value.trim();
        item.body = row.querySelector('[data-field="body"]').value.trim();
      });
      archive.academicYear = newYear;
      archive.id = newId;
      await saveArchiveChanges("Archived sport updated.");
    }

    async function deleteArchivedSport() {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can delete archives.", "error");
        return;
      }
      const entry = getSelectedArchiveEntry();
      if (!entry) return;
      if (!(await requireAdPassword({
        title: "Delete this sports archive?",
        message: `This permanently deletes the archived copy of ${entry.team.name} for ${entry.archive.academicYear}.`,
        confirmLabel: "Delete Archive"
      }))) return;
      const { archive, team } = entry;
      for (const key of ["teams", "games", "practices", "teamPhotos", "teamForms", "announcements"]) {
        archive[key] = (archive[key] || []).filter(item => key === "teams" ? item.id !== team.id : item.teamId !== team.id);
      }
      if (!archive.teams.length) state.archivedSports = state.archivedSports.filter(item => item !== archive);
      await saveArchiveChanges(`${team.name} archive deleted.`);
    }

    async function uploadAdminTeamMedia(e) {
      e.preventDefault();
      const teamId = document.getElementById("admin-media-team-select")?.value;
      const fileInput = document.getElementById("admin-media-file");
      const caption = document.getElementById("admin-media-caption").value.trim();
      const displaySize = document.getElementById("admin-media-size")?.value || "standard";
      const file = fileInput && fileInput.files && fileInput.files[0];
      if (!teamId || !file) return;

      const isVideo = (file.type || "").startsWith("video/");
      const path = `${teamId}/${crypto.randomUUID()}_${file.name.replace(/[^a-z0-9._-]/gi, "_")}`;
      showToast(isVideo ? "Preparing team video. Compression can take as long as the clip..." : "Uploading team photo...", "info");

      const upload = await uploadTeamPhotoObject(path, file);
      if (!upload.ok) {
        showToast("Upload failed: " + upload.error + (upload.cleanupError ? " Cleanup also failed: " + upload.cleanupError : ""), "error");
        return;
      }
      if (upload.compressed) {
        showToast(`Media optimized from ${PortalTools.formatStorageBytes(upload.originalSize)} to ${PortalTools.formatStorageBytes(upload.newSize)}.`, "info");
      }

      state.teamPhotos.unshift({
        id: `photo-${crypto.randomUUID()}`,
        teamId,
        url: upload.publicUrl,
        storagePath: upload.storagePath || path,
        caption,
        mediaType: isVideo ? "video" : "image",
        displaySize,
        uploadedBy: currentSession.name
      });

      persistState();
      e.target.reset();
      document.getElementById("admin-media-team-select").value = teamId;
      renderAdminMediaManager();
      if (activeSportPageId === teamId) {
        const team = state.teams.find(t => t.id === teamId);
        if (team) renderSportPageContent(team);
      }
      showToast(isVideo ? "Video uploaded to team gallery!" : "Photo uploaded to team gallery!", "success");
    }

    function renderAdminMediaManager() {
      updateStorageCleanupVisibility();
      const sel = document.getElementById("admin-media-team-select");
      const grid = document.getElementById("admin-media-grid");
      const countEl = document.getElementById("admin-media-count");
      if (!sel || !grid) return;
      const teamId = sel.value;
      const items = getCurrentSeasonData().teamPhotos.filter(p => p.teamId === teamId && safePublicMediaUrl(p.url));
      if (countEl) countEl.textContent = `${items.length} item${items.length === 1 ? "" : "s"}`;
      if (items.length === 0) {
        grid.innerHTML = `<p class="text-xs text-slate-500 col-span-full">No photos or videos uploaded for this program yet.</p>`;
        return;
      }
      grid.innerHTML = items.map(item => {
        const isVid = isVideoMediaItem(item);
        const sizeKey = item.displaySize || "standard";
        return `
          <div class="rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 flex flex-col justify-between shadow-sm">
            ${isVid
              ? `<div class="bg-slate-900"><video src="${escapeHtml(safePublicMediaUrl(item.url))}" controls playsinline preload="metadata" class="w-full max-h-56 object-contain"></video></div>`
              : `<div data-ui-action="openMediaLightbox" data-media-url="${escapeHtml(safePublicMediaUrl(item.url))}" data-media-type="image" data-media-caption="${escapeHtml(item.caption || "")}" role="button" tabindex="0" class="bg-slate-100 p-2 cursor-zoom-in"><img src="${escapeHtml(safePublicMediaUrl(item.url))}" alt="${escapeHtml(item.caption)}" class="w-full h-auto max-h-56 object-contain mx-auto rounded-lg" /></div>`
            }
            <div class="p-3 bg-white border-t border-slate-100 space-y-2 text-xs">
              <div class="font-semibold text-slate-800">${escapeHtml(item.caption)}</div>
              <div class="flex items-center justify-between gap-2">
                ${!isVid ? `
                  <select data-ui-event="change" data-ui-action="updateTeamPhotoSize" data-photo-id="${escapeHtml(item.id)}" class="px-2 py-1 rounded-lg border border-slate-300 bg-slate-50 text-[11px] font-semibold">
                    <option value="compact" ${sizeKey === "compact" ? "selected" : ""}>Compact</option>
                    <option value="standard" ${sizeKey === "standard" ? "selected" : ""}>Standard</option>
                    <option value="large" ${sizeKey === "large" ? "selected" : ""}>Large / Wide</option>
                    <option value="full" ${sizeKey === "full" ? "selected" : ""}>Full Width</option>
                  </select>
                ` : `<span class="px-2 py-0.5 rounded bg-sky-100 text-christwood-blue font-bold text-[10px] uppercase">Video</span>`}
                <button type="button" data-ui-action="deleteTeamPhoto" data-photo-id="${escapeHtml(item.id)}" data-storage-path="${escapeHtml(item.storagePath || "")}" class="text-rose-600 font-bold hover:underline">Delete</button>
              </div>
            </div>
          </div>
        `;
      }).join("");
    }

    function updateStorageCleanupVisibility() {
      const card = document.getElementById("admin-storage-cleanup-card");
      if (!card) return;
      const isAd = currentSession?.role === "AD";
      card.classList.toggle("hidden", !isAd);
      if (!isAd) {
        storageCleanupScan = null;
        setStorageCleanupBusy(false);
        renderStorageCleanupSummary();
      }
    }

    function setStorageCleanupBusy(busy) {
      storageCleanupBusy = busy;
      updateStorageCleanupButtons();
    }

    function getStorageCleanupAgeDays() {
      const value = Number(document.getElementById("storage-cleanup-age")?.value || 90);
      return Math.max(1, Math.min(3650, Number.isFinite(value) ? value : 90));
    }

    function handleStorageCleanupAgeChange() {
      updateStorageCleanupButtons();
      if (!storageCleanupScan) return;
      if (Number(storageCleanupScan.ageDays) !== getStorageCleanupAgeDays()) {
        setStorageCleanupStatus("Age changed. Scan storage again before removing old chat media.", "info");
      } else {
        setStorageCleanupStatus(`Scan is current for ${storageCleanupScan.ageDays} days.`, "success");
      }
    }

    function updateStorageCleanupButtons() {
      const scan = storageCleanupScan;
      const selectedAge = getStorageCleanupAgeDays();
      const enabled = {
        "btn-cleanup-orphan-chat": Boolean(scan && scan.chatOrphans.length),
        "btn-cleanup-orphan-photos": Boolean(scan && scan.teamOrphans.length),
        "btn-cleanup-old-chat": Boolean(scan && scan.oldMessages.length && Number(scan.ageDays) === selectedAge)
      };
      Object.entries(enabled).forEach(([id, canRun]) => {
        const button = document.getElementById(id);
        if (button) button.disabled = storageCleanupBusy || !canRun;
      });
      const scanButton = document.getElementById("btn-scan-storage");
      if (scanButton) scanButton.disabled = storageCleanupBusy;
    }

    function setStorageCleanupStatus(message, tone = "info") {
      const element = document.getElementById("storage-cleanup-status");
      if (!element) return;
      element.textContent = message;
      element.className = "text-xs mt-3 " + (
        tone === "error" ? "text-rose-600" :
        tone === "success" ? "text-emerald-700" :
        "text-slate-500"
      );
    }

    function storageCleanupTotalSize(objects) {
      return (objects || []).reduce((sum, object) => sum + Number(object.size || 0), 0);
    }

    function addTeamPhotoUrlPath(paths, value) {
      PortalTools.extractTeamPhotoPaths({ url: value }).forEach(path => paths.add(path));
    }

    function getReferencedTeamPhotoPaths(source = state) {
      const paths = new Set();
      const collect = photos => (photos || []).forEach(photo => {
        PortalTools.extractTeamPhotoPaths(photo).forEach(path => paths.add(path));
      });
      const collectAnnouncements = items => (items || []).forEach(item => {
        addTeamPhotoUrlPath(paths, item?.mediaUrl);
        addTeamPhotoUrlPath(paths, item?.linkUrl);
      });
      collect(source.teamPhotos);
      collectAnnouncements(source.announcements);
      (source.archivedSports || []).forEach(archive => {
        collect(archive.teamPhotos);
        collectAnnouncements(archive.announcements);
      });
      return paths;
    }

    async function listAllStorageObjects(bucket) {
      const files = [];
      const pageSize = 100;
      async function walk(prefix) {
        let offset = 0;
        while (true) {
          const { data, error } = await supabaseClient.storage.from(bucket).list(prefix, {
            limit: pageSize,
            offset,
            sortBy: { column: "name", order: "asc" }
          });
          if (error) throw new Error(error.message);
          if (!data || data.length === 0) break;
          for (const item of data) {
            const path = prefix ? `${prefix}/${item.name}` : item.name;
            if (item.id === null) {
              await walk(path);
            } else {
              files.push({
                path,
                size: Number(item.metadata?.size || 0),
                updatedAt: item.updated_at || item.created_at || ""
              });
            }
          }
          if (data.length < pageSize) break;
          offset += data.length;
        }
      }
      await walk("");
      return files;
    }

    async function fetchChatMediaMessages() {
      const rows = new Map();
      const pageSize = 1000;
      for (const column of ["message", "media_url"]) {
        let from = 0;
        while (true) {
          let query = supabaseClient
            .from("csw_chat_messages")
            .select("id,message,media_url,created_at,channel_id,sender_id,sender_name,sender_email")
            .range(from, from + pageSize - 1);
          query = column === "message"
            ? query.like("message", "%[MEDIA:%")
            : query.like("media_url", "%chat-media/%");
          const { data, error } = await query;
          if (error) throw new Error(error.message);
          if (!data || data.length === 0) break;
          for (const row of data) rows.set(String(row.id), row);
          if (data.length < pageSize) break;
          from += data.length;
        }
      }
      return [...rows.values()];
    }

    function getStorageTeamLookup(source = state) {
      const lookup = new Map();
      const addTeam = (team, season, archivedYear = "") => {
        if (!team?.id || lookup.has(team.id)) return;
        lookup.set(team.id, {
          name: team.name || team.id,
          season: season || team.season || "",
          archivedYear
        });
      };
      (source?.teams || []).forEach(team => addTeam(team, team.season));
      (source?.archivedSports || []).forEach(archive => {
        (archive?.teams || []).forEach(team => addTeam(team, archive.season, archive.academicYear || ""));
      });
      return lookup;
    }

    function decodeChatChannelKey(channelKey) {
      const value = String(channelKey || "");
      if (!/^c_[A-Za-z0-9_-]+$/.test(value)) return "";
      try {
        const base64 = value.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
        const binary = atob(padded);
        const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
        return new TextDecoder().decode(bytes);
      } catch {
        return "";
      }
    }

    function getStorageChannelDetails(channelId, teamLookup) {
      const id = String(channelId || "");
      if (!id) return { label: "Unknown channel", team: null };
      if (id.startsWith("team:")) {
        const team = teamLookup.get(id.slice(5)) || null;
        return { label: team ? `${team.name} team chat` : "Deleted team chat", team };
      }
      const group = (state.chatGroups || []).find(item => item.id === id);
      if (group) {
        const team = group.teamId ? (teamLookup.get(group.teamId) || null) : null;
        return { label: group.name || "Custom group", team };
      }
      return { label: "Deleted or unknown group", team: null };
    }

    function getStorageChannelDetailsFromKey(channelKey, teamLookup) {
      return getStorageChannelDetails(decodeChatChannelKey(channelKey), teamLookup);
    }

    function getStorageTeamLabel(team) {
      if (!team) return "Unknown sport";
      const detail = [team.season, team.archivedYear].filter(Boolean).join(", ");
      return detail ? `${team.name} (${detail})` : team.name;
    }

    function getStorageMediaKind(path) {
      const extension = String(path || "").split("?")[0].split(".").pop().toLowerCase();
      if (["mp4", "webm", "ogg", "mov", "m4v", "avi"].includes(extension)) return "video";
      if (["avif", "gif", "jpeg", "jpg", "png", "webp"].includes(extension)) return "image";
      return "file";
    }

    function getStorageFileLabel(path) {
      const base = String(path || "").split("/").pop() || "Unknown file";
      return base
        .replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_/i, "")
        .replace(/^\d{10,}_/, "");
    }

    function getStorageTeamIdFromPath(path, teamLookup) {
      const segments = String(path || "").split("/").filter(Boolean);
      for (const segment of segments) {
        if (teamLookup.has(segment)) return segment;
        if (segment.startsWith("team_") && teamLookup.has(segment.slice(5))) return segment.slice(5);
      }
      return segments[0] || "";
    }

    function getStorageMediaTypeLabel(kind) {
      return kind === "video" ? "Video" : kind === "image" ? "Photo" : "File";
    }

    function formatStorageDate(value) {
      const date = new Date(value || 0);
      return Number.isNaN(date.getTime())
        ? "Unknown date"
        : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    }

    function getStorageTeamPhotoUrl(path) {
      try {
        return supabaseClient?.storage.from("team-photos").getPublicUrl(path)?.data?.publicUrl || "";
      } catch {
        return "";
      }
    }

    function storageCleanupSection(title, summary, body, emptyMessage) {
      return `<section class="rounded-xl border border-slate-200 bg-white p-3">
        <div class="flex flex-wrap items-baseline justify-between gap-2 mb-2">
          <h4 class="text-xs font-bold uppercase tracking-wide text-slate-700">${escapeHtml(title)}</h4>
          <span class="text-[11px] text-slate-500">${escapeHtml(summary)}</span>
        </div>
        ${body || `<p class="text-xs text-slate-500">${escapeHtml(emptyMessage)}</p>`}
      </section>`;
    }

    function renderStorageTeamOrphanDetails(objects, teamLookup) {
      const rows = (objects || []).slice(0, 50).map(object => {
        const teamId = getStorageTeamIdFromPath(object.path, teamLookup);
        const team = teamLookup.get(teamId) || null;
        const kind = getStorageMediaKind(object.path);
        const publicUrl = kind === "image" ? getStorageTeamPhotoUrl(object.path) : "";
        const preview = publicUrl
          ? `<img src="${escapeHtml(publicUrl)}" alt="" loading="lazy" class="w-12 h-12 rounded-lg object-cover border border-slate-200" />`
          : `<span class="inline-flex w-12 h-12 items-center justify-center rounded-lg bg-slate-100 text-slate-500 text-[10px] font-bold">${kind === "video" ? "VIDEO" : "FILE"}</span>`;
        return `<tr class="border-b border-slate-100 align-top">
          <td class="py-2 pr-2">${preview}</td>
          <td class="py-2 pr-2 min-w-[12rem]">
            <div class="font-semibold text-slate-800 break-all">${escapeHtml(getStorageFileLabel(object.path))}</div>
            <div class="text-[10px] text-slate-400 break-all">${escapeHtml(object.path)}</div>
          </td>
          <td class="py-2 pr-2">${escapeHtml(getStorageTeamLabel(team))}${team ? "" : `<div class="text-[10px] text-slate-400">${escapeHtml(teamId || "No team folder")}</div>`}</td>
          <td class="py-2 pr-2 whitespace-nowrap">${escapeHtml(getStorageMediaTypeLabel(kind))}</td>
          <td class="py-2 pr-2 whitespace-nowrap">${escapeHtml(PortalTools.formatStorageBytes(object.size))}</td>
          <td class="py-2 whitespace-nowrap">${escapeHtml(formatStorageDate(object.updatedAt))}</td>
        </tr>`;
      }).join("");
      const body = rows ? `<div class="overflow-x-auto"><table class="w-full text-left text-xs">
        <thead><tr class="border-b border-slate-200 text-[10px] uppercase text-slate-500">
          <th class="py-1.5 pr-2">Preview</th><th class="py-1.5 pr-2">File</th><th class="py-1.5 pr-2">Sport</th><th class="py-1.5 pr-2">Type</th><th class="py-1.5 pr-2">Size</th><th class="py-1.5">Uploaded</th>
        </tr></thead><tbody>${rows}</tbody></table></div>` : "";
      return storageCleanupSection("Unused team photos", `${(objects || []).length} file(s)`, body, "No unused team photos found.");
    }

    function renderStorageChatOrphanDetails(objects, teamLookup) {
      const rows = (objects || []).slice(0, 50).map(object => {
        const [channelKey, senderId] = String(object.path || "").split("/");
        const channel = getStorageChannelDetailsFromKey(channelKey, teamLookup);
        const kind = getStorageMediaKind(object.path);
        return `<tr class="border-b border-slate-100 align-top">
          <td class="py-2 pr-2 min-w-[12rem]">
            <div class="font-semibold text-slate-800 break-all">${escapeHtml(getStorageFileLabel(object.path))}</div>
            <div class="text-[10px] text-slate-400 break-all">${escapeHtml(object.path)}</div>
          </td>
          <td class="py-2 pr-2">${escapeHtml(channel.label)}</td>
          <td class="py-2 pr-2">${escapeHtml(channel.team ? getStorageTeamLabel(channel.team) : "—")}</td>
          <td class="py-2 pr-2 text-[11px] text-slate-500 break-all">${escapeHtml(senderId || "Unknown sender")}</td>
          <td class="py-2 pr-2 whitespace-nowrap">${escapeHtml(getStorageMediaTypeLabel(kind))}</td>
          <td class="py-2 pr-2 whitespace-nowrap">${escapeHtml(PortalTools.formatStorageBytes(object.size))}</td>
          <td class="py-2 pr-2 whitespace-nowrap">${escapeHtml(formatStorageDate(object.updatedAt))}</td>
          <td class="py-2 whitespace-nowrap">${kind === "file" ? "" : `<button type="button" data-ui-action="openStorageChatMedia" data-storage-path="${escapeHtml(object.path)}" data-media-type="${kind}" class="text-christwood-royal font-bold hover:underline">View</button>`}</td>
        </tr>`;
      }).join("");
      const body = rows ? `<div class="overflow-x-auto"><table class="w-full text-left text-xs">
        <thead><tr class="border-b border-slate-200 text-[10px] uppercase text-slate-500">
          <th class="py-1.5 pr-2">File</th><th class="py-1.5 pr-2">Channel</th><th class="py-1.5 pr-2">Sport</th><th class="py-1.5 pr-2">Sender ID</th><th class="py-1.5 pr-2">Type</th><th class="py-1.5 pr-2">Size</th><th class="py-1.5 pr-2">Uploaded</th><th class="py-1.5">Preview</th>
        </tr></thead><tbody>${rows}</tbody></table></div>` : "";
      return storageCleanupSection("Orphaned chat media", `${(objects || []).length} file(s)`, body, "No orphaned chat media found.");
    }

    function renderStorageOldChatDetails(messages, chatObjectByPath, teamLookup, ageDays) {
      const rows = (messages || []).slice(0, 50).map(row => {
        const channel = getStorageChannelDetails(row.channel_id, teamLookup);
        const paths = PortalTools.extractChatMediaPaths(`${row.message || ""} ${row.media_url || ""}`);
        const media = paths.length ? paths.map(path => {
          const object = chatObjectByPath.get(path);
          const kind = getStorageMediaKind(path);
          const size = object ? PortalTools.formatStorageBytes(object.size) : "Unknown size";
          const view = kind === "file" ? "" : `<button type="button" data-ui-action="openStorageChatMedia" data-storage-path="${escapeHtml(path)}" data-media-type="${kind}" class="text-christwood-royal font-bold hover:underline">View</button>`;
          return `<div class="py-0.5"><span class="font-semibold text-slate-700 break-all">${escapeHtml(getStorageFileLabel(path))}</span> <span class="text-slate-500">${escapeHtml(getStorageMediaTypeLabel(kind))} · ${escapeHtml(size)}</span> ${view}</div>`;
        }).join("") : `<span class="text-slate-400">No media path</span>`;
        const preview = String(row.message || "")
          .replace(/\[MEDIA:(?:image|video):chat-media\/[^\]]+\]/g, "")
          .replace(/\s+/g, " ")
          .trim();
        const message = preview ? (preview.length > 160 ? `${preview.slice(0, 159)}…` : preview) : "(media only)";
        return `<tr class="border-b border-slate-100 align-top">
          <td class="py-2 pr-2 whitespace-nowrap">${escapeHtml(formatStorageDate(row.created_at))}</td>
          <td class="py-2 pr-2">${escapeHtml(channel.team ? getStorageTeamLabel(channel.team) : "—")}</td>
          <td class="py-2 pr-2">${escapeHtml(channel.label)}</td>
          <td class="py-2 pr-2">${escapeHtml(row.sender_name || row.sender_email || "Unknown sender")}</td>
          <td class="py-2 pr-2 min-w-[14rem] text-slate-700">${escapeHtml(message)}</td>
          <td class="py-2 min-w-[14rem]">${media}</td>
        </tr>`;
      }).join("");
      const body = rows ? `<div class="overflow-x-auto"><table class="w-full text-left text-xs">
        <thead><tr class="border-b border-slate-200 text-[10px] uppercase text-slate-500">
          <th class="py-1.5 pr-2">Date</th><th class="py-1.5 pr-2">Sport</th><th class="py-1.5 pr-2">Channel</th><th class="py-1.5 pr-2">Sender</th><th class="py-1.5 pr-2">Message</th><th class="py-1.5">Media</th>
        </tr></thead><tbody>${rows}</tbody></table></div>` : "";
      return storageCleanupSection(`Old chat media (${ageDays}d)`, `${(messages || []).length} message(s)`, body, `No chat messages older than ${ageDays} days contain media.`);
    }

    function renderStorageCleanupDetails() {
      const element = document.getElementById("storage-cleanup-details");
      if (!element) return;
      if (!storageCleanupScan) {
        element.innerHTML = "";
        return;
      }
      const scan = storageCleanupScan;
      const teamLookup = scan.teamLookup || getStorageTeamLookup();
      const chatObjectByPath = new Map((scan.chatObjects || []).map(object => [object.path, object]));
      element.innerHTML = [
        renderStorageTeamOrphanDetails(scan.teamOrphans, teamLookup),
        renderStorageChatOrphanDetails(scan.chatOrphans, teamLookup),
        renderStorageOldChatDetails(scan.oldMessages, chatObjectByPath, teamLookup, scan.ageDays)
      ].join("");
    }

    function renderStorageCleanupSummary() {
      const element = document.getElementById("storage-cleanup-summary");
      if (!element) return;
      if (!storageCleanupScan) {
        element.innerHTML = `<p class="text-xs text-slate-500 col-span-full">Run a scan to see storage use and cleanup candidates.</p>`;
        renderStorageCleanupDetails();
        updateStorageCleanupButtons();
        return;
      }
      const scan = storageCleanupScan;
      const cards = [
        ["Chat media", `${scan.chatObjects.length} files`, PortalTools.formatStorageBytes(storageCleanupTotalSize(scan.chatObjects))],
        ["Team photos", `${scan.teamObjects.length} files`, PortalTools.formatStorageBytes(storageCleanupTotalSize(scan.teamObjects))],
        ["Orphaned chat media", `${scan.chatOrphans.length} files`, PortalTools.formatStorageBytes(storageCleanupTotalSize(scan.chatOrphans))],
        ["Unused team photos", `${scan.teamOrphans.length} files`, PortalTools.formatStorageBytes(storageCleanupTotalSize(scan.teamOrphans))],
        [`Old chat media (${scan.ageDays}d)`, `${scan.oldMessages.length} messages`, PortalTools.formatStorageBytes(storageCleanupTotalSize(scan.oldChatObjects))]
      ];
      element.innerHTML = cards.map(([label, value, detail]) => `
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-bold uppercase tracking-wide text-slate-500">${escapeHtml(label)}</div>
          <div class="text-sm font-bold text-slate-900 mt-1">${escapeHtml(value)}</div>
          <div class="text-[11px] text-slate-500">${escapeHtml(detail)}</div>
        </div>
      `).join("");
      renderStorageCleanupDetails();
      updateStorageCleanupButtons();
    }

    async function fetchStorageReferenceState({ allowFallback = true } = {}) {
      try {
        const { data, error } = await supabaseClient.rpc("get_csw_forces_state");
        if (!error && data && typeof data === "object" && !Array.isArray(data)) return data;
      } catch {
        // Fall back to the locally loaded state only for previews.
      }
      return allowFallback ? state : null;
    }

    async function fetchChatMediaReferencePaths() {
      try {
        const rows = await fetchChatMediaMessages();
        const paths = new Set();
        for (const row of rows) {
          for (const path of PortalTools.extractChatMediaPaths(`${row.message || ""} ${row.media_url || ""}`)) {
            paths.add(path);
          }
        }
        return paths;
      } catch {
        return null;
      }
    }

    async function scanStorageCleanup() {
      if (storageCleanupBusy) return;
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can scan storage.", "error");
        return;
      }
      setStorageCleanupBusy(true);
      setStorageCleanupStatus("Scanning storage objects and chat references...");
      try {
        const ageDays = getStorageCleanupAgeDays();
        const [chatObjects, teamObjects, mediaMessages, referenceState] = await Promise.all([
          listAllStorageObjects("chat-media"),
          listAllStorageObjects("team-photos"),
          fetchChatMediaMessages(),
          fetchStorageReferenceState()
        ]);
        const chatRefs = new Set();
        for (const row of mediaMessages) {
          for (const path of PortalTools.extractChatMediaPaths(`${row.message || ""} ${row.media_url || ""}`)) {
            chatRefs.add(path);
          }
        }
        const teamRefs = getReferencedTeamPhotoPaths(referenceState);
        const teamLookup = getStorageTeamLookup(referenceState);
        const cutoff = Date.now() - ageDays * 24 * 60 * 60 * 1000;
        const orphanCutoff = Date.now() - 24 * 60 * 60 * 1000;
        const isOrphanCandidate = object => {
          const timestamp = new Date(object.updatedAt || 0).getTime();
          return !timestamp || timestamp < orphanCutoff;
        };
        const oldMessages = mediaMessages.filter(row => {
          const createdAt = new Date(row.created_at || 0).getTime();
          return createdAt && createdAt < cutoff;
        });
        const oldPaths = new Set();
        for (const row of oldMessages) {
          for (const path of PortalTools.extractChatMediaPaths(`${row.message || ""} ${row.media_url || ""}`)) {
            oldPaths.add(path);
          }
        }
        storageCleanupScan = {
          ageDays,
          chatObjects,
          teamObjects,
          chatOrphans: chatObjects.filter(object => !chatRefs.has(object.path) && isOrphanCandidate(object)),
          teamOrphans: teamObjects.filter(object => !teamRefs.has(object.path) && isOrphanCandidate(object)),
          oldMessages,
          oldChatObjects: chatObjects.filter(object => oldPaths.has(object.path)),
          teamLookup,
          scannedAt: new Date()
        };
        renderStorageCleanupSummary();
        setStorageCleanupStatus(
          `Scan complete. ${storageCleanupScan.chatOrphans.length} orphaned chat file(s) and ${storageCleanupScan.teamOrphans.length} unused team photo(s) found.`,
          "success"
        );
      } catch (error) {
        storageCleanupScan = null;
        renderStorageCleanupSummary();
        setStorageCleanupStatus(error?.message || "Storage scan failed.", "error");
      } finally {
        setStorageCleanupBusy(false);
      }
    }

    async function deleteStorageObjects(bucket, paths, label) {
      const batchSize = 100;
      let deleted = 0;
      const errors = [];
      for (let index = 0; index < paths.length; index += batchSize) {
        const batch = paths.slice(index, index + batchSize);
        const { error } = await supabaseClient.storage.from(bucket).remove(batch);
        if (error) errors.push(error.message);
        else deleted += batch.length;
        setStorageCleanupStatus(`Deleting ${label}: ${Math.min(index + batch.length, paths.length)} / ${paths.length}...`);
      }
      return { deleted, errors };
    }

    async function deleteOrphanedChatMedia() {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can clean up storage.", "error");
        return;
      }
      if (!storageCleanupScan) {
        showToast("Scan storage first.", "error");
        return;
      }
      const candidates = storageCleanupScan.chatOrphans.map(object => object.path).filter(Boolean);
      if (!candidates.length) {
        showToast("No orphaned chat media found.", "info");
        return;
      }
      setStorageCleanupBusy(true);
      let shouldRescan = false;
      try {
        const referenced = await fetchChatMediaReferencePaths();
        if (!referenced) {
          setStorageCleanupStatus("Could not verify current chat references. Scan storage again.", "error");
          return;
        }
        const paths = candidates.filter(path => !referenced.has(path));
        if (!paths.length) {
          setStorageCleanupStatus("Those chat files are now referenced. Scan storage again.", "info");
          return;
        }
        if (paths.length !== candidates.length) {
          showToast(`${candidates.length - paths.length} chat file(s) are now referenced and were skipped.`, "info");
        }
        if (!(await appConfirm({
          title: "Delete orphaned chat media?",
          message: `Delete ${paths.length} orphaned chat media file(s)? This cannot be undone.`,
          confirmLabel: "Delete Files"
        }))) return;
        const result = await deleteStorageObjects("chat-media", paths, "orphaned chat media");
        setStorageCleanupStatus(
          result.errors.length
            ? `Deleted ${result.deleted} of ${paths.length} file(s). First error: ${result.errors[0]}`
            : `Deleted ${paths.length} orphaned chat media file(s).`,
          result.errors.length ? "error" : "success"
        );
        shouldRescan = result.errors.length === 0;
      } catch (error) {
        setStorageCleanupStatus(error?.message || "Orphaned chat media cleanup failed.", "error");
      } finally {
        setStorageCleanupBusy(false);
      }
      if (shouldRescan) await scanStorageCleanup();
    }

    async function deleteOrphanedTeamPhotos() {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can clean up storage.", "error");
        return;
      }
      if (!storageCleanupScan) {
        showToast("Scan storage first.", "error");
        return;
      }
      const candidates = storageCleanupScan.teamOrphans.map(object => object.path).filter(Boolean);
      if (!candidates.length) {
        showToast("No unused team photos found.", "info");
        return;
      }
      setStorageCleanupBusy(true);
      let shouldRescan = false;
      try {
        const referenceState = await fetchStorageReferenceState({ allowFallback: false });
        if (!referenceState) {
          setStorageCleanupStatus("Could not verify current photo references. Scan storage again.", "error");
          return;
        }
        const referenced = getReferencedTeamPhotoPaths(referenceState);
        const paths = candidates.filter(path => !referenced.has(path));
        if (!paths.length) {
          setStorageCleanupStatus("Those photos are now referenced. Scan storage again.", "info");
          return;
        }
        if (paths.length !== candidates.length) {
          showToast(`${candidates.length - paths.length} photo(s) are now referenced and were skipped.`, "info");
        }
        if (!(await appConfirm({
          title: "Delete unused team media?",
          message: `Delete ${paths.length} unused team photo(s) or video(s)? This cannot be undone.`,
          confirmLabel: "Delete Media"
        }))) return;
        const result = await deleteStorageObjects("team-photos", paths, "unused team photos");
        setStorageCleanupStatus(
          result.errors.length
            ? `Deleted ${result.deleted} of ${paths.length} file(s). First error: ${result.errors[0]}`
            : `Deleted ${paths.length} unused team photo(s).`,
          result.errors.length ? "error" : "success"
        );
        shouldRescan = result.errors.length === 0;
      } catch (error) {
        setStorageCleanupStatus(error?.message || "Unused team photo cleanup failed.", "error");
      } finally {
        setStorageCleanupBusy(false);
      }
      if (shouldRescan) await scanStorageCleanup();
    }

    async function deleteOldChatMedia() {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can clean up storage.", "error");
        return;
      }
      if (!storageCleanupScan) {
        showToast("Scan storage first.", "error");
        return;
      }
      const ageDays = getStorageCleanupAgeDays();
      if (Number(storageCleanupScan.ageDays) !== ageDays) {
        setStorageCleanupStatus("Scan storage again with the selected age before removing old chat media.", "error");
        return;
      }
      setStorageCleanupBusy(true);
      setStorageCleanupStatus("Checking old chat media...");
      let shouldRescan = false;
      try {
        const mediaMessages = await fetchChatMediaMessages();
        const cutoff = Date.now() - ageDays * 24 * 60 * 60 * 1000;
        const messageCount = mediaMessages.filter(row => {
          const createdAt = new Date(row.created_at || 0).getTime();
          return createdAt && createdAt < cutoff;
        }).length;
        if (!messageCount) {
          setStorageCleanupStatus("No old chat media found for that age.", "info");
          return;
        }
        if (!(await appConfirm({
          title: "Remove old chat media?",
          message: `Remove photos/videos from ${messageCount} chat message(s) older than ${ageDays} days? The message text stays, but the media files are deleted. This cannot be undone.`,
          confirmLabel: "Remove Media"
        }))) {
          setStorageCleanupStatus("Old chat media removal cancelled.", "info");
          return;
        }
        setStorageCleanupStatus("Removing old chat media...");
        const { data, error } = await supabaseClient.rpc("admin_cleanup_old_chat_media", { p_days: ageDays });
        if (error) throw new Error(error.message);
        const result = data && typeof data === "object" ? data : {};
        const paths = (Array.isArray(result.paths) ? result.paths : []).filter(path =>
          typeof path === "string" && path && !path.split("/").some(part => part === "." || part === "..")
        );
        const removedMessages = Number(result.messages || 0);
        const deletion = paths.length
          ? await deleteStorageObjects("chat-media", paths, "old chat media")
          : { deleted: 0, errors: [] };
        setStorageCleanupStatus(
          `Removed media from ${removedMessages} message(s); deleted ${deletion.deleted} of ${paths.length} file(s).` +
          (deletion.errors.length ? ` First error: ${deletion.errors[0]}` : ""),
          deletion.errors.length ? "error" : "success"
        );
        shouldRescan = deletion.errors.length === 0;
      } catch (error) {
        setStorageCleanupStatus(error?.message || "Old chat media cleanup failed.", "error");
      } finally {
        setStorageCleanupBusy(false);
      }
      if (shouldRescan) await scanStorageCleanup();
    }

    function populateAdminTeamDropdowns() {
      const allowedTeams = currentSession.role === "AD"
        ? state.teams
        : state.teams.filter(t => canStaffManageTeam(currentSession, t.id));

      const opts = allowedTeams.map(t => {
        const teamSeason = typeof resolveTeamSeason === "function" ? resolveTeamSeason(t) : null;
        const label = teamSeason?.name || t.season || "";
        return `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${escapeHtml(label)})</option>`;
      }).join("");
      ["new-game-team", "prac-team-select", "attendance-summary-team", "admin-team-selector", "admin-roster-team-selector", "excusal-team-select", "admin-media-team-select"].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        const prev = el.value;
        el.innerHTML = opts;
        if ([...el.options].some(o => o.value === prev)) el.value = prev;
      });
      populateExcusalRosterCheckboxes();
      const gameTeamSelect = document.getElementById("new-game-team");
      if (gameTeamSelect?.value) renderGameParticipantPicker("new-game-participants", gameTeamSelect.value);
    }

    const GAME_LEVELS = ["Varsity", "JV", "Freshman"];

    function gameParticipantPlayers(teamId) {
      const team = state.teams.find(item => item.id === teamId);
      if (!team) return { team: null, players: [] };
      const groups = TeamOperationsTools.getRosterGroups(team);
      const groupNames = new Map(groups.map(group => [group.id, group.name]));
      const rosterPlayers = (team.roster || [])
        .filter(player => player && String(player.email || "").trim())
        .map(player => ({
          ...player,
          email: String(player.email).trim().toLowerCase(),
          groupName: groupNames.get(player.groupId) || ""
        }));
      const directoryPlayers = rosterPlayers.length === 0
        ? (state.studentDirectory || [])
          .filter(student => student.email && (student.teamIds || []).includes(teamId))
          .map(student => ({
            name: student.name,
            email: String(student.email).trim().toLowerCase(),
            grade: student.grade,
            number: "",
            position: "",
            groupId: null,
            groupName: ""
          }))
        : [];
      const players = (rosterPlayers.length ? rosterPlayers : directoryPlayers)
        .sort((a, b) => (a.groupName || "Unassigned").localeCompare(b.groupName || "Unassigned") ||
          String(a.name || "").localeCompare(String(b.name || "")));
      return { team, players };
    }

    function renderGameParticipantPicker(containerId, teamId, selectedEmails = null) {
      const container = document.getElementById(containerId);
      if (!container) return;
      const { team, players } = gameParticipantPlayers(teamId);
      if (!team) {
        container.innerHTML = `<p class="text-xs text-slate-500">Choose a sport first.</p>`;
        updateGameParticipantCount(containerId, containerId.replace(/-participants$/, "-participants-count"));
        return;
      }
      if (!players.length) {
        container.innerHTML = `<p class="text-xs text-slate-500">This sport has no rostered students yet. Add students in Program Details before selecting participants.</p>`;
        updateGameParticipantCount(containerId, containerId.replace(/-participants$/, "-participants-count"));
        return;
      }
      const selected = Array.isArray(selectedEmails) && selectedEmails.length
        ? new Set(selectedEmails.map(email => String(email).toLowerCase()))
        : null;
      container.innerHTML = players.map(player => {
        const checked = selected === null || selected.has(player.email);
        return `<label class="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
          <input type="checkbox" data-game-participant value="${escapeHtml(player.email)}" ${checked ? "checked" : ""} onchange="updateGameParticipantCount('${escapeHtml(containerId)}', '${escapeHtml(containerId.replace(/-participants$/, "-participants-count"))}')" class="mt-0.5 h-4 w-4 rounded border-slate-300" />
          <span class="min-w-0">
            <span class="block font-semibold text-slate-800 truncate">#${escapeHtml(player.number || "-")} ${escapeHtml(player.name || player.email)}</span>
            <span class="block text-[10px] text-slate-500">${escapeHtml(player.email)}</span>
            ${player.groupName ? `<span class="mt-1 inline-block rounded bg-sky-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-christwood-blue">${escapeHtml(player.groupName)}</span>` : ""}
          </span>
        </label>`;
      }).join("");
      updateGameParticipantCount(containerId, containerId.replace(/-participants$/, "-participants-count"));
    }

    function updateGameParticipantCount(containerId, countId) {
      const container = document.getElementById(containerId);
      const count = document.getElementById(countId);
      if (!container || !count) return;
      const boxes = [...container.querySelectorAll('input[data-game-participant]')];
      const checked = boxes.filter(box => box.checked).length;
      count.textContent = `${checked} of ${boxes.length} selected`;
      count.classList.toggle("text-rose-600", boxes.length > 0 && checked === 0);
      count.classList.toggle("text-slate-500", boxes.length === 0 || checked > 0);
    }

    function setGameParticipantSelection(containerId, checked) {
      const container = document.getElementById(containerId);
      if (!container) return;
      container.querySelectorAll('input[data-game-participant]').forEach(box => { box.checked = Boolean(checked); });
      updateGameParticipantCount(containerId, containerId.replace(/-participants$/, "-participants-count"));
      if (containerId === "edit-game-participants") queueGameEditAutosave();
    }

    function selectedGameParticipants(containerId) {
      const container = document.getElementById(containerId);
      if (!container) return [];
      return [...container.querySelectorAll('input[data-game-participant]:checked')]
        .map(box => String(box.value || "").trim().toLowerCase())
        .filter(Boolean);
    }

    async function addNewGame(e) {
      e.preventDefault();
      const teamId = document.getElementById("new-game-team").value;
      const opponent = document.getElementById("new-game-opponent").value.trim();
      const date = document.getElementById("new-game-date").value;
      const time = document.getElementById("new-game-time").value.trim();
      const homeAway = document.getElementById("new-game-homeaway").value;
      const location = document.getElementById("new-game-location").value.trim();
      const busTime = document.getElementById("new-game-bus-time").value.trim();
      const busNum = document.getElementById("new-game-bus-num").value.trim();
      const level = document.getElementById("new-game-level").value || "Varsity";
      const participants = selectedGameParticipants("new-game-participants");
      const includePlanner = Boolean(document.getElementById("new-game-planner")?.checked);

      if (!GAME_LEVELS.includes(level)) {
        showToast("Choose a valid game level.", "error");
        return;
      }
      const teamRoster = state.teams.find(item => item.id === teamId)?.roster || [];
      if (teamRoster.length > 0 && participants.length === 0) {
        showToast("Select at least one participating student.", "error");
        return;
      }
      if (!PortalTools.hasAmPm(time)) {
        showToast("Start time must include AM or PM (for example, 4:00 PM).", "error");
        return;
      }
      if (busTime && !PortalTools.hasAmPm(busTime)) {
        showToast("Bus departure time must include AM or PM (for example, 2:30 PM).", "error");
        return;
      }
      if (!currentSession || !canStaffManageTeam(currentSession, teamId)) {
        showToast("You are not authorized to add a contest for this team.", "error");
        return;
      }
      if (!supabaseClient || !navigator.onLine) {
        showToast("Connect to the internet before adding a contest.", "error");
        return;
      }
      if (typeof getFacilityConflicts === "function") {
        const conflicts = getFacilityConflicts({ date, location, time });
        if (!(await confirmFacilityConflicts(conflicts, "This game"))) return;
      }

      const { data, error } = await supabaseClient
        .from("csw_games")
        .insert({
          team_id: teamId,
          opponent,
          game_date: `${date}T12:00:00Z`,
          game_time: time,
          home_away: homeAway,
          location,
          status: "Upcoming",
          bus_time: busTime,
          bus_num: busNum,
          level,
          participants
        })
        .select("id,team_id")
        .single();

      if (error) {
        showToast("Could not add game: " + error.message, "error");
        return;
      }

      state.games.unshift({
        id: data.id,
        teamId,
        opponent,
        date,
        time,
        homeAway,
        location,
        status: "Upcoming",
        cswScore: null,
        oppScore: null,
        busTime,
        busNum,
        level,
        participants
      });

      saveLocalCache();
      renderAdminGamesTable();
      renderPublicPortal();
      e.target.reset();
      const resetTeamId = document.getElementById("new-game-team")?.value;
      if (resetTeamId) renderGameParticipantPicker("new-game-participants", resetTeamId);
      showToast("Contest added to schedule!", "success");
      if (includePlanner) window.EventPlanner?.openForEvent("game", data.id);

      const team = state.teams.find(t => t.id === teamId);
      callScheduleAlertService({
        action: "send",
        type: "game_added",
        game: {
          teamId,
          teamName: team?.name || "Christwood",
          opponent,
          date,
          time,
          homeAway,
          location
        }
      });
      if (typeof sendPushNotification === "function") {
        void sendPushNotification({
          type: "game",
          teamId,
          teamName: team?.name || "Christwood",
          opponent,
          date,
          time,
          homeAway,
          location
        });
      }
    }

    function downloadScheduleCsvTemplate() {
      const csv = [
        "Team ID,Opponent,Date,Time,Home/Away,Location,Status,Christwood Score,Opponent Score,Bus Time,Bus Number"
      ].join("\r\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "Christwood_Schedule_Import_Template.csv";
      link.click();
      URL.revokeObjectURL(url);
    }

    function parseCsvDocument(text) {
      const rows = [];
      let row = [];
      let value = "";
      let inQuotes = false;

      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (inQuotes) {
          if (char === '"' && text[i + 1] === '"') {
            value += '"';
            i++;
          } else if (char === '"') {
            inQuotes = false;
          } else {
            value += char;
          }
        } else if (char === '"' && value.length === 0) {
          inQuotes = true;
        } else if (char === ",") {
          row.push(value.trim());
          value = "";
        } else if (char === "\n" || char === "\r") {
          if (char === "\r" && text[i + 1] === "\n") i++;
          row.push(value.trim());
          if (row.some(cell => cell !== "")) rows.push(row);
          row = [];
          value = "";
        } else {
          value += char;
        }
      }

      if (inQuotes) throw new Error("A quoted field was not closed.");
      row.push(value.trim());
      if (row.some(cell => cell !== "")) rows.push(row);
      return rows;
    }

    function normalizeScheduleImportDate(value) {
      const text = String(value || "").trim();
      let year;
      let month;
      let day;
      let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
      if (match) {
        [, year, month, day] = match;
      } else {
        match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
        if (!match) return "";
        [, month, day, year] = match;
      }

      const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
      if (date.getUTCFullYear() !== Number(year) ||
          date.getUTCMonth() !== Number(month) - 1 ||
          date.getUTCDate() !== Number(day)) return "";
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }

    async function importScheduleCsv() {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can import the department schedule.", "error");
        return;
      }
      if (!navigator.onLine || !supabaseClient) {
        showToast("Reconnect to the internet before importing the schedule.", "error");
        return;
      }

      const fileInput = document.getElementById("schedule-csv-input");
      const file = fileInput.files?.[0];
      if (!file) {
        showToast("Choose a schedule spreadsheet first.", "error");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        showToast("Schedule spreadsheet files must be 5 MB or smaller.", "error");
        return;
      }

      let rows;
      try {
        rows = parseCsvDocument((await file.text()).replace(/^\uFEFF/, ""));
      } catch (error) {
        showToast("Could not read the schedule spreadsheet: " + error.message, "error");
        return;
      }
      if (rows.length < 2) {
        showToast("The schedule spreadsheet needs a header row and at least one contest.", "error");
        return;
      }
      if (rows.length > 501) {
        showToast("Import up to 500 contests at a time.", "error");
        return;
      }

      const headers = rows[0].map(header => header.toLowerCase().replace(/[^a-z0-9]/g, ""));
      const findColumn = (...aliases) => headers.findIndex(header => aliases.includes(header));
      const columns = {
        team: findColumn("team", "teamid", "teamname", "forcesteam", "christwoodteam", "sport", "sportname"),
        opponent: findColumn("opponent", "opponentname", "opponentschool", "school"),
        date: findColumn("date", "gamedate", "contestdate"),
        time: findColumn("time", "gametime", "contesttime"),
        homeAway: findColumn("homeaway", "homeoraway", "site", "ha"),
        location: findColumn("location", "venue", "siteaddress"),
        status: findColumn("status", "gamestatus"),
        forcesScore: findColumn("forcesscore", "christwoodscore", "cswscore", "homescore"),
        opponentScore: findColumn("opponentscore", "awayscore"),
        busTime: findColumn("bustime", "busdeparture"),
        busNum: findColumn("busnumber", "busnum", "busnotes")
      };
      const requiredColumns = ["team", "opponent", "date", "time", "homeAway", "location"];
      const missingColumns = requiredColumns.filter(key => columns[key] === -1);
      if (missingColumns.length) {
        showToast("The spreadsheet is missing required columns: " + missingColumns.join(", ") + ". Download the template for the supported format.", "error");
        return;
      }

      const readCell = (row, key) => (row[columns[key]] || "").trim();
      const errors = [];
      const duplicateKeys = new Set(state.games.map(game => [
        game.teamId,
        game.date,
        (game.opponent || "").trim().toLowerCase().replace(/\s+/g, " "),
        (game.time || "").trim().toLowerCase().replace(/\s+/g, " ")
      ].join("|")));
      const imports = [];
      const statusMap = {
        upcoming: "Upcoming",
        final: "Final",
        postponed: "Postponed",
        cancelled: "Cancelled",
        canceled: "Cancelled"
      };

      for (let index = 1; index < rows.length; index++) {
        const row = rows[index];
        const rowNumber = index + 1;
        const teamValue = readCell(row, "team");
        const team = state.teams.find(item =>
          item.id.toLowerCase() === teamValue.toLowerCase() ||
          item.name.trim().toLowerCase() === teamValue.toLowerCase()
        );
        const opponent = readCell(row, "opponent");
        const date = normalizeScheduleImportDate(readCell(row, "date"));
        const time = readCell(row, "time");
        const busTime = columns.busTime === -1 ? "" : readCell(row, "busTime");
        const homeAwayInput = readCell(row, "homeAway").toLowerCase();
        const homeAway = ["home", "h"].includes(homeAwayInput)
          ? "Home"
          : ["away", "a"].includes(homeAwayInput)
            ? "Away"
            : ["neutral", "neutral site", "n"].includes(homeAwayInput)
              ? "Neutral"
              : "";
        const location = readCell(row, "location");
        const statusInput = (columns.status === -1 ? "" : readCell(row, "status")).toLowerCase() || "upcoming";
        const status = statusMap[statusInput];
        const forcesScoreText = columns.forcesScore === -1 ? "" : readCell(row, "forcesScore");
        const opponentScoreText = columns.opponentScore === -1 ? "" : readCell(row, "opponentScore");
        const forcesScore = forcesScoreText === "" ? null : Number(forcesScoreText);
        const opponentScore = opponentScoreText === "" ? null : Number(opponentScoreText);
        const rowErrors = [];

        if (!team) rowErrors.push(`unknown team "${teamValue}"`);
        if (!opponent) rowErrors.push("opponent is required");
        if (!date) rowErrors.push("date must be YYYY-MM-DD or M/D/YYYY");
        if (!time) rowErrors.push("time is required");
        else if (!PortalTools.hasAmPm(time)) rowErrors.push("time must include AM or PM");
        if (busTime && !PortalTools.hasAmPm(busTime)) rowErrors.push("bus departure time must include AM or PM");
        if (!homeAway) rowErrors.push("Home/Away must be Home, Away, or Neutral");
        if (!location) rowErrors.push("location is required");
        if (!status) rowErrors.push(`unknown status "${statusInput}"`);
        if ((forcesScoreText === "") !== (opponentScoreText === "")) rowErrors.push("enter both scores or leave both blank");
        if (forcesScore !== null && (!Number.isInteger(forcesScore) || forcesScore < 0)) rowErrors.push("Christwood Score must be a non-negative whole number");
        if (opponentScore !== null && (!Number.isInteger(opponentScore) || opponentScore < 0)) rowErrors.push("Opponent Score must be a non-negative whole number");
        if (status === "Final" && (forcesScore === null || opponentScore === null)) rowErrors.push("final games require both scores");
        if (rowErrors.length) {
          errors.push(`Row ${rowNumber}: ${rowErrors.join(", ")}`);
          continue;
        }

        const duplicateKey = [
          team.id,
          date,
          opponent.toLowerCase().replace(/\s+/g, " "),
          time.toLowerCase().replace(/\s+/g, " ")
        ].join("|");
        if (duplicateKeys.has(duplicateKey)) {
          errors.push(`Row ${rowNumber}: ${team.name} vs ${opponent} on ${date} already exists`);
          continue;
        }
        duplicateKeys.add(duplicateKey);
        imports.push({
          team_id: team.id,
          opponent,
          game_date: `${date}T12:00:00Z`,
          game_time: time,
          home_away: homeAway,
          location,
          status,
          score_us: forcesScore,
          score_them: opponentScore,
          bus_time: busTime,
          bus_num: columns.busNum === -1 ? "" : readCell(row, "busNum")
        });
      }

      if (errors.length) {
        const shownErrors = errors.slice(0, 3).join("; ");
        const remaining = errors.length > 3 ? ` (${errors.length - 3} more error(s))` : "";
        showToast(`Schedule import stopped: ${shownErrors}${remaining}`, "error");
        return;
      }
      if (!imports.length) {
        showToast("No contests were found to import.", "error");
        return;
      }
      if (!(await appConfirm({
        title: "Import this schedule?",
        message: `Import ${imports.length} contest(s)? Existing schedule entries will not be changed.`,
        confirmLabel: "Import Schedule",
        tone: "primary",
        icon: "📅"
      }))) return;

      const { data, error } = await supabaseClient
        .from("csw_games")
        .insert(imports)
        .select("id,team_id,opponent,game_date,game_time,home_away,location,status,score_us,score_them");
      if (error) {
        showToast("Schedule import failed: " + error.message, "error");
        return;
      }
      if (!Array.isArray(data) || data.length !== imports.length) {
        showToast("The import response was incomplete. Refresh the schedule before trying again.", "error");
        return;
      }

      const importedGames = data.map(game => {
        const date = game.game_date ? game.game_date.split("T")[0] : "";
        const source = imports.find(item =>
          item.team_id === game.team_id &&
          item.opponent === game.opponent &&
          item.game_date.split("T")[0] === date &&
          item.game_time === game.game_time
        );
        return {
          id: game.id,
          teamId: game.team_id,
          opponent: game.opponent,
          date,
          time: game.game_time || "",
          homeAway: game.home_away || "Home",
          location: game.location || "",
          status: game.status || "Upcoming",
          cswScore: game.score_us,
          oppScore: game.score_them,
          busTime: source?.bus_time || "",
          busNum: source?.bus_num || "",
          level: game.level || "Varsity",
          participants: Array.isArray(game.participants) ? game.participants : []
        };
      });
      state.games = [...state.games, ...importedGames]
        .sort((left, right) => left.date.localeCompare(right.date) || left.time.localeCompare(right.time));
      saveLocalCache();
      renderAdminGamesTable();
      renderPublicPortal();
      fileInput.value = "";
      if (importedGames.length > 0) {
        callScheduleAlertService({
          action: "send",
          type: "games_imported",
          totalCount: importedGames.length,
          teamIds: [...new Set(importedGames.map(game => game.teamId))],
          games: importedGames.slice(0, 15).map(game => ({
            teamId: game.teamId,
            teamName: state.teams.find(team => team.id === game.teamId)?.name || "Christwood",
            opponent: game.opponent,
            date: game.date,
            time: game.time,
            homeAway: game.homeAway
          }))
        });
      }
      showToast(`Imported ${data.length} contest(s) into the schedule.`, "success");
    }

    function renderAdminGamesTable() {
      const currentGames = getCurrentSeasonData().games;
      const allowedGames = currentSession.role === "AD"
        ? currentGames
        : currentGames.filter(g => canStaffManageTeam(currentSession, g.teamId));

      document.getElementById("admin-games-scope-note").textContent = `Showing ${allowedGames.length} contest(s). Status and scores save automatically.`;
      document.getElementById("admin-games-tbody").innerHTML = allowedGames.map(g => {
        const team = state.teams.find(t => t.id === g.teamId);
        const participantCount = Array.isArray(g.participants) ? g.participants.length : (team?.roster?.length || 0);
        const canAttend = window.AdvancedFeatures?.canUseFeature?.("attendance_mode", g.teamId);
        return `
          <tr data-game-id="${escapeHtml(g.id)}">
            <td class="py-3 px-4 font-bold text-christwood-blue">
              <div>${escapeHtml(team?.name || "")}</div>
              <div class="mt-1 flex flex-wrap gap-1 text-[10px] font-bold uppercase tracking-wide">
                <span class="rounded bg-sky-100 px-1.5 py-0.5 text-christwood-blue">${escapeHtml(g.level || "Varsity")}</span>
                <span class="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">${participantCount} athlete${participantCount === 1 ? "" : "s"}</span>
              </div>
            </td>
            <td class="py-3 px-4">
              <div class="font-semibold">${g.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(g.opponent)}</div>
              <div class="text-xs text-slate-500">${escapeHtml(g.date)} • ${escapeHtml(g.time)}</div>
            </td>
            <td class="py-3 px-4">
              <select id="game-status-${g.id}" onchange="saveGameScore('${escapeHtml(g.id)}')" class="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white">
                <option value="Upcoming" ${g.status === "Upcoming" ? "selected" : ""}>Upcoming</option>
                <option value="Live" ${g.status === "Live" ? "selected" : ""}>Live</option>
                <option value="Final" ${g.status === "Final" ? "selected" : ""}>Final</option>
                <option value="Postponed" ${g.status === "Postponed" ? "selected" : ""}>Postponed</option>
                <option value="Cancelled" ${g.status === "Cancelled" ? "selected" : ""}>Cancelled</option>
              </select>
            </td>
            <td class="py-3 px-4">
              <input type="number" id="game-csw-${escapeHtml(g.id)}" value="${escapeHtml(g.cswScore ?? "")}" placeholder="-" onchange="saveGameScore('${escapeHtml(g.id)}')" oninput="queueGameScoreAutosave('${escapeHtml(g.id)}')" class="w-16 px-2 py-1 rounded-lg border border-slate-300 text-xs text-center font-bold" />
            </td>
            <td class="py-3 px-4">
              <input type="number" id="game-opp-${escapeHtml(g.id)}" value="${escapeHtml(g.oppScore ?? "")}" placeholder="-" onchange="saveGameScore('${escapeHtml(g.id)}')" oninput="queueGameScoreAutosave('${escapeHtml(g.id)}')" class="w-16 px-2 py-1 rounded-lg border border-slate-300 text-xs text-center font-bold" />
            </td>
            <td class="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
              <button type="button" onclick="openEditGame('${escapeHtml(g.id)}')" class="px-3 py-1.5 rounded-lg bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">Edit</button>
              ${canAttend ? `<button type="button" onclick="AdvancedFeatures.startAttendanceMode('${escapeHtml(g.teamId)}', '', '${escapeHtml(g.id)}')" class="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold">Attendance</button>` : ""}
              <button type="button" onclick="EventPlanner.openForEvent('game', '${escapeHtml(g.id)}')" class="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-christwood-blue text-xs font-bold">Planner</button>
              <button type="button" data-ui-action="deleteGame" data-game-id="${escapeHtml(g.id)}" class="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold">Delete</button>
            </td>
          </tr>
        `;
      }).join("");
    }

    const gameScoreAutosaveTimers = new Map();
    let gameEditSaveTimer = null;

    function queueGameScoreAutosave(gameId) {
      if (!gameId) return;
      clearTimeout(gameScoreAutosaveTimers.get(gameId));
      gameScoreAutosaveTimers.set(gameId, setTimeout(() => {
        gameScoreAutosaveTimers.delete(gameId);
        void saveGameScore(gameId, { silent: true });
      }, 700));
    }

    function resetGameStatusSelect(gameId, status) {
      const select = document.getElementById(`game-status-${gameId}`);
      if (select) select.value = status;
    }

    async function saveGameScore(gameId, options = {}) {
      const game = state.games.find(g => g.id === gameId);
      if (!game) return;
      const prevStatus = game.status;
      const prevScoreUs = game.cswScore;
      const prevScoreThem = game.oppScore;
      const statusSelect = document.getElementById(`game-status-${gameId}`);
      const cswInput = document.getElementById(`game-csw-${gameId}`);
      const oppInput = document.getElementById(`game-opp-${gameId}`);
      const newStatus = statusSelect?.value || game.status;
      const cswVal = cswInput ? cswInput.value : String(game.cswScore ?? "");
      const oppVal = oppInput ? oppInput.value : String(game.oppScore ?? "");

      const scoreUs = cswVal === "" ? null : Number(cswVal);
      const scoreThem = oppVal === "" ? null : Number(oppVal);

      let nextDate = game.date;
      let nextTime = game.time;
      if (newStatus === "Postponed" && prevStatus !== "Postponed") {
        const date = await appPrompt({
          title: "Postpone this contest",
          message: "Choose the new game date. The schedule and alerts will use this date.",
          label: "New game date (YYYY-MM-DD)",
          value: game.date || "",
          placeholder: "2026-12-15",
          confirmLabel: "Next"
        });
        if (!date) { resetGameStatusSelect(gameId, prevStatus); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T12:00:00`).getTime())) {
          showToast("Enter the new date as YYYY-MM-DD.", "error");
          resetGameStatusSelect(gameId, prevStatus);
          return;
        }
        const time = await appPrompt({
          title: "Postpone this contest",
          message: "Choose the new start time for the rescheduled game.",
          label: "New start time (for example 4:00 PM)",
          value: game.time || "",
          placeholder: "4:00 PM",
          confirmLabel: "Postpone Contest"
        });
        if (!time) { resetGameStatusSelect(gameId, prevStatus); return; }
        if (!PortalTools.hasAmPm(time)) {
          showToast("The new start time must include AM or PM.", "error");
          resetGameStatusSelect(gameId, prevStatus);
          return;
        }
        nextDate = date;
        nextTime = time;
      }

      const reviewSent = await window.AdvancedFeatures?.guardFeatureAction?.(
        "game_scores",
        game.teamId,
        "game_score",
        `Update ${game.opponent || "game"} score`,
        { gameId, status: newStatus, scoreUs, scoreThem }
      );
      if (reviewSent) return;

      const { error } = await supabaseClient
        .from("csw_games")
        .update({
          status: newStatus,
          score_us: scoreUs,
          score_them: scoreThem,
          game_date: `${nextDate}T12:00:00Z`,
          game_time: nextTime
        })
        .eq("id", gameId);

      if (error) {
        showToast("Failed to save score: " + error.message, "error");
        return;
      }

      game.status = newStatus;
      game.cswScore = scoreUs;
      game.oppScore = scoreThem;
      game.date = nextDate;
      game.time = nextTime;
      saveLocalCache();
      renderAdminGamesTable();
      renderPublicPortal();
      if (!options.silent) showToast("Contest updated!", "success");
      await maybeAutoArchiveEndedSports();

      const team = state.teams.find(t => t.id === game.teamId);
      if ((newStatus === "Postponed" || newStatus === "Cancelled") && prevStatus !== newStatus) {
        callScheduleAlertService({
          action: "send",
          type: "game_status",
          game: {
            teamId: game.teamId,
            teamName: team?.name || "Christwood",
            opponent: game.opponent,
            date: game.date,
            status: newStatus
          }
        });
        if (typeof sendPushNotification === "function") {
          void sendPushNotification({
            type: "schedule",
            teamId: game.teamId,
            teamName: team?.name || "Christwood",
            opponent: game.opponent,
            date: game.date,
            status: newStatus
          });
        }
      }
      if (newStatus === "Final" && (prevStatus !== "Final" || scoreUs !== prevScoreUs || scoreThem !== prevScoreThem)) {
        if (typeof sendPushNotification === "function") {
          void sendPushNotification({
            type: "score",
            teamId: game.teamId,
            teamName: team?.name || "Christwood",
            opponent: game.opponent,
            date: game.date,
            status: newStatus,
            score: `${scoreUs ?? "-"} - ${scoreThem ?? "-"}`
          });
        }
      }
    }

    function openEditGame(gameId) {
      const game = state.games.find(item => String(item.id) === String(gameId));
      if (!game) return;
      const team = state.teams.find(item => item.id === game.teamId);
      document.getElementById("edit-game-id").value = game.id;
      document.getElementById("edit-game-title").textContent = `${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "Contest"}`;
      document.getElementById("edit-game-team-label").textContent = team?.name || "";
      document.getElementById("edit-game-opponent").value = game.opponent || "";
      document.getElementById("edit-game-status").value = game.status || "Upcoming";
      document.getElementById("edit-game-date").value = game.date || "";
      document.getElementById("edit-game-time").value = game.time || "";
      document.getElementById("edit-game-level").value = GAME_LEVELS.includes(game.level) ? game.level : "Varsity";
      document.getElementById("edit-game-homeaway").value = game.homeAway || "Home";
      document.getElementById("edit-game-location").value = game.location || "";
      document.getElementById("edit-game-bus-time").value = game.busTime || "";
      document.getElementById("edit-game-bus-num").value = game.busNum || "";
      document.getElementById("edit-game-autosave-status").textContent = "Changes save automatically.";
      renderGameParticipantPicker(
        "edit-game-participants",
        game.teamId,
        Array.isArray(game.participants) && game.participants.length ? game.participants : null
      );
      document.getElementById("edit-game-modal").classList.remove("hidden");
      document.body.classList.add("overflow-hidden");
    }

    function hideEditGameModal() {
      document.getElementById("edit-game-modal")?.classList.add("hidden");
      document.body.classList.remove("overflow-hidden");
    }

    async function closeEditGame() {
      if (gameEditSaveTimer) {
        clearTimeout(gameEditSaveTimer);
        gameEditSaveTimer = null;
      }
      if (!document.getElementById("edit-game-modal")?.classList.contains("hidden")) {
        await saveGameEdit(null, { silent: true });
      }
      hideEditGameModal();
    }

    function queueGameEditAutosave() {
      if (document.getElementById("edit-game-modal")?.classList.contains("hidden")) return;
      const status = document.getElementById("edit-game-autosave-status");
      if (status) status.textContent = "Saving...";
      clearTimeout(gameEditSaveTimer);
      gameEditSaveTimer = setTimeout(async () => {
        gameEditSaveTimer = null;
        const saved = await saveGameEdit(null, { silent: true });
        const currentStatus = document.getElementById("edit-game-autosave-status");
        if (currentStatus) currentStatus.textContent = saved ? "Saved automatically." : "Fix the required fields to save.";
      }, 700);
    }

    async function saveGameEdit(event, options = {}) {
      if (event) event.preventDefault();
      const gameId = document.getElementById("edit-game-id").value;
      const game = state.games.find(item => String(item.id) === String(gameId));
      if (!game) return false;
      const opponent = document.getElementById("edit-game-opponent").value.trim();
      const status = document.getElementById("edit-game-status").value;
      let date = document.getElementById("edit-game-date").value;
      let time = document.getElementById("edit-game-time").value.trim();
      const level = document.getElementById("edit-game-level").value;
      const homeAway = document.getElementById("edit-game-homeaway").value;
      const location = document.getElementById("edit-game-location").value.trim();
      const busTime = document.getElementById("edit-game-bus-time").value.trim();
      const busNum = document.getElementById("edit-game-bus-num").value.trim();
      const participants = selectedGameParticipants("edit-game-participants");
      if (!opponent || !date || !time || !location || !GAME_LEVELS.includes(level)) {
        if (!options.silent) showToast("Enter the opponent, date, time, level, and location.", "error");
        return false;
      }
      if (status === "Postponed" && game.status !== "Postponed") {
        const newDate = await appPrompt({
          title: "Postpone this contest",
          message: "Choose the new game date. The schedule and alerts will use this date.",
          label: "New game date (YYYY-MM-DD)",
          value: date,
          placeholder: "2026-12-15",
          confirmLabel: "Next"
        });
        if (!newDate) {
          document.getElementById("edit-game-status").value = game.status;
          return false;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate) || Number.isNaN(new Date(`${newDate}T12:00:00`).getTime())) {
          showToast("Enter the new date as YYYY-MM-DD.", "error");
          document.getElementById("edit-game-status").value = game.status;
          return false;
        }
        const newTime = await appPrompt({
          title: "Postpone this contest",
          message: "Choose the new start time for the rescheduled game.",
          label: "New start time (for example 4:00 PM)",
          value: time,
          placeholder: "4:00 PM",
          confirmLabel: "Postpone Contest"
        });
        if (!newTime) {
          document.getElementById("edit-game-status").value = game.status;
          return false;
        }
        if (!PortalTools.hasAmPm(newTime)) {
          showToast("The new start time must include AM or PM.", "error");
          document.getElementById("edit-game-status").value = game.status;
          return false;
        }
        date = newDate;
        time = newTime;
        document.getElementById("edit-game-date").value = date;
        document.getElementById("edit-game-time").value = time;
      }
      if (!PortalTools.hasAmPm(time)) {
        if (!options.silent) showToast("Start time must include AM or PM.", "error");
        return false;
      }
      if (busTime && !PortalTools.hasAmPm(busTime)) {
        if (!options.silent) showToast("Bus departure time must include AM or PM.", "error");
        return false;
      }
      if (!supabaseClient || !navigator.onLine) {
        if (!options.silent) showToast("Reconnect to the internet before saving game changes.", "error");
        return false;
      }

      const { error } = await supabaseClient
        .from("csw_games")
        .update({
          opponent,
          status,
          game_date: `${date}T12:00:00Z`,
          game_time: time,
          home_away: homeAway,
          location,
          bus_time: busTime,
          bus_num: busNum,
          level,
          participants
        })
        .eq("id", game.id);
      if (error) {
        console.error("Could not save game changes:", error);
        if (!options.silent) showToast("Could not save game changes: " + error.message, "error");
        return false;
      }

      game.opponent = opponent;
      game.status = status;
      game.date = date;
      game.time = time;
      game.homeAway = homeAway;
      game.location = location;
      game.busTime = busTime;
      game.busNum = busNum;
      game.level = level;
      game.participants = participants;
      document.getElementById("edit-game-title").textContent = `${homeAway === "Away" ? "@" : "vs"} ${opponent}`;
      saveLocalCache();
      renderAdminGamesTable();
      renderPublicPortal();
      if (!options.silent) {
        showToast("Contest updated.", "success");
        hideEditGameModal();
      }
      return true;
    }

    async function deleteGame(gameId) {
      const game = state.games.find(item => item.id === gameId);
      if (!(await appConfirm({
        title: "Delete this contest?",
        message: `Delete the contest against ${game?.opponent || "this opponent"}?`,
        confirmLabel: "Delete Contest"
      }))) return;
      const { error } = await supabaseClient.from("csw_games").delete().eq("id", gameId);
      if (error) {
        showToast("Could not delete contest: " + error.message, "error");
        return;
      }
      state.games = state.games.filter(g => g.id !== gameId);
      saveLocalCache();
      renderAdminGamesTable();
      renderPublicPortal();
      showToast("Contest removed.", "info");
    }

    async function addPracticeSession(e) {
      e.preventDefault();
      const teamId = document.getElementById("prac-team-select").value;
      const date = document.getElementById("prac-date").value;
      const time = document.getElementById("prac-time").value.trim();
      const location = document.getElementById("prac-location").value.trim();
      const includePlanner = Boolean(document.getElementById("prac-planner")?.checked);
      if (!PortalTools.hasAmPm(time)) {
        showToast("Practice time must include AM or PM for the start and end time (for example, 3:15 PM - 5:15 PM).", "error");
        return;
      }
      if (!currentSession || !canStaffManageTeam(currentSession, teamId)) {
        showToast("You are not authorized to schedule practice for this team.", "error");
        return;
      }
      if (!supabaseClient || !navigator.onLine) {
        showToast("Connect to the cloud before scheduling practice.", "error");
        return;
      }
      if (typeof getFacilityConflicts === "function") {
        const conflicts = getFacilityConflicts({ date, location, time });
        if (!(await confirmFacilityConflicts(conflicts, "This practice"))) return;
      }

      const { data, error } = await supabaseClient
        .from("csw_practices")
        .insert({
          id: `p-${crypto.randomUUID()}`,
          team_id: teamId,
          practice_date: date,
          practice_time: time,
          location,
          updated_by: currentSession.id
        })
        .select("id,team_id,practice_date,practice_time,location")
        .single();
      if (error) {
        showToast("Could not save practice: " + error.message, "error");
        return;
      }

      state.practices.unshift({
        id: data.id,
        teamId: data.team_id,
        date: data.practice_date,
        time: data.practice_time || "",
        location: data.location || "",
        attendance: {}
      });
      renderAdminPractices();
      renderAttendanceSummary();
      renderPublicPortal();
      e.target.reset();
      showToast("Practice session added!", "success");
      const practiceTeam = state.teams.find(item => item.id === teamId);
      // Reuse the deployed game schedule push so practices reach the same roster, staff, and parent recipients.
      if (typeof sendPushNotification === "function") {
        void sendPushNotification({
          type: "game",
          teamId,
          teamName: practiceTeam?.name || "Christwood",
          opponent: "Practice",
          date,
          time,
          location,
          status: "Practice scheduled"
        });
      }
      if (includePlanner) window.EventPlanner?.openForEvent("practice", data.id);
    }

    function practiceDateKey(date) {
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    }

    function practiceDateFromKey(value) {
      return new Date(`${value}T12:00:00`);
    }

    async function copyLastWeekPractices() {
      if (!currentSession) {
        showToast("Sign in before copying practices.", "error");
        return;
      }
      const teamId = document.getElementById("prac-team-select")?.value;
      if (!teamId) {
        showToast("Choose a team before copying last week's practices.", "error");
        return;
      }
      if (!canStaffManageTeam(currentSession, teamId)) {
        showToast("You are not authorized to schedule practice for this team.", "error");
        return;
      }
      if (!supabaseClient || !navigator.onLine) {
        showToast("Connect to the cloud before copying practices.", "error");
        return;
      }

      const anchorValue = document.getElementById("prac-date")?.value || practiceDateKey(new Date());
      const anchor = practiceDateFromKey(anchorValue);
      if (Number.isNaN(anchor.getTime())) {
        showToast("Choose a valid target date first.", "error");
        return;
      }
      const weekdayOffset = (anchor.getDay() + 6) % 7;
      const weekStart = new Date(anchor);
      weekStart.setDate(anchor.getDate() - weekdayOffset);
      const sourceStart = new Date(weekStart);
      sourceStart.setDate(weekStart.getDate() - 7);
      const sourceEnd = new Date(weekStart);
      sourceEnd.setDate(weekStart.getDate() - 1);
      const sourceStartKey = practiceDateKey(sourceStart);
      const sourceEndKey = practiceDateKey(sourceEnd);

      const currentPractices = getCurrentSeasonData().practices || [];
      const source = currentPractices.filter(practice =>
        practice.teamId === teamId &&
        practice.date >= sourceStartKey &&
        practice.date <= sourceEndKey
      );
      if (!source.length) {
        showToast("There are no practices for this team in the previous week.", "info");
        return;
      }

      const targetRows = source.map(practice => {
        const target = practiceDateFromKey(practice.date);
        target.setDate(target.getDate() + 7);
        return {
          date: practiceDateKey(target),
          time: practice.time || "",
          location: practice.location || ""
        };
      });
      const existing = new Set(currentPractices
        .filter(practice => practice.teamId === teamId)
        .map(practice => `${practice.date}|${practice.time || ""}|${practice.location || ""}`));
      const rows = targetRows.filter(row => !existing.has(`${row.date}|${row.time}|${row.location}`));
      const skipped = targetRows.length - rows.length;
      if (!rows.length) {
        showToast("Those practices are already scheduled for this week.", "info");
        return;
      }

      if (!(await appConfirm({
        title: "Copy last week's practices?",
        message: `Copy ${rows.length} practice${rows.length === 1 ? "" : "s"} for this team into the week of ${weekStart.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}${skipped ? `. ${skipped} already exist and will be skipped.` : "."}`,
        confirmLabel: "Copy Practices",
        tone: "primary",
        icon: "📅"
      }))) return;

      const inserts = rows.map(row => ({
        id: `p-${crypto.randomUUID()}`,
        team_id: teamId,
        practice_date: row.date,
        practice_time: row.time,
        location: row.location,
        updated_by: currentSession.id
      }));
      const { data, error } = await supabaseClient
        .from("csw_practices")
        .insert(inserts)
        .select("id,team_id,practice_date,practice_time,location");
      if (error) {
        showToast("Could not copy practices: " + error.message, "error");
        return;
      }
      (data || []).forEach(row => {
        state.practices.unshift({
          id: row.id,
          teamId: row.team_id,
          date: row.practice_date,
          time: row.practice_time || "",
          location: row.location || "",
          attendance: {}
        });
      });
      renderAdminPractices();
      renderAttendanceSummary();
      renderPublicPortal();
      showToast(`Copied ${data?.length || rows.length} practice${(data?.length || rows.length) === 1 ? "" : "s"}${skipped ? `; ${skipped} duplicate${skipped === 1 ? "" : "s"} skipped` : ""}.`, "success");
      const copied = [...(data || [])].sort((left, right) => String(left.practice_date || "").localeCompare(String(right.practice_date || "")));
      if (copied[0] && typeof sendPushNotification === "function") {
        const practiceTeam = state.teams.find(item => item.id === teamId);
        void sendPushNotification({
          type: "game",
          teamId,
          teamName: practiceTeam?.name || "Christwood",
          opponent: "Practice",
          date: copied[0].practice_date,
          time: copied[0].practice_time || "",
          location: copied[0].location || "",
          status: `${copied.length} practice${copied.length === 1 ? "" : "s"} added`
        });
      }
    }

    function renderAdminPractices() {
      renderOfflineAttendanceStatus();
      if (navigator.onLine && readAttendanceQueue().length && !attendanceFlushBusy) {
        setTimeout(flushAttendanceQueue, 0);
      }
      const currentPractices = getCurrentSeasonData().practices;
      const allowedPractices = currentSession.role === "AD"
        ? currentPractices
        : currentPractices.filter(p => canStaffManageTeam(currentSession, p.teamId));

      const container = document.getElementById("admin-practices-list");
      if (allowedPractices.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-500">No practices scheduled yet.</p>`;
        return;
      }

      container.innerHTML = `<div id="practice-safety-cards" class="mb-3 grid lg:grid-cols-2 gap-3"></div>` + allowedPractices.map(p => {
        const team = state.teams.find(t => t.id === p.teamId);
        const roster = team?.roster || [];
        const mapUrl = PortalTools.getGoogleMapsSearchUrl(p.location);
        const calendarUrl = PortalTools.getPracticeCalendarUrl(p, team);
        return `
          <div class="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span class="px-2 py-0.5 rounded bg-sky-100 text-christwood-blue text-xs font-bold">${escapeHtml(team?.name || "")}</span>
                <span class="font-bold text-sm text-slate-900 ml-2">${escapeHtml(p.date)} • ${escapeHtml(p.time)}</span>
                <span class="text-xs text-slate-500 ml-2">(${escapeHtml(p.location)})</span>
                <div class="flex flex-wrap items-center gap-2 mt-1">
                  ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-christwood-royal hover:underline">Map ↗</a>` : ""}
                  ${calendarUrl ? `<a href="${escapeHtml(calendarUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-christwood-royal hover:underline">Calendar ↗</a>` : ""}
                </div>
              </div>
              <div class="flex items-center gap-3">
                <button type="button" data-ui-action="startPracticeAttendance" data-team-id="${escapeHtml(p.teamId)}" data-practice-id="${escapeHtml(p.id)}" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">Start Attendance</button>
                <button type="button" onclick="EventPlanner.openForEvent('practice', '${escapeHtml(p.id)}')" class="px-3 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-christwood-blue text-xs font-bold">Planner</button>
                <button type="button" onclick="EventPlanner.duplicateLastPracticePlan('${escapeHtml(p.id)}')" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50">Copy last plan</button>
                <button type="button" data-ui-action="deletePractice" data-practice-id="${escapeHtml(p.id)}" class="text-xs font-bold text-rose-600 hover:underline">Remove</button>
              </div>
            </div>
            ${roster.length === 0
              ? `<p class="text-xs text-slate-500">Add athletes to this team's roster to take attendance.</p>`
              : `<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  ${roster.map(r => {
                    const cur = p.attendance?.[(r.email || "").toLowerCase()] || "Unmarked";
                    const noteKey = JSON.stringify([p.teamId, p.id, (r.email || "").toLowerCase()]);
                    const note = privateAttendanceNotes.get(noteKey) || "";
                    return `
                      <div class="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2 text-xs">
                        <div class="flex items-center justify-between gap-2">
                          <span class="font-semibold truncate">#${escapeHtml(r.number)} ${escapeHtml(r.name)}</span>
                          <select data-ui-event="change" data-ui-action="setPracticeAttendance" data-practice-id="${escapeHtml(p.id)}" data-student-email="${escapeHtml(r.email)}" class="px-2 py-1 rounded border border-slate-300 font-bold text-[11px] bg-slate-50">
                            <option value="" ${cur === "Unmarked" ? "selected" : ""}>Unmarked</option>
                            <option value="Present" ${cur === "Present" ? "selected" : ""}>Present</option>
                            <option value="Tardy" ${cur === "Tardy" ? "selected" : ""}>Tardy</option>
                            <option value="Excused" ${cur === "Excused" ? "selected" : ""}>Excused</option>
                            <option value="Absent" ${cur === "Absent" ? "selected" : ""}>Absent</option>
                          </select>
                        </div>
                        <div data-private-note-editor class="space-y-1">
                          <label class="block text-[10px] font-bold uppercase text-slate-500">Private attendance note</label>
                          <textarea data-ui-event="input" data-ui-action="markPrivateNoteEdited" rows="2" maxlength="2000" placeholder="Staff only" class="w-full px-2 py-1.5 rounded border border-slate-300 text-xs">${escapeHtml(note)}</textarea>
                          <div class="flex justify-end">
                            <button type="button" data-ui-action="savePrivateStudentNote" data-note-kind="attendance" data-team-id="${escapeHtml(p.teamId)}" data-practice-id="${escapeHtml(p.id)}" data-student-email="${escapeHtml(r.email)}" class="text-[10px] font-bold text-christwood-royal hover:underline">Save note</button>
                          </div>
                        </div>
                      </div>
                    `;
                  }).join("")}
                </div>`
            }
          </div>
        `;
      }).join("");
      void renderPracticeSafetyCards(allowedPractices);
    }

    async function renderPracticeSafetyCards(practices) {
      const host = document.getElementById("practice-safety-cards");
      if (!host || !supabaseClient || !window.OperationsTools?.weatherCard) return;
      const teamIds = [...new Set((practices || []).map(item => item.teamId).filter(Boolean))];
      if (!teamIds.length) return;
      const { data, error } = await supabaseClient.from("csw_weather_decisions")
        .select("*")
        .in("team_id", teamIds)
        .order("decision_date", { ascending: false })
        .limit(50);
      if (error) {
        host.innerHTML = `<div class="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">Could not load the Chennai safety card: ${escapeHtml(error.message)}</div>`;
        return;
      }
      const latest = (data || []).reduce((map, row) => {
        if (!map[row.team_id]) map[row.team_id] = row;
        return map;
      }, {});
      host.innerHTML = teamIds.map(teamId => {
        const team = state.teams.find(item => item.id === teamId);
        return `<div>
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">${escapeHtml(team?.name || teamId)}</div>
          ${window.OperationsTools.weatherCard(latest[teamId], { teamName: team?.name || teamId })}
        </div>`;
      }).join("");
    }

    function clearPrivateCoachNotes() {
      privateRosterNotes.clear();
      rosterNoteDrafts.clear();
      document.querySelectorAll("#admin-roster-list textarea[data-user-edited]").forEach(textarea => {
        delete textarea.dataset.userEdited;
        textarea.value = "";
      });
      privateAttendanceNotes.clear();
      privateNotesLoadedForUser = null;
      privateNotesLoadingForUser = null;
      privateNotesLoadRequest += 1;
    }

    function applyPrivateNotesToEditors() {
      document.querySelectorAll('[data-ui-action="savePrivateStudentNote"]').forEach(button => {
        const editor = button.closest("[data-private-note-editor]");
        const textarea = editor?.querySelector("textarea");
        if (!textarea || textarea.dataset.userEdited === "true") return;
        const { noteKind, teamId, studentEmail, practiceId } = button.dataset;
        const email = (studentEmail || "").toLowerCase();
        const key = noteKind === "roster"
          ? JSON.stringify([teamId, email])
          : JSON.stringify([teamId, practiceId, email]);
        const notes = noteKind === "roster" ? privateRosterNotes : privateAttendanceNotes;
        textarea.value = notes.get(key) || "";
      });
    }

    async function loadPrivateCoachNotes() {
      if (!currentSession || !["AD", "COACH"].includes(currentSession.role)) return;
      const userId = currentSession.id;
      if (privateNotesLoadedForUser === userId || privateNotesLoadingForUser === userId) return;

      if (privateNotesLoadedForUser !== userId) {
        privateRosterNotes.clear();
        privateAttendanceNotes.clear();
        privateNotesLoadedForUser = null;
      }

      if (!supabaseClient) return;

      const teamIds = getCoachTeamIds(currentSession);
      if (teamIds.length === 0) {
        privateNotesLoadedForUser = userId;
        return;
      }

      privateNotesLoadingForUser = userId;
      const finishLoading = beginAppLoading();
      const requestId = ++privateNotesLoadRequest;
      try {
        const [rosterResult, attendanceResult] = await Promise.all([
          supabaseClient.from("csw_coach_roster_notes")
            .select("team_id,student_email,note")
            .in("team_id", teamIds),
          supabaseClient.from("csw_coach_attendance_notes")
            .select("practice_id,team_id,student_email,note")
            .in("team_id", teamIds)
        ]);
        if (rosterResult.error) throw rosterResult.error;
        if (attendanceResult.error) throw attendanceResult.error;
        if (requestId !== privateNotesLoadRequest || currentSession?.id !== userId) return;

        privateRosterNotes.clear();
        privateAttendanceNotes.clear();
        (rosterResult.data || []).forEach(row => {
          privateRosterNotes.set(JSON.stringify([row.team_id, row.student_email.toLowerCase()]), row.note);
        });
        (attendanceResult.data || []).forEach(row => {
          privateAttendanceNotes.set(
            JSON.stringify([row.team_id, row.practice_id, row.student_email.toLowerCase()]),
            row.note
          );
        });
        privateNotesLoadedForUser = userId;
        applyPrivateNotesToEditors();
      } catch (error) {
        if (requestId === privateNotesLoadRequest && currentSession?.id === userId) {
          console.error("Could not load private student notes:", error);
          showToast(navigator.onLine === false
            ? "Private student notes require an internet connection."
            : "Could not load private notes. Check the notes migration and your staff access.", "error");
        }
      } finally {
        if (privateNotesLoadingForUser === userId) privateNotesLoadingForUser = null;
        finishLoading();
      }
    }

    async function savePrivateStudentNote(noteKind, teamId, studentEmail, practiceId, note) {
      if (!currentSession || !["AD", "COACH"].includes(currentSession.role) ||
          !canStaffManageTeam(currentSession, teamId)) {
        showToast("You are not authorized to edit notes for this sport.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Cloud connection is unavailable; the note was not saved.", "error");
        return;
      }
      if (!["roster", "attendance"].includes(noteKind) ||
          (noteKind === "attendance" && !practiceId)) {
        showToast("The note details are invalid.", "error");
        return;
      }
      if (noteKind === "attendance" &&
          !getCurrentSeasonData().practices.some(practice => practice.id === practiceId && practice.teamId === teamId)) {
        showToast("That practice does not belong to the selected sport.", "error");
        return;
      }
      const email = String(studentEmail || "").trim().toLowerCase();
      const value = String(note || "").trim();
      if (!email || value.length > 2000) {
        showToast("Enter a valid student email and a note of 2,000 characters or fewer.", "error");
        return;
      }

      const table = noteKind === "roster" ? "csw_coach_roster_notes" : "csw_coach_attendance_notes";
      const key = noteKind === "roster"
        ? JSON.stringify([teamId, email])
        : JSON.stringify([teamId, practiceId, email]);
      let request;
      if (value) {
        const row = {
          team_id: teamId,
          student_email: email,
          note: value,
          updated_by: currentSession.id,
          updated_at: new Date().toISOString()
        };
        const conflict = noteKind === "roster"
          ? "team_id,student_email"
          : "practice_id,team_id,student_email";
        if (noteKind === "attendance") row.practice_id = practiceId;
        request = supabaseClient.from(table).upsert(row, { onConflict: conflict });
      } else {
        request = supabaseClient.from(table).delete().eq("team_id", teamId).eq("student_email", email);
        if (noteKind === "attendance") request = request.eq("practice_id", practiceId);
      }

      const { error } = await request;
      if (error) {
        console.error("Could not save private student note:", error);
        showToast("Could not save the private note: " + error.message, "error");
        return;
      }

      const noteMap = noteKind === "roster" ? privateRosterNotes : privateAttendanceNotes;
      if (value) noteMap.set(key, value);
      else noteMap.delete(key);
      if (noteKind === "roster") rosterNoteDrafts.delete(key);
      showToast(value ? "Private note saved." : "Private note removed.", "success");
    }

    let attendanceFlushBusy = false;

    function attendanceQueueKey() {
      return `christwood-offline-attendance:${currentSession?.id || "guest"}`;
    }

    function readAttendanceQueue() {
      try {
        const parsed = JSON.parse(localStorage.getItem(attendanceQueueKey()) || "[]");
        return Array.isArray(parsed) ? parsed.filter(entry => entry && entry.practiceId && entry.teamId && entry.email) : [];
      } catch {
        return [];
      }
    }

    function writeAttendanceQueue(queue) {
      try {
        localStorage.setItem(attendanceQueueKey(), JSON.stringify(queue.slice(-200)));
      } catch {}
    }

    function queueAttendanceChange(entry) {
      const queue = readAttendanceQueue().filter(item =>
        !(item.practiceId === entry.practiceId && item.email === entry.email)
      );
      queue.push({ ...entry, at: new Date().toISOString() });
      writeAttendanceQueue(queue);
      renderOfflineAttendanceStatus();
    }

    function renderOfflineAttendanceStatus() {
      const target = document.getElementById("offline-attendance-status");
      if (!target) return;
      const count = readAttendanceQueue().length;
      if (!count) {
        target.innerHTML = navigator.onLine
          ? ""
          : `<span class="text-[10px] font-bold text-amber-700">Offline: attendance changes will be saved locally.</span>`;
        return;
      }
      target.innerHTML = `<span class="text-[10px] font-bold text-amber-700">${count} attendance change${count === 1 ? "" : "s"} waiting to sync</span>
        <button type="button" onclick="flushAttendanceQueue()" class="ml-2 rounded-lg bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-200">Sync now</button>`;
    }

    async function flushAttendanceQueue() {
      if (attendanceFlushBusy || !navigator.onLine || !supabaseClient || !currentSession) {
        renderOfflineAttendanceStatus();
        return;
      }
      const queue = readAttendanceQueue();
      if (!queue.length) {
        renderOfflineAttendanceStatus();
        return;
      }
      attendanceFlushBusy = true;
      const remaining = [];
      let saved = 0;
      for (const entry of queue) {
        let request = supabaseClient.from("csw_practice_attendance").delete()
          .eq("practice_id", entry.practiceId)
          .eq("team_id", entry.teamId)
          .eq("student_email", entry.email);
        if (entry.status) {
          request = supabaseClient.from("csw_practice_attendance").upsert({
            practice_id: entry.practiceId,
            team_id: entry.teamId,
            student_email: entry.email,
            status: entry.status,
            updated_by: currentSession.id
          }, { onConflict: "practice_id,team_id,student_email" });
        }
        const { error } = await request;
        if (error) remaining.push(entry);
        else saved += 1;
      }
      writeAttendanceQueue(remaining);
      attendanceFlushBusy = false;
      renderOfflineAttendanceStatus();
      if (saved) {
        renderAttendanceSummary();
        showToast(`${saved} offline attendance change${saved === 1 ? "" : "s"} synced.`, "success");
      }
      if (remaining.length) {
        showToast(`${remaining.length} attendance change${remaining.length === 1 ? "" : "s"} still waiting to sync.`, "error");
      }
    }

    async function setPracticeAttendance(practiceId, studentEmail, status) {
      const prac = state.practices.find(p => p.id === practiceId);
      if (!prac) return;
      const team = state.teams.find(item => item.id === prac.teamId);
      const email = String(studentEmail || "").trim().toLowerCase();
      if (!currentSession || !canStaffManageTeam(currentSession, prac.teamId) ||
          !team?.roster?.some(player => (player.email || "").toLowerCase() === email)) {
        showToast("You are not authorized to record attendance for this student.", "error");
        renderAdminPractices();
        return;
      }
      if (status && !TeamOperationsTools.isAttendanceStatus(status)) {
        showToast("Select a valid attendance status.", "error");
        renderAdminPractices();
        return;
      }
      if (!supabaseClient || !navigator.onLine) {
        if (!prac.attendance) prac.attendance = {};
        if (status) prac.attendance[email] = status;
        else delete prac.attendance[email];
        queueAttendanceChange({ practiceId, teamId: prac.teamId, email, status: status || "" });
        renderAdminPractices();
        renderAttendanceSummary();
        showToast("Attendance saved offline. It will sync when you reconnect.", "info");
        return;
      }

      let request = supabaseClient.from("csw_practice_attendance").delete()
        .eq("practice_id", practiceId)
        .eq("team_id", prac.teamId)
        .eq("student_email", email);
      if (status) {
        request = supabaseClient.from("csw_practice_attendance").upsert({
          practice_id: practiceId,
          team_id: prac.teamId,
          student_email: email,
          status,
          updated_by: currentSession.id
        }, { onConflict: "practice_id,team_id,student_email" });
      }
      const { error } = await request;
      if (error) {
        console.error("Could not save practice attendance:", error.message);
        showToast("Attendance was not saved: " + error.message, "error");
        renderAdminPractices();
        return;
      }
      writeAttendanceQueue(readAttendanceQueue().filter(item =>
        !(item.practiceId === practiceId && item.email === email)
      ));
      if (!prac.attendance) prac.attendance = {};
      if (status) prac.attendance[email] = status;
      else delete prac.attendance[email];
      renderAdminPractices();
      renderAttendanceSummary();
      renderOfflineAttendanceStatus();
      showToast(status ? "Attendance saved." : "Attendance mark cleared.", "success");
    }

    async function deletePractice(practiceId) {
      const practice = state.practices.find(item => item.id === practiceId);
      if (!practice || !currentSession || !canStaffManageTeam(currentSession, practice.teamId)) {
        showToast("You are not authorized to remove this practice.", "error");
        return;
      }
      if (!(await appConfirm({
        title: "Delete this practice?",
        message: `Delete the practice scheduled for ${practice?.date || "this date"}?`,
        confirmLabel: "Delete Practice"
      }))) return;
      if (!supabaseClient || !navigator.onLine) {
        showToast("Practice was not deleted. Reconnect to the internet and try again.", "error");
        return;
      }
      const { error } = await supabaseClient.from("csw_practices").delete().eq("id", practiceId);
      if (error) {
        showToast("Could not delete practice: " + error.message, "error");
        return;
      }
      state.practices = state.practices.filter(p => p.id !== practiceId);
      renderAdminPractices();
      renderAttendanceSummary();
      renderPublicPortal();
      showToast("Practice removed.", "success");
    }

    function renderAttendanceSummary() {
      const sel = document.getElementById("attendance-summary-team");
      if (!sel || !sel.value) return;
      const teamId = sel.value;
      const team = state.teams.find(t => t.id === teamId);
      const roster = team?.roster || [];
      const teamPractices = state.practices.filter(p => p.teamId === teamId);

      const tbody = document.getElementById("attendance-summary-tbody");
      if (roster.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-4 px-4 text-xs text-slate-500 text-center">No athletes rostered on this team yet.</td></tr>`;
        return;
      }

      tbody.innerHTML = TeamOperationsTools.summarizeAttendance(roster, teamPractices).map(summary => {
        const { student, present, tardy, excused, absent, unmarked, percentage } = summary;
        return `
          <tr>
            <td class="py-2.5 px-4 font-semibold">#${escapeHtml(student.number)} ${escapeHtml(student.name)}</td>
            <td class="py-2.5 px-3 text-center text-emerald-700 font-bold">${present}</td>
            <td class="py-2.5 px-3 text-center text-amber-700 font-bold">${tardy}</td>
            <td class="py-2.5 px-3 text-center text-sky-700 font-bold">${excused}</td>
            <td class="py-2.5 px-3 text-center text-rose-700 font-bold">${absent}</td>
            <td class="py-2.5 px-3 text-center text-slate-500 font-bold">${unmarked}</td>
            <td class="py-2.5 px-4 text-right font-bold">${percentage === null ? "—" : `${percentage}%`}</td>
          </tr>
        `;
      }).join("");
    }

    function exportAttendanceCsv() {
      const teamId = document.getElementById("attendance-summary-team").value;
      const team = state.teams.find(t => t.id === teamId);
      if (!team) return;
      const teamPractices = state.practices.filter(p => p.teamId === teamId);
      const rows = [["Athlete", "Email", "Jersey", "Present", "Tardy", "Excused", "Absent", "Unmarked", "Attendance %"]];
      TeamOperationsTools.summarizeAttendance(team.roster || [], teamPractices).forEach(summary => {
        const { student, present, tardy, excused, absent, unmarked, percentage } = summary;
        rows.push([
          student.name, student.email, student.number, present, tardy, excused,
          absent, unmarked, percentage === null ? "" : `${percentage}%`
        ]);
      });

      const csv = rows.map(r => r.map(TeamOperationsTools.formatCsvCell).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${team.name.replace(/\s+/g, "_")}_Attendance.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Attendance spreadsheet downloaded!", "success");
    }

    function loadAdminTeamEditor() {
      const sel = document.getElementById("admin-team-selector");
      if (!sel || !sel.value) return;
      const team = state.teams.find(t => t.id === sel.value);
      if (!team) return;
      document.getElementById("archive-selected-sport-btn")?.classList.toggle("hidden", currentSession?.role !== "AD");
      document.getElementById("delete-selected-sport-btn")?.classList.toggle("hidden", currentSession?.role !== "AD");

      document.getElementById("edit-team-record").value = team.record;
      document.getElementById("edit-team-email").value = team.email;
      document.getElementById("edit-team-bio").value = team.bio || "";
      const programSettings = getTeamProgramSettings(team.id);
      document.getElementById("edit-program-classification").value = programSettings.classification || "";
      document.getElementById("edit-program-level").value = programSettings.teamLevel || "";
      document.getElementById("edit-program-practice-locations").value = programSettings.practiceLocations || "";
      document.getElementById("edit-program-tryout-details").value = programSettings.tryoutDetails || "";
      document.getElementById("edit-program-resources").value = programSettings.resourceLinks || "";

const coachesListEl = document.getElementById("admin-program-coaches-list");
    const progCoaches = getProgramCoachesList(team);
    coachesListEl.innerHTML = progCoaches.length === 0
      ? `<p class="text-xs text-slate-500 col-span-3">No coaches assigned yet.</p>`
      : progCoaches.map(c => `
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
            <div>
              <div class="font-bold text-sm text-slate-900">${escapeHtml(c.name)}</div>
              <div class="text-xs text-christwood-royal font-semibold">${escapeHtml(c.title)}</div>
              <div class="text-[11px] text-slate-500">${escapeHtml(c.email)}</div>
            </div>
            ${c.source === "team" ? `<button type="button" data-ui-action="removeProgramCoachEntry" data-team-id="${escapeHtml(team.id)}" data-entry-index="${c.sourceIndex}" class="text-xs font-bold text-rose-600 hover:underline">Remove</button>` : `<span class="text-[10px] font-bold text-slate-400">${c.source === "staff" ? "AD Synced" : "Team Contact"}</span>`}
          </div>
        `).join("");

      refreshCoachAssignmentControls();
      renderAdminTeamForms();
    }

    function loadAdminRosterEditor() {
      const sel = document.getElementById("admin-roster-team-selector");
      const tabsEl = document.getElementById("admin-roster-group-tabs");
      const listEl = document.getElementById("admin-roster-list");
      const dirSel = document.getElementById("roster-directory-select");
      const contextEl = document.getElementById("roster-team-context");
      const allowedTeams = (state.teams || []).filter(team =>
        currentSession?.role === "AD" ||
        (currentSession?.role === "COACH" && canStaffManageTeam(currentSession, team.id))
      );
      const previous = sel?.value || "";
      const userSelected = sel?.dataset.userSelected === "true";
      const team = (userSelected ? allowedTeams.find(item => item.id === previous) : null) ||
        allowedTeams.find(item => (item.roster || []).length > 0) ||
        allowedTeams.find(item => item.id === previous) ||
        allowedTeams[0] || null;

      if (sel) {
        sel.innerHTML = allowedTeams.length
          ? allowedTeams.map(item => {
              const season = typeof resolveTeamSeason === "function" ? resolveTeamSeason(item) : null;
              const label = season?.name || item.season || "";
              return `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}${label ? ` (${escapeHtml(label)})` : ""}</option>`;
            }).join("")
          : `<option value="">No programs assigned</option>`;
        sel.value = team?.id || "";
        sel.disabled = allowedTeams.length === 0;
      }

      if (contextEl) {
        contextEl.textContent = team
          ? `Managing ${team.name} · ${(team.roster || []).length} athlete${(team.roster || []).length === 1 ? "" : "s"}`
          : currentSession?.role === "AD"
            ? "No programs yet. Add a sport in Programs to start a roster."
            : "No programs assigned to you yet. Ask an Athletic Director to assign a program.";
      }

      if (!team) {
        if (tabsEl) tabsEl.innerHTML = "";
        if (listEl) listEl.innerHTML = `<div class="sm:col-span-2 lg:col-span-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center"><p class="font-bold text-sm text-slate-700">No program selected</p><p class="mt-1 text-xs text-slate-500">${currentSession?.role === "AD" ? "Add a program from the Programs tab, then return here to build its roster." : "Ask an Athletic Director to assign you to a program."}</p></div>`;
        if (dirSel) dirSel.innerHTML = `<option value="">No program selected</option>`;
        return;
      }

      if (dirSel) {
        dirSel.innerHTML = state.studentDirectory.length === 0
          ? `<option value="">No registered students in directory yet</option>`
          : state.studentDirectory.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (Grade ${escapeHtml(s.grade)})</option>`).join("");
      }

      renderAdminRoster(team);
      if (window.OperationsTools && supabaseClient) {
        void window.OperationsTools.loadEligibility(supabaseClient).then(() => {
          const current = state.teams.find(item => item.id === document.getElementById("admin-roster-team-selector")?.value);
          if (current) renderAdminRoster(current);
        });
      }
    }

    function openAdminRosterForTeam(teamId) {
      const select = document.getElementById("admin-roster-team-selector");
      if (select && teamId) {
        select.value = teamId;
        select.dataset.userSelected = "true";
      }
      switchAdminTab("rosters");
    }

    const activeAdminRosterGroups = new Map();

    function canManageRosterForTeam(teamId) {
      return Boolean(currentSession && (currentSession.role === "AD" ||
        (currentSession.role === "COACH" && canStaffManageTeam(currentSession, teamId))));
    }

    function getActiveRosterGroupId(team, activeGroups) {
      const groups = TeamOperationsTools.getRosterGroups(team);
      const groupId = activeGroups.get(team.id) || TeamOperationsTools.ALL_ROSTER_GROUPS;
      if (groupId === TeamOperationsTools.ALL_ROSTER_GROUPS) return groupId;
      if (groupId === TeamOperationsTools.UNASSIGNED_ROSTER_GROUP &&
          TeamOperationsTools.getRosterGroupEntries(team.roster, groups, groupId).length > 0) return groupId;
      return groups.some(group => group.id === groupId) ? groupId : TeamOperationsTools.ALL_ROSTER_GROUPS;
    }

    function renderRosterGroupTabs(team, activeGroupId, action) {
      const groups = TeamOperationsTools.getRosterGroups(team);
      if (groups.length === 0) return "";
      const roster = team.roster || [];
      const unassignedCount = TeamOperationsTools.getRosterGroupEntries(roster, groups, TeamOperationsTools.UNASSIGNED_ROSTER_GROUP).length;
      const tabs = [
        { id: TeamOperationsTools.ALL_ROSTER_GROUPS, name: "All", count: roster.length },
        ...groups.map(group => ({
          id: group.id,
          name: group.name,
          count: TeamOperationsTools.getRosterGroupEntries(roster, groups, group.id).length
        })),
        ...(unassignedCount > 0 ? [{ id: TeamOperationsTools.UNASSIGNED_ROSTER_GROUP, name: "No tab", count: unassignedCount }] : [])
      ];
      return tabs.map(tab => {
        const isActive = tab.id === activeGroupId;
        return `<button type="button" role="tab" aria-selected="${isActive}" data-ui-action="${action}" data-team-id="${escapeHtml(team.id)}" data-group-id="${escapeHtml(tab.id)}" class="px-3 py-1.5 rounded-lg text-xs font-bold border transition ${isActive ? "bg-christwood-blue text-white border-christwood-blue" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}">${escapeHtml(tab.name)} <span class="${isActive ? "text-sky-200" : "text-slate-400"}">${tab.count}</span></button>`;
      }).join("");
    }

    function captureRosterNoteDrafts() {
      document.querySelectorAll('#admin-roster-list [data-ui-action="savePrivateStudentNote"][data-note-kind="roster"]').forEach(button => {
        const textarea = button.closest("[data-private-note-editor]")?.querySelector("textarea");
        if (textarea?.dataset.userEdited !== "true") return;
        rosterNoteDrafts.set(JSON.stringify([button.dataset.teamId, (button.dataset.studentEmail || "").toLowerCase()]), textarea.value);
      });
    }

    function formatRosterGrade(grade) {
      const value = String(grade || "").trim();
      if (!value) return "Not set";
      return /^\d+$/.test(value) ? `Grade ${value}` : value;
    }

    function rosterGradeFor(player) {
      const email = String(player?.email || "").toLowerCase();
      const directoryStudent = email
        ? (state.studentDirectory || []).find(student => String(student.email || "").toLowerCase() === email)
        : null;
      return directoryStudent?.grade ?? player?.grade;
    }

    function renderAdminRoster(team) {
      captureRosterNoteDrafts();
      const groups = TeamOperationsTools.getRosterGroups(team);
      const activeGroupId = getActiveRosterGroupId(team, activeAdminRosterGroups);
      const activeGroup = groups.find(group => group.id === activeGroupId);
      const groupNames = new Map(groups.map(group => [group.id, group.name]));

      document.getElementById("admin-roster-group-tabs").innerHTML = renderRosterGroupTabs(team, activeGroupId, "selectAdminRosterGroup");
      const editForm = document.getElementById("roster-group-edit-form");
      editForm.classList.toggle("hidden", !activeGroup);
      document.getElementById("roster-group-rename").value = activeGroup ? activeGroup.name : "";

      const groupSelect = document.getElementById("roster-player-group");
      groupSelect.innerHTML = `<option value="" ${activeGroup ? "" : "selected"}>No tab</option>` +
        groups.map(group => `<option value="${escapeHtml(group.id)}" ${group === activeGroup ? "selected" : ""}>${escapeHtml(group.name)}</option>`).join("");

      const rosterList = document.getElementById("admin-roster-list");
      const entries = TeamOperationsTools.getRosterGroupEntries(team.roster, groups, activeGroupId);
      rosterList.innerHTML = entries.length === 0
        ? `<div class="sm:col-span-2 lg:col-span-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center"><p class="font-bold text-sm text-slate-700">${activeGroup ? `No athletes in ${escapeHtml(activeGroup.name)} yet` : "No athletes on this roster yet"}</p><p class="mt-1 text-xs text-slate-500">Use the form above to add a student from the directory, or move an athlete into this tab.</p></div>`
        : entries.map(({ player: r, index: idx }) => {
          const noteKey = JSON.stringify([team.id, (r.email || "").toLowerCase()]);
          const hasDraft = rosterNoteDrafts.has(noteKey);
          const note = hasDraft ? rosterNoteDrafts.get(noteKey) : privateRosterNotes.get(noteKey) || "";
          const assignedGroupId = groupNames.has(r.groupId) ? r.groupId : "";
          return `
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div class="flex items-start justify-between gap-2">
                <div class="flex-1 min-w-0 space-y-2">
                  <div class="flex items-end gap-2">
                    <label class="w-16 shrink-0 text-[10px] font-bold uppercase text-slate-500">Jersey #
                      <input data-ui-event="change" data-ui-action="setRosterPlayerField" data-field="number" data-team-id="${escapeHtml(team.id)}" data-entry-index="${idx}" value="${escapeHtml(r.number ?? "")}" maxlength="20" placeholder="#" class="mt-1 w-full px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700" />
                    </label>
                    <label class="flex-1 min-w-0 text-[10px] font-bold uppercase text-slate-500">Name
                      <input data-ui-event="change" data-ui-action="setRosterPlayerField" data-field="name" data-team-id="${escapeHtml(team.id)}" data-entry-index="${idx}" value="${escapeHtml(r.name ?? "")}" maxlength="120" placeholder="Athlete name" class="mt-1 w-full px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900" />
                    </label>
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <label class="text-[10px] font-bold uppercase text-slate-500" title="Grade is managed in the Student Directory">Grade
                      <div class="mt-1 w-full rounded-lg border border-slate-200 bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">${escapeHtml(formatRosterGrade(rosterGradeFor(r)))}</div>
                    </label>
                    <label class="text-[10px] font-bold uppercase text-slate-500">Position / Event
                      <input data-ui-event="change" data-ui-action="setRosterPlayerField" data-field="position" data-team-id="${escapeHtml(team.id)}" data-entry-index="${idx}" value="${escapeHtml(r.position ?? "")}" maxlength="80" placeholder="e.g., Midfield" class="mt-1 w-full px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700" />
                    </label>
                  </div>
                  <div class="text-[10px] text-slate-500 break-all">${escapeHtml(r.email || "")}</div>
                  <div>${window.OperationsTools?.badge?.(window.OperationsTools.eligibilityFor(r.email)) || ""}</div>
                </div>
                <button type="button" data-ui-action="removeRosterPlayer" data-team-id="${escapeHtml(team.id)}" data-entry-index="${idx}" class="shrink-0 text-xs font-bold text-rose-600 hover:underline">Remove</button>
              </div>
              <label class="flex items-center gap-2 text-[10px] font-bold uppercase text-slate-500">Team title
                <input data-ui-event="change" data-ui-action="setRosterPlayerTitle" data-team-id="${escapeHtml(team.id)}" data-entry-index="${idx}" value="${escapeHtml(r.title || "")}" maxlength="80" placeholder="Captain / Leader" class="flex-1 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold normal-case text-slate-700" />
              </label>
              ${groups.length > 0 ? `
              <label class="flex items-center gap-2 text-[10px] font-bold uppercase text-slate-500">Tab
                <select data-ui-event="change" data-ui-action="setRosterPlayerGroup" data-team-id="${escapeHtml(team.id)}" data-entry-index="${idx}" class="flex-1 px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold normal-case text-slate-700">
                  <option value="">No tab</option>
                  ${groups.map(group => `<option value="${escapeHtml(group.id)}" ${group.id === assignedGroupId ? "selected" : ""}>${escapeHtml(group.name)}</option>`).join("")}
                </select>
              </label>` : ""}
              <div data-private-note-editor class="space-y-1">
                <label class="block text-[10px] font-bold uppercase text-slate-500">Private coach note</label>
                <textarea data-ui-event="input" data-ui-action="markPrivateNoteEdited" ${hasDraft ? `data-user-edited="true"` : ""} rows="2" maxlength="2000" placeholder="Staff only" class="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs">${escapeHtml(note)}</textarea>
                <div class="flex justify-end">
                  <button type="button" data-ui-action="savePrivateStudentNote" data-note-kind="roster" data-team-id="${escapeHtml(team.id)}" data-student-email="${escapeHtml(r.email)}" class="text-[10px] font-bold text-christwood-royal hover:underline">Save note</button>
                </div>
              </div>
            </div>
          `;
        }).join("");
    }

    function getRosterTeamForEdit(teamId) {
      const team = state.teams.find(t => t.id === teamId);
      if (!team || !canManageRosterForTeam(teamId)) {
        showToast("You are not authorized to update this roster.", "error");
        return null;
      }
      return team;
    }

    let coachRosterSaveQueue = Promise.resolve();

    async function saveCoachRosterToCloud(teamId) {
      const team = state.teams.find(t => t.id === teamId);
      if (!team) return false;
      if (!supabaseClient) {
        showToast("Cloud connection is unavailable; this roster change was not saved.", "error");
        return false;
      }
      setCloudStatus("Saving...", true);
      const { data, error } = await supabaseClient.rpc("save_csw_team_roster", TeamOperationsTools.toRosterSavePayload(team));
      if (error) {
        console.warn("Roster save rejected:", error.message);
        setCloudStatus("Saved on This Device", false);
        showToast(error.code === "40001"
          ? "Someone else changed this roster. Reload the page to see the latest roster, then make your change again."
          : "This roster change was not saved to the shared portal: " + error.message, "error");
        return false;
      }
      team.rosterVersion = Number(data) || 0;
      setCloudStatus("Live Updates", true);
      return true;
    }

    function persistRosterChange(team) {
      if (currentSession?.role !== "COACH") {
        persistState();
        return;
      }
      coachRosterSaveQueue = coachRosterSaveQueue.then(() => saveCoachRosterToCloud(team.id));
    }

    function refreshRosterViews(team) {
      persistRosterChange(team);
      if (document.getElementById("admin-roster-team-selector")?.value === team.id) renderAdminRoster(team);
      renderPublicPortal();
      if (activeSportPageId === team.id) renderSportPageContent(team);
    }

    function selectAdminRosterGroup(teamId, groupId) {
      const team = state.teams.find(t => t.id === teamId);
      if (!team) return;
      activeAdminRosterGroups.set(teamId, groupId);
      renderAdminRoster(team);
    }

    function addRosterGroup(e) {
      e.preventDefault();
      const team = getRosterTeamForEdit(document.getElementById("admin-roster-team-selector").value);
      if (!team) return;
      const groups = TeamOperationsTools.getRosterGroups(team);
      const result = TeamOperationsTools.validateRosterGroupName(groups, document.getElementById("roster-group-name").value);
      if (!result.valid) {
        showToast(result.error, "error");
        return;
      }
      const group = { id: `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name: result.name };
      team.rosterGroups = [...groups, group];
      activeAdminRosterGroups.set(team.id, group.id);
      e.target.reset();
      refreshRosterViews(team);
      showToast(`"${group.name}" tab added to ${team.name}.`, "success");
    }

    function renameRosterGroup(e) {
      e.preventDefault();
      const team = getRosterTeamForEdit(document.getElementById("admin-roster-team-selector").value);
      if (!team) return;
      const groups = TeamOperationsTools.getRosterGroups(team);
      const group = groups.find(item => item.id === getActiveRosterGroupId(team, activeAdminRosterGroups));
      if (!group) return;
      const result = TeamOperationsTools.validateRosterGroupName(groups, document.getElementById("roster-group-rename").value, group.id);
      if (!result.valid) {
        showToast(result.error, "error");
        return;
      }
      team.rosterGroups = groups.map(item => item.id === group.id ? { ...item, name: result.name } : item);
      refreshRosterViews(team);
      showToast(`Tab renamed to "${result.name}".`, "success");
    }

    async function deleteActiveRosterGroup() {
      const team = getRosterTeamForEdit(document.getElementById("admin-roster-team-selector").value);
      if (!team) return;
      const groups = TeamOperationsTools.getRosterGroups(team);
      const group = groups.find(item => item.id === getActiveRosterGroupId(team, activeAdminRosterGroups));
      if (!group) return;
      if (!(await appConfirm({
        title: "Delete this roster tab?",
        message: `Delete the "${group.name}" tab? Athletes in it stay on the ${team.name} roster without a tab.`,
        confirmLabel: "Delete Tab"
      }))) return;
      team.rosterGroups = groups.filter(item => item.id !== group.id);
      (team.roster || []).forEach(player => {
        if (player.groupId === group.id) delete player.groupId;
      });
      activeAdminRosterGroups.set(team.id, TeamOperationsTools.ALL_ROSTER_GROUPS);
      refreshRosterViews(team);
      showToast(`"${group.name}" tab deleted.`, "success");
    }

    function setRosterPlayerGroup(teamId, idx, groupId) {
      const team = getRosterTeamForEdit(teamId);
      const player = team?.roster?.[idx];
      if (!player) return;
      if (groupId && TeamOperationsTools.getRosterGroups(team).some(group => group.id === groupId)) {
        player.groupId = groupId;
      } else {
        delete player.groupId;
      }
      refreshRosterViews(team);
    }

    async function saveTeamDetails(e) {
      e.preventDefault();
      const teamId = document.getElementById("admin-team-selector").value;
      const team = state.teams.find(t => t.id === teamId);
      if (!team) return;

      const coachValue = document.getElementById("edit-team-coach").value;
      const selectedCoach = findRegisteredCoachById(coachValue);
      team.coach = selectedCoach?.name || (coachValue === "__legacy__" ? team.coach : "");
      team.record = document.getElementById("edit-team-record").value.trim();
      team.email = document.getElementById("edit-team-email").value.trim();
      team.bio = document.getElementById("edit-team-bio").value.trim();
      if (selectedCoach) {
        syncStaffCoachToTeam(team.id, selectedCoach.name, selectedCoach.email, "Head Coach", true);
        await assignRegisteredCoachToTeam(selectedCoach, team.id);
      }

      persistState();
      loadAdminTeamEditor();
      renderStaffDirectory();
      renderPublicPortal();
      showToast("Program info saved!", "success");
    }

    async function saveSchoolSettings(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can update the school identity.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Cloud connection is unavailable; school identity was not saved.", "error");
        return;
      }

      const conferenceName = document.getElementById("edit-school-conference").value.trim();
      const divisionName = document.getElementById("edit-school-division").value.trim();
      const schoolYearStart = document.getElementById("edit-school-year-start").value || "";
      const schoolYearEnd = document.getElementById("edit-school-year-end").value || "";
      const automationEnabled = document.getElementById("edit-automation-enabled").checked;
      const autoArchiveSports = document.getElementById("edit-auto-archive").checked;
      const autoPromoteStudents = document.getElementById("edit-auto-promote").checked;
      const automationTimeZone = document.getElementById("edit-automation-timezone")?.value || "Asia/Kolkata";
      const recruitingVisibility = document.getElementById("edit-recruiting-visibility")?.value || "staff";
      if (!conferenceName || conferenceName.length > 120 || !divisionName || divisionName.length > 80) {
        showToast("Enter a conference name (120 characters or fewer) and division (80 characters or fewer).", "error");
        return;
      }
      if (schoolYearStart && schoolYearEnd && schoolYearStart > schoolYearEnd) {
        showToast("The school year end date must be after the start date.", "error");
        return;
      }
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: automationTimeZone }).format();
      } catch {
        showToast("Choose a valid time zone for the rollover schedule.", "error");
        return;
      }
      const seasonRolloverSettings = {};
      let seasonScheduleError = "";
      document.querySelectorAll("#season-rollover-fields [data-season-rollover-season]").forEach(row => {
        const seasonId = row.dataset.seasonRolloverSeason;
        const enabled = row.querySelector("[data-season-rollover-enabled]")?.checked === true;
        const month = Number(row.querySelector("[data-season-rollover-month]")?.value || 0);
        const day = Number(row.querySelector("[data-season-rollover-day]")?.value || 0);
        const time = String(row.querySelector("[data-season-rollover-time]")?.value || "").trim();
        if (!enabled && !month && !day) return;
        if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > 31) {
          seasonScheduleError = seasonScheduleError || "Set a valid month and day for each season rollover.";
          return;
        }
        const maxDay = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
        if (day > maxDay) {
          seasonScheduleError = seasonScheduleError || "Choose a valid day for the selected month.";
          return;
        }
        const normalizedTime = typeof PortalTools !== "undefined" && typeof PortalTools.normalizeSeasonRolloverTime === "function"
          ? PortalTools.normalizeSeasonRolloverTime(time)
          : time;
        if (!normalizedTime) {
          seasonScheduleError = seasonScheduleError || "Set a valid rollover time for each season.";
          return;
        }
        seasonRolloverSettings[seasonId] = { enabled, month, day, time: normalizedTime };
      });
      if (seasonScheduleError) {
        showToast(seasonScheduleError, "error");
        return;
      }

      const payload = {
        id: "primary",
        conference_name: conferenceName,
        division_name: divisionName,
        school_year_start: schoolYearStart || null,
        school_year_end: schoolYearEnd || null,
        season_end_dates: {},
        season_rollover_settings: seasonRolloverSettings,
        recruiting_default_visibility: ["admins", "staff", "student", "recruiters", "all"].includes(recruitingVisibility) ? recruitingVisibility : "staff",
        automation_timezone: automationTimeZone,
        automation_enabled: automationEnabled,
        auto_archive_sports: autoArchiveSports,
        auto_promote_students: autoPromoteStudents,
        updated_at: new Date().toISOString()
      };
      let { error } = await supabaseClient
        .from("csw_school_settings")
        .upsert(payload, { onConflict: "id" });
      let recruitingVisibilitySaved = true;
      if (error && /recruiting_default_visibility/.test(error.message || "")) {
        const legacyPayload = { ...payload };
        delete legacyPayload.recruiting_default_visibility;
        recruitingVisibilitySaved = false;
        ({ error } = await supabaseClient
          .from("csw_school_settings")
          .upsert(legacyPayload, { onConflict: "id" }));
      }
      if (error) {
        console.error("Could not save school settings:", error.message);
        showToast("Could not save school settings: " + error.message, "error");
        return;
      }

      schoolSettings = normalizeSchoolSettings({
        ...schoolSettings,
        conferenceName,
        divisionName,
        schoolYearStart,
        schoolYearEnd,
        seasonEndDates: {},
        seasonRolloverSettings,
        recruitingDefaultVisibility: recruitingVisibility,
        automationTimeZone,
        automationEnabled,
        autoArchiveSports,
        autoPromoteStudents
      });
      renderSchoolIdentity();
      renderPublicPortal();
      showToast(recruitingVisibilitySaved ? "School settings saved." : "School settings saved. Recruiting privacy will be available after the database update.", recruitingVisibilitySaved ? "success" : "info");
      if (automationEnabled) window.setTimeout(() => void runSchoolAutomation({ silent: false }), 500);
    }

    async function saveTeamProgramSettings(e) {
      e.preventDefault();
      const teamId = document.getElementById("admin-team-selector").value;
      if (!currentSession || !["AD", "COACH"].includes(currentSession.role) ||
          (currentSession.role === "COACH" && !canStaffManageTeam(currentSession, teamId))) {
        showToast("You are not authorized to update this program.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Cloud connection is unavailable; public program details were not saved.", "error");
        return;
      }

      const team = state.teams.find(item => item.id === teamId);
      if (!team) {
        showToast("Select a valid program before saving.", "error");
        return;
      }

      const classification = document.getElementById("edit-program-classification").value;
      const allowedClassifications = ["", "Boys", "Girls", "Co-ed", "Unified", "Open", "Other"];
      const teamLevel = document.getElementById("edit-program-level").value.trim();
      const practiceLocations = document.getElementById("edit-program-practice-locations").value.trim();
      const tryoutDetails = document.getElementById("edit-program-tryout-details").value.trim();
      const resourceLinksText = document.getElementById("edit-program-resources").value.trim();
      const parsedResources = ProgramSettingsTools.parseResourceLinks(resourceLinksText);
      if (!allowedClassifications.includes(classification) || teamLevel.length > 80 ||
          practiceLocations.length > 2000 || tryoutDetails.length > 4000 ||
          resourceLinksText.length > 4000 || !parsedResources.valid) {
        showToast(parsedResources.error || "Check the program details and keep within the field limits.", "error");
        return;
      }

      const settings = {
        classification,
        team_level: teamLevel,
        practice_locations: practiceLocations,
        tryout_details: tryoutDetails,
        resource_links: parsedResources.links.map(link => `${link.label} | ${link.url}`).join("\n"),
        updated_at: new Date().toISOString()
      };
      const { error } = await supabaseClient
        .from("csw_team_program_settings")
        .upsert({ team_id: teamId, ...settings }, { onConflict: "team_id" });
      if (error) {
        console.error("Could not save public program settings:", error.message);
        showToast("Could not save public program details: " + error.message, "error");
        return;
      }

      teamProgramSettings.set(teamId, {
        classification,
        teamLevel,
        practiceLocations,
        tryoutDetails,
        resourceLinks: settings.resource_links
      });
      renderPublicPortal();
      if (activeSportPageId === teamId) renderSportPageContent(team);
      showToast("Public program details saved.", "success");
    }

    function sportPageTeams() {
      return (state.teams || []).filter(team =>
        currentSession?.role === "AD" ||
        (currentSession?.role === "COACH" && canStaffManageTeam(currentSession, team.id))
      );
    }

    function sportPageEditorElement(id) {
      return document.getElementById("admin-panel-sportpages")?.querySelector(`#${id}`) || null;
    }

    function selectSportPageTeam(teamId) {
      const select = sportPageEditorElement("sport-page-team-selector");
      if (select && teamId) select.value = teamId;
      loadSportPageEditor();
    }

    function loadSportPageEditor() {
      const select = sportPageEditorElement("sport-page-team-selector");
      if (!select) return;
      const teams = sportPageTeams().slice().sort((left, right) => left.name.localeCompare(right.name));
      const previous = select.value;
      select.innerHTML = teams.length
        ? teams.map(team => `<option value="${escapeHtml(team.id)}">${escapeHtml(team.name)}</option>`).join("")
        : `<option value="">No programs available</option>`;
      if (previous && teams.some(team => team.id === previous)) select.value = previous;
      const team = teams.find(item => item.id === select.value) || teams[0];
      if (!team) return;

      const settings = getTeamProgramSettings(team.id);
      const setValue = (id, value) => {
        const element = sportPageEditorElement(id);
        if (element) element.value = value ?? "";
      };
      setValue("sport-page-record", team.record);
      setValue("sport-page-email", team.email);
      setValue("sport-page-bio", team.bio || "");
      setValue("sport-page-classification", settings.classification || "");
      setValue("sport-page-level", settings.teamLevel || "");
      setValue("sport-page-practice-locations", settings.practiceLocations || "");
      setValue("sport-page-tryout-details", settings.tryoutDetails || "");
      setValue("sport-page-resources", settings.resourceLinks || "");

      const coachSelect = sportPageEditorElement("sport-page-coach");
      if (coachSelect) {
        const registered = findRegisteredCoachForTeam(team);
        populateRegisteredCoachSelect(coachSelect, {
          selectedId: registered?.id || "",
          legacyName: !registered && team.coach ? team.coach : "",
          blankLabel: "No coach assigned yet"
        });
      }

      const preview = sportPageEditorElement("sport-page-preview");
      if (preview) preview.dataset.teamId = team.id;
      const publicLink = sportPageEditorElement("sport-page-public-link");
      if (publicLink) publicLink.dataset.teamId = team.id;
      window.LiveEditPreview?.refresh?.();
    }

    async function saveSportPageBasics(event) {
      event.preventDefault();
      const teamId = document.getElementById("sport-page-team-selector")?.value || "";
      const team = state.teams.find(item => item.id === teamId);
      if (!team || !(currentSession?.role === "AD" || canStaffManageTeam(currentSession, teamId))) {
        showToast("You are not authorized to update this sports page.", "error");
        return;
      }

      const coachValue = sportPageEditorElement("sport-page-coach")?.value || "";
      const selectedCoach = findRegisteredCoachById(coachValue);
      team.coach = selectedCoach?.name || (coachValue === "__legacy__" ? team.coach : "");
      team.record = sportPageEditorElement("sport-page-record").value.trim();
      team.email = sportPageEditorElement("sport-page-email").value.trim();
      team.bio = sportPageEditorElement("sport-page-bio").value.trim();
      if (selectedCoach) {
        syncStaffCoachToTeam(team.id, selectedCoach.name, selectedCoach.email, "Head Coach", true);
        await assignRegisteredCoachToTeam(selectedCoach, team.id);
      }

      persistState();
      loadSportPageEditor();
      renderStaffDirectory();
      renderPublicPortal();
      if (activeSportPageId === team.id) renderSportPageContent(team);
      showToast("Sports page saved!", "success");
    }

    async function saveSportPagePublic(event) {
      event.preventDefault();
      const teamId = document.getElementById("sport-page-team-selector")?.value || "";
      const team = state.teams.find(item => item.id === teamId);
      if (!team || !(currentSession?.role === "AD" || canStaffManageTeam(currentSession, teamId))) {
        showToast("You are not authorized to update this sports page.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Cloud connection is unavailable; public sports page details were not saved.", "error");
        return;
      }

      const classification = sportPageEditorElement("sport-page-classification").value;
      const allowedClassifications = ["", "Boys", "Girls", "Co-ed", "Unified", "Open", "Other"];
      const teamLevel = sportPageEditorElement("sport-page-level").value.trim();
      const practiceLocations = sportPageEditorElement("sport-page-practice-locations").value.trim();
      const tryoutDetails = sportPageEditorElement("sport-page-tryout-details").value.trim();
      const resourceLinksText = sportPageEditorElement("sport-page-resources").value.trim();
      const parsedResources = ProgramSettingsTools.parseResourceLinks(resourceLinksText);
      if (!allowedClassifications.includes(classification) || teamLevel.length > 80 ||
          practiceLocations.length > 2000 || tryoutDetails.length > 4000 ||
          resourceLinksText.length > 4000 || !parsedResources.valid) {
        showToast(parsedResources.error || "Check the page details and keep within the field limits.", "error");
        return;
      }

      const settings = {
        classification,
        team_level: teamLevel,
        practice_locations: practiceLocations,
        tryout_details: tryoutDetails,
        resource_links: parsedResources.links.map(link => `${link.label} | ${link.url}`).join("\n"),
        updated_at: new Date().toISOString()
      };
      const { error } = await supabaseClient
        .from("csw_team_program_settings")
        .upsert({ team_id: teamId, ...settings }, { onConflict: "team_id" });
      if (error) {
        showToast("Could not save public sports page details: " + error.message, "error");
        return;
      }

      teamProgramSettings.set(teamId, {
        classification,
        teamLevel,
        practiceLocations,
        tryoutDetails,
        resourceLinks: settings.resource_links
      });
      renderPublicPortal();
      if (activeSportPageId === teamId) renderSportPageContent(team);
      showToast("Public sports page details saved.", "success");
    }

    function renderAdminSeasons() {
      const card = document.getElementById("admin-seasons-card");
      if (!card) return;
      const isAd = currentSession?.role === "AD";
      card.classList.toggle("hidden", !isAd);
      if (!isAd) return;
      if (typeof normalizeSeasonState === "function" && (!Array.isArray(state.seasons) || !state.seasons.length)) {
        normalizeSeasonState();
      }

      const seasons = getSeasonList();
      const list = document.getElementById("admin-season-list");
      if (list) {
        list.innerHTML = seasons.length ? seasons.map(season => {
          const count = state.teams.filter(team => resolveTeamSeason(team)?.id === season.id).length;
          const blocked = count > 0 || seasons.length === 1;
          const guidance = count > 0
            ? `Move the ${count === 1 ? "sport" : `${count} sports`} in this season to another season before deleting it.`
            : seasons.length === 1
              ? "Keep at least one season in the portal."
              : "";
          return `<div class="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <input id="admin-season-name-${escapeHtml(season.id)}" value="${escapeHtml(season.name)}" maxlength="80" class="flex-1 min-w-[180px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold" />
            <span class="text-[11px] font-bold uppercase text-slate-500">${count} sport${count === 1 ? "" : "s"}</span>
            <button type="button" onclick="saveSeasonName('${escapeHtml(season.id)}')" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-xs font-bold">Save Name</button>
            <button type="button" onclick="deleteSeason('${escapeHtml(season.id)}')" class="px-3 py-2 rounded-lg bg-white border ${blocked ? "border-slate-300 text-slate-500" : "border-rose-200 text-rose-600"} text-xs font-bold" title="${escapeHtml(guidance)}">Delete</button>
            ${guidance ? `<p class="w-full text-[11px] font-semibold text-amber-700">${escapeHtml(guidance)}</p>` : ""}
          </div>`;
        }).join("") : `<p class="text-sm text-slate-500">No seasons yet. Create one above.</p>`;
      }

      const assignments = document.getElementById("admin-season-assignments");
      if (assignments) {
        const teams = state.teams.slice().sort((a, b) => a.name.localeCompare(b.name));
        assignments.innerHTML = teams.length ? teams.map(team => {
          const selected = resolveTeamSeason(team);
          return `<div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
            <div>
              <div class="text-sm font-bold text-slate-900">${escapeHtml(team.name)}</div>
              <div class="text-[11px] text-slate-500">Currently ${escapeHtml(selected ? selected.name : "unassigned")}</div>
            </div>
            <select onchange="moveSportToSeason('${escapeHtml(team.id)}', this.value)" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold">
              ${seasons.map(season => `<option value="${escapeHtml(season.id)}" ${selected?.id === season.id ? "selected" : ""}>${escapeHtml(season.name)}</option>`).join("")}
            </select>
          </div>`;
        }).join("") : `<p class="text-sm text-slate-500">No sports yet.</p>`;
      }

      const newSportSeason = document.getElementById("new-sport-season");
      if (newSportSeason) {
        const previous = newSportSeason.value;
        newSportSeason.innerHTML = seasons.map(season => `<option value="${escapeHtml(season.id)}">${escapeHtml(season.name)}</option>`).join("");
        if (seasons.some(season => season.id === previous)) newSportSeason.value = previous;
      }

      const archiveSeason = document.getElementById("archive-season-select");
      if (archiveSeason) {
        const previous = archiveSeason.value;
        archiveSeason.innerHTML = seasons.map(season => `<option value="${escapeHtml(season.name)}">${escapeHtml(season.name)}</option>`).join("");
        if (seasons.some(season => season.name === previous)) archiveSeason.value = previous;
      }
    }

    function createSeason(event) {
      event.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can create seasons.", "error");
        return;
      }
      const input = document.getElementById("new-season-name");
      const name = String(input?.value || "").trim().replace(/\s+/g, " ");
      if (!name) {
        showToast("Enter a season name.", "error");
        return;
      }
      if (name.length > 80) {
        showToast("Season names must be 80 characters or fewer.", "error");
        return;
      }
      if (getSeasonList().some(season => season.name.toLowerCase() === name.toLowerCase())) {
        showToast(`A season named "${name}" already exists.`, "error");
        return;
      }
      const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "custom";
      let id = `season-${base}`;
      let suffix = 2;
      while ((state.seasons || []).some(season => season.id === id)) id = `season-${base}-${suffix++}`;
      state.seasons = [...getSeasonList(), { id, name, order: getSeasonList().length }];
      persistState();
      renderAdminSeasons();
      renderPublicPortal();
      if (input) input.value = "";
      showToast(`Season "${name}" created.`, "success");
    }

    function saveSeasonName(seasonId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can rename seasons.", "error");
        return;
      }
      const season = findSeasonById(seasonId);
      const input = document.getElementById(`admin-season-name-${seasonId}`);
      const name = String(input?.value || "").trim().replace(/\s+/g, " ");
      if (!season || !name) {
        showToast("Enter a season name.", "error");
        return;
      }
      if (name.length > 80) {
        showToast("Season names must be 80 characters or fewer.", "error");
        return;
      }
      if (getSeasonList().some(item => item.id !== seasonId && item.name.toLowerCase() === name.toLowerCase())) {
        showToast(`A season named "${name}" already exists.`, "error");
        return;
      }
      const oldName = season.name;
      season.name = name;
      state.teams.forEach(team => {
        if (team.seasonId === seasonId || String(team.season || "").toLowerCase() === oldName.toLowerCase()) {
          team.seasonId = seasonId;
          team.season = name;
        }
      });
      persistState();
      renderAdminSeasons();
      populateAdminTeamDropdowns();
      renderAdminGamesTable();
      renderAdminPractices();
      renderAdminMediaManager();
      renderPublicPortal();
      showToast(`Season renamed to "${name}".`, "success");
    }

    async function deleteSeason(seasonId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can delete seasons.", "error");
        return;
      }
      const season = findSeasonById(seasonId);
      if (!season) return;
      if (getSeasonList().length <= 1) {
        showToast("Keep at least one season.", "error");
        return;
      }
      const count = state.teams.filter(team => resolveTeamSeason(team)?.id === seasonId).length;
      if (count) {
        showToast("Move the sports out of this season before deleting it.", "error");
        return;
      }
      const confirmed = await appConfirm({
        title: `Delete ${season.name}?`,
        message: "This removes the season from the portal. Sports are not affected.",
        confirmLabel: "Delete Season",
        tone: "warning"
      });
      if (!confirmed) return;
      state.seasons = getSeasonList()
        .filter(item => item.id !== seasonId)
        .map((item, index) => ({ ...item, order: index }));
      persistState();
      renderAdminSeasons();
      renderPublicPortal();
      showToast("Season deleted.", "success");
    }

    function moveSportToSeason(teamId, seasonId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can move sports between seasons.", "error");
        return;
      }
      const team = state.teams.find(item => item.id === teamId);
      const season = findSeasonById(seasonId);
      if (!team || !season) return;
      if (team.seasonId === season.id && team.season === season.name) return;
      team.seasonId = season.id;
      team.season = season.name;
      persistState();
      renderAdminSeasons();
      populateAdminTeamDropdowns();
      renderAdminGamesTable();
      renderAdminPractices();
      renderAdminMediaManager();
      renderPublicPortal();
      showToast(`${team.name} moved to ${season.name}.`, "success");
    }

    async function addNewSport(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can add sports.", "error");
        return;
      }
      const name = document.getElementById("new-sport-name").value.trim();
      const seasonId = document.getElementById("new-sport-season").value;
      const season = findSeasonById(seasonId);
      const selectedCoach = findRegisteredCoachById(document.getElementById("new-sport-coach").value);
      const coach = selectedCoach?.name || "";
      const email = document.getElementById("new-sport-email").value.trim().toLowerCase();
      if (!name || !season || !email) {
        showToast("Enter a sport name, valid season, and contact email.", "error");
        return;
      }
      if (state.teams.some(team => team.name.toLowerCase() === name.toLowerCase() && resolveTeamSeason(team)?.id === season.id)) {
        showToast(`A ${season.name.toLowerCase()} program named "${name}" already exists.`, "error");
        return;
      }
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const team = {
        id: `custom-${slug || "sport"}-${Date.now()}`,
        name,
        season: season.name,
        seasonId: season.id,
        coach,
        record: "0-0",
        email,
        roster: []
      };
      state.teams.push(team);
      if (selectedCoach) {
        syncStaffCoachToTeam(team.id, selectedCoach.name, selectedCoach.email, "Head Coach", true);
        await assignRegisteredCoachToTeam(selectedCoach, team.id);
      }
      persistState();
      populateAdminTeamDropdowns();
      document.getElementById("admin-team-selector").value = team.id;
      document.getElementById("admin-roster-team-selector").value = team.id;
      document.getElementById("admin-media-team-select").value = team.id;
      document.getElementById("new-game-team").value = team.id;
      document.getElementById("prac-team-select").value = team.id;
      document.getElementById("attendance-summary-team").value = team.id;
      document.getElementById("excusal-team-select").value = team.id;
      loadAdminTeamEditor();
      loadAdminRosterEditor();
      currentTeamSeasonTab = season.name;
      setTeamSeasonTab(season.name);
      renderAdminMediaManager();
      renderStaffDirectory();
      renderAdminSeasons();
      renderPublicPortal();
      e.target.reset();
      document.getElementById("new-sport-email").value = "askus@christwood.edu.in";
      refreshCoachAssignmentControls();
      showToast(`${name} added to ${season.name}.`, "success");
    }

    function addStudentFromDirectoryToRoster(e) {
      e.preventDefault();
      const teamId = document.getElementById("admin-roster-team-selector").value;
      const team = state.teams.find(t => t.id === teamId);
      const stuId = document.getElementById("roster-directory-select").value;
      const stu = state.studentDirectory.find(s => s.id === stuId);
      if (!team || !stu) {
        showToast("Please register students in the Student Directory first.", "error");
        return;
      }

      if ((team.roster || []).some(r => (r.email || "").toLowerCase() === stu.email.toLowerCase())) {
        showToast("Student is already on this roster.", "error");
        return;
      }

      const number = document.getElementById("roster-player-num").value.trim();
      const position = document.getElementById("roster-player-pos").value.trim();
      const title = document.getElementById("roster-player-title").value.trim().slice(0, 80);

      const groupId = document.getElementById("roster-player-group").value;
      const group = TeamOperationsTools.getRosterGroups(team).find(item => item.id === groupId);

      team.roster.push({
        name: stu.name,
        email: stu.email,
        grade: stu.grade,
        number,
        position,
        ...(title ? { title } : {}),
        ...(group ? { groupId: group.id } : {})
      });

      persistRosterChange(team);
      loadAdminRosterEditor();
      renderPublicPortal();
      e.target.reset();
      showToast(`${stu.name} added to ${team.name}${group ? ` (${group.name})` : ""}!`, "success");
    }

    function removeRosterPlayer(teamId, idx) {
      const team = state.teams.find(t => t.id === teamId);
      if (!team) return;
      team.roster.splice(idx, 1);
      persistRosterChange(team);
      loadAdminRosterEditor();
      renderPublicPortal();
    }

    function setRosterPlayerTitle(teamId, idx, value) {
      const team = state.teams.find(t => t.id === teamId);
      const player = team?.roster?.[idx];
      if (!player) return;
      const title = String(value || "").trim().slice(0, 80);
      if (title) player.title = title;
      else delete player.title;
      refreshRosterViews(team);
    }

    function setRosterPlayerField(teamId, idx, field, value) {
      const team = getRosterTeamForEdit(teamId);
      const player = team?.roster?.[idx];
      if (!player) return;
      if (field === "grade") {
        showToast("Grade is managed in the Student Directory and cannot be edited from the roster.", "error");
        renderAdminRoster(team);
        return;
      }
      const limits = { name: 120, number: 20, position: 80 };
      if (!Object.prototype.hasOwnProperty.call(limits, field)) return;
      const next = String(value || "").trim().slice(0, limits[field]);
      if (field === "name" && !next) {
        showToast("Athlete name cannot be empty.", "error");
        renderAdminRoster(team);
        return;
      }
      player[field] = next;
      refreshRosterViews(team);
    }

    function openRosterEmailBlastModal() {
      const teamId = document.getElementById("admin-roster-team-selector").value;
      const team = state.teams.find(t => t.id === teamId);
      if (!team) return;
      const count = (team.roster || []).length;
      if (count === 0) {
        showToast("Add athletes to the roster before sending an email blast.", "error");
        return;
      }
      document.getElementById("roster-blast-subtitle").textContent = `Recipient Team: ${team.name} (${count} rostered student-athletes)`;
      document.getElementById("roster-blast-modal").classList.remove("hidden");
    }

    async function sendRosterEmailBlast(e) {
      e.preventDefault();
      const teamId = document.getElementById("admin-roster-team-selector").value;
      const team = state.teams.find(t => t.id === teamId);
      if (!team) return;
      const recipients = (team.roster || []).map(r => safeEmailAddress(r.email)).filter(Boolean);
      const subject = document.getElementById("roster-blast-subject").value.trim();
      const message = document.getElementById("roster-blast-body").value.trim();

      showToast(`Sending email to ${recipients.length} athletes...`, "info");

      const result = await callAppsScriptBridge("roster_blast", {
        recipients,
        teamName: team.name,
        senderName: currentSession.name,
        subject: `[${team.name}] ${subject}`,
        message
      });
      if (!result.ok) return;

      closeModal("roster-blast-modal");
      e.target.reset();
      showToast(`Roster email request accepted by the messaging service for ${team.name}; verify inbox delivery in its logs.`, "info");
    }

    function populateExcusalRosterCheckboxes() {
      const sel = document.getElementById("excusal-team-select");
      if (!sel || !sel.value) return;
      const team = state.teams.find(t => t.id === sel.value);
      const container = document.getElementById("excusal-student-checkboxes");
      const roster = team?.roster || [];

      if (roster.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-500 col-span-3">No athletes rostered on this team yet.</p>`;
        return;
      }
      container.innerHTML = roster.map(r => `
        <label class="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 text-xs font-medium cursor-pointer">
          <input type="checkbox" name="excusal-stu" value="${escapeHtml(r.name)} (Gr ${escapeHtml(r.grade)})" checked class="w-4 h-4 rounded text-christwood-blue" />
          <span>${escapeHtml(r.name)} (Gr ${escapeHtml(r.grade)})</span>
        </label>
      `).join("");
    }

    function toggleAllExcusalStudents() {
      const boxes = document.querySelectorAll('input[name="excusal-stu"]');
      const anyUnchecked = [...boxes].some(b => !b.checked);
      boxes.forEach(b => { b.checked = anyUnchecked; });
    }

    async function createClassExcusal(e) {
      e.preventDefault();
      const teamId = document.getElementById("excusal-team-select").value;
      const team = state.teams.find(t => t.id === teamId);
      const date = document.getElementById("excusal-date").value;
      const time = document.getElementById("excusal-time").value.trim();
      const reason = document.getElementById("excusal-reason").value.trim();
      const students = [...document.querySelectorAll('input[name="excusal-stu"]:checked')].map(b => b.value);

      if (students.length === 0) {
        showToast("Please select at least one student-athlete.", "error");
        return;
      }

      const { data: row, error } = await supabaseClient.from("csw_excusals").insert({
        id: crypto.randomUUID(),
        team_id: teamId,
        team_name: team?.name || "Christwood Athletics",
        date,
        time,
        reason,
        students,
        issued_by: currentSession.name
      }).select("*").single();
      if (error) {
        showToast("Could not save class excusal: " + error.message, "error");
        return;
      }

      const excusal = mapExcusalRow(row);
      state.excusals.unshift(excusal);
      renderAdminExcusals();
      e.target.reset();
      populateExcusalRosterCheckboxes();
      showToast("Class excusal released.", "success");

      if (state.teacherMailingList.length > 0) {
        await callAppsScriptBridge("class_excusal", {
          recipients: state.teacherMailingList,
          teamName: excusal.teamName,
          date,
          time,
          reason,
          students,
          issuedBy: currentSession.name
        });
      }
    }

    function renderAdminExcusals() {
      const allowed = currentSession.role === "AD"
        ? state.excusals
        : state.excusals.filter(ex => canStaffManageTeam(currentSession, ex.teamId));

      const container = document.getElementById("admin-excusals-list");
      if (allowed.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-500">No class excusals issued yet.</p>`;
        return;
      }

      container.innerHTML = allowed.map(ex => `
        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-sky-100 text-christwood-blue text-xs font-bold">${escapeHtml(ex.teamName)}</span>
              <span class="font-bold text-sm text-slate-900">${escapeHtml(ex.date)} • Dismiss at ${escapeHtml(ex.time)}</span>
            </div>
            <div class="text-xs text-slate-600 mt-1">${escapeHtml(ex.reason)} • ${ex.students.length} Student(s)</div>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" data-ui-action="openPrintableExcusal" data-excusal-id="${escapeHtml(ex.id)}" class="px-3.5 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold hover:bg-christwood-royal">View / Print Pass</button>
            <button type="button" data-ui-action="deleteExcusal" data-excusal-id="${escapeHtml(ex.id)}" class="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100">Delete</button>
          </div>
        </div>
      `).join("");
    }

    function openPrintableExcusal(id) {
      const ex = state.excusals.find(x => x.id === id);
      if (!ex) return;
      document.getElementById("printable-excusal-sheet").innerHTML = `
        <div class="border-b-2 border-christwood-blue pb-3">
          <div class="text-xs font-bold uppercase tracking-widest text-christwood-royal">Christwood School • Athletics Department</div>
          <h2 class="font-display text-2xl font-bold text-christwood-blue uppercase mt-1">Official Early Dismissal Pass</h2>
        </div>
        <div class="grid grid-cols-2 gap-3 text-sm pt-2">
          <div><span class="font-bold">Program:</span> ${escapeHtml(ex.teamName)}</div>
          <div><span class="font-bold">Date:</span> ${escapeHtml(ex.date)}</div>
          <div><span class="font-bold">Dismissal Time:</span> ${escapeHtml(ex.time)}</div>
          <div><span class="font-bold">Authorized By:</span> ${escapeHtml(ex.issuedBy)}</div>
          <div class="col-span-2"><span class="font-bold">Event / Reason:</span> ${escapeHtml(ex.reason)}</div>
        </div>
        <div class="pt-3">
          <div class="text-xs font-bold uppercase text-slate-600 mb-2">Excused Student-Athletes (${ex.students.length})</div>
          <div class="grid sm:grid-cols-2 gap-1.5 text-sm">
            ${ex.students.map(s => `<div class="p-2 rounded bg-slate-50 border border-slate-200 font-medium">• ${escapeHtml(s)}</div>`).join("")}
          </div>
        </div>
      `;
      document.getElementById("excusal-print-modal").classList.remove("hidden");
    }

    async function deleteExcusal(id) {
      const { error } = await supabaseClient.from("csw_excusals").delete().eq("id", id);
      if (error) {
        showToast("Could not delete class excusal: " + error.message, "error");
        return;
      }
      state.excusals = state.excusals.filter(x => x.id !== id);
      renderAdminExcusals();
      showToast("Class excusal deleted.", "success");
    }

    function renderOperationsTab() {
      document.getElementById("weather-banner-input").value = state.urgentAlert?.message || "";
      const awayGames = state.games.filter(g => g.homeAway === "Away");
      const tbody = document.getElementById("bus-transportation-tbody");
      tbody.innerHTML = awayGames.length === 0
        ? `<tr><td colspan="6" class="py-4 px-4 text-xs text-slate-500 text-center">No away games scheduled yet.</td></tr>`
        : awayGames.map(g => {
            const team = state.teams.find(t => t.id === g.teamId);
            return `
              <tr>
                <td class="py-3 px-4 font-bold">${escapeHtml(g.date)}</td>
                <td class="py-3 px-4 font-semibold text-christwood-blue">${escapeHtml(team?.name || "")}</td>
                <td class="py-3 px-4">@ ${escapeHtml(g.opponent)} (${escapeHtml(g.location)})</td>
                <td class="py-3 px-4">${escapeHtml(g.time)}</td>
                <td class="py-3 px-4 font-bold text-amber-700">${escapeHtml(g.busTime || "Not Set")}</td>
                <td class="py-3 px-4">${escapeHtml(g.busNum || "TBD")}</td>
              </tr>
            `;
          }).join("");
    }

    function publishWeatherBanner(e) {
      e.preventDefault();
      const msg = document.getElementById("weather-banner-input").value.trim();
      if (!msg) return;
      state.urgentAlert = {
        active: true,
        message: msg,
        updatedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      };
      persistState();
      renderPublicPortal();
      showToast("Urgent weather/field alert banner published!", "success");
    }

    function clearWeatherBanner() {
      state.urgentAlert = { active: false, message: "", updatedAt: "" };
      document.getElementById("weather-banner-input").value = "";
      persistState();
      renderPublicPortal();
      showToast("Urgent alert banner cleared.", "info");
    }

    function createIsolatedAuthClient() {
      const cfg = state.supabaseConfig || SUPABASE_DEFAULT;
      return window.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false
        }
      });
    }

    function readNewStudentContacts() {
      const value = id => (document.getElementById(id)?.value || "").trim();
      const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      const contacts = [{
        priority: 1,
        fullName: value("new-stu-parent-name"),
        email: value("new-stu-parent-email").toLowerCase(),
        phone: value("new-stu-parent-phone"),
        relationship: value("new-stu-parent-relationship") || "Parent/Guardian",
        canPickup: true
      }, {
        priority: 2,
        fullName: value("new-stu-contact2-name"),
        email: value("new-stu-contact2-email").toLowerCase(),
        phone: value("new-stu-contact2-phone"),
        relationship: value("new-stu-contact2-relationship") || "Emergency contact",
        canPickup: true
      }];
      const third = {
        priority: 3,
        fullName: value("new-stu-contact3-name"),
        email: value("new-stu-contact3-email").toLowerCase(),
        phone: value("new-stu-contact3-phone"),
        relationship: value("new-stu-contact3-relationship") || "Emergency contact",
        canPickup: true
      };
      if (third.fullName || third.email || third.phone) contacts.push(third);

      if (!contacts[0].fullName || !contacts[0].email || !contacts[0].phone) {
        return { error: "Enter the parent/guardian name, email, and phone. This contact receives the parent login." };
      }
      if (!validEmail(contacts[0].email)) return { error: "Enter a valid parent email address." };
      if (!contacts[1].fullName || !contacts[1].phone) {
        return { error: "Emergency contact 2 needs a name and phone number." };
      }
      if (contacts[2] && (!contacts[2].fullName || !contacts[2].phone)) {
        return { error: "Emergency contact 3 needs a name and phone number, or leave it empty." };
      }
      for (const contact of contacts) {
        if (contact.email && !validEmail(contact.email)) {
          return { error: `Enter a valid email for ${contact.fullName}, or leave it empty.` };
        }
      }
      const emails = contacts.map(contact => contact.email).filter(Boolean);
      if (new Set(emails).size !== emails.length) {
        return { error: "Each contact must use a different email address." };
      }
      return { contacts };
    }

    async function addStudentToDirectory(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can add student accounts.", "error");
        return;
      }
      if (!navigator.onLine) {
        showToast("You are offline. Reconnect to register students.", "error");
        return;
      }
      const name = document.getElementById("new-stu-name").value.trim();
      const email = document.getElementById("new-stu-email").value.trim().toLowerCase();
      const grade = document.getElementById("new-stu-grade").value;
      const contactResult = readNewStudentContacts();
      if (contactResult.error) {
        showToast(contactResult.error, "error");
        return;
      }

      if (state.studentDirectory.some(s => s.email.toLowerCase() === email)) {
        showToast("A student with this email is already in the directory.", "error");
        return;
      }
      if (state.staffUsers.some(user => (user.email || "").toLowerCase() === email)) {
        showToast("This email belongs to a staff account. Student accounts must use a different email.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the student account was not created.", "error");
        return;
      }

      const restoreButton = setButtonLoading(
        e.submitter || e.target.querySelector('button[type="submit"]'),
        "Creating student account..."
      );
      try {
        const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
          body: { role: "STUDENT", email, fullName: name, grade, contacts: contactResult.contacts }
        });
        if (error) {
          showToast("Could not create the student account: " +
            await getSupabaseFunctionErrorMessage(error, "Account provisioning failed."), "error");
          return;
        }
        if (!data?.accountId || !data.profileCreated) {
          showToast(data?.error || "The student profile was not confirmed as created.", "error");
          return;
        }

        state.studentDirectory.push({ id: data.accountId, name, email, grade });
        persistState();
        renderStudentDirectoryTable();
        loadAdminRosterEditor();
        e.target.reset();
        const credentials = [];
        if (data.temporaryPassword) {
          credentials.push({ name, email, password: data.temporaryPassword });
        }
        (data.parentAccounts || []).forEach(parent => {
          if (parent.temporaryPassword) {
            credentials.push({
              name: `${parent.fullName} (parent)`,
              email: parent.email,
              password: parent.temporaryPassword
            });
          }
        });
        if (credentials.length) {
          showStudentCredentialsModal({
            title: "Student and parent accounts created",
            credentials,
            note: data.passwordSetupRequested
              ? "A password setup email was also requested for the student. Give each temporary password privately; everyone must change it at first sign-in."
              : "Email setup is not available right now. Give each temporary password privately; everyone must change it at first sign-in."
          });
        } else {
          showToast("Student created. Existing parent accounts were linked; use Set Temp Password if a parent needs a new password.", "info");
        }
        if (data.contactError) {
          showToast("Student created, but some contacts could not be saved: " + data.contactError, "error");
        } else if (data.parentErrors?.length) {
          showToast("Student created. Parent account issues: " + data.parentErrors.join("; "), "error");
        }
        refreshAccountHealth();
        window.AdvancedFeatures?.renderParentsPanel?.();
      } catch (error) {
        console.error("Student account provisioning failed:", error);
        showToast("Could not create the student account: " + (error?.message || "Request failed."), "error");
      } finally {
        restoreButton();
      }
    }

    function credentialsToCsv(credentials) {
      const escapeCsv = value => `"${String(value ?? "").replace(/"/g, '""')}"`;
      return ["Name,Email,Temporary password", ...credentials.map(item =>
        [item.name, item.email, item.password].map(escapeCsv).join(",")
      )].join("\n");
    }

    async function copyTextToClipboard(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (error) {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand("copy");
        area.remove();
        return copied;
      }
    }

    function showStudentCredentialsModal({ title, credentials, note }) {
      document.getElementById("student-credentials-modal")?.remove();
      const rows = credentials.map(item => `
        <tr class="border-t border-slate-200">
          <td class="py-2 pr-3 font-semibold text-slate-900">${escapeHtml(item.name)}</td>
          <td class="py-2 pr-3 text-slate-600">${escapeHtml(item.email)}</td>
          <td class="py-2 font-mono font-bold text-slate-900 select-all">${escapeHtml(item.password)}</td>
        </tr>`).join("");
      const overlay = document.createElement("div");
      overlay.id = "student-credentials-modal";
      overlay.className = "fixed inset-0 z-[115] bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4";
      overlay.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="student-credentials-title" class="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div class="border-b border-slate-200 bg-slate-50 px-6 py-5">
            <div class="flex items-start gap-3">
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-christwood-blue text-lg text-white">🔑</div>
              <div>
                <h3 id="student-credentials-title" class="font-display text-lg font-bold uppercase text-christwood-blue">${escapeHtml(title)}</h3>
                <p class="mt-1 whitespace-pre-line text-xs leading-5 text-slate-600">${escapeHtml(note)}</p>
              </div>
            </div>
          </div>
          <div class="max-h-[50vh] overflow-auto px-6 py-4">
            <table class="w-full text-left text-xs">
              <thead class="text-[11px] uppercase text-slate-500">
                <tr><th class="pb-2 pr-3">Account</th><th class="pb-2 pr-3">Email</th><th class="pb-2">Temporary password</th></tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
          <div class="flex flex-col-reverse gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="space-y-2">
              <p class="text-[11px] font-semibold text-rose-700">These passwords are shown once. Copy them now and share each one privately.</p>
              <label class="flex items-start gap-2 text-[11px] font-semibold text-slate-700">
                <input type="checkbox" data-credentials-ack class="mt-0.5 rounded border-slate-300" />
                <span>I have copied the temporary password(s)</span>
              </label>
            </div>
            <div class="flex gap-2">
              <button type="button" data-credentials-close disabled class="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50">Close</button>
              <button type="button" data-credentials-copy class="rounded-xl bg-christwood-blue px-4 py-2.5 text-xs font-bold text-white hover:bg-christwood-royal">Copy All</button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(overlay);

      const acknowledge = overlay.querySelector("[data-credentials-ack]");
      const closeButton = overlay.querySelector("[data-credentials-close]");
      const close = () => {
        if (!acknowledge.checked) return;
        document.removeEventListener("keydown", onKey);
        overlay.remove();
      };
      const onKey = event => { if (event.key === "Escape") close(); };
      acknowledge.addEventListener("change", () => { closeButton.disabled = !acknowledge.checked; });
      document.addEventListener("keydown", onKey);
      overlay.addEventListener("click", event => { if (event.target === overlay) close(); });
      closeButton.addEventListener("click", close);
      overlay.querySelector("[data-credentials-copy]").addEventListener("click", async event => {
        const button = event.currentTarget;
        const original = button.textContent;
        const copied = await copyTextToClipboard(credentialsToCsv(credentials));
        button.textContent = copied ? "Copied" : "Copy failed";
        setTimeout(() => { button.textContent = original; }, 1800);
      });
    }

    function renderStudentContactRows(contacts = []) {
      const byPriority = new Map((contacts || []).map(contact => [Number(contact.priority), contact]));
      return [1, 2, 3].map(priority => {
        const contact = byPriority.get(priority) || {};
        const required = priority <= 2;
        const label = priority === 1 ? "Contact 1 · Parent/Guardian" : `Contact ${priority}${required ? " · Required" : " · Optional"}`;
        return `<div class="rounded-xl border border-slate-200 bg-white p-3 space-y-2" data-contact-priority="${priority}">
          <div class="flex flex-wrap items-center justify-between gap-1">
            <span class="text-[11px] font-bold uppercase text-slate-700">${label}</span>
            ${contact.parent_id ? `<span class="rounded-full bg-sky-100 px-2 py-0.5 text-[9px] font-bold uppercase text-christwood-blue">Parent login linked</span>` : ""}
          </div>
          <div class="grid sm:grid-cols-2 gap-2">
            <input data-contact-field="fullName" maxlength="200" value="${escapeHtml(contact.full_name || "")}" placeholder="Name${required ? " (required)" : ""}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input data-contact-field="phone" type="tel" maxlength="40" value="${escapeHtml(contact.phone || "")}" placeholder="Phone${required ? " (required)" : ""}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input data-contact-field="relationship" maxlength="80" value="${escapeHtml(contact.relationship || (priority === 1 ? "Parent/Guardian" : "Emergency contact"))}" placeholder="Relationship" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input data-contact-field="email" type="email" maxlength="320" value="${escapeHtml(contact.email || "")}" placeholder="Email (parent login if matched)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          </div>
        </div>`;
      }).join("");
    }

    async function openEditStudentModal(studentId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can edit student accounts.", "error");
        return;
      }
      const student = state.studentDirectory.find(item => item.id === studentId);
      if (!student) return;
      document.getElementById("edit-student-id").value = student.id;
      document.getElementById("edit-student-name").value = student.name || "";
      document.getElementById("edit-student-email").value = student.email || "";
      document.getElementById("edit-student-grade").value = String(student.grade || "9");
      const contactsHost = document.getElementById("edit-student-contacts");
      const siblingsHost = document.getElementById("edit-student-siblings");
      if (contactsHost) contactsHost.innerHTML = renderStudentContactRows();
      if (siblingsHost) siblingsHost.innerHTML = `<span class="text-emerald-800">Loading family links...</span>`;
      document.getElementById("edit-student-modal").classList.remove("hidden");
      if (!supabaseClient || !student.email) return;

      const email = String(student.email).toLowerCase();
      let contacts = [];
      const { data, error } = await supabaseClient.from("csw_student_contacts")
        .select("id,student_email,full_name,relationship,phone,email,priority,can_pickup,parent_id")
        .eq("student_email", email)
        .order("priority", { ascending: true });
      if (!error && data) contacts = data;
      if (!contacts.length) {
        const { data: eligibility } = await supabaseClient.from("csw_athlete_eligibility")
          .select("emergency_contact_name, emergency_contact_phone")
          .eq("student_email", email)
          .maybeSingle();
        if (eligibility?.emergency_contact_name || eligibility?.emergency_contact_phone) {
          contacts = [{
            priority: 1,
            full_name: eligibility.emergency_contact_name || "",
            phone: eligibility.emergency_contact_phone || "",
            relationship: "Parent/Guardian",
            email: ""
          }];
        }
      }
      if (contactsHost) contactsHost.innerHTML = renderStudentContactRows(contacts);

      if (!siblingsHost) return;
      const parentIds = [...new Set(contacts.map(contact => contact.parent_id).filter(Boolean))];
      if (!parentIds.length) {
        siblingsHost.innerHTML = `<span class="text-emerald-800">No siblings linked yet. Use the same parent email on another student to link them.</span>`;
        return;
      }
      const { data: siblingContacts, error: siblingError } = await supabaseClient.from("csw_student_contacts")
        .select("student_email,full_name")
        .in("parent_id", parentIds)
        .neq("student_email", email);
      if (siblingError) {
        siblingsHost.innerHTML = `<span class="text-rose-700">Could not load sibling links: ${escapeHtml(siblingError.message)}</span>`;
        return;
      }
      const siblings = new Map();
      (siblingContacts || []).forEach(contact => {
        const siblingEmail = String(contact.student_email || "").toLowerCase();
        if (siblingEmail && !siblings.has(siblingEmail)) siblings.set(siblingEmail, contact.full_name || siblingEmail);
      });
      siblingsHost.innerHTML = siblings.size
        ? `<div class="font-bold uppercase tracking-wide text-emerald-900">Siblings linked through the same parent</div><div class="flex flex-wrap gap-1.5 mt-1">${[...siblings.entries()].map(([siblingEmail, name]) => `<span class="rounded-full bg-emerald-100 border border-emerald-200 px-2 py-0.5 font-bold text-emerald-900">${escapeHtml(name)} · ${escapeHtml(siblingEmail)}</span>`).join("")}</div>`
        : `<span class="text-emerald-800">No siblings linked yet. Use the same parent email on another student to link them.</span>`;
    }

    async function saveEditedStudent(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can edit student accounts.", "error");
        return;
      }
      const silent = e.target.dataset.autosaveSilent === "1";
      const id = document.getElementById("edit-student-id").value;
      const student = state.studentDirectory.find(item => item.id === id);
      if (!student) return;
      const name = document.getElementById("edit-student-name").value.trim();
      const email = document.getElementById("edit-student-email").value.trim().toLowerCase();
      const grade = document.getElementById("edit-student-grade").value;
      if (!name || name.length > 200) {
        showToast("Enter a student name of 200 characters or fewer.", "error");
        return;
      }
      if (!email) {
        showToast("Enter a valid student email address.", "error");
        return;
      }
      if (!["9", "10", "11", "12", "Graduated", "Archived"].includes(grade)) {
        showToast("Choose a valid grade.", "error");
        return;
      }

      const contacts = [...document.querySelectorAll("#edit-student-contacts [data-contact-priority]")]
        .map(row => {
          const field = name => row.querySelector(`[data-contact-field="${name}"]`)?.value.trim() || "";
          return {
            priority: Number(row.dataset.contactPriority),
            fullName: field("fullName"),
            phone: field("phone"),
            relationship: field("relationship") || (Number(row.dataset.contactPriority) === 1 ? "Parent/Guardian" : "Emergency contact"),
            email: field("email").toLowerCase(),
            canPickup: true
          };
        })
        .filter(contact => contact.priority <= 2 || contact.fullName || contact.phone || contact.email);
      const first = contacts.find(contact => contact.priority === 1);
      const second = contacts.find(contact => contact.priority === 2);
      if (!first?.fullName || !first?.phone || !second?.fullName || !second?.phone) {
        showToast("Contacts 1 and 2 need a name and phone number.", "error");
        return;
      }
      const invalidEmail = contacts.find(contact => contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email));
      if (invalidEmail) {
        showToast(`Enter a valid email for ${invalidEmail.fullName}, or leave it empty.`, "error");
        return;
      }
      const contactEmails = contacts.map(contact => contact.email).filter(Boolean);
      if (new Set(contactEmails).size !== contactEmails.length) {
        showToast("Each contact must use a different email address.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the student info was not saved.", "error");
        return;
      }
      if (grade !== String(student.grade ?? "")) {
        if (!(await confirmGradeChange(
          `Change ${student.name} from ${formatRosterGrade(student.grade)} to ${formatRosterGrade(grade)}? Enter your AD password to continue.`,
          "Save Grade Change"
        ))) {
          const gradeSelect = document.getElementById("edit-student-grade");
          if (gradeSelect) gradeSelect.value = String(student.grade ?? "");
          return;
        }
      }

      const oldEmail = (student.email || "").toLowerCase();
      const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
        body: { action: "update-account", userId: id, fullName: name, email, grade }
      });
      if (error) {
        showToast("Could not save the student info: " +
          await getSupabaseFunctionErrorMessage(error, "Request failed."), "error");
        return;
      }
      if (data?.error) {
        showToast(data.error, "error");
        return;
      }

      const savedEmail = (data?.email || email).toLowerCase();
      student.name = name;
      student.email = savedEmail;
      student.grade = grade;
      state.teams.forEach(team => {
        (team.roster || []).forEach(rosterStudent => {
          if ((rosterStudent.email || "").toLowerCase() === oldEmail) {
            rosterStudent.name = name;
            rosterStudent.email = savedEmail;
            rosterStudent.grade = grade;
          }
        });
      });
      const { error: contactError } = await supabaseClient.rpc("admin_save_student_contacts", {
        p_student_email: savedEmail,
        p_old_student_email: oldEmail,
        p_contacts: contacts
      });
      persistState();
      clearTimeout(pushSyncTimer);
      const stateSynced = await pushStateToSupabase();
      if (silent) {
        if (contactError) showToast("Student info saved, but contacts could not be saved: " + contactError.message, "error");
        return;
      }
      closeModal("edit-student-modal");
      renderStudentDirectoryTable();
      loadAdminRosterEditor();
      renderPublicPortal();
      window.AdvancedFeatures?.renderParentsPanel?.();
      if (contactError) {
        showToast("Student info updated, but contacts could not be saved: " + contactError.message, "error");
        return;
      }
      showToast(stateSynced
        ? "Student info, emergency contacts, and family links updated."
        : "Student profile updated, but the roster data could not be saved online.", stateSynced ? "success" : "error");
    }

    async function setStudentTemporaryPassword(studentId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can set student passwords.", "error");
        return;
      }
      const student = state.studentDirectory.find(item => item.id === studentId);
      if (!student) return;
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the password was not changed.", "error");
        return;
      }
      if (!(await requireAdPassword({
        title: "Set a temporary password?",
        message: `Generate a new temporary password for ${student.name}? Their current password will stop working immediately. They must change the new password at first sign-in.`,
        confirmLabel: "Generate Password",
        tone: "warning"
      }))) return;

      const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
        body: { action: "set-password", userId: studentId }
      });
      if (error) {
        showToast("Could not set the temporary password: " +
          await getSupabaseFunctionErrorMessage(error, "Request failed."), "error");
        return;
      }
      if (!data?.temporaryPassword) {
        showToast(data?.error || "The temporary password was not returned.", "error");
        return;
      }
      const signInEmail = data.email || student.email;
      showStudentCredentialsModal({
        title: "Temporary password ready",
        credentials: [{ name: student.name, email: signInEmail, password: data.temporaryPassword }],
        note: `Give this password to ${student.name} privately. They sign in with ${signInEmail} and must change the password at first sign-in.`
      });
    }

    async function toggleStaffNurseAccess(staffId) {
      if (currentSession?.role !== "AD" || !supabaseClient) return;
      const user = state.staffUsers.find(item => item.id === staffId);
      if (!user || user.role !== "AD") return;
      const next = !user.nurseAccess;
      if (!(await appConfirm({
        title: next ? "Give Physicals access?" : "Remove Physicals access?",
        message: next
          ? `${user.name} will be able to open the Physicals section and update physical status.`
          : `${user.name} will lose access to the Physicals section. Their AD access will stay the same.`,
        confirmLabel: next ? "Give access" : "Remove access",
        tone: next ? "primary" : "warning"
      }))) return;
      const { error } = await supabaseClient
        .from("csw_profiles")
        .update({ nurse_access: next })
        .eq("id", staffId)
        .eq("role", "AD");
      if (error) {
        showToast("Could not update Physicals access: " + error.message, "error");
        return;
      }
      user.nurseAccess = next;
      renderStaffDirectory();
      showToast(next ? "Physicals access granted." : "Physicals access removed.", "success");
    }

    async function changeStaffRole(staffId, nextRole) {
      if (currentSession?.role !== "AD" || !supabaseClient) {
        renderStaffDirectory();
        return;
      }
      const user = state.staffUsers.find(item => item.id === staffId);
      if (!user || user.id === currentSession.id || user.role === nextRole) {
        renderStaffDirectory();
        return;
      }
      const roleLabel = role => ({ AD: "Athletic Director", COACH: "Coach", NURSE: "Nurse", SUPERVISOR: "Supervisor" })[role] || role;
      if (!(await appConfirm({
        title: "Change staff role?",
        message: `Change ${user.name} from ${roleLabel(user.role)} to ${roleLabel(nextRole)}? Their access changes immediately.`,
        confirmLabel: "Change role",
        tone: "warning"
      }))) {
        renderStaffDirectory();
        return;
      }
      const { error } = await supabaseClient.rpc("set_csw_staff_role", {
        p_user_id: staffId,
        p_role: nextRole
      });
      if (error) {
        showToast("Could not change the staff role: " + error.message, "error");
        renderStaffDirectory();
        return;
      }
      user.role = nextRole;
      if (nextRole !== "AD") user.nurseAccess = false;
      if (nextRole !== "COACH") user.assignedTeamIds = [];
      if (nextRole !== "SUPERVISOR") user.recruiterAccess = false;
      persistState();
      renderStaffDirectory();
      renderPublicPortal();
      showToast(`${user.name} is now ${roleLabel(nextRole)}.`, "success");
    }
    window.changeStaffRole = changeStaffRole;

    async function setStaffTemporaryPassword(staffId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can set staff passwords.", "error");
        return;
      }
      const staff = state.staffUsers.find(item => item.id === staffId);
      if (!staff) return;
      if (staff.id === currentSession.id) {
        showToast("Use Change My Portal Password to update your own password.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the password was not changed.", "error");
        return;
      }
      if (!(await requireAdPassword({
        title: "Set a temporary password?",
        message: `Generate a new temporary password for ${staff.name}? Their current password will stop working immediately. They must change the new password at first sign-in.`,
        confirmLabel: "Generate Password",
        tone: "warning"
      }))) return;

      const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
        body: { action: "set-password", userId: staffId }
      });
      if (error) {
        showToast("Could not set the temporary password: " +
          await getSupabaseFunctionErrorMessage(error, "Request failed."), "error");
        return;
      }
      if (!data?.temporaryPassword) {
        showToast(data?.error || "The temporary password was not returned.", "error");
        return;
      }
      const signInEmail = data.email || staff.email;
      showStudentCredentialsModal({
        title: "Staff temporary password ready",
        credentials: [{ name: staff.name, email: signInEmail, password: data.temporaryPassword }],
        note: `Give this password to ${staff.name} privately. They sign in with ${signInEmail} and must change the password at first sign-in.`
      });
    }

    async function deleteStudentFromDirectory(studentId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can delete student accounts.", "error");
        return;
      }
      const stu = state.studentDirectory.find(s => s.id === studentId);
      if (!stu) return;
      if (!(await requireAdPassword({
        title: "Delete this student account?",
        message: `This permanently deletes ${stu.name}'s account and removes them from all rosters.`,
        confirmLabel: "Delete Student"
      }))) return;
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the student account was not deleted.", "error");
        return;
      }
      const { error } = await supabaseClient.rpc("admin_delete_user", { target_id: studentId });
      if (error) {
        showToast("Could not delete the student account: " + error.message, "error");
        return;
      }
      state.studentDirectory = state.studentDirectory.filter(s => s.id !== studentId);
      state.teams.forEach(t => {
        t.roster = (t.roster || []).filter(r => (r.email || "").toLowerCase() !== stu.email.toLowerCase());
      });
      persistState();
      renderStudentDirectoryTable();
      loadAdminRosterEditor();
      renderPublicPortal();
    }

    function downloadSampleStudentCsv() {
      const sample = [
        "First Name,Last Name,Email,Grade",
        "Aarav,Kumar,aarav.kumar@christwood.edu.in,11",
        "Diya,Sharma,diya.sharma@christwood.edu.in,10"
      ].join("\n");
      const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Christwood_Student_Import_Template.csv";
      a.click();
      URL.revokeObjectURL(url);
    }

    function parseCsvLine(line) {
      const result = [];
      let current = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === "," && !inQuotes) {
          result.push(current.trim());
          current = "";
        } else {
          current += ch;
        }
      }
      result.push(current.trim());
      return result;
    }

    async function handleBulkStudentCsvImport() {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can import student accounts.", "error");
        return;
      }
      if (!navigator.onLine) {
        showToast("You are offline. Reconnect before importing students.", "error");
        return;
      }

      const fileInput = document.getElementById("bulk-stu-csv-input");
      const file = fileInput.files && fileInput.files[0];

      if (!file) {
        showToast("Please choose a spreadsheet file first.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; no students were imported.", "error");
        return;
      }

      const rawText = await file.text();
      const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        showToast("The spreadsheet appears to be empty.", "error");
        return;
      }

      // Auto-detect headers from Infinite Campus or Schoology exports
      const headers = parseCsvLine(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
      const emailIdx = headers.findIndex(h => h.includes("email") || h.includes("mail"));
      const fullNameIdx = headers.findIndex(h => h === "name" || h === "fullname" || h === "studentname");
      const firstIdx = headers.findIndex(h => h.includes("first"));
      const lastIdx = headers.findIndex(h => h.includes("last"));
      const gradeIdx = headers.findIndex(h => h.includes("grade") || h === "gr");

      if (emailIdx === -1 || (fullNameIdx === -1 && (firstIdx === -1 || lastIdx === -1))) {
        showToast("The spreadsheet must include an Email column and Name (or First Name & Last Name) columns.", "error");
        return;
      }

      const candidates = [];
      const existingEmails = new Set(state.studentDirectory.map(s => s.email.toLowerCase()));

      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const email = (cols[emailIdx] || "").trim().toLowerCase();
        if (!email || !email.includes("@") || existingEmails.has(email)) continue;

        let name = "";
        if (fullNameIdx !== -1 && cols[fullNameIdx]) {
          name = cols[fullNameIdx].trim();
        } else {
          const first = (cols[firstIdx] || "").trim();
          const last = (cols[lastIdx] || "").trim();
          name = `${first} ${last}`.trim();
        }
        if (!name) continue;

        const rawGrade = gradeIdx !== -1 ? (cols[gradeIdx] || "").replace(/[^0-9]/g, "") : "9";
        const grade = ["9", "10", "11", "12"].includes(rawGrade) ? rawGrade : "9";

        existingEmails.add(email);
        candidates.push({ name, email, grade });
      }

      if (candidates.length === 0) {
        showToast("No new student records found (all emails may already be registered).", "info");
        return;
      }

      const btn = document.getElementById("btn-run-bulk-csv");
      const progressBox = document.getElementById("bulk-csv-progress-box");
      const progressText = document.getElementById("bulk-csv-progress-text");
      const progressCount = document.getElementById("bulk-csv-progress-count");

      btn.disabled = true;
      btn.classList.add("opacity-60", "cursor-not-allowed");
      progressBox.classList.remove("hidden");

      let importedCount = 0;
      let failedCount = 0;
      let relinkedCount = 0;
      const credentials = [];

      for (let i = 0; i < candidates.length; i++) {
        const stu = candidates[i];
        progressText.textContent = `Provisioning ${stu.name}...`;
        progressCount.textContent = `${i + 1} / ${candidates.length}`;

        try {
          const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
            body: {
              role: "STUDENT",
              email: stu.email,
              fullName: stu.name,
              grade: stu.grade
            }
          });
          if (error) {
            failedCount++;
            console.warn("Could not provision an imported student:", await getSupabaseFunctionErrorMessage(error, "Request failed."));
            continue;
          }
          if (!data?.accountId || !data.profileCreated) {
            failedCount++;
            console.warn("Could not verify an imported student profile was created.");
            continue;
          }

          state.studentDirectory.push({
            id: data.accountId,
            name: stu.name,
            email: stu.email,
            grade: stu.grade
          });
          importedCount++;
          if (data.temporaryPassword) {
            credentials.push({ name: stu.name, email: stu.email, password: data.temporaryPassword });
          } else {
            relinkedCount++;
          }
        } catch (error) {
          failedCount++;
          console.error("Student import failed:", error);
        }
      }

      persistState();
      renderStudentDirectoryTable();
      loadAdminRosterEditor();

      btn.disabled = false;
      btn.classList.remove("opacity-60", "cursor-not-allowed");
      fileInput.value = "";
      progressText.textContent = `Import finished: ${importedCount} added${failedCount ? `, ${failedCount} failed` : ""}.`;
      if (credentials.length) {
        showStudentCredentialsModal({
          title: "Student import complete",
          credentials,
          note: `${credentials.length} new account(s) have temporary passwords.${relinkedCount ? ` ${relinkedCount} existing account(s) were linked and need a password set from the directory.` : ""}\nCopy these now; they are shown once.`
        });
      }
      if (failedCount) {
        showToast(`Imported ${importedCount} student(s); ${failedCount} account(s) failed.`, "error");
      } else if (relinkedCount) {
        showToast(`Imported ${importedCount} student(s); ${relinkedCount} existing account(s) were linked. Set their passwords from the directory.`, "info");
      } else {
        showToast(`Imported ${importedCount} student(s). Copy their temporary passwords from the results window.`, "success");
      }
    }

    function renderAdPasswordResetAlerts() {
      const box = document.getElementById("ad-password-reset-alerts");
      if (!box) return;
      const logs = (state.passwordResetLogs || []).filter(l => !l.reviewed);
      if (logs.length === 0) {
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }
      box.classList.remove("hidden");
      box.innerHTML = `
        <div class="bg-amber-50 border border-amber-300 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div class="flex items-center justify-between gap-2 mb-2">
            <span class="text-xs font-bold uppercase tracking-wider text-amber-900">
              Student Password Change Alerts (${logs.length})
            </span>
            <button type="button" data-ui-action="dismissAllPasswordResetAlerts" class="text-xs font-bold text-amber-800 hover:underline">
              Mark All Reviewed
            </button>
          </div>
          <div class="space-y-1.5">
            ${logs.map(l => `
              <div class="flex items-center justify-between gap-3 bg-white/80 px-3 py-2 rounded-xl border border-amber-200 text-xs">
                <div>
                  <span class="font-bold text-slate-900">${escapeHtml(l.name)}</span>
                  <span class="text-slate-600">(${escapeHtml(l.email)})</span>
                  <span class="text-amber-800 font-medium">&bull; ${escapeHtml(l.method)} &bull; ${escapeHtml(l.timestamp)}</span>
                </div>
                <button type="button" data-ui-action="dismissPasswordResetAlert" data-alert-id="${escapeHtml(l.id)}" class="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold shrink-0">
                  Dismiss
                </button>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }

    function dismissPasswordResetAlert(id) {
      const item = (state.passwordResetLogs || []).find(l => l.id === id);
      if (item) item.reviewed = true;
      persistState();
      renderAdPasswordResetAlerts();
    }

    function dismissAllPasswordResetAlerts() {
      (state.passwordResetLogs || []).forEach(l => { l.reviewed = true; });
      persistState();
      renderAdPasswordResetAlerts();
    }

    function updateGraduationBulkCounts() {
      const graduated = state.studentDirectory.filter(student => String(student.grade) === "Graduated").length;
      const archived = state.studentDirectory.filter(student => String(student.grade) === "Archived").length;
      const graduatedBadge = document.getElementById("graduated-count-badge");
      const archivedBadge = document.getElementById("archived-count-badge");
      if (graduatedBadge) graduatedBadge.textContent = `${graduated} graduated`;
      if (archivedBadge) archivedBadge.textContent = `${archived} archived`;
      const archiveBtn = document.getElementById("btn-archive-all-graduated");
      const deleteGraduatedBtn = document.getElementById("btn-delete-all-graduated");
      const deleteArchivedBtn = document.getElementById("btn-delete-all-archived");
      if (archiveBtn) archiveBtn.disabled = graduated === 0;
      if (deleteGraduatedBtn) deleteGraduatedBtn.disabled = graduated === 0;
      if (deleteArchivedBtn) deleteArchivedBtn.disabled = archived === 0;
    }

    function studentViewStorageKey() {
      return `christwood-student-views:${currentSession?.id || "guest"}`;
    }

    function getStudentViews() {
      try {
        const parsed = JSON.parse(localStorage.getItem(studentViewStorageKey()) || "[]");
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(view => view && typeof view.id === "string" && typeof view.name === "string");
      } catch {
        return [];
      }
    }

    function renderStudentViews() {
      const select = document.getElementById("student-saved-view-select");
      if (!select) return;
      const current = select.value;
      const views = getStudentViews();
      select.innerHTML = `<option value="">Choose a saved view</option>` + views.map(view =>
        `<option value="${escapeHtml(view.id)}">${escapeHtml(view.name)}</option>`
      ).join("");
      if (views.some(view => view.id === current)) select.value = current;
    }

    function applyStudentView(viewId) {
      const view = getStudentViews().find(item => item.id === viewId);
      if (!view) return;
      const grade = document.getElementById("student-grade-filter");
      const order = document.getElementById("student-order");
      const search = document.getElementById("student-search");
      if (grade) grade.value = view.grade || "ALL";
      if (order) order.value = view.order || "name-asc";
      if (search) search.value = view.search || "";
      renderStudentDirectoryTable();
      showToast(`Applied saved view "${view.name}".`, "info");
    }

    function saveStudentView() {
      const nameInput = document.getElementById("student-view-name");
      const name = String(nameInput?.value || "").trim();
      if (!name) {
        showToast("Enter a name for this view first.", "error");
        nameInput?.focus();
        return;
      }
      const views = getStudentViews().filter(view => view.name.toLowerCase() !== name.toLowerCase());
      views.unshift({
        id: `view-${Date.now()}`,
        name: name.slice(0, 60),
        grade: document.getElementById("student-grade-filter")?.value || "ALL",
        order: document.getElementById("student-order")?.value || "name-asc",
        search: document.getElementById("student-search")?.value || ""
      });
      localStorage.setItem(studentViewStorageKey(), JSON.stringify(views.slice(0, 20)));
      if (nameInput) nameInput.value = "";
      renderStudentViews();
      showToast(`Saved view "${name}".`, "success");
    }

    function deleteStudentView() {
      const select = document.getElementById("student-saved-view-select");
      const viewId = select?.value;
      if (!viewId) {
        showToast("Choose a saved view to delete.", "error");
        return;
      }
      const views = getStudentViews();
      const view = views.find(item => item.id === viewId);
      localStorage.setItem(studentViewStorageKey(), JSON.stringify(views.filter(item => item.id !== viewId)));
      renderStudentViews();
      showToast(`Deleted saved view "${view?.name || "view"}".`, "info");
    }

    function renderStudentDirectoryTable() {
      const isAd = currentSession?.role === "AD";
      if (isAd) {
        renderAdPasswordResetAlerts();
        updateGraduationBulkCounts();
        updateStudentDeleteCounts();
      }
      const tbody = document.getElementById("admin-students-tbody");
      if (!tbody) return;
      if (!isAd) selectedStudentIds.clear();
      for (const id of [...selectedStudentIds]) {
        if (!state.studentDirectory.some(student => student.id === id)) selectedStudentIds.delete(id);
      }
      const gradeFilter = document.getElementById("student-grade-filter")?.value || "ALL";
      const order = document.getElementById("student-order")?.value || "name-asc";
      const search = String(document.getElementById("student-search")?.value || "").trim().toLowerCase();
      const students = state.studentDirectory
        .filter(student => gradeFilter === "ALL" || String(student.grade) === gradeFilter)
        .filter(student => !search || `${student.name || ""} ${student.email || ""}`.toLowerCase().includes(search))
        .slice()
        .sort((a, b) => {
          if (order.startsWith("grade")) {
            const gradeRank = grade => ({ Graduated: 13, Archived: 14 }[grade] || Number(grade) || 0);
            return (gradeRank(a.grade) - gradeRank(b.grade)) * (order === "grade-desc" ? -1 : 1) ||
              (a.name || "").localeCompare(b.name || "");
          }
          const field = order.startsWith("email") ? "email" : "name";
          return (a[field] || "").localeCompare(b[field] || "") * (order === "name-desc" ? -1 : 1);
        });

      if (students.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${isAd ? 6 : 5}" class="py-6 px-4 text-xs text-slate-500 text-center">No students match the current search and grade selection.</td></tr>`;
        syncStudentSelectionControls(students);
        return;
      }

      tbody.innerHTML = students.map(student => {
        const directoryTeamIds = Array.isArray(student.teamIds) ? student.teamIds : [];
        const teamNames = directoryTeamIds.length
          ? state.teams.filter(team => directoryTeamIds.includes(team.id)).map(team => team.name)
          : state.teams
            .filter(team => (team.roster || []).some(rosterStudent => (rosterStudent.email || "").toLowerCase() === (student.email || "").toLowerCase()))
            .map(team => team.name);
        const graduatedActions = String(student.grade) === "Graduated"
          ? `<button type="button" data-ui-action="archiveStudentAccount" data-user-id="${escapeHtml(student.id)}" class="text-xs font-bold text-amber-700 hover:underline">Archive Account</button>`
          : "";
        const demoteAction = STUDENT_DEMOTION_TARGETS[String(student.grade)]
          ? `<button type="button" data-ui-action="demoteStudentGrade" data-user-id="${escapeHtml(student.id)}" class="text-xs font-bold text-amber-700 hover:underline">Demote</button>`
          : "";
        return `<tr>
          ${isAd ? `<td class="py-3 px-3 align-middle"><input type="checkbox" data-student-select="${escapeHtml(student.id)}" ${selectedStudentIds.has(student.id) ? "checked" : ""} onchange="toggleStudentSelection('${escapeHtml(student.id)}', this.checked)" aria-label="Select ${escapeHtml(student.name)}" class="rounded border-slate-300" /></td>` : ""}
          <td class="py-3 px-4 font-bold text-slate-900">${escapeHtml(student.name)}</td>
          <td class="py-3 px-4 text-xs text-slate-600">${escapeHtml(student.email)}</td>
          <td class="py-3 px-4 text-xs font-bold">${escapeHtml(student.grade === "Graduated" || student.grade === "Archived" ? student.grade : `Grade ${student.grade}`)}</td>
          <td class="py-3 px-4 text-xs text-slate-600">${escapeHtml(teamNames.join(", ") || "None")}</td>
          <td class="py-3 px-4 text-right whitespace-nowrap space-x-3">
            ${isAd ? `
              <button type="button" data-ui-action="openEditStudentModal" data-user-id="${escapeHtml(student.id)}" class="text-xs font-bold text-christwood-royal hover:underline">Edit Info</button>
              <button type="button" onclick="CommandCenter.openAthletePortfolio('${escapeHtml(student.id)}')" class="text-xs font-bold text-indigo-700 hover:underline">Portfolio</button>
              ${demoteAction}
              ${student.grade !== "Archived" ? `<button type="button" data-ui-action="setStudentTemporaryPassword" data-user-id="${escapeHtml(student.id)}" class="text-xs font-bold text-sky-700 hover:underline">Set Temp Password</button>` : ""}
              ${student.grade !== "Archived" ? `<button type="button" data-ui-action="sendResetEmailById" data-user-id="${escapeHtml(student.id)}" data-account-type="STUDENT" class="text-xs font-bold text-christwood-royal hover:underline">Send Password Reset</button>` : ""}
              ${graduatedActions}
              <button type="button" data-ui-action="deleteStudentFromDirectory" data-user-id="${escapeHtml(student.id)}" class="text-xs font-bold text-rose-600 hover:underline">Delete</button>
            ` : `<span class="text-[11px] font-semibold text-slate-400">View only</span>`}
          </td>
        </tr>`;
      }).join("");
      syncStudentSelectionControls(students);
    }

    function syncStudentSelectionControls(students = []) {
      const visibleIds = students.map(student => student.id);
      const selectedVisible = visibleIds.filter(id => selectedStudentIds.has(id));
      const selectAll = document.getElementById("student-select-all");
      if (selectAll) {
        selectAll.checked = visibleIds.length > 0 && selectedVisible.length === visibleIds.length;
        selectAll.indeterminate = selectedVisible.length > 0 && selectedVisible.length < visibleIds.length;
      }
      const bar = document.getElementById("student-bulk-edit-bar");
      const count = document.getElementById("student-bulk-selected-count");
      const total = selectedStudentIds.size;
      if (count) count.textContent = `${total} selected`;
      if (bar) bar.classList.toggle("hidden", total === 0);
    }

    function toggleStudentSelection(studentId, checked) {
      if (checked) selectedStudentIds.add(studentId);
      else selectedStudentIds.delete(studentId);
      const visibleStudents = [...document.querySelectorAll("#admin-students-tbody input[data-student-select]")]
        .map(input => ({ id: input.dataset.studentSelect }));
      syncStudentSelectionControls(visibleStudents);
    }

    function toggleAllStudentRows(checked) {
      document.querySelectorAll("#admin-students-tbody input[data-student-select]").forEach(input => {
        input.checked = checked;
        if (checked) selectedStudentIds.add(input.dataset.studentSelect);
        else selectedStudentIds.delete(input.dataset.studentSelect);
      });
      const visibleStudents = [...document.querySelectorAll("#admin-students-tbody input[data-student-select]")]
        .map(input => ({ id: input.dataset.studentSelect }));
      syncStudentSelectionControls(visibleStudents);
    }

    function clearStudentSelection() {
      selectedStudentIds.clear();
      renderStudentDirectoryTable();
    }

    async function confirmGradeChange(message, confirmLabel = "Change Grade") {
      if (typeof window.requireAdPassword !== "function") {
        showToast("Password confirmation is unavailable. Reload the page and try again.", "error");
        return false;
      }
      return window.requireAdPassword({
        title: "Confirm grade change",
        message,
        confirmLabel,
        tone: "warning"
      });
    }

    async function applyStudentBulkEdit() {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can edit students.", "error");
        return;
      }
      const target = document.getElementById("student-bulk-grade")?.value || "";
      if (!target) {
        showToast("Choose a bulk edit first.", "error");
        return;
      }
      const students = state.studentDirectory.filter(student => selectedStudentIds.has(student.id));
      if (!students.length) {
        showToast("Select at least one student.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; no student profiles were changed.", "error");
        return;
      }

      const changes = [];
      for (const student of students) {
        let nextGrade = target;
        if (target === "demote") {
          nextGrade = STUDENT_DEMOTION_TARGETS[String(student.grade)];
          if (!nextGrade) continue;
        }
        changes.push({ student, nextGrade });
      }
      if (!changes.length) {
        showToast("None of the selected students can be demoted.", "info");
        return;
      }

      const actionLabel = target === "demote"
        ? "demote each selected student by one grade"
        : `set the selected students to ${target === "Graduated" || target === "Archived" ? target : `Grade ${target}`}`;
      if (!(await confirmGradeChange(
        `This will ${actionLabel} for ${changes.length} student${changes.length === 1 ? "" : "s"}. Enter your AD password to continue.`,
        "Apply Grade Edit"
      ))) return;

      let updated = 0;
      const failures = [];
      for (const { student, nextGrade } of changes) {
        const { data, error } = await supabaseClient.from("csw_profiles")
          .update({ grade: nextGrade }).eq("id", student.id).select("id");
        if (error || !data?.length) {
          failures.push(student.email);
          continue;
        }
        const oldEmail = String(student.email || "").toLowerCase();
        student.grade = nextGrade;
        state.teams.forEach(team => {
          (team.roster || []).forEach(rosterStudent => {
            if ((rosterStudent.email || "").toLowerCase() === oldEmail) {
              rosterStudent.grade = nextGrade;
            }
          });
        });
        updated++;
      }

      if (updated) {
        persistState();
        clearTimeout(pushSyncTimer);
        await pushStateToSupabase();
      }
      selectedStudentIds.clear();
      renderStudentDirectoryTable();
      renderPublicPortal();
      if (failures.length) {
        showToast(`Updated ${updated} student(s). Could not update: ${failures.join(", ")}.`, "error");
      } else {
        showToast(`Updated ${updated} student${updated === 1 ? "" : "s"}.`, "success");
      }
    }

    async function demoteStudentGrade(studentId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can demote students.", "error");
        return;
      }
      const student = state.studentDirectory.find(item => item.id === studentId);
      const nextGrade = STUDENT_DEMOTION_TARGETS[String(student?.grade)];
      if (!student || !nextGrade) return;
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the grade was not changed.", "error");
        return;
      }
      if (!(await confirmGradeChange(
        `Move ${student.name} from ${formatRosterGrade(student.grade)} to ${formatRosterGrade(nextGrade)}? Enter your AD password to continue.`,
        "Demote Student"
      ))) return;
      const { data, error } = await supabaseClient.from("csw_profiles")
        .update({ grade: nextGrade }).eq("id", student.id).select("id");
      if (error || !data?.length) {
        showToast("Could not demote this student: " + (error?.message || "profile update was not permitted."), "error");
        return;
      }
      const oldEmail = String(student.email || "").toLowerCase();
      student.grade = nextGrade;
      state.teams.forEach(team => {
        (team.roster || []).forEach(rosterStudent => {
          if ((rosterStudent.email || "").toLowerCase() === oldEmail) {
            rosterStudent.grade = nextGrade;
          }
        });
      });
      persistState();
      clearTimeout(pushSyncTimer);
      await pushStateToSupabase();
      renderStudentDirectoryTable();
      renderPublicPortal();
      showToast(`${student.name} moved to Grade ${nextGrade}.`, "success");
    }

    async function promoteStudentGrades(options = {}) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can promote students.", "error");
        return { updated: 0, failures: [] };
      }
      const eligible = state.studentDirectory.filter(student => ["9", "10", "11", "12"].includes(String(student.grade)));
      if (!eligible.length) {
        showToast("There are no grade 9–12 students to promote.", "info");
        return { updated: 0, failures: [] };
      }
      if (!options.skipConfirm && !(await requireAdPassword({
        title: "Promote all students?",
        message: `Grades 9–11 move up one grade, and ${eligible.filter(student => String(student.grade) === "12").length} Grade 12 student(s) will be marked Graduated.`,
        confirmLabel: "Promote Students",
        tone: "warning"
      }))) return { updated: 0, failures: [] };
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; no student grades were changed.", "error");
        return { updated: 0, failures: [] };
      }

      let updated = 0;
      const failures = [];
      for (const student of eligible) {
        const nextGrade = String(student.grade) === "12" ? "Graduated" : String(Number(student.grade) + 1);
        const { data, error } = await supabaseClient.from("csw_profiles")
          .update({ grade: nextGrade }).eq("id", student.id).select("id");
        if (error || !data?.length) {
          failures.push(student.email);
          continue;
        }
        student.grade = nextGrade;
        state.teams.forEach(team => {
          (team.roster || []).forEach(rosterStudent => {
            if ((rosterStudent.email || "").toLowerCase() === student.email.toLowerCase()) {
              rosterStudent.grade = nextGrade;
            }
          });
        });
        updated++;
      }
      let stateSynced = true;
      let markerSaved = true;
      if (updated) {
        persistState();
        clearTimeout(pushSyncTimer);
        stateSynced = await pushStateToSupabase();
        const configuredStart = String(schoolSettings?.schoolYearStart || "");
        const configuredEnd = String(schoolSettings?.schoolYearEnd || "");
        const startYear = /^\d{4}-/.test(configuredStart)
          ? Number(configuredStart.slice(0, 4))
          : /^\d{4}-/.test(configuredEnd) ? Number(configuredEnd.slice(0, 4)) - 1 : null;
        const year = startYear ? `${startYear}-${startYear + 1}` : (typeof currentAcademicYear === "function" ? currentAcademicYear() : "");
        if (year) {
          const { error: markerError } = await supabaseClient.from("csw_school_settings")
            .update({ last_promotion_academic_year: year, updated_at: new Date().toISOString() })
            .eq("id", "primary");
          if (markerError) {
            markerSaved = false;
            console.warn("Could not save the promotion marker:", markerError.message);
          } else {
            schoolSettings.lastPromotionAcademicYear = year;
          }
        }
      }
      renderStudentDirectoryTable();
      if (failures.length) {
        showToast(`Promoted ${updated} students. Could not update: ${failures.join(", ")}.`, "error");
      } else if (!stateSynced) {
        showToast(`Student profiles were promoted, but the updated roster data could not be saved online.`, "error");
      } else if (!markerSaved) {
        showToast(`Promoted ${updated} students, but the automation marker could not be saved. Check school settings before enabling automation.`, "error");
      } else {
        showToast(`Promoted ${updated} students; grade 12 students are now Graduated.`, "success");
      }
      return { updated, failures };
    }

    async function archiveStudentAccount(studentId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can archive student accounts.", "error");
        return;
      }
      const student = state.studentDirectory.find(item => item.id === studentId);
      if (!student || String(student.grade) !== "Graduated") return;
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the account was not archived.", "error");
        return;
      }
      if (!(await confirmGradeChange(
        `Archive ${student.name}'s account? Their profile and history will be retained, but they will no longer be able to sign in. Enter your AD password to continue.`,
        "Archive Account"
      ))) return;
      const { data, error } = await supabaseClient.from("csw_profiles")
        .update({ grade: "Archived" }).eq("id", studentId).select("id");
      if (error || !data?.length) {
        showToast("Could not archive this account: " + (error?.message || "profile update was not permitted."), "error");
        return;
      }
      student.grade = "Archived";
      renderStudentDirectoryTable();
      showToast(`${student.name}'s account has been archived.`, "success");
    }

    async function archiveAllGraduatedStudents(options = {}) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can archive student accounts.", "error");
        return { archived: 0 };
      }
      const graduated = state.studentDirectory.filter(student => String(student.grade) === "Graduated");
      if (!graduated.length) {
        showToast("There are no Graduated student accounts to archive.", "info");
        return { archived: 0 };
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; no accounts were archived.", "error");
        return { archived: 0 };
      }
      if (!options.skipConfirm && !(await requireAdPassword({
        title: "Archive all graduated seniors?",
        message: `This marks ${graduated.length} Graduated student account(s) as Archived. Profiles and history are kept, but sign-in is blocked.`,
        confirmLabel: "Archive All Graduated",
        tone: "warning"
      }))) return { archived: 0 };

      const { data, error } = await supabaseClient.rpc("admin_archive_graduated_students");
      if (error) {
        showToast("Could not archive the graduated accounts: " + error.message, "error");
        return { archived: 0 };
      }
      const ids = new Set(graduated.map(student => student.id));
      state.studentDirectory.forEach(student => {
        if (ids.has(student.id)) student.grade = "Archived";
      });
      renderStudentDirectoryTable();
      const archived = data?.archived ?? graduated.length;
      showToast(`Archived ${archived} graduated account(s).`, "success");
      return { archived };
    }

    async function deleteStudentsByStatus(status) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can delete student accounts.", "error");
        return;
      }
      if (!["Graduated", "Archived"].includes(status)) return;
      const targets = state.studentDirectory.filter(student => String(student.grade) === status);
      const label = status === "Graduated" ? "graduated" : "archived";
      if (!targets.length) {
        showToast(`There are no ${status} student accounts to delete.`, "info");
        return;
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; no accounts were deleted.", "error");
        return;
      }
      if (!(await requireAdPassword({
        title: `Delete all ${label} accounts?`,
        message: `This permanently deletes ${targets.length} ${label} student account(s) and removes them from every roster. This cannot be undone.`,
        confirmLabel: "Delete Accounts"
      }))) return;

      const { data, error } = await supabaseClient.rpc("admin_delete_students_by_status", { p_status: status });
      if (error) {
        showToast("Could not delete the student accounts: " + error.message, "error");
        return;
      }
      const ids = new Set(targets.map(student => student.id));
      const emails = new Set(targets.map(student => String(student.email || "").toLowerCase()));
      state.studentDirectory = state.studentDirectory.filter(student => !ids.has(student.id));
      state.teams.forEach(team => {
        team.roster = (team.roster || []).filter(rosterStudent => !emails.has(String(rosterStudent.email || "").toLowerCase()));
      });
      persistState();
      renderStudentDirectoryTable();
      loadAdminRosterEditor();
      renderPublicPortal();
      showToast(`Deleted ${data?.deleted ?? targets.length} ${label} account(s).`, "success");
    }

    function updateStudentDeleteCounts() {
      const select = document.getElementById("bulk-delete-student-grade");
      const badge = document.getElementById("bulk-delete-student-count");
      const gradeBtn = document.getElementById("btn-delete-students-by-grade");
      const allBtn = document.getElementById("btn-delete-all-students");
      if (!select) return;
      const grade = select.value || "ALL";
      const allCount = state.studentDirectory.length;
      const selectedCount = grade === "ALL"
        ? allCount
        : state.studentDirectory.filter(student => String(student.grade) === grade).length;
      const gradeLabel = grade === "Graduated" || grade === "Archived" ? grade : `Grade ${grade}`;
      if (badge) badge.textContent = grade === "ALL"
        ? `${allCount} student${allCount === 1 ? "" : "s"}`
        : `${selectedCount} in ${gradeLabel}`;
      if (gradeBtn) gradeBtn.disabled = selectedCount === 0;
      if (allBtn) allBtn.disabled = allCount === 0;
    }

    async function deleteStudentsByGrade() {
      const grade = document.getElementById("bulk-delete-student-grade")?.value || "ALL";
      await deleteStudentsByGradeSelection(grade);
    }

    async function deleteAllStudents() {
      await deleteStudentsByGradeSelection("ALL");
    }

    async function deleteStudentsByGradeSelection(grade) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can delete student accounts.", "error");
        return;
      }
      if (!["ALL", "9", "10", "11", "12", "Graduated", "Archived"].includes(grade)) return;
      const targets = state.studentDirectory.filter(student =>
        grade === "ALL" || String(student.grade) === grade
      );
      const label = grade === "ALL"
        ? "all"
        : grade === "Graduated" || grade === "Archived"
          ? grade.toLowerCase()
          : `Grade ${grade}`;
      const targetLabel = grade === "ALL" ? "" : ` ${label}`;
      if (!targets.length) {
        showToast(`There are no${targetLabel} student accounts to delete.`, "info");
        return;
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; no accounts were deleted.", "error");
        return;
      }
      if (!(await requireAdPassword({
        title: grade === "ALL" ? "Delete every student account?" : `Delete all ${label} students?`,
        message: `This permanently deletes ${targets.length} student account(s) and removes them from every roster. This cannot be undone.`,
        confirmLabel: "Delete Student Accounts",
        requireText: "DELETE",
        inputLabel: "Type DELETE to confirm"
      }))) return;

      const { data, error } = await supabaseClient.rpc("admin_delete_students_by_grade", { p_grade: grade });
      if (error) {
        showToast("Could not delete the student accounts: " + error.message, "error");
        return;
      }
      const ids = new Set(targets.map(student => student.id));
      const emails = new Set(targets.map(student => String(student.email || "").toLowerCase()));
      state.studentDirectory = state.studentDirectory.filter(student => !ids.has(student.id));
      state.teams.forEach(team => {
        team.roster = (team.roster || []).filter(rosterStudent => !emails.has(String(rosterStudent.email || "").toLowerCase()));
      });
      persistState();
      renderStudentDirectoryTable();
      loadAdminRosterEditor();
      renderPublicPortal();
      showToast(`Deleted ${data?.deleted ?? targets.length}${targetLabel} student account(s).`, "success");
    }

    async function deleteAnnouncement(id) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can delete department announcements.", "error");
        return;
      }
      const announcement = state.announcements.find(item => item.id === id);
      if (!(await appConfirm({
        title: "Delete this announcement?",
        message: `Delete the announcement "${announcement?.title || "this announcement"}"?`,
        confirmLabel: "Delete Announcement"
      }))) return;
      state.announcements = state.announcements.filter(a => a.id !== id);
      persistState();
      const mediaRef = announcement?.mediaStoragePath ||
        getCloudinaryStorageRefFromUrl(announcement?.mediaUrl) ||
        PortalTools.extractTeamPhotoPaths({ url: announcement?.mediaUrl })[0] ||
        "";
      if (mediaRef) void removeTeamPhotoObject(mediaRef);
      renderAdminNews();
      renderPublicPortal();
    }

    function renderStaffDirectory() {
      document.getElementById("teacher-mailing-list-input").value = (state.teacherMailingList || []).join(", ");

      const boxWrap = document.getElementById("staff-new-sports-checkboxes");
      boxWrap.innerHTML = state.teams.map(t => `
        <label class="flex items-center gap-2 p-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium cursor-pointer">
          <input type="checkbox" name="staff-new-sport" value="${escapeHtml(t.id)}" onchange="updateSelectedSportsCount()" class="w-3.5 h-3.5 rounded text-christwood-blue" />
          <span class="truncate">${escapeHtml(t.name)}</span>
        </label>
      `).join("");
      updateSelectedSportsCount();

      const recruiterWrap = document.getElementById("staff-new-recruiter-students");
      if (recruiterWrap) {
        const students = (state.studentDirectory || [])
          .filter(student => String(student.email || "").includes("@"))
          .slice()
          .sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email)));
        recruiterWrap.innerHTML = students.length
          ? students.map(student => `
            <label class="flex items-center gap-2 p-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium cursor-pointer">
              <input type="checkbox" name="staff-new-recruiter-student" value="${escapeHtml(String(student.email).toLowerCase())}" onchange="updateSelectedRecruiterStudentsCount()" class="w-3.5 h-3.5 rounded text-christwood-blue" />
              <span class="truncate">${escapeHtml(student.name || student.email)}${student.grade ? ` · Grade ${escapeHtml(student.grade)}` : ""}</span>
            </label>`).join("")
          : `<p class="text-xs text-slate-500">No student accounts loaded yet. Add students in the Student Directory first.</p>`;
        updateSelectedRecruiterStudentsCount();
      }

      document.getElementById("admin-staff-tbody").innerHTML = state.staffUsers.map(u => {
        const ids = getCoachTeamIds(u);
        const sportNames = u.recruiterAccess
          ? "Selected recruiting profiles (read-only)"
          : u.role === "AD"
            ? "All Sports Programs (Full Department)"
            : state.teams.filter(t => ids.includes(t.id)).map(t => t.name).join(", ") || "None Assigned";
        return `
          <tr data-staff-id="${escapeHtml(u.id)}">
            <td class="py-3 px-4"><input type="checkbox" class="staff-select-checkbox rounded" value="${escapeHtml(u.id)}" onchange="updateStaffSelectionCount()" aria-label="Select ${escapeHtml(u.name)}" /></td>
            <td class="py-3 px-4 font-bold text-slate-900">${escapeHtml(u.name)}</td>
            <td class="py-3 px-4">
              ${currentSession.role === "AD" && u.id !== currentSession.id ? `<select data-staff-role-select onchange="changeStaffRole('${escapeHtml(u.id)}', this.value)" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700">
                ${["AD", "COACH", "NURSE", "SUPERVISOR"].map(role => `<option value="${role}" ${role === u.role ? "selected" : ""}>${role === "AD" ? "AD" : role === "COACH" ? "Coach" : role === "NURSE" ? "Nurse" : "Supervisor"}</option>`).join("")}
              </select>${u.role === "AD" && u.nurseAccess ? `<div class="mt-1 text-[10px] font-bold text-emerald-700">+ Physicals</div>` : ""}${u.recruiterAccess ? `<div class="mt-1 text-[10px] font-bold text-sky-700">Recruiter access</div>` : ""}` : `<span class="px-2 py-0.5 rounded text-xs font-bold ${u.role === "AD" ? "bg-amber-100 text-amber-900" : "bg-sky-100 text-christwood-blue"}">${escapeHtml(u.recruiterAccess ? "RECRUITER" : u.role === "AD" && u.nurseAccess ? "AD + NURSE" : u.role)}</span>`}
            </td>
            <td class="py-3 px-4 text-xs text-slate-600">
              <div>${escapeHtml(u.email)}</div>
              <div class="text-slate-400">${escapeHtml(u.phone || "")}</div>
            </td>
            <td class="py-3 px-4 text-xs text-slate-700 max-w-xs">${escapeHtml(sportNames)}</td>
            <td class="py-3 px-4 text-right whitespace-nowrap space-x-2">
              ${currentSession.role === "AD" && u.role === "AD" && u.id !== currentSession.id ? `<button type="button" data-ui-action="toggleStaffNurseAccess" data-user-id="${escapeHtml(u.id)}" class="text-xs font-bold text-emerald-700 hover:underline">${u.nurseAccess ? "Remove Physicals" : "Give Physicals"}</button>` : ""}
              ${currentSession.role === "AD" && u.id !== currentSession.id ? `<button type="button" data-ui-action="setStaffTemporaryPassword" data-user-id="${escapeHtml(u.id)}" class="text-xs font-bold text-sky-700 hover:underline">Set Temp Password</button>` : ""}
              ${currentSession.role === "AD" && u.id !== currentSession.id ? `<button type="button" data-ui-action="sendResetEmailById" data-user-id="${escapeHtml(u.id)}" data-account-type="STAFF" class="text-xs font-bold text-amber-700 hover:underline">Send Password Reset</button>` : ""}
              <button type="button" data-ui-action="openEditStaffModal" data-user-id="${escapeHtml(u.id)}" class="text-xs font-bold text-christwood-royal hover:underline">Edit Info</button>
              ${currentSession.role === "AD" && u.id !== currentSession.id ? `<button type="button" data-ui-action="resetStaffTwoFactor" data-user-id="${escapeHtml(u.id)}" class="text-xs font-bold text-sky-700 hover:underline">Reset 2FA</button>` : ""}
              ${currentSession.role === "AD" ? `<button type="button" data-ui-action="deleteStaffUser" data-user-id="${escapeHtml(u.id)}" class="text-xs font-bold text-rose-600 hover:underline">${u.id === currentSession.id ? "Delete my account" : "Remove"}</button>` : ""}
            </td>
          </tr>
        `;
      }).join("");
      updateStaffSelectionCount();
      refreshCoachAssignmentControls();
      toggleStaffSportField();
    }

    function getSelectedStaffIds() {
      return [...document.querySelectorAll(".staff-select-checkbox:checked")].map(input => input.value);
    }

    function updateStaffSelectionCount() {
      const count = getSelectedStaffIds().length;
      const label = document.getElementById("staff-selection-count");
      if (label) label.textContent = `${count} selected`;
      const selectAll = document.getElementById("staff-select-all");
      const boxes = [...document.querySelectorAll(".staff-select-checkbox")];
      if (selectAll) {
        selectAll.checked = boxes.length > 0 && boxes.every(input => input.checked);
        selectAll.indeterminate = count > 0 && count < boxes.length;
      }
    }

    function toggleAllStaffSelection(checked) {
      document.querySelectorAll(".staff-select-checkbox").forEach(input => {
        input.checked = checked;
      });
      updateStaffSelectionCount();
    }

    async function bulkResetStaffPasswords() {
      if (!currentSession || currentSession.role !== "AD" || !supabaseClient) return;
      const ids = getSelectedStaffIds().filter(id => id !== currentSession.id);
      if (!ids.length) {
        showToast("Select at least one other staff account.", "error");
        return;
      }
      if (!(await requireAdPassword({
        title: "Send password reset emails?",
        message: `Send a password reset email to ${ids.length} selected staff account(s)?`,
        confirmLabel: "Send Reset Emails",
        tone: "warning"
      }))) return;
      let accepted = 0;
      let failed = 0;
      for (const id of ids) {
        const staff = state.staffUsers.find(user => user.id === id);
        if (!staff?.email) { failed++; continue; }
        const { error } = await supabaseClient.auth.resetPasswordForEmail(staff.email, {
          redirectTo: window.location.origin + window.location.pathname
        });
        if (error) failed++;
        else accepted++;
      }
      showToast(`Password reset requested for ${accepted} account(s)${failed ? `; ${failed} failed` : ""}.`, failed ? "error" : "success");
    }

    async function bulkResetStaffTwoFactor() {
      if (!currentSession || currentSession.role !== "AD" || !supabaseClient) return;
      const ids = getSelectedStaffIds().filter(id => id !== currentSession.id);
      if (!ids.length) {
        showToast("Select at least one other staff account.", "error");
        return;
      }
      if (!(await requireAdPassword({
        title: "Reset email verification?",
        message: `Reset email OTP verification for ${ids.length} selected staff account(s)? They will verify again at next sign-in.`,
        confirmLabel: "Reset Verification",
        tone: "warning"
      }))) return;
      let updated = 0;
      let failed = 0;
      for (const id of ids) {
        const { error } = await supabaseClient.rpc("admin_reset_mfa", { target_id: id });
        if (error) failed++;
        else updated++;
      }
      showToast(`Reset verification for ${updated} account(s)${failed ? `; ${failed} failed` : ""}.`, failed ? "error" : "success");
    }

    async function bulkDeleteStaffAccounts() {
      if (!currentSession || currentSession.role !== "AD" || !supabaseClient) return;
      const ids = getSelectedStaffIds().filter(id => id !== currentSession.id);
      if (!ids.length) {
        showToast("Select at least one other staff account. Your own account cannot be removed in a bulk action.", "error");
        return;
      }
      const names = ids.map(id => state.staffUsers.find(user => user.id === id)?.name || id);
      if (!(await requireAdPassword({
        title: "Remove selected staff accounts?",
        message: `Remove ${ids.length} staff account(s): ${names.slice(0, 6).join(", ")}${names.length > 6 ? "…" : ""}. They will lose portal access.`,
        confirmLabel: "Remove Staff Accounts"
      }))) return;
      let removed = 0;
      const failures = [];
      for (const id of ids) {
        const { error } = await supabaseClient.rpc("admin_delete_user", { target_id: id });
        if (error) {
          failures.push(state.staffUsers.find(user => user.id === id)?.email || id);
          continue;
        }
        state.staffUsers = state.staffUsers.filter(user => user.id !== id);
        removed++;
      }
      if (removed) {
        persistState();
        renderStaffDirectory();
      }
      if (failures.length) {
        showToast(`Removed ${removed} staff account(s). Could not remove: ${failures.join(", ")}.`, "error");
      } else {
        showToast(`Removed ${removed} staff account(s).`, "success");
      }
    }

    async function refreshAccountHealth() {
      const status = document.getElementById("account-health-status");
      const tbody = document.getElementById("admin-account-health-tbody");
      if (!currentSession || currentSession.role !== "AD" || !supabaseClient) {
        status.textContent = "Only a signed-in Athletic Director can check account health.";
        tbody.innerHTML = "";
        return;
      }

      const restoreButton = setButtonLoading(
        document.getElementById("btn-refresh-account-health"),
        "Checking accounts..."
      );
      status.textContent = "Checking account records...";
      try {
        const { data, error } = await supabaseClient.rpc("admin_get_account_health");
        if (error) {
          console.error("Could not load account health:", error);
          tbody.innerHTML = "";
          status.textContent = "Could not load account health: " + error.message;
          return;
        }

        const accounts = Array.isArray(data) ? data : [];
        tbody.innerHTML = accounts.map(account => {
          const canReset = account.profile_status === "LINKED" ||
            account.profile_status === "EMAIL_MISMATCH";
          const roleLabel = account.role === "LEGACY" ? "Legacy profile" : account.role;
          const profileLabel = account.profile_status.replaceAll("_", " ").toLowerCase();
          return `
            <tr>
              <td class="py-3 px-4">
                <div class="font-semibold text-slate-900">${escapeHtml(account.full_name || "Name not set")}</div>
                <div class="text-xs text-slate-500">${escapeHtml(account.email || "No email")}</div>
                <div class="text-[11px] text-slate-400">Created ${escapeHtml(new Date(account.auth_created_at).toLocaleDateString())}</div>
              </td>
              <td class="py-3 px-4 text-xs font-semibold">${escapeHtml(roleLabel)}</td>
              <td class="py-3 px-4 text-xs ${account.email_confirmed ? "text-emerald-700" : "text-amber-700"}">
                ${account.email_confirmed ? "Confirmed" : "Not confirmed"}
              </td>
              <td class="py-3 px-4 text-xs">${escapeHtml(profileLabel)}</td>
              <td class="py-3 px-4 text-right">
                ${canReset ? `<button type="button" data-ui-action="resetHealthAccountPassword" data-user-id="${escapeHtml(account.account_id)}" data-account-email="${escapeHtml(account.email)}" class="text-xs font-bold text-christwood-royal hover:underline">Request reset link</button>` : `<span class="text-xs text-slate-400">Profile needs review</span>`}
              </td>
            </tr>`;
        }).join("");
        status.textContent = accounts.length
          ? `${accounts.length} account(s) checked. This report does not verify inbox delivery.`
          : "No accounts were found.";
      } catch (error) {
        console.error("Account health request failed:", error);
        tbody.innerHTML = "";
        status.textContent = "Could not check account health. Please try again.";
      } finally {
        restoreButton();
      }
    }

    async function resetHealthAccountPassword(userId, email) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can request a password reset.", "error");
        return;
      }
      if (!userId || !email || !supabaseClient) {
        showToast("The account details are incomplete. Refresh account health and try again.", "error");
        return;
      }
      const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname
      });
      if (error) {
        showToast("Could not request a reset for this account: " + error.message, "error");
        return;
      }
      showToast(`If ${email} is eligible for recovery, a reset link will be sent. Check delivery logs if it does not arrive.`, "info");
    }

    function toggleStaffSportField() {
      const role = document.getElementById("staff-new-role").value;
      const isAdRole = role === "AD" || role === "AD_NURSE";
      const isRecruiter = role === "RECRUITER";
      document.getElementById("staff-sport-assign-wrapper").classList.toggle("hidden", isAdRole || role === "NURSE" || role === "SUPERVISOR" || isRecruiter);
      document.getElementById("staff-admin-title-wrapper").classList.toggle("hidden", !isAdRole);
      document.getElementById("staff-recruiter-access-wrapper")?.classList.toggle("hidden", !isRecruiter);
    }

    function updateSelectedRecruiterStudentsCount() {
      const count = document.querySelectorAll('input[name="staff-new-recruiter-student"]:checked').length;
      const label = document.getElementById("staff-selected-recruiter-students-count");
      if (label) label.textContent = `${count} selected`;
    }
    window.updateSelectedRecruiterStudentsCount = updateSelectedRecruiterStudentsCount;

    function updateSelectedSportsCount() {
      const count = document.querySelectorAll('input[name="staff-new-sport"]:checked').length;
      document.getElementById("staff-selected-sports-count").textContent = `${count} selected`;
    }

    async function createStaffAccount(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can create staff accounts.", "error");
        return;
      }
      const selectedRole = document.getElementById("staff-new-role").value;
      const nurseAccess = selectedRole === "AD_NURSE";
      const recruiterAccess = selectedRole === "RECRUITER";
      const role = nurseAccess ? "AD" : recruiterAccess ? "SUPERVISOR" : selectedRole;
      const name = document.getElementById("staff-new-name").value.trim();
      const email = document.getElementById("staff-new-email").value.trim().toLowerCase();
      const phone = document.getElementById("staff-new-phone").value.trim();
      const adminTitle = role === "AD" ? document.getElementById("staff-new-title").value.trim() : "";
      const assignedTeamIds = role === "COACH"
        ? [...document.querySelectorAll('input[name="staff-new-sport"]:checked')].map(b => b.value)
        : [];
      const recruiterStudentEmails = recruiterAccess
        ? [...document.querySelectorAll('input[name="staff-new-recruiter-student"]:checked')].map(b => b.value)
        : [];

      if (state.staffUsers.some(u => u.email.toLowerCase() === email)) {
        showToast("A staff account with this email already exists.", "error");
        return;
      }

      if (role === "COACH" && assignedTeamIds.length === 0) {
        showToast("Please select at least one sport for this Head Coach.", "error");
        return;
      }
      if (recruiterAccess && recruiterStudentEmails.length === 0) {
        showToast("Select at least one student this recruiter can see.", "error");
        return;
      }
      if (adminTitle.length > 120) {
        showToast("Administrator titles must be 120 characters or fewer.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the staff account was not created.", "error");
        return;
      }

      const restoreButton = setButtonLoading(
        e.submitter || e.target.querySelector('button[type="submit"]'),
        "Provisioning account..."
      );
      try {
        const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
          body: { role, fullName: name, email, phone, teamIds: assignedTeamIds, adminTitle, nurseAccess, recruiterAccess, recruiterStudentEmails }
        });
        if (error) {
          showToast("Could not provision the staff account: " +
            await getSupabaseFunctionErrorMessage(error, "Account provisioning failed."), "error");
          return;
        }
        if (!data?.accountId || !data.profileCreated) {
          showToast(data?.error || "The staff profile was not confirmed as created.", "error");
          return;
        }

        state.staffUsers = state.staffUsers.filter(user => user.id !== data.accountId);
        state.staffUsers.push({
          id: data.accountId,
          role,
          name,
          email,
          phone,
          assignedTeamIds,
          avatarUrl: "",
          adminTitle,
          isAdministrator: role === "AD" && Boolean(adminTitle),
          nurseAccess,
          recruiterAccess,
          directoryVisible: true
        });
        if (role === "COACH") {
          assignedTeamIds.forEach(teamId => {
            syncStaffCoachToTeam(teamId, name, email, "Head Coach");
          });
        }

        persistState();
        renderStaffDirectory();
        renderPublicPortal();
        e.target.reset();
        updateSelectedSportsCount();
        updateSelectedRecruiterStudentsCount();
        toggleStaffSportField();
        if (data.temporaryPassword) {
          showStudentCredentialsModal({
            title: "Staff account created",
            credentials: [{ name, email, password: data.temporaryPassword }],
            note: data.passwordSetupRequested
              ? "A password setup email was also requested. If it does not arrive, give this temporary password privately. The staff member must change it at first sign-in."
              : "Give this temporary password privately. The staff member must change it at first sign-in."
          });
        } else if (!data.passwordSetupRequested) {
          showToast(data.message || "Account created, but the password setup email request failed. Retry from Account Health.", "error");
        } else {
          showToast(data.message, "info");
        }
        refreshAccountHealth();
      } catch (error) {
        console.error("Staff account provisioning failed:", error);
        showToast("Could not provision the staff account: " + (error?.message || "Request failed."), "error");
      } finally {
        restoreButton();
      }
    }

    function toggleEditStaffRoleFields() {
      const role = document.getElementById("edit-staff-role")?.value || "";
      document.getElementById("edit-staff-sport-wrapper")?.classList.toggle("hidden", role !== "COACH");
    }
    window.toggleEditStaffRoleFields = toggleEditStaffRoleFields;

    function openEditStaffModal(userId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can edit staff accounts.", "error");
        return;
      }
      const user = state.staffUsers.find(u => u.id === userId);
      if (!user) return;
      document.getElementById("edit-staff-id").value = user.id;
      document.getElementById("edit-staff-name").value = user.name;
      document.getElementById("edit-staff-email").value = user.email;
      document.getElementById("edit-staff-phone").value = user.phone || "";
      const roleSelect = document.getElementById("edit-staff-role");
      roleSelect.value = user.role;
      roleSelect.disabled = user.id === currentSession.id;
      const currentIds = getCoachTeamIds(user);
      document.getElementById("edit-staff-sports-checkboxes").innerHTML = state.teams.map(t => `
        <label class="flex items-center gap-2 p-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium cursor-pointer">
          <input type="checkbox" name="edit-staff-sport" value="${escapeHtml(t.id)}" ${currentIds.includes(t.id) ? "checked" : ""} class="w-3.5 h-3.5 rounded text-christwood-blue" />
          <span class="truncate">${escapeHtml(t.name)}</span>
        </label>
      `).join("");
      toggleEditStaffRoleFields();

      document.getElementById("edit-staff-modal").classList.remove("hidden");
    }

    async function saveEditedStaff(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can edit staff accounts.", "error");
        return;
      }
      const silent = e.target.dataset.autosaveSilent === "1";
      const id = document.getElementById("edit-staff-id").value;
      const user = state.staffUsers.find(u => u.id === id);
      if (!user) return;
      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the staff info was not saved.", "error");
        return;
      }

      const name = document.getElementById("edit-staff-name").value.trim();
      const email = document.getElementById("edit-staff-email").value.trim().toLowerCase();
      const phone = document.getElementById("edit-staff-phone").value.trim();
      const role = document.getElementById("edit-staff-role").value;
      const previousEmail = safeEmailAddress(user.email).toLowerCase();
      const previousName = String(user.name || "").trim();
      if (!name || !email) {
        showToast("Enter a staff name and email address.", "error");
        return;
      }
      if (!["AD", "COACH", "NURSE", "SUPERVISOR"].includes(role)) {
        showToast("Choose a valid staff role.", "error");
        return;
      }

      const roleChanged = role !== user.role;
      if (roleChanged) {
        if (user.id === currentSession.id) {
          showToast("Ask another Athletic Director to change your own role.", "error");
          return;
        }
        const { error: roleError } = await supabaseClient.rpc("set_csw_staff_role", {
          p_user_id: id,
          p_role: role
        });
        if (roleError) {
          showToast("Could not change the staff role: " + roleError.message, "error");
          return;
        }
      }

      const { data, error } = await supabaseClient.functions.invoke("admin-provision-account", {
        body: { action: "update-account", userId: id, fullName: name, email }
      });
      if (error) {
        showToast("Could not save the staff info: " +
          await getSupabaseFunctionErrorMessage(error, "Request failed."), "error");
        return;
      }
      if (data?.error) {
        showToast(data.error, "error");
        return;
      }

      user.name = name;
      user.email = (data?.email || email).toLowerCase();
      user.phone = phone;
      user.role = role;
      if (role !== "AD") user.nurseAccess = false;
      if (previousEmail && previousEmail !== user.email) {
        state.teams.forEach(team => {
          (team.coaches || []).forEach(coach => {
            if (safeEmailAddress(coach.email).toLowerCase() === previousEmail) {
              coach.name = user.name;
              coach.email = user.email;
            }
          });
          if (safeEmailAddress(team.email).toLowerCase() === previousEmail) {
            team.email = user.email;
          }
          if (previousName && String(team.coach || "").trim().toLowerCase() === previousName.toLowerCase()) {
            team.coach = user.name;
          }
        });
      }
      if (id === currentSession.id) {
        currentSession.email = user.email;
        sanitizeStoredSession();
        await supabaseClient.auth.refreshSession().catch(() => {});
      }
      if (role === "COACH") {
        user.assignedTeamIds = [...document.querySelectorAll('input[name="edit-staff-sport"]:checked')].map(b => b.value);
        user.assignedTeamIds.forEach(tid => {
          syncStaffCoachToTeam(tid, user.name, user.email, "Head Coach");
        });
      } else {
        user.assignedTeamIds = [];
      }

      const ids = user.assignedTeamIds || [];
      const { error: updErr } = await supabaseClient.from("csw_profiles").update({
        phone: user.phone,
        team_id: ids[0] || null,
        assigned_team_ids: ids
      }).eq("id", user.id);
      persistState();
      if (!silent) closeModal("edit-staff-modal");
      renderStaffDirectory();
      renderPublicPortal();
      if (updErr) {
        showToast("Name and email were updated, but the phone or sports could not be saved: " + updErr.message, "error");
        return;
      }
      if (roleChanged) {
        showToast(`Role changed to ${role}.`, "success");
        return;
      }
      if (!silent) showToast("Staff account updated!", "success");
    }

  function getRegisteredCoachAccounts() {
    return (state.staffUsers || [])
      .filter(user => user && user.role === "COACH" && safeEmailAddress(user.email))
      .sort((a, b) => String(a.name || a.email).localeCompare(String(b.name || b.email)));
  }

  function findRegisteredCoachById(id) {
    return getRegisteredCoachAccounts().find(user => user.id === id) || null;
  }

  function findRegisteredCoachForTeam(team) {
    if (!team) return null;
    const email = safeEmailAddress(team.email).toLowerCase();
    const name = String(team.coach || "").trim().toLowerCase();
    return getRegisteredCoachAccounts().find(user => safeEmailAddress(user.email).toLowerCase() === email) ||
      getRegisteredCoachAccounts().find(user => String(user.name || "").trim().toLowerCase() === name) ||
      null;
  }

  function registeredCoachOption(user) {
    return `<option value="${escapeHtml(user.id)}">${escapeHtml(user.name || user.email)} (${escapeHtml(user.email)})</option>`;
  }

  function populateRegisteredCoachSelect(select, { selectedId = "", blankLabel = "", legacyName = "" } = {}) {
    if (!select) return;
    const coaches = getRegisteredCoachAccounts();
    const options = [];
    if (blankLabel) options.push(`<option value="">${escapeHtml(blankLabel)}</option>`);
    if (legacyName && !coaches.some(user => user.id === selectedId)) {
      options.push(`<option value="__legacy__" selected>${escapeHtml(legacyName)} (not registered)</option>`);
    }
    options.push(...coaches.map(registeredCoachOption));
    if (coaches.length === 0 && !legacyName && !blankLabel) {
      options.push(`<option value="">No registered coach accounts available</option>`);
    }
    select.innerHTML = options.join("");
    if (selectedId && coaches.some(user => user.id === selectedId)) select.value = selectedId;
    else if (legacyName) select.value = "__legacy__";
    else select.value = "";
  }

  function refreshCoachAssignmentControls() {
    const newCoachSelect = document.getElementById("new-sport-coach");
    populateRegisteredCoachSelect(newCoachSelect, { blankLabel: "No coach assigned yet" });

    const teamId = document.getElementById("admin-team-selector")?.value || "";
    const team = state.teams.find(item => item.id === teamId);
    const editCoachSelect = document.getElementById("edit-team-coach");
    if (editCoachSelect) {
      const registered = findRegisteredCoachForTeam(team);
      populateRegisteredCoachSelect(editCoachSelect, {
        selectedId: registered?.id || "",
        legacyName: !registered && team?.coach ? team.coach : "",
        blankLabel: "No coach assigned yet"
      });
    }

    const programSelect = document.getElementById("prog-coach-select");
    const addButton = document.getElementById("prog-coach-add-btn");
    if (programSelect) {
      if (!team) {
        programSelect.innerHTML = `<option value="">Select a program first</option>`;
        programSelect.disabled = true;
        if (addButton) addButton.disabled = true;
        return;
      }
      const assignedEmails = new Set(getProgramCoachesList(team).map(c => safeEmailAddress(c.email).toLowerCase()));
      const available = getRegisteredCoachAccounts().filter(user => !assignedEmails.has(safeEmailAddress(user.email).toLowerCase()));
      programSelect.innerHTML = available.length
        ? available.map(registeredCoachOption).join("")
        : `<option value="">All registered coaches are already assigned</option>`;
      programSelect.disabled = available.length === 0;
      if (addButton) addButton.disabled = available.length === 0;
    }
  }

  function syncNewSportCoachEmail() {
    const coach = findRegisteredCoachById(document.getElementById("new-sport-coach")?.value || "");
    if (coach) document.getElementById("new-sport-email").value = coach.email;
  }

  function syncEditTeamCoachEmail() {
    const coach = findRegisteredCoachById(document.getElementById("edit-team-coach")?.value || "");
    if (coach) document.getElementById("edit-team-email").value = coach.email;
  }

  async function assignRegisteredCoachToTeam(coach, teamId) {
    if (!coach || !teamId) return;
    if (!Array.isArray(coach.assignedTeamIds)) coach.assignedTeamIds = [];
    if (coach.assignedTeamIds.includes(teamId)) return;
    coach.assignedTeamIds.push(teamId);
    persistState();
    if (!supabaseClient) return;
    const { error } = await supabaseClient.from("csw_profiles").update({
      team_id: coach.assignedTeamIds[0] || null,
      assigned_team_ids: coach.assignedTeamIds
    }).eq("id", coach.id);
    if (error) {
      showToast("Coach added to the program here, but the portal did not save their assignment: " + error.message, "error");
    }
  }

  function syncStaffCoachToTeam(teamId, name, email, title = "Head Coach", updateTitle = false) {
    const team = state.teams.find(t => t.id === teamId);
    const safeName = String(name || "").trim();
    const safeEmail = safeEmailAddress(email);
    if (!team || !safeName || !safeEmail) return;
    if (!Array.isArray(team.coaches)) team.coaches = [];
    const existing = team.coaches.find(c => safeEmailAddress(c.email).toLowerCase() === safeEmail.toLowerCase());
    if (existing) {
      existing.name = safeName;
      existing.email = safeEmail;
      if (updateTitle) existing.title = title;
    } else {
      team.coaches.push({ name: safeName, title, email: safeEmail });
    }
    if (!team.coach || String(team.coach).trim().toLowerCase() === safeName.toLowerCase()) {
      team.coach = safeName;
      team.email = safeEmail;
    }
  }

  function getProgramCoachesList(team) {
    if (!team) return [];
    const list = [];
    const seen = new Set();
    (team.coaches || []).forEach((c, sourceIndex) => {
      const name = String(c?.name || "").trim();
      const email = safeEmailAddress(c?.email);
      if (!name || !email) return;
      const key = `${name.toLowerCase()}|${email.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push({ ...c, name, email, sourceIndex, source: "team" });
      }
    });
    (state.staffUsers || []).forEach(u => {
      const email = safeEmailAddress(u?.email);
      if (u?.role === "COACH" && email && getCoachTeamIds(u).includes(team.id)) {
        const alreadyByEmail = list.some(c => c.email.toLowerCase() === email.toLowerCase());
        if (!alreadyByEmail) {
          list.push({ name: String(u.name || "").trim() || email, title: "Head Coach", email, source: "staff" });
        }
      }
    });
    if (list.length === 0 && team.coach) {
      const fallbackEmail = safeEmailAddress(team.email) || "askus@christwood.edu.in";
      list.push({ name: String(team.coach).trim(), title: "Head Coach", email: fallbackEmail, source: "fallback" });
    }
    return list;
  }

  async function addProgramCoachEntry(e) {
    e.preventDefault();
    const teamId = document.getElementById("admin-team-selector").value;
    const team = state.teams.find(t => t.id === teamId);
    if (!team) return;
    if (!Array.isArray(team.coaches)) team.coaches = [];

    const coach = findRegisteredCoachById(document.getElementById("prog-coach-select").value);
    const title = document.getElementById("prog-coach-title").value.trim() || "Head Coach";
    if (!coach) {
      showToast("Select a registered coach account.", "error");
      return;
    }

    const existing = team.coaches.find(c => safeEmailAddress(c.email).toLowerCase() === safeEmailAddress(coach.email).toLowerCase());
    if (existing) {
      existing.name = coach.name;
      existing.email = coach.email;
      existing.title = title;
    } else {
      team.coaches.push({ name: coach.name, title, email: coach.email });
    }
    if (title.toLowerCase().includes("head")) {
      team.coach = coach.name;
      team.email = coach.email;
    }

    await assignRegisteredCoachToTeam(coach, team.id);
    persistState();
    loadAdminTeamEditor();
    renderStaffDirectory();
    renderPublicPortal();
    e.target.reset();
    document.getElementById("prog-coach-title").value = "Head Coach";
    refreshCoachAssignmentControls();
    showToast(`${coach.name} added to coaching staff!`, "success");
  }

  function removeProgramCoachEntry(teamId, idx) {
    const team = state.teams.find(t => t.id === teamId);
    if (!team || !Array.isArray(team.coaches)) return;
    const index = Number(idx);
    if (!Number.isInteger(index) || index < 0 || index >= team.coaches.length) return;
    team.coaches.splice(index, 1);
    persistState();
    loadAdminTeamEditor();
    renderPublicPortal();
  }

    function notifyAdOfStudentPasswordChange(studentName, studentEmail, methodLabel) {
      const timestamp = new Date().toLocaleString();
      if (!Array.isArray(state.passwordResetLogs)) state.passwordResetLogs = [];
      state.passwordResetLogs.unshift({
        id: `pwr-${Date.now()}`,
        name: studentName || studentEmail,
        email: studentEmail,
        method: methodLabel,
        timestamp,
        reviewed: false
      });
      persistState();

      const adEmails = state.staffUsers
        .filter(u => u.role === "AD" && u.email)
        .map(u => u.email);
      const recipients = adEmails.length > 0 ? adEmails : ["askus@christwood.edu.in"];

      callAppsScriptBridge("schedule_alert", {
        recipients,
        subject: `Christwood Portal Alert: Student Password Changed (${studentName || studentEmail})`,
        message: `Student-athlete ${studentName || "Unknown"} (${studentEmail}) changed their Christwood Portal password (${methodLabel}) on ${timestamp}.`
      });
    }

    async function handleStudentSelfPasswordReset(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role !== "STUDENT") return;
      const currentPassword = document.getElementById("stu-current-self-pass").value;
      const newPassword = document.getElementById("stu-new-self-pass").value;
      const passwordError = AuthPolicyTools.validatePassword(newPassword);
      if (passwordError) {
        showToast(passwordError, "error");
        return;
      }
      if (newPassword === currentPassword) {
        showToast("The new password must be different from the current password.", "error");
        return;
      }
      const currentPasswordError = await verifyCurrentPassword(currentSession.email, currentPassword);
      if (currentPasswordError) {
        showToast(currentPasswordError, "error");
        return;
      }
      const { error } = await supabaseClient.auth.updateUser({
        password: newPassword,
        current_password: currentPassword,
        data: { must_change_password: false }
      });
      if (error) {
        showToast("Could not update password: " + error.message, "error");
        return;
      }

      currentSession.mustChangePassword = false;
      saveSession(currentSession, isSessionPersistent());
      notifyAdOfStudentPasswordChange(currentSession.name, currentSession.email, "Student Portal Self-Reset");

      e.target.reset();
      showToast("Password updated! Athletic Director has been notified.", "success");
    }

    async function handleStaffSelfPasswordReset(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role === "STUDENT") return;
      const currentPassword = document.getElementById("staff-current-self-pass").value;
      const newPassword = document.getElementById("staff-new-self-pass").value;
      const passwordError = AuthPolicyTools.validatePassword(newPassword);
      if (passwordError) {
        showToast(passwordError, "error");
        return;
      }
      if (newPassword === currentPassword) {
        showToast("The new password must be different from the current password.", "error");
        return;
      }
      const currentPasswordError = await verifyCurrentPassword(currentSession.email, currentPassword);
      if (currentPasswordError) {
        showToast(currentPasswordError, "error");
        return;
      }
      const { error } = await supabaseClient.auth.updateUser({
        password: newPassword,
        current_password: currentPassword,
        data: { must_change_password: false }
      });
      if (error) {
        showToast("Could not update password: " + error.message, "error");
        return;
      }

      currentSession.mustChangePassword = false;
      saveSession(currentSession, isSessionPersistent());
      e.target.reset();
      showToast("Your staff password has been updated!", "success");
    }

    async function resetStaffTwoFactor(userId) {
      if (!currentSession || currentSession.role !== "AD") return;
      const u = state.staffUsers.find(x => x.id === userId);
      if (!u) return;
      if (!(await appConfirm({
        title: "Reset email verification?",
        message: `Reset Email One-Time Passcode (OTP) verification for ${u.name}? They will need to verify with a new email code at their next sign-in.`,
        confirmLabel: "Reset Verification",
        tone: "warning",
        icon: "✉️"
      }))) return;
      const { error } = await supabaseClient.rpc("admin_reset_mfa", { target_id: userId });
      if (error) {
        showToast("Could not reset 2FA (run supabase-setup.sql first): " + error.message, "error");
        return;
      }
      showToast(`Email OTP verification reset for ${u.name}. They'll verify with a new email code at next sign-in.`, "success");
    }

    async function sendResetEmailById(userId, accountType) {
  if (!currentSession || currentSession.role !== "AD") return;

  const user = accountType === "STUDENT"
    ? state.studentDirectory.find(s => s.id === userId)
    : state.staffUsers.find(u => u.id === userId);

  if (!user || !user.email) {
    showToast("User email not found.", "error");
    return;
  }

  const { error } = await supabaseClient.auth.resetPasswordForEmail(user.email, {
    redirectTo: window.location.origin + window.location.pathname
  });

  if (error) {
    showToast("Could not send reset email: " + error.message, "error");
  } else {
    showToast(`If ${user.email} is eligible for recovery, the reset request was accepted. Check the email logs if it does not arrive.`, "info");
  }
}

    async function deleteStaffUser(userId) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only the Athletic Director can remove staff accounts.", "error");
        return;
      }
      const target = state.staffUsers.find(u => u.id === userId);
      if (!target) return;
      const isSelf = userId === currentSession.id;
      if (isSelf && !state.staffUsers.some(user => user.role === "AD" && user.id !== userId)) {
        showToast("Add another Athletic Director before deleting your account.", "error");
        return;
      }
      const confirmationMessage = isSelf
        ? "Delete your Athletic Director account? You will be signed out immediately. This cannot be undone."
        : `Remove ${target.name} (${target.email})? They will lose portal access.`;
      if (!(await requireAdPassword({
        title: isSelf ? "Delete your AD account?" : "Delete this staff account?",
        message: confirmationMessage,
        confirmLabel: isSelf ? "Delete My Account" : "Delete Staff Account"
      }))) return;

      if (!supabaseClient) {
        showToast("The portal cannot be reached right now; the staff account was not deleted.", "error");
        return;
      }
      const { error } = await supabaseClient.rpc("admin_delete_user", { target_id: userId });
      if (error) {
        showToast("Could not delete the staff account: " + error.message, "error");
        return;
      }
      if (isSelf) {
        logoutUser("Your Athletic Director account was deleted. You have been signed out.");
        return;
      }
      state.staffUsers = state.staffUsers.filter(u => u.id !== userId);
      persistState();
      renderStaffDirectory();
      showToast("Staff account removed.", "info");
    }

    function renderFamilyResourcesEditor() {
      const resources = state.familyResources || {};
      document.getElementById("family-registration-url").value = resources.registrationUrl || "";
      document.getElementById("family-registration-description").value = resources.registrationDescription || "";
      document.getElementById("family-fees-note").value = resources.participationFees || "";
      document.getElementById("family-official-links").value = (resources.officialLinks || [])
        .map(link => `${link.label} | ${link.url}`)
        .join("\n");
    }

    function saveFamilyResources(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can update family resources.", "error");
        return;
      }

      const registrationUrlInput = document.getElementById("family-registration-url").value.trim();
      const registrationUrl = safeExternalUrl(registrationUrlInput);
      if (!registrationUrl) {
        showToast("The admissions website must be a valid secure web address.", "error");
        return;
      }

      const parsedLinks = ProgramSettingsTools.parseResourceLinks(
        document.getElementById("family-official-links").value
      );
      if (!parsedLinks.valid) {
        showToast(parsedLinks.error, "error");
        return;
      }
      if (parsedLinks.links.length > 12) {
        showToast("Add no more than 12 official quick links.", "error");
        return;
      }

      state.familyResources = {
        registrationUrl,
        registrationDescription: document.getElementById("family-registration-description").value.trim(),
        participationFees: document.getElementById("family-fees-note").value.trim(),
        officialLinks: parsedLinks.links
      };
      persistState();
      renderFamilyResources();
      showToast("Family resources updated.", "success");
    }

    function saveTeacherMailingList(e) {
      e.preventDefault();
      const raw = document.getElementById("teacher-mailing-list-input").value;
      state.teacherMailingList = raw.split(",").map(s => s.trim()).filter(Boolean);
      persistState();
      showToast("Faculty mailing list saved!", "success");
    }

    async function subscribeScheduleAlerts(e) {
      e.preventDefault();
      const emailInput = document.getElementById("alert-sub-email");
      if (!emailInput.checkValidity()) {
        emailInput.reportValidity();
        return;
      }
      const email = emailInput.value.trim().toLowerCase();
      const restoreButton = setButtonLoading(
        e.submitter || e.target.querySelector('button[type="submit"]'),
        "Requesting confirmation..."
      );
      try {
        const result = await callScheduleAlertService({ action: "subscribe", email });
        if (!result.ok) return;
        closeModal("alert-signup-modal");
        e.target.reset();
      } finally {
        restoreButton();
      }
    }

    function openAlertSignupModal() {
      const modal = document.getElementById("alert-signup-modal");
      if (!modal.classList.contains("hidden")) return;
      alertSignupPreviousFocus = document.activeElement;
      alertSignupPreviousOverflow = document.body.style.overflow;
      alertSignupPreviousRootOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
      modal.classList.remove("hidden");
      document.addEventListener("keydown", handleAlertSignupModalKeydown);
      document.getElementById("alert-sub-email").focus({ preventScroll: true });
    }

    function openContactAdModal() {
      document.getElementById("contact-ad-modal").classList.remove("hidden");
    }

    async function renderAdminPayments() {
      const card = document.getElementById("admin-payments-card");
      const isAd = currentSession?.role === "AD";
      if (card) card.classList.toggle("hidden", !isAd);
      if (!isAd) return;
      const select = document.getElementById("payment-team-select");
      const list = document.getElementById("admin-payments-list");
      if (!select || !list) return;
      const selected = select.value;
      select.innerHTML = state.teams
        .slice()
        .sort((left, right) => left.name.localeCompare(right.name))
        .map(team => `<option value="${escapeHtml(team.id)}">${escapeHtml(team.name)} (${escapeHtml(PortalTools.formatSeason(team.season))})</option>`)
        .join("");
      if (selected && [...select.options].some(option => option.value === selected)) select.value = selected;
      if (!supabaseClient) {
        list.innerHTML = `<p class="text-xs text-slate-500">Sign in to manage payments.</p>`;
        return;
      }
      const { data, error } = await supabaseClient
        .from("csw_payment_obligations")
        .select("id,team_id,title,description,amount_cents,due_date,payment_url,active")
        .order("due_date", { ascending: true, nullsFirst: false });
      if (error) {
        list.innerHTML = `<p class="text-xs text-rose-600">Could not load payments: ${escapeHtml(error.message)}</p>`;
        return;
      }
      const rows = data || [];
      list.innerHTML = rows.length
        ? rows.map(payment => {
            const team = state.teams.find(item => item.id === payment.team_id);
            return `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div class="font-bold text-slate-800">${escapeHtml(payment.title)} · $${(Number(payment.amount_cents) / 100).toFixed(2)}</div>
                <div class="text-slate-500">${escapeHtml(team?.name || payment.team_id)}${payment.due_date ? ` · Due ${escapeHtml(payment.due_date)}` : ""}${payment.description ? ` · ${escapeHtml(payment.description)}` : ""}</div>
              </div>
              <button type="button" onclick="deletePaymentObligation('${escapeHtml(payment.id)}')" class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-bold hover:bg-rose-100">Delete</button>
            </div>`;
          }).join("")
        : `<p class="text-xs text-slate-500">No payment obligations posted yet.</p>`;
    }

    async function addPaymentObligation(event) {
      event.preventDefault();
      if (!supabaseClient || currentSession?.role !== "AD") return;
      const teamId = document.getElementById("payment-team-select")?.value || "";
      const title = document.getElementById("payment-title")?.value.trim() || "";
      const amount = Number(document.getElementById("payment-amount")?.value || 0);
      const dueDate = document.getElementById("payment-due-date")?.value || null;
      const paymentUrl = document.getElementById("payment-url")?.value.trim() || "";
      const description = document.getElementById("payment-description")?.value.trim() || "";
      if (!teamId || !title || !Number.isFinite(amount)) {
        showToast("Choose a program, add a fee title, and enter an amount.", "error");
        return;
      }
      const { error } = await supabaseClient.from("csw_payment_obligations").insert({
        team_id: teamId,
        title,
        description,
        amount_cents: Math.round(amount * 100),
        due_date: dueDate,
        payment_url: paymentUrl,
        active: true,
        created_by: currentSession.id
      });
      if (error) {
        showToast("Could not add the payment: " + error.message, "error");
        return;
      }
      event.target.reset();
      showToast("Payment added for parents.", "success");
      await renderAdminPayments();
    }

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("online", () => flushAttendanceQueue());
    }

    async function deletePaymentObligation(paymentId) {
      if (!supabaseClient || !paymentId) return;
      const confirmed = await appConfirm({
        title: "Delete payment?",
        message: "Remove this payment obligation from the family portal?",
        confirmLabel: "Delete payment"
      });
      if (!confirmed) return;
      const { error } = await supabaseClient.from("csw_payment_obligations").delete().eq("id", paymentId);
      if (error) {
        showToast("Could not delete the payment: " + error.message, "error");
        return;
      }
      showToast("Payment removed.", "success");
      await renderAdminPayments();
    }
