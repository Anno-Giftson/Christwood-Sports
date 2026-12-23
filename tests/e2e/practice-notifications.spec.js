const { test, expect } = require("@playwright/test");

test("adding a practice sends a team schedule alert", async ({ page }) => {
  await page.route("**/rest/v1/**", route => {
    const url = new URL(route.request().url());
    const table = url.pathname.split("/").pop();
    const body = route.request().method() === "POST" && table === "csw_practices"
      ? { id: "p-new", team_id: "t1", practice_date: "2026-12-30", practice_time: "4:00 PM - 6:00 PM", location: "Main Field" }
      : [];
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });

  await page.goto("/index.html");
  await page.waitForFunction(() => typeof window.addPracticeSession === "function");

  await page.evaluate(() => {
    currentSession = { id: "ad-test", role: "AD", name: "Test AD", email: "ad@example.com" };
    state.teams = [{ id: "t1", name: "Test Team", season: "Fall", roster: [] }];
    state.games = [];
    state.practices = [];
    getFacilityConflicts = () => [];
    confirmFacilityConflicts = async () => true;
    window.sendPushNotification = payload => {
      window.__practicePush = payload;
      return Promise.resolve({});
    };
    const teamSelect = document.getElementById("prac-team-select");
    teamSelect.innerHTML = `<option value="t1">Test Team</option>`;
    teamSelect.value = "t1";
    document.getElementById("prac-date").value = "2026-12-30";
    document.getElementById("prac-time").value = "4:00 PM - 6:00 PM";
    document.getElementById("prac-location").value = "Main Field";
    return addPracticeSession({ preventDefault() {}, target: { reset() {} } });
  });

  await page.waitForFunction(() => Boolean(window.__practicePush));
  const push = await page.evaluate(() => window.__practicePush);
  expect(push).toMatchObject({
    type: "game",
    teamId: "t1",
    teamName: "Test Team",
    opponent: "Practice",
    date: "2026-12-30",
    time: "4:00 PM - 6:00 PM",
    location: "Main Field",
    status: "Practice scheduled"
  });
});
