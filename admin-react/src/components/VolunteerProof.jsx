import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Card, DataTable, EmptyState, SectionHeading, StatCard } from "./ui";

const VERIFIED = new Set(["approved", "completed", "verified", "confirmed", "complete", "done", ""]);

function eventFor(signup, events) {
  return events.find((event) => String(event.id) === String(signup.event_id || signup.eventId));
}

function groupVolunteers(signups, events) {
  const groups = new Map();
  signups.forEach((signup) => {
    const email = String(signup.email || signup.volunteer_email || "").trim().toLowerCase();
    const name = String(signup.name || signup.volunteer_name || email || "Volunteer").trim();
    const key = email || name.toLowerCase();
    const event = eventFor(signup, events);
    const hours = Number(signup.hours ?? signup.total_hours ?? 0);
    const status = String(signup.status || "").trim().toLowerCase();
    const row = {
      id: signup.id || `${key}-${signup.event_id || signup.event_title || ""}-${hours}`,
      eventDate: signup.event_date || signup.eventDate || signup.date || event?.event_date || event?.date || "",
      eventTitle: signup.event_title || signup.eventTitle || event?.title || "Volunteer event",
      role: signup.role || signup.volunteer_role || "Volunteer",
      hours: Number.isFinite(hours) ? hours : 0,
      status: status || "approved",
      verified: VERIFIED.has(status),
    };
    if (!groups.has(key)) {
      groups.set(key, { key, name, email, rows: [], hours: 0, verifiedHours: 0, pending: 0 });
    }
    const group = groups.get(key);
    group.rows.push(row);
    group.hours += row.hours;
    if (row.verified) group.verifiedHours += row.hours;
    else group.pending += 1;
  });
  return [...groups.values()]
    .map((group) => ({
      ...group,
      rows: group.rows.sort((left, right) => String(left.eventDate).localeCompare(String(right.eventDate))),
    }))
    .sort((left, right) => right.verifiedHours - left.verifiedHours || left.name.localeCompare(right.name));
}

