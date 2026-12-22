const { test, expect } = require("@playwright/test");

const FEED = {
  settings: {},
  recent: [
    {
      id: "final-1",
      team_id: "team-1",
      team_name: "Boys Football",
      opponent: "St. Joseph",
      game_date: "2026-12-20",
      game_time: "3:30 PM",
      location: "Football Field",
      home_away: "Home",
      score_us: 3,
      score_them: 1,
      status: "Final",
    },
  ],
  upcoming: [
    {
      id: "live-1",
      team_id: "team-1",
      team_name: "Boys Football",
      opponent: "Testing School",
      game_date: "2026-12-22",
      game_time: "12:00 PM",
      location: "Football Field",
      home_away: "Home",
      status: "Upcoming",
    },
  ],
  sponsors: [],
};

const PUBLIC_GAMES = [
  { id: "live-1", cswScore: 2, oppScore: 1, status: "Upcoming" },
  { id: "final-1", cswScore: 3, oppScore: 1, status: "Final" },
];

test.beforeEach(async ({ page }) => {
  await page.route("**/rest/v1/rpc/get_csw_public_scoreboard", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(FEED) })
  );
  await page.route("**/rest/v1/rpc/get_csw_public_games", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PUBLIC_GAMES) })
  );
});

test("shows live scores and opens a game scoreboard", async ({ page }) => {
  await page.goto("/scoreboard.html");

  const liveRow = page.locator("#upcoming-list .game");
  await expect(liveRow).toContainText("Testing School");
  await expect(liveRow.locator(".score")).toHaveText("2–1");
  await expect(liveRow.locator(".badge")).toHaveText("Live");

  await liveRow.click();
  const dialog = page.getByRole("dialog", { name: "Boys Football vs Testing School" });
  await expect(dialog).toBeVisible();
  await expect(page.locator("#game-modal-home-score")).toHaveText("2");
  await expect(page.locator("#game-modal-away-score")).toHaveText("1");
  await expect(page.locator("#game-modal-status")).toHaveText("Live");

  await page.getByRole("button", { name: "Close game scoreboard" }).click();
  await expect(dialog).toBeHidden();
});

test("opens a recent final from the scoreboard", async ({ page }) => {
  await page.goto("/scoreboard.html");

  const finalRow = page.locator("#recent-list .game");
  await expect(finalRow.locator(".score")).toHaveText("3–1");
  await finalRow.click();

  const dialog = page.getByRole("dialog", { name: "Boys Football vs St. Joseph" });
  await expect(dialog).toBeVisible();
  await expect(page.locator("#game-modal-status")).toHaveText("Final");
  await expect(page.locator("#game-modal-home-score")).toHaveText("3");
  await expect(page.locator("#game-modal-away-score")).toHaveText("1");
});
