export function readPreviewConfig() {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get("previewRole") !== "COACH") return null;
  const teamId = params.get("previewTeam") || "";
  if (!teamId) return null;
  return {
    role: "COACH",
    teamId,
    teamName: params.get("previewTeamName") || "",
    name: params.get("previewName") || "Coach Preview",
    email: params.get("previewEmail") || "",
    returnTo: params.get("previewReturn") || "",
  };
}

export function previewProfile(config) {
  if (!config) return null;
  return {
    id: `preview-coach:${config.teamId}`,
    role: "COACH",
    full_name: config.name,
    email: config.email,
    assigned_team_ids: [config.teamId],
    team_id: config.teamId,
    is_administrator: false,
    preview: true,
  };
}

function teamIdOf(row) {
  return row?.team_id ?? row?.teamId ?? row?.team ?? "";
}

function filterRows(rows, teamId) {
  return (rows || []).filter((row) => {
    const rowTeamId = teamIdOf(row);
    return !rowTeamId || String(rowTeamId) === String(teamId);
  });
}

export function filterDataForTeam(data, teamId) {
  if (!data || !teamId) return data;
  const payload = data.payload || {};
  return {
    ...data,
    payload: {
      ...payload,
      teams: (payload.teams || []).filter((team) => String(team.id) === String(teamId)),
      games: filterRows(payload.games, teamId),
      practices: filterRows(payload.practices, teamId),
    },
    eligibility: filterRows(data.eligibility, teamId),
    travel: filterRows(data.travel, teamId),
    alumni: filterRows(data.alumni, teamId),
    signups: filterRows(data.signups, teamId),
    events: filterRows(data.events, teamId),
    forms: filterRows(data.forms, teamId),
    injuries: filterRows(data.injuries, teamId),
    awards: filterRows(data.awards, teamId),
    budgets: filterRows(data.budgets, teamId),
    budgetEntries: filterRows(data.budgetEntries, teamId),
    practiceAttendance: filterRows(data.practiceAttendance, teamId),
    gameAttendance: filterRows(data.gameAttendance, teamId),
  };
}
