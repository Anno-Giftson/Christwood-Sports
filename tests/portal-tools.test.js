const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
require("../js/portal-tools.js");

const {
  OFFICIAL_SPORTS,
  hasAmPm,
  normalizeSeasonRolloverTime,
  normalizeSeasonRolloverSettings,
  selectScoreboardGames,
  parseGameStart,
  escapeIcsText,
  getGoogleCalendarUrl,
  getGoogleMapsSearchUrl,
  getPracticeCalendarUrl,
  computeSeasonRecords,
  buildMonthMatrix,
  getMissingOfficialSports,
  extractChatMediaPaths,
  filterOwnedChatMediaPaths,
  extractTeamPhotoPaths,
  formatStorageBytes,
  formatSeason
} = globalThis.PortalTools;

function appStateContext() {
  return vm.createContext({
    document: { title: "", addEventListener() {} },
    window: { location: { search: "" } }
  });
}

function loadDefaultTeams() {
  const source = fs.readFileSync(path.join(__dirname, "../js/app-state.js"), "utf8");
  const context = appStateContext();
  vm.runInContext(`${source}\n;globalThis.__defaultTeams = DEFAULT_TEAMS;`, context);
  return context.__defaultTeams;
}

function loadDefaultFamilyResources() {
  const source = fs.readFileSync(path.join(__dirname, "../js/app-state.js"), "utf8");
  const context = appStateContext();
  vm.runInContext(`${source}\n;globalThis.__familyResources = state.familyResources;`, context);
  return context.__familyResources;
}

const defaultTeams = loadDefaultTeams();
const defaultFamilyResources = loadDefaultFamilyResources();

