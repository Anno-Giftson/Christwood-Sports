(function () {
  "use strict";

  const root = window;
  const PANEL_ID = "csw-live-edit-panel";
  const FRAME_ID = "csw-live-edit-frame";
  const STYLE_ID = "csw-live-edit-style";
  const OVERLAY_ID = "csw-live-edit-overlay";
  const isEmbedded = root.parent && root.parent !== root;
  const liveFrame = isEmbedded && new URLSearchParams(root.location.search).get("liveedit") === "1";

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function formatFaq(value) {
    const rows = String(value || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const items = rows.map(line => {
      const [question, ...answer] = line.split("|");
      return { question: question.trim(), answer: answer.join("|").trim() };
    }).filter(item => item.question);
    if (!items.length) return `<p class="text-xs text-slate-500">No FAQs added yet.</p>`;
    return items.map(item => `<details class="rounded-xl border border-slate-200 p-3"><summary class="cursor-pointer text-sm font-bold text-slate-800">${esc(item.question)}</summary><p class="mt-2 text-sm text-slate-600 whitespace-pre-line">${esc(item.answer || "Please contact the Athletics Office for more information.")}</p></details>`).join("");
  }

  function formatProgramDetails(values) {
    const source = values && typeof values === "object" ? values : {};
    const parts = [];
    if (String(source.practiceLocations || "").trim()) {
      parts.push(`<div><h4 class="font-bold text-slate-900">Practice locations</h4><p class="mt-1 whitespace-pre-line">${esc(source.practiceLocations)}</p></div>`);
    }
    if (String(source.tryoutDetails || "").trim()) {
      parts.push(`<div><h4 class="font-bold text-slate-900">Tryout information</h4><p class="mt-1 whitespace-pre-line">${esc(source.tryoutDetails)}</p></div>`);
    }
    const parsed = typeof ProgramSettingsTools !== "undefined" && typeof ProgramSettingsTools.parseResourceLinks === "function"
      ? ProgramSettingsTools.parseResourceLinks(source.resources || "")
      : { valid: true, links: [] };
    if (!parsed.valid) {
      parts.push(`<p class="text-xs text-rose-700">Some public resource links are unavailable. Please contact Athletics.</p>`);
    } else if (parsed.links.length) {
      parts.push(`<div><h4 class="font-bold text-slate-900">Program resources</h4><ul class="mt-1 list-disc pl-5 space-y-1">${parsed.links.map(link => {
        const url = typeof safeExternalUrl === "function" ? safeExternalUrl(link.url) : link.url;
        return url ? `<li><a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="text-christwood-royal underline">${esc(link.label)}</a></li>` : "";
      }).join("")}</ul></div>`);
    }
    return parts.join("") || `<p class="text-xs text-slate-500">No public program details have been added.</p>`;
  }

  function formatRecord(value) {
    return `Record: ${String(value || "0-0").trim() || "0-0"}`;
  }

  function formatCoach(value) {
    return `Program Contact: ${String(value || "").trim() || "To be announced"}`;
  }

  function formatSeason(value) {
    return String(value || "").trim() || "Season";
  }

  function formatEmail(value) {
    const email = String(value || "").trim();
    return email ? `mailto:${email}` : "#";
  }

  function formatTitle(value) {
    return String(value ?? "") || "Event";
  }

  function formatSummary(value) {
    return String(value || "");
  }

  function formatText(value) {
    return String(value ?? "");
  }

  function formatDetail(value) {
    return String(value || "");
  }

  const fieldMaps = {
    "big-event": {
      title: { selector: '[data-live-field="title"]', format: formatTitle, documentTitle: true },
      summary: { selector: '[data-live-field="summary"]', format: formatSummary },
      meta: { selector: '[data-live-field="meta"]', format: formatText },
      description: { selector: '[data-live-field="event-description"]', format: formatText },
      whatToBring: { selector: '[data-live-field="whatToBring"]', format: formatText },
      scheduleNotes: { selector: '[data-live-field="scheduleNotes"]', format: formatText },
      venueNotes: { selector: '[data-live-field="venueNotes"]', format: formatText },
      contactNotes: { selector: '[data-live-field="contactNotes"]', format: formatText },
      faq: { selector: '[data-live-field="faq"]', html: formatFaq },
      date: { selector: '[data-live-field="date"]', format: formatDetail },
      time: { selector: '[data-live-field="time"]', format: formatDetail },
      location: { selector: '[data-live-field="location"]', format: formatDetail },
      meetingPoint: { selector: '[data-live-field="meetingPoint"]', format: formatDetail },
      eventLead: { selector: '[data-live-field="eventLead"]', format: formatDetail },
      contactEmail: { selector: '[data-live-field="contactEmail"]', format: formatDetail }
    },
    "sport-page": {
      record: { selector: '[data-live-field="record"]', format: formatRecord, caretPrefix: "Record: " },
      bio: { selector: '[data-live-field="bio"]', format: formatText },
      coach: { selector: '[data-live-field="coach"]', format: formatCoach, caretPrefix: "Program Contact: " },
      classification: { selector: '[data-live-field="classification"]', format: formatText },
      level: { selector: '[data-live-field="level"]', format: formatText },
      seasonLabel: { selector: '[data-live-field="seasonLabel"]', format: formatSeason },
      email: { selector: '[data-live-field="email"]', attr: "href", format: formatEmail },
      programDetails: { selector: '[data-live-field="programDetails"]', html: formatProgramDetails }
    }
  };

  function mappingFor(kind, field) {
    return fieldMaps[kind]?.[field] || null;
  }

  function setField(kind, field, value, { focus = false, caret = null, label = "" } = {}) {
    const map = mappingFor(kind, field);
    if (!map) return false;
    if (kind === "sport-page") root.document.getElementById("sport-subtab-overview")?.click();
    const targets = Array.from(root.document.querySelectorAll(map.selector));
    if (!targets.length) return false;
    targets.forEach(target => {
      if (map.attr) target.setAttribute(map.attr, map.format(value));
      else if (map.html) target.innerHTML = map.html(value);
      else target.textContent = map.format(value);
    });
    if (map.documentTitle) root.document.title = `${formatTitle(value)} — Christwood Athletics`;
    if (focus) showCaret(targets[0], map, value, caret, label || field);
    return true;
  }

  function applyInit(kind, values) {
    const source = values && typeof values === "object" ? values : {};
    let attempts = 0;
    const apply = () => {
      let found = false;
      Object.entries(source).forEach(([field, value]) => {
        if (setField(kind, field, value, { focus: false })) found = true;
      });
      if (lastCaret) root.requestAnimationFrame(() => positionCaret());
      if (!found && attempts++ < 40) root.setTimeout(apply, 250);
    };
    apply();
  }

  function ensureStyle() {
    if (root.document.getElementById(STYLE_ID)) return;
    const style = root.document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      [data-csw-live-focus="true"] { outline: 2px solid rgba(37, 99, 235, .75); outline-offset: 4px; background: rgba(37, 99, 235, .06); border-radius: 6px; transition: background .15s ease, outline-color .15s ease; }
      #${OVERLAY_ID} { position: absolute; inset: 0; pointer-events: none; z-index: 2147483000; }
      #csw-live-caret { position: absolute; width: 2px; border-radius: 1px; background: #2563eb; box-shadow: 0 0 0 2px rgba(37, 99, 235, .18); animation: csw-live-blink 1s steps(1) infinite; }
      #csw-live-pointer { position: absolute; display: flex; align-items: center; gap: 5px; color: #1d4ed8; font: 700 10px/1.2 ui-sans-serif, system-ui, sans-serif; white-space: nowrap; filter: drop-shadow(0 4px 8px rgba(15, 23, 42, .22)); }
      #csw-live-pointer svg { width: 15px; height: 15px; flex: none; }
      #csw-live-pointer span { border-radius: 999px; background: #2563eb; color: #fff; padding: 3px 7px; }
      #csw-live-pointer.is-typing span { background: #0f766e; }
      @keyframes csw-live-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
    `;
    root.document.head.appendChild(style);
  }

  function ensureOverlay() {
    ensureStyle();
    let overlay = root.document.getElementById(OVERLAY_ID);
    if (!overlay) {
      overlay = root.document.createElement("div");
      overlay.id = OVERLAY_ID;
      overlay.innerHTML = `
        <div id="csw-live-caret"></div>
        <div id="csw-live-pointer">
          <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M3 2.5 16.2 9.7l-5.9 1.2-2.4 5.6L3 2.5Z" stroke="white" stroke-width="1.2"/></svg>
          <span>Editor</span>
        </div>`;
      root.document.body.appendChild(overlay);
    }
    return overlay;
  }

  function caretRect(element, index) {
    const walker = root.document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    let remaining = Math.max(0, Number(index) || 0);
    while (node) {
      const length = node.textContent.length;
      if (remaining <= length) {
        const range = root.document.createRange();
        range.setStart(node, remaining);
        range.setEnd(node, remaining);
        const rect = range.getBoundingClientRect();
        if (rect && (rect.height || rect.width)) return rect;
      }
      remaining -= length;
      node = walker.nextNode();
    }
    return element.getBoundingClientRect();
  }

  let lastFocus = null;
  let typingTimer = 0;
  let lastCaret = null;

  function showCaret(target, map, value, caret, label) {
    if (!target) return;
    ensureOverlay();
    if (lastFocus && lastFocus !== target) lastFocus.removeAttribute("data-csw-live-focus");
    lastFocus = target;
    target.setAttribute("data-csw-live-focus", "true");
    const index = map.html
      ? target.textContent.length
      : Math.max(0, Number(caret ?? String(value ?? "").length)) + String(map.caretPrefix || "").length;
    lastCaret = { target, index, label };
    const overlay = root.document.getElementById(OVERLAY_ID);
    const pointer = root.document.getElementById("csw-live-pointer");
    if (pointer) {
      pointer.classList.add("is-typing");
      const text = pointer.querySelector("span");
      if (text) text.textContent = label || "Editor";
      root.clearTimeout(typingTimer);
      typingTimer = root.setTimeout(() => pointer.classList.remove("is-typing"), 550);
    }
    root.requestAnimationFrame(() => positionCaret(overlay));
    const rect = target.getBoundingClientRect();
    const viewportHeight = root.innerHeight || 800;
    if (rect.top < 80 || rect.bottom > viewportHeight - 80) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      root.setTimeout(() => positionCaret(overlay), 350);
    }
  }

  function positionCaret(overlay = root.document.getElementById(OVERLAY_ID)) {
    if (!overlay || !lastCaret?.target) return;
    const rect = caretRect(lastCaret.target, lastCaret.index);
    const caret = root.document.getElementById("csw-live-caret");
    const pointer = root.document.getElementById("csw-live-pointer");
    const left = rect.left + (root.scrollX || 0);
    const top = rect.top + (root.scrollY || 0);
    const height = Math.max(16, rect.height || 20);
    if (caret) {
      caret.style.left = `${left}px`;
      caret.style.top = `${top}px`;
      caret.style.height = `${height}px`;
    }
    if (pointer) {
      pointer.style.left = `${left - 2}px`;
      pointer.style.top = `${Math.max(0, top - 24)}px`;
    }
  }

  function clearCaret() {
    const overlay = root.document.getElementById(OVERLAY_ID);
    if (overlay) overlay.remove();
    if (lastFocus) lastFocus.removeAttribute("data-csw-live-focus");
    lastFocus = null;
    lastCaret = null;
  }

  if (liveFrame) {
    let kind = "";
    root.addEventListener("message", event => {
      if (event.origin !== root.location.origin) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "csw-live-edit-init") {
        kind = data.kind || "";
        applyInit(kind, data.values);
      } else if (data.type === "csw-live-edit-field") {
        if (!kind) kind = data.kind || "";
        setField(kind, data.field, data.value, { focus: data.focus !== false, caret: data.caret, label: data.label });
      } else if (data.type === "csw-live-edit-close") {
        clearCaret();
      }
    });
    root.addEventListener("scroll", () => positionCaret(), { passive: true });
    root.addEventListener("resize", () => positionCaret(), { passive: true });
    return;
  }

  const state = {
    open: false,
    panel: null,
    frame: null,
    config: null,
    ready: false,
    lastField: null,
    statusTimer: 0,
    interacted: false,
    initTimers: []
  };

  function fieldsForConfig() {
    if (!state.config) return [];
    const fields = typeof state.config.getFields === "function" ? state.config.getFields() : state.config.fields;
    return Array.isArray(fields) ? fields : [];
  }

  function initValues() {
    return fieldsForConfig().reduce((values, field) => {
      values[field.key] = field.value;
      return values;
    }, {});
  }

  function send(message) {
    if (!state.frame?.contentWindow) return;
    try {
      state.frame.contentWindow.postMessage(message, root.location.origin);
    } catch (error) {
      console.info("Could not update the live page:", error?.message || error);
    }
  }

  function sendInit() {
    if (!state.config) return;
    state.ready = true;
    send({ type: "csw-live-edit-init", kind: state.config.kind, values: initValues() });
  }

  function scheduleInitRetries() {
    state.initTimers.forEach(timer => root.clearTimeout(timer));
    state.initTimers = [700, 1800, 3500].map(delay => root.setTimeout(() => {
      if (state.open && !state.interacted) sendInit();
    }, delay));
  }

  function status(label) {
    const statusEl = state.panel?.querySelector("[data-live-edit-status]");
    if (!statusEl) return;
    statusEl.textContent = label ? `Editing: ${label}` : "Live page";
    statusEl.classList.add("is-typing");
    root.clearTimeout(state.statusTimer);
    state.statusTimer = root.setTimeout(() => statusEl.classList.remove("is-typing"), 600);
  }

  function fieldForTarget(target) {
    return fieldsForConfig().find(field => {
      try {
        return target?.matches?.(field.selector);
      } catch {
        return false;
      }
    }) || null;
  }

  function currentMessages(field, target) {
    if (typeof state.config?.getMessages === "function") {
      const messages = state.config.getMessages(field.key, target);
      return Array.isArray(messages) ? messages : [];
    }
    return [{ field: field.key, value: target.value, caret: target.selectionStart, focus: true }];
  }

  function emit(field, target, focus = true, interacted = true) {
    if (!state.open || !field) return;
    state.lastField = field;
    if (interacted) state.interacted = true;
    const messages = currentMessages(field, target);
    messages.forEach(message => {
      send({ type: "csw-live-edit-field", kind: state.config.kind, focus, label: field.label, ...message });
    });
    status(field.label);
  }

  function onInput(event) {
    const field = fieldForTarget(event.target);
    if (field) emit(field, event.target, true);
  }

  function onFocus(event) {
    const field = fieldForTarget(event.target);
    if (field) emit(field, event.target, true, false);
  }

  function onCaret(event) {
    if (event.type === "keyup" && !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const field = fieldForTarget(event.target);
    if (field) emit(field, event.target, true, false);
  }

  function bind() {
    root.document.addEventListener("input", onInput, true);
    root.document.addEventListener("change", onInput, true);
    root.document.addEventListener("focusin", onFocus, true);
    root.document.addEventListener("keyup", onCaret, true);
    root.document.addEventListener("click", onCaret, true);
  }

  function unbind() {
    root.document.removeEventListener("input", onInput, true);
    root.document.removeEventListener("change", onInput, true);
    root.document.removeEventListener("focusin", onFocus, true);
    root.document.removeEventListener("keyup", onCaret, true);
    root.document.removeEventListener("click", onCaret, true);
  }

  function close() {
    if (!state.open) return;
    unbind();
    send({ type: "csw-live-edit-close" });
    state.panel?.remove();
    state.open = false;
    state.panel = null;
    state.frame = null;
    state.config = null;
    state.ready = false;
    state.lastField = null;
    state.interacted = false;
    state.initTimers.forEach(timer => root.clearTimeout(timer));
    state.initTimers = [];
  }

  function open(config) {
    if (!config?.url) return null;
    close();
    const panel = root.document.createElement("aside");
    panel.id = PANEL_ID;
    panel.className = "csw-live-edit-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Live page editor");
    panel.innerHTML = `
      <div class="csw-live-edit-head">
        <div class="min-w-0">
          <p class="csw-live-edit-kicker">Live edit</p>
          <strong class="csw-live-edit-title">${esc(config.title || "Public page")}</strong>
          <p class="csw-live-edit-status" data-live-edit-status>Live page</p>
        </div>
        <div class="csw-live-edit-actions">
          <button type="button" data-live-edit-preview title="Open the public page in a new tab">Open page ↗</button>
          <button type="button" data-live-edit-close aria-label="Close live edit">&times;</button>
        </div>
      </div>
      <iframe id="${FRAME_ID}" class="csw-live-edit-frame" title="${esc(config.title || "Live page")}" src="${esc(config.url)}" loading="eager"></iframe>`;
    root.document.body.appendChild(panel);
    state.open = true;
    state.panel = panel;
    state.frame = panel.querySelector("iframe");
    state.config = config;
    state.ready = false;
    state.frame.addEventListener("load", () => {
      if (!state.open) return;
      sendInit();
      scheduleInitRetries();
    });
    panel.querySelector("[data-live-edit-close]")?.addEventListener("click", close);
    panel.querySelector("[data-live-edit-preview]")?.addEventListener("click", () => {
      root.open(config.openUrl || config.url, "_blank", "noopener,noreferrer");
    });
    bind();
    if (state.frame?.contentDocument?.readyState === "complete") {
      sendInit();
      scheduleInitRetries();
    }
    return panel;
  }

  function refresh() {
    if (!state.open) return;
    state.interacted = false;
    if (state.ready) sendInit();
  }

  root.LiveEditPreview = {
    open,
    close,
    refresh,
    isOpen: () => state.open,
    toggle: config => state.open ? close() : open(config)
  };
})();
