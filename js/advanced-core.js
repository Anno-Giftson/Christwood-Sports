// Advanced portal features: parent accounts, notifications, attendance mode,
// live scores, public extras, and calendar feeds.
(function () {
  "use strict";

  const AF = window.AdvancedFeatures = window.AdvancedFeatures || {};
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => {
    if (typeof showToast === "function") showToast(message, tone);
    else console[tone === "error" ? "error" : "log"](message);
  };
  const confirmDialog = options => (typeof appConfirm === "function"
    ? appConfirm(options)
    : Promise.resolve(false));

  const askText = options => new Promise(resolve => {
    const overlay = document.createElement("div");
    overlay.className = "fixed inset-0 z-[90] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4";
    const inputHtml = options.options
      ? `<select id="af-ask-text-field" class="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white">${options.options.map(option => {
          const value = typeof option === "string" ? option : option.value;
          const label = typeof option === "string" ? option : option.label;
          return `<option value="${esc(value)}">${esc(label)}</option>`;
        }).join("")}</select>`
      : options.multiline
        ? `<textarea id="af-ask-text-field" rows="6" class="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono">${esc(options.value || "")}</textarea>`
        : `<input id="af-ask-text-field" type="text" value="${esc(options.value || "")}" placeholder="${esc(options.placeholder || "")}" class="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />`;
    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="af-ask-text-title" class="w-full max-w-lg bg-white rounded-2xl shadow-2xl p-5 sm:p-6">
        <h2 id="af-ask-text-title" class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(options.title || "Enter a value")}</h2>
        <label class="block mt-4 text-[11px] font-bold uppercase tracking-wider text-slate-600">${esc(options.label || "Value")}
          ${inputHtml}
        </label>
        <div class="mt-5 flex justify-end gap-2">
          <button type="button" data-af-ask-cancel class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-sm font-semibold">Cancel</button>
          <button type="button" data-af-ask-save class="px-4 py-2.5 rounded-xl bg-christwood-blue text-white text-sm font-bold">Save</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const field = $("af-ask-text-field");
    const close = value => {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      resolve(value);
    };
    const onKey = event => { if (event.key === "Escape") close(null); };
    overlay.querySelector("[data-af-ask-cancel]")?.addEventListener("click", () => close(null));
    overlay.querySelector("[data-af-ask-save]")?.addEventListener("click", () => {
      const value = String(field?.value || "").trim();
      if (!value) { field?.focus(); return; }
      close(value);
    });
    overlay.addEventListener("click", event => { if (event.target === overlay) close(null); });
    document.addEventListener("keydown", onKey);
    setTimeout(() => { field?.focus(); field?.select?.(); }, 30);
  });
  AF.askText = askText;
  const role = () => currentSession?.role || "";
  const isStaff = () => ["AD", "COACH", "NURSE", "SUPERVISOR"].includes(role());
  const isAd = () => role() === "AD";
  const canManage = teamId => {
    if (isAd()) return true;
    return typeof canStaffManageTeam === "function" && canStaffManageTeam(currentSession, teamId);
  };
  const supabaseUrl = () => state?.supabaseConfig?.url || SUPABASE_DEFAULT.url;
  const publicStorageUrl = (bucket, path) => `${supabaseUrl()}/storage/v1/object/public/${bucket}/${String(path || "").split("/").map(encodeURIComponent).join("/")}`;
  const publicPhotoUrl = path => publicStorageUrl("photo-submissions", path);
  const formatDate = value => {
    if (!value) return "";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  const formatDateTime = value => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };

  const afState = {
    initialized: false,
    preferences: { notification_preferences: {}, attendance_lock: true, ui_preferences: {} },
    notifications: [],
    notificationsOpen: false,
    dashboardNotificationsOpen: false,
    notificationOutsideClickBound: false,
    parentDashboard: null,
    parentDashboardUserId: "",
    liveGames: [],
    liveLoadedAt: 0,
    volunteerEvents: [],
    photoSubmissions: [],
    alumniHonors: [],
    awards: [],
    featureGrants: [],
    featureGrantsLoaded: false,
    attendanceSession: null,
    attendanceSessionData: null,
    attendanceKioskActive: false,
    attendanceLockActive: false,
    attendanceHiddenAt: 0,
    attendanceExitPromptOpen: false,
    attendanceKioskStorageKey: "christwood_attendance_kiosk_v1",
    attendanceCrossTabKey: "christwood_attendance_kiosk_active_v1",
    attendanceKioskTabKey: "christwood_attendance_kiosk_tab_v1",
    attendanceRestoreInFlight: false,
    offlineQueueKey: "christwood_attendance_queue_v1",
    liveScoreQueueKey: "christwood_live_score_queue_v1",
    notificationFilter: "all"
  };
  AF.state = afState;
  let kioskHeartbeatTimer = null;
  let kioskRestoreRetryTimer = null;
  let attendanceCheckinPollTimer = null;

  function loadPreferences() {
    if (!supabaseClient || !currentSession) return Promise.resolve(afState.preferences);
    return supabaseClient.from("csw_user_preferences")
      .select("notification_preferences, attendance_lock, ui_preferences")
      .eq("user_id", currentSession.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          afState.preferences = {
            notification_preferences: data.notification_preferences || {},
            attendance_lock: data.attendance_lock !== false,
            ui_preferences: data.ui_preferences || {}
          };
          window.WorkspacePreferences?.applyRemote?.(afState.preferences.ui_preferences);
        }
        return afState.preferences;
      })
      .catch(() => afState.preferences);
  }
  AF.loadPreferences = loadPreferences;

  async function savePreferences(patch) {
    if (!currentSession) {
      toast("Sign in to save your settings.", "error");
      return false;
    }
    if (!supabaseClient) {
      toast("Cloud sync is unavailable. Settings are saved on this device.", "error");
      return false;
    }
    afState.preferences = { ...afState.preferences, ...patch };
    const { error } = await supabaseClient.from("csw_user_preferences").upsert({
      user_id: currentSession.id,
      notification_preferences: afState.preferences.notification_preferences || {},
      attendance_lock: afState.preferences.attendance_lock !== false,
      ui_preferences: afState.preferences.ui_preferences || {},
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (error) {
      toast("Could not save settings: " + error.message, "error");
      return false;
    }
    return true;
  }
  AF.savePreferences = savePreferences;

  const featureTools = window.FeatureAccessTools;
  AF.featureCatalog = featureTools?.CATALOG || [];

  async function loadFeatureAccess(force = false) {
    if (!force && afState.featureGrantsLoaded) return afState.featureGrants;
    afState.featureGrantsLoaded = true;
    if (!supabaseClient || !currentSession) {
      afState.featureGrants = [];
      return afState.featureGrants;
    }
    let { data, error } = await supabaseClient
      .from("csw_feature_access")
      .select("feature_key, access_level, team_id, expires_at")
      .eq("user_id", currentSession.id);
    if (error && /expires_at/i.test(error.message || "")) {
      ({ data, error } = await supabaseClient
        .from("csw_feature_access")
        .select("feature_key, access_level, team_id")
        .eq("user_id", currentSession.id));
    }
    if (error) {
      console.warn("Could not load feature access:", error.message);
      afState.featureGrants = [];
      return afState.featureGrants;
    }
    afState.featureGrants = data || [];
    return afState.featureGrants;
  }
  AF.loadFeatureAccess = loadFeatureAccess;

  function featureLevel(feature, teamId = "") {
    if (!featureTools) return "";
    return featureTools.levelFor({
      role: currentSession?.role || "",
      grants: afState.featureGrants,
      feature,
      teamId
    });
  }
  AF.featureLevel = featureLevel;
  AF.canUseFeature = (feature, teamId = "") => featureLevel(feature, teamId) !== "";

  async function submitAccessRequest(feature, action, teamId, summary, payload = {}) {
    if (!supabaseClient || !currentSession) return null;
    const { data, error } = await supabaseClient.rpc("submit_csw_access_request", {
      p_feature_key: feature,
      p_action: action,
      p_team_id: teamId || null,
      p_summary: summary,
      p_payload: payload
    });
    if (error) {
      toast("Could not send this for review: " + error.message, "error");
      return null;
    }
    return data;
  }
  AF.submitAccessRequest = submitAccessRequest;

  async function guardFeatureAction(feature, teamId, action, summary, payload = {}) {
    const level = featureLevel(feature, teamId);
    if (level === "full") return false;
    if (level === "limited") {
      const id = await submitAccessRequest(feature, action, teamId, summary, payload);
      if (id) toast("Sent for review. An AD or coach must approve it before it takes effect.", "info");
      return true;
    }
    toast("You do not have access to this feature.", "error");
    return true;
  }
  AF.guardFeatureAction = guardFeatureAction;

  async function loadNotifications() {
    if (!supabaseClient || !currentSession) {
      afState.notifications = [];
      renderNotificationBell();
      return;
    }
    const { data, error } = await supabaseClient.from("csw_user_notifications")
      .select("id, kind, title, body, link, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) {
      console.warn("Could not load notifications:", error.message);
      return;
    }
    afState.notifications = data || [];
    renderNotificationBell();
  }
  AF.loadNotifications = loadNotifications;

  function notificationItemHtml(item) {
    return `<button type="button" onclick="AdvancedFeatures.openNotification('${esc(item.id)}')" class="w-full text-left py-2.5 hover:bg-slate-50 px-1 ${item.read_at ? "opacity-70" : ""}">
      <div class="flex items-start gap-2">
        <span class="mt-1 w-2 h-2 rounded-full ${item.read_at ? "bg-slate-300" : "bg-red-500"} shrink-0"></span>
        <div>
          <div class="text-xs font-bold text-slate-900">${esc(item.title)}</div>
          <div class="text-[11px] text-slate-600 mt-0.5">${esc(item.body || "")}</div>
          <div class="text-[10px] text-slate-400 mt-1">${esc(formatDateTime(item.created_at))}</div>
        </div>
      </div>
    </button>`;
  }

  function notificationKindGroup(kind) {
    const value = String(kind || "").toLowerCase();
    if (["schedule", "schedule_change", "game_schedule", "facility_booking", "facility"].includes(value)) return "schedule";
    if (["score", "scores", "game_score"].includes(value)) return "scores";
    if (["chat", "team_chat"].includes(value)) return "chat";
    if (["form_submission", "page_form_submission"].includes(value)) return "forms";
    if (["volunteer_signup", "volunteer_reminder", "game_volunteer"].includes(value)) return "volunteers";
    if (["photo_submission"].includes(value)) return "photos";
    if (["award"].includes(value)) return "awards";
    if (["inbox", "in_app_email", "announcement_email"].includes(value)) return "inbox";
    if (["announcement", "announcements"].includes(value)) return "announcements";
    return "other";
  }

  function filteredNotifications() {
    const filter = afState.notificationFilter || "all";
    if (filter === "all") return afState.notifications;
    return afState.notifications.filter(item => notificationKindGroup(item.kind) === filter);
  }

  function notificationFilterOptions() {
    return [
      ["all", "All"],
      ["schedule", "Schedule"],
      ["scores", "Scores"],
      ["chat", "Chat"],
      ["forms", "Forms"],
      ["volunteers", "Volunteers"],
      ["photos", "Photos"],
      ["awards", "Awards"],
      ["inbox", "Inbox"],
      ["announcements", "News"]
    ];
  }

  function notificationFilterHtml() {
    return `<select onchange="AdvancedFeatures.setNotificationFilter(this.value)" aria-label="Filter notifications" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-600">
      ${notificationFilterOptions().map(([value, label]) => `<option value="${value}" ${afState.notificationFilter === value ? "selected" : ""}>${label}</option>`).join("")}
    </select>`;
  }

  function notificationListHtml(emptyText) {
    const items = filteredNotifications();
    return items.length
      ? items.map(notificationItemHtml).join("")
      : `<p class="text-xs text-slate-500 py-4 text-center">${esc(emptyText)}</p>`;
  }

  AF.setNotificationFilter = function (value) {
    afState.notificationFilter = value || "all";
    renderNotificationBell();
  };

  function ensureDashboardNotificationHost(container, hostId) {
    let host = $(hostId);
    if (!host) {
      host = document.createElement("div");
      host.id = hostId;
    }
    if (host.parentElement !== container) container.prepend(host);
    return host;
  }

  function renderDashboardNotifications() {
    const hosts = [
      ["admin-panel-dashboard", "admin-dashboard-notifications"],
      ["student-dashboard-content", "student-dashboard-notifications"],
      ["parent-dashboard-content", "parent-dashboard-notifications"]
    ];
    hosts.forEach(([containerId, hostId]) => {
      const container = $(containerId);
      if (!container) return;
      const host = ensureDashboardNotificationHost(container, hostId);
      if (!currentSession) {
        host.innerHTML = "";
        host.classList.add("hidden");
        return;
      }
      host.classList.remove("hidden");
      const unread = afState.notifications.filter(item => !item.read_at).length;
      const open = Boolean(afState.dashboardNotificationsOpen);
      host.innerHTML = `
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onclick="AdvancedFeatures.toggleDashboardNotifications()" class="flex items-center gap-2 text-left">
              <span class="font-display text-lg font-bold text-christwood-blue uppercase">Notifications</span>
              ${unread ? `<span class="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold">${unread}</span>` : ""}
              <span class="text-[11px] font-bold text-christwood-royal">${open ? "Hide" : "Show"}</span>
            </button>
            <div class="flex flex-wrap items-center gap-2">
              ${notificationFilterHtml()}
              ${afState.notifications.length ? `<button type="button" onclick="AdvancedFeatures.markAllNotificationsRead()" class="text-[11px] font-bold text-christwood-royal hover:underline">Mark all read</button>` : ""}
              ${afState.notifications.length ? `<button type="button" onclick="AdvancedFeatures.clearAllNotifications()" class="text-[11px] font-bold text-rose-600 hover:underline">Clear all</button>` : ""}
            </div>
          </div>
          <div class="${open ? "mt-3 pt-3 border-t border-slate-100 max-h-72 overflow-y-auto divide-y divide-slate-100" : "hidden"}">
            ${notificationListHtml("No notifications yet.")}
          </div>
        </div>`;
    });
  }
  AF.renderDashboardNotifications = renderDashboardNotifications;

  function renderNotificationBell() {
    renderDashboardNotifications();
    const button = $("btn-notifications");
    if (!button) return;
    const unread = afState.notifications.filter(item => !item.read_at).length;
    button.classList.toggle("hidden", !currentSession);
    button.innerHTML = `🔔 Notifications${unread ? ` <span class="ml-1 px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold">${unread}</span>` : ""}`;
    const panel = $("notification-panel");
    if (!panel) return;
    if (!afState.notificationsOpen) {
      panel.classList.add("hidden");
      return;
    }
    panel.classList.remove("hidden");
    panel.innerHTML = `
      <div class="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
        <span class="font-bold text-christwood-blue text-sm">Notifications</span>
        <div class="flex flex-wrap items-center gap-2">
          ${notificationFilterHtml()}
          ${afState.notifications.length ? `<button type="button" onclick="AdvancedFeatures.markAllNotificationsRead()" class="text-[11px] font-bold text-christwood-royal hover:underline">Mark all read</button>` : ""}
          ${afState.notifications.length ? `<button type="button" onclick="AdvancedFeatures.clearAllNotifications()" class="text-[11px] font-bold text-rose-600 hover:underline">Clear all</button>` : ""}
          <button type="button" onclick="AdvancedFeatures.toggleNotifications()" aria-label="Close notifications" class="text-slate-400 hover:text-slate-700 text-lg leading-none">&times;</button>
        </div>
      </div>
      <div class="max-h-80 overflow-y-auto divide-y divide-slate-100">
        ${notificationListHtml("No notifications yet.")}
      </div>`;
  }
  AF.renderNotificationBell = renderNotificationBell;

  AF.resetNotifications = function () {
    afState.notifications = [];
    afState.notificationsOpen = false;
    afState.dashboardNotificationsOpen = false;
    renderNotificationBell();
  };

  function handleNotificationOutsideClick(event) {
    if (!afState.notificationsOpen) return;
    const panel = $("notification-panel");
    const button = $("btn-notifications");
    if (panel?.contains(event.target) || button?.contains(event.target)) return;
    afState.notificationsOpen = false;
    renderNotificationBell();
  }

  AF.toggleNotifications = function () {
    afState.notificationsOpen = !afState.notificationsOpen;
    renderNotificationBell();
    if (afState.notificationsOpen) loadNotifications();
  };

  AF.toggleDashboardNotifications = function () {
    afState.dashboardNotificationsOpen = !afState.dashboardNotificationsOpen;
    renderDashboardNotifications();
  };

  AF.markAllNotificationsRead = async function () {
    if (!supabaseClient || !currentSession) return;
    const ids = afState.notifications.filter(item => !item.read_at).map(item => item.id);
    if (ids.length) {
      await supabaseClient.from("csw_user_notifications")
        .update({ read_at: new Date().toISOString() })
        .in("id", ids);
    }
    await loadNotifications();
  };

  AF.clearAllNotifications = async function () {
    if (!supabaseClient || !currentSession) return;
    const confirmed = await confirmDialog({
      title: "Clear all notifications?",
      message: "Delete every in-app notification for this account? This cannot be undone.",
      confirmLabel: "Clear All",
      tone: "warning"
    });
    if (!confirmed) return;
    const { data, error } = await supabaseClient.rpc("clear_csw_user_notifications");
    if (error) {
      toast("Could not clear notifications: " + error.message, "error");
      return;
    }
    afState.notifications = [];
    afState.notificationsOpen = false;
    renderNotificationBell();
    toast(`${data || 0} notification(s) cleared.`, "success");
  };

  function openStaffNotificationTab(tab) {
    if (typeof openAdminWorkspace === "function") {
      openAdminWorkspace(tab);
      return;
    }
    if (typeof switchMainView === "function") switchMainView("admin");
    if (typeof switchAdminTab === "function") switchAdminTab(tab);
  }

  function scrollToNotificationTarget(id) {
    if (!id) return;
    if (typeof switchMainView === "function") switchMainView("public");
    window.setTimeout(() => {
      if (typeof scrollToSection === "function") scrollToSection(id);
      else document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  }

  function navigateNotificationLink(link) {
    const raw = String(link || "").trim();
    if (!raw) return;
    if (/^https?:\/\//i.test(raw)) {
      window.location.href = raw;
      return;
    }
    let url;
    try {
      url = new URL(raw, window.location.href);
    } catch {
      return;
    }
    if (url.origin !== window.location.origin) {
      window.location.href = url.href;
      return;
    }
    if (url.hash) {
      scrollToNotificationTarget(decodeURIComponent(url.hash.slice(1)));
      return;
    }
    const push = url.searchParams.get("push");
    if (push) {
      if (typeof handlePushAction === "function") handlePushAction(push, url.searchParams.get("channel") || "");
      else scrollToNotificationTarget(push === "news" ? "announcements-section" : "schedules-section");
      return;
    }
    const chat = url.searchParams.get("chat") || url.searchParams.get("channel");
    if (chat) {
      if (typeof openChannelFromNotification === "function") openChannelFromNotification(chat);
      else if (typeof switchMainView === "function") switchMainView("chat");
      return;
    }
    const game = url.searchParams.get("game");
    if (game) {
      if (isStaff()) {
        openStaffNotificationTab("games");
        window.setTimeout(() => {
          if (typeof openEditGame === "function") openEditGame(game);
        }, 160);
      } else {
        scrollToNotificationTarget("schedules-section");
      }
      return;
    }
    if (isStaff() && url.searchParams.has("form")) return openStaffNotificationTab("forms");
    if (isStaff() && url.searchParams.has("volunteer")) return openStaffNotificationTab("volunteers");
    if (isStaff() && url.searchParams.has("photo")) return openStaffNotificationTab("photos");
    if (isStaff() && (url.searchParams.has("travel") || url.searchParams.has("bus"))) return openStaffNotificationTab("gameday");
    if (isStaff() && url.searchParams.has("equipment")) return openStaffNotificationTab("sportpages");
    if (isStaff() && url.searchParams.has("facility")) return openStaffNotificationTab("facilities");
    if (isStaff() && url.searchParams.has("award")) return openStaffNotificationTab("awards");
    if (isStaff() && url.searchParams.has("page")) return openStaffNotificationTab("pages");
  }
  AF.navigateNotificationLink = navigateNotificationLink;

  AF.openNotification = async function (id) {
    const item = afState.notifications.find(notification => notification.id === id);
    if (!item) return;
    if (!item.read_at && supabaseClient) {
      await supabaseClient.from("csw_user_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id);
      item.read_at = new Date().toISOString();
    }
    afState.notificationsOpen = false;
    renderNotificationBell();
    navigateNotificationLink(item.link);
  };

  function injectShell() {
    const utility = $("btn-open-student-login")?.parentElement;
    if (utility && !$("btn-open-parent-login")) {
      const parentButton = document.createElement("button");
      parentButton.id = "btn-open-parent-login";
      parentButton.type = "button";
      parentButton.className = "text-sky-300 hover:text-white font-semibold transition flex items-center gap-1";
      parentButton.innerHTML = `<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"/></svg><span>Parent Login</span>`;
      parentButton.onclick = AF.openParentLoginModal;
      if (currentSession) parentButton.classList.add("hidden");
      utility.insertBefore(parentButton, $("student-nav-divider"));
    }
    if (utility && !$("btn-notifications")) {
      const bell = document.createElement("button");
      bell.id = "btn-notifications";
      bell.type = "button";
      bell.className = "hidden max-sm:hidden text-sky-300 hover:text-white font-semibold transition";
      bell.onclick = AF.toggleNotifications;
      utility.insertBefore(bell, $("btn-push-alerts"));
    }

    if (!$("notification-panel")) {
      document.body.insertAdjacentHTML("beforeend", `
        <div id="notification-panel" class="hidden fixed right-4 top-20 z-[90] w-[22rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl"></div>
      `);
    }

    if (!$("parent-login-modal")) {
      document.body.insertAdjacentHTML("beforeend", `
        <div id="parent-login-modal" class="hidden fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div class="flex items-start justify-between gap-3">
              <div>
                <span class="text-xs font-bold uppercase tracking-wider text-christwood-royal">Family Access</span>
                <h2 class="font-display text-2xl font-bold text-christwood-blue uppercase">Parent / Guardian Login</h2>
                <p class="text-xs text-slate-500 mt-1">View your child's teams, schedules, forms, and attendance.</p>
              </div>
              <button type="button" onclick="document.getElementById('parent-login-modal').classList.add('hidden')" class="text-slate-400 hover:text-slate-700 text-xl leading-none" aria-label="Close">&times;</button>
            </div>
            <form onsubmit="AdvancedFeatures.handleParentLogin(event)" class="space-y-3 mt-5">
              <label class="block text-xs font-bold uppercase text-slate-600">Email
                <input id="parent-login-email" type="email" required autocomplete="email" class="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
              </label>
              <label class="block text-xs font-bold uppercase text-slate-600">Password
                <input id="parent-login-password" type="password" required autocomplete="current-password" class="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
              </label>
              <button type="submit" class="w-full px-4 py-3 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white font-bold text-sm">Sign In</button>
              <p class="text-[11px] text-slate-500">Parent accounts are created by the Athletic Director. Contact the school office if you need access.</p>
            </form>
          </div>
        </div>
      `);
    }

    if (!$("parent-portal-view")) {
      const studentView = $("student-portal-view");
      if (studentView) {
        studentView.insertAdjacentHTML("afterend", `
          <section id="parent-portal-view" class="hidden max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-8 border-b border-slate-200">
              <div>
                <div class="flex items-center gap-2">
                  <span class="px-2.5 py-0.5 rounded-md text-xs font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800">Parent / Guardian</span>
                  <span id="parent-portal-email" class="text-xs text-slate-500 font-medium"></span>
                </div>
                <h1 class="font-display text-3xl sm:text-4xl font-bold text-christwood-blue uppercase mt-1">My Family's Athletics</h1>
              </div>
              <button onclick="switchMainView('public')" class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold transition">← Public Portal</button>
            </div>
            <div id="parent-dashboard-content" class="space-y-8"><p class="text-sm text-slate-500">Loading family dashboard...</p></div>
          </section>
        `);
      }
    }

    if (!$("attendance-checkin-view")) {
      document.body.insertAdjacentHTML("beforeend", `
        <section id="attendance-checkin-view" class="hidden min-h-screen bg-slate-50 py-8 px-4">
          <div class="max-w-xl mx-auto space-y-4">
            <div class="text-center">
              <div class="text-xs font-bold uppercase tracking-wider text-christwood-royal">Christwood Athletics</div>
              <h1 class="font-display text-3xl font-bold text-christwood-blue uppercase mt-1">Attendance Check-In</h1>
              <p id="attendance-checkin-message" class="text-sm text-slate-600 mt-1">Checking the session...</p>
            </div>
            <div id="attendance-checkin-content" class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm"></div>
            <div class="text-center">
              <button type="button" onclick="AdvancedFeatures.leaveAttendanceLink()" class="text-xs font-bold text-christwood-blue underline underline-offset-2">Back to portal</button>
            </div>
          </div>
        </section>
      `);
    }
    if (!afState.notificationOutsideClickBound) {
      document.addEventListener("click", handleNotificationOutsideClick);
      document.addEventListener("keydown", event => {
        if (event.key === "Escape" && afState.notificationsOpen) {
          afState.notificationsOpen = false;
          renderNotificationBell();
        }
      });
      afState.notificationOutsideClickBound = true;
    }
    if (currentSession && typeof updateAuthUI === "function") updateAuthUI();
  }

  function injectPublicSections() {
    const schedules = $("schedules-section");
    if (schedules && !$("live-section")) {
      schedules.insertAdjacentHTML("beforebegin", `
        <section id="live-section" class="hidden max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
          <div class="rounded-2xl bg-christwood-navy text-white p-5 sm:p-6 shadow-xl border border-slate-700">
            <div class="flex items-center justify-between gap-3">
              <div class="flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse"></span>
                <h2 class="font-display text-xl font-bold uppercase tracking-wide">Live Now</h2>
              </div>
              <span class="text-xs text-sky-200">Game-day updates</span>
            </div>
            <div id="live-games-list" class="mt-4 grid sm:grid-cols-2 gap-3"></div>
          </div>
        </section>
      `);
    }

    const calendar = $("calendar-section");
    if (calendar && !$("calendar-tools-card")) {
      calendar.insertAdjacentHTML("beforeend", `
        <div id="calendar-tools-card" class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-8">
          <div class="rounded-2xl border border-sky-200 bg-sky-50 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">Subscribe to the Calendar</h3>
              <p class="text-xs text-slate-600 mt-1 max-w-2xl">Add all Christwood contests and practices to Google Calendar, Apple Calendar, or Outlook. The feed updates when the schedule changes.</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" onclick="AdvancedFeatures.downloadCalendarIcs()" class="px-4 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">Download .ICS</button>
              <button type="button" onclick="AdvancedFeatures.copyCalendarFeedUrl()" class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-bold">Copy Subscribe URL</button>
            </div>
          </div>
        </div>
      `);
    }

    const records = $("records-section");
    if (records && !$("honors-section")) {
      records.insertAdjacentHTML("afterend", `
        <section id="honors-section" class="scroll-mt-24 py-14 sm:py-20 bg-gradient-to-br from-christwood-navy via-slate-900 to-christwood-blue text-white border-y border-amber-300/30">
          <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div class="max-w-3xl mb-8">
              <div class="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-300/10 px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.2em] text-amber-200">
                <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M8 4h8v5a4 4 0 11-8 0V4z"/><path stroke-linecap="round" stroke-linejoin="round" d="M8 6H5v2a3 3 0 003 3m8-5h3v2a3 3 0 01-3 3M12 13v4m-4 4h8m-6-4h4"/></svg>
                Legacy
              </div>
              <h2 class="font-display text-3xl sm:text-4xl lg:text-5xl font-bold uppercase mt-3">Christwood Hall of Fame</h2>
              <p class="text-sm sm:text-base text-slate-200 mt-2">Student awards, alumni honors, and the moments that built Christwood Athletics.</p>
            </div>
            <div id="honors-list" class="space-y-8"></div>
          </div>
        </section>
      `);
    }

    const publicView = $("public-view");
    if (publicView && !$("volunteer-section")) {
      publicView.insertAdjacentHTML("beforeend", `
        <section id="volunteer-section" class="py-12 sm:py-16 bg-white border-t border-slate-200">
          <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div class="flex items-end justify-between gap-4 mb-5">
              <div>
                <span class="text-xs font-bold uppercase tracking-wider text-christwood-royal">Families</span>
                <h2 class="font-display text-2xl sm:text-3xl font-bold text-christwood-blue uppercase">Volunteer &amp; Transport</h2>
                <p class="text-sm text-slate-600 mt-1">Sign up for snacks, gate duty, carpool, or travel support.</p>
              </div>
            </div>
            <div id="volunteer-events-list" class="grid md:grid-cols-2 gap-4"></div>
          </div>
        </section>

        <section id="photo-submissions-section" class="py-12 sm:py-16 bg-slate-50 border-t border-slate-200">
          <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div class="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-5">
              <div>
                <span class="text-xs font-bold uppercase tracking-wider text-christwood-royal">Game Day</span>
                <h2 class="font-display text-2xl sm:text-3xl font-bold text-christwood-blue uppercase">Family Photos</h2>
                <p class="text-sm text-slate-600 mt-1">Share a photo from a game or practice. The Athletics office reviews every upload before it appears.</p>
              </div>
              <form onsubmit="AdvancedFeatures.handlePhotoSubmission(event)" class="flex flex-wrap items-end gap-2 bg-white border border-slate-200 rounded-2xl p-3">
                <label class="text-[11px] font-bold uppercase text-slate-600">Sport
                  <select id="photo-submission-team" required class="block mt-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"></select>
                </label>
                <label class="text-[11px] font-bold uppercase text-slate-600">Photo
                  <input id="photo-submission-file" type="file" accept="image/*,video/mp4,video/quicktime" required class="block mt-1 text-xs" />
                </label>
                <label class="text-[11px] font-bold uppercase text-slate-600">Caption
                  <input id="photo-submission-caption" maxlength="500" class="block mt-1 px-3 py-2 rounded-xl border border-slate-300 text-xs" placeholder="Optional caption" />
                </label>
                <label class="text-[11px] font-bold uppercase text-slate-600">Tag athletes
                  <input id="photo-submission-athletes" maxlength="1000" class="block mt-1 px-3 py-2 rounded-xl border border-slate-300 text-xs" placeholder="Emails, comma separated" />
                </label>
                <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Submit for Review</button>
              </form>
            </div>
            <div id="approved-photos-list" class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3"></div>
          </div>
        </section>

      `);
    }
  }

  function fillTeamSelect(select, includeAll = false) {
    if (!select) return;
    const teams = state?.teams || [];
    select.innerHTML = `${includeAll ? `<option value="">All sports</option>` : ""}${teams.map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}`;
  }

  AF.init = async function () {
    if (afState.initialized) return;
    afState.initialized = true;
    injectShell();
    injectPublicSections();
    if (typeof AF.injectAdminTabs === "function") AF.injectAdminTabs();
    fillTeamSelect($("photo-submission-team"));
    if (!$("public-view")?.classList.contains("hidden")) {
      loadLiveGames();
      loadPublicExtras(true);
    }
    if (currentSession) {
      await loadPreferences();
      await loadFeatureAccess(true);
      await loadNotifications();
      AF.renderAll();
    }
    window.addEventListener("hashchange", routeAttendanceCheckin);
    if (readKioskStorage(afState.attendanceKioskStorageKey)) {
      showAttendanceRestoreOverlay();
    }
    restoreAttendanceKiosk().catch(() => {});
    routeAttendanceCheckin();
    setInterval(() => {
      if (currentSession && document.visibilityState === "visible") loadNotifications();
    }, 60 * 1000);
    setInterval(() => {
      if (document.visibilityState === "visible" && !$("live-section")?.classList.contains("hidden")) loadLiveGames();
    }, 30 * 1000);
    document.addEventListener("visibilitychange", () => {
      if (!afState.attendanceLockActive) return;
      if (document.hidden) {
        afState.attendanceHiddenAt = Date.now();
      } else if (afState.attendanceHiddenAt) {
        afState.attendanceHiddenAt = 0;
        if (afState.attendanceKioskActive) {
          showAttendanceLockScreen();
        } else {
          toast("Attendance mode is still locked. Enter the coach/AD password to exit.", "info");
        }
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden || afState.attendanceKioskActive) return;
      if (location.hash.startsWith("#attendance=")) routeAttendanceCheckin();
    });
    document.addEventListener("fullscreenchange", () => {
      if (!afState.attendanceLockActive) return;
      if (!document.fullscreenElement) {
        showAttendanceLockScreen();
        toast("Full screen exited. Enter the coach/AD password to resume.", "info");
      }
    });
    window.addEventListener("storage", event => {
      if (event.key === afState.attendanceCrossTabKey) checkCrossTabLock();
    });
    setInterval(checkCrossTabLock, 10000);
    checkCrossTabLock();
    window.addEventListener("beforeunload", event => {
      if (!afState.attendanceLockActive) return;
      event.preventDefault();
      event.returnValue = "";
    });
    window.addEventListener("online", flushAttendanceQueue);
  };

  let liveGamesLoadedAt = 0;
  async function loadLiveGames(force = false) {
    if (!supabaseClient) return;
    if (!force && Date.now() - liveGamesLoadedAt < 15_000) return;
    liveGamesLoadedAt = Date.now();
    const { data, error } = await supabaseClient.from("csw_live_games")
      .select("game_id, team_id, home_score, away_score, period, clock, note, updated_at")
      .eq("is_live", true)
      .order("updated_at", { ascending: false })
      .limit(12);
    if (error) {
      console.warn("Could not load live games:", error.message);
      return;
    }
    afState.liveGames = data || [];
    renderLiveGames();
  }
  AF.loadLiveGames = loadLiveGames;

  function renderLiveGames() {
    const section = $("live-section");
    const list = $("live-games-list");
    if (!section || !list) return;
    if (!afState.liveGames.length) {
      section.classList.add("hidden");
      return;
    }
    section.classList.remove("hidden");
    list.innerHTML = afState.liveGames.map(game => {
      const team = (state.teams || []).find(item => item.id === game.team_id);
      const contest = (state.games || []).find(item => String(item.id) === String(game.game_id));
      return `
        <div class="rounded-xl bg-white/10 border border-white/15 p-4">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] font-extrabold uppercase tracking-wider text-red-200">● Live</span>
            <span class="text-[11px] text-sky-200">${esc(game.period || "In progress")}${game.clock ? ` · ${esc(game.clock)}` : ""}</span>
          </div>
          <div class="mt-2 text-sm font-bold text-white">${esc(team?.name || "Christwood")}</div>
          <div class="text-xs text-slate-300">${contest ? `${contest.homeAway === "Away" ? "@" : "vs"} ${esc(contest.opponent)}` : "Contest"}</div>
          <div class="mt-3 flex items-center justify-between">
            <div class="font-display text-3xl font-bold">${Number(game.home_score) || 0}</div>
            <div class="text-xs uppercase tracking-wider text-slate-300">Score</div>
            <div class="font-display text-3xl font-bold">${Number(game.away_score) || 0}</div>
          </div>
          ${game.note ? `<div class="mt-2 text-[11px] text-sky-100">${esc(game.note)}</div>` : ""}
        </div>`;
    }).join("");
  }
  AF.renderLiveGames = renderLiveGames;

  let publicExtrasLoadedAt = 0;
  async function loadPublicExtras(force = false) {
    if (!supabaseClient) return;
    if (!force && Date.now() - publicExtrasLoadedAt < 60_000) return;
    publicExtrasLoadedAt = Date.now();
    const [eventsResult, photosResult, honorsResult, awardsResult] = await Promise.all([
      supabaseClient.from("csw_volunteer_events")
        .select("id, team_id, title, event_date, location, roles, notes")
        .gte("event_date", new Date().toISOString().slice(0, 10))
        .order("event_date", { ascending: true })
        .limit(20),
      supabaseClient.from("csw_photo_submissions")
        .select("id, team_id, storage_path, caption, media_type, album, created_at")
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(48),
      supabaseClient.from("csw_alumni_honors")
        .select("id, name, graduation_year, sport, honor, bio, photo_url")
        .order("graduation_year", { ascending: false })
        .limit(24),
      supabaseClient.from("csw_awards")
        .select("id, team_id, student_name, award, season, award_year, certificate_path, certificate_file_name, certificate_mime")
        .order("award_year", { ascending: false })
        .limit(40)
    ]);
    afState.volunteerEvents = eventsResult.data || [];
    afState.photoSubmissions = photosResult.data || [];
    afState.alumniHonors = honorsResult.data || [];
    afState.awards = awardsResult.data || [];
    renderVolunteerEvents();
    renderApprovedPhotos();
    renderHonors();
  }
  AF.loadPublicExtras = loadPublicExtras;

  function renderVolunteerEvents() {
    const list = $("volunteer-events-list");
    if (!list) return;
    if (!afState.volunteerEvents.length) {
      list.innerHTML = `<p class="text-sm text-slate-500">No volunteer events are posted right now. Check back soon.</p>`;
      return;
    }
    list.innerHTML = afState.volunteerEvents.map(event => {
      const team = (state.teams || []).find(item => item.id === event.team_id);
      const roles = Array.isArray(event.roles) ? event.roles.filter(Boolean) : [];
      return `
        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div class="flex items-start justify-between gap-3">
            <div>
              <span class="text-[10px] font-extrabold uppercase tracking-wider text-christwood-royal">${esc(team?.name || "Athletics")}</span>
              <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mt-1">${esc(event.title)}</h3>
              <p class="text-xs text-slate-500 mt-1">${esc(formatDate(event.event_date))}${event.location ? ` · ${esc(event.location)}` : ""}</p>
            </div>
          </div>
          ${event.notes ? `<p class="text-xs text-slate-600 mt-3">${esc(event.notes)}</p>` : ""}
          <form onsubmit="AdvancedFeatures.submitVolunteerSignup(event, '${esc(event.id)}')" class="grid sm:grid-cols-2 gap-2 mt-4">
            <input name="name" required maxlength="160" placeholder="Your name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="email" type="email" required maxlength="320" placeholder="Email" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="phone" maxlength="100" placeholder="Phone (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="role" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">
              <option value="">Choose a role</option>
              ${roles.map(roleName => `<option value="${esc(roleName)}">${esc(roleName)}</option>`).join("")}
            </select>
            <input name="notes" maxlength="1000" placeholder="Notes (optional)" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <button type="submit" class="sm:col-span-2 px-4 py-2.5 rounded-xl bg-christwood-blue text-white text-xs font-bold">Sign Up</button>
          </form>
        </div>`;
    }).join("");
  }

  AF.submitVolunteerSignup = async function (event, eventId) {
    event.preventDefault();
    if (!supabaseClient) return toast("The portal is not connected right now.", "error");
    const form = event.target;
    const volunteerEvent = afState.volunteerEvents.find(item => item.id === eventId);
    if (!volunteerEvent) return toast("This volunteer event is no longer available.", "error");
    const signupId = crypto.randomUUID();
    const payload = {
      id: signupId,
      event_id: eventId,
      team_id: volunteerEvent.team_id,
      name: form.elements.name.value.trim(),
      email: form.elements.email.value.trim().toLowerCase(),
      phone: form.elements.phone.value.trim(),
      role: form.elements.role.value,
      notes: form.elements.notes?.value.trim() || "",
      availability: form.elements.availability?.value.trim().slice(0, 500) || "",
      status: "pending"
    };
    const { error } = await supabaseClient.from("csw_volunteer_signups").insert(payload);
    if (error) return toast("Could not sign up: " + error.message, "error");
    if (typeof sendSubmissionPush === "function") {
      void sendSubmissionPush("volunteer", signupId);
    }
    form.reset();
    toast("Thanks! The Athletics office will confirm your volunteer spot.", "success");
  };

  function renderApprovedPhotos() {
    const list = $("approved-photos-list");
    if (!list) return;
    if (!afState.photoSubmissions.length) {
      list.innerHTML = `<p class="text-sm text-slate-500">Approved family photos will appear here.</p>`;
      return;
    }
    const groups = new Map();
    afState.photoSubmissions.forEach(photo => {
      const key = String(photo.album || "").trim() || "Recent Photos";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(photo);
    });
    list.innerHTML = [...groups.entries()].map(([album, photos]) => `
      <div class="col-span-full flex items-center gap-3 pt-2">
        <h3 class="font-display text-lg font-bold text-christwood-blue uppercase">${esc(album)}</h3>
        <span class="text-[10px] font-bold uppercase text-slate-500">${photos.length} photo${photos.length === 1 ? "" : "s"}</span>
      </div>
      ${photos.map(photo => {
        const team = (state.teams || []).find(item => item.id === photo.team_id);
        const url = publicPhotoUrl(photo.storage_path);
        return `
          <figure class="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-sm">
            ${photo.media_type === "video"
              ? `<video src="${esc(url)}" controls preload="metadata" class="w-full h-40 object-cover bg-slate-900"></video>`
              : `<img src="${esc(url)}" alt="${esc(photo.caption || "Christwood athletics photo")}" loading="lazy" class="w-full h-40 object-cover" />`}
            <figcaption class="p-3">
              <div class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">${esc(team?.name || "Athletics")}</div>
              ${photo.caption ? `<div class="text-xs text-slate-700 mt-1">${esc(photo.caption)}</div>` : ""}
            </figcaption>
          </figure>`;
      }).join("")}
    `).join("");
  }

  AF.handlePhotoSubmission = async function (event) {
    event.preventDefault();
    if (!supabaseClient) return toast("The portal is not connected right now.", "error");
    const teamId = $("photo-submission-team")?.value;
    const file = $("photo-submission-file")?.files?.[0];
    if (!teamId || !file) return toast("Choose a sport and a photo or video.", "error");
    if (file.size > 25 * 1024 * 1024) return toast("Choose a file smaller than 25 MB.", "error");
    const publishNow = isStaff() && canManage(teamId) && featureLevel("photos_review", teamId) === "full";
    const extension = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6);
    const path = `${teamId}/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${extension}`;
    const upload = await supabaseClient.storage.from("photo-submissions").upload(path, file, { contentType: file.type, upsert: false });
    if (upload.error) return toast("Could not upload the file: " + upload.error.message, "error");
    const submissionId = crypto.randomUUID();
    const athleteEmails = String($("photo-submission-athletes")?.value || "")
      .split(/[,;\n]/)
      .map(value => value.trim().toLowerCase())
      .filter(value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
      .slice(0, 40);
    const { error } = await supabaseClient.from("csw_photo_submissions").insert({
      id: submissionId,
      team_id: teamId,
      storage_path: path,
      caption: $("photo-submission-caption")?.value.trim() || "",
      athlete_emails: athleteEmails,
      media_type: file.type.startsWith("video/") ? "video" : "image",
      submitted_by: currentSession?.name || "Family submission",
      status: publishNow ? "approved" : "pending",
      reviewed_by: publishNow ? currentSession.id : null,
      reviewed_at: publishNow ? new Date().toISOString() : null
    });
    if (error) return toast("Could not submit the photo: " + error.message, "error");
    if (!publishNow && typeof sendSubmissionPush === "function") {
      void sendSubmissionPush("photo", submissionId);
    }
    event.target.reset();
    fillTeamSelect($("photo-submission-team"));
    if (publishNow) AF.loadPublicExtras(true);
    toast(publishNow ? "Photo added to the family gallery." : "Photo submitted for review. Thank you!", "success");
  };

  function renderHonors() {
    const list = $("honors-list");
    if (!list) return;
    const honors = afState.alumniHonors || [];
    const awards = afState.awards || [];
    if (!honors.length && !awards.length) {
      list.innerHTML = `<div class="rounded-2xl border border-white/15 bg-white/10 p-8 text-center">
        <svg class="mx-auto h-9 w-9 text-amber-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M8 4h8v5a4 4 0 11-8 0V4z"/><path stroke-linecap="round" stroke-linejoin="round" d="M8 6H5v2a3 3 0 003 3m8-5h3v2a3 3 0 01-3 3M12 13v4m-4 4h8m-6-4h4"/></svg>
        <p class="text-sm text-slate-300 mt-2">Awards and alumni honors will appear here.</p>
      </div>`;
      return;
    }
    const teamName = teamId => (state?.teams || []).find(team => String(team.id) === String(teamId))?.name || "";
    const awardCards = awards.map(item => {
      const meta = [teamName(item.team_id), item.season, item.award_year].filter(Boolean).join(" · ");
      const certificate = item.certificate_path ? publicStorageUrl("award-certificates", item.certificate_path) : "";
      return `<article class="relative overflow-hidden rounded-2xl border border-amber-300/25 bg-white/10 p-4 shadow-lg shadow-black/10">
        <div class="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-400"></div>
        <div class="flex gap-3">
          <div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-amber-300/15 text-amber-200">
            <svg class="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="9" r="5"/><path stroke-linecap="round" stroke-linejoin="round" d="M9 13l-1 8 4-2 4 2-1-8"/></svg>
          </div>
          <div class="min-w-0">
            <div class="text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-200">${esc(item.award || "Award")}</div>
            <h4 class="font-display text-lg font-bold text-white leading-tight mt-0.5">${esc(item.student_name || "Student athlete")}</h4>
            ${meta ? `<div class="text-[11px] text-sky-100 mt-1">${esc(meta)}</div>` : ""}
            ${certificate ? `<a href="${esc(certificate)}" target="_blank" rel="noopener" class="inline-block mt-2 text-[11px] font-bold text-amber-200 underline underline-offset-2">View certificate ↗</a>` : ""}
          </div>
        </div>
      </article>`;
    }).join("");
    const honorCards = honors.map(item => {
      const meta = [item.graduation_year, item.sport].filter(Boolean).join(" · ");
      const detail = item.honor || item.bio || "";
      return `<article class="rounded-2xl border border-white/15 bg-white/10 p-4 flex gap-3">
        ${item.photo_url ? `<img src="${esc(item.photo_url)}" alt="" class="h-14 w-14 shrink-0 rounded-xl object-cover bg-white/10" />` : `<div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/10 text-amber-200"><svg class="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M8 4h8v5a4 4 0 11-8 0V4z"/><path stroke-linecap="round" stroke-linejoin="round" d="M8 6H5v2a3 3 0 003 3m8-5h3v2a3 3 0 01-3 3M12 13v4m-4 4h8m-6-4h4"/></svg></div>`}
        <div class="min-w-0">
          <div class="font-bold text-white">${esc(item.name || "Christwood honoree")}</div>
          ${meta ? `<div class="text-[11px] text-sky-200 mt-0.5">${esc(meta)}</div>` : ""}
          ${detail ? `<div class="text-xs text-slate-300 mt-1">${esc(detail)}</div>` : ""}
        </div>
      </article>`;
    }).join("");
    list.innerHTML = `
      ${awards.length ? `<div>
        <div class="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <span class="text-[11px] font-extrabold uppercase tracking-[0.2em] text-amber-200">Awards &amp; Certificates</span>
            <h3 class="font-display text-xl sm:text-2xl font-bold uppercase">Student Recognition</h3>
          </div>
          <span class="rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-[11px] font-bold text-amber-100">${awards.length} award${awards.length === 1 ? "" : "s"}</span>
        </div>
        <div class="grid md:grid-cols-2 lg:grid-cols-3 gap-4">${awardCards}</div>
      </div>` : ""}
      ${honors.length ? `<div>
        <div class="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <span class="text-[11px] font-extrabold uppercase tracking-[0.2em] text-sky-300">Legacy</span>
            <h3 class="font-display text-xl sm:text-2xl font-bold uppercase">Alumni &amp; Team Honors</h3>
          </div>
          <span class="rounded-full border border-sky-300/30 bg-sky-300/10 px-3 py-1 text-[11px] font-bold text-sky-100">${honors.length} honoree${honors.length === 1 ? "" : "s"}</span>
        </div>
        <div class="grid md:grid-cols-2 lg:grid-cols-3 gap-4">${honorCards}</div>
      </div>` : ""}
    `;
  }

  function icsEscape(value) {
    return String(value || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  }

  function buildIcs(teamId = "") {
    const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const events = [];
    (state.games || []).filter(game => !teamId || game.teamId === teamId).forEach(game => {
      const team = (state.teams || []).find(item => item.id === game.teamId);
      const date = String(game.date || "").replace(/-/g, "");
      const time = String(game.time || "").match(/^(\d{1,2}):(\d{2})/);
      if (!date) return;
      const start = time ? `${date}T${time[1].padStart(2, "0")}${time[2]}00` : `${date}T090000`;
      const end = `${date}T${time ? String(Math.min(23, Number(time[1]) + 2)).padStart(2, "0") : "11"}${time ? time[2] : "00"}00`;
      events.push([
        "BEGIN:VEVENT",
        `UID:game-${icsEscape(game.id)}@christwood-athletics`,
        `DTSTAMP:${now}`,
        `DTSTART:${start}`,
        `DTEND:${end}`,
        `SUMMARY:${icsEscape(`${team?.name || "Christwood"} ${game.homeAway === "Away" ? "@" : "vs"} ${game.opponent || "Opponent"}`)}`,
        `LOCATION:${icsEscape(game.location || "Christwood School")}`,
        `DESCRIPTION:${icsEscape(`${game.status || "Upcoming"}${game.time ? ` · ${game.time}` : ""}`)}`,
        "END:VEVENT"
      ].join("\r\n"));
    });
    (state.practices || []).filter(practice => !teamId || practice.teamId === teamId).forEach(practice => {
      const team = (state.teams || []).find(item => item.id === practice.teamId);
      const date = String(practice.date || "").replace(/-/g, "");
      const time = String(practice.time || "").match(/^(\d{1,2}):(\d{2})/);
      if (!date) return;
      const start = time ? `${date}T${time[1].padStart(2, "0")}${time[2]}00` : `${date}T160000`;
      const end = `${date}T${time ? String(Math.min(23, Number(time[1]) + 2)).padStart(2, "0") : "18"}${time ? time[2] : "00"}00`;
      events.push([
        "BEGIN:VEVENT",
        `UID:practice-${icsEscape(practice.id)}@christwood-athletics`,
        `DTSTAMP:${now}`,
        `DTSTART:${start}`,
        `DTEND:${end}`,
        `SUMMARY:${icsEscape(`${team?.name || "Christwood"} practice`)}`,
        `LOCATION:${icsEscape(practice.location || "Christwood School")}`,
        "END:VEVENT"
      ].join("\r\n"));
    });
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Christwood School//Athletics//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Christwood Athletics", ...events, "END:VCALENDAR"].join("\r\n");
  }

  AF.downloadCalendarIcs = function () {
    const blob = new Blob([buildIcs()], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "Christwood_Athletics.ics";
    link.click();
    URL.revokeObjectURL(url);
  };

  AF.copyCalendarFeedUrl = async function () {
    const feed = `${supabaseUrl()}/functions/v1/calendar-feed`;
    try {
      await navigator.clipboard.writeText(feed);
      toast("Calendar subscribe URL copied.", "success");
    } catch {
      try {
        await navigator.clipboard.writeText(feed);
        toast("Calendar subscribe URL copied.", "success");
      } catch {
        toast(feed, "info");
      }
    }
  };


  AF.openPrivateFormFile = async function (path) {
    if (!supabaseClient || !path) return;
    const { data, error } = await supabaseClient.storage.from("form-private-uploads").createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return toast("Could not open the private file: " + (error?.message || "permission denied."), "error");
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  AF.openParentLoginModal = function () {
    $("parent-login-modal")?.classList.remove("hidden");
    setTimeout(() => $("parent-login-email")?.focus(), 50);
  };

  AF.handleParentLogin = async function (event) {
    event.preventDefault();
    if (!supabaseClient) return toast("The portal is not connected right now.", "error");
    const email = $("parent-login-email")?.value.trim().toLowerCase();
    const password = $("parent-login-password")?.value || "";
    const button = event.target.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = "Signing in..."; }
    try {
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error || !data?.user) {
        toast("Parent sign-in failed: " + (error?.message || "check your email and password."), "error");
        return;
      }
      const { data: profile, error: profileError } = await supabaseClient
        .from("csw_parent_profiles")
        .select("id,email,full_name,phone")
        .eq("id", data.user.id)
        .maybeSingle();
      if (profileError || !profile) {
        await supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
        toast("This account is not a parent account. Contact the Athletics office.", "error");
        return;
      }
      saveSession({
        id: profile.id,
        role: "PARENT",
        name: profile.full_name,
        email: profile.email,
        assignedTeamIds: [],
        mustChangePassword: data.user.user_metadata?.must_change_password === true
      }, true);
      $("parent-login-modal")?.classList.add("hidden");
      $("parent-login-password").value = "";
      if (currentSession.mustChangePassword) {
        openMandatoryStudentPasswordModal();
        toast("Set a new password before using the family portal.", "info");
        return;
      }
      await loadPreferences();
      await loadFeatureAccess(true);
      await loadNotifications();
      switchMainView("parent");
      toast(`Welcome, ${profile.full_name}.`, "success");
    } finally {
      if (button) { button.disabled = false; button.textContent = "Sign In"; }
    }
  };

  async function loadParentDashboard(force = false) {
    if (!supabaseClient || role() !== "PARENT") return null;
    if (window.cswPreviewParentDashboard) return window.cswPreviewParentDashboard;
    if (!force && afState.parentDashboard && afState.parentDashboardUserId === currentSession?.id) {
      return afState.parentDashboard;
    }
    const { data, error } = await supabaseClient.rpc("get_csw_parent_dashboard");
    if (error) {
      toast("Could not load the family dashboard: " + error.message, "error");
      return null;
    }
    afState.parentDashboard = data || {};
    afState.parentDashboardUserId = currentSession?.id || "";
    return afState.parentDashboard;
  }
  AF.loadParentDashboard = loadParentDashboard;

  function attendanceSummaryFor(studentEmail, rows) {
    const summary = { Present: 0, Tardy: 0, Excused: 0, Absent: 0 };
    (rows || []).filter(row => String(row.studentEmail || "").toLowerCase() === String(studentEmail || "").toLowerCase())
      .forEach(row => { if (summary[row.status] !== undefined) summary[row.status] += 1; });
    return summary;
  }

  async function renderParentPortal() {
    if (role() !== "PARENT") return;
    const target = $("parent-dashboard-content");
    const emailLabel = $("parent-portal-email");
    if (emailLabel) emailLabel.textContent = currentSession?.email || "";
    if (!target) return;
    target.innerHTML = `<p class="text-sm text-slate-500">Loading family dashboard...</p>`;
    const dashboard = await loadParentDashboard();
    if (!dashboard) {
      target.innerHTML = `<div class="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">The family dashboard could not load. Ask the Athletics office to confirm your parent account is linked to your child's student email.</div>`;
      return;
    }
    const teams = dashboard.teams || [];
    state.parentTeamIds = Array.isArray(dashboard.teamIds) ? dashboard.teamIds : [];
    (dashboard.games || []).forEach(game => {
      const shared = (state.games || []).find(item => String(item.id) === String(game.id));
      if (shared) {
        shared.busTime = game.busTime || shared.busTime || "";
        shared.busNum = game.busNum || shared.busNum || "";
      }
    });
    const games = (dashboard.games || []).filter(game => String(game.date || "") >= new Date().toISOString().slice(0, 10)).slice(0, 8);
    const practices = (dashboard.practices || []).filter(item => String(item.date || "") >= new Date().toISOString().slice(0, 10)).slice(0, 8);
    const forms = dashboard.forms || [];
    const attendance = dashboard.attendance || [];
    const students = dashboard.students || [];
    let extras = { photos: [], payments: [] };
    if (supabaseClient) {
      const { data, error } = await supabaseClient.rpc("get_csw_parent_extras");
      if (!error && data) extras = data;
    }
    let familyEligibility = [];
    const studentEmails = students.map(student => String(student.email || "").toLowerCase()).filter(Boolean);
    if (supabaseClient && studentEmails.length) {
      const { data } = await supabaseClient.from("csw_athlete_eligibility")
        .select("student_email,physical_status,physical_expires_on,media_consent,emergency_contact_name,emergency_contact_phone")
        .in("student_email", studentEmails);
      familyEligibility = data || [];
    }
    let parentVolunteerEvents = [];
    let parentTravelConsents = [];
    if (supabaseClient && state.parentTeamIds.length) {
      const [volunteerResult, travelResult] = await Promise.all([
        supabaseClient.from("csw_volunteer_events")
          .select("id,team_id,title,event_date,location,roles,notes")
          .in("team_id", state.parentTeamIds)
          .gte("event_date", new Date().toISOString().slice(0, 10))
          .order("event_date", { ascending: true })
          .limit(12),
        studentEmails.length ? supabaseClient.from("csw_travel_consents")
          .select("*")
          .in("student_email", studentEmails)
          .order("signed_at", { ascending: false }) : { data: [] }
      ]);
      parentVolunteerEvents = volunteerResult.data || [];
      parentTravelConsents = travelResult.data || [];
      afState.volunteerEvents = parentVolunteerEvents;
      afState.parentTravelConsents = parentTravelConsents;
    }
    const familyPhotos = (extras.photos || [])
      .map(photo => ({ ...photo, url: typeof safePublicMediaUrl === "function" ? safePublicMediaUrl(photo.url) : photo.url }))
      .filter(photo => photo.url);
    if (!familyPhotos.length) {
      (state.teamPhotos || []).filter(photo => state.parentTeamIds.includes(photo.teamId)).forEach(photo => {
        const url = typeof safePublicMediaUrl === "function" ? safePublicMediaUrl(photo.url) : photo.url;
        if (url) familyPhotos.push({ ...photo, url });
      });
    }
    const familyPayments = extras.payments || [];
    const today = new Date();
    const weekEnd = new Date(today.getTime() + 7 * 86400000);
    const inThisWeek = value => {
      if (!value) return false;
      const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
      return !Number.isNaN(date.getTime()) && date >= today && date <= weekEnd;
    };
    const gamesThisWeek = games.filter(game => inThisWeek(game.date));
    const practicesThisWeek = practices.filter(item => inThisWeek(item.date));
    const formsThisWeek = forms.filter(form => {
      const expiry = form.expiresAt ? new Date(`${form.expiresAt}T23:59:59`) : null;
      return (!expiry || expiry >= today) && (!form.closesAt || inThisWeek(form.closesAt));
    });
    const paymentsThisWeek = familyPayments.filter(payment => payment.dueDate && new Date(payment.dueDate) <= weekEnd);
    const physicalIssues = familyEligibility.filter(row => {
      if (row.physical_status !== "current" && row.physical_status !== "waived") return true;
      if (!row.physical_expires_on) return false;
      const days = Math.ceil((new Date(`${row.physical_expires_on}T12:00:00`) - today) / 86400000);
      return days >= 0 && days <= 60;
    });
    const volunteerThisWeek = parentVolunteerEvents.filter(event => inThisWeek(event.event_date));
    const travelNeeded = gamesThisWeek.filter(game => game.homeAway === "Away").flatMap(game => students.filter(student => !parentTravelConsents.some(consent => String(consent.game_id) === String(game.id) && String(consent.student_email).toLowerCase() === String(student.email).toLowerCase())));
    const weekItems = gamesThisWeek.length + practicesThisWeek.length + formsThisWeek.length + paymentsThisWeek.length + volunteerThisWeek.length + travelNeeded.length;
    target.innerHTML = `
      <div class="rounded-2xl border border-sky-200 bg-sky-50/70 p-5 shadow-sm">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">This Week</div>
            <h2 class="font-display text-xl font-bold text-christwood-blue">${weekItems ? `${weekItems} thing${weekItems === 1 ? "" : "s"} need your attention` : "No family actions due this week"}</h2>
            <p class="text-xs text-slate-600 mt-1">A quick view of games, practices, forms, fees, and physicals for the next seven days.</p>
          </div>
          ${physicalIssues.length ? `<span class="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 border border-rose-200 text-xs font-bold">${physicalIssues.length} physical${physicalIssues.length === 1 ? "" : "s"} need attention</span>` : `<span class="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold">Physicals current</span>`}
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4 text-center">
          <div class="rounded-xl bg-white border border-slate-200 p-2"><div class="font-bold text-slate-900">${gamesThisWeek.length}</div><div class="text-[9px] uppercase tracking-wide text-slate-500">Games</div></div>
          <div class="rounded-xl bg-white border border-slate-200 p-2"><div class="font-bold text-slate-900">${practicesThisWeek.length}</div><div class="text-[9px] uppercase tracking-wide text-slate-500">Practices</div></div>
          <div class="rounded-xl bg-white border border-slate-200 p-2"><div class="font-bold text-slate-900">${formsThisWeek.length}</div><div class="text-[9px] uppercase tracking-wide text-slate-500">Forms</div></div>
          <div class="rounded-xl bg-white border border-slate-200 p-2"><div class="font-bold text-slate-900">${paymentsThisWeek.length}</div><div class="text-[9px] uppercase tracking-wide text-slate-500">Fees</div></div>
          <div class="rounded-xl bg-white border border-slate-200 p-2"><div class="font-bold text-slate-900">${volunteerThisWeek.length}</div><div class="text-[9px] uppercase tracking-wide text-slate-500">Volunteer</div></div>
          <div class="rounded-xl bg-white border border-slate-200 p-2"><div class="font-bold text-slate-900">${travelNeeded.length}</div><div class="text-[9px] uppercase tracking-wide text-slate-500">Travel consent</div></div>
        </div>
      </div>

      <div class="grid md:grid-cols-3 gap-4">
        ${students.map(student => {
          const summary = attendanceSummaryFor(student.email, attendance);
          const eligibility = familyEligibility.find(row => String(row.student_email || "").toLowerCase() === String(student.email || "").toLowerCase());
          const physicalLabel = eligibility
            ? (eligibility.physical_status === "current" || eligibility.physical_status === "waived" ? "Physical current" : `Physical ${eligibility.physical_status || "pending"}`)
            : "Physical not on file";
          return `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div class="text-[10px] font-bold uppercase tracking-wider text-christwood-royal">Student-Athlete</div>
            <h2 class="font-display text-xl font-bold text-christwood-blue mt-1">${esc(student.name)}</h2>
            <p class="text-xs text-slate-500">${esc(student.email)}${student.grade ? ` · Grade ${esc(student.grade)}` : ""}</p>
            <div class="mt-2 flex flex-wrap gap-1"><span class="inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${eligibility && (eligibility.physical_status === "current" || eligibility.physical_status === "waived") ? "bg-emerald-100 text-emerald-800 border-emerald-200" : "bg-amber-100 text-amber-800 border-amber-200"}">${esc(physicalLabel)}${eligibility?.physical_expires_on ? ` · ${esc(formatDate(eligibility.physical_expires_on))}` : ""}</span>${(summary.Absent + summary.Tardy) >= 3 ? `<span class="inline-flex px-2 py-0.5 rounded-full border border-rose-200 bg-rose-100 text-[10px] font-bold uppercase text-rose-800">Attendance follow-up</span>` : ""}</div>
            <div class="grid grid-cols-4 gap-2 mt-4 text-center">
              ${["Present", "Tardy", "Excused", "Absent"].map(status => `
                <div class="rounded-xl bg-slate-50 p-2">
                  <div class="font-bold text-slate-900">${summary[status] || 0}</div>
                  <div class="text-[9px] uppercase tracking-wide text-slate-500">${status}</div>
                </div>`).join("")}
            </div>
          </div>`;
        }).join("") || `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800 md:col-span-3">No students are linked to this parent account yet. Contact the Athletics office.</div>`}
      </div>

      <div id="parent-family-chat"></div>
      <div id="parent-weekly-digest"></div>
      <div id="parent-health-status"></div>
      <div id="parent-volunteer-hours"></div>
      <div id="parent-equipment"></div>

      <div class="grid lg:grid-cols-2 gap-6">
        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mb-4">Upcoming Games</h3>
          <div class="space-y-3">
            ${games.length ? games.map(game => {
              const team = teams.find(item => item.id === game.teamId);
              return `<div class="rounded-xl border border-slate-200 p-3">
                <div class="text-xs font-bold text-christwood-royal">${esc(team?.name || "Christwood")}</div>
                <div class="font-semibold text-slate-900 mt-0.5">${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent || "Opponent")}</div>
                <div class="text-xs text-slate-500 mt-0.5">${esc(formatDate(game.date))}${game.time ? ` · ${esc(game.time)}` : ""}${game.location ? ` · ${esc(game.location)}` : ""}</div>
                ${game.busTime ? `<div class="text-[11px] font-semibold text-amber-700 mt-0.5">Bus: ${esc(game.busTime)}${game.busNum ? ` · ${esc(game.busNum)}` : ""}</div>` : ""}
                ${window.PortalTools?.getGoogleCalendarUrl ? `<a href="${esc(window.PortalTools.getGoogleCalendarUrl(game, team))}" target="_blank" rel="noopener noreferrer" class="inline-block mt-1 text-[11px] font-bold text-christwood-royal hover:underline">Add to calendar ↗</a>` : ""}
                <div class="mt-2 space-y-1">${students.map(student => `<div data-parent-availability data-event-type="game" data-event-id="${esc(game.id)}" data-team-id="${esc(game.teamId)}" data-student-email="${esc(student.email)}" data-student-name="${esc(student.name || "")}" class="text-[11px] text-slate-500">Loading availability...</div>`).join("")}</div>
                ${game.homeAway === "Away" ? `<div id="parent-rsvp-${esc(game.id)}" class="mt-2 text-[11px] text-slate-500">Loading bus RSVP...</div>` : ""}
                ${game.homeAway === "Away" ? `<div id="parent-carpool-${esc(game.id)}" class="mt-2 text-[11px] text-slate-500">Loading carpool...</div>` : ""}
              </div>`;
            }).join("") : `<p class="text-sm text-slate-500">No upcoming games posted.</p>`}
          </div>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mb-4">Upcoming Practices</h3>
          <div class="space-y-3">
            ${practices.length ? practices.map(item => {
              const team = teams.find(entry => entry.id === item.teamId);
              return `<div class="rounded-xl border border-slate-200 p-3">
                <div class="text-xs font-bold text-christwood-royal">${esc(team?.name || "Christwood")}</div>
                <div class="font-semibold text-slate-900 mt-0.5">${esc(formatDate(item.date))}${item.time ? ` · ${esc(item.time)}` : ""}</div>
                <div class="text-xs text-slate-500 mt-0.5">${esc(item.location || "Location to be announced")}</div>
                <div class="mt-2 space-y-1">${students.map(student => `<div data-parent-availability data-event-type="practice" data-event-id="${esc(item.id)}" data-team-id="${esc(item.teamId)}" data-student-email="${esc(student.email)}" data-student-name="${esc(student.name || "")}" class="text-[11px] text-slate-500">Loading availability...</div>`).join("")}</div>
                ${window.PortalTools?.getPracticeCalendarUrl ? `<a href="${esc(window.PortalTools.getPracticeCalendarUrl(item, team))}" target="_blank" rel="noopener noreferrer" class="inline-block mt-1 text-[11px] font-bold text-christwood-royal hover:underline">Add to calendar ↗</a>` : ""}
              </div>`;
            }).join("") : `<p class="text-sm text-slate-500">No upcoming practices posted.</p>`}
          </div>
        </div>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mb-1">Forms &amp; Family Actions</h3>
        <p class="text-xs text-slate-500 mb-4">Open a team page to submit a form or review team information.</p>
        <div class="grid md:grid-cols-2 gap-3">
          ${forms.length ? forms.map(form => {
            const team = teams.find(item => item.id === form.teamId);
            return `<div class="rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-3">
              <div>
                <div class="text-xs font-bold text-christwood-royal">${esc(team?.name || "Team")}</div>
                <div class="font-semibold text-slate-900">${esc(form.title || "Team form")}</div>
                ${form.closesAt ? `<div class="text-[11px] text-slate-500 mt-0.5">Closes ${esc(formatDateTime(form.closesAt))}</div>` : ""}
                ${form.expiresAt ? `<div class="text-[11px] font-semibold text-amber-700 mt-0.5">Expires ${esc(formatDate(form.expiresAt))}</div>` : ""}
              </div>
              <button type="button" onclick="openSportPage('${esc(form.teamId)}', 'forms')" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-xs font-bold shrink-0">Open</button>
            </div>`;
          }).join("") : `<p class="text-sm text-slate-500">No active forms for your child's teams.</p>`}
        </div>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mb-1">Volunteer requests</h3>
        <p class="text-xs text-slate-500 mb-4">Help at a posted team event. The Athletics office confirms every signup.</p>
        <div class="grid md:grid-cols-2 gap-3">
          ${parentVolunteerEvents.length ? parentVolunteerEvents.map(event => {
            const team = teams.find(item => item.id === event.team_id);
            const roles = Array.isArray(event.roles) ? event.roles.filter(Boolean) : [];
            return `<div class="rounded-xl border border-slate-200 p-4">
              <div class="text-xs font-bold text-christwood-royal">${esc(team?.name || "Athletics")}</div>
              <div class="font-semibold text-slate-900">${esc(event.title)}</div>
              <div class="text-[11px] text-slate-500 mt-0.5">${esc(formatDate(event.event_date))}${event.location ? ` · ${esc(event.location)}` : ""}</div>
              <form onsubmit="AdvancedFeatures.submitVolunteerSignup(event, '${esc(event.id)}')" class="grid sm:grid-cols-2 gap-2 mt-3">
                <input name="name" required maxlength="160" placeholder="Your name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                <input name="email" type="email" required maxlength="320" placeholder="Email" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                <input name="phone" maxlength="100" placeholder="Phone (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                <select name="role" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose a role</option>${roles.map(roleName => `<option value="${esc(roleName)}">${esc(roleName)}</option>`).join("")}</select>
                <input name="availability" maxlength="500" placeholder="Availability" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                <button type="submit" class="sm:col-span-2 px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Sign up</button>
              </form>
            </div>`;
          }).join("") : `<p class="text-sm text-slate-500">No volunteer requests for your child's teams right now.</p>`}
        </div>
      </div>

      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mb-1">Travel consent</h3>
        <p class="text-xs text-slate-500 mb-4">Sign for away-game transport and list the adults allowed to pick up your child.</p>
        <div class="space-y-3">
          ${games.filter(game => game.homeAway === "Away").length ? games.filter(game => game.homeAway === "Away").flatMap(game => students.map(student => {
            const consent = parentTravelConsents.find(row => String(row.game_id) === String(game.id) && String(row.student_email).toLowerCase() === String(student.email).toLowerCase());
            const team = teams.find(item => item.id === game.teamId);
            return `<div class="rounded-xl border ${consent ? "border-emerald-200 bg-emerald-50/50" : "border-amber-200 bg-amber-50/50"} p-4">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div><div class="text-xs font-bold text-christwood-royal">${esc(team?.name || "Christwood")} · ${esc(student.name || student.email)}</div><div class="font-semibold text-slate-900">${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent || "Opponent")} · ${esc(formatDate(game.date))}</div></div>
                ${consent ? `<button type="button" onclick="AdvancedFeatures.printTravelConsent('${esc(game.id)}', '${esc(student.email)}')" class="px-2 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-[10px] font-bold">Print signed consent</button>` : ""}
              </div>
              <form onsubmit="AdvancedFeatures.saveTravelConsent(event, '${esc(game.id)}', '${esc(game.teamId)}', '${esc(student.email)}', '${esc(student.name || "")}')" class="grid sm:grid-cols-2 gap-2 mt-3">
                <input name="guardian_name" required maxlength="200" value="${esc(consent?.guardian_name || currentSession?.name || "")}" placeholder="Guardian name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                <select name="transport_mode" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${["bus", "parent_dropoff", "parent_pickup", "other"].map(mode => `<option value="${mode}" ${consent?.transport_mode === mode ? "selected" : ""}>${esc(mode.replace(/_/g, " "))}</option>`).join("")}</select>
                <textarea name="authorized_pickups" rows="2" maxlength="2000" placeholder="Authorized pickup people, one per line: Name — phone" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs">${esc((consent?.authorized_pickups || []).map(person => `${person.name || ""} — ${person.phone || ""}`).join("\n"))}</textarea>
                <input name="signature_name" required maxlength="200" value="${esc(consent?.signature_name || "")}" placeholder="Type full name to sign" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
                <button type="submit" class="px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">${consent ? "Update consent" : "Sign consent"}</button>
              </form>
            </div>`;
          }).join("")).join("") : `<p class="text-sm text-slate-500">No away games need travel consent right now.</p>`}
        </div>
      </div>

      <div class="grid lg:grid-cols-2 gap-6">
        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div class="flex items-center justify-between gap-2 mb-4">
            <h3 class="font-display text-xl font-bold text-christwood-blue uppercase">Family photo gallery</h3>
            <span class="text-xs font-semibold text-slate-500">${familyPhotos.length} item${familyPhotos.length === 1 ? "" : "s"}</span>
          </div>
          ${familyPhotos.length ? `<div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
            ${familyPhotos.slice(0, 9).map(photo => `<button type="button" data-ui-action="openMediaLightbox" data-media-url="${esc(photo.url)}" data-media-type="${esc(photo.mediaType === "video" ? "video" : "image")}" data-media-caption="${esc(photo.caption || "")}" class="block bg-slate-100 rounded-xl border border-slate-200 overflow-hidden p-1 hover:border-christwood-royal transition">
              ${photo.mediaType === "video"
                ? `<video src="${esc(photo.url)}" preload="metadata" class="w-full h-24 object-cover rounded-lg"></video>`
                : `<img src="${esc(photo.url)}" alt="${esc(photo.caption || "Team photo")}" loading="lazy" decoding="async" class="w-full h-24 object-cover rounded-lg" />`}
              <span class="block text-[10px] font-semibold text-slate-600 truncate px-1 py-1">${esc(photo.caption || photo.teamName || "Team media")}</span>
            </button>`).join("")}
          </div>` : `<p class="text-sm text-slate-500">No team photos have been posted yet.</p>`}
        </div>

        <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mb-1">Team payments</h3>
          <p class="text-xs text-slate-500 mb-4">Fees posted by the Athletics office for your child's programs.</p>
          <div class="space-y-3">
            ${familyPayments.length ? familyPayments.map(payment => {
              const payUrl = payment.paymentUrl && typeof safeExternalUrl === "function" ? safeExternalUrl(payment.paymentUrl) : "";
              return `<div class="rounded-xl border border-slate-200 p-3">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div class="text-xs font-bold text-christwood-royal">${esc(payment.teamName || "Christwood")}</div>
                    <div class="font-semibold text-slate-900">${esc(payment.title || "Team fee")}</div>
                    ${payment.description ? `<p class="text-xs text-slate-500 mt-0.5">${esc(payment.description)}</p>` : ""}
                  </div>
                  <div class="text-right shrink-0">
                    <div class="font-display text-lg font-bold text-christwood-blue">$${(Number(payment.amountCents) / 100).toFixed(2)}</div>
                    ${payment.dueDate ? `<div class="text-[11px] font-semibold ${new Date(payment.dueDate) < new Date() ? "text-rose-600" : "text-slate-500"}">Due ${esc(formatDate(payment.dueDate))}</div>` : ""}
                  </div>
                </div>
                ${payUrl ? `<a href="${esc(payUrl)}" target="_blank" rel="noopener noreferrer" class="inline-block mt-2 px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-xs font-bold">Pay now ↗</a>` : `<p class="text-[11px] text-slate-500 mt-2">Contact the Athletics office for payment instructions.</p>`}
              </div>`;
            }).join("") : `<p class="text-sm text-slate-500">No team payments are posted.</p>`}
          </div>
        </div>
      </div>
    `;
    renderDashboardNotifications();
    void window.FamilyChat?.render?.("parent");
    void window.AthleteProfile?.renderParentCards?.(students);
    void loadParentBusRsvps(games, students);
    void loadParentAvailability();
    void loadParentExtras(students);
  }

  async function loadParentBusRsvps(games, students) {
    if (!supabaseClient || !currentSession) return;
    const awayGames = (games || []).filter(game => game.homeAway === "Away" && document.getElementById(`parent-rsvp-${game.id}`));
    const emails = [...new Set((students || [])
      .map(student => String(student.email || "").trim().toLowerCase())
      .filter(Boolean))];
    if (!awayGames.length || !emails.length) return;
    const { data, error } = await supabaseClient
      .from("csw_game_rsvps")
      .select("game_id,student_email,status,carpool_role,seats_available,carpool_notes")
      .in("game_id", awayGames.map(game => game.id))
      .in("student_email", emails);
    if (error) return;
    const byGameAndEmail = new Map((data || []).map(row => [`${row.game_id}:${String(row.student_email).toLowerCase()}`, row]));
    awayGames.forEach(game => {
      const target = document.getElementById(`parent-rsvp-${game.id}`);
      if (!target) return;
      target.innerHTML = students.map(student => {
        const row = byGameAndEmail.get(`${game.id}:${String(student.email).toLowerCase()}`);
        const status = row?.status || "pending";
        return `<div class="flex flex-wrap items-center gap-1.5 mb-1">
          <span class="font-bold text-slate-600">${esc(student.name || student.email)}:</span>
          <span class="${status === "riding" ? "text-emerald-700" : status === "not_riding" ? "text-rose-700" : "text-amber-700"} font-bold">${esc(status === "not_riding" ? "not riding" : status)}</span>
          <button type="button" onclick="${esc(`AdvancedFeatures.setParentBusRsvp(${JSON.stringify(String(game.id))}, ${JSON.stringify(String(game.teamId))}, ${JSON.stringify(String(student.email))}, ${JSON.stringify(String(student.name || ""))}, 'riding')`)}" class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 font-bold">Riding</button>
          <button type="button" onclick="${esc(`AdvancedFeatures.setParentBusRsvp(${JSON.stringify(String(game.id))}, ${JSON.stringify(String(game.teamId))}, ${JSON.stringify(String(student.email))}, ${JSON.stringify(String(student.name || ""))}, 'not_riding')`)}" class="px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 font-bold">Not riding</button>
        </div>`;
      }).join("");
      const carpoolTarget = document.getElementById(`parent-carpool-${game.id}`);
      if (carpoolTarget) {
        carpoolTarget.innerHTML = `<div class="font-bold text-slate-600 mb-1">Carpool</div>` + students.map(student => {
          const row = byGameAndEmail.get(`${game.id}:${String(student.email).toLowerCase()}`);
          return `<div data-parent-carpool-student data-game-id="${esc(game.id)}" data-team-id="${esc(game.teamId)}" data-student-email="${esc(student.email)}" data-student-name="${esc(student.name || "")}" class="mb-1">${carpoolControls(game, student, row)}</div>`;
        }).join("");
      }
    });
  }

  function availabilityTone(status) {
    return status === "available"
      ? "bg-emerald-100 text-emerald-800 border-emerald-200"
      : status === "unavailable"
        ? "bg-rose-100 text-rose-800 border-rose-200"
        : status === "late"
          ? "bg-amber-100 text-amber-800 border-amber-200"
          : "bg-slate-100 text-slate-600 border-slate-200";
  }

  function availabilityControls(node, row) {
    const status = row?.status || "pending";
    const label = status === "pending" ? "No response" : status;
    return `<div class="flex flex-wrap items-center gap-1.5">
      <span class="font-bold text-slate-600">${esc(node.dataset.studentName || node.dataset.studentEmail || "Athlete")}:</span>
      <span class="rounded-full border px-2 py-0.5 text-[10px] font-bold ${availabilityTone(status)}">${esc(label)}</span>
      ${["available", "unavailable", "late"].map(option => `<button type="button" onclick="AdvancedFeatures.setEventAvailability(this, '${option}')" class="rounded-full border px-2 py-0.5 text-[10px] font-bold ${status === option ? availabilityTone(option) : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}">${option === "available" ? "Available" : option === "unavailable" ? "Unavailable" : "Late"}</button>`).join("")}
    </div>`;
  }

  async function loadParentAvailability() {
    if (!supabaseClient || role() !== "PARENT") return;
    const nodes = [...document.querySelectorAll("[data-parent-availability]")];
    if (!nodes.length) return;
    const emails = [...new Set(nodes.map(node => String(node.dataset.studentEmail || "").toLowerCase()).filter(Boolean))];
    if (!emails.length) {
      nodes.forEach(node => { node.innerHTML = availabilityControls(node, null); });
      return;
    }
    const { data, error } = await supabaseClient
      .from("csw_event_availability")
      .select("event_type,event_id,student_email,status,note")
      .in("student_email", emails);
    const byKey = new Map((error ? [] : data || []).map(row => [
      `${row.event_type}:${row.event_id}:${String(row.student_email || "").toLowerCase()}`,
      row
    ]));
    nodes.forEach(node => {
      const key = `${node.dataset.eventType}:${node.dataset.eventId}:${String(node.dataset.studentEmail || "").toLowerCase()}`;
      node.innerHTML = error
        ? `<span class="text-rose-600">Availability could not load.</span>`
        : availabilityControls(node, byKey.get(key));
    });
  }
  AF.loadParentAvailability = loadParentAvailability;

  AF.setEventAvailability = async function (button, status) {
    if (!supabaseClient || !currentSession) return;
    const node = button?.closest("[data-parent-availability], [data-student-availability]");
    if (!node) return;
    const eventType = node.dataset.eventType;
    const eventId = node.dataset.eventId;
    const teamId = node.dataset.teamId;
    const studentEmail = String(node.dataset.studentEmail || "").trim().toLowerCase();
    const studentName = node.dataset.studentName || "";
    if (!eventType || !eventId || !teamId || !studentEmail) return;
    if (!["game", "practice"].includes(eventType) || !["available", "unavailable", "late"].includes(status)) return;
    button.disabled = true;
    const { error } = await supabaseClient.from("csw_event_availability").upsert({
      event_type: eventType,
      event_id: eventId,
      team_id: teamId,
      student_email: studentEmail,
      student_name: studentName,
      status,
      submitted_by_email: String(currentSession.email || "").trim().toLowerCase(),
      updated_at: new Date().toISOString()
    }, { onConflict: "event_type,event_id,student_email" });
    button.disabled = false;
    if (error) {
      toast("Could not save availability: " + error.message, "error");
      return;
    }
    toast("Availability saved.", "success");
    if (currentSession.role === "PARENT") await loadParentAvailability();
    else if (typeof window.loadStudentAvailability === "function") await window.loadStudentAvailability();
  };

  function carpoolControls(game, student, row) {
    const roleValue = row?.carpool_role || "none";
    const seats = Number(row?.seats_available || 0);
    const label = roleValue === "can_drive" ? `Can drive · ${seats} seat${seats === 1 ? "" : "s"}` : roleValue === "need_ride" ? "Needs a ride" : "No carpool";
    return `<div class="flex flex-wrap items-center gap-1.5">
      <span class="font-bold text-slate-600">${esc(student.name || student.email)}:</span>
      <span class="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700">${esc(label)}</span>
      <button type="button" data-carpool-role="need_ride" onclick="AdvancedFeatures.setParentCarpool(this, 'need_ride')" class="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">Need ride</button>
      <button type="button" data-carpool-role="can_drive" onclick="AdvancedFeatures.setParentCarpool(this, 'can_drive')" class="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">Can drive</button>
      <button type="button" data-carpool-role="none" onclick="AdvancedFeatures.setParentCarpool(this, 'none')" class="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">Clear</button>
    </div>`;
  }

  AF.setParentCarpool = async function (button, carpoolRole) {
    if (!supabaseClient || role() !== "PARENT" || !currentSession) return;
    const host = button?.closest("[data-parent-carpool-student]");
    if (!host) return;
    const gameId = host.dataset.gameId;
    const teamId = host.dataset.teamId;
    const studentEmail = String(host.dataset.studentEmail || "").trim().toLowerCase();
    const studentName = host.dataset.studentName || "";
    if (!gameId || !teamId || !studentEmail) return;
    let seats = 0;
    if (carpoolRole === "can_drive") {
      const answer = await appPrompt({
        title: "Offer carpool seats",
        message: "How many passengers can you take?",
        label: "Seats available",
        value: "2",
        placeholder: "2",
        confirmLabel: "Save carpool"
      });
      if (answer === null || answer === undefined) return;
      seats = Math.max(0, Math.min(8, Number(answer) || 0));
    }
    const { data: existing } = await supabaseClient.from("csw_game_rsvps")
      .select("status")
      .eq("game_id", gameId)
      .eq("student_email", studentEmail)
      .maybeSingle();
    const { error } = await supabaseClient.from("csw_game_rsvps").upsert({
      game_id: gameId,
      team_id: teamId,
      student_email: studentEmail,
      student_name: studentName,
      status: existing?.status || "pending",
      carpool_role: carpoolRole,
      seats_available: seats,
      submitted_by_email: String(currentSession.email || "").trim().toLowerCase()
    }, { onConflict: "game_id,student_email" });
    if (error) {
      toast("Could not save carpool details: " + error.message, "error");
      return;
    }
    toast("Carpool details saved.", "success");
    await loadParentBusRsvps(afState.parentDashboard?.games || [], afState.parentDashboard?.students || []);
  };

  async function loadParentExtras(students) {
    if (!supabaseClient || role() !== "PARENT") return;
    const emails = (students || []).map(student => String(student.email || "").trim().toLowerCase()).filter(Boolean);

    const digestHost = $("parent-weekly-digest");
    if (digestHost) {
      const digest = await AF.loadWeeklyDigest();
      const games = digest?.games || [];
      const practices = digest?.practices || [];
      const forms = digest?.forms || [];
      const volunteer = digest?.volunteer || [];
      digestHost.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div><h3 class="font-display text-xl font-bold text-christwood-blue uppercase">This week's family digest</h3><p class="text-xs text-slate-500 mt-0.5">A quick summary of the next seven days. Weekly email and push are controlled in notification settings.</p></div>
          <span class="rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-christwood-blue">Next 7 days</span>
        </div>
        <div class="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          ${[["Games", games.length], ["Practices", practices.length], ["Forms", forms.length], ["Volunteer", volunteer.length]].map(([label, count]) => `<div class="rounded-xl border border-slate-200 bg-slate-50 p-2"><div class="font-bold text-slate-900">${count}</div><div class="text-[9px] uppercase tracking-wide text-slate-500">${label}</div></div>`).join("")}
        </div>
        ${games.length || practices.length ? `<div class="mt-3 space-y-1 text-xs text-slate-700">${games.slice(0, 4).map(game => `<div>• ${esc(game.opponent || "Contest")} · ${esc(formatDate(game.date))}${game.time ? ` · ${esc(game.time)}` : ""}</div>`).join("")}${practices.slice(0, 4).map(practice => `<div>• Practice · ${esc(formatDate(practice.date))}${practice.time ? ` · ${esc(practice.time)}` : ""}</div>`).join("")}</div>` : `<p class="mt-3 text-xs text-slate-500">No contests or practices are scheduled in the next seven days.</p>`}
      </div>`;
    }

    const healthHost = $("parent-health-status");
    if (healthHost && emails.length) {
      const { data } = await supabaseClient.from("csw_injury_reports")
        .select("student_email,student_name,incident_date,body_area,severity,status,availability,parent_notified,return_to_play_date")
        .in("student_email", emails)
        .neq("status", "closed")
        .order("incident_date", { ascending: false });
      const rows = data || [];
      healthHost.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 class="font-display text-xl font-bold text-christwood-blue uppercase">Health &amp; return-to-play</h3>
        <p class="text-xs text-slate-500 mt-0.5">Active injury reports and playing availability shared by the athletics staff.</p>
        <div class="mt-3 space-y-2">
          ${rows.length ? rows.map(row => `<div class="rounded-xl border ${row.availability === "out" ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50"} p-3 text-xs">
            <div class="flex flex-wrap items-center justify-between gap-2"><div><span class="font-bold text-slate-800">${esc(row.student_name || row.student_email)}</span> · ${esc(row.body_area || row.severity || "Injury")}</div><span class="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">${esc(String(row.availability || "available").replace(/_/g, " "))}</span></div>
            <div class="mt-1 text-slate-600">Reported ${esc(formatDate(row.incident_date))} · ${esc(row.status || "open")}${row.return_to_play_date ? ` · return ${esc(formatDate(row.return_to_play_date))}` : ""}${row.parent_notified ? " · staff notified you" : ""}</div>
          </div>`).join("") : `<p class="text-xs text-slate-500">No active injury reports for your linked students.</p>`}
        </div>
      </div>`;
    }

    const hoursHost = $("parent-volunteer-hours");
    if (hoursHost) {
      const { data } = await supabaseClient.rpc("get_csw_my_volunteer_hours");
      const rows = data || [];
      const total = rows.reduce((sum, row) => sum + Number(row.hours || 0), 0);
      hoursHost.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-2"><div><h3 class="font-display text-xl font-bold text-christwood-blue uppercase">My volunteer hours</h3><p class="text-xs text-slate-500 mt-0.5">Signups and hours recorded by the athletics office.</p></div><span class="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">${total.toFixed(2)} hours</span></div>
        <div class="mt-3 space-y-2">
          ${rows.length ? rows.map(row => `<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"><div><div class="font-bold text-slate-800">${esc(row.title || "Volunteer event")}</div><div class="text-slate-500">${esc(formatDate(row.event_date))}${row.role ? ` · ${esc(row.role)}` : ""}${row.status ? ` · ${esc(row.status)}` : ""}</div></div><span class="font-bold text-christwood-blue">${Number(row.hours || 0).toFixed(2)} h</span></div>`).join("") : `<p class="text-xs text-slate-500">No volunteer signups or hours recorded yet.</p>`}
        </div>
      </div>`;
    }

    const equipmentHost = $("parent-equipment");
    if (equipmentHost) {
      const { data } = await supabaseClient.rpc("get_csw_my_equipment");
      const rows = data || [];
      equipmentHost.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 class="font-display text-xl font-bold text-christwood-blue uppercase">Checked-out equipment</h3>
        <p class="text-xs text-slate-500 mt-0.5">Team gear issued to your linked students, including due dates.</p>
        <div class="mt-3 space-y-2">
          ${rows.length ? rows.map(row => `<div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border ${row.item_status === "overdue" ? "border-rose-200 bg-rose-50" : "border-slate-200"} p-3 text-xs"><div><div class="font-bold text-slate-800">${esc(row.item_name || "Equipment")}</div><div class="text-slate-500">${esc(row.assigned_to || row.assignee_email || "")}${row.due_at ? ` · due ${esc(formatDate(row.due_at))}` : ""}</div></div><span class="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold ${row.item_status === "overdue" ? "text-rose-700" : row.item_status === "returned" ? "text-slate-500" : "text-emerald-700"}">${esc(row.item_status || "out")}</span></div>`).join("") : `<p class="text-xs text-slate-500">No equipment is currently checked out to your family.</p>`}
        </div>
      </div>`;
    }
  }

  AF.saveTravelConsent = async function (event, gameId, teamId, studentEmail, studentName) {
    event.preventDefault();
    if (!supabaseClient || role() !== "PARENT") return toast("Sign in as a parent to sign travel consent.", "error");
    const form = event.target;
    const pickups = String(form.elements.authorized_pickups.value || "")
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .slice(0, 10)
      .map(line => {
        const [name, ...phoneParts] = line.split(/[—-]/).map(part => part.trim());
        return { name: name.slice(0, 120), phone: phoneParts.join(" ").slice(0, 60) };
      });
    const signature = form.elements.signature_name.value.trim();
    if (!signature) return toast("Type your full name to sign.", "error");
    const { error } = await supabaseClient.from("csw_travel_consents").upsert({
      game_id: gameId,
      team_id: teamId,
      student_email: String(studentEmail || "").toLowerCase(),
      student_name: studentName || "",
      parent_id: currentSession?.id || null,
      guardian_name: form.elements.guardian_name.value.trim().slice(0, 200),
      transport_mode: form.elements.transport_mode.value,
      authorized_pickups: pickups,
      signature_name: signature.slice(0, 200),
      signed_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }, { onConflict: "game_id,student_email" });
    if (error) return toast("Could not save travel consent: " + error.message, "error");
    toast("Travel consent signed.", "success");
    await loadParentDashboard(true);
    renderParentPortal();
  };

  AF.printTravelConsent = function (gameId, studentEmail) {
    const consent = (afState.parentTravelConsents || []).find(row => String(row.game_id) === String(gameId) && String(row.student_email).toLowerCase() === String(studentEmail).toLowerCase());
    if (!consent) return toast("Sign the travel consent before printing it.", "error");
    const game = (afState.parentDashboard?.games || []).find(row => String(row.id) === String(gameId));
    const team = (afState.parentDashboard?.teams || []).find(row => row.id === consent.team_id);
    const body = `<h1>Christwood Athletics — Travel Consent</h1>
      <p class="muted">${esc(team?.name || "Team")} · ${esc(game?.homeAway === "Away" ? "@" : "vs")} ${esc(game?.opponent || "Opponent")} · ${esc(formatDate(game?.date || ""))}</p>
      <h2>Student</h2><p>${esc(consent.student_name || consent.student_email)}</p>
      <h2>Transport</h2><p>${esc(String(consent.transport_mode || "").replace(/_/g, " "))}</p>
      <h2>Authorized pickup people</h2><table><thead><tr><th>Name</th><th>Phone</th></tr></thead><tbody>${(consent.authorized_pickups || []).map(person => `<tr><td>${esc(person.name || "")}</td><td>${esc(person.phone || "")}</td></tr>`).join("") || `<tr><td colspan="2">No additional pickup people listed.</td></tr>`}</tbody></table>
      <h2>Electronic signature</h2><p>${esc(consent.guardian_name || "")} · signed ${esc(formatDateTime(consent.signed_at))}</p><div class="signature">${esc(consent.signature_name || "")}</div>`;
    if (window.OperationsTools?.printDocument) window.OperationsTools.printDocument("Travel Consent", body);
  };

  AF.setParentBusRsvp = async function (gameId, teamId, studentEmail, studentName, status) {
    if (!supabaseClient || !currentSession) return;
    const email = String(studentEmail || "").trim().toLowerCase();
    if (!email) return;
    const { error } = await supabaseClient.from("csw_game_rsvps").upsert({
      game_id: gameId,
      team_id: teamId,
      student_email: email,
      student_name: studentName,
      status,
      submitted_by_email: String(currentSession.email || "").trim().toLowerCase()
    }, { onConflict: "game_id,student_email" });
    if (error) {
      toast("Could not save the bus RSVP: " + error.message, "error");
      return;
    }
    toast("Bus RSVP saved.", "success");
    const dashboard = afState.parentDashboard || {};
    void loadParentBusRsvps(dashboard.games || [], dashboard.students || []);
  };
  AF.renderParentPortal = renderParentPortal;

  function closeKioskOverlay() {
    $("attendance-kiosk")?.remove();
    $("attendance-lock-screen")?.remove();
    stopAttendanceCheckinPoll();
    afState.attendanceKioskActive = false;
    afState.attendanceLockActive = false;
    afState.attendanceSession = null;
    afState.attendanceSessionData = null;
    stopKioskHeartbeat();
    disarmKioskFullscreen();
    clearPersistedAttendanceKiosk();
    history.replaceState({ ...(history.state || {}), christwoodAttendance: false }, "", `${location.pathname}${location.search}${location.hash.replace(/^#attendance=.*$/, "")}`);
    routeAttendanceCheckin();
  }

  function attendanceRoster() {
    const teamId = afState.attendanceSession?.teamId || afState.attendanceSessionData?.teamId;
    const gameId = afState.attendanceSessionData?.gameId;
    const team = (state.teams || []).find(item => item.id === teamId);
    const rpcRoster = afState.attendanceSessionData?.roster || [];
    const project = player => ({
      name: player.name,
      email: String(player.email || "").toLowerCase(),
      number: player.number,
      position: player.position,
      title: player.title || ""
    });
    const teamRoster = (team?.roster || []).map(project).filter(player => player.email);
    const baseRoster = gameId
      ? (rpcRoster.length ? rpcRoster : teamRoster)
      : (teamRoster.length ? teamRoster : rpcRoster);
    if (!gameId) return baseRoster;
    const game = (state.games || []).find(item => String(item.id) === String(gameId));
    const participants = new Set((game?.participants || []).map(email => String(email).toLowerCase()));
    return participants.size ? baseRoster.filter(player => participants.has(player.email)) : baseRoster;
  }

  function attendanceCheckinSet() {
    return new Set((afState.attendanceSessionData?.checkins || []).map(item => String(item.email || "").toLowerCase()));
  }

  function attendanceStatusMap() {
    return new Map((afState.attendanceSessionData?.checkins || []).map(item => [
      String(item.email || "").toLowerCase(),
      item.status || "Present"
    ]));
  }

  function renderAttendanceKiosk() {
    if (!afState.attendanceKioskActive) return;
    const session = afState.attendanceSession;
    if (!session) return;
    const roster = attendanceRoster();
    const checked = attendanceCheckinSet();
    const statuses = attendanceStatusMap();
    const counts = { Present: 0, Tardy: 0, Excused: 0, Absent: 0 };
    statuses.forEach(status => { if (counts[status] !== undefined) counts[status] += 1; });
    const token = session.token;
    const link = `${location.origin}${location.pathname}#attendance=${encodeURIComponent(token)}`;
    let overlay = $("attendance-kiosk");
    if (!overlay) {
      document.body.insertAdjacentHTML("beforeend", `<div id="attendance-kiosk" class="fixed inset-0 z-[1000] bg-slate-950 text-white overflow-y-auto"></div>`);
      overlay = $("attendance-kiosk");
    }
    overlay.innerHTML = `
      <div class="max-w-3xl mx-auto px-4 py-8">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="text-[11px] font-bold uppercase tracking-widest text-sky-300">Attendance Mode${afState.attendanceLockActive ? " · Locked" : ""}</div>
            <h1 class="font-display text-3xl font-bold uppercase mt-1">${esc((state.teams || []).find(team => team.id === session.teamId)?.name || "Christwood Athletics")}</h1>
            <p class="text-sm text-slate-300 mt-1">Tap each athlete as they arrive. ${afState.attendanceLockActive ? "Ask a coach or AD to enter their password to exit." : "Lock is off for this session."}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" onclick="AdvancedFeatures.openAttendanceQr()" class="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold">Show QR</button>
            <button type="button" onclick="AdvancedFeatures.applyAttendanceAndExit()" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">Apply &amp; Exit</button>
            <button type="button" onclick="AdvancedFeatures.requestAttendanceExit()" class="px-4 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white text-xs font-bold">Exit</button>
          </div>
        </div>
        <div class="mt-5 rounded-2xl bg-white/10 border border-white/15 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>${roster.length} athlete(s) on roster</span>
            <span class="text-emerald-300 font-bold">${checked.size} marked</span>
          </div>
          <div class="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
            <span class="text-slate-300">Mark everyone:</span>
            ${["Present", "Tardy", "Excused", "Absent"].map(status => `<button type="button" onclick="AdvancedFeatures.attendanceBulkMark('${status}')" class="px-2.5 py-1.5 rounded-lg ${status === "Present" ? "bg-emerald-600 text-white" : status === "Absent" ? "bg-rose-600 text-white" : "bg-white/10 border border-white/20 text-white"} font-bold">${status}</button>`).join("")}
          </div>
          <div class="mt-3 grid grid-cols-4 gap-2 text-center text-[10px] font-bold uppercase tracking-wide">
            <div class="rounded-lg bg-emerald-500/15 text-emerald-200 py-1.5">Present ${counts.Present}</div>
            <div class="rounded-lg bg-amber-500/15 text-amber-200 py-1.5">Tardy ${counts.Tardy}</div>
            <div class="rounded-lg bg-sky-500/15 text-sky-200 py-1.5">Excused ${counts.Excused}</div>
            <div class="rounded-lg bg-rose-500/15 text-rose-200 py-1.5">Absent ${counts.Absent}</div>
          </div>
          <div class="mt-3 grid sm:grid-cols-2 gap-2">
            ${roster.map(player => {
              const isChecked = checked.has(player.email);
              const status = statuses.get(player.email) || "";
              return `<div class="rounded-xl border ${isChecked ? "border-emerald-400 bg-emerald-500/20" : "border-white/15 bg-white/5"} p-3">
                <div class="flex items-center justify-between gap-2">
                  <button type="button" onclick="AdvancedFeatures.attendanceKioskToggle('${esc(player.email)}')" class="flex-1 text-left">
                    <div class="font-bold">${esc(player.name || player.email)}</div>
                    <div class="text-[11px] text-slate-300">${player.number ? `#${esc(player.number)}` : ""}${player.position ? ` · ${esc(player.position)}` : ""}${player.title ? ` · ${esc(player.title)}` : ""}${isChecked ? " · Tap to undo" : ""}</div>
                  </button>
                  <select onchange="AdvancedFeatures.attendanceStatusChange('${esc(player.email)}', this.value)" class="px-2 py-1.5 rounded-lg border border-white/20 bg-slate-900 text-white text-[11px] font-bold">
                    <option value="" ${status ? "" : "selected"}>Unmarked</option>
                    ${["Present", "Tardy", "Excused", "Absent"].map(value => `<option value="${value}" ${status === value ? "selected" : ""}>${value}</option>`).join("")}
                  </select>
                </div>
              </div>`;
            }).join("") || `<p class="text-sm text-slate-300">No roster is available for this sport.</p>`}
          </div>
          <p class="mt-3 text-[11px] text-slate-300">Athletes left unmarked when you apply will use the school's default attendance status.</p>
        </div>
        <div class="mt-4 rounded-2xl bg-white/5 border border-white/10 p-4 text-xs text-slate-300">
          QR check-in link: <a class="text-sky-300 underline break-all" href="${esc(link)}">${esc(link)}</a>
        </div>
      </div>`;
  }
  AF.renderAttendanceKiosk = renderAttendanceKiosk;

  function readKioskStorage(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function writeKioskStorage(key, value) {
    try { localStorage.setItem(key, value); } catch {}
  }
  function removeKioskStorage(key) {
    try { localStorage.removeItem(key); } catch {}
  }
  function readKioskTabToken() {
    try { return sessionStorage.getItem(afState.attendanceKioskTabKey) || ""; } catch { return ""; }
  }
  function writeKioskTabToken(token) {
    try { sessionStorage.setItem(afState.attendanceKioskTabKey, token); } catch {}
  }
  function removeKioskTabToken() {
    try { sessionStorage.removeItem(afState.attendanceKioskTabKey); } catch {}
  }

  function persistAttendanceKiosk() {
    if (!afState.attendanceKioskActive || !afState.attendanceSession?.token) return;
    const payload = {
      id: afState.attendanceSession.id || afState.attendanceSessionData?.id || "",
      token: afState.attendanceSession.token,
      teamId: afState.attendanceSession.teamId || afState.attendanceSessionData?.teamId || "",
      practiceId: afState.attendanceSessionData?.practiceId || null,
      gameId: afState.attendanceSessionData?.gameId || null,
      lock: afState.attendanceLockActive,
      savedAt: Date.now()
    };
    writeKioskStorage(afState.attendanceKioskStorageKey, JSON.stringify(payload));
    writeKioskTabToken(payload.token);
  }

  function clearPersistedAttendanceKiosk() {
    removeKioskStorage(afState.attendanceKioskStorageKey);
    removeKioskStorage(afState.attendanceCrossTabKey);
    removeKioskTabToken();
    if (kioskRestoreRetryTimer) clearTimeout(kioskRestoreRetryTimer);
    kioskRestoreRetryTimer = null;
    hideAttendanceRestoreOverlay();
  }

  function startKioskHeartbeat() {
    if (!afState.attendanceKioskActive || !afState.attendanceLockActive) return;
    if (kioskHeartbeatTimer) clearInterval(kioskHeartbeatTimer);
    const beat = () => {
      if (!afState.attendanceKioskActive || !afState.attendanceLockActive || !afState.attendanceSession?.token) return;
      writeKioskStorage(afState.attendanceCrossTabKey, JSON.stringify({ token: afState.attendanceSession.token, at: Date.now() }));
    };
    beat();
    kioskHeartbeatTimer = setInterval(beat, 5000);
  }
  function stopKioskHeartbeat() {
    if (kioskHeartbeatTimer) clearInterval(kioskHeartbeatTimer);
    kioskHeartbeatTimer = null;
  }

  function showCrossTabLock() {
    if (document.getElementById("attendance-cross-tab-lock")) return;
    const overlay = document.createElement("div");
    overlay.id = "attendance-cross-tab-lock";
    overlay.className = "fixed inset-0 z-[1050] bg-slate-950 text-white flex items-center justify-center p-6";
    overlay.innerHTML = `
      <div class="max-w-md w-full rounded-2xl border border-white/15 bg-white/5 p-6 text-center">
        <div class="text-[11px] font-bold uppercase tracking-widest text-sky-300">Attendance Mode Active</div>
        <h2 class="font-display text-2xl font-bold uppercase mt-2">This Device Is In Use</h2>
        <p class="text-sm text-slate-300 mt-2">Attendance mode is locked in another tab. Return to that tab and ask the coach or AD to exit attendance mode before using the portal here.</p>
        <button type="button" onclick="AdvancedFeatures.checkAttendanceCrossTab()" class="mt-4 px-4 py-2 rounded-xl bg-white/10 border border-white/20 text-white text-xs font-bold">Check Again</button>
      </div>`;
    document.body.appendChild(overlay);
  }
  function hideCrossTabLock() {
    document.getElementById("attendance-cross-tab-lock")?.remove();
  }
  function checkCrossTabLock() {
    if (afState.attendanceKioskActive && afState.attendanceLockActive) { hideCrossTabLock(); return; }
    const raw = readKioskStorage(afState.attendanceCrossTabKey);
    if (!raw) { hideCrossTabLock(); return; }
    let data;
    try { data = JSON.parse(raw); } catch { hideCrossTabLock(); return; }
    const fresh = data?.at && Date.now() - data.at < 30000;
    const thisTabToken = readKioskTabToken();
    if (fresh && data.token && data.token !== thisTabToken) showCrossTabLock();
    else hideCrossTabLock();
  }
  AF.checkAttendanceCrossTab = checkCrossTabLock;

  let kioskFullscreenArmed = false;
  let kioskFullscreenHandler = null;
  function disarmKioskFullscreen() {
    if (!kioskFullscreenArmed) return;
    kioskFullscreenArmed = false;
    if (kioskFullscreenHandler) {
      document.removeEventListener("pointerdown", kioskFullscreenHandler, true);
      document.removeEventListener("keydown", kioskFullscreenHandler, true);
      kioskFullscreenHandler = null;
    }
  }
  function armKioskFullscreen() {
    if (kioskFullscreenArmed) return;
    kioskFullscreenArmed = true;
    kioskFullscreenHandler = () => {
      if (!afState.attendanceLockActive || document.fullscreenElement) {
        disarmKioskFullscreen();
        return;
      }
      requestKioskFullscreen();
    };
    document.addEventListener("pointerdown", kioskFullscreenHandler, true);
    document.addEventListener("keydown", kioskFullscreenHandler, true);
  }
  function requestKioskFullscreen() {
    if (!afState.attendanceLockActive || document.fullscreenElement) return;
    const el = document.documentElement;
    if (!el.requestFullscreen) return;
    try {
      const request = el.requestFullscreen({ navigationUI: "hide" });
      if (request && typeof request.then === "function") {
        request.then(() => {
          disarmKioskFullscreen();
        }).catch(() => {
          armKioskFullscreen();
        });
      } else {
        armKioskFullscreen();
      }
    } catch {
      armKioskFullscreen();
    }
  }
  function enterKioskFullscreen() {
    requestKioskFullscreen();
  }

  function showAttendanceRestoreOverlay() {
    if (document.getElementById("attendance-restore-overlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "attendance-restore-overlay";
    overlay.className = "fixed inset-0 z-[1040] bg-slate-950 text-white flex items-center justify-center p-6";
    overlay.innerHTML = `
      <div class="text-center">
        <div class="text-[11px] font-bold uppercase tracking-widest text-sky-300">Attendance Mode</div>
        <h2 class="font-display text-2xl font-bold uppercase mt-2">Restoring Locked Attendance</h2>
        <p class="text-sm text-slate-300 mt-2">Please wait...</p>
      </div>`;
    document.body.appendChild(overlay);
  }
  function hideAttendanceRestoreOverlay() {
    document.getElementById("attendance-restore-overlay")?.remove();
  }

  function showAttendanceLockScreen() {
    if (!afState.attendanceLockActive || !afState.attendanceKioskActive) return;
    if (document.getElementById("attendance-lock-screen")) return;
    const overlay = document.createElement("div");
    overlay.id = "attendance-lock-screen";
    overlay.className = "fixed inset-0 z-[1030] bg-slate-950/95 backdrop-blur flex items-center justify-center p-4";
    overlay.innerHTML = `
      <div class="bg-white rounded-2xl p-5 max-w-sm w-full">
        <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Attendance Mode Locked</h2>
        <p class="text-xs text-slate-500 mt-1">Enter the signed-in coach or AD password to resume attendance.</p>
        <form onsubmit="AdvancedFeatures.verifyAttendanceResume(event)" class="space-y-3 mt-4">
          <input id="attendance-resume-password" type="password" required autocomplete="current-password" placeholder="Coach / AD password" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
          <button type="submit" class="w-full px-4 py-2.5 rounded-xl bg-christwood-blue text-white text-xs font-bold">Resume Attendance</button>
        </form>
      </div>`;
    document.body.appendChild(overlay);
    enterKioskFullscreen();
    setTimeout(() => $("attendance-resume-password")?.focus(), 50);
  }

  AF.verifyAttendanceResume = async function (event) {
    event.preventDefault();
    enterKioskFullscreen();
    const password = $("attendance-resume-password")?.value || "";
    if (!password) return;
    if (!currentSession?.email) return toast("The signed-in account has no email address.", "error");
    const isolated = window.supabase.createClient(supabaseUrl(), state.supabaseConfig.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { error } = await isolated.auth.signInWithPassword({ email: currentSession.email, password });
    if (error) {
      toast("Password not accepted. Attendance mode remains locked.", "error");
      return;
    }
    await isolated.auth.signOut({ scope: "local" }).catch(() => {});
    $("attendance-lock-screen")?.remove();
    toast("Attendance mode resumed.", "success");
  };

  async function restoreAttendanceKiosk() {
    if (afState.attendanceKioskActive || afState.attendanceRestoreInFlight) return false;
    afState.attendanceRestoreInFlight = true;
    let restored = false;
    try {
      restored = await restoreAttendanceKioskInner();
    } finally {
      afState.attendanceRestoreInFlight = false;
    }
    if (!restored && !afState.attendanceKioskActive && readKioskStorage(afState.attendanceKioskStorageKey)) {
      showAttendanceRestoreOverlay();
      if (kioskRestoreRetryTimer) clearTimeout(kioskRestoreRetryTimer);
      kioskRestoreRetryTimer = setTimeout(() => {
        kioskRestoreRetryTimer = null;
        restoreAttendanceKiosk().catch(() => {});
      }, 3000);
    }
    return restored;
  }

  async function restoreAttendanceKioskInner() {
    const raw = readKioskStorage(afState.attendanceKioskStorageKey);
    if (!raw) { hideAttendanceRestoreOverlay(); return false; }
    let saved;
    try { saved = JSON.parse(raw); } catch { clearPersistedAttendanceKiosk(); hideAttendanceRestoreOverlay(); return false; }
    if (!saved?.token || !saved?.teamId) { clearPersistedAttendanceKiosk(); hideAttendanceRestoreOverlay(); return false; }
    if (!currentSession) return false;
    if (!["AD", "COACH"].includes(currentSession.role) && !featureLevel("attendance_mode", saved.teamId)) {
      clearPersistedAttendanceKiosk();
      hideAttendanceRestoreOverlay();
      return false;
    }
    if (!(await waitForSupabaseClient())) return false;
    const { data, error } = await supabaseClient.rpc("get_attendance_session", { p_token: saved.token });
    if (error) {
      if (/not found|does not exist|invalid/i.test(error.message || "")) {
        clearPersistedAttendanceKiosk();
        hideAttendanceRestoreOverlay();
      }
      return false;
    }
    if (!data?.isOpen) {
      clearPersistedAttendanceKiosk();
      hideAttendanceRestoreOverlay();
      return false;
    }
    afState.attendanceSession = {
      id: saved.id || data.id,
      token: saved.token,
      teamId: saved.teamId || data.teamId
    };
    afState.attendanceSessionData = data;
    afState.attendanceKioskActive = true;
    afState.attendanceLockActive = saved.lock !== false && data.kioskLock !== false;
    hideAttendanceRestoreOverlay();
    persistAttendanceKiosk();
    renderAttendanceKiosk();
    if (afState.attendanceLockActive) {
      activateKioskLock();
      enterKioskFullscreen();
      showAttendanceLockScreen();
      toast("Attendance mode restored and still locked. Enter the coach/AD password to resume.", "info");
    } else {
      toast("Attendance mode restored.", "info");
    }
    return true;
  }
  AF.restoreAttendanceKiosk = restoreAttendanceKiosk;

  AF.clearAttendanceKiosk = function () {
    closeKioskOverlay();
    deactivateKioskLock();
  };

  function activateKioskLock() {
    if (!afState.attendanceLockActive) return;
    history.pushState({ ...(history.state || {}), christwoodAttendance: true }, "", location.href);
    document.addEventListener("click", kioskClickGuard, true);
    document.addEventListener("keydown", kioskKeyGuard, true);
    window.addEventListener("popstate", kioskPopGuard);
    startKioskHeartbeat();
  }
  function deactivateKioskLock() {
    afState.attendanceLockActive = false;
    document.removeEventListener("click", kioskClickGuard, true);
    document.removeEventListener("keydown", kioskKeyGuard, true);
    window.removeEventListener("popstate", kioskPopGuard);
    stopKioskHeartbeat();
    disarmKioskFullscreen();
    clearPersistedAttendanceKiosk();
  }
  function kioskClickGuard(event) {
    if (!afState.attendanceLockActive) return;
    if (event.target.closest("#attendance-kiosk, #attendance-password-modal, #attendance-qr-modal, #attendance-lock-screen, #attendance-cross-tab-lock")) return;
    event.preventDefault();
    event.stopPropagation();
  }
  function kioskKeyGuard(event) {
    if (!afState.attendanceLockActive) return;
    const key = String(event.key || "");
    const lower = key.toLowerCase();
    const target = event.target instanceof Element ? event.target : null;
    const textField = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
    const clipboardKey = textField && ["a", "c", "v", "x"].includes(lower);
    const shortcut = key === "Escape" || key === "F5" || key === "F11" ||
      ((event.ctrlKey || event.metaKey) && !clipboardKey);
    if (!shortcut) return;
    event.preventDefault();
    event.stopPropagation();
  }
  function kioskPopGuard() {
    if (!afState.attendanceLockActive) return;
    history.pushState({ ...(history.state || {}), christwoodAttendance: true }, "", location.href);
  }

  function attendanceLinkFailure(message) {
    return /expired|revoked|closed|not valid|not found/i.test(String(message || ""));
  }

  AF.startAttendanceMode = async function (teamId, practiceId = "", gameId = "") {
    if (!supabaseClient) return toast("The portal is not connected right now.", "error");
    if (!teamId) return toast("Choose a sport.", "error");
    if (!featureLevel("attendance_mode", teamId)) return toast("You do not have attendance access for this sport.", "error");
    if (!practiceId && !gameId) return toast("Choose the practice or game you are taking attendance for.", "error");
    const lockRequested = isStaff() && afState.preferences.attendance_lock !== false;
    if (lockRequested) {
      afState.attendanceLockActive = true;
      enterKioskFullscreen();
    }
    const { data, error } = await supabaseClient.functions.invoke("attendance-token", {
      body: {
        action: "create",
        teamId,
        practiceId: practiceId || null,
        gameId: gameId || null,
        kioskLock: lockRequested
      }
    });
    if (error || data?.error || !data?.token) {
      if (lockRequested) {
        afState.attendanceLockActive = false;
        disarmKioskFullscreen();
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      }
      return toast("Could not start attendance mode: " + (data?.error || error?.message || "No attendance link was returned."), "error");
    }
    afState.attendanceSession = { ...data, teamId };
    afState.attendanceKioskActive = true;
    afState.attendanceLockActive = lockRequested;
    await AF.refreshAttendanceSession();
    if (!afState.attendanceKioskActive) return;
    persistAttendanceKiosk();
    renderAttendanceKiosk();
    if (afState.attendanceLockActive) {
      activateKioskLock();
      enterKioskFullscreen();
    }
    toast(lockRequested
      ? "Attendance mode started. The page and tab lock is on."
      : "Attendance mode started.", "success");
  };

  AF.refreshAttendanceSession = async function () {
    if (!supabaseClient || !afState.attendanceSession?.token) return null;
    const { data, error } = await supabaseClient.rpc("get_attendance_session", { p_token: afState.attendanceSession.token });
    if (error) {
      if (attendanceLinkFailure(error.message) && afState.attendanceKioskActive) {
        toast("This attendance link is no longer valid. Start a new session.", "error");
        closeKioskOverlay();
        deactivateKioskLock();
      } else {
        toast("Could not refresh attendance: " + error.message, "error");
      }
      return null;
    }
    afState.attendanceSessionData = data;
    if (data && !data.isOpen && afState.attendanceKioskActive) {
      const message = data.status === "expired"
        ? "This attendance link has expired. Start a new session."
        : data.status === "revoked"
          ? "This attendance link was revoked. Start a new session."
          : "This attendance session is closed.";
      toast(message, "error");
      closeKioskOverlay();
      deactivateKioskLock();
    }
    return data;
  };

  AF.attendanceKioskCheckIn = async function (email) {
    await AF.attendanceCheckIn(email, "kiosk");
  };

  AF.attendanceKioskToggle = async function (email) {
    const normalized = String(email || "").toLowerCase();
    if (attendanceCheckinSet().has(normalized)) {
      await AF.attendanceCheckOut(normalized);
    } else {
      await AF.attendanceCheckIn(normalized, "kiosk");
    }
  };

  AF.attendanceStatusChange = async function (email, status) {
    if (!status) return AF.attendanceCheckOut(email);
    return AF.attendanceSetStatus(email, status);
  };

  AF.attendanceSetStatus = async function (email, status) {
    const token = afState.attendanceSession?.token || afState.attendanceSessionData?.token;
    if (!token) return toast("Attendance session not found.", "error");
    if (!navigator.onLine) return toast("Reconnect to change an athlete's status.", "error");
    const { data, error } = await supabaseClient.rpc("attendance_set_status", {
      p_token: token,
      p_student_email: String(email || "").toLowerCase(),
      p_status: status
    });
    if (error) {
      toast("Could not update attendance: " + error.message, "error");
      return;
    }
    await AF.refreshAttendanceSession();
    renderAttendanceKiosk();
    toast(`${data?.name || "Athlete"} marked ${status.toLowerCase()}.`, "success");
  };

  AF.attendanceBulkMark = async function (status) {
    const token = afState.attendanceSession?.token || afState.attendanceSessionData?.token;
    if (!token) return toast("Attendance session not found.", "error");
    if (!navigator.onLine) return toast("Reconnect to mark the whole roster.", "error");
    const { data, error } = await supabaseClient.rpc("attendance_bulk_mark", {
      p_token: token,
      p_status: status
    });
    if (error) return toast("Could not mark the roster: " + error.message, "error");
    await AF.refreshAttendanceSession();
    renderAttendanceKiosk();
    toast(`Marked ${data || 0} athlete(s) ${status.toLowerCase()}.`, "success");
  };

  AF.attendanceCheckIn = async function (email, method = "kiosk") {
    const token = afState.attendanceSession?.token || afState.attendanceSessionData?.token;
    if (!token) return toast("Attendance session not found.", "error");
    const normalized = String(email || "").toLowerCase();
    if (attendanceCheckinSet().has(normalized)) return;
    if (!navigator.onLine) {
      const queue = JSON.parse(localStorage.getItem(afState.offlineQueueKey) || "[]");
      queue.push({ token, email: normalized, method, op: "checkin", at: Date.now() });
      localStorage.setItem(afState.offlineQueueKey, JSON.stringify(queue.slice(-500)));
      afState.attendanceSessionData = afState.attendanceSessionData || {};
      afState.attendanceSessionData.checkins = [...(afState.attendanceSessionData.checkins || []), { email: normalized, method, checkedInAt: new Date().toISOString() }];
      renderAttendanceKiosk();
      toast("Offline: check-in saved on this device and will sync when the connection returns.", "info");
      return;
    }
    const { data, error } = await supabaseClient.rpc("attendance_check_in", {
      p_token: token,
      p_student_email: email,
      p_method: method
    });
    if (error) {
      toast("Could not check in: " + error.message, "error");
      if (attendanceLinkFailure(error.message)) {
        closeKioskOverlay();
        deactivateKioskLock();
      }
      return;
    }
    await AF.refreshAttendanceSession();
    renderAttendanceKiosk();
    if (data?.already) toast(`${data.name || "Athlete"} was already checked in.`, "info");
    else toast(`${data?.name || "Athlete"} checked in.`, "success");
  };

  function removeLocalPracticeAttendance(email) {
    const practiceId = afState.attendanceSessionData?.practiceId;
    const teamId = afState.attendanceSessionData?.teamId;
    if (!practiceId || !teamId) return;
    const practice = (state.practices || []).find(item => item.id === practiceId && item.teamId === teamId);
    if (practice?.attendance) delete practice.attendance[String(email || "").toLowerCase()];
    if (typeof renderAdminPractices === "function") renderAdminPractices();
    if (typeof renderAttendanceSummary === "function") renderAttendanceSummary();
  }

  AF.attendanceCheckOut = async function (email) {
    const token = afState.attendanceSession?.token || afState.attendanceSessionData?.token;
    if (!token) return toast("Attendance session not found.", "error");
    const normalized = String(email || "").toLowerCase();
    if (!navigator.onLine) {
      const queue = JSON.parse(localStorage.getItem(afState.offlineQueueKey) || "[]");
      queue.push({ token, email: normalized, op: "checkout", at: Date.now() });
      localStorage.setItem(afState.offlineQueueKey, JSON.stringify(queue.slice(-500)));
      afState.attendanceSessionData = afState.attendanceSessionData || {};
      afState.attendanceSessionData.checkins = (afState.attendanceSessionData.checkins || [])
        .filter(item => String(item.email || "").toLowerCase() !== normalized);
      removeLocalPracticeAttendance(normalized);
      renderAttendanceKiosk();
      toast("Offline: check-out saved on this device and will sync when the connection returns.", "info");
      return;
    }
    const { data, error } = await supabaseClient.rpc("attendance_check_out", {
      p_token: token,
      p_student_email: normalized
    });
    if (error) {
      toast("Could not undo check-in: " + error.message, "error");
      if (attendanceLinkFailure(error.message)) {
        closeKioskOverlay();
        deactivateKioskLock();
      }
      return;
    }
    await AF.refreshAttendanceSession();
    removeLocalPracticeAttendance(normalized);
    renderAttendanceKiosk();
    toast(`${data?.name || "Athlete"} check-in removed.`, "success");
  };

  async function flushAttendanceQueue() {
    const queue = JSON.parse(localStorage.getItem(afState.offlineQueueKey) || "[]");
    if (!queue.length || !supabaseClient) return;
    const remaining = [];
    for (const item of queue) {
      const { error } = item.op === "checkout"
        ? await supabaseClient.rpc("attendance_check_out", {
          p_token: item.token,
          p_student_email: item.email
        })
        : await supabaseClient.rpc("attendance_check_in", {
          p_token: item.token,
          p_student_email: item.email,
          p_method: item.method
        });
      if (error && !attendanceLinkFailure(error.message)) remaining.push(item);
    }
    localStorage.setItem(afState.offlineQueueKey, JSON.stringify(remaining));
    if (remaining.length !== queue.length) toast("Offline attendance synced.", "success");
    return { synced: queue.length - remaining.length, remaining: remaining.length };
  }
  AF.flushAttendanceQueue = flushAttendanceQueue;

  AF.openAttendanceQr = function () {
    const token = afState.attendanceSession?.token;
    if (!token) return;
    const expiresAt = afState.attendanceSession?.expiresAt;
    const link = `${location.origin}${location.pathname}#attendance=${encodeURIComponent(token)}`;
    const modal = document.createElement("div");
    modal.id = "attendance-qr-modal";
    modal.className = "fixed inset-0 z-[1010] bg-slate-950/80 flex items-center justify-center p-4";
    modal.innerHTML = `
      <div class="bg-white rounded-2xl p-5 max-w-sm w-full text-center">
        <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Scan to Check In</h2>
        <p class="text-xs text-slate-500 mt-1">Students must sign in to check in. Signed-out visitors cannot check off attendance.</p>
        <img src="https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(link)}" alt="Attendance check-in QR code" class="mx-auto my-4 rounded-xl border border-slate-200" />
        <div class="text-[10px] text-slate-500 break-all">${esc(link)}</div>
        ${expiresAt ? `<div class="text-[11px] text-slate-500 mt-2">This link expires ${esc(formatDateTime(expiresAt))}.</div>` : ""}
        <button type="button" onclick="document.getElementById('attendance-qr-modal').remove()" class="mt-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Close</button>
      </div>`;
    document.body.appendChild(modal);
  };

  function promptAttendancePassword(callback) {
    if (afState.attendanceExitPromptOpen) return;
    afState.attendanceExitPromptOpen = true;
    const modal = document.createElement("div");
    modal.id = "attendance-password-modal";
    modal.className = "fixed inset-0 z-[1020] bg-slate-950/80 flex items-center justify-center p-4";
    modal.innerHTML = `
      <div class="bg-white rounded-2xl p-5 max-w-sm w-full">
        <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">Exit Attendance Mode</h2>
        <p class="text-xs text-slate-500 mt-1">Enter the signed-in coach or AD password to unlock this device.</p>
        <form onsubmit="AdvancedFeatures.verifyAttendanceExit(event)" class="space-y-3 mt-4">
          <input id="attendance-exit-password" type="password" required autocomplete="current-password" placeholder="Coach / AD password" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
          <div class="flex gap-2">
            <button type="button" onclick="document.getElementById('attendance-password-modal').remove(); AdvancedFeatures.state.attendanceExitPromptOpen = false;" class="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold">Cancel</button>
            <button type="submit" class="flex-1 px-4 py-2.5 rounded-xl bg-christwood-blue text-white text-xs font-bold">Unlock</button>
          </div>
        </form>
      </div>`;
    document.body.appendChild(modal);
    setTimeout(() => $("attendance-exit-password")?.focus(), 50);
    afState.attendanceExitCallback = callback;
  }

  AF.revokeAttendanceSession = async function () {
    const sessionId = afState.attendanceSession?.id;
    if (!sessionId || !supabaseClient) return true;
    const { data, error } = await supabaseClient.functions.invoke("attendance-token", {
      body: { action: "revoke", sessionId }
    });
    if (!error && !data?.error) return true;
    const { error: rpcError } = await supabaseClient.rpc("close_attendance_session", { p_session_id: sessionId });
    if (!rpcError) return true;
    console.error("Could not revoke attendance link:", data?.error || error?.message || rpcError.message);
    return false;
  };

  AF.requestAttendanceExit = async function ({ revoked = false } = {}) {
    const finish = async () => {
      if (!revoked) {
        const ok = await AF.revokeAttendanceSession();
        if (!ok) toast("The attendance link could not be revoked. It will expire automatically.", "error");
      }
      closeKioskOverlay();
      deactivateKioskLock();
      toast("Attendance mode unlocked and the link is revoked.", "success");
    };
    if (!afState.attendanceLockActive) {
      await finish();
      return;
    }
    promptAttendancePassword(() => {
      finish();
    });
  };

  AF.verifyAttendanceExit = async function (event) {
    event.preventDefault();
    const password = $("attendance-exit-password")?.value || "";
    if (!password) return;
    if (!currentSession?.email) return toast("The signed-in account has no email address.", "error");
    const isolated = window.supabase.createClient(supabaseUrl(), state.supabaseConfig.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { error } = await isolated.auth.signInWithPassword({ email: currentSession.email, password });
    if (error) {
      toast("Password not accepted. Attendance mode remains locked.", "error");
      return;
    }
    await isolated.auth.signOut({ scope: "local" }).catch(() => {});
    $("attendance-password-modal")?.remove();
    afState.attendanceExitPromptOpen = false;
    const callback = afState.attendanceExitCallback;
    afState.attendanceExitCallback = null;
    if (callback) callback();
  };

  AF.applyAttendanceAndExit = async function () {
    if (!afState.attendanceSession?.id) return;
    const sessionId = afState.attendanceSession.id;
    const teamId = afState.attendanceSession.teamId || afState.attendanceSessionData?.teamId;
    const practiceId = afState.attendanceSessionData?.practiceId;
    const gameId = afState.attendanceSessionData?.gameId;
    const level = featureLevel("attendance_mode", teamId);
    if (!practiceId && !gameId) {
      toast("No practice or game is linked to this session, so there is nothing to apply.", "error");
    } else if (level === "limited") {
      const requestId = await submitAccessRequest(
        "attendance_mode",
        "attendance_apply",
        teamId,
        "Apply attendance session for review",
        { sessionId }
      );
      if (!requestId) return;
      toast("Attendance sent for review. An AD or coach must approve it before it is applied.", "info");
    } else if (level === "full") {
      const { data, error } = await supabaseClient.rpc("apply_attendance_session", { p_session_id: sessionId });
      if (error) return toast("Attendance was not applied: " + error.message, "error");
      toast(`${data || 0} ${gameId ? "game" : "practice"} attendance record(s) updated.`, "success");
      if (practiceId && typeof loadPracticeOperations === "function") await loadPracticeOperations(true);
      if (typeof renderAdminPractices === "function") renderAdminPractices();
      if (typeof renderAttendanceSummary === "function") renderAttendanceSummary();
      if (gameId && typeof renderAdminGamesTable === "function") renderAdminGamesTable();
    } else {
      return toast("You do not have attendance access for this sport.", "error");
    }
    const revoked = await AF.revokeAttendanceSession();
    if (!revoked) toast("The attendance link could not be revoked. It will expire automatically.", "error");
    await AF.requestAttendanceExit({ revoked });
  };

  function routeAttendanceCheckin() {
    if (afState.attendanceKioskActive) return;
    const match = location.hash.match(/^#attendance=(.+)$/);
    const view = $("attendance-checkin-view");
    if (!view) return;
    if (!match) {
      document.body.classList.remove("attendance-route-active");
      view.classList.add("hidden");
      stopAttendanceCheckinPoll();
      const publicView = $("public-view");
      if (publicView && !document.querySelector("#sport-detail-view:not(.hidden), #custom-page-view:not(.hidden), #big-event-view:not(.hidden), #page-editor-view:not(.hidden), #big-event-editor-view:not(.hidden), #team-chat-view:not(.hidden), #student-portal-view:not(.hidden), #feature-guide-view:not(.hidden), #admin-view:not(.hidden), #parent-portal-view:not(.hidden)")) {
        publicView.classList.remove("hidden");
      }
      return;
    }
    document.body.classList.add("attendance-route-active");
    ["public-view", "sport-detail-view", "custom-page-view", "big-event-view", "page-editor-view", "big-event-editor-view", "team-chat-view", "student-portal-view", "feature-guide-view", "admin-view", "parent-portal-view"].forEach(id => $(id)?.classList.add("hidden"));
    view.classList.remove("hidden");
    window.scrollTo(0, 0);
    renderAttendanceCheckinPage(decodeURIComponent(match[1]));
  }
  AF.routeAttendanceCheckin = routeAttendanceCheckin;

  AF.leaveAttendanceLink = function () {
    history.replaceState(null, "", `${location.pathname}${location.search}`);
    routeAttendanceCheckin();
  };

  async function waitForSupabaseClient(timeoutMs = 10000) {
    const startedAt = Date.now();
    while (!supabaseClient && Date.now() - startedAt < timeoutMs) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return Boolean(supabaseClient);
  }

  function stopAttendanceCheckinPoll() {
    if (attendanceCheckinPollTimer) clearInterval(attendanceCheckinPollTimer);
    attendanceCheckinPollTimer = null;
  }

  function startAttendanceCheckinPoll(token) {
    stopAttendanceCheckinPoll();
    attendanceCheckinPollTimer = setInterval(async () => {
      if (document.hidden || afState.attendanceKioskActive) return;
      const match = location.hash.match(/^#attendance=(.+)$/);
      if (!match || decodeURIComponent(match[1]) !== token) {
        stopAttendanceCheckinPoll();
        return;
      }
      if (!supabaseClient) return;
      const { data, error } = await supabaseClient.rpc("get_attendance_session", { p_token: token });
      if (error || !data || !data.isOpen) {
        stopAttendanceCheckinPoll();
        renderAttendanceCheckinPage(token);
      }
    }, 15000);
  }

  async function renderAttendanceCheckinPage(token) {
    stopAttendanceCheckinPoll();
    const message = $("attendance-checkin-message");
    const content = $("attendance-checkin-content");
    if (!content) return;
    content.innerHTML = `<p class="text-sm text-slate-500">Loading roster...</p>`;
    if (message) message.textContent = "Checking the session...";
    if (!(await waitForSupabaseClient())) {
      if (message) message.textContent = "The portal is still connecting.";
      content.innerHTML = `<p class="text-sm text-rose-700">Could not connect to the portal. Refresh this page and try again.</p>`;
      return;
    }

    let data;
    try {
      const result = await supabaseClient.rpc("get_attendance_session", { p_token: token });
      if (result.error) throw result.error;
      data = result.data;
    } catch (error) {
      if (message) message.textContent = "This attendance link is not available.";
      content.innerHTML = `<p class="text-sm text-rose-700">${esc(error?.message || "Could not load this attendance session.")}</p>`;
      return;
    }
    if (!data) {
      if (message) message.textContent = "This attendance link is not available.";
      content.innerHTML = `<p class="text-sm text-rose-700">Could not load this attendance session.</p>`;
      return;
    }

    if (!data.isOpen) {
      const status = data.status || "closed";
      const closedMessage = status === "expired"
        ? "This attendance link has expired. Ask a coach or AD for a new link."
        : status === "revoked"
          ? "This attendance link was revoked. Ask a coach or AD for a new link."
          : "This attendance session has been closed. Check-ins are no longer accepted.";
      if (message) {
        message.textContent = status === "expired"
          ? "This attendance link has expired."
          : status === "revoked"
            ? "This attendance link was revoked."
            : "This attendance session is closed.";
      }
      content.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">${closedMessage}</div>`;
      return;
    }

    const signedInRole = currentSession?.role || "";
    const signedInEmail = String(currentSession?.email || "").toLowerCase();
    const signedInStaff = ["AD", "COACH"].includes(signedInRole);
    const signedInStudent = signedInRole === "STUDENT" && Boolean(signedInEmail);
    const authenticated = Boolean(currentSession) && data.authenticated !== false;
    const signInButtons = `<button type="button" onclick="openStudentLoginModal()" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-xs font-bold">Student sign in</button>
      <button type="button" onclick="openLoginModal()" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-bold">Staff sign in</button>`;

    if (!authenticated) {
      if (message) message.textContent = "Sign in to view the roster and check in.";
      content.innerHTML = `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        <strong>Sign-in required.</strong> The roster is only shown to signed-in students and staff.
        <div class="mt-3 flex flex-wrap gap-2">${signInButtons}</div>
      </div>`;
      startAttendanceCheckinPoll(token);
      return;
    }

    if (!signedInStaff && !signedInStudent) {
      if (message) message.textContent = "Only students and staff can check in.";
      content.innerHTML = `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"><strong>Only students and staff can check in.</strong> Ask a coach or AD for help with this roster.</div>`;
      startAttendanceCheckinPoll(token);
      return;
    }

    if (signedInStaff && data.canManage === false) {
      if (message) message.textContent = "You are not assigned to this sport.";
      content.innerHTML = `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"><strong>You are not assigned to this sport.</strong> Ask an Athletic Director for access.</div>`;
      startAttendanceCheckinPoll(token);
      return;
    }

    const checked = new Set((data.checkins || []).map(item => String(item.email || "").toLowerCase()));
    const game = data.gameId
      ? (state.games || []).find(item => String(item.id) === String(data.gameId))
      : null;
    const participantEmails = new Set((game?.participants || []).map(email => String(email).toLowerCase()));
    const roster = (data.roster || []).filter(player =>
      !participantEmails.size || participantEmails.has(String(player.email || "").toLowerCase())
    );
    const ownRow = roster.find(player => String(player.email || "").toLowerCase() === signedInEmail);

    if (message) {
      if (signedInStaff) message.textContent = "Tap an athlete to check them in.";
      else if (!ownRow) message.textContent = "Your account is not on this roster.";
      else message.textContent = "Tap your name to check in.";
    }

    let signInNotice = "";
    if (signedInStudent && !ownRow) {
      signInNotice = `<div class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <strong>Your account is not on this roster.</strong> Ask a coach or AD to add you before checking in.
        </div>`;
    }

    content.innerHTML = `
      <div class="text-xs text-slate-500 mb-3">${esc((state.teams || []).find(team => team.id === data.teamId)?.name || "Christwood Athletics")}</div>
      ${signInNotice}
      <div class="space-y-2 ${signInNotice ? "mt-3" : ""}">
        ${roster.length ? roster.map(player => {
          const playerEmail = String(player.email || "").toLowerCase();
          const isChecked = checked.has(playerEmail);
          const isSelf = signedInStudent && playerEmail === signedInEmail;
          const canAct = data.isOpen && (signedInStaff || isSelf);
          const canCheckIn = canAct && !isChecked;
          const canUndo = canAct && isChecked;
          const action = canCheckIn
            ? `onclick="AdvancedFeatures.publicAttendanceCheckIn('${esc(token)}', '${esc(player.email)}')"`
            : (canUndo ? `onclick="AdvancedFeatures.publicAttendanceCheckOut('${esc(token)}', '${esc(player.email)}')"` : "disabled");
          return `<button type="button" ${action} class="w-full text-left rounded-xl border ${isChecked ? "border-emerald-300 bg-emerald-50" : "border-slate-200 bg-white"} p-3 ${canCheckIn || canUndo ? "hover:bg-sky-50" : "opacity-75"}">
            <div class="flex items-center justify-between">
              <div>
                <div class="font-bold text-slate-900">${esc(player.name || player.email)}</div>
                <div class="text-[11px] text-slate-500">${player.number ? `#${esc(player.number)}` : ""}${player.position ? ` · ${esc(player.position)}` : ""}${isSelf ? " · You" : ""}</div>
              </div>
              <span class="text-lg">${isChecked ? "✓" : "○"}</span>
            </div>
          </button>`;
        }).join("") : `<p class="text-sm text-slate-500">No roster is available for this sport.</p>`}
      </div>`;
    startAttendanceCheckinPoll(token);
  }

  AF.publicAttendanceCheckIn = async function (token, email) {
    const method = ["AD", "COACH"].includes(currentSession?.role) ? "staff" : "qr";
    const { data, error } = await supabaseClient.rpc("attendance_check_in", {
      p_token: token,
      p_student_email: email,
      p_method: method
    });
    if (error) {
      toast("Could not check in: " + error.message, "error");
      renderAttendanceCheckinPage(token);
      return;
    }
    toast(`${data?.name || "Athlete"} checked in.`, "success");
    renderAttendanceCheckinPage(token);
  };

  AF.publicAttendanceCheckOut = async function (token, email) {
    const { data, error } = await supabaseClient.rpc("attendance_check_out", {
      p_token: token,
      p_student_email: email
    });
    if (error) {
      toast("Could not undo check-in: " + error.message, "error");
      renderAttendanceCheckinPage(token);
      return;
    }
    toast(`${data?.name || "Athlete"} check-in removed.`, "success");
    renderAttendanceCheckinPage(token);
  };

  AF.renderAll = function () {
    renderNotificationBell();
    if (role() === "PARENT") renderParentPortal();
    if (isStaff()) {
      loadLiveGames();
      if (typeof AF.renderAdminExtras === "function") AF.renderAdminExtras();
    }
    if (!$("public-view")?.classList.contains("hidden")) {
      loadLiveGames();
      loadPublicExtras();
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => AF.init());
  else AF.init();
})();


