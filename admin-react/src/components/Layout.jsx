import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { Badge } from "./ui";

export const NAV_ITEMS = [
  { id: "today", label: "Today", icon: "today", hint: "What needs attention" },
  { id: "reports", label: "Reports", icon: "reports", hint: "Season and program reports" },
  { id: "consent", label: "Consent", icon: "consent", hint: "Medical and media readiness" },
  { id: "volunteer", label: "Volunteer proof", icon: "volunteer", hint: "Verified service letters" },
];

export function Layout({ activeTab, onTabChange, profile, user, onSignOut, onRefresh, refreshing, children }) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [activeTab]);

  const displayName = profile?.full_name || user?.email || "Staff";
  const role = profile?.role || (profile?.is_administrator ? "AD" : "Staff");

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

        <nav className="nav">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${activeTab === item.id ? "active" : ""}`}
              onClick={() => onTabChange(item.id)}
              aria-current={activeTab === item.id ? "page" : undefined}
            >
              <span className="nav-icon"><Icon name={item.icon} size={19} /></span>
              <span>
                <strong>{item.label}</strong>
                <small>{item.hint}</small>
              </span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <a className="portal-link" href="../index.html">
            <Icon name="arrow" size={16} />
            Open public portal
          </a>
          <p>React admin preview · Phase 1</p>
        </div>
      </aside>

      {menuOpen ? <button className="scrim" type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} /> : null}

      <div className="shell-main">
        <header className="topbar">
          <button className="icon-button mobile-menu" type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Icon name="menu" size={20} />
          </button>
          <div className="topbar-title">
            <span className="topbar-kicker">Christwood School Athletics</span>
            <h1>{NAV_ITEMS.find((item) => item.id === activeTab)?.label || "Admin"}</h1>
          </div>
          <div className="topbar-actions">
            <button className="button button-ghost" type="button" onClick={onRefresh} disabled={refreshing}>
              <Icon name="refresh" size={16} />
              <span>{refreshing ? "Refreshing" : "Refresh"}</span>
            </button>
            <div className="user-chip">
              <span className="avatar">{(displayName || "S").slice(0, 1).toUpperCase()}</span>
              <span className="user-copy">
                <strong>{displayName}</strong>
                <small>{role}</small>
              </span>
            </div>
            <button className="icon-button" type="button" aria-label="Sign out" title="Sign out" onClick={onSignOut}>
              <Icon name="logout" size={18} />
            </button>
          </div>
        </header>

        <main className="content">{children}</main>
      </div>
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
        <Badge tone="amber">Access limited</Badge>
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
