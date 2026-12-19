import { Badge, Button, Card, DataTable, SectionHeading, StatCard } from "./ui";
import { downloadCsv } from "../lib/csv";
import { teamName } from "../lib/format";
import {
  eligibilityState,
  mediaAllowed,
  needsAttention,
  physicalState,
  studentEmail,
  studentName,
  teamIdOf,
} from "../lib/consent";

function travelKey(row) {
  return studentEmail(row) || studentName(row).toLowerCase();
}

export function Consent({ data }) {
  const travel = new Map();
  data.travel.forEach((row) => travel.set(travelKey(row), row));

  const rows = data.eligibility.map((row) => {
    const travelRecord = travel.get(travelKey(row)) || travel.get(studentEmail(row));
    return {
      ...row,
      _name: studentName(row),
      _team: teamName(data.payload, teamIdOf(row)),
      _media: mediaAllowed(row),
      _physical: physicalState(row),
      _eligibility: eligibilityState(row),
      _travel: Boolean(travelRecord),
      _attention: needsAttention(row),
    };
  });

  const mediaWithheld = rows.filter((row) => !row._media);
  const physicalPending = rows.filter((row) => ["Pending", "Expired", "Not recorded"].includes(row._physical));
  const travelOnFile = rows.filter((row) => row._travel);
  const attention = rows.filter((row) => row._attention);

  function downloadRegister() {
    downloadCsv("christwood-consent-register.csv", [
      ["Athlete", "Email", "Program", "Physical", "Media consent", "Travel consent", "Eligibility", "Needs attention"],
      ...rows.map((row) => [
        row._name,
        studentEmail(row),
        row._team,
        row._physical,
        row._media ? "Allowed" : "Withheld",
        row._travel ? "On file" : "Missing",
        row._eligibility,
        row._attention ? "Yes" : "No",
      ]),
    ]);
  }

  return (
    <div className="stack">
      <SectionHeading
        eyebrow="Consent"
        title="Medical and media readiness"
        description="A single register for physicals, media consent, travel consent, and eligibility gaps."
        actions={<Button icon="download" onClick={downloadRegister}>Download register</Button>}
      />

      <div className="stats-grid">
        <StatCard label="Athletes in register" value={rows.length} detail={`${travelOnFile.length} travel consents on file`} icon="users" />
        <StatCard label="Media consent withheld" value={mediaWithheld.length} detail="Do not publish photos" tone="rose" icon="shield" />
        <StatCard label="Physicals pending" value={physicalPending.length} detail="Pending, expired, or missing" tone="amber" icon="file" />
        <StatCard label="Needs attention" value={attention.length} detail="One or more gaps" tone="rose" icon="alert" />
      </div>

      <Card>
        <SectionHeading
          eyebrow="Register"
          title="Athlete consent status"
          description="Missing travel consent means no matching travel record was found for that athlete."
        />
        <DataTable
          empty="No eligibility records are available yet."
          columns={[
            { key: "name", label: "Athlete", render: (row) => <strong>{row._name}</strong> },
            { key: "team", label: "Program", render: (row) => row._team },
            {
              key: "physical",
              label: "Physical",
              render: (row) => (
                <Badge tone={row._physical === "Current" ? "green" : row._physical === "Pending" ? "amber" : "rose"}>
                  {row._physical}
                </Badge>
              ),
            },
            {
              key: "media",
              label: "Media",
              render: (row) => <Badge tone={row._media ? "green" : "rose"}>{row._media ? "Allowed" : "Withheld"}</Badge>,
            },
            {
              key: "travel",
              label: "Travel",
              render: (row) => <Badge tone={row._travel ? "green" : "amber"}>{row._travel ? "On file" : "Missing"}</Badge>,
            },
            { key: "eligibility", label: "Eligibility", render: (row) => row._eligibility },
            {
              key: "attention",
              label: "Attention",
              render: (row) => (row._attention ? <Badge tone="amber">Follow up</Badge> : <Badge tone="green">Clear</Badge>),
            },
          ]}
          rows={rows}
        />
      </Card>
    </div>
  );
}
