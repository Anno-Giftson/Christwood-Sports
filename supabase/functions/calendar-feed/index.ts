import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const client = supabaseUrl && anonKey
  ? createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

type CalendarTeam = { id?: string; name?: string };
type CalendarGame = {
  id?: string;
  teamId?: string;
  date?: string;
  time?: string;
  opponent?: string;
  homeAway?: string;
  location?: string;
  status?: string;
};
type CalendarPractice = {
  id?: string;
  teamId?: string;
  date?: string;
  time?: string;
  location?: string;
};

function escapeIcs(value: unknown) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function eventDate(value: unknown) {
  return String(value || "").replace(/-/g, "");
}

function eventTime(value: unknown, fallback: string) {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})/);
  return match ? `${match[1].padStart(2, "0")}${match[2]}00` : fallback;
}

function eventEndTime(value: unknown, fallback: string, minutes: number) {
  const start = eventTime(value, fallback);
  const total = Number(start.slice(0, 2)) * 60 + Number(start.slice(2, 4)) + minutes;
  const dayOffset = Math.floor(total / 1440);
  const clock = total % 1440;
  return {
    time: `${String(Math.floor(clock / 60)).padStart(2, "0")}${String(clock % 60).padStart(2, "0")}00`,
    dayOffset
  };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS"
      }
    });
  }
  if (!client) return new Response("Calendar feed is not configured.", { status: 503 });

  const url = new URL(request.url);
  const teamId = (url.searchParams.get("team") || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60);
  const { data, error } = await client.rpc("get_public_forces_state");
  if (error) return new Response("Could not load the schedule.", { status: 500 });

  const teams: CalendarTeam[] = Array.isArray(data?.teams) ? data.teams : [];
  const games: CalendarGame[] = (Array.isArray(data?.games) ? data.games : [])
    .filter((game: CalendarGame) => !teamId || game.teamId === teamId);
  const practices: CalendarPractice[] = (Array.isArray(data?.practices) ? data.practices : [])
    .filter((practice: CalendarPractice) => !teamId || practice.teamId === teamId);
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Christwood School//Athletics//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcs(teamId ? `${teams.find((team: CalendarTeam) => team.id === teamId)?.name || "Christwood"} Athletics` : "Christwood Athletics")}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H"
  ];

  for (const game of games) {
    const date = eventDate(game.date);
    if (!/^\d{8}$/.test(date)) continue;
    const end = eventEndTime(game.time, "090000", 120);
    const endDate = end.dayOffset ? eventDate(new Date(new Date(`${game.date}T12:00:00`).getTime() + end.dayOffset * 86400000).toISOString().slice(0, 10)) : date;
    const team = teams.find((item: CalendarTeam) => item.id === game.teamId);
    lines.push(
      "BEGIN:VEVENT",
      `UID:game-${escapeIcs(game.id)}@christwood-athletics`,
      `DTSTAMP:${now}`,
      `DTSTART:${date}T${eventTime(game.time, "090000")}`,
      `DTEND:${endDate}T${end.time}`,
      `SUMMARY:${escapeIcs(`${team?.name || "Christwood"} ${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "Opponent"}`)}`,
      `LOCATION:${escapeIcs(game.location || "Christwood School")}`,
      `DESCRIPTION:${escapeIcs(`${game.status || "Upcoming"}${game.time ? ` · ${game.time}` : ""}`)}`,
      "END:VEVENT"
    );
  }

  for (const practice of practices) {
    const date = eventDate(practice.date);
    if (!/^\d{8}$/.test(date)) continue;
    const end = eventEndTime(practice.time, "160000", 120);
    const endDate = end.dayOffset ? eventDate(new Date(new Date(`${practice.date}T12:00:00`).getTime() + end.dayOffset * 86400000).toISOString().slice(0, 10)) : date;
    const team = teams.find((item: CalendarTeam) => item.id === practice.teamId);
    lines.push(
      "BEGIN:VEVENT",
      `UID:practice-${escapeIcs(practice.id)}@christwood-athletics`,
      `DTSTAMP:${now}`,
      `DTSTART:${date}T${eventTime(practice.time, "160000")}`,
      `DTEND:${endDate}T${end.time}`,
      `SUMMARY:${escapeIcs(`${team?.name || "Christwood"} practice`)}`,
      `LOCATION:${escapeIcs(practice.location || "Christwood School")}`,
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return new Response(lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="christwood-athletics${teamId ? `-${teamId}` : ""}.ics"`,
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*"
    }
  });
});
