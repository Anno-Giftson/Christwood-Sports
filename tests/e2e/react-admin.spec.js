const { test, expect } = require("@playwright/test");
const fs = require("node:fs");

const SESSION_KEY = "sb-abzaisrkoqexyxupxbzm-auth-token";
const CLASSIC_SESSION_KEY = "christwood_session_v4";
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
      { id: "fall-fb-b", name: "Boys Football", season: "Fall", coach: "Stabak", record: "2-1", roster: [{ name: "A" }, { name: "B" }] },
      { id: "win-bball-g", name: "Girls Basketball", season: "Winter", coach: "", record: "0-0", roster: [{ name: "A" }] },
    ],
    games: [
      {
        id: "g1",
        teamId: "fall-fb-b",
        date: "2026-12-20",
        time: "3:30 PM",
        opponent: "St. Joseph",
        homeAway: "Home",
        location: "CSW Main Field",
        status: "Scheduled",
      },
    ],
    practices: [
      { id: "p1", teamId: "win-bball-g", date: "2026-12-21", time: "4:00 PM", location: "Main Gym", title: "Team practice" },
    ],
    urgentAlert: { title: "Weather watch", message: "Afternoon practice may move indoors if lightning is detected." },
    announcements: [{ id: "a1", title: "Winter sign-ups open", body: "Basketball and volleyball registration closes Friday.", date: "2026-12-18" }],
  },
};
const FIXTURES = {
  csw_profiles: { id: USER.id, full_name: "Test AD", email: USER.email, role: "AD", is_administrator: true, avatar_url: "/christwood-logo-192.png" },
  csw_user_preferences: { ui_preferences: { navGroupMode: "collapsed" } },
  get_csw_public_games: [
    {
      id: "g1",
      teamId: "fall-fb-b",
      date: "2026-12-20",
      time: "3:30 PM",
      opponent: "St. Joseph",
      homeAway: "Home",
      location: "CSW Main Field",
      status: "Upcoming",
      cswScore: null,
      oppScore: null,
    },
  ],
  csw_forces_state: STATE,
  csw_athlete_eligibility: [
    { id: "e1", student_name: "Ananya Rao", student_email: "ananya@example.com", team_id: "fall-fb-b", physical_status: "Pending", media_consent: false },
    { id: "e2", student_name: "Ravi Kumar", student_email: "ravi@example.com", team_id: "win-bball-g", physical_status: "Current", media_consent: true },
  ],
  csw_travel_consents: [{ id: "t1", student_email: "ravi@example.com", status: "approved" }],
  csw_volunteer_signups: [
    { id: "v1", name: "Meera Iyer", email: "meera@example.com", hours: 4.5, status: "approved", event_title: "Home game gate", event_date: "2026-11-01", role: "Gate volunteer" },
    { id: "v2", name: "Meera Iyer", email: "meera@example.com", hours: 3, status: "approved", event_title: "Senior night", event_date: "2026-11-15", role: "Check-in" },
    { id: "v3", name: "Arjun Das", email: "arjun@example.com", hours: 2, status: "pending", event_title: "Winter tournament", event_date: "2026-12-01", role: "Score table" },
  ],
  csw_big_events: [{ id: "b1", title: "Winter Tournament", event_date: "2026-12-01" }],
  csw_team_form_submissions: [{ id: "f1", status: "submitted", team_id: "fall-fb-b" }],
  csw_injury_reports: [{ id: "i1", athlete_name: "Ananya Rao", team_id: "fall-fb-b", status: "open", date: "2026-12-01", notes: "Ankle" }],
  csw_awards: [],
  csw_budgets: [{ id: "b1", name: "Winter sports" }],
  csw_budget_entries: [{ id: "be1", amount: 25000 }],
  csw_practice_attendance: [],
  csw_game_attendance: [],
};

async function signIn(page) {
  await page.addInitScript(
    ({ key, session }) => localStorage.setItem(key, JSON.stringify(session)),
    { key: SESSION_KEY, session: SESSION }
  );
}

