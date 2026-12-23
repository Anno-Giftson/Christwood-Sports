    let calendarCursor = null;
    let galleryPhotoLimit = 12;
    let galleryVideoLimit = 8;
    let publicExcusalRows = [];
    let publicExcusalsLoaded = false;
    let publicStaffRows = [];
    let publicStaffLoaded = false;
    let publicStaffLoading = false;
    let privateTeamPageState = { teamId: "", loading: false, data: null, error: "", requestId: 0 };

    const FORM_UPLOAD_BUCKET = "form-uploads";
    const FORM_FILE_ACCEPT = "image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv";
    const FORM_FILE_MAX_BYTES = 25 * 1024 * 1024;

    function getFormSubmitterKey() {
      const storageKey = "christwood-form-submitter";
      let value = "";
      try { value = localStorage.getItem(storageKey) || ""; } catch {}
      if (value.length >= 8) return value;
      value = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `visitor-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      try { localStorage.setItem(storageKey, value); } catch {}
      return value;
    }

    function getFormSubmissionIdentity() {
      return currentSession?.id ? `user:${currentSession.id}` : `visitor:${getFormSubmitterKey()}`;
    }

    function formCountKey(formId, limit) {
      return `christwood-form-count:${formId}:${getFormSubmissionIdentity()}:${Number(limit) || 0}`;
    }

    function getLocalFormSubmissionCount(formId, limit = 0) {
      try {
        return Number(localStorage.getItem(formCountKey(formId, limit))) || 0;
      } catch {
        return 0;
      }
    }

    function setLocalFormSubmissionCount(formId, count, limit = 0) {
      try {
        localStorage.setItem(formCountKey(formId, limit), String(Math.max(0, Number(count) || 0)));
      } catch {}
    }

    function incrementLocalFormSubmissionCount(formId, limit = 0) {
      const next = getLocalFormSubmissionCount(formId, limit) + 1;
      setLocalFormSubmissionCount(formId, next, limit);
      return next;
    }

    function safeFormFileName(name) {
      return String(name || "upload")
        .replace(/[^a-zA-Z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(-120) || "upload";
    }

    async function uploadPublicFormFile(file, folder, privateUploads = false) {
      if (!file) return null;
      if (!supabaseClient) throw new Error("Cloud connection is unavailable.");
      if (file.size > FORM_FILE_MAX_BYTES) {
        throw new Error(`${file.name || "This file"} is larger than 25 MB.`);
      }
      const bucket = privateUploads ? "form-private-uploads" : FORM_UPLOAD_BUCKET;
      const objectName = `${folder}/${typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}-${safeFormFileName(file.name)}`;
      const { error } = await supabaseClient.storage
        .from(bucket)
        .upload(objectName, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type || "application/octet-stream"
        });
      if (error) throw new Error(error.message || "File upload failed.");
      const publicData = privateUploads ? null : supabaseClient.storage.from(bucket).getPublicUrl(objectName);
      return {
        name: file.name || "Upload",
        url: privateUploads ? "" : (publicData?.data?.publicUrl || ""),
        type: file.type || "",
        size: file.size || 0,
        path: objectName,
        private: !!privateUploads
      };
    }

    function formatFormAnswerText(value) {
      if (value == null || value === "") return "";
      if (Array.isArray(value)) return value.map(formatFormAnswerText).filter(Boolean).join(", ");
      if (typeof value === "object") {
        if (value.url) return value.name ? `${value.name} (${value.url})` : String(value.url);
        return JSON.stringify(value);
      }
      return String(value);
    }

    function renderFormAnswerHtml(value) {
      if (value == null || value === "") return "—";
      if (Array.isArray(value)) {
        const parts = value.map(renderFormAnswerHtml).filter(part => part && part !== "—");
        return parts.length ? parts.join("<br>") : "—";
      }
      if (typeof value === "object" && value.private && value.path) {
        return `<button type="button" onclick="AdvancedFeatures.openPrivateFormFile('${escapeHtml(value.path)}')" class="text-left text-christwood-royal underline font-semibold">${escapeHtml(value.name || "Open private upload")}</button>`;
      }
      if (typeof value === "object" && value.url) {
        const url = safeExternalUrl(value.url);
        if (!url) return escapeHtml(value.name || "Uploaded file");
        return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="font-semibold text-christwood-royal underline">${escapeHtml(value.name || "Uploaded file")}</a>`;
      }
      return escapeHtml(formatFormAnswerText(value));
    }

    function formSubmissionLimit(form) {
      const limit = Number(form?.submissionLimit);
      return Number.isFinite(limit) && limit > 0 ? Math.min(100, Math.floor(limit)) : 0;
    }

    function formSubmissionLimitReached(form) {
      const limit = formSubmissionLimit(form);
      return limit > 0 && getLocalFormSubmissionCount(form.id, limit) >= limit;
    }

    async function saveTeamFormToCloud(form) {
      if (!supabaseClient) {
        return { ok: false, error: new Error("Cloud connection is unavailable.") };
      }
      const { data, error } = await supabaseClient.rpc("save_team_form", {
        p_team_id: form.teamId,
        p_form: form
      });
      if (!error) return { ok: true, form: data };
      const missing = error.code === "PGRST202"
        || /could not find the function|function .* does not exist/i.test(error.message || "");
      return { ok: false, missing, error };
    }

    async function deleteTeamFormFromCloud(formId) {
      if (!supabaseClient) {
        return { ok: false, error: new Error("Cloud connection is unavailable.") };
      }
      const { data, error } = await supabaseClient.rpc("delete_team_form", { p_form_id: formId });
      if (!error) return { ok: true, deleted: data === true };
      const missing = error.code === "PGRST202"
        || /could not find the function|function .* does not exist/i.test(error.message || "");
      return { ok: false, missing, error };
    }

    function filterPortalGames(games, teams, filters = {}) {
      const seasonVal = filters.season || "ALL";
      const teamIds = Array.isArray(filters.teamIds) ? filters.teamIds : [];
      const statusVal = filters.status || "ALL";
      return games.filter(game => {
        const team = teams.find(item => item.id === game.teamId);
        if (seasonVal !== "ALL" && team?.season !== seasonVal) return false;
        if (teamIds.length && !teamIds.includes(game.teamId)) return false;
        if (statusVal !== "ALL" && game.status !== statusVal) return false;
        return true;
      });
    }

    function getSelectedSportIds() {
      return [...document.querySelectorAll("#filter-team-options input[type='checkbox']:checked")]
        .map(input => input.value);
    }

    function updateSportFilterLabel() {
      const label = document.getElementById("filter-team-label");
      if (!label) return;
      const selected = getSelectedSportIds();
      if (!selected.length) {
        label.textContent = "All Sports";
        label.title = "All sports";
        return;
      }
      if (selected.length === 1) {
        const team = getPublicSeasonData().teams.find(item => item.id === selected[0]);
        label.textContent = team?.name || "1 sport selected";
      } else {
        label.textContent = `${selected.length} sports selected`;
      }
      label.title = label.textContent;
    }

    function renderSportFilterOptions() {
      const container = document.getElementById("filter-team-options");
      if (!container) return;
      const previous = new Set(getSelectedSportIds());
      const teams = getPublicSeasonData().teams;
      const validIds = new Set(teams.map(team => team.id));
      const selected = new Set([...previous].filter(id => validIds.has(id)));
      const seasonOrder = getPortalSeasonList().map(season => season.name);
      container.innerHTML = seasonOrder.map(season => {
        const seasonTeams = teams.filter(team => team.season === season);
        if (!seasonTeams.length) return "";
        const label = typeof seasonLabel === "function" ? seasonLabel(season) : PortalTools.formatSeason(season);
        return `<div class="pt-2 first:pt-0">
          <div class="px-2 py-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">${escapeHtml(label)}</div>
          ${seasonTeams.map(team => `
            <label class="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer">
              <input type="checkbox" value="${escapeHtml(team.id)}" ${selected.has(team.id) ? "checked" : ""} onchange="handleSportFilterChange()" class="rounded border-slate-300 text-christwood-blue focus:ring-christwood-royal" />
              <span class="text-sm font-medium text-slate-700">${escapeHtml(team.name)}</span>
            </label>
          `).join("")}
        </div>`;
      }).join("");
      updateSportFilterLabel();
    }

    function handleSportFilterChange() {
      updateSportFilterLabel();
      renderPublicSchedule();
    }

    function clearSportFilter() {
      document.querySelectorAll("#filter-team-options input[type='checkbox']").forEach(input => {
        input.checked = false;
      });
      handleSportFilterChange();
    }

    function getPortalFilteredGames(includeStatusFilter = true) {
      const { teams, games } = getPublicSeasonData();
      const seasonEl = document.getElementById("filter-season");
      const statusEl = document.getElementById("filter-status");
      const seasonVal = seasonEl ? seasonEl.value : "ALL";
      const statusVal = includeStatusFilter && statusEl ? statusEl.value : "ALL";
      return filterPortalGames(games, teams, {
        season: seasonVal,
        teamIds: getSelectedSportIds(),
        status: statusVal
      }).map(game => ({ game, team: teams.find(item => item.id === game.teamId) }));
    }

    let todayDashboardEventsLoading = false;
    let todayDashboardEventsAttempted = false;

    function renderTodayDashboard() {
      const dateEl = document.getElementById("today-dashboard-date");
      const gamesEl = document.getElementById("today-dashboard-games");
      const practicesEl = document.getElementById("today-dashboard-practices");
      const eventsEl = document.getElementById("today-dashboard-events");
      const newsEl = document.getElementById("today-dashboard-news");
      if (!gamesEl || !practicesEl || !eventsEl || !newsEl) return;
      const now = new Date();
      const todayKey = PortalTools.toDateKey(now);
      if (dateEl) {
        dateEl.textContent = now.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
      }
      const { teams, games } = getPublicSeasonData();
      const todaysGames = PortalTools.getGamesForDate(games, todayKey);
      const practices = (getCurrentSeasonData().practices || []).filter(item => item.date === todayKey);
      gamesEl.innerHTML = todaysGames.length
        ? todaysGames.map(game => {
            const team = teams.find(item => item.id === game.teamId);
            return `<div class="rounded-lg border border-slate-100 bg-slate-50 p-2">
              <div class="font-bold text-slate-800">${escapeHtml(team?.name || "Christwood")} ${game.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(game.opponent || "TBD")}</div>
              <div class="text-slate-500">${escapeHtml(game.time || "Time TBD")} · ${escapeHtml(game.location || "Location TBD")}</div>
              <div class="flex flex-wrap gap-2 mt-1">
                <button type="button" onclick="downloadGameCalendar('${escapeHtml(game.id)}')" class="font-bold text-christwood-royal hover:underline">Calendar</button>
                <button type="button" onclick="shareGame('${escapeHtml(game.id)}')" class="font-bold text-christwood-royal hover:underline">Share</button>
              </div>
            </div>`;
          }).join("")
        : `<p class="text-slate-500">No games today.</p>`;
      practicesEl.innerHTML = practices.length
        ? practices.map(practice => {
            const team = state.teams.find(item => item.id === practice.teamId);
            return `<div class="rounded-lg border border-slate-100 bg-slate-50 p-2">
              <div class="font-bold text-slate-800">${escapeHtml(team?.name || "Christwood")}</div>
              <div class="text-slate-500">${escapeHtml(practice.time || "Time TBD")} · ${escapeHtml(practice.location || "Location TBD")}</div>
              <div class="flex flex-wrap gap-2 mt-1">
                <button type="button" onclick="downloadPracticeCalendar('${escapeHtml(practice.id)}')" class="font-bold text-christwood-royal hover:underline">Calendar</button>
                <button type="button" onclick="sharePractice('${escapeHtml(practice.id)}')" class="font-bold text-christwood-royal hover:underline">Share</button>
              </div>
            </div>`;
          }).join("")
        : `<p class="text-slate-500">No practices today.</p>`;

      const publicEvents = window.EventPlanner?.getPublicBigEvents?.() || [];
      const weekEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
      const weekEndKey = PortalTools.toDateKey(weekEnd);
      const thisWeek = publicEvents
        .filter(event => event.eventDate && event.eventDate >= todayKey && event.eventDate <= weekEndKey)
        .sort((left, right) => String(left.eventDate).localeCompare(String(right.eventDate)) || String(left.startTime || "").localeCompare(String(right.startTime || "")))
        .slice(0, 4);
      eventsEl.innerHTML = thisWeek.length
        ? thisWeek.map(event => `<div class="rounded-lg border border-slate-100 bg-slate-50 p-2">
            <button type="button" onclick="EventPlanner.openPublicEvent('${escapeHtml(event.slug)}')" class="block w-full text-left hover:text-christwood-royal">
              <div class="font-bold text-slate-800">${escapeHtml(event.title || "Big event")}</div>
              <div class="text-slate-500">${escapeHtml(event.eventDate || "")}${event.startTime ? ` · ${escapeHtml(event.startTime)}` : ""}${event.location ? ` · ${escapeHtml(event.location)}` : ""}</div>
            </button>
            <button type="button" onclick="EventPlanner.downloadPublicIcsFor('${escapeHtml(event.slug)}')" class="mt-1 font-bold text-christwood-royal hover:underline">Add to calendar</button>
          </div>`).join("")
        : `<p class="text-slate-500">No big events in the next 7 days.</p>`;
      if (!publicEvents.length && !todayDashboardEventsLoading && !todayDashboardEventsAttempted && window.EventPlanner?.loadPublicBigEvents) {
        todayDashboardEventsLoading = true;
        todayDashboardEventsAttempted = true;
        window.EventPlanner.loadPublicBigEvents()
          .then(() => { renderTodayDashboard(); renderPublicBigEventsSection(); })
          .finally(() => { todayDashboardEventsLoading = false; });
      }

      const latestNews = (state.announcements || [])
        .filter(announcement => typeof isAnnouncementVisibleToSession !== "function" || isAnnouncementVisibleToSession(announcement))
        .slice()
        .sort((left, right) => String(right.date || right.createdAt || "").localeCompare(String(left.date || left.createdAt || "")))
        .slice(0, 2);
      newsEl.innerHTML = latestNews.length
        ? latestNews.map(announcement => `<div class="rounded-lg border border-slate-100 bg-slate-50 p-2">
            <div class="font-bold text-slate-800">${escapeHtml(announcement.title || "Athletics update")}</div>
            <div class="text-slate-500 line-clamp-2">${escapeHtml(announcement.body || "")}</div>
          </div>`).join("")
        : `<p class="text-slate-500">No news posted yet.</p>`;
    }

    function renderTodayGames() {
      const listEl = document.getElementById("todays-games-list");
      const dateEl = document.getElementById("todays-games-date");
      if (!listEl) return;
      const todayKey = PortalTools.toDateKey(new Date());
      const { teams, games } = getPublicSeasonData();
      const todaysGames = PortalTools.getGamesForDate(games, todayKey);
      if (dateEl) {
        dateEl.textContent = new Date().toLocaleDateString("en-US", {
          weekday: "long", month: "short", day: "numeric"
        });
      }
      if (todaysGames.length === 0) {
        listEl.innerHTML = `<p class="text-sm text-slate-600">No Christwood contests are scheduled for today. Check the calendar below for upcoming games.</p>`;
        return;
      }
      listEl.innerHTML = todaysGames.map(game => {
        const team = teams.find(item => item.id === game.teamId);
        const mapUrl = PortalTools.getGoogleMapsSearchUrl(game.location);
        const calendarUrl = PortalTools.getGoogleCalendarUrl(game, team);
        return `
          <div class="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold uppercase text-christwood-royal">${escapeHtml(team?.name || "Christwood")}</span>
              <span class="text-xs font-bold ${game.status === "Final" ? "text-slate-600" : "text-christwood-blue"}">${game.status === "Final" ? `${escapeHtml(game.cswScore)}-${escapeHtml(game.oppScore)} Final` : escapeHtml(game.status || "Scheduled")}</span>
            </div>
            <div class="font-bold text-sm text-slate-900 mt-1">${game.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(game.opponent || "TBD")}</div>
            <div class="text-xs text-slate-600 mt-0.5">${escapeHtml(game.time || "Time TBD")} • ${escapeHtml(game.location || "Location TBD")}</div>
            <div class="flex flex-wrap items-center gap-3 mt-2">
              ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-christwood-royal hover:underline">Map ↗</a>` : ""}
              ${calendarUrl ? `<a href="${escapeHtml(calendarUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-christwood-royal hover:underline">Google Calendar ↗</a>` : ""}
              <button type="button" onclick="downloadGameCalendar('${escapeHtml(game.id)}')" class="text-[11px] font-bold text-christwood-royal hover:underline">Apple/ICS ↓</button>
              <button type="button" onclick="shareGame('${escapeHtml(game.id)}')" class="text-[11px] font-bold text-christwood-royal hover:underline">Share ↗</button>
              <button type="button" onclick="copyEventLink('game', '${escapeHtml(game.id)}')" class="text-[11px] font-bold text-christwood-royal hover:underline">Copy link</button>
            </div>
          </div>
        `;
      }).join("");
    }

    function renderGameCalendar() {
      const gridEl = document.getElementById("game-calendar-grid");
      const labelEl = document.getElementById("game-calendar-label");
      if (!gridEl) return;
      if (!calendarCursor) calendarCursor = new Date();
      const year = calendarCursor.getFullYear();
      const month = calendarCursor.getMonth();
      const gamesByDate = {};
      getPortalFilteredGames(false).forEach(({ game, team }) => {
        if (!game.date) return;
        if (!gamesByDate[game.date]) gamesByDate[game.date] = [];
        gamesByDate[game.date].push({ ...game, team });
      });
      const matrix = PortalTools.buildMonthMatrix(year, month, gamesByDate);
      if (labelEl) labelEl.textContent = matrix.label;
      const todayKey = PortalTools.toDateKey(new Date());
      gridEl.innerHTML = matrix.weeks.flat().map(cell => {
        if (!cell.inMonth) {
          return `<div class="min-h-[104px] bg-slate-50/60 border border-slate-100"></div>`;
        }
        const isToday = cell.date === todayKey;
        return `
          <div class="min-h-[104px] border border-slate-100 p-1.5 ${isToday ? "bg-sky-50 ring-1 ring-inset ring-sky-300" : "bg-white"}">
            <div class="text-[11px] font-bold ${isToday ? "text-christwood-royal" : "text-slate-500"} mb-1">${cell.day}</div>
            <div class="space-y-1">
              ${cell.games.map(game => `
                <div title="${escapeHtml(PortalTools.getGameSummary(game, game.team))} • ${escapeHtml(game.time || "")} • ${escapeHtml(game.location || "")}" class="rounded-md border border-christwood-blue/15 bg-christwood-blue/5 px-1.5 py-1">
                  <span class="block text-[10px] font-bold text-christwood-blue truncate">${escapeHtml(game.team?.name || "Christwood")}</span>
                  <span class="block text-[10px] text-slate-600 truncate">${escapeHtml(game.time || "")} ${game.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(game.opponent || "")}</span>
                </div>
              `).join("")}
            </div>
          </div>
        `;
      }).join("");
    }

    function shiftGameCalendarMonth(delta) {
      if (!calendarCursor) calendarCursor = new Date();
      calendarCursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + delta, 1, 12, 0, 0, 0);
      renderGameCalendar();
    }

    function goToCurrentCalendarMonth() {
      calendarCursor = new Date();
      renderGameCalendar();
    }

    function renderSeasonRecords() {
      const tbody = document.getElementById("season-records-tbody");
      const emptyEl = document.getElementById("season-records-empty");
      if (!tbody) return;
      const { teams, games } = getPublicSeasonData();
      const seasonOrder = Object.fromEntries(getPortalSeasonList().map((season, index) => [season.name, season.order ?? index]));
      const records = PortalTools.computeSeasonRecords(teams, games)
        .sort((a, b) =>
          (seasonOrder[a.season] ?? 9) - (seasonOrder[b.season] ?? 9) ||
          b.winPct - a.winPct ||
          a.name.localeCompare(b.name));
      if (records.length === 0) {
        tbody.innerHTML = "";
        emptyEl?.classList.remove("hidden");
        return;
      }
      emptyEl?.classList.add("hidden");
      tbody.innerHTML = records.map(record => `
        <tr class="hover:bg-slate-50 transition">
          <td class="py-3.5 px-4 sm:px-6 font-bold text-slate-900">${escapeHtml(record.name)}</td>
          <td class="py-3.5 px-4 text-xs font-semibold text-slate-600">${escapeHtml(PortalTools.formatSeason(record.season))}</td>
          <td class="py-3.5 px-4 font-bold text-christwood-blue">${escapeHtml(record.recordLabel)}</td>
          <td class="py-3.5 px-4 text-slate-700">${(record.winPct * 100).toFixed(1)}%</td>
          <td class="py-3.5 px-4 sm:px-6 text-right text-slate-600">${record.played}</td>
        </tr>
      `).join("");
    }

    let leaderboardRequestId = 0;

    async function renderSeasonLeaderboards() {
      const recordsEl = document.getElementById("leaderboard-records");
      const scorersEl = document.getElementById("leaderboard-scorers");
      const attendanceEl = document.getElementById("leaderboard-attendance");
      if (!recordsEl || !scorersEl || !attendanceEl || !supabaseClient) return;
      const season = document.getElementById("filter-season")?.value || "ALL";
      const requestId = ++leaderboardRequestId;
      const { data, error } = await supabaseClient.rpc("get_public_season_leaders", { p_season: season });
      if (requestId !== leaderboardRequestId) return;
      if (error) {
        recordsEl.innerHTML = `<p class="text-slate-500">Leaderboards are unavailable right now.</p>`;
        scorersEl.innerHTML = "";
        attendanceEl.innerHTML = "";
        return;
      }
      const list = (items, render, empty) => items?.length
        ? items.slice(0, 5).map((item, index) => `<div class="flex items-start justify-between gap-2 rounded-lg bg-white border border-slate-100 p-2"><span class="font-semibold text-slate-700">${index + 1}. ${render(item)}</span></div>`).join("")
        : `<p class="text-slate-500">${empty}</p>`;
      recordsEl.innerHTML = list(data?.winRecords, record =>
        `${escapeHtml(record.teamName)} <span class="font-bold text-christwood-blue">${record.wins}-${record.losses}${record.ties ? `-${record.ties}` : ""}</span>`, "No final results yet.");
      scorersEl.innerHTML = list(data?.topScorers, scorer =>
        `${escapeHtml(scorer.name)} <span class="text-slate-500">(${escapeHtml(scorer.teamName)})</span> <span class="font-bold text-christwood-blue">${scorer.goals || 0}g ${scorer.points || 0}pts</span>`, "No public scoring stats yet.");
      attendanceEl.innerHTML = list(data?.attendance, athlete =>
        `${escapeHtml(athlete.name)} <span class="text-slate-500">(${escapeHtml(athlete.teamName)})</span> <span class="font-bold text-christwood-blue">${athlete.presentCount}</span>`, "No attendance sessions yet.");
      const editButton = document.getElementById("leaderboard-attendance-edit");
      if (editButton) editButton.classList.toggle("hidden", currentSession?.role !== "AD");
      const note = document.getElementById("leaderboard-attendance-note");
      if (note) note.textContent = currentSession?.role === "AD"
        ? "Open Practices & Attendance to review or edit the full record."
        : "Attendance is updated in Practices & Attendance.";
    }

    function openAttendanceEditor() {
      if (currentSession?.role !== "AD") return;
      if (window.openAdminWorkspace?.("practices")) return;
      window.setTimeout(() => {
        document.getElementById("admin-practices-list")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 180);
    }
    if (typeof window !== "undefined") window.openAttendanceEditor = openAttendanceEditor;

    function renderStudentPortal() {
      if (!currentSession || currentSession.role !== "STUDENT") return;

      ["student-profile-photo-card", "student-athlete-profile-card"].forEach(id => document.getElementById(id)?.remove());
      document.querySelectorAll('#student-portal-view form[onsubmit*="handleStudentSelfPasswordReset"]')
        .forEach(form => form.closest(".bg-white")?.remove());

      document.getElementById("student-portal-heading").textContent = `${currentSession.name}'s Christwood Portal`;
      document.getElementById("student-portal-email").textContent = `${currentSession.email} • Grade ${currentSession.grade || ""}`;


      const myTeamIds = getStudentTeamIds(currentSession.email);
      const myTeams = state.teams.filter(t => myTeamIds.includes(t.id));

      const emptyBox = document.getElementById("student-no-teams-box");
      const contentBox = document.getElementById("student-dashboard-content");

      emptyBox.classList.toggle("hidden", myTeams.length !== 0);
      contentBox.classList.remove("hidden");
      void loadStudentEventPlans();
      void loadStudentRecruitingProfile();

      document.getElementById("student-my-teams-grid").innerHTML = myTeams.map(t => {
        const me = (t.roster || []).find(r => (r.email || "").toLowerCase() === currentSession.email.toLowerCase())
          || (state.studentRosters || []).find(r => r.teamId === t.id);
        return `
          <article role="button" tabindex="0" onclick="openSportPage('${escapeHtml(t.id)}', 'team')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openSportPage('${escapeHtml(t.id)}', 'team')}" class="cursor-pointer bg-white rounded-2xl border border-slate-200 p-5 shadow-sm transition hover:border-sky-300 hover:shadow-md">
            <div class="flex items-center justify-between">
              <span class="px-2.5 py-0.5 rounded-md bg-sky-50 text-christwood-blue text-xs font-bold uppercase">${escapeHtml(PortalTools.formatSeason(t.season))}</span>
              <span class="text-xs font-bold text-slate-500">Record: ${escapeHtml(t.record)}</span>
            </div>
            <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mt-2">${escapeHtml(t.name)}</h3>
            ${t.coach ? `<p class="text-xs text-slate-600 mt-1">Head Coach: ${escapeHtml(t.coach)}</p>` : ""}
            ${me?.title ? `<p class="text-[11px] font-bold uppercase tracking-wide text-christwood-royal mt-1">${escapeHtml(me.title)}</p>` : ""}
            <div class="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
              <span class="font-bold text-slate-700">#${escapeHtml(me?.number || "-")} • ${escapeHtml(me?.position || "Athlete")}</span>
              <div class="flex items-center gap-3">
                <span class="font-bold text-christwood-royal">Open team hub →</span>
                <button type="button" onclick="event.stopPropagation(); openTeamChatDirect('${escapeHtml(t.id)}')" class="font-bold text-christwood-royal hover:underline">Team Chat →</button>
              </div>
            </div>
          </article>
        `;
      }).join("");

      const currentData = getCurrentSeasonData();
      const myPractices = currentData.practices.filter(p => myTeamIds.includes(p.teamId));
      document.getElementById("student-practices-list").innerHTML = myPractices.length === 0
        ? `<p class="text-xs text-slate-500">No upcoming practices posted yet.</p>`
        : myPractices.map(p => {
            const team = state.teams.find(t => t.id === p.teamId);
            const mapUrl = PortalTools.getGoogleMapsSearchUrl(p.location);
            const calendarUrl = PortalTools.getPracticeCalendarUrl(p, team);
            const canLeadAttendance = window.AdvancedFeatures?.canUseFeature?.("attendance_mode", p.teamId);
            return `
              <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <div class="text-xs font-bold text-christwood-royal uppercase">${escapeHtml(team?.name || "")}</div>
                  <div class="font-bold text-sm text-slate-900">${escapeHtml(p.date)} • ${escapeHtml(p.time)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(p.location)}</div>
                  <div data-student-availability data-event-type="practice" data-event-id="${escapeHtml(p.id)}" data-team-id="${escapeHtml(p.teamId)}" data-student-email="${escapeHtml(currentSession.email || "")}" data-student-name="${escapeHtml(currentSession.name || "")}" class="mt-2 text-[11px] text-slate-500">Loading availability...</div>
                  <div class="flex flex-wrap items-center gap-2 mt-1">
                    ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-christwood-royal hover:underline">Map ↗</a>` : ""}
                    ${calendarUrl ? `<a href="${escapeHtml(calendarUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-christwood-royal hover:underline">Google Calendar ↗</a>` : ""}
                    <button type="button" onclick="downloadPracticeCalendar('${escapeHtml(p.id)}')" class="text-[11px] font-bold text-christwood-royal hover:underline">Apple/ICS ↓</button>
                    <button type="button" onclick="sharePractice('${escapeHtml(p.id)}')" class="text-[11px] font-bold text-christwood-royal hover:underline">Share ↗</button>
                    <button type="button" onclick="copyEventLink('practice', '${escapeHtml(p.id)}')" class="text-[11px] font-bold text-christwood-royal hover:underline">Copy link</button>
                    ${canLeadAttendance ? `<button type="button" onclick="AdvancedFeatures.startAttendanceMode('${escapeHtml(p.teamId)}', '${escapeHtml(p.id)}')" class="text-[11px] font-bold text-emerald-700 hover:underline">Take attendance</button>` : ""}
                  </div>
                  <div id="student-attendance-practice-${escapeHtml(p.id)}" class="mt-2"></div>
                </div>
              </div>
            `;
          }).join("");

      const myGames = currentData.games.filter(g => myTeamIds.includes(g.teamId));
      document.getElementById("student-games-list").innerHTML = myGames.length === 0
        ? `<p class="text-xs text-slate-500">No games scheduled yet.</p>`
        : myGames.map(g => {
            const team = state.teams.find(t => t.id === g.teamId);
            const mapUrl = PortalTools.getGoogleMapsSearchUrl(g.location);
            const calendarUrl = PortalTools.getGoogleCalendarUrl(g, team);
            return `
              <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <div class="flex flex-wrap items-center gap-1.5 text-xs font-bold text-christwood-royal uppercase">
                    <span>${escapeHtml(team?.name || "")}</span>
                    <span class="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] text-slate-600">${escapeHtml(g.level || "Varsity")}</span>
                  </div>
                  <div class="font-bold text-sm text-slate-900">${g.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(g.opponent)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(g.date)} • ${escapeHtml(g.time)} • ${escapeHtml(g.location)}</div>
                  ${canViewGameTravelDetails(g) && g.busTime ? `<div class="text-[11px] font-semibold text-amber-700 mt-0.5">Bus Departure: ${escapeHtml(g.busTime)} (${escapeHtml(g.busNum || "TBD")})</div>` : ""}
                  <div data-student-availability data-event-type="game" data-event-id="${escapeHtml(g.id)}" data-team-id="${escapeHtml(g.teamId)}" data-student-email="${escapeHtml(currentSession.email || "")}" data-student-name="${escapeHtml(currentSession.name || "")}" class="mt-2 text-[11px] text-slate-500">Loading availability...</div>
                  ${g.homeAway === "Away" ? `<div id="student-rsvp-${escapeHtml(g.id)}" class="mt-2 text-[11px] text-slate-500">Loading bus RSVP...</div>` : ""}
                  <div class="flex flex-wrap items-center gap-2 mt-1">
                    ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-christwood-royal hover:underline">Map ↗</a>` : ""}
                    ${calendarUrl ? `<a href="${escapeHtml(calendarUrl)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-christwood-royal hover:underline">Google Calendar ↗</a>` : ""}
                    <button type="button" onclick="downloadGameCalendar('${escapeHtml(g.id)}')" class="text-[11px] font-bold text-christwood-royal hover:underline">Apple/ICS ↓</button>
                    <button type="button" onclick="shareGame('${escapeHtml(g.id)}')" class="text-[11px] font-bold text-christwood-royal hover:underline">Share ↗</button>
                    <button type="button" onclick="copyEventLink('game', '${escapeHtml(g.id)}')" class="text-[11px] font-bold text-christwood-royal hover:underline">Copy link</button>
                  </div>
                  <div id="student-attendance-game-${escapeHtml(g.id)}" class="mt-2"></div>
                </div>
                <span class="px-2.5 py-1 rounded-lg text-xs font-bold ${g.status === "Final" ? "bg-slate-200 text-slate-800" : "bg-sky-100 text-christwood-blue"}">
                  ${g.status === "Final" ? `${g.cswScore}-${g.oppScore}` : escapeHtml(g.status)}
                </span>
              </div>
            `;
          }).join("");
      void window.FamilyChat?.render?.("student");
      void loadStudentBusRsvps(myGames);
      void loadStudentAvailability();
      void loadStudentAttendanceSessions(myPractices, myGames);
      renderStudentDirectoryForStudents();
      void window.ProfilePhoto?.renderStudentCard?.();
    }

    async function loadStudentRecruitingProfile() {
      const section = document.getElementById("student-recruiting-section");
      const box = document.getElementById("student-recruiting-content");
      if (!section || !box || currentSession?.role !== "STUDENT" || !supabaseClient) return;
      section.classList.add("hidden");
      box.innerHTML = "";
      const { data: profile, error } = await supabaseClient
        .from("csw_recruiting_profiles")
        .select("id,student_name,graduation_year,gpa,sat,act,eligibility_center,ncaa_id,profile_url,highlight_url,transcript_url,target_schools,notes,status,visibility")
        .ilike("student_email", currentSession.email || "")
        .maybeSingle();
      if (error || !profile) return;
      const { data: checklist } = await supabaseClient
        .from("csw_recruiting_checklist")
        .select("id,item,completed,due_date")
        .eq("profile_id", profile.id)
        .order("sort_order", { ascending: true });
      const items = checklist || [];
      const done = items.filter(item => item.completed).length;
      const percent = items.length ? Math.round((done / items.length) * 100) : 0;
      const link = (url, label) => url
        ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="text-[11px] font-bold text-christwood-royal hover:underline">${label} ↗</a>`
        : "";
      box.innerHTML = `
        <article class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">${escapeHtml(profile.student_name || currentSession.name || "My profile")}</h3>
              <p class="text-xs text-slate-500">${escapeHtml(profile.graduation_year ? `Class of ${profile.graduation_year}` : "Graduation year not set")}</p>
            </div>
            <span class="px-2 py-0.5 rounded-md bg-sky-100 text-christwood-blue text-[10px] font-bold uppercase">${escapeHtml(profile.status || "active")}</span>
          </div>
          <div class="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div class="rounded-lg bg-slate-50 p-2"><div class="text-[10px] font-bold uppercase text-slate-500">GPA</div><div class="font-bold">${profile.gpa != null ? escapeHtml(profile.gpa) : "—"}</div></div>
            <div class="rounded-lg bg-slate-50 p-2"><div class="text-[10px] font-bold uppercase text-slate-500">SAT / ACT</div><div class="font-bold">${profile.sat ? escapeHtml(profile.sat) : "—"} / ${profile.act ? escapeHtml(profile.act) : "—"}</div></div>
            <div class="rounded-lg bg-slate-50 p-2"><div class="text-[10px] font-bold uppercase text-slate-500">Eligibility</div><div class="font-bold uppercase">${escapeHtml(profile.eligibility_center || "none")}</div></div>
            <div class="rounded-lg bg-slate-50 p-2"><div class="text-[10px] font-bold uppercase text-slate-500">NCAA / NAIA ID</div><div class="font-bold">${escapeHtml(profile.ncaa_id || "—")}</div></div>
          </div>
          ${profile.target_schools ? `<p class="mt-3 text-xs text-slate-600"><span class="font-bold text-slate-800">Target schools:</span> ${escapeHtml(profile.target_schools)}</p>` : ""}
          ${profile.notes ? `<p class="mt-2 text-xs text-slate-600 whitespace-pre-line">${escapeHtml(profile.notes)}</p>` : ""}
          <div class="mt-3 flex flex-wrap gap-3">
            ${link(profile.profile_url, "Profile")}
            ${link(profile.highlight_url, "Highlights")}
            ${link(profile.transcript_url, "Transcript")}
          </div>
        </article>
        <article class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm sm:col-span-2 lg:col-span-2">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Recruiting checklist</h3>
            <span class="text-xs font-bold text-slate-600">${done}/${items.length} · ${percent}%</span>
          </div>
          <div class="mt-2 h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-christwood-blue" style="width:${percent}%"></div></div>
          <div class="mt-3 space-y-2">
            ${items.length ? items.map(item => `<div class="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-xs"><span class="mt-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full ${item.completed ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-400"} text-[10px] font-bold">${item.completed ? "✓" : "•"}</span><div><div class="${item.completed ? "line-through text-slate-400" : "font-semibold text-slate-800"}">${escapeHtml(item.item)}</div><div class="text-[10px] text-slate-500">${item.due_date ? `Due ${escapeHtml(new Date(item.due_date).toLocaleDateString())}` : "No due date"}</div></div></div>`).join("") : `<p class="text-xs text-slate-500">No checklist items shared yet.</p>`}
          </div>
        </article>`;
      section.classList.remove("hidden");
    }

    function renderStudentDirectoryForStudents() {
      const list = document.getElementById("student-directory-list");
      if (!list || currentSession?.role !== "STUDENT") return;
      const search = String(document.getElementById("student-directory-search")?.value || "").trim().toLowerCase();
      const teamNames = new Map((state.teams || []).map(team => [team.id, team.name]));
      const students = (state.studentDirectory || [])
        .map(student => ({
          ...student,
          teamNames: (student.teamIds || []).map(id => teamNames.get(id)).filter(Boolean)
        }))
        .filter(student => !search ||
          `${student.name || ""} ${student.grade || ""} ${student.teamNames.join(" ")}`.toLowerCase().includes(search))
        .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      if (!students.length) {
        list.innerHTML = `<p class="text-xs text-slate-500">No students match the current search.</p>`;
        return;
      }
      list.innerHTML = students.map(student => {
        const grade = student.grade === "Graduated" || student.grade === "Archived"
          ? student.grade
          : `Grade ${student.grade || ""}`;
        const isMe = student.id === currentSession.id;
        const avatarUrl = safePublicMediaUrl(student.avatarUrl);
        const avatarHtml = avatarUrl
          ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(student.name || "Student")}" class="h-10 w-10 rounded-xl object-cover border border-slate-200 bg-white shrink-0" loading="lazy" />`
          : `<div class="h-10 w-10 rounded-xl bg-christwood-blue text-white flex items-center justify-center text-sm font-bold shrink-0">${escapeHtml(String(student.name || "?").trim().charAt(0).toUpperCase() || "?")}</div>`;
        return `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="flex items-start gap-3">
            ${avatarHtml}
            <div class="min-w-0 flex-1">
              <div class="flex items-start justify-between gap-2">
                <div class="font-bold text-sm text-slate-900">${escapeHtml(student.name || "Student")}${isMe ? ` <span class="text-[10px] font-bold uppercase text-christwood-royal">You</span>` : ""}</div>
                <span class="shrink-0 rounded-full bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">${escapeHtml(grade)}</span>
              </div>
              <div class="mt-1 text-[11px] text-slate-500">${escapeHtml(student.teamNames.join(", ") || "No team listed")}</div>
            </div>
          </div>
        </div>`;
      }).join("");
    }

    async function loadStudentEventPlans() {
      const section = document.getElementById("student-event-plans-section");
      const list = document.getElementById("student-event-plans-list");
      if (!section || !list) return;
      if (!supabaseClient || currentSession?.role !== "STUDENT") {
        section.classList.add("hidden");
        return;
      }
      const { data, error } = await supabaseClient.rpc("list_csw_big_events");
      if (error) {
        console.warn("Could not load assigned event plans:", error.message);
        section.classList.add("hidden");
        return;
      }
      const plans = (data || []).filter(event => event.myAccessLevel);
      if (!plans.length) {
        section.classList.add("hidden");
        list.innerHTML = "";
        return;
      }
      section.classList.remove("hidden");
      list.innerHTML = plans.map(event => {
        const access = event.myAccessLevel === "edit" ? "Can edit plan" : "View only";
        const eventRole = event.myEventRole || "Student";
        return `
          <article class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col gap-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded-full bg-sky-100 text-christwood-blue text-[10px] font-bold uppercase">${escapeHtml(event.status || "Draft")}</span>
              <span class="text-[11px] font-semibold text-slate-500">${escapeHtml(event.eventDate || "Date TBD")}${event.startTime ? ` · ${escapeHtml(event.startTime)}` : ""}</span>
            </div>
            <div>
              <h3 class="font-display text-xl font-bold text-christwood-blue uppercase">${escapeHtml(event.title)}</h3>
              <p class="text-xs text-slate-600 mt-1">${escapeHtml(event.summary || "Event plan assigned by the Athletic Director.")}</p>
              ${event.location ? `<p class="text-[11px] text-slate-500 mt-1">${escapeHtml(event.location)}</p>` : ""}
            </div>
            <div class="text-[11px] text-slate-600">
              <div><span class="font-bold text-slate-700">Your role:</span> ${escapeHtml(eventRole)} · ${escapeHtml(access)}</div>
              ${event.myResponsibility ? `<div class="mt-0.5"><span class="font-bold text-slate-700">Responsibility:</span> ${escapeHtml(event.myResponsibility)}</div>` : ""}
            </div>
            <button type="button" onclick="EventPlanner.openBigEvent('${escapeHtml(event.id)}')" class="mt-auto px-4 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">Open event plan</button>
          </article>
        `;
      }).join("");
    }

    function showStudentQrPass() {
      if (!currentSession || currentSession.role !== "STUDENT") {
        showToast("Sign in with a student account to view your pass.", "error");
        return;
      }
      const email = String(currentSession.email || "").trim().toLowerCase();
      const teamIds = getStudentTeamIds(email);
      const teams = state.teams.filter(team => teamIds.includes(team.id)).map(team => team.name);
      const payload = `CHRISTWOOD-STUDENT:${email}`;
      document.getElementById("student-qr-pass-modal")?.remove();
      document.body.insertAdjacentHTML("beforeend", `
        <div id="student-qr-pass-modal" class="fixed inset-0 z-[140] bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div class="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 text-center">
            <div class="text-[10px] font-extrabold uppercase tracking-[0.2em] text-christwood-royal">Christwood Athletics</div>
            <h2 class="font-display text-2xl font-bold uppercase text-christwood-blue mt-1">Student check-in pass</h2>
            <p class="text-sm font-bold text-slate-800 mt-3">${escapeHtml(currentSession.name || "Student-Athlete")}</p>
            <p class="text-xs text-slate-500">${escapeHtml(email)}</p>
            <p class="text-[11px] font-semibold text-christwood-royal mt-1">${escapeHtml(teams.join(" • ") || "No rostered programs")}</p>
            <img src="https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(payload)}" alt="Student check-in QR code" class="mx-auto my-4 rounded-xl border border-slate-200" />
            <p class="text-[11px] text-slate-500">Show this pass to a coach at an attendance session. It identifies your student account only.</p>
            <button type="button" onclick="document.getElementById('student-qr-pass-modal')?.remove()" class="mt-4 w-full px-4 py-2.5 rounded-xl bg-christwood-blue text-white text-xs font-bold">Close</button>
          </div>
        </div>
      `);
    }

    async function loadStudentAttendanceSessions(practices, games) {
      if (!supabaseClient || currentSession?.role !== "STUDENT") return;
      const { data, error } = await supabaseClient.rpc("get_student_attendance_sessions");
      if (error) {
        console.warn("Could not load attendance sessions:", error.message);
        return;
      }
      const byPractice = new Map();
      const byGame = new Map();
      (data || []).forEach(session => {
        if (session.practiceId) byPractice.set(String(session.practiceId), session);
        if (session.gameId) byGame.set(String(session.gameId), session);
      });
      (practices || []).forEach(practice => {
        renderStudentAttendanceAction(
          `student-attendance-practice-${practice.id}`,
          byPractice.get(String(practice.id))
        );
      });
      (games || []).forEach(game => {
        renderStudentAttendanceAction(
          `student-attendance-game-${game.id}`,
          byGame.get(String(game.id))
        );
      });
    }

    function renderStudentAttendanceAction(containerId, session) {
      const container = document.getElementById(containerId);
      if (!container) return;
      if (!session) {
        container.innerHTML = "";
        return;
      }
      if (session.checkedIn) {
        container.innerHTML = `<span class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-800">✓ Attendance recorded: ${escapeHtml(session.status || "Present")}</span>
          <button type="button" onclick="studentAttendanceUndo('${escapeHtml(session.sessionId)}', '${escapeHtml(containerId)}')" class="ml-1 text-[11px] font-bold text-slate-500 hover:underline">Undo</button>`;
      } else {
        container.innerHTML = `<button type="button" onclick="studentAttendanceCheckIn('${escapeHtml(session.sessionId)}', '${escapeHtml(containerId)}')" class="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700">Check in for attendance</button>`;
      }
    }

    async function studentAttendanceCheckIn(sessionId, containerId) {
      if (!supabaseClient || !sessionId) return;
      const { data, error } = await supabaseClient.rpc("student_attendance_check_in", { p_session_id: sessionId });
      if (error) {
        showToast("Could not check in: " + error.message, "error");
        return;
      }
      renderStudentAttendanceAction(containerId, {
        sessionId,
        checkedIn: true,
        status: data?.status || "Present"
      });
      showToast("You are checked in for attendance.", "success");
    }

    async function studentAttendanceUndo(sessionId, containerId) {
      if (!supabaseClient || !sessionId) return;
      const { error } = await supabaseClient.rpc("student_attendance_check_out", { p_session_id: sessionId });
      if (error) {
        showToast("Could not undo check-in: " + error.message, "error");
        return;
      }
      renderStudentAttendanceAction(containerId, { sessionId, checkedIn: false });
      showToast("Attendance check-in removed.", "info");
    }

    function getEventShareDetails(eventType, eventId) {
      const isPractice = eventType === "practice";
      const event = isPractice
        ? (state.practices || []).find(item => String(item.id) === String(eventId))
        : (state.games || []).find(item => String(item.id) === String(eventId));
      if (!event) return null;
      const team = (state.teams || []).find(item => item.id === event.teamId);
      const title = isPractice
        ? `${team?.name || "Christwood"} practice`
        : `${team?.name || "Christwood"} ${event.homeAway === "Away" ? "at" : "vs"} ${event.opponent}`;
      const text = isPractice
        ? `${title} — ${event.date} at ${event.time}, ${event.location}`
        : `${title} — ${event.date} at ${event.time}, ${event.location}`;
      return {
        event,
        team,
        title,
        text,
        url: PortalTools.getEventShareUrl(isPractice ? "practice" : "game", event.teamId, event.id)
      };
    }

    async function shareEvent(eventType, eventId) {
      const details = getEventShareDetails(eventType, eventId);
      if (!details) return;
      if (navigator.share) {
        try {
          await navigator.share({ title: details.title, text: details.text, url: details.url });
          return;
        } catch (error) {
          if (error?.name === "AbortError") return;
        }
      }
      try {
        await navigator.clipboard.writeText(`${details.text}\n${details.url}`);
        showToast("Event link copied. Paste it anywhere you like.", "success");
      } catch {
        showToast("Could not copy the event details.", "error");
      }
    }

    async function shareGame(gameId) {
      return shareEvent("game", gameId);
    }

    async function sharePractice(practiceId) {
      return shareEvent("practice", practiceId);
    }

    async function copyEventLink(eventType, eventId) {
      const details = getEventShareDetails(eventType, eventId);
      if (!details) return;
      try {
        await navigator.clipboard.writeText(details.url);
        showToast("Event link copied.", "success");
      } catch {
        showToast("Could not copy the event link.", "error");
      }
    }

    function downloadEventCalendar(eventType, eventId) {
      const details = getEventShareDetails(eventType, eventId);
      if (!details) return;
      const ics = eventType === "practice"
        ? PortalTools.getPracticeIcs(details.event, details.team)
        : PortalTools.getGameIcs(details.event, details.team);
      const safeName = details.title.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "Christwood_Event";
      if (!PortalTools.downloadIcs(`${safeName}.ics`, ics)) {
        showToast("Could not create the calendar file.", "error");
        return;
      }
      showToast("Calendar file downloaded.", "success");
    }

    function downloadGameCalendar(gameId) {
      return downloadEventCalendar("game", gameId);
    }

    function downloadPracticeCalendar(practiceId) {
      return downloadEventCalendar("practice", practiceId);
    }

    function studentAvailabilityTone(status) {
      return status === "available"
        ? "bg-emerald-100 text-emerald-800 border-emerald-200"
        : status === "unavailable"
          ? "bg-rose-100 text-rose-800 border-rose-200"
          : status === "late"
            ? "bg-amber-100 text-amber-800 border-amber-200"
            : "bg-slate-100 text-slate-600 border-slate-200";
    }

    async function loadStudentAvailability() {
      if (!supabaseClient || currentSession?.role !== "STUDENT") return;
      const nodes = [...document.querySelectorAll("[data-student-availability]")];
      if (!nodes.length) return;
      const email = String(currentSession.email || "").trim().toLowerCase();
      const { data, error } = await supabaseClient
        .from("csw_event_availability")
        .select("event_type,event_id,status,note")
        .eq("student_email", email);
      const byKey = new Map((error ? [] : data || []).map(row => [`${row.event_type}:${row.event_id}`, row]));
      nodes.forEach(node => {
        const row = byKey.get(`${node.dataset.eventType}:${node.dataset.eventId}`);
        const status = row?.status || "pending";
        node.innerHTML = error
          ? `<span class="text-rose-600">Availability could not load.</span>`
          : `<div class="flex flex-wrap items-center gap-1.5">
              <span class="font-bold text-slate-600">Availability:</span>
              <span class="rounded-full border px-2 py-0.5 text-[10px] font-bold ${studentAvailabilityTone(status)}">${escapeHtml(status === "pending" ? "No response" : status)}</span>
              ${["available", "unavailable", "late"].map(option => `<button type="button" onclick="AdvancedFeatures.setEventAvailability(this, '${option}')" class="rounded-full border px-2 py-0.5 text-[10px] font-bold ${status === option ? studentAvailabilityTone(option) : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}">${option === "available" ? "Available" : option === "unavailable" ? "Unavailable" : "Late"}</button>`).join("")}
            </div>`;
      });
    }
    if (typeof window !== "undefined") window.loadStudentAvailability = loadStudentAvailability;

    async function loadStudentBusRsvps(games) {
      if (!supabaseClient || !currentSession) return;
      const email = String(currentSession.email || "").trim().toLowerCase();
      if (!email) return;
      const awayGames = (games || []).filter(game => game.homeAway === "Away" && document.getElementById(`student-rsvp-${game.id}`));
      if (!awayGames.length) return;
      const { data, error } = await supabaseClient
        .from("csw_game_rsvps")
        .select("game_id,status")
        .in("game_id", awayGames.map(game => game.id))
        .eq("student_email", email);
      if (error) return;
      const byGame = new Map((data || []).map(row => [row.game_id, row.status]));
      awayGames.forEach(game => {
        const target = document.getElementById(`student-rsvp-${game.id}`);
        if (!target) return;
        const status = byGame.get(game.id) || "pending";
        target.innerHTML = `
          <span class="font-bold text-slate-600">Bus RSVP:</span>
          <span class="${status === "riding" ? "text-emerald-700" : status === "not_riding" ? "text-rose-700" : "text-amber-700"} font-bold">${escapeHtml(status === "not_riding" ? "not riding" : status)}</span>
          <button type="button" onclick="setStudentBusRsvp('${escapeHtml(game.id)}', '${escapeHtml(game.teamId)}', 'riding')" class="ml-2 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 font-bold">Riding</button>
          <button type="button" onclick="setStudentBusRsvp('${escapeHtml(game.id)}', '${escapeHtml(game.teamId)}', 'not_riding')" class="ml-1 px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 font-bold">Not riding</button>
        `;
      });
    }

    async function setStudentBusRsvp(gameId, teamId, status) {
      if (!supabaseClient || !currentSession) return;
      const email = String(currentSession.email || "").trim().toLowerCase();
      if (!email) return;
      const { error } = await supabaseClient.from("csw_game_rsvps").upsert({
        game_id: gameId,
        team_id: teamId,
        student_email: email,
        student_name: currentSession.name || "",
        status,
        submitted_by_email: email
      }, { onConflict: "game_id,student_email" });
      if (error) {
        showToast("Could not save the bus RSVP: " + error.message, "error");
        return;
      }
      showToast("Bus RSVP saved.", "success");
      const game = (state.games || []).find(item => String(item.id) === String(gameId));
      if (game) void loadStudentBusRsvps([game]);
    };

    function currentAcademicYear() {
      const now = new Date();
      const year = now.getFullYear();
      return now.getMonth() >= 6 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
    }

    function academicYearForDate(dateValue) {
      const date = new Date(`${dateValue}T12:00:00`);
      if (Number.isNaN(date.getTime())) return currentAcademicYear();
      const year = date.getFullYear();
      return date.getMonth() >= 6 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
    }

    function getCurrentSeasonData() {
      const archivedIds = key => new Set((state.archivedSports || []).flatMap(archive => archive[key] || []).map(item => item.id));
      const archivedGameIds = archivedIds("games");
      const archivedPracticeIds = archivedIds("practices");
      const archivedPhotoIds = archivedIds("teamPhotos");
      const archivedFormIds = archivedIds("teamForms");
      const archivedAnnouncementIds = archivedIds("announcements");
      return {
        teams: state.teams,
        games: state.games.filter(game => !archivedGameIds.has(game.id)),
        practices: state.practices.filter(practice => !archivedPracticeIds.has(practice.id)),
        teamPhotos: (state.teamPhotos || []).filter(photo => !archivedPhotoIds.has(photo.id)),
        teamForms: (state.teamForms || []).filter(form => !archivedFormIds.has(form.id)),
        announcements: state.announcements.filter(item => !archivedAnnouncementIds.has(item.id))
      };
    }

    function getPublicSeasonData() {
      if (selectedAcademicYear === "CURRENT") return getCurrentSeasonData();
      const archives = (state.archivedSports || []).filter(archive => archive.academicYear === selectedAcademicYear);
      return {
        teams: archives.flatMap(archive => archive.teams || []),
        games: archives.flatMap(archive => archive.games || []),
        practices: archives.flatMap(archive => archive.practices || []),
        teamPhotos: archives.flatMap(archive => archive.teamPhotos || []),
        teamForms: archives.flatMap(archive => archive.teamForms || []),
        announcements: archives.flatMap(archive => archive.announcements || [])
      };
    }

    function renderAcademicYearFilter() {
      const select = document.getElementById("filter-academic-year");
      if (!select) return;
      const previous = selectedAcademicYear;
      const years = [...new Set((state.archivedSports || []).map(archive => archive.academicYear).filter(Boolean))]
        .sort((a, b) => b.localeCompare(a));
      select.innerHTML = `<option value="CURRENT">Current Academic Year (${escapeHtml(currentAcademicYear())})</option>` +
        years.map(year => `<option value="${escapeHtml(year)}">${escapeHtml(year)}</option>`).join("");
      selectedAcademicYear = years.includes(previous) || previous === "CURRENT" ? previous : "CURRENT";
      select.value = selectedAcademicYear;
    }

    function handleAcademicYearChange() {
      selectedAcademicYear = document.getElementById("filter-academic-year").value;
      renderSportFilterOptions();
      renderPublicSchedule();
      renderAthleticExcusals();
      if (!publicExcusalsLoaded && supabaseClient) void loadPublicExcusals();
      renderPublicStaffDirectory();
      if (!publicStaffLoaded) void loadPublicStaffDirectory();
      renderTeamsGrid();
      renderAnnouncementsGrid();
    }

    function renderPublicPortal() {
      const banner = document.getElementById("urgent-weather-banner");
      if (state.urgentAlert && state.urgentAlert.active && state.urgentAlert.message) {
        banner.classList.remove("hidden");
        document.getElementById("urgent-weather-text").textContent = state.urgentAlert.message;
        document.getElementById("urgent-weather-time").textContent = state.urgentAlert.updatedAt || "";
      } else {
        banner.classList.add("hidden");
      }

      const activeData = getPublicSeasonData();
      document.getElementById("stat-total-programs").textContent = activeData.teams.length;
      document.getElementById("stat-total-games").textContent = activeData.games.length;
      const wins = activeData.games.filter(g => g.status === "Final" && Number(g.cswScore) > Number(g.oppScore)).length;
      document.getElementById("stat-total-wins").textContent = wins;
      document.getElementById("footer-current-year").textContent = new Date().getFullYear();

      const heroList = document.getElementById("hero-scoreboard-list");
      const featured = PortalTools.selectScoreboardGames(activeData.games, 4);
      heroList.innerHTML = featured.length === 0
        ? (gamesDataLoaded ? `<p class="py-2 text-sm text-slate-300">No recent or upcoming contests.</p>` : "")
        : featured.map(g => {
        const team = activeData.teams.find(t => t.id === g.teamId);
        const isFinal = g.status === "Final";
        return `
          <div class="p-3 rounded-xl bg-white/10 border border-white/10 flex items-center justify-between gap-3">
            <div>
              <div class="text-[11px] font-bold uppercase tracking-wider text-sky-300">${escapeHtml(team?.name || "Christwood")}</div>
              <div class="text-sm font-bold text-white">${g.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(g.opponent)}</div>
              <div class="text-[11px] text-slate-300">${escapeHtml(g.date)} • ${escapeHtml(g.time)}</div>
            </div>
            <div class="text-right">
              ${isFinal
                ? `<div class="font-display text-lg font-bold text-white">${g.cswScore} - ${g.oppScore}</div>
                   <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">Final</span>`
                : `<span class="text-xs font-bold px-2.5 py-1 rounded-lg bg-sky-400/20 text-sky-200">${escapeHtml(g.status)}</span>`
              }
            </div>
          </div>
        `;
      }).join("");

      renderAcademicYearFilter();
      renderSportFilterOptions();
      renderSeasonFilterOptions();

      renderPublicSchedule();
      renderAthleticExcusals();
      if (!publicExcusalsLoaded && supabaseClient) void loadPublicExcusals();
      renderPublicStaffDirectory();
      if (!publicStaffLoaded) void loadPublicStaffDirectory();
      renderTeamsGrid();
      renderAnnouncementsGrid();
      renderPublicBigEventsSection();
      loadPublicBigEventsForSection();
      renderFamilyResources();
      if (typeof renderCustomPages === "function") renderCustomPages();
      if (typeof renderGameDayPanel === "function") renderGameDayPanel();
      if (typeof renderFavoriteTeams === "function") renderFavoriteTeams();
      if (typeof renderTrophyRoom === "function") renderTrophyRoom();
      if (typeof renderSponsorSpotlight === "function") renderSponsorSpotlight();
      checkUrgentAnnouncementPopup();
    }

    let activeUrgentAnnId = null;

    function checkUrgentAnnouncementPopup() {
    const urgentAnn = (state.announcements || []).find(a =>
      a.urgent === true &&
      isAnnouncementVisibleToSession(a) &&
      sessionStorage.getItem("dismissed_urgent_ann_id") !== String(a.id)
    );
      if (!urgentAnn) return;

      const annId = String(urgentAnn.id);
      activeUrgentAnnId = annId;
      document.getElementById("urgent-ann-modal-tag").textContent = urgentAnn.tag || "Urgent";
      document.getElementById("urgent-ann-modal-date").textContent = urgentAnn.date || "";
      document.getElementById("urgent-ann-modal-title").textContent = urgentAnn.title || "";
      document.getElementById("urgent-ann-modal-body").textContent = urgentAnn.body || "";
      document.getElementById("urgent-announcement-modal").classList.remove("hidden");
    }

    function dismissUrgentAnnouncementModal() {
      if (activeUrgentAnnId) {
        sessionStorage.setItem("dismissed_urgent_ann_id", activeUrgentAnnId);
      }
      document.getElementById("urgent-announcement-modal").classList.add("hidden");
    }

    function localDateValue(date = new Date()) {
      const pad = value => String(value).padStart(2, "0");
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    }

    function athleticExcusalsDefaultRange() {
      const start = new Date();
      start.setHours(12, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      return { start: localDateValue(start), end: localDateValue(end) };
    }

    function athleticExcusalDateParts(value) {
      const date = new Date(`${value}T12:00:00`);
      if (Number.isNaN(date.getTime())) return { short: value || "", day: "", long: value || "" };
      return {
        short: date.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "2-digit" }),
        day: date.toLocaleDateString("en-US", { weekday: "short" }),
        long: date.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" })
      };
    }

    async function loadPublicExcusals() {
      if (!supabaseClient || publicExcusalsLoaded) return;
      publicExcusalsLoaded = true;
      try {
        const { data, error } = await supabaseClient.rpc("get_csw_public_excusals");
        if (error) {
          console.warn("Could not load public athletic excusals:", error.message);
          return;
        }
        publicExcusalRows = Array.isArray(data) ? data : [];
        renderAthleticExcusals();
      } catch (error) {
        console.warn("Could not load public athletic excusals:", error?.message || error);
      }
    }

    function resetAthleticExcusalsDates() {
      const range = athleticExcusalsDefaultRange();
      const startInput = document.getElementById("athletic-excusals-start");
      const endInput = document.getElementById("athletic-excusals-end");
      if (startInput) startInput.value = range.start;
      if (endInput) endInput.value = range.end;
      renderAthleticExcusals();
    }

    function renderAthleticExcusals() {
      const tbody = document.getElementById("athletic-excusals-tbody");
      if (!tbody) return;
      const range = athleticExcusalsDefaultRange();
      const startInput = document.getElementById("athletic-excusals-start");
      const endInput = document.getElementById("athletic-excusals-end");
      if (startInput && !startInput.value) startInput.value = range.start;
      if (endInput && !endInput.value) endInput.value = range.end;
      const start = startInput?.value || range.start;
      const end = endInput?.value || start;
      const startParts = athleticExcusalDateParts(start);
      const endParts = athleticExcusalDateParts(end);
      const caption = document.getElementById("athletic-excusals-caption");
      if (caption) {
        caption.textContent = `Athletic Excusals Schedule - ${startParts.long} (${startParts.day}) - ${endParts.long} (${endParts.day})`;
      }

      const excusalsByTeamDate = new Map(
        publicExcusalRows.map(row => [`${row.team_id}|${row.excusal_date}`, row])
      );
      const games = getPublicSeasonData().games
        .filter(game => game.date && game.date >= start && game.date <= end)
        .sort((left, right) => `${left.date} ${left.time || ""}`.localeCompare(`${right.date} ${right.time || ""}`));

      if (!games.length) {
        tbody.innerHTML = `<tr><td colspan="11" class="px-3 py-6 text-center text-sm text-slate-500">No contests are scheduled in this date range.</td></tr>`;
        return;
      }

      tbody.innerHTML = games.map(game => {
        const team = (state.teams || []).find(item => item.id === game.teamId);
        const excusal = excusalsByTeamDate.get(`${game.teamId}|${game.date}`);
        const parts = athleticExcusalDateParts(game.date);
        const sportLabel = `${team?.name || "Christwood Athletics"}${game.level ? ` (${game.level})` : ""}`;
        const status = ["Postponed", "Cancelled"].includes(game.status) ? game.status : "";
        const comments = [status, excusal?.reason || ""].filter(Boolean).join(" · ");
        const departure = [game.busTime, game.busNum].filter(Boolean).join(" · ");
        const rosterButton = team
          ? `<button type="button" onclick="openSportPage('${escapeHtml(team.id)}', 'roster')" class="font-bold text-christwood-royal underline hover:text-christwood-blue">Roster</button>`
          : `<span class="text-slate-400">—</span>`;
        return `<tr class="align-top">
          <td class="whitespace-nowrap px-3 py-3 font-semibold text-slate-700">${escapeHtml(parts.short)}</td>
          <td class="px-3 py-3 text-slate-600">${escapeHtml(parts.day)}</td>
          <td class="px-3 py-3 font-bold text-christwood-blue">${escapeHtml(sportLabel)}</td>
          <td class="px-3 py-3 text-slate-700">${escapeHtml(game.opponent || "TBD")}</td>
          <td class="whitespace-nowrap px-3 py-3 text-slate-700">${escapeHtml(game.time || "TBD")}</td>
          <td class="px-3 py-3 font-bold text-slate-700">${escapeHtml(game.homeAway === "Away" ? "A" : game.homeAway === "Home" ? "H" : (game.homeAway || ""))}</td>
          <td class="px-3 py-3 text-slate-700">${escapeHtml(game.location || "TBD")}</td>
          <td class="px-3 py-3 text-slate-600">${escapeHtml(comments)}</td>
          <td class="px-3 py-3 font-semibold text-amber-800">${escapeHtml(excusal?.dismissal_time || "")}</td>
          <td class="px-3 py-3 text-slate-700">${escapeHtml(departure)}</td>
          <td class="px-3 py-3">${rosterButton}</td>
        </tr>`;
      }).join("");
    }

    async function loadPublicStaffDirectory(force = false) {
      if (!supabaseClient || publicStaffLoading || (publicStaffLoaded && !force)) return;
      publicStaffLoading = true;
      try {
        const { data, error } = await supabaseClient.rpc("get_csw_public_staff_directory");
        if (error) throw error;
        publicStaffRows = Array.isArray(data) ? data : [];
        publicStaffLoaded = true;
      } catch (error) {
        console.warn("Could not load the public staff directory:", error?.message || error);
        publicStaffRows = [];
        publicStaffLoaded = true;
      } finally {
        publicStaffLoading = false;
        renderPublicStaffDirectory();
      }
    }

    function refreshPublicStaffDirectory() {
      publicStaffLoaded = false;
      publicStaffRows = [];
      renderPublicStaffDirectory();
      void loadPublicStaffDirectory(true);
    }

    function publicStaffInitials(name) {
      return String(name || "?")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0])
        .join("")
        .toUpperCase() || "?";
    }

    function publicStaffCard(person) {
      const avatarUrl = safePublicMediaUrl(person.avatar_url);
      const email = safeEmailAddress(person.email);
      const isAdmin = person.role === "AD";
      const sports = (person.assigned_team_ids || [])
        .map(teamId => (state.teams || []).find(team => team.id === teamId)?.name || "")
        .filter(Boolean)
        .join(", ");
      const subtitle = isAdmin
        ? (person.admin_title || "Athletic Director")
        : (sports ? `Head Coach · ${sports}` : "Head Coach");
      const avatarHtml = avatarUrl
        ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(person.full_name)}" class="h-20 w-20 shrink-0 rounded-2xl border border-slate-200 bg-slate-100 object-cover" loading="lazy" />`
        : `<div class="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-christwood-blue font-display text-xl font-bold text-white" aria-hidden="true">${escapeHtml(publicStaffInitials(person.full_name))}</div>`;
      return `<article class="flex gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
        ${avatarHtml}
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="font-display text-base font-bold text-slate-900">${escapeHtml(person.full_name || "Staff member")}</h3>
            <span class="rounded-full bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-christwood-royal border border-slate-200">${isAdmin ? "Admin" : "Coach"}</span>
          </div>
          <p class="mt-1 text-xs font-bold uppercase tracking-wide text-christwood-royal">${escapeHtml(subtitle)}</p>
          ${email ? `<a href="mailto:${escapeHtml(email)}" class="mt-2 inline-block text-xs text-slate-600 underline hover:text-christwood-blue">${escapeHtml(email)}</a>` : ""}
        </div>
      </article>`;
    }

    function renderPublicStaffDirectory() {
      const target = document.getElementById("public-staff-directory-content");
      if (!target) return;
      if (!publicStaffLoaded) {
        target.innerHTML = `<p class="text-sm text-slate-500">Loading staff directory...</p>`;
        return;
      }
      const admins = publicStaffRows.filter(person => person.role === "AD");
      const coaches = publicStaffRows.filter(person => person.role === "COACH");
      if (!admins.length && !coaches.length) {
        target.innerHTML = `<p class="text-sm text-slate-500">No public staff directory entries yet.</p>`;
        return;
      }
      const section = (title, people) => people.length ? `<div>
        <h3 class="font-display text-xl font-bold uppercase text-christwood-blue mb-4">${escapeHtml(title)}</h3>
        <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">${people.map(publicStaffCard).join("")}</div>
      </div>` : "";
      target.innerHTML = `${section("Administration", admins)}${section("Coaches", coaches)}`;
    }

    function renderPublicSchedule() {
      const filtered = getPortalFilteredGames(true);
      const tbody = document.getElementById("public-schedule-tbody");
      const emptyMsg = document.getElementById("empty-schedule-msg");

      if (filtered.length === 0) {
        tbody.innerHTML = "";
        emptyMsg.classList.remove("hidden");
      } else {
        emptyMsg.classList.add("hidden");
        tbody.innerHTML = filtered.map(({ game: g, team }) => {
          const isFinal = g.status === "Final";
          const cswWon = isFinal && Number(g.cswScore) > Number(g.oppScore);
          const mapUrl = PortalTools.getGoogleMapsSearchUrl(g.location);
          const calendarUrl = PortalTools.getGoogleCalendarUrl(g, team);
          return `
            <tr id="game-row-${escapeHtml(g.id)}" class="hover:bg-slate-50 transition">
              <td class="py-3.5 px-4 sm:px-6 whitespace-nowrap">
                <div class="font-bold text-slate-900">${escapeHtml(g.date)}</div>
                <div class="text-xs text-slate-500">${escapeHtml(g.time)}</div>
              </td>
              <td class="py-3.5 px-4">
                <span class="inline-block px-2 py-0.5 rounded bg-sky-50 text-christwood-blue text-xs font-bold">${escapeHtml(team?.name || "Christwood")}</span>
                <span class="ml-1 inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold uppercase">${escapeHtml(g.level || "Varsity")}</span>
              </td>
              <td class="py-3.5 px-4 font-semibold text-slate-800">
                ${g.homeAway === "Away" ? "@ " : "vs "}${escapeHtml(g.opponent)}
              </td>
              <td class="py-3.5 px-4 text-xs text-slate-600">
                <div>${escapeHtml(g.location)} (${escapeHtml(g.homeAway)})</div>
                ${canViewGameTravelDetails(g) && g.busTime ? `<div class="text-amber-700 font-semibold mt-0.5">Bus: ${escapeHtml(g.busTime)} ${g.busNum ? `• ${escapeHtml(g.busNum)}` : ""}</div>` : ""}
                <div class="flex flex-wrap items-center gap-2 mt-1">
                  ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="font-bold text-christwood-royal hover:underline">Map ↗</a>` : ""}
                  ${calendarUrl ? `<a href="${escapeHtml(calendarUrl)}" target="_blank" rel="noopener noreferrer" class="font-bold text-christwood-royal hover:underline">Google Calendar ↗</a>` : ""}
                  <button type="button" onclick="downloadGameCalendar('${escapeHtml(g.id)}')" class="font-bold text-christwood-royal hover:underline">Apple/ICS ↓</button>
                  <button type="button" onclick="shareGame('${escapeHtml(g.id)}')" class="font-bold text-christwood-royal hover:underline">Share ↗</button>
                  <button type="button" onclick="copyEventLink('game', '${escapeHtml(g.id)}')" class="font-bold text-christwood-royal hover:underline">Copy link</button>
                </div>
              </td>
              <td class="py-3.5 px-4 sm:px-6 text-right whitespace-nowrap">
                ${isFinal
                  ? `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${cswWon ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-800"}">
                      ${cswWon ? "W" : "Final"} ${g.cswScore} - ${g.oppScore}
                     </span>`
                  : `<span class="inline-block px-2.5 py-1 rounded-full text-xs font-bold ${g.status === "Postponed" || g.status === "Cancelled" ? "bg-rose-100 text-rose-700" : "bg-sky-100 text-christwood-blue"}">${escapeHtml(g.status)}</span>`
                }
              </td>
            </tr>
          `;
        }).join("");
      }

      renderTodayDashboard();
      renderTodayGames();
      renderGameCalendar();
      renderSeasonRecords();
      void renderSeasonLeaderboards();
    }

    function getPortalSeasonList() {
      const teams = getPublicSeasonData().teams || [];
      const names = new Set(teams.map(team => team.season).filter(Boolean));
      const seasons = (typeof getSeasonList === "function" ? getSeasonList() : [])
        .filter(season => names.has(season.name));
      names.forEach(name => {
        if (!seasons.some(season => season.name === name)) {
          seasons.push({ id: `team-season-${name}`, name, order: seasons.length });
        }
      });
      return seasons.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }

    function renderTeamSeasonTabs() {
      const container = document.getElementById("team-season-tabs");
      if (!container) return;
      const seasons = getPortalSeasonList();
      const valid = new Set(["All", ...seasons.map(season => season.name)]);
      if (!valid.has(currentTeamSeasonTab)) currentTeamSeasonTab = "All";
      const tabs = [{ name: "All", label: "All" }, ...seasons.map(season => ({
        name: season.name,
        label: typeof seasonLabel === "function" ? seasonLabel(season) : PortalTools.formatSeason(season.name)
      }))];
      container.innerHTML = tabs.map(tab => {
        const active = tab.name === currentTeamSeasonTab;
        return `<button type="button" data-season="${escapeHtml(tab.name)}" onclick="setTeamSeasonTab(this.dataset.season)" class="px-4 py-2 rounded-lg text-sm ${active ? "font-bold bg-christwood-blue text-white" : "font-semibold text-slate-600 hover:text-christwood-blue"} transition">${escapeHtml(tab.label)}</button>`;
      }).join("");
    }

    function renderSeasonFilterOptions() {
      const select = document.getElementById("filter-season");
      if (!select) return;
      const previous = select.value;
      const seasons = getPortalSeasonList();
      select.innerHTML = `<option value="ALL">All Seasons</option>` + seasons.map(season => {
        const label = typeof seasonLabel === "function" ? seasonLabel(season) : PortalTools.formatSeason(season.name);
        return `<option value="${escapeHtml(season.name)}">${escapeHtml(label)}</option>`;
      }).join("");
      if ([...select.options].some(option => option.value === previous)) select.value = previous;
      else select.value = "ALL";
    }

    function setTeamSeasonTab(season) {
      currentTeamSeasonTab = season;
      document.querySelectorAll("#team-season-tabs [data-season]").forEach(button => {
        const active = button.dataset.season === season;
        button.className = `px-4 py-2 rounded-lg text-sm ${active ? "font-bold bg-christwood-blue text-white" : "font-semibold text-slate-600 hover:text-christwood-blue"} transition`;
      });
      renderTeamsGrid();
    }

    function renderTeamsGrid() {
      renderTeamSeasonTabs();
      const { teams: availableTeams, games, practices, teamPhotos, teamForms } = getPublicSeasonData();
      const teams = currentTeamSeasonTab === "All"
        ? availableTeams
        : availableTeams.filter(t => t.season === currentTeamSeasonTab);
      document.getElementById("teams-grid").innerHTML = teams.map(t => {
        const rosterCount = (t.roster || []).length;
        return `
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:shadow-md transition flex flex-col justify-between">
          <div>
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-bold uppercase">${escapeHtml(PortalTools.formatSeason(t.season))}</span>
              <div class="flex items-center gap-1.5">
                ${typeof favoriteTeamButtonHtml === "function" ? favoriteTeamButtonHtml(t.id, "w-7 h-7 text-sm") : ""}
                <span class="text-xs font-bold text-christwood-royal">Record: ${escapeHtml(t.record)}</span>
              </div>
            </div>
            <h3 class="font-display text-2xl font-bold text-christwood-blue uppercase mt-2">${escapeHtml(t.name)}</h3>
            ${t.coach ? `<p class="text-xs text-slate-600 mt-1">Program Contact: <span class="font-semibold text-slate-800">${escapeHtml(t.coach)}</span></p>` : `<p class="text-xs text-slate-500 mt-1">Program contact not published</p>`}
            <p class="text-xs text-slate-500 mt-0.5">Roster: ${rosterCount} ${rosterCount === 1 ? "athlete" : "athletes"}</p>
          </div>
          <div class="pt-4 mt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            ${t.email ? `<a href="mailto:${escapeHtml(t.email)}" class="text-xs font-semibold text-slate-500 hover:text-christwood-blue">Contact Program</a>` : `<span class="text-xs text-slate-500">Contact not published</span>`}
            <div class="flex items-center gap-2 ml-auto">
              ${selectedAcademicYear === "CURRENT" ? `<button type="button" data-ui-action="openSportPage" data-team-id="${escapeHtml(t.id)}" class="px-3.5 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold transition">Open Team Page →</button>` : ""}
              ${selectedAcademicYear === "CURRENT" && currentSession?.role === "AD" ? `<button type="button" data-ui-action="archiveSingleSport" data-team-id="${escapeHtml(t.id)}" class="px-3.5 py-2 rounded-xl bg-violet-100 hover:bg-violet-200 text-violet-900 text-xs font-bold transition">Archive This Sport</button>` : ""}
            </div>
          </div>
          ${selectedAcademicYear !== "CURRENT" ? `<details class="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <summary class="cursor-pointer font-bold text-christwood-royal">View archived season details</summary>
            <p class="mt-2 font-bold">Roster</p>
            <p>${(t.roster || []).map(student => `${escapeHtml(student.name)}${student.grade ? ` (Grade ${escapeHtml(student.grade)})` : ""}${student.number ? ` #${escapeHtml(student.number)}` : ""}${student.position ? ` - ${escapeHtml(student.position)}` : ""}`).join(", ") || "No roster recorded."}</p>
            <p class="mt-2 font-bold">Games</p>
            <ul>${games.filter(game => game.teamId === t.id).map(game => `<li>${escapeHtml(game.date)} - ${escapeHtml(game.opponent)}: ${escapeHtml(game.status)}${game.status === "Final" ? ` (${escapeHtml(game.cswScore)}-${escapeHtml(game.oppScore)})` : ""}</li>`).join("") || "<li>No games recorded.</li>"}</ul>
            <p class="mt-2 font-bold">Practices</p>
            <ul>${practices.filter(practice => practice.teamId === t.id).map(practice => `<li>${escapeHtml(practice.date)} - ${escapeHtml(practice.time)} at ${escapeHtml(practice.location)}</li>`).join("") || "<li>No practices recorded.</li>"}</ul>
            <p class="mt-2 font-bold">Photos and videos</p>
            <ul>${teamPhotos.filter(photo => photo.teamId === t.id && safePublicMediaUrl(photo.url)).map(photo => `<li><a href="${escapeHtml(safePublicMediaUrl(photo.url))}" target="_blank" rel="noopener noreferrer" class="text-christwood-royal underline">${escapeHtml(photo.caption || (photo.mediaType === "video" ? "Video" : "Photo"))}</a></li>`).join("") || "<li>No media recorded.</li>"}</ul>
            <p class="mt-2 font-bold">Forms</p>
            <ul>${teamForms.filter(form => form.teamId === t.id).map(form => `<li>${escapeHtml(form.title || "Team form")}${form.description ? ` - ${escapeHtml(form.description)}` : ""}${form.questions?.length ? `<ul class="list-disc ml-5">${form.questions.map(question => `<li>${escapeHtml(typeof question === "string" ? question : question.label || "")}</li>`).join("")}</ul>` : ""}</li>`).join("") || "<li>No public forms recorded.</li>"}</ul>
          </details>` : ""}
        </div>
      `;
      }).join("");
    }

    let activeSportPageId = null;

    async function copyPortalLink(url, successMessage) {
      try {
        await navigator.clipboard.writeText(url);
        showToast(successMessage, "success");
      } catch {
        showToast("Could not copy the link. Copy it from the address bar instead.", "error");
      }
    }

    function shareCurrentPortalView() {
      const publicVisible = !document.getElementById("public-view")?.classList.contains("hidden");
      const hash = publicVisible ? "" : window.location.hash;
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
      if (navigator.share) {
        navigator.share({ title: document.title, url }).catch(error => {
          if (error?.name !== "AbortError") copyPortalLink(url, "Page link copied.");
        });
        return;
      }
      return copyPortalLink(url, "Page link copied.");
    }

    function copySportPageLink() {
      if (!activeSportPageId) return;
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}#team/${encodeURIComponent(activeSportPageId)}`;
      return copyPortalLink(url, "Team page link copied.");
    }

    function copyCustomPageLink() {
      if (!activeCustomPageSlug) return;
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}#page/${encodeURIComponent(activeCustomPageSlug)}`;
      return copyPortalLink(url, "Page link copied.");
    }

    function getSportPageRoute() {
      const match = window.location.hash.match(/^#team\/([^/]+)(?:\/(game|practice)\/([^/]+))?$/);
      if (!match) return null;
      try {
        return {
          teamId: decodeURIComponent(match[1]),
          eventType: match[2] || "",
          eventId: match[3] ? decodeURIComponent(match[3]) : ""
        };
      } catch {
        return null;
      }
    }

    function getSportPageRouteTeamId() {
      return getSportPageRoute()?.teamId || null;
    }

    function focusRoutedEvent(route) {
      if (!route?.eventId || !route.eventType) return;
      const rowId = `${route.eventType}-row-${route.eventId}`;
      const row = document.getElementById(rowId);
      if (!row) return;
      row.scrollIntoView({ behavior: "smooth", block: "center" });
      row.classList.add("ring-2", "ring-christwood-royal", "ring-offset-2");
      window.setTimeout(() => row.classList.remove("ring-2", "ring-christwood-royal", "ring-offset-2"), 4500);
    }

    function syncSportPageWithLocation() {
      const route = getSportPageRoute();
      const teamId = route?.teamId || null;
      if (teamId) {
        if (!state.teams.some(team => team.id === teamId)) {
          if (!gamesDataLoaded) return;
          history.replaceState(null, "", window.location.pathname + window.location.search);
          if (activeSportPageId) {
            activeSportPageId = null;
            switchMainView("public", true);
          }
          return;
        }
        const tab = route.eventType ? "schedule" : "overview";
        if (activeSportPageId !== teamId || document.getElementById("sport-detail-view").classList.contains("hidden")) {
          openSportPage(teamId, tab, true);
        } else if (route.eventType) {
          switchSportSubTab("schedule");
        }
        window.setTimeout(() => focusRoutedEvent(route), 120);
      } else if (activeSportPageId) {
        activeSportPageId = null;
        switchMainView("public", true);
      }
    }

    function returnToTeamsCatalog() {
      privateTeamPageState = { teamId: "", loading: false, data: null, error: "", requestId: privateTeamPageState.requestId + 1 };
      if (history.state?.christwoodTeamPage && getSportPageRouteTeamId() === activeSportPageId) {
        history.back();
        return;
      }
      if (getSportPageRouteTeamId()) {
        history.replaceState(null, "", window.location.pathname + window.location.search);
      }
      activeSportPageId = null;
      if (typeof setPortalDocumentTitle === "function") setPortalDocumentTitle("");
      switchMainView("public", true);
      scrollToSection("teams-section");
    }

    function openSportPage(teamId, initialTab = "overview", fromHistory = false) {
      const team = state.teams.find(t => t.id === teamId);
      if (!team) return;
      if (!fromHistory) {
        galleryPhotoLimit = 12;
        galleryVideoLimit = 8;
      }
      if (!fromHistory && getSportPageRouteTeamId() !== teamId) {
        history.pushState({ ...(history.state || {}), christwoodTeamPage: true, teamId }, "",
          `${window.location.pathname}${window.location.search}#team/${encodeURIComponent(teamId)}`);
      }
      activeSportPageId = teamId;
      if (typeof setPortalDocumentTitle === "function") setPortalDocumentTitle(team.name);
      if (typeof updateSportPageFavoriteButton === "function") updateSportPageFavoriteButton(teamId);

      ["public-view", "big-event-view", "page-editor-view", "big-event-editor-view", "team-chat-view", "student-portal-view", "parent-portal-view", "feature-guide-view", "admin-view"].forEach(id => {
        document.getElementById(id).classList.add("hidden");
      });
      document.getElementById("sport-detail-view").classList.remove("hidden");

      document.getElementById("sport-page-record").textContent = `Record: ${team.record}`;
      document.getElementById("sport-page-title").textContent = team.name;
      const canManage = !window.cswIsPreviewMode?.() && currentSession && (currentSession.role === "AD" || canStaffManageTeam(currentSession, team.id));
      const programSettings = getTeamProgramSettings(team.id);
      document.getElementById("sport-page-season").textContent =
        `${PortalTools.formatSeason(team.season)}${programSettings.teamLevel ? ` • ${programSettings.teamLevel}` : ""} Program`;
      document.getElementById("sport-page-coach").textContent =
        team.coach ? `Program Contact: ${team.coach}` : "Program contact not published";
      const emailButton = document.getElementById("sport-page-email-btn");
      const teamEmail = safeEmailAddress(team.email);
      emailButton.classList.toggle("hidden", !teamEmail);
      if (teamEmail) emailButton.href = `mailto:${teamEmail}`;
      document.getElementById("sport-subtab-roster").classList.remove("hidden");
      document.getElementById("sport-page-manage-btn").classList.toggle("hidden", !canManage);
      document.getElementById("sport-photo-upload-card").classList.toggle("hidden", !canManage);
      document.getElementById("btn-sport-create-form").classList.toggle("hidden", !canManage);

      renderSportPageContent(team);
      void loadPrivateTeamPage(team);
      switchSportSubTab(initialTab);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function jumpToManageCurrentSport() {
      if (!activeSportPageId) return;
      if (window.openAdminWorkspace?.("teams", { teamId: activeSportPageId })) return;
      const sel = document.getElementById("admin-team-selector");
      if (sel) {
        sel.value = activeSportPageId;
        loadAdminTeamEditor();
      }
      const rosterSel = document.getElementById("admin-roster-team-selector");
      if (rosterSel) {
        rosterSel.value = activeSportPageId;
        loadAdminRosterEditor();
      }
    }

    function switchSportSubTab(tab) {
      const team = state.teams.find(item => item.id === activeSportPageId);
      ["overview", "team", "schedule", "roster", "stats", "photos", "forms"].forEach(t => {
        const btn = document.getElementById(`sport-subtab-${t}`);
        const panel = document.getElementById(`sport-panel-${t}`);
        if (!btn || !panel) return;
        if (t === "team" && !canViewPrivateTeam(team)) {
          btn.classList.add("hidden");
          panel.classList.add("hidden");
          return;
        }
        if (t === tab) {
          btn.className = "px-4 py-3.5 text-sm whitespace-nowrap tab-active transition";
          panel.classList.remove("hidden");
        } else {
          btn.className = "px-4 py-3.5 text-sm font-semibold text-slate-600 hover:text-christwood-blue whitespace-nowrap transition";
          panel.classList.add("hidden");
        }
      });
    }

    const activeSportRosterGroups = new Map();

    function selectSportRosterGroup(teamId, groupId) {
      const team = state.teams.find(t => t.id === teamId);
      if (!team) return;
      activeSportRosterGroups.set(teamId, groupId);
      renderSportRoster(team, Boolean(currentSession && (currentSession.role === "AD" || canStaffManageTeam(currentSession, team.id))));
    }

    function renderSportRoster(team, canManage) {
      const tabsEl = document.getElementById("sport-roster-group-tabs");
      const gridEl = document.getElementById("sport-roster-grid");
      const roster = team.roster || [];
      if (!canManage) {
        tabsEl.innerHTML = "";
        gridEl.innerHTML = roster.length === 0
          ? `<p class="text-xs text-slate-500 col-span-3">Official roster will be posted following tryouts.</p>`
          : roster.map(r => `
              <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div class="font-bold text-sm text-slate-900">${r.number ? `#${escapeHtml(r.number)} ` : ""}${escapeHtml(r.name)}</div>
                <div class="text-xs text-slate-500">${[
                  r.grade ? `Grade ${escapeHtml(r.grade)}` : "",
                  r.position ? escapeHtml(r.position) : ""
                ].filter(Boolean).join(" • ")}</div>
                ${r.title ? `<div class="text-[10px] font-bold uppercase tracking-wide text-christwood-royal mt-1">${escapeHtml(r.title)}</div>` : ""}
              </div>
            `).join("");
        return;
      }
      const groups = TeamOperationsTools.getRosterGroups(team);
      const groupNames = new Map(groups.map(group => [group.id, group.name]));
      const activeGroupId = getActiveRosterGroupId(team, activeSportRosterGroups);
      const activeGroup = groups.find(group => group.id === activeGroupId);
      const entries = TeamOperationsTools.getRosterGroupEntries(roster, groups, activeGroupId);
      tabsEl.innerHTML = renderRosterGroupTabs(team, activeGroupId, "selectSportRosterGroup");
      gridEl.innerHTML = roster.length === 0
        ? `<p class="text-xs text-slate-500 col-span-3">Official roster will be posted following tryouts.</p>`
        : entries.length === 0
        ? `<p class="text-xs text-slate-500 col-span-3">No athletes in ${escapeHtml(activeGroup ? activeGroup.name : "this tab")} yet.</p>`
        : entries.map(({ player: r }) => `
            <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <div>
                <div class="font-bold text-sm text-slate-900">#${escapeHtml(r.number)} ${escapeHtml(r.name)}</div>
                <div class="text-xs text-slate-500">Grade ${escapeHtml(r.grade)} • ${escapeHtml(r.position)}</div>
                ${r.title ? `<div class="text-[10px] font-bold uppercase tracking-wide text-christwood-royal mt-1">${escapeHtml(r.title)}</div>` : ""}
              </div>
              ${activeGroupId === TeamOperationsTools.ALL_ROSTER_GROUPS && groupNames.has(r.groupId)
                ? `<span class="text-[10px] font-bold px-2 py-1 rounded-lg bg-sky-100 text-christwood-blue whitespace-nowrap">${escapeHtml(groupNames.get(r.groupId))}</span>`
                : ""}
            </div>
          `).join("");
    }

    function canViewPrivateTeam(team) {
      if (!team || !currentSession) return false;
      if (currentSession.role === "AD") return true;
      if (currentSession.role === "COACH") {
        return typeof canStaffManageTeam === "function" && canStaffManageTeam(currentSession, team.id);
      }
      if (currentSession.role === "STUDENT") {
        return getStudentTeamIds(currentSession.email).includes(team.id);
      }
      return false;
    }

    function formatPrivateTeamDate(value) {
      if (!value) return "";
      const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
      return Number.isNaN(date.getTime())
        ? String(value)
        : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    }

    function privateTeamUpcoming(data) {
      const todayKey = PortalTools.toDateKey(new Date());
      const items = [
        ...(data?.practices || []).map(practice => ({
          date: practice.date,
          time: practice.time,
          location: practice.location,
          title: "Practice"
        })),
        ...(data?.games || [])
          .filter(game => String(game.status || "").toLowerCase() !== "final")
          .map(game => ({
            date: game.date,
            time: game.time,
            location: game.location,
            title: `${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "Opponent"}`
          }))
      ];
      return items
        .filter(item => String(item.date || "") >= todayKey)
        .sort((left, right) => String(left.date || "").localeCompare(String(right.date || ""))
          || String(left.time || "").localeCompare(String(right.time || "")));
    }

    function privateTeamEventMarkup(item) {
      return `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
        <div class="font-bold text-slate-900">${escapeHtml(item.title)}</div>
        <div class="text-slate-600">${escapeHtml(formatPrivateTeamDate(item.date))}${item.time ? ` · ${escapeHtml(item.time)}` : ""}${item.location ? ` · ${escapeHtml(item.location)}` : ""}</div>
      </div>`;
    }

    function renderPrivateTeamPage() {
      const team = state.teams.find(item => item.id === privateTeamPageState.teamId);
      const allowed = canViewPrivateTeam(team);
      document.getElementById("sport-subtab-team")?.classList.toggle("hidden", !allowed);
      document.getElementById("sport-private-overview-card")?.classList.toggle("hidden", !allowed);
      if (!allowed) return;

      const overview = document.getElementById("sport-private-overview-content");
      const announcementsEl = document.getElementById("sport-team-announcements");
      const nextEl = document.getElementById("sport-team-next");
      const statsEl = document.getElementById("sport-team-stats");
      if (!overview || !announcementsEl || !nextEl || !statsEl) return;

      if (privateTeamPageState.loading) {
        overview.innerHTML = `<p class="text-xs text-slate-500">Loading team updates...</p>`;
        announcementsEl.innerHTML = `<p class="text-xs text-slate-500">Loading announcements...</p>`;
        nextEl.innerHTML = `<p class="text-xs text-slate-500">Loading schedule...</p>`;
        statsEl.innerHTML = `<p class="text-xs text-slate-500">Loading team stats...</p>`;
        return;
      }

      const data = privateTeamPageState.data;
      if (!data) {
        const message = privateTeamPageState.error || "Team updates are unavailable right now.";
        overview.innerHTML = `<p class="text-xs text-rose-700">${escapeHtml(message)}</p>`;
        announcementsEl.innerHTML = `<p class="text-xs text-slate-500">${escapeHtml(message)}</p>`;
        nextEl.innerHTML = `<p class="text-xs text-slate-500">${escapeHtml(message)}</p>`;
        statsEl.innerHTML = `<p class="text-xs text-slate-500">${escapeHtml(message)}</p>`;
        return;
      }

      const settings = data.settings || {};
      const announcements = settings.showAnnouncements ? (data.announcements || []) : [];
      const upcoming = settings.showSchedule ? privateTeamUpcoming(data) : [];
      const stats = settings.showStats ? (data.stats || []) : [];
      const intro = data.intro || "";
      const introCard = document.getElementById("sport-team-intro-card");
      introCard?.classList.toggle("hidden", !intro);
      if (introCard) document.getElementById("sport-team-intro").textContent = intro;
      document.getElementById("sport-team-announcements-card")?.classList.toggle("hidden", !settings.showAnnouncements);
      document.getElementById("sport-team-next-card")?.classList.toggle("hidden", !settings.showSchedule);
      document.getElementById("sport-team-stats-card")?.classList.toggle("hidden", !settings.showStats);

      const latest = announcements[0];
      const overviewItems = upcoming.slice(0, 2);
      overview.innerHTML = [
        intro ? `<p class="text-xs text-slate-700 whitespace-pre-line">${escapeHtml(intro)}</p>` : "",
        latest ? `<div class="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div class="flex flex-wrap items-center gap-2">
            ${latest.pinned ? `<span class="rounded bg-amber-200 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-900">Pinned</span>` : ""}
            <span class="text-[10px] font-bold uppercase tracking-wide text-amber-900">Latest announcement</span>
          </div>
          <div class="mt-1 text-sm font-bold text-slate-900">${escapeHtml(latest.title)}</div>
          <p class="mt-1 text-xs text-slate-700 whitespace-pre-line">${escapeHtml(latest.body)}</p>
          <div class="mt-1 text-[10px] text-slate-500">${escapeHtml(latest.postedByName || "Coach")} · ${escapeHtml(formatPrivateTeamDate(latest.publishedAt))}</div>
        </div>` : "",
        overviewItems.length ? `<div class="space-y-2">${overviewItems.map(privateTeamEventMarkup).join("")}</div>` : "",
        !latest && !overviewItems.length ? `<p class="text-xs text-slate-500">No coach updates yet.</p>` : ""
      ].join("");

      announcementsEl.innerHTML = announcements.length
        ? announcements.map(item => `<article class="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="flex items-center gap-2">
                ${item.pinned ? `<span class="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">Pinned</span>` : ""}
                <h3 class="font-display text-lg font-bold text-christwood-blue">${escapeHtml(item.title)}</h3>
              </div>
              <span class="text-[10px] text-slate-500">${escapeHtml(formatPrivateTeamDate(item.publishedAt))}</span>
            </div>
            <p class="mt-2 text-xs text-slate-600 whitespace-pre-line">${escapeHtml(item.body)}</p>
            <div class="mt-2 text-[10px] font-semibold text-slate-500">Posted by ${escapeHtml(item.postedByName || "Coach")}</div>
          </article>`).join("")
        : `<p class="text-xs text-slate-500">No team announcements yet.</p>`;

      nextEl.innerHTML = upcoming.length
        ? upcoming.slice(0, 10).map(privateTeamEventMarkup).join("")
        : `<p class="text-xs text-slate-500">Nothing scheduled yet.</p>`;

      const labels = (data.statLabels || []).filter(item => item && item.key);
      const keys = labels.length
        ? labels
        : Object.keys(stats[0]?.stats || {}).slice(0, 6).map(key => ({ key, label: key }));
      statsEl.innerHTML = stats.length && keys.length
        ? `<table class="w-full text-left text-xs">
            <thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-3">Athlete</th>${keys.map(item => `<th class="p-3">${escapeHtml(item.label || item.key)}</th>`).join("")}</tr></thead>
            <tbody class="divide-y divide-slate-200">
              ${stats.map(row => `<tr><td class="p-3 font-bold text-slate-900">${escapeHtml(row.studentName || "Athlete")}</td>${keys.map(item => `<td class="p-3 text-slate-700">${escapeHtml(row.stats?.[item.key] ?? "-")}</td>`).join("")}</tr>`).join("")}
            </tbody>
          </table>`
        : `<p class="text-xs text-slate-500">No team stats have been posted yet.</p>`;
    }

    async function loadStaffPrivateTeamPage(team) {
      const [settingsResult, announcementsResult, statsResult] = await Promise.all([
        supabaseClient.from("csw_team_pages")
          .select("intro,show_roster,show_announcements,show_schedule,show_stats")
          .eq("team_id", team.id)
          .maybeSingle(),
        supabaseClient.from("csw_team_announcements")
          .select("id,title,body,pinned,posted_by_name,published_at")
          .eq("team_id", team.id)
          .order("pinned", { ascending: false })
          .order("published_at", { ascending: false }),
        supabaseClient.from("csw_player_stats")
          .select("student_name,stats,updated_at")
          .eq("team_id", team.id)
          .order("student_name", { ascending: true })
      ]);
      const error = settingsResult.error || announcementsResult.error || statsResult.error;
      if (error) throw error;
      const settings = settingsResult.data || {};
      const currentData = getCurrentSeasonData();
      return {
        team: {
          id: team.id,
          name: team.name,
          coach: team.coach,
          season: team.season,
          record: team.record,
          level: team.level
        },
        intro: settings.intro || "",
        settings: {
          showRoster: settings.show_roster !== false,
          showAnnouncements: settings.show_announcements !== false,
          showSchedule: settings.show_schedule !== false,
          showStats: settings.show_stats !== false
        },
        roster: team.roster || [],
        announcements: (announcementsResult.data || []).map(row => ({
          id: row.id,
          title: row.title,
          body: row.body,
          pinned: row.pinned,
          postedByName: row.posted_by_name,
          publishedAt: row.published_at
        })),
        practices: (currentData.practices || []).filter(item => item.teamId === team.id),
        games: (currentData.games || []).filter(item => item.teamId === team.id),
        stats: (statsResult.data || []).map(row => ({
          studentName: row.student_name,
          stats: row.stats,
          updatedAt: row.updated_at
        })),
        statLabels: team.statLabels || []
      };
    }

    async function loadPrivateTeamPage(team) {
      const allowed = canViewPrivateTeam(team);
      document.getElementById("sport-subtab-team")?.classList.toggle("hidden", !allowed);
      document.getElementById("sport-private-overview-card")?.classList.toggle("hidden", !allowed);
      if (!allowed) {
        privateTeamPageState = { teamId: "", loading: false, data: null, error: "", requestId: privateTeamPageState.requestId + 1 };
        return;
      }
      if (privateTeamPageState.teamId === team.id && privateTeamPageState.data) {
        renderPrivateTeamPage();
        return;
      }

      const requestId = privateTeamPageState.requestId + 1;
      privateTeamPageState = { teamId: team.id, loading: true, data: null, error: "", requestId };
      renderPrivateTeamPage();
      if (!supabaseClient) {
        privateTeamPageState = { ...privateTeamPageState, loading: false, error: "The cloud connection is not ready." };
        renderPrivateTeamPage();
        return;
      }

      let data = null;
      let error = null;
      try {
        const args = { p_team_id: team.id };
        if (window.cswPreviewState?.active && currentSession?.email) args.p_student_email = currentSession.email;
        const result = await supabaseClient.rpc("get_csw_student_team_page", args);
        if (!result.error && result.data) data = result.data;
        else error = result.error;
      } catch (caught) {
        error = caught;
      }

      if (!data && ["COACH", "AD"].includes(currentSession.role)) {
        try {
          data = await loadStaffPrivateTeamPage(team);
          error = null;
        } catch (caught) {
          error = caught;
        }
      }

      if (privateTeamPageState.requestId !== requestId || privateTeamPageState.teamId !== team.id) return;
      privateTeamPageState = {
        teamId: team.id,
        loading: false,
        data,
        error: data ? "" : (error?.message || "Team updates are unavailable right now."),
        requestId
      };
      renderPrivateTeamPage();
    }

    function renderSportPageContent(team) {
      const currentData = getCurrentSeasonData();
      const teamGames = currentData.games.filter(g => g.teamId === team.id);
      const teamPractices = (currentData.practices || [])
        .filter(practice => practice.teamId === team.id)
        .sort((left, right) => String(left.date).localeCompare(String(right.date)));
      const roster = team.roster || [];
      const photos = currentData.teamPhotos.filter(p => p.teamId === team.id && safePublicMediaUrl(p.url));
      const forms = currentData.teamForms.filter(f => f.teamId === team.id);
      const canManage = !window.cswIsPreviewMode?.() && currentSession && (currentSession.role === "AD" || canStaffManageTeam(currentSession, team.id));

      // Overview Bio & Quick Facts
      document.getElementById("sport-overview-bio").textContent =
        team.bio || `Welcome to the official Christwood School ${team.name} page. Check here for updated game schedules, official rosters, team photos, and program forms.`;
      const programSettings = getTeamProgramSettings(team.id);
      document.getElementById("sport-fact-season").textContent = PortalTools.formatSeason(team.season);
      document.getElementById("sport-fact-classification").textContent = programSettings.classification || "Not specified";
      document.getElementById("sport-fact-level").textContent = programSettings.teamLevel || "Not specified";
      document.getElementById("sport-fact-roster").textContent = `${roster.length} Student-Athletes`;
      document.getElementById("sport-fact-forms").textContent = `${forms.length} Available`;
      const parsedResources = ProgramSettingsTools.parseResourceLinks(programSettings.resourceLinks || "");
      const programDetails = [];
      if (programSettings.practiceLocations) {
        programDetails.push(`<div><h4 class="font-bold text-slate-900">Practice locations</h4><p class="mt-1 whitespace-pre-line">${escapeHtml(programSettings.practiceLocations)}</p></div>`);
      }
      if (programSettings.tryoutDetails) {
        programDetails.push(`<div><h4 class="font-bold text-slate-900">Tryout information</h4><p class="mt-1 whitespace-pre-line">${escapeHtml(programSettings.tryoutDetails)}</p></div>`);
      }
      if (!parsedResources.valid) {
        console.error("Invalid public resource links for program:", team.id);
        programDetails.push(`<p class="text-xs text-rose-700">Some public resource links are unavailable. Please contact Athletics.</p>`);
      } else if (parsedResources.links.length > 0) {
        programDetails.push(`<div><h4 class="font-bold text-slate-900">Program resources</h4><ul class="mt-1 list-disc pl-5 space-y-1">${parsedResources.links.map(link => ({ ...link, url: safeExternalUrl(link.url) })).filter(link => link.url).map(link => `<li><a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" class="text-christwood-royal underline">${escapeHtml(link.label)}</a></li>`).join("")}</ul></div>`);
      }
      document.getElementById("sport-overview-program-details").innerHTML =
        programDetails.join("") || `<p class="text-xs text-slate-500">No public program details have been added.</p>`;
      const formsTabBtn = document.getElementById("sport-subtab-forms");
      if (formsTabBtn) {
        formsTabBtn.textContent = forms.length > 0 ? `Team Forms (${forms.length})` : "Team Forms";
      }

  const coaches = getProgramCoachesList(team);
    document.getElementById("sport-coaches-list").innerHTML = coaches.length === 0
      ? `<p class="text-xs text-slate-500">Coaching staff to be announced.</p>`
      : coaches.map(c => `
          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div class="font-bold text-sm text-slate-900">${escapeHtml(c.name)}</div>
            <div class="text-xs font-semibold text-christwood-royal mt-0.5">${escapeHtml(c.title)}</div>
            <a href="mailto:${escapeHtml(c.email)}" class="inline-block text-xs text-slate-600 hover:text-christwood-blue underline mt-1">${escapeHtml(c.email)}</a>
          </div>
        `).join("");

      const todayKey = PortalTools.toDateKey(new Date());
      const upcomingTeamGames = teamGames
        .filter(game => String(game.status || "").toLowerCase() !== "final" && String(game.date || "") >= todayKey)
        .sort((left, right) => String(left.date || "").localeCompare(String(right.date || ""))
          || String(left.time || "").localeCompare(String(right.time || "")));
      document.getElementById("sport-overview-games").innerHTML = upcomingTeamGames.length === 0
        ? `<p class="text-xs text-slate-500">No upcoming contests scheduled.</p>`
        : upcomingTeamGames.slice(0, 4).map(g => `
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
              <div>
                <div class="font-bold text-slate-900">${escapeHtml(g.date)} • ${escapeHtml(g.time)}</div>
                <div class="text-slate-600">${g.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(g.opponent)} (${escapeHtml(g.location)})</div>
              </div>
              <span class="font-bold px-2.5 py-1 rounded-lg bg-sky-100 text-christwood-blue">
                ${g.status === "Final" ? `${g.cswScore}-${g.oppScore}` : escapeHtml(g.status)}
              </span>
            </div>
          `).join("");

      const photoOnlyItems = photos.filter(p => !isVideoMediaItem(p) && safePublicMediaUrl(p.url));
      document.getElementById("sport-overview-photos").innerHTML = photoOnlyItems.length === 0
        ? `<p class="text-xs text-slate-500 col-span-2">No team photos uploaded yet.</p>`
        : photoOnlyItems.slice(0, 4).map(p => `
            <button type="button" data-ui-action="openMediaLightbox" data-media-url="${escapeHtml(safePublicMediaUrl(p.url))}" data-media-type="image" data-media-caption="${escapeHtml(p.caption || "")}" class="block w-full bg-slate-100 rounded-xl border border-slate-200 overflow-hidden p-1 hover:border-christwood-royal transition">
              <img src="${escapeHtml(safePublicMediaUrl(p.url))}" alt="${escapeHtml(p.caption)}" loading="lazy" decoding="async" class="w-full h-auto max-h-36 object-contain mx-auto rounded-lg" />
            </button>
          `).join("");

      // Schedule Tab
      const gameRows = teamGames.map(g => {
        const mapUrl = PortalTools.getGoogleMapsSearchUrl(g.location);
        const calendarUrl = PortalTools.getGoogleCalendarUrl(g, team);
        return `
        <tr id="game-row-${escapeHtml(g.id)}" class="transition-colors">
          <td class="py-3.5 px-6 font-bold text-slate-900">${escapeHtml(g.date)} <span class="text-xs font-normal text-slate-500 block">${escapeHtml(g.time)}</span></td>
          <td class="py-3.5 px-4 font-semibold">${g.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(g.opponent)}</td>
          <td class="py-3.5 px-4 text-xs text-slate-600">
            <div>${escapeHtml(g.location)}</div>
            <div class="flex flex-wrap items-center gap-2 mt-1">
              ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="font-bold text-christwood-royal hover:underline">Map ↗</a>` : ""}
              ${calendarUrl ? `<a href="${escapeHtml(calendarUrl)}" target="_blank" rel="noopener noreferrer" class="font-bold text-christwood-royal hover:underline">Google Calendar ↗</a>` : ""}
              <button type="button" onclick="downloadGameCalendar('${escapeHtml(g.id)}')" class="font-bold text-christwood-royal hover:underline">Apple/ICS ↓</button>
              <button type="button" onclick="shareGame('${escapeHtml(g.id)}')" class="font-bold text-christwood-royal hover:underline">Share ↗</button>
              <button type="button" onclick="copyEventLink('game', '${escapeHtml(g.id)}')" class="font-bold text-christwood-royal hover:underline">Copy link</button>
            </div>
          </td>
          <td class="py-3.5 px-6 text-right font-bold text-christwood-blue">${g.status === "Final" ? `${g.cswScore} - ${g.oppScore}` : escapeHtml(g.status)}</td>
        </tr>
      `;
      }).join("");
      const practiceRows = teamPractices.map(practice => {
        const mapUrl = PortalTools.getGoogleMapsSearchUrl(practice.location);
        const calendarUrl = PortalTools.getPracticeCalendarUrl(practice, team);
        return `
        <tr id="practice-row-${escapeHtml(practice.id)}" class="transition-colors bg-slate-50/60">
          <td class="py-3.5 px-6 font-bold text-slate-900">${escapeHtml(practice.date)} <span class="text-xs font-normal text-slate-500 block">${escapeHtml(practice.time)}</span></td>
          <td class="py-3.5 px-4 font-semibold text-slate-600">Practice</td>
          <td class="py-3.5 px-4 text-xs text-slate-600">
            <div>${escapeHtml(practice.location || "Location TBD")}</div>
            <div class="flex flex-wrap items-center gap-2 mt-1">
              ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="font-bold text-christwood-royal hover:underline">Map ↗</a>` : ""}
              ${calendarUrl ? `<a href="${escapeHtml(calendarUrl)}" target="_blank" rel="noopener noreferrer" class="font-bold text-christwood-royal hover:underline">Google Calendar ↗</a>` : ""}
              <button type="button" onclick="downloadPracticeCalendar('${escapeHtml(practice.id)}')" class="font-bold text-christwood-royal hover:underline">Apple/ICS ↓</button>
              <button type="button" onclick="sharePractice('${escapeHtml(practice.id)}')" class="font-bold text-christwood-royal hover:underline">Share ↗</button>
              <button type="button" onclick="copyEventLink('practice', '${escapeHtml(practice.id)}')" class="font-bold text-christwood-royal hover:underline">Copy link</button>
            </div>
          </td>
          <td class="py-3.5 px-6 text-right text-xs font-bold text-slate-500">Practice</td>
        </tr>
      `;
      }).join("");
      document.getElementById("sport-schedule-tbody").innerHTML = gameRows || practiceRows
        ? gameRows + practiceRows
        : `<tr><td colspan="4" class="py-6 px-6 text-xs text-slate-500 text-center">No games or practices scheduled yet.</td></tr>`;

      // Roster Tab
      renderSportRoster(team, canManage);

      // Photos & Videos Sub-Tabs (Uncropped Full Image + Staff Custom Size)
      const photoItems = photos.filter(p => !isVideoMediaItem(p));
      const videoItems = photos.filter(p => isVideoMediaItem(p));
      const pCountEl = document.getElementById("gallery-photos-count");
      const vCountEl = document.getElementById("gallery-videos-count");
      if (pCountEl) pCountEl.textContent = String(photoItems.length);
      if (vCountEl) vCountEl.textContent = String(videoItems.length);

      document.getElementById("sport-photos-grid").innerHTML = photoItems.length === 0
        ? `<p class="text-xs text-slate-500 col-span-full">No photos have been added to this program yet.</p>`
        : photoItems.slice(0, galleryPhotoLimit).map(p => {
            const sizeKey = p.displaySize || "standard";
            const spanClass = getPhotoSizeSpanClass(sizeKey);
            return `
            <div class="${spanClass} rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 flex flex-col justify-between shadow-sm">
              <div data-ui-action="openMediaLightbox" data-media-url="${escapeHtml(safePublicMediaUrl(p.url))}" data-media-type="image" data-media-caption="${escapeHtml(p.caption || "")}" role="button" tabindex="0" class="w-full bg-slate-100/80 flex items-center justify-center p-2 cursor-zoom-in">
                <img src="${escapeHtml(safePublicMediaUrl(p.url))}" alt="${escapeHtml(p.caption)}" loading="lazy" decoding="async" class="w-full h-auto object-contain rounded-xl" />
              </div>
              <div class="p-3 flex flex-wrap items-center justify-between gap-2 text-xs bg-white border-t border-slate-100">
                <span class="font-semibold text-slate-800">${escapeHtml(p.caption)}</span>
                ${canManage ? `
                  <div class="flex items-center gap-2 shrink-0">
                    <select data-ui-event="change" data-ui-action="updateTeamPhotoSize" data-photo-id="${escapeHtml(p.id)}" title="Customize Photo Size" class="px-2 py-1 rounded-lg border border-slate-300 bg-slate-50 text-[11px] font-semibold text-slate-700">
                      <option value="compact" ${sizeKey === "compact" ? "selected" : ""}>Compact</option>
                      <option value="standard" ${sizeKey === "standard" ? "selected" : ""}>Standard</option>
                      <option value="large" ${sizeKey === "large" ? "selected" : ""}>Large / Wide</option>
                      <option value="full" ${sizeKey === "full" ? "selected" : ""}>Full Width</option>
                    </select>
                    <button type="button" data-ui-action="deleteTeamPhoto" data-photo-id="${escapeHtml(p.id)}" data-storage-path="${escapeHtml(p.storagePath || "")}" class="text-rose-600 font-bold hover:underline">Delete</button>
                  </div>
                ` : ""}
              </div>
            </div>
          `;
          }).join("") + (photoItems.length > galleryPhotoLimit
            ? `<div class="col-span-full text-center pt-2"><button type="button" onclick="loadMoreGalleryPhotos()" class="px-4 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-christwood-blue hover:border-christwood-royal">Load more photos (${photoItems.length - galleryPhotoLimit} remaining)</button></div>`
            : "");

      const videosGrid = document.getElementById("sport-videos-grid");
      if (videosGrid) {
        videosGrid.innerHTML = videoItems.length === 0
          ? `<p class="text-xs text-slate-500 col-span-full">No videos have been added to this program yet.</p>`
          : videoItems.slice(0, galleryVideoLimit).map(v => `
              <div class="rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 flex flex-col justify-between shadow-sm">
                <div class="w-full bg-slate-900 flex items-center justify-center">
                  <video src="${escapeHtml(safePublicMediaUrl(v.url))}" controls playsinline preload="metadata" class="w-full max-h-96 object-contain"></video>
                </div>
                <div class="p-3 flex items-center justify-between gap-2 text-xs bg-white border-t border-slate-100">
                  <span class="font-semibold text-slate-800">${escapeHtml(v.caption)}</span>
                  ${canManage ? `<button type="button" data-ui-action="deleteTeamPhoto" data-photo-id="${escapeHtml(v.id)}" data-storage-path="${escapeHtml(v.storagePath || "")}" class="text-rose-600 font-bold hover:underline shrink-0">Delete</button>` : ""}
                </div>
              </div>
            `).join("") + (videoItems.length > galleryVideoLimit
              ? `<div class="col-span-full text-center pt-2"><button type="button" onclick="loadMoreGalleryVideos()" class="px-4 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-christwood-blue hover:border-christwood-royal">Load more videos (${videoItems.length - galleryVideoLimit} remaining)</button></div>`
              : "");
      }

      if (privateTeamPageState.teamId === team.id) renderPrivateTeamPage();

      // Forms Tab
      const formsContainer = document.getElementById("sport-forms-list");
      if (forms.length === 0) {
        formsContainer.innerHTML = `<p class="text-xs text-slate-500">No forms have been posted for this team yet.</p>`;
      } else {
        formsContainer.innerHTML = forms.map(f => {
          const lockedOut = f.audience === "SIGNED_IN" && !currentSession;
          const expired = f.expiresAt && new Date(`${f.expiresAt}T23:59:59`) < new Date();
          const limit = formSubmissionLimit(f);
          const limitReached = formSubmissionLimitReached(f);
          return `
            <div class="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
              <div>
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded bg-sky-100 text-christwood-blue text-[11px] font-bold uppercase">${f.audience === "SIGNED_IN" ? "Christwood Login Required" : "Open Form"}</span>
                  <span class="text-xs text-slate-400">Posted ${escapeHtml(f.createdAt || "")}</span>
                </div>
                <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mt-1">${escapeHtml(f.title)}</h3>
                ${f.description ? `<p class="text-xs text-slate-600 mt-1">${escapeHtml(f.description)}</p>` : ""}
                ${f.expiresAt ? `<p class="text-[11px] font-semibold ${expired ? "text-rose-700" : "text-slate-500"} mt-1">${expired ? "Expired" : "Expires"} ${escapeHtml(f.expiresAt)}</p>` : ""}
                ${limit > 0 ? `<p class="text-[11px] font-semibold text-slate-500 mt-1">Limit: ${limit} submission${limit === 1 ? "" : "s"} per person.</p>` : ""}
              </div>

              ${lockedOut
                ? `<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">Please sign in with your Student or Staff account at the top of the page to submit this form.</div>`
                : expired
                  ? `<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">This form expired on ${escapeHtml(f.expiresAt)}. Contact the Athletics office if you still need to submit it.</div>`
                  : limitReached
                  ? `<div class="p-3 rounded-xl bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700">You have reached the submission limit for this form.</div>`
                  : `<form data-ui-submit="submitTeamFormResponse" data-form-id="${escapeHtml(f.id)}" class="space-y-3">
                    ${f.requiresSignature ? `<div>
                      <label class="block text-xs font-bold text-slate-700 mb-1">Electronic signature <span class="text-rose-500">*</span></label>
                      <input name="signatureName" required maxlength="200" placeholder="Type your full legal name" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white" />
                      <p class="text-[10px] text-slate-500 mt-1">Typing your name is your electronic signature. The date and time are recorded with your submission.</p>
                    </div>` : ""}
                    ${(f.questions || []).map((q, qIdx) => {
                      const label = typeof q === "string" ? q : q.label;
                      const type = typeof q === "string" ? "short_text" : q.type;
                      const req = typeof q === "string" ? true : q.required;
                      const opts = q.options || [];

                      if (type === "dropdown") {
                        return `
                          <div>
                            <label class="block text-xs font-bold text-slate-700 mb-1">${escapeHtml(label)} ${req ? '<span class="text-rose-500">*</span>' : ""}</label>
                            <select name="q_${qIdx}" ${req ? "required" : ""} class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white">
                              <option value="">Choose an option</option>
                              ${opts.map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join("")}
                            </select>
                          </div>
                        `;
                      }
                      if (type === "multiple_choice") {
                        return `
                          <div>
                            <div class="text-xs font-bold text-slate-700 mb-1.5">${escapeHtml(label)} ${req ? '<span class="text-rose-500">*</span>' : ""}</div>
                            <div class="space-y-1.5">
                              ${opts.map(o => `
                                <label class="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                                  <input type="radio" name="q_${qIdx}" value="${escapeHtml(o)}" ${req ? "required" : ""} class="text-christwood-blue" />
                                  <span>${escapeHtml(o)}</span>
                                </label>
                              `).join("")}
                            </div>
                          </div>
                        `;
                      }
                      if (type === "checkboxes") {
                        return `
                          <div>
                            <div class="text-xs font-bold text-slate-700 mb-1.5">${escapeHtml(label)}</div>
                            <div class="space-y-1.5">
                              ${opts.map(o => `
                                <label class="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                                  <input type="checkbox" name="q_${qIdx}" value="${escapeHtml(o)}" class="rounded text-christwood-blue" />
                                  <span>${escapeHtml(o)}</span>
                                </label>
                              `).join("")}
                            </div>
                          </div>
                        `;
                      }
                      if (type === "paragraph") {
                        return `
                          <div>
                            <label class="block text-xs font-bold text-slate-700 mb-1">${escapeHtml(label)} ${req ? '<span class="text-rose-500">*</span>' : ""}</label>
                            <textarea name="q_${qIdx}" rows="3" ${req ? "required" : ""} class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"></textarea>
                          </div>
                        `;
                      }
                      if (type === "file") {
                        return `
                          <div>
                            <label class="block text-xs font-bold text-slate-700 mb-1">${escapeHtml(label)} ${req ? '<span class="text-rose-500">*</span>' : ""}</label>
                            <input type="file" name="q_${qIdx}" accept="${FORM_FILE_ACCEPT}" ${req ? "required" : ""} class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white" />
                            <p class="text-[11px] text-slate-500 mt-1">Photos, videos, PDFs, documents, or spreadsheets. Maximum 25 MB.</p>
                          </div>
                        `;
                      }
                      return `
                        <div>
                          <label class="block text-xs font-bold text-slate-700 mb-1">${escapeHtml(label)} ${req ? '<span class="text-rose-500">*</span>' : ""}</label>
                          <input type="text" name="q_${qIdx}" ${req ? "required" : ""} class="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white" />
                        </div>
                      `;
                    }).join("")}
                    <button type="submit" class="px-5 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white font-bold text-xs transition">
                      Submit Response
                    </button>
                  </form>`
              }
            </div>
          `;
        }).join("");
      }

      void renderPublicTeamStats(team.id);
    }

    function loadMoreGalleryPhotos() {
      const team = state.teams.find(item => item.id === activeSportPageId);
      if (!team) return;
      galleryPhotoLimit += 12;
      renderSportPageContent(team);
    }

    function loadMoreGalleryVideos() {
      const team = state.teams.find(item => item.id === activeSportPageId);
      if (!team) return;
      galleryVideoLimit += 8;
      renderSportPageContent(team);
    }

    async function renderPublicTeamStats(teamId) {
      const button = document.getElementById("sport-subtab-stats");
      const panel = document.getElementById("sport-panel-stats");
      const content = document.getElementById("sport-stats-content");
      if (!button || !panel || !content || !supabaseClient) return;
      const { data, error } = await supabaseClient.rpc("get_public_team_stats", { p_team_id: teamId });
      const hashTeamId = decodeURIComponent(location.hash.replace(/^#team\//, "").split(/[/?]/)[0] || "");
      if (hashTeamId !== teamId) return;
      if (error || !data?.enabled) {
        button.classList.add("hidden");
        if (!panel.classList.contains("hidden")) switchSportSubTab("overview");
        return;
      }
      button.classList.remove("hidden");
      const players = Array.isArray(data.players) ? data.players : [];
      if (!players.length) {
        content.innerHTML = `<p class="text-xs text-slate-500">No public stats have been recorded yet.</p>`;
        return;
      }
      const labels = Array.isArray(data.labels) && data.labels.length
        ? data.labels
        : Object.keys(players[0]?.stats || {}).map(key => ({ key, label: key }));
      content.innerHTML = labels.map(label => {
        const key = typeof label === "string" ? label : label.key;
        const title = typeof label === "string" ? label : label.label;
        const leaders = players
          .map(player => ({ name: player.name || "Athlete", value: Number(player.stats?.[key] || 0) }))
          .sort((left, right) => right.value - left.value)
          .slice(0, 5);
        return `<div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">${escapeHtml(title)}</h3>
          <ol class="mt-2 space-y-1.5 text-xs">
            ${leaders.map((leader, index) => `<li class="flex items-center justify-between gap-2"><span class="font-semibold text-slate-700">${index + 1}. ${escapeHtml(leader.name)}</span><span class="font-bold text-christwood-blue">${escapeHtml(String(leader.value))}</span></li>`).join("")}
          </ol>
        </div>`;
      }).join("");
    }

    function isVideoMediaItem(item) {
      if (!item) return false;
      if (item.mediaType === "video") return true;
      const u = (item.url || item.storagePath || "").toLowerCase().split("?")[0];
      return /\.(mp4|webm|mov|m4v|ogg)$/.test(u);
    }

    function getPhotoSizeSpanClass(sizeKey) {
      switch (sizeKey) {
        case "compact": return "col-span-1 max-w-xs mx-auto w-full";
        case "large": return "col-span-1 sm:col-span-2";
        case "full": return "col-span-full";
        default: return "col-span-1";
      }
    }

    function switchGalleryMediaTab(tab) {
      const pBtn = document.getElementById("gallery-subtab-photos");
      const vBtn = document.getElementById("gallery-subtab-videos");
      const pPane = document.getElementById("gallery-pane-photos");
      const vPane = document.getElementById("gallery-pane-videos");
      if (!pBtn || !vBtn || !pPane || !vPane) return;
      if (tab === "videos") {
        vBtn.className = "px-4 py-1.5 rounded-lg text-xs font-bold bg-christwood-blue text-white shadow-sm transition";
        pBtn.className = "px-4 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-christwood-blue transition";
        vPane.classList.remove("hidden");
        pPane.classList.add("hidden");
      } else {
        pBtn.className = "px-4 py-1.5 rounded-lg text-xs font-bold bg-christwood-blue text-white shadow-sm transition";
        vBtn.className = "px-4 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-christwood-blue transition";
        pPane.classList.remove("hidden");
        vPane.classList.add("hidden");
      }
    }

    function openMediaLightbox(url, type, caption) {
      const safeUrl = safePublicMediaUrl(url);
      if (!safeUrl) {
        showToast("This file link is not trusted.", "error");
        return;
      }
      const modal = document.getElementById("media-lightbox-modal");
      const capEl = document.getElementById("media-lightbox-caption");
      const bodyEl = document.getElementById("media-lightbox-body");
      if (!modal || !bodyEl) return;
      if (capEl) capEl.textContent = caption || "Team Media";
      if (type === "video") {
        bodyEl.innerHTML = `<video src="${escapeHtml(safeUrl)}" controls autoplay playsinline class="max-h-[78vh] w-auto max-w-full rounded-lg"></video>`;
      } else {
        bodyEl.innerHTML = `<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(caption || "")}" class="max-h-[78vh] w-auto max-w-full object-contain rounded-lg" />`;
      }
      modal.classList.remove("hidden");
    }

    function updateTeamPhotoSize(photoId, newSize) {
      const item = (state.teamPhotos || []).find(p => p.id === photoId);
      if (!item) return;
      item.displaySize = newSize;
      persistState();
      if (activeSportPageId) {
        const team = state.teams.find(t => t.id === activeSportPageId);
        if (team) renderSportPageContent(team);
      }
      if (document.getElementById("admin-media-grid")) renderAdminMediaManager();
      showToast("Photo display size updated.", "success");
    }

    async function removeTeamPhotoObject(storagePath) {
      if (isCloudinaryMediaRef(storagePath)) return deleteCloudinaryMediaObject(storagePath);
      try {
        const { error } = await supabaseClient.storage.from("team-photos").remove([storagePath]);
        return error
          ? { ok: false, error: error.message }
          : { ok: true };
      } catch (error) {
        return { ok: false, error: error?.message || "Unexpected storage error." };
      }
    }

    async function removeChatMediaObject(storagePath) {
      try {
        const { error } = await supabaseClient.storage.from("chat-media").remove([storagePath]);
        return error
          ? { ok: false, error: error.message }
          : { ok: true };
      } catch (error) {
        return { ok: false, error: error?.message || "Unexpected storage error." };
      }
    }

    async function uploadChatMediaObject(storagePath, file) {
      const prepared = await prepareMediaUploadFile(file, storagePath);
      const uploadFile = prepared.file;
      const actualPath = prepared.storagePath || storagePath;
      const contentType = getUploadMediaType(uploadFile);
      if (!contentType) return { ok: false, error: "Choose a supported image or video file smaller than 50 MB." };
      let uploaded = false;
      try {
        const { error } = await supabaseClient.storage.from("chat-media").upload(actualPath, uploadFile, {
          upsert: false,
          contentType
        });
        if (error) return { ok: false, error: error.message };
        uploaded = true;
        return {
          ok: true,
          storagePath: actualPath,
          compressed: prepared.compressed,
          originalSize: prepared.originalSize,
          newSize: prepared.newSize
        };
      } catch (error) {
        let cleanupError = "";
        if (uploaded) {
          const cleanup = await removeChatMediaObject(actualPath);
          if (!cleanup.ok) cleanupError = cleanup.error;
        }
        return { ok: false, error: error?.message || "Unexpected storage error.", cleanupError };
      }
    }

    async function uploadTeamPhotoObject(storagePath, file) {
      const prepared = await prepareMediaUploadFile(file, storagePath);
      const uploadFile = prepared.file;
      const actualPath = prepared.storagePath || storagePath;
      const contentType = getUploadMediaType(uploadFile);
      if (!contentType) return { ok: false, error: "Choose a supported image or video file smaller than 50 MB." };

      if (isCloudinaryMediaEnabled()) {
        const cloudinaryUpload = await uploadCloudinaryMediaObject(uploadFile, actualPath);
        return cloudinaryUpload.ok
          ? {
              ...cloudinaryUpload,
              compressed: prepared.compressed,
              originalSize: prepared.originalSize,
              newSize: prepared.newSize
            }
          : cloudinaryUpload;
      }

      let uploaded = false;
      try {
        const { error } = await supabaseClient.storage.from("team-photos").upload(actualPath, uploadFile, {
          upsert: false,
          contentType
        });
        if (error) return { ok: false, error: error.message };
        uploaded = true;

        const { data } = supabaseClient.storage.from("team-photos").getPublicUrl(actualPath);
        if (!data?.publicUrl) throw new Error("The portal did not return a public file link.");
        return {
          ok: true,
          publicUrl: data.publicUrl,
          storagePath: actualPath,
          compressed: prepared.compressed,
          originalSize: prepared.originalSize,
          newSize: prepared.newSize
        };
      } catch (error) {
        let cleanupError = "";
        if (uploaded) {
          const cleanup = await removeTeamPhotoObject(actualPath);
          if (!cleanup.ok) cleanupError = cleanup.error;
        }
        return {
          ok: false,
          error: error?.message || "Unexpected storage error.",
          cleanupError
        };
      }
    }

    async function uploadTeamPhoto(e) {
      e.preventDefault();
      if (!activeSportPageId) return;
      const fileInput = document.getElementById("sport-photo-file");
      const caption = document.getElementById("sport-photo-caption").value.trim();
      const displaySize = document.getElementById("sport-photo-size")?.value || "standard";
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;

      const isVideo = (file.type || "").startsWith("video/");
      const path = `${activeSportPageId}/${crypto.randomUUID()}_${file.name.replace(/[^a-z0-9._-]/gi, "_")}`;
      showToast(isVideo ? "Preparing video. Compression can take as long as the clip..." : "Uploading photo...", "info");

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
        teamId: activeSportPageId,
        url: upload.publicUrl,
        storagePath: upload.storagePath || path,
        caption,
        mediaType: isVideo ? "video" : "image",
        displaySize,
        uploadedBy: currentSession.name
      });

      persistState();
      e.target.reset();
      const team = state.teams.find(t => t.id === activeSportPageId);
      if (team) renderSportPageContent(team);
      switchGalleryMediaTab(isVideo ? "videos" : "photos");
      showToast(isVideo ? "Video added to team gallery!" : "Photo added to team gallery!", "success");
    }

    async function deleteTeamPhoto(photoId, storagePath) {
      const photo = state.teamPhotos.find(item => item.id === photoId);
      if (!(await appConfirm({
        title: "Delete this team media?",
        message: `Delete this ${photo?.mediaType === "video" ? "video" : "photo"} from the team gallery?`,
        confirmLabel: "Delete Media"
      }))) return;
      const cloudinaryRef = getCloudinaryStorageRefFromUrl(photo?.url);
      const legacyPath = PortalTools.extractTeamPhotoPaths(photo)[0] || "";
      const mediaRef = storagePath || photo?.storagePath || cloudinaryRef || legacyPath;
      if (mediaRef) {
        const removal = await removeTeamPhotoObject(mediaRef);
        if (!removal.ok) {
          showToast("Could not remove media from storage: " + removal.error, "error");
          return;
        }
      }
      state.teamPhotos = state.teamPhotos.filter(p => p.id !== photoId);
      persistState();
      const team = state.teams.find(t => t.id === activeSportPageId);
      if (team) renderSportPageContent(team);
      if (document.getElementById("admin-media-grid")) renderAdminMediaManager();
      showToast("Media item removed.", "info");
    }

    let draftFormQuestions = [];

    function resetVisualFormBuilder() {
      draftFormQuestions = [
        { id: `q-${Date.now()}`, label: "", type: "short_text", options: ["Option 1", "Option 2"], required: true }
      ];
      renderVisualFormBuilder();
    }

    function addVisualFormQuestion() {
      draftFormQuestions.push({
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        label: "",
        type: "short_text",
        options: ["Option 1", "Option 2"],
        required: true
      });
      renderVisualFormBuilder();
    }

    function removeVisualFormQuestion(idx) {
      if (draftFormQuestions.length <= 1) {
        showToast("A form needs at least one question.", "info");
        return;
      }
      draftFormQuestions.splice(idx, 1);
      renderVisualFormBuilder();
    }

    function updateDraftQuestion(idx, field, value) {
      if (!draftFormQuestions[idx]) return;
      draftFormQuestions[idx][field] = value;
      if (field === "type") renderVisualFormBuilder();
    }

    function addDraftOption(qIdx) {
      const q = draftFormQuestions[qIdx];
      if (!q) return;
      q.options.push(`Option ${q.options.length + 1}`);
      renderVisualFormBuilder();
    }

    function updateDraftOption(qIdx, optIdx, val) {
      if (draftFormQuestions[qIdx]) draftFormQuestions[qIdx].options[optIdx] = val;
    }

    function removeDraftOption(qIdx, optIdx) {
      const q = draftFormQuestions[qIdx];
      if (!q || q.options.length <= 1) return;
      q.options.splice(optIdx, 1);
      renderVisualFormBuilder();
    }

    function renderVisualFormBuilder() {
      const wrap = document.getElementById("visual-form-questions-builder");
      if (!wrap) return;
      if (draftFormQuestions.length === 0) {
        resetVisualFormBuilder();
        return;
      }

      wrap.innerHTML = draftFormQuestions.map((q, idx) => {
        const hasChoices = ["dropdown", "multiple_choice", "checkboxes"].includes(q.type);
        return `
          <div class="p-4 rounded-xl bg-white border-l-4 border-l-christwood-royal border border-slate-200 shadow-sm space-y-3">
            <div class="grid sm:grid-cols-12 gap-3 items-center">
              <div class="sm:col-span-7">
                <input type="text" value="${escapeHtml(q.label)}" data-ui-event="input" data-ui-action="updateDraftQuestion" data-question-index="${idx}" data-question-field="label" placeholder="Question ${idx + 1} (e.g., T-Shirt Size or Parent Phone)" class="w-full px-3 py-2 rounded-lg border-b-2 border-slate-200 focus:border-christwood-royal bg-slate-50 text-sm font-semibold focus:outline-none" />
              </div>
              <div class="sm:col-span-5">
                <select data-ui-event="change" data-ui-action="updateDraftQuestion" data-question-index="${idx}" data-question-field="type" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 bg-white">
                  <option value="short_text" ${q.type === "short_text" ? "selected" : ""}>Short Answer</option>
                  <option value="paragraph" ${q.type === "paragraph" ? "selected" : ""}>Paragraph</option>
                  <option value="dropdown" ${q.type === "dropdown" ? "selected" : ""}>Dropdown Menu</option>
                  <option value="multiple_choice" ${q.type === "multiple_choice" ? "selected" : ""}>Multiple Choice (Single)</option>
                  <option value="checkboxes" ${q.type === "checkboxes" ? "selected" : ""}>Checkboxes (Multi-Select)</option>
                  <option value="file" ${q.type === "file" ? "selected" : ""}>File / Media Upload</option>
                </select>
              </div>
            </div>

            ${hasChoices ? `
              <div class="pl-3 border-l-2 border-slate-200 space-y-2">
                ${q.options.map((opt, oIdx) => `
                  <div class="flex items-center gap-2">
                    <span class="text-xs text-slate-400 font-mono">${q.type === "checkboxes" ? "☑" : q.type === "multiple_choice" ? "◉" : `${oIdx + 1}.`}</span>
                    <input type="text" value="${escapeHtml(opt)}" data-ui-event="input" data-ui-action="updateDraftOption" data-question-index="${idx}" data-option-index="${oIdx}" class="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs" />
                    <button type="button" data-ui-action="removeDraftOption" data-question-index="${idx}" data-option-index="${oIdx}" class="text-xs text-slate-400 hover:text-rose-600 px-1">✕</button>
                  </div>
                `).join("")}
                <button type="button" data-ui-action="addDraftOption" data-question-index="${idx}" class="text-xs font-bold text-christwood-royal hover:underline">+ Add Option</button>
              </div>
            ` : `<div class="text-xs text-slate-400 italic">${q.type === "paragraph" ? "Long text answer box" : q.type === "file" ? "File / photo / video upload (25 MB max)" : "Short text answer box"}</div>`}

            <div class="pt-2 border-t border-slate-100 flex items-center justify-end gap-4 text-xs">
              <label class="flex items-center gap-1.5 font-semibold text-slate-600 cursor-pointer">
                <input type="checkbox" ${q.required ? "checked" : ""} data-ui-event="change" data-ui-action="updateDraftQuestion" data-question-index="${idx}" data-question-field="required" class="rounded text-christwood-blue" />
                Required
              </label>
              <button type="button" data-ui-action="removeVisualFormQuestion" data-question-index="${idx}" class="font-bold text-rose-600 hover:underline">Delete</button>
            </div>
          </div>
        `;
      }).join("");
    }

    function startEditTeamForm(formId) {
      const form = (state.teamForms || []).find(f => f.id === formId);
      if (!form) return;
      document.getElementById("edit-form-id").value = form.id;
      document.getElementById("new-form-title").value = form.title || "";
      document.getElementById("new-form-audience").value = form.audience || "PUBLIC";
      document.getElementById("new-form-desc").value = form.description || "";
      document.getElementById("new-form-limit").value = String(formSubmissionLimit(form));
      document.getElementById("new-form-total-limit").value = String(Number(form.totalLimit) || 0);
      document.getElementById("new-form-opens-at").value = form.opensAt ? String(form.opensAt).slice(0, 16) : "";
      document.getElementById("new-form-closes-at").value = form.closesAt ? String(form.closesAt).slice(0, 16) : "";
      document.getElementById("new-form-expires-at").value = form.expiresAt ? String(form.expiresAt).slice(0, 10) : "";
      document.getElementById("new-form-required-compliance").checked = form.requiredForCompliance !== false;
      document.getElementById("new-form-private-uploads").checked = !!form.privateUploads;
      const signatureToggle = document.getElementById("new-form-requires-signature");
      if (signatureToggle) signatureToggle.checked = !!form.requiresSignature;
      document.getElementById("form-builder-heading").textContent = `Editing Form: ${form.title}`;
      document.getElementById("btn-publish-team-form").textContent = "Save Form Changes";
      document.getElementById("btn-cancel-edit-form").classList.remove("hidden");

      draftFormQuestions = (form.questions || []).map((q, idx) => ({
        id: `q-edit-${idx}-${Date.now()}`,
        label: typeof q === "string" ? q : q.label,
        type: typeof q === "string" ? "short_text" : (q.type || "short_text"),
        options: Array.isArray(q.options) && q.options.length ? [...q.options] : ["Option 1", "Option 2"],
        required: typeof q === "string" ? true : !!q.required
      }));
      renderVisualFormBuilder();
      document.getElementById("visual-form-questions-builder").scrollIntoView({ behavior: "smooth" });
    }

    function cancelEditTeamForm() {
      document.getElementById("edit-form-id").value = "";
      document.getElementById("new-form-title").value = "";
      document.getElementById("new-form-desc").value = "";
      document.getElementById("new-form-audience").value = "PUBLIC";
      document.getElementById("new-form-limit").value = "0";
      document.getElementById("new-form-total-limit").value = "0";
      document.getElementById("new-form-opens-at").value = "";
      document.getElementById("new-form-closes-at").value = "";
      document.getElementById("new-form-expires-at").value = "";
      document.getElementById("new-form-required-compliance").checked = true;
      document.getElementById("new-form-private-uploads").checked = false;
      const signatureToggle = document.getElementById("new-form-requires-signature");
      if (signatureToggle) signatureToggle.checked = false;
      document.getElementById("form-builder-heading").textContent = "Create New Team Form";
      document.getElementById("btn-publish-team-form").textContent = "Publish Form to Sport Page";
      document.getElementById("btn-cancel-edit-form").classList.add("hidden");
      resetVisualFormBuilder();
    }

    async function publishVisualTeamForm() {
      const teamId = document.getElementById("admin-team-selector").value;
      const editFormId = document.getElementById("edit-form-id")?.value || "";
      const title = document.getElementById("new-form-title").value.trim();
      const audience = document.getElementById("new-form-audience").value;
      const description = document.getElementById("new-form-desc").value.trim();
      const rawLimit = Number(document.getElementById("new-form-limit")?.value || 0);
      const submissionLimit = Number.isFinite(rawLimit) ? Math.max(0, Math.min(100, Math.floor(rawLimit))) : 0;
      const rawTotalLimit = Number(document.getElementById("new-form-total-limit")?.value || 0);
      const totalLimit = Number.isFinite(rawTotalLimit) ? Math.max(0, Math.min(5000, Math.floor(rawTotalLimit))) : 0;
      const opensAtValue = document.getElementById("new-form-opens-at")?.value || "";
      const closesAtValue = document.getElementById("new-form-closes-at")?.value || "";
      const expiresAtValue = document.getElementById("new-form-expires-at")?.value || "";
      const requiredForCompliance = document.getElementById("new-form-required-compliance")?.checked !== false;
      const privateUploads = document.getElementById("new-form-private-uploads")?.checked === true;
      const requiresSignature = document.getElementById("new-form-requires-signature")?.checked === true;

      if (!currentSession || !(currentSession.role === "AD" || canStaffManageTeam(currentSession, teamId))) {
        showToast("You are not authorized to publish forms for this program.", "error");
        return;
      }
      if (!title) {
        showToast("Please enter a Form Title.", "error");
        return;
      }

      const validQuestions = draftFormQuestions
        .filter(q => q.label.trim().length > 0)
        .map(q => ({
          label: q.label.trim(),
          type: q.type,
          options: (q.options || []).map(o => o.trim()).filter(Boolean),
          required: !!q.required
        }));

      if (validQuestions.length === 0) {
        showToast("Please add at least one question with text.", "error");
        return;
      }

      const existing = editFormId ? (state.teamForms || []).find(f => f.id === editFormId) : null;
      let savedForm = existing;
      if (existing) {
        existing.title = title;
        existing.audience = audience;
        existing.description = description;
        existing.submissionLimit = submissionLimit;
        existing.totalLimit = totalLimit;
        existing.opensAt = opensAtValue ? new Date(opensAtValue).toISOString() : "";
        existing.closesAt = closesAtValue ? new Date(closesAtValue).toISOString() : "";
        existing.expiresAt = expiresAtValue || "";
        existing.requiredForCompliance = requiredForCompliance;
        existing.privateUploads = privateUploads;
        existing.requiresSignature = requiresSignature;
        existing.questions = validQuestions;
      } else {
        savedForm = {
          id: `form-${Date.now()}`,
          teamId,
          title,
          audience,
          description,
          submissionLimit,
          totalLimit,
          opensAt: opensAtValue ? new Date(opensAtValue).toISOString() : "",
          closesAt: closesAtValue ? new Date(closesAtValue).toISOString() : "",
          expiresAt: expiresAtValue,
          requiredForCompliance,
          privateUploads,
          requiresSignature,
          questions: validQuestions,
          responses: [],
          createdAt: new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
        };
        state.teamForms.unshift(savedForm);
      }

      const cloud = await saveTeamFormToCloud(savedForm);
      if (cloud.ok) {
        if (cloud.form && typeof cloud.form === "object") Object.assign(savedForm, cloud.form);
        if (typeof saveLocalCache === "function") saveLocalCache();
      } else if (cloud.missing && currentSession.role === "AD") {
        persistState();
      } else {
        if (!existing) state.teamForms = state.teamForms.filter(form => form !== savedForm);
        showToast("Could not save the form: " + (cloud.error?.message || "the cloud connection is unavailable."), "error");
        return;
      }

      cancelEditTeamForm();
      renderAdminTeamForms();
      if (activeSportPageId === teamId) {
        const team = state.teams.find(t => t.id === teamId);
        if (team) renderSportPageContent(team);
      }
      showToast(existing ? "Form updated!" : "Form published to sport page!", "success");
    }

    function openFormResultsModal(formId) {
      const form = (state.teamForms || []).find(f => f.id === formId);
      if (!form) return;
      const responses = form.responses || [];
      const qHeaders = (form.questions || []).map(q => typeof q === "string" ? q : q.label);

      document.getElementById("form-results-modal-title").textContent = `${form.title} (${responses.length} Response${responses.length === 1 ? "" : "s"})`;
      document.getElementById("form-results-export-btn").onclick = () => exportFormResponsesCsv(form.id);
      const printButton = document.getElementById("form-results-print-btn");
      if (printButton) printButton.onclick = () => printFormResponses(form.id);

      const body = document.getElementById("form-results-modal-body");
      if (responses.length === 0) {
        body.innerHTML = `<p class="text-sm text-slate-500 py-8 text-center">No submissions have been received for this form yet.</p>`;
      } else {
        body.innerHTML = `
          <div class="overflow-x-auto border border-slate-200 rounded-xl">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="bg-slate-100 border-b border-slate-200 font-bold uppercase text-slate-600">
                  <th class="py-2.5 px-3">Submitted By</th>
                  <th class="py-2.5 px-3">Date / Time</th>
                  ${qHeaders.map(h => `<th class="py-2.5 px-3">${escapeHtml(h)}</th>`).join("")}
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200">
                ${responses.map(r => `
                  <tr class="hover:bg-slate-50">
                    <td class="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(r.submittedBy || "Visitor")}</td>
                    <td class="py-2.5 px-3 text-slate-500 whitespace-nowrap">${escapeHtml(r.submittedAt || "")}</td>
                    ${qHeaders.map(h => `<td class="py-2.5 px-3 text-slate-700">${renderFormAnswerHtml(r.answers?.[h])}</td>`).join("")}
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        `;
      }
      document.getElementById("form-results-modal").classList.remove("hidden");
    }

    function printFormResponses(formId) {
      const form = (state.teamForms || []).find(f => f.id === formId);
      if (!form) return;
      if (!window.OperationsTools?.printDocument) {
        showToast("Printing is not available in this browser.", "error");
        return;
      }
      const responses = form.responses || [];
      if (!responses.length) {
        showToast("There are no submissions to print yet.", "info");
        return;
      }
      const questionLabels = (form.questions || []).map(q => typeof q === "string" ? q : q.label);
      const body = `<h1>${escapeHtml(form.title)}</h1>
        <div class="muted">Signed response audit trail · ${responses.length} submission${responses.length === 1 ? "" : "s"} · printed ${escapeHtml(new Date().toLocaleString())}</div>
        ${responses.map((response, index) => {
          const answers = response.answers || {};
          const signature = answers["Electronic signature"] || "";
          const signedAt = answers["Signed at"] || response.submittedAt || "";
          return `<h2>Submission ${index + 1}</h2>
            <table>
              <tr><th>Submitted by</th><td>${escapeHtml(response.submittedBy || "Visitor")}</td><th>Submitted at</th><td>${escapeHtml(response.submittedAt || "")}</td></tr>
              ${questionLabels.map(label => `<tr><th>${escapeHtml(label)}</th><td colspan="3">${escapeHtml(formatFormAnswerText(answers[label]))}</td></tr>`).join("")}
              ${signature ? `<tr><th>Electronic signature</th><td colspan="3">${escapeHtml(signature)}</td></tr><tr><th>Signed at</th><td colspan="3">${escapeHtml(signedAt)}</td></tr>` : ""}
            </table>
            <div class="signature">${escapeHtml(signature || "No electronic signature recorded")}</div>`;
        }).join("")}`;
      window.OperationsTools.printDocument(`${form.title} - Signed Responses`, body);
    }

    function renderAdminTeamForms() {
      const teamId = document.getElementById("admin-team-selector")?.value;
      const container = document.getElementById("admin-team-forms-list");
      if (!container) return;

      const forms = getCurrentSeasonData().teamForms.filter(f => f.teamId === teamId);
      if (typeof renderAdminPayments === "function") void renderAdminPayments();
      if (forms.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-500">No forms created for this program yet.</p>`;
        return;
      }

      container.innerHTML = forms.map(f => `
        <div class="p-4 rounded-xl bg-white border border-slate-200 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span class="font-bold text-sm text-christwood-blue">${escapeHtml(f.title)}</span>
              <span class="ml-2 px-2 py-0.5 rounded-full bg-sky-100 text-christwood-blue text-[10px] font-bold uppercase">${f.audience === "SIGNED_IN" ? "Christwood Login Only" : "Public"}</span>
              <span class="ml-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">${(f.responses || []).length} Response(s)</span>
              <span class="ml-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">${formSubmissionLimit(f) ? `Limit: ${formSubmissionLimit(f)}` : "Unlimited"}</span>
              ${f.expiresAt ? `<span class="ml-1 px-2 py-0.5 rounded-full ${new Date(`${f.expiresAt}T23:59:59`) < new Date() ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"} text-[10px] font-bold">Expires ${escapeHtml(f.expiresAt)}</span>` : ""}
              ${f.requiredForCompliance === false ? `<span class="ml-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">Optional</span>` : `<span class="ml-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">Required</span>`}
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" data-ui-action="openFormResultsModal" data-form-id="${escapeHtml(f.id)}" class="px-3 py-1 rounded-lg bg-christwood-blue text-white text-xs font-bold hover:bg-christwood-royal">View Results</button>
              <button type="button" onclick="AdvancedFeatures.duplicateTeamForm('${escapeHtml(f.id)}')" class="px-3 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200">Duplicate</button>
              <button type="button" data-ui-action="startEditTeamForm" data-form-id="${escapeHtml(f.id)}" class="px-3 py-1 rounded-lg bg-sky-100 text-christwood-blue text-xs font-bold hover:bg-sky-200">Edit Form</button>
              <button type="button" data-ui-action="exportFormResponsesCsv" data-form-id="${escapeHtml(f.id)}" class="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700">Download Spreadsheet</button>
              <button type="button" data-ui-action="deleteTeamForm" data-form-id="${escapeHtml(f.id)}" class="text-xs font-bold text-rose-600 hover:underline">Delete</button>
            </div>
          </div>
        </div>
      `).join("");
    }

    async function submitTeamFormResponse(e, formId) {
      e.preventDefault();
      const form = state.teamForms.find(f => f.id === formId);
      if (!form) return;
      if (!supabaseClient) {
        showToast("The form could not be submitted because the cloud connection is unavailable.", "error");
        return;
      }
      if (formSubmissionLimitReached(form)) {
        showToast("You have reached the submission limit for this form.", "info");
        return;
      }
      if (Number(form.totalLimit) > 0 && (form.responses || []).length >= Number(form.totalLimit)) {
        showToast("This form has reached its total submission limit.", "info");
        return;
      }
      if (form.opensAt && new Date(form.opensAt) > new Date()) {
        showToast("This form is not open yet.", "info");
        return;
      }
      if (form.closesAt && new Date(form.closesAt) < new Date()) {
        showToast("This form is closed.", "info");
        return;
      }
      if (form.expiresAt && new Date(`${form.expiresAt}T23:59:59`) < new Date()) {
        showToast("This form has expired.", "info");
        return;
      }

      const answers = {};
      if (form.requiresSignature) {
        const signatureName = String(e.target.elements.signatureName?.value || "").trim();
        if (!signatureName) {
          showToast("Type your full name to sign this form.", "error");
          return;
        }
        answers["Electronic signature"] = signatureName;
        answers["Signed at"] = new Date().toISOString();
      }
      try {
        for (const [idx, q] of (form.questions || []).entries()) {
          const label = typeof q === "string" ? q : q.label;
          const type = typeof q === "string" ? "short_text" : q.type;
          const required = typeof q === "string" ? true : q.required;
          if (type === "checkboxes") {
            const checked = [...e.target.querySelectorAll(`input[name="q_${idx}"]:checked`)].map(el => el.value);
            if (required && checked.length === 0) {
              showToast(`Please select at least one option for "${label}".`, "error");
              return;
            }
            answers[label] = checked.join(", ");
          } else if (type === "file") {
            const file = e.target.elements[`q_${idx}`]?.files?.[0];
            if (file) {
              answers[label] = await uploadPublicFormFile(file, `team-forms/${form.teamId}/${form.id}`, !!form.privateUploads);
            } else {
              answers[label] = "";
            }
          } else {
            answers[label] = e.target.elements[`q_${idx}`]?.value || "";
          }
        }
      } catch (error) {
        showToast(error?.message || "The file could not be uploaded.", "error");
        return;
      }

      const submittedBy = currentSession
        ? `${currentSession.name || "Christwood User"} (${currentSession.email || currentSession.id || "signed in"})`
        : "Public Visitor";
      const { data, error } = await supabaseClient.rpc("submit_team_form_response", {
        p_form_id: form.id,
        p_team_id: form.teamId,
        p_submitter_key: getFormSubmitterKey(),
        p_submitted_by: submittedBy,
        p_answers: answers
      });
      if (error) {
        const message = error.message || "The form could not be submitted.";
        if (/submission limit for you/i.test(message)) {
          setLocalFormSubmissionCount(form.id, formSubmissionLimit(form) || 1, formSubmissionLimit(form));
        }
        showToast(message, "error");
        return;
      }

      incrementLocalFormSubmissionCount(form.id, formSubmissionLimit(form));
      if (data && data.remaining === 0) setLocalFormSubmissionCount(form.id, formSubmissionLimit(form), formSubmissionLimit(form));
      if (data?.id && typeof sendSubmissionPush === "function") {
        void sendSubmissionPush("form", data.id);
      }
      if (currentSession && (currentSession.role === "AD" || canStaffManageTeam(currentSession, form.teamId))) {
        form.responses = form.responses || [];
        form.responses.push({ submittedAt: new Date().toLocaleString(), submittedBy, answers });
        renderAdminTeamForms();
      }
      e.target.reset();
      if (activeSportPageId === form.teamId) {
        const team = state.teams.find(t => t.id === form.teamId);
        if (team) renderSportPageContent(team);
      }
      showToast("Form submitted! Thank you.", "success");
    }

    async function loadTeamFormSubmissions() {
      const supervisorForms = (currentSession?.role === "SUPERVISOR" || currentSession?.supervisorActive)
        && currentSession?.supervisorFeatures?.includes("forms_review");
      if (!supabaseClient || !currentSession || (!["AD", "COACH"].includes(currentSession.role) && !supervisorForms)) return false;
      const { data, error } = await supabaseClient
        .from("csw_team_form_submissions")
        .select("id, form_id, team_id, submitted_by, answers, created_at, status, review_notes, follow_up_at, reviewer_id")
        .order("created_at", { ascending: false })
        .limit(5000);
      if (error) {
        console.warn("Could not load team form submissions:", error.message);
        return false;
      }
      const byForm = new Map();
      (data || []).forEach(row => {
        if (!byForm.has(row.form_id)) byForm.set(row.form_id, []);
        byForm.get(row.form_id).push({
          id: row.id,
          submittedAt: new Date(row.created_at).toLocaleString(),
          submittedBy: row.submitted_by || "Public Visitor",
          answers: row.answers || {},
          status: row.status || "new",
          reviewNotes: row.review_notes || "",
          followUpAt: row.follow_up_at || ""
        });
      });
      (state.teamForms || []).forEach(form => {
        form.responses = byForm.get(form.id) || [];
      });
      (state.archivedSports || []).forEach(archive => {
        (archive.teamForms || []).forEach(form => {
          form.responses = byForm.get(form.id) || [];
        });
      });
      return true;
    }

    function exportFormResponsesCsv(formId) {
      const form = state.teamForms.find(f => f.id === formId);
      if (!form || !(form.responses || []).length) {
        showToast("No responses to export yet.", "info");
        return;
      }
      const qHeaders = (form.questions || []).map(q => typeof q === "string" ? q : q.label);
      const rows = [["Submitted At", "Submitted By", ...qHeaders]];
      form.responses.forEach(r => {
        rows.push([r.submittedAt, r.submittedBy, ...qHeaders.map(h => formatFormAnswerText(r.answers?.[h]))]);
      });
      const csv = rows.map(r => r.map(TeamOperationsTools.formatCsvCell).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${form.title.replace(/\s+/g, "_")}_Responses.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }

    async function deleteTeamForm(formId) {
      const form = state.teamForms.find(item => item.id === formId);
      const selectedTeamId = document.getElementById("admin-team-selector")?.value || form?.teamId || "";
      if (!(await appConfirm({
        title: "Delete this form?",
        message: `Delete the form "${form?.title || "this form"}" and its responses?`,
        confirmLabel: "Delete Form"
      }))) return;

      const cloud = await deleteTeamFormFromCloud(formId);
      let needsFullStateSave = false;
      if (!cloud.ok) {
        if (cloud.missing && currentSession?.role === "AD") {
          needsFullStateSave = true;
          if (supabaseClient) {
            const { error } = await supabaseClient
              .from("csw_team_form_submissions")
              .delete()
              .eq("form_id", formId);
            if (error) console.warn("Could not delete form responses:", error.message);
          }
        } else {
          showToast("Could not delete the form: " + (cloud.error?.message || "the cloud connection is unavailable."), "error");
          return;
        }
      }

      state.teamForms = state.teamForms.filter(f => f.id !== formId);
      try {
        Object.keys(localStorage)
          .filter(key => key.startsWith(`christwood-form-count:${formId}:`))
          .forEach(key => localStorage.removeItem(key));
      } catch {}
      const selector = document.getElementById("admin-team-selector");
      if (selector && selectedTeamId && [...selector.options].some(option => option.value === selectedTeamId)) {
        selector.value = selectedTeamId;
      }
      if (needsFullStateSave) persistState();
      else if (cloud.ok && typeof saveLocalCache === "function") saveLocalCache();
      renderAdminTeamForms();
      showToast("Form deleted.", "info");
    }

    function renderAnnouncementMediaHtml(a) {
      if (!a || !a.mediaUrl) return "";
      const mediaUrl = safePublicMediaUrl(a.mediaUrl);
      if (!mediaUrl) return "";
      const isVid = a.mediaType === "video" || /\.(mp4|webm|mov|m4v|ogg)(\?|$)/i.test(a.mediaUrl);
      if (isVid) {
        return `<div class="mt-3 rounded-xl overflow-hidden bg-slate-900 border border-slate-200"><video src="${escapeHtml(mediaUrl)}" controls playsinline preload="metadata" class="w-full max-h-64 object-contain"></video></div>`;
      }
      return `<div data-ui-action="openMediaLightbox" data-media-url="${escapeHtml(mediaUrl)}" data-media-type="image" data-media-caption="${escapeHtml(a.title || "")}" role="button" tabindex="0" class="mt-3 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 p-1 cursor-zoom-in"><img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(a.title || "")}" class="w-full h-auto max-h-64 object-contain mx-auto rounded-lg" /></div>`;
    }

    function getAnnouncementSpanClass(size) {
      if (size === "full") return "md:col-span-3";
      if (size === "wide") return "md:col-span-2";
      return "md:col-span-1";
    }

    const acknowledgedAnnouncementIds = new Set();
    let announcementAcksLoadedFor = "";
    let announcementAcksUser = "";

    function loadAnnouncementAcks() {
      const userId = currentSession?.id || "";
      if (announcementAcksUser !== userId) {
        acknowledgedAnnouncementIds.clear();
        announcementAcksLoadedFor = "";
        announcementAcksUser = userId;
      }
      if (!currentSession || !supabaseClient || announcementAcksLoadedFor === currentSession.id) return;
      announcementAcksLoadedFor = currentSession.id;
      supabaseClient.from("csw_announcement_acknowledgements")
        .select("announcement_id")
        .eq("user_id", currentSession.id)
        .then(({ data }) => {
          let changed = false;
          (data || []).forEach(row => {
            if (row.announcement_id && !acknowledgedAnnouncementIds.has(row.announcement_id)) {
              acknowledgedAnnouncementIds.add(row.announcement_id);
              changed = true;
            }
          });
          if (changed) renderAnnouncementsGrid();
        }, () => {});
    }

    async function acknowledgeAnnouncement(id) {
      if (!currentSession) {
        showToast("Sign in to acknowledge announcements.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Connect to the cloud to acknowledge this announcement.", "error");
        return;
      }
      const { error } = await supabaseClient.rpc("acknowledge_csw_announcement", { p_announcement_id: id });
      if (error) {
        showToast("Could not save your acknowledgement: " + error.message, "error");
        return;
      }
      acknowledgedAnnouncementIds.add(id);
      showToast("Announcement acknowledged.", "success");
      renderAnnouncementsGrid();
    }

    async function resendAnnouncementToUnacknowledged(id) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can resend announcement reminders.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Connect to the cloud before sending reminders.", "error");
        return;
      }
      const announcement = state.announcements.find(item => String(item.id) === String(id));
      if (!announcement) {
        showToast("Announcement not found.", "error");
        return;
      }
      const { data, error } = await supabaseClient.rpc("resend_csw_announcement_to_unacknowledged", {
        p_announcement_id: announcement.id,
        p_title: announcement.title || "Athletics announcement",
        p_body: announcement.body || "",
        p_link: announcement.linkUrl || "#announcements-section",
        p_roles: Array.isArray(announcement.audienceRoles) ? announcement.audienceRoles : [],
        p_grades: Array.isArray(announcement.audienceGrades) ? announcement.audienceGrades : []
      });
      if (error) {
        showToast("Could not resend the reminder: " + error.message, "error");
        return;
      }
      const recipients = Number(data?.recipients) || 0;
      if (recipients && typeof sendPushNotification === "function") {
        void sendPushNotification({
          type: "announcement",
          title: announcement.title || "Athletics announcement",
          body: announcement.body || "",
          audienceRoles: Array.isArray(announcement.audienceRoles) ? announcement.audienceRoles : [],
          audienceGrades: Array.isArray(announcement.audienceGrades) ? announcement.audienceGrades : [],
          urgent: announcement.urgent === true,
          announcementId: announcement.id,
          reminder: true
        });
      }
      showToast(recipients
        ? `Reminder queued for ${recipients} audience member${recipients === 1 ? "" : "s"} who have not acknowledged.`
        : "Everyone in this audience has already acknowledged.", recipients ? "success" : "info");
    }

    function renderAnnouncementsGrid() {
      loadAnnouncementAcks();
      const announcements = getPublicSeasonData().announcements.filter(announcement =>
        selectedAcademicYear !== "CURRENT" || isAnnouncementVisibleToSession(announcement)
      );
      if (announcements.length === 0) {
        document.getElementById("announcements-grid").innerHTML =
          `<p class="md:col-span-3 text-sm text-slate-500">No current announcements. Check back for the latest Athletics updates.</p>`;
        checkUrgentAnnouncementPopup();
        return;
      }
      document.getElementById("announcements-grid").innerHTML = announcements.map(a => {
        const isHiring = (a.tag || "").includes("Hiring");
        const isUrgent = a.urgent === true;
        const spanClass = getAnnouncementSpanClass(a.cardSize || "standard");
        const linkUrl = safeExternalUrl(a.linkUrl);
        const badgeColors = isUrgent
          ? "bg-red-100 text-red-800 border-red-200"
          : isHiring
            ? "bg-amber-100 text-amber-900 border-amber-200"
            : "bg-sky-50 text-christwood-royal border-sky-100";
        const cardColors = isUrgent
          ? "bg-red-50/30 border-red-300 shadow-md"
          : isHiring
            ? "bg-amber-50/30 border-amber-200 shadow-md"
            : "bg-white border-slate-200 shadow-sm";

        return `
        <article class="${spanClass} ${cardColors} rounded-2xl border p-6 flex flex-col justify-between transition hover:shadow-md min-w-0">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div class="flex items-center gap-1.5">
                ${isUrgent ? `<span class="px-2 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-extrabold uppercase">Urgent</span>` : ""}
                ${a.pinned ? `<span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold uppercase">Pinned</span>` : ""}
                <span class="px-2.5 py-0.5 rounded-md border ${badgeColors} text-xs font-bold uppercase">${escapeHtml(a.tag)}</span>
              </div>
              <span class="text-xs font-semibold text-slate-500">${escapeHtml(a.date)}</span>
            </div>
            <h3 class="font-display text-xl font-bold text-christwood-blue uppercase leading-snug break-words">${escapeHtml(a.title)}</h3>
            <p class="text-sm text-slate-700 mt-2 leading-relaxed whitespace-pre-line break-words">${escapeHtml(a.body)}</p>
            ${renderAnnouncementMediaHtml(a)}
            <div class="mt-4 flex flex-wrap items-center gap-2">
              ${linkUrl ? `<a href="${escapeHtml(linkUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex px-4 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold transition">${escapeHtml(a.linkText || "Learn more")} <span aria-hidden="true" class="ml-1">↗</span></a>` : ""}
              ${currentSession ? `<button type="button" onclick="acknowledgeAnnouncement('${escapeHtml(a.id)}')" class="inline-flex px-3 py-2 rounded-xl border ${acknowledgedAnnouncementIds.has(a.id) ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"} text-xs font-bold transition">${acknowledgedAnnouncementIds.has(a.id) ? "Acknowledged ✓" : "Acknowledge"}</button>` : ""}
            </div>
          </div>
        </article>
      `;
      }).join("");
      checkUrgentAnnouncementPopup();
    }

    function formatPublicEventDate(value) {
      const date = new Date(`${value}T00:00:00`);
      if (!value || Number.isNaN(date.getTime())) return value || "Date TBD";
      return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    }

    function renderPublicBigEventsSection() {
      const section = document.getElementById("public-big-events-section");
      const grid = document.getElementById("public-big-events-grid");
      if (!section || !grid) return;
      const events = (window.EventPlanner?.getPublicBigEvents?.() || [])
        .filter(event => event?.slug && event?.title)
        .slice()
        .sort((left, right) => String(left.eventDate || "").localeCompare(String(right.eventDate || "")) || String(left.startTime || "").localeCompare(String(right.startTime || "")))
        .slice(0, 6);
      section.classList.toggle("hidden", events.length === 0);
      if (!events.length) {
        grid.innerHTML = "";
        return;
      }
      grid.innerHTML = events.map(event => {
        const timeLabel = event.startTime
          ? `${event.startTime}${event.endTime ? ` – ${event.endTime}` : ""}`
          : "";
        const statusLabel = event.status && !/^draft$/i.test(event.status) ? event.status : "Public event";
        return `<article class="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-christwood-blue hover:shadow-md">
          <div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-christwood-blue">${escapeHtml(statusLabel)}</span>
              <span class="text-xs font-semibold text-slate-500">${escapeHtml(formatPublicEventDate(event.eventDate))}</span>
            </div>
            <h3 class="mt-3 font-display text-xl font-bold uppercase leading-snug text-christwood-blue">${escapeHtml(event.title)}</h3>
            <p class="mt-2 text-sm text-slate-600">${escapeHtml(event.summary || "Open the event page for the full schedule and details.")}</p>
            ${timeLabel || event.location ? `<div class="mt-3 space-y-1 text-xs text-slate-500">
              ${timeLabel ? `<div>${escapeHtml(timeLabel)}</div>` : ""}
              ${event.location ? `<div>${escapeHtml(event.location)}</div>` : ""}
            </div>` : ""}
          </div>
          <div class="mt-4 flex gap-2 border-t border-slate-100 pt-4">
            <button type="button" onclick="EventPlanner.openPublicEvent('${escapeHtml(event.slug)}')" class="min-w-0 flex-1 rounded-xl bg-christwood-blue px-3.5 py-2 text-xs font-bold text-white transition hover:bg-christwood-royal">View event page →</button>
            <button type="button" onclick="EventPlanner.downloadPublicIcsFor('${escapeHtml(event.slug)}')" class="shrink-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50" title="Download a calendar file">Add to calendar</button>
          </div>
        </article>`;
      }).join("");
    }

    let publicBigEventsSectionAttempted = false;

    function loadPublicBigEventsForSection() {
      if (publicBigEventsSectionAttempted || !supabaseClient || typeof window.EventPlanner?.loadPublicBigEvents !== "function") return;
      publicBigEventsSectionAttempted = true;
      window.EventPlanner.loadPublicBigEvents()
        .then(() => { renderPublicBigEventsSection(); renderTodayDashboard(); })
        .catch(() => {});
    }

    function renderFamilyResources() {
      const resources = state.familyResources || {};
      const registrationUrl = safeExternalUrl(resources.registrationUrl);
      const defaultQuickLinks = [
        { label: "Christwood School Website", url: "https://christwood.edu.in/" },
        { label: "Admissions", url: "https://christwood.edu.in/admissions/" },
        { label: "Activities & Sports", url: "https://christwood.edu.in/activities/" },
        { label: "Transport", url: "https://christwood.edu.in/transport/" },
        { label: "Contact the School", url: "https://christwood.edu.in/contact/" }
      ];
      const quickLinks = (Array.isArray(resources.officialLinks) ? resources.officialLinks : defaultQuickLinks)
        .map(link => ({ ...link, url: safeExternalUrl(link.url) }))
        .filter(link => link.url);

      document.getElementById("family-resources-grid").innerHTML = `
        <article class="rounded-2xl bg-white border border-slate-200 p-6 shadow-sm flex flex-col">
          <span class="text-xs font-bold uppercase tracking-widest text-christwood-royal">For student-athletes &amp; families</span>
          <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mt-2">Admissions &amp; Athletics</h3>
          <p class="text-sm text-slate-600 mt-2 leading-relaxed">${escapeHtml(resources.registrationDescription || "Start or manage admissions and athletics enquiries with Christwood School.")}</p>
          ${registrationUrl
            ? `<a href="${escapeHtml(registrationUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex self-start mt-5 px-4 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-sm font-bold transition">Start an Admissions Enquiry <span aria-hidden="true" class="ml-1">↗</span></a>`
            : `<p class="mt-4 text-sm font-semibold text-amber-800">Admissions link is temporarily unavailable. Contact the school office for assistance.</p>`}
          <p class="text-xs text-slate-500 mt-3">Check the school website for current admission steps, eligibility, deadlines, and approval status.</p>
          <p class="text-xs text-slate-500 mt-3">Manage medical information through the school office; this app does not collect or store it.</p>
        </article>

        <article class="rounded-2xl bg-white border border-slate-200 p-6 shadow-sm flex flex-col">
          <span class="text-xs font-bold uppercase tracking-widest text-christwood-royal">Fees &amp; transport</span>
          <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mt-2">Fees &amp; Transport</h3>
          ${resources.participationFees
            ? `<p class="text-sm text-slate-700 mt-3 whitespace-pre-line leading-relaxed">${escapeHtml(resources.participationFees)}</p>`
            : `<ul class="text-sm text-slate-700 mt-3 space-y-2 list-disc pl-5">
                <li>Participation fees and transport are confirmed by the school office.</li>
                <li>Fees may vary by sport and season.</li>
                <li>Contact the school office for current amounts and payment options.</li>
              </ul>`}
          <p class="text-xs text-slate-500 mt-4">Contact the school office to confirm current fees, transport, and payment options before the season starts.</p>
          <a href="tel:+919952001234" class="inline-flex self-start mt-4 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition">Call School Office: +91 99520 01234</a>
        </article>

        <article class="rounded-2xl bg-white border border-slate-200 p-6 shadow-sm flex flex-col md:col-span-2">
          <div class="flex items-start justify-between gap-3">
            <div>
              <span class="text-xs font-bold uppercase tracking-widest text-christwood-royal">Official links</span>
              <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mt-2">Family Quick Links</h3>
            </div>
            ${currentSession?.role === "AD" ? `<button type="button" onclick="openOfficialLinksEditor()" class="shrink-0 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">Edit links</button>` : ""}
          </div>
          <div class="grid sm:grid-cols-2 gap-2.5 mt-4">
            ${quickLinks.length ? quickLinks.map(link => `
              <a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" class="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 hover:border-christwood-royal hover:bg-sky-50 transition">
                <span>${escapeHtml(link.label)}</span>
                <span aria-hidden="true" class="text-christwood-royal">↗</span>
              </a>
            `).join("") : `<p class="text-sm text-slate-500">No official quick links are published yet.</p>`}
          </div>
          <p class="text-xs text-slate-500 mt-4">Admissions, eligibility, and medical clearance are handled by the school office. This portal does not collect medical records or payment-card data.</p>
        </article>
      `;
    }

    function openOfficialLinksEditor() {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can edit official quick links.", "error");
        return;
      }
      if (window.openAdminWorkspace?.("news")) return;
      setTimeout(() => {
        const field = document.getElementById("family-official-links");
        field?.scrollIntoView({ behavior: "smooth", block: "center" });
        field?.focus();
      }, 150);
    }

    function newsPageDraftFrom(source = {}) {
      const title = String(source.title || "").trim() || "Athletics update";
      const body = String(source.body || "").trim();
      const blocks = [
        { ...newPageBlock("heading"), text: title, level: "h2" },
        { ...newPageBlock("text"), text: body || "Add the full story here." }
      ];
      const mediaUrl = safePublicMediaUrl(source.mediaUrl);
      if (mediaUrl) {
        blocks.push({ ...newPageBlock("image"), url: mediaUrl, alt: title, caption: title });
      }
      const linkUrl = safeExternalUrl(source.linkUrl);
      if (linkUrl) {
        blocks.push({ ...newPageBlock("button"), label: String(source.linkText || "Learn more").trim() || "Learn more", url: linkUrl });
      }
      return {
        id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        slug: uniquePageSlug(title),
        title,
        summary: body.replace(/\s+/g, " ").slice(0, 300),
        navLabel: "",
        status: "draft",
        blocks,
        sortOrder: customPages.length
      };
    }

    function openNewsPageDraft(source = {}) {
      if (currentSession?.role !== "AD") {
        showToast("Only an Athletic Director can create pages from news.", "error");
        return;
      }
      if (typeof openPageBuilder !== "function") {
        showToast("The page builder is unavailable right now.", "error");
        return;
      }
      openPageBuilder("", { draft: newsPageDraftFrom(source), isNew: true });
      showToast("Page draft created from this news item. Review it and publish when ready.", "info");
    }

    function createPageFromNewsDraft() {
      openNewsPageDraft({
        title: document.getElementById("news-title")?.value,
        body: document.getElementById("news-body")?.value,
        linkUrl: document.getElementById("news-link-url")?.value,
        linkText: document.getElementById("news-link-text")?.value
      });
    }

    function createPageFromAnnouncement(id) {
      const announcement = state.announcements.find(item => item.id === id);
      if (!announcement) {
        showToast("That announcement could not be found.", "error");
        return;
      }
      openNewsPageDraft(announcement);
    }

    function placePinnedAnnouncements() {
      const pinned = state.announcements.filter(item => item.pinned);
      const rest = state.announcements.filter(item => !item.pinned);
      state.announcements = [...pinned, ...rest];
    }

    function selectedAnnouncementAudienceRoles() {
      return [...document.querySelectorAll('input[name="news-audience-role"]:checked')]
        .map(input => String(input.value || "").toUpperCase())
        .filter(Boolean)
        .filter((value, index, values) => values.indexOf(value) === index)
        .slice(0, 8);
    }

    async function sendAnnouncementMessage(announcement, channels) {
      if (!supabaseClient) throw new Error("Connect to the cloud before sending announcements.");
      const { data, error } = await supabaseClient.functions.invoke("announcement-email", {
        body: {
          announcement_id: announcement.id,
          title: announcement.title || "",
          body: announcement.body || "",
          link: announcement.linkUrl || "",
          roles: Array.isArray(announcement.audienceRoles) ? announcement.audienceRoles : [],
          grades: Array.isArray(announcement.audienceGrades) ? announcement.audienceGrades : [],
          channels: Array.isArray(channels) ? channels : []
        }
      });
      if (error) {
        let message = data?.error || error.message || "The announcement service is not available.";
        try {
          const payload = await error.context?.json?.();
          if (payload?.error) message = payload.error;
        } catch {}
        throw new Error(message);
      }
      if (data?.error) throw new Error(data.error);
      return data || {};
    }

    function announcementDeliverySummary(result, channels) {
      const inApp = Number(result?.inApp) || 0;
      const sent = Number(result?.sent) || 0;
      const failed = Number(result?.failed) || 0;
      const parts = [];
      if (channels.includes("inapp")) {
        parts.push(inApp
          ? `In-app message delivered to ${inApp} recipient${inApp === 1 ? "" : "s"}.`
          : "No in-app recipients matched the audience.");
      }
      if (channels.includes("email")) {
        parts.push(sent
          ? `Email sent to ${sent} recipient${sent === 1 ? "" : "s"}.`
          : "No email recipients matched the audience.");
      }
      if (failed) parts.push(`${failed} email${failed === 1 ? "" : "s"} failed.`);
      return parts.join(" ");
    }

    async function emailAnnouncement(id) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can email announcements.", "error");
        return;
      }
      const announcement = state.announcements.find(item => String(item.id) === String(id));
      if (!announcement) {
        showToast("Announcement not found.", "error");
        return;
      }
      try {
        const result = await sendAnnouncementMessage(announcement, ["email"]);
        const sent = Number(result?.sent) || 0;
        showToast(sent
          ? `Email sent to ${sent} recipient${sent === 1 ? "" : "s"}.`
          : "No email recipients matched this audience.", sent ? "success" : "info");
      } catch (error) {
        showToast("Could not email this announcement: " + (error?.message || "Email service unavailable."), "error");
      }
    }

    async function sendAnnouncementInApp(id) {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can send in-app messages.", "error");
        return;
      }
      const announcement = state.announcements.find(item => String(item.id) === String(id));
      if (!announcement) {
        showToast("Announcement not found.", "error");
        return;
      }
      try {
        const result = await sendAnnouncementMessage(announcement, ["inapp"]);
        const inApp = Number(result?.inApp) || 0;
        showToast(inApp
          ? `In-app message delivered to ${inApp} recipient${inApp === 1 ? "" : "s"}.`
          : "No in-app recipients matched this audience.", inApp ? "success" : "info");
      } catch (error) {
        showToast("Could not send the in-app message: " + (error?.message || "Messaging service unavailable."), "error");
      }
    }

    async function publishAnnouncement(e) {
      e.preventDefault();
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can publish department announcements.", "error");
        return;
      }
      const editId = document.getElementById("news-edit-id")?.value || "";
      const title = document.getElementById("news-title").value.trim();
      const tag = document.getElementById("news-tag").value;
      const cardSize = document.getElementById("news-card-size")?.value || "standard";
      const body = document.getElementById("news-body").value.trim();
      const linkUrlInput = document.getElementById("news-link-url").value.trim();
      const linkUrl = safeExternalUrl(linkUrlInput);
      const linkText = document.getElementById("news-link-text").value.trim();
      const expiresAt = document.getElementById("news-expires-at").value;
      const publishAt = document.getElementById("news-publish-at")?.value || "";
      const audienceRoles = selectedAnnouncementAudienceRoles();
      const audienceGrades = (document.getElementById("news-audience-grades")?.value || "")
        .split(",")
        .map(value => value.trim())
        .filter(Boolean)
        .slice(0, 20);
      const sendInApp = document.getElementById("news-send-inapp")?.checked || false;
      const sendEmail = document.getElementById("news-send-email")?.checked || false;
      const urgent = document.getElementById("news-urgent")?.checked || false;
      const pinned = document.getElementById("news-pinned")?.checked || false;
      const fileInput = document.getElementById("news-media-file");
      const file = fileInput && fileInput.files && fileInput.files[0];
      const date = new Date().toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" });

      const existing = editId ? state.announcements.find(a => a.id === editId) : null;
      if (linkUrlInput && !linkUrl) {
        showToast("Announcement links must use a valid secure web address.", "error");
        return;
      }
      let mediaUrl = existing ? (existing.mediaUrl || "") : "";
      let mediaType = existing ? (existing.mediaType || "") : "";
      let mediaStoragePath = existing ? (existing.mediaStoragePath || "") : "";
      let replacedMediaPath = existing
        ? (existing.mediaStoragePath ||
          getCloudinaryStorageRefFromUrl(existing.mediaUrl) ||
          PortalTools.extractTeamPhotoPaths({ url: existing.mediaUrl })[0] ||
          "")
        : "";

      if (file) {
        const isVideo = (file.type || "").startsWith("video/");
        const path = `announcements/${Date.now()}_${file.name.replace(/[^a-z0-9._-]/gi, "_")}`;
        showToast(isVideo ? "Preparing announcement video. Compression can take as long as the clip..." : "Uploading announcement photo...", "info");
        const upload = await uploadTeamPhotoObject(path, file);
        if (!upload.ok) {
          showToast("Media upload failed: " + upload.error + (upload.cleanupError ? " Cleanup also failed: " + upload.cleanupError : ""), "error");
          return;
        }
        replacedMediaPath = replacedMediaPath || mediaStoragePath;
        mediaUrl = upload.publicUrl;
        mediaType = isVideo ? "video" : "image";
        mediaStoragePath = upload.storagePath || path;
        if (upload.compressed) {
          showToast(`Media optimized from ${PortalTools.formatStorageBytes(upload.originalSize)} to ${PortalTools.formatStorageBytes(upload.newSize)}.`, "info");
        }
      }

      let published = existing;
      if (existing) {
        existing.title = title;
        existing.tag = tag;
        existing.cardSize = cardSize;
        existing.body = body;
        existing.linkUrl = linkUrl;
        existing.linkText = linkText;
        existing.expiresAt = expiresAt;
        existing.publishAt = publishAt;
        existing.audienceRoles = audienceRoles;
        existing.audienceGrades = audienceGrades;
        existing.urgent = urgent;
        existing.pinned = pinned;
        existing.mediaUrl = mediaUrl;
        existing.mediaType = mediaType;
        existing.mediaStoragePath = mediaStoragePath;
      } else {
        published = {
          id: `n-${Date.now()}`,
          title,
          tag,
          cardSize,
          date,
          body,
          linkUrl,
          linkText,
          expiresAt,
          publishAt,
          audienceRoles,
          audienceGrades,
          urgent,
          pinned,
          mediaUrl,
          mediaType,
          mediaStoragePath
        };
        state.announcements.unshift(published);
      }
      placePinnedAnnouncements();

      persistState();
      if (replacedMediaPath && replacedMediaPath !== mediaStoragePath) {
        void removeTeamPhotoObject(replacedMediaPath);
      }
      cancelEditAnnouncement();
      renderAdminNews();
      renderPublicPortal();
      if (!existing && !isAnnouncementScheduled(published) && typeof sendPushNotification === "function") {
        void sendPushNotification({
          type: "announcement",
          title: published.title,
          body: published.body,
          audienceRoles: published.audienceRoles || [],
          audienceGrades: published.audienceGrades || [],
          urgent: published.urgent
        });
      }
      const savedMessage = existing ? "Announcement updated!" : "Announcement published!";
      const channels = [];
      if (sendInApp) channels.push("inapp");
      if (sendEmail) channels.push("email");
      if (channels.length) {
        showToast(`${savedMessage} Sending ${channels.includes("email") ? "email and in-app messages" : "in-app messages"}…`, "info");
        try {
          const result = await sendAnnouncementMessage(published, channels);
          const delivered = (Number(result?.inApp) || 0) + (Number(result?.sent) || 0);
          showToast(`${savedMessage} ${announcementDeliverySummary(result, channels)}`, delivered ? "success" : "info");
        } catch (error) {
          showToast(`${savedMessage} Delivery failed: ${error?.message || "Messaging service unavailable."}`, "error");
        }
      } else {
        showToast(savedMessage, "success");
      }
    }

    function startEditAnnouncement(id) {
      const ann = state.announcements.find(a => a.id === id);
      if (!ann) return;
      document.getElementById("news-edit-id").value = ann.id;
      document.getElementById("news-title").value = ann.title || "";
      document.getElementById("news-tag").value = ann.tag || "Christwood Athletics";
      document.getElementById("news-card-size").value = ann.cardSize || "standard";
      document.getElementById("news-body").value = ann.body || "";
      document.getElementById("news-link-url").value = ann.linkUrl || "";
      document.getElementById("news-link-text").value = ann.linkText || "";
      document.getElementById("news-expires-at").value = ann.expiresAt || "";
      if (document.getElementById("news-publish-at")) document.getElementById("news-publish-at").value = ann.publishAt || "";
      const audienceRoles = new Set(Array.isArray(ann.audienceRoles) ? ann.audienceRoles : []);
      document.querySelectorAll('input[name="news-audience-role"]').forEach(input => {
        input.checked = audienceRoles.has(input.value);
      });
      if (document.getElementById("news-audience-grades")) document.getElementById("news-audience-grades").value = Array.isArray(ann.audienceGrades) ? ann.audienceGrades.join(",") : "";
      document.getElementById("news-urgent").checked = ann.urgent === true;
      if (document.getElementById("news-pinned")) document.getElementById("news-pinned").checked = ann.pinned === true;
      if (document.getElementById("news-send-inapp")) document.getElementById("news-send-inapp").checked = true;
      if (document.getElementById("news-send-email")) document.getElementById("news-send-email").checked = false;
      document.getElementById("news-form-heading").textContent = "Edit Department Announcement";
      document.getElementById("btn-submit-news").textContent = "Save Announcement Changes";
      document.getElementById("btn-cancel-edit-news").classList.remove("hidden");
      document.getElementById("admin-panel-news").scrollIntoView({ behavior: "smooth" });
    }

    function cancelEditAnnouncement() {
      if (document.getElementById("news-edit-id")) document.getElementById("news-edit-id").value = "";
      document.getElementById("news-title").value = "";
      document.getElementById("news-body").value = "";
      document.getElementById("news-link-url").value = "";
      document.getElementById("news-link-text").value = "";
      document.getElementById("news-expires-at").value = "";
      if (document.getElementById("news-publish-at")) document.getElementById("news-publish-at").value = "";
      document.querySelectorAll('input[name="news-audience-role"]').forEach(input => { input.checked = false; });
      if (document.getElementById("news-audience-grades")) document.getElementById("news-audience-grades").value = "";
      if (document.getElementById("news-send-inapp")) document.getElementById("news-send-inapp").checked = true;
      if (document.getElementById("news-send-email")) document.getElementById("news-send-email").checked = false;
      if (document.getElementById("news-card-size")) document.getElementById("news-card-size").value = "standard";
      if (document.getElementById("news-urgent")) document.getElementById("news-urgent").checked = false;
      if (document.getElementById("news-pinned")) document.getElementById("news-pinned").checked = false;
      if (document.getElementById("news-media-file")) document.getElementById("news-media-file").value = "";
      if (document.getElementById("news-form-heading")) document.getElementById("news-form-heading").textContent = "Publish Department Announcement";
      if (document.getElementById("btn-submit-news")) document.getElementById("btn-submit-news").textContent = "Publish to Portal";
      document.getElementById("btn-cancel-edit-news")?.classList.add("hidden");
    }

    function updateAnnouncementCardSize(id, size) {
      const ann = state.announcements.find(a => a.id === id);
      if (!ann) return;
      ann.cardSize = size;
      persistState();
      renderPublicPortal();
      showToast("Announcement card size updated!", "success");
    }

    function renderAdminNews() {
      const list = document.getElementById("admin-news-list");
      if (!state.announcements.length) {
        list.innerHTML = `<p class="text-sm text-slate-500">No bulletins yet. Publish an update above to share information with families.</p>`;
        return;
      }
      const audienceLabels = {
        PUBLIC: "Everyone",
        ALL: "Everyone",
        STUDENTS: "Students",
        PARENTS: "Parents",
        COACHES: "Coaches",
        STAFF: "All staff",
        ADMINS: "Athletic Directors"
      };
      list.innerHTML = state.announcements.map(a => `
        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div class="flex-1 min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-bold text-christwood-royal uppercase">${escapeHtml(a.tag)} • ${escapeHtml(a.date)}</span>
              ${a.urgent ? `<span class="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-extrabold uppercase">Urgent Pop-Up</span>` : ""}
              ${a.pinned ? `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold uppercase">Pinned</span>` : ""}
              ${isAnnouncementScheduled(a) ? `<span class="px-2 py-0.5 rounded bg-sky-100 text-christwood-blue text-[10px] font-extrabold uppercase">Scheduled ${escapeHtml(String(a.publishAt).slice(0, 16).replace("T", " "))}</span>` : ""}
              ${Array.isArray(a.audienceRoles) && a.audienceRoles.length ? `<span class="px-2 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-extrabold uppercase">${escapeHtml(a.audienceRoles.map(role => audienceLabels[role] || role).join(", "))}</span>` : ""}
              ${Array.isArray(a.audienceGrades) && a.audienceGrades.length ? `<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-extrabold uppercase">Grades ${escapeHtml(a.audienceGrades.join(","))}</span>` : ""}
              ${isAnnouncementExpired(a) ? `<span class="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-extrabold uppercase">Expired</span>` : ""}
            </div>
            <h4 class="font-bold text-sm text-slate-900 mt-0.5 break-words">${escapeHtml(a.title)}</h4>
            <p class="text-xs text-slate-600 mt-1 whitespace-pre-line break-words">${escapeHtml(a.body)}</p>
            ${a.linkUrl ? `<p class="text-xs text-slate-500 mt-1 break-all">Link: ${escapeHtml(a.linkUrl)}</p>` : ""}
            ${a.expiresAt ? `<p class="text-xs text-slate-500 mt-1">Public through ${escapeHtml(a.expiresAt)}</p>` : ""}
            ${a.mediaUrl ? `<div class="max-w-xs">${renderAnnouncementMediaHtml(a)}</div>` : ""}
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <select data-ui-event="change" data-ui-action="updateAnnouncementCardSize" data-announcement-id="${escapeHtml(a.id)}" title="Card Size" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold">
              <option value="standard" ${(a.cardSize || "standard") === "standard" ? "selected" : ""}>1 Col</option>
              <option value="wide" ${a.cardSize === "wide" ? "selected" : ""}>2 Cols</option>
              <option value="full" ${a.cardSize === "full" ? "selected" : ""}>Full Width</option>
            </select>
            <button type="button" data-ui-action="toggleAnnouncementPin" data-announcement-id="${escapeHtml(a.id)}" class="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold hover:bg-amber-200">${a.pinned ? "Unpin" : "Pin"}</button>
            <button type="button" data-ui-action="createPageFromAnnouncement" data-announcement-id="${escapeHtml(a.id)}" class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-bold hover:bg-emerald-200">Create page</button>
            <button type="button" onclick="sendAnnouncementInApp('${escapeHtml(a.id)}')" class="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-800 text-xs font-bold hover:bg-indigo-200">Send in-app</button>
            <button type="button" onclick="emailAnnouncement('${escapeHtml(a.id)}')" class="px-2.5 py-1 rounded-lg bg-sky-100 text-christwood-blue text-xs font-bold hover:bg-sky-200">Email audience</button>
            <button type="button" onclick="resendAnnouncementToUnacknowledged('${escapeHtml(a.id)}')" class="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold hover:bg-amber-200">Resend to non-acknowledgers</button>
            <button type="button" data-ui-action="startEditAnnouncement" data-announcement-id="${escapeHtml(a.id)}" class="px-2.5 py-1 rounded-lg bg-sky-100 text-christwood-blue text-xs font-bold hover:bg-sky-200">Edit</button>
            <button type="button" data-ui-action="deleteAnnouncement" data-announcement-id="${escapeHtml(a.id)}" class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold hover:bg-rose-100">Delete</button>
          </div>
        </div>
      `).join("");
    }

    // ---------------------------------------------------------
    // INTERNAL TEAM CHAT & GROUP MESSAGING (AD, COACH, STUDENT)
    // ---------------------------------------------------------
