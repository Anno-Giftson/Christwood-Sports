const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const test = require("node:test");

function loadFamilyChat(overrides = {}) {
  const host = { innerHTML: "", querySelector: () => null };
  const sandbox = {
    console,
    currentSession: { role: "STUDENT", name: "Jacob", email: "jacob@example.com" },
    cswPreviewState: { active: false },
    supabaseClient: { rpc: async () => ({ data: null, error: null }) },
    document: { getElementById: id => (id === "student-family-chat" ? host : null) },
    escapeHtml: value => String(value ?? ""),
    toast() {},
    ...overrides
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync("js/family.js", "utf8"), sandbox, { filename: "family.js" });
  return { sandbox, host };
}

const family = {
  familyId: "family-1",
  familyName: "Wyatt Family",
  members: [
    { name: "Wyatt", email: "parent@example.com", role: "PARENT" },
    { name: "Jacob", email: "jacob@example.com", role: "STUDENT" }
  ],
  messages: []
};

test("student preview loads the real linked family for the previewed student", async () => {
  let received = null;
  const { sandbox } = loadFamilyChat({
    cswPreviewState: { active: true },
    supabaseClient: {
      rpc: async (name, payload) => {
        received = { name, payload };
        return { data: family, error: null };
      }
    }
  });

  const data = await sandbox.FamilyChat.load();
  assert.equal(received.name, "get_csw_family_chat");
  assert.equal(received.payload.p_student_email, "jacob@example.com");
  assert.equal(data.familyName, "Wyatt Family");
});

test("parent preview keeps the sample family instead of calling the database", async () => {
  let called = false;
  const { sandbox } = loadFamilyChat({
    currentSession: { role: "PARENT", name: "Preview Parent", email: "preview.parent@christwood.local" },
    cswPreviewState: { active: true },
    cswPreviewFamilyChat: family,
    supabaseClient: { rpc: async () => { called = true; return { data: null, error: null }; } }
  });

  const data = await sandbox.FamilyChat.load();
  assert.equal(called, false);
  assert.equal(data.familyName, "Wyatt Family");
});

test("student preview renders the linked family instead of the no-link warning", async () => {
  const { sandbox, host } = loadFamilyChat({
    cswPreviewState: { active: true },
    supabaseClient: { rpc: async () => ({ data: family, error: null }) }
  });

  await sandbox.FamilyChat.render("student");
  assert.match(host.innerHTML, /Wyatt Family/);
  assert.doesNotMatch(host.innerHTML, /No family group is linked/);
});
