const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function loadPreview(overrides = {}) {
  const sandbox = {
    console,
    URL,
    Response,
    structuredClone,
    location: { href: "https://christwood.test/" },
    document: {
      getElementById: () => null,
      body: { insertAdjacentHTML() {} }
    },
    state: { teams: [], studentDirectory: [] },
    currentSession: { id: "ad-1", role: "AD", name: "AD" },
    cswPreviewState: { active: false, allowWrites: false },
    showToast() {},
    escapeHtml: value => String(value ?? ""),
    fetch: async () => ({ ok: true, status: 200 }),
    ...overrides
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync("js/preview-as.js", "utf8"), sandbox, { filename: "js/preview-as.js" });
  return sandbox;
}

test("preview guard blocks writes but allows reads", () => {
  const preview = loadPreview().AdminPreview._test;
  assert.equal(preview.isBlockedRequest("https://christwood.test/rest/v1/rpc/save_csw_team_roster", "POST"), true);
  assert.equal(preview.isBlockedRequest("https://christwood.test/rest/v1/rpc/get_csw_forces_state", "POST"), false);
  assert.equal(preview.isBlockedRequest("https://christwood.test/rest/v1/csw_forces_state", "GET"), false);
  assert.equal(preview.isBlockedRequest("https://christwood.test/rest/v1/csw_forces_state", "PATCH"), true);
  assert.equal(preview.isBlockedRequest("https://christwood.test/storage/v1/object/team-media/photo.jpg", "POST"), true);
  assert.equal(preview.isBlockedRequest("https://christwood.test/storage/v1/object/sign/team-media/photo.jpg", "POST"), false);
  assert.equal(preview.isBlockedRequest("https://christwood.test/auth/v1/token", "POST"), false);
});

test("preview fetch guard rejects save RPCs and passes read RPCs through", async () => {
  let calls = 0;
  const sandbox = loadPreview({
    fetch: async () => {
      calls += 1;
      return { ok: true, status: 200 };
    }
  });
  sandbox.cswPreviewState = { active: true, allowWrites: false };
  sandbox.AdminPreview._test.installFetchGuard();

  const blocked = await sandbox.fetch("https://christwood.test/rest/v1/rpc/save_csw_team_roster", { method: "POST" });
  assert.equal(blocked.status, 403);
  assert.equal(calls, 0);

  await sandbox.fetch("https://christwood.test/rest/v1/rpc/get_csw_forces_state", { method: "POST" });
  assert.equal(calls, 1);

  sandbox.cswPreviewState = { active: true, allowWrites: true };
  const stillBlocked = await sandbox.fetch("https://christwood.test/rest/v1/rpc/save_csw_team_roster", { method: "POST" });
  assert.equal(stillBlocked.status, 403);
  assert.equal(calls, 1);
  sandbox.AdminPreview._test.removeFetchGuard();
});

test("preview client guard blocks table, RPC, storage, and function writes", async () => {
  const calls = [];
  const result = { data: [{ id: 1 }], error: null };
  const builder = {
    select() { return this; },
    single() { return this; },
    then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); }
  };
  const client = {
    from(table) {
      return {
        insert(payload) { calls.push(["insert", table, payload]); return builder; },
        select() { calls.push(["select", table]); return builder; }
      };
    },
    rpc(name) { calls.push(["rpc", name]); return builder; },
    storage: {
      from(bucket) {
        return {
          upload() { calls.push(["upload", bucket]); return Promise.resolve({ data: { path: "x" }, error: null }); }
        };
      }
    },
    functions: {
      invoke(name) { calls.push(["invoke", name]); return Promise.resolve({ data: { ok: true }, error: null }); }
    }
  };
  const sandbox = loadPreview({ supabaseClient: client, cswPreviewState: { active: true, allowWrites: false } });
  sandbox.AdminPreview._test.installClientGuard();

  const blockedInsert = await sandbox.supabaseClient.from("teams").insert({ name: "Blocked" });
  assert.equal(blockedInsert.error.code, "42501");
  const read = await sandbox.supabaseClient.from("teams").select().single();
  assert.deepEqual([...read.data], [{ id: 1 }]);
  const blockedRpc = await sandbox.supabaseClient.rpc("save_csw_team_roster", {});
  assert.equal(blockedRpc.error.code, "42501");
  const readRpc = await sandbox.supabaseClient.rpc("get_csw_forces_state");
  assert.deepEqual([...readRpc.data], [{ id: 1 }]);
  const blockedUpload = await sandbox.supabaseClient.storage.from("team-photos").upload("x.jpg", new Blob());
  assert.equal(blockedUpload.error.code, "42501");
  const blockedInvoke = await sandbox.supabaseClient.functions.invoke("send-push", {});
  assert.equal(blockedInvoke.error.code, "42501");
  assert.deepEqual(calls.map(call => call[0]), ["select", "rpc"]);

  sandbox.cswPreviewState = { active: true, allowWrites: true };
  const stillBlocked = await sandbox.supabaseClient.from("teams").insert({ name: "Blocked" });
  assert.equal(stillBlocked.error.code, "42501");
  assert.deepEqual(calls.map(call => call[0]), ["select", "rpc"]);
  sandbox.AdminPreview._test.removeClientGuard();
});

