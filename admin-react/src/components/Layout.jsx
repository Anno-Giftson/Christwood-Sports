import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import { ClassicActionModal } from "./ClassicActionModal";
import { PreviewAsModal } from "./PreviewAsModal";
import { ViewSettingsModal } from "./ViewSettingsModal";
import { NATIVE_FEATURES, featuresForRole, visibleGroupsForRole } from "../lib/features";
import { accentStyle } from "../lib/view-preferences";

export const NAV_ITEMS = NATIVE_FEATURES;

const NEW_TAB_ID = "__newtab";
const NEW_TAB_FEATURE = {
  id: NEW_TAB_ID,
  label: "New tab",
  hint: "Choose a section",
  description: "Open a section in this tab.",
  kind: "newtab",
  icon: "plus",
};

function matches(feature, query) {
  if (!query) return true;
  return `${feature.label} ${feature.hint || ""} ${feature.description || ""}`
    .toLowerCase()
    .includes(query);
}

function NavItem({ feature, active, compact = false, onSelect, index = 0 }) {
  return (
    <button
      type="button"
      className={`nav-item ${compact ? "compact" : ""} ${active ? "active" : ""}`}
      onClick={() => onSelect(feature.id)}
      aria-current={active ? "page" : undefined}
      title={feature.description || feature.label}
      style={{ "--nav-delay": `${Math.min(index, 12) * 18}ms` }}
    >
      <span className="nav-icon"><Icon name={feature.icon} size={compact ? 16 : 19} /></span>
      <span className="nav-copy">
        <strong>{feature.label}</strong>
        {!compact && feature.hint ? <small>{feature.hint}</small> : null}
      </span>
      {active ? <span className="nav-active-dot" aria-hidden="true" /> : null}
    </button>
  );
}

function initialOpenGroups(groups, mode, activeGroup) {
  if (mode === "expanded") return new Set(groups.map((group) => group.id));
  if (mode === "active" && activeGroup) return new Set([activeGroup.id]);
  return new Set();
}

function classicFullHref(feature) {
  return `../admin/?adminTab=${encodeURIComponent(feature.tab)}`;
}

