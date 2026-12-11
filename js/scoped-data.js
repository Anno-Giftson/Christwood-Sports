(function (root) {
  function sanitizeLocalCachePayload(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const stripFields = (item, fields) => Object.fromEntries(
      Object.entries(item || {}).filter(([key]) => !fields.includes(key))
    );
    const stripTeams = teams => (Array.isArray(teams) ? teams : [])
      .map(team => ({ ...stripFields(team, ["rosterGroups"]), roster: [] }));
    const stripPractices = practices => (Array.isArray(practices) ? practices : [])
      .map(practice => stripFields(practice, ["attendance"]));
    const stripGames = games => (Array.isArray(games) ? games : [])
      .map(game => stripFields(game, ["busTime", "busNum"]));
    const stripForms = forms => (Array.isArray(forms) ? forms : [])
      .filter(form => form && form.audience !== "SIGNED_IN")
      .map(form => ({ ...stripFields(form, ["responses"]), submissionLimit: Number(form.submissionLimit) || 0 }));

    return {
      ...payload,
      teams: stripTeams(payload.teams),
      games: stripGames(payload.games),
      practices: stripPractices(payload.practices),
      archivedSports: (Array.isArray(payload.archivedSports) ? payload.archivedSports : []).map(archive => ({
        ...archive,
        teams: stripTeams(archive.teams),
        games: stripGames(archive.games),
        practices: stripPractices(archive.practices),
        teamForms: stripForms(archive.teamForms)
      })),
      teamForms: stripForms(payload.teamForms),
      studentRosters: [],
      alertSubscribers: [],
      teacherMailingList: [],
      teamChatPermissions: {},
      teamChatSettings: {}
    };
  }

  function mergeScopedCloudPayload(payload) {
    if (!payload || !["coach", "student", "supervisor"].includes(payload.accessScope)) return payload;

    const hasPrivateTeams = payload.accessScope === "coach" || payload.accessScope === "supervisor";
    const isSupervisor = payload.accessScope === "supervisor";
    const allowedTeamIds = new Set(hasPrivateTeams
      ? (payload.privateTeams || []).map(team => team.teamId)
      : (payload.studentTeamIds || []));
    const privateGames = new Map((payload.privateGames || [])
      .filter(game => allowedTeamIds.has(game.teamId))
      .map(game => [game.id, game]));

    const merged = {
      ...payload,
      games: (payload.games || []).filter(game => !isSupervisor || allowedTeamIds.has(game.teamId)).map(game => {
        const privateGame = privateGames.get(game.id);
        return privateGame ? { ...game, busTime: privateGame.busTime || "", busNum: privateGame.busNum || "" } : game;
      })
    };

    if (!hasPrivateTeams) return merged;

    const teamOverrides = new Map((payload.privateTeams || []).map(team => [team.teamId, team]));
    const practiceOverrides = new Map((payload.privatePractices || []).map(practice => [practice.id, practice]));
    const formOverrides = new Map((payload.privateTeamForms || []).map(form => [form.id, form]));
    const teamForms = (payload.teamForms || []).map(form => {
      const privateForm = formOverrides.get(form.id);
      if (!privateForm) return form;
      formOverrides.delete(form.id);
      return {
        ...privateForm,
        submissionLimit: Number(privateForm.submissionLimit ?? form.submissionLimit) || 0,
        responses: []
      };
    });

    return {
      ...merged,
      teams: (payload.teams || []).filter(team => !isSupervisor || allowedTeamIds.has(team.id)).map(team => {
        const privateTeam = teamOverrides.get(team.id);
        return privateTeam
          ? { ...team, roster: privateTeam.roster || [], rosterGroups: Array.isArray(privateTeam.rosterGroups) ? privateTeam.rosterGroups : [], rosterVersion: Number(privateTeam.rosterVersion) || 0 }
          : team;
      }),
      practices: (payload.practices || []).filter(practice => !isSupervisor || allowedTeamIds.has(practice.teamId)).map(practice => {
        const privatePractice = practiceOverrides.get(practice.id);
        return privatePractice ? { ...practice, attendance: privatePractice.attendance || {} } : practice;
      }),
      teamForms: [...teamForms, ...formOverrides.values()]
        .filter(form => !isSupervisor || !form.teamId || allowedTeamIds.has(form.teamId))
        .map(form => ({
        ...form,
        submissionLimit: Number(form.submissionLimit) || 0,
        responses: []
      }))
    };
  }

  root.ScopedDataTools = { mergeScopedCloudPayload, sanitizeLocalCachePayload };
})(typeof globalThis !== "undefined" ? globalThis : window);
