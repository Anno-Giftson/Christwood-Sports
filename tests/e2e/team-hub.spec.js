const { test, expect } = require("@playwright/test");

function dateOffset(days) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

const TEAM = {
  id: "t1",
  name: "Test Team",
  season: "Fall",
  coach: "Coach Rivera",
  record: "1-0",
  statLabels: [{ key: "goals", label: "Goals" }],
  roster: [{ name: "A Athlete", email: "athlete@example.com", grade: "10" }]
};
const GAMES = [
  { id: "past", teamId: "t1", date: dateOffset(-1), time: "4:00 PM", opponent: "Past Rival", homeAway: "Home", location: "Field", status: "Upcoming" },
  { id: "next", teamId: "t1", date: dateOffset(1), time: "4:00 PM", opponent: "Next Rival", homeAway: "Away", location: "Gym", status: "Upcoming" }
];
const PRACTICES = [{ id: "p1", teamId: "t1", date: dateOffset(2), time: "4:00 PM", location: "Main Field" }];
const PRIVATE_PAGE = {
  team: TEAM,
  intro: "Bring boots and water.",
  settings: { showRoster: true, showAnnouncements: true, showSchedule: true, showStats: true },
  roster: TEAM.roster,
  announcements: [{
    id: "a1",
    title: "Practice moved",
    body: "Practice moved to the main field.",
    pinned: true,
    postedByName: "Coach Rivera",
    publishedAt: "2026-12-22T10:00:00Z"
  }],
  practices: PRACTICES,
  games: GAMES,
  stats: [{ studentName: "A Athlete", stats: { goals: 2 } }],
  statLabels: [{ key: "goals", label: "Goals" }]
};

async function mockSupabase(page, { rpcError = false, tables = {} } = {}) {
  await page.route("**/rest/v1/**", route => {
    const table = new URL(route.request().url()).pathname.split("/").pop();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(tables[table] ?? [])
    });
  });
  await page.route("**/rest/v1/rpc/get_csw_student_team_page", route => route.fulfill({
    status: rpcError ? 403 : 200,
    contentType: "application/json",
    body: JSON.stringify(rpcError ? { message: "Student access required." } : PRIVATE_PAGE)
  }));
}

async function openTeamPage(page, session, options) {
  await mockSupabase(page, options);
  await page.goto("/index.html");
  await page.waitForFunction(() => typeof window.openSportPage === "function");
  await page.evaluate(({ team, games, practices, session }) => {
    currentSession = session;
    state.teams = [team];
    state.games = games;
    state.practices = practices;
    state.teamPhotos = [];
    state.teamForms = [];
    state.announcements = [];
    openSportPage(team.id, "overview");
  }, { team: TEAM, games: GAMES, practices: PRACTICES, session });
  await expect(page.locator("#sport-detail-view")).toBeVisible();
}

test("signed-in students see coach updates on the normal team page", async ({ page }) => {
  await openTeamPage(page, { role: "STUDENT", name: "A Athlete", email: "athlete@example.com" });

  await expect(page.locator("#sport-subtab-team")).toBeVisible();
  await expect(page.locator("#sport-overview-games")).toContainText("Next Rival");
  await expect(page.locator("#sport-overview-games")).not.toContainText("Past Rival");
  await expect(page.locator("#sport-private-overview-card")).toContainText("Bring boots and water.");
  await expect(page.locator("#sport-private-overview-card")).toContainText("Practice moved");

  await page.locator("#sport-subtab-team").click();
  await expect(page.locator("#sport-team-announcements")).toContainText("Practice moved");
  await expect(page.locator("#sport-team-next")).toContainText("Practice");
  await expect(page.locator("#sport-team-stats")).toContainText("Goals");
});

test("coaches fall back to their team tables when the student RPC is unavailable", async ({ page }) => {
  await openTeamPage(
    page,
    { role: "COACH", name: "Coach Rivera", email: "coach@example.com", teamId: "t1", assignedTeamIds: ["t1"] },
    {
      rpcError: true,
      tables: {
        csw_team_pages: { intro: "Bring boots and water.", show_roster: true, show_announcements: true, show_schedule: true, show_stats: true },
        csw_team_announcements: [{ id: "a1", title: "Practice moved", body: "Practice moved to the main field.", pinned: true, posted_by_name: "Coach Rivera", published_at: "2026-12-22T10:00:00Z" }],
        csw_player_stats: [{ student_name: "A Athlete", stats: { goals: 2 }, updated_at: "2026-12-22T10:00:00Z" }]
      }
    }
  );

  await expect(page.locator("#sport-subtab-team")).toBeVisible();
  await expect(page.locator("#sport-private-overview-card")).toContainText("Bring boots and water.");
  await page.locator("#sport-subtab-team").click();
  await expect(page.locator("#sport-team-announcements")).toContainText("Practice moved");
  await expect(page.locator("#sport-team-stats")).toContainText("Goals");
});

test("public visitors do not see the private Team Hub", async ({ page }) => {
  await openTeamPage(page, null);

  await expect(page.locator("#sport-subtab-team")).toBeHidden();
  await expect(page.locator("#sport-private-overview-card")).toBeHidden();
  await expect(page.locator("#sport-team-announcements")).not.toContainText("Practice moved");
});
