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
const COACH = {
  id: "00000000-0000-0000-0000-000000000002",
  full_name: "Coach Rivera",
  email: "coach@christwood.edu.in",
  role: "COACH",
  nurse_access: false,
};
const PROFILE = { id: USER.id, full_name: "Test AD", email: USER.email, role: "AD", is_administrator: true, nurse_access: true };
const STATE = {
  payload: {
    teams: [
      {
        id: "fall-fb-b",
        name: "Boys Football",
        season: "Fall",
        coach: "Stabak",
        record: "2-1",
        roster: [
          { name: "Zach", email: "zach@example.com", grade: "10" },
          { name: "Jacob", email: "jacob@example.com", grade: "12" },
        ],
      },
      { id: "win-arch-b", name: "Boys Archery", season: "Winter", coach: "", record: "0-0", roster: [{ name: "Zach", email: "zach@example.com", grade: "10" }] },
    ],
    games: [],
    practices: [],
    announcements: [],
  },
};
const RECRUITING_PROFILE = {
  id: "rp1",
  student_email: "zach@example.com",
  student_name: "Zach",
  team_id: "fall-fb-b",
  graduation_year: 2028,
  gpa: 3.5,
  sat: null,
  act: null,
  eligibility_center: "ncaa",
  ncaa_id: "NCAA-1",
  profile_url: "",
  highlight_url: "",
  transcript_url: "",
  target_schools: "Stanford, Duke",
  notes: "Strong midfielder",
  status: "active",
};

async function signIn(page) {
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
}

