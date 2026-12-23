(function () {
  "use strict";

  const STORAGE_PREFIX = "christwood-workspace-prefs:";
  const DEFAULTS = Object.freeze({
    viewMode: "classic",
    accent: "blue",
    density: "comfortable",
    style: "professional",
    navGroupMode: "collapsed"
  });

  const ACCENTS = {
    blue: { label: "Christwood Blue", accent: "#0B2341", strong: "#004088", soft: "#e0f2fe", deep: "#061529", light: "#93c5fd" },
    teal: { label: "Teal", accent: "#0f766e", strong: "#115e59", soft: "#ccfbf1", deep: "#042f2e", light: "#5eead4" },
    green: { label: "Forest", accent: "#166534", strong: "#14532d", soft: "#dcfce7", deep: "#052e16", light: "#86efac" },
    violet: { label: "Violet", accent: "#5b21b6", strong: "#4c1d95", soft: "#ede9fe", deep: "#2e1065", light: "#c4b5fd" },
    amber: { label: "Amber", accent: "#b45309", strong: "#92400e", soft: "#fef3c7", deep: "#451a03", light: "#fcd34d" },
    rose: { label: "Rose", accent: "#9f1239", strong: "#881337", soft: "#ffe4e6", deep: "#4c0519", light: "#fda4af" },
    slate: { label: "Slate", accent: "#334155", strong: "#1e293b", soft: "#f1f5f9", deep: "#0f172a", light: "#cbd5e1" }
  };

  const DENSITIES = {
    comfortable: { label: "Comfortable", hint: "Balanced spacing for everyday work." },
    compact: { label: "Compact", hint: "More information with less scrolling." },
    tight: { label: "Tight", hint: "Maximum density for small screens." },
    spacious: { label: "Spacious", hint: "Extra breathing room for large displays." }
  };

  const STYLES = {
    professional: { label: "Professional", hint: "Crisp corners and restrained shadows." },
    casual: { label: "Casual", hint: "Softer corners and friendlier headings." },
    minimal: { label: "Minimal", hint: "Flat surfaces with almost no decoration." },
    bold: { label: "Bold", hint: "Stronger borders and a confident accent." }
  };

  const VIEW_MODES = {
    classic: { label: "Classic", hint: "Sidebar navigation with one section at a time. This is the default." },
    browser: { label: "Browser tabs", hint: "Open several sections as tabs, then move back and forward." },
    focus: { label: "Focus", hint: "Hide the sidebar and work in one full-width section." },
    launchpad: { label: "Launchpad", hint: "Start from a searchable grid of every section." }
  };

  const NAV_GROUP_MODES = {
    collapsed: { label: "Collapsed by default", hint: "Start with every section heading closed. Open only what you need." },
    active: { label: "Active section only", hint: "Open the heading for the section you are viewing and close the rest." },
    expanded: { label: "Expanded", hint: "Show every section and its tabs at once." }
  };

  let state = { ...DEFAULTS };
  const root = typeof window !== "undefined" ? window : globalThis;
  const $ = id => typeof document !== "undefined" ? document.getElementById(id) : null;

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

  function normalize(value) {
    const source = value && typeof value === "object" ? value : {};
    return {
      viewMode: VIEW_MODES[source.viewMode] ? source.viewMode : DEFAULTS.viewMode,
      accent: ACCENTS[source.accent] ? source.accent : DEFAULTS.accent,
      density: DENSITIES[source.density] ? source.density : DEFAULTS.density,
      style: STYLES[source.style] ? source.style : DEFAULTS.style,
      navGroupMode: NAV_GROUP_MODES[source.navGroupMode] ? source.navGroupMode : DEFAULTS.navGroupMode
    };
  }

  function readLocal() {
    try {
      if (typeof localStorage === "undefined") return { ...DEFAULTS };
      return normalize(JSON.parse(localStorage.getItem(storageKey()) || "{}"));
    } catch {
      return { ...DEFAULTS };
    }
  }

  function writeLocal() {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(storageKey(), JSON.stringify(state));
    } catch {
      // Preferences still apply for this session.
    }
  }

  function apply(options = {}) {
    if (typeof document === "undefined") return;
    const html = document.documentElement;
    const accent = ACCENTS[state.accent] || ACCENTS.blue;
    html.dataset.cswViewMode = state.viewMode;
    html.dataset.cswAccent = state.accent;
    html.dataset.cswDensity = state.density;
    html.dataset.cswStyle = state.style;
    html.dataset.cswNavGroupMode = state.navGroupMode;
    html.style.setProperty("--csw-accent", accent.accent);
    html.style.setProperty("--csw-accent-strong", accent.strong);
    html.style.setProperty("--csw-accent-soft", accent.soft);
    html.style.setProperty("--csw-accent-deep", accent.deep);
    html.style.setProperty("--csw-accent-light", accent.light);
    root.AdminWorkspace?.applyViewMode?.(state.viewMode);
    refreshSummaries();
    try {
      if (root.parent && root.parent !== root) {
        root.parent.postMessage({
          type: "csw-workspace-prefs-updated",
          preferences: { ...state },
          userInitiated: options.userInitiated === true
        }, root.location.origin);
      }
    } catch {
      // The shell can still read the saved preference from local storage.
    }
  }

  function applyRemote(remote) {
    if (!remote || typeof remote !== "object" || !Object.keys(remote).length) return;
    state = normalize({ ...state, ...remote });
    writeLocal();
    apply();
  }

  async function refresh() {
    state = readLocal();
    apply();
    const features = root.AdvancedFeatures;
    if (features?.loadPreferences && typeof currentSession !== "undefined" && currentSession) {
      try {
        await features.loadPreferences();
        applyRemote(features.state?.preferences?.ui_preferences || {});
      } catch {
        // Local preferences remain available when the network is unavailable.
      }
    }
  }

  async function save(patch) {
    state = normalize({ ...state, ...patch });
    writeLocal();
    apply({ userInitiated: true });
    if (sessionId() === "guest") return false;
    const features = root.AdvancedFeatures;
    if (!features?.savePreferences) return true;
    try {
      return await features.savePreferences({ ui_preferences: state });
    } catch {
      return false;
    }
  }

  function setViewMode(viewMode) {
    return save({ viewMode });
  }

  function setNavGroupMode(navGroupMode) {
    return save({ navGroupMode });
  }

  function ensureModal() {
    if ($("workspace-prefs-modal")) return;
    document.body.insertAdjacentHTML("beforeend", `
      <div id="workspace-prefs-modal" class="hidden fixed inset-0 z-[260] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
        <div class="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
          <div class="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <span class="text-[11px] font-extrabold uppercase tracking-widest text-christwood-royal">Personal view</span>
              <h2 class="font-display text-2xl font-bold text-christwood-blue uppercase mt-1">Command Center View</h2>
              <p class="text-xs text-slate-500 mt-1">Choose how your workspace is arranged. These preferences are saved to your account.</p>
            </div>
            <button type="button" onclick="WorkspacePreferences.closeSettings()" aria-label="Close view settings" class="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 text-xl leading-none">&times;</button>
          </div>
          <div id="workspace-prefs-body" class="pt-4"></div>
          <div class="flex flex-wrap items-center justify-between gap-3 pt-4 mt-4 border-t border-slate-200">
            <button type="button" onclick="WorkspacePreferences.reset()" class="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50">Reset to default</button>
            <div class="flex items-center gap-3">
              <span id="workspace-prefs-saved" class="text-[11px] font-semibold text-emerald-600"></span>
              <button type="button" onclick="WorkspacePreferences.closeSettings()" class="px-5 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-sm font-bold">Done</button>
            </div>
          </div>
        </div>
      </div>`);
    $("workspace-prefs-modal")?.addEventListener("click", event => {
      if (event.target.id === "workspace-prefs-modal") closeSettings();
      const option = event.target.closest?.("[data-workspace-pref]");
      if (!option) return;
      const key = option.dataset.workspacePref;
      const value = option.dataset.workspaceValue;
      if (!key || !value) return;
      save({ [key]: value }).then(ok => setSavedStatus(ok ? "Saved" : "Saved locally"));
      renderModalBody();
    });
  }

  function optionButton(key, value, label, hint, active, swatch = "") {
    return `
      <button type="button" data-workspace-pref="${key}" data-workspace-value="${value}"
        class="group text-left rounded-xl border p-3 transition ${active ? "csw-selected-option border-christwood-royal bg-sky-50 ring-2 ring-christwood-royal/20" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"}">
        <span class="flex items-start gap-2">
          ${swatch ? `<span class="mt-0.5 w-4 h-4 rounded-full border border-black/10 shrink-0" style="background:${swatch}"></span>` : ""}
          <span class="min-w-0 flex-1 text-xs font-extrabold leading-tight text-slate-800">${label}</span>
          ${active ? `<span class="shrink-0 text-[9px] font-extrabold uppercase tracking-wider text-christwood-royal">Selected</span>` : ""}
        </span>
        <span class="block text-[11px] text-slate-500 mt-1 leading-snug">${hint}</span>
      </button>`;
  }

  function renderModalBody() {
    const body = $("workspace-prefs-body");
    if (!body) return;
    const accent = ACCENTS[state.accent] || ACCENTS.blue;
    const density = DENSITIES[state.density] || DENSITIES.comfortable;
    const style = STYLES[state.style] || STYLES.professional;
    const densityTokens = {
      comfortable: { pad: "1rem", gap: "0.5rem", rowGap: "0.45rem", font: "0.75rem", line: "1.35" },
      compact: { pad: "0.7rem", gap: "0.35rem", rowGap: "0.3rem", font: "0.7rem", line: "1.3" },
      tight: { pad: "0.5rem", gap: "0.25rem", rowGap: "0.2rem", font: "0.66rem", line: "1.25" },
      spacious: { pad: "1.5rem", gap: "0.75rem", rowGap: "0.7rem", font: "0.82rem", line: "1.45" }
    }[state.density] || { pad: "1rem", gap: "0.5rem", rowGap: "0.45rem", font: "0.75rem", line: "1.35" };
    const darkMode = typeof document !== "undefined" && Boolean(document.documentElement?.classList?.contains?.("dark"));
    const preview = darkMode
      ? {
          panel: "#0f172a",
          surface: "#111827",
          card: "#0b1220",
          text: "#e2e8f0",
          muted: "#94a3b8",
          border: "#334155",
          heading: accent.light,
          secondary: accent.light,
          primary: accent.strong
        }
      : {
          panel: "#f8fafc",
          surface: "#ffffff",
          card: "#ffffff",
          text: "#334155",
          muted: "#64748b",
          border: "#e2e8f0",
          heading: accent.accent,
          secondary: accent.strong,
          primary: accent.accent
        };
    const styleTokens = {
      professional: { radius: "0.75rem", shadow: "0 1px 2px rgba(15,23,42,0.06)", border: `1px solid ${preview.border}`, transform: "uppercase", tracking: "0.02em" },
      casual: { radius: "1.25rem", shadow: "0 10px 30px -18px rgba(15,23,42,0.35)", border: `1px solid ${preview.border}`, transform: "none", tracking: "0" },
      minimal: { radius: "0.5rem", shadow: "none", border: `1px solid ${preview.border}`, transform: "none", tracking: "0" },
      bold: { radius: "0.75rem", shadow: `0 8px 0 -6px ${accent.soft}, 0 1px 2px rgba(0,0,0,0.05)`, border: `2px solid ${darkMode ? accent.light : accent.strong}`, transform: "uppercase", tracking: "0.04em" }
    }[state.style] || { radius: "0.75rem", shadow: "0 1px 2px rgba(15,23,42,0.06)", border: `1px solid ${preview.border}`, transform: "uppercase", tracking: "0.02em" };
    body.innerHTML = `
      <section>
        <h3 class="text-xs font-extrabold uppercase tracking-widest text-slate-500">Command center layout</h3>
        <div class="grid sm:grid-cols-2 gap-2 mt-2">
          ${Object.entries(VIEW_MODES).map(([key, item]) => optionButton("viewMode", key, item.label, item.hint, state.viewMode === key)).join("")}
        </div>
      </section>
      <section class="mt-5">
        <h3 class="text-xs font-extrabold uppercase tracking-widest text-slate-500">Admin navigation groups</h3>
        <p class="text-[11px] text-slate-500 mt-1">Section headings such as Overview and People are separate from the tabs inside them.</p>
        <div class="grid sm:grid-cols-3 gap-2 mt-2">
          ${Object.entries(NAV_GROUP_MODES).map(([key, item]) => optionButton("navGroupMode", key, item.label, item.hint, state.navGroupMode === key)).join("")}
        </div>
      </section>
      <section class="mt-5">
        <h3 class="text-xs font-extrabold uppercase tracking-widest text-slate-500">Accent color</h3>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
          ${Object.entries(ACCENTS).map(([key, item]) => optionButton("accent", key, item.label, "Used for headings, buttons, and active navigation.", state.accent === key, item.accent)).join("")}
        </div>
      </section>
      <section class="mt-5 grid md:grid-cols-2 gap-4">
        <div>
          <h3 class="text-xs font-extrabold uppercase tracking-widest text-slate-500">Density</h3>
          <div class="space-y-2 mt-2">
            ${Object.entries(DENSITIES).map(([key, item]) => optionButton("density", key, item.label, item.hint, state.density === key)).join("")}
          </div>
        </div>
        <div>
          <h3 class="text-xs font-extrabold uppercase tracking-widest text-slate-500">Style</h3>
          <div class="space-y-2 mt-2">
            ${Object.entries(STYLES).map(([key, item]) => optionButton("style", key, item.label, item.hint, state.style === key)).join("")}
          </div>
        </div>
      </section>
      <section class="mt-5 rounded-xl p-4" style="background:${preview.panel};border:1px solid ${preview.border};border-left:4px solid ${preview.heading}">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-[11px] font-extrabold uppercase tracking-widest" style="color:${preview.heading}">Preview</p>
          <span class="text-[10px] font-bold uppercase tracking-wider" style="color:${preview.muted}">${density.label} · ${style.label}</span>
        </div>
        <div class="mt-2" style="background:${preview.surface};border-radius:${styleTokens.radius};border:${styleTokens.border};box-shadow:${styleTokens.shadow};padding:${densityTokens.pad}">
          <h4 class="font-display text-lg font-bold" style="color:${preview.heading};text-transform:${styleTokens.transform};letter-spacing:${styleTokens.tracking}">Games &amp; Contests</h4>
          <p style="margin-top:${densityTokens.rowGap};font-size:${densityTokens.font};line-height:${densityTokens.line};color:${preview.muted}">This is how your section headings, cards, and accent controls will look.</p>
          <div class="flex flex-wrap items-center" style="gap:${densityTokens.gap};margin-top:${densityTokens.gap}">
            <span class="text-xs font-bold text-white" style="background:${preview.primary};border-radius:${styleTokens.radius};padding:${densityTokens.gap} 0.8rem">Primary action</span>
            <span class="text-xs font-bold" style="color:${preview.secondary};border:1px solid ${preview.secondary};border-radius:${styleTokens.radius};padding:${densityTokens.gap} 0.8rem">Secondary action</span>
          </div>
          <div style="display:grid;gap:${densityTokens.rowGap};margin-top:${densityTokens.gap}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:${densityTokens.gap};background:${preview.card};border:${styleTokens.border};border-radius:${styleTokens.radius};padding:${densityTokens.pad}">
              <span style="font-size:${densityTokens.font};font-weight:700;color:${preview.text}">Varsity Football</span>
              <span style="font-size:${densityTokens.font};color:${preview.muted}">Fri · 4:00 PM</span>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:${densityTokens.gap};background:${preview.card};border:${styleTokens.border};border-radius:${styleTokens.radius};padding:${densityTokens.pad}">
              <span style="font-size:${densityTokens.font};font-weight:700;color:${preview.text}">JV Basketball</span>
              <span style="font-size:${densityTokens.font};color:${preview.muted}">Sat · 10:00 AM</span>
            </div>
          </div>
        </div>
      </section>`;
  }

  function setSavedStatus(message) {
    const saved = $("workspace-prefs-saved");
    if (!saved) return;
    saved.textContent = message;
    clearTimeout(saved._hideTimer);
    saved._hideTimer = setTimeout(() => { saved.textContent = ""; }, 1600);
  }

  function openSettings() {
    ensureModal();
    setSavedStatus("");
    renderModalBody();
    $("workspace-prefs-modal")?.classList.remove("hidden");
    $("workspace-prefs-body")?.querySelector("[data-workspace-pref]")?.focus?.();
  }

  function closeSettings() {
    $("workspace-prefs-modal")?.classList.add("hidden");
  }

  function reset() {
    state = { ...DEFAULTS };
    writeLocal();
    apply({ userInitiated: true });
    renderModalBody();
    setSavedStatus("Reset");
    const features = root.AdvancedFeatures;
    if (sessionId() !== "guest" && features?.savePreferences) {
      Promise.resolve(features.savePreferences({ ui_preferences: state })).catch(() => {});
    }
  }

  function renderSettingsSummary(containerId) {
    const target = $(containerId);
    if (!target) return;
    const accent = ACCENTS[state.accent] || ACCENTS.blue;
    target.innerHTML = `
      <div class="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Layout</div>
          <div class="text-sm font-bold text-christwood-blue mt-1">${VIEW_MODES[state.viewMode].label}</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Accent</div>
          <div class="flex items-center gap-2 text-sm font-bold text-christwood-blue mt-1"><span class="w-3 h-3 rounded-full" style="background:${accent.accent}"></span>${accent.label}</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Density</div>
          <div class="text-sm font-bold text-christwood-blue mt-1">${DENSITIES[state.density].label}</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Style</div>
          <div class="text-sm font-bold text-christwood-blue mt-1">${STYLES[state.style].label}</div>
        </div>
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div class="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Nav groups</div>
          <div class="text-sm font-bold text-christwood-blue mt-1">${NAV_GROUP_MODES[state.navGroupMode].label}</div>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2 mt-3">
        <button type="button" onclick="WorkspacePreferences.openSettings()" class="px-4 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">Customize view</button>
        <button type="button" onclick="WorkspacePreferences.reset()" class="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50">Reset</button>
      </div>`;
  }

  function refreshSummaries() {
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-workspace-summary]").forEach(element => {
      renderSettingsSummary(element.id);
    });
  }

  if (typeof document !== "undefined") document.addEventListener("keydown", event => {
    if (event.key === "Escape" && $("workspace-prefs-modal") && !$("workspace-prefs-modal").classList.contains("hidden")) {
      event.preventDefault();
      closeSettings();
    }
  });

  root.WorkspacePreferences = {
    DEFAULTS,
    ACCENTS,
    DENSITIES,
    STYLES,
    VIEW_MODES,
    NAV_GROUP_MODES,
    get state() { return { ...state }; },
    normalize,
    refresh,
    applyRemote,
    save,
    setViewMode,
    setNavGroupMode,
    openSettings,
    closeSettings,
    reset,
    renderSettingsSummary
  };

  state = readLocal();
  apply();
})();
