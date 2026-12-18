(function (global) {
  "use strict";

  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  // Sports listed on christwood.edu.in/activities (football, basketball,
  // volleyball, archery, and athletics). Boys and girls teams are kept
  // separate so schedules and rosters stay distinct.
  const SEASON_LABELS = Object.freeze({
    Fall: "Season 1",
    Winter: "Season 2",
    Spring: "Season 3"
  });

  const OFFICIAL_SPORTS = [
    { season: "Fall", label: "Football - Boys", match: /boys football/i },
    { season: "Fall", label: "Football - Girls", match: /girls football/i },
    { season: "Winter", label: "Basketball - Boys", match: /boys basketball/i },
    { season: "Winter", label: "Basketball - Girls", match: /girls basketball/i },
    { season: "Winter", label: "Volleyball - Boys", match: /boys volleyball/i },
    { season: "Winter", label: "Volleyball - Girls", match: /girls volleyball/i },
    { season: "Winter", label: "Archery - Boys", match: /boys archery/i },
    { season: "Winter", label: "Archery - Girls", match: /girls archery/i },
    { season: "Spring", label: "Athletics - Boys", match: /boys athletics/i },
    { season: "Spring", label: "Athletics - Girls", match: /girls athletics/i }
  ];

  function formatSeason(season) {
    return SEASON_LABELS[season] || season || "";
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function parseDateOnly(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function toDateKey(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function hasAmPm(value) {
    const text = String(value || "").trim();
    if (!text) return false;
    const segments = text.split(/\s*(?:-|–|—|\bto\b)\s*/i).filter(Boolean);
    return segments.length > 0 && segments.every(segment =>
      /\d/.test(segment) && /(?:AM|PM)\b/i.test(segment)
    );
  }

  function normalizeSeasonRolloverTime(value) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
    if (!match) return "";
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return "";
    return `${pad2(hour)}:${pad2(minute)}`;
  }

  function normalizeSeasonRolloverSettings(value) {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const result = {};
    Object.entries(source).forEach(([key, setting]) => {
      if (!setting || typeof setting !== "object" || Array.isArray(setting)) return;
      const month = Number(setting.month);
      const day = Number(setting.day);
      const time = normalizeSeasonRolloverTime(setting.time);
      if (!Number.isInteger(month) || month < 1 || month > 12) return;
      if (!Number.isInteger(day) || day < 1 || day > 31) return;
      if (!time) return;
      result[String(key)] = { enabled: setting.enabled === true, month, day, time };
    });
    return result;
  }

  function selectScoreboardGames(games, limit = 4, now = Date.now()) {
    const maxGames = Math.max(0, Number(limit) || 0);
    if (!maxGames) return [];
    const decorated = (games || [])
      .map(game => ({ game, start: parseGameStart(game.date, game.time) }))
      .filter(item => item.start);
    const finals = decorated
      .filter(item => item.game.status === "Final")
      .sort((a, b) => b.start - a.start);
    const upcoming = decorated
      .filter(item => !["Final", "Cancelled", "Postponed"].includes(item.game.status))
      .filter(item => item.start.getTime() >= now - 3 * 60 * 60 * 1000)
      .sort((a, b) => a.start - b.start);
    let upcomingCount = Math.min(upcoming.length, Math.floor(maxGames / 2));
    let finalCount = Math.min(finals.length, maxGames - upcomingCount);
    upcomingCount = Math.min(upcoming.length, maxGames - finalCount);
    return [...finals.slice(0, finalCount), ...upcoming.slice(0, upcomingCount)]
      .map(item => item.game);
  }

  function parseGameStart(dateValue, timeValue) {
    const base = parseDateOnly(dateValue);
    if (!base) return null;
    const match = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(String(timeValue || ""));
    if (!match) return base;
    let hour = parseInt(match[1], 10);
    const minute = parseInt(match[2], 10);
    const meridiem = match[3].toUpperCase();
    if (meridiem === "PM" && hour < 12) hour += 12;
    if (meridiem === "AM" && hour === 12) hour = 0;
    const date = new Date(base);
    date.setHours(hour, minute, 0, 0);
    return date;
  }

  function formatCalendarStamp(date) {
    return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
      `T${pad2(date.getHours())}${pad2(date.getMinutes())}00`;
  }

  function escapeIcsText(value) {
    return String(value ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r\n|\r|\n/g, "\\n");
  }

  function getGameSummary(game, team) {
    const teamName = team?.name || "Christwood";
    const separator = game?.homeAway === "Away" ? "@" : "vs";
    return `${teamName} ${separator} ${game?.opponent || "TBD"}`;
  }

  function getGoogleCalendarUrl(game, team) {
    const start = parseGameStart(game?.date, game?.time);
    if (!start) return "";
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const params = new URLSearchParams();
    params.set("action", "TEMPLATE");
    params.set("text", getGameSummary(game, team));
    params.set("dates", `${formatCalendarStamp(start)}/${formatCalendarStamp(end)}`);
    params.set("details", `Status: ${game?.status || "Scheduled"}${game?.homeAway ? ` - ${game.homeAway}` : ""}`);
    params.set("ctz", "Asia/Kolkata");
    if (game?.location) params.set("location", game.location);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function getGoogleMapsSearchUrl(location) {
    const query = String(location || "").trim();
    if (!query) return "";
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  function getPracticeSummary(practice, team) {
    return `${team?.name || "Christwood"} practice`;
  }

  function getPracticeEnd(practice) {
    const start = parseGameStart(practice?.date, practice?.time);
    if (!start) return null;
    const range = /(\d{1,2}):(\d{2})\s*(AM|PM)\s*(?:-|–|—|to)\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(String(practice?.time || ""));
    if (!range) return new Date(start.getTime() + 2 * 60 * 60 * 1000);
    let hour = parseInt(range[4], 10);
    const minute = parseInt(range[5], 10);
    const meridiem = range[6].toUpperCase();
    if (meridiem === "PM" && hour < 12) hour += 12;
    if (meridiem === "AM" && hour === 12) hour = 0;
    const end = new Date(start);
    end.setHours(hour, minute, 0, 0);
    if (end <= start) end.setDate(end.getDate() + 1);
    return end;
  }

  function getPracticeCalendarUrl(practice, team) {
    const start = parseGameStart(practice?.date, practice?.time);
    if (!start) return "";
    const end = getPracticeEnd(practice) || new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const params = new URLSearchParams();
    params.set("action", "TEMPLATE");
    params.set("text", getPracticeSummary(practice, team));
    params.set("dates", `${formatCalendarStamp(start)}/${formatCalendarStamp(end)}`);
    params.set("details", "Team practice");
    params.set("ctz", "Asia/Kolkata");
    if (practice?.location) params.set("location", practice.location);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function getEventIcs({ uid, summary, start, end, location, description }) {
    if (!start) return "";
    const stamp = date => formatCalendarStamp(date);
    const stampUtc = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const safeUid = String(uid || "event").replace(/[^A-Za-z0-9._-]/g, "-");
    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Christwood School//Athletics//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${safeUid}@christwood.edu.in`,
      `DTSTAMP:${stampUtc}`,
      `DTSTART;TZID=Asia/Kolkata:${stamp(start)}`,
      `DTEND;TZID=Asia/Kolkata:${stamp(end || new Date(start.getTime() + 2 * 60 * 60 * 1000))}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(location || "")}`,
      `DESCRIPTION:${escapeIcsText(description || "")}`,
      "END:VEVENT",
      "END:VCALENDAR"
    ].join("\r\n");
  }

  function getGameIcs(game, team) {
    const start = parseGameStart(game?.date, game?.time);
    if (!start) return "";
    return getEventIcs({
      uid: `game-${game.id}`,
      summary: getGameSummary(game, team),
      start,
      end: new Date(start.getTime() + 2 * 60 * 60 * 1000),
      location: game.location || "Christwood School",
      description: `${game.status || "Scheduled"}${game.level ? ` · ${game.level}` : ""}${game.homeAway ? ` · ${game.homeAway}` : ""}`
    });
  }

  function getPracticeIcs(practice, team) {
    const start = parseGameStart(practice?.date, practice?.time);
    if (!start) return "";
    return getEventIcs({
      uid: `practice-${practice.id}`,
      summary: getPracticeSummary(practice, team),
      start,
      end: getPracticeEnd(practice),
      location: practice.location || "Christwood School",
      description: "Team practice"
    });
  }

  function downloadIcs(filename, content) {
    if (!content) return false;
    const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename || "Christwood_Event.ics";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return true;
  }

  function getEventShareUrl(eventType, teamId, eventId) {
    const kind = eventType === "practice" ? "practice" : "game";
    return `${location.origin}${location.pathname}${location.search}#team/${encodeURIComponent(teamId)}/${kind}/${encodeURIComponent(eventId)}`;
  }

  function getGamesForDate(games, dateKey) {
    return (games || []).filter(game => game && game.date === dateKey);
  }

  function computeSeasonRecords(teams, games) {
    const totals = new Map();
    (games || []).forEach(game => {
      if (!game || game.status !== "Final") return;
      if (game.cswScore === null || game.cswScore === undefined || game.cswScore === "" ||
          game.oppScore === null || game.oppScore === undefined || game.oppScore === "") return;
      const cswScore = Number(game.cswScore);
      const oppScore = Number(game.oppScore);
      if (!Number.isFinite(cswScore) || !Number.isFinite(oppScore)) return;
      const record = totals.get(game.teamId) || { wins: 0, losses: 0, ties: 0 };
      if (cswScore > oppScore) record.wins += 1;
      else if (cswScore < oppScore) record.losses += 1;
      else record.ties += 1;
      totals.set(game.teamId, record);
    });

    return (teams || [])
      .filter(team => totals.has(team.id))
      .map(team => {
        const record = totals.get(team.id);
        const played = record.wins + record.losses + record.ties;
        const winPct = played === 0 ? 0 : (record.wins + record.ties * 0.5) / played;
        return {
          teamId: team.id,
          name: team.name,
          season: team.season,
          wins: record.wins,
          losses: record.losses,
          ties: record.ties,
          played,
          winPct,
          recordLabel: record.ties > 0
            ? `${record.wins}-${record.losses}-${record.ties}`
            : `${record.wins}-${record.losses}`
        };
      })
      .sort((a, b) => b.winPct - a.winPct || b.wins - a.wins || a.name.localeCompare(b.name));
  }

  function formatMonthLabel(year, month) {
    return `${MONTH_NAMES[month]} ${year}`;
  }

  function buildMonthMatrix(year, month, gamesByDate) {
    const firstOfMonth = new Date(year, month, 1, 12, 0, 0, 0);
    const startOffset = firstOfMonth.getDay();
    const daysInMonth = new Date(year, month + 1, 0, 12, 0, 0, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const byDate = gamesByDate || {};
    const weeks = [];
    let week = [];

    for (let index = 0; index < totalCells; index += 1) {
      const dayNumber = index - startOffset + 1;
      const inMonth = dayNumber >= 1 && dayNumber <= daysInMonth;
      const dateKey = inMonth ? toDateKey(new Date(year, month, dayNumber, 12, 0, 0, 0)) : "";
      week.push({
        inMonth,
        day: inMonth ? dayNumber : null,
        date: dateKey,
        games: inMonth ? (byDate[dateKey] || []) : []
      });
      if (week.length === 7) {
        weeks.push(week);
        week = [];
      }
    }

    return { year, month, label: formatMonthLabel(year, month), weeks };
  }

  function extractChatMediaPaths(value) {
    const paths = new Set();
    const text = String(value || "");
    const pattern = /chat-media\/([A-Za-z0-9._/-]+)/g;
    let match;
    while ((match = pattern.exec(text))) {
      const path = match[1].replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "");
      if (!path || path.split("/").some(part => part === "." || part === "..")) continue;
      paths.add(path);
    }
    return [...paths];
  }

  function filterOwnedChatMediaPaths(paths, userId, isAdmin = false) {
    const id = String(userId || "");
    return (paths || []).filter(path => {
      if (typeof path !== "string" || !path) return false;
      const parts = path.split("/");
      if (parts.some(part => part === "." || part === "..")) return false;
      return isAdmin || Boolean(id && parts[1] === id);
    });
  }

  function extractTeamPhotoPaths(photo) {
    const paths = new Set();
    const stored = String(photo?.storagePath || "").trim().replace(/^\/+/, "");
    if (stored) paths.add(stored);
    const url = String(photo?.url || "");
    const marker = "/storage/v1/object/public/team-photos/";
    const index = url.indexOf(marker);
    if (index >= 0) {
      try {
        const urlPath = decodeURIComponent(url.slice(index + marker.length).split(/[?#]/)[0]).replace(/^\/+/, "");
        if (urlPath) paths.add(urlPath);
      } catch {
        // Ignore public URLs that cannot be decoded.
      }
    }
    return [...paths];
  }

  function formatStorageBytes(value) {
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const amount = bytes / Math.pow(1024, exponent);
    return `${amount >= 10 || exponent === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[exponent]}`;
  }

  function getMissingOfficialSports(teams) {
    const names = (teams || []).map(team => String(team?.name || ""));
    return OFFICIAL_SPORTS
      .filter(sport => !names.some(name => sport.match.test(name)))
      .map(sport => `${sport.season}: ${sport.label}`);
  }

  global.PortalTools = {
    MONTH_NAMES,
    DAY_NAMES,
    SEASON_LABELS,
    OFFICIAL_SPORTS,
    formatSeason,
    parseDateOnly,
    toDateKey,
    hasAmPm,
    normalizeSeasonRolloverTime,
    normalizeSeasonRolloverSettings,
    selectScoreboardGames,
    parseGameStart,
    formatCalendarStamp,
    escapeIcsText,
    getGameSummary,
    getGoogleCalendarUrl,
    getGoogleMapsSearchUrl,
    getPracticeSummary,
    getPracticeEnd,
    getPracticeCalendarUrl,
    getEventIcs,
    getGameIcs,
    getPracticeIcs,
    downloadIcs,
    getEventShareUrl,
    getGamesForDate,
    computeSeasonRecords,
    formatMonthLabel,
    buildMonthMatrix,
    getMissingOfficialSports,
    extractChatMediaPaths,
    filterOwnedChatMediaPaths,
    extractTeamPhotoPaths,
    formatStorageBytes
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
