(function () {
  "use strict";

  const STORAGE_PREFIX = "christwood-admin-workspace:";
  const VIEW_MODES = new Set(["classic", "browser", "focus", "launchpad"]);
  const root = typeof window !== "undefined" ? window : globalThis;
  const $ = id => typeof document !== "undefined" ? document.getElementById(id) : null;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  let initialized = false;
  let mode = "classic";
  let tabs = [];
  let activeId = "";
  let history = [];
  let historyIndex = -1;
  let palettePurpose = "new-tab";
  let loadedForUser = "";
  let closedTabs = [];
  let omniboxOpen = false;
  let omniboxQuery = "";
  let omniboxIndex = 0;
  let newTabQuery = "";
  let dragTabId = "";
  let tabMenu = null;
  let splitOpen = false;
  let splitActive = false;
  let splitLeftTab = "";
  let splitRightTab = "";
  let splitLeftId = "";
  let splitRightId = "";
  let browserFullscreen = false;
  // Each tab keeps its own iframe so switching tabs never rerenders its page.
  const browserFrames = new Map();
  let floatingSeq = 0;
  let floatingZ = 40;
  let panelResizeArmed = false;
  let panelSizeSaveTimer = 0;
  let panelResizeObserver = null;
  const PANEL_SIZE_KEY = "christwood_admin_panel_size_v1";

  function sessionId() {
    try {
      return typeof currentSession !== "undefined" && currentSession?.id ? currentSession.id : "guest";
    } catch {
      return "guest";
    }
  }

  function storageKey() {
    return `${STORAGE_PREFIX}${sessionId()}`;
  }

  function config() {
    return root.getAdminNavConfig?.() || { groups: [], meta: {} };
  }

  function isAllowed(tab) {
    const meta = config().meta[tab];
    if (!meta) return false;
    if (typeof root.isAdminTabAllowed === "function") return root.isAdminTabAllowed(tab);
    return !meta.adOnly || (typeof currentSession !== "undefined" && currentSession?.role === "AD");
  }

  function normalizeTab(tab) {
    return tab === "honors" ? "awards" : tab;
  }

  function paneMode() {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("pane") === "1";
  }

  function adminTabUrl(tab = "", { pane = false } = {}) {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "#view/admin";
    if (tab) url.searchParams.set("adminTab", normalizeTab(tab));
    if (pane) url.searchParams.set("pane", "1");
    return url.toString();
  }

  function applyAdminTabRequest() {
    if (typeof window === "undefined") return;
    const value = new URLSearchParams(window.location.search).get("adminTab") || "";
    const tab = normalizeTab(value);
    if (!tab || !isAllowed(tab)) return;
    setTimeout(() => root.switchAdminTab?.(tab, { persist: false, scroll: false }), 0);
  }

  function tabLabel(tab) {
    return config().meta[tab]?.label || "Section";
  }

  function defaultTab() {
    const preferred = (typeof currentSession !== "undefined" && currentSession?.role === "AD") ? "dashboard" : "games";
    return isAllowed(preferred) ? preferred : (config().groups.flatMap(group => group.tabs).find(isAllowed) || "dashboard");
  }

  function uid() {
    return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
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

  function readState() {
    closedTabs = [];
    let saved = {};
    try {
      saved = typeof localStorage === "undefined" ? {} : JSON.parse(localStorage.getItem(storageKey()) || "{}") || {};
    } catch {
      saved = {};
    }
    const meta = config().meta;
    tabs = Array.isArray(saved.tabs)
      ? saved.tabs
        .map(entry => entry && entry.id ? { id: String(entry.id), tab: normalizeTab(entry.tab), pinned: Boolean(entry.pinned) } : null)
        .filter(entry => entry && meta[entry.tab] && isAllowed(entry.tab))
      : [];
    activeId = typeof saved.activeId === "string" ? saved.activeId : "";
    if (!tabs.length) {
      const tab = normalizeTab(defaultTab());
      tabs = [{ id: uid(), tab, pinned: false }];
      activeId = tabs[0].id;
    }
    if (!tabs.some(entry => entry.id === activeId)) activeId = tabs[0].id;
    history = Array.isArray(saved.history) ? saved.history.filter(id => tabs.some(entry => entry.id === id)) : [];
    historyIndex = Number.isInteger(saved.historyIndex) ? saved.historyIndex : history.length - 1;
    if (!history.length) {
      history = [activeId];
      historyIndex = 0;
    }
    if (historyIndex < 0 || historyIndex >= history.length) historyIndex = history.length - 1;
    const savedLeft = normalizeTab(saved.splitLeftTab || "");
    const savedRight = normalizeTab(saved.splitRightTab || "");
    const validPair = Boolean(savedLeft && savedRight &&
      meta[savedLeft] && isAllowed(savedLeft) && meta[savedRight] && isAllowed(savedRight));
    const wantsOpen = saved.splitOpen !== undefined ? Boolean(saved.splitOpen) : Boolean(saved.splitActive);
    browserFullscreen = Boolean(saved.browserFullscreen);
    splitOpen = Boolean(validPair && wantsOpen);
    splitActive = Boolean(splitOpen && saved.splitActive);
    splitLeftTab = splitOpen ? savedLeft : "";
    splitRightTab = splitOpen ? savedRight : "";
    splitLeftId = "";
    splitRightId = "";
    if (splitOpen) {
      const findEntry = (id, tab) => tabs.find(entry => entry.id === id && entry.tab === tab) ||
        tabs.find(entry => entry.tab === tab) || ensureTabEntry(tab);
      splitLeftId = findEntry(saved.splitLeftId, savedLeft).id;
      splitRightId = findEntry(saved.splitRightId, savedRight).id;
      if (!splitActive && (activeId === splitLeftId || activeId === splitRightId)) {
        const fallback = tabs.find(entry => entry.id !== splitLeftId && entry.id !== splitRightId && isAllowed(entry.tab));
        if (fallback) activeId = fallback.id;
      }
    }
  }

  function persist() {
    try {
      if (typeof localStorage === "undefined" || paneMode()) return;
      localStorage.setItem(storageKey(), JSON.stringify({
        tabs, activeId, history, historyIndex,
        splitOpen, splitActive, splitLeftTab, splitRightTab, splitLeftId, splitRightId,
        browserFullscreen
      }));
    } catch {
      // The workspace still works for this session.
    }
  }

  function pushHistory(id) {
    if (!id) return;
    if (history[historyIndex] === id) return;
    history = history.slice(0, historyIndex + 1);
    history.push(id);
    if (history.length > 50) history.shift();
    historyIndex = history.length - 1;
  }

  function syncModeVisibility() {
    const admin = $("admin-view");
    if (!admin) return;
    admin.classList.toggle("admin-workspace-browser", mode === "browser");
    admin.classList.toggle("admin-workspace-focus", mode === "focus");
    admin.classList.toggle("admin-workspace-launchpad", mode === "launchpad");
    admin.classList.toggle("admin-workspace-fullscreen", browserFullscreen);
    const immersive = mode === "browser" && browserFullscreen;
    document.documentElement?.classList.toggle("admin-browser-immersive", immersive);
    $("admin-browser-bar")?.classList.toggle("hidden", mode !== "browser");
    $("admin-browser-view")?.classList.toggle("hidden", mode !== "browser" || splitActive);
    $("admin-focus-bar")?.classList.toggle("hidden", mode !== "focus");
    $("admin-launchpad")?.classList.toggle("hidden", mode !== "launchpad");
    $("admin-layout")?.classList.toggle("hidden", mode === "launchpad");
  }

  const browserIcons = {
    back: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5"/></svg>`,
    forward: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5"/></svg>`,
    plus: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11"/></svg>`,
    search: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="8.75" cy="8.75" r="4.75"/><path d="m12.25 12.25 4 4"/></svg>`,
    lock: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="9" width="11" height="7.5" rx="1.8"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/></svg>`,
    grid: `<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="5" r="1.3"/><circle cx="10" cy="5" r="1.3"/><circle cx="15" cy="5" r="1.3"/><circle cx="5" cy="10" r="1.3"/><circle cx="10" cy="10" r="1.3"/><circle cx="15" cy="10" r="1.3"/><circle cx="5" cy="15" r="1.3"/><circle cx="10" cy="15" r="1.3"/><circle cx="15" cy="15" r="1.3"/></svg>`,
    expand: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3.5H3.5V7M13 3.5h3.5V7M7 16.5H3.5V13M13 16.5h3.5V13"/></svg>`,
    compress: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7H7V3.5M16.5 7H13V3.5M3.5 13H7v3.5M16.5 13H13v3.5"/></svg>`,
    refresh: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 8a6 6 0 1 0 .5 4"/><path d="M16 3.5V8h-4.5"/></svg>`,
    gear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .66.39 1.26 1 1.51H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`
  };

  const faviconGlyphs = {
    grid: `<rect x="3.25" y="3.25" width="5.5" height="5.5" rx="1.2"/><rect x="11.25" y="3.25" width="5.5" height="5.5" rx="1.2"/><rect x="3.25" y="11.25" width="5.5" height="5.5" rx="1.2"/><rect x="11.25" y="11.25" width="5.5" height="5.5" rx="1.2"/>`,
    bell: `<path d="M5.25 8.25a4.75 4.75 0 0 1 9.5 0c0 4 1.5 5 1.5 5H3.75s1.5-1 1.5-5"/><path d="M8 16.25a2.2 2.2 0 0 0 4 0"/>`,
    users: `<circle cx="7.25" cy="7.5" r="2.5"/><path d="M3 16.25c0-2.4 1.9-4.25 4.25-4.25S11.5 13.85 11.5 16.25"/><circle cx="13.75" cy="7.75" r="2"/><path d="M12.5 12.25c2.1.15 3.75 1.8 3.75 4"/>`,
    user: `<circle cx="10" cy="6.5" r="2.75"/><path d="M4.75 16.5c0-2.9 2.35-5.25 5.25-5.25s5.25 2.35 5.25 5.25"/>`,
    briefcase: `<rect x="3.5" y="6.5" width="13" height="9" rx="2"/><path d="M7.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 12.5 5v1.5"/><path d="M3.5 10.5h13"/>`,
    home: `<path d="M3.5 9.25 10 3.5l6.5 5.75"/><path d="M5.25 8.5v7.25h9.5V8.5"/>`,
    heart: `<path d="M10 16.25S3.5 12.5 3.5 8.4A3.4 3.4 0 0 1 10 6.1a3.4 3.4 0 0 1 6.5 2.3c0 4.1-6.5 7.85-6.5 7.85Z"/>`,
    chart: `<path d="M3.5 16.5h13"/><path d="M5.5 14V9M10 14V5.5M14.5 14v-3.5"/>`,
    trophy: `<path d="M6 3.5h8v3.25a4 4 0 0 1-8 0z"/><path d="M6 5H3.75v1.25A2.75 2.75 0 0 0 6.5 9"/><path d="M14 5h2.25v1.25A2.75 2.75 0 0 1 13.5 9"/><path d="M10 10.75v3"/><path d="M7 16.5h6"/>`,
    list: `<path d="M7 5h9M7 10h9M7 15h9"/><circle cx="4" cy="5" r=".9" fill="currentColor" stroke="none"/><circle cx="4" cy="10" r=".9" fill="currentColor" stroke="none"/><circle cx="4" cy="15" r=".9" fill="currentColor" stroke="none"/>`,
    calendar: `<rect x="3.25" y="4.75" width="13.5" height="12" rx="2"/><path d="M6.5 3v3M13.5 3v3M3.25 8.25h13.5"/><path d="M7 11.5h2M11 11.5h2M7 14h2"/>`,
    clipboard: `<rect x="5" y="4" width="10" height="13" rx="2"/><path d="M7.5 4V2.75h5V4"/><path d="M7.75 8.25h4.5M7.75 11.25h4.5M7.75 14.25h3"/>`,
    sliders: `<path d="M3.5 6h13M3.5 10h13M3.5 14h13"/><circle cx="7" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="13" cy="10" r="1.5" fill="currentColor" stroke="none"/><circle cx="8" cy="14" r="1.5" fill="currentColor" stroke="none"/>`,
    star: `<path d="m10 3.5 1.8 3.65 4.05.6-2.93 2.85.69 4.03L10 12.73l-3.61 1.9.69-4.03-2.93-2.85 4.05-.6z"/>`,
    check: `<rect x="3.5" y="3.5" width="13" height="13" rx="2"/><path d="m6.5 10 2.25 2.25L13.75 7"/>`,
    flag: `<path d="M5 17V3.5"/><path d="M5 4.25c3.5-2 6.5 2 10 0v6.5c-3.5 2-6.5-2-10 0"/>`,
    radio: `<circle cx="10" cy="10" r="2"/><path d="M6.5 6.5a5 5 0 0 0 0 7M13.5 6.5a5 5 0 0 1 0 7M4 4a8.5 8.5 0 0 0 0 12M16 4a8.5 8.5 0 0 1 0 12"/>`,
    door: `<path d="M11.5 3.5H16v13h-4.5"/><path d="M3.5 10h8"/><path d="m8.5 7 3 3-3 3"/>`,
    cloud: `<path d="M6.5 14.5h8a3 3 0 0 0 .25-6 4.5 4.5 0 0 0-8.6-1.1A3.5 3.5 0 0 0 6.5 14.5Z"/>`,
    ticket: `<path d="M3.5 6.5h13v2a2 2 0 0 0 0 4v2h-13v-2a2 2 0 0 0 0-4z"/><path d="M11 6.5v8"/>`,
    megaphone: `<path d="M4 8.5v3l9 4V4.5z"/><path d="M4 9.5h2.5v2H4z"/><path d="M6.5 11.5v3.25"/>`,
    file: `<path d="M5.5 3.5h6L15 7v9.5h-9.5z"/><path d="M11.5 3.5V7H15"/><path d="M7.5 10h5M7.5 12.5h5"/>`,
    image: `<rect x="3.5" y="4.5" width="13" height="11" rx="2"/><circle cx="7.5" cy="8.5" r="1.25"/><path d="m5 14 3.5-3.5 2.5 2.5 2-2 2 3"/>`,
    building: `<path d="M4 16.5V4.5h7v12"/><path d="M11 9.5h5v7"/><path d="M6 7h2M6 10h2M6 13h2M13 12h1M13 15h1"/>`,
    archive: `<rect x="3.5" y="4" width="13" height="4" rx="1"/><path d="M5 8v8h10V8"/><path d="M8 11h4"/>`,
    lock: `<rect x="5" y="8.5" width="10" height="8" rx="2"/><path d="M7.5 8.5V6.75a2.5 2.5 0 0 1 5 0V8.5"/><circle cx="10" cy="12.25" r="1" fill="currentColor" stroke="none"/>`,
    refresh: `<path d="M15.5 8A5.75 5.75 0 0 0 5.4 6.2L3.5 8"/><path d="M3.5 4.5V8H7"/><path d="M4.5 12a5.75 5.75 0 0 0 10.1 1.8l1.9-1.8"/><path d="M16.5 15.5V12H13"/>`,
    database: `<ellipse cx="10" cy="5.5" rx="5.5" ry="2.5"/><path d="M4.5 5.5v9c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5v-9"/><path d="M4.5 10c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5"/>`,
    shield: `<path d="M10 3.5 16 5.5v4.25c0 3.5-2.4 5.9-6 6.75-3.6-.85-6-3.25-6-6.75V5.5z"/><path d="m7.5 10 1.75 1.75 3.5-3.5"/>`,
    eye: `<path d="M2.75 10S5.5 5.5 10 5.5 17.25 10 17.25 10 14.5 14.5 10 14.5 2.75 10 2.75 10Z"/><circle cx="10" cy="10" r="2.5"/>`
  };

  const faviconByTab = {
    dashboard: "grid",
    notifications: "bell",
    students: "users",
    staff: "user",
    staffdirectory: "user",
    administration: "briefcase",
    parents: "home",
    volunteers: "heart",
    progress: "chart",
    teams: "trophy",
    sportpages: "file",
    rosters: "list",
    bigevents: "calendar",
    tryouts: "clipboard",
    teamops: "sliders",
    awards: "star",
    honors: "star",
    games: "calendar",
    practices: "check",
    attendance: "check",
    gameday: "flag",
    gamedaylive: "radio",
    excusals: "door",
    operations: "cloud",
    safetyops: "cloud",
    gatepass: "ticket",
    news: "megaphone",
    pages: "file",
    media: "image",
    photos: "image",
    forms: "clipboard",
    facilities: "building",
    archives: "archive",
    settings: "sliders",
    access: "lock",
    sis: "refresh",
    dataquality: "database",
    rollover: "refresh",
    analytics: "chart",
    safety: "shield",
    nurse: "heart",
    compliance: "clipboard",
    supervisor: "eye",
    matchprep: "clipboard",
    officials: "clipboard",
    budget: "chart",
    certifications: "shield",
    recruiting: "star",
    film: "image",
    alumni: "users",
    publictools: "megaphone"
  };

  const faviconColors = {
    overview: "#0284c7",
    people: "#7c3aed",
    programs: "#d97706",
    schedule: "#059669",
    content: "#db2777",
    administration: "#475569"
  };

  function faviconFor(tab) {
    const group = config().groups.find(item => (item.tabs || []).includes(tab));
    const color = faviconColors[group?.id] || faviconColors.administration;
    const glyph = faviconGlyphs[faviconByTab[tab]];
    const letter = esc(tabLabel(tab).charAt(0).toUpperCase());
    const mark = glyph
      ? `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyph}</svg>`
      : `<span class="admin-browser-tab-favicon-letter">${letter}</span>`;
    return `<span class="admin-browser-tab-favicon" style="background:${color}" aria-hidden="true">${mark}</span>`;
  }

  function orderedTabs() {
    return [...tabs.filter(entry => entry.pinned), ...tabs.filter(entry => !entry.pinned)];
  }

  function ensureBrowserFrame(entry) {
    const host = $("admin-browser-view");
    if (!host || !entry) return null;
    let record = browserFrames.get(entry.id);
    if (!record) {
      const page = document.createElement("div");
      page.className = "admin-browser-page";
      page.dataset.browserPage = entry.id;
      const frame = document.createElement("iframe");
      frame.className = "admin-browser-frame";
      frame.title = tabLabel(entry.tab);
      frame.dataset.tab = entry.tab;
      frame.loading = "eager";
      frame.src = adminTabUrl(entry.tab, { pane: true });
      page.appendChild(frame);
      host.appendChild(page);
      record = { page, frame, tab: entry.tab };
      browserFrames.set(entry.id, record);
    } else if (record.tab !== entry.tab) {
      record.tab = entry.tab;
      record.frame.title = tabLabel(entry.tab);
      record.frame.dataset.tab = entry.tab;
      record.frame.src = adminTabUrl(entry.tab, { pane: true });
    }
    return record;
  }

  function renderBrowserView() {
    const host = $("admin-browser-view");
    if (!host) return;
    const visible = mode === "browser" && !splitActive;
    host.classList.toggle("hidden", !visible);
    if (mode !== "browser") return;
    browserFrames.forEach((record, id) => {
      if (tabs.some(entry => entry.id === id)) return;
      record.page.remove();
      browserFrames.delete(id);
    });
    if (!splitActive) {
      const active = tabs.find(entry => entry.id === activeId);
      if (active) ensureBrowserFrame(active);
    }
    browserFrames.forEach((record, id) => {
      record.page.classList.toggle("is-active", !splitActive && id === activeId);
    });
  }

  function reloadBrowserFrame(frame) {
    if (!frame) return false;
    try {
      frame.contentWindow?.location?.reload();
    } catch {
      frame.src = frame.src;
    }
    return true;
  }

  function refreshTab(id = activeId) {
    const entry = tabs.find(item => item.id === id);
    if (!entry) return false;
    if (splitOpen && (entry.id === splitLeftId || entry.id === splitRightId)) {
      return refreshSplitPane(entry.id === splitLeftId ? "left" : "right");
    }
    const existing = browserFrames.get(entry.id);
    const record = ensureBrowserFrame(entry);
    if (!record) return false;
    return existing ? reloadBrowserFrame(record.frame) : true;
  }

  function refreshSplitPane(side) {
    const frame = $(`admin-split-${side === "left" ? "left" : "right"}`);
    return reloadBrowserFrame(frame);
  }

  function refreshSplitPanes() {
    refreshSplitPane("left");
    refreshSplitPane("right");
  }

  function refreshAddressTarget(side = "") {
    if (side === "left" || side === "right") return refreshSplitPane(side);
    return refreshTab(activeId);
  }

  function renderBrowserBar() {
    const target = $("admin-browser-bar");
    if (!target) return;
    const splitLabel = splitOpen ? `${tabLabel(splitLeftTab)} + ${tabLabel(splitRightTab)}` : "";
    const splitTab = splitOpen ? `
        <div class="admin-browser-tab ${splitActive ? "is-active" : ""} is-split" data-split-tab="1" title="${esc(splitLabel)}">
          <button type="button" role="tab" aria-selected="${splitActive}" aria-label="${esc(splitLabel)}" class="admin-browser-tab-main" onclick="AdminWorkspace.activateSplit()" title="${esc(splitLabel)}">
            <span class="admin-browser-tab-split-icons">${faviconFor(splitLeftTab)}${faviconFor(splitRightTab)}</span>
            <span class="admin-browser-tab-label">${esc(splitLabel)}</span>
          </button>
          <button type="button" class="admin-browser-tab-refresh" onclick="event.stopPropagation(); AdminWorkspace.refreshSplitPanes()" aria-label="Refresh both split panes" title="Refresh both panes">${browserIcons.refresh}</button>
          <button type="button" class="admin-browser-tab-close" onclick="event.stopPropagation(); AdminWorkspace.closeSplitView()" aria-label="Close split tab" title="Close split tab">&times;</button>
        </div>` : "";
    let splitIndex = -1;
    const splitIds = new Set([splitLeftId, splitRightId].filter(Boolean));
    const visibleTabs = orderedTabs().filter(entry => isAllowed(entry.tab)).filter((entry, index) => {
      if (!splitOpen || !splitIds.has(entry.id)) return true;
      if (splitIndex < 0) splitIndex = index;
      return false;
    });
    const renderedTabs = visibleTabs.map(entry => {
      const active = entry.id === activeId;
      const pinned = Boolean(entry.pinned);
      const label = esc(tabLabel(entry.tab));
      return `
        <div class="admin-browser-tab ${active ? "is-active" : ""} ${pinned ? "is-pinned" : ""}" data-tab-id="${entry.id}" draggable="true" title="${label}">
          <button type="button" role="tab" aria-selected="${active}" aria-label="${label}" class="admin-browser-tab-main" onclick="AdminWorkspace.activateTab('${entry.id}')" title="${label}">
            ${faviconFor(entry.tab)}
            ${pinned ? "" : `<span class="admin-browser-tab-label">${label}</span>`}
          </button>
          ${pinned ? "" : `<button type="button" class="admin-browser-tab-refresh" onclick="event.stopPropagation(); AdminWorkspace.refreshTab('${entry.id}')" aria-label="Refresh ${label}" title="Refresh tab">${browserIcons.refresh}</button>`}
          ${pinned ? "" : `<button type="button" class="admin-browser-tab-close" onclick="event.stopPropagation(); AdminWorkspace.closeTab('${entry.id}')" aria-label="Close ${label}" title="Close tab">&times;</button>`}
        </div>`;
    });
    if (splitTab) renderedTabs.splice(splitIndex < 0 ? 0 : splitIndex, 0, splitTab);
    const entries = renderedTabs.join("");
    const activeEntry = tabs.find(entry => entry.id === activeId);
    const addressBar = !splitActive && !omniboxOpen && activeEntry
      ? addressBarMarkup(activeEntry.tab, `Address bar for ${tabLabel(activeEntry.tab)}`)
      : "";
    target.innerHTML = `
      <div class="admin-browser-shell">
        <div class="admin-browser-history" aria-label="Tab history">
          <button type="button" onclick="AdminWorkspace.back()" ${historyIndex <= 0 ? "disabled" : ""} class="admin-workspace-icon-btn" aria-label="Back" title="Back">${browserIcons.back}</button>
          <button type="button" onclick="AdminWorkspace.forward()" ${historyIndex >= history.length - 1 ? "disabled" : ""} class="admin-workspace-icon-btn" aria-label="Forward" title="Forward">${browserIcons.forward}</button>
        </div>
        <div class="admin-browser-tabs" role="tablist" aria-label="Open command center pages">${entries}</div>
        <div class="admin-browser-actions">
          <button type="button" onclick="AdminWorkspace.openNewTab()" class="admin-workspace-newtab-btn" title="New tab (Alt+Shift+T)">${browserIcons.plus}<span>New tab</span></button>
          <span class="admin-browser-divider" aria-hidden="true"></span>
          <button type="button" onclick="AdminWorkspace.openOmnibox()" class="admin-workspace-icon-btn admin-omnibox-trigger" aria-label="Search tabs and sections" title="Search tabs and sections">${browserIcons.search}</button>
          <button type="button" onclick="AdminWorkspace.showLaunchpad()" class="admin-workspace-icon-btn" aria-label="Launchpad" title="Launchpad">${browserIcons.grid}</button>
          <button type="button" onclick="AdminWorkspace.toggleBrowserFullscreen()" class="admin-workspace-icon-btn ${browserFullscreen ? "is-active" : ""}" aria-pressed="${browserFullscreen}" aria-label="${browserFullscreen ? "Exit full screen" : "Full screen"}" title="${browserFullscreen ? "Exit full screen" : "Full screen (hide app header)"}">${browserFullscreen ? browserIcons.compress : browserIcons.expand}</button>
          <button type="button" onclick="WorkspacePreferences.openSettings()" class="admin-workspace-icon-btn" aria-label="View settings" title="View settings">${browserIcons.gear}</button>
        </div>
      </div>
      ${addressBar}
      ${omniboxOpen ? renderOmniboxShell() : ""}`;
    bindTabStripEvents(target);
    if (omniboxOpen) {
      const input = $("admin-browser-omnibox-input");
      input?.focus();
      if (input?.setSelectionRange) input.setSelectionRange(input.value.length, input.value.length);
      renderOmniboxResults();
    } else {
      const activeTab = target.querySelector?.(".admin-browser-tab.is-active");
      const tabsEl = target.querySelector?.(".admin-browser-tabs");
      if (activeTab && tabsEl && typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => {
          if (tabsEl.scrollWidth <= tabsEl.clientWidth) return;
          tabsEl.scrollLeft = Math.max(0, activeTab.offsetLeft - tabsEl.offsetLeft - 8);
        });
      }
    }
    renderBrowserView();
  }

  function renderOmniboxShell() {
    return `
      <div class="admin-browser-omnibox" id="admin-browser-omnibox">
        <div class="admin-browser-omnibox-bar">
          <span class="admin-browser-omnibox-icon" aria-hidden="true">${browserIcons.search}</span>
          <input id="admin-browser-omnibox-input" type="search" autocomplete="off" spellcheck="false"
            placeholder="Search tabs and sections…" aria-label="Search tabs and sections"
            value="${esc(omniboxQuery)}" aria-controls="admin-browser-omnibox-results" aria-expanded="true" />
          <kbd class="admin-browser-omnibox-hint">Esc</kbd>
        </div>
        <div id="admin-browser-omnibox-results" class="admin-browser-omnibox-results" role="listbox" aria-label="Search results"></div>
      </div>`;
  }

  function ensureDropZones() {
    if ($("admin-tab-dropzones") || paneMode() || !document.body?.appendChild) return;
    const zones = document.createElement("div");
    zones.id = "admin-tab-dropzones";
    zones.className = "admin-tab-dropzones hidden";
    zones.innerHTML = `
      <div class="admin-tab-dropzone admin-tab-dropzone-top" data-drop-zone="top"><span>&#8593; Open in a browser tab</span></div>
      <div class="admin-tab-dropzone admin-tab-dropzone-left" data-drop-zone="left"><span>&#8592; Split left</span></div>
      <div class="admin-tab-dropzone admin-tab-dropzone-right" data-drop-zone="right"><span>Split right &#8594;</span></div>`;
    document.body.appendChild(zones);
    zones.querySelectorAll("[data-drop-zone]").forEach(zone => {
      zone.addEventListener("dragover", event => {
        if (!dragTabId) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        zone.classList.add("is-over");
      });
      zone.addEventListener("dragleave", () => zone.classList.remove("is-over"));
      zone.addEventListener("drop", event => {
        event.preventDefault();
        zone.classList.remove("is-over");
        const entry = tabs.find(item => item.id === dragTabId);
        const action = zone.dataset.dropZone;
        hideDropZones();
        if (!entry) return;
        if (action === "top") window.open(adminTabUrl(entry.tab), "_blank", "noopener");
        else openSplitView(entry.tab, action);
      });
    });
  }

  function showDropZones() {
    if (paneMode()) return;
    ensureDropZones();
    $("admin-tab-dropzones")?.classList.remove("hidden");
  }

  function hideDropZones() {
    const zones = $("admin-tab-dropzones");
    if (!zones) return;
    zones.classList.add("hidden");
    zones.querySelectorAll?.(".is-over").forEach(zone => zone.classList.remove("is-over"));
  }

  function bindTabStripEvents(target) {
    target.querySelectorAll?.("[data-tab-id]").forEach(element => {
      element.addEventListener("contextmenu", event => {
        event.preventDefault();
        showTabMenu(event, element.dataset.tabId);
      });
      element.addEventListener("dragstart", event => {
        dragTabId = element.dataset.tabId || "";
        element.classList.add("is-dragging");
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "copyMove";
          const entry = tabs.find(item => item.id === dragTabId);
          const tabUrl = entry ? adminTabUrl(entry.tab) : "";
          event.dataTransfer.setData("text/plain", tabUrl || dragTabId);
          if (tabUrl) event.dataTransfer.setData("text/uri-list", tabUrl);
          const ghost = document.createElement("div");
          ghost.className = "admin-tab-drag-ghost";
          ghost.textContent = entry ? tabLabel(entry.tab) : "Tab";
          document.body?.appendChild(ghost);
          event.dataTransfer.setDragImage?.(ghost, 18, 18);
          setTimeout(() => ghost.remove(), 0);
        }
        showDropZones();
      });
      element.addEventListener("dragend", () => {
        dragTabId = "";
        element.classList.remove("is-dragging");
        target.querySelectorAll?.(".is-drop-target").forEach(item => item.classList.remove("is-drop-target"));
        hideDropZones();
      });
      element.addEventListener("dragover", event => {
        if (!dragTabId || dragTabId === element.dataset.tabId) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        element.classList.add("is-drop-target");
      });
      element.addEventListener("dragleave", () => element.classList.remove("is-drop-target"));
      element.addEventListener("drop", event => {
        event.preventDefault();
        element.classList.remove("is-drop-target");
        moveTab(dragTabId, element.dataset.tabId);
      });
    });
    const input = $("admin-browser-omnibox-input");
    if (input) {
      input.addEventListener("input", () => {
        omniboxQuery = input.value;
        omniboxIndex = 0;
        renderOmniboxResults();
      });
      input.addEventListener("keydown", handleOmniboxKeydown);
    }
  }

  function sectionResults(queryText = "") {
    const query = String(queryText || "").trim().toLowerCase();
    const { groups, meta } = config();
    const openByTab = new Map(tabs.map(entry => [entry.tab, entry.id]));
    const results = [];
    const seen = new Set();
    groups.forEach(group => {
      (group.tabs || []).forEach(tab => {
        if (seen.has(tab) || !meta[tab] || !isAllowed(tab)) return;
        seen.add(tab);
        const label = meta[tab].label;
        const haystack = `${label} ${group.label}`.toLowerCase();
        if (query && !haystack.includes(query)) return;
        const labelLower = label.toLowerCase();
        const score = !query
          ? 0
          : labelLower === query
            ? 100
            : labelLower.startsWith(query)
              ? 80
              : labelLower.split(/\s+/).some(word => word.startsWith(query))
                ? 60
                : 40;
        results.push({ tab, label, group: group.label, openId: openByTab.get(tab) || "", score });
      });
    });
    results.sort((a, b) => (b.openId ? 1 : 0) - (a.openId ? 1 : 0) || b.score - a.score || a.label.localeCompare(b.label));
    return results.slice(0, 12);
  }

  function cleanAddressQuery(value) {
    return String(value || "").trim().toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
      .replace(/^#view\/admin\/?/, "")
      .replace(/^#/, "")
      .replace(/[?#].*$/, "")
      .replace(/^\/+|\/+$/g, "")
      .trim();
  }

  function resolveTabQuery(value) {
    const cleaned = cleanAddressQuery(value);
    if (!cleaned) return "";
    const compact = cleaned.replace(/[^a-z0-9]+/g, "");
    const { meta } = config();
    const candidates = Object.keys(meta).filter(tab => isAllowed(tab));
    const exact = candidates.find(tab => tab.toLowerCase() === cleaned || tab.toLowerCase() === compact);
    if (exact) return normalizeTab(exact);
    const byLabel = candidates.find(tab => {
      const label = String(meta[tab]?.label || "").toLowerCase();
      return label === cleaned || label.replace(/[^a-z0-9]+/g, "") === compact;
    });
    if (byLabel) return normalizeTab(byLabel);
    const aliases = {
      home: "dashboard", overview: "dashboard", start: "dashboard",
      student: "students", students: "students", directory: "students", roster: "rosters",
      game: "games", games: "games", schedule: "games", contest: "games", contests: "games",
      team: "teams", teams: "teams", practice: "practices", practices: "practices",
      page: "pages", pages: "pages", news: "news", media: "media", staff: "staff",
      new: "newtab", newtab: "newtab", search: "newtab", tab: "newtab"
    };
    const alias = aliases[compact];
    if (alias && isAllowed(alias)) return normalizeTab(alias);
    const partial = candidates.find(tab => {
      const key = tab.toLowerCase();
      const label = String(meta[tab]?.label || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
      return Boolean(compact) && (key.startsWith(compact) || label.startsWith(compact));
    });
    return partial ? normalizeTab(partial) : "";
  }

  function addressSuggestions(value) {
    const query = cleanAddressQuery(value);
    if (!query) return [];
    const { groups, meta } = config();
    const groupByTab = new Map();
    groups.forEach(group => {
      (group.tabs || []).forEach(tab => groupByTab.set(tab, group.label));
    });
    return Object.keys(meta)
      .filter(tab => isAllowed(tab))
      .map(tab => {
        const label = String(meta[tab]?.label || tab);
        const group = groupByTab.get(tab) || (tab === "newtab" ? "Start" : "Page");
        const labelLower = label.toLowerCase();
        const keyLower = tab.toLowerCase();
        const haystack = `${labelLower} ${keyLower} ${group.toLowerCase()}`;
        const score = labelLower === query || keyLower === query
          ? 100
          : labelLower.startsWith(query)
            ? 90
            : keyLower.startsWith(query)
              ? 80
              : labelLower.split(/\s+/).some(word => word.startsWith(query))
                ? 60
                : haystack.includes(query)
                  ? 40
                  : 0;
        return { tab, label, group, score };
      })
      .filter(result => result.score > 0)
      .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
      .slice(0, 8);
  }

  function setAddressSuggestionActive(items, index) {
    items.forEach((item, itemIndex) => {
      item.classList.toggle("is-active", itemIndex === index);
      item.setAttribute("aria-selected", String(itemIndex === index));
    });
    items[index]?.scrollIntoView?.({ block: "nearest" });
  }

  function hideAddressSuggestions(input) {
    const container = input?.closest?.(".admin-address-wrap")?.querySelector?.(".admin-address-suggestions");
    if (!container) return;
    container.classList.add("hidden");
    container.innerHTML = "";
  }

  function updateAddressSuggestions(input) {
    const container = input?.closest?.(".admin-address-wrap")?.querySelector?.(".admin-address-suggestions");
    if (!container) return;
    const results = addressSuggestions(input.value);
    if (!results.length) {
      hideAddressSuggestions(input);
      return;
    }
    const side = input.dataset.addressSide || "";
    container.innerHTML = results.map((result, index) => `
      <button type="button" class="admin-address-suggestion ${index === 0 ? "is-active" : ""}"
        data-address-tab="${esc(result.tab)}" role="option" aria-selected="${index === 0}"
        onmousedown="event.preventDefault()"
        onclick="AdminWorkspace.chooseAddressSuggestion('${esc(side)}', '${esc(result.tab)}')">
        ${faviconFor(result.tab)}
        <span class="admin-address-suggestion-copy">
          <span class="admin-address-suggestion-title">${esc(result.label)}</span>
          <span class="admin-address-suggestion-group">${esc(result.group)}</span>
        </span>
        <span class="admin-address-suggestion-open">Open</span>
      </button>`).join("");
    container.classList.remove("hidden");
  }

  function chooseAddressSuggestion(side, tab) {
    const next = normalizeTab(tab);
    if (!next || !isAllowed(next)) return false;
    return side ? navigateSplitPane(side, next) : navigateActiveTab(next);
  }

  function handleAddressKeydown(event, input) {
    const container = input?.closest?.(".admin-address-wrap")?.querySelector?.(".admin-address-suggestions");
    const items = container ? Array.from(container.querySelectorAll?.("[data-address-tab]") || []) : [];
    const activeIndex = items.findIndex(item => item.classList.contains("is-active"));
    if (event.key === "ArrowDown" && items.length) {
      event.preventDefault();
      setAddressSuggestionActive(items, (activeIndex + 1) % items.length);
      return;
    }
    if (event.key === "ArrowUp" && items.length) {
      event.preventDefault();
      setAddressSuggestionActive(items, (activeIndex - 1 + items.length) % items.length);
      return;
    }
    if (event.key === "Escape") {
      hideAddressSuggestions(input);
      return;
    }
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (!String(input.value || "").trim()) return;
    if (items.length) {
      const chosen = items[activeIndex >= 0 ? activeIndex : 0];
      chooseAddressSuggestion(input.dataset.addressSide || "", chosen.dataset.addressTab);
      return;
    }
    const side = input.dataset.addressSide || "";
    if (side) navigateSplitPane(side, input.value);
    else navigateActiveTab(input.value);
  }

  function ensureTabEntry(tab) {
    const next = normalizeTab(tab);
    let entry = tabs.find(item => item.tab === next);
    if (!entry) {
      entry = { id: uid(), tab: next, pinned: false };
      tabs.push(entry);
    }
    return entry;
  }

  function navigateActiveTab(value) {
    const next = resolveTabQuery(value);
    if (!next || !isAllowed(next)) {
      root.showToast?.(`No page matches “${String(value || "").trim()}”.`, "error");
      return false;
    }
    if (splitOpen && (next === splitLeftTab || next === splitRightTab)) {
      activateSplit();
      return true;
    }
    const entry = tabs.find(item => item.id === activeId);
    if (!entry) {
      openTab(next);
      return true;
    }
    if (entry.tab !== next) {
      entry.tab = next;
      if (next === "newtab") ensureNewTabPanel();
      persist();
      renderBrowserBar();
    }
    root.switchAdminTab?.(next, { fromWorkspace: true, scroll: false, persist: true });
    if (next === "newtab") renderNewTabPage();
    return true;
  }

  function navigateSplitPane(side, value) {
    if (!splitActive) return navigateActiveTab(value);
    if (side !== "left" && side !== "right") return false;
    const next = resolveTabQuery(value);
    if (!next || !isAllowed(next)) {
      root.showToast?.(`No page matches “${String(value || "").trim()}”.`, "error");
      return false;
    }
    const entry = ensureTabEntry(next);
    if (side === "left") {
      splitLeftTab = next;
      splitLeftId = entry.id;
    } else {
      splitRightTab = next;
      splitRightId = entry.id;
    }
    activeId = entry.id;
    pushHistory(activeId);
    persist();
    renderSplitView();
    renderBrowserBar();
    return true;
  }

  function addressBarMarkup(value, label, side = "") {
    const refreshLabel = side === "left" ? "Refresh left pane" : side === "right" ? "Refresh right pane" : "Refresh tab";
    return `
      <div class="admin-address-wrap ${side ? "admin-split-address-wrap" : ""}">
        <div class="admin-address-row ${side ? "admin-split-address" : ""}">
          <span class="admin-address-lock" aria-hidden="true">${browserIcons.lock}</span>
          <span class="admin-address-scheme">csw://</span>
          <input class="admin-address-input" type="text" autocomplete="off" spellcheck="false" aria-autocomplete="list"
            data-address-side="${esc(side)}" value="${esc(value)}" aria-label="${esc(label)}"
            title="Type a page name and press Enter" onfocus="this.select()"
            oninput="AdminWorkspace.updateAddressSuggestions(this)"
            onkeydown="AdminWorkspace.handleAddressKeydown(event, this)"
            onblur="setTimeout(() => AdminWorkspace.hideAddressSuggestions(this), 120)" />
          <button type="button" class="admin-address-refresh" onclick="AdminWorkspace.refreshAddressTarget('${esc(side)}')" aria-label="${refreshLabel}" title="${refreshLabel}">${browserIcons.refresh}</button>
          <kbd class="admin-address-hint">Enter</kbd>
        </div>
        <div class="admin-address-suggestions hidden" role="listbox" aria-label="Page suggestions"></div>
      </div>`;
  }

  function omniboxResults() {
    return sectionResults(omniboxQuery);
  }

  function renderOmniboxResults() {
    const container = $("admin-browser-omnibox-results");
    if (!container) return;
    const results = omniboxResults();
    if (!results.length) {
      container.innerHTML = `<div class="admin-browser-omnibox-empty">No tabs or sections match “${esc(omniboxQuery)}”.</div>`;
      return;
    }
    if (omniboxIndex >= results.length) omniboxIndex = 0;
    container.innerHTML = results.map((result, index) => `
      <div class="admin-browser-omnibox-result ${index === omniboxIndex ? "is-active" : ""}" data-omnibox-index="${index}" role="option" aria-selected="${index === omniboxIndex}">
        <span class="admin-browser-omnibox-favicon">${faviconFor(result.tab)}</span>
        <span class="admin-browser-omnibox-copy">
          <span class="admin-browser-omnibox-title">${esc(result.label)}</span>
          <span class="admin-browser-omnibox-subtitle">${esc(result.group)}${result.openId ? " · Open tab" : ""}</span>
        </span>
        ${result.openId
          ? `<button type="button" class="admin-browser-omnibox-switch" data-switch-tab="${result.openId}">Switch to this tab</button>`
          : `<span class="admin-browser-omnibox-open">Open</span>`}
      </div>`).join("");
    container.querySelectorAll("[data-omnibox-index]").forEach(element => {
      element.addEventListener("click", event => {
        if (event.target.closest("[data-switch-tab]")) return;
        chooseOmniboxResult(Number(element.dataset.omniboxIndex));
      });
    });
    container.querySelectorAll("[data-switch-tab]").forEach(button => {
      button.addEventListener("click", event => {
        event.stopPropagation();
        const id = button.dataset.switchTab;
        omniboxOpen = false;
        omniboxQuery = "";
        omniboxIndex = 0;
        activateTab(id);
      });
    });
  }

  function handleOmniboxKeydown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeOmnibox();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const results = omniboxResults();
      if (!results.length) return;
      const delta = event.key === "ArrowDown" ? 1 : -1;
      omniboxIndex = (omniboxIndex + delta + results.length) % results.length;
      renderOmniboxResults();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      chooseOmniboxResult(omniboxIndex);
    }
  }

  function chooseOmniboxResult(index) {
    const result = omniboxResults()[index];
    if (!result) return;
    omniboxOpen = false;
    omniboxQuery = "";
    omniboxIndex = 0;
    if (result.openId) activateTab(result.openId);
    else openTab(result.tab);
  }

  function ensureNewTabPanel() {
    const host = $("admin-panels") || $("admin-view");
    if (!host || $("admin-panel-newtab")) return;
    const section = document.createElement("div");
    section.id = "admin-panel-newtab";
    section.className = "hidden";
    host.appendChild(section);
  }

  function renderNewTabResults() {
    const container = $("admin-newtab-results");
    if (!container) return;
    const results = sectionResults(newTabQuery);
    container.innerHTML = results.length
      ? results.map(result => `
          <button type="button" onclick="AdminWorkspace.chooseNewTabSection('${result.tab}')" class="flex min-h-[92px] w-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-christwood-royal hover:shadow-md">
            <span class="mt-0.5 shrink-0">${faviconFor(result.tab)}</span>
            <span class="min-w-0">
              <span class="block text-[10px] font-extrabold uppercase tracking-widest text-christwood-royal">${esc(result.group)}</span>
              <span class="mt-0.5 block font-display text-base font-bold text-christwood-blue">${esc(result.label)}</span>
              <span class="mt-1 block text-[11px] font-semibold text-slate-500">${result.openId ? "Open tab" : "Open in this tab"} →</span>
            </span>
          </button>`).join("")
      : `<div class="col-span-full rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">No pages match “${esc(newTabQuery)}”.</div>`;
  }

  function renderNewTabPage() {
    const target = $("admin-panel-newtab");
    if (!target) return;
    target.innerHTML = `
      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div class="mx-auto max-w-3xl">
          <p class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">Command center</p>
          <h2 class="mt-1 font-display text-3xl font-bold uppercase text-christwood-blue">New tab</h2>
          <p class="mt-1 text-sm text-slate-500">Search for the page you want to open in this tab.</p>
          <label class="mt-5 block">
            <span class="sr-only">Search pages</span>
            <input id="admin-newtab-search" type="search" autocomplete="off" spellcheck="false" value="${esc(newTabQuery)}" placeholder="Search pages, e.g. sports pages, rosters, game day…" oninput="AdminWorkspace.filterNewTab(this.value)" class="w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3.5 text-sm font-semibold outline-none focus:border-christwood-royal focus:bg-white focus:ring-2 focus:ring-christwood-royal/20" />
          </label>
          <div id="admin-newtab-results" class="mt-4 grid gap-2 sm:grid-cols-2"></div>
          <p class="mt-6 text-[11px] text-slate-400">Tip: drag the bottom-right corner of the content area to resize this workspace.</p>
        </div>
      </div>`;
    renderNewTabResults();
    setTimeout(() => $("admin-newtab-search")?.focus(), 0);
  }

  function filterNewTab(value) {
    newTabQuery = value;
    renderNewTabResults();
  }

  function chooseNewTabSection(tab) {
    const next = normalizeTab(tab);
    if (!isAllowed(next)) return;
    const entry = tabs.find(item => item.id === activeId && item.tab === "newtab") || tabs.find(item => item.tab === "newtab");
    newTabQuery = "";
    if (!entry) {
      openTab(next);
      return;
    }
    entry.tab = next;
    activeId = entry.id;
    persist();
    renderBrowserBar();
    root.switchAdminTab?.(next, { fromWorkspace: true, scroll: false, persist: true });
  }

  function openNewTab() {
    deactivateSplitView();
    if (mode !== "browser") {
      root.WorkspacePreferences?.setViewMode?.("browser");
      mode = "browser";
    }
    ensureNewTabPanel();
    const entry = { id: uid(), tab: "newtab", pinned: false };
    tabs.push(entry);
    activeId = entry.id;
    newTabQuery = "";
    pushHistory(activeId);
    persist();
    renderBrowserBar();
    root.switchAdminTab?.("newtab", { fromWorkspace: true, scroll: false, persist: false });
    renderNewTabPage();
    applyPanelSize();
  }

  function openTabInNewTab(tab) {
    const next = normalizeTab(tab);
    if (!isAllowed(next)) return;
    const entry = { id: uid(), tab: next, pinned: false };
    tabs.push(entry);
    activeId = entry.id;
    pushHistory(activeId);
    persist();
    renderBrowserBar();
    root.switchAdminTab?.(next, { fromWorkspace: true, scroll: false, persist: true });
    if (next === "newtab") renderNewTabPage();
  }

  function panelSizeKey() {
    return `${PANEL_SIZE_KEY}:${sessionId()}`;
  }

  function readPanelSize() {
    try {
      const parsed = JSON.parse(localStorage.getItem(panelSizeKey()) || "null");
      const width = Number(parsed?.width);
      const height = Number(parsed?.height);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width < 200 || height < 160) return null;
      return { width, height };
    } catch (error) {
      return null;
    }
  }

  function applyPanelSize() {
    if (panelResizeArmed) return;
    const panel = $("admin-panels");
    const saved = readPanelSize();
    if (!panel?.style || !saved) return;
    const maxWidth = Math.max(320, (root.innerWidth || 1200) - 32);
    const maxHeight = Math.max(240, (root.innerHeight || 800) * 0.85);
    panel.style.width = `${Math.min(saved.width, maxWidth)}px`;
    panel.style.height = `${Math.min(saved.height, maxHeight)}px`;
  }

  function clearPanelSize() {
    const panel = $("admin-panels");
    if (!panel?.style) return;
    panel.style.width = "";
    panel.style.height = "";
  }

  function persistPanelSize() {
    const panel = $("admin-panels");
    if (!panel || typeof panel.getBoundingClientRect !== "function" || panel.offsetParent === null) return;
    const rect = panel.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (width < 200 || height < 160) return;
    try {
      localStorage.setItem(panelSizeKey(), JSON.stringify({ width, height }));
    } catch (error) {}
  }

  function schedulePanelSizeSave() {
    root.clearTimeout(panelSizeSaveTimer);
    panelSizeSaveTimer = root.setTimeout(persistPanelSize, 150);
  }

  function observePanelResize() {
    const panel = $("admin-panels");
    if (!panel || typeof panel.addEventListener !== "function" || panel.dataset?.panelResizeObserved) return;
    if (panel.dataset) panel.dataset.panelResizeObserved = "1";
    panel.addEventListener("pointerdown", event => {
      const rect = panel.getBoundingClientRect();
      const nearResizeCorner = event.clientX >= rect.right - 28 && event.clientY >= rect.bottom - 28;
      if (!nearResizeCorner) return;
      panelResizeArmed = true;
      const stop = () => {
        panelResizeArmed = false;
        document.removeEventListener("pointerup", stop, true);
        persistPanelSize();
      };
      document.addEventListener("pointerup", stop, true);
    });
    if (typeof ResizeObserver === "undefined") return;
    panelResizeObserver?.disconnect?.();
    panelResizeObserver = new ResizeObserver(() => {
      if (panelResizeArmed) schedulePanelSizeSave();
    });
    panelResizeObserver.observe(panel);
  }

  function ensureSplitShell() {
    if ($("admin-split-shell")) return;
    const host = $("admin-view");
    const anchor = $("admin-layout");
    if (!host || !anchor) return;
    const shell = document.createElement("div");
    shell.id = "admin-split-shell";
    shell.className = "hidden";
    host.insertBefore(shell, anchor);
  }

  function renderSplitView() {
    const shell = $("admin-split-shell");
    if (!shell || !splitLeftTab || !splitRightTab) return;
    if (!$("admin-split-grid")) {
      shell.innerHTML = `
        <div class="admin-split-toolbar">
          <div class="admin-split-title">
            <span class="admin-split-kicker">Split view</span>
            <strong data-split-label="left">${esc(tabLabel(splitLeftTab))}</strong>
            <span class="admin-split-plus">+</span>
            <strong data-split-label="right">${esc(tabLabel(splitRightTab))}</strong>
          </div>
          <div class="admin-split-actions">
            <button type="button" onclick="AdminWorkspace.swapSplitPanes()">Swap</button>
            <button type="button" onclick="AdminWorkspace.closeSplitView()">Exit split</button>
          </div>
        </div>
        <div id="admin-split-grid" class="admin-split-grid" style="--admin-split-left: 50%;">
          <div class="admin-split-pane">
            <div data-split-address="left">${addressBarMarkup(splitLeftTab, `Address bar for ${tabLabel(splitLeftTab)}`, "left")}</div>
            <iframe id="admin-split-left" data-split-frame="left" data-tab="${esc(splitLeftTab)}" title="${esc(tabLabel(splitLeftTab))}" src="${esc(adminTabUrl(splitLeftTab, { pane: true }))}" loading="eager"></iframe>
          </div>
          <div id="admin-split-divider" class="admin-split-divider" role="separator" aria-orientation="vertical" aria-label="Resize split panes" tabindex="0"></div>
          <div class="admin-split-pane">
            <div data-split-address="right">${addressBarMarkup(splitRightTab, `Address bar for ${tabLabel(splitRightTab)}`, "right")}</div>
            <iframe id="admin-split-right" data-split-frame="right" data-tab="${esc(splitRightTab)}" title="${esc(tabLabel(splitRightTab))}" src="${esc(adminTabUrl(splitRightTab, { pane: true }))}" loading="eager"></iframe>
          </div>
        </div>`;
      bindSplitDivider();
    }
    const leftLabel = shell.querySelector('[data-split-label="left"]');
    const rightLabel = shell.querySelector('[data-split-label="right"]');
    if (leftLabel) leftLabel.textContent = tabLabel(splitLeftTab);
    if (rightLabel) rightLabel.textContent = tabLabel(splitRightTab);
    [["left", splitLeftTab], ["right", splitRightTab]].forEach(([side, tab]) => {
      const frame = $(`admin-split-${side}`);
      if (!frame) return;
      const tabChanged = frame.dataset?.tab !== tab;
      if (tabChanged) {
        if (frame.dataset) frame.dataset.tab = tab;
        frame.title = tabLabel(tab);
        frame.src = adminTabUrl(tab, { pane: true });
        const addressHost = shell.querySelector(`[data-split-address="${side}"]`);
        if (addressHost) addressHost.innerHTML = addressBarMarkup(tab, `Address bar for ${tabLabel(tab)}`, side);
      }
    });
    shell.classList.remove("hidden");
  }

  function bindSplitDivider() {
    const grid = $("admin-split-grid");
    const divider = $("admin-split-divider");
    if (!grid || !divider) return;
    const resizeTo = clientX => {
      const rect = grid.getBoundingClientRect();
      if (!rect.width) return;
      const percent = Math.min(75, Math.max(25, ((clientX - rect.left) / rect.width) * 100));
      grid.style.setProperty("--admin-split-left", `${percent}%`);
    };
    divider.addEventListener("pointerdown", event => {
      event.preventDefault();
      divider.setPointerCapture?.(event.pointerId);
      const move = moveEvent => resizeTo(moveEvent.clientX);
      const stop = () => {
        divider.removeEventListener("pointermove", move);
        divider.removeEventListener("pointerup", stop);
        divider.removeEventListener("pointercancel", stop);
      };
      divider.addEventListener("pointermove", move);
      divider.addEventListener("pointerup", stop);
      divider.addEventListener("pointercancel", stop);
    });
    divider.addEventListener("keydown", event => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const current = parseFloat(grid.style.getPropertyValue("--admin-split-left")) || 50;
      grid.style.setProperty("--admin-split-left", `${Math.min(75, Math.max(25, current + (event.key === "ArrowLeft" ? -2 : 2)))}%`);
    });
  }

  function openSplitView(tab, side = "right") {
    const next = normalizeTab(tab);
    if (!isAllowed(next)) return;
    if (mode !== "browser") {
      root.WorkspacePreferences?.setViewMode?.("browser");
      mode = "browser";
    }
    const targetSide = side === "left" ? "left" : "right";
    const nextEntry = ensureTabEntry(next);
    if (splitOpen) {
      if (targetSide === "left") {
        splitLeftTab = next;
        splitLeftId = nextEntry.id;
      } else {
        splitRightTab = next;
        splitRightId = nextEntry.id;
      }
      splitActive = true;
      persist();
      ensureSplitShell();
      $("admin-view")?.classList.add("admin-workspace-split");
      renderSplitView();
      renderBrowserBar();
      return;
    }
    const activeEntry = tabs.find(entry => entry.id === activeId) || ensureTabEntry(defaultTab());
    splitLeftTab = targetSide === "left" ? next : activeEntry.tab;
    splitRightTab = targetSide === "left" ? activeEntry.tab : next;
    splitLeftId = targetSide === "left" ? nextEntry.id : activeEntry.id;
    splitRightId = targetSide === "left" ? activeEntry.id : nextEntry.id;
    splitOpen = true;
    splitActive = true;
    persist();
    ensureSplitShell();
    $("admin-view")?.classList.add("admin-workspace-split");
    renderSplitView();
    renderBrowserBar();
  }

  function deactivateSplitView() {
    if (!splitActive) return;
    splitActive = false;
    persist();
    const shell = $("admin-split-shell");
    if (shell) shell.classList.add("hidden");
    $("admin-view")?.classList.remove("admin-workspace-split");
    renderBrowserBar();
  }

  function closeSplitView() {
    if (!splitOpen && !splitActive) return;
    splitOpen = false;
    splitActive = false;
    splitLeftTab = "";
    splitRightTab = "";
    splitLeftId = "";
    splitRightId = "";
    persist();
    const shell = $("admin-split-shell");
    if (shell) {
      shell.classList.add("hidden");
      shell.innerHTML = "";
    }
    $("admin-view")?.classList.remove("admin-workspace-split");
    renderBrowserBar();
  }

  function activateSplit() {
    if (!splitOpen) return;
    const shell = $("admin-split-shell");
    if (splitActive && shell && !shell.classList.contains("hidden")) return;
    splitActive = true;
    persist();
    ensureSplitShell();
    $("admin-view")?.classList.add("admin-workspace-split");
    renderSplitView();
    renderBrowserBar();
  }

  function swapSplitPanes() {
    if (!splitActive) return;
    [splitLeftTab, splitRightTab] = [splitRightTab, splitLeftTab];
    [splitLeftId, splitRightId] = [splitRightId, splitLeftId];
    persist();
    renderSplitView();
    renderBrowserBar();
  }

  function floatingLayer() {
    let layer = $("admin-floating-layer");
    if (layer) return layer;
    if (!document.body?.appendChild) return null;
    layer = document.createElement("div");
    layer.id = "admin-floating-layer";
    layer.className = "admin-floating-layer";
    document.body.appendChild(layer);
    return layer;
  }

  function openFloatingWindow(tab) {
    const next = normalizeTab(tab);
    if (!isAllowed(next) || next === "newtab" || paneMode()) return;
    const layer = floatingLayer();
    if (!layer) return;
    floatingSeq += 1;
    const offset = ((floatingSeq - 1) % 6) * 28;
    const win = document.createElement("section");
    win.id = `admin-float-${floatingSeq}`;
    win.className = "admin-floating-window";
    win.style.left = `${Math.max(12, 72 + offset)}px`;
    win.style.top = `${Math.max(12, 96 + offset)}px`;
    win.innerHTML = `
      <header class="admin-floating-header">
        <span class="admin-browser-tab-favicon" style="background:${faviconFor(next)}" aria-hidden="true"></span>
        <strong>${esc(tabLabel(next))}</strong>
        <div class="admin-floating-actions">
          <button type="button" data-float-split="left" title="Split left">Split left</button>
          <button type="button" data-float-split="right" title="Split right">Split right</button>
          <button type="button" data-float-popout title="Open in browser tab" aria-label="Open in browser tab">&#8599;</button>
          <button type="button" data-float-close title="Close window" aria-label="Close window">&#215;</button>
        </div>
      </header>
      <iframe title="${esc(tabLabel(next))}" src="${esc(adminTabUrl(next, { pane: true }))}" loading="eager"></iframe>`;
    layer.appendChild(win);
    bindFloatingWindow(win, next);
    return win.id;
  }

  function bindFloatingWindow(win, tab) {
    const bringToFront = () => {
      floatingZ += 1;
      win.style.zIndex = String(floatingZ);
    };
    bringToFront();
    win.addEventListener("pointerdown", bringToFront);
    const header = win.querySelector?.(".admin-floating-header");
    if (header) {
      header.addEventListener("pointerdown", event => {
        if (event.target?.closest?.("button")) return;
        event.preventDefault();
        bringToFront();
        const rect = win.getBoundingClientRect();
        const dx = event.clientX - rect.left;
        const dy = event.clientY - rect.top;
        header.setPointerCapture?.(event.pointerId);
        const move = moveEvent => {
          const maxX = Math.max(8, window.innerWidth - win.offsetWidth - 8);
          const maxY = Math.max(8, window.innerHeight - 48);
          win.style.left = `${Math.min(maxX, Math.max(8, moveEvent.clientX - dx))}px`;
          win.style.top = `${Math.min(maxY, Math.max(8, moveEvent.clientY - dy))}px`;
        };
        const stop = () => {
          header.removeEventListener("pointermove", move);
          header.removeEventListener("pointerup", stop);
          header.removeEventListener("pointercancel", stop);
        };
        header.addEventListener("pointermove", move);
        header.addEventListener("pointerup", stop);
        header.addEventListener("pointercancel", stop);
      });
    }
    win.querySelectorAll?.("[data-float-split]").forEach(button => {
      button.addEventListener("click", () => {
        openSplitView(tab, button.dataset.floatSplit);
        win.remove();
      });
    });
    win.querySelector("[data-float-popout]")?.addEventListener("click", () => {
      window.open(adminTabUrl(tab), "_blank", "noopener");
      win.remove();
    });
    win.querySelector("[data-float-close]")?.addEventListener("click", () => win.remove());
  }

  function closeAllFloatingWindows() {
    $("admin-floating-layer")?.querySelectorAll?.(".admin-floating-window").forEach(win => win.remove());
  }

  function openOmnibox() {
    if (mode !== "browser") {
      root.WorkspacePreferences?.setViewMode?.("browser");
      mode = "browser";
    }
    omniboxOpen = true;
    omniboxQuery = "";
    omniboxIndex = 0;
    renderBrowserBar();
  }

  function closeOmnibox() {
    if (!omniboxOpen) return;
    omniboxOpen = false;
    omniboxQuery = "";
    omniboxIndex = 0;
    renderBrowserBar();
  }

  function showTabMenu(event, id) {
    closeTabMenu();
    const entry = tabs.find(item => item.id === id);
    if (!entry) return;
    const left = Math.max(8, Math.min(event.clientX, (typeof window !== "undefined" ? window.innerWidth : 1024) - 230));
    const top = Math.max(8, Math.min(event.clientY, (typeof window !== "undefined" ? window.innerHeight : 768) - 250));
    tabMenu = document.createElement("div");
    tabMenu.id = "admin-tab-menu";
    tabMenu.className = "admin-tab-menu";
    tabMenu.style.left = `${left}px`;
    tabMenu.style.top = `${top}px`;
    tabMenu.setAttribute("role", "menu");
    tabMenu.innerHTML = `
      <button type="button" role="menuitem" onclick="AdminWorkspace.closeTabMenu(); AdminWorkspace.pinTab('${id}', ${entry.pinned ? "false" : "true"})">${entry.pinned ? "Unpin tab" : "Pin tab"}</button>
      <button type="button" role="menuitem" onclick="AdminWorkspace.closeTabMenu(); AdminWorkspace.openTabInNewTab('${entry.tab}')">Open in new tab</button>
      <button type="button" role="menuitem" onclick="AdminWorkspace.closeTabMenu(); AdminWorkspace.duplicateTab('${id}')">Duplicate tab</button>
      <div class="admin-tab-menu-divider"></div>
      <button type="button" role="menuitem" onclick="AdminWorkspace.closeTabMenu(); AdminWorkspace.openSplitView('${entry.tab}', 'left')">Split left</button>
      <button type="button" role="menuitem" onclick="AdminWorkspace.closeTabMenu(); AdminWorkspace.openSplitView('${entry.tab}', 'right')">Split right</button>
      <div class="admin-tab-menu-divider"></div>
      <button type="button" role="menuitem" onclick="AdminWorkspace.closeTabMenu(); AdminWorkspace.closeTab('${id}')">Close tab</button>
      <button type="button" role="menuitem" onclick="AdminWorkspace.closeTabMenu(); AdminWorkspace.closeOtherTabs('${id}')">Close other tabs</button>
      <button type="button" role="menuitem" onclick="AdminWorkspace.closeTabMenu(); AdminWorkspace.closeTabsToRight('${id}')">Close tabs to the right</button>`;
    document.body.appendChild(tabMenu);
  }

  function closeTabMenu() {
    tabMenu?.remove();
    tabMenu = null;
  }

  function pinTab(id, pinned) {
    const entry = tabs.find(item => item.id === id);
    if (!entry) return;
    entry.pinned = Boolean(pinned);
    if (entry.pinned) tabs = [entry, ...tabs.filter(item => item.id !== id)];
    closeTabMenu();
    persist();
    renderBrowserBar();
  }

  function duplicateTab(id) {
    const index = tabs.findIndex(item => item.id === id);
    if (index < 0) return;
    const source = tabs[index];
    const clone = { id: uid(), tab: source.tab, pinned: false };
    tabs.splice(index + 1, 0, clone);
    activeId = clone.id;
    pushHistory(activeId);
    closeTabMenu();
    persist();
    renderBrowserBar();
    root.switchAdminTab?.(clone.tab, { fromWorkspace: true, scroll: false, persist: true });
  }

  function closeOtherTabs(id) {
    const entry = tabs.find(item => item.id === id);
    if (!entry) return;
    if (splitOpen) closeSplitView();
    tabs = [entry];
    activeId = entry.id;
    history = [activeId];
    historyIndex = 0;
    closeTabMenu();
    persist();
    renderBrowserBar();
    root.switchAdminTab?.(entry.tab, { fromWorkspace: true, scroll: false, persist: true });
  }

  function closeTabsToRight(id) {
    const order = orderedTabs();
    const index = order.findIndex(item => item.id === id);
    if (index < 0) return;
    const remove = new Set(order.slice(index + 1).map(item => item.id));
    if (!remove.size) return;
    if (splitOpen && (remove.has(splitLeftId) || remove.has(splitRightId))) closeSplitView();
    tabs = tabs.filter(item => !remove.has(item.id));
    if (remove.has(activeId)) activeId = id;
    history = history.filter(tabId => tabs.some(item => item.id === tabId));
    if (!history.length) history = [activeId];
    historyIndex = history.length - 1;
    closeTabMenu();
    persist();
    renderBrowserBar();
    const entry = tabs.find(item => item.id === activeId);
    if (entry) root.switchAdminTab?.(entry.tab, { fromWorkspace: true, scroll: false, persist: true });
  }

  function moveTab(sourceId, targetId) {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const sourceIndex = tabs.findIndex(item => item.id === sourceId);
    const target = tabs.find(item => item.id === targetId);
    if (sourceIndex < 0 || !target) return;
    const [moved] = tabs.splice(sourceIndex, 1);
    moved.pinned = Boolean(target.pinned);
    const targetIndex = tabs.findIndex(item => item.id === targetId);
    tabs.splice(targetIndex < 0 ? tabs.length : targetIndex, 0, moved);
    dragTabId = "";
    persist();
    renderBrowserBar();
  }

  function reopenClosedTab() {
    const last = closedTabs.pop();
    if (!last) return;
    openTab(last.tab);
    const entry = tabs.find(item => item.tab === normalizeTab(last.tab));
    if (!entry) return;
    entry.pinned = Boolean(last.pinned);
    activeId = entry.id;
    pushHistory(activeId);
    persist();
    renderBrowserBar();
  }

  function cycleTab(delta) {
    const order = orderedTabs().filter(entry => isAllowed(entry.tab));
    if (order.length < 2) return;
    const index = order.findIndex(entry => entry.id === activeId);
    const next = order[(index + delta + order.length) % order.length];
    activateTab(next.id);
  }

  function activateTabIndex(index) {
    const order = orderedTabs().filter(entry => isAllowed(entry.tab));
    const entry = order[index];
    if (entry) activateTab(entry.id);
  }

  function renderFocusBar() {
    const target = $("admin-focus-bar");
    if (!target) return;
    const current = visibleTab() || defaultTab();
    target.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
        <div class="flex min-w-0 items-center gap-2">
          <button type="button" onclick="AdminWorkspace.openPalette('switch')" class="admin-workspace-pill-btn">All sections</button>
          <span class="text-slate-300">/</span>
          <span class="font-display text-sm font-bold uppercase text-christwood-blue truncate">${esc(tabLabel(current))}</span>
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" onclick="AdminWorkspace.showLaunchpad()" class="admin-workspace-pill-btn">Launchpad</button>
          <button type="button" onclick="WorkspacePreferences.openSettings()" class="admin-workspace-icon-btn" aria-label="View settings" title="View settings">${browserIcons.gear}</button>
        </div>
      </div>`;
  }

  function renderLaunchpadGroups(query = "") {
    const target = $("admin-launchpad-groups");
    if (!target) return;
    const needle = String(query || "").trim().toLowerCase();
    const { groups, meta } = config();
    const html = groups.map(group => {
      const entries = (group.tabs || []).filter(tab => isAllowed(tab) && meta[tab]).filter(tab => {
        if (!needle) return true;
        return `${meta[tab].label} ${group.label}`.toLowerCase().includes(needle);
      });
      if (!entries.length) return "";
      return `
        <section>
          <div class="flex items-center justify-between gap-2 px-1">
            <h3 class="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">${esc(group.label)}</h3>
            <span class="text-[10px] font-bold text-slate-400">${entries.length}</span>
          </div>
          <div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-2 mt-2">
            ${entries.map(tab => `
              <button type="button" onclick="AdminWorkspace.openSection('${tab}')" class="text-left rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-christwood-royal hover:shadow-md">
                <span class="block text-[10px] font-extrabold uppercase tracking-widest text-christwood-royal">${esc(group.label)}</span>
                <span class="mt-1 block font-display text-lg font-bold text-christwood-blue">${esc(meta[tab].label)}</span>
                <span class="mt-3 block text-[11px] font-bold text-slate-500">Open section →</span>
              </button>`).join("")}
          </div>
        </section>`;
    }).join("");
    target.innerHTML = html || `<div class="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">No sections match that search.</div>`;
  }

  function renderLaunchpad() {
    const target = $("admin-launchpad");
    if (!target) return;
    target.innerHTML = `
      <div class="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">Launchpad</span>
            <h2 class="font-display text-2xl font-bold uppercase text-christwood-blue mt-1">Open a section</h2>
            <p class="text-xs text-slate-500 mt-1">Search every page you can access, then jump straight into it.</p>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" onclick="WorkspacePreferences.openSettings()" class="admin-workspace-pill-btn">View settings</button>
          </div>
        </div>
        <label class="block mt-4">
          <span class="sr-only">Search pages</span>
          <input id="admin-launchpad-search" type="search" placeholder="Search pages, e.g. rosters, game day, forms…" oninput="AdminWorkspace.filterLaunchpad(this.value)" class="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-christwood-royal focus:ring-2 focus:ring-christwood-royal/20" />
        </label>
      </div>
      <div id="admin-launchpad-groups" class="mt-4 space-y-4"></div>`;
    renderLaunchpadGroups("");
  }

  function renderAll() {
    syncModeVisibility();
    if (mode === "browser") {
      renderBrowserBar();
      if (tabs.find(entry => entry.id === activeId)?.tab === "newtab") renderNewTabPage();
    }
    if (mode === "focus") renderFocusBar();
    if (mode === "launchpad") renderLaunchpad();
  }

  function applyViewMode(next) {
    mode = paneMode() ? "classic" : (VIEW_MODES.has(next) ? next : "classic");
    if (!initialized) return;
    if (mode !== "browser") {
      deactivateSplitView();
      closeAllFloatingWindows();
    }
    renderAll();
    if (mode === "browser") {
      if (splitActive) {
        const shell = $("admin-split-shell");
        if (!shell || shell.classList.contains("hidden")) {
          ensureSplitShell();
          $("admin-view")?.classList.add("admin-workspace-split");
          renderSplitView();
        }
      }
      applyPanelSize();
    } else {
      clearPanelSize();
    }
  }

  function toggleBrowserFullscreen() {
    if (paneMode()) return;
    browserFullscreen = !browserFullscreen;
    persist();
    syncModeVisibility();
    renderBrowserBar();
  }

  function syncActiveTab() {
    if (paneMode()) return;
    if (mode !== "browser") {
      if (mode === "focus") renderFocusBar();
      return;
    }
    const current = normalizeTab(visibleTab());
    if (!current) return;
    let entry = tabs.find(item => item.tab === current);
    if (!entry) {
      entry = { id: uid(), tab: current, pinned: false };
      tabs.push(entry);
    }
    if (splitOpen && (entry.id === splitLeftId || entry.id === splitRightId)) {
      activateSplit();
      return;
    }
    if (entry.id !== activeId) {
      activeId = entry.id;
      pushHistory(activeId);
    }
    persist();
    renderBrowserBar();
  }

  function openTab(tab, options = {}) {
    const next = normalizeTab(tab);
    if (!isAllowed(next)) return;
    if (splitOpen && (next === splitLeftTab || next === splitRightTab)) {
      activateSplit();
      return;
    }
    deactivateSplitView();
    let entry = tabs.find(item => item.tab === next);
    if (!entry) {
      entry = { id: uid(), tab: next, pinned: false };
      tabs.push(entry);
    }
    activeId = entry.id;
    if (options.recordHistory !== false) pushHistory(activeId);
    persist();
    renderBrowserBar();
    if (options.switch !== false) {
      root.switchAdminTab?.(next, { fromWorkspace: true, scroll: false, persist: true });
      if (next === "newtab") renderNewTabPage();
    }
  }

  function activateTab(id, options = {}) {
    const entry = tabs.find(item => item.id === id);
    if (!entry) return;
    if (splitOpen && (id === splitLeftId || id === splitRightId)) {
      activateSplit();
      return;
    }
    deactivateSplitView();
    activeId = id;
    if (options.recordHistory !== false) pushHistory(id);
    persist();
    renderBrowserBar();
    root.switchAdminTab?.(entry.tab, { fromWorkspace: true, scroll: false, persist: true });
    if (entry.tab === "newtab") renderNewTabPage();
  }

  function closeTab(id) {
    const index = tabs.findIndex(item => item.id === id);
    if (index < 0) return;
    const closing = tabs[index];
    if (splitOpen && (closing.id === splitLeftId || closing.id === splitRightId)) closeSplitView();
    closedTabs.push({ tab: closing.tab, pinned: Boolean(closing.pinned) });
    if (closedTabs.length > 12) closedTabs.shift();
    const wasActive = closing.id === activeId;
    tabs.splice(index, 1);
    if (!tabs.length) {
      const tab = normalizeTab(defaultTab());
      tabs.push({ id: uid(), tab, pinned: false });
      activeId = tabs[0].id;
      history = [activeId];
      historyIndex = 0;
    } else if (wasActive) {
      const isSplitEntry = entry => splitOpen && (entry.id === splitLeftId || entry.id === splitRightId);
      const ordered = [...tabs.slice(index), ...tabs.slice(0, index)];
      const next = ordered.find(entry => !isSplitEntry(entry)) || ordered[0];
      activeId = next.id;
      pushHistory(activeId);
    }
    persist();
    renderBrowserBar();
    if (wasActive) {
      const entry = tabs.find(item => item.id === activeId);
      if (!entry) return;
      if (splitOpen && (entry.id === splitLeftId || entry.id === splitRightId)) {
        activateSplit();
        return;
      }
      root.switchAdminTab?.(entry.tab, { fromWorkspace: true, scroll: false, persist: true });
    }
  }

  function navigateHistory(delta) {
    let next = historyIndex + delta;
    while (next >= 0 && next < history.length && !tabs.some(entry => entry.id === history[next])) next += delta;
    if (next < 0 || next >= history.length) return;
    const entry = tabs.find(item => item.id === history[next]);
    if (!entry) return;
    historyIndex = next;
    if (splitOpen && (entry.id === splitLeftId || entry.id === splitRightId)) {
      activateSplit();
      return;
    }
    deactivateSplitView();
    activeId = entry.id;
    persist();
    renderBrowserBar();
    root.switchAdminTab?.(entry.tab, { fromWorkspace: true, scroll: false, persist: true });
  }

  function ensurePalette() {
    if ($("admin-page-palette")) return;
    document.body.insertAdjacentHTML("beforeend", `
      <div id="admin-page-palette" class="hidden fixed inset-0 z-[130] bg-slate-900/50 backdrop-blur-sm flex items-start justify-center p-4 pt-[8vh]">
        <div class="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div class="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
            <span class="text-slate-400" aria-hidden="true">⌕</span>
            <input id="admin-page-palette-search" type="search" placeholder="Search pages…" autocomplete="off" class="min-w-0 flex-1 bg-transparent text-sm outline-none" />
            <button type="button" onclick="AdminWorkspace.closePalette()" class="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-500">Esc</button>
          </div>
          <div id="admin-page-palette-results" class="max-h-[60vh] overflow-y-auto p-2"></div>
        </div>
      </div>`);
    const input = $("admin-page-palette-search");
    input?.addEventListener("input", event => filterPalette(event.target.value));
    input?.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePalette();
      } else if (event.key === "Enter") {
        const first = $("admin-page-palette-results")?.querySelector("[data-palette-tab]");
        if (first) {
          event.preventDefault();
          choosePaletteTab(first.dataset.paletteTab);
        }
      }
    });
    $("admin-page-palette")?.addEventListener("click", event => {
      if (event.target.id === "admin-page-palette") closePalette();
    });
  }

  function renderPaletteResults(query = "") {
    const target = $("admin-page-palette-results");
    if (!target) return;
    const needle = String(query || "").trim().toLowerCase();
    const { groups, meta } = config();
    const html = groups.map(group => {
      const entries = (group.tabs || []).filter(tab => isAllowed(tab) && meta[tab]).filter(tab => {
        if (!needle) return true;
        return `${meta[tab].label} ${group.label}`.toLowerCase().includes(needle);
      });
      if (!entries.length) return "";
      return `
        <div class="mb-2">
          <div class="px-2 py-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">${esc(group.label)}</div>
          ${entries.map(tab => `
            <button type="button" data-palette-tab="${tab}" onclick="AdminWorkspace.choosePaletteTab('${tab}')" class="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-slate-100">
              <span class="min-w-0">
                <span class="block truncate text-sm font-bold text-slate-800">${esc(meta[tab].label)}</span>
                <span class="block text-[10px] uppercase tracking-wider text-slate-400">${esc(group.label)}</span>
              </span>
              <span class="text-xs text-slate-400" aria-hidden="true">↵</span>
            </button>`).join("")}
        </div>`;
    }).join("");
    target.innerHTML = html || `<div class="p-6 text-center text-sm text-slate-500">No pages match that search.</div>`;
  }

  function openPalette(purpose = "new-tab") {
    ensurePalette();
    palettePurpose = purpose === "switch" ? "switch" : "new-tab";
    const input = $("admin-page-palette-search");
    if (input) input.value = "";
    renderPaletteResults("");
    $("admin-page-palette")?.classList.remove("hidden");
    setTimeout(() => input?.focus(), 0);
  }

  function closePalette() {
    $("admin-page-palette")?.classList.add("hidden");
  }

  function filterPalette(value) {
    renderPaletteResults(value);
  }

  function choosePaletteTab(tab) {
    const next = normalizeTab(tab);
    if (!isAllowed(next)) return;
    closePalette();
    if (palettePurpose === "new-tab" && mode === "browser") {
      openTab(next);
      return;
    }
    root.switchAdminTab?.(next, { scroll: false, persist: true });
  }

  function filterLaunchpad(value) {
    renderLaunchpadGroups(value);
  }

  function openSection(tab) {
    const next = normalizeTab(tab);
    if (!isAllowed(next)) return;
    if (mode === "launchpad") {
      if (root.WorkspacePreferences?.setViewMode) root.WorkspacePreferences.setViewMode("classic");
      else applyViewMode("classic");
      root.switchAdminTab?.(next, { scroll: false, persist: true });
      return;
    }
    if (mode === "browser") {
      openTab(next);
      return;
    }
    root.switchAdminTab?.(next, { scroll: false, persist: true });
  }

  function showLaunchpad() {
    if (root.WorkspacePreferences?.setViewMode) {
      root.WorkspacePreferences.setViewMode("launchpad");
    } else {
      applyViewMode("launchpad");
    }
  }

  function onAdminTabChanged(tab, options = {}) {
    const next = normalizeTab(tab);
    if (mode === "browser") {
      if (options.fromWorkspace) {
        const entry = tabs.find(item => item.id === activeId);
        if (!entry || entry.tab !== next) {
          const existing = tabs.find(item => item.tab === next);
          if (existing) activeId = existing.id;
          else {
            tabs.push({ id: uid(), tab: next, pinned: false });
            activeId = tabs[tabs.length - 1].id;
          }
          pushHistory(activeId);
          persist();
        }
        renderBrowserBar();
      } else {
        openTab(next, { switch: false });
      }
    } else if (mode === "focus") {
      renderFocusBar();
    }
    if (next === "newtab") renderNewTabPage();
  }

  function refresh() {
    if (!initialized) {
      init();
      return;
    }
    if (loadedForUser !== sessionId()) {
      loadedForUser = sessionId();
      readState();
      deactivateSplitView();
      closeAllFloatingWindows();
    }
    mode = paneMode() ? "classic" : (root.WorkspacePreferences?.state?.viewMode || mode);
    if (mode !== "browser") {
      deactivateSplitView();
      closeAllFloatingWindows();
    }
    syncActiveTab();
    renderAll();
    if (mode === "browser") applyPanelSize();
    else clearPanelSize();
  }

  function workspaceFrameSource(source) {
    if (!source) return false;
    if ([...browserFrames.values()].some(record => record.frame?.contentWindow === source)) return true;
    return ["admin-split-left", "admin-split-right"].some(id => $(id)?.contentWindow === source);
  }

  function handlePaneTabMessage(event) {
    if (paneMode() || mode !== "browser") return;
    if (event.origin !== root.location?.origin) return;
    const data = event.data;
    if (data?.type === "csw-admin-shortcut") {
      if (data.shortcut === "new-tab" && workspaceFrameSource(event.source)) openNewTab();
      return;
    }
    if (!data || data.type !== "csw-admin-tab-change") return;
    const next = normalizeTab(data.tab);
    if (!next || !isAllowed(next) || !event.source) return;

    const browserEntry = [...browserFrames.entries()].find(([, record]) => record.frame?.contentWindow === event.source);
    if (browserEntry) {
      const [id, record] = browserEntry;
      if (record.tab === next) return;
      const entry = tabs.find(item => item.id === id);
      if (!entry) return;
      entry.tab = next;
      record.tab = next;
      if (record.frame.dataset) record.frame.dataset.tab = next;
      record.frame.title = tabLabel(next);
      persist();
      renderBrowserBar();
      return;
    }

    const leftFrame = $("admin-split-left");
    const rightFrame = $("admin-split-right");
    const side = leftFrame?.contentWindow === event.source ? "left"
      : rightFrame?.contentWindow === event.source ? "right" : "";
    if (!side) return;
    const current = side === "left" ? splitLeftTab : splitRightTab;
    if (current === next) return;
    const id = side === "left" ? splitLeftId : splitRightId;
    const entry = tabs.find(item => item.id === id);
    if (side === "left") splitLeftTab = next;
    else splitRightTab = next;
    if (entry) entry.tab = next;
    const frame = side === "left" ? leftFrame : rightFrame;
    if (frame) {
      if (frame.dataset) frame.dataset.tab = next;
      frame.title = tabLabel(next);
    }
    const addressHost = $("admin-split-shell")?.querySelector?.(`[data-split-address="${side}"]`);
    if (addressHost) addressHost.innerHTML = addressBarMarkup(next, `Address bar for ${tabLabel(next)}`, side);
    persist();
    renderSplitView();
    renderBrowserBar();
  }

  function init() {
    if (initialized) {
      renderAll();
      return;
    }
    initialized = true;
    loadedForUser = sessionId();
    mode = paneMode() ? "classic" : (root.WorkspacePreferences?.state?.viewMode || mode);
    readState();
    ensurePalette();
    ensureNewTabPanel();
    observePanelResize();
    applyViewMode(mode);
    applyAdminTabRequest();
  }

  if (typeof document !== "undefined") {
    if (!paneMode()) root.addEventListener?.("message", handlePaneTabMessage);

    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      if (omniboxOpen) {
        event.preventDefault();
        closeOmnibox();
        return;
      }
      if (tabMenu) {
        event.preventDefault();
        closeTabMenu();
        return;
      }
      if ($("admin-page-palette") && !$("admin-page-palette").classList.contains("hidden")) {
        event.preventDefault();
        closePalette();
      }
    });

    document.addEventListener("click", event => {
      if (tabMenu && !tabMenu.contains(event.target)) closeTabMenu();
      if (omniboxOpen && !event.target?.closest?.("#admin-browser-bar, .admin-omnibox-trigger")) closeOmnibox();
    });

    const isTabDropTarget = target => Boolean(target?.closest?.("[data-tab-id], #admin-tab-dropzones, #admin-browser-bar, #admin-floating-layer"));
    document.addEventListener("dragover", event => {
      if (!dragTabId || !event.dataTransfer || isTabDropTarget(event.target)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    });
    document.addEventListener("drop", event => {
      if (!dragTabId || isTabDropTarget(event.target)) return;
      const entry = tabs.find(item => item.id === dragTabId);
      dragTabId = "";
      hideDropZones();
      if (entry && entry.tab !== "newtab") openFloatingWindow(entry.tab);
    });

    document.addEventListener("keydown", event => {
      if (paneMode()) return;
      if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
      const admin = $("admin-view");
      if (!admin || admin.classList.contains("hidden")) return;
      if (event.target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      const key = String(event.key || "").toLowerCase();
      if (key === "t") {
        event.preventDefault();
        openNewTab();
      } else if (key === "w") {
        event.preventDefault();
        closeTab(activeId);
      } else if (key === "r") {
        event.preventDefault();
        reopenClosedTab();
      } else if (event.code === "BracketRight") {
        event.preventDefault();
        cycleTab(1);
      } else if (event.code === "BracketLeft") {
        event.preventDefault();
        cycleTab(-1);
      } else if (/^Digit[1-9]$/.test(event.code || "")) {
        event.preventDefault();
        activateTabIndex(Number(event.code.slice(5)) - 1);
      }
    });
  }

  root.AdminWorkspace = {
    init,
    refresh,
    applyViewMode,
    onAdminTabChanged,
    openNewTab,
    openTabInNewTab,
    chooseNewTabSection,
    filterNewTab,
    resolveTabQuery,
    addressSuggestions,
    updateAddressSuggestions,
    hideAddressSuggestions,
    handleAddressKeydown,
    chooseAddressSuggestion,
    navigateActiveTab,
    navigateSplitPane,
    openSplitView,
    deactivateSplitView,
    closeSplitView,
    activateSplit,
    swapSplitPanes,
    openFloatingWindow,
    closeAllFloatingWindows,
    adminTabUrl,
    openTab,
    activateTab,
    closeTab,
    moveTab,
    back: () => navigateHistory(-1),
    forward: () => navigateHistory(1),
    openOmnibox,
    closeOmnibox,
    pinTab,
    duplicateTab,
    closeOtherTabs,
    closeTabsToRight,
    closeTabMenu,
    reopenClosedTab,
    cycleTab,
    activateTabIndex,
    openPalette,
    closePalette,
    filterPalette,
    choosePaletteTab,
    filterLaunchpad,
    openSection,
    showLaunchpad,
    renderLaunchpad,
    toggleBrowserFullscreen,
    refreshTab,
    refreshSplitPane,
    refreshSplitPanes,
    refreshAddressTarget,
    get state() {
      return {
        mode,
        tabs: tabs.map(entry => ({ ...entry })),
        activeId,
        history: [...history],
        historyIndex,
        omniboxOpen,
        closedTabs: closedTabs.map(entry => ({ ...entry })),
        splitOpen,
        splitActive,
        splitLeftTab,
        splitRightTab,
        splitLeftId,
        splitRightId,
        browserFullscreen
      };
    }
  };
})();