export function Layout({
  activeTab,
  onTabChange,
  profile,
  user,
  onSignOut,
  onRefresh,
  refreshing,
  navGroupMode = "collapsed",
  onOpenSettings,
  preview = null,
  viewMode = "classic",
  accent = "blue",
  density = "comfortable",
  style = "professional",
  onViewPreferenceChange,
  renderFeature,
  children,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [classicAction, setClassicAction] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [launchQuery, setLaunchQuery] = useState("");
  const [browserTabs, setBrowserTabs] = useState([activeTab]);
  const [browserActiveId, setBrowserActiveId] = useState(activeTab);
  const [splitTab, setSplitTab] = useState("");
  const [newTabQuery, setNewTabQuery] = useState("");
  const browserHistoryRef = useRef([activeTab]);
  const browserIndexRef = useRef(0);
  const [, setBrowserVersion] = useState(0);
  const role = profile?.role || (profile?.is_administrator ? "AD" : "COACH");

  const visibleFeatures = useMemo(() => featuresForRole(role), [role]);
  const nativeFeatures = useMemo(
    () => visibleFeatures.filter((feature) => feature.kind === "native"),
    [visibleFeatures]
  );
  const groups = useMemo(() => visibleGroupsForRole(role), [role]);
  const displayedId = viewMode === "browser" ? browserActiveId : activeTab;
  const activeFeature = displayedId === NEW_TAB_ID
    ? NEW_TAB_FEATURE
    : visibleFeatures.find((feature) => feature.id === displayedId) || visibleFeatures[0] || NATIVE_FEATURES[0];
  const activeGroup = groups.find((group) => group.id === activeFeature?.group);
  const splitFeature = visibleFeatures.find((feature) => feature.id === splitTab) || null;
  const topFeature = viewMode === "launchpad"
    ? { label: "Launchpad", hint: "Every section you can access" }
    : splitFeature
      ? { label: `${activeFeature.label} + ${splitFeature.label}`, hint: "Split view" }
      : activeFeature;

  const [openGroups, setOpenGroups] = useState(() => initialOpenGroups(groups, navGroupMode, activeGroup));
  const navGroupModeRef = useRef(navGroupMode);

  useEffect(() => {
    setMenuOpen(false);
  }, [activeTab]);

  useEffect(() => {
    if (navGroupModeRef.current === navGroupMode) return;
    navGroupModeRef.current = navGroupMode;
    setOpenGroups(initialOpenGroups(groups, navGroupMode, activeGroup));
  }, [navGroupMode, groups, activeGroup]);

  useEffect(() => {
    if (navGroupMode !== "active" || !activeGroup) return;
    setOpenGroups(new Set([activeGroup.id]));
  }, [navGroupMode, activeGroup]);

  useEffect(() => {
    setBrowserActiveId(activeTab);
    if (viewMode !== "browser") {
      setBrowserTabs([activeTab]);
      setSplitTab("");
      browserHistoryRef.current = [activeTab];
      browserIndexRef.current = 0;
      setBrowserVersion((value) => value + 1);
      return;
    }
    setBrowserTabs((tabs) => tabs.includes(activeTab) ? tabs : [...tabs, activeTab]);
  }, [activeTab, viewMode]);

  useEffect(() => {
    if (!splitTab || splitTab !== browserActiveId) return;
    const next = visibleFeatures.find((feature) => feature.id !== browserActiveId);
    setSplitTab(next?.id || "");
  }, [browserActiveId, splitTab, visibleFeatures]);

  const normalizedQuery = query.trim().toLowerCase();
  const shownNative = nativeFeatures.filter((feature) => matches(feature, normalizedQuery));
  const shownGroups = groups
    .map((group) => ({
      ...group,
      features: group.features.filter((feature) => matches(feature, normalizedQuery)),
    }))
    .filter((group) => group.features.length);
  const resultCount = shownNative.length + shownGroups.reduce((total, group) => total + group.features.length, 0);

  const launchNeedle = launchQuery.trim().toLowerCase();
  const launchGroups = groups
    .map((group) => ({
      ...group,
      features: group.features.filter((feature) => matches(feature, launchNeedle)),
    }))
    .filter((group) => group.features.length);
  const launchNative = nativeFeatures.filter((feature) => matches(feature, launchNeedle));
  const newTabNeedle = newTabQuery.trim().toLowerCase();
  const newTabNative = nativeFeatures.filter((feature) => matches(feature, newTabNeedle));
  const newTabGroups = groups
    .map((group) => ({
      ...group,
      features: group.features.filter((feature) => matches(feature, newTabNeedle)),
    }))
    .filter((group) => group.features.length);

  function toggleGroup(groupId) {
    setOpenGroups((current) => {
      const next = new Set(navGroupMode === "active" ? [] : current);
      if (current.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  function openFeature(id) {
    setBrowserActiveId(id);
    onTabChange(id);
    setMenuOpen(false);
  }

  function openPublicPortal(event) {
    if (window.parent !== window) {
      event?.preventDefault();
      window.parent.postMessage({ type: "csw-open-public" }, window.location.origin);
      return;
    }
    window.location.href = "../index.html";
  }

  function selectBrowserTab(id, push = true) {
    if (!id) return;
    setBrowserTabs((tabs) => tabs.includes(id) ? tabs : [...tabs, id]);
    setBrowserActiveId(id);
    if (push) {
      const next = browserHistoryRef.current.slice(0, browserIndexRef.current + 1);
      if (next[next.length - 1] !== id) next.push(id);
      browserHistoryRef.current = next;
      browserIndexRef.current = next.length - 1;
      setBrowserVersion((value) => value + 1);
    }
    if (id !== NEW_TAB_ID) onTabChange(id);
  }

  function openNewTab() {
    setBrowserTabs((tabs) => tabs.includes(NEW_TAB_ID) ? tabs : [...tabs, NEW_TAB_ID]);
    setBrowserActiveId(NEW_TAB_ID);
    setNewTabQuery("");
  }

  function chooseNewTabSection(id) {
    if (!id) return;
    setBrowserTabs((tabs) => tabs.map((tab) => tab === NEW_TAB_ID ? id : tab));
    setNewTabQuery("");
    setBrowserActiveId(id);
    onTabChange(id);
  }

  function toggleSplitView() {
    if (splitTab) {
      setSplitTab("");
      return;
    }
    const leftId = activeFeature.id === NEW_TAB_ID ? visibleFeatures[0]?.id : activeFeature.id;
    if (!leftId) return;
    if (activeFeature.id === NEW_TAB_ID) {
      setBrowserActiveId(leftId);
      onTabChange(leftId);
    }
    const next = visibleFeatures.find((feature) => feature.id !== leftId);
    if (next) setSplitTab(next.id);
  }

  function browserBack() {
    if (browserIndexRef.current <= 0) return;
    browserIndexRef.current -= 1;
    const id = browserHistoryRef.current[browserIndexRef.current];
    setBrowserVersion((value) => value + 1);
    if (id) selectBrowserTab(id, false);
  }

  function browserForward() {
    if (browserIndexRef.current >= browserHistoryRef.current.length - 1) return;
    browserIndexRef.current += 1;
    const id = browserHistoryRef.current[browserIndexRef.current];
    setBrowserVersion((value) => value + 1);
    if (id) selectBrowserTab(id, false);
  }

  function closeBrowserTab(id) {
    const remaining = browserTabs.filter((tab) => tab !== id);
    if (!remaining.length) return;
    setBrowserTabs(remaining);
    if (id === browserActiveId) {
      const index = browserTabs.indexOf(id);
      selectBrowserTab(remaining[Math.max(0, index - 1)], false);
    }
  }

  function openFromLaunchpad(id) {
    onTabChange(id);
    onViewPreferenceChange?.({ viewMode: "classic" });
  }

  const displayName = profile?.full_name || user?.email || "Staff";
  const avatarUrl = avatarFailed ? "" : String(profile?.avatar_url || "").trim();

  useEffect(() => {
    setAvatarFailed(false);
  }, [profile?.avatar_url]);

  function exitPreview() {
    if (window.parent !== window) {
      window.parent.postMessage({ type: "csw-preview-exit" }, window.location.origin);
      return;
    }
    window.location.href = preview?.returnTo || "./shell.html";
  }

  const content = (feature) => {
    if (feature.id === NEW_TAB_ID) {
      return (
        <div className="page-enter newtab-page" key={NEW_TAB_ID}>
          <section className="newtab-card">
            <p className="eyebrow">Command center</p>
            <h2>New tab</h2>
            <p>Search for the page you want to open in this tab.</p>
            <label className="newtab-search">
              <Icon name="search" size={17} />
              <input
                type="search"
                value={newTabQuery}
                onChange={(event) => setNewTabQuery(event.target.value)}
                placeholder="Search pages, e.g. sports pages, rosters, game day…"
                aria-label="Search pages for the new tab"
                autoFocus
              />
            </label>
            {newTabNative.length ? (
              <section className="newtab-group">
                <h3>Quick access</h3>
                <div className="launchpad-grid">
                  {newTabNative.map((item) => (
                    <button type="button" className="launchpad-card" key={item.id} onClick={() => chooseNewTabSection(item.id)}>
                      <span>{item.hint || "Quick access"}</span>
                      <strong>{item.label}</strong>
                      <small>Open in this tab →</small>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {newTabGroups.map((group) => (
              <section className="newtab-group" key={group.id}>
                <h3>{group.label}</h3>
                <div className="launchpad-grid">
                  {group.features.map((item) => (
                    <button type="button" className="launchpad-card" key={item.id} onClick={() => chooseNewTabSection(item.id)}>
                      <span>{group.label}</span>
                      <strong>{item.label}</strong>
                      <small>Open in this tab →</small>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            {!newTabNative.length && !newTabGroups.length ? (
              <div className="launchpad-empty">No pages match “{newTabQuery}”.</div>
            ) : null}
          </section>
        </div>
      );
    }
    return (
      <div className="page-enter" key={feature.id}>
        {renderFeature ? renderFeature(feature) : children}
      </div>
    );
  };

  return (
    <div
      className={`shell view-${viewMode} density-${density} style-${style} ${preview ? "is-preview" : ""}`}
      style={accentStyle(accent)}
    >
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`} aria-label="Admin navigation">
        <div className="brand">
          <img src="../christwood-logo-192.png" alt="" width="42" height="42" />
          <div>
            <span>Christwood</span>
            <strong>Athletics Admin</strong>
          </div>
        </div>

        <label className="nav-search">
          <Icon name="search" size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a tool"
            aria-label="Search admin tools"
          />
          {query ? (
            <button type="button" className="nav-search-clear" aria-label="Clear search" onClick={() => setQuery("")}>
              <Icon name="close" size={13} />
            </button>
          ) : null}
        </label>

        <div className="nav-scroll">
          <nav className="nav" aria-label="Admin tools">
            <section className="nav-group" aria-label="Quick access">
              <div className="nav-group-label">
                <span>Quick access</span>
                <small>{shownNative.length}</small>
              </div>
              {shownNative.map((feature, index) => (
                <NavItem
                  key={feature.id}
                  feature={feature}
                  active={activeFeature.id === feature.id}
                  onSelect={openFeature}
                  index={index}
                />
              ))}
            </section>

            {shownGroups.map((group) => {
              const open = Boolean(normalizedQuery) || openGroups.has(group.id);
              const isActiveGroup = activeGroup?.id === group.id;
              return (
                <section className={`nav-group ${isActiveGroup ? "has-active" : ""}`} key={group.id}>
                  <button
                    type="button"
                    className={`nav-group-toggle ${isActiveGroup ? "has-active" : ""}`}
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={open}
                    aria-controls={`nav-group-${group.id}`}
                  >
                    <span className="nav-group-icon"><Icon name={group.icon} size={15} /></span>
                    <span className="nav-group-copy">{group.label}</span>
                    <small>{group.features.length}</small>
                    <Icon name="chevron" size={14} className={`chevron ${open ? "open" : ""}`} />
                  </button>
                  <div id={`nav-group-${group.id}`} className={`nav-group-items ${open ? "open" : ""}`}>
                    {group.features.map((feature, index) => (
                      <NavItem
                        key={feature.id}
                        feature={feature}
                        active={activeFeature.id === feature.id}
                        compact
                        onSelect={openFeature}
                        index={index}
                      />
                    ))}
                  </div>
                </section>
              );
            })}

            {!resultCount ? (
              <p className="nav-empty">No tools match “{query}”. Try a shorter search.</p>
            ) : null}
          </nav>
        </div>

        <div className="sidebar-footer">
          <a className="portal-link" href="../index.html" target="_top" onClick={openPublicPortal}>
            <Icon name="arrow" size={16} />
            Open public portal
          </a>
          {!preview ? (
            <a className="portal-link" href={activeFeature.kind === "classic" ? classicFullHref(activeFeature) : "../admin/?adminTab=today"} target="_top">
              <Icon name="external" size={16} />
              Open classic admin
            </a>
          ) : null}
          <p>All admin modules · React shell</p>
        </div>
      </aside>

      {menuOpen ? <button className="scrim" type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} /> : null}

      <div className="shell-main">
        <header className="topbar">
          <button className="icon-button mobile-menu focus-menu" type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Icon name="menu" size={20} />
          </button>
          <div className="topbar-title">
            <span className="topbar-kicker">{topFeature.hint || "Christwood School Athletics"}</span>
            <h1>{topFeature.label}</h1>
          </div>
          <div className="topbar-actions">
            {!preview ? (
              <button className="button button-ghost" type="button" onClick={openPublicPortal}>
                <Icon name="globe" size={16} />
                <span>Public site</span>
              </button>
            ) : null}
            {activeFeature.kind === "classic" && !preview && viewMode !== "launchpad" ? (
              <a className="button button-ghost" href={classicFullHref(activeFeature)} target="_blank" rel="noopener">
                <Icon name="external" size={16} />
                <span>Open full screen</span>
              </a>
            ) : null}
            <button className="button button-ghost" type="button" onClick={onRefresh} disabled={refreshing}>
              <Icon name="refresh" size={16} />
              <span>{refreshing ? "Refreshing" : "Refresh"}</span>
            </button>
            <div className="user-chip">
              <span className={`avatar ${avatarUrl ? "has-image" : ""}`}>
                {avatarUrl ? (
                  <img src={avatarUrl} alt="" onError={() => setAvatarFailed(true)} />
                ) : (
                  (displayName || "S").slice(0, 1).toUpperCase()
                )}
              </span>
              <span className="user-copy">
                <strong>{displayName}</strong>
                <small>{role}</small>
              </span>
            </div>
            {!preview ? (
              <>
                <button className="icon-button" type="button" aria-label="Command Center View" title="Command Center View" onClick={() => setViewOpen(true)}>
                  <Icon name="eye" size={18} />
                </button>
                <button className="icon-button" type="button" aria-label="My settings" title="My settings" onClick={onOpenSettings}>
                  <Icon name="settings" size={18} />
                </button>
                <button className="icon-button" type="button" aria-label="Sign out" title="Sign out" onClick={onSignOut}>
                  <Icon name="logout" size={18} />
                </button>
              </>
            ) : (
              <button className="button button-ghost preview-exit" type="button" onClick={exitPreview}>
                Exit preview
              </button>
            )}
          </div>
        </header>

        <main className="content">
          {preview ? (
            <div className="preview-shell-banner" role="status">
              <div>
                <span className="preview-shell-kicker">Read-only preview</span>
                <strong>Coach view · {preview.teamName || "Sport"}</strong>
              </div>
              <span>Changes are discarded when you exit.</span>
            </div>
          ) : (
            <div className="admin-actions" role="group" aria-label="Admin shortcuts">
              <button className="admin-action action-indigo" type="button" onClick={() => setClassicAction("growth")}>
                Growth Suite
              </button>
              {role === "AD" ? (
                <button className="admin-action action-violet" type="button" onClick={() => setPreviewOpen(true)}>
                  Preview as
                </button>
              ) : null}
              <button className="admin-action" type="button" onClick={() => setViewOpen(true)}>
                View
              </button>
              {["AD", "COACH", "SUPERVISOR"].includes(role) ? (
                <button className="admin-action action-sky" type="button" onClick={() => setClassicAction("chat")}>
                  Open Team Chat
                </button>
              ) : null}
              {["AD", "COACH"].includes(role) ? (
                <button className="admin-action action-sky" type="button" onClick={() => setClassicAction("guide")}>
                  {role === "AD" ? "AD Guide" : "Coach Guide"}
                </button>
              ) : null}
            </div>
          )}

          {viewMode === "browser" ? (
            <>
              <div className="browser-bar" role="tablist" aria-label="Open command center pages">
                <div className="browser-history">
                  <button type="button" className="icon-button" aria-label="Back" onClick={browserBack} disabled={browserIndexRef.current <= 0}>
                    <Icon name="chevron" size={16} className="flip" />
                  </button>
                  <button type="button" className="icon-button" aria-label="Forward" onClick={browserForward} disabled={browserIndexRef.current >= browserHistoryRef.current.length - 1}>
                    <Icon name="chevron" size={16} />
                  </button>
                </div>
                <div className="browser-tabs">
                  {browserTabs.map((id) => {
                    const feature = id === NEW_TAB_ID ? NEW_TAB_FEATURE : visibleFeatures.find((item) => item.id === id);
                    if (!feature) return null;
                    return (
                      <div className={`browser-tab ${id === browserActiveId ? "is-active" : ""}`} key={id}>
                        <button type="button" role="tab" aria-selected={id === browserActiveId} onClick={() => selectBrowserTab(id)}>
                          <Icon name={feature.icon} size={14} />
                          <span>{feature.label}</span>
                        </button>
                        <button type="button" className="browser-tab-close" aria-label={`Close ${feature.label}`} onClick={() => closeBrowserTab(id)}>
                          <Icon name="close" size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <div className="browser-actions">
                  <button type="button" className="browser-new-tab" onClick={openNewTab} title="New tab">
                    <Icon name="plus" size={14} />
                    <span>New tab</span>
                  </button>
                  <button
                    type="button"
                    className={`icon-button browser-split-toggle ${splitFeature ? "is-active" : ""}`}
                    aria-label={splitFeature ? "Close split view" : "Split view"}
                    aria-pressed={Boolean(splitFeature)}
                    title={splitFeature ? "Close split view" : "Split view"}
                    onClick={toggleSplitView}
                  >
                    <Icon name="split" size={16} />
                  </button>
                </div>
              </div>
              {splitFeature ? (
                <div className="browser-split">
                  <div className="browser-split-toolbar">
                    <span className="browser-split-kicker">Split view</span>
                    <label>
                      <span>Left</span>
                      <select value={activeFeature.id} onChange={(event) => selectBrowserTab(event.target.value)}>
                        {visibleFeatures.map((feature) => <option key={feature.id} value={feature.id}>{feature.label}</option>)}
                      </select>
                    </label>
                    <span className="browser-split-plus">+</span>
                    <label>
                      <span>Right</span>
                      <select value={splitFeature.id} onChange={(event) => setSplitTab(event.target.value)}>
                        {visibleFeatures.filter((feature) => feature.id !== activeFeature.id).map((feature) => (
                          <option key={feature.id} value={feature.id}>{feature.label}</option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="button button-ghost" onClick={() => setSplitTab("")}>Exit split</button>
                  </div>
                  <div className="browser-split-grid">
                    <div className="browser-split-pane" aria-label={`${activeFeature.label} pane`}>
                      {content(activeFeature)}
                    </div>
                    <div className="browser-split-pane" aria-label={`${splitFeature.label} pane`}>
                      {content(splitFeature)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="browser-pages">
                  {browserTabs.map((id) => {
                    const feature = id === NEW_TAB_ID ? NEW_TAB_FEATURE : visibleFeatures.find((item) => item.id === id);
                    if (!feature) return null;
                    return (
                      <div className={`browser-page ${id === browserActiveId ? "is-active" : ""}`} key={id}>
                        {content(feature)}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : viewMode === "launchpad" ? (
            <section className="launchpad">
              <div className="launchpad-head">
                <div>
                  <p className="eyebrow">Launchpad</p>
                  <h2>Open a section</h2>
                  <p>Search every page you can access, then jump straight into it.</p>
                </div>
                <button className="button button-ghost" type="button" onClick={() => setViewOpen(true)}>View settings</button>
              </div>
              <label className="launchpad-search">
                <Icon name="search" size={16} />
                <input
                  type="search"
                  value={launchQuery}
                  onChange={(event) => setLaunchQuery(event.target.value)}
                  placeholder="Search pages, e.g. rosters, game day, forms…"
                  aria-label="Search pages"
                />
              </label>
              {launchNative.length ? (
                <section className="launchpad-group">
                  <h3>Quick access</h3>
                  <div className="launchpad-grid">
                    {launchNative.map((feature) => (
                      <button type="button" className="launchpad-card" key={feature.id} onClick={() => openFromLaunchpad(feature.id)}>
                        <span>{feature.hint || "Quick access"}</span>
                        <strong>{feature.label}</strong>
                        <small>Open section →</small>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}
              {launchGroups.map((group) => (
                <section className="launchpad-group" key={group.id}>
                  <h3>{group.label}</h3>
                  <div className="launchpad-grid">
                    {group.features.map((feature) => (
                      <button type="button" className="launchpad-card" key={feature.id} onClick={() => openFromLaunchpad(feature.id)}>
                        <span>{group.label}</span>
                        <strong>{feature.label}</strong>
                        <small>Open section →</small>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
              {!launchNative.length && !launchGroups.length ? (
                <div className="launchpad-empty">No sections match that search.</div>
              ) : null}
            </section>
          ) : (
            content(activeFeature)
          )}
        </main>
      </div>
      <ClassicActionModal action={classicAction} role={role} onClose={() => setClassicAction("")} />
      <PreviewAsModal open={previewOpen} onClose={() => setPreviewOpen(false)} />
      <ViewSettingsModal
        open={viewOpen}
        preferences={{ viewMode, accent, density, style, navGroupMode }}
        onChange={(patch) => onViewPreferenceChange?.(patch)}
        onClose={() => setViewOpen(false)}
      />
    </div>
  );
}

export function Splash({ label = "Checking your session" }) {
  return (
    <div className="splash">
      <img src="../christwood-logo-192.png" alt="" width="64" height="64" />
      <div className="splash-copy">
        <strong>Christwood Athletics</strong>
        <span>{label}…</span>
      </div>
      <span className="spinner" />
    </div>
  );
}

export function AccessDenied({ profile, user, onSignOut }) {
  return (
    <div className="centered-page">
      <div className="login-card">
        <span className="badge badge-amber">Access limited</span>
        <h1>Admin access required</h1>
        <p>
          This shell is available to Athletic Directors and coaches. You are signed in as{" "}
          <strong>{profile?.full_name || user?.email}</strong>, but that account does not have an admin role.
        </p>
        <div className="login-actions">
          <a
            className="button button-primary"
            href="../index.html"
            target="_top"
            onClick={(event) => {
              if (window.parent === window) return;
              event.preventDefault();
              window.parent.postMessage({ type: "csw-open-public" }, window.location.origin);
            }}
          >
            Open the public portal
          </a>
          <button className="button button-ghost" type="button" onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </div>
  );
}
