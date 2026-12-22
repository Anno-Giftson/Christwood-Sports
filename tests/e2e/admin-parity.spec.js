const { test, expect } = require("@playwright/test");

const SESSION_KEY = "sb-abzaisrkoqexyxupxbzm-auth-token";
const USER = {
  id: "00000000-0000-0000-0000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "ad@christwood.edu.in",
  email_confirmed_at: "2026-12-01T10:00:00Z",
  phone: "",
  confirmed_at: "2026-12-01T10:00:00Z",
  last_sign_in_at: "2026-12-01T10:00:00Z",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  identities: [],
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};
const SESSION = {
  access_token: "test-access-token",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365,
  refresh_token: "test-refresh-token",
  user: USER,
};
const STATE = {
  payload: {
    teams: [
      { id: "fall-fb-b", name: "Boys Football", season: "Fall", coach: "Stabak", record: "2-1", roster: [{ name: "A", email: "a@example.com" }, { name: "B", email: "b@example.com" }] },
      { id: "win-bball-g", name: "Girls Basketball", season: "Winter", coach: "", record: "0-0", roster: [] },
    ],
    games: [],
    practices: [],
    announcements: [],
  },
};
const FIXTURES = {
  csw_profiles: { id: USER.id, full_name: "Test AD", email: USER.email, role: "AD", is_administrator: true, nurse_access: true },
  csw_forces_state: STATE,
};

// The active classic admin navigation. Keep this list in sync with
// ADMIN_NAV_GROUPS in js/admin-portal.js.
const TABS = [
  "today", "dashboard", "notifications",
  "students", "staff", "staffdirectory", "administration", "parents", "progress",
  "volunteers", "safety", "nurse", "compliance", "supervisor", "certifications",
  "alumni", "privacy",
  "teams", "sportpages", "rosters", "bigevents", "tryouts", "matchprep", "awards",
  "recruiting", "film",
  "games", "practices", "attendance", "gameday", "gamedaylive", "excusals",
  "operations", "safetyops", "gatepass", "officials",
  "news", "pages", "media", "photos", "forms",
  "opsdesk", "facilities", "archives", "schoolsettings", "access", "sis",
  "dataquality", "rollover", "analytics", "budget", "publictools", "reports",
];

test.describe("Classic admin tab parity", () => {
  test.setTimeout(360_000);

  test("every classic admin tab renders in pane mode", async ({ page }) => {
    await page.addInitScript(
      ({ key, session }) => {
        localStorage.setItem(key, JSON.stringify(session));
        localStorage.setItem("christwood_session_v4", JSON.stringify({
          id: session.user.id,
          role: "AD",
          name: "Test AD",
          email: session.user.email,
          assignedTeamIds: [],
          nurseAccess: true,
        }));
        localStorage.setItem(`csw_role_tutorial_seen_v1_AD_${session.user.id}`, "true");
        localStorage.setItem(`csw_whats_new_seen:2026-12-10:${session.user.id}`, "1");
      },
      { key: SESSION_KEY, session: SESSION }
    );

    await page.route("**/rest/v1/**", (route) => {
      const url = new URL(route.request().url());
      const table = url.pathname.split("/").pop();
      const wantsObject = String(route.request().headers().accept || "").includes("object+json");
      let body = FIXTURES[table] ?? [];
      if (wantsObject && table === "csw_profiles") body = FIXTURES.csw_profiles;
      else if (table === "csw_profiles") body = [FIXTURES.csw_profiles];
      if (wantsObject && table === "csw_sis_sync_settings") body = { id: true, provider: "csv" };
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: {
          "content-range": Array.isArray(body) && body.length ? `0-${body.length - 1}/${body.length}` : "*/0",
        },
        body: JSON.stringify(body),
      });
    });
    await page.route("**/auth/v1/**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(USER) })
    );

    const failures = [];
    for (const tab of TABS) {
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`/index.html?pane=1&adminTab=${tab}`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(
        () => typeof window.switchMainView === "function" && typeof window.switchAdminTab === "function",
        null,
        { timeout: 20_000 }
      );
      await page.evaluate((nextTab) => {
        window.switchMainView("admin", true);
        window.switchAdminTab(nextTab, { scroll: false, persist: false });
      }, tab);
      try {
        await expect(page.locator(`#admin-panel-${tab}`)).toBeVisible({ timeout: 12_000 });
      } catch {
        failures.push(`${tab}: panel did not become visible`);
      }
      if (errors.length) failures.push(`${tab}: ${errors.slice(0, 2).join(" | ")}`);
      page.removeAllListeners("pageerror");
    }

    expect(failures).toEqual([]);
  });
});
