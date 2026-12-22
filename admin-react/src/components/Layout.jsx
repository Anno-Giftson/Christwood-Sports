import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import { ClassicActionModal } from "./ClassicActionModal";
import { NATIVE_FEATURES, featuresForRole, visibleGroupsForRole } from "../lib/features";

export const NAV_ITEMS = NATIVE_FEATURES;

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

export function Layout({ activeTab, onTabChange, profile, user, onSignOut, onRefresh, refreshing, navGroupMode = "collapsed", onOpenSettings, preview = null, children }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [classicAction, setClassicAction] = useState("");
  const role = profile?.role || (profile?.is_administrator ? "AD" : "COACH");

  const visibleFeatures = useMemo(() => featuresForRole(role), [role]);
  const nativeFeatures = useMemo(
    () => visibleFeatures.filter((feature) => feature.kind === "native"),
    [visibleFeatures]
  );
  const groups = useMemo(() => visibleGroupsForRole(role), [role]);
  const activeFeature = visibleFeatures.find((feature) => feature.id === activeTab) || visibleFeatures[0] || NATIVE_FEATURES[0];
  const activeGroup = groups.find((group) => group.id === activeFeature?.group);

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

  const normalizedQuery = query.trim().toLowerCase();
  const shownNative = nativeFeatures.filter((feature) => matches(feature, normalizedQuery));
  const shownGroups = groups
    .map((group) => ({
      ...group,
      features: group.features.filter((feature) => matches(feature, normalizedQuery)),
    }))
    .filter((group) => group.features.length);
  const resultCount = shownNative.length + shownGroups.reduce((total, group) => total + group.features.length, 0);

  function toggleGroup(groupId) {
    setOpenGroups((current) => {
      const next = new Set(navGroupMode === "active" ? [] : current);
      if (current.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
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
    window.location.href = "./shell.html";
  }

  return (
    <div className="shell">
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
                  onSelect={onTabChange}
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
                        onSelect={onTabChange}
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
          <a className="portal-link" href="../index.html">
            <Icon name="arrow" size={16} />
            Open public portal
          </a>
          <p>All admin modules · React shell</p>
        </div>
      </aside>

      {menuOpen ? <button className="scrim" type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} /> : null}

      <div className="shell-main">
        <header className="topbar">
          <button className="icon-button mobile-menu" type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Icon name="menu" size={20} />
          </button>
          <div className="topbar-title">
            <span className="topbar-kicker">{activeFeature.hint || "Christwood School Athletics"}</span>
            <h1>{activeFeature.label}</h1>
          </div>
          <div className="topbar-actions">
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
                <button className="admin-action action-violet" type="button" onClick={() => setClassicAction("preview")}>
                  Preview as
                </button>
              ) : null}
              <button className="admin-action" type="button" onClick={() => setClassicAction("view")}>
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
          {children}
        </main>
      </div>
      <ClassicActionModal action={classicAction} role={role} onClose={() => setClassicAction("")} />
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
          <a className="button button-primary" href="../index.html">Open the public portal</a>
          <button className="button button-ghost" type="button" onClick={onSignOut}>Sign out</button>
        </div>
      </div>
    </div>
  );
}
