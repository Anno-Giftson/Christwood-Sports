import { Badge, Button, Card, DataTable, SectionHeading, StatCard } from "./ui";
import { formatDate, isOpenSafetyCase, isPendingForm, seasonLabel, teamName } from "../lib/format";
import { downloadCsv } from "../lib/csv";

function score(row) {
  const us = Number(row.cswScore);
  const them = Number(row.oppScore);
  if (!Number.isFinite(us) || !Number.isFinite(them)) return "—";
  return `${us}–${them}`;
}

function result(row) {
  const us = Number(row.cswScore);
  const them = Number(row.oppScore);
  if (!Number.isFinite(us) || !Number.isFinite(them)) return "Scheduled";
  if (us > them) return "Win";
  if (us < them) return "Loss";
  return "Draw";
}

function countLabel(value, singular, plural = `${singular}s`) {
  return `${value} ${value === 1 ? singular : plural}`;
}

function totalBudget(data) {
  return data.budgetEntries.reduce((sum, row) => {
    const value = Number(row.amount ?? row.total ?? row.actual ?? row.planned ?? 0);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
}

export function Reports({ data }) {
  const teams = data.payload.teams || [];
  const games = data.payload.games || [];
  const completed = games.filter((game) => result(game) !== "Scheduled");
  const wins = completed.filter((game) => result(game) === "Win").length;
  const losses = completed.filter((game) => result(game) === "Loss").length;
  const draws = completed.filter((game) => result(game) === "Draw").length;
  const openSafety = data.injuries.filter(isOpenSafetyCase);
  const pendingForms = data.forms.filter(isPendingForm);
  const volunteerHours = data.signups.reduce((sum, row) => sum + Number(row.hours || 0), 0);
  const rosterCount = teams.reduce((sum, team) => sum + (team.roster || []).length, 0);
  const budget = totalBudget(data);

  function downloadSeasonReport() {
    const rows = [
      ["Christwood Athletics Season Report"],
      ["Generated", new Date().toISOString()],
      [],
      ["Summary"],
      ["Programs", teams.length],
      ["Athletes on rosters", rosterCount],
      ["Games recorded", games.length],
      ["Wins", wins],
      ["Losses", losses],
      ["Draws", draws],
      ["Open safety cases", openSafety.length],
      ["Forms waiting", pendingForms.length],
      ["Volunteer hours", volunteerHours.toFixed(2)],
      ["Budget entries", data.budgetEntries.length],
      ["Budget total", budget.toFixed(2)],
      [],
      ["Programs"],
      ["Program", "Season", "Coach", "Record", "Roster"],
      ...teams.map((team) => [team.name, seasonLabel(team.season), team.coach || "Unassigned", team.record || "0-0", (team.roster || []).length]),
      [],
      ["Games"],
      ["Date", "Program", "Opponent", "Score", "Result", "Status"],
      ...games.map((game) => [
        game.date || "",
        teamName(data.payload, game.teamId),
        game.opponent || "",
        score(game),
        result(game),
        game.status || "",
      ]),
    ];
    downloadCsv(`christwood-season-report-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  function downloadParticipation() {
    const rows = [
      ["Program", "Season", "Coach", "Record", "Roster"],
      ...teams.map((team) => [team.name, seasonLabel(team.season), team.coach || "Unassigned", team.record || "0-0", (team.roster || []).length]),
    ];
    downloadCsv("christwood-participation.csv", rows);
  }

  function downloadSafety() {
    const rows = [
      ["Athlete", "Program", "Status", "Date", "Notes"],
      ...data.injuries.map((row) => [
        row.athlete_name || row.student_name || row.name || "",
        teamName(data.payload, row.team_id || row.teamId),
        row.status || "",
        row.date || row.incident_date || row.created_at || "",
        row.notes || row.description || "",
      ]),
    ];
    downloadCsv("christwood-safety-cases.csv", rows);
  }

  function downloadVolunteers() {
    const rows = [
      ["Volunteer", "Email", "Status", "Hours", "Event"],
      ...data.signups.map((row) => [
        row.name || row.volunteer_name || "",
        row.email || row.volunteer_email || "",
        row.status || "",
        Number(row.hours || 0).toFixed(2),
        row.event_title || row.eventTitle || "",
      ]),
    ];
    downloadCsv("christwood-volunteers.csv", rows);
  }

  return (
    <div className="stack">
      <SectionHeading
        eyebrow="Reports"
        title="Season reporting"
        description="A live summary of programs, results, safety, volunteers, and budget records."
        actions={<Button icon="download" onClick={downloadSeasonReport}>Download season report</Button>}
      />

      <div className="stats-grid">
        <StatCard label="Programs" value={teams.length} detail={`${rosterCount} athletes on rosters`} icon="users" />
        <StatCard label="Games recorded" value={games.length} detail={`${wins}W · ${losses}L · ${draws}D`} tone="green" icon="reports" />
        <StatCard label="Safety cases" value={openSafety.length} detail={countLabel(data.injuries.length, "total record")} tone="rose" icon="alert" />
        <StatCard label="Volunteer hours" value={volunteerHours.toFixed(1)} detail={`${data.signups.length} signups`} tone="amber" icon="volunteer" />
      </div>

      <Card>
        <SectionHeading
          eyebrow="Programs"
          title="Participation snapshot"
          description="Coach fields are blank when no coach is assigned. They are not filled with placeholder names."
          actions={<Button variant="ghost" icon="download" onClick={downloadParticipation}>Export participation</Button>}
        />
        <DataTable
          empty="No programs are in the live state yet."
          columns={[
            { key: "name", label: "Program", render: (row) => <strong>{row.name}</strong> },
            { key: "season", label: "Season", render: (row) => seasonLabel(row.season) },
            { key: "coach", label: "Coach", render: (row) => row.coach || <Badge tone="amber">Unassigned</Badge> },
            { key: "record", label: "Record", render: (row) => row.record || "0-0" },
            { key: "roster", label: "Roster", render: (row) => (row.roster || []).length },
          ]}
          rows={teams}
        />
      </Card>

      <div className="split-grid">
        <Card>
          <SectionHeading
            eyebrow="Results"
            title="Recent games"
            actions={<Button variant="ghost" icon="download" onClick={downloadSeasonReport}>Export results</Button>}
          />
          <DataTable
            empty="No games have been recorded."
            columns={[
              { key: "date", label: "Date", render: (row) => formatDate(row.date) },
              { key: "team", label: "Program", render: (row) => teamName(data.payload, row.teamId) },
              { key: "opponent", label: "Opponent", render: (row) => row.opponent || "—" },
              { key: "score", label: "Score", render: (row) => score(row) },
              { key: "result", label: "Result", render: (row) => <Badge tone={result(row) === "Win" ? "green" : result(row) === "Loss" ? "rose" : "slate"}>{result(row)}</Badge> },
            ]}
            rows={games.slice(0, 12)}
          />
        </Card>

        <Card>
          <SectionHeading
            eyebrow="Safety"
            title="Cases to follow up"
            actions={<Button variant="ghost" icon="download" onClick={downloadSafety}>Export safety</Button>}
          />
          <DataTable
            empty="No open safety cases."
            columns={[
              { key: "athlete", label: "Athlete", render: (row) => row.athlete_name || row.student_name || row.name || "—" },
              { key: "program", label: "Program", render: (row) => teamName(data.payload, row.team_id || row.teamId) },
              { key: "status", label: "Status", render: (row) => <Badge tone={isOpenSafetyCase(row) ? "rose" : "green"}>{row.status || "Open"}</Badge> },
              { key: "date", label: "Date", render: (row) => formatDate(row.date || row.incident_date) },
            ]}
            rows={data.injuries.slice(0, 12)}
          />
        </Card>
      </div>

      <Card>
        <SectionHeading
          eyebrow="Finance"
          title="Budget and volunteer records"
          description={`${countLabel(data.budgetEntries.length, "budget entry", "budget entries")} · ${countLabel(data.signups.length, "volunteer signup")} · ${countLabel(pendingForms.length, "form")} waiting`}
          actions={<Button variant="ghost" icon="download" onClick={downloadVolunteers}>Export volunteers</Button>}
        />
        <div className="mini-metrics">
          <div><span>Budget total</span><strong>{budget.toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })}</strong></div>
          <div><span>Budget entries</span><strong>{data.budgetEntries.length}</strong></div>
          <div><span>Volunteer hours</span><strong>{volunteerHours.toFixed(1)}</strong></div>
          <div><span>Forms waiting</span><strong>{pendingForms.length}</strong></div>
        </div>
      </Card>
    </div>
  );
}
