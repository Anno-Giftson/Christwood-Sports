import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import {
  ACCENTS,
  DENSITIES,
  NAV_GROUP_MODES,
  STYLES,
  VIEW_MODES,
  normalizeViewPreferences
} from "../lib/view-preferences";

function Option({ active, label, hint, swatch = "", onClick }) {
  return (
    <button
      type="button"
      className={`view-option ${active ? "is-selected" : ""}`}
      aria-pressed={active}
      onClick={onClick}
    >
      <span className="view-option-title">
        {swatch ? <span className="view-option-swatch" style={{ background: swatch }} /> : null}
        <strong>{label}</strong>
        {active ? <span className="view-option-check">Selected</span> : null}
      </span>
      <span className="view-option-hint">{hint}</span>
    </button>
  );
}

export function ViewSettingsModal({ open, preferences, onChange, onClose }) {
  const [saved, setSaved] = useState("");
  const savedTimer = useRef(0);
  const value = normalizeViewPreferences(preferences);

  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.clearTimeout(savedTimer.current);
    };
  }, [open, onClose]);

  if (!open) return null;

  function choose(key, next) {
    onChange({ [key]: next });
    setSaved("Saved");
    window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setSaved(""), 1800);
  }

  return (
    <div
      className="settings-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="settings-dialog view-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="view-settings-title">
        <div className="settings-head">
          <div>
            <p className="eyebrow">Personal view</p>
            <h2 id="view-settings-title">Command Center View</h2>
            <p>Choose how your workspace is arranged. Preferences are saved to your account.</p>
          </div>
          <div className="view-settings-head-actions">
            {saved ? <span className="view-settings-saved" role="status">{saved}</span> : null}
            <button className="icon-button" type="button" aria-label="Close Command Center View" title="Close" onClick={onClose}>
              <Icon name="close" size={18} />
            </button>
          </div>
        </div>
        <div className="view-settings-body">
          <section>
            <h3>Command center layout</h3>
            <div className="view-option-grid">
              {Object.entries(VIEW_MODES).map(([key, item]) => (
                <Option
                  key={key}
                  active={value.viewMode === key}
                  label={item.label}
                  hint={item.hint}
                  onClick={() => choose("viewMode", key)}
                />
              ))}
            </div>
          </section>

          <section>
            <h3>Admin navigation groups</h3>
            <p className="view-settings-note">Section headings such as Overview and People are separate from the tabs inside them.</p>
            <div className="view-option-grid three">
              {Object.entries(NAV_GROUP_MODES).map(([key, item]) => (
                <Option
                  key={key}
                  active={value.navGroupMode === key}
                  label={item.label}
                  hint={item.hint}
                  onClick={() => choose("navGroupMode", key)}
                />
              ))}
            </div>
          </section>

          <section>
            <h3>Accent color</h3>
            <div className="view-option-grid four">
              {Object.entries(ACCENTS).map(([key, item]) => (
                <Option
                  key={key}
                  active={value.accent === key}
                  label={item.label}
                  hint="Used for headings, buttons, and active navigation."
                  swatch={item.accent}
                  onClick={() => choose("accent", key)}
                />
              ))}
            </div>
          </section>

          <div className="view-settings-columns">
            <section>
              <h3>Density</h3>
              <div className="view-option-stack">
                {Object.entries(DENSITIES).map(([key, item]) => (
                  <Option
                    key={key}
                    active={value.density === key}
                    label={item.label}
                    hint={item.hint}
                    onClick={() => choose("density", key)}
                  />
                ))}
              </div>
            </section>
            <section>
              <h3>Style</h3>
              <div className="view-option-stack">
                {Object.entries(STYLES).map(([key, item]) => (
                  <Option
                    key={key}
                    active={value.style === key}
                    label={item.label}
                    hint={item.hint}
                    onClick={() => choose("style", key)}
                  />
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
