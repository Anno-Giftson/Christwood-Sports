const test = require("node:test");
const assert = require("node:assert/strict");
require("../js/scoped-data.js");

const { mergeScopedCloudPayload, sanitizeLocalCachePayload } = globalThis.ScopedDataTools;

test("public payloads never receive private travel details", () => {
  const payload = {
    accessScope: "public",
    games: [{ id: "g1", teamId: "team-a" }],
    privateGames: [{ id: "g1", teamId: "team-a", busTime: "3:00 PM", busNum: "Bus 1" }]
  };

  assert.deepEqual(mergeScopedCloudPayload(payload), payload);
});

test("student payload merges travel details only for assigned teams", () => {
  const payload = {
    accessScope: "student",
    studentTeamIds: ["team-a"],
    games: [
      { id: "g1", teamId: "team-a" },
      { id: "g2", teamId: "team-b" }
    ],
    privateGames: [
      { id: "g1", teamId: "team-a", busTime: "3:00 PM", busNum: "Bus 1" },
      { id: "g2", teamId: "team-b", busTime: "3:30 PM", busNum: "Bus 2" }
    ]
  };

  const result = mergeScopedCloudPayload(payload);
  assert.equal(result.games[0].busTime, "3:00 PM");
  assert.equal(result.games[1].busTime, undefined);
});

test("coach payload merges existing private team data and assigned travel details", () => {
  const payload = {
    accessScope: "coach",
    privateTeams: [{ teamId: "team-a", roster: [{ email: "student@example.test" }] }],
    privatePractices: [{ id: "p1", attendance: { "student@example.test": "Present" } }],
    privateTeamForms: [],
    privateGames: [{ id: "g1", teamId: "team-a", busTime: "3:00 PM", busNum: "Bus 1" }],
    teams: [{ id: "team-a", roster: [] }],
    practices: [{ id: "p1" }],
    games: [{ id: "g1", teamId: "team-a" }],
    teamForms: []
  };

  const result = mergeScopedCloudPayload(payload);
  assert.deepEqual(result.teams[0].roster, [{ email: "student@example.test" }]);
  assert.deepEqual(result.practices[0].attendance, { "student@example.test": "Present" });
  assert.equal(result.games[0].busTime, "3:00 PM");
});

test("coach payload keeps form submission limits and drops stored responses", () => {
  const payload = {
    accessScope: "coach",
    privateTeams: [],
    privatePractices: [],
    privateTeamForms: [{ id: "f1", teamId: "team-a", submissionLimit: 2, responses: [{ answer: "stale" }] }],
    privateGames: [],
    teams: [],
    practices: [],
    games: [],
    teamForms: [{ id: "f1", teamId: "team-a", submissionLimit: 2 }]
  };

  const result = mergeScopedCloudPayload(payload);
  assert.equal(result.teamForms[0].submissionLimit, 2);
  assert.deepEqual(result.teamForms[0].responses, []);
});

test("local cache removes roster, attendance, travel, form response, and contact data", () => {
  const cached = sanitizeLocalCachePayload({
    teams: [{ id: "team-a", rosterGroups: [{ id: "g1", name: "Varsity" }], roster: [{ email: "student@example.test", groupId: "g1" }] }],
    games: [{ id: "g1", busTime: "3:00 PM", busNum: "Bus 1" }],
    practices: [{ id: "p1", attendance: { "student@example.test": "Present" } }],
    teamForms: [
      { id: "public", audience: "PUBLIC", responses: [{ answer: "private" }] },
      { id: "private", audience: "SIGNED_IN", responses: [{ answer: "private" }] }
    ],
    alertSubscribers: ["family@example.test"],
    teacherMailingList: ["staff@example.test"],
    teamChatPermissions: { "student@example.test": ["team-a"] },
    archivedSports: [{
      teams: [{ id: "team-a", roster: [{ email: "student@example.test" }] }],
      games: [{ id: "g1", busTime: "3:00 PM" }],
      practices: [{ id: "p1", attendance: { "student@example.test": "Present" } }]
    }]
  });

  assert.deepEqual(cached.teams[0].roster, []);
  assert.equal(cached.teams[0].rosterGroups, undefined);
  assert.equal(cached.games[0].busTime, undefined);
  assert.equal(cached.practices[0].attendance, undefined);
  assert.equal(cached.teamForms.length, 1);
  assert.equal(cached.teamForms[0].responses, undefined);
  assert.deepEqual(cached.alertSubscribers, []);
  assert.deepEqual(cached.teacherMailingList, []);
  assert.deepEqual(cached.teamChatPermissions, {});
  assert.deepEqual(cached.archivedSports[0].teams[0].roster, []);
  assert.equal(cached.archivedSports[0].games[0].busTime, undefined);
  assert.equal(cached.archivedSports[0].practices[0].attendance, undefined);
});

test("coach payload merges private roster tabs for assigned teams only", () => {
  const groups = [{ id: "g-varsity", name: "Varsity" }];
  const result = mergeScopedCloudPayload({
    accessScope: "coach",
    privateTeams: [{ teamId: "team-a", rosterVersion: 4, rosterGroups: groups, roster: [{ email: "student@example.test", groupId: "g-varsity" }] }],
    teams: [{ id: "team-a", roster: [] }, { id: "team-b", roster: [] }],
    games: [],
    practices: [],
    teamForms: []
  });

  assert.deepEqual(result.teams[0].rosterGroups, groups);
  assert.equal(result.teams[0].roster[0].groupId, "g-varsity");
  assert.equal(result.teams[0].rosterVersion, 4);
  assert.equal(result.teams[1].rosterGroups, undefined);
});

test("supervisor payload limits public data to assigned teams", () => {
  const result = mergeScopedCloudPayload({
    accessScope: "supervisor",
    supervisorTeamIds: ["team-a"],
    privateTeams: [{ teamId: "team-a", roster: [{ email: "student@example.test" }], rosterGroups: [], rosterVersion: 2 }],
    privatePractices: [{ id: "p1", attendance: { "student@example.test": "Present" } }],
    privateTeamForms: [],
    privateGames: [{ id: "g1", teamId: "team-a", busTime: "3:00 PM", busNum: "Bus 1" }],
    teams: [{ id: "team-a", roster: [] }, { id: "team-b", roster: [] }],
    practices: [{ id: "p1", teamId: "team-a" }, { id: "p2", teamId: "team-b" }],
    games: [{ id: "g1", teamId: "team-a" }, { id: "g2", teamId: "team-b" }],
    teamForms: [{ id: "f1", teamId: "team-a" }, { id: "f2", teamId: "team-b" }]
  });

  assert.deepEqual(result.teams.map(team => team.id), ["team-a"]);
  assert.deepEqual(result.teams[0].roster, [{ email: "student@example.test" }]);
  assert.deepEqual(result.practices.map(practice => practice.id), ["p1"]);
  assert.deepEqual(result.practices[0].attendance, { "student@example.test": "Present" });
  assert.deepEqual(result.games.map(game => game.id), ["g1"]);
  assert.equal(result.games[0].busTime, "3:00 PM");
  assert.deepEqual(result.teamForms.map(form => form.id), ["f1"]);
});