function fallbackLetter(volunteer, profile) {
  const lines = [
    "CHRISTWOOD SCHOOL",
    "Athletics Department",
    "No 23, Vengadamangalam Main Road, Ponmar, Chennai 600 048",
    "",
    "VOLUNTEER SERVICE VERIFICATION",
    "",
    `Volunteer: ${volunteer.name}`,
    volunteer.email ? `Email: ${volunteer.email}` : "",
    `Total verified hours: ${volunteer.verifiedHours.toFixed(2)}`,
    "",
    ...volunteer.rows
      .filter((row) => row.verified)
      .map((row) => `${row.eventDate || "Date not set"} · ${row.eventTitle} · ${row.role} · ${row.hours.toFixed(2)} hours`),
    "",
    `Verified by: ${profile?.full_name || "Athletics Office"}`,
    `Issued: ${new Date().toLocaleDateString("en-IN")}`,
  ].filter(Boolean);
  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `christwood-volunteer-proof-${volunteer.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function VolunteerProof({ data, profile }) {
  const volunteers = useMemo(() => groupVolunteers(data.signups, data.events), [data.signups, data.events]);
  const [selectedKey, setSelectedKey] = useState("");
  const selected = volunteers.find((volunteer) => volunteer.key === selectedKey) || volunteers[0];

  useEffect(() => {
    if (!selectedKey && volunteers[0]) setSelectedKey(volunteers[0].key);
  }, [selectedKey, volunteers]);

  const verifiedRows = selected?.rows.filter((row) => row.verified) || [];

  function downloadProof() {
    if (!selected) return;
    const proof = {
      volunteerName: selected.name,
      volunteerEmail: selected.email,
      totalHours: selected.verifiedHours,
      rows: verifiedRows,
      issuedBy: profile?.full_name || "Christwood Athletics",
      issuedAt: new Date(),
    };
    if (window.VolunteerProof?.download) {
      window.VolunteerProof.download(proof);
    } else {
      fallbackLetter(selected, profile);
    }
  }

  async function shareProof() {
    if (!selected) return;
    const proof = {
      volunteerName: selected.name,
      volunteerEmail: selected.email,
      totalHours: selected.verifiedHours,
      rows: verifiedRows,
      issuedBy: profile?.full_name || "Christwood Athletics",
      issuedAt: new Date(),
    };
    if (window.VolunteerProof?.share) {
      const shared = await window.VolunteerProof.share(proof);
      if (shared) return;
    }
    downloadProof();
  }

  return (
    <div className="stack">
      <SectionHeading
        eyebrow="Volunteer proof"
        title="Verified service letters"
        description="Generate the same PDF letter used by the main portal, from approved volunteer hours."
      />

      <div className="stats-grid">
        <StatCard label="Volunteers" value={volunteers.length} detail={`${data.signups.length} signup records`} icon="volunteer" />
        <StatCard label="Verified hours" value={volunteers.reduce((sum, volunteer) => sum + volunteer.verifiedHours, 0).toFixed(1)} detail="Approved or completed" tone="green" icon="check" />
        <StatCard label="Pending approvals" value={volunteers.reduce((sum, volunteer) => sum + volunteer.pending, 0)} detail="Not included in letters" tone="amber" icon="alert" />
      </div>

      <div className="split-grid volunteer-grid">
        <Card>
          <SectionHeading eyebrow="Select" title="Volunteer" />
          {volunteers.length ? (
            <div className="volunteer-list">
              {volunteers.map((volunteer) => (
                <button
                  type="button"
                  key={volunteer.key}
                  className={`volunteer-row ${selected?.key === volunteer.key ? "active" : ""}`}
                  onClick={() => setSelectedKey(volunteer.key)}
                >
                  <span className="avatar small">{volunteer.name.slice(0, 1).toUpperCase()}</span>
                  <span className="volunteer-copy">
                    <strong>{volunteer.name}</strong>
                    <small>{volunteer.email || "No email on file"}</small>
                  </span>
                  <span className="volunteer-hours">
                    <strong>{volunteer.verifiedHours.toFixed(1)}</strong>
                    <small>hours</small>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState title="No volunteer signups yet" detail="Approved volunteer hours will appear here." />
          )}
        </Card>

        <Card>
          <SectionHeading
            eyebrow="Preview"
            title={selected ? selected.name : "No volunteer selected"}
            actions={
              selected ? (
                <div className="section-actions">
                  <Button variant="ghost" icon="download" onClick={shareProof}>Share</Button>
                  <Button icon="download" onClick={downloadProof}>Download PDF</Button>
                </div>
              ) : null
            }
          />
          {selected ? (
            <>
              <div className="letterhead">
                <img src="../christwood-logo-192.png" alt="" width="44" height="44" />
                <div>
                  <strong>Christwood School</strong>
                  <span>Athletics Department · Volunteer Service Verification</span>
                </div>
              </div>
              <p className="letter-copy">
                This letter confirms that <strong>{selected.name}</strong>
                {selected.email ? ` (${selected.email})` : ""} contributed{" "}
                <strong>{selected.verifiedHours.toFixed(2)} verified volunteer hours</strong> to Christwood School Athletics.
              </p>
              {selected.pending ? (
                <p className="letter-note"><Badge tone="amber">{selected.pending} pending</Badge> Pending signups are excluded from the letter.</p>
              ) : null}
              <DataTable
                empty="No approved shifts are recorded for this volunteer."
                columns={[
                  { key: "eventDate", label: "Date", render: (row) => row.eventDate || "—" },
                  { key: "eventTitle", label: "Event" },
                  { key: "role", label: "Role" },
                  { key: "hours", label: "Hours", render: (row) => row.hours.toFixed(2) },
                ]}
                rows={verifiedRows}
              />
              <div className="signature">
                <span>Verified by</span>
                <strong>{profile?.full_name || "Athletics Office"}</strong>
                <small>Issued {new Date().toLocaleDateString("en-IN")}</small>
              </div>
            </>
          ) : (
            <EmptyState title="Choose a volunteer" detail="Select a volunteer to preview their service letter." />
          )}
        </Card>
      </div>
    </div>
  );
}
