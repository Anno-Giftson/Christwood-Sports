const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const test = require("node:test");

function makeElement(tag = "div") {
  const element = {
    tag,
    id: "",
    className: "",
    innerHTML: "",
    style: {},
    dataset: {},
    children: [],
    appendChild(child) {
      child.parent = element;
      element.children.push(child);
      return child;
    },
    remove() {
      if (element.parent) element.parent.children = element.parent.children.filter(item => item !== element);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    setAttribute() {}
  };
  return element;
}

const body = makeElement("body");
const sandbox = {
  console,
  URL,
  currentSession: { role: "STUDENT", name: "Jacob" },
  document: {
    body,
    getElementById: () => null,
    createElement: tag => makeElement(tag),
    addEventListener() {}
  },
  escapeHtml: value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])),
  showToast() {},
  supabaseClient: { rpc: async () => ({ data: null, error: null }) }
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;

vm.runInNewContext(fs.readFileSync("js/student-team-page.js", "utf8"), sandbox, { filename: "student-team-page.js" });

const page = {
  team: { id: "fall-fb-b", name: "Boys Football", coach: "Stabak", season: "Fall", record: "3-1" },
  settings: { showRoster: true, showAnnouncements: true, showSchedule: true, showStats: true },
  intro: "Practice at 4pm.",
  roster: [{ name: "Jacob", grade: "12", number: "11", position: "Midfielder", headline: "Captain", bio: "Plays midfield.", links: "https://example.com/profile" }],
  announcements: [{ id: "a1", title: "Bring boots", body: "Practice moved to the main field.", pinned: true, postedByName: "Coach Stabak", publishedAt: "2026-12-07T10:00:00Z" }],
  practices: [{ date: "2026-12-08", time: "16:00", location: "Main field" }],
  games: [{ date: "2026-12-09", time: "17:00", opponent: "Rivals", homeAway: "Home", status: "Scheduled" }],
  stats: [{ studentName: "Jacob", stats: { goals: 4 } }],
  statLabels: [{ key: "goals", label: "Goals" }]
};

test("student team page renders only the tabs the coach allows", async () => {
  sandbox.StudentTeamPage.close();
  sandbox.supabaseClient.rpc = async () => ({
    data: { ...page, settings: { showRoster: false, showAnnouncements: true, showSchedule: false, showStats: false } },
    error: null
  });
  await sandbox.StudentTeamPage.open("fall-fb-b");
  const html = body.children.at(-1).innerHTML;
  assert.match(html, /Boys Football/);
  assert.match(html, /Announcements/);
  assert.doesNotMatch(html, /Roster/);
  assert.doesNotMatch(html, /Points &amp; Stats/);
  assert.doesNotMatch(html, /Schedule/);
});

test("student team page shows roster cards and opens a teammate profile", async () => {
  sandbox.StudentTeamPage.close();
  sandbox.supabaseClient.rpc = async () => ({ data: page, error: null });
  await sandbox.StudentTeamPage.open("fall-fb-b");
  sandbox.StudentTeamPage.setTab("roster");
  let html = body.children.at(-1).innerHTML;
  assert.match(html, /Jacob/);
  assert.match(html, /Captain/);

  sandbox.StudentTeamPage.openProfile(0);
  const modal = body.children.at(-1);
  assert.match(modal.innerHTML, /Plays midfield/);
  assert.match(modal.innerHTML, /example\.com/);
});

test("student team page shows points and stats labels", async () => {
  sandbox.StudentTeamPage.close();
  sandbox.supabaseClient.rpc = async () => ({ data: page, error: null });
  await sandbox.StudentTeamPage.open("fall-fb-b");
  sandbox.StudentTeamPage.setTab("stats");
  const html = body.children.at(-1).innerHTML;
  assert.match(html, /Goals/);
  assert.match(html, />4</);
});

test("student team page closes the overlay", async () => {
  sandbox.supabaseClient.rpc = async () => ({ data: page, error: null });
  await sandbox.StudentTeamPage.open("fall-fb-b");
  sandbox.StudentTeamPage.close();
  assert.equal(body.children.length, 0);
});

test("preview passes the previewed student email to the team page RPC", async () => {
  sandbox.StudentTeamPage.close();
  sandbox.currentSession = { role: "STUDENT", name: "Jacob", email: "jacob@example.com" };
  sandbox.cswPreviewState = { active: true };
  let received = null;
  sandbox.supabaseClient.rpc = async (name, payload) => {
    received = { name, payload };
    return { data: page, error: null };
  };
  await sandbox.StudentTeamPage.open("fall-fb-b");
  assert.equal(received.name, "get_csw_student_team_page");
  assert.equal(received.payload.p_team_id, "fall-fb-b");
  assert.equal(received.payload.p_student_email, "jacob@example.com");
  sandbox.cswPreviewState = { active: false };
});