async function signInClassic(page) {
  await page.addInitScript(
    ({ key, userId, email }) => localStorage.setItem(key, JSON.stringify({
      id: userId,
      role: "AD",
      name: "Test AD",
      email,
      assignedTeamIds: [],
      avatarUrl: "",
      mustChangePassword: false,
    })),
    { key: CLASSIC_SESSION_KEY, userId: USER.id, email: USER.email }
  );
}

async function mockSupabase(page) {
  await page.route("**/rest/v1/**", (route) => {
    const url = new URL(route.request().url());
    const table = url.pathname.split("/").pop();
    let body = FIXTURES[table] ?? [];
    if (table === "csw_profiles" || table === "csw_forces_state") body = body;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
}

async function openGroup(page, label) {
  const toggle = page.getByRole("button", { name: new RegExp(`^${label}`) }).first();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

function watchErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

test.describe("React admin shell", () => {
  test("renders the staff login without console errors", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/react-admin/");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByRole("link", { name: /Back to the public portal/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("renders the staff avatar from the profile", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    const avatar = page.locator(".user-chip .avatar img");
    await expect(avatar).toHaveAttribute("src", "/christwood-logo-192.png");
    await expect(avatar).toBeVisible();
    await expect.poll(() => avatar.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  });

  test("refreshes the avatar after a classic settings update", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    const avatar = page.locator(".user-chip .avatar img");
    await expect(avatar).toHaveAttribute("src", "/christwood-logo-192.png");
    const previous = FIXTURES.csw_profiles.avatar_url;
    FIXTURES.csw_profiles.avatar_url = "/christwood-logo.png";
    try {
      await page.evaluate(() => window.postMessage({ type: "csw-profile-updated" }, window.location.origin));
      await expect(avatar).toHaveAttribute("src", "/christwood-logo.png");
    } finally {
      FIXTURES.csw_profiles.avatar_url = previous;
    }
  });

  test("starts sidebar section headings collapsed", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    const overview = page.getByRole("button", { name: /^Overview/ }).first();
    await expect(overview).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#nav-group-overview")).not.toHaveClass(/open/);

    await overview.click();
    await expect(overview).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#nav-group-overview")).toHaveClass(/open/);
    await expect(page.getByRole("button", { name: "Dashboard" })).toBeVisible();
  });

  test("loads the compatibility shell entry without the classic portal", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/react-admin/shell.html");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Back to the public portal/ })).toBeVisible();
    await expect(page.getByText("Skip to main content")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("loads the live admin tabs after authentication", async ({ page }) => {
    const errors = watchErrors(page);
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    await expect(page.getByRole("heading", { name: "Today at Christwood Athletics" })).toBeVisible();
    await expect(page.getByText("Weather watch")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Coach TBD");
    await expect(page.locator(".stat", { hasText: "Athletes on rosters" }).locator("strong")).toHaveText("2");

    await page.getByRole("button", { name: /Reports/ }).first().click();
    await expect(page.locator(".topbar-title h1")).toHaveText("Reports");
    await expect(page.getByText("Participation snapshot")).toBeVisible();
    await expect(page.getByText("Unassigned")).toBeVisible();

    await page.getByRole("button", { name: /Consent/ }).first().click();
    await expect(page.locator(".topbar-title h1")).toHaveText("Consent");
    await expect(page.getByText("Ananya Rao")).toBeVisible();
    await expect(page.getByText("Withheld", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: /Volunteer proof/ }).first().click();
    await expect(page.locator(".topbar-title h1")).toHaveText("Volunteer proof");
    await expect(page.getByText("Meera Iyer").first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("exposes the classic volunteers module in the new shell", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    await openGroup(page, "People");
    await page.getByRole("button", { name: /Volunteers & Transport/ }).click();
    await expect(page.locator(".topbar-title h1")).toHaveText("Volunteers & Transport");
    await expect(page.locator(".bridge-frame iframe")).toHaveAttribute("src", /adminTab=volunteers/);
  });

  test("downloads the season CSV and volunteer PDF", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");
    await page.getByRole("button", { name: /Reports/ }).first().click();

    const csvDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download season report/ }).click();
    const csv = await csvDownload;
    expect(csv.suggestedFilename()).toMatch(/christwood-season-report-.*\.csv$/);
    const csvText = fs.readFileSync(await csv.path(), "utf8");
    expect(csvText).toContain("Christwood Athletics Season Report");
    expect(csvText).toContain("Boys Football");

    await page.getByRole("button", { name: /Volunteer proof/ }).first().click();
    const pdfDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download PDF/ }).click();
    const pdf = await pdfDownload;
    expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
    const bytes = fs.readFileSync(await pdf.path());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  });

  test("opens personal settings from the shell", async ({ page }) => {
    const errors = watchErrors(page);
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    await page.getByRole("button", { name: "My settings" }).click();
    await expect(page.getByRole("dialog", { name: "My settings" })).toBeVisible();
    const frame = page.frameLocator('iframe[title="My settings"]');
    await expect(frame.locator("#personal-settings-modal")).toBeVisible({ timeout: 15_000 });
    await expect(frame.getByRole("heading", { name: "Personal Settings" })).toBeVisible();
    const navGroupMode = frame.locator("#af-nav-group-mode");
    await expect(navGroupMode).toHaveValue("collapsed");
    await navGroupMode.selectOption("expanded");

    await page.getByRole("button", { name: "Close my settings" }).click();
    await expect(page.getByRole("dialog", { name: "My settings" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^People/ }).first()).toHaveAttribute("aria-expanded", "true");
    expect(errors).toEqual([]);
  });

  test("shows classic admin shortcuts and opens the workspace view", async ({ page }) => {
    const errors = watchErrors(page);
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    const shortcuts = page.getByRole("group", { name: "Admin shortcuts" });
    await expect(shortcuts.getByRole("button", { name: "Growth Suite" })).toBeVisible();
    await expect(shortcuts.getByRole("button", { name: "Preview as" })).toBeVisible();
    await expect(shortcuts.getByRole("button", { name: "View", exact: true })).toBeVisible();
    await expect(shortcuts.getByRole("button", { name: "Open Team Chat" })).toBeVisible();
    await expect(shortcuts.getByRole("button", { name: "AD Guide" })).toBeVisible();

    await shortcuts.getByRole("button", { name: "View", exact: true }).click();
    const viewDialog = page.getByRole("dialog", { name: "Command Center View" });
    await expect(viewDialog).toBeVisible();
    await expect(viewDialog.getByRole("heading", { name: "Command Center View" })).toBeVisible();
    await expect(page.locator('iframe[title="Command Center View"]')).toHaveCount(0);

    await page.getByRole("button", { name: "Close Command Center View" }).click();
    await expect(viewDialog).toHaveCount(0);

    await shortcuts.getByRole("button", { name: "Growth Suite" }).click();
    const growthFrame = page.frameLocator('iframe[title="Growth Suite"]');
    await expect(growthFrame.locator("#athletics-growth-modal")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Close Growth Suite" }).click();
    await expect(page.getByRole("dialog", { name: "Growth Suite" })).toHaveCount(0);

    await shortcuts.getByRole("button", { name: "Preview as" }).click();
    const previewDialog = page.getByRole("dialog", { name: "Preview as" });
    await expect(previewDialog).toBeVisible();
    await expect(page.locator('iframe[title="Preview as"]')).toHaveCount(0);
    await expect(previewDialog.getByLabel("Sport")).not.toHaveValue("");
    await previewDialog.getByRole("button", { name: "Start preview" }).click();
    await page.waitForURL(/previewRole=COACH/);
    await expect(page.locator('iframe[title="Preview as"]')).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Admin navigation" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Read-only preview")).toBeVisible();
    await page.getByRole("button", { name: /^People/ }).first().click();
    await page.getByRole("button", { name: /Volunteers & Transport/ }).click();
    const bridgeFrame = page.frameLocator(".bridge-frame iframe");
    await expect(bridgeFrame.getByText("No volunteer events posted.")).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => bridgeFrame.locator("body").evaluate(() => Boolean(window.cswPreviewActive?.()))).toBe(true);
    await expect(page.locator(".bridge-frame iframe")).toHaveAttribute("src", /previewRole=COACH/);
    await page.getByRole("button", { name: "Exit preview" }).first().click();
    await page.waitForURL(/\/react-admin\/(#today)?$/);
    await expect(shortcuts.getByRole("button", { name: "Preview as" })).toBeVisible();

    await shortcuts.getByRole("button", { name: "Open Team Chat" }).click();
    const chatFrame = page.frameLocator('iframe[title="Team Chat"]');
    await expect(chatFrame.locator("#team-chat-view")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Close Team Chat" }).click();
    await expect(page.getByRole("dialog", { name: "Team Chat" })).toHaveCount(0);

    await shortcuts.getByRole("button", { name: "AD Guide" }).click();
    const guideFrame = page.frameLocator('iframe[title="AD Guide"]');
    await expect(guideFrame.locator("#feature-guide-view")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Close AD Guide" }).click();
    await expect(page.getByRole("dialog", { name: "AD Guide" })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("switches command center layouts and keeps browser tabs working", async ({ page }) => {
    const errors = watchErrors(page);
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    const viewDialog = page.getByRole("dialog", { name: "Command Center View" });
    await page.getByRole("button", { name: "View", exact: true }).click();
    await viewDialog.getByRole("button", { name: /Browser tabs/ }).click();
    await page.getByRole("button", { name: "Close Command Center View" }).click();

    await expect(page.locator(".shell")).toHaveClass(/view-browser/);
    const browserBar = page.locator(".browser-bar");
    await expect(browserBar).toBeVisible();
    await expect(browserBar.getByRole("tab", { name: "Today" })).toBeVisible();

    await browserBar.getByRole("button", { name: "New tab" }).click();
    await expect(browserBar.getByRole("tab", { name: "New tab" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "New tab", level: 2 })).toBeVisible();
    await page.getByLabel("Search pages for the new tab").fill("reports");
    await page.locator(".newtab-card .launchpad-card", { hasText: "Reports" }).click();
    await expect(browserBar.getByRole("tab", { name: "Reports" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();

    await browserBar.getByRole("button", { name: "Split view" }).click();
    await expect(page.locator(".browser-split")).toBeVisible();
    await expect(page.getByLabel("Reports pane")).toBeVisible();
    await expect(page.getByLabel("Today pane")).toBeVisible();
    await page.getByLabel("Right").selectOption("consent");
    await expect(page.getByLabel("Consent pane")).toBeVisible();
    await page.getByRole("button", { name: "Exit split" }).click();
    await expect(page.locator(".browser-split")).toHaveCount(0);

    await browserBar.getByRole("tab", { name: "Today" }).click();
    await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "View", exact: true }).click();
    await viewDialog.getByRole("button", { name: /Focus/ }).click();
    await page.getByRole("button", { name: "Close Command Center View" }).click();
    await expect(page.locator(".shell")).toHaveClass(/view-focus/);
    await expect(page.getByRole("complementary", { name: "Admin navigation" })).toBeHidden();

    await page.getByRole("button", { name: "View", exact: true }).click();
    await viewDialog.getByRole("button", { name: /Launchpad/ }).click();
    await page.getByRole("button", { name: "Close Command Center View" }).click();
    await expect(page.locator(".shell")).toHaveClass(/view-launchpad/);
    await expect(page.getByRole("heading", { name: "Open a section" })).toBeVisible();
    await page.locator(".launchpad-card", { hasText: "Today" }).first().click();
    await expect(page.locator(".shell")).toHaveClass(/view-classic/);
    await expect(page.getByRole("complementary", { name: "Admin navigation" })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("keeps the selected layout when opening classic modules", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    const viewDialog = page.getByRole("dialog", { name: "Command Center View" });
    await page.getByRole("button", { name: "View", exact: true }).click();
    await viewDialog.getByRole("button", { name: /Browser tabs/ }).click();
    await page.getByRole("button", { name: "Close Command Center View" }).click();
    await expect(page.locator(".shell")).toHaveClass(/view-browser/);

    const browserBar = page.locator(".browser-bar");
    await browserBar.locator(".browser-new-tab").click();
    await page.getByLabel("Search pages for the new tab").fill("student directory");
    await page.locator(".newtab-card .launchpad-card", { hasText: "Student Directory" }).click();
    await expect(page.locator(".bridge-frame iframe")).toHaveAttribute("src", /adminTab=students/);
    await expect(page.locator(".shell")).toHaveClass(/view-browser/);
    await expect(browserBar).toBeVisible();

    await page.getByRole("button", { name: "Growth Suite" }).click();
    await expect(page.getByRole("dialog", { name: "Growth Suite" })).toBeVisible();
    await page.getByRole("button", { name: "Close Growth Suite" }).click();
    await expect(page.locator(".shell")).toHaveClass(/view-browser/);
    await expect(browserBar).toBeVisible();
  });

  test("forwards classic toasts into the shell", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");
    await openGroup(page, "Schedule & Game Day");
    await page.getByRole("button", { name: /Games & Contests/ }).click();

    const frame = page.frameLocator(".bridge-frame iframe");
    await expect(frame.locator("#admin-panel-games")).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(() => frame.locator("body").evaluate(() => window.__cswToastBridge === true), { timeout: 15_000 })
      .toBe(true);

    await frame.locator("body").evaluate(() => window.showToast("Contest added to schedule!", "success"));
    await expect(page.locator(".shell-toast", { hasText: "Contest added to schedule!" })).toBeVisible();
  });

  test("expands a classic modal to cover the whole shell", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");
    await openGroup(page, "Schedule & Game Day");
    await page.getByRole("button", { name: /Games & Contests/ }).click();

    const frame = page.frameLocator(".bridge-frame iframe");
    await expect(frame.locator("#admin-panel-games")).toBeVisible({ timeout: 15_000 });
    await frame.getByRole("button", { name: "Edit" }).first().click();
    await expect(frame.locator("#edit-game-modal")).toBeVisible();

    const iframe = page.locator(".bridge-frame iframe");
    await expect(iframe).toHaveClass(/is-modal/);
    const box = await iframe.boundingBox();
    expect(box.x).toBeLessThan(2);
    expect(box.y).toBeLessThan(2);
    expect(box.width).toBeGreaterThan(1260);
    expect(box.height).toBeGreaterThan(880);

    await frame.getByRole("button", { name: "Close", exact: true }).click();
    await expect(iframe).not.toHaveClass(/is-modal/);
  });

  test("keeps classic modules inside the React shell", async ({ page }) => {
    await signIn(page);
    await signInClassic(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");
    await openGroup(page, "Schedule & Game Day");
    await page.getByRole("button", { name: /Games & Contests/ }).click();

    await expect(page.getByRole("link", { name: "Open full screen" })).toHaveCount(0);
    expect(new URL(page.url()).pathname).toContain("/react-admin/");
    await expect(page.frameLocator(".bridge-frame iframe").locator("#admin-panel-games")).toBeVisible({ timeout: 15_000 });
  });

  test("keeps multiple New tabs and supports drag-to-split", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    await page.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("dialog", { name: "Command Center View" }).getByRole("button", { name: /Browser tabs/ }).click();
    await page.getByRole("button", { name: "Close Command Center View" }).click();

    const browserBar = page.locator(".browser-bar");
    await browserBar.locator(".browser-new-tab").click();
    await browserBar.locator(".browser-new-tab").click();
    await expect(browserBar.getByRole("tab", { name: "New tab" })).toHaveCount(2);

    const activePage = page.locator(".browser-page.is-active");
    await activePage.getByLabel("Search pages for the new tab").fill("reports");
    await activePage.locator(".newtab-card .launchpad-card", { hasText: "Reports" }).click();
    await expect(browserBar.getByRole("tab", { name: "Reports" })).toBeVisible();
    await expect(browserBar.getByRole("tab", { name: "New tab" })).toHaveCount(1);

    async function dragTabToSide(name, side) {
      const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
      await browserBar.getByRole("tab", { name }).dispatchEvent("dragstart", { dataTransfer });
      await expect(page.locator(".tab-dropzones")).toBeVisible();
      const zone = page.locator(`.tab-dropzone-${side}`);
      await zone.dispatchEvent("dragover", { dataTransfer });
      await zone.dispatchEvent("drop", { dataTransfer });
      await expect(page.locator(".tab-dropzones")).toHaveCount(0);
    }

    await dragTabToSide("Today", "right");
    await expect(page.locator(".browser-split")).toBeVisible();
    await expect(page.getByLabel("Reports pane")).toBeVisible();
    await expect(page.getByLabel("Today pane")).toBeVisible();

    const divider = page.getByRole("separator", { name: "Resize split panes" });
    const dividerBox = await divider.boundingBox();
    const dividerY = dividerBox.y + 40;
    await page.mouse.move(dividerBox.x + dividerBox.width / 2, dividerY);
    await page.mouse.down();
    await page.mouse.move(dividerBox.x + 180, dividerY, { steps: 5 });
    await page.mouse.up();
    const draggedPercent = Number(await divider.getAttribute("aria-valuenow"));
    expect(draggedPercent).toBeGreaterThan(50);
    await divider.focus();
    await page.keyboard.press("ArrowLeft");
    expect(Number(await divider.getAttribute("aria-valuenow"))).toBeLessThan(draggedPercent);

    await dragTabToSide("New tab", "left");
    await expect(page.getByLabel("New tab pane")).toBeVisible();
    await expect(page.getByLabel("Reports pane")).toBeVisible();

    await dragTabToSide("Today", "left");
    await expect(page.getByLabel("Today pane")).toBeVisible();
    await expect(page.getByLabel("New tab pane")).toBeVisible();
  });

  test("fits a mobile viewport without horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/");

    await expect(page.getByRole("heading", { name: "Today at Christwood Athletics" })).toBeVisible();
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(overflows).toBe(false);

    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("button", { name: /Reports/ }).first()).toBeVisible();
  });
});

test.describe("Admin entry routing", () => {
  test("public admin buttons open the React shell", async ({ page }) => {
    await signIn(page);
    await signInClassic(page);
    await mockSupabase(page);
    await page.addInitScript(({ userId }) => {
      localStorage.setItem(`csw_whats_new_seen:2026-12-10:${userId}`, "1");
    }, { userId: USER.id });
    await page.goto("/");
    await expect(page.locator("#nav-admin-btn")).toBeVisible();
    const skipTutorial = page.locator("#role-tutorial-skip");
    if (await skipTutorial.isVisible().catch(() => false)) await skipTutorial.click();
    await page.locator("#nav-admin-btn").click();
    await expect(page).toHaveURL(/#view\/admin/);
    const frame = page.frameLocator("#react-admin-frame");
    await expect(frame.getByRole("heading", { name: "Today at Christwood Athletics" })).toBeVisible();
    const header = page.locator("body > header");
    await expect(header).toBeVisible();
    const headerBox = await header.boundingBox();
    const frameBox = await page.locator("#react-admin-frame").boundingBox();
    expect(frameBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 2);
    await frame.getByRole("button", { name: /Reports/ }).first().click();
    await expect(frame.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
    await frame.getByRole("button", { name: "Public site" }).click();
    await expect(page.locator("#public-view")).toBeVisible();
    await expect(page.locator("#admin-view")).toHaveClass(/hidden/);
    await page.locator("#nav-admin-btn").click();
    await expect(frame.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
    await expect(page).toHaveURL(/adminTab=reports/);
  });

  test("coach preview exits inside the embedded shell", async ({ page }) => {
    await signIn(page);
    await signInClassic(page);
    await mockSupabase(page);
    await page.goto("/");
    await expect(page.locator("#nav-admin-btn")).toBeVisible();
    const skipTutorial = page.locator("#role-tutorial-skip");
    if (await skipTutorial.isVisible().catch(() => false)) await skipTutorial.click();
    await page.waitForTimeout(3500);
    const whatsNewClose = page.locator("#whats-new-modal [data-whats-new-close]").first();
    if (await whatsNewClose.isVisible().catch(() => false)) await whatsNewClose.click();
    await page.locator("#nav-admin-btn").click();

    const frame = page.frameLocator("#react-admin-frame");
    await frame.getByRole("button", { name: "Preview as" }).click();
    await frame.getByRole("dialog", { name: "Preview as" }).getByRole("button", { name: "Start preview" }).click();
    await expect(frame.locator(".preview-shell-banner")).toBeVisible({ timeout: 15_000 });
    await frame.getByRole("button", { name: "Command Center View" }).click();
    const previewViewDialog = frame.getByRole("dialog", { name: "Command Center View" });
    await previewViewDialog.getByRole("button", { name: /Browser tabs/ }).click();
    await frame.getByRole("button", { name: "Close Command Center View" }).click();
    await expect(frame.locator(".shell")).toHaveClass(/view-browser/);
    for (const target of [page, frame]) {
      const closeWhatsNew = target.locator("[data-whats-new-close]").first();
      if (await closeWhatsNew.isVisible().catch(() => false)) await closeWhatsNew.click();
    }

    await frame.locator(".browser-bar .browser-new-tab").click();
    await frame.getByLabel("Search pages for the new tab").fill("student directory");
    await frame.locator(".newtab-card .launchpad-card", { hasText: "Student Directory" }).click();
    await expect(frame.locator(".bridge-frame iframe")).toHaveAttribute("src", /adminTab=students/);
    await expect(frame.locator(".shell")).toHaveClass(/view-browser/);

    await frame.getByRole("button", { name: "Exit preview" }).first().click();
    await expect(frame.locator(".preview-shell-banner")).toHaveCount(0, { timeout: 15_000 });
    await expect(frame.getByRole("button", { name: "Preview as" })).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/#view\/admin/);
  });

  test("sport page manage opens the matching React team editor", async ({ page }) => {
    await signIn(page);
    await signInClassic(page);
    await mockSupabase(page);
    await page.goto("/#team/fall-fb-b");
    await expect(page.locator("#sport-page-title")).toHaveText("Boys Football");
    const skipTutorial = page.locator("#role-tutorial-skip");
    if (await skipTutorial.isVisible().catch(() => false)) await skipTutorial.click();
    await page.locator("#sport-page-manage-btn").click();
    await expect(page).toHaveURL(/adminTab=teams&team=fall-fb-b/);
    const frame = page.frameLocator("#react-admin-frame");
    await expect(frame.locator(".topbar-title h1")).toHaveText("Programs");
    await expect(frame.frameLocator(".bridge-frame iframe").locator("#admin-team-selector")).toHaveValue("fall-fb-b");
  });

  test("classic tab deep links open inside the React shell", async ({ page }) => {
    await signIn(page);
    await mockSupabase(page);
    await page.goto("/react-admin/shell.html?tab=teams&team=fall-fb-b");
    await expect(page.locator(".topbar-title h1")).toHaveText("Programs");
    const frame = page.locator(".bridge-frame iframe");
    await expect(frame).toHaveAttribute("src", /adminTab=teams/);
    await expect(frame).toHaveAttribute("src", /team=fall-fb-b/);
    await expect(page.frameLocator(".bridge-frame iframe").locator("#admin-team-selector")).toHaveValue("fall-fb-b");
    await expect(page.getByRole("link", { name: /Open classic admin/ })).toHaveCount(0);
    expect(new URL(page.url()).pathname).toContain("/react-admin/");
  });
});

test("root admin deep links open the embedded shell without leaving the site", async ({ page }) => {
  await signIn(page);
  await signInClassic(page);
  await mockSupabase(page);
  await page.goto("/?adminTab=teams&team=fall-fb-b#view/admin");

  await expect(page.locator("#admin-view")).toHaveClass(/admin-react-embed/);
  const frame = page.frameLocator("#react-admin-frame");
  await expect(frame.locator(".topbar-title h1")).toHaveText("Programs");
  await expect(frame.frameLocator(".bridge-frame iframe").locator("#admin-team-selector")).toHaveValue("fall-fb-b");
  await expect(page).toHaveURL(/adminTab=teams&team=fall-fb-b/);
});