test("default official quick links use HTTPS and have unique labels", () => {
  const links = defaultFamilyResources.officialLinks;
  assert.ok(Array.isArray(links));
  assert.ok(links.length > 0);
  assert.equal(new Set(links.map(link => link.label)).size, links.length);
  for (const link of links) {
    assert.ok(link.label);
    assert.match(link.url, /^https:\/\//);
  }
});

test("default family resources use Christwood links and no legacy fee text", () => {
  const serialized = JSON.stringify(defaultFamilyResources);
  assert.ok(defaultFamilyResources.officialLinks.some(link => /christwood\.edu\.in/.test(link.url)));
  assert.equal(/125|175|forcessports|charterschool/i.test(serialized), false);
});

test("the default catalog covers every sport listed on christwood.edu.in/activities", () => {
  assert.equal(OFFICIAL_SPORTS.length, 10);
  assert.deepEqual(getMissingOfficialSports(defaultTeams), []);
});

test("season labels map to the school's three-season calendar", () => {
  assert.equal(formatSeason("Fall"), "Season 1");
  assert.equal(formatSeason("Winter"), "Season 2");
  assert.equal(formatSeason("Spring"), "Season 3");
  assert.equal(formatSeason("Monsoon 2027"), "Monsoon 2027");
});

test("season rollover schedules keep valid month, day, and time values", () => {
  assert.equal(normalizeSeasonRolloverTime("7:05"), "07:05");
  assert.equal(normalizeSeasonRolloverTime("24:00"), "");
  assert.equal(normalizeSeasonRolloverTime("18:60"), "");
  assert.deepEqual(normalizeSeasonRolloverSettings({
    fall: { enabled: true, month: 12, day: 15, time: "18:30" },
    winter: { enabled: true, month: 13, day: 1, time: "18:30" },
    spring: { enabled: false, month: 4, day: 30, time: "7:05" },
    broken: null
  }), {
    fall: { enabled: true, month: 12, day: 15, time: "18:30" },
    spring: { enabled: false, month: 4, day: 30, time: "07:05" }
  });
});

test("default team IDs are unique and use a valid season", () => {
  const ids = defaultTeams.map(team => team.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const team of defaultTeams) {
    assert.ok(["Fall", "Winter", "Spring"].includes(team.season), team.id);
  }
});

test("maps links use the keyless Google Maps search URL", () => {
  const url = getGoogleMapsSearchUrl("Christwood School, No 23, Vengadamangalam Main Road, Ponmar, Chennai 600 048");
  assert.match(url, /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
  assert.match(url, /Christwood%20School/);
  assert.equal(/[?&]key=/.test(url), false);
  assert.equal(getGoogleMapsSearchUrl("   "), "");
});

test("calendar links use the keyless Google Calendar template URL", () => {
  const game = {
    date: "2026-12-08",
    time: "6:15 PM",
    homeAway: "Home",
    opponent: "Chennai Public School",
    location: "Christwood Sports Ground",
    status: "Upcoming"
  };
  const url = getGoogleCalendarUrl(game, { name: "Boys Basketball" });
  assert.match(url, /^https:\/\/calendar\.google\.com\/calendar\/render\?/);
  assert.match(url, /dates=20261208T181500%2F20261208T201500/);
  assert.match(url, /Boys\+Basketball\+vs\+Chennai\+Public\+School/);
  assert.match(url, /ctz=Asia%2FKolkata/);
  assert.equal(/[?&]key=/.test(url), false);
});

test("practice calendar links use the keyless Google Calendar template URL", () => {
  const practice = {
    date: "2026-12-08",
    time: "3:15 PM - 5:15 PM",
    location: "Christwood Sports Ground"
  };
  const url = getPracticeCalendarUrl(practice, { name: "Football - Boys" });
  assert.match(url, /^https:\/\/calendar\.google\.com\/calendar\/render\?/);
  assert.match(url, /dates=20261208T151500%2F20261208T171500/);
  assert.match(url, /Football/);
  assert.match(url, /practice/);
  assert.equal(/[?&]key=/.test(url), false);
});

test("ICS text escaping handles backslashes, separators, and newlines", () => {
  assert.equal(escapeIcsText("Christwood\\Sports; A,B\nC\r\nD"), "Christwood\\\\Sports\\; A\\,B\\nC\\nD");
  assert.equal(escapeIcsText(""), "");
  assert.equal(escapeIcsText(null), "");
  assert.equal(escapeIcsText(undefined), "");
});

test("event times require AM or PM", () => {
  assert.equal(hasAmPm("4:00 PM"), true);
  assert.equal(hasAmPm("4:00PM"), true);
  assert.equal(hasAmPm("3:15 PM - 5:15 PM"), true);
  assert.equal(hasAmPm("3:15 PM to 5:15 PM"), true);
  assert.equal(hasAmPm("4:00"), false);
  assert.equal(hasAmPm("3:15 PM - 5:15"), false);
  assert.equal(hasAmPm("PM"), false);
  assert.equal(hasAmPm(""), false);
});

test("scoreboard selects recent finals first, then next upcoming games", () => {
  const now = new Date("2026-12-08T12:00:00").getTime();
  const games = [
    { id: "old-final", date: "2026-12-01", time: "4:00 PM", status: "Final" },
    { id: "recent-final", date: "2026-12-07", time: "4:00 PM", status: "Final" },
    { id: "next-upcoming", date: "2026-12-09", time: "4:00 PM", status: "Upcoming" },
    { id: "later-upcoming", date: "2026-12-10", time: "4:00 PM", status: "Upcoming" },
    { id: "past-upcoming", date: "2026-12-01", time: "4:00 PM", status: "Upcoming" },
    { id: "cancelled", date: "2026-12-09", time: "4:00 PM", status: "Cancelled" }
  ];
  assert.deepEqual(
    selectScoreboardGames(games, 4, now).map(game => game.id),
    ["recent-final", "old-final", "next-upcoming", "later-upcoming"]
  );
  assert.deepEqual(
    selectScoreboardGames(games.filter(game => game.status !== "Final"), 4, now).map(game => game.id),
    ["next-upcoming", "later-upcoming"]
  );
});

test("game start parsing handles AM and PM", () => {
  assert.equal(parseGameStart("2026-12-08", "6:15 PM").getHours(), 18);
  assert.equal(parseGameStart("2026-12-08", "12:05 AM").getHours(), 0);
  assert.equal(parseGameStart("2026-12-08", "12:05 PM").getHours(), 12);
  assert.equal(parseGameStart("not-a-date", "6:15 PM"), null);
});

test("season records count wins, losses and ties from final games only", () => {
  const teams = [
    { id: "a", name: "Alpha", season: "Fall" },
    { id: "b", name: "Bravo", season: "Fall" },
    { id: "c", name: "Charlie", season: "Fall" }
  ];
  const games = [
    { teamId: "a", status: "Final", cswScore: 3, oppScore: 1 },
    { teamId: "a", status: "Final", cswScore: 2, oppScore: 2 },
    { teamId: "b", status: "Final", cswScore: 0, oppScore: 4 },
    { teamId: "c", status: "Upcoming", cswScore: null, oppScore: null },
    { teamId: "c", status: "Final", cswScore: null, oppScore: null }
  ];
  const records = computeSeasonRecords(teams, games);
  assert.deepEqual(records.map(record => record.teamId), ["a", "b"]);
  assert.equal(records[0].recordLabel, "1-0-1");
  assert.equal(records[0].winPct, 0.75);
  assert.equal(records[1].recordLabel, "0-1");
});

test("month matrix starts on Sunday and includes every day of the month", () => {
  const matrix = buildMonthMatrix(2026, 11, { "2026-12-08": [{ id: "g1" }] });
  assert.equal(matrix.label, "December 2026");
  for (const week of matrix.weeks) assert.equal(week.length, 7);
  const days = matrix.weeks.flat().filter(cell => cell.inMonth).map(cell => cell.day);
  assert.equal(days.length, 31);
  assert.equal(days[0], 1);
  assert.equal(days[30], 31);
  const gameDay = matrix.weeks.flat().find(cell => cell.date === "2026-12-08");
  assert.equal(gameDay.games.length, 1);
});

test("chat media path extraction handles tags and public URLs", () => {
  assert.deepEqual(
    extractChatMediaPaths("[MEDIA:image:chat-media/abc/def/photo.jpg]"),
    ["abc/def/photo.jpg"]
  );
  assert.deepEqual(
    extractChatMediaPaths("https://example.supabase.co/storage/v1/object/public/chat-media/abc/def/photo.jpg?token=1"),
    ["abc/def/photo.jpg"]
  );
  assert.deepEqual(
    extractChatMediaPaths("[MEDIA:video:chat-media/abc/def/clip.mp4] [MEDIA:video:chat-media/abc/def/clip.mp4]"),
    ["abc/def/clip.mp4"]
  );
  assert.deepEqual(extractChatMediaPaths("chat-media/../secret.txt"), []);
  assert.deepEqual(extractChatMediaPaths("no media here"), []);
});

test("owned chat media filtering keeps only the sender's files", () => {
  const paths = [
    "channel/user-a/photo.jpg",
    "channel/user-b/photo.jpg",
    "channel/user-a/../secret.txt",
    "channel/user-a/sub/clip.mp4"
  ];
  assert.deepEqual(filterOwnedChatMediaPaths(paths, "user-a"), [
    "channel/user-a/photo.jpg",
    "channel/user-a/sub/clip.mp4"
  ]);
  assert.deepEqual(filterOwnedChatMediaPaths(paths, "user-a", true), paths.filter(path => !path.includes("..")));
  assert.deepEqual(filterOwnedChatMediaPaths(paths, ""), []);
});

test("storage byte formatting stays readable", () => {
  assert.equal(formatStorageBytes(0), "0 B");
  assert.equal(formatStorageBytes(1024), "1.0 KB");
  assert.equal(formatStorageBytes(1536), "1.5 KB");
  assert.equal(formatStorageBytes(1048576), "1.0 MB");
  assert.equal(formatStorageBytes(10 * 1024 * 1024), "10 MB");
});

test("team photo path extraction keeps stored and public URL paths", () => {
  assert.deepEqual(extractTeamPhotoPaths({ storagePath: "team-a/1_photo.jpg" }), ["team-a/1_photo.jpg"]);
  assert.deepEqual(
    extractTeamPhotoPaths({ url: "https://example.supabase.co/storage/v1/object/public/team-photos/team-a/2_photo.jpg?token=1" }),
    ["team-a/2_photo.jpg"]
  );
  assert.deepEqual(
    extractTeamPhotoPaths({
      storagePath: "team-a/old.jpg",
      url: "https://example.supabase.co/storage/v1/object/public/team-photos/team-a/new.jpg"
    }),
    ["team-a/old.jpg", "team-a/new.jpg"]
  );
  assert.deepEqual(extractTeamPhotoPaths({ url: "not-a-team-photo" }), []);
  assert.deepEqual(
    extractTeamPhotoPaths({ url: "https://example.supabase.co/storage/v1/object/public/team-photos/team-a/clip.mp4#t=10" }),
    ["team-a/clip.mp4"]
  );
  assert.deepEqual(
    extractTeamPhotoPaths({ url: "https://example.supabase.co/storage/v1/object/public/team-photos/team-a/photo%20one.jpg?token=1#x" }),
    ["team-a/photo one.jpg"]
  );
});