test("preview swaps the session and restores it on exit", () => {
  const elements = new Map();
  const element = (id, value = "") => ({
    id,
    value,
    innerHTML: "",
    textContent: "",
    checked: false,
    classList: { add() {}, remove() {}, toggle() {} }
  });
  ["admin-preview-sport", "admin-preview-role", "admin-preview-student", "admin-preview-banner", "admin-preview-as-modal"].forEach(id => elements.set(id, element(id)));
  elements.get("admin-preview-sport").value = "fall-fb-b";
  elements.get("admin-preview-role").value = "STUDENT";
  elements.get("admin-preview-student").value = "jacob@example.com";

  let view = "";
  const sandbox = loadPreview({
    document: { getElementById: id => elements.get(id) || null, body: { insertAdjacentHTML() {} } },
    state: {
      teams: [
        { id: "fall-fb-b", name: "Boys Football", coach: "Coach Rivera", roster: [{ name: "Jacob", email: "jacob@example.com", grade: "12" }] },
        { id: "win-bball-b", name: "Boys Basketball", coach: "Coach Lee", roster: [{ name: "Jacob", email: "jacob@example.com", grade: "12" }] }
      ],
      studentDirectory: [{ id: "student-1", name: "Jacob", email: "jacob@example.com", grade: "12", teamIds: ["fall-fb-b", "win-bball-b"] }],
      studentTeamIds: [],
      parentTeamIds: [],
      games: [],
      practices: [],
      teamForms: []
    },
    switchMainView: next => { view = next; },
    renderAll() {}
  });

  sandbox.AdminPreview.start();
  assert.equal(sandbox.currentSession.role, "STUDENT");
  assert.equal(sandbox.currentSession.email, "jacob@example.com");
  assert.deepEqual([...sandbox.currentSession.assignedTeamIds], ["fall-fb-b", "win-bball-b"]);
  assert.deepEqual([...sandbox.state.studentTeamIds], ["fall-fb-b", "win-bball-b"]);
  assert.equal(sandbox.cswPreviewState.active, true);
  assert.equal(sandbox.cswPreviewState.allowWrites, false);
  assert.equal(view, "student");

  sandbox.AdminPreview.exit({ silent: true });
  assert.equal(sandbox.currentSession.role, "AD");
  assert.deepEqual([...sandbox.state.studentTeamIds], []);
  assert.equal(sandbox.cswPreviewState.active, false);
  assert.equal(view, "admin");
});

test("coach preview scopes the session to the selected team", () => {
  const elements = new Map();
  const element = (id, value = "") => ({
    id,
    value,
    innerHTML: "",
    textContent: "",
    checked: false,
    classList: { add() {}, remove() {}, toggle() {} }
  });
  ["admin-preview-sport", "admin-preview-role", "admin-preview-student", "admin-preview-banner", "admin-preview-as-modal"].forEach(id => elements.set(id, element(id)));
  elements.get("admin-preview-sport").value = "fall-fb-b";
  elements.get("admin-preview-role").value = "COACH";

  let view = "";
  const sandbox = loadPreview({
    document: { getElementById: id => elements.get(id) || null, body: { insertAdjacentHTML() {} } },
    state: {
      teams: [{ id: "fall-fb-b", name: "Boys Football", coach: "Coach Rivera", roster: [] }],
      studentDirectory: []
    },
    switchMainView: next => { view = next; },
    renderAll() {}
  });

  sandbox.AdminPreview.start();
  assert.equal(sandbox.currentSession.role, "COACH");
  assert.equal(sandbox.currentSession.preview, true);
  assert.deepEqual([...sandbox.currentSession.assignedTeamIds], ["fall-fb-b"]);
  assert.equal(sandbox.currentSession.teamId, "fall-fb-b");
  assert.equal(view, "admin");
});

test("preview student choices come from the selected sport roster", () => {
  const sandbox = loadPreview({
    state: {
      teams: [{
        id: "fall-fb-b",
        name: "Boys Football",
        roster: [
          { name: "Jacob", email: "jacob@example.com", grade: "12" },
          { name: "No Email" }
        ]
      }],
      studentDirectory: [{ id: "student-1", name: "Jacob", email: "jacob@example.com", grade: "12", teamIds: ["fall-fb-b"] }]
    }
  });
  const students = sandbox.AdminPreview._test.studentsForTeam("fall-fb-b");
  assert.equal(students.length, 1);
  assert.equal(students[0].id, "student-1");
  assert.equal(students[0].name, "Jacob");
  assert.equal(students[0].email, "jacob@example.com");
});

