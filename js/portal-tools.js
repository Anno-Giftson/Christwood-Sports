(function (global) {
  "use strict";

  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  // Sports listed in the forcessports.com navigation, calendar, and standings
  // pages (checked 2026-12-03). Several site entries cover more than one app
  // program (for example, Swimming covers the boys and girls teams).
  const OFFICIAL_SPORTS = [
    { season: "Fall", label: "Football", match: /^football$/i },
    { season: "Fall", label: "Flag Football", match: /flag football/i },
    { season: "Fall", label: "Cheerleading", match: /cheerleading/i },
    { season: "Fall", label: "Cross Country", match: /cross country/i },
    { season: "Fall", label: "Field Hockey", match: /field hockey/i },
    { season: "Fall", label: "Soccer - Boys", match: /boys soccer/i },
    { season: "Fall", label: "Volleyball - Girls", match: /girls volleyball/i },
    { season: "Fall", label: "Marching Band", match: /marching band/i },
    { season: "Fall", label: "Fall Crew", match: /fall crew/i },
    { season: "Winter", label: "Basketball - Boys", match: /boys basketball/i },
    { season: "Winter", label: "Basketball - Girls", match: /girls basketball/i },
    { season: "Winter", label: "Unified Basketball", match: /unified basketball/i },
    { season: "Winter", label: "Dance", match: /dance/i },
    { season: "Winter", label: "Swimming", match: /swimming/i },
    { season: "Winter", label: "Track - Indoor", match: /indoor track/i },
    { season: "Winter", label: "Wrestling", match: /^wrestling$/i },
    { season: "Winter", label: "Wrestling - Girls", match: /girls wrestling/i },
    { season: "Spring", label: "Baseball", match: /^baseball$/i },
    { season: "Spring", label: "Spring Crew", match: /spring crew/i },
    { season: "Spring", label: "Golf", match: /golf/i },
    { season: "Spring", label: "Lacrosse-Boys", match: /boys lacrosse/i },
    { season: "Spring", label: "Lacrosse-Girls", match: /girls lacrosse/i },
    { season: "Spring", label: "Soccer - Girls", match: /girls soccer/i },
    { season: "Spring", label: "Softball", match: /softball/i },
    { season: "Spring", label: "Tennis - Boys", match: /boys tennis/i },
    { season: "Spring", label: "Tennis - Girls", match: /girls tennis/i },
    { season: "Spring", label: "Track & Field", match: /outdoor track/i },
    { season: "Spring", label: "Unified Track & Field", match: /unified track/i },
    { season: "Spring", label: "Volleyball - Boys", match: /boys volleyball/i }
  ];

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
    const teamName = team?.name || "Forces";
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
    params.set("ctz", "America/New_York");
    if (game?.location) params.set("location", game.location);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function getGoogleMapsSearchUrl(location) {
    const query = String(location || "").trim();
    if (!query) return "";
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  function getPracticeSummary(practice, team) {
    return `${team?.name || "Forces"} practice`;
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
    params.set("ctz", "America/New_York");
    if (practice?.location) params.set("location", practice.location);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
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
    OFFICIAL_SPORTS,
    parseDateOnly,
    toDateKey,
    parseGameStart,
    formatCalendarStamp,
    escapeIcsText,
    getGameSummary,
    getGoogleCalendarUrl,
    getGoogleMapsSearchUrl,
    getPracticeSummary,
    getPracticeEnd,
    getPracticeCalendarUrl,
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
