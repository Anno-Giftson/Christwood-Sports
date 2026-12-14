// Command center extensions: role preview, dashboard widgets, action queue,
// game-day runbooks, scheduling conflicts, season planning, announcement
// templates, unified inbox, athlete portfolios, sharing, and undo.
(function () {
  "use strict";

  const root = typeof window !== "undefined" ? window : globalThis;
  const $ = id => (typeof document !== "undefined" ? document.getElementById(id) : null);
  const esc = value => (typeof root.escapeHtml === "function"
    ? root.escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof root.showToast === "function" ? root.showToast(message, tone) : console.log(message));
  const appState = () => (typeof state !== "undefined" ? state : (root.state || {}));
  const session = () => (typeof currentSession !== "undefined" ? currentSession : (root.currentSession || null));
  const isAd = () => session()?.role === "AD";
  const supabase = () => (typeof supabaseClient !== "undefined" ? supabaseClient : (root.supabaseClient || null));
  const isStaff = () => ["AD", "COACH"].includes(session()?.role);
  const afState = () => root.AdvancedFeatures?.state || {};
  const PREFIX = "christwood-command-center:";
  const keyFor = suffix => `${PREFIX}${session()?.id || "guest"}:${suffix}`;

  function readJson(key, fallback) {
    try {
      const value = typeof localStorage === "undefined" ? null : localStorage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // The feature still works for this session.
    }
  }

  function formatDate(value) {
    if (!value) return "Date TBD";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function formatDateTime(value) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function todayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function teamById(id) {
    return (appState().teams || []).find(team => team.id === id);
  }

  function teamName(id) {
    return teamById(id)?.name || "Program";
  }

  function normalizeLocation(value) {
    return String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
  }

  function parseClockMinutes(value) {
    const match = String(value || "").match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2]);
    const meridiem = match[3].toUpperCase();
    if (meridiem === "PM" && hour < 12) hour += 12;
    if (meridiem === "AM" && hour === 12) hour = 0;
    return hour * 60 + minute;
  }

  function parseTimeRange(value) {
    const matches = [...String(value || "").matchAll(/(\d{1,2}):(\d{2})\s*(AM|PM)/gi)];
    if (!matches.length) return null;
    const first = parseClockMinutes(matches[0][0]);
    if (first === null) return null;
    const second = matches.length > 1 ? parseClockMinutes(matches[1][0]) : null;
    return [first, second === null ? first + 120 : second];
  }

  function rangesOverlap(a, b) {
    return Boolean(a && b && a[0] < b[1] && b[0] < a[1]);
  }

  function visibleTab() {
    const host = $("admin-panels") || $("admin-view");
    if (!host) return "";
    for (const panel of host.children) {
      if (panel.id?.startsWith("admin-panel-") && !panel.classList.contains("hidden")) {
        return panel.id.slice("admin-panel-".length);
      }
    }
    return "";
  }

  function adminVisible() {
    const view = $("admin-view");
    return Boolean(view && !view.classList.contains("hidden"));
  }

  function copyText(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
    return new Promise((resolve, reject) => {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand?.("copy");
      area.remove();
      ok ? resolve() : reject(new Error("Clipboard is unavailable."));
    });
  }

  // ---------- Role preview ----------
  const PREVIEW_ROLES = {
    AD: "Athletic Director",
    COACH: "Coach",
    PARENT: "Parent",
    STUDENT: "Student"
  };

  function renderPreviewBanner() {
    const banner = $("admin-role-preview-banner");
    if (!banner) return;
    const role = root.__cswPreviewRole || "";
    if (!role) {
      banner.classList.add("hidden");
      banner.innerHTML = "";
      return;
    }
    banner.classList.remove("hidden");
    banner.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-3">
      <div><span class="font-extrabold uppercase tracking-wider">Previewing as ${esc(PREVIEW_ROLES[role] || role)}</span>
      <span class="ml-2 font-medium text-amber-800">Actions are disabled. Tab visibility reflects this role.</span></div>
      <button type="button" onclick="CommandCenter.setPreviewRole('')" class="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100">Exit preview</button>
    </div>`;
  }

  function setPreviewRole(role) {
    const next = PREVIEW_ROLES[role] ? role : "";
    root.__cswPreviewRole = next;
    const view = $("admin-view");
    view?.classList.toggle("csw-role-preview", Boolean(next));
    const panels = $("admin-panels");
    if (panels) panels.inert = Boolean(next);
    const select = $("admin-role-preview");
    if (select) select.value = next;
    renderPreviewBanner();
    if (typeof root.renderAdminNav === "function") root.renderAdminNav();
    root.AdminWorkspace?.refresh?.();
    const layout = $("admin-layout");
    if (next === "PARENT" || next === "STUDENT") {
      layout?.classList.add("hidden");
      $("admin-browser-bar")?.classList.add("hidden");
      $("admin-focus-bar")?.classList.add("hidden");
      $("admin-launchpad")?.classList.add("hidden");
      return;
    }
    layout?.classList.remove("hidden");
    if (next) {
      const current = visibleTab();
      if (!current || !root.isAdminTabAllowed?.(current)) {
        root.switchAdminTab?.(next === "COACH" ? "games" : "dashboard", { scroll: false });
      }
    }
  }

  // ---------- Dashboard widgets ----------
  const WIDGET_LABELS = {
    notifications: "Notifications",
    kpis: "Key numbers",
    "quick-actions": "Quick actions",
    "recent-activity": "Recent activity",
    "schedule-attention": "Next 7 days and needs attention",
    inbox: "Unified inbox",
    "notification-log": "Notification delivery log",
    "audit-log": "Audit log",
    backup: "Backup and download"
  };
  const DEFAULT_WIDGET_ORDER = ["notifications", "kpis", "quick-actions", "recent-activity", "schedule-attention", "inbox", "notification-log", "audit-log", "backup"];

  function identifyWidget(element, index) {
    if (element.id === "admin-dashboard-notifications") return "notifications";
    if (element.id === "admin-dashboard-kpis") return "kpis";
    if (element.id === "cc-unified-inbox") return "inbox";
    if (element.id === "cc-recent-activity") return "recent-activity";
    const text = element.textContent || "";
    if (/Quick Actions/.test(text)) return "quick-actions";
    if (/Next 7 Days/.test(text) && /Needs Attention/.test(text)) return "schedule-attention";
    if (/Notification Delivery Log/.test(text)) return "notification-log";
    if (/Audit Log/.test(text)) return "audit-log";
    if (/Backup/.test(text)) return "backup";
    return `widget-${index}`;
  }

  function widgetConfig() {
    const saved = readJson(keyFor("dashboard-widgets"), {});
    return {
      order: Array.isArray(saved.order) ? saved.order.filter(id => WIDGET_LABELS[id]) : [],
      hidden: Array.isArray(saved.hidden) ? saved.hidden.filter(id => WIDGET_LABELS[id]) : []
    };
  }

  function saveWidgetConfig(config) {
    writeJson(keyFor("dashboard-widgets"), {
      order: config.order.filter(id => WIDGET_LABELS[id]),
      hidden: config.hidden.filter(id => WIDGET_LABELS[id])
    });
  }

  function dashboardWidgets() {
    const panel = $("admin-panel-dashboard");
    if (!panel) return [];
    const children = [...panel.children].filter(element => element.id !== "cc-dashboard-toolbar");
    return children.map((element, index) => {
      if (!element.dataset.ccWidget) element.dataset.ccWidget = identifyWidget(element, index);
      return { id: element.dataset.ccWidget, element };
    });
  }

  function applyDashboardLayout() {
    const panel = $("admin-panel-dashboard");
    if (!panel) return;
    const widgets = dashboardWidgets();
    const byId = new Map(widgets.map(widget => [widget.id, widget.element]));
    const config = widgetConfig();
    const order = [...new Set([...config.order, ...DEFAULT_WIDGET_ORDER, ...widgets.map(widget => widget.id)])]
      .filter(id => byId.has(id));
    const hidden = new Set(config.hidden);
    order.forEach(id => {
      const element = byId.get(id);
      if (!element) return;
      panel.appendChild(element);
      element.classList.toggle("hidden", hidden.has(id));
    });
    const toolbar = $("cc-dashboard-toolbar");
    if (toolbar && panel.firstElementChild !== toolbar) panel.prepend(toolbar);
  }

  function renderWidgetPanel() {
    const panel = $("cc-widget-panel");
    if (!panel) return;
    const widgets = dashboardWidgets();
    const config = widgetConfig();
    const order = [...new Set([...config.order, ...widgets.map(widget => widget.id)])].filter(id => widgets.some(widget => widget.id === id));
    const hidden = new Set(config.hidden);
    panel.innerHTML = `<div class="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-[11px] font-bold uppercase tracking-wider text-slate-500">Dashboard widgets</p>
        <button type="button" onclick="CommandCenter.resetDashboard()" class="text-[11px] font-bold text-christwood-royal hover:underline">Reset layout</button>
      </div>
      <div class="mt-2 grid gap-1.5 sm:grid-cols-2">
        ${order.map((id, index) => `<div class="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5">
          <input type="checkbox" ${hidden.has(id) ? "" : "checked"} onchange="CommandCenter.toggleWidget('${id}', this.checked)" aria-label="Show ${esc(WIDGET_LABELS[id])}" class="rounded border-slate-300" />
          <span class="min-w-0 flex-1 truncate text-[11px] font-bold text-slate-700">${esc(WIDGET_LABELS[id])}</span>
          <button type="button" onclick="CommandCenter.moveWidget('${id}', -1)" ${index === 0 ? "disabled" : ""} class="rounded px-1 text-[11px] font-bold text-slate-500 disabled:opacity-30" aria-label="Move ${esc(WIDGET_LABELS[id])} up">↑</button>
          <button type="button" onclick="CommandCenter.moveWidget('${id}', 1)" ${index === order.length - 1 ? "disabled" : ""} class="rounded px-1 text-[11px] font-bold text-slate-500 disabled:opacity-30" aria-label="Move ${esc(WIDGET_LABELS[id])} down">↓</button>
        </div>`).join("")}
      </div>
    </div>`;
  }

  function toggleWidgetPanel(force) {
    const panel = $("cc-widget-panel");
    if (!panel) return;
    const shouldShow = typeof force === "boolean" ? force : panel.classList.contains("hidden");
    panel.classList.toggle("hidden", !shouldShow);
    if (shouldShow) renderWidgetPanel();
  }

  function toggleWidget(id, visible) {
    const config = widgetConfig();
    config.hidden = visible ? config.hidden.filter(item => item !== id) : [...new Set([...config.hidden, id])];
    saveWidgetConfig(config);
    applyDashboardLayout();
    renderWidgetPanel();
  }

  function moveWidget(id, delta) {
    const config = widgetConfig();
    const widgets = dashboardWidgets().map(widget => widget.id);
    const order = [...new Set([...config.order, ...DEFAULT_WIDGET_ORDER, ...widgets])].filter(item => widgets.includes(item));
    const index = order.indexOf(id);
    const next = index + Number(delta || 0);
    if (index < 0 || next < 0 || next >= order.length) return;
    [order[index], order[next]] = [order[next], order[index]];
    config.order = order;
    saveWidgetConfig(config);
    applyDashboardLayout();
    renderWidgetPanel();
  }

  function resetDashboard() {
    saveWidgetConfig({ order: [], hidden: [] });
    applyDashboardLayout();
    renderWidgetPanel();
    toast("Dashboard layout reset.", "info");
  }

  // ---------- Offline coach cache ----------
  function cacheOfflineData(showToast = false) {
    if (!session()) return null;
    const teams = (appState().teams || []).filter(team => {
      if (isAd()) return true;
      return typeof root.getCoachTeamIds === "function"
        ? (root.getCoachTeamIds(session()) || []).includes(team.id)
        : true;
    }).map(team => ({
      id: team.id,
      name: team.name,
      season: team.season,
      roster: (team.roster || []).map(player => ({ name: player.name, email: player.email, number: player.number, groupId: player.groupId }))
    }));
    const payload = { at: Date.now(), teams };
    writeJson(keyFor("offline-cache"), payload);
    if (showToast) toast(`Offline cache refreshed for ${teams.length} program(s).`, "success");
    return payload;
  }

  function renderOfflineStatus() {
    const target = $("cc-offline-status");
    if (!target) return;
    const cached = readJson(keyFor("offline-cache"), null);
    const athletes = (cached?.teams || []).reduce((sum, team) => sum + (team.roster || []).length, 0);
    const online = typeof navigator === "undefined" || navigator.onLine !== false;
    target.className = `text-[11px] font-semibold ${online ? "text-emerald-700" : "text-amber-800"}`;
    target.textContent = online
      ? `Online · offline cache ready (${cached?.teams?.length || 0} programs, ${athletes} athletes)`
      : `Offline · using cached roster (${cached?.teams?.length || 0} programs, ${athletes} athletes). Attendance saves will queue.`;
  }

  function renderDashboardToolbar() {
    const target = $("cc-dashboard-toolbar");
    if (!target) return;
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">Command center</p>
          <h2 class="font-display text-lg font-bold uppercase text-christwood-blue">Your dashboard, your way</h2>
          <p id="cc-offline-status" class="mt-0.5 text-[11px] font-semibold text-emerald-700">Online · offline cache ready</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="CommandCenter.cacheOfflineData(true)" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Refresh offline cache</button>
          <button type="button" onclick="CommandCenter.toggleWidgetPanel()" class="rounded-xl bg-christwood-blue px-3 py-2 text-xs font-bold text-white hover:bg-christwood-royal">Customize dashboard</button>
        </div>
      </div>
      <div id="cc-widget-panel" class="hidden"></div>
    </div>`;
    renderOfflineStatus();
  }

  let myTasksOnly = false;

  function actionAssignments() {
    const saved = readJson(keyFor("action-assignments"), {});
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  }

  function assignActionToMe(id) {
    const me = session();
    if (!me?.id || !id) return;
    const assignments = actionAssignments();
    assignments[id] = { id: me.id, name: me.name || me.email || "You" };
    writeJson(keyFor("action-assignments"), assignments);
    renderActionQueue();
  }

  function unassignAction(id) {
    const assignments = actionAssignments();
    delete assignments[id];
    writeJson(keyFor("action-assignments"), assignments);
    renderActionQueue();
  }

  function toggleMyTasks(force) {
    myTasksOnly = typeof force === "boolean" ? force : !myTasksOnly;
    renderActionQueue();
  }

  function actionQueueItems() {
    const data = appState();
    const teams = data.teams || [];
    const games = data.games || [];
    const announcements = data.announcements || [];
    const items = [];
    const noRoster = teams.filter(team => !(team.roster || []).length);
    const noGames = teams.filter(team => !games.some(game => game.teamId === team.id));
    const missingDetails = games.filter(game => !game.location || !game.time);
    const expired = announcements.filter(item => {
      if (!item.expiresAt) return false;
      const expires = new Date(String(item.expiresAt).length === 10 ? `${item.expiresAt}T23:59:59` : item.expiresAt);
      return !Number.isNaN(expires.getTime()) && expires.getTime() < Date.now();
    });
    if (noRoster.length) items.push({ id: "missing-rosters", title: `${noRoster.length} program(s) have no roster`, detail: noRoster.slice(0, 4).map(team => team.name).join(", "), tab: "teams", tone: "amber" });
    if (noGames.length) items.push({ id: "missing-schedules", title: `${noGames.length} program(s) have no games`, detail: noGames.slice(0, 4).map(team => team.name).join(", "), tab: "games", tone: "amber" });
    if (missingDetails.length) items.push({ id: "missing-game-details", title: `${missingDetails.length} game(s) need a time or location`, detail: "Open Games & Contests to complete the schedule.", tab: "games", tone: "rose" });
    if (expired.length) items.push({ id: "expired-announcements", title: `${expired.length} announcement(s) are past their hide date`, detail: "Review or remove expired announcements.", tab: "news", tone: "slate" });
    const quality = root.AdminProductivity?.computeDataQualityIssues?.({
      students: data.studentDirectory || [],
      staff: data.staffUsers || [],
      teams,
      games,
      announcements,
      parentProfiles: afState().parentProfiles || [],
      parentLinks: afState().parentLinks || [],
      photoSubmissions: afState().photoSubmissions || [],
      formResponses: afState().formResponses || [],
      equipment: afState().equipment || [],
      overdueCheckouts: afState().overdueCheckouts || [],
      volunteerSignups: afState().volunteerSignups || [],
      volunteerEvents: afState().volunteerEvents || []
    }) || [];
    quality.filter(issue => ["high", "medium"].includes(issue.severity)).slice(0, 8).forEach(issue => {
      items.push({
        id: `quality:${issue.id}`,
        title: `${issue.label} (${issue.count})`,
        detail: issue.detail,
        tab: issue.tab,
        tone: issue.severity === "high" ? "rose" : "amber"
      });
    });
    const dismissed = new Set(readJson(keyFor("dismissed-actions"), []));
    const assignments = actionAssignments();
    return items.filter(item => !dismissed.has(item.id)).slice(0, 12).map(item => {
      const assignment = assignments[item.id];
      return { ...item, assignedTo: assignment?.id || "", assignedName: assignment?.name || "" };
    });
  }

  function renderActionQueue() {
    const target = $("admin-dashboard-attention");
    if (!target || !isAd()) return;
    const allItems = actionQueueItems();
    const items = myTasksOnly ? allItems.filter(item => item.assignedTo === session()?.id) : allItems;
    if (!items.length) {
      target.innerHTML = `<div class="rounded-xl border ${myTasksOnly ? "border-sky-200 bg-sky-50 text-sky-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"} p-4 text-xs font-semibold">${myTasksOnly ? "No tasks are assigned to you yet. Use Assign to me on an action." : "Everything looks complete. New issues will appear here."}</div>`;
      return;
    }
    const tones = {
      rose: "border-rose-200 bg-rose-50 text-rose-800",
      amber: "border-amber-200 bg-amber-50 text-amber-900",
      slate: "border-slate-200 bg-slate-50 text-slate-700"
    };
    const me = session();
    target.innerHTML = `<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <span class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Action queue</span>
      <div class="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[10px] font-bold">
        <button type="button" onclick="CommandCenter.toggleMyTasks(false)" class="rounded-md px-2 py-1 ${myTasksOnly ? "text-slate-500 hover:bg-slate-50" : "bg-christwood-blue text-white"}">All</button>
        <button type="button" onclick="CommandCenter.toggleMyTasks(true)" class="rounded-md px-2 py-1 ${myTasksOnly ? "bg-christwood-blue text-white" : "text-slate-500 hover:bg-slate-50"}">My tasks${me?.id ? ` (${allItems.filter(item => item.assignedTo === me.id).length})` : ""}</button>
      </div>
    </div>
    <div class="space-y-2">${items.map(item => `<div class="flex flex-wrap items-start justify-between gap-3 rounded-xl border p-3 ${tones[item.tone] || tones.slate}">
      <div class="min-w-0">
        <div class="text-xs font-extrabold">${esc(item.title)}</div>
        <div class="mt-0.5 text-[11px] opacity-80">${esc(item.detail || "")}</div>
        ${item.assignedName ? `<div class="mt-1 text-[10px] font-bold opacity-70">Assigned to ${esc(item.assignedName)}</div>` : ""}
      </div>
      <div class="flex shrink-0 flex-wrap items-center gap-2">
        ${item.assignedTo === me?.id
          ? `<button type="button" onclick="CommandCenter.unassignAction('${esc(item.id)}')" class="rounded-lg bg-white/80 px-2 py-1.5 text-[10px] font-bold hover:bg-white" title="Remove this assignment">Unassign</button>`
          : `<button type="button" onclick="CommandCenter.assignActionToMe('${esc(item.id)}')" class="rounded-lg bg-white/80 px-2 py-1.5 text-[10px] font-bold hover:bg-white">${item.assignedTo ? "Assign to me" : "Claim"}</button>`}
        <button type="button" onclick="CommandCenter.openAction('${esc(item.tab)}')" class="rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] font-bold hover:bg-white">Open</button>
        <button type="button" onclick="CommandCenter.dismissAction('${esc(item.id)}')" class="rounded-lg px-2 py-1.5 text-[11px] font-bold opacity-70 hover:opacity-100" title="Dismiss until the data changes">Done</button>
      </div>
    </div>`).join("")}</div>
    <div class="mt-3 flex items-center justify-between gap-2 text-[10px] text-slate-500">
      <span>Items clear automatically when the underlying record is fixed.</span>
      <button type="button" onclick="CommandCenter.resetDismissedActions()" class="font-bold text-christwood-royal hover:underline">Restore dismissed</button>
    </div>`;
  }

  function openAction(tab) {
    if (tab && typeof root.switchAdminTab === "function") root.switchAdminTab(tab, { scroll: false });
  }

  function dismissAction(id) {
    const dismissed = new Set(readJson(keyFor("dismissed-actions"), []));
    dismissed.add(id);
    writeJson(keyFor("dismissed-actions"), [...dismissed].slice(-80));
    renderActionQueue();
  }

  function resetDismissedActions() {
    writeJson(keyFor("dismissed-actions"), []);
    renderActionQueue();
  }

  function inboxItems() {
    const af = afState();
    const data = appState();
    const items = [];
    const unread = (af.notifications || []).filter(item => !item.read_at && !item.read);
    if (unread.length) items.push({ id: "notifications", title: `${unread.length} unread notification(s)`, detail: "Review alerts, mentions, and system updates.", tab: "notifications", tone: "sky" });
    const pendingPhotos = (af.photoSubmissions || []).filter(item => String(item.status || "pending").toLowerCase() === "pending");
    if (pendingPhotos.length) items.push({ id: "photos", title: `${pendingPhotos.length} photo submission(s) waiting`, detail: "Approve or return family photo submissions.", tab: "photos", tone: "violet" });
    const volunteerEvents = (af.volunteerEvents || []).filter(item => item.event_date >= todayKey());
    if (volunteerEvents.length) items.push({ id: "volunteers", title: `${volunteerEvents.length} upcoming volunteer event(s)`, detail: "Check signups and volunteer hour reminders.", tab: "operations", tone: "emerald" });
    const openForms = (data.teamForms || []).filter(item => String(item.status || "open").toLowerCase() === "open");
    if (openForms.length) items.push({ id: "forms", title: `${openForms.length} open form(s)`, detail: "Review responses or close forms that are no longer needed.", tab: "forms", tone: "amber" });
    const scheduled = (data.announcements || []).filter(item => item.publishAt && new Date(item.publishAt).getTime() > Date.now());
    if (scheduled.length) items.push({ id: "scheduled", title: `${scheduled.length} scheduled announcement(s)`, detail: "Check timing and audience before they publish.", tab: "news", tone: "rose" });
    return items;
  }

  function renderUnifiedInbox() {
    const target = $("cc-unified-inbox");
    if (!target) return;
    if (!isStaff()) {
      target.innerHTML = "";
      return;
    }
    const items = inboxItems();
    const tones = {
      sky: "border-sky-200 bg-sky-50",
      violet: "border-violet-200 bg-violet-50",
      emerald: "border-emerald-200 bg-emerald-50",
      amber: "border-amber-200 bg-amber-50",
      rose: "border-rose-200 bg-rose-50"
    };
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Unified inbox</h3>
          <p class="text-xs text-slate-500">Notifications, submissions, forms, volunteers, and scheduled announcements in one place.</p>
        </div>
        <button type="button" onclick="CommandCenter.openAction('notifications')" class="rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50">Notification center</button>
      </div>
      ${items.length ? `<div class="mt-3 grid gap-2 sm:grid-cols-2">${items.map(item => `<button type="button" onclick="CommandCenter.openAction('${esc(item.tab)}')" class="rounded-xl border p-3 text-left hover:shadow-sm ${tones[item.tone] || tones.sky}">
        <span class="block text-xs font-extrabold text-slate-800">${esc(item.title)}</span>
        <span class="mt-0.5 block text-[11px] text-slate-600">${esc(item.detail)}</span>
      </button>`).join("")}</div>` : `<div class="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-800">Inbox clear. Nothing needs review right now.</div>`}
    </div>`;
  }

  const RUNBOOK_CHECKS = [
    ["roster", "Confirm roster and participant list"],
    ["officials", "Confirm officials / referees"],
    ["scorekeeper", "Assign scorekeeper and clock"],
    ["gate", "Assign gate and admissions staff"],
    ["transport", "Confirm bus, driver, and departure time"],
    ["firstaid", "First-aid kit and emergency contacts"],
    ["water", "Water, ice, and hydration"],
    ["uniforms", "Uniforms and equipment"],
    ["weather", "Weather check and lightning plan"],
    ["scoreboard", "Scoreboard, PA, and livestream"]
  ];

  function runbookKey(gameId) {
    return keyFor(`runbook:${gameId}`);
  }

  function readRunbook(gameId) {
    const saved = readJson(runbookKey(gameId), {});
    return {
      checks: saved.checks && typeof saved.checks === "object" ? saved.checks : {},
      fields: saved.fields && typeof saved.fields === "object" ? saved.fields : {},
      weather: Array.isArray(saved.weather) ? saved.weather : []
    };
  }

  function writeRunbook(gameId, value) {
    writeJson(runbookKey(gameId), value);
  }

  let selectedRunbookGameId = "";

  function runbookGames() {
    return [...(appState().games || [])].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  }

  function renderGameDayRunbook() {
    const target = $("cc-game-day-runbook");
    if (!target) return;
    const games = runbookGames();
    if (!games.length) {
      target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Game-day runbook</h2><p class="mt-2 text-xs text-slate-500">Add a contest first. The runbook then tracks assignments, checklists, travel, and weather decisions.</p></div>`;
      return;
    }
    if (!selectedRunbookGameId || !games.some(game => String(game.id) === String(selectedRunbookGameId))) {
      selectedRunbookGameId = String(games[0].id);
    }
    const game = games.find(item => String(item.id) === selectedRunbookGameId) || games[0];
    const runbook = readRunbook(game.id);
    const team = teamById(game.teamId);
    const roster = Array.isArray(game.participants) && game.participants.length
      ? game.participants.map(email => (team?.roster || []).find(player => String(player.email || "").toLowerCase() === String(email).toLowerCase()) || { email })
      : (team?.roster || []);
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">Game-day operations</span>
          <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Runbook</h2>
          <p class="text-xs text-slate-500">Assignments, checklist, travel manifest, and weather decisions for one contest.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <select id="cc-runbook-game" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-christwood-blue">${games.map(item => `<option value="${esc(item.id)}" ${String(item.id) === String(game.id) ? "selected" : ""}>${esc(formatDate(item.date))} · ${esc(teamName(item.teamId))} ${item.homeAway === "Away" ? "@" : "vs"} ${esc(item.opponent || "TBD")}</option>`).join("")}</select>
          <button type="button" onclick="CommandCenter.printRunbook()" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Print</button>
        </div>
      </div>
      <div class="mt-4 grid gap-4 lg:grid-cols-3">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Checklist</h3>
          <div class="mt-2 space-y-1.5">${RUNBOOK_CHECKS.map(([id, label]) => `<label class="flex items-start gap-2 rounded-lg bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700"><input type="checkbox" data-runbook-check="${id}" ${runbook.checks[id] ? "checked" : ""} class="mt-0.5 rounded border-slate-300" /> ${esc(label)}</label>`).join("")}</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Assignments</h3>
          <div class="mt-2 space-y-2">
            ${[["scorekeeper", "Scorekeeper"], ["gate", "Gate / admissions"], ["bus", "Bus lead"], ["firstaid", "First aid"], ["announcer", "Announcer / PA"]].map(([id, label]) => `<label class="block text-[10px] font-bold uppercase text-slate-500">${label}<input data-runbook-field="${id}" value="${esc(runbook.fields[id] || "")}" placeholder="Name or phone" class="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal text-slate-800" /></label>`).join("")}
          </div>
          <div class="mt-3 rounded-lg bg-white p-2 text-[11px] text-slate-600"><span class="font-bold">Travel:</span> ${game.homeAway === "Away" ? `${esc(game.busTime || "Bus time TBD")}${game.busNum ? ` · ${esc(game.busNum)}` : ""}` : "Home contest"}</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Weather decisions</h3>
          <div class="mt-2 flex gap-2"><input id="cc-weather-note" placeholder="e.g., Lightning in area, delayed 30 min" class="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs" /><button type="button" onclick="CommandCenter.addWeatherNote()" class="rounded-lg bg-christwood-blue px-2.5 py-1.5 text-[11px] font-bold text-white">Add</button></div>
          <div class="mt-2 space-y-1.5">${runbook.weather.length ? runbook.weather.slice().reverse().map(entry => `<div class="rounded-lg bg-white px-2 py-1.5 text-[11px] text-slate-700"><span class="font-bold text-slate-500">${esc(formatDateTime(entry.at))}</span><br />${esc(entry.note)}</div>`).join("") : `<p class="text-[11px] text-slate-500">No weather decisions logged.</p>`}</div>
        </div>
      </div>
      <div class="mt-4 rounded-xl border border-slate-200 p-3">
        <div class="flex items-center justify-between gap-2"><h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Travel / participation manifest</h3><span class="text-[11px] font-bold text-slate-500">${roster.length} athlete(s)</span></div>
        <div class="mt-2 flex flex-wrap gap-1.5">${roster.length ? roster.map(player => `<span class="rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-700">${esc(player.name || player.email || "Athlete")}</span>`).join("") : `<span class="text-[11px] text-slate-500">No participants selected yet.</span>`}</div>
      </div>
    </div>`;
    target.querySelector("#cc-runbook-game")?.addEventListener("change", event => {
      selectedRunbookGameId = event.target.value;
      renderGameDayRunbook();
    });
    target.querySelectorAll("[data-runbook-check]").forEach(input => {
      input.addEventListener("change", () => {
        const value = readRunbook(game.id);
        value.checks[input.dataset.runbookCheck] = input.checked;
        writeRunbook(game.id, value);
      });
    });
    target.querySelectorAll("[data-runbook-field]").forEach(input => {
      input.addEventListener("change", () => {
        const value = readRunbook(game.id);
        value.fields[input.dataset.runbookField] = input.value.trim();
        writeRunbook(game.id, value);
      });
    });
  }

  function addWeatherNote() {
    const input = $("cc-weather-note");
    const note = String(input?.value || "").trim();
    if (!note || !selectedRunbookGameId) return;
    const value = readRunbook(selectedRunbookGameId);
    value.weather.push({ at: new Date().toISOString(), note });
    writeRunbook(selectedRunbookGameId, value);
    if (input) input.value = "";
    renderGameDayRunbook();
  }

  function printRunbook() {
    const target = $("cc-game-day-runbook");
    if (!target) return;
    const win = window.open("", "_blank");
    if (!win) return toast("Allow pop-ups to print the runbook.", "error");
    win.opener = null;
    win.document.write(`<!doctype html><html><head><title>Christwood game-day runbook</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#0f172a} button{display:none} input[type=checkbox]{margin-right:6px}</style></head><body>${target.innerHTML}</body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  function conflictEvents() {
    const data = appState();
    return [
      ...(data.games || []).map(game => ({
        kind: "game",
        id: game.id,
        teamId: game.teamId,
        date: String(game.date || "").slice(0, 10),
        time: game.time || "",
        location: game.location || "",
        label: `${teamName(game.teamId)} ${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "TBD"}`,
        emails: Array.isArray(game.participants) && game.participants.length
          ? game.participants.map(email => String(email).toLowerCase())
          : (teamById(game.teamId)?.roster || []).map(player => String(player.email || "").toLowerCase())
      })),
      ...(data.practices || []).map(practice => ({
        kind: "practice",
        id: practice.id,
        teamId: practice.teamId,
        date: String(practice.date || "").slice(0, 10),
        time: practice.time || "",
        location: practice.location || "",
        label: `${teamName(practice.teamId)} practice`,
        emails: (teamById(practice.teamId)?.roster || []).map(player => String(player.email || "").toLowerCase())
      }))
    ].filter(event => event.date && event.time);
  }

  function findSchedulingConflicts(events = conflictEvents(), teams = appState().teams || []) {
    const conflicts = [];
    const seen = new Set();
    const teamFor = id => teams.find(team => team.id === id);
    for (let i = 0; i < events.length; i += 1) {
      for (let j = i + 1; j < events.length; j += 1) {
        const a = events[i];
        const b = events[j];
        if (a.date !== b.date) continue;
        const rangeA = parseTimeRange(a.time);
        const rangeB = parseTimeRange(b.time);
        if (!rangesOverlap(rangeA, rangeB)) continue;
        const add = (type, detail) => {
          const key = `${a.kind}:${a.id}|${b.kind}:${b.id}|${type}`;
          if (seen.has(key)) return;
          seen.add(key);
          conflicts.push({ type, detail, date: a.date, timeA: a.time, timeB: b.time, a, b });
        };
        if (a.location && b.location && normalizeLocation(a.location) === normalizeLocation(b.location)) {
          add("facility", `${a.location} is double-booked.`);
        }
        const coachA = String(teamFor(a.teamId)?.coach || "").trim().toLowerCase();
        const coachB = String(teamFor(b.teamId)?.coach || "").trim().toLowerCase();
        if (coachA && coachA === coachB && !/tbd/i.test(coachA) && a.teamId !== b.teamId) {
          add("coach", `${teamFor(a.teamId)?.coach} is assigned to two events.`);
        }
        const shared = a.emails.filter(email => email && b.emails.includes(email));
        if (shared.length) {
          add("athlete", `${shared.length} athlete(s) are scheduled for both events: ${shared.slice(0, 3).join(", ")}${shared.length > 3 ? "…" : ""}`);
        }
      }
    }
    return conflicts;
  }

  function renderConflictRadar() {
    const target = $("cc-conflict-radar");
    if (!target) return;
    const conflicts = findSchedulingConflicts();
    const high = conflicts.filter(item => item.type === "athlete");
    const other = conflicts.filter(item => item.type !== "athlete");
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">Scheduling safety</span>
          <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Conflict radar</h2>
          <p class="text-xs text-slate-500">Finds athlete, coach, and facility overlaps across games and practices.</p>
        </div>
        <div class="flex flex-wrap gap-2 text-[11px] font-bold"><span class="rounded-full bg-rose-100 px-2.5 py-1 text-rose-700">${high.length} athlete</span><span class="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800">${other.length} other</span></div>
      </div>
      ${conflicts.length ? `<div class="mt-4 space-y-2">${conflicts.slice(0, 20).map(item => `<div class="flex flex-wrap items-start justify-between gap-3 rounded-xl border p-3 ${item.type === "athlete" ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50"}">
        <div class="min-w-0"><div class="text-xs font-extrabold text-slate-800">${item.type === "athlete" ? "Athlete double-booking" : item.type === "coach" ? "Coach double-booking" : "Facility overlap"} · ${esc(formatDate(item.date))}</div>
        <div class="mt-0.5 text-[11px] text-slate-700">${esc(item.a.label)} <span class="font-bold">${esc(item.timeA)}</span> ↔ ${esc(item.b.label)} <span class="font-bold">${esc(item.timeB)}</span></div>
        <div class="mt-0.5 text-[11px] text-slate-600">${esc(item.detail)}</div></div>
        <div class="flex shrink-0 gap-2"><button type="button" onclick="CommandCenter.openAction('games')" class="rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold">Games</button><button type="button" onclick="CommandCenter.openAction('practices')" class="rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold">Practices</button></div>
      </div>`).join("")}</div>` : `<div class="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-semibold text-emerald-800">No conflicts found in the current schedule.</div>`}
    </div>`;
  }

  function renderSeasonPlanning() {
    const target = $("cc-season-planning");
    if (!target) return;
    const data = appState();
    const teams = data.teams || [];
    const seasons = (data.seasons || []).slice().sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
    const seasonNames = seasons.length ? seasons.map(season => season.name) : [...new Set(teams.map(team => team.season).filter(Boolean))];
    const targetSize = Math.max(1, Math.min(60, Number(readJson(keyFor("roster-target"), 18)) || 18));
    const rows = teams.map(team => {
      const roster = (team.roster || []).length;
      const games = (data.games || []).filter(game => game.teamId === team.id).length;
      const practices = (data.practices || []).filter(practice => practice.teamId === team.id).length;
      const coach = String(team.coach || "").trim();
      return { team, roster, games, practices, coach, status: roster === 0 ? "Empty" : roster < targetSize ? "Under target" : roster > targetSize ? "Above target" : "On target" };
    });
    const seasonCards = seasonNames.map(name => {
      const seasonTeams = rows.filter(row => row.team.season === name);
      return { name, teams: seasonTeams.length, athletes: seasonTeams.reduce((sum, row) => sum + row.roster, 0), missingCoaches: seasonTeams.filter(row => !row.coach || /TBD/i.test(row.coach)).length };
    });
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">Planning</span>
          <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Season capacity planner</h2>
          <p class="text-xs text-slate-500">Compare roster size, coach coverage, and schedule volume before the season starts.</p>
        </div>
        <label class="text-[11px] font-bold uppercase text-slate-500">Target roster size<input id="cc-roster-target" type="number" min="1" max="60" value="${targetSize}" class="mt-1 w-24 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-normal text-slate-800" /></label>
      </div>
      <div class="mt-4 grid gap-2 sm:grid-cols-3">${seasonCards.map(card => `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3"><div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${esc(card.name || "Unassigned")}</div><div class="mt-1 text-lg font-bold text-christwood-blue">${card.teams} programs · ${card.athletes} athletes</div><div class="text-[11px] text-slate-500">${card.missingCoaches} coach assignment(s) missing</div></div>`).join("")}</div>
      <div class="mt-4 overflow-x-auto"><table class="w-full text-left text-xs">
        <thead><tr class="border-b border-slate-200 text-[10px] uppercase text-slate-500"><th class="py-2 pr-2">Program</th><th class="py-2 pr-2">Season</th><th class="py-2 pr-2">Coach</th><th class="py-2 pr-2">Roster</th><th class="py-2 pr-2">Games</th><th class="py-2">Practices</th></tr></thead>
        <tbody>${rows.map(row => `<tr class="border-b border-slate-100 align-top">
          <td class="py-2 pr-2 font-bold text-slate-800">${esc(row.team.name)}</td>
          <td class="py-2 pr-2 text-slate-600">${esc(row.team.season || "—")}</td>
          <td class="py-2 pr-2 ${row.coach && !/TBD/i.test(row.coach) ? "text-slate-600" : "font-bold text-amber-700"}">${esc(row.coach || "Unassigned")}</td>
          <td class="py-2 pr-2"><div class="flex items-center gap-2"><span class="w-6 font-bold">${row.roster}</span><span class="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200"><span class="block h-full rounded-full ${row.roster === 0 ? "bg-rose-500" : row.roster < targetSize ? "bg-amber-500" : "bg-emerald-500"}" style="width:${Math.min(100, Math.round(row.roster / targetSize * 100))}%"></span></span><span class="text-[10px] font-bold ${row.status === "On target" ? "text-emerald-700" : row.status === "Empty" ? "text-rose-700" : "text-amber-700"}">${esc(row.status)}</span></div></td>
          <td class="py-2 pr-2 text-slate-600">${row.games}</td>
          <td class="py-2 text-slate-600">${row.practices}</td>
        </tr>`).join("")}</tbody></table></div>
    </div>`;
    target.querySelector("#cc-roster-target")?.addEventListener("change", event => {
      const value = Math.max(1, Math.min(60, Number(event.target.value) || 18));
      writeJson(keyFor("roster-target"), value);
      renderSeasonPlanning();
    });
  }

  const ANNOUNCEMENT_TEMPLATES = {
    "game-reminder": { title: "Game reminder: {team} vs {opponent}", tag: "Schedule Alert", body: "Reminder that {team} plays {opponent} on {date} at {time}. Location: {location}. Athletes should arrive 30 minutes early. Families, please check the schedule for any travel updates." },
    "tryout": { title: "Tryouts announced for {team}", tag: "Christwood Athletics", body: "Christwood Athletics will hold tryouts for {team}. Bring water, proper footwear, and a completed participation form. Check the team page for the exact venue and time." },
    "weather": { title: "Weather update for today's athletics", tag: "Schedule Alert", body: "Due to current weather conditions, athletics activities may be delayed or moved indoors. We will post a final decision here and through team chat. Please do not travel until the update is confirmed." },
    "results": { title: "Final result: {team} vs {opponent}", tag: "Championships", body: "Final score: {team} {score}. Thank you to the athletes, coaches, and families who supported the team. Full results and the updated season record are available on the athletics portal." },
    "volunteer": { title: "Volunteers needed for {team}", tag: "Christwood Athletics", body: "We are looking for volunteers to help with gate, concessions, and field setup for {team}. Sign up through the volunteer page or contact the athletics office. Thank you for supporting Christwood Athletics." },
    "fees": { title: "Participation and transport reminder", tag: "Fees / Participation", body: "Families should contact the Christwood School office for current athletics participation fees, transport details, and equipment requirements. The portal does not collect payments." }
  };

  function renderAnnouncementTemplates() {
    const target = $("cc-announcement-templates");
    if (!target) return;
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">Composer</span>
          <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Announcement templates</h2>
          <p class="text-xs text-slate-500">Start with a consistent structure, then edit the headline and details before publishing.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="CommandCenter.saveAnnouncementDraft()" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Save draft</button>
          <button type="button" onclick="CommandCenter.loadAnnouncementDraft()" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Load draft</button>
          <button type="button" onclick="CommandCenter.previewAnnouncement()" class="rounded-xl bg-christwood-blue px-3 py-2 text-xs font-bold text-white hover:bg-christwood-royal">Preview</button>
        </div>
      </div>
      <div class="mt-3 flex flex-wrap gap-2">
        ${Object.entries(ANNOUNCEMENT_TEMPLATES).map(([id, template]) => `<button type="button" onclick="CommandCenter.applyAnnouncementTemplate('${id}')" class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-[11px] font-bold text-slate-700 hover:border-sky-300 hover:bg-sky-50">${esc(template.title.replace("{team}", "team").replace("{opponent}", "opponent"))}</button>`).join("")}
      </div>
    </div>`;
  }

  function applyAnnouncementTemplate(id) {
    const template = ANNOUNCEMENT_TEMPLATES[id];
    if (!template) return;
    const title = $("news-title");
    const body = $("news-body");
    const tag = $("news-tag");
    if (!title || !body) return;
    title.value = template.title.replace("{team}", "Christwood team").replace("{opponent}", "opponent");
    body.value = template.body;
    if (tag && [...tag.options].some(option => option.value === template.tag)) tag.value = template.tag;
    title.focus();
    toast("Template loaded. Replace the placeholders before publishing.", "info");
  }

  function announcementDraftPayload() {
    return {
      title: $("news-title")?.value || "",
      body: $("news-body")?.value || "",
      tag: $("news-tag")?.value || "",
      linkUrl: $("news-link-url")?.value || "",
      linkText: $("news-link-text")?.value || "",
      expiresAt: $("news-expires-at")?.value || "",
      publishAt: $("news-publish-at")?.value || "",
      audience: $("news-audience-roles")?.value || "",
      grades: $("news-audience-grades")?.value || ""
    };
  }

  function saveAnnouncementDraft() {
    const draft = announcementDraftPayload();
    if (!draft.title.trim() && !draft.body.trim()) return toast("Write something before saving a draft.", "info");
    if (root.CswDrafts?.save) root.CswDrafts.save("announcement", "new", draft);
    else writeJson(keyFor("announcement-draft"), draft);
    toast("Announcement draft saved on this device.", "success");
  }

  function loadAnnouncementDraft() {
    const draft = root.CswDrafts?.load?.("announcement", "new")?.data || readJson(keyFor("announcement-draft"), null);
    if (!draft) return toast("No saved announcement draft was found.", "info");
    const fields = {
      "news-title": draft.title,
      "news-body": draft.body,
      "news-tag": draft.tag,
      "news-link-url": draft.linkUrl,
      "news-link-text": draft.linkText,
      "news-expires-at": draft.expiresAt,
      "news-publish-at": draft.publishAt,
      "news-audience-roles": draft.audience,
      "news-audience-grades": draft.grades
    };
    Object.entries(fields).forEach(([id, value]) => {
      const element = $(id);
      if (element) element.value = value || "";
    });
    toast("Draft loaded. Review it before publishing.", "success");
  }

  function previewAnnouncement() {
    const draft = announcementDraftPayload();
    if (!draft.title.trim() && !draft.body.trim()) return toast("Write a headline or details first.", "info");
    let modal = $("cc-announcement-preview");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "cc-announcement-preview";
      modal.className = "fixed inset-0 z-[330] flex items-center justify-center bg-slate-950/60 p-4";
      document.body.appendChild(modal);
      modal.addEventListener("click", event => {
        if (event.target === modal) modal.remove();
      });
    }
    modal.innerHTML = `<div class="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
        <div><span class="text-[10px] font-extrabold uppercase tracking-widest text-christwood-royal">${esc(draft.tag || "Announcement")}</span><h2 class="mt-1 font-display text-2xl font-bold uppercase text-christwood-blue">${esc(draft.title || "Untitled announcement")}</h2></div>
        <button type="button" onclick="document.getElementById('cc-announcement-preview')?.remove()" class="rounded-lg p-2 text-xl leading-none text-slate-400 hover:bg-slate-100">&times;</button>
      </div>
      <p class="mt-4 whitespace-pre-line text-sm leading-relaxed text-slate-700">${esc(draft.body || "No details yet.")}</p>
      ${draft.linkUrl ? `<a href="${esc(draft.linkUrl)}" target="_blank" rel="noopener" class="mt-4 inline-block rounded-xl bg-christwood-blue px-4 py-2 text-sm font-bold text-white">${esc(draft.linkText || "Learn more")}</a>` : ""}
      <p class="mt-5 text-[11px] text-slate-500">Preview only. The live announcement will also show the selected audience, hide date, and optional media.</p>
    </div>`;
  }

  let portfolioEmergencyData = null;

  async function openAthletePortfolio(studentId) {
    const data = appState();
    const student = (data.studentDirectory || []).find(item => String(item.id) === String(studentId));
    if (!student) return toast("Student profile not found.", "error");
    const email = String(student.email || "").toLowerCase();
    const teams = (data.teams || []).filter(team => (team.roster || []).some(player => String(player.email || "").toLowerCase() === email));
    const teamIds = teams.map(team => team.id);
    const practices = (data.practices || []).filter(practice => teamIds.includes(practice.teamId));
    const attendance = { Present: 0, Tardy: 0, Excused: 0, Absent: 0, Unmarked: 0 };
    practices.forEach(practice => {
      const status = practice.attendance?.[email] || "Unmarked";
      attendance[status] = (attendance[status] || 0) + 1;
    });
    const tracked = Object.values(attendance).reduce((sum, count) => sum + count, 0);
    const presentLike = attendance.Present + attendance.Tardy + attendance.Excused;
    const attendanceRate = tracked ? Math.round(presentLike / tracked * 100) : null;
    let awards = (afState().awards || []).filter(award => String(award.student_email || "").toLowerCase() === email);
    if (!awards.length && supabase()) {
      try {
        const { data } = await supabase().from("csw_awards")
          .select("award,student_email,student_name,award_year,season,message")
          .eq("student_email", email)
          .order("award_year", { ascending: false })
          .limit(50);
        awards = data || [];
      } catch {
        awards = [];
      }
    }
    let eligibility = null;
    if (supabase()) {
      try {
        const { data: rows } = await supabase().from("csw_athlete_eligibility")
          .select("emergency_contact_name,emergency_contact_phone,physical_status,physical_expires_on,media_consent,academic_eligible")
          .eq("student_email", email)
          .limit(1);
        eligibility = (rows || [])[0] || null;
      } catch {
        eligibility = null;
      }
    }
    portfolioEmergencyData = {
      student,
      teams: teams.map(team => ({ name: team.name, number: (team.roster || []).find(item => String(item.email || "").toLowerCase() === email)?.number || "" })),
      eligibility,
      printedAt: new Date()
    };
    const games = (data.games || []).filter(game => teamIds.includes(game.teamId) && (!Array.isArray(game.participants) || !game.participants.length || game.participants.some(participant => String(participant).toLowerCase() === email))).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 8);
    const rosterGroups = teams.map(team => {
      const player = (team.roster || []).find(item => String(item.email || "").toLowerCase() === email);
      const group = (team.rosterGroups || []).find(item => item.id === player?.groupId);
      return { team, player, group };
    });
    let modal = $("cc-athlete-portfolio");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "cc-athlete-portfolio";
      modal.className = "fixed inset-0 z-[330] flex items-center justify-center bg-slate-950/60 p-4";
      document.body.appendChild(modal);
      modal.addEventListener("click", event => {
        if (event.target === modal) modal.remove();
      });
    }
    modal.innerHTML = `<div class="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6">
      <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div class="flex items-center gap-3">
          <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-christwood-blue text-lg font-bold text-white">${esc((student.name || "?").charAt(0).toUpperCase())}</div>
          <div><span class="text-[10px] font-extrabold uppercase tracking-widest text-christwood-royal">Athlete portfolio</span><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">${esc(student.name || "Student-athlete")}</h2><p class="text-xs text-slate-500">${esc(student.email || "")} · ${esc(String(student.grade || "").match(/^\d+$/) ? `Grade ${student.grade}` : student.grade || "Grade not set")}</p></div>
        </div>
        <div class="flex flex-wrap gap-2"><button type="button" onclick="CommandCenter.printEmergencyCard()" class="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100">Emergency card</button><button type="button" onclick="CommandCenter.printPortfolio()" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Print</button><button type="button" onclick="document.getElementById('cc-athlete-portfolio')?.remove()" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Close</button></div>
      </div>
      <div class="mt-4 grid gap-3 sm:grid-cols-4">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3"><div class="text-2xl font-bold text-christwood-blue">${teams.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Programs</div></div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3"><div class="text-2xl font-bold text-christwood-blue">${attendanceRate === null ? "—" : `${attendanceRate}%`}</div><div class="text-[10px] font-bold uppercase text-slate-500">Attendance</div></div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3"><div class="text-2xl font-bold text-christwood-blue">${awards.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Awards</div></div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3"><div class="text-2xl font-bold text-christwood-blue">${games.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Recent games</div></div>
      </div>
      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <div class="rounded-xl border border-slate-200 p-4"><h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Programs and roster groups</h3><div class="mt-2 space-y-2">${rosterGroups.length ? rosterGroups.map(row => `<div class="rounded-lg bg-slate-50 p-2 text-xs"><span class="font-bold text-slate-800">${esc(row.team.name)}</span><span class="text-slate-500">${row.player?.number ? ` · #${esc(row.player.number)}` : ""}${row.group ? ` · ${esc(row.group.name)}` : ""}</span></div>`).join("") : `<p class="text-xs text-slate-500">Not on a roster yet.</p>`}</div></div>
        <div class="rounded-xl border border-slate-200 p-4"><h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Attendance</h3><div class="mt-2 space-y-1.5">${Object.entries(attendance).map(([status, count]) => `<div class="flex items-center justify-between text-xs"><span class="text-slate-600">${esc(status)}</span><span class="font-bold text-slate-800">${count}</span></div>`).join("")}</div></div>
      </div>
      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <div class="rounded-xl border border-slate-200 p-4"><h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Awards</h3><div class="mt-2 space-y-2">${awards.length ? awards.map(award => `<div class="rounded-lg bg-amber-50 p-2 text-xs"><span class="font-bold text-amber-900">${esc(award.award || "Award")}</span><span class="text-amber-800"> · ${esc(award.award_year || "")}</span><p class="mt-1 text-[11px] text-amber-800">${esc(award.message || "")}</p></div>`).join("") : `<p class="text-xs text-slate-500">No awards recorded.</p>`}</div></div>
        <div class="rounded-xl border border-slate-200 p-4"><h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Recent games</h3><div class="mt-2 space-y-2">${games.length ? games.map(game => `<div class="rounded-lg bg-slate-50 p-2 text-xs"><span class="font-bold text-slate-800">${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent || "TBD")}</span><span class="block text-[11px] text-slate-500">${esc(formatDate(game.date))} · ${esc(game.status || "Upcoming")}</span></div>`).join("") : `<p class="text-xs text-slate-500">No games recorded.</p>`}</div></div>
      </div>
    </div>`;
  }

  function printEmergencyCard() {
    const data = portfolioEmergencyData;
    if (!data?.student) return toast("Open an athlete portfolio first.", "error");
    const eligibility = data.eligibility || {};
    const win = window.open("", "_blank");
    if (!win) return toast("Allow pop-ups to print the emergency card.", "error");
    win.opener = null;
    const teams = data.teams.map(team => `${team.name}${team.number ? ` #${team.number}` : ""}`).join(", ") || "No program listed";
    const printed = data.printedAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
    win.document.write(`<!doctype html><html><head><title>Emergency card — ${esc(data.student.name || "Athlete")}</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#0f172a}
      .card{max-width:720px;border:2px solid #0f172a;border-radius:14px;padding:20px}
      h1{font-size:24px;margin:0} .muted{color:#475569;font-size:12px}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px}
      .field{border:1px solid #cbd5e1;border-radius:10px;padding:10px}
      .label{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#64748b;font-weight:700}
      .value{font-size:14px;font-weight:700;margin-top:2px;word-break:break-word}
      .alert{border-color:#fecdd3;background:#fff1f2;color:#9f1239}
      .note{margin-top:16px;font-size:11px;color:#475569}
      @media print{body{padding:0}.card{border-width:2px}}
    </style></head><body>
      <div class="card">
        <div style="display:flex;justify-content:space-between;gap:16px;align-items:flex-start">
          <div><div class="muted" style="font-weight:800;text-transform:uppercase;letter-spacing:.12em">Christwood Athletics</div><h1>${esc(data.student.name || "Student-athlete")}</h1><div class="muted">${esc(data.student.email || "")} · ${esc(String(data.student.grade || "").match(/^\d+$/) ? `Grade ${data.student.grade}` : data.student.grade || "Grade not set")}</div></div>
          <div class="muted" style="text-align:right">Emergency card<br>${esc(printed)}</div>
        </div>
        <div class="grid">
          <div class="field"><div class="label">Programs</div><div class="value">${esc(teams)}</div></div>
          <div class="field ${eligibility.emergency_contact_name && eligibility.emergency_contact_phone ? "" : "alert"}"><div class="label">Emergency contact</div><div class="value">${esc(eligibility.emergency_contact_name || "Not recorded")}</div><div class="value" style="font-size:16px">${esc(eligibility.emergency_contact_phone || "")}</div></div>
          <div class="field"><div class="label">Physical clearance</div><div class="value">${esc(eligibility.physical_status || "Not recorded")}</div><div class="muted">${eligibility.physical_expires_on ? `Expires ${esc(eligibility.physical_expires_on)}` : ""}</div></div>
          <div class="field"><div class="label">Academic eligibility</div><div class="value">${eligibility.academic_eligible === false ? "Flagged — check with the office" : "No flag recorded"}</div></div>
          <div class="field"><div class="label">Media consent</div><div class="value">${eligibility.media_consent === false ? "Withheld" : "No restriction recorded"}</div></div>
          <div class="field"><div class="label">Generated</div><div class="value">${esc(printed)}</div></div>
        </div>
        <div class="note">Confidential student information. Share only with authorized staff and emergency responders. Shred after use. This card does not replace medical records or the school's emergency plan.</div>
      </div>
    </body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  function printPortfolio() {
    const content = $("cc-athlete-portfolio")?.querySelector(".max-h-\\[92vh\\]");
    if (!content) return;
    const win = window.open("", "_blank");
    if (!win) return toast("Allow pop-ups to print the portfolio.", "error");
    win.opener = null;
    win.document.write(`<!doctype html><html><head><title>Christwood athlete portfolio</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#0f172a} button{display:none} .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px} .rounded-xl{border:1px solid #e2e8f0;border-radius:12px;padding:12px;margin-bottom:12px}</style></head><body>${content.innerHTML}</body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  async function shareSchedule() {
    const url = new URL(window.location.href);
    url.hash = "schedules-section";
    const payload = { title: "Christwood School Athletics schedule", text: "Upcoming Christwood games, results, and team schedules.", url: url.toString() };
    try {
      if (navigator.share) await navigator.share(payload);
      else {
        await copyText(payload.url);
        toast("Schedule link copied.", "success");
      }
    } catch (error) {
      if (error?.name !== "AbortError") toast("Could not share the schedule link.", "error");
    }
  }

  let undoTimer = null;

  function offerUndo(message, undo) {
    if (typeof document === "undefined") return;
    $("cc-undo-toast")?.remove();
    if (undoTimer) clearTimeout(undoTimer);
    const toastEl = document.createElement("div");
    toastEl.id = "cc-undo-toast";
    toastEl.className = "fixed bottom-4 left-4 z-[360] flex max-w-sm items-center gap-3 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-2xl";
    toastEl.innerHTML = `<span class="min-w-0 flex-1">${esc(message)}</span><button type="button" class="rounded-lg bg-white/15 px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-white/25">Undo</button>`;
    toastEl.querySelector("button")?.addEventListener("click", () => {
      toastEl.remove();
      if (undoTimer) clearTimeout(undoTimer);
      undo();
    });
    document.body.appendChild(toastEl);
    undoTimer = setTimeout(() => toastEl.remove(), 9000);
  }

  function wrapTabCloseUndo() {
    const workspace = root.AdminWorkspace;
    if (!workspace || workspace.__ccUndoWrapped) return;
    const originalClose = workspace.closeTab;
    if (typeof originalClose !== "function") return;
    workspace.closeTab = function (id) {
      const entry = workspace.state?.tabs?.find(tab => tab.id === id);
      originalClose(id);
      if (!entry) return;
      offerUndo(`Closed ${entry.tab} tab.`, () => {
        workspace.openTab(entry.tab);
        if (entry.pinned) workspace.pinTab?.(entry.tab, true);
      });
    };
    workspace.__ccUndoWrapped = true;
  }

  let recentActivityRequest = 0;

  function recentActivityFallbackRows() {
    return (appState().notificationLogs || []).slice(0, 8).map(log => ({
      when: log.at,
      action: log.channel || "Notification",
      entity: log.action || "send",
      actor: "This device",
      detail: log.message || ""
    }));
  }

  async function renderRecentActivity() {
    const target = $("cc-recent-activity");
    if (!target || !isStaff()) return;
    const request = ++recentActivityRequest;
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Recent activity</h3>
          <p class="mt-1 text-xs text-slate-500">The latest changes recorded in the audit trail.</p>
        </div>
        <button type="button" onclick="CommandCenter.renderRecentActivity()" class="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Refresh</button>
      </div>
      <div id="cc-recent-activity-body" class="mt-3"><p class="text-xs text-slate-500">Loading recent activity…</p></div>
    </div>`;
    let rows = [];
    if (supabase()) {
      const { data, error } = await supabase()
        .from("csw_audit_log")
        .select("id,actor_id,action,entity,record_id,occurred_at")
        .order("occurred_at", { ascending: false })
        .limit(8);
      if (request !== recentActivityRequest) return;
      if (!error) {
        rows = (data || []).map(row => ({
          when: row.occurred_at,
          action: row.action,
          entity: row.entity,
          actor: (appState().staffUsers || []).find(user => user.id === row.actor_id)?.name || "System",
          detail: row.record_id || ""
        }));
      }
    }
    if (!rows.length) rows = recentActivityFallbackRows();
    const body = $("cc-recent-activity-body");
    if (!body || request !== recentActivityRequest) return;
    body.innerHTML = rows.length
      ? `<div class="divide-y divide-slate-100">${rows.map(row => `<div class="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
          <div class="min-w-0">
            <div class="text-xs font-bold text-slate-800">${esc(row.action || "Update")} <span class="font-semibold text-slate-500">${esc(row.entity || "")}</span></div>
            <div class="mt-0.5 text-[11px] text-slate-500">${esc(row.actor || "System")}${row.detail ? ` · ${esc(row.detail)}` : ""}</div>
          </div>
          <time class="shrink-0 text-[10px] text-slate-400">${esc(row.when ? (typeof root.formatStorageDate === "function" ? root.formatStorageDate(row.when) : new Date(row.when).toLocaleString()) : "")}</time>
        </div>`).join("")}</div>`
      : `<p class="text-xs text-slate-500">No recent activity has been recorded yet.</p>`;
  }

  function renderDashboardEnhancements() {
    if (!isStaff()) return;
    renderDashboardToolbar();
    renderActionQueue();
    renderUnifiedInbox();
    renderRecentActivity();
    applyDashboardLayout();
    cacheOfflineData(false);
    renderOfflineStatus();
  }

  function onAdminTabChanged(tab) {
    if (tab === "dashboard") renderDashboardEnhancements();
    else if (tab === "games") renderGameDayRunbook();
    else if (tab === "practices") renderConflictRadar();
    else if (tab === "teams") renderSeasonPlanning();
    else if (tab === "news") renderAnnouncementTemplates();
  }

  function hookGlobals() {
    if (root.__ccHooked) return;
    const originalSwitch = root.switchAdminTab;
    if (typeof originalSwitch === "function") {
      root.switchAdminTab = function (tab) {
        const result = originalSwitch.apply(this, arguments);
        setTimeout(() => onAdminTabChanged(tab), 0);
        return result;
      };
    }
    const originalDashboard = root.renderAdminDashboard;
    if (typeof originalDashboard === "function") {
      root.renderAdminDashboard = function () {
        const result = originalDashboard.apply(this, arguments);
        setTimeout(renderDashboardEnhancements, 0);
        return result;
      };
    }
    wrapTabCloseUndo();
    root.__ccHooked = true;
  }

  function init() {
    hookGlobals();
    const role = $("admin-role-preview")?.value || "";
    if (role) setPreviewRole(role);
    if (adminVisible()) {
      const tab = visibleTab();
      if (tab) onAdminTabChanged(tab);
      renderDashboardEnhancements();
    }
    window.addEventListener("online", () => {
      cacheOfflineData(false);
      renderOfflineStatus();
    });
    window.addEventListener("offline", renderOfflineStatus);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") $("cc-announcement-preview")?.remove();
    });
  }

  root.CommandCenter = {
    init,
    setPreviewRole,
    renderDashboardEnhancements,
    onAdminTabChanged,
    toggleWidgetPanel,
    toggleWidget,
    moveWidget,
    resetDashboard,
    openAction,
    dismissAction,
    resetDismissedActions,
    assignActionToMe,
    unassignAction,
    toggleMyTasks,
    cacheOfflineData,
    renderOfflineStatus,
    renderGameDayRunbook,
    addWeatherNote,
    printRunbook,
    renderConflictRadar,
    findSchedulingConflicts,
    renderSeasonPlanning,
    renderAnnouncementTemplates,
    applyAnnouncementTemplate,
    saveAnnouncementDraft,
    loadAnnouncementDraft,
    previewAnnouncement,
    openAthletePortfolio,
    printPortfolio,
    printEmergencyCard,
    shareSchedule,
    offerUndo,
    _test: { parseTimeRange, rangesOverlap, findSchedulingConflicts, actionQueueItems, inboxItems }
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})();