test("student preview includes every program the athlete is rostered on", () => {
  const sandbox = loadPreview({
    state: {
      teams: [
        { id: "fall-fb-b", name: "Boys Football", roster: [{ name: "Jacob", email: "jacob@example.com" }] },
        { id: "win-bball-b", name: "Boys Basketball", roster: [{ name: "Jacob", email: "jacob@example.com" }] },
        { id: "win-arch-b", name: "Boys Archery", roster: [] }
      ],
      studentDirectory: [{ id: "student-1", name: "Jacob", email: "jacob@example.com", teamIds: ["fall-fb-b", "win-bball-b"] }]
    }
  });
  assert.deepEqual([...sandbox.AdminPreview._test.teamIdsForStudent("JACOB@example.com")], ["fall-fb-b", "win-bball-b"]);
  assert.deepEqual([...sandbox.AdminPreview._test.teamIdsForStudent("nobody@example.com")], []);
});

test("parent preview uses a sample family instead of a real student", () => {
  const elements = new Map();
  const element = (id, value = "") => ({
    id,
    value,
    innerHTML: "",
    textContent: "",
    checked: false,
    classList: { add() {}, remove() {}, toggle() {} }
  });
  ["admin-preview-sport", "admin-preview-role", "admin-preview-student", "admin-preview-student-note", "admin-preview-banner", "admin-preview-as-modal"].forEach(id => elements.set(id, element(id)));
  elements.get("admin-preview-sport").value = "fall-fb-b";
  elements.get("admin-preview-role").value = "PARENT";
  elements.get("admin-preview-student").value = "jacob@example.com";

  let view = "";
  const sandbox = loadPreview({
    document: { getElementById: id => elements.get(id) || null, body: { insertAdjacentHTML() {} } },
    state: {
      teams: [{ id: "fall-fb-b", name: "Boys Football", coach: "Coach Rivera", roster: [{ name: "Jacob", email: "jacob@example.com", grade: "12" }] }],
      studentDirectory: [{ id: "student-1", name: "Jacob", email: "jacob@example.com", grade: "12", teamIds: ["fall-fb-b"] }],
      studentTeamIds: [],
      parentTeamIds: [],
      games: [],
      practices: [],
      teamForms: []
    },
    switchMainView: next => { view = next; },
    renderAll() {}
  });

  sandbox.AdminPreview.start();
  assert.equal(sandbox.currentSession.role, "PARENT");
  assert.equal(sandbox.currentSession.name, "Preview Parent");
  assert.equal(sandbox.currentSession.email, "preview.parent@christwood.local");
  assert.equal(sandbox.cswPreviewParentDashboard.students[0].name, "Sample Athlete");
  assert.equal(sandbox.cswPreviewParentDashboard.students[0].email, "sample.athlete@preview.christwood.local");
  assert.equal(sandbox.cswPreviewFamilyChat.familyId, "preview-family");
  assert.equal(JSON.stringify(sandbox.cswPreviewParentDashboard).includes("jacob@example.com"), false);
  assert.equal(view, "parent");

  sandbox.AdminPreview.exit({ silent: true });
  assert.equal(sandbox.currentSession.role, "AD");
  assert.equal(sandbox.cswPreviewFamilyChat, null);
});

test("preview prefers the current team or the first team with a roster", () => {
  const teams = [
    { id: "win-arch-b", name: "Boys Archery", roster: [] },
    { id: "fall-fb-b", name: "Boys Football", roster: [{ name: "Jacob", email: "jacob@example.com" }] }
  ];
  const preview = loadPreview().AdminPreview._test;
  assert.equal(preview.preferredPreviewTeamId(teams), "fall-fb-b");

  const currentTeam = loadPreview({ activeSportPageId: "win-arch-b" }).AdminPreview._test;
  assert.equal(currentTeam.preferredPreviewTeamId(teams), "win-arch-b");

  const emptyTeams = [
    { id: "win-arch-b", name: "Boys Archery", roster: [] },
    { id: "win-bball-b", name: "Boys Basketball", roster: [] }
  ];
  const elements = new Map([
    ["admin-roster-team-selector", { value: "win-bball-b" }]
  ]);
  const rosterSelected = loadPreview({
    document: { getElementById: id => elements.get(id) || null, body: { insertAdjacentHTML() {} } }
  }).AdminPreview._test;
  assert.equal(rosterSelected.preferredPreviewTeamId(emptyTeams), "win-bball-b");
});
