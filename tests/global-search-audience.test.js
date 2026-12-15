const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("js/engagement.js", "utf8");

function search(query) {
  const results = { innerHTML: "" };
  const announcements = [
    { id: "public", title: "UAT Public Announcement", tag: "General", body: "", audienceRoles: ["PUBLIC"] },
    { id: "parent", title: "UAT Parent Announcement", tag: "General", body: "", audienceRoles: ["PARENTS"] },
    { id: "student", title: "UAT Student Announcement", tag: "General", body: "", audienceRoles: ["STUDENTS"] }
  ];
  const season = { teams: [], games: [], announcements };
  const context = {
    console,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: { getElementById: id => (id === "global-search-results" ? results : null) },
    getCurrentSeasonData: () => season,
    getPublicSeasonData: () => season,
    getPublishedCustomPages: () => [],
    isAnnouncementVisibleToSession: item =>
      !item.audienceRoles?.length || item.audienceRoles.includes("PUBLIC"),
    PortalTools: { formatSeason: value => value },
    escapeHtml: value => String(value ?? "")
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(source, context, { filename: "js/engagement.js" });
  context.renderGlobalSearchResults(query);
  return results.innerHTML;
}

test("public search hides announcements limited to parents or students", () => {
  const html = search("UAT");
  assert.match(html, /UAT Public Announcement/);
  assert.doesNotMatch(html, /UAT Parent Announcement/);
  assert.doesNotMatch(html, /UAT Student Announcement/);
});
