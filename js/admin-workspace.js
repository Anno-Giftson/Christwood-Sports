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
    let saved = {};
    try {
      saved = typeof localStorage === "undefined" ? {} : JSON.parse(localStorage.getItem(storageKey()) || "{}") || {};
    } catch {
      saved = {};
    }
    const meta = config().meta;
    tabs = Array.isArray(saved.tabs)
      ? saved.tabs
        .map(entry => entry && entry.id ? { id: String(entry.id), tab: normalizeTab(entry.tab) } : null)
        .filter(entry => entry && meta[entry.tab] && isAllowed(entry.tab))
      : [];
    activeId = typeof saved.activeId === "string" ? saved.activeId : "";
    if (!tabs.length) {
      const tab = normalizeTab(defaultTab());
      tabs = [{ id: uid(), tab }];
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
  }

  function persist() {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(storageKey(), JSON.stringify({ tabs, activeId, history, historyIndex }));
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
    $("admin-browser-bar")?.classList.toggle("hidden", mode !== "browser");
    $("admin-focus-bar")?.classList.toggle("hidden", mode !== "focus");
    $("admin-launchpad")?.classList.toggle("hidden", mode !== "launchpad");
    $("admin-layout")?.classList.toggle("hidden", mode === "launchpad");
  }

  const browserIcons = {
    back: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5"/></svg>`,
    forward: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5"/></svg>`,
    plus: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11"/></svg>`,
    search: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="8.75" cy="8.75" r="4.75"/><path d="m12.25 12.25 4 4"/></svg>`,
    grid: `<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="5" r="1.3"/><circle cx="10" cy="5" r="1.3"/><circle cx="15" cy="5" r="1.3"/><circle cx="5" cy="10" r="1.3"/><circle cx="10" cy="10" r="1.3"/><circle cx="15" cy="10" r="1.3"/><circle cx="5" cy="15" r="1.3"/><circle cx="10" cy="15" r="1.3"/><circle cx="15" cy="15" r="1.3"/></svg>`,
    gear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .66.39 1.26 1 1.51H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
    page: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.75h5.25L15 6.5v10.75H6z"/><path d="M11.25 2.75V6.5H15"/></svg>`
  };

  function renderBrowserBar() {
    const target = $("admin-browser-bar");
    if (!target) return;
    const entries = tabs.filter(entry => isAllowed(entry.tab)).map(entry => {
      const active = entry.id === activeId;
      const label = esc(tabLabel(entry.tab));
      return `
        <div class="admin-browser-tab ${active ? "is-active" : ""}">
          <button type="button" role="tab" aria-selected="${active}" class="admin-browser-tab-main" onclick="AdminWorkspace.activateTab('${entry.id}')" title="${label}">
            <span class="admin-browser-tab-favicon">${browserIcons.page}</span>
            <span class="admin-browser-tab-label">${label}</span>
          </button>
          <button type="button" class="admin-browser-tab-close" onclick="event.stopPropagation(); AdminWorkspace.closeTab('${entry.id}')" aria-label="Close ${label}" title="Close tab">&times;</button>
        </div>`;
    }).join("");
    target.innerHTML = `
      <div class="admin-browser-shell">
        <div class="admin-browser-history" aria-label="Tab history">
          <button type="button" onclick="AdminWorkspace.back()" ${historyIndex <= 0 ? "disabled" : ""} class="admin-workspace-icon-btn" aria-label="Back" title="Back">${browserIcons.back}</button>
          <button type="button" onclick="AdminWorkspace.forward()" ${historyIndex >= history.length - 1 ? "disabled" : ""} class="admin-workspace-icon-btn" aria-label="Forward" title="Forward">${browserIcons.forward}</button>
        </div>
        <div class="admin-browser-tabs" role="tablist" aria-label="Open command center pages">${entries}</div>
        <div class="admin-browser-actions">
          <button type="button" onclick="AdminWorkspace.openPalette('new-tab')" class="admin-workspace-newtab-btn" title="Open a new tab">${browserIcons.plus}<span>New tab</span></button>
          <span class="admin-browser-divider" aria-hidden="true"></span>
          <button type="button" onclick="AdminWorkspace.openPalette('new-tab')" class="admin-workspace-icon-btn" aria-label="Search pages" title="Search pages">${browserIcons.search}</button>
          <button type="button" onclick="AdminWorkspace.showLaunchpad()" class="admin-workspace-icon-btn" aria-label="Launchpad" title="Launchpad">${browserIcons.grid}</button>
          <button type="button" onclick="WorkspacePreferences.openSettings()" class="admin-workspace-icon-btn" aria-label="View settings" title="View settings">${browserIcons.gear}</button>
        </div>
      </div>`;
    const activeTab = target.querySelector(".admin-browser-tab.is-active");
    const tabsEl = target.querySelector(".admin-browser-tabs");
    if (activeTab && tabsEl && typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        if (tabsEl.scrollWidth <= tabsEl.clientWidth) return;
        tabsEl.scrollLeft = Math.max(0, activeTab.offsetLeft - tabsEl.offsetLeft - 8);
      });
    }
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
    if (mode === "browser") renderBrowserBar();
    if (mode === "focus") renderFocusBar();
    if (mode === "launchpad") renderLaunchpad();
  }

  function applyViewMode(next) {
    mode = VIEW_MODES.has(next) ? next : "classic";
    if (!initialized) return;
    renderAll();
  }

  function syncActiveTab() {
    if (mode !== "browser") {
      if (mode === "focus") renderFocusBar();
      return;
    }
    const current = normalizeTab(visibleTab());
    if (!current) return;
    let entry = tabs.find(item => item.tab === current);
    if (!entry) {
      entry = { id: uid(), tab: current };
      tabs.push(entry);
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
    let entry = tabs.find(item => item.tab === next);
    if (!entry) {
      entry = { id: uid(), tab: next };
      tabs.push(entry);
    }
    activeId = entry.id;
    if (options.recordHistory !== false) pushHistory(activeId);
    persist();
    renderBrowserBar();
    if (options.switch !== false) {
      root.switchAdminTab?.(next, { fromWorkspace: true, scroll: false, persist: true });
    }
  }

  function activateTab(id, options = {}) {
    const entry = tabs.find(item => item.id === id);
    if (!entry) return;
    activeId = id;
    if (options.recordHistory !== false) pushHistory(id);
    persist();
    renderBrowserBar();
    root.switchAdminTab?.(entry.tab, { fromWorkspace: true, scroll: false, persist: true });
  }

  function closeTab(id) {
    const index = tabs.findIndex(item => item.id === id);
    if (index < 0) return;
    const wasActive = tabs[index].id === activeId;
    tabs.splice(index, 1);
    if (!tabs.length) {
      const tab = normalizeTab(defaultTab());
      tabs.push({ id: uid(), tab });
      activeId = tabs[0].id;
      history = [activeId];
      historyIndex = 0;
    } else if (wasActive) {
      const next = tabs[Math.min(index, tabs.length - 1)];
      activeId = next.id;
      pushHistory(activeId);
    }
    persist();
    renderBrowserBar();
    if (wasActive) {
      const entry = tabs.find(item => item.id === activeId);
      if (entry) root.switchAdminTab?.(entry.tab, { fromWorkspace: true, scroll: false, persist: true });
    }
  }

  function navigateHistory(delta) {
    let next = historyIndex + delta;
    while (next >= 0 && next < history.length && !tabs.some(entry => entry.id === history[next])) next += delta;
    if (next < 0 || next >= history.length) return;
    historyIndex = next;
    activeId = history[next];
    persist();
    renderBrowserBar();
    const entry = tabs.find(item => item.id === activeId);
    if (entry) root.switchAdminTab?.(entry.tab, { fromWorkspace: true, scroll: false, persist: true });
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
            tabs.push({ id: uid(), tab: next });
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
  }

  function refresh() {
    if (!initialized) {
      init();
      return;
    }
    if (loadedForUser !== sessionId()) {
      loadedForUser = sessionId();
      readState();
    }
    mode = root.WorkspacePreferences?.state?.viewMode || mode;
    syncActiveTab();
    renderAll();
  }

  function init() {
    if (initialized) {
      renderAll();
      return;
    }
    initialized = true;
    loadedForUser = sessionId();
    mode = root.WorkspacePreferences?.state?.viewMode || mode;
    readState();
    ensurePalette();
    applyViewMode(mode);
  }

  if (typeof document !== "undefined") document.addEventListener("keydown", event => {
    if (event.key === "Escape" && $("admin-page-palette") && !$("admin-page-palette").classList.contains("hidden")) {
      event.preventDefault();
      closePalette();
    }
  });

  root.AdminWorkspace = {
    init,
    refresh,
    applyViewMode,
    onAdminTabChanged,
    openTab,
    activateTab,
    closeTab,
    back: () => navigateHistory(-1),
    forward: () => navigateHistory(1),
    openPalette,
    closePalette,
    filterPalette,
    choosePaletteTab,
    filterLaunchpad,
    openSection,
    showLaunchpad,
    renderLaunchpad,
    get state() {
      return { mode, tabs: tabs.map(entry => ({ ...entry })), activeId, history: [...history], historyIndex };
    }
  };
})();
