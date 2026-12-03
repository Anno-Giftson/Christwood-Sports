    function renderAll() {
      updateAuthUI();
      renderPublicPortal();
      if (activeSportPageId && !document.getElementById("sport-detail-view").classList.contains("hidden")) {
        const activeTeam = state.teams.find(team => team.id === activeSportPageId);
        if (activeTeam) {
          const canManageTeam = currentSession &&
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
        if (!document.getElementById("admin-view").classList.contains("hidden")) renderAdminPortal();
      }
    }

    window.addEventListener("DOMContentLoaded", () => {
      window.addEventListener("popstate", syncSportPageWithLocation);
      window.addEventListener("hashchange", syncSportPageWithLocation);
      ["click", "change", "input", "submit", "keydown"].forEach(eventName => {
        document.addEventListener(eventName, handleDynamicUiAction);
      });
      window.addEventListener('offline', () => showToast("You lost your internet connection.", "error"));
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
      syncSportPageWithLocation();
      initSupabaseCloudSync().finally(() => finalizeRecoveryLanding()).catch(() => {});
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
        if (isChatViewOpen() && activeChatChannelId) {
          markChannelAsRead(activeChatChannelId);
          renderChatSidebar();
        } else {
          updateUnreadChatBadges();
        }
        if (!chatRealtimeConnected) pollChat();
      });
      window.setInterval(() => maybeAutoArchiveEndedSports(), 15 * 60 * 1000);
    });

    function exportFilteredScheduleIcs() {
      const seasonVal = document.getElementById("filter-season").value;
      const teamVal = document.getElementById("filter-team").value;
      const statusVal = document.getElementById("filter-status").value;

      const { teams, games } = getPublicSeasonData();
      const filtered = games.filter(g => {
        const team = teams.find(t => t.id === g.teamId);
        if (seasonVal !== "ALL" && team?.season !== seasonVal) return false;
        if (teamVal !== "ALL" && g.teamId !== teamVal) return false;
        if (statusVal !== "ALL" && g.status !== statusVal) return false;
        return true;
      });

      if (filtered.length === 0) {
        showToast("No games match your current filters to export.", "error");
        return;
      }

      const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//CSW Forces Athletics//Schedule Export//EN",
        "CALSCALE:GREGORIAN",
        "BEGIN:VTIMEZONE",
        "TZID:America/New_York",
        "X-LIC-LOCATION:America/New_York",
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
        const summary = `${team?.name || "Forces"} ${g.homeAway === "Away" ? "@" : "vs"} ${g.opponent}`;
        const description = `Status: ${g.status}${canViewGameTravelDetails(g) && g.busTime ? ` | Bus Departure: ${g.busTime}` : ""}`;
        const uid = String(g.id || crypto.randomUUID()).replace(/[^A-Za-z0-9._-]/g, "-");

        lines.push(
          "BEGIN:VEVENT",
          `UID:${uid}@cswforces.org`,
          `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`,
          `DTSTART;TZID=America/New_York:${stampLocal(start)}`,
          `DTEND;TZID=America/New_York:${stampLocal(end)}`,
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
      a.download = "CSW_Forces_Schedule.ics";
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Exported ${filtered.length} game(s) to calendar file!`, "success");
    }
