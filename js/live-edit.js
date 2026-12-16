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

  function formatProgramOwner(value) {
    const owner = String(value || "").trim();
    return owner ? `Lead: ${owner}` : "";
  }

  const fieldMaps = {
    "big-event": {
      title: { selector: '#public-big-event-title', format: formatTitle, documentTitle: true },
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
      contactEmail: { selector: '[data-live-field="contactEmail"]', format: formatDetail },
      programTitle: { selector: '#public-big-event-content [data-live-field="programTitle"]', format: formatText },
      programTime: { selector: '#public-big-event-content [data-live-field="programTime"]', format: formatText },
      programTeam: { selector: '#public-big-event-content [data-live-field="programTeam"]', format: formatText },
      programCategory: { selector: '#public-big-event-content [data-live-field="programCategory"]', format: formatText },
      programOwner: { selector: '#public-big-event-content [data-live-field="programOwner"]', format: formatProgramOwner },
      programDetails: { selector: '#public-big-event-content [data-live-field="programDetails"]', format: formatText },
      programPublicNotes: { selector: '#public-big-event-content [data-live-field="programPublicNotes"]', format: formatText },
      programWatchOut: { selector: '#public-big-event-content [data-live-field="programWatchOut"]', format: formatText }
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

  function isVisible(target) {
    if (!target?.getBoundingClientRect) return false;
    const rect = target.getBoundingClientRect();
    const style = root.getComputedStyle(target);
    return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
  }

  function setField(kind, field, value, { focus = false, caret = null, label = "" } = {}) {
    const map = mappingFor(kind, field);
    if (!map) return false;
    if (kind === "sport-page") root.document.getElementById("sport-subtab-overview")?.click();
    const targets = Array.from(root.document.querySelectorAll(map.selector));
    if (!targets.length) return false;
    targets.forEach(target => {
      const formatted = map.format(value);
      if (map.attr) target.setAttribute(map.attr, formatted);
      else if (map.html) target.innerHTML = map.html(value);
      else target.textContent = formatted;
      const reveal = target.closest("[data-live-reveal]");
      if (reveal) reveal.hidden = !String(formatted || "").trim();
    });
    if (map.documentTitle) root.document.title = `${formatTitle(value)} — Christwood Athletics`;
    if (focus) showCaret(targets.find(isVisible) || targets[0], map, value, caret, label || field);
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
      [data-csw-live-anchor-focus="true"] { outline: 3px solid rgba(37, 99, 235, .8); outline-offset: 4px; border-radius: 12px; box-shadow: 0 0 0 6px rgba(37, 99, 235, .12); }
      #${OVERLAY_ID} { position: absolute; inset: 0; pointer-events: none; z-index: 2147483000; }
      #csw-live-focus-box { position: absolute; border: 2px solid #2563eb; border-radius: 8px; background: rgba(37, 99, 235, .07); box-shadow: 0 0 0 4px rgba(37, 99, 235, .12); pointer-events: none; }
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
        <div id="csw-live-focus-box"></div>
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
  let programmaticScrollUntil = 0;

  function markProgrammaticScroll(ms = 450) {
    programmaticScrollUntil = Math.max(programmaticScrollUntil, Date.now() + ms);
  }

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
      markProgrammaticScroll(500);
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      root.setTimeout(() => positionCaret(overlay), 350);
    }
  }

  function positionCaret(overlay = root.document.getElementById(OVERLAY_ID)) {
    if (!overlay || !lastCaret?.target) return;
    const rect = caretRect(lastCaret.target, lastCaret.index);
    const caret = root.document.getElementById("csw-live-caret");
    const pointer = root.document.getElementById("csw-live-pointer");
    const box = root.document.getElementById("csw-live-focus-box");
    const targetRect = lastCaret.target.getBoundingClientRect();
    const left = rect.left + (root.scrollX || 0);
    const top = rect.top + (root.scrollY || 0);
    const height = Math.max(16, rect.height || 20);
    if (box) {
      box.style.left = `${targetRect.left + (root.scrollX || 0) - 5}px`;
      box.style.top = `${targetRect.top + (root.scrollY || 0) - 5}px`;
      box.style.width = `${Math.max(24, targetRect.width + 10)}px`;
      box.style.height = `${Math.max(22, targetRect.height + 10)}px`;
    }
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
    let applyingScroll = false;
    let applyingScrollTimer = 0;
    let lastUserScroll = 0;
    let anchorHighlightTimer = 0;
    const readyAt = Date.now() + 800;
    const findAnchor = key => Array.from(root.document.querySelectorAll("[data-live-anchor]"))
      .find(element => element.dataset.liveAnchor === key) || null;
    const scrollToRatio = ratio => {
      const doc = root.document.scrollingElement || root.document.documentElement;
      const max = Math.max(0, (doc?.scrollHeight || 0) - (root.innerHeight || 0));
      const top = Math.max(0, Math.min(max, Number(ratio || 0) * max));
      applyingScroll = true;
      markProgrammaticScroll(400);
      root.clearTimeout(applyingScrollTimer);
      root.scrollTo({ top, behavior: "auto" });
      applyingScrollTimer = root.setTimeout(() => { applyingScroll = false; }, 300);
    };
    const documentTop = element => element.getBoundingClientRect().top + (root.scrollY || 0);
    const scrollToAnchor = (key, { smooth = true, highlight = false } = {}) => {
      const target = findAnchor(key);
      if (!target) return false;
      applyingScroll = true;
      markProgrammaticScroll(smooth ? 800 : 450);
      const top = Math.max(0, documentTop(target) - 16);
      root.clearTimeout(applyingScrollTimer);
      root.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
      applyingScrollTimer = root.setTimeout(() => { applyingScroll = false; }, smooth ? 800 : 450);
      if (highlight) {
        root.clearTimeout(anchorHighlightTimer);
        root.document.querySelectorAll("[data-csw-live-anchor-focus]").forEach(element => element.removeAttribute("data-csw-live-anchor-focus"));
        target.setAttribute("data-csw-live-anchor-focus", "true");
        anchorHighlightTimer = root.setTimeout(() => target.removeAttribute("data-csw-live-anchor-focus"), 1800);
      }
      return true;
    };
    const scrollToView = ({ from, to, fraction, ratio } = {}) => {
      const start = findAnchor(from);
      const end = findAnchor(to);
      if (!start && !end) {
        scrollToRatio(ratio);
        return;
      }
      const startTop = start ? documentTop(start) : documentTop(end);
      const endTop = end ? documentTop(end) : startTop;
      const progress = Math.max(0, Math.min(1, Number(fraction) || 0));
      const target = Math.max(0, startTop + progress * (endTop - startTop) - (root.innerHeight || 800) * 0.4);
      applyingScroll = true;
      markProgrammaticScroll(200);
      root.clearTimeout(applyingScrollTimer);
      root.scrollTo({ top: target, behavior: "auto" });
      applyingScrollTimer = root.setTimeout(() => { applyingScroll = false; }, 200);
    };
    const announceUserScroll = () => {
      if (Date.now() < readyAt || Date.now() < programmaticScrollUntil || Date.now() - lastUserScroll < 250) return;
      lastUserScroll = Date.now();
      root.parent.postMessage({ type: "csw-live-edit-scroll-user" }, root.location.origin);
    };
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
      } else if (data.type === "csw-live-edit-scroll") {
        scrollToRatio(data.ratio);
      } else if (data.type === "csw-live-edit-view") {
        scrollToView(data);
      } else if (data.type === "csw-live-edit-anchor") {
        if (!scrollToAnchor(data.anchor, { smooth: data.smooth !== false, highlight: data.highlight === true }) && data.ratio != null) {
          scrollToRatio(data.ratio);
        }
      } else if (data.type === "csw-live-edit-program") {
        const anchor = data.programId ? `program-${data.programId}` : "programs";
        if (data.slug && typeof root.EventPlanner?.openPublicEvent === "function") {
          markProgrammaticScroll(2500);
          root.EventPlanner.openPublicEvent(data.slug, false, data.programId || null)
            .then(() => {
              markProgrammaticScroll(1200);
              root.setTimeout(() => scrollToAnchor(anchor, { smooth: true, highlight: true }), 350);
            })
            .catch(() => scrollToAnchor(anchor, { smooth: true, highlight: true }));
        } else {
          scrollToAnchor(anchor, { smooth: true, highlight: true });
        }
      } else if (data.type === "csw-live-edit-close") {
        clearCaret();
      }
    });
    root.addEventListener("scroll", () => {
      positionCaret();
      if (!applyingScroll) announceUserScroll();
    }, { passive: true });
    root.addEventListener("wheel", announceUserScroll, { passive: true });
    root.addEventListener("touchmove", announceUserScroll, { passive: true });
    root.addEventListener("keydown", event => {
      if (["PageDown", "PageUp", "Home", "End", "ArrowDown", "ArrowUp", " "].includes(event.key)) announceUserScroll();
    }, { passive: true });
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
    initTimers: [],
    followScroll: true,
    scrollTimer: 0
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

  function scrollRatio(element) {
    const doc = root.document.scrollingElement || root.document.documentElement;
    let source = element;
    if (!source || source === root.document || source === root.document.documentElement || source === doc) source = doc;
    if (!source?.scrollHeight || source.scrollHeight <= source.clientHeight) source = doc;
    const top = source === doc ? (root.scrollY || doc?.scrollTop || 0) : source.scrollTop;
    const max = Math.max(0, (source?.scrollHeight || 0) - (source?.clientHeight || 0));
    return max > 0 ? Math.max(0, Math.min(1, top / max)) : 0;
  }

  function scrollContext(element) {
    const doc = root.document.scrollingElement || root.document.documentElement;
    let source = element;
    if (!source || source === root.document || source === root.document.documentElement || source === doc) source = doc;
    if (!source?.scrollHeight || source.scrollHeight <= source.clientHeight) source = doc;
    const isDocument = source === doc;
    return {
      source,
      isDocument,
      scrollTop: isDocument ? (root.scrollY || doc?.scrollTop || 0) : source.scrollTop,
      viewportTop: isDocument ? 0 : source.getBoundingClientRect().top,
      viewportHeight: isDocument ? (root.innerHeight || 800) : source.clientHeight
    };
  }

  function editorAnchorPoints(context = scrollContext()) {
    const seen = new Set();
    return Array.from(root.document.querySelectorAll("[data-live-anchor]"))
      .filter(element => !element.closest(".csw-live-edit-panel"))
      .filter(element => {
        const rect = element.getBoundingClientRect();
        const style = root.getComputedStyle(element);
        return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
      })
      .map(element => ({ key: element.dataset.liveAnchor, top: element.getBoundingClientRect().top - context.viewportTop + context.scrollTop }))
      .filter(point => point.key)
      .sort((a, b) => a.top - b.top)
      .filter(point => {
        if (seen.has(point.key)) return false;
        seen.add(point.key);
        return true;
      });
  }

  function currentEditorView(element) {
    const context = scrollContext(element);
    const points = editorAnchorPoints(context);
    const ratio = scrollRatio(element);
    if (!points.length) return { from: "", to: "", fraction: 0, ratio };
    const probe = context.scrollTop + context.viewportHeight * 0.4;
    let from = points[0];
    let to = points[points.length - 1];
    for (let index = 0; index < points.length - 1; index += 1) {
      if (probe >= points[index].top && probe < points[index + 1].top) {
        from = points[index];
        to = points[index + 1];
        break;
      }
    }
    if (probe < points[0].top) to = points[0];
    if (probe >= points[points.length - 1].top) from = points[points.length - 1];
    const span = Math.max(1, to.top - from.top);
    const fraction = from === to ? 0 : Math.max(0, Math.min(1, (probe - from.top) / span));
    return { from: from.key, to: to.key, fraction, ratio };
  }

  function sendScroll(element) {
    if (!state.open || !state.followScroll || !state.ready) return;
    send({ type: "csw-live-edit-view", ...currentEditorView(element) });
  }

  function onParentScroll(event) {
    if (!state.open || !state.followScroll) return;
    root.clearTimeout(state.scrollTimer);
    state.scrollTimer = root.setTimeout(() => sendScroll(event.target), 50);
  }

  function focusAnchor(anchor, { highlight = true } = {}) {
    if (!state.open || !state.ready || !anchor) return;
    send({ type: "csw-live-edit-anchor", anchor, ratio: scrollRatio(), smooth: true, highlight });
  }

  function showProgram(programId) {
    if (!state.open || !state.ready) return;
    send({ type: "csw-live-edit-program", programId: programId ? String(programId) : null, slug: state.config?.slug || "" });
  }

  function setFollow(enabled) {
    state.followScroll = Boolean(enabled);
    const button = state.panel?.querySelector("[data-live-edit-follow]");
    if (button) {
      button.setAttribute("aria-pressed", String(state.followScroll));
      button.classList.toggle("is-on", state.followScroll);
      button.textContent = state.followScroll ? "Scroll sync: on" : "Scroll sync: off";
    }
    const statusEl = state.panel?.querySelector("[data-live-edit-status]");
    if (statusEl && !state.followScroll) statusEl.textContent = "Live page · scroll paused";
    else if (statusEl && statusEl.textContent === "Live page · scroll paused") statusEl.textContent = "Live page";
    if (state.followScroll && state.ready) sendScroll();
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

  function onChildMessage(event) {
    if (event.origin !== root.location.origin) return;
    if (event.data?.type === "csw-live-edit-scroll-user") setFollow(false);
  }

  function bind() {
    root.addEventListener("message", onChildMessage);
    root.document.addEventListener("input", onInput, true);
    root.document.addEventListener("change", onInput, true);
    root.document.addEventListener("focusin", onFocus, true);
    root.document.addEventListener("keyup", onCaret, true);
    root.document.addEventListener("click", onCaret, true);
    root.addEventListener("scroll", onParentScroll, { passive: true, capture: true });
  }

  function unbind() {
    root.removeEventListener("message", onChildMessage);
    root.document.removeEventListener("input", onInput, true);
    root.document.removeEventListener("change", onInput, true);
    root.document.removeEventListener("focusin", onFocus, true);
    root.document.removeEventListener("keyup", onCaret, true);
    root.document.removeEventListener("click", onCaret, true);
    root.removeEventListener("scroll", onParentScroll, { capture: true });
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
    root.clearTimeout(state.scrollTimer);
    state.followScroll = true;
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
          <button type="button" data-live-edit-follow class="is-on" aria-pressed="true" title="Keep the live preview in sync with this page">Scroll sync: on</button>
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
    state.followScroll = true;
    state.frame.addEventListener("load", () => {
      if (!state.open) return;
      sendInit();
      scheduleInitRetries();
      root.setTimeout(() => sendScroll(), 120);
    });
    panel.querySelector("[data-live-edit-close]")?.addEventListener("click", close);
    panel.querySelector("[data-live-edit-preview]")?.addEventListener("click", () => {
      root.open(config.openUrl || config.url, "_blank", "noopener,noreferrer");
    });
    panel.querySelector("[data-live-edit-follow]")?.addEventListener("click", () => setFollow(!state.followScroll));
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
    sendScroll();
  }

  root.LiveEditPreview = {
    open,
    close,
    refresh,
    focusAnchor,
    showProgram,
    clearProgram: () => showProgram(null),
    isOpen: () => state.open,
    toggle: config => state.open ? close() : open(config)
  };
})();
