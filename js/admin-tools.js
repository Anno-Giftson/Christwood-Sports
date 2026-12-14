function csvCell(value) {
  let text = String(value ?? "");
  if (/^[\s\uFEFF]*[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadTextFile(filename, text, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportPortalBackup() {
  if (!currentSession || currentSession.role !== "AD") return;
  const backup = {
    exportedAt: new Date().toISOString(),
    lastUpdated: state.lastUpdated,
    teams: state.teams,
    games: state.games,
    practices: state.practices,
    announcements: state.announcements,
    familyResources: state.familyResources,
    urgentAlert: state.urgentAlert,
    teamChatPermissions: state.teamChatPermissions,
    teamChatSettings: state.teamChatSettings,
    teamPhotos: state.teamPhotos,
    teamForms: state.teamForms,
    archivedSports: state.archivedSports,
    notificationLogs: state.notificationLogs
  };
  downloadTextFile(`christwood-backup-${PortalTools.toDateKey(new Date())}.json`, JSON.stringify(backup, null, 2), "application/json;charset=utf-8");
  showToast("Portal backup downloaded.", "success");
}

function exportGamesCsv() {
  if (!currentSession || currentSession.role !== "AD") return;
  const header = ["Date", "Time", "Team", "Season", "Opponent", "Home/Away", "Location", "Status", "Christwood Score", "Opponent Score"];
  const lines = [header.map(csvCell).join(",")];
  state.games.forEach(game => {
    const team = state.teams.find(item => item.id === game.teamId);
    lines.push([
      game.date, game.time, team?.name || "", PortalTools.formatSeason(team?.season) || "", game.opponent,
      game.homeAway, game.location, game.status, game.cswScore, game.oppScore
    ].map(csvCell).join(","));
  });
  downloadTextFile(`christwood-games-${PortalTools.toDateKey(new Date())}.csv`, lines.join("\r\n"), "text/csv;charset=utf-8");
  showToast("Games spreadsheet downloaded.", "success");
}

function exportRosterCsv() {
  if (!currentSession || currentSession.role !== "AD") return;
  const header = ["Team", "Season", "Name", "Email", "Grade", "Number", "Position", "Tab"];
  const lines = [header.map(csvCell).join(",")];
  state.teams.forEach(team => {
    const groupNames = new Map(TeamOperationsTools.getRosterGroups(team).map(group => [group.id, group.name]));
    (team.roster || []).forEach(player => {
      lines.push([
        team.name, PortalTools.formatSeason(team.season), player.name, player.email, player.grade,
        player.number, player.position, groupNames.get(player.groupId) || ""
      ].map(csvCell).join(","));
    });
  });
  downloadTextFile(`christwood-rosters-${PortalTools.toDateKey(new Date())}.csv`, lines.join("\r\n"), "text/csv;charset=utf-8");
  showToast("Roster spreadsheet downloaded.", "success");
}

function downloadRosterCsvTemplate() {
  downloadTextFile(
    "christwood-roster-import-template.csv",
    ["name,email,grade,number,position", "Jordan Example,jordan@example.com,11,12,Midfield"].join("\r\n"),
    "text/csv;charset=utf-8"
  );
}

async function loadRosterCsvFile(input) {
  const file = input?.files?.[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    showToast("Choose a spreadsheet file smaller than 2 MB.", "error");
    input.value = "";
    return;
  }
  try {
    const text = await file.text();
    const textarea = document.getElementById("roster-csv-input");
    if (textarea) textarea.value = text;
    showToast(`${file.name} loaded. Review the rows, then choose Import Spreadsheet.`, "info");
  } catch {
    showToast("Could not read that file. Try a plain .csv export.", "error");
  } finally {
    input.value = "";
  }
}

function importRosterCsv(event) {
  event.preventDefault();
  const teamId = document.getElementById("admin-roster-team-selector")?.value;
  const team = getRosterTeamForEdit(teamId);
  if (!team) return;
  const input = document.getElementById("roster-csv-input");
  const text = String(input?.value || "").trim();
  if (!text) {
    showToast("Paste spreadsheet rows or choose a file first.", "error");
    return;
  }
  let rows;
  try {
    rows = parseCsvDocument(text);
  } catch (error) {
    showToast("Could not read that spreadsheet: " + error.message, "error");
    return;
  }
  if (rows.length === 0) {
    showToast("The spreadsheet did not contain any rows.", "error");
    return;
  }
  const header = rows[0].map(cell => cell.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  const hasHeader = header.some(cell => ["name", "email", "grade", "number", "position"].includes(cell));
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const column = name => hasHeader ? header.indexOf(name) : -1;
  const valueAt = (row, name, fallbackIndex) => {
    const index = column(name) >= 0 ? column(name) : fallbackIndex;
    return index >= 0 ? String(row[index] || "").trim() : "";
  };
  const groups = TeamOperationsTools.getRosterGroups(team);
  const activeGroupId = getActiveRosterGroupId(team, activeAdminRosterGroups);
  const group = groups.find(item => item.id === activeGroupId);
  const existingEmails = new Set((team.roster || []).map(player => String(player.email || "").toLowerCase()).filter(Boolean));
  const existingKeys = new Set((team.roster || []).map(player => `${String(player.name || "").toLowerCase()}|${String(player.number || "").toLowerCase()}`));
  let added = 0;
  let skipped = 0;
  for (const row of dataRows.slice(0, 500)) {
    const name = valueAt(row, "name", 0);
    const email = valueAt(row, "email", 1).toLowerCase();
    const grade = valueAt(row, "grade", 2);
    const number = valueAt(row, "number", 3);
    const position = valueAt(row, "position", 4);
    if (!name) {
      skipped++;
      continue;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      skipped++;
      continue;
    }
    const key = `${name.toLowerCase()}|${number.toLowerCase()}`;
    if ((email && existingEmails.has(email)) || existingKeys.has(key)) {
      skipped++;
      continue;
    }
    team.roster.push({
      name,
      email,
      grade,
      number,
      position,
      ...(group ? { groupId: group.id } : {})
    });
    if (email) existingEmails.add(email);
    existingKeys.add(key);
    added++;
  }
  if (added === 0) {
    showToast("No new athletes were imported. Check for duplicates or missing names.", "error");
    return;
  }
  if (input) input.value = "";
  persistRosterChange(team);
  loadAdminRosterEditor();
  renderPublicPortal();
  showToast(`Imported ${added} athlete(s)${skipped ? `; skipped ${skipped}` : ""}.`, "success");
}

function parseClockMinutes(value) {
  const match = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(String(value || ""));
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3].toUpperCase();
  if (meridiem === "PM" && hour < 12) hour += 12;
  if (meridiem === "AM" && hour === 12) hour = 0;
  return hour * 60 + minute;
}

function parseTimeRange(value) {
  const matches = [...String(value || "").matchAll(/(\d{1,2}):(\d{2})\s*(AM|PM)/gi)];
  if (matches.length === 0) return null;
  const first = parseClockMinutes(matches[0][0]);
  if (first === null) return null;
  const second = matches.length > 1 ? parseClockMinutes(matches[1][0]) : null;
  return [first, second === null ? first + 120 : second];
}

function normalizeFacilityLocation(value) {
  return String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function getFacilityConflicts({ date, location, time, excludeId = "" } = {}) {
  const normalized = normalizeFacilityLocation(location);
  const range = parseTimeRange(time);
  if (!date || !normalized || !range) return [];
  const conflicts = [];
  state.games.forEach(game => {
    if (String(game.id) === String(excludeId) || game.date !== date) return;
    if (normalizeFacilityLocation(game.location) !== normalized) return;
    const gameRange = parseTimeRange(game.time);
    if (!gameRange) return;
    if (gameRange[0] < range[1] && range[0] < gameRange[1]) {
      const team = state.teams.find(item => item.id === game.teamId);
      conflicts.push({ label: `${team?.name || "Christwood"} ${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "TBD"}`, time: game.time || "" });
    }
  });
  state.practices.forEach(practice => {
    if (practice.date !== date) return;
    if (normalizeFacilityLocation(practice.location) !== normalized) return;
    const practiceRange = parseTimeRange(practice.time);
    if (!practiceRange) return;
    if (practiceRange[0] < range[1] && range[0] < practiceRange[1]) {
      const team = state.teams.find(item => item.id === practice.teamId);
      conflicts.push({ label: `${team?.name || "Team"} practice`, time: practice.time || "" });
    }
  });
  return conflicts;
}

async function confirmFacilityConflicts(conflicts, label = "This event") {
  if (!conflicts || conflicts.length === 0) return true;
  const list = conflicts.slice(0, 5).map(item => `• ${item.label} (${item.time || "time TBD"})`).join("\n");
  return appConfirm({
    title: "Schedule conflict",
    message: `${label} overlaps with another event at this location:\n${list}\n\nSchedule it anyway?`,
    confirmLabel: "Schedule Anyway",
    tone: "warning",
    icon: "⚠️"
  });
}

function renderAdminDashboard() {
  if (!currentSession || currentSession.role !== "AD") return;
  const { teams, games, announcements } = getCurrentSeasonData();
  const todayKey = PortalTools.toDateKey(new Date());
  const weekEnd = new Date();
  weekEnd.setDate(weekEnd.getDate() + 7);
  const weekEndKey = PortalTools.toDateKey(weekEnd);
  const upcoming = games
    .filter(game => game.date >= todayKey && game.date <= weekEndKey && !["Final", "Cancelled", "Postponed"].includes(game.status))
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
    .slice(0, 8);
  const noRoster = teams.filter(team => !(team.roster || []).length);
  const noGames = teams.filter(team => !games.some(game => game.teamId === team.id));
  const missingDetails = games.filter(game => !game.location || !game.time);
  const expired = announcements.filter(item => isAnnouncementExpired(item));
  const kpis = [
    ["Programs", teams.length, "Current season"],
    ["Games this week", upcoming.length, "Next 7 days"],
    ["Missing rosters", noRoster.length, "Programs with 0 athletes"],
    ["Missing schedules", noGames.length, "Programs with 0 games"],
    ["Storage scan", storageCleanupScan ? PortalTools.formatStorageBytes(storageCleanupTotalSize(storageCleanupScan.chatObjects) + storageCleanupTotalSize(storageCleanupScan.teamObjects)) : "Not run", storageCleanupScan ? "Chat + team media" : "Run Storage Cleanup"],
    ["Notification log", (state.notificationLogs || []).length, "Recent delivery attempts"]
  ];
  const kpiEl = document.getElementById("admin-dashboard-kpis");
  if (kpiEl) {
    kpiEl.innerHTML = kpis.map(([label, value, detail]) => `<div class="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <div class="text-[10px] font-bold uppercase tracking-wide text-slate-500">${escapeHtml(label)}</div>
      <div class="text-xl font-bold text-christwood-blue mt-1">${escapeHtml(value)}</div>
      <div class="text-[11px] text-slate-500">${escapeHtml(detail)}</div>
    </div>`).join("");
  }
  const upcomingEl = document.getElementById("admin-dashboard-upcoming");
  if (upcomingEl) {
    upcomingEl.innerHTML = upcoming.length === 0
      ? `<p class="text-xs text-slate-500">No games are scheduled in the next 7 days.</p>`
      : upcoming.map(game => {
        const team = teams.find(item => item.id === game.teamId);
        return `<div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0">
          <div><div class="text-xs font-bold text-slate-800">${escapeHtml(team?.name || "Christwood")} ${game.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(game.opponent || "TBD")}</div>
          <div class="text-[11px] text-slate-500">${escapeHtml(game.date)} • ${escapeHtml(game.time || "Time TBD")} • ${escapeHtml(game.location || "Location TBD")}</div></div>
          <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-sky-50 text-christwood-blue">${escapeHtml(game.status || "Upcoming")}</span>
        </div>`;
      }).join("");
  }
  const attention = [];
  const authEmailMode = typeof getEmailOtpMode === "function" ? getEmailOtpMode() : "required";
  if (authEmailMode !== "required") {
    attention.push(`Sign-in email verification is in "${authEmailMode}" mode. Configure Supabase Auth SMTP, then set AUTH_EMAIL_OTP_MODE to "required" in js/app-state.js.`);
  }
  if (noRoster.length) attention.push(`${noRoster.length} program(s) have no roster: ${noRoster.slice(0, 4).map(team => team.name).join(", ")}${noRoster.length > 4 ? "…" : ""}`);
  if (noGames.length) attention.push(`${noGames.length} program(s) have no games posted: ${noGames.slice(0, 4).map(team => team.name).join(", ")}${noGames.length > 4 ? "…" : ""}`);
  if (missingDetails.length) attention.push(`${missingDetails.length} game(s) are missing a time or location.`);
  if (expired.length) attention.push(`${expired.length} announcement(s) are past their hide date.`);
  const attentionEl = document.getElementById("admin-dashboard-attention");
  if (attentionEl) {
    attentionEl.innerHTML = attention.length === 0
      ? `<p class="text-xs text-emerald-700 font-semibold">Everything looks complete.</p>`
      : `<ul class="space-y-2 text-xs text-slate-700 list-disc pl-4">${attention.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
  }
  renderNotificationLog();
  refreshAuditLog();
}

const NOTIFICATION_LOG_COLLAPSED_KEY = "christwood_notification_log_collapsed";

function setNotificationLogCollapsed(collapsed, persist = true) {
  const body = document.getElementById("notification-log-body");
  const button = document.getElementById("notification-log-toggle");
  if (!body || !button) return;
  body.classList.toggle("hidden", collapsed);
  button.textContent = collapsed ? "Expand" : "Collapse";
  button.setAttribute("aria-expanded", String(!collapsed));
  if (persist) {
    try {
      localStorage.setItem(NOTIFICATION_LOG_COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      // Storage can be unavailable in private browsing; keep the in-memory state.
    }
  }
}

function restoreNotificationLogState() {
  let collapsed = false;
  try {
    collapsed = localStorage.getItem(NOTIFICATION_LOG_COLLAPSED_KEY) === "1";
  } catch {
    collapsed = false;
  }
  setNotificationLogCollapsed(collapsed, false);
}

function toggleNotificationLog(expand) {
  const body = document.getElementById("notification-log-body");
  if (!body) return;
  const collapsed = typeof expand === "boolean" ? !expand : !body.classList.contains("hidden");
  setNotificationLogCollapsed(collapsed);
}

function renderNotificationLog() {
  const target = document.getElementById("admin-notification-log");
  if (!target) return;
  restoreNotificationLogState();
  const logs = (state.notificationLogs || []).slice(0, 20);
  if (logs.length === 0) {
    target.innerHTML = `<p class="text-xs text-slate-500">No notification attempts have been logged yet.</p>`;
    return;
  }
  target.innerHTML = `<div class="overflow-x-auto"><table class="w-full text-left text-xs">
    <thead><tr class="border-b border-slate-200 text-[10px] uppercase text-slate-500"><th class="py-1.5 pr-2">Time</th><th class="py-1.5 pr-2">Channel</th><th class="py-1.5 pr-2">Action</th><th class="py-1.5 pr-2">Recipients</th><th class="py-1.5 pr-2">Status</th><th class="py-1.5">Detail</th></tr></thead>
    <tbody>${logs.map(log => `<tr class="border-b border-slate-100 align-top">
      <td class="py-2 pr-2 whitespace-nowrap">${escapeHtml(formatStorageDate(log.at))}</td>
      <td class="py-2 pr-2">${escapeHtml(log.channel || "")}</td>
      <td class="py-2 pr-2">${escapeHtml(log.action || "")}</td>
      <td class="py-2 pr-2">${escapeHtml(log.recipientCount || 0)}</td>
      <td class="py-2 pr-2"><span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${log.status === "failed" ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-800"}">${escapeHtml(log.status || "accepted")}</span></td>
      <td class="py-2 text-slate-500 break-words">${escapeHtml(log.message || "")}</td>
    </tr>`).join("")}</tbody></table></div>`;
}

async function clearNotificationLog() {
  if (!currentSession || currentSession.role !== "AD") return;
  if (!(await appConfirm({
    title: "Clear the notification log?",
    message: "This removes the saved delivery history from this portal. It does not unsend any notifications.",
    confirmLabel: "Clear Log",
    tone: "warning",
    icon: "🧹"
  }))) return;
  state.notificationLogs = [];
  persistState();
  renderNotificationLog();
  showToast("Notification log cleared.", "info");
}

let lastAuditRows = [];
const AUDIT_LOG_COLLAPSED_KEY = "christwood_audit_log_collapsed";

function setAuditLogCollapsed(collapsed, persist = true) {
  const body = document.getElementById("audit-log-body");
  const button = document.getElementById("audit-log-toggle");
  if (!body || !button) return;
  body.classList.toggle("hidden", collapsed);
  button.textContent = collapsed ? "Expand" : "Collapse";
  button.setAttribute("aria-expanded", String(!collapsed));
  if (persist) {
    try {
      localStorage.setItem(AUDIT_LOG_COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      // Storage can be unavailable in private browsing; keep the in-memory state.
    }
  }
}

function restoreAuditLogState() {
  let collapsed = false;
  try {
    collapsed = localStorage.getItem(AUDIT_LOG_COLLAPSED_KEY) === "1";
  } catch {
    collapsed = false;
  }
  setAuditLogCollapsed(collapsed, false);
}

function toggleAuditLog(expand) {
  const body = document.getElementById("audit-log-body");
  if (!body) return;
  const collapsed = typeof expand === "boolean" ? !expand : !body.classList.contains("hidden");
  setAuditLogCollapsed(collapsed);
}

async function refreshAuditLog() {
  const target = document.getElementById("admin-audit-log");
  if (!target || !currentSession || currentSession.role !== "AD") return;
  restoreAuditLogState();
  if (!supabaseClient) {
    target.innerHTML = `<p class="text-xs text-slate-500">Cloud connection is unavailable.</p>`;
    return;
  }
  target.innerHTML = `<p class="text-xs text-slate-500">Loading audit entries...</p>`;
  const action = document.getElementById("audit-action-filter")?.value || "";
  const entity = document.getElementById("audit-entity-filter")?.value.trim() || "";
  const actorFilter = document.getElementById("audit-actor-filter")?.value.trim().toLowerCase() || "";
  const from = document.getElementById("audit-from-filter")?.value || "";
  const to = document.getElementById("audit-to-filter")?.value || "";
  const rowLimit = Math.max(1, Math.min(200, Number(document.getElementById("audit-row-limit")?.value) || 25));
  let query = supabaseClient
    .from("csw_audit_log")
    .select("id,actor_id,action,entity,record_id,team_id,occurred_at")
    .order("occurred_at", { ascending: false })
    .limit(200);
  if (action) query = query.eq("action", action);
  if (entity) query = query.ilike("entity", `%${entity.replace(/[%_]/g, "\\$&")}%`);
  if (from) query = query.gte("occurred_at", `${from}T00:00:00`);
  if (to) query = query.lte("occurred_at", `${to}T23:59:59.999`);
  const { data, error } = await query;
  if (error) {
    target.innerHTML = `<p class="text-xs text-rose-700">Could not load the audit log: ${escapeHtml(error.message)}</p>`;
    return;
  }
  lastAuditRows = (data || []).filter(row => {
    if (!actorFilter) return true;
    const actor = (state.staffUsers || []).find(user => user.id === row.actor_id);
    return `${actor?.name || ""} ${actor?.email || ""} ${row.actor_id || ""}`.toLowerCase().includes(actorFilter);
  });
  if (!lastAuditRows.length) {
    target.innerHTML = `<p class="text-xs text-slate-500">No audit entries match the current filters.</p>`;
    return;
  }
  const visibleRows = lastAuditRows.slice(0, rowLimit);
  target.innerHTML = `<div class="overflow-x-auto"><table class="w-full text-left text-xs">
    <thead><tr class="border-b border-slate-200 text-[10px] uppercase text-slate-500"><th class="py-1.5 pr-2">When</th><th class="py-1.5 pr-2">Actor</th><th class="py-1.5 pr-2">Action</th><th class="py-1.5 pr-2">Entity</th><th class="py-1.5 pr-2">Record</th><th class="py-1.5">Team</th></tr></thead>
    <tbody>${visibleRows.map(row => {
      const actor = state.staffUsers.find(user => user.id === row.actor_id);
      const team = state.teams.find(item => item.id === row.team_id);
      return `<tr class="border-b border-slate-100 align-top">
        <td class="py-2 pr-2 whitespace-nowrap">${escapeHtml(formatStorageDate(row.occurred_at))}</td>
        <td class="py-2 pr-2">${escapeHtml(actor ? `${actor.name} (${actor.email})` : "System or deleted account")}</td>
        <td class="py-2 pr-2"><span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${row.action === "DELETE" ? "bg-rose-100 text-rose-700" : row.action === "INSERT" ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-christwood-blue"}">${escapeHtml(row.action)}</span></td>
        <td class="py-2 pr-2">${escapeHtml(row.entity)}</td>
        <td class="py-2 pr-2 text-slate-500 break-all">${escapeHtml(row.record_id || "—")}</td>
        <td class="py-2">${escapeHtml(team?.name || row.team_id || "—")}</td>
      </tr>`;
    }).join("")}</tbody></table></div>
    <p class="mt-2 text-[11px] text-slate-500">Showing ${visibleRows.length} of ${lastAuditRows.length} loaded entries. Choose a smaller row limit to keep the dashboard compact, or export the CSV for the full loaded history.</p>`;
}

function exportAuditLogCsv() {
  if (!lastAuditRows.length) {
    showToast("There are no audit log rows to export.", "info");
    return;
  }
  const csvCell = value => {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = [
    ["When", "Actor", "Actor Email", "Action", "Entity", "Record", "Team"],
    ...lastAuditRows.map(row => {
      const actor = state.staffUsers.find(user => user.id === row.actor_id);
      const team = state.teams.find(item => item.id === row.team_id);
      return [
        row.occurred_at,
        actor?.name || "System or deleted account",
        actor?.email || "",
        row.action,
        row.entity,
        row.record_id || "",
        team?.name || row.team_id || ""
      ];
    })
  ];
  downloadTextFile("christwood-audit-log.csv", rows.map(row => row.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}

function toggleAnnouncementPin(announcementId) {
  if (!currentSession || currentSession.role !== "AD") {
    showToast("Only an Athletic Director can pin announcements.", "error");
    return;
  }
  const item = state.announcements.find(announcement => String(announcement.id) === String(announcementId));
  if (!item) return;
  if (item.pinned) {
    item.pinned = false;
  } else {
    state.announcements = [item, ...state.announcements.filter(announcement => announcement.id !== item.id)];
    item.pinned = true;
  }
  persistState();
  renderAdminNews();
  renderPublicPortal();
  showToast(item.pinned ? "Announcement pinned to the top." : "Announcement unpinned.", "info");
}
