const { test, expect } = require("@playwright/test");
const fs = require("node:fs");

const EVENT_DATE = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

const TEAM = {
  id: "t1",
  name: "Test Team",
  season: "Fall",
  roster: [{ name: "A Athlete", email: "athlete@example.com" }],
};
const GAME = {
  id: "g1",
  teamId: "t1",
  date: EVENT_DATE,
  time: "4:00 PM",
  opponent: "Rival",
  homeAway: "Away",
  status: "Final",
  cswScore: 3,
  oppScore: 1,
  participants: ["athlete@example.com"],
};
const PRACTICE = {
  id: "p1",
  teamId: "t1",
  title: "Morning practice",
  date: EVENT_DATE,
  time: "7:00 AM",
  endTime: "8:30 AM",
  location: "Field",
  status: "Scheduled",
};
const ELIGIBILITY = {
  student_email: "athlete@example.com",
  student_name: "A Athlete",
  grade: "10",
  team_ids: ["t1"],
  physical_status: "current",
  physical_expires_on: "2027-01-01",
  media_consent: false,
  consent_recorded_at: "2026-12-01T10:00:00Z",
  emergency_contact_name: "Parent One",
  emergency_contact_phone: "555-0100",
  academic_eligible: true,
};

const FAKE_DATA = {
  csw_practice_attendance: [{ team_id: "t1", status: "Present" }],
  csw_game_attendance: [{ team_id: "t1", status: "Absent" }],
  csw_athlete_eligibility: [ELIGIBILITY],
  csw_injury_reports: [{
    team_id: "t1",
    student_name: "A Athlete",
    incident_date: "2026-12-01",
    incident_type: "Ankle sprain",
    severity: "minor",
    status: "open",
  }],
  csw_awards: [{
    team_id: "t1",
    student_name: "A Athlete",
    award: "MVP",
    season: "Fall",
    award_year: 2026,
  }],
  csw_budgets: [{
    id: "b1",
    team_id: "t1",
    season: "Fall",
    academic_year: "2026-2027",
    amount_cents: 100000,
  }],
  csw_budget_entries: [],
  csw_volunteer_signups: [{
    team_id: "t1",
    name: "Volunteer One",
    email: "vol@example.com",
    hours: 4,
    status: "approved",
  }],
  csw_team_form_submissions: [{
    team_id: "t1",
    status: "submitted",
    created_at: "2026-12-01T10:00:00Z",
  }],
  csw_alumni_contacts: [{
    full_name: "Alum One",
    email: "alum@example.com",
    consent_to_contact: false,
    engagement_status: "engaged",
  }],
  csw_travel_consents: [],
};

async function installFakeSupabase(page, dataByTable = FAKE_DATA) {
  await page.route("**/rest/v1/**", async route => {
    const url = new URL(route.request().url());
    const table = url.pathname.split("/").filter(Boolean).pop();
    const rows = dataByTable[table] || [];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0",
      },
      body: JSON.stringify(rows),
    });
  });
}

async function setAdminState(page) {
  await page.evaluate(({ team, game, practice }) => {
    currentSession = { id: "test-ad", role: "AD", name: "Test AD", email: "ad@example.com" };
    state.teams = [team];
    state.games = [game];
    state.practices = [practice];
    state.urgentAlert = { active: true, message: "Test urgent notice" };
  }, { team: TEAM, game: GAME, practice: PRACTICE });
}

async function prepareWithFakeData(page) {
  await installFakeSupabase(page);
  await page.goto("/index.html");
  await page.waitForFunction(() => window.TodayCenter && window.ReportCenter && window.ConsentCenter);
  await page.waitForTimeout(1000);
  await setAdminState(page);
}

async function renderPanel(page, panelId, centerName) {
  await page.evaluate(async ({ panelId, centerName }) => {
    for (const id of ["admin-view", "admin-panels"]) {
      const element = document.getElementById(id);
      if (element) {
        element.classList.remove("hidden");
        element.removeAttribute("hidden");
        element.style.display = "block";
      }
    }
    let host = document.getElementById(panelId);
    if (!host) {
      host = document.createElement("div");
      host.id = panelId;
      document.body.appendChild(host);
    }
    host.classList.remove("hidden");
    host.removeAttribute("hidden");
    host.style.display = "block";
    await window[centerName].renderPanel();
  }, { panelId, centerName });
}

