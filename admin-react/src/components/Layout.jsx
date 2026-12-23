import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import { ClassicActionModal } from "./ClassicActionModal";
import { PreviewAsModal } from "./PreviewAsModal";
import { ViewSettingsModal } from "./ViewSettingsModal";
import { NATIVE_FEATURES, featuresForRole, visibleGroupsForRole } from "../lib/features";
import { accentStyle } from "../lib/view-preferences";

export const NAV_ITEMS = NATIVE_FEATURES;

const NEW_TAB_ID = "__newtab";
const NEW_TAB_TAB_PREFIX = "__newtab:";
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
  const [browserTabs, setBrowserTabs] = useState(() => [{ id: activeTab, featureId: activeTab }]);
  const [browserActiveId, setBrowserActiveId] = useState(activeTab);
  const [splitTab, setSplitTab] = useState("");
  const [newTabQueries, setNewTabQueries] = useState({});
  const [draggingTabId, setDraggingTabId] = useState("");
  const [dropSide, setDropSide] = useState("");
  const [splitPercent, setSplitPercent] = useState(50);
  const splitGridRef = useRef(null);
  const browserHistoryRef = useRef([activeTab]);
  const browserIndexRef = useRef(0);
  const browserTabsRef = useRef(browserTabs);
  const lastActiveTabRef = useRef(activeTab);
  const lastViewModeRef = useRef(viewMode);
  const tabSeqRef = useRef(0);
  const [, setBrowserVersion] = useState(0);
  const role = profile?.role || (profile?.is_administrator ? "AD" : "COACH");

  const visibleFeatures = useMemo(() => featuresForRole(role), [role]);
  const nativeFeatures = useMemo(
    () => visibleFeatures.filter((feature) => feature.kind === "native"),
    [visibleFeatures]
  );
  const groups = useMemo(() => visibleGroupsForRole(role), [role]);
  const activeEntry = browserTabs.find((tab) => tab.id === browserActiveId) || browserTabs[0] || { id: activeTab, featureId: activeTab };
  const displayedFeatureId = viewMode === "browser" ? activeEntry.featureId : activeTab;
  const activeFeature = displayedFeatureId === NEW_TAB_ID
    ? NEW_TAB_FEATURE
    : visibleFeatures.find((feature) => feature.id === displayedFeatureId) || visibleFeatures[0] || NATIVE_FEATURES[0];
  const activeGroup = groups.find((group) => group.id === activeFeature?.group);
  const splitEntry = browserTabs.find((tab) => tab.id === splitTab) || null;
  const splitFeature = splitEntry && splitEntry.id !== activeEntry.id
    ? (splitEntry.featureId === NEW_TAB_ID ? NEW_TAB_FEATURE : visibleFeatures.find((feature) => feature.id === splitEntry.featureId) || null)
    : null;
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
    browserTabsRef.current = browserTabs;
  }, [browserTabs]);

  useEffect(() => {
    const enteredBrowser = viewMode === "browser" && lastViewModeRef.current !== "browser";
    lastViewModeRef.current = viewMode;
    if (viewMode !== "browser") {
      const entry = { id: activeTab, featureId: activeTab };
      setBrowserTabs([entry]);
      setBrowserActiveId(entry.id);
      setSplitTab("");
      setNewTabQueries({});
      setDraggingTabId("");
      setDropSide("");
      browserHistoryRef.current = [entry.id];
      browserIndexRef.current = 0;
      lastActiveTabRef.current = activeTab;
      setBrowserVersion((value) => value + 1);
      return;
    }
    if (!enteredBrowser && lastActiveTabRef.current === activeTab) return;
    lastActiveTabRef.current = activeTab;
    const existing = browserTabsRef.current.find((tab) => tab.featureId === activeTab);
    if (existing) {
      setBrowserActiveId(existing.id);
      return;
    }
    const entry = { id: activeTab, featureId: activeTab };
    setBrowserTabs((tabs) => [...tabs, entry]);
    setBrowserActiveId(entry.id);
  }, [activeTab, viewMode]);

  useEffect(() => {
    if (!splitTab) setSplitPercent(50);
  }, [splitTab]);

  useEffect(() => {
    if (!splitTab) return;
    if (splitTab === browserActiveId) {
      const next = browserTabs.find((tab) => tab.id !== browserActiveId);
      setSplitTab(next?.id || "");
      return;
    }
    if (!browserTabs.some((tab) => tab.id === splitTab)) setSplitTab("");
  }, [browserActiveId, browserTabs, splitTab]);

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
  function toggleGroup(groupId) {
    setOpenGroups((current) => {
      const next = new Set(navGroupMode === "active" ? [] : current);
      if (current.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  function featureForTab(tab) {
    if (!tab) return null;
    if (tab.featureId === NEW_TAB_ID) return NEW_TAB_FEATURE;
    return visibleFeatures.find((feature) => feature.id === tab.featureId) || null;
  }

  function recordBrowserHistory(id) {
    const next = browserHistoryRef.current.slice(0, browserIndexRef.current + 1);
    if (next[next.length - 1] !== id) next.push(id);
    browserHistoryRef.current = next;
    browserIndexRef.current = next.length - 1;
    setBrowserVersion((value) => value + 1);
  }

  function openFeature(id) {
    if (viewMode === "browser") {
      const existing = browserTabs.find((tab) => tab.featureId === id);
      if (existing) {
        selectBrowserTab(existing.id);
        setMenuOpen(false);
        return;
      }
    }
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

  function selectBrowserTab(id, push = true, options = {}) {
    const entry = browserTabs.find((tab) => tab.id === id);
    if (!entry) return;
    if (!options.keepSplit) setSplitTab("");
    setBrowserActiveId(id);
    if (push) recordBrowserHistory(id);
    if (entry.featureId !== NEW_TAB_ID) {
      lastActiveTabRef.current = entry.featureId;
      onTabChange(entry.featureId);
    }
  }

  function ensureTabEntry(featureId) {
    const existing = browserTabs.find((tab) => tab.featureId === featureId);
    if (existing) return existing;
    const entry = { id: featureId, featureId };
    setBrowserTabs((tabs) => [...tabs, entry]);
    return entry;
  }

  function activateFeatureInBrowser(featureId, options = {}) {
    const existing = browserTabs.find((tab) => tab.featureId === featureId);
    if (existing) {
      selectBrowserTab(existing.id, true, options);
      return;
    }
    const entry = { id: featureId, featureId };
    setBrowserTabs((tabs) => [...tabs, entry]);
    if (!options.keepSplit) setSplitTab("");
    setBrowserActiveId(entry.id);
    lastActiveTabRef.current = featureId;
    recordBrowserHistory(entry.id);
    onTabChange(featureId);
  }

  function openNewTab() {
    const entry = { id: `${NEW_TAB_TAB_PREFIX}${++tabSeqRef.current}`, featureId: NEW_TAB_ID };
    setBrowserTabs((tabs) => [...tabs, entry]);
    setBrowserActiveId(entry.id);
    setNewTabQueries((queries) => ({ ...queries, [entry.id]: "" }));
    setSplitTab("");
  }

  function chooseNewTabSection(tabId, featureId) {
    if (!tabId || !featureId) return;
    const existing = browserTabs.find((tab) => tab.id !== tabId && tab.featureId === featureId);
    if (existing) {
      setBrowserTabs((tabs) => tabs.filter((tab) => tab.id !== tabId));
      setNewTabQueries((queries) => {
        const next = { ...queries };
        delete next[tabId];
        return next;
      });
      selectBrowserTab(existing.id);
      return;
    }
    setBrowserTabs((tabs) => tabs.map((tab) => tab.id === tabId ? { ...tab, featureId } : tab));
    setNewTabQueries((queries) => {
      const next = { ...queries };
      delete next[tabId];
      return next;
    });
    setBrowserActiveId(tabId);
    lastActiveTabRef.current = featureId;
    onTabChange(featureId);
  }

  function toggleSplitView() {
    if (splitFeature) {
      setSplitTab("");
      return;
    }
    let leftFeature = activeFeature;
    if (leftFeature.id === NEW_TAB_ID) {
      const fallback = visibleFeatures[0];
      if (!fallback) return;
      activateFeatureInBrowser(fallback.id, { keepSplit: true });
      leftFeature = fallback;
    }
    const next = visibleFeatures.find((feature) => feature.id !== leftFeature.id);
    if (!next) return;
    const nextEntry = ensureTabEntry(next.id);
    setSplitTab(nextEntry.id);
  }

  function splitWithTab(tabId, side) {
    const entry = browserTabs.find((tab) => tab.id === tabId);
    if (!entry || !featureForTab(entry)) return;
    const targetSide = side === "left" ? "left" : "right";
    if (targetSide === "right") {
      if (entry.id === browserActiveId) {
        if (splitEntry) {
          selectBrowserTab(splitEntry.id, true, { keepSplit: true });
          setSplitTab(entry.id);
        } else {
          const next = browserTabs.find((tab) => tab.id !== browserActiveId);
          setSplitTab(next?.id || "");
        }
      } else {
        setSplitTab(entry.id);
      }
      return;
    }
    const previous = activeEntry;
    if (previous.id !== entry.id) {
      setSplitTab(previous.id);
    } else if (!splitEntry) {
      const next = browserTabs.find((tab) => tab.id !== entry.id);
      if (next) setSplitTab(next.id);
    }
    selectBrowserTab(entry.id, true, { keepSplit: true });
  }

  function chooseSplitLeft(featureId) {
    activateFeatureInBrowser(featureId, { keepSplit: true });
  }

  function chooseSplitRight(featureId) {
    const entry = ensureTabEntry(featureId);
    setSplitTab(entry.id);
  }

  function startSplitDrag(event) {
    const grid = splitGridRef.current;
    if (!grid) return;
    event.preventDefault();
    const rect = grid.getBoundingClientRect();
    const move = (moveEvent) => {
      if (!rect.width) return;
      const percent = Math.min(75, Math.max(25, ((moveEvent.clientX - rect.left) / rect.width) * 100));
      setSplitPercent(percent);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  function resizeSplitBy(delta) {
    setSplitPercent((current) => Math.min(75, Math.max(25, current + delta)));
  }

  function startTabDrag(event, tabId) {
    setDraggingTabId(tabId);
    setDropSide("");
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "copyMove";
      event.dataTransfer.setData("text/plain", tabId);
    }
  }

  function endTabDrag() {
    setDraggingTabId("");
    setDropSide("");
  }

  function dropTabOnSide(side) {
    if (draggingTabId) splitWithTab(draggingTabId, side);
    setDraggingTabId("");
    setDropSide("");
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

  function closeBrowserTab(tabId) {
    const index = browserTabs.findIndex((tab) => tab.id === tabId);
    if (index < 0) return;
    const closing = browserTabs[index];
    const remaining = browserTabs.filter((tab) => tab.id !== tabId);
    if (!remaining.length) return;
    setBrowserTabs(remaining);
    setNewTabQueries((queries) => {
      const next = { ...queries };
      delete next[tabId];
      return next;
    });
    if (splitTab === tabId) setSplitTab("");
    if (tabId === browserActiveId) {
      const next = remaining[Math.max(0, index - 1)];
      if (next) selectBrowserTab(next.id, false);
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
    const returnTo = preview?.returnTo || "";
    if (returnTo) {
      window.location.href = returnTo;
      return;
    }
    if (window.parent !== window) {
      window.parent.postMessage({ type: "csw-preview-exit" }, window.location.origin);
      return;
    }
    window.location.href = "./shell.html";
  }

  const content = (feature, tabId = feature.id) => {
    if (feature.id === NEW_TAB_ID) {
      const queryValue = newTabQueries[tabId] || "";
      const needle = queryValue.trim().toLowerCase();
      const tabNative = nativeFeatures.filter((item) => matches(item, needle));
      const tabGroups = groups
        .map((group) => ({
          ...group,
          features: group.features.filter((item) => matches(item, needle)),
        }))
        .filter((group) => group.features.length);
      return (
        <div className="page-enter newtab-page" key={tabId}>
          <section className="newtab-card">
            <p className="eyebrow">Command center</p>
            <h2>New tab</h2>
            <p>Search for the page you want to open in this tab.</p>
            <label className="newtab-search">
              <Icon name="search" size={17} />
              <input
                type="search"
                value={queryValue}
                onChange={(event) => setNewTabQueries((queries) => ({ ...queries, [tabId]: event.target.value }))}
                placeholder="Search pages, e.g. sports pages, rosters, game day…"
                aria-label="Search pages for the new tab"
                autoFocus={tabId === browserActiveId}
              />
            </label>
            {tabNative.length ? (
              <section className="newtab-group">
                <h3>Quick access</h3>
                <div className="launchpad-grid">
                  {tabNative.map((item) => (
                    <button type="button" className="launchpad-card" key={item.id} onClick={() => chooseNewTabSection(tabId, item.id)}>
                      <span>{item.hint || "Quick access"}</span>
                      <strong>{item.label}</strong>
                      <small>Open in this tab →</small>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {tabGroups.map((group) => (
              <section className="newtab-group" key={group.id}>
                <h3>{group.label}</h3>
                <div className="launchpad-grid">
                  {group.features.map((item) => (
                    <button type="button" className="launchpad-card" key={item.id} onClick={() => chooseNewTabSection(tabId, item.id)}>
                      <span>{group.label}</span>
                      <strong>{item.label}</strong>
                      <small>Open in this tab →</small>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            {!tabNative.length && !tabGroups.length ? (
              <div className="launchpad-empty">No pages match “{queryValue}”.</div>
            ) : null}
          </section>
        </div>
      );
    }
    return (
      <div className="page-enter" key={tabId}>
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
            <button className="icon-button" type="button" aria-label="Command Center View" title="Command Center View" onClick={() => setViewOpen(true)}>
              <Icon name="eye" size={18} />
            </button>
            {!preview ? (
              <>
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
                  {browserTabs.map((tab) => {
                    const feature = featureForTab(tab);
                    if (!feature) return null;
                    const isActive = tab.id === browserActiveId;
                    return (
                      <div className={`browser-tab ${isActive ? "is-active" : ""}`} key={tab.id}>
                        <button
                          type="button"
                          role="tab"
                          draggable
                          aria-selected={isActive}
                          className={draggingTabId === tab.id ? "is-dragging" : undefined}
                          title="Drag to split left or right"
                          onDragStart={(event) => startTabDrag(event, tab.id)}
                          onDragEnd={endTabDrag}
                          onClick={() => selectBrowserTab(tab.id)}
                        >
                          <Icon name={feature.icon} size={14} />
                          <span>{feature.label}</span>
                        </button>
                        <button type="button" className="browser-tab-close" aria-label={`Close ${feature.label}`} onClick={() => closeBrowserTab(tab.id)}>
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
                      <select value={activeFeature.id} onChange={(event) => chooseSplitLeft(event.target.value)}>
                        {activeFeature.id === NEW_TAB_ID ? <option value={NEW_TAB_ID}>New tab</option> : null}
                        {visibleFeatures.map((feature) => <option key={feature.id} value={feature.id}>{feature.label}</option>)}
                      </select>
                    </label>
                    <span className="browser-split-plus">+</span>
                    <label>
                      <span>Right</span>
                      <select value={splitFeature.id} onChange={(event) => chooseSplitRight(event.target.value)}>
                        {splitFeature.id === NEW_TAB_ID ? <option value={NEW_TAB_ID}>New tab</option> : null}
                        {visibleFeatures.filter((feature) => feature.id !== activeFeature.id).map((feature) => (
                          <option key={feature.id} value={feature.id}>{feature.label}</option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="button button-ghost" onClick={() => setSplitTab("")}>Exit split</button>
                  </div>
                  <div className="browser-split-grid" ref={splitGridRef} style={{ "--split-left": `${splitPercent}%` }}>
                    <div className="browser-split-pane" aria-label={`${activeFeature.label} pane`}>
                      {content(activeFeature, activeEntry.id)}
                    </div>
                    <div
                      className="browser-split-divider"
                      role="separator"
                      aria-orientation="vertical"
                      aria-label="Resize split panes"
                      aria-valuemin={25}
                      aria-valuemax={75}
                      aria-valuenow={Math.round(splitPercent)}
                      tabIndex={0}
                      onPointerDown={startSplitDrag}
                      onDoubleClick={() => setSplitPercent(50)}
                      onKeyDown={(event) => {
                        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                        event.preventDefault();
                        resizeSplitBy(event.key === "ArrowLeft" ? -2 : 2);
                      }}
                    />
                    <div className="browser-split-pane" aria-label={`${splitFeature.label} pane`}>
                      {content(splitFeature, splitEntry.id)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="browser-pages">
                  {browserTabs.map((tab) => {
                    const feature = featureForTab(tab);
                    if (!feature) return null;
                    return (
                      <div className={`browser-page ${tab.id === browserActiveId ? "is-active" : ""}`} key={tab.id}>
                        {content(feature, tab.id)}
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
      {draggingTabId && viewMode === "browser" ? (
        <div className="tab-dropzones" aria-hidden="true">
          <div
            className={`tab-dropzone tab-dropzone-left ${dropSide === "left" ? "is-over" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
              setDropSide("left");
            }}
            onDragLeave={() => setDropSide("")}
            onDrop={(event) => {
              event.preventDefault();
              dropTabOnSide("left");
            }}
          >
            <span>← Split left</span>
          </div>
          <div
            className={`tab-dropzone tab-dropzone-right ${dropSide === "right" ? "is-over" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
              setDropSide("right");
            }}
            onDragLeave={() => setDropSide("")}
            onDrop={(event) => {
              event.preventDefault();
              dropTabOnSide("right");
            }}
          >
            <span>Split right →</span>
          </div>
        </div>
      ) : null}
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
