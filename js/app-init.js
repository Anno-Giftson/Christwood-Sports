    function renderAll() {
      if (typeof normalizeSeasonState === "function") normalizeSeasonState();
      updateAuthUI();
      renderSchoolIdentity();
      renderPublicPortal();
      if (activeSportPageId && !document.getElementById("sport-detail-view").classList.contains("hidden")) {
        const activeTeam = state.teams.find(team => team.id === activeSportPageId);
        if (activeTeam) {
          const canManageTeam = !window.cswIsPreviewMode?.() && currentSession &&
            (currentSession.role === "AD" || canStaffManageTeam(currentSession, activeTeam.id));
          document.getElementById("sport-subtab-roster").classList.toggle("hidden", !canManageTeam);
          document.getElementById("sport-page-manage-btn").classList.toggle("hidden", !canManageTeam);
          document.getElementById("sport-photo-upload-card").classList.toggle("hidden", !canManageTeam);
          document.getElementById("btn-sport-create-form").classList.toggle("hidden", !canManageTeam);
          renderSportPageContent(activeTeam);
        }
      }
      if (currentSession) {
        if (!document.getElementById("team-chat-view").classList.contains("hidden")) renderTeamChatHub();
        if (!document.getElementById("student-portal-view").classList.contains("hidden")) renderStudentPortal();
        if (!document.getElementById("parent-portal-view")?.classList.contains("hidden") &&
            typeof AdvancedFeatures !== "undefined" && AdvancedFeatures.renderParentPortal) {
          AdvancedFeatures.renderParentPortal();
        }
        if (!document.getElementById("admin-view").classList.contains("hidden")) {
          if (window.isClassicAdminContext?.()) renderAdminPortal();
          else window.renderReactAdminShell?.();
        }
      }
      if (typeof AdvancedFeatures !== "undefined" && AdvancedFeatures.renderAll) AdvancedFeatures.renderAll();
    }

    function isAdminPaneMode() {
      return Boolean(document.documentElement?.classList?.contains("admin-pane-embed"));
    }

    function initScrollReveal() {
      if (isAdminPaneMode()) return;
      if (!("IntersectionObserver" in window)) return;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
      const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      }, { threshold: 0.08, rootMargin: "0px 0px -36px 0px" });
      document.querySelectorAll("#public-view > section").forEach(section => {
        if (section.classList.contains("hidden")) return;
        section.classList.add("csw-reveal");
        observer.observe(section);
      });
    }

    let lastUserActivityAt = Date.now();
    let idleWarningShown = false;
    let publicScheduleRefreshTimer = null;

    async function resumeEditorDraft() {
      if (!currentSession || !window.CswDrafts) return;
      const active = CswDrafts.active();
      if (!active) return;
      if (active.type === "page") {
        if (currentSession.role !== "AD" || typeof openPageBuilder !== "function") {
          window.CswDrafts.clearActive("page", active.id);
          return;
        }
        const entry = window.CswDrafts.load("page", active.id);
        if (entry?.data?.draft) {
          openPageBuilder("", { draft: entry.data.draft, isNew: entry.data.isNew });
          return;
        }
        window.CswDrafts.clearActive("page", active.id);
      }
      if (active.type === "big-event" && typeof EventPlanner !== "undefined") {
        const entry = window.CswDrafts.load("big-event", active.id);
        if (entry?.data) {
          await EventPlanner.openBigEvent(entry.data.event?.id || null, entry.data);
          return;
        }
        window.CswDrafts.clearActive("big-event", active.id);
      }
      if (active.type === "event-plan" && typeof EventPlanner !== "undefined" && typeof EventPlanner.openForEvent === "function") {
        const entry = window.CswDrafts.load("event-plan", active.id);
        if (entry?.data?.eventType && entry.data.eventId) {
          await EventPlanner.openForEvent(entry.data.eventType, entry.data.eventId);
          return;
        }
        window.CswDrafts.clearActive("event-plan", active.id);
      }
    }

    function registerPortalServiceWorker() {
      if (isAdminPaneMode()) return;
      if (!("serviceWorker" in navigator) || !/^https?:$/.test(window.location.protocol)) return;
      navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(error => {
        console.warn("Service worker registration failed:", error);
      });
    }

    function startPublicScheduleRefresh() {
      if (isAdminPaneMode() || publicScheduleRefreshTimer) return;
      publicScheduleRefreshTimer = window.setInterval(async () => {
        if (document.hidden || !supabaseClient || !gamesDataLoaded) return;
        const refreshed = await loadGameSchedule(Boolean(currentSession));
        if (!refreshed) return;
        renderPublicPortal();
        if (activeSportPageId && !document.getElementById("sport-detail-view").classList.contains("hidden")) {
          const team = state.teams.find(item => item.id === activeSportPageId);
          if (team) renderSportPageContent(team);
        }
      }, 60 * 1000);
    }

    function startSessionIdleTimer() {
      if (isAdminPaneMode()) return;
      ["pointerdown", "keydown", "touchstart", "scroll"].forEach(eventName => {
        document.addEventListener(eventName, () => {
          lastUserActivityAt = Date.now();
          idleWarningShown = false;
        }, { passive: true });
      });
      window.setInterval(() => {
        if (!currentSession) {
          lastUserActivityAt = Date.now();
          return;
        }
        if (isSessionPersistent()) {
          lastUserActivityAt = Date.now();
          return;
        }
        const idleMs = Date.now() - lastUserActivityAt;
        if (idleMs >= 30 * 60 * 1000) {
          logoutUser("Signed out after 30 minutes of inactivity.");
          return;
        }
        if (idleMs >= 25 * 60 * 1000 && !idleWarningShown) {
          idleWarningShown = true;
          showToast("You will be signed out in 5 minutes due to inactivity.", "info");
        }
      }, 60 * 1000);
    }

    window.addEventListener("DOMContentLoaded", () => {
      window.addEventListener("popstate", syncSportPageWithLocation);
      window.addEventListener("hashchange", syncSportPageWithLocation);
      window.addEventListener("popstate", syncCustomPageWithLocation);
      window.addEventListener("hashchange", syncCustomPageWithLocation);
      window.addEventListener("popstate", syncBigEventWithLocation);
      window.addEventListener("hashchange", syncBigEventWithLocation);
      window.addEventListener("popstate", syncViewWithLocation);
      window.addEventListener("hashchange", syncViewWithLocation);
      ["click", "change", "input", "submit", "keydown"].forEach(eventName => {
        document.addEventListener(eventName, handleDynamicUiAction);
      });
      document.addEventListener("click", event => {
        ["filter-team-dropdown", "nav-more-menu"].forEach(id => {
          const dropdown = document.getElementById(id);
          if (dropdown?.open && !dropdown.contains(event.target)) dropdown.open = false;
        });
      });
      window.addEventListener('offline', () => showToast("You lost your internet connection. Saved information is available; avoid a hard reload until you reconnect.", "error"));
      window.addEventListener('beforeunload', event => {
        if (navigator.onLine) return;
        event.preventDefault();
        event.returnValue = "";
      });
      window.addEventListener('online', () => {
        showToast("Back online! Connection restored.", "success");
        initSupabaseCloudSync(); // Re-sync when connection returns
      });

      const recoveryLink = prepareRecoveryLanding();
      if (recoveryLink) {
        if (recoveryLink.hasError) {
          openPasswordRecoveryError(recoveryLink.message || "The link is invalid or has expired.");
        } else {
          showRecoveryGate();
        }
      }
      loadLocalCache();
      restoreSession();
      initializePrivacyStorageNotice();
      renderAll();
      updateThemeToggle();
      initScrollReveal();
      syncSportPageWithLocation();
      syncCustomPageWithLocation();
      syncBigEventWithLocation();
      syncViewWithLocation();
      registerPortalServiceWorker();
      startPublicScheduleRefresh();
      startSessionIdleTimer();
      window.addEventListener("keydown", event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
          event.preventDefault();
          const staffRole = ["AD", "COACH"].includes(currentSession?.role);
          if (staffRole && window.AdminProductivity?.openCommandPalette) {
            const palette = document.getElementById("admin-command-palette");
            if (palette && !palette.classList.contains("hidden")) {
              window.AdminProductivity.closeCommandPalette();
            } else {
              window.AdminProductivity.openCommandPalette();
            }
          } else {
            openGlobalSearch();
          }
        }
        if (event.key === "Escape") {
          closeGlobalSearch();
          window.AdminProductivity?.closeCommandPalette?.();
          if (typeof closeChatSearchModal === "function") closeChatSearchModal();
          const sportFilter = document.getElementById("filter-team-dropdown");
          if (sportFilter?.open) sportFilter.open = false;
        }
      });
      initSupabaseCloudSync().finally(() => {
        finalizeRecoveryLanding();
        if (typeof handlePushLanding === "function") handlePushLanding();
        syncSportPageWithLocation();
        syncCustomPageWithLocation();
        syncBigEventWithLocation();
        syncViewWithLocation();
        resumeEditorDraft();
        if (typeof AdvancedFeatures !== "undefined" && AdvancedFeatures.restoreAttendanceKiosk) {
          AdvancedFeatures.restoreAttendanceKiosk().catch(() => {});
        }
      }).catch(() => {});
      validateRestoredSession();
      if (recoveryLink && !recoveryLink.hasError) {
        window.setTimeout(() => {
          if (!document.getElementById("recovery-modal") &&
              !document.getElementById("recovery-error-modal") &&
              document.getElementById("recovery-gate")) {
            openPasswordRecoveryError("We could not verify the reset link. Check your connection and try again.");
          }
        }, 15000);
      }

      document.addEventListener("visibilitychange", () => {
        if (document.hidden || !currentSession) return;
        void signOutIfSessionEmailChanged();
        if (isChatViewOpen() && activeChatChannelId) {
          markChannelAsRead(activeChatChannelId);
          renderChatSidebar();
        } else {
          updateUnreadChatBadges();
        }
        if (!chatRealtimeConnected) pollChat();
      });
      window.addEventListener("focus", () => {
        if (currentSession) void signOutIfSessionEmailChanged();
      });
      window.setInterval(() => {
        if (currentSession) void signOutIfSessionEmailChanged();
      }, 60 * 1000);
      window.setInterval(() => maybeAutoArchiveEndedSports(), 15 * 60 * 1000);
    });

    function exportFilteredScheduleIcs(options = {}) {
      const seasonVal = options.season ?? document.getElementById("filter-season").value;
      const teamIds = options.teamIds ?? (options.teamId ? [options.teamId] : getSelectedSportIds());
      const statusVal = options.status ?? document.getElementById("filter-status").value;

      const { teams, games } = getPublicSeasonData();
      const filtered = filterPortalGames(games, teams, {
        season: seasonVal,
        teamIds,
        status: statusVal
      });

      if (filtered.length === 0) {
        showToast("No games match your current filters to export.", "error");
        return;
      }

      const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Christwood School Athletics//Schedule Export//EN",
        "CALSCALE:GREGORIAN",
        "BEGIN:VTIMEZONE",
        "TZID:Asia/Kolkata",
        "X-LIC-LOCATION:Asia/Kolkata",
        "BEGIN:DAYLIGHT",
        "TZOFFSETFROM:-0500",
        "TZOFFSETTO:-0400",
        "TZNAME:EDT",
        "DTSTART:19700308T020000",
        "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
        "END:DAYLIGHT",
        "BEGIN:STANDARD",
        "TZOFFSETFROM:-0400",
        "TZOFFSETTO:-0500",
        "TZNAME:EST",
        "DTSTART:19701101T020000",
        "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
        "END:STANDARD",
        "END:VTIMEZONE"
      ];

      const stampLocal = (date) =>
        `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}` +
        `T${String(date.getHours()).padStart(2, "0")}${String(date.getMinutes()).padStart(2, "0")}00`;

      filtered.forEach(g => {
        const team = teams.find(t => t.id === g.teamId);
        const start = PortalTools.parseGameStart(g.date, g.time);
        if (!start) return;
        if (!/(\d{1,2}):(\d{2})\s*(AM|PM)/i.test(String(g.time || ""))) {
          start.setHours(15, 30, 0, 0);
        }
        const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
        const summary = `${team?.name || "Christwood"} ${g.homeAway === "Away" ? "@" : "vs"} ${g.opponent}`;
        const description = `Status: ${g.status}${canViewGameTravelDetails(g) && g.busTime ? ` | Bus Departure: ${g.busTime}` : ""}`;
        const uid = String(g.id || crypto.randomUUID()).replace(/[^A-Za-z0-9._-]/g, "-");

        lines.push(
          "BEGIN:VEVENT",
          `UID:${uid}@christwood.edu.in`,
          `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`,
          `DTSTART;TZID=Asia/Kolkata:${stampLocal(start)}`,
          `DTEND;TZID=Asia/Kolkata:${stampLocal(end)}`,
          `SUMMARY:${PortalTools.escapeIcsText(summary)}`,
          `LOCATION:${PortalTools.escapeIcsText(g.location)}`,
          `DESCRIPTION:${PortalTools.escapeIcsText(description)}`,
          "END:VEVENT"
        );
      });

      lines.push("END:VCALENDAR");
      const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = options.filename || "Christwood_Schedule.ics";
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Exported ${filtered.length} game(s) to calendar file!`, "success");
    }

    function exportTeamScheduleIcs(teamId = activeSportPageId) {
      const team = state.teams.find(item => item.id === teamId);
      if (!team) return;
      const safeName = team.name.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "");
      exportFilteredScheduleIcs({
        teamId,
        season: "ALL",
        status: "ALL",
        filename: `Christwood_${safeName}_Schedule.ics`
      });
    }