test("public page loads the new centers without console or page errors", async ({ page }) => {
  const errors = [];
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", error => errors.push(error.message));

  await page.goto("/index.html");
  await page.waitForFunction(() => window.TodayCenter && window.ReportCenter && window.ConsentCenter && window.VolunteerProof);
  await expect(page.locator("#public-view")).toBeVisible();
  await expect(page).toHaveTitle(/Christwood School Athletics/);
  await expect(page.locator("body")).not.toContainText("Coach TBD");

  const meta = await page.evaluate(() => window.getAdminNavConfig().meta);
  for (const tab of ["today", "reports", "privacy"]) {
    expect(meta[tab], `admin tab ${tab}`).toBeTruthy();
  }
  expect(errors).toEqual([]);
});

test("volunteer proof builds and downloads a valid PDF", async ({ page }) => {
  await page.goto("/index.html");
  await page.waitForFunction(() => window.VolunteerProof);

  const header = await page.evaluate(() => {
    const bytes = VolunteerProof.buildVolunteerProofPdf({
      volunteerName: "Volunteer One",
      volunteerEmail: "vol@example.com",
      totalHours: 4,
      rows: [{ eventDate: "2026-12-01", eventTitle: "Gate duty", role: "Volunteer", hours: 4 }],
    });
    return new TextDecoder().decode(bytes.slice(0, 8));
  });
  expect(header).toContain("%PDF-1.4");

  const downloadPromise = page.waitForEvent("download");
  await page.evaluate(() => {
    VolunteerProof.download({
      volunteerName: "Volunteer One",
      volunteerEmail: "vol@example.com",
      totalHours: 4,
      rows: [{ eventDate: "2026-12-01", eventTitle: "Gate duty", role: "Volunteer", hours: 4 }],
    });
  });
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("christwood-volunteer-proof-volunteer-one.pdf");
  const buffer = fs.readFileSync(await download.path());
  expect(buffer.subarray(0, 8).toString()).toContain("%PDF-1.4");
});

test("season report renders data and downloads the expected CSV", async ({ page }) => {
  await prepareWithFakeData(page);
  await renderPanel(page, "admin-panel-reports", "ReportCenter");

  const text = await page.locator("#admin-panel-reports").innerText();
  expect(text).toMatch(/season-end report pack/i);
  expect(text).toContain("PROGRAMS");

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#admin-panel-reports").getByRole("button", { name: "Download CSV" }).click();
  const download = await downloadPromise;
  const csv = fs.readFileSync(await download.path(), "utf8").replace(/^\uFEFF/, "");

  expect(csv).toContain('"Participation","Test Team","Roster","1"');
  expect(csv).toContain('"Award","Test Team","A Athlete","MVP","Fall","2026"');
  expect(csv).toContain('"Result","Test Team"');
  expect(csv).toContain('"Safety","Test Team"');
});

test("consent center renders gaps and downloads the register CSV", async ({ page }) => {
  await prepareWithFakeData(page);
  await renderPanel(page, "admin-panel-privacy", "ConsentCenter");

  const text = await page.locator("#admin-panel-privacy").innerText();
  expect(text).toMatch(/consent & privacy center/i);
  expect(text).toMatch(/media consent withheld/i);
  expect(text).toMatch(/travel consent missing/i);
  expect(text).toContain("Alum One");

  const downloadPromise = page.waitForEvent("download");
  await page.locator("#admin-panel-privacy").getByRole("button", { name: "Download register CSV" }).click();
  const download = await downloadPromise;
  const csv = fs.readFileSync(await download.path(), "utf8").replace(/^\uFEFF/, "");

  expect(csv).toContain('"A Athlete","athlete@example.com","10","Test Team","withheld"');
  expect(csv).toContain('"Parent One","555-0100","0"');
});

test("today cockpit renders the next events and action list", async ({ page }) => {
  await prepareWithFakeData(page);
  await renderPanel(page, "admin-panel-today", "TodayCenter");

  const text = await page.locator("#admin-panel-today").innerText();
  expect(text).toMatch(/today/i);
  expect(text).toMatch(/test team/i);
  expect(text).toContain("Morning practice");
  expect(text).toContain("Forms waiting for review");
  expect(text).toContain("Test urgent notice");
});

test("new panels fit a mobile viewport without panel-level horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepareWithFakeData(page);

  for (const [panelId, centerName] of [
    ["admin-panel-today", "TodayCenter"],
    ["admin-panel-reports", "ReportCenter"],
    ["admin-panel-privacy", "ConsentCenter"],
  ]) {
    await renderPanel(page, panelId, centerName);
    const overflow = await page.evaluate(id => {
      const host = document.getElementById(id);
      return host.scrollWidth - host.clientWidth;
    }, panelId);
    expect(overflow, panelId).toBeLessThanOrEqual(2);
  }
});
