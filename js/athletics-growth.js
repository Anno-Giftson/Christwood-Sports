// Athletics growth suite: record book, scouting, playing time, highlight reels,
// sponsor fulfillment, concessions, facility maintenance, surveys, trip packets,
// athlete development reports, mentor network, weather automation, FAQ,
// social graphics, and scoreboard kiosk mode.
(function () {
  "use strict";

  const G = window.AthleticsGrowth = window.AthleticsGrowth || {};
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const sb = () => (typeof supabaseClient !== "undefined" ? supabaseClient : null);
  const session = () => (typeof currentSession !== "undefined" ? currentSession : null);
  const appState = () => (typeof state !== "undefined" ? state : {});
  const isAd = () => session()?.role === "AD";
  const isStaff = () => ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(session()?.role);
  const teams = () => appState().teams || [];
  const teamName = teamId => teams().find(team => String(team.id) === String(teamId))?.name || teamId || "Unassigned";
  const fmtDate = value => {
    if (!value) return "—";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  const fmtDateTime = value => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };
  const money = cents => `$${(Number(cents || 0) / 100).toFixed(2)}`;
  const safeUrl = value => {
    try {
      const url = new URL(String(value || ""));
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch { return ""; }
  };
  const chip = (label, tone = "slate") => {
    const tones = {
      green: "bg-emerald-100 text-emerald-800 border-emerald-200",
      amber: "bg-amber-100 text-amber-800 border-amber-200",
      red: "bg-rose-100 text-rose-800 border-rose-200",
      sky: "bg-sky-100 text-sky-800 border-sky-200",
      violet: "bg-violet-100 text-violet-800 border-violet-200",
      slate: "bg-slate-100 text-slate-700 border-slate-200"
    };
    return `<span class="inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${tones[tone] || tones.slate}">${esc(label)}</span>`;
  };
  const panel = (title, subtitle, body) => `<div class="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
    <div class="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div><h2 class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(title)}</h2><p class="text-xs text-slate-500 mt-1">${esc(subtitle)}</p></div>
    </div>
    ${body}
  </div>`;
  const teamOptionArray = (selected = "", includeAll = false) => [
    ...(includeAll ? [{ value: "", label: "All sports" }] : []),
    ...teams().map(team => ({ value: team.id, label: team.name }))
  ];
  const gameOptionArray = (selected = "") => [
    { value: "", label: "No contest / practice" },
    ...(appState().games || []).slice(0, 300).map(game => ({ value: game.id, label: `${teamName(game.teamId)} ${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "Opponent"} · ${fmtDate(game.date)}` }))
  ];
  const confirmAction = async (title, message, confirmLabel = "Delete") => {
    if (typeof appConfirm !== "function") return false;
    return appConfirm({ title, message, confirmLabel });
  };
  const downloadCsv = (filename, rows) => {
    const csv = rows.map(row => row.map(cell => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const printHtml = (title, body) => {
    const win = window.open("", "_blank");
    if (!win) return toast("Allow pop-ups to print this page.", "error");
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      body{font-family:ui-sans-serif,system-ui,sans-serif;padding:28px;color:#0f172a;line-height:1.5}
      h1{font-size:24px;margin:0 0 4px;color:#0b2341;text-transform:uppercase}
      h2{font-size:16px;margin:22px 0 6px;color:#004088;text-transform:uppercase}
      .meta{color:#64748b;font-size:12px;margin-bottom:18px}
      table{width:100%;border-collapse:collapse;font-size:12px}
      th,td{border:1px solid #cbd5e1;padding:7px;text-align:left;vertical-align:top}
      th{background:#f1f5f9}
      .note{white-space:pre-line}
      @media print{body{padding:0}}
    </style></head><body>${body}</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  const TOOLS = [
    { id: "record-book", label: "All-Time Record Book", badge: "RB", render: () => renderCrud("record-book", recordBookConfig()) },
    { id: "scouting", label: "Opponent Scouting", badge: "SC", render: () => renderCrud("scouting", scoutingConfig()) },
    { id: "playing-time", label: "Playing Time & Rotation", badge: "PT", render: () => renderCrud("playing-time", playingTimeConfig()) },
    { id: "highlight-reels", label: "Highlight Reel Builder", badge: "HR", render: renderHighlightReels },
    { id: "social-graphics", label: "Social Score Graphics", badge: "SG", render: renderSocialGraphics },
    { id: "sponsor-deliverables", label: "Sponsor Fulfillment", badge: "SF", render: () => renderCrud("sponsor-deliverables", sponsorConfig()) },
    { id: "concessions", label: "Concessions Inventory", badge: "CI", render: renderConcessions },
    { id: "facility-maintenance", label: "Facility Maintenance", badge: "FM", render: () => renderCrud("facility-maintenance", facilityConfig()) },
    { id: "surveys", label: "Parent Pulse Surveys", badge: "PS", render: () => renderCrud("surveys", surveyConfig()) },
    { id: "trip-packets", label: "Trip Packets", badge: "TP", render: () => renderCrud("trip-packets", tripConfig()) },
    { id: "development-reports", label: "Athlete Development", badge: "AD", render: () => renderCrud("development-reports", developmentConfig()) },
    { id: "mentor-network", label: "Alumni Mentors", badge: "AM", render: () => renderCrud("mentor-network", mentorConfig()) },
    { id: "weather-automation", label: "Weather Automation", badge: "WA", render: renderWeatherAutomation },
    { id: "faq", label: "Public FAQ", badge: "FQ", render: () => renderCrud("faq", faqConfig()) },
    { id: "kiosk", label: "Scoreboard Kiosk", badge: "SK", render: renderKiosk }
  ];

  let activeTool = "record-book";

  function fieldHtml(field, value) {
    const id = `ag-field-${field.name}`;
    const label = `<label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">${esc(field.label || field.name)}${field.required ? " *" : ""}</label>`;
    const common = `id="${id}" name="${esc(field.name)}" ${field.required ? "required" : ""}`;
    let control = "";
    if (field.type === "textarea" || field.type === "json") {
      control = `<textarea ${common} rows="${field.rows || 3}" maxlength="${field.maxlength || 8000}" placeholder="${esc(field.placeholder || "")}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(value ?? "")}</textarea>`;
    } else if (field.type === "select") {
      const options = typeof field.options === "function" ? field.options() : (field.options || []);
      if (typeof options === "string") {
        control = `<select ${common} class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs">${options}</select>`;
      } else {
      control = `<select ${common} class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs">${options.map(option => {
        const optionValue = typeof option === "string" ? option : option.value;
        const optionLabel = typeof option === "string" ? option : (option.label || option.value);
        return `<option value="${esc(optionValue)}" ${String(optionValue) === String(value ?? "") ? "selected" : ""}>${esc(optionLabel)}</option>`;
      }).join("")}</select>`;
      }
    } else if (field.type === "checkbox") {
      return `<label class="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"><input id="${id}" name="${esc(field.name)}" type="checkbox" ${value ? "checked" : ""} class="rounded border-slate-300" /> ${esc(field.label || field.name)}</label>`;
    } else if (field.type === "number") {
      control = `<input ${common} type="number" min="${field.min ?? ""}" max="${field.max ?? ""}" step="${field.step || "any"}" value="${esc(value ?? "")}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />`;
    } else if (field.type === "date") {
      control = `<input ${common} type="date" value="${esc(value ?? "")}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />`;
    } else {
      control = `<input ${common} type="${field.type === "email" ? "email" : field.type === "url" ? "url" : "text"}" value="${esc(value ?? "")}" maxlength="${field.maxlength || 500}" placeholder="${esc(field.placeholder || "")}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />`;
    }
    return `<div class="${field.wide ? "sm:col-span-2" : ""}">${label}${control}</div>`;
  }

  function payloadFromForm(form, fields) {
    const payload = {};
    fields.forEach(field => {
      const input = form.elements[field.name];
      if (!input) return;
      if (field.type === "checkbox") {
        payload[field.name] = Boolean(input.checked);
      } else if (field.type === "number") {
        payload[field.name] = input.value === "" ? (field.nullable ? null : 0) : Number(input.value);
      } else if (field.type === "json") {
        try { payload[field.name] = JSON.parse(input.value || "[]"); }
        catch { payload[field.name] = []; }
      } else if (field.type === "date" && !input.value) {
        payload[field.name] = null;
      } else if (field.name.endsWith("_id") && !String(input.value).trim()) {
        payload[field.name] = null;
      } else {
        payload[field.name] = String(input.value || "").trim();
      }
    });
    return payload;
  }

  function rowValue(row, key) {
    return row?.[key] ?? "";
  }

  async function loadRows(config) {
    let query = sb().from(config.table).select("*");
    if (config.order) query = query.order(config.order.column || "created_at", { ascending: Boolean(config.order.ascending) });
    const { data, error } = await query.limit(config.limit || 300);
    if (error) throw new Error(error.message);
    return data || [];
  }

  async function renderCrud(toolId, config, hostOverride = null) {
    const host = hostOverride || $("ag-content");
    if (!host) return;
    let editingId = null;
    host.innerHTML = `<div class="csw-growth__card"><p class="text-sm text-slate-500">Loading ${esc(config.title)}...</p></div>`;
    let rows = [];
    try { rows = await loadRows(config); }
    catch (error) {
      host.innerHTML = `<div class="csw-growth__card"><p class="text-sm text-rose-700">Could not load ${esc(config.title)}: ${esc(error.message)}</p><p class="mt-2 text-xs text-slate-500">The database migration may not be applied yet.</p></div>`;
      return;
    }
    editingId = null;
    const columns = config.columns || config.fields.map(field => ({ label: field.label || field.name, render: row => esc(rowValue(row, field.name)) }));
    const summary = config.summary ? config.summary(rows) : "";
    host.innerHTML = `<div class="csw-growth__card">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div><h2 class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(config.title)}</h2><p class="mt-1 text-xs text-slate-500">${esc(config.subtitle)}</p></div>
        ${config.headerActions || ""}
      </div>
      ${summary}
      <form data-ag-form class="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
        <input type="hidden" name="__editing" value="" />
        ${config.fields.map(field => fieldHtml(field, config.defaults?.[field.name] ?? "")).join("")}
        <div class="sm:col-span-2 flex flex-wrap items-center gap-2">
          <button type="submit" class="rounded-xl bg-christwood-blue px-4 py-2 text-xs font-bold text-white hover:bg-christwood-royal">${esc(config.saveLabel || "Save")}</button>
          <button type="button" data-ag-cancel class="hidden rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-700 border border-slate-300">Cancel edit</button>
          <span data-ag-form-note class="text-[11px] text-slate-500"></span>
        </div>
      </form>
      <div class="mt-5 overflow-x-auto">
        <table class="csw-growth__table w-full text-left text-xs">
          <thead><tr>${columns.map(column => `<th>${esc(column.label)}</th>`).join("")}<th class="text-right">Actions</th></tr></thead>
          <tbody>${rows.length ? rows.map(row => `<tr>
            ${columns.map(column => `<td>${column.render(row)}</td>`).join("")}
            <td class="text-right whitespace-nowrap">
              ${(config.rowActions?.(row) || []).map(action => `<button type="button" data-ag-row-action="${esc(action.action)}" data-ag-row-id="${esc(row.id)}" class="mr-2 font-bold ${action.tone === "danger" ? "text-rose-600" : "text-christwood-royal"}">${esc(action.label)}</button>`).join("")}
              <button type="button" data-ag-edit="${esc(row.id)}" class="mr-2 font-bold text-christwood-royal">Edit</button>
              <button type="button" data-ag-delete="${esc(row.id)}" class="font-bold text-rose-600">Delete</button>
            </td>
          </tr>`).join("") : `<tr><td colspan="${columns.length + 1}" class="p-5 text-center text-slate-500">${esc(config.empty || "No records yet.")}</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
    const form = host.querySelector("[data-ag-form]");
    const cancel = host.querySelector("[data-ag-cancel]");
    const note = host.querySelector("[data-ag-form-note]");
    const resetForm = () => {
      editingId = null;
      form.reset();
      form.elements.__editing.value = "";
      cancel.classList.add("hidden");
      note.textContent = "";
      Object.entries(config.defaults || {}).forEach(([key, value]) => {
        const input = form.elements[key];
        if (!input) return;
        if (input.type === "checkbox") input.checked = Boolean(value);
        else input.value = value ?? "";
      });
    };
    cancel.addEventListener("click", resetForm);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const payload = payloadFromForm(form, config.fields);
      if (config.beforeSave) {
        const result = await config.beforeSave(payload, form);
        if (result === false) return;
      }
      const request = editingId
        ? sb().from(config.table).update(payload).eq("id", editingId)
        : sb().from(config.table).insert(payload);
      const { error } = await request;
      if (error) return toast(`Could not save: ${error.message}`, "error");
      await config.afterSave?.(payload, editingId);
      toast(`${config.title} saved.`, "success");
      renderCrud(toolId, config, hostOverride);
    });
    host.querySelectorAll("[data-ag-edit]").forEach(button => {
      button.addEventListener("click", () => {
        const row = rows.find(item => String(item.id) === String(button.dataset.agEdit));
        if (!row) return;
        editingId = row.id;
        form.elements.__editing.value = row.id;
        config.fields.forEach(field => {
          const input = form.elements[field.name];
          if (!input) return;
          const value = row[field.name] ?? "";
          if (field.type === "checkbox") input.checked = Boolean(value);
          else if (field.type === "json") input.value = JSON.stringify(value || [], null, 2);
          else input.value = value ?? "";
        });
        cancel.classList.remove("hidden");
        note.textContent = "Editing an existing record.";
        form.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
    host.querySelectorAll("[data-ag-delete]").forEach(button => {
      button.addEventListener("click", async () => {
        if (!(await confirmAction("Delete record?", "This cannot be undone.", "Delete"))) return;
        const { error } = await sb().from(config.table).delete().eq("id", button.dataset.agDelete);
        if (error) return toast(`Could not delete: ${error.message}`, "error");
        toast("Record deleted.", "success");
        renderCrud(toolId, config, hostOverride);
      });
    });
    host.querySelectorAll("[data-ag-row-action]").forEach(button => {
      button.addEventListener("click", () => {
        const row = rows.find(item => String(item.id) === String(button.dataset.agRowId));
        if (row) Promise.resolve(config.onRowAction?.(button.dataset.agRowAction, row)).catch(error => toast(error.message, "error"));
      });
    });
  }

  function recordBookConfig() {
    return {
      title: "All-Time Record Book",
      subtitle: "School records, championship banners, and milestone moments. Published entries appear on the public Athletics Hub.",
      table: "csw_record_book",
      order: { column: "sort_order", ascending: true },
      saveLabel: "Save record",
      defaults: { category: "record", public_visible: true, sort_order: 0 },
      fields: [
        { name: "sport", label: "Sport", required: true },
        { name: "category", label: "Type", type: "select", options: [{ value: "record", label: "School record" }, { value: "championship", label: "Championship" }, { value: "milestone", label: "Milestone" }] },
        { name: "title", label: "Title", required: true, wide: true },
        { name: "athlete_name", label: "Athlete or team" },
        { name: "team_name", label: "Team" },
        { name: "season", label: "Season" },
        { name: "year", label: "Year", type: "number", min: 1900, max: 2200, step: 1, nullable: true },
        { name: "value", label: "Record / result" },
        { name: "sort_order", label: "Sort order", type: "number", step: 1 },
        { name: "notes", label: "Notes", type: "textarea", wide: true },
        { name: "public_visible", label: "Show publicly", type: "checkbox" }
      ],
      columns: [
        { label: "Type", render: row => chip(row.category || "record", row.category === "championship" ? "amber" : row.category === "milestone" ? "violet" : "sky") },
        { label: "Sport", render: row => esc(row.sport) },
        { label: "Title", render: row => `<span class="font-bold text-slate-900">${esc(row.title)}</span>` },
        { label: "Who", render: row => esc(row.athlete_name || row.team_name || "—") },
        { label: "Year", render: row => esc(row.year || "—") },
        { label: "Value", render: row => esc(row.value || "—") },
        { label: "Public", render: row => row.public_visible ? chip("Live", "green") : chip("Hidden", "slate") }
      ]
    };
  }

  function scoutingConfig() {
    return {
      title: "Opponent Scouting Board",
      subtitle: "Private staff notes on tendencies, key players, and matchups. This content is never shown publicly.",
      table: "csw_scouting_reports",
      order: { column: "game_date", ascending: false },
      saveLabel: "Save scouting report",
      defaults: { team_id: teams()[0]?.id || "" },
      fields: [
        { name: "team_id", label: "Our team", type: "select", options: () => teamOptionArray(""), required: true },
        { name: "opponent", label: "Opponent", required: true },
        { name: "game_date", label: "Game date", type: "date" },
        { name: "tendencies", label: "Tendencies", type: "textarea", wide: true },
        { name: "key_players", label: "Key players", type: "textarea", wide: true },
        { name: "notes", label: "Game plan notes", type: "textarea", wide: true }
      ],
      columns: [
        { label: "Team", render: row => esc(teamName(row.team_id)) },
        { label: "Opponent", render: row => `<span class="font-bold text-slate-900">${esc(row.opponent)}</span>` },
        { label: "Date", render: row => esc(fmtDate(row.game_date)) },
        { label: "Tendencies", render: row => `<span class="text-slate-600">${esc(String(row.tendencies || "").slice(0, 120))}</span>` }
      ]
    };
  }

  function playingTimeConfig() {
    return {
      title: "Playing Time & Rotation Tracker",
      subtitle: "Record minutes by period so every athlete gets a fair, visible rotation.",
      table: "csw_playing_time_entries",
      order: { column: "created_at", ascending: false },
      saveLabel: "Save minutes",
      defaults: { game_id: "", team_id: teams()[0]?.id || "", minutes: 0 },
      summary: rows => {
        const totals = playingTimeTotals(rows);
        return totals.length ? `<div class="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">${totals.slice(0, 12).map(item => `<div class="rounded-xl border border-slate-200 bg-white p-3"><div class="text-xs font-bold text-slate-900">${esc(item.name)}</div><div class="mt-1 text-lg font-black text-christwood-blue">${esc(item.minutes)} min</div><div class="text-[10px] text-slate-500">${esc(item.team)}</div></div>`).join("")}</div>` : "";
      },
      fields: [
        { name: "game_id", label: "Contest", type: "select", options: () => gameOptionArray("") },
        { name: "team_id", label: "Team", type: "select", options: () => teamOptionArray(""), required: true },
        { name: "athlete_name", label: "Athlete", required: true },
        { name: "athlete_email", label: "Athlete email", type: "email" },
        { name: "period", label: "Period / quarter" },
        { name: "minutes", label: "Minutes", type: "number", min: 0, step: 0.25, required: true },
        { name: "position", label: "Position" },
        { name: "notes", label: "Notes", type: "textarea", wide: true }
      ],
      columns: [
        { label: "Athlete", render: row => `<span class="font-bold text-slate-900">${esc(row.athlete_name)}</span>` },
        { label: "Team", render: row => esc(teamName(row.team_id)) },
        { label: "Period", render: row => esc(row.period || "—") },
        { label: "Minutes", render: row => `<span class="font-bold text-christwood-blue">${esc(row.minutes)}</span>` },
        { label: "Position", render: row => esc(row.position || "—") }
      ]
    };
  }

  function sponsorConfig() {
    return {
      title: "Sponsor Fulfillment Tracker",
      subtitle: "Track what the school promised each sponsor and whether it was delivered. No payment processing.",
      table: "csw_sponsor_deliverables",
      order: { column: "due_date", ascending: true },
      saveLabel: "Save deliverable",
      defaults: { status: "planned" },
      fields: [
        { name: "sponsor_name", label: "Sponsor", required: true },
        { name: "package", label: "Package" },
        { name: "deliverable", label: "Deliverable", required: true, wide: true },
        { name: "due_date", label: "Due date", type: "date" },
        { name: "status", label: "Status", type: "select", options: ["planned", "in_progress", "delivered", "missed"] },
        { name: "notes", label: "Notes", type: "textarea", wide: true }
      ],
      columns: [
        { label: "Sponsor", render: row => `<span class="font-bold text-slate-900">${esc(row.sponsor_name)}</span><div class="text-[10px] text-slate-500">${esc(row.package || "")}</div>` },
        { label: "Deliverable", render: row => esc(row.deliverable) },
        { label: "Due", render: row => esc(fmtDate(row.due_date)) },
        { label: "Status", render: row => chip(String(row.status || "").replace(/_/g, " "), row.status === "delivered" ? "green" : row.status === "missed" ? "red" : row.status === "in_progress" ? "amber" : "slate") }
      ]
    };
  }

  function facilityConfig() {
    return {
      title: "Facility Maintenance & Closure Log",
      subtitle: "Report field, court, gym, and facility issues. Staff can report; ADs can manage and close.",
      table: "csw_facility_maintenance",
      order: { column: "reported_on", ascending: false },
      saveLabel: "Save maintenance report",
      defaults: { priority: "normal", status: "open", reported_on: new Date().toISOString().slice(0, 10) },
      fields: [
        { name: "facility_name", label: "Facility", required: true },
        { name: "priority", label: "Priority", type: "select", options: ["low", "normal", "high", "urgent"] },
        { name: "issue", label: "Issue", type: "textarea", required: true, wide: true },
        { name: "status", label: "Status", type: "select", options: ["open", "in_progress", "resolved", "closed"] },
        { name: "reported_on", label: "Reported", type: "date" },
        { name: "resolved_on", label: "Resolved", type: "date" },
        { name: "notes", label: "Notes", type: "textarea", wide: true }
      ],
      columns: [
        { label: "Facility", render: row => `<span class="font-bold text-slate-900">${esc(row.facility_name)}</span>` },
        { label: "Issue", render: row => esc(String(row.issue || "").slice(0, 120)) },
        { label: "Priority", render: row => chip(row.priority, row.priority === "urgent" ? "red" : row.priority === "high" ? "amber" : "slate") },
        { label: "Status", render: row => chip(String(row.status || "").replace(/_/g, " "), row.status === "resolved" || row.status === "closed" ? "green" : row.status === "in_progress" ? "amber" : "sky") },
        { label: "Reported", render: row => esc(fmtDate(row.reported_on)) }
      ]
    };
  }

  function surveyConfig() {
    return {
      title: "Parent Pulse Surveys",
      subtitle: "Publish short surveys to the public Athletics Hub. Responses stay private to ADs.",
      table: "csw_surveys",
      order: { column: "created_at", ascending: false },
      saveLabel: "Save survey",
      defaults: { status: "draft", audience: "families", public_visible: false, questions: "[]" },
      fields: [
        { name: "title", label: "Title", required: true, wide: true },
        { name: "description", label: "Description", type: "textarea", wide: true },
        { name: "audience", label: "Audience" },
        { name: "status", label: "Status", type: "select", options: ["draft", "open", "closed"] },
        { name: "opens_on", label: "Opens", type: "date" },
        { name: "closes_on", label: "Closes", type: "date" },
        { name: "questions", label: "Questions (JSON array)", type: "json", wide: true, rows: 8, placeholder: '[{"id":"q1","label":"How was the season?","type":"rating"}]' },
        { name: "public_visible", label: "Show on public hub", type: "checkbox" }
      ],
      beforeSave: payload => {
        if (!Array.isArray(payload.questions)) payload.questions = [];
        return true;
      },
      columns: [
        { label: "Survey", render: row => `<span class="font-bold text-slate-900">${esc(row.title)}</span><div class="text-[10px] text-slate-500">${esc(row.audience || "")}</div>` },
        { label: "Status", render: row => chip(row.status, row.status === "open" ? "green" : row.status === "closed" ? "slate" : "amber") },
        { label: "Window", render: row => `${esc(fmtDate(row.opens_on))} – ${esc(fmtDate(row.closes_on))}` },
        { label: "Questions", render: row => esc((row.questions || []).length) },
        { label: "Public", render: row => row.public_visible ? chip("Live", "green") : chip("Hidden", "slate") }
      ],
      rowActions: () => [{ label: "Responses", action: "responses" }, { label: "Copy link", action: "link" }],
      onRowAction: async (action, row) => {
        if (action === "link") {
          const url = `${location.origin}${location.pathname.replace(/[^/]*$/, "")}athletics-hub.html#surveys`;
          await navigator.clipboard?.writeText(url);
          return toast("Survey link copied.", "success");
        }
        if (action === "responses") return showSurveyResponses(row);
      }
    };
  }

  function tripConfig() {
    return {
      title: "Trip Packets & Permission Status",
      subtitle: "Itinerary, packing list, rooming, emergency contacts, and permission status in one printable packet.",
      table: "csw_trip_packets",
      order: { column: "starts_on", ascending: false },
      saveLabel: "Save trip packet",
      defaults: { team_id: teams()[0]?.id || "", permission_status: "pending" },
      fields: [
        { name: "team_id", label: "Team", type: "select", options: () => teamOptionArray(""), required: true },
        { name: "title", label: "Trip title", required: true },
        { name: "destination", label: "Destination" },
        { name: "starts_on", label: "Starts", type: "date" },
        { name: "ends_on", label: "Ends", type: "date" },
        { name: "permission_status", label: "Permission status", type: "select", options: ["pending", "partial", "complete"] },
        { name: "emergency_contact", label: "Emergency contact" },
        { name: "itinerary", label: "Itinerary", type: "textarea", wide: true },
        { name: "packing_list", label: "Packing list", type: "textarea", wide: true },
        { name: "rooming", label: "Rooming", type: "textarea", wide: true },
        { name: "notes", label: "Notes", type: "textarea", wide: true }
      ],
      columns: [
        { label: "Trip", render: row => `<span class="font-bold text-slate-900">${esc(row.title)}</span><div class="text-[10px] text-slate-500">${esc(teamName(row.team_id))}</div>` },
        { label: "Destination", render: row => esc(row.destination || "—") },
        { label: "Dates", render: row => `${esc(fmtDate(row.starts_on))} – ${esc(fmtDate(row.ends_on))}` },
        { label: "Permissions", render: row => chip(String(row.permission_status || "").replace(/_/g, " "), row.permission_status === "complete" ? "green" : row.permission_status === "partial" ? "amber" : "slate") }
      ],
      rowActions: () => [{ label: "Print", action: "print" }],
      onRowAction: (action, row) => {
        if (action !== "print") return;
        printHtml(row.title, `<h1>${esc(row.title)}</h1><div class="meta">${esc(teamName(row.team_id))} · ${esc(fmtDate(row.starts_on))} – ${esc(fmtDate(row.ends_on))} · ${esc(row.destination || "Destination TBD")}</div>
          <h2>Permission status</h2><p>${esc(row.permission_status || "pending")}</p>
          <h2>Emergency contact</h2><p>${esc(row.emergency_contact || "—")}</p>
          <h2>Itinerary</h2><p class="note">${esc(row.itinerary || "—")}</p>
          <h2>Packing list</h2><p class="note">${esc(row.packing_list || "—")}</p>
          <h2>Rooming</h2><p class="note">${esc(row.rooming || "—")}</p>
          <h2>Notes</h2><p class="note">${esc(row.notes || "—")}</p>`);
      }
    };
  }

  function developmentConfig() {
    return {
      title: "Athlete Development Reports",
      subtitle: "Term-end strengths, growth areas, goals, and coach comments. Share only when the report is marked shared.",
      table: "csw_development_reports",
      order: { column: "created_at", ascending: false },
      saveLabel: "Save development report",
      defaults: { team_id: teams()[0]?.id || "", status: "draft" },
      fields: [
        { name: "team_id", label: "Team", type: "select", options: () => teamOptionArray(""), required: true },
        { name: "athlete_name", label: "Athlete", required: true },
        { name: "athlete_email", label: "Athlete email", type: "email" },
        { name: "term", label: "Term / season" },
        { name: "strengths", label: "Strengths", type: "textarea", wide: true },
        { name: "growth_areas", label: "Growth areas", type: "textarea", wide: true },
        { name: "goals", label: "Goals", type: "textarea", wide: true },
        { name: "coach_comments", label: "Coach comments", type: "textarea", wide: true },
        { name: "status", label: "Status", type: "select", options: ["draft", "shared"] }
      ],
      columns: [
        { label: "Athlete", render: row => `<span class="font-bold text-slate-900">${esc(row.athlete_name)}</span>` },
        { label: "Team", render: row => esc(teamName(row.team_id)) },
        { label: "Term", render: row => esc(row.term || "—") },
        { label: "Status", render: row => chip(row.status, row.status === "shared" ? "green" : "slate") }
      ],
      rowActions: () => [{ label: "Print", action: "print" }],
      onRowAction: (action, row) => {
        if (action !== "print") return;
        printHtml(`Development report: ${row.athlete_name}`, `<h1>Athlete Development Report</h1><div class="meta">${esc(row.athlete_name)} · ${esc(teamName(row.team_id))} · ${esc(row.term || "Term TBD")}</div>
          <h2>Strengths</h2><p class="note">${esc(row.strengths || "—")}</p>
          <h2>Growth areas</h2><p class="note">${esc(row.growth_areas || "—")}</p>
          <h2>Goals</h2><p class="note">${esc(row.goals || "—")}</p>
          <h2>Coach comments</h2><p class="note">${esc(row.coach_comments || "—")}</p>`);
      }
    };
  }

  function mentorConfig() {
    return {
      title: "Alumni Mentor Network",
      subtitle: "Approve opt-in alumni mentors. Approved profiles appear on the public Athletics Hub.",
      table: "csw_mentor_profiles",
      order: { column: "created_at", ascending: false },
      saveLabel: "Save mentor",
      defaults: { status: "pending", public_visible: false },
      fields: [
        { name: "full_name", label: "Full name", required: true },
        { name: "graduation_year", label: "Graduation year", type: "number", min: 1900, max: 2200, step: 1, nullable: true },
        { name: "sport", label: "Sport" },
        { name: "career_field", label: "Career field" },
        { name: "employer", label: "Employer" },
        { name: "location", label: "Location" },
        { name: "email", label: "Email", type: "email" },
        { name: "linkedin_url", label: "LinkedIn URL", type: "url" },
        { name: "availability", label: "Availability" },
        { name: "bio", label: "Bio", type: "textarea", wide: true },
        { name: "status", label: "Status", type: "select", options: ["pending", "approved", "hidden"] },
        { name: "public_visible", label: "Show publicly", type: "checkbox" }
      ],
      columns: [
        { label: "Mentor", render: row => `<span class="font-bold text-slate-900">${esc(row.full_name)}</span><div class="text-[10px] text-slate-500">${esc(row.graduation_year || "")} ${esc(row.sport || "")}</div>` },
        { label: "Career", render: row => esc(row.career_field || row.employer || "—") },
        { label: "Location", render: row => esc(row.location || "—") },
        { label: "Status", render: row => chip(row.status, row.status === "approved" ? "green" : row.status === "hidden" ? "slate" : "amber") },
        { label: "Public", render: row => row.public_visible ? chip("Live", "green") : chip("Hidden", "slate") }
      ]
    };
  }

  function faqConfig() {
    return {
      title: "Public FAQ & Knowledge Base",
      subtitle: "Answers to the questions families ask most. Published entries appear on the public Athletics Hub.",
      table: "csw_faq_entries",
      order: { column: "sort_order", ascending: true },
      saveLabel: "Save FAQ",
      defaults: { category: "General", public_visible: true, sort_order: 0 },
      fields: [
        { name: "question", label: "Question", required: true, wide: true },
        { name: "answer", label: "Answer", type: "textarea", required: true, wide: true, rows: 5 },
        { name: "category", label: "Category" },
        { name: "sort_order", label: "Sort order", type: "number", step: 1 },
        { name: "public_visible", label: "Show publicly", type: "checkbox" }
      ],
      columns: [
        { label: "Question", render: row => `<span class="font-bold text-slate-900">${esc(row.question)}</span>` },
        { label: "Category", render: row => esc(row.category || "General") },
        { label: "Public", render: row => row.public_visible ? chip("Live", "green") : chip("Hidden", "slate") }
      ]
    };
  }

  G._configs = { recordBookConfig, scoutingConfig, playingTimeConfig, sponsorConfig, facilityConfig, surveyConfig, tripConfig, developmentConfig, mentorConfig, faqConfig };

  // -------------------------------------------------------------------------
  // Pure helpers
  // -------------------------------------------------------------------------
  function playingTimeTotals(rows) {
    const totals = new Map();
    (rows || []).forEach(row => {
      const key = `${row.team_id || ""}|${row.athlete_name || ""}`;
      const current = totals.get(key) || { name: row.athlete_name || "Athlete", team: teamName(row.team_id), minutes: 0 };
      current.minutes = Number((current.minutes + Number(row.minutes || 0)).toFixed(2));
      totals.set(key, current);
    });
    return [...totals.values()].sort((a, b) => b.minutes - a.minutes);
  }

  function weatherStatus(conditions, policy) {
    const heat = Number(conditions?.heat);
    const lightning = conditions?.lightning === "" || conditions?.lightning == null ? null : Number(conditions.lightning);
    const aqi = Number(conditions?.aqi);
    const heatLimit = Number(policy?.heat_index_c ?? 40);
    const lightningLimit = Number(policy?.lightning_km ?? 10);
    const aqiLimit = Number(policy?.aqi ?? 150);
    const reasons = [];
    let status = "ok";
    if (Number.isFinite(heat) && heat >= heatLimit) { status = "alert"; reasons.push(`Heat index ${heat}°C is at or above ${heatLimit}°C.`); }
    if (lightning != null && Number.isFinite(lightning) && lightning <= lightningLimit) { status = "alert"; reasons.push(`Lightning is within ${lightningLimit} km.`); }
    if (Number.isFinite(aqi) && aqi >= aqiLimit) { status = "alert"; reasons.push(`AQI ${aqi} is at or above ${aqiLimit}.`); }
    if (status !== "alert") {
      if (Number.isFinite(heat) && heat >= heatLimit * 0.9) { status = "watch"; reasons.push(`Heat index ${heat}°C is close to the ${heatLimit}°C limit.`); }
      if (lightning != null && Number.isFinite(lightning) && lightning <= lightningLimit * 1.1) { status = "watch"; reasons.push(`Lightning is near the ${lightningLimit} km limit.`); }
      if (Number.isFinite(aqi) && aqi >= aqiLimit * 0.9) { status = "watch"; reasons.push(`AQI ${aqi} is close to the ${aqiLimit} limit.`); }
    }
    return { status, reasons, action: status === "alert" ? "Suspend or move outdoor activity" : status === "watch" ? "Monitor conditions closely" : "Proceed as planned" };
  }

  function normalizeSurveyQuestions(raw) {
    const list = Array.isArray(raw) ? raw : [];
    return list.map((item, index) => {
      if (typeof item === "string") return { id: `q${index + 1}`, label: item, type: "text", options: [] };
      const label = String(item?.label || item?.question || "").trim();
      if (!label) return null;
      const type = ["text", "textarea", "rating", "select"].includes(item?.type) ? item.type : "text";
      const options = Array.isArray(item?.options) ? item.options.map(option => String(option)).filter(Boolean) : [];
      return { id: String(item?.id || `q${index + 1}`), label, type, options };
    }).filter(Boolean);
  }

  function socialGraphicHeadline(data) {
    if (data?.type === "upcoming") return `${data.team || "Christwood"} ${data.homeAway === "Away" ? "at" : "vs"} ${data.opponent || "TBD"}`;
    if (data?.type === "player") return data.player || "Player of the Week";
    return `Final: ${data?.team || "Christwood"} ${data?.scoreUs ?? 0}–${data?.scoreThem ?? 0}`;
  }

  // -------------------------------------------------------------------------
  // Highlight reel builder
  // -------------------------------------------------------------------------
  async function renderHighlightReels() {
    const host = $("ag-content");
    host.innerHTML = `<div class="csw-growth__card"><p class="text-sm text-slate-500">Loading highlight reels...</p></div>`;
    let reels = [];
    let clips = [];
    let sessions = [];
    try {
      const [reelResult, clipResult, sessionResult] = await Promise.all([
        sb().from("csw_highlight_reels").select("*").order("sort_order", { ascending: true }).limit(100),
        sb().from("csw_film_clips").select("*").order("created_at", { ascending: false }).limit(300),
        sb().from("csw_film_sessions").select("*").order("film_date", { ascending: false }).limit(100)
      ]);
      if (reelResult.error) throw new Error(reelResult.error.message);
      reels = reelResult.data || [];
      clips = clipResult.data || [];
      sessions = sessionResult.data || [];
    } catch (error) {
      host.innerHTML = `<div class="csw-growth__card"><p class="text-sm text-rose-700">Could not load highlight reels: ${esc(error.message)}</p><p class="mt-2 text-xs text-slate-500">The database migration may not be applied yet.</p></div>`;
      return;
    }
    const sessionById = new Map(sessions.map(item => [String(item.id), item]));
    let editing = null;
    host.innerHTML = `<div class="csw-growth__card">
      <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Highlight Reel Builder</h2>
      <p class="mt-1 text-xs text-slate-500">Pick tagged Film Room clips, add a title and link, and publish a reel to the public Athletics Hub.</p>
      <form data-ag-reel-form class="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Team</label><select name="team_id" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs">${teamOptionArray("").map(option => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join("")}</select></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Title *</label><input name="title" required maxlength="240" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div class="sm:col-span-2"><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Description</label><textarea name="description" rows="3" maxlength="4000" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"></textarea></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Video URL</label><input name="video_url" type="url" maxlength="2000" placeholder="https://..." class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Thumbnail URL</label><input name="thumbnail_url" type="url" maxlength="2000" placeholder="https://..." class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Sort order</label><input name="sort_order" type="number" step="1" value="0" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <label class="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"><input name="public_visible" type="checkbox" class="rounded border-slate-300" /> Show on public hub</label>
        <div class="sm:col-span-2"><div class="text-[10px] font-bold uppercase tracking-wide text-slate-500">Film clips</div><div class="mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-xs">${clips.length ? clips.map(clip => {
          const session = sessionById.get(String(clip.session_id));
          return `<label class="flex items-start gap-2 border-b border-slate-100 py-1.5 last:border-0"><input type="checkbox" name="clip_ids" value="${esc(clip.id)}" class="mt-0.5 rounded border-slate-300" /><span><span class="font-bold text-slate-800">${esc(clip.title)}</span><span class="block text-[10px] text-slate-500">${esc(session?.title || "Film session")} · ${esc(clip.tag || "clip")} · ${esc(clip.timestamp_seconds || 0)}s</span></span></label>`;
        }).join("") : `<p class="text-slate-500">No film clips yet. Add clips in Admin Center → Film Room first.</p>`}</div></div>
        <div class="sm:col-span-2 flex flex-wrap items-center gap-2"><button type="submit" class="rounded-xl bg-christwood-blue px-4 py-2 text-xs font-bold text-white hover:bg-christwood-royal">Save reel</button><button type="button" data-ag-reel-cancel class="hidden rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-700 border border-slate-300">Cancel edit</button><span data-ag-reel-note class="text-[11px] text-slate-500"></span></div>
      </form>
      <div class="mt-5 overflow-x-auto"><table class="csw-growth__table w-full text-left text-xs"><thead><tr><th>Reel</th><th>Team</th><th>Clips</th><th>Public</th><th class="text-right">Actions</th></tr></thead><tbody>${reels.length ? reels.map(reel => `<tr><td><span class="font-bold text-slate-900">${esc(reel.title)}</span><div class="text-[10px] text-slate-500">${esc(String(reel.description || "").slice(0, 100))}</div></td><td>${esc(teamName(reel.team_id))}</td><td>${esc((reel.clip_ids || []).length)}</td><td>${reel.public_visible ? chip("Live", "green") : chip("Hidden", "slate")}</td><td class="text-right whitespace-nowrap"><button type="button" data-ag-reel-edit="${esc(reel.id)}" class="mr-2 font-bold text-christwood-royal">Edit</button><button type="button" data-ag-reel-delete="${esc(reel.id)}" class="font-bold text-rose-600">Delete</button></td></tr>`).join("") : `<tr><td colspan="5" class="p-5 text-center text-slate-500">No highlight reels yet.</td></tr>`}</tbody></table></div>
    </div>`;
    const form = host.querySelector("[data-ag-reel-form]");
    const cancel = host.querySelector("[data-ag-reel-cancel]");
    const note = host.querySelector("[data-ag-reel-note]");
    const reset = () => { editing = null; form.reset(); cancel.classList.add("hidden"); note.textContent = ""; };
    cancel.addEventListener("click", reset);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const payload = {
        team_id: form.elements.team_id.value,
        title: form.elements.title.value.trim(),
        description: form.elements.description.value.trim(),
        video_url: form.elements.video_url.value.trim(),
        thumbnail_url: form.elements.thumbnail_url.value.trim(),
        sort_order: Number(form.elements.sort_order.value || 0),
        public_visible: form.elements.public_visible.checked,
        clip_ids: [...form.querySelectorAll('input[name="clip_ids"]:checked')].map(input => input.value)
      };
      const request = editing ? sb().from("csw_highlight_reels").update(payload).eq("id", editing) : sb().from("csw_highlight_reels").insert(payload);
      const { error } = await request;
      if (error) return toast(`Could not save reel: ${error.message}`, "error");
      toast("Highlight reel saved.", "success");
      renderHighlightReels();
    });
    host.querySelectorAll("[data-ag-reel-edit]").forEach(button => {
      button.addEventListener("click", () => {
        const reel = reels.find(item => String(item.id) === String(button.dataset.agReelEdit));
        if (!reel) return;
        editing = reel.id;
        form.elements.team_id.value = reel.team_id || "";
        form.elements.title.value = reel.title || "";
        form.elements.description.value = reel.description || "";
        form.elements.video_url.value = reel.video_url || "";
        form.elements.thumbnail_url.value = reel.thumbnail_url || "";
        form.elements.sort_order.value = reel.sort_order || 0;
        form.elements.public_visible.checked = Boolean(reel.public_visible);
        form.querySelectorAll('input[name="clip_ids"]').forEach(input => { input.checked = (reel.clip_ids || []).map(String).includes(String(input.value)); });
        cancel.classList.remove("hidden");
        note.textContent = "Editing an existing reel.";
        form.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
    host.querySelectorAll("[data-ag-reel-delete]").forEach(button => {
      button.addEventListener("click", async () => {
        if (!(await confirmAction("Delete reel?", "This removes the reel from the public hub.", "Delete"))) return;
        const { error } = await sb().from("csw_highlight_reels").delete().eq("id", button.dataset.agReelDelete);
        if (error) return toast(`Could not delete reel: ${error.message}`, "error");
        toast("Reel deleted.", "success");
        renderHighlightReels();
      });
    });
  }

  // -------------------------------------------------------------------------
  // Social score graphics
  // -------------------------------------------------------------------------
  function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = String(text || "").split(/\s+/);
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, y);
        line = word;
        y += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, y);
    return y;
  }

  function drawSocialGraphic(canvas, data) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const width = canvas.width;
    const height = canvas.height;
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "#0b2341");
    gradient.addColorStop(0.55, "#123c69");
    gradient.addColorStop(1, "#004088");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    ctx.arc(width - 130, 120, 260, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(80, height - 80, 180, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#93c5fd";
    ctx.font = "800 34px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText("CHRISTWOOD ATHLETICS", 72, 92);
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 74px ui-sans-serif, system-ui, sans-serif";
    const label = data.type === "upcoming" ? "NEXT UP" : data.type === "player" ? "PLAYER OF THE WEEK" : "FINAL";
    ctx.fillText(label, 72, 220);
    ctx.font = "900 96px ui-sans-serif, system-ui, sans-serif";
    if (data.type === "player") {
      drawWrappedText(ctx, data.player || "Christwood Athlete", 72, 390, 920, 108);
      ctx.font = "700 42px ui-sans-serif, system-ui, sans-serif";

      ctx.fillStyle = "#bfdbfe";
      drawWrappedText(ctx, data.stat || "Congratulations on a standout week.", 72, 620, 920, 54);
    } else if (data.type === "upcoming") {
      drawWrappedText(ctx, `${data.team || "Christwood"} ${data.homeAway === "Away" ? "at" : "vs"} ${data.opponent || "TBD"}`, 72, 390, 920, 108);
      ctx.font = "700 46px ui-sans-serif, system-ui, sans-serif";
      ctx.fillStyle = "#bfdbfe";
      drawWrappedText(ctx, [data.date, data.time, data.location].filter(Boolean).join(" · ") || "Game details on the athletics portal", 72, 640, 920, 56);
    } else {
      drawWrappedText(ctx, data.team || "Christwood", 72, 380, 920, 104);
      ctx.font = "700 48px ui-sans-serif, system-ui, sans-serif";
      ctx.fillStyle = "#bfdbfe";
      ctx.fillText(`vs ${data.opponent || "Opponent"}`, 72, 470);
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 190px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText(`${data.scoreUs ?? 0}–${data.scoreThem ?? 0}`, 72, 700);
    }
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.font = "700 30px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText(data.footer || "Christwood School Athletics", 72, height - 66);
  }

  function renderSocialGraphics() {
    const host = $("ag-content");
    host.innerHTML = `<div class="csw-growth__card">
      <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Social Score Graphics</h2>
      <p class="mt-1 text-xs text-slate-500">Generate a 1080×1080 score card for Instagram, WhatsApp, or the school site. Nothing is uploaded.</p>
      <form data-ag-social-form class="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Graphic type</label><select name="type" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"><option value="final">Final score</option><option value="upcoming">Upcoming game</option><option value="player">Player of the week</option></select></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Team</label><select name="team" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs">${teamOptionArray("").map(option => `<option value="${esc(option.label)}">${esc(option.label)}</option>`).join("")}</select></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Opponent</label><input name="opponent" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Home / away</label><select name="homeAway" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"><option>Home</option><option>Away</option></select></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Our score</label><input name="scoreUs" type="number" min="0" value="0" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Opponent score</label><input name="scoreThem" type="number" min="0" value="0" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Date</label><input name="date" type="date" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Time</label><input name="time" placeholder="4:30 PM" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Location</label><input name="location" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Player</label><input name="player" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div class="sm:col-span-2"><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Player stat / note</label><input name="stat" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div class="sm:col-span-2 flex flex-wrap gap-2"><button type="submit" class="rounded-xl bg-christwood-blue px-4 py-2 text-xs font-bold text-white hover:bg-christwood-royal">Generate graphic</button><button type="button" data-ag-social-download class="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white">Download PNG</button></div>
      </form>
      <div class="mt-5 rounded-2xl border border-slate-200 bg-slate-100 p-3"><canvas id="ag-social-canvas" width="1080" height="1080" class="mx-auto block h-auto w-full max-w-[540px] rounded-xl shadow-lg"></canvas></div>
    </div>`;
    const form = host.querySelector("[data-ag-social-form]");
    const canvas = host.querySelector("#ag-social-canvas");
    const dataFromForm = () => ({
      type: form.elements.type.value,
      team: form.elements.team.value,
      opponent: form.elements.opponent.value.trim(),
      homeAway: form.elements.homeAway.value,
      scoreUs: Number(form.elements.scoreUs.value || 0),
      scoreThem: Number(form.elements.scoreThem.value || 0),
      date: form.elements.date.value ? fmtDate(form.elements.date.value) : "",
      time: form.elements.time.value.trim(),
      location: form.elements.location.value.trim(),
      player: form.elements.player.value.trim(),
      stat: form.elements.stat.value.trim(),
      footer: "Christwood School Athletics"
    });
    const redraw = () => drawSocialGraphic(canvas, dataFromForm());
    form.addEventListener("input", redraw);
    form.addEventListener("submit", event => { event.preventDefault(); redraw(); toast("Graphic generated.", "success"); });
    host.querySelector("[data-ag-social-download]").addEventListener("click", () => {
      redraw();
      const link = document.createElement("a");
      link.download = `christwood-${dataFromForm().type}-${Date.now()}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    });
    redraw();
  }



  // -------------------------------------------------------------------------
  // Concessions
  // -------------------------------------------------------------------------
  async function renderConcessions() {
    const host = $("ag-content");
    host.innerHTML = `<div class="csw-growth__card"><h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Concession Inventory & Event Sales</h2><p class="mt-1 text-xs text-slate-500">Track stock, event sales, restock alerts, and profit summaries. No online payments.</p><div id="ag-concession-items" class="mt-4"></div><div id="ag-concession-sales" class="mt-6"></div></div>`;
    let items = [];
    try {
      const { data, error } = await sb().from("csw_concession_items").select("*").order("name", { ascending: true }).limit(300);
      if (error) throw new Error(error.message);
      items = data || [];
    } catch (error) {
      host.querySelector("#ag-concession-items").innerHTML = `<p class="text-sm text-rose-700">Could not load concession inventory: ${esc(error.message)}</p>`;
      return;
    }
    const itemsConfig = {
      title: "Inventory",
      subtitle: "Stock counts, reorder levels, and unit cost.",
      table: "csw_concession_items",
      order: { column: "name", ascending: true },
      saveLabel: "Save item",
      defaults: { quantity: 0, reorder_level: 0, unit_cost_cents: 0, unit: "unit" },
      fields: [
        { name: "name", label: "Item", required: true },
        { name: "category", label: "Category" },
        { name: "quantity", label: "Quantity", type: "number", min: 0, step: 1 },
        { name: "unit", label: "Unit" },
        { name: "reorder_level", label: "Reorder at", type: "number", min: 0, step: 1 },
        { name: "unit_cost_cents", label: "Unit cost (cents)", type: "number", min: 0, step: 1 },
        { name: "notes", label: "Notes", type: "textarea", wide: true }
      ],
      columns: [
        { label: "Item", render: row => `<span class="font-bold text-slate-900">${esc(row.name)}</span><div class="text-[10px] text-slate-500">${esc(row.category || "")}</div>` },
        { label: "Stock", render: row => `${esc(row.quantity)} ${esc(row.unit || "")}${Number(row.quantity) <= Number(row.reorder_level) ? ` ${chip("Reorder", "red")}` : ""}` },
        { label: "Unit cost", render: row => esc(money(row.unit_cost_cents)) },
        { label: "Value", render: row => esc(money(Number(row.quantity || 0) * Number(row.unit_cost_cents || 0))) }
      ]
    };
    await renderCrud("concession-items", itemsConfig, host.querySelector("#ag-concession-items"));
    const salesConfig = {
      title: "Event sales log",
      subtitle: "Record what sold at each event. Saving a new sale reduces stock.",
      table: "csw_concession_sales",
      order: { column: "sale_date", ascending: false },
      saveLabel: "Log sale",
      defaults: { sale_date: new Date().toISOString().slice(0, 10), quantity: 1, unit_price_cents: 0 },
      fields: [
        { name: "item_id", label: "Item", type: "select", options: () => items.map(item => ({ value: item.id, label: item.name })), required: true },
        { name: "event_name", label: "Event", required: true },
        { name: "sale_date", label: "Date", type: "date" },
        { name: "quantity", label: "Quantity", type: "number", min: 1, step: 1, required: true },
        { name: "unit_price_cents", label: "Unit price (cents)", type: "number", min: 0, step: 1 },
        { name: "notes", label: "Notes", type: "textarea", wide: true }
      ],
      columns: [
        { label: "Event", render: row => `<span class="font-bold text-slate-900">${esc(row.event_name)}</span>` },
        { label: "Item", render: row => esc(items.find(item => String(item.id) === String(row.item_id))?.name || "Item") },
        { label: "Qty", render: row => esc(row.quantity) },
        { label: "Total", render: row => esc(money(Number(row.quantity || 0) * Number(row.unit_price_cents || 0))) },
        { label: "Date", render: row => esc(fmtDate(row.sale_date)) }
      ],
      afterSave: async (payload, existingId) => {
        if (existingId) return;
        const item = items.find(row => String(row.id) === String(payload.item_id));
        if (!item) return;
        await sb().from("csw_concession_items").update({ quantity: Math.max(0, Number(item.quantity || 0) - Number(payload.quantity || 0)) }).eq("id", item.id);
      }
    };
    await renderCrud("concession-sales", salesConfig, host.querySelector("#ag-concession-sales"));
  }

  // -------------------------------------------------------------------------
  // Survey responses
  // -------------------------------------------------------------------------
  async function showSurveyResponses(survey) {
    const existing = $("ag-responses-modal");
    if (existing) existing.remove();
    const overlay = document.createElement("div");
    overlay.id = "ag-responses-modal";
    overlay.className = "csw-growth csw-growth--nested";
    overlay.innerHTML = `<div class="csw-growth__nested-panel"><div class="flex items-start justify-between gap-3"><div><h2 class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(survey.title)} responses</h2><p class="mt-1 text-xs text-slate-500">Private to ADs.</p></div><button type="button" data-ag-close-nested class="rounded-lg px-3 py-1 text-2xl leading-none text-slate-500 hover:bg-slate-100">&times;</button></div><div id="ag-responses-body" class="mt-4"><p class="text-sm text-slate-500">Loading responses...</p></div></div>`;
    document.body.appendChild(overlay);
    overlay.querySelector("[data-ag-close-nested]").addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", event => { if (event.target === overlay) overlay.remove(); });
    const { data, error } = await sb().from("csw_survey_responses").select("*").eq("survey_id", survey.id).order("created_at", { ascending: false }).limit(500);
    const body = overlay.querySelector("#ag-responses-body");
    if (error) {
      body.innerHTML = `<p class="text-sm text-rose-700">Could not load responses: ${esc(error.message)}</p>`;
      return;
    }
    const questions = normalizeSurveyQuestions(survey.questions);
    const rows = data || [];
    body.innerHTML = rows.length ? `<div class="overflow-x-auto"><table class="csw-growth__table w-full text-left text-xs"><thead><tr><th>When</th><th>Respondent</th>${questions.map(question => `<th>${esc(question.label)}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr><td>${esc(fmtDateTime(row.created_at))}</td><td>${esc(row.respondent_name || "Anonymous")}${row.respondent_email ? `<div class="text-[10px] text-slate-500">${esc(row.respondent_email)}</div>` : ""}</td>${questions.map(question => `<td>${esc(row.answers?.[question.id] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div><button type="button" data-ag-export-responses class="mt-3 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">Export CSV</button>` : `<p class="text-sm text-slate-500">No responses yet.</p>`;
    body.querySelector("[data-ag-export-responses]")?.addEventListener("click", () => {
      downloadCsv(`survey-${survey.id}.csv`, [["When", "Name", "Email", ...questions.map(question => question.label)], ...rows.map(row => [fmtDateTime(row.created_at), row.respondent_name || "", row.respondent_email || "", ...questions.map(question => row.answers?.[question.id] ?? "")])]);
    });
  }

  // -------------------------------------------------------------------------
  // Weather automation
  // -------------------------------------------------------------------------
  async function renderWeatherAutomation() {
    const host = $("ag-content");
    host.innerHTML = `<div class="csw-growth__card"><p class="text-sm text-slate-500">Loading weather policy...</p></div>`;
    let policy = null;
    let alerts = [];
    try {
      const [policyResult, alertResult] = await Promise.all([
        sb().from("csw_weather_policies").select("*").eq("name", "default").maybeSingle(),
        sb().from("csw_weather_alerts").select("*").order("checked_at", { ascending: false }).limit(30)
      ]);
      if (policyResult.error) throw new Error(policyResult.error.message);
      policy = policyResult.data || { name: "default", heat_index_c: 40, lightning_km: 10, aqi: 150, notes: "" };
      alerts = alertResult.data || [];
    } catch (error) {
      host.innerHTML = `<div class="csw-growth__card"><p class="text-sm text-rose-700">Could not load weather automation: ${esc(error.message)}</p><p class="mt-2 text-xs text-slate-500">The database migration may not be applied yet.</p></div>`;
      return;
    }
    host.innerHTML = `<div class="csw-growth__card">
      <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Weather Threshold Automation</h2>
      <p class="mt-1 text-xs text-slate-500">Set the school policy, pull live Chennai conditions, and log the decision. This is a decision aid, not an emergency system.</p>
      <form data-ag-weather-policy class="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Heat index limit (°C)</label><input name="heat_index_c" type="number" min="0" step="0.1" value="${esc(policy.heat_index_c)}" ${isAd() ? "" : "disabled"} class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Lightning limit (km)</label><input name="lightning_km" type="number" min="0" step="0.1" value="${esc(policy.lightning_km)}" ${isAd() ? "" : "disabled"} class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">AQI limit</label><input name="aqi" type="number" min="0" step="1" value="${esc(policy.aqi)}" ${isAd() ? "" : "disabled"} class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
        <div class="sm:col-span-3"><label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Policy notes</label><textarea name="notes" rows="2" maxlength="2000" ${isAd() ? "" : "disabled"} class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(policy.notes || "")}</textarea></div>
        ${isAd() ? `<div class="sm:col-span-3"><button type="submit" class="rounded-xl bg-christwood-blue px-4 py-2 text-xs font-bold text-white hover:bg-christwood-royal">Save policy</button></div>` : `<div class="sm:col-span-3 text-[11px] text-slate-500">Only an AD can change the weather policy.</div>`}
      </form>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Live check</h3>
          <label class="mt-3 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Lightning distance (km, optional)</label>
          <input id="ag-weather-lightning" type="number" min="0" step="0.1" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
          <div class="mt-3 flex flex-wrap gap-2"><button type="button" data-ag-weather-check class="rounded-xl bg-sky-100 px-4 py-2 text-xs font-bold text-sky-800">Use live Chennai weather</button><span id="ag-weather-status" class="self-center text-[11px] text-slate-500">Not checked yet.</span></div>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-4">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Current policy</h3>
          <div class="mt-3 text-xs text-slate-700">Heat ${esc(policy.heat_index_c)}°C · Lightning ${esc(policy.lightning_km)} km · AQI ${esc(policy.aqi)}</div>
          <p class="mt-2 text-[11px] text-slate-500">${esc(policy.notes || "No policy notes.")}</p>
        </div>
      </div>
      <div class="mt-5 overflow-x-auto"><table class="csw-growth__table w-full text-left text-xs"><thead><tr><th>Checked</th><th>Conditions</th><th>Status</th><th>Action</th></tr></thead><tbody>${alerts.length ? alerts.map(row => `<tr><td>${esc(fmtDateTime(row.checked_at))}</td><td>Heat ${esc(row.heat_index_c ?? "—")}°C · Lightning ${esc(row.lightning_km ?? "—")} km · AQI ${esc(row.aqi ?? "—")}</td><td>${chip(row.status, row.status === "alert" ? "red" : row.status === "watch" ? "amber" : "green")}</td><td>${esc(row.action || "—")}</td></tr>`).join("") : `<tr><td colspan="4" class="p-5 text-center text-slate-500">No weather checks logged yet.</td></tr>`}</tbody></table></div>
    </div>`;
    const policyForm = host.querySelector("[data-ag-weather-policy]");
    policyForm?.addEventListener("submit", async event => {
      event.preventDefault();
      if (!isAd()) return;
      const payload = {
        name: "default",
        heat_index_c: Number(policyForm.elements.heat_index_c.value || 40),
        lightning_km: Number(policyForm.elements.lightning_km.value || 10),
        aqi: Number(policyForm.elements.aqi.value || 150),
        notes: policyForm.elements.notes.value.trim(),
        updated_by: session()?.id || null
      };
      const { error } = await sb().from("csw_weather_policies").upsert(payload, { onConflict: "name" });
      if (error) return toast(`Could not save weather policy: ${error.message}`, "error");
      toast("Weather policy saved.", "success");
      renderWeatherAutomation();
    });
    host.querySelector("[data-ag-weather-check]").addEventListener("click", async () => {
      const statusLabel = host.querySelector("#ag-weather-status");
      statusLabel.textContent = "Loading live weather...";
      try {
        const [weatherResponse, airResponse] = await Promise.all([
          fetch("https://api.open-meteo.com/v1/forecast?latitude=13.0067&longitude=80.1744&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code&timezone=Asia%2FKolkata"),
          fetch("https://air-quality-api.open-meteo.com/v1/air-quality?latitude=13.0067&longitude=80.1744&current=us_aqi&timezone=Asia%2FKolkata")
        ]);
        if (!weatherResponse.ok) throw new Error(`Weather service returned HTTP ${weatherResponse.status}.`);
        const weather = await weatherResponse.json();
        const current = weather.current || {};
        let aqi = null;
        if (airResponse.ok) {
          const air = await airResponse.json();
          aqi = air.current?.us_aqi ?? null;
        }
        const conditions = { heat: current.apparent_temperature, lightning: host.querySelector("#ag-weather-lightning").value, aqi };
        const result = weatherStatus(conditions, policy);
        statusLabel.innerHTML = `${chip(result.status, result.status === "alert" ? "red" : result.status === "watch" ? "amber" : "green")} ${esc(result.action)}${result.reasons.length ? ` · ${esc(result.reasons.join(" "))}` : ""}`;
        const { error } = await sb().from("csw_weather_alerts").insert({
          policy_id: policy.id || null,
          heat_index_c: conditions.heat ?? null,
          lightning_km: conditions.lightning === "" ? null : Number(conditions.lightning),
          aqi: aqi == null ? null : Math.round(aqi),
          status: result.status,
          action: result.action,
          notes: result.reasons.join(" "),
          created_by: session()?.id || null
        });
        if (error) toast(`Weather check shown but not logged: ${error.message}`, "error");
        else toast("Weather check logged.", "success");
        setTimeout(renderWeatherAutomation, 900);
      } catch (error) {
        statusLabel.textContent = `Could not load live weather: ${error.message}`;
      }
    });
  }

  // -------------------------------------------------------------------------
  // Kiosk
  // -------------------------------------------------------------------------
  function renderKiosk() {
    const host = $("ag-content");
    host.innerHTML = `<div class="csw-growth__card">
      <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Public Scoreboard Kiosk</h2>
      <p class="mt-1 text-xs text-slate-500">Open a full-screen, auto-refreshing scoreboard for the gym lobby, gate, or event desk. Sponsor cards rotate automatically.</p>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <a href="./scoreboard.html?kiosk=1" target="_blank" rel="noopener noreferrer" class="rounded-2xl border border-sky-200 bg-sky-50 p-4 hover:bg-sky-100"><div class="text-sm font-bold text-christwood-blue">Open kiosk mode ↗</div><p class="mt-1 text-xs text-slate-600">Full-screen scores, upcoming games, and rotating sponsors.</p></a>
        <a href="./athletics-hub.html" target="_blank" rel="noopener noreferrer" class="rounded-2xl border border-slate-200 bg-slate-50 p-4 hover:bg-slate-100"><div class="text-sm font-bold text-christwood-blue">Open public Athletics Hub ↗</div><p class="mt-1 text-xs text-slate-600">Record book, previews, reels, FAQ, surveys, and mentors.</p></a>
      </div>
      <p class="mt-4 text-[11px] text-slate-500">Tip: use a TV browser in full-screen mode. The kiosk refreshes every 30 seconds.</p>
    </div>`;
  }

  // -------------------------------------------------------------------------
  // Modal shell
  // -------------------------------------------------------------------------
  function renderNav() {
    const nav = $("ag-nav");
    if (!nav) return;
    nav.innerHTML = TOOLS.map(tool => `<button type="button" data-ag-tool="${tool.id}" class="csw-growth__nav-item ${tool.id === activeTool ? "is-active" : ""}"><span class="csw-growth__nav-badge">${esc(tool.badge)}</span><span>${esc(tool.label)}</span></button>`).join("");
    nav.querySelectorAll("[data-ag-tool]").forEach(button => {
      button.addEventListener("click", () => {
        activeTool = button.dataset.agTool;
        renderNav();
        renderActiveTool();
      });
    });
  }

  function renderActiveTool() {
    const tool = TOOLS.find(item => item.id === activeTool) || TOOLS[0];
    const title = $("ag-tool-title");
    if (title) title.textContent = tool.label;
    tool.render();
  }

  function onKeydown(event) {
    if (event.key === "Escape") close();
  }

  function open(toolId = activeTool) {
    if (!isStaff()) return toast("The Growth Suite is available to staff accounts.", "error");
    if (TOOLS.some(tool => tool.id === toolId)) activeTool = toolId;
    let overlay = $("athletics-growth-modal");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "athletics-growth-modal";
      overlay.className = "csw-growth";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-labelledby", "ag-tool-title");
      overlay.innerHTML = `<div class="csw-growth__panel">
        <aside class="csw-growth__sidebar">
          <div class="csw-growth__brand"><span class="csw-growth__brand-mark">CW</span><div><strong>Growth Suite</strong><span>15 athletics tools</span></div></div>
          <nav id="ag-nav" class="csw-growth__nav" aria-label="Growth Suite tools"></nav>
          <div class="csw-growth__sidebar-footer"><a href="./athletics-hub.html" target="_blank" rel="noopener noreferrer">Open public hub ↗</a><button type="button" data-ag-close class="csw-growth__close">Close</button></div>
        </aside>
        <section class="csw-growth__main">
          <header class="csw-growth__header"><div><p class="csw-growth__eyebrow">Christwood Athletics</p><h1 id="ag-tool-title">Athletics Growth Suite</h1></div><button type="button" data-ag-close aria-label="Close Growth Suite" class="csw-growth__close">&times;</button></header>
          <div id="ag-content" class="csw-growth__content"></div>
        </section>
      </div>`;
      document.body.appendChild(overlay);
      overlay.addEventListener("click", event => {
        if (event.target === overlay || event.target.closest("[data-ag-close]")) close();
      });
    }
    overlay.classList.remove("hidden");
    document.body.classList.add("overflow-hidden");
    document.addEventListener("keydown", onKeydown);
    renderNav();
    renderActiveTool();
  }

  function close() {
    const overlay = $("athletics-growth-modal");
    if (!overlay) return;
    overlay.classList.add("hidden");
    document.body.classList.remove("overflow-hidden");
    document.removeEventListener("keydown", onKeydown);
  }

  function injectAdminButton() {
    const actions = document.querySelector("#admin-view > div:first-child > div:last-child");
    if (!actions || document.getElementById("athletics-growth-btn")) return;
    const button = document.createElement("button");
    button.id = "athletics-growth-btn";
    button.type = "button";
    button.className = "csw-growth-launch";
    button.textContent = "Growth Suite";
    button.addEventListener("click", () => open());
    actions.insertBefore(button, actions.firstChild);
  }

  function init() {
    injectAdminButton();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", injectAdminButton, { once: true });
  }

  G.open = open;
  G.close = close;
  G.TOOLS = TOOLS;
  G.playingTimeTotals = playingTimeTotals;
  G.weatherStatus = weatherStatus;
  G.normalizeSurveyQuestions = normalizeSurveyQuestions;
  G.socialGraphicHeadline = socialGraphicHeadline;
  G.safeUrl = safeUrl;
  G.money = money;
  G.drawSocialGraphic = drawSocialGraphic;
  G.init = init;

  init();
})();
