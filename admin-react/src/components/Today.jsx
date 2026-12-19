import { Badge, Card, DataTable, EmptyState, SectionHeading, StatCard } from "./ui";
import { Icon } from "./Icon";
import { nextEvents, formatDate, isOpenSafetyCase, isPendingForm } from "../lib/format";
import { mediaAllowed, physicalState } from "../lib/consent";

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function Today({ data, profile }) {
  const events = nextEvents(data.payload, 10);
  const pendingForms = data.forms.filter(isPendingForm);
  const openSafety = data.injuries.filter(isOpenSafetyCase);
  const mediaWithheld = data.eligibility.filter((row) => !mediaAllowed(row));
  const physicalPending = data.eligibility.filter((row) => ["Pending", "Expired", "Not recorded"].includes(physicalState(row)));
  const volunteerPending = data.signups.filter((row) =>
    ["pending", "awaiting", "submitted", "requested"].includes(String(row.status || "").toLowerCase())
  );
  const urgent = data.payload.urgentAlert;
  const urgentText = typeof urgent === "string" ? urgent : urgent?.message || urgent?.text || "";
  const urgentTitle = typeof urgent === "string" ? "Urgent alert" : urgent?.title || "Urgent alert";
  const announcements = (data.payload.announcements || []).slice(0, 3);
  const athleteCount = (data.payload.teams || []).reduce((sum, team) => sum + (team.roster || []).length, 0);

  const actions = [
    { label: "Forms waiting for review", count: pendingForms.length, tone: "amber", href: "#reports" },
    { label: "Media consent withheld", count: mediaWithheld.length, tone: "rose", href: "#consent" },
    { label: "Physicals pending or expired", count: physicalPending.length, tone: "amber", href: "#consent" },
    { label: "Open safety cases", count: openSafety.length, tone: "rose", href: "#reports" },
    { label: "Volunteers awaiting approval", count: volunteerPending.length, tone: "blue", href: "#volunteer" },
  ].filter((item) => item.count > 0);

  return (
    <div className="stack">
      <section className="hero">
        <div>
          <p className="eyebrow">{greeting()}, {profile?.full_name?.split(" ")[0] || "team"}</p>
          <h2>Today at Christwood Athletics</h2>
          <p>One place for the next events, pending paperwork, and the items that need a decision.</p>
        </div>
        <div className="hero-date">
          <span>{new Date().toLocaleDateString("en-IN", { weekday: "long" })}</span>
          <strong>{new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long" })}</strong>
        </div>
      </section>

      {urgentText ? (
        <div className="alert-banner" role="status">
          <Icon name="alert" size={20} />
          <div>
            <strong>{urgentTitle}</strong>
            <p>{urgentText}</p>
          </div>
        </div>
      ) : null}

      <div className="stats-grid">
        <StatCard label="Programs" value={(data.payload.teams || []).length} detail="Active team pages" icon="users" />
        <StatCard label="Athletes on rosters" value={athleteCount} detail="Across all programs" tone="green" icon="shield" />
        <StatCard label="Next 7 days" value={events.filter((event) => event.date <= addDays(7)).length} detail="Games and practices" tone="amber" icon="today" />
        <StatCard label="Open safety cases" value={openSafety.length} detail="Needs follow-up" tone="rose" icon="alert" />
      </div>

      <div className="split-grid">
        <Card>
          <SectionHeading
            eyebrow="Schedule"
            title="Next up"
            description="Games and practices loaded from the live portal state."
            actions={<a className="text-link" href="#reports">Open reports <Icon name="arrow" size={14} /></a>}
          />
          <DataTable
            empty="No upcoming games or practices are scheduled."
            columns={[
              { key: "date", label: "Date", render: (row) => <span className="nowrap">{formatDate(row.date)}</span> },
              { key: "team", label: "Program" },
              {
                key: "title",
                label: "Event",
                render: (row) => (
                  <span>
                    <Badge tone={row.kind === "Game" ? "blue" : "slate"}>{row.kind}</Badge>{" "}
                    {row.title}
                  </span>
                ),
              },
              { key: "time", label: "Time", render: (row) => row.time || "—" },
              { key: "location", label: "Location", render: (row) => row.location || "—" },
            ]}
            rows={events}
          />
        </Card>

        <Card>
          <SectionHeading eyebrow="Action list" title="What needs attention" />
          {actions.length ? (
            <div className="action-list">
              {actions.map((item) => (
                <a className={`action-item action-${item.tone}`} href={item.href} key={item.label}>
                  <span className="action-count">{item.count}</span>
                  <span>{item.label}</span>
                  <Icon name="arrow" size={15} />
                </a>
              ))}
            </div>
          ) : (
            <EmptyState title="Nothing is waiting" detail="Forms, consent, physicals, safety cases, and volunteer approvals are clear." />
          )}
        </Card>
      </div>

      <Card>
        <SectionHeading eyebrow="Communications" title="Latest announcements" />
        {announcements.length ? (
          <div className="announcement-list">
            {announcements.map((item, index) => (
              <article className="announcement" key={item.id || index}>
                <div>
                  <strong>{item.title || "Athletics update"}</strong>
                  <p>{item.body || item.message || item.text || ""}</p>
                </div>
                <span>{item.date ? formatDate(item.date) : ""}</span>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title="No announcements published" detail="Announcements from the portal will appear here." />
        )}
      </Card>
    </div>
  );
}

function addDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}
