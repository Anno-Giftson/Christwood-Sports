    function escapeHtml(str) {
      if (str === null || str === undefined) return "";
      return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
    }

    function safePublicMediaUrl(value) {
      try {
        const url = new URL(String(value || ""));
        const projectOrigin = new URL(SUPABASE_DEFAULT.url).origin;
        if (url.protocol === "https:" && url.origin === projectOrigin &&
            (url.pathname.startsWith("/storage/v1/object/public/team-photos/") ||
             url.pathname.startsWith("/storage/v1/object/public/staff-avatars/"))) {
          return url.href;
        }
        if (typeof isCloudinaryMediaUrl === "function" && isCloudinaryMediaUrl(url.href)) {
          return url.href;
        }
        return "";
      } catch {
        return "";
      }
    }

    function getTeamProgramSettings(teamId) {
      return teamProgramSettings.get(teamId) || {
        classification: "",
        teamLevel: "",
        practiceLocations: "",
        tryoutDetails: "",
        resourceLinks: ""
      };
    }

    const LEGACY_SCHOOL_SETTINGS = {
      conferenceName: "Diamond State Conference",
      divisionName: "Division I"
    };
    const LEGACY_TEAM_SENTINELS = new Set([
      "fall-xc-b", "fall-xc-g", "fall-fh", "fall-fb", "fall-soc-b", "fall-soc-g",
      "win-itf-b", "win-itf-g", "win-swim-b", "win-swim-g", "win-wrest",
      "spr-base", "spr-lax-b", "spr-lax-g", "spr-soft", "spr-ten-b", "spr-ten-g",
      "spr-otf-b", "spr-otf-g"
    ]);
    const CHRISTWOOD_TEAM_IDS = new Set(DEFAULT_TEAMS.map(team => team.id));
    const LEGACY_TEAM_NAME_PATTERN = /Cross Country|Field Hockey|Wrestling|Baseball|Softball|Lacrosse|Swimming|Diving|Cheerleading|Marching Band|Crew|Soccer|Indoor Track|Outdoor Track|Tennis/i;
    const LEGACY_SCHOOL_BRAND_PATTERN = /Charter School of Wilmington|\bCSW\b|Diamond State|Wilmington|Delaware/i;

    function normalizeSchoolSettings(settings = {}) {
      const seasonEndDates = settings.seasonEndDates && typeof settings.seasonEndDates === "object" && !Array.isArray(settings.seasonEndDates)
        ? { ...settings.seasonEndDates } : {};
      return {
        conferenceName: settings.conferenceName && settings.conferenceName !== LEGACY_SCHOOL_SETTINGS.conferenceName
          ? settings.conferenceName : DEFAULT_SCHOOL_SETTINGS.conferenceName,
        divisionName: settings.divisionName && settings.divisionName !== LEGACY_SCHOOL_SETTINGS.divisionName
          ? settings.divisionName : DEFAULT_SCHOOL_SETTINGS.divisionName,
        attendanceUnmarkedStatus: ["Present", "Tardy", "Excused", "Absent"].includes(settings.attendanceUnmarkedStatus)
          ? settings.attendanceUnmarkedStatus : DEFAULT_SCHOOL_SETTINGS.attendanceUnmarkedStatus,
        recruitingDefaultVisibility: ["admins", "staff", "student", "recruiters", "all"].includes(settings.recruitingDefaultVisibility)
          ? settings.recruitingDefaultVisibility : DEFAULT_SCHOOL_SETTINGS.recruitingDefaultVisibility,
        schoolYearStart: /^\d{4}-\d{2}-\d{2}$/.test(String(settings.schoolYearStart || "")) ? String(settings.schoolYearStart) : "",
        schoolYearEnd: /^\d{4}-\d{2}-\d{2}$/.test(String(settings.schoolYearEnd || "")) ? String(settings.schoolYearEnd) : "",
        seasonEndDates,
        seasonRolloverSettings: typeof PortalTools !== "undefined" && typeof PortalTools.normalizeSeasonRolloverSettings === "function"
          ? PortalTools.normalizeSeasonRolloverSettings(settings.seasonRolloverSettings)
          : {},
        automationTimeZone: String(settings.automationTimeZone || "Asia/Kolkata").trim(),
        automationEnabled: settings.automationEnabled === true,
        autoArchiveSports: settings.autoArchiveSports !== false,
        autoPromoteStudents: settings.autoPromoteStudents !== false,
        lastPromotionAcademicYear: String(settings.lastPromotionAcademicYear || ""),
        archivedSeasonKeys: Array.isArray(settings.archivedSeasonKeys) ? settings.archivedSeasonKeys : [],
        lastAutomationRunAt: String(settings.lastAutomationRunAt || "")
      };
    }

    function isLegacyCatalog(teams) {
      const list = Array.isArray(teams) ? teams : [];
      return list.some(team =>
        LEGACY_TEAM_SENTINELS.has(team?.id) ||
        LEGACY_TEAM_NAME_PATTERN.test(String(team?.name || ""))
      );
    }

    const SEASON_NAME_ALIASES = Object.freeze({
      "Season 1": "Fall",
      "Season 2": "Winter",
      "Season 3": "Spring"
    });

    function getSeasonList() {
      return (state.seasons || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }

    function findSeasonById(id) {
      return (state.seasons || []).find(season => season.id === id) || null;
    }

    function findSeasonByName(name) {
      const target = String(name || "").trim().toLowerCase();
      if (!target) return null;
      return (state.seasons || []).find(season => String(season.name || "").trim().toLowerCase() === target) || null;
    }

    function resolveTeamSeason(team) {
      if (!team) return null;
      if (team.seasonId) {
        const byId = findSeasonById(team.seasonId);
        if (byId) return byId;
      }
      const direct = findSeasonByName(team.season);
      if (direct) return direct;
      const alias = SEASON_NAME_ALIASES[String(team.season || "").trim()];
      return alias ? findSeasonByName(alias) : null;
    }

    function seasonLabel(seasonOrName) {
      const season = seasonOrName && typeof seasonOrName === "object"
        ? seasonOrName
        : findSeasonByName(seasonOrName);
      const name = season?.name || String(seasonOrName || "");
      return (typeof PortalTools !== "undefined" && PortalTools.formatSeason(name)) || name;
    }

    function normalizeSeasonState() {
      const source = Array.isArray(state.seasons) && state.seasons.length ? state.seasons : DEFAULT_SEASONS;
      const seenIds = new Set();
      const seasons = [];
      source.forEach((entry, index) => {
        if (!entry || typeof entry !== "object") return;
        const name = String(entry.name || "").trim().slice(0, 80);
        if (!name) return;
        let id = String(entry.id || "").trim();
        if (!id || seenIds.has(id)) id = `season-${index + 1}`;
        while (seenIds.has(id)) id = `${id}-${index + 1}`;
        seenIds.add(id);
        seasons.push({
          id,
          name,
          order: Number.isFinite(Number(entry.order)) ? Number(entry.order) : index
        });
      });
      state.seasons = seasons
        .sort((a, b) => a.order - b.order)
        .map((season, index) => ({ ...season, order: index }));
      if (!state.seasons.length) state.seasons = JSON.parse(JSON.stringify(DEFAULT_SEASONS));

      state.teams = (state.teams || []).map(team => {
        const season = resolveTeamSeason(team);
        return season ? { ...team, seasonId: season.id, season: season.name } : team;
      });

      const knownNames = new Set(state.seasons.map(season => season.name));
      state.teams.forEach(team => {
        const name = String(team.season || "").trim();
        if (!name || knownNames.has(name)) return;
        const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "custom";
        let id = `season-${base}`;
        let suffix = 2;
        while (state.seasons.some(season => season.id === id)) id = `season-${base}-${suffix++}`;
        state.seasons.push({ id, name, order: state.seasons.length });
        knownNames.add(name);
        team.seasonId = id;
      });
    }

    const AUTOMATION_TIME_ZONE_FALLBACKS = [
      "UTC", "Asia/Kolkata", "Asia/Dubai", "Europe/London", "America/New_York",
      "America/Chicago", "America/Denver", "America/Los_Angeles", "Australia/Sydney"
    ];

    function browserAutomationTimeZone() {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      } catch {
        return "";
      }
    }

    function automationTimeZoneOptions(selected) {
      const zones = new Set(AUTOMATION_TIME_ZONE_FALLBACKS);
      if (selected) zones.add(selected);
      const browserZone = browserAutomationTimeZone();
      if (browserZone) zones.add(browserZone);
      return [...zones].sort((left, right) => left.localeCompare(right));
    }

    function renderSeasonRolloverFields(settings) {
      const host = document.getElementById("season-rollover-fields");
      if (!host) return;
      const seasons = Array.isArray(state.seasons) ? state.seasons : [];
      const monthNames = typeof PortalTools !== "undefined" && Array.isArray(PortalTools.MONTH_NAMES)
        ? PortalTools.MONTH_NAMES
        : ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      host.innerHTML = seasons.length
        ? seasons.map(season => {
            const saved = settings.seasonRolloverSettings?.[season.id] || settings.seasonRolloverSettings?.[season.name] || {};
            const enabled = saved.enabled === true;
            const month = Number(saved.month) || "";
            const day = Number(saved.day) || "";
            const time = saved.time || "18:00";
            return `<div data-season-rollover-season="${escapeHtml(season.id)}" class="rounded-xl border border-slate-200 bg-white p-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="text-sm font-bold text-slate-800">${escapeHtml(season.name || season.id)}</div>
                  <div class="text-[11px] text-slate-500">The season ends on this month and day each year.</div>
                </div>
                <label class="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input type="checkbox" data-season-rollover-enabled class="rounded" ${enabled ? "checked" : ""} />
                  Automatic rollover
                </label>
              </div>
              <div class="grid gap-2 sm:grid-cols-3 mt-3">
                <label class="block text-[10px] font-bold uppercase text-slate-600">Month
                  <select data-season-rollover-month class="mt-1 block w-full px-2 py-2 rounded-lg border border-slate-300 bg-white text-xs font-normal">
                    <option value="">Choose month</option>
                    ${monthNames.map((name, index) => `<option value="${index + 1}" ${month === index + 1 ? "selected" : ""}>${escapeHtml(name)}</option>`).join("")}
                  </select>
                </label>
                <label class="block text-[10px] font-bold uppercase text-slate-600">Day
                  <input data-season-rollover-day type="number" min="1" max="31" value="${month ? escapeHtml(day) : ""}" placeholder="15" class="mt-1 block w-full px-2 py-2 rounded-lg border border-slate-300 text-xs font-normal" />
                </label>
                <label class="block text-[10px] font-bold uppercase text-slate-600">Time
                  <input data-season-rollover-time type="time" value="${escapeHtml(time)}" class="mt-1 block w-full px-2 py-2 rounded-lg border border-slate-300 text-xs font-normal" />
                </label>
              </div>
            </div>`;
          }).join("")
        : `<p class="text-[11px] text-slate-500">Add seasons first, then set their rollover schedules.</p>`;
    }

    function renderSchoolIdentity() {
      const settings = normalizeSchoolSettings(schoolSettings);
      const conference = settings.conferenceName;
      const division = settings.divisionName;
      const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
      };
      ["school-conference-label", "school-conference-hero-label", "school-conference-stat-label",
        "school-conference-records-label", "school-conference-footer-label"].forEach(id => setText(id, conference));
      setText("school-division-label", division);

      const card = document.getElementById("school-settings-card");
      if (card) card.classList.toggle("hidden", currentSession?.role !== "AD");
      const setValue = (id, value) => {
        const input = document.getElementById(id);
        if (input && document.activeElement !== input) input.value = value || "";
      };
      setValue("edit-school-conference", conference);
      setValue("edit-school-division", division);
      setValue("edit-school-year-start", settings.schoolYearStart);
      setValue("edit-school-year-end", settings.schoolYearEnd);
      const recruitingVisibility = document.getElementById("edit-recruiting-visibility");
      if (recruitingVisibility) recruitingVisibility.value = settings.recruitingDefaultVisibility;
      const timezoneSelect = document.getElementById("edit-automation-timezone");
      if (timezoneSelect) {
        const selectedZone = settings.automationTimeZone || browserAutomationTimeZone() || "Asia/Kolkata";
        const zones = automationTimeZoneOptions(selectedZone);
        timezoneSelect.innerHTML = zones.map(zone => `<option value="${escapeHtml(zone)}">${escapeHtml(zone)}</option>`).join("");
        timezoneSelect.value = zones.includes(selectedZone) ? selectedZone : zones[0];
      }
      const enabled = document.getElementById("edit-automation-enabled");
      if (enabled) enabled.checked = settings.automationEnabled;
      const archive = document.getElementById("edit-auto-archive");
      if (archive) archive.checked = settings.autoArchiveSports;
      const promote = document.getElementById("edit-auto-promote");
      if (promote) promote.checked = settings.autoPromoteStudents;
      renderSeasonRolloverFields(settings);
      const status = document.getElementById("school-automation-status");
      if (status) {
        status.textContent = settings.lastAutomationRunAt
          ? `Last automation run: ${new Date(settings.lastAutomationRunAt).toLocaleString()} · times use ${settings.automationTimeZone}${settings.lastPromotionAcademicYear ? ` · last promotion year ${settings.lastPromotionAcademicYear}` : ""}`
          : `Automation has not run yet. Times use ${settings.automationTimeZone}.`;
      }
    }

    async function loadSchoolSettings() {
      if (!supabaseClient) return false;
      const columns = "conference_name, division_name, attendance_unmarked_status, recruiting_default_visibility, school_year_start, school_year_end, season_end_dates, season_rollover_settings, automation_timezone, automation_enabled, auto_archive_sports, auto_promote_students, last_promotion_academic_year, archived_season_keys, last_automation_run_at";
      const legacyColumns = columns.replace("recruiting_default_visibility, ", "");
      let { data, error } = await supabaseClient
        .from("csw_school_settings")
        .select(columns)
        .eq("id", "primary")
        .maybeSingle();
      if (error && /recruiting_default_visibility/.test(error.message || "")) {
        ({ data, error } = await supabaseClient
          .from("csw_school_settings")
          .select(legacyColumns)
          .eq("id", "primary")
          .maybeSingle());
      }
      if (error) {
        console.error("Could not load school settings:", error.message);
        return false;
      }
      if (data) {
        schoolSettings = normalizeSchoolSettings({
          conferenceName: data.conference_name,
          divisionName: data.division_name,
          attendanceUnmarkedStatus: data.attendance_unmarked_status,
          recruitingDefaultVisibility: data.recruiting_default_visibility,
          schoolYearStart: data.school_year_start,
          schoolYearEnd: data.school_year_end,
          seasonEndDates: data.season_end_dates,
          seasonRolloverSettings: data.season_rollover_settings,
          automationTimeZone: data.automation_timezone,
          automationEnabled: data.automation_enabled,
          autoArchiveSports: data.auto_archive_sports,
          autoPromoteStudents: data.auto_promote_students,
          lastPromotionAcademicYear: data.last_promotion_academic_year,
          archivedSeasonKeys: data.archived_season_keys,
          lastAutomationRunAt: data.last_automation_run_at
        });
      }
      renderSchoolIdentity();
      if (currentSession?.role === "AD" && schoolSettings.automationEnabled) {
        window.setTimeout(() => {
          if (schoolSettings.automationEnabled) void runSchoolAutomation({ silent: true });
        }, 1500);
      }
      return true;
    }

    let schoolAutomationPromise = null;
    async function runSchoolAutomation(options = {}) {
      if (!supabaseClient) {
        if (!options.silent) showToast("The cloud connection is unavailable; automation did not run.", "error");
        return null;
      }
      if (currentSession?.role !== "AD") {
        if (!options.silent) showToast("Only an Athletic Director can run school automation.", "error");
        return null;
      }
      if (schoolAutomationPromise) return schoolAutomationPromise;
      schoolAutomationPromise = (async () => {
        try {
          const { data, error } = await supabaseClient.rpc("csw_run_school_automation", { p_force: options.force === true });
          if (error) throw error;
          const promoted = Number(data?.promoted || 0);
          const archived = Array.isArray(data?.archived) ? data.archived : [];
          if (promoted || archived.length) {
            showToast(`School automation ran: ${promoted} student(s) promoted, ${archived.length} season(s) archived.`, "success");
            if (!options.noReload) window.setTimeout(() => window.location.reload(), 1500);
          } else if (!options.silent) {
            showToast("No school automation actions are due right now.", "info");
          }
          return data;
        } catch (error) {
          console.error("School automation failed:", error);
          if (!options.silent) showToast("School automation failed: " + error.message, "error");
          return null;
        }
      })();
      try {
        return await schoolAutomationPromise;
      } finally {
        schoolAutomationPromise = null;
      }
    }

    let practiceOperationsLoadedKey = null;
    let practiceOperationsLoadingKey = null;
    let practiceOperationsLoadPromise = null;
    let practiceOperationsLoadRequest = 0;
    let gameScheduleLoadRequest = 0;
    let appLoadingTaskCount = 0;
    let appLoadingTimer = null;

    function beginAppLoading() {
      let finished = false;
      appLoadingTaskCount += 1;
      if (appLoadingTaskCount === 1) {
        appLoadingTimer = setTimeout(() => {
          if (appLoadingTaskCount > 0) {
            document.getElementById("app-loading-indicator")?.classList.remove("hidden");
          }
        }, 400);
      }

      return () => {
        if (finished) return;
        finished = true;
        appLoadingTaskCount -= 1;
        if (appLoadingTaskCount > 0) return;

        appLoadingTaskCount = 0;
        clearTimeout(appLoadingTimer);
        appLoadingTimer = null;
        document.getElementById("app-loading-indicator")?.classList.add("hidden");
      };
    }

    async function loadGameSchedule(isAuthenticated = Boolean(currentSession)) {
      if (!supabaseClient) return false;
      const requestId = ++gameScheduleLoadRequest;
      const { data, error } = await supabaseClient.rpc("get_csw_public_games");
      if (error) {
        console.error("Could not load the game schedule:", error.message);
        if (currentSession && ["AD", "COACH"].includes(currentSession.role)) {
          showToast("The schedule could not load. Check the game schedule migration and access.", "error");
        }
        return false;
      }

      let privateTravel = [];
      if (isAuthenticated) {
        const { data: travelData, error: travelError } = await supabaseClient.rpc("get_csw_private_game_travel");
        if (travelError) {
          console.error("Could not load private game travel details:", travelError.message);
          if (currentSession && ["AD", "COACH"].includes(currentSession.role)) {
            showToast("Private travel details could not load. Check your team access.", "error");
          }
        } else {
          privateTravel = travelData || [];
        }
      }

      if (requestId !== gameScheduleLoadRequest) return false;
      const travelByGameId = new Map(privateTravel.map(game => [String(game.id), game]));
      const activeTeamIds = new Set((state.teams || []).map(team => team.id));
      const supervisedTeamIds = currentSession?.role === "SUPERVISOR" || currentSession?.supervisorActive
        ? new Set(currentSession.assignedTeamIds || [])
        : null;
      const visibleTeamIds = supervisedTeamIds?.size ? supervisedTeamIds : activeTeamIds;
      state.games = (data || []).filter(game => visibleTeamIds.has(game.teamId)).map(game => {
        const travel = travelByGameId.get(String(game.id));
        return {
          ...game,
          date: game.date ? String(game.date).split("T")[0] : "",
          time: game.time || "",
          homeAway: game.homeAway || "Home",
          location: game.location || "",
          status: game.status || "Upcoming",
          busTime: travel?.busTime || "",
          busNum: travel?.busNum || "",
          level: game.level || "Varsity",
          participants: Array.isArray(game.participants) ? game.participants : []
        };
      });
      return true;
    }

    async function loadPracticeOperations(force = false) {
      if (!supabaseClient) return false;
      const userKey = currentSession?.id || "public";
      if (!force && practiceOperationsLoadedKey === userKey) return true;
      if (!force && practiceOperationsLoadingKey === userKey) return practiceOperationsLoadPromise;
      if (force) practiceOperationsLoadedKey = null;

      practiceOperationsLoadingKey = userKey;
      const finishLoading = beginAppLoading();
      const requestId = ++practiceOperationsLoadRequest;
      practiceOperationsLoadPromise = (async () => {
        const { data, error } = await supabaseClient
          .from("csw_practices")
          .select("id,team_id,practice_date,practice_time,location")
          .order("practice_date", { ascending: true });
        if (error) {
          console.error("Could not load the practice schedule:", error.message);
          if (currentSession && ["AD", "COACH"].includes(currentSession.role)) {
            showToast("Practice data could not load. Check the practice/attendance migration and staff access.", "error");
          }
          return false;
        }

        const activeTeamIds = new Set((state.teams || []).map(team => team.id));
        const practices = (data || []).filter(row => activeTeamIds.has(row.team_id)).map(row => ({
          id: row.id,
          teamId: row.team_id,
          date: row.practice_date,
          time: row.practice_time || "",
          location: row.location || "",
          attendance: {}
        }));

        const supervisorAttendance = (currentSession?.role === "SUPERVISOR" || currentSession?.supervisorActive)
          && currentSession?.supervisorFeatures?.includes("attendance_mode");
        if (currentSession && (["AD", "COACH"].includes(currentSession.role) || supervisorAttendance)) {
          const teamIds = currentSession.role === "AD" ? state.teams.map(team => team.id) : getCoachTeamIds(currentSession);
          if (teamIds.length) {
            const { data: attendance, error: attendanceError } = await supabaseClient
              .from("csw_practice_attendance")
              .select("practice_id,team_id,student_email,status")
              .in("team_id", teamIds);
            if (attendanceError) {
              console.error("Could not load practice attendance:", attendanceError.message);
              showToast("Attendance could not load. Check staff access and the practice/attendance migration.", "error");
              return false;
            }
            const practicesById = new Map(practices.map(practice => [practice.id, practice]));
            (attendance || []).forEach(row => {
              const practice = practicesById.get(row.practice_id);
              if (!practice || practice.teamId !== row.team_id) return;
              practice.attendance[row.student_email.toLowerCase()] = row.status;
            });
          }
        }

        if (requestId !== practiceOperationsLoadRequest || userKey !== (currentSession?.id || "public")) return false;
        state.practices = practices;
        practiceOperationsLoadedKey = userKey;
        renderPublicPortal();
        if (currentSession && !document.getElementById("admin-view").classList.contains("hidden")) {
          renderAdminPractices();
          renderAttendanceSummary();
        }
        return true;
      })().finally(() => {
        if (requestId === practiceOperationsLoadRequest) {
          practiceOperationsLoadingKey = null;
          practiceOperationsLoadPromise = null;
        }
        finishLoading();
      });
      return practiceOperationsLoadPromise;
    }

    async function loadTeamProgramSettings() {
      if (!supabaseClient) return false;
      const { data, error } = await supabaseClient
        .from("csw_team_program_settings")
        .select("team_id, classification, team_level, practice_locations, tryout_details, resource_links");
      if (error) {
        console.error("Could not load public program settings:", error.message);
        if (currentSession && ["AD", "COACH"].includes(currentSession.role)) {
          showToast("Public program details could not load. Check the program-settings migration and staff access.", "error");
        }
        teamProgramSettings = new Map();
        return false;
      }

      teamProgramSettings = new Map((data || []).map(row => [row.team_id, {
        classification: row.classification || "",
        teamLevel: row.team_level || "",
        practiceLocations: row.practice_locations || "",
        tryoutDetails: row.tryout_details || "",
        resourceLinks: row.resource_links || ""
      }]));
      return true;
    }

    function sanitizeArchivedSports(archives) {
      return archives.map(archive => ({
        id: archive.id,
        academicYear: archive.academicYear,
        season: archive.season,
        archivedAt: archive.archivedAt,
        teams: (archive.teams || []).map(team => getArchivedTeamSnapshot(team)),
        games: (archive.games || []).map(game => ({
          id: game.id,
          teamId: game.teamId,
          opponent: game.opponent || "",
          date: game.date || "",
          time: game.time || "",
          homeAway: game.homeAway || "Home",
          location: game.location || "",
          status: game.status || "Final",
          cswScore: game.cswScore ?? null,
          oppScore: game.oppScore ?? null,
          busTime: game.busTime || "",
          busNum: game.busNum || ""
        })),
        practices: (archive.practices || []).map(practice => ({
          id: practice.id,
          teamId: practice.teamId,
          date: practice.date || "",
          time: practice.time || "",
          location: practice.location || ""
        })),
        teamPhotos: (archive.teamPhotos || []).filter(photo => safePublicMediaUrl(photo.url)).map(photo => ({
          id: photo.id,
          teamId: photo.teamId,
          url: safePublicMediaUrl(photo.url),
          caption: photo.caption || "",
          mediaType: photo.mediaType || "image"
        })),
        teamForms: (archive.teamForms || []).filter(form => !form.audience || form.audience === "PUBLIC").map(form => ({
          id: form.id,
          teamId: form.teamId,
          title: form.title || "",
          description: form.description || "",
          submissionLimit: Number(form.submissionLimit) || 0,
          questions: (form.questions || []).map(question => typeof question === "string" ? question : question.label || "")
        })),
        announcements: (archive.announcements || []).map(item => ({
          id: item.id,
          teamId: item.teamId,
          title: item.title || "",
          tag: item.tag || "",
          date: item.date || "",
          body: item.body || "",
          linkUrl: safeExternalUrl(item.linkUrl),
          linkText: item.linkText || "",
          expiresAt: item.expiresAt || "",
          mediaUrl: safePublicMediaUrl(item.mediaUrl),
          mediaType: item.mediaType || ""
        }))
      }));
    }

    function safeExternalUrl(value) {
      try {
        const url = new URL(String(value || ""));
        if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return "";
        return url.href;
      } catch {
        return "";
      }
    }

    function safeEmailAddress(value) {
      const email = String(value || "").trim();
      return email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
    }

    function isAnnouncementExpired(announcement, now = new Date()) {
      const expiry = String(announcement?.expiresAt || "");
      if (!expiry) return false;
      const endOfExpiryDate = new Date(/^\d{4}-\d{2}-\d{2}$/.test(expiry) ? `${expiry}T23:59:59` : expiry);
      return !Number.isNaN(endOfExpiryDate.getTime()) && endOfExpiryDate < now;
    }

    function isAnnouncementScheduled(announcement, now = new Date()) {
      const publishAt = String(announcement?.publishAt || "");
      if (!publishAt) return false;
      const publishDate = new Date(publishAt);
      return !Number.isNaN(publishDate.getTime()) && publishDate > now;
    }

    function announcementAudienceMatches(announcement, session = currentSession) {
      const roles = Array.isArray(announcement?.audienceRoles) ? announcement.audienceRoles : [];
      if (!roles.length) return true;
      if (!session) return roles.includes("PUBLIC") || roles.includes("ALL");
      const roleKeys = session.role === "STUDENT"
        ? ["STUDENTS"]
        : session.role === "PARENT"
          ? ["PARENTS"]
          : session.role === "COACH"
            ? ["COACHES", "STAFF"]
            : session.role === "AD"
              ? ["ADMINS", "STAFF"]
              : ["AD", "NURSE", "SUPERVISOR"].includes(session.role) ? ["STAFF"] : [];
      return roles.includes("PUBLIC") || roles.includes("ALL") || roleKeys.some(role => roles.includes(role));
    }

    function announcementGradeMatches(announcement, session = currentSession) {
      const grades = Array.isArray(announcement?.audienceGrades) ? announcement.audienceGrades : [];
      if (!grades.length) return true;
      if (!session || session.role !== "STUDENT") return true;
      return grades.map(String).includes(String(session.grade || ""));
    }

    function isAnnouncementVisibleToSession(announcement, session = currentSession, now = new Date()) {
      return !isAnnouncementExpired(announcement, now) &&
        !isAnnouncementScheduled(announcement, now) &&
        announcementAudienceMatches(announcement, session) &&
        announcementGradeMatches(announcement, session);
    }

    function getUploadMediaType(file) {
      const allowedTypes = new Set([
        "image/avif", "image/gif", "image/jpeg", "image/png", "image/webp",
        "video/mp4", "video/ogg", "video/quicktime", "video/webm"
      ]);
      if (!file || !allowedTypes.has((file.type || "").toLowerCase())) return "";
      if (file.size <= 0 || file.size > 50 * 1024 * 1024) return "";
      return file.type.toLowerCase();
    }

    function getChatMediaChannelKey(channelId) {
      const bytes = new TextEncoder().encode(channelId);
      const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
      return "c_" + btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    }

    function getCoachTeamIds(user) {
      if (!user) return [];
      if (user.role === "AD") return state.teams.map(t => t.id);
      const ids = new Set();
      if (Array.isArray(user.assignedTeamIds)) user.assignedTeamIds.filter(Boolean).forEach(id => ids.add(id));
      if (user.assignedTeamId) ids.add(user.assignedTeamId);
      if (user.teamId) ids.add(user.teamId);
      return [...ids];
    }

    function canStaffManageTeam(user, teamId) {
      if (!user) return false;
      if (user.role === "AD") return true;
      if (user.preview === true && window.cswPreviewState?.active && String(window.cswPreviewState.teamId) === String(teamId)) {
        return true;
      }
      return getCoachTeamIds(user).map(String).includes(String(teamId));
    }

    function getStudentTeamIds(email) {
      const lower = String(email || "").toLowerCase();
      const rosterTeamIds = (state.teams || [])
        .filter(team => (team.roster || []).some(player => String(player.email || "").toLowerCase() === lower))
        .map(team => team.id);
      if (currentSession?.role === "STUDENT") {
        const scopedTeamIds = Array.isArray(state.studentTeamIds) ? state.studentTeamIds : [];
        return [...new Set([...scopedTeamIds, ...rosterTeamIds])];
      }
      return rosterTeamIds;
    }

    function canViewGameTravelDetails(game) {
      if (!currentSession || !game) return false;
      if (currentSession.role === "AD") return true;
      if (currentSession.role === "COACH") return canStaffManageTeam(currentSession, game.teamId);
      if (currentSession.role === "PARENT") {
        return Array.isArray(state.parentTeamIds) && state.parentTeamIds.includes(game.teamId);
      }
      return currentSession.role === "STUDENT" && getStudentTeamIds(currentSession.email).includes(game.teamId);
    }

    function showToast(message, type = "info") {
      const container = document.getElementById("toast-container");
      const el = document.createElement("div");
      const palette = type === "error"
        ? "bg-rose-600 text-white border-rose-700"
        : type === "success"
          ? "bg-emerald-600 text-white border-emerald-700"
          : "bg-christwood-blue text-white border-christwood-royal";
      el.className = `pointer-events-auto px-4 py-3 rounded-xl border shadow-lg text-xs sm:text-sm font-semibold transition-all duration-300 ${palette}`;
      el.textContent = message;
      container.appendChild(el);
      setTimeout(() => {
        el.style.opacity = "0";
        setTimeout(() => el.remove(), 300);
      }, 3600);
    }

    function closeModal(id) {
      const modal = document.getElementById(id);
      const wasOpen = modal && !modal.classList.contains("hidden");
      modal?.classList.add("hidden");
      if (id === "alert-signup-modal") {
        if (!wasOpen) return;
        document.removeEventListener("keydown", handleAlertSignupModalKeydown);
        document.body.style.overflow = alertSignupPreviousOverflow;
        document.documentElement.style.overflow = alertSignupPreviousRootOverflow;
        if (alertSignupPreviousFocus?.isConnected) {
          alertSignupPreviousFocus.focus({ preventScroll: true });
        }
        alertSignupPreviousFocus = null;
        alertSignupPreviousOverflow = "";
        alertSignupPreviousRootOverflow = "";
      }
    }

    function openLegalDocument(documentType) {
      if (!["terms", "privacy"].includes(documentType)) return;
      const dialog = document.getElementById("legal-document-dialog");
      const title = document.getElementById("legal-document-title");
      if (!dialog || !title) return;

      const wasOpen = dialog.open;
      title.textContent = documentType === "terms" ? "Terms of Service" : "Privacy Policy";
      dialog.querySelectorAll("[data-legal-document-content]").forEach(section => {
        section.classList.toggle("hidden", section.dataset.legalDocumentContent !== documentType);
      });
      dialog.querySelectorAll("[data-legal-document]").forEach(button => {
        button.setAttribute("aria-pressed", String(button.dataset.legalDocument === documentType));
      });
      dialog.scrollTop = 0;
      if (!wasOpen) {
        dialog.showModal();
        document.getElementById("legal-document-close")?.focus();
      }
    }

    function closeLegalDocument() {
      const dialog = document.getElementById("legal-document-dialog");
      if (dialog?.open) dialog.close();
    }

    function initializePrivacyStorageNotice() {
      const notice = document.getElementById("privacy-storage-notice");
      if (!notice) return;
      try {
        if (localStorage.getItem("csw_privacy_storage_notice_dismissed_v1") === "true") return;
      } catch (error) {
        console.warn("Could not read the privacy notice preference:", error);
      }
      notice.classList.replace("hidden", "flex");
    }

    function dismissPrivacyStorageNotice() {
      const notice = document.getElementById("privacy-storage-notice");
      notice?.classList.replace("flex", "hidden");
      try {
        localStorage.setItem("csw_privacy_storage_notice_dismissed_v1", "true");
      } catch (error) {
        console.warn("Could not save the privacy notice preference:", error);
      }
    }

    function handleAlertSignupModalKeydown(event) {
      const modal = document.getElementById("alert-signup-modal");
      if (!modal || modal.classList.contains("hidden")) return;
      if (event.key === "Escape") {
        closeModal("alert-signup-modal");
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = [...modal.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      )].filter(element => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    function handleDynamicUiAction(event) {
      if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
      if (event.type === "keydown" && ["BUTTON", "A"].includes(event.target?.tagName)) return;
      const eventAttr = event.type === "submit" ? "uiSubmit" : "uiAction";
      const target = event.target instanceof Element
        ? event.target.closest(`[data-${eventAttr.replace(/[A-Z]/g, c => "-" + c.toLowerCase())}]`)
        : null;
      if (!target) return;
      if (event.type !== "submit") {
        if (target.dataset.uiEvent) {
          if (target.dataset.uiEvent !== event.type) return;
        } else if (event.type !== "click" && event.type !== "keydown") {
          return;
        }
      }
      if (event.type === "submit") event.preventDefault();
      if (event.type === "keydown") event.preventDefault();

      const action = target.dataset.uiAction || target.dataset.uiSubmit;
      const id = target.dataset.userId;
      let result;
      try {
        switch (action) {
          case "openTeamChatDirect": result = openTeamChatDirect(target.dataset.teamId); break;
          case "openSportPage": result = openSportPage(target.dataset.teamId); break;
          case "openCustomPage": result = openCustomPage(target.dataset.pageSlug); break;
          case "editCustomPage": result = openPageBuilder(target.dataset.pageId); break;
          case "previewCustomPage": result = previewCustomPage(target.dataset.pageId); break;
          case "toggleCustomPageStatus": result = toggleCustomPageStatus(target.dataset.pageId); break;
          case "deleteCustomPage": result = deleteCustomPage(target.dataset.pageId); break;
          case "openPageSubmissions": result = openPageSubmissions(target.dataset.pageId); break;
          case "pageBuilderAction": result = handlePageBuilderAction(target, event); break;
          case "submitCustomPageForm": result = submitCustomPageForm(event, target); break;
          case "toggleFavoriteTeam": result = toggleFavoriteTeam(target.dataset.teamId); break;
          case "selectGlobalSearchResult":
            result = selectGlobalSearchResult(target.dataset.resultType, target.dataset.resultId, target.dataset.teamId);
            break;
          case "toggleAnnouncementPin": result = toggleAnnouncementPin(target.dataset.announcementId); break;
          case "createPageFromAnnouncement": result = createPageFromAnnouncement(target.dataset.announcementId); break;
          case "selectChatSearchResult":
            result = selectChatSearchResult(target.dataset.channelId, target.dataset.messageId);
            break;
          case "archiveSingleSport": result = archiveSingleSport(target.dataset.teamId); break;
          case "createClassExcusal": result = createClassExcusal(event); break;
          case "createCustomChatGroup": result = createCustomChatGroup(event); break;
          case "saveGroupSettings": result = saveGroupSettings(event); break;
          case "startDirectMessage": result = startDirectMessage(event); break;
          case "deleteActiveCustomGroup": result = deleteActiveCustomGroup(); break;
          case "openMediaLightbox":
            result = openMediaLightbox(target.dataset.mediaUrl, target.dataset.mediaType, target.dataset.mediaCaption);
            break;
          case "openStorageChatMedia":
            result = openPrivateChatMedia(target.dataset.storagePath, target.dataset.mediaType);
            break;
          case "deleteTeamPhoto": result = deleteTeamPhoto(target.dataset.photoId, target.dataset.storagePath); break;
          case "updateTeamPhotoSize": result = updateTeamPhotoSize(target.dataset.photoId, target.value); break;
          case "updateDraftQuestion":
            result = updateDraftQuestion(Number(target.dataset.questionIndex), target.dataset.questionField,
              target.type === "checkbox" ? target.checked : target.value);
            break;
          case "updateDraftOption":
            result = updateDraftOption(Number(target.dataset.questionIndex), Number(target.dataset.optionIndex), target.value);
            break;
          case "removeDraftOption":
            result = removeDraftOption(Number(target.dataset.questionIndex), Number(target.dataset.optionIndex));
            break;
          case "addDraftOption": result = addDraftOption(Number(target.dataset.questionIndex)); break;
          case "removeVisualFormQuestion": result = removeVisualFormQuestion(Number(target.dataset.questionIndex)); break;
          case "openFormResultsModal": result = openFormResultsModal(target.dataset.formId); break;
          case "startEditTeamForm": result = startEditTeamForm(target.dataset.formId); break;
          case "exportFormResponsesCsv": result = exportFormResponsesCsv(target.dataset.formId); break;
          case "deleteTeamForm": result = deleteTeamForm(target.dataset.formId); break;
          case "submitTeamFormResponse": result = submitTeamFormResponse(event, target.dataset.formId); break;
          case "updateAnnouncementCardSize": result = updateAnnouncementCardSize(target.dataset.announcementId, target.value); break;
          case "startEditAnnouncement": result = startEditAnnouncement(target.dataset.announcementId); break;
          case "deleteAnnouncement": result = deleteAnnouncement(target.dataset.announcementId); break;
          case "selectChatChannel": result = selectChatChannel(target.dataset.channelId); break;
          case "saveGameScore": result = saveGameScore(target.dataset.gameId); break;
          case "deleteGame": result = deleteGame(target.dataset.gameId); break;
          case "deletePractice": result = deletePractice(target.dataset.practiceId); break;
          case "startPracticeAttendance":
            result = typeof AdvancedFeatures !== "undefined" && AdvancedFeatures.startAttendanceMode
              ? AdvancedFeatures.startAttendanceMode(target.dataset.teamId, target.dataset.practiceId)
              : undefined;
            break;
          case "setPracticeAttendance":
            result = setPracticeAttendance(target.dataset.practiceId, target.dataset.studentEmail, target.value);
            break;
          case "savePrivateStudentNote":
            result = savePrivateStudentNote(
              target.dataset.noteKind,
              target.dataset.teamId,
              target.dataset.studentEmail,
              target.dataset.practiceId,
              target.closest("[data-private-note-editor]")?.querySelector("textarea")?.value || ""
            );
            break;
          case "markPrivateNoteEdited":
            target.dataset.userEdited = "true";
            break;
          case "removeProgramCoachEntry":
            result = removeProgramCoachEntry(target.dataset.teamId, Number(target.dataset.entryIndex));
            break;
          case "removeRosterPlayer":
            result = removeRosterPlayer(target.dataset.teamId, Number(target.dataset.entryIndex));
            break;
          case "setRosterPlayerTitle":
            result = setRosterPlayerTitle(target.dataset.teamId, Number(target.dataset.entryIndex), target.value);
            break;
          case "setRosterPlayerField":
            result = setRosterPlayerField(target.dataset.teamId, Number(target.dataset.entryIndex), target.dataset.field, target.value);
            break;
          case "selectAdminRosterGroup":
            result = selectAdminRosterGroup(target.dataset.teamId, target.dataset.groupId);
            break;
          case "selectSportRosterGroup":
            result = selectSportRosterGroup(target.dataset.teamId, target.dataset.groupId);
            break;
          case "setRosterPlayerGroup":
            result = setRosterPlayerGroup(target.dataset.teamId, Number(target.dataset.entryIndex), target.value);
            break;
          case "openPrintableExcusal": result = openPrintableExcusal(target.dataset.excusalId); break;
          case "deleteExcusal": result = deleteExcusal(target.dataset.excusalId); break;
          case "dismissPasswordResetAlert": result = dismissPasswordResetAlert(target.dataset.alertId); break;
          case "dismissAllPasswordResetAlerts": result = dismissAllPasswordResetAlerts(); break;
          case "populateExcusalRosterCheckboxes": result = populateExcusalRosterCheckboxes(); break;
          case "populateGroupMemberCheckboxes": result = populateGroupMemberCheckboxes(); break;
          case "toggleAllGroupMembers": result = toggleAllGroupMembers(); break;
          case "closeModal": result = closeModal(target.dataset.modalId); break;
          case "openLegalDocument": result = openLegalDocument(target.dataset.legalDocument); break;
          case "closeLegalDocument": result = closeLegalDocument(); break;
          case "dismissPrivacyNotice": result = dismissPrivacyStorageNotice(); break;
          case "sendResetEmailById": result = sendResetEmailById(id, target.dataset.accountType); break;
          case "openEditStudentModal": result = openEditStudentModal(id); break;
          case "demoteStudentGrade": result = demoteStudentGrade(id); break;
          case "setStudentTemporaryPassword": result = setStudentTemporaryPassword(id); break;
          case "setStaffTemporaryPassword": result = setStaffTemporaryPassword(id); break;
          case "toggleStaffNurseAccess": result = toggleStaffNurseAccess(id); break;
          case "deleteStudentFromDirectory": result = deleteStudentFromDirectory(id); break;
          case "archiveStudentAccount": result = archiveStudentAccount(id); break;
          case "openEditStaffModal": result = openEditStaffModal(id); break;
          case "resetStaffTwoFactor": result = resetStaffTwoFactor(id); break;
          case "resetHealthAccountPassword":
            result = resetHealthAccountPassword(id, target.dataset.accountEmail);
            break;
          case "deleteStaffUser": result = deleteStaffUser(id); break;
          default: return;
        }
      } catch (error) {
        console.error("UI action failed:", error);
        showToast("That action could not be completed: " + (error?.message || "Unexpected error."), "error");
        return;
      }

      if (result && typeof result.then === "function") {
        result.catch(error => {
          console.error("UI action failed:", error);
          showToast("That action could not be completed: " + (error?.message || "Unexpected error."), "error");
        });
      }
    }

    let sectionScrollToken = 0;
    const PORTAL_DEFAULT_TITLE = "Christwood School Athletics | Chennai";

    function setPortalDocumentTitle(label) {
      document.title = label ? `${label} | Christwood Athletics` : PORTAL_DEFAULT_TITLE;
    }

    function scrollToSection(id) {
      const token = ++sectionScrollToken;
      const run = () => {
        if (token !== sectionScrollToken) return;
        const el = document.getElementById(id);
        if (!el) return;
        const header = document.querySelector("header.sticky");
        const offset = (header?.getBoundingClientRect().height || 0) + 16;
        const start = window.scrollY;
        const target = Math.max(0, el.getBoundingClientRect().top + window.scrollY - offset);
        const distance = target - start;
        if (Math.abs(distance) < 4) return;
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
          window.scrollTo(0, target);
          return;
        }
        const duration = Math.min(800, Math.max(360, Math.abs(distance) * 0.32));
        const startedAt = performance.now();
        const ease = value => value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2;
        let cancelled = false;
        const cleanup = () => {
          window.removeEventListener("wheel", cancel);
          window.removeEventListener("touchstart", cancel);
          window.removeEventListener("keydown", cancel);
        };
        const cancel = () => {
          cancelled = true;
          cleanup();
        };
        window.addEventListener("wheel", cancel, { passive: true });
        window.addEventListener("touchstart", cancel, { passive: true });
        window.addEventListener("keydown", cancel);
        const step = now => {
          if (cancelled || token !== sectionScrollToken) {
            cleanup();
            return;
          }
          const progress = Math.min(1, (now - startedAt) / duration);
          window.scrollTo(0, start + distance * ease(progress));
          if (progress < 1) requestAnimationFrame(step);
          else cleanup();
        };
        requestAnimationFrame(step);
      };
      requestAnimationFrame(() => requestAnimationFrame(run));
    }

    function toggleMobileMenu() {
      document.getElementById("mobile-menu").classList.toggle("hidden");
    }

    function setCloudStatus(text, isHealthy = true) {
      const label = document.getElementById("cloud-sync-text");
      const pill = document.getElementById("cloud-sync-pill");
      if (!label || !pill) return;
      label.textContent = text;
      pill.className = `inline-flex items-center gap-1.5 text-[11px] font-medium ${isHealthy ? "text-emerald-300" : "text-amber-300"}`;
    }

    function mergeById(localArr = [], remoteArr = []) {
      const map = new Map();
      (localArr || []).forEach(item => { if (item && item.id) map.set(item.id, item); });
      (remoteArr || []).forEach(item => { if (item && item.id) map.set(item.id, item); });
      return Array.from(map.values());
    }

    function applyLoadedPayload(payload, isRemoteMerge = false) {
      if (!payload || typeof payload !== "object") return;
      const isScopedPayload = payload.accessScope === "coach" || payload.accessScope === "student" || payload.accessScope === "supervisor";
      if (payload.accessScope === "supervisor" && currentSession) {
        if (Array.isArray(payload.supervisorTeamIds)) currentSession.assignedTeamIds = payload.supervisorTeamIds;
        if (Array.isArray(payload.supervisorFeatures)) currentSession.supervisorFeatures = payload.supervisorFeatures;
      }
      const replaceLegacyCatalog = !isScopedPayload && isLegacyCatalog(payload.teams);
      if (payload.lastUpdated) state.lastUpdated = payload.lastUpdated;
      if (Array.isArray(payload.seasons)) state.seasons = payload.seasons;
      if (Array.isArray(payload.teams) && (payload.teams.length > 0 || isScopedPayload)) {
        state.teams = payload.teams.map(t => {
          const def = DEFAULT_TEAMS.find(d => d.id === t.id);
          return {
            ...t,
            name: (t.name && t.name.includes("Coed") && def) ? def.name : t.name,
            roster: Array.isArray(t.roster) ? t.roster : []
          };
        });
      }
      if (Array.isArray(payload.games)) state.games = payload.games;
      if (Array.isArray(payload.practices)) {
        state.practices = isRemoteMerge && !isScopedPayload ? mergeById(state.practices, payload.practices) : payload.practices;
      }
      if (Array.isArray(payload.announcements)) {
        state.announcements = payload.announcements
          .filter(Boolean)
          .map(announcement => announcement.id === "n-3"
            ? {
              ...announcement,
              title: "Christwood Admissions & Athletics",
              tag: "Admissions / Athletics",
              body: "Contact the school office or visit christwood.edu.in/admissions for admissions and athletics participation details."
            }
            : announcement)
          .filter(announcement => announcement.tag !== "Physicals / Medical");
      }
      if (Array.isArray(payload.notificationLogs)) {
        state.notificationLogs = payload.notificationLogs
          .filter(item => item && typeof item === "object")
          .slice(0, 100);
      } else if (isScopedPayload) {
        state.notificationLogs = [];
      }
      if (payload.familyResources && typeof payload.familyResources === "object") {
        const existingResources = state.familyResources || {};
        state.familyResources = {
          registrationUrl: typeof payload.familyResources.registrationUrl === "string"
            ? payload.familyResources.registrationUrl
            : existingResources.registrationUrl || "",
          registrationDescription: typeof payload.familyResources.registrationDescription === "string"
            ? payload.familyResources.registrationDescription
            : existingResources.registrationDescription || "",
          participationFees: typeof payload.familyResources.participationFees === "string"
            ? payload.familyResources.participationFees
            : existingResources.participationFees || "",
          officialLinks: Array.isArray(payload.familyResources.officialLinks)
            ? payload.familyResources.officialLinks
              .filter(link => link && typeof link.label === "string" && typeof link.url === "string" &&
                /^https:\/\//i.test(link.url))
              .slice(0, 12)
              .map(link => ({ label: link.label.slice(0, 120), url: link.url.slice(0, 2048) }))
            : existingResources.officialLinks || []
        };
        if (state.familyResources.participationFees === LEGACY_PARTICIPATION_FEES_PLACEHOLDER) {
          state.familyResources.participationFees = DEFAULT_PARTICIPATION_FEES;
        }
      }
      if (Array.isArray(payload.teacherMailingList)) state.teacherMailingList = payload.teacherMailingList;
      else if (isScopedPayload) state.teacherMailingList = [];
      if (payload.urgentAlert && typeof payload.urgentAlert === "object") state.urgentAlert = payload.urgentAlert;
      if (payload.teamChatPermissions && typeof payload.teamChatPermissions === "object") {
        state.teamChatPermissions = { ...state.teamChatPermissions, ...payload.teamChatPermissions };
      } else if (isScopedPayload) state.teamChatPermissions = {};
      if (payload.teamChatSettings && typeof payload.teamChatSettings === "object") {
        state.teamChatSettings = { ...state.teamChatSettings, ...payload.teamChatSettings };
      } else if (isScopedPayload) state.teamChatSettings = {};
      if (Array.isArray(payload.studentTeamIds)) state.studentTeamIds = payload.studentTeamIds;
      else if (isScopedPayload) state.studentTeamIds = [];
      if (Array.isArray(payload.studentRosters)) state.studentRosters = payload.studentRosters;
      else if (isScopedPayload) state.studentRosters = [];
      if (Array.isArray(payload.chatMessages)) {
        const mergedMsgs = isRemoteMerge ? mergeById(state.chatMessages, payload.chatMessages) : payload.chatMessages;
        mergedMsgs.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        state.chatMessages = mergedMsgs.slice(-500);
      }
      if (Array.isArray(payload.teamPhotos)) state.teamPhotos = payload.teamPhotos;
      else if (isScopedPayload) state.teamPhotos = [];
      if (Array.isArray(payload.teamForms)) {
        const responsesByForm = new Map((state.teamForms || []).map(form => [form.id, form.responses || []]));
        state.teamForms = payload.teamForms.map(form => ({
          ...form,
          submissionLimit: Number(form.submissionLimit) || 0,
          responses: responsesByForm.get(form.id) || []
        }));
      } else if (isScopedPayload) state.teamForms = [];
      if (Array.isArray(payload.archivedSports)) state.archivedSports = sanitizeArchivedSports(payload.archivedSports);
      else if (isScopedPayload) state.archivedSports = [];
      if (payload.webhookConfig && payload.webhookConfig.url) {
        state.webhookConfig = payload.webhookConfig;
      } else if (isScopedPayload) {
        state.webhookConfig = { ...GAS_DEFAULT };
      } else if (!state.webhookConfig || !state.webhookConfig.url) {
        state.webhookConfig = { ...GAS_DEFAULT };
      }
      if (replaceLegacyCatalog) {
        state.teams = JSON.parse(JSON.stringify(DEFAULT_TEAMS));
        state.games = (state.games || []).filter(game => CHRISTWOOD_TEAM_IDS.has(game.teamId));
        state.practices = (state.practices || []).filter(practice => CHRISTWOOD_TEAM_IDS.has(practice.teamId));
        state.announcements = (state.announcements || []).filter(announcement =>
          !LEGACY_SCHOOL_BRAND_PATTERN.test(`${announcement.title || ""} ${announcement.body || ""} ${announcement.tag || ""}`)
        );
        state.familyResources = JSON.parse(JSON.stringify(DEFAULT_FAMILY_RESOURCES));
        state.teacherMailingList = [...DEFAULT_TEACHER_MAILING_LIST];
        state.teamPhotos = (state.teamPhotos || []).filter(photo => !photo.teamId || CHRISTWOOD_TEAM_IDS.has(photo.teamId));
        state.teamForms = (state.teamForms || []).filter(form => !form.teamId || CHRISTWOOD_TEAM_IDS.has(form.teamId));
        state.archivedSports = [];
        state.chatGroups = (state.chatGroups || []).filter(group =>
          !group.teamId || CHRISTWOOD_TEAM_IDS.has(group.teamId)
        );
      }
      normalizeSeasonState();
    }

    function mergeScopedCloudPayload(payload) {
      return ScopedDataTools.mergeScopedCloudPayload(payload);
    }

    function clearPrivateSharedState() {
      const withoutFields = (item, fields) => Object.fromEntries(
        Object.entries(item || {}).filter(([key]) => !fields.includes(key))
      );
      const publicRoster = roster => (Array.isArray(roster) ? roster : []).map(player => ({
        name: player?.name,
        grade: player?.grade,
        number: player?.number,
        position: player?.position,
        title: player?.title
      }));
      state.teams = state.teams.map(team => ({ ...team, roster: publicRoster(team.roster) }));
      state.practices = state.practices.map(practice => withoutFields(practice, ["attendance"]));
      state.games = state.games.map(game => withoutFields(game, ["busTime", "busNum"]));
      state.teamForms = state.teamForms
        .filter(form => form.audience !== "SIGNED_IN")
        .map(form => withoutFields(form, ["responses"]));
      state.archivedSports = (state.archivedSports || []).map(archive => ({
        ...archive,
        teams: (archive.teams || []).map(team => ({ ...team, roster: publicRoster(team.roster) })),
        games: (archive.games || []).map(game => withoutFields(game, ["busTime", "busNum"])),
        practices: (archive.practices || []).map(practice => withoutFields(practice, ["attendance"])),
        teamForms: (archive.teamForms || [])
          .filter(form => form.audience !== "SIGNED_IN")
          .map(form => withoutFields(form, ["responses"]))
      }));
      state.teacherMailingList = [];
      state.teamChatPermissions = {};
      state.teamChatSettings = {};
      state.studentTeamIds = [];
      state.studentRosters = [];
      state.parentTeamIds = [];
      state.webhookConfig = { ...GAS_DEFAULT };
      practiceOperationsLoadedKey = null;
      practiceOperationsLoadRequest += 1;
      gameScheduleLoadRequest += 1;
    }

    function stopStateRealtime() {
      if (!stateChannel || !supabaseClient) return;
      const channel = stateChannel;
      stateChannel = null;
      supabaseClient.removeChannel(channel).catch(error => {
        console.warn("Could not stop shared-state Realtime subscription:", error);
      });
    }

    function previewWritesBlocked() {
      return typeof window.cswPreviewCanWrite === "function" && !window.cswPreviewCanWrite();
    }

    function saveLocalCache() {
      if (previewWritesBlocked()) return false;
      try {
        localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify({
          ...ScopedDataTools.sanitizeLocalCachePayload(state),
          excusals: [],
          chatGroups: [],
          chatMessages: [],
          chatReactions: [],
          staffUsers: [],
          studentDirectory: [],
          passwordResetLogs: [],
          webhookConfig: { ...GAS_DEFAULT }
        }));
        return true;
      } catch (e) {
        console.error("Local cache save failed:", e);
        return false;
      }
    }

    function loadLocalCache() {
      try {
        const raw = localStorage.getItem(LOCAL_CACHE_KEY);
        if (raw) {
          const cachedPayload = ScopedDataTools.sanitizeLocalCachePayload(JSON.parse(raw));
          applyLoadedPayload(cachedPayload, false);
          state.excusals = [];
          state.chatGroups = [];
          state.chatMessages = [];
          state.chatReactions = [];
          state.staffUsers = [];
          state.studentDirectory = [];
          state.passwordResetLogs = [];
          state.webhookConfig = { ...GAS_DEFAULT };
        }
      } catch (e) {}
    }

    function persistState() {
      state.lastUpdated = Date.now();
      if (previewWritesBlocked()) return;
      saveLocalCache();
      clearTimeout(pushSyncTimer);
      pushSyncTimer = setTimeout(() => {
        pushStateToSupabase();
      }, 250);
    }

    async function initSupabaseCloudSync() {
      const finishLoading = gamesDataLoaded ? () => {} : beginAppLoading();
      try {
        const cfg = state.supabaseConfig || SUPABASE_DEFAULT;
        if (!window.supabase || !cfg.url || !cfg.anonKey) {
          gamesDataLoaded = true;
          renderPublicPortal();
          return;
        }
        if (!supabaseClient) supabaseClient = window.supabase.createClient(cfg.url, cfg.anonKey);
        attachAuthListener();

        // 1. Public visitors receive the public projection; authenticated users
        // receive a role-scoped projection from the database.
        const { data: sessionData } = await supabaseClient.auth.getSession();
        // A recovery link creates an authenticated session, but the person
        // holding it has not signed in yet. Keep this landing on the public
        // projection so no staff-only data enters the page.
        const recoveryMode = !!recoveryLanding;
        let cloudPayload = null;
        let stateLoadError = null;

        if (sessionData?.session && !recoveryMode) {
          const { data, error } = await supabaseClient.rpc("get_csw_forces_state");
          stateLoadError = error;
          cloudPayload = mergeScopedCloudPayload(data);
        } else {
          const { data, error } = await supabaseClient.rpc("get_public_forces_state");
          stateLoadError = error;
          cloudPayload = data && typeof data === "object" && !Array.isArray(data) ? data : null;
        }

        if (!stateLoadError && cloudPayload) {
          const localUpdated = state.lastUpdated || 0;
          const remoteUpdated = cloudPayload.lastUpdated || 0;
          const hasLegacyExcusals = Object.hasOwn(cloudPayload, "excusals");
          const canPushLocalState = Boolean(sessionData?.session) && !recoveryMode &&
            (!cloudPayload.accessScope || cloudPayload.accessScope === "admin");

          if (localUpdated > remoteUpdated && canPushLocalState) {
            console.warn("Local state is newer than cloud. Pushing local to cloud instead of overriding.");
            await pushStateToSupabase();
          } else {
            applyLoadedPayload(cloudPayload, true);
            if (hasLegacyExcusals && !recoveryMode) {
              const sanitized = await pushStateToSupabase();
              if (!sanitized) {
                console.error("Could not remove legacy excusal data from the shared cloud payload. Verify row permissions and remove it manually.");
              }
            } else {
              setCloudStatus("Live Updates", true);
            }
          }
        } else if (!stateLoadError && !cloudPayload) {
          await pushStateToSupabase();
        } else if (stateLoadError) {
          console.error("Supabase Fetch Error:", stateLoadError.message);
          setCloudStatus("Saved on This Device", false);
        }

        // 2. Public schedule data is filtered by the RPC; travel fields require team authorization.
        await loadGameSchedule(Boolean(sessionData?.session) && !recoveryMode);
        await loadTeamProgramSettings();
        await loadSchoolSettings();
        await loadCustomPages();
        await loadPracticeOperations();
        if (sessionData?.session && !recoveryMode && typeof loadTeamFormSubmissions === "function") {
          await loadTeamFormSubmissions();
        }
        gamesDataLoaded = true;
        saveLocalCache();
        renderAll();
        if (!recoveryMode) await maybeAutoArchiveEndedSports();

        // Raw state updates are only available to ADs; scoped users must not
        // subscribe to events containing the complete shared payload.
        if (cloudPayload?.accessScope === "admin" && !recoveryMode) {
          try {
            if (!stateChannel) stateChannel = supabaseClient
              .channel("csw-christwood-realtime")
              .on("postgres_changes", { event: "*", schema: "public", table: cfg.tableName || "csw_forces_state" }, (change) => {
                if (change.new && change.new.payload) {
                  const localUpdated = state.lastUpdated || 0;
                  const remoteUpdated = change.new.payload.lastUpdated || 0;
                  if (remoteUpdated > localUpdated) {
                    applyLoadedPayload(change.new.payload, true);
                    saveLocalCache();
                    // Embedded panes are independent tabs; only refresh them on demand.
                    if (!document.documentElement.classList.contains("admin-pane-embed")) {
                      renderAll();
                      setTimeout(() => maybeAutoArchiveEndedSports(), 0);
                    }
                  }
                }
              })
              .subscribe((status, err) => {
                if (err) console.info("Realtime connection limited by environment:", err.message || err);
              });
          } catch (wsErr) {
            console.info("Could not subscribe to Realtime:", wsErr.message);
          }
        }
      } catch (e) {
        setCloudStatus("Cloud Sync Ready", true);
        if (!gamesDataLoaded) {
          gamesDataLoaded = true;
          renderPublicPortal();
        }
      } finally {
        finishLoading();
        if (/^#attendance=/.test(window.location.hash) && window.AdvancedFeatures?.routeAttendanceCheckin) {
          window.AdvancedFeatures.routeAttendanceCheckin();
        }
      }
    }

    async function pushStateToSupabase() {
      if (!supabaseClient) return false;
      if (previewWritesBlocked()) {
        showToast("Preview mode is read-only. Changes are not saved.", "info");
        return false;
      }
      if (activeCloudSaves === 0) cloudSaveHealthy = true;
      activeCloudSaves += 1;
      setCloudStatus("Saving...", true);
      let saved = false;
      const failureMessage = currentSession?.role === "COACH"
        ? "This coach change was not saved to the shared portal; it remains local to this browser."
        : "Could not save this change to the shared portal. It remains local to this browser.";
      try {
        const cfg = state.supabaseConfig || SUPABASE_DEFAULT;
        state.lastUpdated = state.lastUpdated || Date.now();
        const payloadToSave = {
          lastUpdated: state.lastUpdated,
          seasons: state.seasons,
          teams: state.teams,
          practices: state.practices.map(practice => {
            const { attendance, ...publicPractice } = practice;
            return publicPractice;
          }),
          announcements: state.announcements,
          familyResources: state.familyResources,
          teacherMailingList: state.teacherMailingList,
          urgentAlert: state.urgentAlert,
          teamChatPermissions: state.teamChatPermissions,
          teamChatSettings: state.teamChatSettings,
          teamPhotos: state.teamPhotos,
          teamForms: (state.teamForms || []).map(({ responses, ...form }) => form),
          archivedSports: (state.archivedSports || []).map(archive => ({
            ...archive,
            teamForms: (archive.teamForms || []).map(({ responses, ...form }) => form)
          })),
          notificationLogs: state.notificationLogs,
          webhookConfig: state.webhookConfig,
        };
        const { error } = await supabaseClient
          .from(cfg.tableName || "csw_forces_state")
          .upsert({ id: "primary", payload: payloadToSave, updated_at: new Date().toISOString() });

        if (error) {
          console.warn("Cloud Save Rejected (Check Supabase RLS/Permissions):", error.message);
          cloudSaveHealthy = false;
          showToast(failureMessage, "error");
        } else {
          saved = true;
        }
      } catch (e) {
        console.error("Cloud Save Exception:", e);
        cloudSaveHealthy = false;
        showToast(failureMessage, "error");
      } finally {
        activeCloudSaves -= 1;
        if (activeCloudSaves === 0) {
          setCloudStatus(cloudSaveHealthy ? "Live Updates" : "Saved on This Device", cloudSaveHealthy);
        }
      }
      return saved;
    }

    async function getSupabaseFunctionErrorMessage(error, fallback) {
      let message = error?.message || fallback;
      if (error?.context && typeof error.context.clone === "function") {
        try {
          const details = await error.context.clone().json();
          if (details?.error) message = details.error;
        } catch (parseError) {
          console.warn("Could not read Supabase Edge Function error details:", parseError);
        }
      }
      return message;
    }

    const NOTIFICATION_RETRY_KEY = "christwood_notification_retries";

    function readNotificationRetryMap() {
      try {
        const parsed = JSON.parse(localStorage.getItem(NOTIFICATION_RETRY_KEY) || "{}");
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
      } catch {
        return {};
      }
    }

    function writeNotificationRetryMap(map) {
      try {
        const entries = Object.entries(map).sort((left, right) => String(right[1]?.at || "").localeCompare(String(left[1]?.at || ""))).slice(0, 25);
        localStorage.setItem(NOTIFICATION_RETRY_KEY, JSON.stringify(Object.fromEntries(entries)));
      } catch {
        // Retry details stay in memory only when storage is unavailable.
      }
    }

    function saveNotificationRetry(id, retry) {
      if (!id || !retry?.service) return;
      const map = readNotificationRetryMap();
      map[id] = { ...retry, at: new Date().toISOString() };
      writeNotificationRetryMap(map);
    }

    function removeNotificationRetry(id) {
      const map = readNotificationRetryMap();
      delete map[id];
      writeNotificationRetryMap(map);
    }

    function recordNotificationLog({ channel = "Notification", action = "send", recipientCount = 0, status = "accepted", message = "", retry = null } = {}) {
      // The log is an AD dashboard view of the shared state. Public schedule
      // signups and coach actions must not try to write the shared row.
      if (currentSession?.role !== "AD") return;
      const entry = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        at: new Date().toISOString(),
        channel: String(channel).slice(0, 60),
        action: String(action).slice(0, 80),
        recipientCount: Math.max(0, Number(recipientCount) || 0),
        status: status === "failed" ? "failed" : "accepted",
        message: String(message || "").slice(0, 300)
      };
      if (entry.status === "failed" && retry) saveNotificationRetry(entry.id, retry);
      state.notificationLogs = [entry, ...(state.notificationLogs || [])].slice(0, 100);
      try {
        persistState();
      } catch (error) {
        console.warn("Could not save notification log:", error);
      }
    }

    async function callScheduleAlertService(payload) {
      const logFailure = (message) => recordNotificationLog({
        channel: "Schedule Alerts",
        action: payload?.type || payload?.action || "send",
        recipientCount: 0,
        status: "failed",
        message,
        retry: { service: "schedule-alerts", payload }
      });
      if (!supabaseClient) {
        logFailure("Schedule alert service is not ready.");
        showToast("Schedule alert service is not ready. Please try again later.", "error");
        return { ok: false };
      }

      try {
        const { data, error } = await supabaseClient.functions.invoke("schedule-alerts", {
          body: payload
        });
        if (error) {
          console.error("Schedule alert service error:", error);
          const message = await getSupabaseFunctionErrorMessage(error, "Email service request failed.");
          logFailure(message);
          showToast("Schedule alert service unavailable: " + message, "error");
          return { ok: false, error: message };
        }
        if (data?.error) {
          logFailure(data.error);
          showToast(data.error, "error");
          return { ok: false, error: data.error };
        }
        recordNotificationLog({
          channel: "Schedule Alerts",
          action: payload?.type || payload?.action || "send",
          recipientCount: Number(data?.recipientCount) || 0,
          status: "accepted",
          message: data?.message || "Provider accepted the request."
        });
        if (data?.message) showToast(data.message, data.failed ? "error" : "info");
        return { ok: true, data };
      } catch (error) {
        console.error("Schedule alert service request failed:", error);
        logFailure(error?.message || "Request failed");
        showToast("Could not contact the schedule alert service. Please try again later.", "error");
        return { ok: false, error: error?.message || "Request failed" };
      }
    }

    async function callAppsScriptBridge(action, dataObj) {
      const cfg = (state.webhookConfig && state.webhookConfig.url) ? state.webhookConfig : GAS_DEFAULT;
      const recipientCount = Array.isArray(dataObj?.recipients) ? dataObj.recipients.length : 0;
      const logAttempt = (status, message = "", retry = null) => recordNotificationLog({
        channel: "Apps Script",
        action: action || "send",
        recipientCount,
        status,
        message,
        retry
      });
      const fail = (message) => {
        logAttempt("failed", message, { service: "apps-script", action, data: dataObj });
        console.error("Apps Script Bridge Delivery Error:", message);
        showToast("Could not send the notification: " + message, "error");
        return { ok: false, error: message };
      };
      const schemas = {
        schedule_alert: { recipients: "emails", subject: "text", message: "text" },
        roster_blast: { recipients: "emails", teamName: "text", senderName: "text", subject: "text", message: "text" },
        class_excusal: { recipients: "emails", teamName: "text", date: "text", time: "text", reason: "text", students: "text_list", issuedBy: "text" }
      };
      const schema = schemas[action];
      if (!cfg || !cfg.url) return fail("The school messaging service is not configured.");
      if (!schema) return fail("Unsupported notification action.");
      if (!dataObj || typeof dataObj !== "object" || Array.isArray(dataObj)) return fail("Invalid notification payload.");

      const unexpectedFields = Object.keys(dataObj).filter(key => !Object.hasOwn(schema, key));
      if (unexpectedFields.length > 0) return fail("The notification contains unsupported fields.");

      const safeFields = {};
      for (const [field, type] of Object.entries(schema)) {
        const value = dataObj[field];
        if (type === "emails") {
          if (!Array.isArray(value) || value.length === 0 || value.length > 500 ||
              value.some(email => typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
            return fail("The notification has an invalid recipient list.");
          }
          safeFields[field] = [...new Set(value.map(email => email.trim().toLowerCase()))];
        } else if (type === "text_list") {
          if (!Array.isArray(value) || value.length > 500 ||
              value.some(item => typeof item !== "string" || item.length > 500)) {
            return fail("The notification contains invalid student entries.");
          }
          safeFields[field] = value.map(item => item.trim());
        } else {
          const maxLength = field === "message" || field === "reason" ? 10000 : 500;
          if (typeof value !== "string" || value.length > maxLength) {
            return fail("The notification contains invalid text.");
          }
          safeFields[field] = value;
        }
      }

      let endpoint;
      try {
        endpoint = new URL(cfg.url);
      } catch {
        return fail("The school messaging service address is invalid.");
      }
      if (endpoint.protocol !== "https:" || endpoint.hostname !== "script.google.com") {
        return fail("The school messaging service address is not recognized.");
      }
      if (!supabaseClient) return fail("Sign-in is unavailable right now.");

      let session;
      try {
        const { data, error } = await supabaseClient.auth.getSession();
        if (error) return fail("Could not verify the current sign-in: " + error.message);
        session = data?.session;
      } catch (error) {
        return fail("Could not verify the current sign-in: " + (error?.message || "unknown error"));
      }
      if (!session?.access_token) return fail("Sign in again before sending this notification.");

      const payloadObj = { ...safeFields, action, access_token: session.access_token };
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch(endpoint.href, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(payloadObj),
          signal: controller.signal
        });
        const responseText = await response.text();
        if (!response.ok) throw new Error(`Apps Script returned HTTP ${response.status}.`);
        if (responseText) {
          try {
            const result = JSON.parse(responseText);
            if (result && (result.ok === false || result.success === false)) {
              throw new Error(result.error || "Apps Script rejected the notification.");
            }
          } catch (error) {
            if (error instanceof SyntaxError) {
              // Plain-text responses are valid; only JSON error responses are interpreted.
            } else {
              throw error;
            }
          }
        }
        logAttempt("accepted", "Apps Script accepted the request.");
        return { ok: true };
      } catch (error) {
        const message = error?.name === "AbortError"
          ? "The Apps Script request timed out."
          : (error?.message || "Network or CORS error while contacting Apps Script.");
        return fail(message);
      } finally {
        clearTimeout(timeoutId);
      }
    }

    async function retryNotificationLog(id) {
      const log = (state.notificationLogs || []).find(item => item.id === id && item.status === "failed");
      if (!log) return false;
      const descriptor = readNotificationRetryMap()[id];
      if (!descriptor?.service) return null;
      let ok = false;
      if (descriptor.service === "push") {
        if (typeof sendPushNotification !== "function") return null;
        ok = Boolean(await sendPushNotification(descriptor.payload));
      } else if (descriptor.service === "schedule-alerts") {
        ok = Boolean((await callScheduleAlertService(descriptor.payload))?.ok);
      } else if (descriptor.service === "apps-script") {
        ok = Boolean((await callAppsScriptBridge(descriptor.action, descriptor.data))?.ok);
      }
      if (ok) {
        state.notificationLogs = (state.notificationLogs || []).filter(item => item.id !== id);
        removeNotificationRetry(id);
        try { persistState(); } catch {}
      }
      return ok;
    }

    if (typeof window !== "undefined") window.retryNotificationLog = retryNotificationLog;

    function toPersistedSession(sessionObj) {
      if (!sessionObj || typeof sessionObj !== "object") return null;
      return {
        id: sessionObj.id,
        role: sessionObj.role,
        name: sessionObj.name || "",
        email: sessionObj.email || "",
        assignedTeamIds: Array.isArray(sessionObj.assignedTeamIds) ? [...sessionObj.assignedTeamIds] : [],
        grade: sessionObj.grade,
        avatarUrl: sessionObj.avatarUrl || "",
        nurseAccess: sessionObj.nurseAccess === true,
        recruiterAccess: sessionObj.recruiterAccess === true,
        supervisorActive: sessionObj.supervisorActive === true,
        supervisorFeatures: Array.isArray(sessionObj.supervisorFeatures) ? [...sessionObj.supervisorFeatures] : [],
        supervisorVerification: sessionObj.supervisorVerification || null,
        mustChangePassword: sessionObj.mustChangePassword === true
      };
    }

    function saveSession(sessionObj, persistDevice = true) {
      if (currentSession && (currentSession.id !== sessionObj.id || currentSession.role !== sessionObj.role)) {
        stopStateRealtime();
      }
      if (currentSession && currentSession.id !== sessionObj.id) {
        if (typeof clearPrivateCoachNotes === "function") clearPrivateCoachNotes();
        chatMediaSignedUrlCache.clear();
        state.chatMessages = [];
        state.chatReactions = [];
        state.chatGroups = [];
        state.excusals = [];
        state.staffUsers = [];
        state.studentDirectory = [];
      }
      if (sessionObj.role !== "AD") clearPrivateSharedState();
      currentSession = sessionObj;
      const persistedSession = toPersistedSession(sessionObj);
      try {
        if (persistDevice) {
          localStorage.setItem(SESSION_KEY, JSON.stringify(persistedSession));
          sessionStorage.removeItem(SESSION_KEY);
        } else {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(persistedSession));
          localStorage.removeItem(SESSION_KEY);
        }
      } catch (e) {}
      updateAuthUI();
      window.setTimeout(() => window.SupervisorOps?.refreshSession?.(), 0);
    }

    function isSessionPersistent() {
      try {
        return !!localStorage.getItem(SESSION_KEY);
      } catch {
        return false;
      }
    }

    // Supabase puts recovery tokens in the URL hash (implicit flow) or a
    // ?code parameter (PKCE). A reset link must never restore the previous
    // user's signed-in UI on a shared device, so these landings clear the
    // cached portal session before anything is rendered.
    let recoveryLanding = null;

    function readRecoveryLinkState() {
      return RecoveryLinkTools.parseRecoveryLinkState(window.location.hash, window.location.search);
    }

    function prepareRecoveryLanding() {
      const link = readRecoveryLinkState();
      if (!link.isRecovery) return null;
      recoveryLanding = link;
      currentSession = null;
      pending2faUser = null;
      pendingStudentLogin = false;
      try {
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(LOCAL_CACHE_KEY);
      } catch (e) {}
      document.title = "Account Recovery | Christwood School";
      return link;
    }

    function restoreDocumentTitle() {
      document.title = ORIGINAL_PAGE_TITLE;
    }

    function showRecoveryGate() {
      if (document.getElementById("recovery-gate")) return;
      const wrap = document.createElement("div");
      wrap.id = "recovery-gate";
      wrap.className = "fixed inset-0 z-[60] bg-christwood-navy text-white flex items-center justify-center p-6";
      wrap.innerHTML = `
        <div class="max-w-sm w-full text-center space-y-4" role="status" aria-live="polite">
          <svg class="w-9 h-9 mx-auto animate-spin text-sky-300" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor" d="M12 2a10 10 0 00-10 10h4a6 6 0 016-6V2z"></path>
          </svg>
          <h2 class="font-display text-2xl font-bold uppercase">Checking your reset link</h2>
          <p class="text-sm text-slate-300">Please wait while we verify the link and prepare your password form.</p>
        </div>`;
      document.body.appendChild(wrap);
    }

    function hideRecoveryGate() {
      document.getElementById("recovery-gate")?.remove();
    }

    function openPasswordRecoveryError(message) {
      hideRecoveryGate();
      if (document.getElementById("recovery-error-modal")) return;
      const wrap = document.createElement("div");
      wrap.id = "recovery-error-modal";
      wrap.className = "fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4";
      wrap.innerHTML = `
        <div class="bg-white rounded-2xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-slate-200">
          <span class="text-xs font-bold uppercase tracking-wider text-christwood-royal">Account Recovery</span>
          <h3 class="font-display text-2xl font-bold text-christwood-blue uppercase mb-3">This reset link cannot be used</h3>
          <p class="text-sm text-slate-600 mb-4">${escapeHtml(message || "The link is invalid or has expired.")}</p>
          <p class="text-xs text-slate-500 mb-5">Ask your Athletic Director to send a new password reset email. Reset links expire and can only be used once.</p>
          <button type="button" onclick="closeRecoveryError()" class="w-full py-3 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white font-bold text-sm transition shadow-md">Back to the public site</button>
        </div>`;
      document.body.appendChild(wrap);
    }

    function closeRecoveryError() {
      document.getElementById("recovery-error-modal")?.remove();
      recoveryLanding = null;
      restoreDocumentTitle();
      if (supabaseClient) supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
      try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (e) {}
    }

    async function finalizeRecoveryLanding() {
      if (!recoveryLanding) return;
      if (recoveryLanding.hasError) {
        openPasswordRecoveryError(recoveryLanding.message || "The link is invalid or has expired.");
        return;
      }
      if (document.getElementById("recovery-modal")) {
        hideRecoveryGate();
        return;
      }
      if (!supabaseClient) {
        openPasswordRecoveryError("Could not verify the reset link. Check your connection and try again.");
        return;
      }
      try {
        if (recoveryLanding.tokenHash) {
          const { error } = await supabaseClient.auth.verifyOtp({
            token_hash: recoveryLanding.tokenHash,
            type: "recovery"
          });
          if (error) {
            openPasswordRecoveryError(error.message || "The link is invalid or has expired.");
            return;
          }
        }
        const { data } = await supabaseClient.auth.getSession();
        if (data?.session) {
          hideRecoveryGate();
          openPasswordRecoveryModal();
        } else {
          openPasswordRecoveryError("The link is invalid or has expired.");
        }
      } catch (e) {
        openPasswordRecoveryError("Could not verify the reset link. Check your connection and try again.");
      }
    }

    function sanitizeStoredSession() {
      const safe = toPersistedSession(currentSession);
      if (!safe) return;
      try {
        if (localStorage.getItem(SESSION_KEY)) {
          localStorage.setItem(SESSION_KEY, JSON.stringify(safe));
        }
        if (sessionStorage.getItem(SESSION_KEY)) {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(safe));
        }
      } catch (e) {}
    }

    function restoreSession() {
      try {
        const raw = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
        if (raw) {
          currentSession = JSON.parse(raw);
          sanitizeStoredSession();
        }
      } catch (e) {}
      if (currentSession?.role !== "AD") clearPrivateSharedState();
      updateAuthUI();
      window.setTimeout(() => window.SupervisorOps?.refreshSession?.(), 0);
    }

    function logoutUser(message = "Signed out safely.") {
      try {
        if (typeof clearPushSubscriptionOnLogout === "function") clearPushSubscriptionOnLogout();
        if (window.AdvancedFeatures?.clearAttendanceKiosk) window.AdvancedFeatures.clearAttendanceKiosk();
      } catch (error) {
        console.warn("Some sign-out cleanup could not finish:", error);
      }
      currentSession = null;
      if (window.AdvancedFeatures?.resetNotifications) window.AdvancedFeatures.resetNotifications();
      else window.AdvancedFeatures?.renderNotificationBell?.();
      stopStateRealtime();
      if (typeof clearPrivateCoachNotes === "function") clearPrivateCoachNotes();
      pending2faUser = null;
      pendingStudentLogin = false;
      generated2faCode = null;
      document.getElementById("first-login-password-modal")?.remove();
      stopChatRealtime();
      // Don't leave private chat history on a shared device
      state.chatMessages = [];
      state.chatReactions = [];
      state.chatGroups = [];
      state.excusals = [];
      state.staffUsers = [];
      state.studentDirectory = [];
      clearPrivateSharedState();
      chatMediaSignedUrlCache.clear();
      activeChatChannelId = null;
      activeChatReplyToId = null;
      activeSportPageId = null;
      lastRenderedChannelId = null;
      openReactionPickerId = null;
      document.getElementById("sport-page-manage-btn")?.classList.add("hidden");
      document.getElementById("sport-photo-upload-card")?.classList.add("hidden");
      document.getElementById("btn-sport-create-form")?.classList.add("hidden");
      // The signed-out cache has private data stripped, so it must never look newer than the cloud copy.
      state.lastUpdated = 0;
      saveLocalCache();
      try {
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem(SESSION_KEY);
      } catch (e) {}
      if (supabaseClient) supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
      document.title = ORIGINAL_PAGE_TITLE;
      updateAuthUI();
      switchMainView("public");
      showToast(message, "info");
    }

    async function requestLogout(message = "Signed out safely.") {
      if (typeof appConfirm !== "function") {
        logoutUser(message);
        return;
      }
      const confirmed = await appConfirm({
        title: "Sign out?",
        message: "You will need to sign in again to use your portal tools.",
        confirmLabel: "Sign Out",
        tone: "warning"
      });
      if (!confirmed) return;
      logoutUser(message);
    }

    // Keep the app session valid on refresh (supports Email OTP / AAL1 and AAL2 sessions).
    async function validateRestoredSession() {
      if (!currentSession) return;
      if (currentSession.preview || window.cswPreviewActive?.()) return;
      if (requiresFirstLoginPasswordChange(currentSession.role) && currentSession.mustChangePassword) {
        openMandatoryStudentPasswordModal();
      }
      if (!supabaseClient) return;
      const storedSessionEmail = String(currentSession.email || "").toLowerCase();
      try {
        const { data: sessData, error: sessErr } = await supabaseClient.auth.getSession();
        if (currentSession.preview || window.cswPreviewActive?.()) return;
        if (sessErr) return; // network hiccup: don't log people out for that
        if (!sessData || !sessData.session) {
          logoutUser("Your session expired. Please sign in again.");
          return;
        }
        const authUser = sessData.session.user;
        if (authUser?.email) currentSession.email = authUser.email;
        if (currentSession.role === "PARENT") {
          const { data: parentProfile, error: parentError } = await supabaseClient
            .from("csw_parent_profiles")
            .select("id,email,full_name")
            .eq("id", currentSession.id)
            .maybeSingle();
          if (parentError || !parentProfile) {
            logoutUser("Your parent access could not be verified. Please sign in again.");
            return;
          }
          currentSession.name = parentProfile.full_name;
          currentSession.email = parentProfile.email;
          sanitizeStoredSession();
          updateAuthUI();
          renderAll();
          return;
        }
        let profileEmail = "";
        if (["AD", "COACH", "NURSE", "STUDENT", "SUPERVISOR"].includes(currentSession.role)) {
          const verifyColumns = "role,grade,full_name,email,avatar_url,nurse_access,recruiter_access";
          let verifyResult = await supabaseClient
            .from("csw_profiles")
            .select(verifyColumns)
            .eq("id", currentSession.id)
            .maybeSingle();
          if (verifyResult.error && /recruiter_access/.test(verifyResult.error.message || "")) {
            verifyResult = await supabaseClient
              .from("csw_profiles")
              .select(verifyColumns.replace(",recruiter_access", ""))
              .eq("id", currentSession.id)
              .maybeSingle();
          }
          const { data: profile, error: profileError } = verifyResult;
          if (currentSession.preview || window.cswPreviewActive?.()) return;
          if (profileError) {
            showToast("Could not verify the account role: " + profileError.message, "error");
            return;
          }
          if (!profile || profile.role !== currentSession.role ||
              (currentSession.role === "STUDENT" && String(profile.grade).toLowerCase() === "archived")) {
            logoutUser(currentSession.role === "STUDENT"
              ? "This student account is no longer active. Contact the Athletic Director."
              : "Your staff access could not be verified. Please sign in again.");
            return;
          }
          if (typeof profile.full_name === "string" && profile.full_name.trim()) {
            currentSession.name = profile.full_name.trim();
          }
          currentSession.avatarUrl = profile.avatar_url || "";
          currentSession.nurseAccess = profile.nurse_access === true;
          currentSession.recruiterAccess = profile.recruiter_access === true;
          profileEmail = typeof profile.email === "string" ? profile.email.trim().toLowerCase() : "";
          if (profileEmail && storedSessionEmail && profileEmail !== storedSessionEmail) {
            if (currentSession.role === "STUDENT") {
              currentSession.email = profileEmail;
            } else {
              forceSessionEmailSignOut();
              return;
            }
          } else if (profileEmail && !storedSessionEmail) {
            currentSession.email = profileEmail;
          }
        }
        sanitizeStoredSession();
        updateAuthUI();
        renderAll();
        if (currentSession.role === "STUDENT") {
          if (profileEmail && storedSessionEmail && profileEmail !== storedSessionEmail) {
            void supabaseClient.auth.refreshSession().catch(() => {});
          }
          void showStudentEmailChangeNotice(currentSession.email);
        }
        if (requiresFirstLoginPasswordChange(currentSession.role) && currentSession.mustChangePassword) return;
        window.maybeShowRoleTutorial?.(currentSession.role);
        if (!["NURSE", "SUPERVISOR"].includes(currentSession.role)) initChatSession();
      } catch (e) {
        console.warn("Session validation skipped:", e);
      }
    }

    let lastSessionEmailCheckAt = 0;
    let sessionEmailSignOutStarted = false;

    function showSessionEmailBanner(tag, message, actionsHtml = "") {
      const tagEl = document.getElementById("session-email-banner-tag");
      const textEl = document.getElementById("session-email-banner-text");
      const actionsEl = document.getElementById("session-email-banner-actions");
      if (tagEl) tagEl.textContent = tag;
      if (textEl) textEl.textContent = message;
      if (actionsEl) actionsEl.innerHTML = actionsHtml;
      document.getElementById("session-email-banner")?.classList.remove("hidden");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function showSessionEmailChangedBanner() {
      showSessionEmailBanner(
        "Email Changed",
        "Your sign-in email was changed. Sign in again with the new email. Changes made from this old session will not be saved.",
        `<button type="button" onclick="hideSessionEmailBanner()" class="text-[11px] font-bold text-slate-900/70 hover:text-slate-900">Dismiss</button>`
      );
    }

    function hideSessionEmailBanner() {
      document.getElementById("session-email-banner")?.classList.add("hidden");
      sessionEmailSignOutStarted = false;
    }

    function forceSessionEmailSignOut() {
      if (sessionEmailSignOutStarted) return;
      sessionEmailSignOutStarted = true;
      showSessionEmailChangedBanner();
      logoutUser("Your sign-in email was changed. Please sign in again with the new email.");
    }

    async function showStudentEmailChangeNotice(fallbackEmail = "") {
      if (!currentSession || currentSession.role !== "STUDENT" || !supabaseClient) return;
      try {
        const { data: notice, error } = await supabaseClient.rpc("get_csw_pending_email_change_notice");
        if (error) {
          console.warn("Could not load the email change notice:", error.message);
          return;
        }
        if (!notice) return;
        const email = notice.new_email || fallbackEmail || currentSession.email;
        const actor = notice.actor_name ? ` by ${notice.actor_name}` : "";
        showSessionEmailBanner(
          "Confirm Email",
          `Your sign-in email was changed to ${email}${actor}. Does this look right?`,
          `<button type="button" onclick="acknowledgeStudentEmailChange('${notice.id}')" class="px-3 py-1.5 rounded-lg bg-slate-900 text-amber-300 text-[11px] font-bold hover:bg-slate-800">Yes, looks right</button>
           <button type="button" onclick="reportStudentEmailChange('${notice.id}')" class="px-3 py-1.5 rounded-lg bg-white text-slate-900 border border-slate-900/20 text-[11px] font-bold hover:bg-amber-50">No, contact AD</button>`
        );
      } catch (error) {
        console.warn("Could not show the email change notice:", error);
      }
    }

    async function acknowledgeStudentEmailChange(noticeId) {
      if (!currentSession || !supabaseClient || !noticeId) return;
      const { error } = await supabaseClient.rpc("acknowledge_csw_email_change_notice", { p_notice_id: noticeId });
      if (error) {
        showToast("Could not confirm your email: " + error.message, "error");
        return;
      }
      hideSessionEmailBanner();
      showToast("Thanks — your email is confirmed.", "success");
    }

    async function reportStudentEmailChange(noticeId) {
      if (!currentSession || !supabaseClient || !noticeId) return;
      if (typeof appConfirm === "function") {
        const confirmed = await appConfirm({
          title: "Report this email change?",
          message: "Send an in-app message to the Athletic Director who changed your email so they can review it?",
          confirmLabel: "Send Report",
          tone: "warning"
        });
        if (!confirmed) return;
      }
      const { data, error } = await supabaseClient.rpc("report_csw_email_change_dispute", { p_notice_id: noticeId });
      if (error) {
        showToast("Could not send the report: " + error.message, "error");
        return;
      }
      hideSessionEmailBanner();
      showToast(data?.actor_name
        ? `Report sent to ${data.actor_name}. They will review your email.`
        : "Report sent to the Athletic Director. They will review your email.", "success");
      window.AdvancedFeatures?.loadNotifications?.();
    }

    async function signOutIfSessionEmailChanged() {
      if (!currentSession || !supabaseClient) return;
      if (currentSession.preview || window.cswPreviewActive?.()) return;
      if (!["AD", "COACH", "NURSE", "STUDENT", "SUPERVISOR"].includes(currentSession.role)) return;
      if (Date.now() - lastSessionEmailCheckAt < 30000) return;
      lastSessionEmailCheckAt = Date.now();
      try {
        const { data: profile, error } = await supabaseClient
          .from("csw_profiles")
          .select("email")
          .eq("id", currentSession.id)
          .maybeSingle();
        if (currentSession.preview || window.cswPreviewActive?.()) return;
        if (error || !profile?.email) return;
        const profileEmail = profile.email.trim().toLowerCase();
        if (profileEmail === String(currentSession.email || "").toLowerCase()) return;
        if (currentSession.role === "STUDENT") {
          currentSession.email = profileEmail;
          sanitizeStoredSession();
          updateAuthUI();
          renderAll();
          void supabaseClient.auth.refreshSession().catch(() => {});
          await showStudentEmailChangeNotice(profileEmail);
          return;
        }
        forceSessionEmailSignOut();
      } catch (error) {
        console.warn("Could not check the session email:", error);
      }
    }

    function attachAuthListener() {
      if (authListenerAttached || !supabaseClient) return;
      authListenerAttached = true;
      supabaseClient.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT" && currentSession) {
          setTimeout(() => logoutUser("Your session ended. Please sign in again."), 0);
        }
        if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && recoveryLanding)) {
          setTimeout(() => {
            hideRecoveryGate();
            openPasswordRecoveryModal();
          }, 0);
        }
      });
    }

    // Opened when a user lands here from a "reset password" email link.
    function openPasswordRecoveryModal() {
      hideRecoveryGate();
      if (document.getElementById("recovery-modal")) return;
      const wrap = document.createElement("div");
      wrap.id = "recovery-modal";
      wrap.className = "fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4";
      wrap.innerHTML = `
        <div class="bg-white rounded-2xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-slate-200">
          <span class="text-xs font-bold uppercase tracking-wider text-christwood-royal">Account Recovery</span>
          <h3 class="font-display text-2xl font-bold text-christwood-blue uppercase mb-4">Set a New Password</h3>
          <p class="text-sm text-slate-600 mb-4">Choose a new password for your account.</p>
          <form onsubmit="handlePasswordRecovery(event)" class="space-y-4">
            <div>
              <label class="block text-xs font-bold uppercase text-slate-600 mb-1">New Password</label>
              <input type="password" id="recovery-new-pass" required minlength="8" autocomplete="new-password" placeholder="Minimum 8 characters" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
            </div>
            <button type="submit" class="w-full py-3 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white font-bold text-sm transition shadow-md">Save New Password</button>
            <button type="button" onclick="cancelPasswordRecovery()" class="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800">Cancel</button>
          </form>
        </div>`;
      document.body.appendChild(wrap);
    }

    function cancelPasswordRecovery() {
      document.getElementById("recovery-modal")?.remove();
      hideRecoveryGate();
      recoveryLanding = null;
      restoreDocumentTitle();
      if (supabaseClient) supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
      try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (e) {}
    }

    async function verifyCurrentPassword(email, password) {
      if (!password || !window.supabase) return "Enter your current password to continue.";
      try {
        if (!email && supabaseClient) {
          const { data } = await supabaseClient.auth.getUser();
          email = data?.user?.email || "";
        }
        if (!email) return "Enter your current password to continue.";
        const verifier = createIsolatedAuthClient();
        const { error } = await verifier.auth.signInWithPassword({ email, password });
        await verifier.auth.signOut({ scope: "local" });
        if (!error) return "";
        if (/rate limit|too many/i.test(error.message || "")) {
          return "Too many password attempts. Wait a moment and try again.";
        }
        return "The current password is incorrect.";
      } catch (error) {
        console.error("Could not verify the current password:", error);
        return "Could not verify the current password. Check your connection and try again.";
      }
    }

    async function handlePasswordRecovery(e) {
      e.preventDefault();
      const pw = document.getElementById("recovery-new-pass").value;
      const passwordError = AuthPolicyTools.validatePassword(pw);
      if (passwordError) { showToast(passwordError, "error"); return; }
      try {
        const { data: userData } = await supabaseClient.auth.getUser();
        const recoveryEmail = (userData?.user?.email || "").toLowerCase();
        if (!recoveryEmail) {
          showToast("Could not verify the account email for this password change.", "error");
          return;
        }
        const { error } = await supabaseClient.auth.updateUser({
          password: pw,
          data: { must_change_password: false }
        });
        if (error) { showToast("Could not update password: " + error.message, "error"); return; }
        // The recovery landing uses the public projection, so the student
        // directory is intentionally empty here. Read only this user's own
        // profile to decide whether an AD notification is appropriate.
        try {
          const { data: profile } = await supabaseClient
            .from("csw_profiles")
            .select("full_name, role")
            .eq("id", userData.user.id)
            .maybeSingle();
          if (profile?.role === "STUDENT") {
            notifyAdOfStudentPasswordChange(profile.full_name || recoveryEmail, recoveryEmail, "Email Recovery Link");
          }
        } catch (e) {}
        document.getElementById("recovery-modal")?.remove();
        hideRecoveryGate();
        recoveryLanding = null;
        restoreDocumentTitle();
        await supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
        try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (err) {}
        showToast("Password updated! Please sign in with your new password.", "success");
      } catch (err) {
        showToast("Something went wrong: " + (err.message || err), "error");
      }
    }

    function updateAuthUI() {
      if (currentSession) hideSessionEmailBanner();
      const badge = document.getElementById("auth-status-badge");
      const roleLabel = document.getElementById("auth-role-label");
      const btnStaffLogin = document.getElementById("btn-open-login");
      const btnStudentLogin = document.getElementById("btn-open-student-login");
      const btnParentLogin = document.getElementById("btn-open-parent-login");
      const stuDivider = document.getElementById("student-nav-divider");
      const btnLogout = document.getElementById("btn-logout");
      const mobLogout = document.getElementById("mobile-btn-logout");
      const btnPushAlerts = document.getElementById("btn-push-alerts");

      const navChat = document.getElementById("nav-team-chat-btn");
      const mobChat = document.getElementById("mobile-chat-btn");
      const navStudent = document.getElementById("nav-student-btn");
      const mobStudent = document.getElementById("mobile-student-btn");
      const navAdmin = document.getElementById("nav-admin-btn");
      const mobAdmin = document.getElementById("mobile-admin-btn");
      const navAdminLabel = document.getElementById("nav-admin-label");
      const navSupervisor = document.getElementById("nav-supervisor-btn");
      const mobSupervisor = document.getElementById("mobile-supervisor-btn");
      const navGuide = document.getElementById("nav-guide-btn");
      const mobGuideMenu = document.getElementById("mobile-guide-menu-btn");
      const navGuideLabel = document.getElementById("nav-guide-label");
      const navPersonalSettings = document.getElementById("nav-personal-settings-btn");
      const mobPersonalSettings = document.getElementById("mobile-personal-settings-btn");

      if (!currentSession) {
        badge.classList.add("hidden");
        badge.classList.remove("inline-flex");
        btnStaffLogin.classList.remove("hidden");
        btnStudentLogin.classList.remove("hidden");
        btnParentLogin?.classList.remove("hidden");
        stuDivider.classList.remove("hidden");
        btnLogout.classList.add("hidden");
        mobLogout?.classList.add("hidden");
        btnPushAlerts?.classList.add("hidden");

        navChat.classList.add("hidden");
        navChat.classList.remove("inline-flex");
        mobChat.classList.add("hidden");
        mobChat.classList.remove("inline-flex");

        navStudent.classList.add("hidden");
        navStudent.classList.remove("inline-flex");
        mobStudent.classList.add("hidden");

        navAdmin.classList.add("hidden");
        navAdmin.classList.remove("inline-flex");
        mobAdmin.classList.add("hidden");
        navSupervisor?.classList.add("hidden");
        navSupervisor?.classList.remove("inline-flex");
        mobSupervisor?.classList.add("hidden");
        navGuide?.classList.add("hidden");
        navGuide?.classList.remove("inline-flex");
        mobGuideMenu?.classList.add("hidden");
        navPersonalSettings?.classList.add("hidden");
        navPersonalSettings?.classList.remove("inline-flex");
        mobPersonalSettings?.classList.add("hidden");
        document.getElementById("personal-settings-modal")?.classList.add("hidden");
        document.body.classList.remove("overflow-hidden");
        return;
      }

      badge.classList.remove("hidden");
      badge.classList.add("inline-flex");
      navPersonalSettings?.classList.remove("hidden");
      navPersonalSettings?.classList.add("inline-flex");
      mobPersonalSettings?.classList.remove("hidden");
      btnStaffLogin.classList.add("hidden");
      btnStudentLogin.classList.add("hidden");
      btnParentLogin?.classList.add("hidden");
      stuDivider.classList.add("hidden");
      btnLogout.classList.remove("hidden");
      mobLogout?.classList.remove("hidden");
      btnPushAlerts?.classList.remove("hidden");
      if (typeof refreshPushState === "function") refreshPushState();

      const guideRole = currentSession.role === "AD"
        ? "AD"
        : currentSession.role === "COACH" ? "COACH" : currentSession.role === "STUDENT" ? "STUDENT" : "";
      const guideLabel = guideRole === "AD" ? "AD Guide" : guideRole === "COACH" ? "Coach Guide" : guideRole === "STUDENT" ? "Student Guide" : "Guide";
      navGuide?.classList.toggle("hidden", !guideRole);
      navGuide?.classList.toggle("inline-flex", Boolean(guideRole));
      mobGuideMenu?.classList.toggle("hidden", !guideRole);
      if (navGuideLabel) navGuideLabel.textContent = guideLabel;
      if (guideRole) {
        navGuide.onclick = () => window.openFeatureGuide?.(guideRole);
        mobGuideMenu.onclick = () => window.openFeatureGuide?.(guideRole);
      }

      navChat.classList.remove("hidden");
      navChat.classList.add("inline-flex");
      mobChat.classList.remove("hidden");
      mobChat.classList.add("inline-flex");

      if (currentSession.role === "PARENT") {
        if (roleLabel) roleLabel.textContent = `Parent: ${currentSession.name}`;
        navChat.classList.add("hidden");
        navChat.classList.remove("inline-flex");
        mobChat.classList.add("hidden");
        mobChat.classList.remove("inline-flex");
        navAdmin.classList.add("hidden");
        mobAdmin.classList.add("hidden");
        navStudent.classList.remove("hidden");
        navStudent.classList.add("inline-flex");
        mobStudent.classList.remove("hidden");
        navStudent.onclick = () => switchMainView("parent");
        mobStudent.onclick = () => switchMainView("parent");
        const navStudentLabel = navStudent.querySelector("span");
        if (navStudentLabel) navStudentLabel.textContent = "My Family";
        if (mobStudent) mobStudent.textContent = "My Family";
      } else if (currentSession.role === "STUDENT") {
        if (roleLabel) roleLabel.textContent = `Student: ${currentSession.name}`;
        navStudent.classList.remove("hidden");
        navStudent.classList.add("inline-flex");
        mobStudent.classList.remove("hidden");
        navAdmin.classList.add("hidden");
        mobAdmin.classList.add("hidden");
        navStudent.onclick = () => switchMainView("student");
        mobStudent.onclick = () => switchMainView("student");
        const navStudentLabel = navStudent.querySelector("span");
        if (navStudentLabel) navStudentLabel.textContent = "My Sports";
        if (mobStudent) mobStudent.textContent = "My Sports";
      } else if (currentSession.role === "SUPERVISOR") {
        if (roleLabel) roleLabel.textContent = `${currentSession.recruiterAccess ? "Recruiter" : "Supervisor"}: ${currentSession.name}`;
        const supervisorLabel = currentSession.recruiterAccess ? "Recruiter" : "Supervisor";
        const supervisorSpan = navSupervisor?.querySelector("span");
        if (supervisorSpan) supervisorSpan.textContent = supervisorLabel;
        if (mobSupervisor) mobSupervisor.textContent = supervisorLabel;
        navAdmin.classList.add("hidden");
        navAdmin.classList.remove("inline-flex");
        mobAdmin.classList.add("hidden");
        navSupervisor?.classList.remove("hidden");
        navSupervisor?.classList.add("inline-flex");
        mobSupervisor?.classList.remove("hidden");
        navStudent.classList.add("hidden");
        mobStudent.classList.add("hidden");
        navChat.classList.add("hidden");
        navChat.classList.remove("inline-flex");
        mobChat.classList.add("hidden");
        mobChat.classList.remove("inline-flex");
      } else if (currentSession.role === "NURSE") {
        if (roleLabel) roleLabel.textContent = `School Nurse: ${currentSession.name}`;
        navAdmin.classList.remove("hidden");
        navAdmin.classList.add("inline-flex");
        mobAdmin.classList.remove("hidden");
        if (navAdminLabel) navAdminLabel.textContent = "Nurse Physicals";
        navStudent.classList.add("hidden");
        mobStudent.classList.add("hidden");
        navChat.classList.add("hidden");
        navChat.classList.remove("inline-flex");
        mobChat.classList.add("hidden");
        mobChat.classList.remove("inline-flex");
      } else {
        if (roleLabel) roleLabel.textContent = `${currentSession.role === "AD" ? "Athletic Director" : "Coach"}: ${currentSession.name}`;
        navAdmin.classList.remove("hidden");
        navAdmin.classList.add("inline-flex");
        mobAdmin.classList.remove("hidden");
        if (navAdminLabel) navAdminLabel.textContent = currentSession.role === "AD" ? "AD Admin Center" : "Coach Portal";
        navStudent.classList.add("hidden");
        mobStudent.classList.add("hidden");
        navChat.classList.remove("hidden");
        navChat.classList.add("inline-flex");
        mobChat.classList.remove("hidden");
        mobChat.classList.add("inline-flex");
      }
      const supervisorVisible = currentSession.role === "SUPERVISOR" || currentSession.supervisorActive === true;
      navSupervisor?.classList.toggle("hidden", !supervisorVisible);
      navSupervisor?.classList.toggle("inline-flex", supervisorVisible);
      mobSupervisor?.classList.toggle("hidden", !supervisorVisible);
      updateUnreadChatBadges();
      if (activeSportPageId) {
        const activeTeam = state.teams.find(t => t.id === activeSportPageId);
        if (activeTeam) renderSportPageContent(activeTeam);
      }
    }

    function scrollPortalViewToTop(view) {
      if (!view) return;
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      view.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
    window.scrollPortalViewToTop = scrollPortalViewToTop;
    window.persistCurrentSession = function () {
      if (currentSession) saveSession(currentSession, isSessionPersistent());
    };

    function updateThemeToggle() {
      const button = document.getElementById("btn-theme-toggle");
      if (!button) return;
      const dark = document.documentElement.classList.contains("dark");
      button.textContent = dark ? "☀️ Light" : "🌙 Dark";
      button.setAttribute("aria-pressed", dark ? "true" : "false");
      button.title = dark ? "Switch to light mode" : "Switch to dark mode";
    }

    function setTheme(theme) {
      const dark = theme === "dark";
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
      const themeColor = document.querySelector('meta[name="theme-color"]');
      if (themeColor) themeColor.setAttribute("content", dark ? "#061529" : "#0B2341");
      try {
        localStorage.setItem("csw-theme", dark ? "dark" : "light");
      } catch (error) {}
      updateThemeToggle();
    }

    function toggleTheme() {
      setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark");
    }
    window.toggleTheme = toggleTheme;

    function animateViewIn(element, options = {}) {
      if (!element || element.classList.contains("hidden")) return;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
      const animationClass = options.rise === false ? "csw-view-fade" : "csw-view-enter";
      window.clearTimeout(element.cswViewEnterTimer);
      element.classList.remove("csw-view-enter", "csw-view-fade");
      void element.offsetWidth;
      element.classList.add(animationClass);
      element.cswViewEnterTimer = window.setTimeout(() => element.classList.remove(animationClass), 400);
    }
    window.animateViewIn = animateViewIn;

    function goToPortalHome() {
      const pub = document.getElementById("public-view");
      if (pub && !pub.classList.contains("hidden")) {
        scrollToSection("top");
        return;
      }
      switchMainView("public");
    }
    window.goToPortalHome = goToPortalHome;

    const VIEW_ROUTE_MODES = {
      admin: "admin",
      coach: "admin",
      supervisor: "admin",
      student: "student",
      parent: "parent",
      chat: "chat"
    };

    const VIEW_ROUTE_ROLES = {
      admin: ["AD", "COACH", "NURSE", "SUPERVISOR", "PARENT"],
      coach: ["AD", "COACH"],
      supervisor: ["AD", "COACH", "NURSE", "SUPERVISOR", "PARENT"],
      student: ["STUDENT"],
      parent: ["PARENT"],
      chat: ["AD", "COACH", "STUDENT"]
    };

    const GUIDE_ROUTE_ROLES = {
      ad: "AD",
      coach: "COACH",
      student: "STUDENT"
    };

    function getViewRouteName() {
      const match = window.location.hash.match(/^#view\/([a-z-]+)$/);
      return match && VIEW_ROUTE_MODES[match[1]] ? match[1] : "";
    }

    function viewRouteForSession(session = currentSession) {
      if (!session) return "";
      if (session.role === "AD" || session.role === "NURSE") return "admin";
      if (session.role === "SUPERVISOR") return "admin";
      if (session.role === "COACH") return "coach";
      if (session.role === "STUDENT") return "student";
      if (session.role === "PARENT") return session.supervisorActive === true ? "supervisor" : "parent";
      return "";
    }

    function getGuideRouteRole() {
      const match = window.location.hash.match(/^#guide\/([a-z]+)$/);
      return match ? GUIDE_ROUTE_ROLES[match[1]] || "" : "";
    }

    function setGuideRoute(role) {
      if (!role || /^#attendance=/.test(window.location.hash)) return;
      const slug = String(role).toLowerCase();
      if (!GUIDE_ROUTE_ROLES[slug]) return;
      const nextHash = `#guide/${slug}`;
      if (window.location.hash === nextHash) return;
      history.replaceState({ ...(history.state || {}), christwoodGuide: slug }, "",
        `${window.location.pathname}${window.location.search}${nextHash}`);
    }

    function clearGuideRoute() {
      if (!/^#guide\//.test(window.location.hash)) return;
      history.replaceState({ ...(history.state || {}), christwoodGuide: null }, "",
        `${window.location.pathname}${window.location.search}`);
    }

    function setViewRoute(view) {
      if (!view || /^#attendance=/.test(window.location.hash)) return;
      const routeName = view === "admin" ? viewRouteForSession() : view;
      if (!routeName) return;
      const nextHash = `#view/${routeName}`;
      if (window.location.hash === nextHash) return;
      history.replaceState({ ...(history.state || {}), christwoodView: routeName }, "",
        `${window.location.pathname}${window.location.search}${nextHash}`);
    }

    function clearViewRoute() {
      if (!/^#view\//.test(window.location.hash)) return;
      history.replaceState({ ...(history.state || {}), christwoodView: null }, "",
        `${window.location.pathname}${window.location.search}`);
    }

    function openLoginForViewRoute(routeName) {
      if (routeName === "student") {
        if (document.getElementById("student-login-modal")?.classList.contains("hidden")) openStudentLoginModal();
        return;
      }
      if (routeName === "parent") {
        const modal = document.getElementById("parent-login-modal");
        if (modal?.classList.contains("hidden")) window.AdvancedFeatures?.openParentLoginModal?.();
        else if (!modal) openLoginModal();
        return;
      }
      if (document.getElementById("login-modal")?.classList.contains("hidden")) openLoginModal();
    }

    function ownViewMode() {
      const ownRoute = viewRouteForSession();
      return VIEW_ROUTE_MODES[ownRoute] || ownRoute || "public";
    }

    function syncViewWithLocation() {
      const guideRole = getGuideRouteRole();
      if (guideRole) {
        if (!currentSession) {
          openLoginForViewRoute(guideRole.toLowerCase());
          return;
        }
        if (!(window.FeatureGuideTools?.canViewGuide?.(guideRole) ?? false)) {
          showToast("This guide is not available for your account.", "error");
          switchMainView(ownViewMode(), true);
          return;
        }
        window.currentGuideRole = guideRole;
        switchMainView("guide");
        return;
      }
      const routeName = getViewRouteName();
      if (routeName) {
        if (!currentSession) {
          openLoginForViewRoute(routeName);
          return;
        }
        if (!(VIEW_ROUTE_ROLES[routeName] || []).includes(currentSession.role)) {
          showToast("This link belongs to a different account type. Showing the public site.", "error");
          switchMainView("public", true);
          return;
        }
        if (routeName === "admin" || routeName === "supervisor") {
          if (!["AD", "COACH", "NURSE", "SUPERVISOR"].includes(currentSession.role) && !currentSession.supervisorActive) {
            showToast("You do not have supervising work assigned right now.", "info");
            switchMainView(ownViewMode(), true);
            return;
          }
        }
        switchMainView(VIEW_ROUTE_MODES[routeName]);
        return;
      }
      const guideVisible = !document.getElementById("feature-guide-view")?.classList.contains("hidden");
      if (guideVisible) {
        switchMainView(ownViewMode(), true);
        return;
      }
      const privateViewVisible = ["admin-view", "student-portal-view", "parent-portal-view", "team-chat-view"]
        .some(id => document.getElementById(id) && !document.getElementById(id).classList.contains("hidden"));
      if (privateViewVisible && !activeSportPageId && !activeCustomPageSlug &&
          document.getElementById("big-event-view")?.classList.contains("hidden")) {
        switchMainView("public", true);
      }
    }

    function isClassicAdminContext() {
      const params = new URLSearchParams(window.location.search);
      return params.get("classic") === "1" ||
        params.get("pane") === "1" ||
        document.documentElement.classList.contains("admin-pane-embed") ||
        window.parent !== window;
    }
    window.isClassicAdminContext = isClassicAdminContext;

    function reactAdminFrame() {
      return document.getElementById("react-admin-frame");
    }

    function reactAdminUrl(tab = "", options = {}) {
      const url = new URL("react-admin/shell.html", window.location.href);
      if (tab) url.searchParams.set("tab", tab);
      if (options.teamId) url.searchParams.set("team", options.teamId);
      if (options.studentEmail) url.searchParams.set("student", options.studentEmail);
      url.searchParams.set("embedded", "1");
      return url;
    }

    function syncReactAdminLocation(tab = "", options = {}) {
      const url = new URL(window.location.href);
      if (tab) url.searchParams.set("adminTab", tab);
      else url.searchParams.delete("adminTab");
      if (options.teamId) url.searchParams.set("team", options.teamId);
      else url.searchParams.delete("team");
      if (options.studentEmail) url.searchParams.set("student", options.studentEmail);
      else url.searchParams.delete("student");
      url.hash = "#view/admin";
      history.replaceState({ ...(history.state || {}), christwoodView: "admin" }, "", url.toString());
    }

    function positionReactAdminEmbed() {
      const header = document.querySelector("body > header");
      const top = header ? Math.max(0, Math.round(header.getBoundingClientRect().bottom)) : 0;
      document.documentElement.style.setProperty("--react-admin-top", `${top}px`);
    }

    function renderReactAdminShell() {
      const adminView = document.getElementById("admin-view");
      if (!adminView || !reactAdminFrame()) return;
      adminView.classList.add("admin-react-embed");
      document.body.classList.add("react-admin-active");
      positionReactAdminEmbed();
      bindReactAdminBridge();
    }
    window.renderReactAdminShell = renderReactAdminShell;

    function closeReactAdminShell() {
      document.getElementById("admin-view")?.classList.remove("admin-react-embed");
      document.body.classList.remove("react-admin-active");
    }
    window.closeReactAdminShell = closeReactAdminShell;

    function openReactAdminTab(tab = "", options = {}) {
      const frame = reactAdminFrame();
      if (!frame) return false;
      renderReactAdminShell();
      const query = new URLSearchParams(window.location.search);
      const loaded = Boolean(frame.dataset.loaded);
      const requested = tab || (!loaded ? query.get("adminTab") || "" : "");
      const teamId = options.teamId || (!tab && !loaded ? query.get("team") || "" : "");
      const studentEmail = options.studentEmail || (!tab && !loaded ? query.get("student") || "" : "");
      const needsReload = !loaded || Boolean(teamId) || Boolean(studentEmail);
      if (needsReload) {
        const nextSrc = reactAdminUrl(requested, { teamId, studentEmail }).toString();
        delete frame.dataset.loaded;
        if (frame.getAttribute("src") !== nextSrc) frame.src = nextSrc;
      } else if (requested && frame.contentWindow) {
        frame.contentWindow.postMessage({ type: "csw-admin-navigate", tab: requested }, window.location.origin);
      }
      if (!loaded || tab || teamId || studentEmail) {
        syncReactAdminLocation(requested, { teamId, studentEmail });
      }
      return true;
    }
    window.openReactAdminTab = openReactAdminTab;

    function openAdminWorkspace(tab = "", options = {}) {
      if (isClassicAdminContext()) {
        switchMainView("admin", options.preserveScroll === true);
        if (tab && typeof window.switchAdminTab === "function") {
          window.switchAdminTab(tab, options.switchOptions || {});
        }
        return false;
      }
      switchMainView("admin", options.preserveScroll === true);
      openReactAdminTab(tab, options);
      return true;
    }
    window.openAdminWorkspace = openAdminWorkspace;
    window.openReactAdmin = openAdminWorkspace;

    function bindReactAdminBridge() {
      if (window.__reactAdminBridgeBound) return;
      window.__reactAdminBridgeBound = true;
      window.addEventListener("resize", () => {
        if (document.getElementById("admin-view")?.classList.contains("admin-react-embed")) positionReactAdminEmbed();
      });
      window.addEventListener("message", event => {
        if (event.origin !== window.location.origin) return;
        if (event.data?.type === "csw-open-public") {
          switchMainView("public");
          return;
        }
        if (event.data?.type === "csw-admin-tab-changed") {
          const url = new URL(window.location.href);
          const tab = String(event.data.tab || "");
          if (tab) url.searchParams.set("adminTab", tab);
          else url.searchParams.delete("adminTab");
          url.hash = "#view/admin";
          history.replaceState({ ...(history.state || {}), christwoodView: "admin" }, "", url.toString());
          return;
        }
        if (event.data?.type === "csw-preview-exit") {
          const frame = reactAdminFrame();
          if (!frame) return;
          const query = new URLSearchParams(window.location.search);
          const nextSrc = reactAdminUrl(query.get("adminTab") || "", {
            teamId: query.get("team") || "",
            studentEmail: query.get("student") || ""
          }).toString();
          delete frame.dataset.loaded;
          frame.src = nextSrc;
        }
      });
    }

    function switchMainView(view, preserveScroll = false) {
      if (requiresFirstLoginPasswordChange(currentSession?.role) && currentSession.mustChangePassword) {
        openMandatoryStudentPasswordModal();
        return;
      }
      if (!navigator.onLine) {
        showToast("You are offline. Showing saved information.", "error");
      }

      if (activeSportPageId) {
        activeSportPageId = null;
        if (getSportPageRouteTeamId()) {
          history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      }

      const pub = document.getElementById("public-view");
      const sportView = document.getElementById("sport-detail-view");
      const customView = document.getElementById("custom-page-view");
      const bigEventView = document.getElementById("big-event-view");
      const pageEditorView = document.getElementById("page-editor-view");
      const bigEventEditorView = document.getElementById("big-event-editor-view");
      const chat = document.getElementById("team-chat-view");
      const stu = document.getElementById("student-portal-view");
      const parent = document.getElementById("parent-portal-view");
      const adm = document.getElementById("admin-view");
      const guide = document.getElementById("feature-guide-view");
      const attendance = document.getElementById("attendance-checkin-view");
      const viewElements = [pub, sportView, customView, bigEventView, pageEditorView, bigEventEditorView, chat, stu, parent, adm, guide, attendance];
      const activeViewBefore = viewElements.find(element => element && !element.classList.contains("hidden"));
      if (view !== "admin") closeReactAdminShell();

      if (activeCustomPageSlug) {
        activeCustomPageSlug = null;
        if (typeof getCustomPageRouteSlug === "function" && getCustomPageRouteSlug()) {
          history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      }

      pub.classList.add("hidden");
      sportView.classList.add("hidden");
      customView?.classList.add("hidden");
      bigEventView?.classList.add("hidden");
      pageEditorView?.classList.add("hidden");
      bigEventEditorView?.classList.add("hidden");
      if (window.location.hash.startsWith("#event/")) {
        history.replaceState(null, "", window.location.pathname + window.location.search);
        window.EventPlanner?.resetPublicState?.();
      }
      chat.classList.add("hidden");
      stu.classList.add("hidden");
      parent?.classList.add("hidden");
      adm.classList.add("hidden");
      guide?.classList.add("hidden");
      attendance?.classList.add("hidden");

      const finishViewSwitch = () => {
        if (/^#attendance=/.test(window.location.hash) && window.AdvancedFeatures?.routeAttendanceCheckin) {
          window.AdvancedFeatures.routeAttendanceCheckin();
        }
        if (!preserveScroll) {
          const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
          window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
        }
      };

      if (view === "chat") {
        if (!currentSession || currentSession.role === "PARENT") {
          showToast("Please sign in as a Coach, AD, or Student-Athlete to access Team Chat.", "error");
          pub.classList.remove("hidden");
          finishViewSwitch();
          return;
        }
        chat.classList.remove("hidden");
        renderTeamChatHub();
        setViewRoute("chat");
        setPortalDocumentTitle("Team Chat");
      } else if (view === "parent") {
        if (!currentSession || currentSession.role !== "PARENT") {
          pub.classList.remove("hidden");
          finishViewSwitch();
          return;
        }
        parent?.classList.remove("hidden");
        if (typeof AdvancedFeatures !== "undefined" && AdvancedFeatures.renderParentPortal) AdvancedFeatures.renderParentPortal();
        setViewRoute("parent");
        setPortalDocumentTitle("My Family");
      } else if (view === "student") {
        if (!currentSession || currentSession.role !== "STUDENT") {
          pub.classList.remove("hidden");
          finishViewSwitch();
          return;
        }
        stu.classList.remove("hidden");
        renderStudentPortal();
        setViewRoute("student");
        setPortalDocumentTitle("My Sports");
      } else if (view === "admin") {
        if (!currentSession || (!["AD", "COACH", "NURSE", "SUPERVISOR"].includes(currentSession.role) && !currentSession.supervisorActive)) {
          pub.classList.remove("hidden");
          finishViewSwitch();
          return;
        }
        adm.classList.remove("hidden");
        if (isClassicAdminContext()) {
          renderAdminPortal();
        } else {
          renderReactAdminShell();
          openReactAdminTab();
        }
        setViewRoute("admin");
        setPortalDocumentTitle(currentSession.recruiterAccess ? "Recruiter Portal" : currentSession.role === "AD" ? "AD Admin Center" : currentSession.role === "NURSE" ? "Nurse Portal" : currentSession.role === "SUPERVISOR" || currentSession.supervisorActive ? "Supervisor Workspace" : "Coach Portal");
      } else if (view === "guide") {
        if (!currentSession || !["AD", "COACH", "STUDENT"].includes(currentSession.role)) {
          pub.classList.remove("hidden");
          finishViewSwitch();
          return;
        }
        const role = window.currentGuideRole || currentSession.role;
        const canView = window.FeatureGuideTools?.canViewGuide?.(role) ?? false;
        if (!canView) {
          showToast("This feature guide is not available for your account.", "error");
          pub.classList.remove("hidden");
          finishViewSwitch();
          return;
        }
        guide?.classList.remove("hidden");
        window.FeatureGuideTools?.renderGuide?.(role);
        setGuideRoute(role);
        setPortalDocumentTitle(`${role === "AD" ? "AD" : role === "COACH" ? "Coach" : "Student"} Guide`);
      } else {
        pub.classList.remove("hidden");
        if (typeof refreshPublicStaffDirectory === "function") refreshPublicStaffDirectory();
        renderPublicPortal();
        clearViewRoute();
        clearGuideRoute();
        setPortalDocumentTitle("");
      }
      const activeViewAfter = viewElements.find(element => element && !element.classList.contains("hidden"));
      if (!preserveScroll && activeViewAfter && activeViewAfter !== activeViewBefore) {
        animateViewIn(activeViewAfter, { rise: false });
      }
      finishViewSwitch();
    }

    function openLoginModal() {
      resetStaffLoginModal();
      document.getElementById("login-modal").classList.remove("hidden");
    }

    function openStaffAccess() {
      if (currentSession && ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(currentSession.role)) {
        openAdminWorkspace();
        return;
      }
      openLoginModal();
    }
    window.openStaffAccess = openStaffAccess;

    let activeMfaFactorId = null;
    let mfaFailedAttempts = 0;
    let mfaVerifying = false;
    let staffLoginBusy = false;
    let studentLoginBusy = false;
    let passwordOnlyRequested = false;
    const MFA_MAX_ATTEMPTS = 5;

    const authPolicyTools = typeof AuthPolicyTools !== "undefined"
      ? AuthPolicyTools
      : {
        normalizeEmailOtpMode: value => ["fallback", "disabled"].includes(String(value || "").trim().toLowerCase())
          ? String(value).trim().toLowerCase()
          : "required",
        shouldSendEmailOtp: mode => mode !== "disabled",
        canFallbackToPassword: mode => mode === "fallback",
        isEmailDeliveryError: () => true,
        describeEmailFailure: error => String(error?.message || error || "The email could not be sent.")
      };

    function getEmailOtpMode() {
      const configured = typeof AUTH_EMAIL_OTP_MODE !== "undefined" ? AUTH_EMAIL_OTP_MODE : "required";
      return authPolicyTools.normalizeEmailOtpMode(configured);
    }

    function setButtonLoading(button, message) {
      if (!button) return () => {};
      const originalHtml = button.innerHTML;
      const wasDisabled = button.disabled;
      const originalAriaBusy = button.getAttribute("aria-busy");
      const originalClassName = button.className;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      button.innerHTML = `
        <svg class="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M12 2a10 10 0 00-10 10h4a6 6 0 016-6V2z"></path>
        </svg>
        <span>${escapeHtml(message)}</span>`;
      button.classList.add("inline-flex", "items-center", "justify-center", "gap-2");
      return () => {
        button.innerHTML = originalHtml;
        button.disabled = wasDisabled;
        if (originalAriaBusy === null) button.removeAttribute("aria-busy");
        else button.setAttribute("aria-busy", originalAriaBusy);
        button.className = originalClassName;
      };
    }

    function resetStaffLoginModal() {
      pending2faUser = null;
      pendingStudentLogin = false;
      activeMfaFactorId = null;
      mfaFailedAttempts = 0;
      passwordOnlyRequested = false;
      const passwordOnlyBtn = document.getElementById("btn-password-only-signin");
      if (passwordOnlyBtn) passwordOnlyBtn.classList.add("hidden");
      document.getElementById("login-step-1").classList.remove("hidden");
      document.getElementById("login-step-2").classList.add("hidden");
      document.getElementById("twofa-code-input").value = "";
      document.getElementById("twofa-target-desc").textContent = "We sent a 6-digit verification code to your Christwood staff email.";
      document.querySelector("#login-step-2 button[type='submit']").innerHTML = "Verify Code &amp; Enter Staff Portal";
      document.querySelector("#login-modal h3").textContent = "Staff Sign In";
      const pwEl = document.getElementById("login-password");
      if (pwEl) pwEl.value = "";
    }

    function cancelStaffLogin() {
      resetStaffLoginModal();
      closeModal("login-modal");
    }

    async function sendStaffPasswordReset() {
      const emailInput = document.getElementById("login-email");
      const email = emailInput.value.trim().toLowerCase();
      if (!email || !emailInput.checkValidity()) {
        showToast("Enter a valid staff email address first.", "error");
        emailInput.focus();
        return;
      }
      if (!navigator.onLine) {
        showToast("You are offline. Please reconnect to request a password reset.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Cloud connection is not ready yet. Please try again in a moment.", "error");
        return;
      }

      const restoreButton = setButtonLoading(
        document.getElementById("btn-staff-password-reset"),
        "Sending reset link..."
      );
      try {
        const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin + window.location.pathname
        });
        if (error) {
          showToast(authPolicyTools.describeEmailFailure(error), "error");
          return;
        }
        showToast("If an account exists for this email, a reset request was accepted. Check your inbox and spam; delivery is not confirmed.", "info");
      } catch (err) {
        console.error("Staff password reset request error:", err);
        showToast("Could not request a password reset: " + (err.message || err), "error");
      } finally {
        restoreButton();
      }
    }

    async function handleStaffStep1(e) {
      e.preventDefault();
      if (staffLoginBusy) return;
      if (!navigator.onLine) {
        showToast("You are offline. Please reconnect to sign in.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Cloud connection is not ready yet. Please try again in a moment.", "error");
        return;
      }
      staffLoginBusy = true;
      const submitBtn = e.target.querySelector('button[type="submit"]');
      const restoreSubmitButton = setButtonLoading(submitBtn, "Signing in...");

      const abort = async (msg) => {
        await supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
        showToast(msg, "error");
      };

      try {
        pendingStudentLogin = false;
        const email = document.getElementById("login-email").value.trim().toLowerCase();
        const pass = document.getElementById("login-password").value;

        // 1. Verify staff password credentials first
        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password: pass });
        if (error) {
          passwordOnlyRequested = false;
          showToast("Login failed: " + error.message, "error");
          return;
        }

        // 2. Verify staff role in csw_profiles
        let found = null;
        const profileColumns = "id,email,full_name,role,phone,team_id,assigned_team_ids,avatar_url,admin_title,is_administrator,directory_visible,nurse_access,recruiter_access";
        let profileResult = await supabaseClient
          .from("csw_profiles")
          .select(profileColumns)
          .eq("id", data.user.id)
          .maybeSingle();
        if (profileResult.error && /recruiter_access/.test(profileResult.error.message || "")) {
          profileResult = await supabaseClient
            .from("csw_profiles")
            .select(profileColumns.replace(",recruiter_access", ""))
            .eq("id", data.user.id)
            .maybeSingle();
        }
        const { data: profileRow, error: profileErr } = profileResult;

        if (profileErr) {
          passwordOnlyRequested = false;
          await abort("Could not verify your staff profile: " + profileErr.message);
          return;
        }
        if (profileRow && ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(profileRow.role)) {
          found = {
            id: profileRow.id,
            role: profileRow.role,
            name: profileRow.full_name,
            email: profileRow.email,
            phone: profileRow.phone || "",
            assignedTeamIds: profileRow.assigned_team_ids || (profileRow.team_id ? [profileRow.team_id] : []),
            avatarUrl: profileRow.avatar_url || "",
            adminTitle: profileRow.admin_title || "",
            isAdministrator: profileRow.is_administrator === true,
            directoryVisible: profileRow.directory_visible !== false,
            nurseAccess: profileRow.nurse_access === true,
            recruiterAccess: profileRow.recruiter_access === true,
            mustChangePassword: data.user.user_metadata?.must_change_password === true
          };
          state.staffUsers = state.staffUsers.filter(u => u.id !== found.id);
          state.staffUsers.push(found);
          saveLocalCache();
        }

        if (!found) {
          passwordOnlyRequested = false;
          await abort("This account is not a staff account. Students: use Student Sign In.");
          return;
        }

        const otpMode = getEmailOtpMode();

        // A user who chose password-only sign-in still proved the password above.
        if (passwordOnlyRequested) {
          await finishStaffLogin(found, { emailVerified: false });
          return;
        }

        // 3. When the email code is disabled, keep the verified password session.
        if (!authPolicyTools.shouldSendEmailOtp(otpMode)) {
          await finishStaffLogin(found, { emailVerified: false });
          return;
        }

        // 4. Sign out the temporary password session so full login requires the Email OTP
        await supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});

        // 5. Send 6-digit Email OTP to the verified staff email
        const { error: otpErr } = await supabaseClient.auth.signInWithOtp({
          email: found.email,
          options: { shouldCreateUser: false }
        });

        if (otpErr) {
          console.error("Supabase Auth email send failed:", otpErr);
          if (authPolicyTools.canFallbackToPassword(otpMode) && authPolicyTools.isEmailDeliveryError(otpErr)) {
            const { data: retryData, error: retryError } = await supabaseClient.auth.signInWithPassword({ email, password: pass });
            if (!retryError && retryData?.user?.id === found.id) {
              await finishStaffLogin(found, { emailVerified: false });
              return;
            }
            console.error("Password-only fallback failed:", retryError);
          }
          showToast(authPolicyTools.describeEmailFailure(otpErr), "error");
          return;
        }

        pending2faUser = found;
        mfaFailedAttempts = 0;
        const passwordOnlyBtn = document.getElementById("btn-password-only-signin");
        if (passwordOnlyBtn) passwordOnlyBtn.classList.toggle("hidden", !authPolicyTools.canFallbackToPassword(otpMode));
        document.getElementById("login-step-1").classList.add("hidden");
        document.getElementById("login-step-2").classList.remove("hidden");
        document.getElementById("twofa-target-desc").textContent =
          `We sent a 6-digit verification code to ${found.email}. Enter it below to complete sign-in:`;
        document.getElementById("twofa-code-input").focus();
        showToast("Email verification code requested for " + found.email + ". Check inbox and spam; delivery is not confirmed.", "info");
      } catch (err) {
        console.error("Staff sign-in error:", err);
        showToast("Sign-in error: " + (err.message || err), "error");
      } finally {
        staffLoginBusy = false;
        restoreSubmitButton();
      }
    }

    async function resendStaffEmailOtp() {
      if (!pending2faUser || !supabaseClient) return;
      const btn = document.getElementById("btn-resend-email-otp");
      if (btn) btn.disabled = true;
      try {
        const { error } = await supabaseClient.auth.signInWithOtp({
          email: pending2faUser.email,
          options: { shouldCreateUser: false }
        });
        if (error) {
          showToast(authPolicyTools.describeEmailFailure(error), "error");
        } else {
          showToast("A new verification code was requested for " + pending2faUser.email + ". Check inbox and spam; delivery is not confirmed.", "info");
        }
      } finally {
        setTimeout(() => { if (btn) btn.disabled = false; }, 4000);
      }
    }

    function requestPasswordOnlySignIn() {
      returnToSignIn();
      passwordOnlyRequested = true;
      showToast("Enter your password to sign in without an email code.", "info");
    }

    function requiresFirstLoginPasswordChange(role) {
      return ["STUDENT", "PARENT", "AD", "COACH", "NURSE", "SUPERVISOR"].includes(role);
    }

    function finishPortalView(role) {
      if (/^#attendance=/.test(window.location.hash) && window.AdvancedFeatures?.routeAttendanceCheckin) {
        window.AdvancedFeatures.routeAttendanceCheckin();
        return;
      }
      const guideRole = typeof getGuideRouteRole === "function" ? getGuideRouteRole() : "";
      if (guideRole && (window.FeatureGuideTools?.canViewGuide?.(guideRole) ?? false)) {
        window.currentGuideRole = guideRole;
        switchMainView("guide");
        return;
      }
      switchMainView(role);
    }

    async function finishStaffLogin(user, { emailVerified = false } = {}) {
      passwordOnlyRequested = false;
      const staySignedIn = document.getElementById("staff-stay-signed-in").checked;
      saveSession({
        id: user.id,
        role: user.role,
        name: user.name,
        email: user.email,
        assignedTeamIds: getCoachTeamIds(user),
        nurseAccess: user.nurseAccess === true,
        recruiterAccess: user.recruiterAccess === true,
        mustChangePassword: user.mustChangePassword === true
      }, staySignedIn);
      await initSupabaseCloudSync();
      await window.AdvancedFeatures?.loadFeatureAccess?.(true);
      closeModal("login-modal");
      closeModal("student-login-modal");
      resetStaffLoginModal();
      if (!["NURSE", "SUPERVISOR"].includes(currentSession.role)) await initChatSession(false);
      if (currentSession.mustChangePassword) {
        openMandatoryStudentPasswordModal();
        showToast(emailVerified
          ? "Email verified. Set a new password before using the staff portal."
          : "Signed in with your password only. Set a new password before using the staff portal.", "info");
        return;
      }
      if (!currentSession.recruiterAccess && ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(currentSession.role)
          && typeof window.openAdminWorkspace === "function") {
        window.openAdminWorkspace();
        return;
      }
      finishPortalView("admin");
      if (!currentSession.recruiterAccess) window.maybeShowRoleTutorial?.(currentSession.role);
      if (emailVerified) {
        showToast(`Email verified! Welcome back, ${currentSession.name}.`, "success");
      } else {
        showToast("Signed in with your password only because email verification is unavailable. Ask an Athletic Director to configure Supabase Auth SMTP.", "error");
      }
    }

    async function finishStudentLogin(user, { emailVerified = false } = {}) {
      passwordOnlyRequested = false;
      const staySignedIn = document.getElementById("stu-stay-signed-in").checked;
      saveSession({
        id: user.id,
        role: "STUDENT",
        name: user.name,
        email: user.email,
        assignedTeamIds: [],
        grade: user.grade,
        avatarUrl: user.avatarUrl || "",
        mustChangePassword: user.mustChangePassword
      }, staySignedIn);
      await initSupabaseCloudSync();
      await window.AdvancedFeatures?.loadFeatureAccess?.(true);
      closeModal("login-modal");
      closeModal("student-login-modal");
      resetStaffLoginModal();
      await initChatSession(false);
      void showStudentEmailChangeNotice(currentSession.email);
      if (currentSession.mustChangePassword) {
        openMandatoryStudentPasswordModal();
        showToast(emailVerified
          ? "Email verified. Set a new password before using the student portal."
          : "Signed in with your password only. Set a new password before using the student portal.", "info");
        return;
      }
      finishPortalView("student");
      window.maybeShowRoleTutorial?.(currentSession.role);
      showToast(emailVerified
        ? `Email verified! Welcome back, ${currentSession.name}.`
        : `Signed in with your password only. Welcome, ${currentSession.name}.`,
        emailVerified ? "success" : "info");
    }

    async function verify2faCode(e) {
      e.preventDefault();
      if (mfaVerifying) return;
      const input = document.getElementById("twofa-code-input");
      const code = input.value.replace(/\D/g, "");
      if (code.length !== 6) {
        showToast("Enter the 6-digit code sent to your email.", "error");
        return;
      }
      if (!pending2faUser) {
        showToast("Missing verification session. Please sign in again.", "error");
        resetStaffLoginModal();
        return;
      }

      mfaVerifying = true;
      const submitBtn = e.target.querySelector('button[type="submit"]');
      const restoreSubmitButton = setButtonLoading(submitBtn, "Verifying code...");

      try {
        const { data: verifyData, error: verifyErr } = await supabaseClient.auth.verifyOtp({
          email: pending2faUser.email,
          token: code,
          type: "email"
        });

        if (verifyErr || !verifyData?.session) {
          mfaFailedAttempts++;
          input.value = "";
          if (mfaFailedAttempts >= MFA_MAX_ATTEMPTS) {
            resetStaffLoginModal();
            showToast("Too many incorrect codes. Please sign in again.", "error");
            return;
          }
          showToast(`Invalid or expired email code (${MFA_MAX_ATTEMPTS - mfaFailedAttempts} tries left).`, "error");
          input.focus();
          return;
        }

        const verifiedUser = pending2faUser;
        if (verifyData.user?.id !== verifiedUser.id) {
          await supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
          resetStaffLoginModal();
          showToast("The verification code matched a different account. Please sign in again.", "error");
          return;
        }
        const isStudent = pendingStudentLogin;
        if (isStudent) {
          await finishStudentLogin(verifiedUser, { emailVerified: true });
        } else {
          await finishStaffLogin(verifiedUser, { emailVerified: true });
        }
      } catch (err) {
        console.error("Email OTP verify error:", err);
        showToast("Verification error: " + (err.message || err), "error");
      } finally {
        mfaVerifying = false;
        restoreSubmitButton();
      }
    }

    function openStudentLoginModal() {
      passwordOnlyRequested = false;
      document.getElementById("student-login-modal").classList.remove("hidden");
    }

    async function handleStudentLogin(e) {
      e.preventDefault();
      if (studentLoginBusy) return;
      if (!navigator.onLine) {
        showToast("You are offline. Please reconnect to sign in.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Cloud connection is not ready yet. Please try again in a moment.", "error");
        return;
      }
      studentLoginBusy = true;
      const restoreSubmitButton = setButtonLoading(
        e.target.querySelector('button[type="submit"]'),
        "Signing in..."
      );
      try {
        const email = document.getElementById("stu-login-email").value.trim().toLowerCase();
        const pass = document.getElementById("stu-login-pass").value;

        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password: pass });
        if (error || !data?.user) {
          passwordOnlyRequested = false;
          showToast("Login failed: " + (error?.message || "Could not verify this account."), "error");
          return;
        }

        const { data: profile, error: profileError } = await supabaseClient
          .from("csw_profiles")
          .select("id,email,full_name,role,grade,avatar_url")
          .eq("id", data.user.id)
          .maybeSingle();
        if (profileError || !profile || profile.role !== "STUDENT" || String(profile.grade).toLowerCase() === "archived") {
          passwordOnlyRequested = false;
          await supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
          showToast(profileError
            ? "Could not verify your student profile: " + profileError.message
            : String(profile?.grade).toLowerCase() === "archived"
              ? "This student account has been archived. Contact the Athletic Director for assistance."
              : "This account is not a student account.", "error");
          return;
        }
        const stu = {
          id: profile.id,
          name: profile.full_name,
          email: profile.email,
          grade: profile.grade || "9",
          role: "STUDENT",
          avatarUrl: profile.avatar_url || "",
          mustChangePassword: data.user.user_metadata?.must_change_password !== false
        };
        document.getElementById("stu-login-pass").value = "";

        const otpMode = getEmailOtpMode();
        if (passwordOnlyRequested || !authPolicyTools.shouldSendEmailOtp(otpMode)) {
          await finishStudentLogin(stu, { emailVerified: false });
          return;
        }

        const { error: signOutError } = await supabaseClient.auth.signOut({ scope: "local" });
        if (signOutError) {
          showToast("Could not safely finish sign-in. Please try again.", "error");
          return;
        }
        const { error: otpError } = await supabaseClient.auth.signInWithOtp({
          email: stu.email,
          options: { shouldCreateUser: false }
        });
        if (otpError) {
          console.error("Supabase Auth student email send failed:", otpError);
          if (authPolicyTools.canFallbackToPassword(otpMode) && authPolicyTools.isEmailDeliveryError(otpError)) {
            const { data: retryData, error: retryError } = await supabaseClient.auth.signInWithPassword({ email, password: pass });
            if (!retryError && retryData?.user?.id === stu.id) {
              await finishStudentLogin(stu, { emailVerified: false });
              return;
            }
            console.error("Password-only student fallback failed:", retryError);
          }
          showToast(authPolicyTools.describeEmailFailure(otpError), "error");
          return;
        }
        pending2faUser = stu;
        pendingStudentLogin = true;
        mfaFailedAttempts = 0;
        const passwordOnlyBtn = document.getElementById("btn-password-only-signin");
        if (passwordOnlyBtn) passwordOnlyBtn.classList.toggle("hidden", !authPolicyTools.canFallbackToPassword(otpMode));
        document.getElementById("twofa-target-desc").textContent =
          `We sent a 6-digit verification code to ${stu.email}. Enter it below to complete student sign-in:`;
        document.querySelector("#login-step-2 button[type='submit']").innerHTML = "Verify Code &amp; Enter Student Portal";
        document.querySelector("#login-modal h3").textContent = "Student Verification";
        document.getElementById("login-step-1").classList.add("hidden");
        document.getElementById("login-step-2").classList.remove("hidden");
        closeModal("student-login-modal");
        document.getElementById("login-modal").classList.remove("hidden");
        document.getElementById("twofa-code-input").focus();
        showToast("Student verification code requested for " + stu.email + ". Check inbox and spam; delivery is not confirmed.", "info");
      } finally {
        studentLoginBusy = false;
        restoreSubmitButton();
      }
    }

    function returnToSignIn() {
      if (pendingStudentLogin) {
        resetStaffLoginModal();
        closeModal("login-modal");
        openStudentLoginModal();
        return;
      }
      resetStaffLoginModal();
    }

    function openMandatoryStudentPasswordModal() {
      if (document.getElementById("first-login-password-modal")) return;
      const portalLabel = currentSession?.role === "PARENT"
        ? "family portal"
        : ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(currentSession?.role)
          ? "staff portal"
          : "student portal";
      const wrap = document.createElement("div");
      wrap.id = "first-login-password-modal";
      wrap.className = "fixed inset-0 z-[60] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4";
      wrap.innerHTML = `
        <div class="bg-white rounded-2xl max-w-md w-full p-6 sm:p-8 shadow-2xl">
          <span class="text-xs font-bold uppercase tracking-wider text-christwood-royal">First Sign In</span>
          <h2 class="font-display text-2xl font-bold text-christwood-blue uppercase mt-1">Change Your Password</h2>
          <p class="text-sm text-slate-600 mt-2 mb-5">Your temporary password must be changed before you can access the ${portalLabel}.</p>
          <form onsubmit="handleFirstLoginStudentPasswordChange(event)" class="space-y-3">
            <input type="password" id="first-login-current-pass" required autocomplete="current-password" placeholder="Current temporary password" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
            <input type="password" id="first-login-new-pass" required minlength="8" autocomplete="new-password" placeholder="New password" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
            <p class="text-[11px] text-slate-500">Use at least 8 characters with a lowercase letter, an uppercase letter, a number, and a symbol.</p>
            <button type="submit" class="w-full py-3 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white font-bold text-sm">Save New Password</button>
            <button type="button" onclick="requestLogout('Signed out without changing your password.')" class="w-full py-2.5 rounded-xl border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 font-bold text-xs">Sign out instead</button>
          </form>
        </div>`;
      document.body.appendChild(wrap);
    }

    async function handleFirstLoginStudentPasswordChange(e) {
      e.preventDefault();
      if (!currentSession || !requiresFirstLoginPasswordChange(currentSession.role) || !currentSession.mustChangePassword) {
        showToast("There is no required first-login password change.", "error");
        return;
      }
      const oldPassword = document.getElementById("first-login-current-pass").value;
      const newPassword = document.getElementById("first-login-new-pass").value;
      const passwordError = AuthPolicyTools.validatePassword(newPassword);
      if (passwordError) {
        showToast(passwordError, "error");
        return;
      }
      if (newPassword === oldPassword) {
        showToast("The new password must be different from the temporary password.", "error");
        return;
      }
      const currentPasswordError = await verifyCurrentPassword(currentSession.email, oldPassword);
      if (currentPasswordError) {
        showToast(currentPasswordError, "error");
        return;
      }
      const { error } = await supabaseClient.auth.updateUser({
        password: newPassword,
        current_password: oldPassword,
        data: { must_change_password: false }
      });
      if (error) {
        showToast("Could not update password: " + error.message, "error");
        return;
      }
      currentSession.mustChangePassword = false;
      saveSession(currentSession, isSessionPersistent());
      document.getElementById("first-login-password-modal")?.remove();
      const targetView = currentSession.role === "PARENT"
        ? "parent"
        : ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(currentSession.role)
          ? "admin"
          : "student";
      finishPortalView(targetView);
      if (!currentSession.recruiterAccess) window.maybeShowRoleTutorial?.(currentSession.role);
      showToast(`Password updated. Welcome to the ${targetView === "parent" ? "family" : targetView === "admin" ? "staff" : "student"} portal.`, "success");
    }
