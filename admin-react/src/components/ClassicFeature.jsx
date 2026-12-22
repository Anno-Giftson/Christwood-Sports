import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

const BRIDGE_STYLE = `
  html, html.dark { color-scheme: light !important; }
  html.dark body { background: #f8fafc !important; color: #0f172a !important; }
  html.dark input:not([type="checkbox"]):not([type="radio"]),
  html.dark textarea,
  html.dark select,
  input:not([type="checkbox"]):not([type="radio"]),
  textarea,
  select {
    color: #0f172a !important;
    background-color: #fff !important;
    border-color: #cbd5e1 !important;
  }
  input::placeholder, textarea::placeholder { color: #94a3b8 !important; }
  input[type="checkbox"], input[type="radio"] { accent-color: #1d6fa5 !important; }
  #app-loading-indicator, #privacy-storage-notice, #role-tutorial-modal,
  #whats-new-modal, .csw-whats-new, #admin-preview-banner { display: none !important; }
  html, html.dark, body, html.dark body { background: transparent !important; }
  #admin-view { padding: 0 !important; background: transparent !important; }
  #admin-panels { padding: 0 !important; background: transparent !important; }
  body { overflow-x: hidden; }
`;

export function ClassicFeature({ feature, group, nonce = 0, preview = null }) {
  const frameRef = useRef(null);
  const cleanupRef = useRef(() => {});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [height, setHeight] = useState(620);
  const [modalOpen, setModalOpen] = useState(false);

  const previewParams = preview
    ? `&previewRole=COACH&previewTeam=${encodeURIComponent(preview.teamId)}&previewName=${encodeURIComponent(preview.name || "")}&previewEmail=${encodeURIComponent(preview.email || "")}`
    : "";
  const src = `../index.html?pane=1&adminTab=${encodeURIComponent(feature.tab)}${previewParams}&v=${nonce}`;
  const fullSrc = `../index.html?adminTab=${encodeURIComponent(feature.tab)}${previewParams}#view/admin`;

  useEffect(() => {
    setLoaded(false);
    setError("");
    setHeight(620);
    setModalOpen(false);
    return () => cleanupRef.current();
  }, [src]);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    const page = frameRef.current?.closest(".page-enter");
    const previousAnimation = page?.style.animation || "";
    const previousTransform = page?.style.transform || "";
    document.body.style.overflow = "hidden";
    if (page) {
      page.style.animation = "none";
      page.style.transform = "none";
    }
    return () => {
      document.body.style.overflow = previousOverflow;
      if (page) {
        page.style.animation = previousAnimation;
        page.style.transform = previousTransform;
      }
    };
  }, [modalOpen]);

  function attach() {
    cleanupRef.current();
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    const win = frame?.contentWindow;
    if (!doc || !win) return;

    let attempts = 0;
    let interval = 0;
    let cancelled = false;
    let resizeObserver = null;
    let themeObserver = null;
    let modalInterval = 0;
    let modalState = false;
    let previewStarted = false;

    const classicModalOpen = () => {
      const candidates = doc.querySelectorAll('[aria-modal="true"], [role="dialog"], .fixed.inset-0');
      for (const node of candidates) {
        if (!node || node.classList.contains("hidden")) continue;
        const style = win.getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
        const rect = node.getBoundingClientRect();
        if (rect.width >= win.innerWidth * 0.8 && rect.height >= win.innerHeight * 0.8) return true;
      }
      return false;
    };

    const syncModalState = () => {
      const next = classicModalOpen();
      if (next === modalState) return;
      modalState = next;
      setModalOpen(next);
    };

    const bridgeToasts = () => {
      if (typeof win.showToast !== "function" || win.__cswToastBridge) return;
      win.__cswToastBridge = true;
      win.showToast = (message, tone = "info") => {
        try {
          window.parent.postMessage({ type: "csw-toast", message: String(message || ""), tone }, window.location.origin);
        } catch (error) {}
      };
    };

    const style = doc.createElement("style");
    style.dataset.christwoodBridge = "true";
    style.textContent = BRIDGE_STYLE;

    const ensureStyle = () => {
      if (doc.head && !doc.head.contains(style)) doc.head.appendChild(style);
    };
    const forceLight = () => {
      if (doc.documentElement.classList.contains("dark")) {
        doc.documentElement.classList.remove("dark");
      }
      if (doc.documentElement.style.colorScheme !== "light") {
        doc.documentElement.style.colorScheme = "light";
      }
      if (doc.body && doc.body.style.colorScheme !== "light") {
        doc.body.style.colorScheme = "light";
      }
    };
    const measure = () => {
      const next = Math.max(
        560,
        doc.documentElement?.scrollHeight || 0,
        doc.body?.scrollHeight || 0
      );
      setHeight(Math.min(next, 24000));
    };
    const resize = () => {
      if (!cancelled) measure();
    };
    const finish = () => {
      if (cancelled) return;
      window.clearInterval(interval);
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      measure();
      cancelled = true;
      setLoaded(true);
    };

    const tick = () => {
      if (cancelled) return;
      ensureStyle();
      forceLight();
      bridgeToasts();
      const adminView = doc.getElementById("admin-view");
      if (typeof win.switchMainView === "function") {
        win.switchMainView("admin", true);
      }
      if (preview && win.AdminPreview?.isActive?.()) previewStarted = true;
      if (preview && !previewStarted) {
        const hasTeam = (win.state?.teams || []).some((team) => String(team.id) === String(preview.teamId));
        if (typeof win.AdminPreview?.start === "function" && hasTeam) {
          try {
            win.AdminPreview.start({ role: "COACH", teamId: preview.teamId });
            previewStarted = true;
          } catch (previewError) {
            setError("This coach preview could not start. Open it full screen instead.");
            cancelled = true;
            window.clearInterval(interval);
            return;
          }
        } else {
          attempts += 1;
          if (attempts > 120) {
            cancelled = true;
            window.clearInterval(interval);
            resizeObserver?.disconnect();
            themeObserver?.disconnect();
            setError("This coach preview did not finish loading. Open it full screen or refresh.");
          }
          return;
        }
      }
      if (
        adminView &&
        !adminView.classList.contains("hidden") &&
        typeof win.switchAdminTab === "function"
      ) {
        win.switchAdminTab(feature.tab, { scroll: false, persist: false });
        finish();
        return;
      }
      attempts += 1;
      if (attempts > 120) {
        cancelled = true;
        window.clearInterval(interval);
        resizeObserver?.disconnect();
        themeObserver?.disconnect();
        setError("This module did not finish loading. Open it full screen or refresh.");
      }
    };

    ensureStyle();
    forceLight();
    interval = window.setInterval(tick, 250);
    modalInterval = window.setInterval(syncModalState, 200);
    syncModalState();
    themeObserver = new MutationObserver(forceLight);
    themeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    if (doc.body) {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(doc.body);
      resizeObserver.observe(doc.documentElement);
    }
    resize();
    tick();

    cleanupRef.current = () => {
      cancelled = true;
      window.clearInterval(interval);
      window.clearInterval(modalInterval);
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
    };
  }

  return (
    <div className="bridge">
      <div className="bridge-head">
        <div>
          <p className="eyebrow">{group?.label || "Live module"}</p>
          <h2>{feature.label}</h2>
          <p>{feature.description}</p>
        </div>
        <a className="button button-ghost" href={fullSrc} target="_blank" rel="noopener">
          <Icon name="external" size={16} />
          <span>Open full screen</span>
        </a>
      </div>

      <div className={`bridge-frame ${loaded ? "is-ready" : ""}`}>
        {!loaded && !error ? (
          <div className="frame-loading" role="status">
            <span className="spinner" />
            <span>Loading {feature.label}…</span>
          </div>
        ) : null}
        {error ? (
          <div className="frame-error">
            <Icon name="alert" size={18} />
            <span>{error}</span>
            <a className="text-link" href={fullSrc} target="_blank" rel="noopener">Open full screen</a>
          </div>
        ) : null}
        <iframe
          ref={frameRef}
          src={src}
          title={feature.label}
          className={modalOpen ? "is-modal" : ""}
          onLoad={attach}
          style={modalOpen ? undefined : { height: loaded ? height : 560 }}
          allow="clipboard-write"
        />
      </div>
    </div>
  );
}
