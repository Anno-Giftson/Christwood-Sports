const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/public-portal.js"), "utf8");
const context = vm.createContext({ console });
vm.runInContext(`${source}\n;globalThis.filterPortalGames = filterPortalGames;`, context);
const filterPortalGames = context.filterPortalGames;

const teams = [
  { id: "fall-fb", name: "Football", season: "Fall" },
  { id: "fall-soc-b", name: "Boys Soccer", season: "Fall" },
  { id: "win-bball-b", name: "Boys Basketball", season: "Winter" }
];

const games = [
  { id: "g1", teamId: "fall-fb", status: "Final" },
  { id: "g2", teamId: "fall-soc-b", status: "Upcoming" },
  { id: "g3", teamId: "win-bball-b", status: "Final" }
];

test("schedule filter shows every sport when none are selected", () => {
  assert.deepEqual(
    filterPortalGames(games, teams, { teamIds: [] }).map(game => game.id),
    ["g1", "g2", "g3"]
  );
});

test("schedule filter accepts more than one selected sport", () => {
  assert.deepEqual(
    filterPortalGames(games, teams, { teamIds: ["fall-fb", "fall-soc-b"] }).map(game => game.id),
    ["g1", "g2"]
  );
});

test("schedule filter combines selected sports with season and status", () => {
  assert.deepEqual(
    filterPortalGames(games, teams, {
      teamIds: ["fall-fb", "fall-soc-b", "win-bball-b"],
      season: "Fall",
      status: "Final"
    }).map(game => game.id),
    ["g1"]
  );
});

test("schedule filter excludes games for sports that are not selected", () => {
  assert.deepEqual(
    filterPortalGames(games, teams, { teamIds: ["win-bball-b"] }).map(game => game.id),
    ["g3"]
  );
});

test("schedule filter returns no games for an unknown sport id", () => {
  assert.deepEqual(
    filterPortalGames(games, teams, { teamIds: ["missing-team"] }),
    []
  );
});
