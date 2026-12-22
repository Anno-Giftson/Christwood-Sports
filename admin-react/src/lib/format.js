const DATE_FORMAT = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const SHORT_DATE = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
});

export function formatDate(value) {
  if (!value) return "Date not set";
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? String(value) : DATE_FORMAT.format(date);
}

export function shortDate(value) {
  if (!value) return "—";
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? String(value) : SHORT_DATE.format(date);
}

export function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
}

export function teamName(payload, teamId) {
  return (payload?.teams || []).find((team) => team.id === teamId)?.name || teamId || "Program";
}

export function uniqueAthletes(payload) {
  const seen = new Set();
  const athletes = [];
  for (const team of payload?.teams || []) {
    for (const athlete of team.roster || []) {
      const email = String(athlete.email || athlete.student_email || "").trim().toLowerCase();
      const name = String(athlete.name || athlete.student_name || "").trim().toLowerCase();
      const key = email || (name ? `${name}|${athlete.grade || ""}` : "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      athletes.push(athlete);
    }
  }
  return athletes;
}

export function seasonLabel(value) {
  const labels = { Fall: "Fall", Winter: "Winter", Spring: "Spring" };
  return labels[value] || value || "Season";
}

export function isOpenSafetyCase(row) {
  const status = String(row?.status || "").toLowerCase();
  return !["closed", "resolved", "cleared", "complete", "completed"].includes(status);
}

export function isPendingForm(row) {
  const status = String(row?.status || "").toLowerCase();
  return ["submitted", "pending", "in_review", "review", "waiting"].includes(status);
}

export function formatHours(value) {
  const hours = Number(value);
  if (!Number.isFinite(hours)) return "0";
  return hours.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

export function nextEvents(payload, limit = 8) {
  const today = todayKey();
  const games = (payload?.games || [])
    .filter((game) => game.date && game.date >= today)
    .map((game) => ({
      id: `game-${game.id}`,
      kind: "Game",
      date: game.date,
      time: game.time || "",
      team: teamName(payload, game.teamId),
      title: `${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "Opponent"}`,
      location: game.location || game.homeAway || "",
    }));
  const practices = (payload?.practices || [])
    .filter((practice) => practice.date && practice.date >= today)
    .map((practice) => ({
      id: `practice-${practice.id}`,
      kind: "Practice",
      date: practice.date,
      time: practice.time || "",
      team: teamName(payload, practice.teamId),
      title: practice.title || practice.name || "Team practice",
      location: practice.location || "",
    }));
  return [...games, ...practices]
    .sort((left, right) => `${left.date} ${left.time}`.localeCompare(`${right.date} ${right.time}`))
    .slice(0, limit);
}
