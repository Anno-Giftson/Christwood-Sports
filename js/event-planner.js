// Event planners for games/practices and AD-managed big-event projects.
(function () {
  "use strict";

  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const isAd = () => currentSession?.role === "AD";
  const modal = () => document.getElementById("event-planner-modal");
  const modalBody = () => document.getElementById("event-planner-body");
  const modalTitle = () => document.getElementById("event-planner-title");
  const modalKicker = () => document.getElementById("event-planner-kicker");
  const bigEventEditorView = () => document.getElementById("big-event-editor-view");
  const bigEventEditorBody = () => document.getElementById("big-event-editor-body");
  const bigEventEditorTitle = () => document.getElementById("big-event-editor-title");
  const bigEventEditorKicker = () => document.getElementById("big-event-editor-kicker");
  const editorBody = () => plannerState.mode === "big" ? bigEventEditorBody() : modalBody();
  let bigEventDraftTimer = null;
  let bigEventDraftDirty = false;
  let bigEventDraftLastSnapshot = "";

  function setBigEventAutosaveStatus(text, tone = "text-emerald-600") {
    const status = document.getElementById("big-event-editor-autosave-status");
    if (!status) return;
    status.textContent = text;
    status.className = `ml-2 text-[11px] font-semibold ${tone}`;
  }

  function bigEventDraftId() {
    return plannerState.bigEvent?.id || "new";
  }

  function captureBigEventDraft() {
    if (!plannerState.bigEvent || plannerState.mode !== "big") return null;
    const form = bigEventEditorBody()?.querySelector("#big-event-form");
    const values = form ? bigEventFormValues() : {};
    const { links, ...eventValues } = values;
    return {
      event: { ...plannerState.bigEvent, ...eventValues },
      timeline: clone(plannerState.timeline || []),
      checklist: clone(plannerState.checklist || []),
      links: clone(plannerState.links || [])
    };
  }

  function persistBigEventDraft() {
    if (!bigEventDraftDirty || plannerState.mode !== "big" || !window.CswDrafts) return;
    const data = captureBigEventDraft();
    if (!data) return;
    const serialized = JSON.stringify(data);
    if (serialized === bigEventDraftLastSnapshot) {
      bigEventDraftDirty = false;
      return;
    }
    if (!CswDrafts.save("big-event", bigEventDraftId(), data)) return;
    bigEventDraftLastSnapshot = serialized;
    bigEventDraftDirty = false;
    setBigEventAutosaveStatus(`Draft auto-saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
  }

  function startBigEventAutosave() {
    if (plannerState.mode !== "big" || !plannerState.bigEvent) return;
    if (!window.CswDrafts) {
      setBigEventAutosaveStatus("Autosave unavailable", "text-rose-600");
      return;
    }
    stopBigEventAutosave();
    window.CswDrafts.activate("big-event", bigEventDraftId());
    bigEventDraftLastSnapshot = JSON.stringify(captureBigEventDraft());
    bigEventDraftDirty = false;
    setBigEventAutosaveStatus("Draft autosave on", "text-slate-500");
    bigEventDraftTimer = window.setInterval(persistBigEventDraft, 1500);
  }

  function stopBigEventAutosave() {
    if (bigEventDraftTimer) window.clearInterval(bigEventDraftTimer);
    bigEventDraftTimer = null;
  }

  function markBigEventDraftDirty() {
    if (plannerState.mode !== "big" || !plannerState.bigEvent) return;
    bigEventDraftDirty = true;
    setBigEventAutosaveStatus("Unsaved changes — autosaving…", "text-amber-600");
  }

  function syncBigEventFormToState() {
    if (!plannerState.bigEvent || !bigEventEditorBody()?.querySelector("#big-event-form")) return;
    const { links, ...values } = bigEventFormValues();
    Object.assign(plannerState.bigEvent, values);
    markBigEventDraftDirty();
  }

  function applyBigEventDraft(draft) {
    const event = draft.event || draft;
    plannerState.bigEvent = clone(event);
    plannerState.timeline = normalizeItems(clone(draft.timeline || event.timeline || []), event.startTime || "09:00");
    plannerState.checklist = clone(draft.checklist || event.checklist || []);
    plannerState.links = clone(draft.links || event.links || []);
  }

  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("input", event => {
      if (event.target.closest("#big-event-editor-view")) markBigEventDraftDirty();
    });
    document.addEventListener("change", event => {
      if (event.target.closest("#big-event-editor-view")) markBigEventDraftDirty();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) persistBigEventDraft();
    });
  }
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("pagehide", persistBigEventDraft);
  }

  let planDraftTimer = null;
  let planDraftDirty = false;
  let planDraftLastSnapshot = "";

  function planDraftId() {
    return plannerState.eventType && plannerState.eventId ? `${plannerState.eventType}:${plannerState.eventId}` : "";
  }

  function capturePlanDraft() {
    const id = planDraftId();
    if (plannerState.mode !== "event" || !id) return null;
    const hasForm = Boolean(modalBody()?.querySelector("#event-plan-enabled"));
    return {
      eventType: plannerState.eventType,
      eventId: plannerState.eventId,
      teamId: plannerState.teamId,
      label: plannerState.label,
      enabled: hasForm ? Boolean(document.getElementById("event-plan-enabled")?.checked) : Boolean(plannerState.enabled),
      title: hasForm ? document.getElementById("event-plan-title")?.value || "" : plannerState.title,
      notes: hasForm ? document.getElementById("event-plan-notes")?.value || "" : plannerState.notes,
      items: clone(plannerState.items || [])
    };
  }

  function persistPlanDraft() {
    if (!planDraftDirty || plannerState.mode !== "event" || !window.CswDrafts) return;
    const data = capturePlanDraft();
    if (!data) return;
    const serialized = JSON.stringify(data);
    if (serialized === planDraftLastSnapshot) {
      planDraftDirty = false;
      return;
    }
    if (!CswDrafts.save("event-plan", planDraftId(), data)) return;
    planDraftLastSnapshot = serialized;
    planDraftDirty = false;
  }

  function startPlanAutosave() {
    if (plannerState.mode !== "event" || !planDraftId()) return;
    if (!window.CswDrafts) return;
    stopPlanAutosave();
    window.CswDrafts.activate("event-plan", planDraftId());
    planDraftLastSnapshot = JSON.stringify(capturePlanDraft());
    planDraftDirty = false;
    planDraftTimer = window.setInterval(persistPlanDraft, 1500);
  }

  function stopPlanAutosave() {
    if (planDraftTimer) window.clearInterval(planDraftTimer);
    planDraftTimer = null;
  }

  function markPlanDraftDirty() {
    if (plannerState.mode !== "event") return;
    planDraftDirty = true;
  }

  function syncPlanFormToState() {
    if (plannerState.mode !== "event" || !modalBody()?.querySelector("#event-plan-enabled")) return;
    plannerState.enabled = Boolean(document.getElementById("event-plan-enabled")?.checked);
    plannerState.title = document.getElementById("event-plan-title")?.value || "";
    plannerState.notes = document.getElementById("event-plan-notes")?.value || "";
    markPlanDraftDirty();
  }

  function closeEventPlanner() {
    persistPlanDraft();
    stopPlanAutosave();
    if (window.CswDrafts) CswDrafts.clearActive("event-plan", planDraftId());
    planDraftDirty = false;
    plannerState.mode = null;
    closeModal();
  }

  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("input", event => {
      if (event.target.closest("#event-planner-modal")) markPlanDraftDirty();
    });
    document.addEventListener("change", event => {
      if (event.target.closest("#event-planner-modal")) markPlanDraftDirty();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) persistPlanDraft();
    });
  }
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("pagehide", persistPlanDraft);
  }

  const TIMELINE_CATEGORIES = ["General", "Setup", "Warm-up", "Competition", "Ceremony", "Logistics", "Communications", "Safety", "Cleanup"];
  const CHECKLIST_CATEGORIES = ["General", "Logistics", "Volunteers", "Equipment", "Communications", "Safety", "Permissions", "Ceremony", "Competition", "Cleanup"];

  const EventPlanner = {};

  const plannerState = {
    mode: null,
    eventType: null,
    eventId: null,
    teamId: null,
    label: "",
    enabled: true,
    title: "",
    notes: "",
    items: [],
    reuse: { templates: [], plans: [] },
    bigEvent: null,
    timeline: [],
    checklist: [],
    links: [],
    publicOpen: false,
    activeSlug: null,
    publicEvents: [],
    publicEventsLoadedAt: 0
  };

  const PUBLIC_EVENTS_CACHE_KEY = "csw-public-big-events-v1";
  const PUBLIC_EVENT_CACHE_PREFIX = "csw-public-big-event:";

  function uid() {
    return (crypto?.randomUUID ? crypto.randomUUID() : `plan-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  }

  function parseTimeValue(value) {
    const text = String(value || "").trim();
    if (!text) return null;
    const match24 = text.match(/^(\d{1,2}):(\d{2})$/);
    if (match24) {
      const hours = Number(match24[1]);
      const minutes = Number(match24[2]);
      if (hours <= 23 && minutes <= 59) return hours * 60 + minutes;
    }
    const match12 = text.match(/^(\d{1,2})(?::(\d{2}))?\s*([AaPp][Mm])$/);
    if (match12) {
      let hours = Number(match12[1]) % 12;
      const minutes = Number(match12[2] || 0);
      if (minutes <= 59) return hours * 60 + minutes + (match12[3].toLowerCase() === "pm" ? 12 * 60 : 0);
    }
    return null;
  }

  function timeInputValue(minutes) {
    const normalized = ((Number(minutes) || 0) % 1440 + 1440) % 1440;
    return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
  }

  function timeLabel(minutes) {
    const normalized = ((Number(minutes) || 0) % 1440 + 1440) % 1440;
    const hours = Math.floor(normalized / 60);
    const suffix = hours >= 12 ? "PM" : "AM";
    const display = hours % 12 || 12;
    return `${display}:${String(normalized % 60).padStart(2, "0")} ${suffix}`;
  }

  function timeRange(startTime, durationMinutes) {
    const start = parseTimeValue(startTime);
    if (start === null) return "";
    const duration = Math.min(1440, Math.max(1, Number(durationMinutes) || 30));
    return `${timeLabel(start)} – ${timeLabel(start + duration)}`;
  }

  function normalizeItems(items, fallbackStart = "09:00") {
    const list = Array.isArray(items) ? items : [];
    const times = list.map(item => parseTimeValue(item?.startTime)).filter(value => value !== null);
    let cursor = times.length ? Math.min(...times) : (parseTimeValue(fallbackStart) ?? 9 * 60);
    list.forEach(item => {
      const duration = Math.min(1440, Math.max(1, Number(item?.durationMinutes) || 30));
      item.durationMinutes = duration;
      item.startTime = timeInputValue(cursor);
      cursor += duration;
    });
    return list;
  }

  function defaultTimelineItem(startTime = "09:00") {
    return {
      id: uid(),
      title: "",
      details: "",
      watchOut: "",
      owner: "",
      category: "General",
      startTime,
      durationMinutes: 30
    };
  }

  function defaultChecklistItem() {
    return {
      id: uid(),
      title: "",
      details: "",
      watchOut: "",
      owner: "",
      category: "General",
      dueDate: "",
      completed: false
    };
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value || []));
  }

  function categoryOptions(categories, selected) {
    return categories.map(category => `<option value="${esc(category)}" ${category === selected ? "selected" : ""}>${esc(category)}</option>`).join("");
  }

  function setModal(title, kicker) {
    if (modalTitle()) modalTitle().textContent = title;
    if (modalKicker()) modalKicker().textContent = kicker || "";
    modal()?.classList.remove("hidden");
    document.body.classList.add("overflow-hidden");
  }

  function closeModal() {
    modal()?.classList.add("hidden");
    document.body.classList.remove("overflow-hidden");
  }

  function hidePortalViews() {
    ["public-view", "sport-detail-view", "custom-page-view", "big-event-view", "page-editor-view", "big-event-editor-view", "team-chat-view", "student-portal-view", "parent-portal-view", "feature-guide-view", "admin-view", "attendance-checkin-view"].forEach(id => {
      document.getElementById(id)?.classList.add("hidden");
    });
  }

  function setBigEventEditor(title, kicker) {
    const view = bigEventEditorView();
    const wasHidden = !view || view.classList.contains("hidden");
    hidePortalViews();
    if (bigEventEditorTitle()) bigEventEditorTitle().textContent = title;
    if (bigEventEditorKicker()) bigEventEditorKicker().textContent = kicker || "";
    view?.classList.remove("hidden");
    document.body.classList.remove("overflow-hidden");
    if (wasHidden) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeBigEventEditor() {
    const draftId = bigEventDraftId();
    stopBigEventAutosave();
    if (window.CswDrafts) CswDrafts.clearActive("big-event", draftId);
    setBigEventAutosaveStatus("");
    bigEventEditorView()?.classList.add("hidden");
    if (bigEventEditorBody()) bigEventEditorBody().innerHTML = "";
    plannerState.mode = null;
    plannerState.bigEvent = null;
    plannerState.timeline = [];
    plannerState.checklist = [];
    plannerState.links = [];
    if (typeof switchMainView === "function") {
      if (currentSession?.role === "STUDENT") switchMainView("student", true);
      else if (currentSession?.role === "PARENT") switchMainView("parent", true);
      else switchMainView("admin", true);
    }
    if (currentSession?.role !== "STUDENT" && currentSession?.role !== "PARENT" && typeof switchAdminTab === "function") {
      switchAdminTab("bigevents", { scroll: false });
    }
  }

  function preserveScroll(render, ...args) {
    const body = editorBody();
    const top = body?.scrollTop || 0;
    render(...args);
    if (body) body.scrollTop = top;
  }

  function timelineItems() {
    return plannerState.mode === "big" ? plannerState.timeline : plannerState.items;
  }

  function timelineHtml() {
    const items = timelineItems();
    if (!items.length) {
      return `<p class="text-xs text-slate-500 rounded-xl border border-dashed border-slate-300 p-4">No planner points yet. Add the first point to build the run sheet.</p>`;
    }
    return items.map((item, index) => `
      <div class="rounded-xl border border-slate-200 bg-white p-3 space-y-2" draggable="true" data-planner-index="${index}">
        <div class="flex flex-wrap items-center gap-2">
          <span class="cursor-grab active:cursor-grabbing text-slate-400 font-bold" title="Drag to reorder">⋮⋮</span>
          <span class="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-christwood-blue text-white text-[11px] font-bold">${index + 1}</span>
          <input type="time" value="${esc(item.startTime)}" onchange="EventPlanner.updateItem('timeline', ${index}, 'startTime', this.value)" class="px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold" aria-label="Start time" />
          <input type="number" min="1" max="1440" value="${Number(item.durationMinutes) || 30}" onchange="EventPlanner.updateItem('timeline', ${index}, 'durationMinutes', this.value)" class="w-20 px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold" aria-label="Duration in minutes" />
          <span class="text-[11px] font-semibold text-slate-500">${esc(timeRange(item.startTime, item.durationMinutes))}</span>
          <span class="flex-1"></span>
          <button type="button" onclick="EventPlanner.moveItem('timeline', ${index}, -1)" class="px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50" aria-label="Move up">↑</button>
          <button type="button" onclick="EventPlanner.moveItem('timeline', ${index}, 1)" class="px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50" aria-label="Move down">↓</button>
          <button type="button" onclick="EventPlanner.removeItem('timeline', ${index})" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100" aria-label="Remove point">Remove</button>
        </div>
        <input value="${esc(item.title)}" oninput="EventPlanner.updateItem('timeline', ${index}, 'title', this.value)" placeholder="What happens at this time?" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold" />
        <div class="grid sm:grid-cols-2 gap-2">
          <textarea rows="2" oninput="EventPlanner.updateItem('timeline', ${index}, 'details', this.value)" placeholder="Details and instructions" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">${esc(item.details)}</textarea>
          <textarea rows="2" oninput="EventPlanner.updateItem('timeline', ${index}, 'watchOut', this.value)" placeholder="What to look out for" class="w-full px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-xs">${esc(item.watchOut)}</textarea>
        </div>
        <div class="grid sm:grid-cols-2 gap-2">
          <input value="${esc(item.owner)}" oninput="EventPlanner.updateItem('timeline', ${index}, 'owner', this.value)" placeholder="Lead / owner (optional)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
          <select onchange="EventPlanner.updateItem('timeline', ${index}, 'category', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white">${categoryOptions(TIMELINE_CATEGORIES, item.category || "General")}</select>
        </div>
      </div>
    `).join("");
  }

  function checklistHtml() {
    if (!plannerState.checklist.length) {
      return `<p class="text-xs text-slate-500 rounded-xl border border-dashed border-slate-300 p-4">No checklist items yet. Add tasks for permissions, equipment, volunteers, safety, and cleanup.</p>`;
    }
    return plannerState.checklist.map((item, index) => `
      <div class="rounded-xl border border-slate-200 bg-white p-3 space-y-2" draggable="true" data-checklist-index="${index}">
        <div class="flex flex-wrap items-center gap-2">
          <span class="cursor-grab active:cursor-grabbing text-slate-400 font-bold" title="Drag to reorder">⋮⋮</span>
          <label class="inline-flex items-center gap-2 text-xs font-bold text-slate-700">
            <input type="checkbox" ${item.completed ? "checked" : ""} onchange="EventPlanner.updateChecklist(${index}, 'completed', this.checked)" />
            Done
          </label>
          <span class="flex-1"></span>
          <button type="button" onclick="EventPlanner.moveItem('checklist', ${index}, -1)" class="px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50">↑</button>
          <button type="button" onclick="EventPlanner.moveItem('checklist', ${index}, 1)" class="px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50">↓</button>
          <button type="button" onclick="EventPlanner.removeItem('checklist', ${index})" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100">Remove</button>
        </div>
        <input value="${esc(item.title)}" oninput="EventPlanner.updateChecklist(${index}, 'title', this.value)" placeholder="Task to complete" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold ${item.completed ? "line-through text-slate-400" : ""}" />
        <div class="grid sm:grid-cols-2 gap-2">
          <textarea rows="2" oninput="EventPlanner.updateChecklist(${index}, 'details', this.value)" placeholder="Notes / instructions" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">${esc(item.details)}</textarea>
          <textarea rows="2" oninput="EventPlanner.updateChecklist(${index}, 'watchOut', this.value)" placeholder="What to look out for" class="w-full px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-xs">${esc(item.watchOut)}</textarea>
        </div>
        <div class="grid sm:grid-cols-3 gap-2">
          <input value="${esc(item.owner)}" oninput="EventPlanner.updateChecklist(${index}, 'owner', this.value)" placeholder="Owner" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
          <input type="date" value="${esc(item.dueDate)}" onchange="EventPlanner.updateChecklist(${index}, 'dueDate', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
          <select onchange="EventPlanner.updateChecklist(${index}, 'category', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white">${categoryOptions(CHECKLIST_CATEGORIES, item.category || "General")}</select>
        </div>
      </div>
    `).join("");
  }

  function bindDragAndDrop(container, listKey, dataAttribute) {
    if (!container) return;
    let dragIndex = null;
    container.querySelectorAll(`[${dataAttribute}]`).forEach(card => {
      card.addEventListener("dragstart", event => {
        dragIndex = Number(card.getAttribute(dataAttribute));
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(dragIndex));
        card.classList.add("opacity-50");
      });
      card.addEventListener("dragend", () => card.classList.remove("opacity-50"));
      card.addEventListener("dragover", event => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      });
      card.addEventListener("drop", event => {
        event.preventDefault();
        const target = Number(card.getAttribute(dataAttribute));
        if (dragIndex === null || dragIndex === target) return;
        moveItem(listKey, dragIndex, target - dragIndex);
      });
    });
  }

  function bindPlannerDragAndDrop() {
    const body = editorBody();
    if (!body) return;
    bindDragAndDrop(body.querySelector("#event-plan-timeline"), "timeline", "data-planner-index");
    bindDragAndDrop(body.querySelector("#event-plan-checklist"), "checklist", "data-checklist-index");
  }

  function reuseOptions() {
    const templates = (plannerState.reuse.templates || []).map(template =>
      `<option value="template:${esc(template.id)}">Template · ${esc(template.name)}</option>`).join("");
    const plans = (plannerState.reuse.plans || []).map(plan =>
      `<option value="plan:${esc(plan.id)}">Previous plan · ${esc(plan.eventLabel || plan.title || "Event")}</option>`).join("");
    if (!templates && !plans) return `<option value="">No saved plans available</option>`;
    return `${templates ? `<optgroup label="Saved templates">${templates}</optgroup>` : ""}${plans ? `<optgroup label="Previous plans">${plans}</optgroup>` : ""}`;
  }

  function renderEventPlanner() {
    syncPlanFormToState();
    setModal(plannerState.label || "Event planner", "Run sheet");
    const body = modalBody();
    if (!body) return;
    body.innerHTML = `
      <div class="space-y-5">
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <label class="inline-flex items-center gap-2 text-sm font-bold text-slate-700">
            <input id="event-plan-enabled" type="checkbox" ${plannerState.enabled ? "checked" : ""} class="h-4 w-4 rounded border-slate-300" />
            Include the planning feature for this ${plannerState.eventType === "game" ? "game" : "practice"}
          </label>
          <div class="grid sm:grid-cols-2 gap-3">
            <label class="block text-xs font-bold uppercase text-slate-600">Plan title
              <input id="event-plan-title" value="${esc(plannerState.title)}" maxlength="160" placeholder="Run sheet" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Notes
              <input id="event-plan-notes" value="${esc(plannerState.notes)}" maxlength="4000" placeholder="Overall notes for staff" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
            </label>
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Run sheet</h3>
              <p class="text-[11px] text-slate-500">Drag points or use the arrows. Start times are recalculated in list order so the timeline never runs backward.</p>
            </div>
            <button type="button" onclick="EventPlanner.addItem('timeline')" class="px-3 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">+ Add point</button>
          </div>
          <div id="event-plan-timeline" class="space-y-3">${timelineHtml()}</div>
        </div>

        <div class="rounded-xl border border-slate-200 p-4 space-y-3">
          <div>
            <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Reuse a saved plan</h3>
            <p class="text-[11px] text-slate-500">Load a previous plan for this team or a reusable template. You can save the current list as a template for next time.</p>
          </div>
          <div class="flex flex-col sm:flex-row gap-2">
            <select id="event-plan-reuse" class="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">${reuseOptions()}</select>
            <button type="button" onclick="EventPlanner.loadReuse()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Load selected plan</button>
            <button type="button" onclick="EventPlanner.saveAsTemplate()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Save as reusable template</button>
          </div>
        </div>

        <div class="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-slate-200 pt-4">
          <div class="flex flex-wrap gap-2">
            <button type="button" onclick="EventPlanner.deletePlan()" class="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100">Delete plan</button>
            <button type="button" onclick="EventPlanner.printPlan()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Print run sheet</button>
          </div>
          <div class="flex gap-2 justify-end">
            <button type="button" onclick="EventPlanner.close()" class="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="button" onclick="EventPlanner.savePlan()" class="px-4 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">Save &amp; Close</button>
          </div>
        </div>
      </div>`;
    bindPlannerDragAndDrop();
  }

  async function loadReuseOptions(teamId) {
    if (!teamId || !supabaseClient) return;
    const { data, error } = await supabaseClient.rpc("list_csw_event_plan_reuse", { p_team_id: teamId });
    if (error) {
      console.warn("Could not load reusable plans:", error.message);
      return;
    }
    plannerState.reuse = data || { templates: [], plans: [] };
  }

  async function openForEvent(eventType, eventId) {
    if (!supabaseClient || !currentSession) {
      toast("Sign in as staff to open an event planner.", "error");
      return;
    }
    const game = eventType === "game" ? (state.games || []).find(item => String(item.id) === String(eventId)) : null;
    const practice = eventType === "practice" ? (state.practices || []).find(item => String(item.id) === String(eventId)) : null;
    const teamId = game?.teamId || practice?.teamId || "";
    const teamName = (state.teams || []).find(team => team.id === teamId)?.name || "Team";
    const label = eventType === "game"
      ? `Game plan · ${teamName} vs ${game?.opponent || "Opponent"}`
      : `Practice plan · ${teamName}`;
    setModal(label, "Event planner");
    if (modalBody()) modalBody().innerHTML = `<div class="p-8 text-center text-sm text-slate-500">Loading planner…</div>`;

    const [{ data, error }] = await Promise.all([
      supabaseClient.rpc("get_csw_event_plan", { p_event_type: eventType, p_event_id: String(eventId) }),
      loadReuseOptions(teamId)
    ]);
    if (error) {
      closeModal();
      toast("Could not load the event planner: " + error.message, "error");
      return;
    }

    plannerState.mode = "event";
    plannerState.eventType = eventType;
    plannerState.eventId = String(eventId);
    const draftId = `${eventType}:${String(eventId)}`;
    const stored = window.CswDrafts?.load("event-plan", draftId);
    const source = stored?.data || null;
    plannerState.teamId = source?.teamId || data?.teamId || teamId;
    plannerState.label = source?.label || label;
    plannerState.enabled = source ? Boolean(source.enabled) : (data?.exists ? Boolean(data.enabled) : true);
    plannerState.title = source?.title || data?.title || (eventType === "game" ? "Game day run sheet" : "Practice run sheet");
    plannerState.notes = source?.notes || data?.notes || "";
    plannerState.items = normalizeItems(clone(source?.items || data?.items || []), eventType === "game" ? (game?.time || "09:00") : (practice?.time?.split("-")[0] || "09:00"));
    renderEventPlanner();
    startPlanAutosave();
    if (source) toast("Unsaved event planner draft restored.", "info");
  }

  async function savePlan() {
    const enabled = document.getElementById("event-plan-enabled")?.checked ?? true;
    const title = document.getElementById("event-plan-title")?.value.trim() || "Event plan";
    const notes = document.getElementById("event-plan-notes")?.value.trim() || "";
    if (!supabaseClient) return;
    const { error } = await supabaseClient.rpc("save_csw_event_plan", {
      p_event_type: plannerState.eventType,
      p_event_id: plannerState.eventId,
      p_enabled: enabled,
      p_title: title,
      p_notes: notes,
      p_items: plannerState.items
    });
    if (error) {
      toast("Could not save the plan: " + error.message, "error");
      return;
    }
    plannerState.enabled = enabled;
    plannerState.title = title;
    plannerState.notes = notes;
    if (window.CswDrafts) CswDrafts.clear("event-plan", planDraftId());
    stopPlanAutosave();
    if (window.CswDrafts) CswDrafts.clearActive("event-plan", planDraftId());
    planDraftDirty = false;
    plannerState.mode = null;
    closeModal();
    modal()?.classList.add("hidden");
    document.body.classList.remove("overflow-hidden");
    window.setTimeout(() => toast("Event plan saved.", "success"), 30);
    if (typeof renderAdminGamesTable === "function") renderAdminGamesTable();
    if (typeof renderAdminPractices === "function") renderAdminPractices();
  }

  async function duplicateLastPracticePlan(currentPracticeId) {
    if (!supabaseClient || !currentSession) return;
    const current = (state.practices || []).find(item => String(item.id) === String(currentPracticeId));
    if (!current) return;
    const previous = (state.practices || [])
      .filter(item => item.teamId === current.teamId && String(item.id) !== String(current.id) && String(item.date || "") < String(current.date || ""))
      .sort((left, right) => String(right.date).localeCompare(String(left.date)))[0];
    if (!previous) {
      toast("No earlier practice plan was found for this sport.", "info");
      return;
    }
    const { data, error } = await supabaseClient.rpc("get_csw_event_plan", {
      p_event_type: "practice",
      p_event_id: String(previous.id)
    });
    if (error || !data?.exists || !Array.isArray(data.items) || !data.items.length) {
      toast("The previous practice does not have a saved run sheet.", "info");
      return;
    }
    const saved = await supabaseClient.rpc("save_csw_event_plan", {
      p_event_type: "practice",
      p_event_id: String(current.id),
      p_enabled: Boolean(data.enabled ?? true),
      p_title: data.title || "Practice run sheet",
      p_notes: data.notes || "",
      p_items: data.items
    });
    if (saved.error) {
      toast("Could not copy the practice plan: " + saved.error.message, "error");
      return;
    }
    toast(`Practice plan copied from ${previous.date}.`, "success");
    if (typeof renderAdminPractices === "function") renderAdminPractices();
  }

  async function saveAsTemplate() {
    if (!plannerState.teamId || !supabaseClient) return;
    const name = await appPrompt({
      title: "Save reusable plan",
      message: "Give this run sheet a name so it can be loaded for another game or practice.",
      label: "Template name",
      value: plannerState.title || "Reusable plan",
      confirmLabel: "Save template"
    });
    if (!name) return;
    const { error } = await supabaseClient.rpc("save_csw_event_plan_template", {
      p_name: name,
      p_team_id: plannerState.teamId,
      p_items: plannerState.items
    });
    if (error) {
      toast("Could not save the template: " + error.message, "error");
      return;
    }
    await loadReuseOptions(plannerState.teamId);
    renderEventPlanner();
    toast("Reusable plan template saved.", "success");
  }

  function loadReuse() {
    const selected = document.getElementById("event-plan-reuse")?.value || "";
    if (!selected) {
      toast("Choose a saved plan first.", "info");
      return;
    }
    const [kind, id] = selected.split(":");
    const source = kind === "template"
      ? (plannerState.reuse.templates || []).find(item => String(item.id) === id)
      : (plannerState.reuse.plans || []).find(item => String(item.id) === id);
    if (!source?.items?.length) {
      toast("That saved plan has no points yet.", "info");
      return;
    }
    plannerState.items = normalizeItems(clone(source.items), plannerState.items[0]?.startTime || "09:00");
    renderEventPlanner();
    toast("Plan loaded. Reorder or edit it before saving.", "success");
  }

  async function deletePlan() {
    if (!plannerState.eventType || !plannerState.eventId) return;
    const confirmed = await appConfirm({
      title: "Delete event plan?",
      message: "Remove this run sheet from the game or practice? The game or practice itself will stay on the schedule.",
      confirmLabel: "Delete plan"
    });
    if (!confirmed) return;
    const { error } = await supabaseClient.rpc("delete_csw_event_plan", {
      p_event_type: plannerState.eventType,
      p_event_id: plannerState.eventId
    });
    if (error) {
      toast("Could not delete the plan: " + error.message, "error");
      return;
    }
    if (window.CswDrafts) CswDrafts.clear("event-plan", planDraftId());
    planDraftDirty = false;
    stopPlanAutosave();
    plannerState.mode = null;
    closeModal();
    toast("Event plan removed.", "success");
    if (typeof renderAdminGamesTable === "function") renderAdminGamesTable();
    if (typeof renderAdminPractices === "function") renderAdminPractices();
  }

  function listFor(listKey) {
    if (listKey === "checklist") return plannerState.checklist;
    return timelineItems();
  }

  function addItem(listKey) {
    const list = listFor(listKey);
    if (listKey === "checklist") {
      list.push(defaultChecklistItem());
    } else {
      const last = list[list.length - 1];
      const start = last ? timeInputValue((parseTimeValue(last.startTime) ?? 9 * 60) + (Number(last.durationMinutes) || 30)) : "09:00";
      list.push(defaultTimelineItem(start));
      normalizeItems(list, list[0]?.startTime || "09:00");
    }
    preserveScroll(plannerState.mode === "big" ? renderBigEventModal : renderEventPlanner);
  }

  function removeItem(listKey, index) {
    const list = listFor(listKey);
    if (!Array.isArray(list) || index < 0 || index >= list.length) return;
    list.splice(index, 1);
    if (listKey === "timeline") normalizeItems(list, "09:00");
    preserveScroll(plannerState.mode === "big" ? renderBigEventModal : renderEventPlanner);
  }

  function moveItem(listKey, index, delta) {
    const list = listFor(listKey);
    if (!Array.isArray(list) || index < 0 || index >= list.length) return;
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    const [item] = list.splice(index, 1);
    list.splice(target, 0, item);
    if (listKey === "timeline") normalizeItems(list, "09:00");
    preserveScroll(plannerState.mode === "big" ? renderBigEventModal : renderEventPlanner);
  }

  function updateItem(listKey, index, field, value) {
    const list = listFor(listKey);
    if (!list?.[index]) return;
    list[index][field] = value;
    if (listKey === "timeline" && (field === "startTime" || field === "durationMinutes")) {
      normalizeItems(list, list[0]?.startTime || "09:00");
      preserveScroll(plannerState.mode === "big" ? renderBigEventModal : renderEventPlanner);
    }
  }

  function updateChecklist(index, field, value) {
    if (!plannerState.checklist[index]) return;
    plannerState.checklist[index][field] = value;
    if (field === "completed") preserveScroll(plannerState.mode === "big" ? renderBigEventModal : renderEventPlanner);
  }

  EventPlanner.openForEvent = openForEvent;
  EventPlanner.printPlan = function () {
    const title = plannerState.title || "Event run sheet";
    const rows = (plannerState.items || []).map(item => `
      <tr>
        <td>${esc(item.startTime || "")}</td>
        <td>${esc(item.title || "")}</td>
        <td>${esc(item.owner || "")}</td>
        <td>${esc(item.details || "")}</td>
      </tr>`).join("");
    const win = window.open("", "_blank");
    if (!win) return toast("Allow popups to print the run sheet.", "error");
    win.document.write(`<!doctype html><html><head><title>${esc(title)}</title>
      <style>body{font-family:Arial,sans-serif;margin:32px;color:#0f172a}h1{font-size:22px;margin:0 0 4px}h2{font-size:14px;color:#475569;margin:0 0 20px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;font-size:12px;vertical-align:top}th{background:#f1f5f9;text-transform:uppercase;font-size:10px;letter-spacing:.04em}@media print{body{margin:12mm}}</style>
      </head><body><h1>${esc(title)}</h1><h2>${esc(plannerState.label || "Christwood Athletics")}</h2>
      <table><thead><tr><th>Start</th><th>Point</th><th>Owner</th><th>Details</th></tr></thead><tbody>${rows || "<tr><td colspan=4>No run-sheet points yet.</td></tr>"}</tbody></table>
      </body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  EventPlanner.printBigEvent = function () {
    const event = plannerState.bigEvent;
    if (!event) return toast("Open a big event before printing.", "error");
    const title = event.title || "Big event";
    const timeline = (plannerState.timeline || []).map(item => `<tr><td>${esc(item.startTime || "")}</td><td>${esc(item.title || "")}</td><td>${esc(item.owner || "")}</td><td>${esc(item.details || "")}</td></tr>`).join("");
    const checklist = (plannerState.checklist || []).map(item => `<tr><td>${item.completed ? "✓" : ""}</td><td>${esc(item.title || "")}</td><td>${esc(item.owner || "")}</td><td>${esc(item.dueDate || "")}</td><td>${esc(item.details || "")}</td></tr>`).join("");
    const volunteers = (event.rsvps || []).filter(rsvp => rsvp.response === "volunteer" || rsvp.role === "Parent").map(rsvp => `<tr><td>${esc(rsvp.name || "")}</td><td>${esc(rsvp.email || "")}</td><td>${esc(rsvp.role || "")}</td><td>${esc(rsvp.response || "")}</td><td>${esc(rsvp.notes || "")}</td></tr>`).join("");
    const win = window.open("", "_blank");
    if (!win) return toast("Allow popups to print the event packet.", "error");
    win.document.write(`<!doctype html><html><head><title>${esc(title)}</title>
      <style>body{font-family:Arial,sans-serif;margin:32px;color:#0f172a}h1{font-size:24px;margin:0 0 4px}h2{font-size:14px;color:#475569;margin:18px 0 8px;text-transform:uppercase;letter-spacing:.06em}table{width:100%;border-collapse:collapse;margin-bottom:18px}th,td{border:1px solid #cbd5e1;padding:7px;text-align:left;font-size:11px;vertical-align:top}th{background:#f1f5f9;text-transform:uppercase;font-size:9px;letter-spacing:.04em}@media print{body{margin:12mm}}</style>
      </head><body><h1>${esc(title)}</h1>
      <p>${esc(event.eventDate || "")}${event.startTime ? ` · ${esc(event.startTime)}` : ""}${event.endTime ? `–${esc(event.endTime)}` : ""}${event.location ? ` · ${esc(event.location)}` : ""}</p>
      <p>Lead: ${esc(event.eventLead || "TBD")} · Contact: ${esc(event.contactEmail || "TBD")}</p>
      <h2>Run sheet</h2><table><thead><tr><th>Start</th><th>Point</th><th>Owner</th><th>Details</th></tr></thead><tbody>${timeline || "<tr><td colspan=4>No run-sheet points yet.</td></tr>"}</tbody></table>
      <h2>Checklist</h2><table><thead><tr><th>Done</th><th>Task</th><th>Owner</th><th>Due</th><th>Details</th></tr></thead><tbody>${checklist || "<tr><td colspan=5>No checklist items yet.</td></tr>"}</tbody></table>
      <h2>Volunteer and contact sheet</h2><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Response</th><th>Notes</th></tr></thead><tbody>${volunteers || "<tr><td colspan=5>No volunteer responses yet.</td></tr>"}</tbody></table>
      </body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  EventPlanner.close = () => plannerState.mode === "big" ? closeBigEventEditor() : closeEventPlanner();
  EventPlanner.addItem = addItem;
  EventPlanner.removeItem = removeItem;
  EventPlanner.moveItem = moveItem;
  EventPlanner.updateItem = updateItem;
  EventPlanner.updateChecklist = updateChecklist;
  EventPlanner.loadReuse = loadReuse;
  EventPlanner.duplicateLastPracticePlan = duplicateLastPracticePlan;
  EventPlanner.savePlan = savePlan;
  EventPlanner.saveAsTemplate = saveAsTemplate;
  EventPlanner.deletePlan = deletePlan;
  EventPlanner.normalizeItems = normalizeItems;
  EventPlanner.parseTimeValue = parseTimeValue;
  EventPlanner.timeInputValue = timeInputValue;
  EventPlanner.timeRange = timeRange;

  let bigEventsCache = [];

  function statusBadge(status) {
    const styles = {
      Draft: "bg-slate-100 text-slate-700",
      Planning: "bg-sky-100 text-sky-800",
      Ready: "bg-emerald-100 text-emerald-800",
      Live: "bg-amber-100 text-amber-900",
      Complete: "bg-violet-100 text-violet-800",
      Cancelled: "bg-rose-100 text-rose-800"
    };
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${styles[status] || styles.Draft}">${esc(status || "Draft")}</span>`;
  }

  function openBigEventFromCard(clickEvent, eventId) {
    if (clickEvent.target.closest("button, a, input, select, textarea")) return;
    openBigEvent(eventId);
  }

  function bigEventCard(event) {
    const publicUrl = event.visibility === "public" ? publicEventUrl(event.slug) : "";
    return `
      <article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 cursor-pointer hover:border-christwood-royal hover:shadow-md transition" role="button" tabindex="0" onclick="EventPlanner.openBigEventFromCard(event, '${esc(event.id)}')" onkeydown="if((event.key==='Enter'||event.key===' ')&&!event.target.closest('button,a,input,select,textarea')){event.preventDefault();EventPlanner.openBigEvent('${esc(event.id)}')}">
        <div class="flex flex-wrap items-center gap-2">
          ${statusBadge(event.status)}
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${event.visibility === "public" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}">${event.visibility === "public" ? "Public page" : "Private"}</span>
          <span class="text-[11px] text-slate-500">${esc(event.eventDate || "Date TBD")}${event.startTime ? ` · ${esc(event.startTime)}` : ""}</span>
        </div>
        <div>
          <h3 class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(event.title)}</h3>
          <p class="text-sm text-slate-600 mt-1">${esc(event.summary || "No summary yet.")}</p>
          ${event.location ? `<p class="text-xs text-slate-500 mt-1">${esc(event.location)}</p>` : ""}
        </div>
        <div class="flex flex-wrap gap-2 text-[11px] font-semibold text-slate-600">
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.timelineCount) || 0} timeline points</span>
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.checklistCount) || 0} tasks</span>
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.rsvpCount) || 0} responses</span>
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.collaboratorCount) || 0} collaborators</span>
        </div>
        <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          <button type="button" onclick="EventPlanner.openBigEvent('${esc(event.id)}')" class="px-3 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">Open project</button>
          ${publicUrl ? `<button type="button" onclick="EventPlanner.openPublicPreview('${esc(event.slug)}')" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Preview public page</button><button type="button" onclick="EventPlanner.copyPublicLink('${esc(event.slug)}')" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Copy public link</button>` : ""}
          ${isAd() ? `<button type="button" onclick="EventPlanner.duplicateBigEvent('${esc(event.id)}')" class="px-3 py-2 rounded-xl bg-sky-50 text-christwood-blue text-xs font-bold hover:bg-sky-100 ml-auto">Duplicate</button><button type="button" onclick="EventPlanner.deleteBigEvent('${esc(event.id)}')" class="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100">Delete</button>` : ""}
        </div>
      </article>`;
  }

  async function loadBigEvents() {
    const target = document.getElementById("big-events-list");
    if (!target) return;
    if (!supabaseClient || !currentSession) {
      target.innerHTML = `<p class="text-sm text-slate-500">Sign in as staff to manage big events.</p>`;
      return;
    }
    const { data, error } = await supabaseClient.rpc("list_csw_big_events");
    if (error) {
      target.innerHTML = `<p class="text-sm text-rose-600">Could not load big events: ${esc(error.message)}</p>`;
      return;
    }
    bigEventsCache = data || [];
    target.innerHTML = bigEventsCache.length
      ? `<div class="grid lg:grid-cols-2 gap-4">${bigEventsCache.map(bigEventCard).join("")}</div>`
      : `<div class="rounded-2xl border border-dashed border-slate-300 p-8 text-center"><p class="font-semibold text-slate-700">No big events yet.</p><p class="text-xs text-slate-500 mt-1">Create a project for sports day, a tournament, a school fixture, or any event that needs a full plan.</p></div>`;
  }

  async function renderAdminPanel() {
    const panel = document.getElementById("admin-panel-bigevents");
    if (!panel) return;
    panel.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
        <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <span class="text-xs font-bold uppercase tracking-widest text-christwood-royal">Large-scale event projects</span>
            <h2 class="font-display text-xl font-bold text-christwood-blue uppercase mt-1">Big Events</h2>
            <p class="text-xs text-slate-500 mt-1 max-w-3xl">Plan sports day, tournaments, and school-wide fixtures as projects. Add a run sheet, task checklist, owners, public page, collaborators, RSVP responses, and email/in-app sharing.</p>
          </div>
          ${isAd() ? `<button type="button" onclick="EventPlanner.openBigEvent()" class="px-4 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">+ New Big Event</button>` : ""}
        </div>
      </div>
      <div id="big-events-list" class="mt-4"><p class="text-sm text-slate-500">Loading big events…</p></div>`;
    await loadBigEvents();
  }

  EventPlanner.renderAdminPanel = renderAdminPanel;
  EventPlanner.loadBigEvents = loadBigEvents;

  function defaultBigEvent() {
    return {
      id: null,
      slug: "",
      title: "",
      summary: "",
      description: "",
      eventDate: "",
      startTime: "",
      endTime: "",
      location: "",
      meetingPoint: "",
      eventLead: "",
      contactEmail: "",
      status: "Draft",
      visibility: "private",
      publicSummary: "",
      logisticsNotes: "",
      links: [],
      timeline: [],
      checklist: [],
      collaborators: [],
      rsvps: [],
      shares: [],
      canManage: true,
      canView: true,
      accessLevel: "edit",
      myEventRole: "Lead",
      myResponsibility: ""
    };
  }

  function linksHtml() {
    if (!plannerState.links.length) {
      return `<p class="text-xs text-slate-500">No links added. Add a map, permission form, volunteer sheet, or transport document.</p>`;
    }
    return plannerState.links.map((link, index) => `
      <div class="grid sm:grid-cols-[1fr_2fr_auto] gap-2">
        <input value="${esc(link.label)}" oninput="EventPlanner.updateLink(${index}, 'label', this.value)" placeholder="Link label" class="px-3 py-2 rounded-lg border border-slate-300 text-xs" />
        <input value="${esc(link.url)}" oninput="EventPlanner.updateLink(${index}, 'url', this.value)" placeholder="https://…" class="px-3 py-2 rounded-lg border border-slate-300 text-xs" />
        <button type="button" onclick="EventPlanner.removeLink(${index})" class="px-3 py-2 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">Remove</button>
      </div>`).join("");
  }

  function responseLabel(value) {
    return ({ attending: "Attending", maybe: "Maybe", not_attending: "Not attending", volunteer: "Can volunteer" })[value] || value;
  }

  function responsesHtml() {
    const rsvps = plannerState.bigEvent?.rsvps || [];
    if (!rsvps.length) return `<p class="text-xs text-slate-500">No responses yet. Share the public page to start collecting RSVPs and volunteer offers.</p>`;
    return `<div class="overflow-x-auto"><table class="w-full text-left text-xs border-collapse">
      <thead><tr class="bg-slate-100 text-slate-600 uppercase"><th class="py-2 px-3">Name</th><th class="py-2 px-3">Email</th><th class="py-2 px-3">Role</th><th class="py-2 px-3">Response</th><th class="py-2 px-3">Notes</th></tr></thead>
      <tbody class="divide-y divide-slate-200">${rsvps.map(rsvp => `<tr><td class="py-2 px-3 font-semibold">${esc(rsvp.name)}</td><td class="py-2 px-3">${esc(rsvp.email)}</td><td class="py-2 px-3">${esc(rsvp.role || "—")}</td><td class="py-2 px-3 font-bold">${esc(responseLabel(rsvp.response))}</td><td class="py-2 px-3">${esc(rsvp.notes || "—")}</td></tr>`).join("")}</tbody>
    </table></div>`;
  }

  function sharesHtml() {
    const shares = plannerState.bigEvent?.shares || [];
    if (!shares.length) return `<p class="text-xs text-slate-500">No shares sent yet.</p>`;
    return `<div class="space-y-1">${shares.slice(0, 8).map(share => `<div class="flex flex-wrap justify-between gap-2 text-[11px] text-slate-600"><span class="font-semibold">${esc(share.channel === "email" ? "Email" : "In-app")} · ${esc((share.audience || []).join(", ") || "audience")}</span><span>${Number(share.recipientCount) || 0} recipient(s) · ${esc(share.status)}</span></div>`).join("")}</div>`;
  }

  const EVENT_ROLES = ["Lead", "Coach", "Student", "Volunteer", "Support"];

  function eventMemberDirectory() {
    const members = [];
    const seen = new Set();
    (state.staffUsers || []).forEach(user => {
      if (!["COACH", "AD"].includes(user.role) || !user.email) return;
      const key = String(user.email).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      members.push({ id: user.id, email: user.email, name: user.name || user.email, accountRole: user.role });
    });
    (state.studentDirectory || []).forEach(student => {
      if (!student.email) return;
      const key = String(student.email).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      members.push({ id: student.id, email: student.email, name: student.name || student.email, accountRole: "STUDENT" });
    });
    return members.sort((a, b) => a.name.localeCompare(b.name));
  }

  function eventRoleOptions(selected) {
    return EVENT_ROLES.map(role => `<option value="${esc(role)}" ${role === selected ? "selected" : ""}>${esc(role)}</option>`).join("");
  }

  function eventAccessOptions(selected) {
    return `<option value="edit" ${selected === "edit" ? "selected" : ""}>Can edit plan</option><option value="view" ${selected === "view" ? "selected" : ""}>View only</option>`;
  }

  function eventMemberOptions() {
    const members = eventMemberDirectory();
    if (!members.length) return `<option value="">No registered accounts available</option>`;
    const staff = members.filter(member => member.accountRole !== "STUDENT");
    const students = members.filter(member => member.accountRole === "STUDENT");
    return `<option value="">Choose a registered staff or student account</option>` +
      (staff.length ? `<optgroup label="Staff">${staff.map(member => `<option value="${esc(member.email)}" data-account-role="${esc(member.accountRole)}">${esc(member.name)} (${esc(member.email)})</option>`).join("")}</optgroup>` : "") +
      (students.length ? `<optgroup label="Students">${students.map(member => `<option value="${esc(member.email)}" data-account-role="STUDENT">${esc(member.name)} (${esc(member.email)})</option>`).join("")}</optgroup>` : "");
  }

  function syncCollaboratorDefaults() {
    const email = document.getElementById("big-event-collaborator-select")?.value || "";
    const member = eventMemberDirectory().find(item => item.email.toLowerCase() === email.toLowerCase());
    if (!member) return;
    const roleSelect = document.getElementById("big-event-collaborator-role");
    const accessSelect = document.getElementById("big-event-collaborator-access");
    if (roleSelect) roleSelect.value = member.accountRole === "STUDENT" ? "Student" : member.accountRole === "AD" ? "Lead" : "Coach";
    if (accessSelect) accessSelect.value = member.accountRole === "STUDENT" ? "view" : "edit";
  }

  function collaboratorsHtml() {
    const collaborators = plannerState.bigEvent?.collaborators || [];
    if (!collaborators.length) return `<p class="text-xs text-slate-500">No one is assigned to this event yet.</p>`;
    return collaborators.map(collaborator => {
      const name = collaborator.name || collaborator.email;
      const accountRole = collaborator.role || "COACH";
      const eventRole = collaborator.eventRole || "Coach";
      const accessLevel = collaborator.accessLevel || "edit";
      const responsibility = collaborator.responsibility || "";
      const leadBadge = eventRole === "Lead" ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold uppercase">Lead</span>` : "";
      if (!isAd()) {
        return `<div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <div class="flex flex-wrap items-center gap-2"><div class="text-xs font-bold text-slate-800">${esc(name)}</div>${leadBadge}</div>
          <div class="text-[11px] text-slate-500">${esc(collaborator.email)} · ${esc(accountRole)} · ${esc(eventRole)} · ${accessLevel === "edit" ? "Can edit" : "View only"}</div>
          ${responsibility ? `<div class="text-[11px] text-slate-600 mt-1">${esc(responsibility)}</div>` : ""}
        </div>`;
      }
      return `<div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div><div class="flex flex-wrap items-center gap-2"><span class="text-xs font-bold text-slate-800">${esc(name)}</span>${leadBadge}</div><div class="text-[11px] text-slate-500">${esc(collaborator.email)} · ${esc(accountRole)}</div></div>
          <button type="button" onclick="EventPlanner.removeCollaborator('${esc(collaborator.profileId)}')" class="text-xs font-bold text-rose-600 hover:underline">Remove</button>
        </div>
        <div class="grid sm:grid-cols-3 gap-2">
          <label class="text-[10px] font-bold uppercase text-slate-500">Event role<select onchange="EventPlanner.updateCollaborator('${esc(collaborator.profileId)}', 'eventRole', this.value)" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-normal normal-case">${eventRoleOptions(eventRole)}</select></label>
          <label class="text-[10px] font-bold uppercase text-slate-500">Access<select onchange="EventPlanner.updateCollaborator('${esc(collaborator.profileId)}', 'accessLevel', this.value)" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-normal normal-case">${eventAccessOptions(accessLevel)}</select></label>
          <label class="text-[10px] font-bold uppercase text-slate-500">Responsibility<input value="${esc(responsibility)}" onchange="EventPlanner.updateCollaborator('${esc(collaborator.profileId)}', 'responsibility', this.value)" placeholder="e.g., Track events lead" class="mt-1 w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-normal normal-case" /></label>
        </div>
      </div>`;
    }).join("");
  }

  async function openBigEvent(eventId = null, restoredDraft = null) {
    if (!supabaseClient || !currentSession) {
      toast("Sign in as staff to open a big event.", "error");
      return;
    }
    if (!eventId && !isAd()) {
      toast("Only an Athletic Director can create a big event.", "error");
      return;
    }
    plannerState.mode = "big";
    if (restoredDraft) {
      applyBigEventDraft(restoredDraft);
      setBigEventEditor(plannerState.bigEvent.title || "New big event", "Event project");
      renderBigEventModal(false);
      if (plannerState.bigEvent?.canManage !== false) {
        startBigEventAutosave();
        setBigEventAutosaveStatus("Unsaved draft restored", "text-sky-600");
      } else {
        setBigEventAutosaveStatus("View only", "text-amber-600");
      }
      toast("Unsaved big event draft restored.", "info");
      return;
    }
    plannerState.bigEvent = defaultBigEvent();
    plannerState.timeline = [];
    plannerState.checklist = [];
    plannerState.links = [];
    setBigEventEditor(eventId ? "Big event project" : "New big event", "Event project");
    if (bigEventEditorBody()) bigEventEditorBody().innerHTML = `<div class="p-8 text-center text-sm text-slate-500">Loading project…</div>`;
    let restored = false;
    if (eventId) {
      const { data, error } = await supabaseClient.rpc("get_csw_big_event", { p_event_id: eventId });
      if (error) {
        closeBigEventEditor();
        toast("Could not load the big event: " + error.message, "error");
        return;
      }
      const stored = window.CswDrafts?.load("big-event", eventId);
      applyBigEventDraft(stored?.data || data);
      restored = Boolean(stored?.data);
    }
    renderBigEventModal();
    if (plannerState.bigEvent?.canManage !== false) startBigEventAutosave();
    else setBigEventAutosaveStatus("View only", "text-amber-600");
    if (restored) {
      if (plannerState.bigEvent?.canManage !== false) setBigEventAutosaveStatus("Unsaved draft restored", "text-sky-600");
      toast("Unsaved big event draft restored.", "info");
    }
  }

  function bigEventFormValues() {
    const value = id => document.getElementById(id)?.value.trim() || "";
    return {
      title: value("big-event-title"),
      slug: value("big-event-slug"),
      summary: value("big-event-summary"),
      description: value("big-event-description"),
      eventDate: value("big-event-date"),
      startTime: value("big-event-start"),
      endTime: value("big-event-end"),
      location: value("big-event-location"),
      meetingPoint: value("big-event-meeting"),
      eventLead: value("big-event-lead"),
      contactEmail: value("big-event-contact"),
      status: value("big-event-status"),
      visibility: value("big-event-visibility"),
      publicSummary: value("big-event-public-summary"),
      logisticsNotes: value("big-event-logistics"),
      links: plannerState.links
    };
  }

  function renderBigEventModal(preserveForm = true) {
    if (preserveForm) syncBigEventFormToState();
    const event = plannerState.bigEvent || defaultBigEvent();
    setBigEventEditor(event.title || "New big event", "Big event project");
    const body = bigEventEditorBody();
    if (!body) return;
    const saved = Boolean(event.id);
    const publicLink = saved && event.visibility === "public" ? publicEventUrl(event.slug) : "";
    const canEdit = event.canManage !== false;
    body.innerHTML = `
      ${canEdit ? "" : `<div class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><strong>View-only event plan.</strong> Your Athletic Director has given you access to this event plan. You can read the details, run sheet, and checklist but cannot change them.</div>`}
      <form id="big-event-form" onsubmit="event.preventDefault(); EventPlanner.saveBigEvent();" class="space-y-5">
        <div class="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onclick="EventPlanner.printBigEvent()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Print event packet</button>
        </div>
        <section class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Event details</h3>
              <p class="text-[11px] text-slate-500">The core information coaches, students, and parents will see.</p>
            </div>
            ${saved ? `<span class="text-[11px] font-semibold text-slate-500">Project ID: ${esc(event.id)}</span>` : `<span class="text-[11px] font-semibold text-amber-700">Save the project first to add collaborators and share it.</span>`}
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <label class="block text-xs font-bold uppercase text-slate-600">Event heading (required)
              <input id="big-event-title" value="${esc(event.title)}" required maxlength="180" placeholder="Christwood Sports Day" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Public page slug
              <input id="big-event-slug" value="${esc(event.slug)}" maxlength="120" placeholder="christwood-sports-day" ${isAd() ? "" : "disabled title=\"Only an Athletic Director can change the public page address.\""} class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case disabled:bg-slate-100 disabled:text-slate-500" />
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Date
              <input id="big-event-date" type="date" value="${esc(event.eventDate)}" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
            </label>
            <div class="grid grid-cols-2 gap-2">
              <label class="block text-xs font-bold uppercase text-slate-600">Start
                <input id="big-event-start" value="${esc(event.startTime)}" placeholder="8:30 AM" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
              </label>
              <label class="block text-xs font-bold uppercase text-slate-600">End
                <input id="big-event-end" value="${esc(event.endTime)}" placeholder="3:00 PM" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
              </label>
            </div>
            <label class="block text-xs font-bold uppercase text-slate-600">Venue / location
              <input id="big-event-location" value="${esc(event.location)}" maxlength="500" placeholder="Christwood Sports Ground" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Meeting point
              <input id="big-event-meeting" value="${esc(event.meetingPoint)}" maxlength="500" placeholder="Main gate / assembly hall" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Event lead
              <input id="big-event-lead" value="${esc(event.eventLead)}" maxlength="160" placeholder="Name or role" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Contact email
              <input id="big-event-contact" type="email" value="${esc(event.contactEmail)}" maxlength="320" placeholder="askus@christwood.edu.in" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Status
              <select id="big-event-status" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case bg-white">${["Draft", "Planning", "Ready", "Live", "Complete", "Cancelled"].map(status => `<option value="${status}" ${status === event.status ? "selected" : ""}>${status}</option>`).join("")}</select>
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Public page
              <select id="big-event-visibility" ${isAd() ? "" : "disabled title=\"Only an Athletic Director can publish or unpublish the public page.\""} class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case bg-white disabled:bg-slate-100 disabled:text-slate-500"><option value="private" ${event.visibility !== "public" ? "selected" : ""}>Private — staff only</option><option value="public" ${event.visibility === "public" ? "selected" : ""}>Public — anyone with the link</option></select>
            </label>
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <label class="block text-xs font-bold uppercase text-slate-600">Short summary
              <textarea id="big-event-summary" rows="2" maxlength="600" placeholder="One or two lines for the project card" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case">${esc(event.summary)}</textarea>
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Public summary
              <textarea id="big-event-public-summary" rows="2" maxlength="2000" placeholder="What students and parents should know first" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case">${esc(event.publicSummary)}</textarea>
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Full description
              <textarea id="big-event-description" rows="3" maxlength="6000" placeholder="Purpose, format, rules, what to bring" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case">${esc(event.description)}</textarea>
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Logistics notes
              <textarea id="big-event-logistics" rows="3" maxlength="6000" placeholder="Transport, equipment, permissions, safety, contingencies" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case">${esc(event.logisticsNotes)}</textarea>
            </label>
          </div>
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2"><h4 class="text-xs font-bold uppercase text-slate-600">Links and documents</h4><button type="button" onclick="EventPlanner.addLink()" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">+ Add link</button></div>
            <div class="space-y-2">${linksHtml()}</div>
          </div>
        </section>

        <section class="rounded-xl border border-slate-200 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div><h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Run sheet</h3><p class="text-[11px] text-slate-500">Reorder points and the start times will follow the list order.</p></div>
            <button type="button" onclick="EventPlanner.addItem('timeline')" class="px-3 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">+ Add point</button>
          </div>
          <div id="event-plan-timeline" class="space-y-3">${timelineHtml()}</div>
        </section>

        <section class="rounded-xl border border-slate-200 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div><h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Task checklist</h3><p class="text-[11px] text-slate-500">Permissions, equipment, volunteers, safety, communications, and cleanup.</p></div>
            <button type="button" onclick="EventPlanner.addItem('checklist')" class="px-3 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">+ Add task</button>
          </div>
          <div id="event-plan-checklist" class="space-y-3">${checklistHtml()}</div>
        </section>

        ${saved ? `
        <section data-manage-only="true" class="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
          <div>
            <h3 class="font-display text-lg font-bold uppercase text-emerald-900">Share and publish</h3>
            <p class="text-[11px] text-emerald-800">In-app notifications go to the notification bell. Email is sent through the event-share service when configured.</p>
          </div>
          ${isAd() ? `
          <div class="grid sm:grid-cols-3 gap-2">
            <label class="inline-flex items-center gap-2 rounded-lg bg-white border border-emerald-200 px-3 py-2 text-xs font-bold text-slate-700"><input id="big-share-coaches" type="checkbox" checked /> Coaches</label>
            <label class="inline-flex items-center gap-2 rounded-lg bg-white border border-emerald-200 px-3 py-2 text-xs font-bold text-slate-700"><input id="big-share-students" type="checkbox" /> Students</label>
            <label class="inline-flex items-center gap-2 rounded-lg bg-white border border-emerald-200 px-3 py-2 text-xs font-bold text-slate-700"><input id="big-share-parents" type="checkbox" /> Parents</label>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="EventPlanner.shareBigEvent()" class="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold">Share now</button>
            <span class="text-[11px] text-emerald-800">Students and parents need the public page switched on.</span>
          </div>` : `<p class="text-xs text-emerald-800">Only an Athletic Director can change public sharing.</p>`}
          ${publicLink ? `<div class="rounded-xl bg-white border border-emerald-200 p-3 space-y-2"><div class="text-[11px] font-bold uppercase text-slate-500">Public page link</div><div class="break-all text-xs font-semibold text-christwood-blue">${esc(publicLink)}</div><div class="flex gap-2"><button type="button" onclick="EventPlanner.copyPublicLink('${esc(event.slug)}')" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700">Copy link</button><button type="button" onclick="EventPlanner.openPublicPreview('${esc(event.slug)}')" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700">Open public page</button></div></div>` : `<p class="text-[11px] text-emerald-800">Set Public page to “Public” and save to create the shareable page.</p>`}
          ${sharesHtml()}
        </section>

        <section class="rounded-xl border border-slate-200 p-4 space-y-3">
          <div><h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Event team &amp; responsibilities</h3><p class="text-[11px] text-slate-500">The Athletic Director assigns registered coaches and students, appoints leads, and controls who can view or edit this plan.</p></div>
          <div class="space-y-2">${collaboratorsHtml()}</div>
          ${isAd() ? `<div class="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-3">
            <div class="text-[11px] font-bold uppercase text-sky-900">Assign a registered account</div>
            <div class="grid sm:grid-cols-2 gap-2">
              <select id="big-event-collaborator-select" onchange="EventPlanner.syncCollaboratorDefaults()" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs">${eventMemberOptions()}</select>
              <select id="big-event-collaborator-role" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs">${eventRoleOptions("Coach")}</select>
              <input id="big-event-collaborator-responsibility" maxlength="240" placeholder="Responsibility (e.g., track events lead)" class="px-3 py-2 rounded-lg border border-slate-300 text-xs" />
              <select id="big-event-collaborator-access" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs">${eventAccessOptions("edit")}</select>
            </div>
            <button type="button" onclick="EventPlanner.addCollaborator()" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Add person</button>
          </div>` : ""}
        </section>

        <section data-manage-only="true" class="rounded-xl border border-slate-200 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div><h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Responses</h3><p class="text-[11px] text-slate-500">RSVPs and volunteer offers submitted from the public page.</p></div>
            <button type="button" onclick="EventPlanner.exportRsvpsCsv()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Download CSV</button>
          </div>
          ${responsesHtml()}
        </section>` : ""}

        <div class="sticky bottom-0 -mx-1 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-slate-200 bg-white/95 px-1 pt-4 pb-1 backdrop-blur">
          <button type="button" onclick="EventPlanner.close()" class="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Close</button>
          <div class="flex gap-2 justify-end">
            ${saved && isAd() ? `<button type="button" onclick="EventPlanner.deleteBigEvent('${esc(event.id)}')" class="px-4 py-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100">Delete project</button>` : ""}
            <button type="submit" class="px-5 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">Save project</button>
          </div>
        </div>
      </form>`;
    if (!canEdit) {
      body.querySelectorAll("[data-manage-only]").forEach(element => element.remove());
      body.querySelectorAll("input, textarea, select").forEach(element => { element.disabled = true; });
      body.querySelectorAll("button").forEach(button => {
        const label = button.textContent.trim().toLowerCase();
        if (!label.includes("print") && !label.includes("close")) button.classList.add("hidden");
      });
    }
    bindPlannerDragAndDrop();
  }

  function addLink() {
    plannerState.links.push({ label: "", url: "" });
    preserveScroll(renderBigEventModal);
  }

  function updateLink(index, field, value) {
    if (!plannerState.links[index]) return;
    plannerState.links[index][field] = value;
  }

  function removeLink(index) {
    plannerState.links.splice(index, 1);
    preserveScroll(renderBigEventModal);
  }

  async function reloadBigEvent(id) {
    const { data, error } = await supabaseClient.rpc("get_csw_big_event", { p_event_id: id });
    if (error) {
      toast("Could not reload the big event: " + error.message, "error");
      return;
    }
    applyBigEventDraft(data);
    preserveScroll(renderBigEventModal, false);
  }

  async function saveBigEvent() {
    if (!supabaseClient) return;
    const payload = bigEventFormValues();
    if (!payload.title) {
      toast("Add an event heading before saving.", "error");
      return;
    }
    const items = plannerState.timeline.map(item => ({
      title: item.title,
      details: item.details,
      watchOut: item.watchOut,
      owner: item.owner,
      category: item.category,
      startTime: item.startTime,
      durationMinutes: item.durationMinutes
    }));
    const checklist = plannerState.checklist.map(item => ({
      title: item.title,
      details: item.details,
      watchOut: item.watchOut,
      owner: item.owner,
      category: item.category,
      dueDate: item.dueDate,
      completed: Boolean(item.completed)
    }));
    const { data, error } = await supabaseClient.rpc("save_csw_big_event", {
      p_event_id: plannerState.bigEvent?.id || null,
      p_payload: payload,
      p_items: items,
      p_checklist: checklist
    });
    if (error) {
      toast("Could not save the big event: " + error.message, "error");
      return;
    }
    if (window.CswDrafts) CswDrafts.clear("big-event", plannerState.bigEvent?.id || "new");
    bigEventDraftDirty = false;
    toast("Big event project saved.", "success");
    await reloadBigEvent(data.id);
    startBigEventAutosave();
    if (typeof EventPlanner.loadBigEvents === "function") EventPlanner.loadBigEvents();
  }

  async function duplicateBigEvent(id) {
    if (!id || !isAd() || !supabaseClient) return;
    const { data, error } = await supabaseClient.rpc("get_csw_big_event", { p_event_id: id });
    if (error || !data) {
      toast("Could not duplicate the big event: " + (error?.message || "event not found."), "error");
      return;
    }
    const payload = {
      title: `${data.title || "Big event"} (Copy)`,
      slug: "",
      summary: data.summary || "",
      description: data.description || "",
      eventDate: data.eventDate || "",
      startTime: data.startTime || "",
      endTime: data.endTime || "",
      location: data.location || "",
      meetingPoint: data.meetingPoint || "",
      eventLead: data.eventLead || "",
      contactEmail: data.contactEmail || "",
      status: "Draft",
      visibility: "private",
      publicSummary: data.publicSummary || "",
      logisticsNotes: data.logisticsNotes || "",
      links: Array.isArray(data.links) ? data.links : []
    };
    const items = (data.timeline || []).map(item => ({
      title: item.title,
      details: item.details,
      watchOut: item.watchOut,
      owner: item.owner,
      category: item.category,
      startTime: item.startTime,
      durationMinutes: item.durationMinutes
    }));
    const checklist = (data.checklist || []).map(item => ({
      title: item.title,
      details: item.details,
      watchOut: item.watchOut,
      owner: item.owner,
      category: item.category,
      dueDate: item.dueDate,
      completed: false
    }));
    const result = await supabaseClient.rpc("save_csw_big_event", {
      p_event_id: null,
      p_payload: payload,
      p_items: items,
      p_checklist: checklist
    });
    if (result.error) {
      toast("Could not duplicate the big event: " + result.error.message, "error");
      return;
    }
    toast("Big event duplicated as a private draft.", "success");
    await loadBigEvents();
    if (result.data?.id) openBigEvent(result.data.id);
  }

  async function deleteBigEvent(id) {
    if (!id) return;
    const confirmed = await appConfirm({
      title: "Delete big event?",
      message: "Delete this project, its run sheet, checklist, collaborators, shares, and responses? This cannot be undone.",
      confirmLabel: "Delete project"
    });
    if (!confirmed) return;
    const { error } = await supabaseClient.rpc("delete_csw_big_event", { p_event_id: id });
    if (error) {
      toast("Could not delete the big event: " + error.message, "error");
      return;
    }
    if (window.CswDrafts) CswDrafts.clear("big-event", id);
    closeBigEventEditor();
    toast("Big event project deleted.", "success");
    if (typeof EventPlanner.loadBigEvents === "function") EventPlanner.loadBigEvents();
  }

  async function addCollaborator() {
    const email = document.getElementById("big-event-collaborator-select")?.value || "";
    const eventRole = document.getElementById("big-event-collaborator-role")?.value || "Coach";
    const responsibility = document.getElementById("big-event-collaborator-responsibility")?.value.trim() || "";
    const accessLevel = document.getElementById("big-event-collaborator-access")?.value || "edit";
    if (!plannerState.bigEvent?.id) return;
    if (!email) {
      toast("Choose a registered staff or student account.", "info");
      return;
    }
    const { error } = await supabaseClient.rpc("add_csw_big_event_collaborator", {
      p_event_id: plannerState.bigEvent.id,
      p_email: email,
      p_event_role: eventRole,
      p_responsibility: responsibility,
      p_access_level: accessLevel
    });
    if (error) {
      toast("Could not assign this person: " + error.message, "error");
      return;
    }
    await reloadBigEvent(plannerState.bigEvent.id);
    toast("Event assignment saved.", "success");
  }

  async function updateCollaborator(profileId, field, value) {
    if (!plannerState.bigEvent?.id || !profileId) return;
    const collaborator = (plannerState.bigEvent.collaborators || []).find(item => item.profileId === profileId);
    if (!collaborator) return;
    const payload = {
      p_event_id: plannerState.bigEvent.id,
      p_profile_id: profileId,
      p_event_role: collaborator.eventRole || "Coach",
      p_responsibility: collaborator.responsibility || "",
      p_access_level: collaborator.accessLevel || "edit"
    };
    if (field === "eventRole") payload.p_event_role = value;
    if (field === "responsibility") payload.p_responsibility = value;
    if (field === "accessLevel") payload.p_access_level = value;
    const { error } = await supabaseClient.rpc("update_csw_big_event_collaborator", payload);
    if (error) {
      toast("Could not update this assignment: " + error.message, "error");
      return;
    }
    await reloadBigEvent(plannerState.bigEvent.id);
    toast("Event assignment updated.", "success");
  }

  async function removeCollaborator(profileId) {
    if (!plannerState.bigEvent?.id) return;
    const confirmed = await appConfirm({
      title: "Remove event assignment?",
      message: "This person will lose access to the event plan.",
      confirmLabel: "Remove"
    });
    if (!confirmed) return;
    const { error } = await supabaseClient.rpc("remove_csw_big_event_collaborator", {
      p_event_id: plannerState.bigEvent.id,
      p_profile_id: profileId
    });
    if (error) {
      toast("Could not remove the collaborator: " + error.message, "error");
      return;
    }
    await reloadBigEvent(plannerState.bigEvent.id);
    toast("Collaborator removed.", "success");
  }

  async function shareBigEvent() {
    const event = plannerState.bigEvent;
    if (!event?.id) return;
    const audience = [
      document.getElementById("big-share-coaches")?.checked ? "coaches" : null,
      document.getElementById("big-share-students")?.checked ? "students" : null,
      document.getElementById("big-share-parents")?.checked ? "parents" : null
    ].filter(Boolean);
    if (!audience.length) {
      toast("Choose at least one audience.", "info");
      return;
    }
    if ((audience.includes("students") || audience.includes("parents")) && event.visibility !== "public") {
      toast("Switch the public page to Public and save before sharing with students or parents.", "error");
      return;
    }
    const { data, error } = await supabaseClient.rpc("share_csw_big_event", {
      p_event_id: event.id,
      p_audience: audience
    });
    if (error) {
      toast("Could not share the event: " + error.message, "error");
      return;
    }

    let emailMessage = "Email service is not configured.";
    try {
      const { data: emailData, error: emailError } = await supabaseClient.functions.invoke("big-event-share", {
        body: { event_id: event.id, audience }
      });
      if (emailError) {
        emailMessage = "Email could not be sent: " + emailError.message;
      } else {
        emailMessage = `${Number(emailData?.sent) || 0} email(s) sent.`;
      }
    } catch (emailError) {
      emailMessage = "Email could not be sent: " + (emailError?.message || "service unavailable");
    }

    toast(`In-app notifications: ${Number(data?.total) || 0}. ${emailMessage}`, "success");
    await reloadBigEvent(event.id);
  }

  function exportRsvpsCsv() {
    const rsvps = plannerState.bigEvent?.rsvps || [];
    if (!rsvps.length) {
      toast("There are no responses to export yet.", "info");
      return;
    }
    const rows = [
      ["Name", "Email", "Role", "Response", "Notes", "Submitted"],
      ...rsvps.map(rsvp => [rsvp.name, rsvp.email, rsvp.role, responseLabel(rsvp.response), rsvp.notes, rsvp.createdAt])
    ];
    const csv = rows.map(row => row.map(cell => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `big-event-${plannerState.bigEvent?.slug || "responses"}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  EventPlanner.openBigEvent = openBigEvent;
  EventPlanner.openBigEventFromCard = openBigEventFromCard;
  EventPlanner.closeBigEventEditor = closeBigEventEditor;
  EventPlanner.saveBigEvent = saveBigEvent;
  EventPlanner.deleteBigEvent = deleteBigEvent;
  EventPlanner.duplicateBigEvent = duplicateBigEvent;
  EventPlanner.addCollaborator = addCollaborator;
  EventPlanner.updateCollaborator = updateCollaborator;
  EventPlanner.syncCollaboratorDefaults = syncCollaboratorDefaults;
  EventPlanner.removeCollaborator = removeCollaborator;
  EventPlanner.shareBigEvent = shareBigEvent;
  EventPlanner.addLink = addLink;
  EventPlanner.updateLink = updateLink;
  EventPlanner.removeLink = removeLink;
  EventPlanner.exportRsvpsCsv = exportRsvpsCsv;

  function publicEventUrl(slug) {
    const base = window.location.href.split("#")[0];
    return `${base}#event/${encodeURIComponent(slug)}`;
  }

  function safeLink(value) {
    const url = String(value || "").trim();
    return /^(https?:\/\/|mailto:)/i.test(url) ? url : "";
  }

  function copyCurrentPublicEventLink() {
    if (plannerState.activeSlug) copyPublicLink(plannerState.activeSlug);
  }

  async function copyPublicLink(slug) {
    const url = publicEventUrl(slug);
    try {
      await navigator.clipboard.writeText(url);
      toast("Public event link copied.", "success");
    } catch {
      await appPrompt({
        title: "Copy public event link",
        message: "Automatic copy was blocked. Select and copy the link below.",
        label: "Public link",
        value: url,
        confirmLabel: "Done"
      });
    }
  }

  function openPublicPreview(slug) {
    window.open(publicEventUrl(slug), "_blank", "noopener,noreferrer");
  }

  function publicTimelineHtml(items) {
    if (!items?.length) return `<p class="text-sm text-slate-500">The run sheet has not been published yet.</p>`;
    return `<div class="space-y-3">${items.map((item, index) => `
      <div class="rounded-xl border border-slate-200 bg-white p-4">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-christwood-blue text-white text-xs font-bold">${index + 1}</span>
          <span class="text-sm font-bold text-christwood-blue">${esc(item.startTime ? timeRange(item.startTime, item.durationMinutes) : "Time TBD")}</span>
          ${item.category ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold uppercase text-slate-600">${esc(item.category)}</span>` : ""}
          ${item.owner ? `<span class="text-[11px] text-slate-500">Lead: ${esc(item.owner)}</span>` : ""}
        </div>
        <h3 class="font-display text-lg font-bold text-slate-900 mt-2">${esc(item.title || "Planner point")}</h3>
        ${item.details ? `<p class="text-sm text-slate-600 mt-1 whitespace-pre-line">${esc(item.details)}</p>` : ""}
        ${item.watchOut ? `<p class="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2 mt-2 whitespace-pre-line"><strong>Look out for:</strong> ${esc(item.watchOut)}</p>` : ""}
      </div>`).join("")}</div>`;
  }

  function publicChecklistHtml(items) {
    if (!items?.length) return `<p class="text-sm text-slate-500">No public checklist items.</p>`;
    return `<div class="space-y-2">${items.map(item => `
      <div class="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-3">
        <span class="mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full ${item.completed ? "bg-emerald-600 text-white" : "border border-slate-300 text-transparent"} text-[11px] font-bold">✓</span>
        <div class="min-w-0">
          <div class="text-sm font-semibold ${item.completed ? "line-through text-slate-400" : "text-slate-800"}">${esc(item.title)}</div>
          ${item.details ? `<div class="text-xs text-slate-500 mt-0.5 whitespace-pre-line">${esc(item.details)}</div>` : ""}
          ${item.owner ? `<div class="text-[11px] text-slate-500 mt-1">Owner: ${esc(item.owner)}</div>` : ""}
        </div>
      </div>`).join("")}</div>`;
  }

  function publicLinksHtml(links) {
    const safe = (links || []).map(link => ({ label: link.label || link.url, url: safeLink(link.url) })).filter(link => link.url);
    if (!safe.length) return "";
    return `<div class="flex flex-wrap gap-2">${safe.map(link => `<a href="${esc(link.url)}" target="_blank" rel="noopener noreferrer" class="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-christwood-royal hover:bg-slate-50">${esc(link.label)} ↗</a>`).join("")}</div>`;
  }

  function publicEventContent(event) {
    const details = [
      ["Date", event.eventDate],
      ["Time", [event.startTime, event.endTime].filter(Boolean).join(" – ")],
      ["Venue", event.location],
      ["Meeting point", event.meetingPoint],
      ["Event lead", event.eventLead],
      ["Contact", event.contactEmail]
    ].filter(([, value]) => value);
    return `
      <div class="grid lg:grid-cols-[2fr_1fr] gap-6">
        <div class="space-y-6">
          ${event.publicSummary || event.summary ? `<div class="rounded-2xl border border-slate-200 bg-white p-5"><p class="text-sm text-slate-700 whitespace-pre-line">${esc(event.publicSummary || event.summary)}</p></div>` : ""}
          ${event.description ? `<section class="rounded-2xl border border-slate-200 bg-white p-5"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">About this event</h2><p class="text-sm text-slate-600 mt-2 whitespace-pre-line">${esc(event.description)}</p></section>` : ""}
          <section class="rounded-2xl border border-slate-200 bg-white p-5"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">Run sheet</h2><p class="text-xs text-slate-500 mt-1">Plan for the day. Times may shift; listen for staff announcements.</p><div class="mt-4">${publicTimelineHtml(event.timeline)}</div></section>
          <section class="rounded-2xl border border-slate-200 bg-white p-5"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">Checklist</h2><div class="mt-4">${publicChecklistHtml(event.checklist)}</div></section>
          ${event.logisticsNotes ? `<section class="rounded-2xl border border-slate-200 bg-white p-5"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">Logistics</h2><p class="text-sm text-slate-600 mt-2 whitespace-pre-line">${esc(event.logisticsNotes)}</p></section>` : ""}
          ${publicLinksHtml(event.links) ? `<section class="rounded-2xl border border-slate-200 bg-white p-5"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">Links and documents</h2><div class="mt-3">${publicLinksHtml(event.links)}</div></section>` : ""}
        </div>
        <aside class="space-y-4">
          <section class="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Event information</h2>
            <dl class="mt-3 space-y-2 text-sm">${details.map(([label, value]) => `<div><dt class="text-[10px] font-bold uppercase text-slate-500">${esc(label)}</dt><dd class="text-slate-800 font-semibold">${esc(value)}</dd></div>`).join("")}</dl>
            ${event.canManage ? `<button type="button" onclick="EventPlanner.openBigEvent('${esc(event.id)}')" class="mt-4 w-full px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Edit this project</button>` : ""}
          </section>
          <section class="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">RSVP / volunteer</h2>
            <p class="text-xs text-slate-500 mt-1">${Number(event.rsvpCount) || 0} response(s) so far. Submit again with the same email to update your answer.</p>
            ${event.status === "Cancelled" ? `<p class="text-xs text-rose-700 mt-2">This event has been cancelled.</p>` : `
            <form onsubmit="event.preventDefault(); EventPlanner.submitPublicRsvp(this)" class="mt-3 space-y-2">
              <input name="name" required maxlength="160" placeholder="Your name" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <input name="email" type="email" required maxlength="320" placeholder="Email address" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <select name="role" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"><option value="Student">Student</option><option value="Parent">Parent</option><option value="Coach">Coach</option><option value="Community">Community</option></select>
              <select name="response" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"><option value="attending">Attending</option><option value="maybe">Maybe</option><option value="not_attending">Not attending</option><option value="volunteer">I can volunteer</option></select>
              <textarea name="notes" rows="2" maxlength="2000" placeholder="Notes or volunteer offer" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"></textarea>
              <button type="submit" class="w-full px-3 py-2.5 rounded-xl bg-christwood-blue text-white text-xs font-bold">Send response</button>
            </form>`}
          </section>
        </aside>
      </div>`;
  }

  function readPublicEventsCache() {
    try {
      const raw = localStorage.getItem(PUBLIC_EVENTS_CACHE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed?.events)) {
        plannerState.publicEvents = parsed.events;
        plannerState.publicEventsLoadedAt = Number(parsed.savedAt) || 0;
      }
    } catch {}
    return plannerState.publicEvents;
  }

  function readPublicEventCache(slug) {
    try {
      const raw = localStorage.getItem(`${PUBLIC_EVENT_CACHE_PREFIX}${slug}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function writePublicEventCache(slug, event) {
    if (!slug || !event) return;
    try {
      localStorage.setItem(`${PUBLIC_EVENT_CACHE_PREFIX}${slug}`, JSON.stringify(event));
    } catch {}
  }

  async function loadPublicBigEvents(force = false) {
    if (!supabaseClient) return readPublicEventsCache();
    if (!force && plannerState.publicEvents.length && Date.now() - plannerState.publicEventsLoadedAt < 5 * 60 * 1000) {
      return plannerState.publicEvents;
    }
    const { data, error } = await supabaseClient.rpc("list_public_csw_big_events", { p_days: 14 });
    if (error) {
      console.warn("Could not load public big events:", error.message);
      return readPublicEventsCache();
    }
    plannerState.publicEvents = Array.isArray(data) ? data : [];
    plannerState.publicEventsLoadedAt = Date.now();
    try {
      localStorage.setItem(PUBLIC_EVENTS_CACHE_KEY, JSON.stringify({
        savedAt: plannerState.publicEventsLoadedAt,
        events: plannerState.publicEvents
      }));
    } catch {}
    return plannerState.publicEvents;
  }

  async function openPublicEvent(slug, fromHistory = false) {
    const view = document.getElementById("big-event-view");
    const content = document.getElementById("public-big-event-content");
    if (!view || !content) return;
    content.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading event…</div>`;
    ["public-view", "sport-detail-view", "custom-page-view", "page-editor-view", "big-event-editor-view", "team-chat-view", "student-portal-view", "parent-portal-view", "feature-guide-view", "admin-view"].forEach(id => document.getElementById(id)?.classList.add("hidden"));
    view.classList.remove("hidden");
    let data = null;
    if (supabaseClient) {
      const result = await supabaseClient.rpc("get_public_csw_big_event", { p_slug: slug });
      if (!result.error && result.data) data = result.data;
    }
    if (!data) data = readPublicEventCache(slug);
    if (!data) {
      view.classList.add("hidden");
      if (!fromHistory) history.replaceState(null, "", window.location.pathname + window.location.search);
      toast(supabaseClient ? "That event page is not available." : "You are offline and this event is not saved on this device.", "error");
      switchMainView("public", true);
      return;
    }
    writePublicEventCache(slug, data);
    plannerState.publicOpen = true;
    plannerState.activeSlug = slug;
    if (typeof setPortalDocumentTitle === "function") setPortalDocumentTitle(data.title);
    document.getElementById("public-big-event-kicker").textContent = "Big event";
    document.getElementById("public-big-event-title").textContent = data.title;
    document.getElementById("public-big-event-summary").textContent = data.publicSummary || data.summary || "";
    const meta = [data.eventDate, [data.startTime, data.endTime].filter(Boolean).join(" – "), data.location].filter(Boolean).join(" · ");
    document.getElementById("public-big-event-meta").textContent = meta;
    content.innerHTML = publicEventContent(data);
    if (!fromHistory) history.pushState({ christwoodBigEvent: true, slug }, "", `#event/${encodeURIComponent(slug)}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function syncBigEventWithLocation() {
    const match = window.location.hash.match(/^#event\/([^/]+)$/);
    if (!match) {
      if (plannerState.publicOpen) {
        plannerState.publicOpen = false;
        plannerState.activeSlug = null;
        document.getElementById("big-event-view")?.classList.add("hidden");
        if (document.getElementById("public-view")?.classList.contains("hidden")) switchMainView("public", true);
      }
      return;
    }
    const slug = decodeURIComponent(match[1]);
    if (plannerState.publicOpen && plannerState.activeSlug === slug && !document.getElementById("big-event-view")?.classList.contains("hidden")) return;
    openPublicEvent(slug, true);
  }

  function closePublicEvent() {
    plannerState.publicOpen = false;
    plannerState.activeSlug = null;
    history.replaceState(null, "", window.location.pathname + window.location.search);
    if (typeof setPortalDocumentTitle === "function") setPortalDocumentTitle("");
    switchMainView("public", true);
  }

  function resetPublicState() {
    plannerState.publicOpen = false;
    plannerState.activeSlug = null;
  }

  async function submitPublicRsvp(form) {
    if (!form || !plannerState.activeSlug) return;
    const values = Object.fromEntries(new FormData(form).entries());
    const { error } = await supabaseClient.rpc("submit_csw_big_event_rsvp", {
      p_slug: plannerState.activeSlug,
      p_name: values.name || "",
      p_email: values.email || "",
      p_role: values.role || "",
      p_response: values.response || "attending",
      p_notes: values.notes || ""
    });
    if (error) {
      toast("Could not send your response: " + error.message, "error");
      return;
    }
    toast("Response sent. Thank you!", "success");
    form.reset();
    await openPublicEvent(plannerState.activeSlug, true);
  }

  EventPlanner.publicEventUrl = publicEventUrl;
  EventPlanner.copyPublicLink = copyPublicLink;
  EventPlanner.copyCurrentPublicEventLink = copyCurrentPublicEventLink;
  EventPlanner.openPublicPreview = openPublicPreview;
  EventPlanner.openPublicEvent = openPublicEvent;
  EventPlanner.syncBigEventWithLocation = syncBigEventWithLocation;
  EventPlanner.closePublicEvent = closePublicEvent;
  EventPlanner.resetPublicState = resetPublicState;
  EventPlanner.submitPublicRsvp = submitPublicRsvp;
  EventPlanner.loadPublicBigEvents = loadPublicBigEvents;
  EventPlanner.getPublicBigEvents = () => plannerState.publicEvents;
  EventPlanner.normalizeItems = normalizeItems;

  window.EventPlanner = EventPlanner;
  window.syncBigEventWithLocation = syncBigEventWithLocation;
})();
