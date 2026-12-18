const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadGrowth() {
  const document = {
    readyState: "complete",
    querySelector() { return null; },
    getElementById() { return null; },
    addEventListener() {}
  };
  const context = vm.createContext({
    console,
    window: {},
    document,
    currentSession: null,
    state: { teams: [], games: [] },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    URL,
    Blob,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  });
  const source = fs.readFileSync(path.join(__dirname, "..", "js", "athletics-growth.js"), "utf8");
  vm.runInContext(source, context, { filename: "js/athletics-growth.js" });
  return context.window.AthleticsGrowth;
}

test("growth suite exposes all fourteen tools", () => {
  const growth = loadGrowth();
  assert.equal(growth.TOOLS.length, 14);
  assert.deepEqual(Array.from(growth.TOOLS, tool => tool.id), [
    "record-book", "scouting", "playing-time", "highlight-reels", "social-graphics",
    "sponsor-deliverables", "concessions", "facility-maintenance", "surveys",
    "trip-packets", "development-reports", "weather-automation",
    "faq", "kiosk"
  ]);
  assert.ok(growth.TOOLS.every(tool => tool.label && typeof tool.render === "function"));
});

test("weather thresholds produce alert, watch, and ok states", () => {
  const growth = loadGrowth();
  const policy = { heat_index_c: 40, lightning_km: 10, aqi: 150 };
  assert.equal(growth.weatherStatus({ heat: 41, aqi: 80 }, policy).status, "alert");
  assert.equal(growth.weatherStatus({ heat: 36, aqi: 80 }, policy).status, "watch");
  assert.equal(growth.weatherStatus({ heat: 28, aqi: 60 }, policy).status, "ok");
  assert.equal(growth.weatherStatus({ heat: 28, lightning: 5 }, policy).status, "alert");
});

test("playing time totals sum by athlete and sort highest first", () => {
  const growth = loadGrowth();
  const totals = growth.playingTimeTotals([
    { team_id: "t1", athlete_name: "Ava", minutes: 12.5 },
    { team_id: "t1", athlete_name: "Ava", minutes: 7.5 },
    { team_id: "t1", athlete_name: "Ben", minutes: 30 }
  ]);
  assert.equal(totals[0].name, "Ben");
  assert.equal(totals[0].minutes, 30);
  assert.equal(totals[1].name, "Ava");
  assert.equal(totals[1].minutes, 20);
});

test("survey questions normalize strings and objects", () => {
  const growth = loadGrowth();
  const questions = growth.normalizeSurveyQuestions([
    "How was the season?",
    { id: "coach", label: "Coach communication", type: "rating" },
    { label: "Choose one", type: "select", options: ["A", "B"] },
    { label: "" }
  ]);
  assert.equal(questions.length, 3);
  assert.equal(questions[0].type, "text");
  assert.equal(questions[1].id, "coach");
  assert.deepEqual(Array.from(questions[2].options), ["A", "B"]);
});

test("social graphic headlines and safe URLs", () => {
  const growth = loadGrowth();
  assert.equal(growth.socialGraphicHeadline({ type: "final", team: "Basketball", scoreUs: 55, scoreThem: 48 }), "Final: Basketball 55–48");
  assert.match(growth.socialGraphicHeadline({ type: "upcoming", team: "Football", opponent: "St. Joseph", homeAway: "Away" }), /Football at St\. Joseph/);
  assert.equal(growth.safeUrl("javascript:alert(1)"), "");
  assert.match(growth.safeUrl("https://example.com"), /^https:\/\/example\.com/);
  assert.equal(growth.money(12550), "$125.50");
});

test("growth migration is record-keeping only and public pages are wired", () => {
  const root = path.join(__dirname, "..");
  const migration = fs.readFileSync(path.join(root, "supabase", "migrations", "20261231200000_athletics_growth_suite.sql"), "utf8").toLowerCase();
  for (const term of ["stripe", "paypal", "payment intent", "card_number", "checkout session"]) {
    assert.ok(!migration.includes(term), `migration should not add ${term}`);
  }
  for (const term of ["get_csw_athletics_hub", "submit_csw_survey_response", "csw_highlight_reels", "csw_weather_policies"]) {
    assert.ok(migration.includes(term), `migration should include ${term}`);
  }
  assert.ok(!migration.includes("mentor"), "migration should not include the removed alumni mentor feature");
  assert.equal(fs.existsSync(path.join(root, "athletics-hub.html")), false, "separate athletics hub page should be removed");
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(index, /id="athletics-hub-section"/);
  assert.match(index, /athletics-hub-public\.js/);
  assert.match(index, /scoreboard\.html/);
  const hub = fs.readFileSync(path.join(root, "js", "athletics-hub-public.js"), "utf8");
  assert.match(hub, /get_csw_athletics_hub/);
  assert.match(hub, /submit_csw_survey_response/);
  assert.ok(!hub.toLowerCase().includes("mentor"), "public hub should not include the removed alumni mentor feature");
  const scoreboard = fs.readFileSync(path.join(root, "scoreboard.html"), "utf8");
  assert.match(scoreboard, /isKiosk/);
  assert.match(scoreboard, /kiosk=1|kiosk/);
  assert.match(scoreboard, /Barlow\+Condensed/);
});
