// Role-aware "Today" cockpit for the Admin Center. It only reads existing
// portal data and links into the section that owns each action.
(function (root) {
  "use strict";

  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const session = () => (typeof currentSession !== "undefined" ? currentSession : null);
  const appState = () => (typeof state !== "undefined" ? state : null);
  const db = () => (typeof supabaseClient !== "undefined" ? supabaseClient : null);
  const isAd = () => session()?.role === "AD";
  const canManage = teamId => isAd() || (typeof canStaffManageTeam === "function" && canStaffManageTeam(session(), teamId));
  const teams = () => appState()?.teams || [];
  const teamName = teamId => teams().find(team => String(team.id) === String(teamId))?.name || teamId || "Program";
  const localIso = (date = new Date()) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  const formatDate = value => {
    if (!value) return "";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  };
  const formatDateTime = value => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };
  const daysFromNow = value => {
    if (!value) return null;
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    if (Number.isNaN(date.getTime())) return null;
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    return Math.round((date - today) / 86400000);
  };
  const badge = (text, tone = "slate") => {
    const tones = {
      slate: "bg-slate-100 text-slate-700",
      sky: "bg-sky-100 text-sky-800",
      emerald: "bg-emerald-100 text-emerald-800",
      amber: "bg-amber-100 text-amber-800",
      rose: "bg-rose-100 text-rose-800",
      violet: "bg-violet-100 text-violet-800"
    };
    return `<span class="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${tones[tone] || tones.slate}">${esc(text)}</span>`;
  };
  const card = (title, body, subtitle = "") => `
    <section class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div class="mb-3">
        <h3 class="font-display text-base font-bold uppercase text-christwood-blue">${esc(title)}</h3>
        ${subtitle ? `<p class="mt-1 text-[11px] text-slate-500">${esc(subtitle)}</p>` : ""}
      </div>
      ${body}
    </section>`;

  function managedTeams() {
    return teams().filter(team => canManage(team.id));
  }

  function managedTeamIds() {
    return managedTeams().map(team => String(team.id));
  }

  function rosterEmails(teamRows = managedTeams()) {
    return [...new Set(teamRows.flatMap(team => (team.roster || [])
      .map(player => String(player.email || "").toLowerCase().trim())
      .filter(email => email.includes("@"))))];
  }

  function upcomingEvents(teamIds, limit = 6) {
    const today = localIso();
    const games = (appState()?.games || [])
      .filter(game => teamIds.includes(String(game.teamId)))
      .filter(game => game.date && game.date >= today && game.status !== "Cancelled")
      .map(game => ({
        kind: "Game",
        id: game.id,
        teamId: game.teamId,
        date: game.date,
        time: game.time || "",
        title: `${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "Opponent"}`,
        location: game.location || "",
        status: game.status || "Upcoming"
      }));
    const practices = (appState()?.practices || [])
      .filter(practice => teamIds.includes(String(practice.teamId)))
      .filter(practice => practice.date && practice.date >= today)
      .map(practice => ({
        kind: "Practice",
        id: practice.id,
        teamId: practice.teamId,
        date: practice.date,
        time: practice.time || "",
        title: practice.title || "Team practice",
        location: practice.location || "",
        status: "Scheduled"
      }));
    return [...games, ...practices]
      .sort((left, right) => String(left.date).localeCompare(String(right.date)) || String(left.time).localeCompare(String(right.time)))
      .slice(0, limit);
  }

  async function safeQuery(label, query, warnings) {
    try {
      const result = await query();
      if (result?.error) throw result.error;
      return result?.data || [];
    } catch (error) {
      warnings.push(`${label}: ${error?.message || "could not load"}`);
      return [];
    }
  }

  async function collectData() {
    const teamRows = managedTeams();
    const teamIds = teamRows.map(team => String(team.id));
    const emails = rosterEmails(teamRows);
    const warnings = [];
    const today = localIso();
    const inThirtyDays = localIso(new Date(Date.now() + 30 * 86400000));
    const twoWeeksAgo = localIso(new Date(Date.now() - 14 * 86400000));

    const [eligibility, forms, checkouts, volunteerEvents, volunteerSignups, weather] = await Promise.all([
      emails.length
        ? safeQuery("Eligibility", () => db()
          .from("csw_athlete_eligibility")
          .select("student_email,student_name,physical_status,physical_expires_on,media_consent")
          .in("student_email", emails)
          .limit(1000), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Forms", () => db()
          .from("csw_team_form_submissions")
          .select("id,form_id,team_id,submitted_by,created_at,status")
          .in("team_id", teamIds)
          .order("created_at", { ascending: false })
          .limit(300), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Equipment", () => db()
          .from("csw_equipment_checkouts")
          .select("id,team_id,equipment_id,due_at,checked_out_at")
          .in("team_id", teamIds)
          .is("returned_at", null)
          .order("due_at", { ascending: true })
          .limit(300), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Volunteer events", () => db()
          .from("csw_volunteer_events")
          .select("id,team_id,title,event_date")
          .in("team_id", teamIds)
          .gte("event_date", twoWeeksAgo)
          .lte("event_date", today)
          .order("event_date", { ascending: false })
          .limit(100), warnings)
        : Promise.resolve([]),
      teamIds.length
        ? safeQuery("Volunteer signups", () => db()
          .from("csw_volunteer_signups")
          .select("id,event_id,team_id,name,email,hours,status")
          .in("team_id", teamIds)
          .limit(1000), warnings)
        : Promise.resolve([]),
      isAd()
        ? safeQuery("Weather", () => db()
          .from("csw_weather_alerts")
          .select("checked_at,status,action,heat_index_c,lightning_km,aqi")
          .order("checked_at", { ascending: false })
          .limit(1), warnings)
        : Promise.resolve([])
    ]);

    const formsToReview = forms.filter(row => !row.status || row.status === "new" || row.status === "in_review");
    const physicals = eligibility.filter(row => {
      if (row.physical_status === "expired") return true;
      if (row.physical_status === "pending") return true;
      const days = daysFromNow(row.physical_expires_on);
      return days !== null && days <= 30;
    });
    const now = Date.now();
    const overdueEquipment = checkouts.filter(row => row.due_at && new Date(row.due_at).getTime() < now);
    const eventById = new Map(volunteerEvents.map(event => [String(event.id), event]));
    const missingVolunteerHours = volunteerSignups.filter(signup => {
      const event = eventById.get(String(signup.event_id));
      return event && Number(signup.hours || 0) <= 0 && signup.status !== "declined";
    });
    const notifications = (root.AdvancedFeatures?.state?.notifications || []).filter(item => !item.read_at && !item.read);

    return {
      teamRows,
      teamIds,
      emails,
      warnings,
      eligibility,
      forms,
      formsToReview,
      checkouts,
      overdueEquipment,
      volunteerEvents,
      volunteerSignups,
      missingVolunteerHours,
      weather: weather[0] || null,
      notifications,
      physicals,
      upcoming: upcomingEvents(teamIds),
      todayEvents: upcomingEvents(teamIds, 20).filter(event => event.date === today)
    };
  }

  function kpi(label, value, detail, tone = "sky") {
    const tones = {
      sky: "border-sky-200 bg-sky-50 text-sky-900",
      emerald: "border-emerald-200 bg-emerald-50 text-emerald-900",
      amber: "border-amber-200 bg-amber-50 text-amber-900",
      rose: "border-rose-200 bg-rose-50 text-rose-900",
      slate: "border-slate-200 bg-slate-50 text-slate-900"
    };
    return `<div class="rounded-2xl border p-4 ${tones[tone] || tones.sky}">
      <div class="text-[10px] font-bold uppercase tracking-wider opacity-70">${esc(label)}</div>
      <div class="mt-1 text-2xl font-extrabold">${esc(value)}</div>
      <div class="mt-1 text-[11px] opacity-80">${esc(detail)}</div>
    </div>`;
  }

  function actionRow({ title, detail, count, tone, tab, action, label }) {
    const handler = action || `switchAdminTab('${tab}', { scroll: true })`;
    return `<div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 py-3 last:border-0">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2"><span class="text-sm font-bold text-slate-900">${esc(title)}</span>${count ? badge(count, tone) : badge("Clear", "emerald")}</div>
        <p class="mt-0.5 text-[11px] text-slate-500">${esc(detail)}</p>
      </div>
      <button type="button" onclick="${handler}" class="rounded-xl bg-christwood-blue px-3 py-1.5 text-[11px] font-bold text-white hover:bg-christwood-royal">${esc(label)}</button>
    </div>`;
  }

  function renderNextUp(data) {
    if (!data.upcoming.length) {
      return `<p class="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">No upcoming contests or practices are posted for your programs.</p>`;
    }
    return `<div class="space-y-2">
      ${data.upcoming.map(event => `<div class="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200 p-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            ${badge(event.kind, event.kind === "Game" ? "violet" : "sky")}
            <span class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${esc(teamName(event.teamId))}</span>
          </div>
          <div class="mt-1 text-sm font-bold text-slate-900">${esc(event.title)}</div>
          <div class="text-[11px] text-slate-500">${esc(formatDate(event.date))}${event.time ? ` · ${esc(event.time)}` : ""}${event.location ? ` · ${esc(event.location)}` : ""}</div>
        </div>
        <button type="button" onclick="switchAdminTab('${event.kind === "Game" ? "games" : "practices"}', { scroll: true })" class="rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-200">Open</button>
      </div>`).join("")}
    </div>`;
  }

  function renderTodayActions(data) {
    const rows = [];
    if (data.todayEvents.length) {
      rows.push({
        title: "Take attendance",
        detail: `${data.todayEvents.length} event(s) on today's schedule. Open attendance mode and mark the roster.`,
        count: data.todayEvents.length,
        tone: "sky",
        tab: "attendance",
        label: "Attendance"
      });
    }
    rows.push({
      title: "Forms waiting for review",
      detail: data.formsToReview.length ? "New or in-review responses need a decision." : "No form responses are waiting.",
      count: data.formsToReview.length,
      tone: "amber",
      tab: "forms",
      label: "Review forms"
    });
    rows.push({
      title: "Physicals expiring or missing",
      detail: data.physicals.length ? "Athletes with pending, expired, or soon-to-expire physicals." : "All recorded physicals are current.",
      count: data.physicals.length,
      tone: "rose",
      tab: isAd() ? "nurse" : "safety",
      label: "Open physicals"
    });
    rows.push({
      title: "Overdue equipment",
      detail: data.overdueEquipment.length ? "Checked-out equipment is past its due date." : "No equipment is overdue.",
      count: data.overdueEquipment.length,
      tone: "rose",
      tab: "sportpages",
      label: "Equipment"
    });
    rows.push({
      title: "Volunteer hours missing",
      detail: data.missingVolunteerHours.length ? "Past shifts still have no hours recorded." : "Past volunteer shifts have hours recorded.",
      count: data.missingVolunteerHours.length,
      tone: "amber",
      tab: "volunteers",
      label: "Volunteers"
    });
    rows.push({
      title: "Unread notifications",
      detail: data.notifications.length ? "Alerts, mentions, or system updates are unread." : "No unread notifications.",
      count: data.notifications.length,
      tone: "sky",
      action: "AdvancedFeatures.toggleNotifications()",
      label: "Notifications"
    });
    return rows.map(actionRow).join("");
  }

  function renderWeather(data) {
    const urgent = appState()?.urgentAlert;
    const alert = data.weather;
    if (!urgent?.active && !alert) {
      return `<p class="text-sm text-slate-500">No weather alert or urgent notice is active.</p>`;
    }
    return `<div class="space-y-2">
      ${urgent?.active ? `<div class="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"><div class="text-[10px] font-bold uppercase tracking-wider">Urgent notice</div><div class="mt-1 font-bold">${esc(urgent.message || "Urgent notice active")}</div></div>` : ""}
      ${alert ? `<div class="rounded-xl border border-slate-200 p-3 text-sm">
        <div class="flex flex-wrap items-center gap-2">${badge(alert.status || "checked", alert.status === "alert" ? "rose" : alert.status === "watch" ? "amber" : "emerald")}<span class="text-[11px] text-slate-500">${esc(formatDateTime(alert.checked_at))}</span></div>
        <div class="mt-1 text-[12px] text-slate-700">Heat ${esc(alert.heat_index_c ?? "—")}°C · Lightning ${esc(alert.lightning_km ?? "—")} km · AQI ${esc(alert.aqi ?? "—")}</div>
        ${alert.action ? `<div class="mt-1 text-[12px] font-bold text-slate-900">${esc(alert.action)}</div>` : ""}
        <button type="button" onclick="switchAdminTab('safetyops', { scroll: true })" class="mt-2 rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-700">Open safety &amp; weather</button>
      </div>` : ""}
    </div>`;
  }

  function renderQuickLinks() {
    const links = [
      ["games", "Games & Contests"],
      ["practices", "Practices"],
      ["attendance", "Attendance"],
      ["forms", "Forms"],
      ["volunteers", "Volunteers"],
      ["sportpages", "Team Ops"],
      ["privacy", "Consent & Privacy"]
    ];
    if (isAd()) {
      links.push(["reports", "Season Reports"], ["operations", "Bus & Weather"]);
    }
    return `<div class="flex flex-wrap gap-2">${links.map(([tab, label]) => `<button type="button" onclick="switchAdminTab('${tab}', { scroll: true })" class="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 hover:border-christwood-royal hover:text-christwood-royal">${esc(label)}</button>`).join("")}</div>`;
  }

  async function renderPanel() {
    const target = $("admin-panel-today");
    if (!target) return;
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500 shadow-sm">Building today's action list…</div>`;
    const data = await collectData();
    const roleLabel = isAd() ? "Athletic Director" : "Coach";
    const scope = isAd() ? "All programs" : `${data.teamRows.length} assigned program(s)`;
    target.innerHTML = `
      <div class="space-y-5">
        <div class="rounded-2xl border border-slate-200 bg-gradient-to-r from-christwood-blue to-christwood-royal p-5 text-white shadow-sm sm:p-6">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div class="text-[10px] font-bold uppercase tracking-[0.18em] text-sky-100">Today</div>
              <h2 class="mt-1 font-display text-2xl font-bold uppercase sm:text-3xl">${esc(new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }))}</h2>
              <p class="mt-1 text-xs text-sky-100">${esc(roleLabel)} · ${esc(scope)} · One screen for the actions that need you now.</p>
            </div>
            <button type="button" onclick="TodayCenter.renderPanel()" class="rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white ring-1 ring-white/30 hover:bg-white/25">Refresh</button>
          </div>
        </div>

        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          ${kpi("Next event", data.upcoming[0] ? formatDate(data.upcoming[0].date) : "—", data.upcoming[0] ? data.upcoming[0].title : "Nothing scheduled", "sky")}
          ${kpi("Forms to review", data.formsToReview.length, data.formsToReview.length ? "Waiting for a decision" : "All clear", data.formsToReview.length ? "amber" : "emerald")}
          ${kpi("Physicals", data.physicals.length, data.physicals.length ? "Expiring, pending, or expired" : "All current", data.physicals.length ? "rose" : "emerald")}
          ${kpi("Unread", data.notifications.length, data.notifications.length ? "Notifications to read" : "Inbox clear", data.notifications.length ? "sky" : "emerald")}
        </div>

        <div class="grid gap-4 xl:grid-cols-2">
          ${card("Next up", renderNextUp(data), "Your next contests and practices.")}
          ${card("Do today", renderTodayActions(data), "Each action opens the section that owns it.")}
        </div>

        <div class="grid gap-4 xl:grid-cols-2">
          ${card("Weather & urgent notice", renderWeather(data), "Latest weather check and school-wide alert.")}
          ${card("Quick links", renderQuickLinks(), "Jump straight to the tools you use most.")}
        </div>

        ${data.warnings.length ? `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-[11px] text-amber-900"><div class="font-bold uppercase tracking-wider">Some data could not load</div><ul class="mt-1 list-disc pl-4">${data.warnings.map(item => `<li>${esc(item)}</li>`).join("")}</ul><p class="mt-1">The rest of the page is still usable.</p></div>` : ""}
      </div>`;
  }

  root.TodayCenter = { renderPanel };
})(typeof window !== "undefined" ? window : globalThis);