async function openTab(page, tab, fixtures = {}, options = {}) {
  const requests = [];
  await page.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split("/").pop();
    const wantsObject = String(request.headers().accept || "").includes("object+json");
    if (url.pathname.includes("/rpc/get_csw_forces_state") || url.pathname.includes("/rpc/get_public_forces_state")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(STATE.payload) });
    }
    let body = fixtures[table] ?? [];
    if (table === "csw_profiles") body = wantsObject ? (options.profile ?? PROFILE) : (options.profiles ?? [PROFILE, COACH]);
    if (table === "csw_forces_state") body = STATE;
    if (request.method() !== "GET") {
      const payload = request.postDataJSON?.() ?? null;
      requests.push({ table, method: request.method(), payload });
      body = wantsObject ? (payload || body) : (payload ? [payload] : []);
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(body) });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "content-range": Array.isArray(body) && body.length ? `0-${body.length - 1}/${body.length}` : "*/0" },
      body: JSON.stringify(body),
    });
  });
  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(options.user ?? USER) })
  );
  await page.goto(`/index.html?pane=1&adminTab=${tab}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof window.switchAdminTab === "function");
  await page.evaluate((nextTab) => {
    window.switchMainView("admin", true);
    window.switchAdminTab(nextTab, { scroll: false, persist: false });
  }, tab);
  return requests;
}

test.describe("Admin fixes", () => {
  test("recruiting opens the selected profile without saving or closing", async ({ page }) => {
    await signIn(page);
    const requests = await openTab(page, "recruiting", {
      csw_recruiting_profiles: [RECRUITING_PROFILE],
      csw_school_settings: { recruiting_default_visibility: "recruiters" },
    });
    const panel = page.locator("#admin-panel-recruiting");
    await expect(panel.getByRole("heading", { name: "Recruiting" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Open" })).toBeVisible();
    await panel.getByRole("button", { name: "New profile" }).click();
    await expect(panel.getByRole("button", { name: "Save profile" })).toBeVisible();
    await expect(panel.locator('select[name="visibility"]')).toHaveValue("recruiters");
    await panel.locator('select[name="student_email"]').selectOption("zach@example.com");
    await page.waitForTimeout(900);
    expect(requests.filter((row) => row.table === "csw_recruiting_profiles")).toEqual([]);

    await panel.getByRole("button", { name: "Open" }).click();
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("button", { name: "Update profile" })).toBeVisible();
        await expect(panel.locator('select[name="student_email"]')).toHaveValue("zach@example.com");
        await expect(panel.locator('select[name="profile_status"]')).toHaveValue("active");
    await expect(panel.locator('input[name="target_schools"]')).toHaveValue("Stanford, Duke");
    expect(requests.filter((row) => row.table === "csw_recruiting_profiles")).toEqual([]);

    await panel.locator('select[name="profile_status"]').selectOption("committed");
    await panel.getByRole("button", { name: "Update profile" }).click();
    await expect.poll(() => requests.filter((row) => row.table === "csw_recruiting_profiles").length).toBe(1);
    const saved = requests.find((row) => row.table === "csw_recruiting_profiles");
    expect(saved.payload).toMatchObject({
      student_email: "zach@example.com",
      student_name: "Zach",
      status: "committed",
      target_schools: "Stanford, Duke",
      visibility: "recruiters",
    });
  });

  test("recruiter accounts land in a read-only recruiting portal", async ({ page }) => {
    await page.addInitScript(
      ({ key, session }) => {
        const recruiter = {
          id: "00000000-0000-0000-0000-000000000003",
          role: "SUPERVISOR",
          name: "Recruiter Reed",
          email: "recruiter@example.com",
          assignedTeamIds: [],
          nurseAccess: false,
          recruiterAccess: true,
        };
        localStorage.setItem(key, JSON.stringify(session));
        localStorage.setItem("christwood_session_v4", JSON.stringify(recruiter));
        localStorage.setItem(`csw_role_tutorial_seen_v1_SUPERVISOR_${recruiter.id}`, "true");
        localStorage.setItem(`csw_whats_new_seen:2026-12-10:${recruiter.id}`, "1");
      },
      { key: SESSION_KEY, session: SESSION }
    );
    await openTab(page, "recruiting", {
      csw_recruiting_profiles: [{ ...RECRUITING_PROFILE, visibility: "recruiters" }],
      csw_recruiting_access: [{ id: "access-1", user_id: "00000000-0000-0000-0000-000000000003", student_email: "zach@example.com" }],
      csw_school_settings: { recruiting_default_visibility: "recruiters" },
    }, {
      profile: {
        id: "00000000-0000-0000-0000-000000000003",
        full_name: "Recruiter Reed",
        email: "recruiter@example.com",
        role: "SUPERVISOR",
        recruiter_access: true,
      },
      user: { ...USER, id: "00000000-0000-0000-0000-000000000003", email: "recruiter@example.com" },
    });
    const panel = page.locator("#admin-panel-recruiting");
    await expect(panel.getByRole("heading", { name: "Recruiting" })).toBeVisible();
    await expect(page.locator("#admin-role-pill")).toHaveText("Recruiter");
    await expect(panel.getByText("Read-only college recruiter view.")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Update profile" })).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Save profile" })).toHaveCount(0);
    await expect(page.locator("#admin-panel-dashboard")).toBeHidden();
  });

  test("coach certification uploads a private file and allows a blank number", async ({ page }) => {
    await signIn(page);
    const uploads = [];
    await page.route("**/storage/v1/object/**", (route) => {
      if (route.request().method() === "POST") uploads.push(route.request().url());
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ Key: "coach-certificates/test" }) });
    });
    const requests = await openTab(page, "certifications", {
      csw_staff_certifications: [],
    });
    const panel = page.locator("#admin-panel-certifications");
    await expect(panel.getByRole("heading", { name: "Coach Certifications" })).toBeVisible();
    await expect(panel.locator('input[name="certificate_number"]')).toHaveAttribute("placeholder", "Certificate number (optional)");

    await panel.locator('select[name="profile_id"]').selectOption(COACH.id);
    await panel.locator('input[name="issuer"]').fill("Red Cross");
    await panel.locator('input[name="certificate_file"]').setInputFiles({
      name: "cpr-certificate.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 test certificate"),
    });
    await panel.getByRole("button", { name: "Add certification" }).click();
    await expect.poll(() => uploads.length).toBe(1);
    await expect.poll(() => requests.filter((row) => row.table === "csw_staff_certifications").length).toBe(1);
    const saved = requests.find((row) => row.table === "csw_staff_certifications");
    expect(saved.payload).toMatchObject({
      profile_id: COACH.id,
      certification_type: "cpr",
      issuer: "Red Cross",
      certificate_number: "",
      certificate_file_name: "cpr-certificate.pdf",
      certificate_mime: "application/pdf",
    });
    expect(saved.payload.certificate_path).toMatch(new RegExp(`^${COACH.id}/`));
    expect(uploads[0]).toContain("coach-certificates");
  });
});

test("news announcements target multiple audiences and deliver in-app plus email", async ({ page }) => {
  await signIn(page);
  await openTab(page, "news", { csw_announcement_acknowledgements: [] });

  let emailPayload = null;
  await page.route("**/functions/v1/send-push", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sent: 0, failed: 0 }) })
  );
  await page.route("**/functions/v1/announcement-email", async (route) => {
    emailPayload = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ sent: 2, failed: 0, inApp: 2, total: 2 })
    });
  });

  await expect(page.locator('input[name="news-audience-role"][value="STUDENTS"]')).toBeVisible();
  await expect(page.locator("#news-send-inapp")).toBeChecked();
  await page.locator('input[name="news-audience-role"][value="STUDENTS"]').check();
  await page.locator('input[name="news-audience-role"][value="COACHES"]').check();
  await page.fill("#news-title", "Student and coach update");
  await page.fill("#news-body", "This message is only for students and coaches.");
  await page.check("#news-send-email");
  await page.click("#btn-submit-news");

  await expect.poll(() => emailPayload).not.toBeNull();
  expect([...emailPayload.roles].sort()).toEqual(["COACHES", "STUDENTS"]);
  expect([...emailPayload.channels].sort()).toEqual(["email", "inapp"]);
  await expect(page.getByText(/In-app message delivered to 2 recipients/)).toBeVisible();
  await expect(page.getByText(/Email sent to 2 recipients/)).toBeVisible();
});
