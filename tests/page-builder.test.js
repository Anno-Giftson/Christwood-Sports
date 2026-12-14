const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = vm.createContext({
  customPages: [],
  URL,
  window: { addEventListener() {} },
  document: { addEventListener() {} },
  escapeHtml: value => String(value),
  safeEmailAddress: value => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(value || "").trim()) ? String(value).trim() : ""
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/page-builder.js"), "utf8"), context);
const { safePageLink, safePageColor, safePageImageUrl, slugifyPageTitle, newPageBlock, renderCustomPageFormField } = context;

test("page links allow only safe public destinations", () => {
  assert.equal(safePageLink("https://school.example/camps"), "https://school.example/camps");
  assert.equal(safePageLink("#page/summer-camps"), "#page/summer-camps");
  assert.equal(safePageLink("#team/football"), "#team/football");
  assert.equal(safePageLink("mailto:athletics@school.example"), "mailto:athletics@school.example");
  for (const value of ["http://school.example", "javascript:alert(1)", "https://user:pass@school.example", "mailto:not-an-email", "//school.example"]) {
    assert.equal(safePageLink(value), "", value);
  }
});

test("page image URLs require public HTTPS URLs", () => {
  assert.equal(safePageImageUrl("https://cdn.example/photo.jpg"), "https://cdn.example/photo.jpg");
  assert.equal(safePageImageUrl("http://cdn.example/photo.jpg"), "");
  assert.equal(safePageImageUrl("data:image/png;base64,abc"), "");
  assert.equal(safePageImageUrl("https://user:pass@cdn.example/photo.jpg"), "");
});

test("page colors fall back to a safe hex value", () => {
  assert.equal(safePageColor("#1e293b"), "#1e293b");
  assert.equal(safePageColor("red", "#ffffff"), "#ffffff");
  assert.equal(safePageColor("expression(alert(1))"), "#0f172a");
});

test("page titles become clean unique-friendly slugs", () => {
  assert.equal(slugifyPageTitle("  Summer Camps & Clinics!  "), "summer-camps-clinics");
  assert.equal(slugifyPageTitle("Café Résumé"), "cafe-resume");
  assert.equal(slugifyPageTitle("!!!"), "");
});

test("page slugs stay unique without renaming the page being edited", () => {
  vm.runInContext(`customPages = [
    { id: "p1", slug: "summer-camps" },
    { id: "p2", slug: "summer-camps-2" },
    { id: "p3", slug: "fall-ball" }
  ];`, context);
  assert.equal(context.uniquePageSlug("Summer Camps"), "summer-camps-3");
  assert.equal(context.uniquePageSlug("Summer Camps", "p1"), "summer-camps");
  assert.equal(context.uniquePageSlug("!!!"), "page");
});

test("database rows become pages with safe defaults", () => {
  const page = context.rowToCustomPage({
    id: "p1",
    slug: "camps",
    title: "Camps",
    nav_label: "Camps",
    status: "published",
    blocks: [{ id: "b1", type: "text", text: "Hello" }],
    sort_order: "4",
    updated_at: "2026-12-01T00:00:00Z"
  });
  assert.equal(page.navLabel, "Camps");
  assert.equal(page.blocks.length, 1);
  assert.equal(page.sortOrder, 4);

  const empty = context.rowToCustomPage({ id: "p2", slug: "empty", title: "Empty", blocks: null });
  assert.equal(empty.status, "draft");
  assert.equal(empty.blocks.length, 0);
  assert.equal(empty.summary, "");
});

test("new form blocks include safe starter fields", () => {
  const block = newPageBlock("form");
  assert.equal(block.type, "form");
  assert.ok(block.id.startsWith("block-"));
  assert.equal(block.fields.length, 3);
  assert.equal(block.fields[0].label, "Name");
  assert.equal(block.fields[1].type, "email");
  assert.equal(block.submissionLimit, 0);
});

test("page form file fields advertise accepted uploads", () => {
  const html = renderCustomPageFormField({ label: "Attachment", type: "file", required: true }, 0);
  assert.match(html, /type="file"/);
  assert.match(html, /accept="image\/\*[^"]*"/);
  assert.match(html, /required/);
});

test("page title falls back to the first heading block", async () => {
  const fields = {
    "page-builder-title-input": { value: "" },
    "page-builder-slug-input": { value: "" },
    "page-builder-nav-input": { value: "" },
    "page-builder-summary-input": { value: "" },
    "page-builder-status-input": { value: "draft" }
  };
  let saved = null;
  context.document.getElementById = id => fields[id] || null;
  context.currentSession = { id: "ad-1", role: "AD" };
  context.supabaseClient = {
    from() {
      return {
        upsert(payload) {
          saved = payload;
          return {
            select() {
              return { single() { return Promise.resolve({ data: payload, error: null }); } };
            }
          };
        }
      };
    }
  };
  context.closePageBuilder = () => {};
  context.renderAdminPages = () => {};
  context.renderCustomPages = () => {};
  context.renderCustomPageView = () => {};
  context.showToast = () => {};
  vm.runInContext(`activeCustomPageSlug = ""; customPages = []; pageBuilderIsNew = true; pageBuilderDraft = {
    id: "page-title-fallback",
    title: "",
    slug: "",
    navLabel: "",
    summary: "",
    status: "draft",
    sortOrder: 0,
    blocks: [{ id: "heading-1", type: "heading", text: "Summer Training" }]
  };`, context);

  await context.savePageBuilder();

  assert.equal(saved.title, "Summer Training");
  assert.equal(saved.slug, "summer-training");
  assert.equal(fields["page-builder-title-input"].value, "Summer Training");
});
