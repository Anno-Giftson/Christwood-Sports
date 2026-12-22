import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

const SETTINGS_STYLE = `
  #personal-settings-modal {
    padding: 0 !important;
    background: transparent !important;
  }
  #personal-settings-modal > div {
    width: 100% !important;
    max-width: none !important;
    height: 100vh !important;
    max-height: none !important;
    border-radius: 0 !important;
  }
  #personal-settings-modal > div > div:first-child {
    display: none !important;
  }
  #personal-settings-modal-body {
    padding: 24px !important;
  }
  html, body {
    overflow: hidden !important;
    background: #f8fafc !important;
  }
`;

export function SettingsModal({ open, onClose }) {
  const frameRef = useRef(null);
  const timerRef = useRef(0);
  const onCloseRef = useRef(onClose);
  const [ready, setReady] = useState(false);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    setReady(false);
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
  }, [open]);

  if (!open) return null;

  function attach() {
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    const win = frame?.contentWindow;
    if (!doc || !win) return;

    const style = doc.createElement("style");
    style.dataset.cswSettingsBridge = "true";
    style.textContent = SETTINGS_STYLE;
    doc.head?.appendChild(style);

    let attempts = 0;
    window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      attempts += 1;
      const modal = doc.getElementById("personal-settings-modal");
      if (modal && typeof win.openPersonalSettings === "function") {
        if (modal.classList.contains("hidden")) win.openPersonalSettings();
        if (!modal.classList.contains("hidden")) {
          setReady(true);
          window.clearInterval(timerRef.current);
          return;
        }
      }
      if (attempts > 80) window.clearInterval(timerRef.current);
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
      <div className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="shell-settings-title">
        <div className="settings-head">
          <div>
            <p className="eyebrow">Personal</p>
            <h2 id="shell-settings-title">My Settings</h2>
            <p>Your profile, notifications, and workspace preferences.</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close my settings" title="Close" onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className={`settings-body ${ready ? "is-ready" : ""}`}>
          {!ready ? (
            <div className="settings-loading" role="status">
              <span className="spinner" />
              <span>Loading your settings…</span>
            </div>
          ) : null}
          <iframe ref={frameRef} src="../index.html?pane=1&settings=1" title="My settings" onLoad={attach} />
        </div>
      </div>
    </div>
  );
}
