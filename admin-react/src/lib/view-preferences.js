export const VIEW_MODES = {
  classic: { label: "Classic", hint: "Sidebar navigation with one section at a time." },
  browser: { label: "Browser tabs", hint: "Open sections as tabs, split two side by side, or start a new tab." },
  focus: { label: "Focus", hint: "Hide the sidebar and work in one full-width section." },
  launchpad: { label: "Launchpad", hint: "Start from a searchable grid of every section." }
};

export const NAV_GROUP_MODES = {
  collapsed: { label: "Collapsed by default", hint: "Start with every section heading closed." },
  active: { label: "Active section only", hint: "Open only the heading for the section you are viewing." },
  expanded: { label: "Expanded", hint: "Show every section and its tabs at once." }
};

export const ACCENTS = {
  blue: { label: "Christwood Blue", accent: "#0b2341", strong: "#1d6fa5", soft: "#e8f3fb", deep: "#061529" },
  teal: { label: "Teal", accent: "#0f766e", strong: "#115e59", soft: "#ccfbf1", deep: "#042f2e" },
  green: { label: "Forest", accent: "#166534", strong: "#14532d", soft: "#dcfce7", deep: "#052e16" },
  violet: { label: "Violet", accent: "#5b21b6", strong: "#4c1d95", soft: "#ede9fe", deep: "#2e1065" },
  amber: { label: "Amber", accent: "#b45309", strong: "#92400e", soft: "#fef3c7", deep: "#451a03" },
  rose: { label: "Rose", accent: "#9f1239", strong: "#881337", soft: "#ffe4e6", deep: "#4c0519" },
  slate: { label: "Slate", accent: "#334155", strong: "#1e293b", soft: "#f1f5f9", deep: "#0f172a" }
};

export const DENSITIES = {
  comfortable: { label: "Comfortable", hint: "Balanced spacing for everyday work." },
  compact: { label: "Compact", hint: "More information with less scrolling." },
  tight: { label: "Tight", hint: "Maximum density for small screens." },
  spacious: { label: "Spacious", hint: "Extra breathing room for large displays." }
};

export const STYLES = {
  professional: { label: "Professional", hint: "Crisp corners and restrained shadows." },
  casual: { label: "Casual", hint: "Softer corners and friendlier headings." },
  minimal: { label: "Minimal", hint: "Flat surfaces with almost no decoration." },
  bold: { label: "Bold", hint: "Stronger borders and a confident accent." }
};

const DEFAULTS = {
  viewMode: "classic",
  accent: "blue",
  density: "comfortable",
  style: "professional",
  navGroupMode: "collapsed"
};

export function normalizeViewPreferences(source) {
  const value = source && typeof source === "object" ? source : {};
  return {
    viewMode: VIEW_MODES[value.viewMode] ? value.viewMode : DEFAULTS.viewMode,
    accent: ACCENTS[value.accent] ? value.accent : DEFAULTS.accent,
    density: DENSITIES[value.density] ? value.density : DEFAULTS.density,
    style: STYLES[value.style] ? value.style : DEFAULTS.style,
    navGroupMode: NAV_GROUP_MODES[value.navGroupMode] ? value.navGroupMode : DEFAULTS.navGroupMode
  };
}

export function accentStyle(name) {
  const accent = ACCENTS[name] || ACCENTS.blue;
  return {
    "--navy": accent.accent,
    "--navy-2": accent.deep,
    "--blue": accent.strong,
    "--royal": accent.strong,
    "--sky": accent.soft
  };
}
