import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

const ACTION_STYLE = `
  html, html.dark { color-scheme: light !important; }
  html, html.dark, body, html.dark body { background: #f8fafc !important; }
  #app-loading-indicator, #privacy-storage-notice, #role-tutorial-modal,
  #whats-new-modal, .csw-whats-new { display: none !important; }
  html.csw-action-preview body > header,
  html.csw-action-preview body > footer,
  html.csw-action-preview #top-utility-bar,
  html.csw-action-preview #urgent-weather-banner,
  html.csw-action-preview #session-email-banner { display: none !important; }
  html.csw-action-preview #admin-view { max-width: none !important; padding: 0 16px !important; }
  body { overflow-x: hidden; }
`;

const ACTIONS = {
  growth: {
    eyebrow: "Staff tools",
    title: "Growth Suite",
    description: "Scouting, playing time, sponsors, concessions, trips, and the rest of the athletics growth tools.",
    src: "../index.html?pane=1",
    ready: (win) => typeof win.AthleticsGrowth?.open === "function",
    open: (win) => win.AthleticsGrowth.open(),
  },
  preview: {
    eyebrow: "Read-only",
    title: "Preview as",
    description: "Open a sport and role portal exactly as a coach, student, or parent sees it.",
    src: "../index.html",
    ready: (win) => typeof win.AdminPreview?.open === "function",
    open: (win) => win.AdminPreview.open(),
  },
  view: {
    eyebrow: "Personal view",
    title: "Command Center View",
    description: "Choose your workspace layout, accent, density, and sidebar heading behavior.",
    src: "../index.html?pane=1",
    ready: (win) => typeof win.WorkspacePreferences?.openSettings === "function",
    open: (win) => win.WorkspacePreferences.openSettings(),
  },
  chat: {
    eyebrow: "Team messaging",
    title: "Team Chat",
    description: "Open the department chat channels and family group messages.",
    src: "../index.html#view/chat",
    route: true,
  },
  guide: {
    eyebrow: "Feature guide",
    title: (role) => (role === "AD" ? "AD Guide" : "Coach Guide"),
    description: "A guided tour of every tool available to your role.",
    src: (role) => `../index.html#guide/${role === "AD" ? "ad" : "coach"}`,
    route: true,
  },
};

export function ClassicActionModal({ action, role, onClose }) {
  const frameRef = useRef(null);
  const timerRef = useRef(0);
  const onCloseRef = useRef(onClose);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  onCloseRef.current = onClose;
  const config = action ? ACTIONS[action] : null;
  const title = typeof config?.title === "function" ? config.title(role) : config?.title;
  const initialSrc = typeof config?.src === "function" ? config.src(role) : config?.src;
  const [frameSrc, setFrameSrc] = useState(initialSrc || "");

  useEffect(() => {
    setFrameSrc(initialSrc || "");
  }, [initialSrc]);

  useEffect(() => {
    if (!action) return undefined;
    setReady(false);
    setError("");
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function handleKeyDown(event) {
      if (event.key === "Escape") onCloseRef.current();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      window.clearInterval(timerRef.current);
    };
  }, [action]);

  useEffect(() => {
    if (action !== "preview") return undefined;
    function handleMessage(event) {
      if (event.origin !== window.location.origin) return;
      const payload = event.data;
      if (payload?.type === "csw-preview-exit") {
        onCloseRef.current();
        return;
      }
      if (payload?.type !== "csw-preview-coach-shell" || !payload.teamId) return;
      const params = new URLSearchParams({
        previewRole: "COACH",
        previewTeam: String(payload.teamId),
        previewTeamName: String(payload.teamName || ""),
        previewName: String(payload.coachName || ""),
        previewEmail: String(payload.coachEmail || ""),
      });
      setReady(false);
      setFrameSrc(`../admin/shell.html?${params.toString()}`);
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [action]);

  if (!action || !config) return null;

  function attach() {
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    const win = frame?.contentWindow;
    if (!doc || !win) return;

    const style = doc.createElement("style");
    style.dataset.cswActionBridge = "true";
    style.textContent = ACTION_STYLE;
    doc.head?.appendChild(style);
    if (action === "preview") doc.documentElement.classList.add("csw-action-preview");

    if (config.route) {
      setReady(true);
      return;
    }
    if (frameSrc.includes("previewRole=")) {
      setReady(true);
      return;
    }

    let attempts = 0;
    window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      attempts += 1;
      if (config.ready(win)) {
        try {
          config.open(win);
          setReady(true);
        } catch {
          setError(`Could not open ${title}.`);
        }
        window.clearInterval(timerRef.current);
        return;
      }
      if (attempts > 100) {
        setError(`${title} did not finish loading. Open it full screen instead.`);
        window.clearInterval(timerRef.current);
      }
    }, 250);
  }

  return (
    <div
      className="settings-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="settings-dialog classic-action-dialog" role="dialog" aria-modal="true" aria-labelledby="classic-action-title">
        <div className="settings-head">
          <div>
            <p className="eyebrow">{config.eyebrow}</p>
            <h2 id="classic-action-title">{title}</h2>
            <p>{config.description}</p>
          </div>
          <div className="classic-action-head-actions">
            <a className="button button-ghost" href={frameSrc} target="_blank" rel="noopener">
              <Icon name="external" size={16} />
              <span>Open full screen</span>
            </a>
            <button className="icon-button" type="button" aria-label={`Close ${title}`} title="Close" onClick={onClose}>
              <Icon name="close" size={18} />
            </button>
          </div>
        </div>
        <div className={`settings-body ${ready ? "is-ready" : ""}`}>
          {!ready && !error ? (
            <div className="settings-loading" role="status">
              <span className="spinner" />
              <span>Loading {title}…</span>
            </div>
          ) : null}
          {error ? (
            <div className="frame-error">
              <Icon name="alert" size={18} />
              <span>{error}</span>
              <a className="text-link" href={frameSrc} target="_blank" rel="noopener">Open full screen</a>
            </div>
          ) : null}
          <iframe ref={frameRef} src={frameSrc} title={title} onLoad={attach} allow="clipboard-write" />
        </div>
      </div>
    </div>
  );
}
