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

  const PUBLIC_PAGE_SETTING_OPTIONS = [
    ["summary", "Intro summary", "The short summary shown at the top of the page."],
    ["description", "About this event", "The longer public description."],
    ["goodToKnow", "Good to know", "What to bring, schedule notes, venue notes, map, contacts, and FAQ."],
    ["programs", "Programs / run sheet", "Program cards and the detailed run sheet."],
    ["checklist", "Checklist", "The public checklist section."],
    ["links", "Links & documents", "Public links added to the event."],
    ["team", "Event team", "Staff roles and responsibilities."],
    ["eventInfo", "Event information", "Date, time, venue, meeting point, event lead, and contact."],
    ["tickets", "Ticket link", "The external ticket or RSVP link."],
    ["rsvp", "RSVP form", "Name, email, role, attendance response, and notes."],
    ["volunteer", "Volunteer signup", "Volunteer roles and the “I can volunteer” option."]
  ];
  const DEFAULT_PUBLIC_PAGE_SETTINGS = Object.fromEntries(PUBLIC_PAGE_SETTING_OPTIONS.map(([key]) => [key, true]));

  function normalizePublicPageSettings(value) {
    const source = value && typeof value === "object" ? value : {};
    return Object.fromEntries(PUBLIC_PAGE_SETTING_OPTIONS.map(([key]) => [key, source[key] === undefined ? DEFAULT_PUBLIC_PAGE_SETTINGS[key] : Boolean(source[key])]));
  }

  function readPublicPageSettings(fallback) {
    const base = normalizePublicPageSettings(fallback);
    return Object.fromEntries(PUBLIC_PAGE_SETTING_OPTIONS.map(([key]) => {
      const input = document.getElementById(`big-event-page-${key}`);
      return [key, input ? input.checked : base[key]];
    }));
  }

  let bigEventDraftTimer = null;
  let bigEventDraftDirty = false;
  let bigEventDraftLastSnapshot = "";
  let bigEventServerTimer = null;
  let bigEventServerSaving = false;
  let bigEventStatusTimer = null;

  function setBigEventAutosaveStatus(text, tone = "text-emerald-600") {
    const status = document.getElementById("big-event-editor-autosave-status");
    if (!status) return;
    if (bigEventStatusTimer) window.clearTimeout(bigEventStatusTimer);
    bigEventStatusTimer = null;
    status.textContent = text || "";
    status.className = `ml-2 text-[11px] font-semibold ${tone}`;
    if (/^(Autosave on|Draft auto-saved|Saved )/.test(text || "")) {
      bigEventStatusTimer = window.setTimeout(() => {
        status.textContent = "";
        bigEventStatusTimer = null;
      }, 4500);
    }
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
    if (bigEventDraftTimer) window.clearInterval(bigEventDraftTimer);
    bigEventDraftTimer = null;
    window.CswDrafts.activate("big-event", bigEventDraftId());
    // A pending server save means the user edited while the last save was in flight.
    // Keep that change marked dirty and let the scheduled save run.
    if (bigEventServerTimer) {
      setBigEventAutosaveStatus("Unsaved changes — autosaving…", "text-amber-600");
    } else {
      bigEventDraftLastSnapshot = JSON.stringify(captureBigEventDraft());
      bigEventDraftDirty = false;
      setBigEventAutosaveStatus("Autosave on", "text-slate-500");
    }
    bigEventDraftTimer = window.setInterval(persistBigEventDraft, 1500);
  }

  function stopBigEventAutosave() {
    if (bigEventDraftTimer) window.clearInterval(bigEventDraftTimer);
    if (bigEventServerTimer) window.clearTimeout(bigEventServerTimer);
    bigEventDraftTimer = null;
    bigEventServerTimer = null;
  }

  function scheduleBigEventServerSave() {
    if (plannerState.mode !== "big" || !plannerState.bigEvent || plannerState.bigEvent.canManage === false || !supabaseClient) return;
    if (!plannerState.bigEvent.id && !document.getElementById("big-event-title")?.value.trim()) return;
    window.clearTimeout(bigEventServerTimer);
    bigEventServerTimer = window.setTimeout(() => {
      bigEventServerTimer = null;
      saveBigEvent({ auto: true });
    }, 1400);
  }

  function markBigEventDraftDirty() {
    if (plannerState.mode !== "big" || !plannerState.bigEvent) return;
    bigEventDraftDirty = true;
    setBigEventAutosaveStatus("Unsaved changes — autosaving…", "text-amber-600");
    scheduleBigEventServerSave();
  }

  function syncBigEventFormToState(markDirty = true) {
    if (!plannerState.bigEvent || !bigEventEditorBody()?.querySelector("#big-event-form")) return;
    const { links, ...values } = bigEventFormValues();
    Object.assign(plannerState.bigEvent, values);
    if (markDirty) markBigEventDraftDirty();
  }

  function applyBigEventDraft(draft) {
    const event = draft.event || draft;
    plannerState.bigEvent = clone(event);
    plannerState.bigEvent.sharePolicy = normalizeSharePolicy(plannerState.bigEvent.sharePolicy);
    plannerState.bigEvent.tags = Array.isArray(plannerState.bigEvent.tags) ? plannerState.bigEvent.tags : [];
    plannerState.bigEvent.folder = plannerState.bigEvent.folder || "";
    plannerState.bigEvent.publicSections = plannerState.bigEvent.publicSections && typeof plannerState.bigEvent.publicSections === "object" ? plannerState.bigEvent.publicSections : {};
    plannerState.bigEvent.publicSections.pageSettings = normalizePublicPageSettings(plannerState.bigEvent.publicSections.pageSettings);
    plannerState.bigEvent.volunteerSlots = Array.isArray(plannerState.bigEvent.volunteerSlots) ? plannerState.bigEvent.volunteerSlots : [];
    plannerState.bigEvent.shareLinkExpiresAt = plannerState.bigEvent.shareLinkExpiresAt || "";
    plannerState.bigEvent.shareLinkRevoked = Boolean(plannerState.bigEvent.shareLinkRevoked);
    plannerState.bigEvent.shareLinkViews = Number(plannerState.bigEvent.shareLinkViews) || 0;
    plannerState.bigEvent.reminderSentAt = plannerState.bigEvent.reminderSentAt || "";
    plannerState.timeline = normalizeItems(clone(draft.timeline || event.timeline || []), event.startTime || "09:00");
    plannerState.checklist = clone(draft.checklist || event.checklist || []);
    plannerState.links = clone(draft.links || event.links || []);
  }

  async function mergeBigEventExtras(event) {
    if (!event?.id || !supabaseClient) return event;
    try {
      const { data, error } = await supabaseClient.rpc("get_csw_big_event_extras", { p_event_id: event.id });
      if (error) return event;
      return { ...event, ...(data || {}) };
    } catch {
      return event;
    }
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
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && document.getElementById("big-event-share-modal")?.innerHTML) closeShareSettings();
    });
  }
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("pagehide", persistBigEventDraft);
  }

  let planDraftTimer = null;
  let planDraftDirty = false;
  let planDraftLastSnapshot = "";
  let shareModalCloseTimer = null;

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

  const DEFAULT_TIMELINE_CATEGORIES = ["General", "Setup", "Warm-up", "Competition", "Ceremony", "Logistics", "Communications", "Safety", "Cleanup"];
  const DEFAULT_CHECKLIST_CATEGORIES = ["General", "Logistics", "Volunteers", "Equipment", "Communications", "Safety", "Permissions", "Ceremony", "Competition", "Cleanup"];
  const TEAM_ACCESS_OPTIONS = [
    { value: "overview", label: "Only the coach" },
    { value: "coach_choice", label: "Coach decides" },
    { value: "details", label: "Students can view" }
  ];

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
    bigEventTags: {
      timeline: [...DEFAULT_TIMELINE_CATEGORIES],
      checklist: [...DEFAULT_CHECKLIST_CATEGORIES]
    },
    bigEventTagsLoaded: false,
    customTeamEditorIndex: null,
    openTimelineIndex: null,
    activeProgramId: null,
    timeline: [],
    checklist: [],
    links: [],
    publicOpen: false,
    activeSlug: null,
    activeProgramPublicId: null,
    publicEvent: null,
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
      item.id = item.id || uid();
      item.durationMinutes = duration;
      item.startTime = timeInputValue(cursor);
      item.participants = Array.isArray(item.participants) ? item.participants : [];
      item.notes = typeof item.notes === "string" ? item.notes : "";
      item.publicNotes = typeof item.publicNotes === "string" ? item.publicNotes : "";
      item.shareVisibility = ["inherit", "private", "staff", "public"].includes(item.shareVisibility) ? item.shareVisibility : "inherit";
      item.shareAudience = Array.isArray(item.shareAudience) ? item.shareAudience : [];
      item.sharedAt = item.sharedAt || null;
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
      teamId: "",
      teamName: "",
      startTime,
      durationMinutes: 30,
      participants: [],
      notes: "",
      publicNotes: "",
      shareVisibility: "inherit",
      shareAudience: [],
      sharedAt: null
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

  function cleanCategoryName(value) {
    return String(value || "").replace(/^#+/, "").trim().slice(0, 40);
  }

  function categoryLabel(value) {
    return `#${cleanCategoryName(value)}`;
  }

  function categoryOptions(categories, selected) {
    const selectedName = cleanCategoryName(selected);
    const list = [...new Set([...(categories || []).map(cleanCategoryName), selectedName].filter(Boolean))];
    return list.map(category => `<option value="${esc(category)}" ${category === selectedName ? "selected" : ""}>${esc(categoryLabel(category))}</option>`).join("");
  }

  function customTimelineTeams() {
    const known = new Set((typeof state !== "undefined" && Array.isArray(state.teams) ? state.teams : []).map(team => String(team.id)));
    const seen = new Set();
    return (plannerState.timeline || [])
      .filter(item => item.teamId && !known.has(String(item.teamId)) && item.teamName)
      .filter(item => {
        const id = String(item.teamId);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map(item => ({ id: String(item.teamId), name: item.teamName }));
  }

  function teamOptions(selectedId, selectedName) {
    const teams = (typeof state !== "undefined" && Array.isArray(state.teams) ? state.teams : [])
      .filter(team => team && team.id && team.name)
      .slice()
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const customTeams = customTimelineTeams();
    const knownIds = new Set([...teams.map(team => String(team.id)), ...customTeams.map(team => String(team.id))]);
    const selectedFallback = selectedId && !knownIds.has(String(selectedId))
      ? `<option value="${esc(selectedId)}" selected>${esc(selectedName || selectedId)}</option>`
      : "";
    return `<option value="">Whole school / no sport</option>${selectedFallback}${teams.map(team => `<option value="${esc(team.id)}" ${String(team.id) === String(selectedId) ? "selected" : ""}>${esc(team.name)}${team.season ? ` · ${esc(team.season)}` : ""}</option>`).join("")}${customTeams.length ? `<optgroup label="Custom sport groups">${customTeams.map(team => `<option value="${esc(team.id)}" ${String(team.id) === String(selectedId) ? "selected" : ""}>${esc(team.name)}</option>`).join("")}</optgroup>` : ""}<option value="__custom__">+ Add a new sport group…</option>`;
  }

  function customTeamId(name) {
    const slug = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "group";
    return `custom-${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  function normalizeBigEventTags(payload) {
    return {
      timeline: Array.isArray(payload?.timeline) && payload.timeline.length ? payload.timeline.map(cleanCategoryName).filter(Boolean) : [...DEFAULT_TIMELINE_CATEGORIES],
      checklist: Array.isArray(payload?.checklist) && payload.checklist.length ? payload.checklist.map(cleanCategoryName).filter(Boolean) : [...DEFAULT_CHECKLIST_CATEGORIES]
    };
  }

  async function loadBigEventTags(force = false) {
    if (!supabaseClient || (plannerState.bigEventTagsLoaded && !force)) return;
    try {
      const { data, error } = await supabaseClient.rpc("get_csw_big_event_tags");
      if (error) throw error;
      plannerState.bigEventTags = normalizeBigEventTags(data);
      plannerState.bigEventTagsLoaded = true;
    } catch (error) {
      console.warn("Could not load big event tags; using defaults.", error?.message || error);
    }
  }

  function tagManagerHtml(kind) {
    if (!isAd()) return "";
    const tags = kind === "checklist" ? plannerState.bigEventTags.checklist : plannerState.bigEventTags.timeline;
    return `<details class="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <summary class="cursor-pointer text-[11px] font-bold uppercase tracking-wide text-slate-600">Manage ${kind === "checklist" ? "checklist" : "run-sheet"} tags</summary>
      <div class="mt-3 space-y-2">
        <div class="flex flex-wrap gap-1.5">${tags.map(tag => `<span class="inline-flex items-center gap-1 rounded-full bg-white border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-700">${esc(categoryLabel(tag))}<button type="button" data-tag="${esc(tag)}" onclick="EventPlanner.removeBigEventTagFromButton(this, '${kind}')" class="text-rose-600 hover:text-rose-800" aria-label="Delete ${esc(tag)}">×</button></span>`).join("")}</div>
        <div class="flex flex-wrap gap-2">
          <input id="big-event-tag-input-${kind}" maxlength="40" placeholder="New tag name" onkeydown="if(event.key==='Enter'){event.preventDefault();EventPlanner.addBigEventTag('${kind}')}" class="min-w-0 flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs" />
          <button type="button" onclick="EventPlanner.addBigEventTag('${kind}')" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-xs font-bold">Add tag</button>
        </div>
        <p class="text-[11px] text-slate-500">Tags appear as #labels in the dropdown. Removing a tag does not change items already using it.</p>
      </div>
    </details>`;
  }

  async function saveBigEventTags(kind, tags) {
    if (!isAd() || !supabaseClient) return;
    const clean = [...new Set(tags.map(cleanCategoryName).filter(Boolean))];
    if (!clean.length) {
      toast("Keep at least one tag.", "error");
      return;
    }
    const { data, error } = await supabaseClient.rpc("set_csw_big_event_tags", {
      p_kind: kind,
      p_tags: clean
    });
    if (error) {
      toast("Could not save tags: " + error.message, "error");
      return;
    }
    plannerState.bigEventTags = normalizeBigEventTags(data);
    plannerState.bigEventTagsLoaded = true;
    preserveScroll(renderBigEventModal);
    toast("Tags updated.", "success");
  }

  function addBigEventTag(kind) {
    const input = document.getElementById(`big-event-tag-input-${kind}`);
    const name = cleanCategoryName(input?.value);
    if (!name) {
      toast("Enter a tag name.", "info");
      return;
    }
    const tags = kind === "checklist" ? plannerState.bigEventTags.checklist : plannerState.bigEventTags.timeline;
    if (tags.some(tag => tag.toLowerCase() === name.toLowerCase())) {
      toast("That tag already exists.", "info");
      return;
    }
    saveBigEventTags(kind, [...tags, name]);
  }

  function removeBigEventTag(kind, name) {
    const tags = kind === "checklist" ? plannerState.bigEventTags.checklist : plannerState.bigEventTags.timeline;
    saveBigEventTags(kind, tags.filter(tag => tag !== name));
  }

  function removeBigEventTagFromButton(button, kind) {
    removeBigEventTag(kind, button?.dataset?.tag || "");
  }

  function updateTimelineTeam(index, value) {
    const item = plannerState.timeline[index];
    if (!item) return;
    if (value === "__custom__") {
      plannerState.customTeamEditorIndex = index;
      preserveScroll(renderBigEventModal);
      return;
    }
    const team = (typeof state !== "undefined" && Array.isArray(state.teams) ? state.teams : [])
      .find(entry => String(entry.id) === String(value));
    item.teamId = value;
    item.teamName = team?.name || (customTimelineTeams().find(entry => entry.id === value)?.name || "");
    plannerState.customTeamEditorIndex = null;
    preserveScroll(renderBigEventModal);
  }

  function saveCustomTimelineTeam(index) {
    const item = plannerState.timeline[index];
    if (!item) return;
    const name = String(document.getElementById(`big-event-custom-team-${index}`)?.value || "").trim().slice(0, 160);
    if (!name) {
      toast("Enter a name for the sport group.", "info");
      return;
    }
    item.teamId = customTeamId(name);
    item.teamName = name;
    plannerState.customTeamEditorIndex = null;
    preserveScroll(renderBigEventModal);
    toast("Sport group added.", "success");
  }

  function cancelCustomTimelineTeam() {
    plannerState.customTeamEditorIndex = null;
    preserveScroll(renderBigEventModal);
  }

  function ensureShareSettingsModal() {
    let modal = document.getElementById("big-event-share-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "big-event-share-modal";
      document.body.appendChild(modal);
    }
    return modal;
  }

  function openShareSettings() {
    if (!plannerState.bigEvent) return;
    window.clearTimeout(shareModalCloseTimer);
    syncBigEventFormToState(false);
    const event = plannerState.bigEvent;
    const saved = Boolean(event.id);
    const shareableLink = saved ? publicEventUrl(event.slug) : "";
    const modal = ensureShareSettingsModal();
    modal.innerHTML = `<div class="csw-modal-backdrop fixed inset-0 z-[130] flex items-start justify-center overflow-y-auto bg-slate-900/60 p-3 backdrop-blur-sm sm:items-center sm:p-6" onclick="if(event.target===this) EventPlanner.closeShareSettings()">
      <div id="big-event-share-dialog" role="dialog" aria-modal="true" aria-labelledby="big-event-share-title" tabindex="-1" class="csw-modal-panel my-4 flex max-h-[calc(100vh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl outline-none" onclick="event.stopPropagation()">
        ${shareSettingsContentHtml(event, saved, shareableLink)}
      </div>
    </div>`;
    document.body.classList.add("overflow-hidden");
    updateVisibilityHelp();
    window.setTimeout(() => document.getElementById("big-event-share-dialog")?.focus(), 0);
  }

  function closeShareSettings(immediate = false) {
    const modal = document.getElementById("big-event-share-modal");
    if (!modal?.innerHTML) {
      document.body.classList.remove("overflow-hidden");
      return;
    }
    const backdrop = modal.firstElementChild;
    const dialog = document.getElementById("big-event-share-dialog");
    if (immediate || !backdrop || !dialog) {
      window.clearTimeout(shareModalCloseTimer);
      modal.innerHTML = "";
      document.body.classList.remove("overflow-hidden");
      return;
    }
    backdrop.classList.add("is-closing");
    dialog.classList.add("is-closing");
    window.clearTimeout(shareModalCloseTimer);
    shareModalCloseTimer = window.setTimeout(() => {
      modal.innerHTML = "";
      document.body.classList.remove("overflow-hidden");
    }, 160);
  }

  function scrollToBigEventSection(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    const anchors = {
      "big-event-section-details": "hero",
      "big-event-section-participants": "programs",
      "big-event-section-run-sheet": "programs",
      "big-event-section-checklist": "checklist",
      "big-event-section-team": "team",
      "big-event-section-responses": "rsvp"
    };
    window.LiveEditPreview?.focusAnchor?.(anchors[id]);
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
    if (wasHidden) {
      view?.classList.remove("csw-view-enter");
      void view?.offsetWidth;
      view?.classList.add("csw-view-enter");
      window.setTimeout(() => view?.classList.remove("csw-view-enter"), 400);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function closeBigEventEditor(options = {}) {
    const flush = options.flush !== false;
    const hasTitle = Boolean(document.getElementById("big-event-title")?.value.trim() || plannerState.bigEvent?.title?.trim());
    if (flush && hasTitle && plannerState.mode === "big" && plannerState.bigEvent?.canManage !== false && supabaseClient) {
      const hasPending = bigEventDraftDirty || bigEventServerTimer || bigEventServerSaving;
      if (hasPending) {
        const started = Date.now();
        while (bigEventServerSaving && Date.now() - started < 5000) {
          await new Promise(resolve => window.setTimeout(resolve, 100));
        }
        window.clearTimeout(bigEventServerTimer);
        bigEventServerTimer = null;
        bigEventDraftDirty = true;
        await saveBigEvent({ auto: true });
        persistBigEventDraft();
      }
    }
    closeShareSettings(true);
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
    plannerState.customTeamEditorIndex = null;
    plannerState.openTimelineIndex = null;
    plannerState.activeProgramId = null;
    if (currentSession?.role === "STUDENT") switchMainView("student", true);
    else if (currentSession?.role === "PARENT") switchMainView("parent", true);
    else if (typeof openAdminWorkspace === "function") openAdminWorkspace("bigevents", { preserveScroll: true, switchOptions: { scroll: false } });
    else if (typeof switchMainView === "function") {
      switchMainView("admin", true);
      if (typeof switchAdminTab === "function") switchAdminTab("bigevents", { scroll: false });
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

  function participantKey(person) {
    return String(person?.email || person?.id || person?.name || "").trim().toLowerCase();
  }

  function studentParticipantPool(item) {
    const teamId = String(item?.teamId || "");
    const byKey = new Map();
    const add = person => {
      const key = participantKey(person);
      if (!key || byKey.has(key)) return;
      byKey.set(key, {
        id: person.id || "",
        name: person.name || person.fullName || person.email || "Student",
        email: String(person.email || "").toLowerCase(),
        grade: String(person.grade || ""),
        number: String(person.number || person.jersey || ""),
        teamId: person.teamId || teamId
      });
    };
    const teams = typeof state !== "undefined" && Array.isArray(state.teams) ? state.teams : [];
    teams.forEach(team => {
      if (teamId && String(team.id) !== teamId) return;
      (Array.isArray(team.roster) ? team.roster : []).forEach(player => add({ ...player, teamId: team.id }));
    });
    (typeof state !== "undefined" && Array.isArray(state.studentDirectory) ? state.studentDirectory : []).forEach(student => {
      if (teamId) {
        const teamIds = Array.isArray(student.teamIds) ? student.teamIds.map(String) : [];
        if (!teamIds.includes(teamId)) return;
      }
      add({ ...student, name: student.name || student.fullName });
    });
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  function timelineParticipants(item) {
    return Array.isArray(item?.participants) ? item.participants : [];
  }

  function participantCountText(count) {
    return `${count} student${count === 1 ? "" : "s"}`;
  }

  function timelineParticipantsHtml(item, index) {
    const selected = timelineParticipants(item);
    const selectedKeys = new Set(selected.map(participantKey));
    const options = studentParticipantPool(item);
    const chips = selected.length
      ? `<div class="flex flex-wrap gap-1">${selected.map(person => `<span class="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">${esc(person.name || person.email)}<button type="button" data-participant-key="${esc(participantKey(person))}" onclick="EventPlanner.toggleTimelineParticipant(${index}, this.dataset.participantKey, false)" class="text-sky-700" aria-label="Remove ${esc(person.name || person.email)}">×</button></span>`).join("")}</div>`
      : "";
    const rows = options.map(person => {
      const key = participantKey(person);
      return `<label class="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700">
        <input type="checkbox" data-participant-key="${esc(key)}" ${selectedKeys.has(key) ? "checked" : ""} onchange="EventPlanner.toggleTimelineParticipant(${index}, this.dataset.participantKey, this.checked)" class="mt-0.5 rounded" />
        <span>${esc(person.name)}${person.grade ? ` <span class="font-normal text-slate-500">· Grade ${esc(person.grade)}</span>` : ""}${person.number ? ` <span class="font-normal text-slate-500">· #${esc(person.number)}</span>` : ""}</span>
      </label>`;
    }).join("");
    return `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-[11px] font-bold uppercase text-slate-600">Participating students</div>
          <p class="text-[10px] text-slate-500">Choose from ${esc(item.teamName || "the school roster")}. Selected: <span id="timeline-participant-count-${index}">${participantCountText(selected.length)}</span>.</p>
        </div>
        <div class="flex gap-2">
          <button type="button" onclick="EventPlanner.selectAllTimelineParticipants(${index})" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[10px] font-bold text-slate-700 hover:bg-slate-50">Select all</button>
          <button type="button" onclick="EventPlanner.clearTimelineParticipants(${index})" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[10px] font-bold text-slate-700 hover:bg-slate-50">Clear</button>
        </div>
      </div>
      ${chips}
      ${rows ? `<div class="grid sm:grid-cols-2 gap-1 max-h-52 overflow-y-auto">${rows}</div>` : `<p class="text-[11px] text-amber-800">No student roster found${item.teamId ? " for this sport" : ""}. Add students to the roster first, or choose a sport for this event.</p>`}
    </div>`;
  }

  function bigEventParticipants() {
    return Array.isArray(plannerState.bigEvent?.participants) ? plannerState.bigEvent.participants : [];
  }

  function bigEventParticipantPool() {
    return studentParticipantPool({});
  }

  function bigEventParticipantsHtml() {
    const selected = bigEventParticipants();
    const selectedKeys = new Set(selected.map(participantKey));
    const options = bigEventParticipantPool();
    const chips = selected.length
      ? `<div class="flex flex-wrap gap-1">${selected.map(person => `<span class="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">${esc(person.name || person.email)}<button type="button" data-event-participant-key="${esc(participantKey(person))}" onclick="EventPlanner.toggleBigEventParticipant(this.dataset.eventParticipantKey, false)" class="text-sky-700" aria-label="Remove ${esc(person.name || person.email)}">×</button></span>`).join("")}</div>`
      : "";
    const rows = options.map((person, index) => {
      const key = participantKey(person);
      return `<label class="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700">
        <input id="big-event-participant-${index}" type="checkbox" data-event-participant-key="${esc(key)}" ${selectedKeys.has(key) ? "checked" : ""} onchange="EventPlanner.toggleBigEventParticipant(this.dataset.eventParticipantKey, this.checked)" class="mt-0.5 rounded" />
        <span>${esc(person.name)}${person.grade ? ` <span class="font-normal text-slate-500">· Grade ${esc(person.grade)}</span>` : ""}${person.number ? ` <span class="font-normal text-slate-500">· #${esc(person.number)}</span>` : ""}</span>
      </label>`;
    }).join("");
    return `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-[11px] font-bold uppercase text-slate-600">Participating students</div>
          <p class="text-[10px] text-slate-500">Choose students for this event. Selected: <span id="big-event-participant-count">${participantCountText(selected.length)}</span>. They can be shared the event page from Share settings.</p>
        </div>
        <div class="flex gap-2">
          <button type="button" onclick="EventPlanner.selectAllBigEventParticipants()" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[10px] font-bold text-slate-700 hover:bg-slate-50">Select all</button>
          <button type="button" onclick="EventPlanner.clearBigEventParticipants()" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[10px] font-bold text-slate-700 hover:bg-slate-50">Clear</button>
        </div>
      </div>
      ${chips}
      ${rows ? `<div class="grid sm:grid-cols-2 gap-1 max-h-64 overflow-y-auto">${rows}</div>` : `<p class="text-[11px] text-amber-800">No student roster found yet. Add students to a roster or the student directory first.</p>`}
    </div>`;
  }

  function toggleBigEventParticipant(key, checked) {
    if (!plannerState.bigEvent) return;
    const person = bigEventParticipantPool().find(option => participantKey(option) === String(key));
    if (checked && !person) return;
    const participants = bigEventParticipants().filter(entry => participantKey(entry) !== String(key));
    if (checked) participants.push(person);
    plannerState.bigEvent.participants = participants;
    markBigEventDraftDirty();
    preserveScroll(renderBigEventModal);
  }

  function selectAllBigEventParticipants() {
    if (!plannerState.bigEvent) return;
    plannerState.bigEvent.participants = bigEventParticipantPool();
    markBigEventDraftDirty();
    preserveScroll(renderBigEventModal);
  }

  function clearBigEventParticipants() {
    if (!plannerState.bigEvent) return;
    plannerState.bigEvent.participants = [];
    markBigEventDraftDirty();
    preserveScroll(renderBigEventModal);
  }

  function timelineHtml() {
    return plannerState.mode === "big" ? bigEventTimelineHtml() : regularTimelineHtml();
  }

  function bigEventTimelineHtml() {
    const items = timelineItems();
    if (!items.length) {
      return `<p class="text-xs text-slate-500 rounded-xl border border-dashed border-slate-300 p-4">No programs yet. Add the first program card, name it, and choose its time slot.</p>`;
    }
    return `<div class="grid sm:grid-cols-2 gap-3">${items.map((item, index) => {
      const participants = timelineParticipants(item);
      const preview = String(item.publicNotes || item.details || "").trim();
      const shareTone = item.shareVisibility === "public"
        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
        : item.shareVisibility === "staff"
          ? "border-sky-200 bg-sky-50 text-sky-700"
          : item.shareVisibility === "private"
            ? "border-rose-200 bg-rose-50 text-rose-700"
            : "border-slate-200 bg-slate-50 text-slate-600";
      return `<article class="group flex cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-christwood-blue hover:shadow-md" draggable="true" data-planner-index="${index}" onclick="EventPlanner.openProgramDetail('${esc(item.id)}')">
        <div class="flex items-start justify-between gap-2">
          <div class="flex min-w-0 items-center gap-2">
            <span class="cursor-grab text-slate-400 font-bold active:cursor-grabbing" title="Drag to reorder">⋮⋮</span>
            <span class="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-christwood-blue text-white text-[11px] font-bold">${index + 1}</span>
            <span class="text-[10px] font-bold uppercase tracking-wide text-slate-400">Program ${index + 1}</span>
          </div>
          <span class="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${shareTone}">${esc(programShareLabel(item))}</span>
        </div>
        <h4 class="mt-3 truncate font-display text-lg font-bold leading-tight text-christwood-blue" title="${esc(item.title || `Program ${index + 1}`)}">${esc(item.title || `Program ${index + 1}`)}</h4>
        <p class="mt-1 text-xs font-semibold text-slate-500">${esc(item.startTime ? timeRange(item.startTime, item.durationMinutes) : "Time TBD")}${item.teamName ? ` · ${esc(item.teamName)}` : ""}${item.category ? ` · ${esc(item.category)}` : ""}</p>
        <div class="mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold text-slate-600">
          <span class="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5">${esc(participantCountText(participants.length))}</span>
          ${item.publicNotes ? `<span class="rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-sky-700">Public notes</span>` : ""}
          ${item.notes ? `<span class="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5">Staff notes</span>` : ""}
        </div>
        <p class="mt-2 max-h-8 overflow-hidden text-xs text-slate-500">${preview ? esc(preview.slice(0, 180)) + (preview.length > 180 ? "…" : "") : "No notes yet. Open this program to add students and notes."}</p>
        <div class="mt-auto flex items-center justify-between gap-2 border-t border-slate-100 pt-3" onclick="event.stopPropagation()">
          <div class="flex items-center gap-1">
            <button type="button" onclick="EventPlanner.moveItem('timeline', ${index}, -1)" class="px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50" aria-label="Move up">↑</button>
            <button type="button" onclick="EventPlanner.moveItem('timeline', ${index}, 1)" class="px-2 py-1 rounded-lg border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50" aria-label="Move down">↓</button>
            <button type="button" onclick="EventPlanner.removeItem('timeline', ${index})" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100" aria-label="Remove program">Remove</button>
          </div>
          <button type="button" onclick="EventPlanner.openProgramDetail('${esc(item.id)}')" class="px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-xs font-bold">Open →</button>
        </div>
      </article>`;
    }).join("")}</div>`;
  }

  function regularTimelineHtml() {
    const items = timelineItems();
    if (!items.length) {
      return `<p class="text-xs text-slate-500 rounded-xl border border-dashed border-slate-300 p-4">No events yet. Add the first event, then open it to add participating students and notes.</p>`;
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
        <div class="grid ${plannerState.mode === "big" ? "sm:grid-cols-3" : "sm:grid-cols-2"} gap-2">
          ${plannerState.mode === "big" ? `<div class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Sport / programme
            <select onchange="EventPlanner.updateTimelineTeam(${index}, this.value)" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white">${teamOptions(item.teamId, item.teamName)}</select>
            ${plannerState.customTeamEditorIndex === index ? `<div class="mt-2 flex flex-wrap gap-2">
              <input id="big-event-custom-team-${index}" maxlength="160" placeholder="Name the sport group" onkeydown="if(event.key==='Enter'){event.preventDefault();EventPlanner.saveCustomTimelineTeam(${index})}" class="min-w-0 flex-1 px-3 py-2 rounded-lg border border-sky-300 bg-white text-xs font-normal normal-case" />
              <button type="button" onclick="EventPlanner.saveCustomTimelineTeam(${index})" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-xs font-bold">Add group</button>
              <button type="button" onclick="EventPlanner.cancelCustomTimelineTeam()" class="px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700">Cancel</button>
            </div>` : ""}
          </div>` : ""}
          <label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Lead / owner
            <input value="${esc(item.owner)}" oninput="EventPlanner.updateItem('timeline', ${index}, 'owner', this.value)" placeholder="Optional" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
          </label>
          <label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Category
            <select onchange="EventPlanner.updateItem('timeline', ${index}, 'category', this.value)" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white">${categoryOptions(plannerState.bigEventTags.timeline, item.category || "General")}</select>
          </label>
        </div>
        ${plannerState.mode === "big" ? `<details class="rounded-xl border border-slate-200 bg-slate-50" ${plannerState.openTimelineIndex === index ? "open" : ""} ontoggle="EventPlanner.setTimelineOpen(${index}, this.open)">
          <summary class="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span class="text-[11px] font-bold uppercase text-slate-600">Participating students &amp; notes</span>
            <span class="text-[10px] font-bold text-slate-500"><span id="timeline-participant-summary-${index}">${participantCountText(timelineParticipants(item).length)}</span> · ${item.notes ? "Notes added" : "No notes"}</span>
          </summary>
          <div class="border-t border-slate-200 p-3">${timelineParticipantsHtml(item, index)}</div>
        </details>` : ""}
      </div>
    `).join("");
  }

  function setTimelineOpen(index, open) {
    plannerState.openTimelineIndex = open ? index : (plannerState.openTimelineIndex === index ? null : plannerState.openTimelineIndex);
  }

  function toggleTimelineParticipant(index, key, checked) {
    const item = plannerState.timeline[index];
    if (!item) return;
    const person = studentParticipantPool(item).find(option => participantKey(option) === String(key));
    if (checked && !person) return;
    const participants = timelineParticipants(item).filter(entry => participantKey(entry) !== String(key));
    if (checked) participants.push(person);
    item.participants = participants;
    markBigEventDraftDirty();
    preserveScroll(renderBigEventModal);
  }

  function selectAllTimelineParticipants(index) {
    const item = plannerState.timeline[index];
    if (!item) return;
    item.participants = studentParticipantPool(item);
    markBigEventDraftDirty();
    preserveScroll(renderBigEventModal);
  }

  function clearTimelineParticipants(index) {
    const item = plannerState.timeline[index];
    if (!item) return;
    item.participants = [];
    markBigEventDraftDirty();
    preserveScroll(renderBigEventModal);
  }

  function activeProgram() {
    return (plannerState.timeline || []).find(item => String(item.id) === String(plannerState.activeProgramId)) || null;
  }

  function programIndexById(id) {
    return (plannerState.timeline || []).findIndex(item => String(item.id) === String(id));
  }

  function openProgramDetail(id) {
    const index = programIndexById(id);
    if (index < 0) return;
    syncBigEventFormToState();
    plannerState.activeProgramId = plannerState.timeline[index].id;
    renderBigEventModal(false);
    window.setTimeout(() => bigEventEditorBody()?.scrollIntoView({ behavior: "smooth", block: "start" }), 20);
    window.setTimeout(() => window.LiveEditPreview?.showProgram?.(id), 120);
  }

  function closeProgramDetail() {
    plannerState.activeProgramId = null;
    renderBigEventModal(false);
    window.setTimeout(() => document.getElementById("big-event-section-run-sheet")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
    window.setTimeout(() => window.LiveEditPreview?.clearProgram?.(), 120);
  }

  function updateProgramField(field, value) {
    const item = activeProgram();
    if (!item) return;
    item[field] = value;
    markBigEventDraftDirty();
    if (field === "startTime" || field === "durationMinutes") {
      normalizeItems(plannerState.timeline, plannerState.timeline[0]?.startTime || "09:00");
      preserveScroll(renderBigEventModal);
    }
  }

  function programShareLabel(item) {
    if (item?.shareVisibility === "public") return "Shared publicly";
    if (item?.shareVisibility === "staff") return "Shared with staff";
    if (item?.shareVisibility === "private") return "Shared privately";
    return "Not shared yet";
  }

  function programShareSectionHtml(item, index) {
    const event = plannerState.bigEvent || {};
    const canShare = event.canSharePrograms !== false;
    const adUser = typeof isAd === "function" && isAd();
    const link = event.slug ? programEventUrl(event.slug, item.id) : "";
    const sharedAt = item.sharedAt ? new Date(item.sharedAt).toLocaleString() : "";
    const disabled = !event.id ? "disabled" : "";
    return `<section class="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 class="font-display text-lg font-bold uppercase text-emerald-900">Share this program</h4>
          <p class="text-[11px] text-emerald-800">Send a notification for this program only. The rest of the plan is not included.</p>
        </div>
        <span class="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold uppercase text-emerald-800">${esc(programShareLabel(item))}</span>
      </div>
      ${!event.id ? `<p class="rounded-lg bg-white px-3 py-2 text-[11px] font-semibold text-amber-800">Save the event before sharing this program.</p>` : ""}
      ${canShare ? `<div class="grid sm:grid-cols-2 gap-2">
        <label class="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"><input id="program-share-coaches-${index}" type="checkbox" checked ${disabled} /> Assigned coaches &amp; ADs</label>
        <label class="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"><input id="program-share-students-${index}" type="checkbox" ${disabled} /> Participating students</label>
        <label class="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"><input id="program-share-students-all-${index}" type="checkbox" ${adUser ? "" : "disabled"} ${disabled} /> Every student <span class="text-[10px] font-normal text-slate-500">(public page)</span></label>
        <label class="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-slate-700"><input id="program-share-parents-${index}" type="checkbox" ${adUser ? "" : "disabled"} ${disabled} /> All parents <span class="text-[10px] font-normal text-slate-500">(public page)</span></label>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" onclick="EventPlanner.shareProgram('${esc(item.id)}')" ${disabled} class="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50">Share program</button>
        ${link ? `<button type="button" onclick="EventPlanner.copyProgramLink('${esc(item.id)}')" class="px-3 py-2 rounded-xl border border-emerald-300 bg-white text-xs font-bold text-emerald-800 hover:bg-emerald-100">Copy program link</button>` : ""}
        ${!adUser ? `<span class="text-[11px] font-semibold text-emerald-800">Only an AD can share with every student or all parents.</span>` : ""}
      </div>
      ${sharedAt ? `<p class="text-[11px] text-emerald-800">Last shared ${esc(sharedAt)}.</p>` : ""}
      ${link ? `<div class="break-all rounded-lg bg-white px-3 py-2 text-[11px] font-semibold text-emerald-900">${esc(link)}</div>` : ""}` : `<p class="rounded-lg bg-white px-3 py-2 text-[11px] font-semibold text-amber-800">Your AD has not allowed program sharing. Ask the AD to change the sharing controls.</p>`}
    </section>`;
  }

  function programTeamFieldHtml(item, index) {
    return `<label class="block text-[10px] font-bold uppercase tracking-wide text-slate-500">Sport / programme
      <select id="big-event-program-team" onchange="EventPlanner.updateTimelineTeam(${index}, this.value)" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white">${teamOptions(item.teamId, item.teamName)}</select>
      ${plannerState.customTeamEditorIndex === index ? `<div class="mt-2 flex flex-wrap gap-2">
        <input id="big-event-custom-team-${index}" maxlength="160" placeholder="Name the sport group" onkeydown="if(event.key==='Enter'){event.preventDefault();EventPlanner.saveCustomTimelineTeam(${index})}" class="min-w-0 flex-1 px-3 py-2 rounded-lg border border-sky-300 bg-white text-xs font-normal normal-case" />
        <button type="button" onclick="EventPlanner.saveCustomTimelineTeam(${index})" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-xs font-bold">Add group</button>
        <button type="button" onclick="EventPlanner.cancelCustomTimelineTeam()" class="px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700">Cancel</button>
      </div>` : ""}
    </label>`;
  }

  function programDetailHtml(item, index) {
    return `<div class="space-y-4" data-live-anchor="program-${esc(item.id)}">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onclick="EventPlanner.closeProgramDetail()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">← Back to run sheet</button>
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="EventPlanner.printProgram('${esc(item.id)}')" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Print program</button>
        </div>
      </div>
      <section class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p class="text-[10px] font-bold uppercase tracking-wide text-slate-500">Program</p>
            <h3 class="font-display text-2xl font-bold text-christwood-blue">${esc(item.title || "Untitled program")}</h3>
            <p class="text-[11px] font-semibold text-slate-500">${esc(timeRange(item.startTime, item.durationMinutes) || "Time TBD")}${item.teamName ? ` · ${esc(item.teamName)}` : ""}${item.category ? ` · ${esc(item.category)}` : ""}</p>
          </div>
          <span class="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold uppercase text-slate-600">${esc(programShareLabel(item))}</span>
        </div>
        <div class="grid sm:grid-cols-2 gap-3">
          <label class="block text-xs font-bold uppercase text-slate-600">Program name
            <input id="big-event-program-title" value="${esc(item.title)}" oninput="EventPlanner.updateProgramField('title', this.value)" placeholder="Program name" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
          </label>
          ${programTeamFieldHtml(item, index)}
          <label class="block text-xs font-bold uppercase text-slate-600">Start time
            <input id="big-event-program-start" type="time" value="${esc(item.startTime)}" onchange="EventPlanner.updateProgramField('startTime', this.value)" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
          </label>
          <label class="block text-xs font-bold uppercase text-slate-600">Duration (minutes)
            <input id="big-event-program-duration" type="number" min="1" max="1440" value="${Number(item.durationMinutes) || 30}" onchange="EventPlanner.updateProgramField('durationMinutes', this.value)" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
          </label>
          <label class="block text-xs font-bold uppercase text-slate-600">Lead / owner
            <input id="big-event-program-owner" value="${esc(item.owner)}" oninput="EventPlanner.updateProgramField('owner', this.value)" placeholder="Optional" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
          </label>
          <label class="block text-xs font-bold uppercase text-slate-600">Category
            <select id="big-event-program-category" onchange="EventPlanner.updateProgramField('category', this.value)" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case bg-white">${categoryOptions(plannerState.bigEventTags.timeline, item.category || "General")}</select>
          </label>
        </div>
      </section>
      <section class="rounded-xl border border-slate-200 p-4 space-y-3">
        <div>
          <h4 class="font-display text-lg font-bold uppercase text-christwood-blue">Participating students</h4>
          <p class="text-[11px] text-slate-500">Only these students appear on this program's public notes and program shares.</p>
        </div>
        ${timelineParticipantsHtml(item, index)}
      </section>
      <section class="rounded-xl border border-slate-200 p-4 space-y-3" data-live-anchor="program-${esc(item.id)}-notes">
        <div>
          <h4 class="font-display text-lg font-bold uppercase text-christwood-blue">Notes</h4>
          <p class="text-[11px] text-slate-500">Public notes are shown on the public event page and in program shares. Private notes stay with staff.</p>
        </div>
        <label class="block text-xs font-bold uppercase text-slate-600">Public notes
          <textarea id="big-event-program-public-notes" rows="3" maxlength="4000" oninput="EventPlanner.updateProgramField('publicNotes', this.value)" placeholder="What students, parents, and shared viewers should know about this program." class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case">${esc(item.publicNotes || "")}</textarea>
        </label>
        <label class="block text-xs font-bold uppercase text-slate-600">Private notes (staff only)
          <textarea id="big-event-program-notes" rows="3" maxlength="4000" oninput="EventPlanner.updateProgramField('notes', this.value)" placeholder="Pickup details, equipment, instructions, or anything the team needs to know." class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case">${esc(item.notes || "")}</textarea>
        </label>
        <div class="grid sm:grid-cols-2 gap-3">
          <label class="block text-xs font-bold uppercase text-slate-600">Details and instructions
            <textarea id="big-event-program-details" rows="3" oninput="EventPlanner.updateProgramField('details', this.value)" placeholder="Format, rules, equipment, meeting point" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case">${esc(item.details || "")}</textarea>
          </label>
          <label class="block text-xs font-bold uppercase text-slate-600">What to look out for
            <textarea id="big-event-program-watch-out" rows="3" oninput="EventPlanner.updateProgramField('watchOut', this.value)" placeholder="Safety, timing, or logistics risks" class="mt-1 w-full px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-sm font-normal normal-case">${esc(item.watchOut || "")}</textarea>
          </label>
        </div>
      </section>
      ${programShareSectionHtml(item, index)}
      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
        <button type="button" onclick="EventPlanner.closeProgramDetail()" class="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">← Back to run sheet</button>
        <button type="button" onclick="EventPlanner.removeProgram('${esc(item.id)}')" class="px-4 py-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100">Remove program</button>
      </div>
    </div>`;
  }

  async function shareProgram(itemId) {
    const event = plannerState.bigEvent;
    if (!event?.id) {
      toast("Save the event before sharing this program.", "info");
      return;
    }
    if (event.canSharePrograms === false) {
      toast("Your AD has not allowed program sharing.", "error");
      return;
    }
    const index = programIndexById(itemId);
    const audience = [
      document.getElementById(`program-share-coaches-${index}`)?.checked ? "coaches" : null,
      document.getElementById(`program-share-students-${index}`)?.checked ? "students" : null,
      document.getElementById(`program-share-students-all-${index}`)?.checked ? "students_all" : null,
      document.getElementById(`program-share-parents-${index}`)?.checked ? "parents" : null
    ].filter(Boolean);
    if (!audience.length) {
      toast("Choose at least one audience.", "info");
      return;
    }
    if (!isAd() && (audience.includes("parents") || audience.includes("students_all"))) {
      toast("Only an Athletic Director can share with every student or all parents.", "error");
      return;
    }
    if ((audience.includes("parents") || audience.includes("students_all")) && event.visibility !== "public") {
      toast("Switch who can view this plan to Public and save before sharing with every student or parent.", "error");
      return;
    }
    if (bigEventDraftDirty) {
      await saveBigEvent();
      if (bigEventDraftDirty) return;
    }
    const { data, error } = await supabaseClient.rpc("share_csw_big_event_item", {
      p_event_id: event.id,
      p_item_id: itemId,
      p_audience: audience
    });
    if (error) {
      toast("Could not share this program: " + error.message, "error");
      return;
    }
    toast(`Program shared. In-app notifications: ${Number(data?.total) || 0}.`, "success");
    await reloadBigEvent(event.id);
  }

  async function copyProgramLink(itemId) {
    const event = plannerState.bigEvent;
    if (!event?.slug) {
      toast("Save the event before copying a program link.", "info");
      return;
    }
    const url = programEventUrl(event.slug, itemId);
    try {
      await navigator.clipboard.writeText(url);
      toast("Program link copied.", "success");
    } catch {
      await appPrompt({
        title: "Copy program link",
        message: "Automatic copy was blocked. Select and copy the link below.",
        label: "Program link",
        value: url,
        confirmLabel: "Done"
      });
    }
  }

  async function removeProgram(itemId) {
    const index = programIndexById(itemId);
    if (index < 0) return;
    const item = plannerState.timeline[index];
    const confirmed = await appConfirm({
      title: "Remove program?",
      message: `Remove "${item.title || "this program"}" from the run sheet?`,
      confirmLabel: "Remove program"
    });
    if (!confirmed) return;
    plannerState.activeProgramId = null;
    removeItem("timeline", index);
  }

  function printProgram(itemId) {
    const item = (plannerState.timeline || []).find(entry => String(entry.id) === String(itemId));
    if (!item) return;
    const win = window.open("", "_blank");
    if (!win) {
      toast("Allow popups to print this program.", "error");
      return;
    }
    const event = plannerState.bigEvent || {};
    const participants = timelineParticipants(item).map(person => person.name || person.email).filter(Boolean).join(", ");
    win.document.write(`<!doctype html><html><head><title>${esc(item.title || "Program")}</title>
      <style>body{font-family:Arial,sans-serif;margin:32px;color:#0f172a}h1{font-size:22px;margin:0 0 4px}h2{font-size:14px;color:#475569;margin:0 0 20px}h3{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#475569;margin:18px 0 6px}p{font-size:12px;line-height:1.5;white-space:pre-line}@media print{body{margin:12mm}}</style>
      </head><body><h1>${esc(item.title || "Program")}</h1><h2>${esc(event.title || "Christwood Athletics")} · ${esc(timeRange(item.startTime, item.durationMinutes) || "Time TBD")}</h2>
      <h3>Participants</h3><p>${esc(participants || "No participants selected.")}</p>
      <h3>Public notes</h3><p>${esc(item.publicNotes || "None.")}</p>
      <h3>Private notes</h3><p>${esc(item.notes || "None.")}</p>
      <h3>Details</h3><p>${esc(item.details || "None.")}</p>
      <h3>Look out for</h3><p>${esc(item.watchOut || "None.")}</p>
      </body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  async function saveSharePolicy() {
    const event = plannerState.bigEvent;
    if (!event?.id || !isAd()) return;
    const policy = normalizeSharePolicy({
      fullPlan: document.getElementById("big-share-policy-full")?.value,
      programs: document.getElementById("big-share-policy-programs")?.value,
      lock: document.getElementById("big-share-policy-lock")?.checked
    });
    const { data, error } = await supabaseClient.rpc("set_csw_big_event_share_policy", {
      p_event_id: event.id,
      p_policy: policy
    });
    if (error) {
      toast("Could not save sharing controls: " + error.message, "error");
      return;
    }
    plannerState.bigEvent.sharePolicy = normalizeSharePolicy(data);
    plannerState.bigEvent.canShareFullPlan = true;
    plannerState.bigEvent.canSharePrograms = true;
    await reloadBigEvent(event.id);
    openShareSettings();
    toast("Sharing controls saved.", "success");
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
          <select onchange="EventPlanner.updateChecklist(${index}, 'category', this.value)" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white">${categoryOptions(plannerState.bigEventTags.checklist, item.category || "General")}</select>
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
      const item = defaultTimelineItem(start);
      if (plannerState.mode === "big") item.title = `Program ${list.length + 1}`;
      list.push(item);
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
    if (listKey === "timeline" && field === "teamId") {
      const team = (typeof state !== "undefined" && Array.isArray(state.teams) ? state.teams : [])
        .find(item => String(item.id) === String(value));
      list[index].teamName = team?.name || "";
    }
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
    const timeline = (plannerState.timeline || []).map(item => {
      const participants = timelineParticipants(item).map(person => person.name || person.email).filter(Boolean).join(", ");
      const details = [item.details, item.notes ? `Notes: ${item.notes}` : ""].filter(Boolean).join(" — ");
      return `<tr><td>${esc(item.startTime || "")}</td><td>${esc(item.teamName || "Whole school")}</td><td>${esc(item.title || "")}</td><td>${esc(item.owner || "")}</td><td>${esc(participants || "—")}</td><td>${esc(details || "")}</td></tr>`;
    }).join("");
    const checklist = (plannerState.checklist || []).map(item => `<tr><td>${item.completed ? "✓" : ""}</td><td>${esc(item.title || "")}</td><td>${esc(item.owner || "")}</td><td>${esc(item.dueDate || "")}</td><td>${esc(item.details || "")}</td></tr>`).join("");
    const volunteers = (event.rsvps || []).filter(rsvp => rsvp.response === "volunteer" || rsvp.role === "Parent").map(rsvp => `<tr><td>${esc(rsvp.name || "")}</td><td>${esc(rsvp.email || "")}</td><td>${esc(rsvp.role || "")}</td><td>${esc(rsvp.response || "")}</td><td>${esc(rsvp.notes || "")}</td></tr>`).join("");
    const win = window.open("", "_blank");
    if (!win) return toast("Allow popups to print the event packet.", "error");
    win.document.write(`<!doctype html><html><head><title>${esc(title)}</title>
      <style>body{font-family:Arial,sans-serif;margin:32px;color:#0f172a}h1{font-size:24px;margin:0 0 4px}h2{font-size:14px;color:#475569;margin:18px 0 8px;text-transform:uppercase;letter-spacing:.06em}table{width:100%;border-collapse:collapse;margin-bottom:18px}th,td{border:1px solid #cbd5e1;padding:7px;text-align:left;font-size:11px;vertical-align:top}th{background:#f1f5f9;text-transform:uppercase;font-size:9px;letter-spacing:.04em}@media print{body{margin:12mm}}</style>
      </head><body><h1>${esc(title)}</h1>
      <p>${esc(event.eventDate || "")}${event.startTime ? ` · ${esc(event.startTime)}` : ""}${event.endTime ? `–${esc(event.endTime)}` : ""}${event.location ? ` · ${esc(event.location)}` : ""}</p>
      <p>Lead: ${esc(event.eventLead || "TBD")} · Contact: ${esc(event.contactEmail || "TBD")}</p>
      <h2>Programs &amp; run sheet</h2><table><thead><tr><th>Start</th><th>Sport / programme</th><th>Program</th><th>Owner</th><th>Participants</th><th>Details / notes</th></tr></thead><tbody>${timeline || "<tr><td colspan=6>No programs yet.</td></tr>"}</tbody></table>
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
  let bigEventFilters = { query: "", status: "", visibility: "", folder: "", tag: "", view: "all" };
  const selectedBigEventIds = new Set();

  function filteredBigEvents() {
    const query = bigEventFilters.query.trim().toLowerCase();
    let rows = bigEventsCache.slice();
    if (bigEventFilters.view === "week") {
      rows = rows.filter(event => {
        const days = daysUntilDate(event.eventDate);
        return days !== null && days >= 0 && days <= 7;
      });
    } else if (bigEventFilters.view === "drafts") {
      rows = rows.filter(event => (event.status || "Draft") === "Draft");
    } else if (bigEventFilters.view === "public") {
      rows = rows.filter(event => event.visibility === "public");
    } else if (bigEventFilters.view === "mine") {
      rows = rows.filter(event => Boolean(event.myEventRole || event.myAccessLevel));
    }
    if (bigEventFilters.status) rows = rows.filter(event => (event.status || "Draft") === bigEventFilters.status);
    if (bigEventFilters.visibility) rows = rows.filter(event => (event.visibility || "private") === bigEventFilters.visibility);
    if (bigEventFilters.folder) rows = rows.filter(event => (event.folder || "") === bigEventFilters.folder);
    if (bigEventFilters.tag) rows = rows.filter(event => (event.tags || []).includes(bigEventFilters.tag));
    if (query) {
      rows = rows.filter(event => `${event.title || ""} ${event.summary || ""} ${event.location || ""} ${event.folder || ""} ${(event.tags || []).join(" ")} ${event.status || ""}`.toLowerCase().includes(query));
    }
    return rows;
  }

  function bigEventSelectOptions(values, selected, placeholder) {
    return `<option value="">${esc(placeholder)}</option>${values.map(value => `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(value)}</option>`).join("")}`;
  }

  function refreshBigEventFilterOptions() {
    const folders = [...new Set(bigEventsCache.map(event => event.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const tags = [...new Set(bigEventsCache.flatMap(event => Array.isArray(event.tags) ? event.tags : []))].sort((a, b) => a.localeCompare(b));
    const folderSelect = document.getElementById("big-event-filter-folder");
    const tagSelect = document.getElementById("big-event-filter-tag");
    if (folderSelect) folderSelect.innerHTML = bigEventSelectOptions(folders, bigEventFilters.folder, "All folders");
    if (tagSelect) tagSelect.innerHTML = bigEventSelectOptions(tags, bigEventFilters.tag, "All tags");
  }

  function updateBigEventViewButtons() {
    document.querySelectorAll("[data-big-event-view]").forEach(button => {
      const active = button.dataset.bigEventView === bigEventFilters.view;
      button.className = `px-3 py-1.5 rounded-lg border text-[11px] font-bold ${active ? "border-christwood-blue bg-christwood-blue text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`;
    });
  }

  function renderBigEventList() {
    const target = document.getElementById("big-events-list");
    if (!target) return;
    const rows = filteredBigEvents();
    const summary = document.getElementById("big-event-filter-summary");
    if (summary) summary.textContent = `${rows.length} of ${bigEventsCache.length} event${bigEventsCache.length === 1 ? "" : "s"} shown${selectedBigEventIds.size ? ` · ${selectedBigEventIds.size} selected` : ""}`;
    const bulkBar = isAd() && rows.length ? `<div class="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
      <label class="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600"><input type="checkbox" ${rows.every(event => selectedBigEventIds.has(event.id)) ? "checked" : ""} onchange="EventPlanner.selectAllBigEvents(this.checked)" class="rounded border-slate-300" /> Select all shown</label>
      <span class="text-[11px] font-semibold text-slate-500">${selectedBigEventIds.size} selected</span>
      <div class="flex flex-wrap gap-1.5 ml-auto">
        <button type="button" onclick="EventPlanner.bulkUpdateBigEvents({visibility:'public'})" class="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold">Make public</button>
        <button type="button" onclick="EventPlanner.bulkUpdateBigEvents({visibility:'private'})" class="px-2.5 py-1.5 rounded-lg bg-slate-50 text-slate-700 border border-slate-200 text-[11px] font-bold">Make private</button>
        <button type="button" onclick="EventPlanner.bulkUpdateBigEvents({status:'Complete'})" class="px-2.5 py-1.5 rounded-lg bg-violet-50 text-violet-800 border border-violet-200 text-[11px] font-bold">Mark complete</button>
        <button type="button" onclick="EventPlanner.bulkAddTag()" class="px-2.5 py-1.5 rounded-lg bg-sky-50 text-christwood-blue border border-sky-200 text-[11px] font-bold">Add tag</button>
        <button type="button" onclick="EventPlanner.bulkMoveFolder()" class="px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">Move folder</button>
      </div>
    </div>` : "";
    target.innerHTML = bulkBar + (rows.length
      ? `<div class="grid lg:grid-cols-2 gap-4">${rows.map(bigEventCard).join("")}</div>`
      : `<div class="rounded-2xl border border-dashed border-slate-300 p-8 text-center"><p class="font-semibold text-slate-700">No events match these filters.</p><p class="text-xs text-slate-500 mt-1">Clear the filters or choose another saved view.</p><button type="button" onclick="EventPlanner.clearBigEventFilters()" class="mt-3 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700">Clear filters</button></div>`);
  }

  function setBigEventFilters(patch = {}) {
    bigEventFilters = { ...bigEventFilters, ...patch };
    renderBigEventList();
  }

  function setBigEventView(view) {
    bigEventFilters.view = ["all", "week", "drafts", "public", "mine"].includes(view) ? view : "all";
    updateBigEventViewButtons();
    renderBigEventList();
  }

  function clearBigEventFilters() {
    bigEventFilters = { query: "", status: "", visibility: "", folder: "", tag: "", view: "all" };
    ["big-event-filter-query", "big-event-filter-status", "big-event-filter-visibility", "big-event-filter-folder", "big-event-filter-tag"].forEach(id => {
      const element = document.getElementById(id);
      if (element) element.value = "";
    });
    updateBigEventViewButtons();
    renderBigEventList();
  }

  function toggleBigEventSelection(id, checked) {
    if (checked) selectedBigEventIds.add(id);
    else selectedBigEventIds.delete(id);
    renderBigEventList();
  }

  function selectAllBigEvents(checked) {
    const rows = filteredBigEvents();
    rows.forEach(event => checked ? selectedBigEventIds.add(event.id) : selectedBigEventIds.delete(event.id));
    renderBigEventList();
  }

  async function bulkUpdateBigEvents(patch) {
    if (!isAd() || !supabaseClient) return;
    if (!selectedBigEventIds.size) {
      toast("Select at least one event first.", "info");
      return;
    }
    const { data, error } = await supabaseClient.rpc("bulk_update_csw_big_events", {
      p_ids: [...selectedBigEventIds],
      p_status: patch.status || null,
      p_visibility: patch.visibility || null
    });
    if (error) {
      toast("Could not update the selected events: " + error.message, "error");
      return;
    }
    toast(`${Number(data?.updated) || selectedBigEventIds.size} event${(Number(data?.updated) || selectedBigEventIds.size) === 1 ? "" : "s"} updated.`, "success");
    selectedBigEventIds.clear();
    await loadBigEvents();
  }

  async function bulkAddTag() {
    if (!isAd() || !supabaseClient) return;
    if (!selectedBigEventIds.size) {
      toast("Select at least one event first.", "info");
      return;
    }
    const tag = await appPrompt({ title: "Add tag", label: "Tag name", placeholder: "e.g., house-event", required: true, confirmLabel: "Add tag" });
    if (!tag || !tag.trim()) return;
    let updated = 0;
    for (const id of selectedBigEventIds) {
      const event = bigEventsCache.find(item => item.id === id);
      if (!event) continue;
      const tags = [...new Set([...(event.tags || []), tag.trim().slice(0, 40)])];
      const { error } = await supabaseClient.rpc("save_csw_big_event_extras", { p_event_id: id, p_patch: { tags } });
      if (!error) updated += 1;
    }
    toast(`Tag added to ${updated} event${updated === 1 ? "" : "s"}.`, "success");
    selectedBigEventIds.clear();
    await loadBigEvents();
  }

  async function bulkMoveFolder() {
    if (!isAd() || !supabaseClient) return;
    if (!selectedBigEventIds.size) {
      toast("Select at least one event first.", "info");
      return;
    }
    const folder = await appPrompt({ title: "Move to folder", label: "Folder name", placeholder: "e.g., Sports Day", required: true, confirmLabel: "Move events" });
    if (folder === null || folder === undefined) return;
    let updated = 0;
    for (const id of selectedBigEventIds) {
      const { error } = await supabaseClient.rpc("save_csw_big_event_extras", { p_event_id: id, p_patch: { folder: String(folder).trim().slice(0, 80) } });
      if (!error) updated += 1;
    }
    toast(`${updated} event${updated === 1 ? "" : "s"} moved.`, "success");
    selectedBigEventIds.clear();
    await loadBigEvents();
  }

  async function loadBigEvents() {
    const target = document.getElementById("big-events-list");
    if (!target) return;
    if (!supabaseClient || !currentSession) {
      target.innerHTML = `<p class="text-sm text-slate-500">Sign in as staff to manage events.</p>`;
      return;
    }
    const { data, error } = await supabaseClient.rpc("list_csw_big_events");
    if (error) {
      target.innerHTML = `<p class="text-sm text-rose-600">Could not load events: ${esc(error.message)}</p>`;
      return;
    }
    bigEventsCache = data || [];
    for (const id of [...selectedBigEventIds]) {
      if (!bigEventsCache.some(event => event.id === id)) selectedBigEventIds.delete(id);
    }
    refreshBigEventFilterOptions();
    renderBigEventList();
  }

  async function renderAdminPanel() {
    const panel = document.getElementById("admin-panel-bigevents");
    if (!panel) return;
    panel.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
        <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <span class="text-xs font-bold uppercase tracking-widest text-christwood-royal">Event workspaces</span>
            <h2 class="font-display text-xl font-bold text-christwood-blue uppercase mt-1">Events</h2>
            <p class="text-xs text-slate-500 mt-1 max-w-3xl">Create an event card, give it a time slot, then open it to choose students, add public and private notes, share it with specific people, build a run sheet, and track tasks and responses.</p>
          </div>
          ${isAd() ? `<div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="EventPlanner.openBigEvent()" class="px-4 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">+ Create Event</button>
            ${EventPlanner.getTemplates().map(template => `<button type="button" onclick="EventPlanner.openBigEventFromTemplate('${template.key}')" title="${esc(template.description)}" class="px-3 py-2.5 rounded-xl bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-50">${esc(template.label)}</button>`).join("")}
          </div>` : ""}
        </div>
        <div class="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-3">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="px-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Saved views</span>
            ${[["all", "All"], ["week", "This week"], ["drafts", "Drafts"], ["public", "Public"], ["mine", "My events"]].map(([view, label]) => `<button type="button" data-big-event-view="${view}" onclick="EventPlanner.setBigEventView('${view}')" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50">${label}</button>`).join("")}
          </div>
          <div class="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <input id="big-event-filter-query" type="search" placeholder="Search events, tags, folders…" oninput="EventPlanner.setBigEventFilters({query:this.value})" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs" />
            <select id="big-event-filter-status" onchange="EventPlanner.setBigEventFilters({status:this.value})" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"><option value="">All statuses</option>${["Draft", "Planning", "Ready", "Live", "Complete", "Cancelled"].map(status => `<option value="${status}">${status}</option>`).join("")}</select>
            <select id="big-event-filter-visibility" onchange="EventPlanner.setBigEventFilters({visibility:this.value})" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"><option value="">All visibility</option><option value="private">Private</option><option value="staff">Staff</option><option value="public">Public</option></select>
            <select id="big-event-filter-folder" onchange="EventPlanner.setBigEventFilters({folder:this.value})" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"><option value="">All folders</option></select>
            <select id="big-event-filter-tag" onchange="EventPlanner.setBigEventFilters({tag:this.value})" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"><option value="">All tags</option></select>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p id="big-event-filter-summary" class="text-[11px] font-semibold text-slate-500"></p>
            <button type="button" onclick="EventPlanner.clearBigEventFilters()" class="text-[11px] font-bold text-christwood-royal hover:underline">Clear filters</button>
          </div>
        </div>
      </div>
      <div id="big-events-list" class="mt-4"><p class="text-sm text-slate-500">Loading events…</p></div>`;
    updateBigEventViewButtons();
    await loadBigEvents();
  }

  EventPlanner.renderAdminPanel = renderAdminPanel;
  EventPlanner.loadBigEvents = loadBigEvents;
  EventPlanner.setBigEventFilters = setBigEventFilters;
  EventPlanner.setBigEventView = setBigEventView;
  EventPlanner.clearBigEventFilters = clearBigEventFilters;
  EventPlanner.toggleBigEventSelection = toggleBigEventSelection;
  EventPlanner.selectAllBigEvents = selectAllBigEvents;
  EventPlanner.bulkUpdateBigEvents = bulkUpdateBigEvents;
  EventPlanner.bulkAddTag = bulkAddTag;
  EventPlanner.bulkMoveFolder = bulkMoveFolder;
  EventPlanner.getBigEvents = () => bigEventsCache.slice();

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

  function visibilityInfo(visibility) {
    if (visibility === "public") {
      return {
        label: "Public page",
        badge: "bg-emerald-50 text-emerald-700",
        detail: "Anyone with the link can view the plan and submit an RSVP."
      };
    }
    if (visibility === "staff") {
      return {
        label: "All staff",
        badge: "bg-sky-50 text-sky-700",
        detail: "Every AD and coach account can view this plan. Only assigned people with edit access can change it."
      };
    }
    return {
      label: "Private",
      badge: "bg-slate-100 text-slate-600",
      detail: "Only the Athletic Director and people assigned to this event can open it."
    };
  }

  function todayIso() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }

  function daysUntilDate(dateValue) {
    const match = String(dateValue || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const target = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  }

  function durationLabel(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    if (!total) return "0m";
    const hours = Math.floor(total / 60);
    const mins = total % 60;
    return hours ? `${hours}h${mins ? ` ${mins}m` : ""}` : `${mins}m`;
  }

  function bigEventReadiness(event, checklist = null) {
    const items = Array.isArray(checklist) ? checklist : null;
    const total = items ? items.length : Number(event?.checklistCount) || 0;
    const done = items ? items.filter(item => item.completed).length : Number(event?.checklistDoneCount) || 0;
    const overdue = items
      ? items.filter(item => !item.completed && item.dueDate && item.dueDate < todayIso()).length
      : Number(event?.overdueChecklistCount) || 0;
    return {
      total,
      done,
      percent: total ? Math.round((done / total) * 100) : 0,
      overdue,
      days: daysUntilDate(event?.eventDate)
    };
  }

  function readinessBadge(event) {
    const readiness = bigEventReadiness(event);
    const tone = readiness.percent >= 100
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : readiness.percent >= 50
        ? "bg-sky-50 text-sky-700 border-sky-200"
        : "bg-amber-50 text-amber-800 border-amber-200";
    const label = readiness.total ? `${readiness.percent}% ready` : "No tasks yet";
    return `<span class="px-2 py-1 rounded-lg border text-[11px] font-bold ${tone}">${label}</span>`;
  }

  function eventDateLabel(event) {
    const days = daysUntilDate(event?.eventDate);
    if (days === null) return "Date TBD";
    if (days === 0) return "Today";
    if (days === 1) return "Tomorrow";
    if (days > 1) return `In ${days} days`;
    return `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago`;
  }

  function timelineStats() {
    const items = timelineItems();
    const total = items.reduce((sum, item) => sum + (Number(item.durationMinutes) || 0), 0);
    const sports = Array.from(new Set(items.map(item => String(item.teamName || "").trim()).filter(Boolean)));
    return { count: items.length, total, sports };
  }

  function openBigEventFromCard(clickEvent, eventId) {
    if (clickEvent.target.closest("button, a, input, select, textarea")) return;
    openBigEvent(eventId);
  }

  function bigEventCard(event) {
    const publicUrl = event.visibility === "public" ? publicEventUrl(event.slug) : "";
    const visibility = visibilityInfo(event.visibility);
    const selected = selectedBigEventIds.has(event.id);
    return `
      <article class="rounded-2xl border ${selected ? "border-christwood-royal ring-2 ring-sky-100" : "border-slate-200"} bg-white p-5 shadow-sm space-y-3 cursor-pointer hover:border-christwood-royal hover:shadow-md transition" role="button" tabindex="0" onclick="EventPlanner.openBigEventFromCard(event, '${esc(event.id)}')" onkeydown="if((event.key==='Enter'||event.key===' ')&&!event.target.closest('button,a,input,select,textarea')){event.preventDefault();EventPlanner.openBigEvent('${esc(event.id)}')}">
        <div class="flex flex-wrap items-center gap-2">
          ${isAd() ? `<label class="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500"><input type="checkbox" data-big-event-select="${esc(event.id)}" ${selected ? "checked" : ""} onchange="EventPlanner.toggleBigEventSelection('${esc(event.id)}', this.checked)" onclick="event.stopPropagation()" class="rounded border-slate-300" /> Select</label>` : ""}
          ${statusBadge(event.status)}
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${visibility.badge}">${visibility.label}</span>
          ${readinessBadge(event)}
          <span class="text-[11px] text-slate-500">${esc(event.eventDate || "Date TBD")}${event.startTime ? ` · ${esc(event.startTime)}` : ""} · ${eventDateLabel(event)}</span>
        </div>
        <div>
          <h3 class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(event.title)}</h3>
          <p class="text-sm text-slate-600 mt-1">${esc(event.summary || "No summary yet.")}</p>
          ${event.location ? `<p class="text-xs text-slate-500 mt-1">${esc(event.location)}</p>` : ""}
          ${event.folder || (event.tags || []).length ? `<div class="flex flex-wrap items-center gap-1.5 mt-2">${event.folder ? `<span class="px-2 py-0.5 rounded-lg bg-violet-50 text-violet-800 border border-violet-200 text-[10px] font-bold">${esc(event.folder)}</span>` : ""}${(event.tags || []).map(tag => `<span class="px-2 py-0.5 rounded-lg bg-slate-50 text-slate-600 border border-slate-200 text-[10px] font-semibold">#${esc(tag)}</span>`).join("")}</div>` : ""}
        </div>
        <div class="flex flex-wrap gap-2 text-[11px] font-semibold text-slate-600">
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.participantCount) || 0} students</span>
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.timelineCount) || 0} program${Number(event.timelineCount) === 1 ? "" : "s"}</span>
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.checklistDoneCount) || 0}/${Number(event.checklistCount) || 0} tasks done</span>
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.attendingCount) || 0} attending</span>
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.volunteerCount) || 0} volunteers</span>
          <span class="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200">${Number(event.collaboratorCount) || 0} collaborators</span>
          ${event.shareLinkViews ? `<span class="px-2 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800">${Number(event.shareLinkViews)} link view${Number(event.shareLinkViews) === 1 ? "" : "s"}</span>` : ""}
        </div>
        <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          <button type="button" onclick="EventPlanner.openBigEvent('${esc(event.id)}')" class="px-3 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">Open event</button>
          ${publicUrl ? `<button type="button" onclick="EventPlanner.openPublicPreview('${esc(event.slug)}')" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Preview public page</button><button type="button" onclick="EventPlanner.copyPublicLink('${esc(event.slug)}')" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Copy public link</button>` : ""}
          ${isAd() ? `<button type="button" onclick="EventPlanner.duplicateBigEvent('${esc(event.id)}')" class="px-3 py-2 rounded-xl bg-sky-50 text-christwood-blue text-xs font-bold hover:bg-sky-100 ml-auto">Duplicate</button><button type="button" onclick="EventPlanner.deleteBigEvent('${esc(event.id)}')" class="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100">Delete</button>` : ""}
        </div>
      </article>`;
  }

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
      tags: [],
      folder: "",
      publicSections: { pageSettings: { ...DEFAULT_PUBLIC_PAGE_SETTINGS } },
      volunteerSlots: [],
      shareLinkExpiresAt: "",
      shareLinkRevoked: false,
      shareLinkViews: 0,
      reminderSentAt: "",
      participants: [],
      links: [],
      timeline: [],
      checklist: [],
      collaborators: [],
      rsvps: [],
      shares: [],
      canManage: true,
      canView: true,
      canShareFullPlan: true,
      canSharePrograms: true,
      sharePolicy: { fullPlan: "ad_only", programs: "editors", lock: false },
      accessLevel: "edit",
      myEventRole: "Lead",
      myResponsibility: ""
    };
  }

  function publicSectionsHtml() {
    const sections = plannerState.bigEvent?.publicSections || {};
    const pageSettings = normalizePublicPageSettings(sections.pageSettings);
    const faqText = (sections.faq || []).map(item => `${item.question || ""} | ${item.answer || ""}`).join("\n");
    const sectionToggles = PUBLIC_PAGE_SETTING_OPTIONS.map(([key, label, help]) => `<label class="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
      <input id="big-event-page-${key}" data-public-page-toggle type="checkbox" ${pageSettings[key] ? "checked" : ""} class="mt-0.5 rounded border-slate-300" />
      <span class="min-w-0"><span class="block text-[11px] font-bold text-slate-700">${esc(label)}</span><span class="mt-0.5 block text-[10px] leading-4 text-slate-500">${esc(help)}</span></span>
    </label>`).join("");
    return `<details class="rounded-xl border border-slate-200 bg-slate-50 p-3" data-live-anchor="goodToKnow" open>
      <summary class="cursor-pointer text-xs font-bold uppercase tracking-wide text-slate-600">Public page sections</summary>
      <p class="mt-2 text-[11px] text-slate-500">Choose what appears on the public event page. Content stays saved when a section is hidden.</p>
      <div class="mt-3 rounded-xl border border-slate-200 bg-slate-100/70 p-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-xs font-bold uppercase text-slate-700">Show on public page</h4>
            <p class="text-[11px] text-slate-500">Turn each section on or off. Editors can hide RSVP and volunteer signup independently.</p>
          </div>
          <div class="flex gap-1.5">
            <button type="button" onclick="EventPlanner.setAllPublicPageSections(true)" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50">Show all</button>
            <button type="button" onclick="EventPlanner.setAllPublicPageSections(false)" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50">Hide all</button>
          </div>
        </div>
        <div class="mt-2 grid sm:grid-cols-2 gap-2">${sectionToggles}</div>
      </div>
      <div class="mt-3 grid sm:grid-cols-2 gap-3">
        <label class="block text-[11px] font-bold uppercase text-slate-600">What to bring
          <textarea id="big-event-public-what" rows="2" maxlength="2000" placeholder="Water bottle, cap, sports shoes..." class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-normal normal-case" data-live-anchor="goodToKnow">${esc(sections.whatToBring || "")}</textarea>
        </label>
        <label class="block text-[11px] font-bold uppercase text-slate-600">Schedule notes
          <textarea id="big-event-public-schedule" rows="2" maxlength="3000" placeholder="Reporting time, order of events..." class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-normal normal-case" data-live-anchor="goodToKnow">${esc(sections.scheduleNotes || "")}</textarea>
        </label>
        <label class="block text-[11px] font-bold uppercase text-slate-600">Venue notes
          <textarea id="big-event-public-venue" rows="2" maxlength="2000" placeholder="Gate, parking, seating..." class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-normal normal-case" data-live-anchor="goodToKnow">${esc(sections.venueNotes || "")}</textarea>
        </label>
        <label class="block text-[11px] font-bold uppercase text-slate-600">Map link
          <input id="big-event-public-map" type="url" maxlength="1000" value="${esc(sections.mapUrl || "")}" placeholder="https://maps.google.com/..." class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-normal normal-case" />
        </label>
        <label class="sm:col-span-2 block text-[11px] font-bold uppercase text-slate-600">Contact notes
          <textarea id="big-event-public-contact" rows="2" maxlength="2000" placeholder="Who to contact on the day..." class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-normal normal-case" data-live-anchor="goodToKnow">${esc(sections.contactNotes || "")}</textarea>
        </label>
        <label class="sm:col-span-2 block text-[11px] font-bold uppercase text-slate-600">FAQ (one per line: question | answer)
          <textarea id="big-event-public-faq" rows="3" maxlength="6000" placeholder="Where do we park? | Use the main gate..." class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-normal normal-case" data-live-anchor="goodToKnow">${esc(faqText)}</textarea>
        </label>
      </div>
    </details>`;
  }

  function setAllPublicPageSections(checked) {
    document.querySelectorAll("[data-public-page-toggle]").forEach(input => { input.checked = Boolean(checked); });
    markBigEventDraftDirty();
  }

  function volunteerSlotsHtml() {
    const slots = Array.isArray(plannerState.bigEvent?.volunteerSlots) ? plannerState.bigEvent.volunteerSlots : [];
    return `<details class="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <summary class="cursor-pointer text-xs font-bold uppercase tracking-wide text-slate-600">Volunteer slots</summary>
      <p class="mt-2 text-[11px] text-slate-500">Create named volunteer roles. Each slot can have a capacity; the public RSVP form will stop accepting volunteers when it is full.</p>
      <div class="mt-3 space-y-2">
        ${slots.length ? slots.map((slot, index) => `<div class="grid sm:grid-cols-[1fr_100px_auto] gap-2">
          <input value="${esc(slot.label || "")}" maxlength="120" oninput="EventPlanner.updateVolunteerSlot(${index}, 'label', this.value)" placeholder="e.g., Finish line marshal" class="px-3 py-2 rounded-lg border border-slate-300 text-xs" />
          <input type="number" min="0" max="500" value="${Number(slot.capacity) || 0}" oninput="EventPlanner.updateVolunteerSlot(${index}, 'capacity', this.value)" placeholder="Capacity" class="px-3 py-2 rounded-lg border border-slate-300 text-xs" />
          <button type="button" onclick="EventPlanner.removeVolunteerSlot(${index})" class="px-3 py-2 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">Remove</button>
        </div>`).join("") : `<p class="text-xs text-slate-500">No volunteer slots yet.</p>`}
        <button type="button" onclick="EventPlanner.addVolunteerSlot()" class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50">+ Add volunteer slot</button>
      </div>
    </details>`;
  }

  function addVolunteerSlot() {
    if (!plannerState.bigEvent) return;
    if (!Array.isArray(plannerState.bigEvent.volunteerSlots)) plannerState.bigEvent.volunteerSlots = [];
    plannerState.bigEvent.volunteerSlots.push({
      id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: "Volunteer role",
      capacity: 0
    });
    markBigEventDraftDirty();
    preserveScroll(renderBigEventModal);
  }

  function updateVolunteerSlot(index, field, value) {
    const slot = plannerState.bigEvent?.volunteerSlots?.[index];
    if (!slot) return;
    if (field === "capacity") slot.capacity = Math.max(0, Math.min(500, Number(value) || 0));
    else slot.label = String(value || "").slice(0, 120);
    markBigEventDraftDirty();
  }

  function removeVolunteerSlot(index) {
    if (!Array.isArray(plannerState.bigEvent?.volunteerSlots)) return;
    plannerState.bigEvent.volunteerSlots.splice(index, 1);
    markBigEventDraftDirty();
    preserveScroll(renderBigEventModal);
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
    const count = response => rsvps.filter(rsvp => rsvp.response === response).length;
    return `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div class="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><div class="text-[10px] font-bold uppercase text-emerald-700">Attending</div><div class="text-xl font-bold text-emerald-900">${count("attending")}</div></div>
        <div class="rounded-xl border border-amber-200 bg-amber-50 p-3"><div class="text-[10px] font-bold uppercase text-amber-700">Maybe</div><div class="text-xl font-bold text-amber-900">${count("maybe")}</div></div>
        <div class="rounded-xl border border-rose-200 bg-rose-50 p-3"><div class="text-[10px] font-bold uppercase text-rose-700">Not attending</div><div class="text-xl font-bold text-rose-900">${count("not_attending")}</div></div>
        <div class="rounded-xl border border-sky-200 bg-sky-50 p-3"><div class="text-[10px] font-bold uppercase text-sky-700">Volunteers</div><div class="text-xl font-bold text-sky-900">${count("volunteer")}</div></div>
      </div>
      <div class="overflow-x-auto"><table class="w-full text-left text-xs border-collapse">
      <thead><tr class="bg-slate-100 text-slate-600 uppercase"><th class="py-2 px-3">Name</th><th class="py-2 px-3">Email</th><th class="py-2 px-3">Role</th><th class="py-2 px-3">Response</th><th class="py-2 px-3">Notes</th></tr></thead>
      <tbody class="divide-y divide-slate-200">${rsvps.map(rsvp => `<tr><td class="py-2 px-3 font-semibold">${esc(rsvp.name)}</td><td class="py-2 px-3">${esc(rsvp.email)}</td><td class="py-2 px-3">${esc(rsvp.role || "—")}</td><td class="py-2 px-3 font-bold">${esc(responseLabel(rsvp.response))}</td><td class="py-2 px-3">${esc(rsvp.notes || "—")}</td></tr>`).join("")}</tbody>
    </table></div>`;
  }

  function teamAccessModeLabel(value) {
    return TEAM_ACCESS_OPTIONS.find(option => option.value === value)?.label || "Only the coach";
  }

  function bigEventTeamAccessRows() {
    const map = new Map();
    (plannerState.bigEvent?.teamAccess || []).forEach(row => {
      if (!row?.teamId || String(row.teamId).startsWith("custom-")) return;
      map.set(String(row.teamId), {
        teamId: String(row.teamId),
        teamName: row.teamName || "",
        studentAccess: row.studentAccess || "overview",
        studentsCanView: Boolean(row.studentsCanView),
        coachLocked: Boolean(row.coachLocked)
      });
    });
    (plannerState.timeline || []).forEach(item => {
      if (!item.teamId || String(item.teamId).startsWith("custom-")) return;
      const id = String(item.teamId);
      const existing = map.get(id);
      if (!existing) {
        map.set(id, { teamId: id, teamName: item.teamName || "", studentAccess: "overview", studentsCanView: false, coachLocked: false });
      } else if (!existing.teamName && item.teamName) {
        existing.teamName = item.teamName;
      }
    });
    return Array.from(map.values()).sort((a, b) => String(a.teamName || a.teamId).localeCompare(String(b.teamName || b.teamId)));
  }

  function teamAccessSectionHtml() {
    const rows = bigEventTeamAccessRows();
    if (!rows.length) return "";
    const canEdit = plannerState.bigEvent?.canManage !== false;
    const coachTeamIds = new Set((currentSession?.assignedTeamIds || []).map(String));
    const visibleRows = isAd() ? rows : rows.filter(row => coachTeamIds.has(String(row.teamId)));
    if (!visibleRows.length) return "";
    return `<section class="rounded-xl border border-slate-200 p-4 space-y-3">
      <div>
        <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Sport plan access</h3>
        <p class="text-[11px] text-slate-500">Students see the event overview by default. The AD can allow the detailed plan, let the coach decide, or lock the coach's choice.</p>
      </div>
      <div class="space-y-2">${visibleRows.map(row => {
        const mode = row.studentAccess || "overview";
        const coachCanToggle = mode === "coach_choice" && !row.coachLocked;
        const showStudentsChecked = mode === "details" || row.studentsCanView;
        const controls = isAd()
          ? `<select onchange="EventPlanner.setBigEventTeamAccess('${esc(row.teamId)}', 'studentAccess', this.value)" ${canEdit ? "" : "disabled"} class="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs">${TEAM_ACCESS_OPTIONS.map(option => `<option value="${option.value}" ${option.value === mode ? "selected" : ""}>${option.label}</option>`).join("")}</select>`
          : `<span class="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase text-slate-600">${teamAccessModeLabel(mode)}</span>`;
        return `<div class="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="text-sm font-bold text-slate-800">${esc(row.teamName || row.teamId)}</div>
              <div class="text-[11px] text-slate-500">${isAd() ? "Choose what students in this sport can see." : "Your sport's detailed plan access."}</div>
            </div>
            ${controls}
          </div>
          ${isAd() ? `<div class="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600">
            <label class="inline-flex items-center gap-1.5"><input type="checkbox" ${showStudentsChecked ? "checked" : ""} ${canEdit && mode === "coach_choice" ? "" : "disabled"} onchange="EventPlanner.setBigEventTeamAccess('${esc(row.teamId)}', 'studentsCanView', this.checked)" /> Students can view details</label>
            <label class="inline-flex items-center gap-1.5"><input type="checkbox" ${row.coachLocked ? "checked" : ""} ${canEdit ? "" : "disabled"} onchange="EventPlanner.setBigEventTeamAccess('${esc(row.teamId)}', 'coachLocked', this.checked)" /> Lock coach changes</label>
          </div>` : mode === "coach_choice"
            ? `<label class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600"><input type="checkbox" data-coach-share="true" ${row.studentsCanView ? "checked" : ""} ${coachCanToggle ? "" : "disabled"} onchange="EventPlanner.setBigEventTeamAccess('${esc(row.teamId)}', 'studentsCanView', this.checked)" /> Show the detailed plan to students in this sport</label>${row.coachLocked ? `<p class="text-[11px] text-amber-800">The AD has locked student access for this sport.</p>` : ""}`
            : `<p class="text-[11px] text-slate-500">${mode === "details" ? "Students in this sport can view the detailed plan." : "Only the coach can view the detailed plan. Ask the AD to allow students."}</p>`}
        </div>`;
      }).join("")}</div>
    </section>`;
  }

  async function setBigEventTeamAccess(teamId, field, value) {
    const event = plannerState.bigEvent;
    if (!event?.id || !supabaseClient) return;
    const row = bigEventTeamAccessRows().find(item => String(item.teamId) === String(teamId));
    if (!row) return;
    row[field] = value;
    if (field === "studentAccess") {
      if (value === "details") row.studentsCanView = true;
      if (value === "overview") row.studentsCanView = false;
    }
    const { error } = await supabaseClient.rpc("set_csw_big_event_team_access", {
      p_event_id: event.id,
      p_rows: [{
        teamId: row.teamId,
        teamName: row.teamName,
        studentAccess: row.studentAccess,
        studentsCanView: row.studentsCanView,
        coachLocked: row.coachLocked
      }]
    });
    if (error) {
      toast("Could not update sport access: " + error.message, "error");
      await reloadBigEvent(event.id);
      return;
    }
    toast("Sport access updated.", "success");
    await reloadBigEvent(event.id);
  }

  function shareAudienceLabel(value) {
    return ({ coaches: "Coaches & ADs", students: "Assigned students", students_all: "Every student", parents: "All parents" })[value] || value;
  }

  function sharesHtml() {
    const shares = plannerState.bigEvent?.shares || [];
    if (!shares.length) return `<p class="text-xs text-slate-500">No shares sent yet.</p>`;
    return `<div class="space-y-1">${shares.slice(0, 8).map(share => `<div class="flex flex-wrap justify-between gap-2 text-[11px] text-slate-600"><span class="font-semibold">${esc(share.channel === "email" ? "Email" : "In-app")} · ${esc((share.audience || []).map(shareAudienceLabel).join(", ") || "audience")}</span><span>${Number(share.recipientCount) || 0} recipient(s) · ${esc(share.status)}</span></div>`).join("")}</div>`;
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

  const BIG_EVENT_TEMPLATES = {
    sports_day: {
      label: "Sports Day",
      description: "Whole-school track and field day with houses, volunteers, and awards.",
      event: {
        title: "Sports Day",
        summary: "A whole-school athletics carnival with track events, house relays, and awards.",
        publicSummary: "Join us for Christwood Sports Day. Students should report to their house tents at 8:15 AM.",
        description: "A full day of track and field, house relays, and team spirit. Students compete in age-group events and house relays.",
        startTime: "08:30",
        endTime: "15:00",
        status: "Planning",
        folder: "Whole school",
        tags: ["sports-day", "whole-school"]
      },
      timeline: [
        { title: "Arrival and house assembly", details: "Students report to house tents. House captains check attendance.", category: "Ceremony", durationMinutes: 30 },
        { title: "Track heats", details: "Age-group sprints, middle distance, and relays.", category: "Track", durationMinutes: 90 },
        { title: "Lunch break", details: "Supervised lunch and hydration break.", category: "Break", durationMinutes: 45 },
        { title: "Field events and house relays", details: "Long jump, shot put, and house relay finals.", category: "Field", durationMinutes: 90 },
        { title: "Awards and closing", details: "Certificates, house points, and closing address.", category: "Ceremony", durationMinutes: 30 }
      ],
      checklist: [
        { title: "Confirm venue and track markings", category: "Venue", dueDateOffset: -14 },
        { title: "Arrange first aid and ambulance standby", category: "Safety", dueDateOffset: -10 },
        { title: "Set up water stations", category: "Logistics", dueDateOffset: -2 },
        { title: "Confirm house captains and marshals", category: "People", dueDateOffset: -7 },
        { title: "Test PA system and music", category: "Equipment", dueDateOffset: -1 },
        { title: "Prepare certificates and house points", category: "Awards", dueDateOffset: -3 }
      ],
      publicSections: {
        whatToBring: "Water bottle, cap, sports shoes, house colour shirt, and a packed lunch.",
        scheduleNotes: "Report to your house tent by 8:15 AM. Track heats begin at 8:45 AM.",
        venueNotes: "Enter through the main gate. Parking is available beside the sports ground.",
        contactNotes: "For questions on the day, contact the Athletics Office at the main desk.",
        faq: [
          { question: "Can parents attend?", answer: "Yes. Parents may watch from the marked spectator area." },
          { question: "What if it rains?", answer: "The school will post a weather update on the portal by 6:30 AM." }
        ]
      },
      volunteerSlots: [
        { label: "Finish line marshal", capacity: 4 },
        { label: "Water station helper", capacity: 2 },
        { label: "First aid support", capacity: 1 }
      ]
    },
    tournament: {
      label: "Tournament",
      description: "Multi-team tournament with fixtures, officials, and a results desk.",
      event: {
        title: "Inter-School Tournament",
        summary: "A multi-team tournament with fixtures, officials, and a results desk.",
        publicSummary: "Christwood hosts an inter-school tournament. Fixtures and results will be posted here.",
        description: "Teams from visiting schools compete across the day. Fixtures, officials, and results are coordinated from the tournament desk.",
        startTime: "08:00",
        endTime: "16:00",
        status: "Planning",
        folder: "Competitions",
        tags: ["tournament", "fixtures"]
      },
      timeline: [
        { title: "Team registration and warm-up", details: "Visiting teams sign in and warm up.", category: "Registration", durationMinutes: 45 },
        { title: "Group stage fixtures", details: "Pool matches across assigned courts/fields.", category: "Fixtures", durationMinutes: 120 },
        { title: "Lunch and officials break", details: "Scheduled break for teams and officials.", category: "Break", durationMinutes: 45 },
        { title: "Semi-finals", details: "Top teams advance to semi-finals.", category: "Fixtures", durationMinutes: 75 },
        { title: "Final and presentation", details: "Championship match followed by trophies.", category: "Ceremony", durationMinutes: 60 }
      ],
      checklist: [
        { title: "Confirm visiting team entries", category: "Teams", dueDateOffset: -14 },
        { title: "Book referees and officials", category: "Officials", dueDateOffset: -10 },
        { title: "Prepare fixtures and score sheets", category: "Fixtures", dueDateOffset: -5 },
        { title: "Set up results desk", category: "Logistics", dueDateOffset: -1 },
        { title: "Arrange refreshments for officials", category: "Hospitality", dueDateOffset: -2 }
      ],
      publicSections: {
        whatToBring: "Team kit, water bottle, shin guards where required, and a light snack.",
        scheduleNotes: "Team registration opens at 7:30 AM. First fixture starts at 8:00 AM.",
        venueNotes: "Visiting teams should enter through the sports complex gate.",
        contactNotes: "Tournament desk: main pavilion.",
        faq: [{ question: "Where are fixtures posted?", answer: "Fixtures are posted at the tournament desk and on this page." }]
      },
      volunteerSlots: [
        { label: "Results desk", capacity: 2 },
        { label: "Team liaison", capacity: 3 },
        { label: "Court marshal", capacity: 4 }
      ]
    },
    fixture: {
      label: "Home Fixture",
      description: "A single home game or match with transport, officials, and parent info.",
      event: {
        title: "Home Fixture",
        summary: "A single home game with team reporting times, officials, and spectator information.",
        publicSummary: "Christwood hosts a home fixture. Please check reporting time and venue details.",
        description: "A single home fixture. Teams report early for warm-up; parents and spectators are welcome.",
        startTime: "15:30",
        endTime: "17:30",
        status: "Planning",
        folder: "Fixtures",
        tags: ["fixture", "home-game"]
      },
      timeline: [
        { title: "Team report and warm-up", details: "Players report to the changing room.", category: "Team", durationMinutes: 45 },
        { title: "Pre-match briefing", details: "Coach briefing and officials check.", category: "Team", durationMinutes: 15 },
        { title: "Match", details: "Fixture kick-off / start.", category: "Match", durationMinutes: 60 },
        { title: "Cool-down and debrief", details: "Team cool-down and coach debrief.", category: "Team", durationMinutes: 20 }
      ],
      checklist: [
        { title: "Confirm officials", category: "Officials", dueDateOffset: -7 },
        { title: "Prepare kit and first aid", category: "Equipment", dueDateOffset: -1 },
        { title: "Confirm spectator area", category: "Venue", dueDateOffset: -2 },
        { title: "Send parent reminder", category: "Communications", dueDateOffset: -1 }
      ],
      publicSections: {
        whatToBring: "Match kit, boots or sports shoes, water bottle, and a light snack.",
        scheduleNotes: "Players report 45 minutes before the start.",
        venueNotes: "Spectators use the main gate and marked viewing area.",
        contactNotes: "Contact the coach for team-specific questions.",
        faq: []
      },
      volunteerSlots: [
        { label: "Scorekeeper", capacity: 1 },
        { label: "Parent marshal", capacity: 2 }
      ]
    },
    tryout: {
      label: "Team Tryouts",
      description: "Tryout sessions with registration, assessment criteria, and selection notes.",
      event: {
        title: "Team Tryouts",
        summary: "Tryout sessions with registration, assessment, and selection follow-up.",
        publicSummary: "Tryout registration is open. Bring sports kit and water; selections will be shared after the final session.",
        description: "Players are assessed on fundamentals, game awareness, and teamwork. Attendance at the registered session is required.",
        startTime: "15:00",
        endTime: "17:00",
        status: "Planning",
        folder: "Tryouts",
        tags: ["tryouts", "selection"]
      },
      timeline: [
        { title: "Registration and warm-up", details: "Check in, collect bibs, and warm up.", category: "Registration", durationMinutes: 20 },
        { title: "Fundamentals assessment", details: "Technical drills and small-sided games.", category: "Assessment", durationMinutes: 45 },
        { title: "Game play assessment", details: "Conditioned games observed by coaches.", category: "Assessment", durationMinutes: 40 },
        { title: "Cool-down and next steps", details: "Cool-down and selection timeline explained.", category: "Team", durationMinutes: 15 }
      ],
      checklist: [
        { title: "Publish tryout registration", category: "Communications", dueDateOffset: -14 },
        { title: "Prepare assessment sheets", category: "Assessment", dueDateOffset: -3 },
        { title: "Arrange bibs and equipment", category: "Equipment", dueDateOffset: -1 },
        { title: "Book first aid cover", category: "Safety", dueDateOffset: -7 }
      ],
      publicSections: {
        whatToBring: "Sports kit, sports shoes, water bottle, and a signed parent consent form if required.",
        scheduleNotes: "Register 15 minutes before the session starts.",
        venueNotes: "Meet at the sports complex entrance.",
        contactNotes: "Contact the Athletics Office for registration help.",
        faq: [{ question: "When are selections announced?", answer: "Selections are shared on the portal after the final tryout session." }]
      },
      volunteerSlots: [
        { label: "Registration desk", capacity: 2 },
        { label: "Warm-up helper", capacity: 2 }
      ]
    }
  };

  function offsetDate(days) {
    const date = new Date();
    date.setDate(date.getDate() + Number(days || 0));
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  async function openBigEventFromTemplate(key) {
    const template = BIG_EVENT_TEMPLATES[key];
    if (!template) return;
    if (!isAd()) {
      toast("Only an Athletic Director can create a big event.", "error");
      return;
    }
    if (!supabaseClient || !currentSession) {
      toast("Sign in as staff to create a big event.", "error");
      return;
    }
    plannerState.mode = "big";
    plannerState.openTimelineIndex = null;
    await loadBigEventTags();
    plannerState.bigEvent = {
      ...defaultBigEvent(),
      ...clone(template.event),
      id: null,
      slug: "",
      visibility: "private",
      participants: [],
      publicSections: clone(template.publicSections || {}),
      volunteerSlots: (template.volunteerSlots || []).map(slot => ({
        id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label: slot.label,
        capacity: Number(slot.capacity) || 0
      })),
      canManage: true
    };
    plannerState.timeline = normalizeItems((template.timeline || []).map(item => ({ ...clone(item), id: uid() })), template.event.startTime || "09:00");
    plannerState.checklist = (template.checklist || []).map(item => ({
      id: uid(),
      title: item.title,
      details: item.details || "",
      watchOut: item.watchOut || "",
      owner: item.owner || "",
      category: item.category || "General",
      dueDate: item.dueDate || (item.dueDateOffset ? offsetDate(item.dueDateOffset) : ""),
      completed: false
    }));
    plannerState.links = [];
    plannerState.activeProgramId = null;
    setBigEventEditor(`New: ${template.label}`, "Event template");
    renderBigEventModal(false);
    startBigEventAutosave();
    setBigEventAutosaveStatus("Template loaded — review and save", "text-sky-600");
    toast(`${template.label} template loaded. Review the details, then save the event.`, "success");
  }

  EventPlanner.openBigEventFromTemplate = openBigEventFromTemplate;
  EventPlanner.getTemplates = () => Object.entries(BIG_EVENT_TEMPLATES).map(([key, value]) => ({ key, label: value.label, description: value.description }));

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
    plannerState.openTimelineIndex = null;
    await loadBigEventTags();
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
    plannerState.activeProgramId = null;
    setBigEventEditor(eventId ? "Event workspace" : "New big event", "Event project");
    if (bigEventEditorBody()) bigEventEditorBody().innerHTML = `<div class="p-8 text-center text-sm text-slate-500">Loading project…</div>`;
    let restored = false;
    if (eventId) {
      const { data, error } = await supabaseClient.rpc("get_csw_big_event", { p_event_id: eventId });
      if (error) {
        closeBigEventEditor({ flush: false });
        toast("Could not load the big event: " + error.message, "error");
        return;
      }
      const stored = window.CswDrafts?.load("big-event", eventId);
      const full = await mergeBigEventExtras(data);
      applyBigEventDraft(stored?.data || full);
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

  function parseTagList(value) {
    return [...new Set(String(value || "").split(/[,\n]/).map(tag => tag.trim()).filter(Boolean).map(tag => tag.slice(0, 40)))].slice(0, 20);
  }

  function parseFaqLines(value) {
    return String(value || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
      const divider = line.indexOf("|");
      if (divider < 0) return { question: line.slice(0, 160), answer: "" };
      return { question: line.slice(0, divider).trim().slice(0, 160), answer: line.slice(divider + 1).trim().slice(0, 1000) };
    }).filter(item => item.question).slice(0, 20);
  }

  function bigEventFormValues() {
    const event = plannerState.bigEvent || {};
    const value = (id, fallback = "") => {
      const element = document.getElementById(id);
      return element ? element.value.trim() : String(fallback || "");
    };
    const sections = event.publicSections && typeof event.publicSections === "object" ? event.publicSections : {};
    return {
      title: value("big-event-title", event.title),
      slug: value("big-event-slug", event.slug),
      summary: value("big-event-summary", event.summary),
      description: value("big-event-description", event.description),
      eventDate: value("big-event-date", event.eventDate),
      startTime: value("big-event-start", event.startTime),
      endTime: value("big-event-end", event.endTime),
      location: value("big-event-location", event.location),
      meetingPoint: value("big-event-meeting", event.meetingPoint),
      eventLead: value("big-event-lead", event.eventLead),
      contactEmail: value("big-event-contact", event.contactEmail),
      ticketUrl: value("big-event-ticket-url", event.ticketUrl),
      status: value("big-event-status", event.status || "Draft"),
      visibility: value("big-event-visibility", event.visibility || "private"),
      publicSummary: value("big-event-public-summary", event.publicSummary),
      logisticsNotes: value("big-event-logistics", event.logisticsNotes),
      folder: value("big-event-folder", event.folder),
      tags: parseTagList(value("big-event-tags", (event.tags || []).join(", "))),
      publicSections: {
        whatToBring: value("big-event-public-what", sections.whatToBring),
        scheduleNotes: value("big-event-public-schedule", sections.scheduleNotes),
        venueNotes: value("big-event-public-venue", sections.venueNotes),
        mapUrl: value("big-event-public-map", sections.mapUrl),
        contactNotes: value("big-event-public-contact", sections.contactNotes),
        faq: parseFaqLines(value("big-event-public-faq", (sections.faq || []).map(item => `${item.question || ""} | ${item.answer || ""}`).join("\n"))),
        pageSettings: readPublicPageSettings(sections.pageSettings)
      },
      volunteerSlots: Array.isArray(event.volunteerSlots) ? event.volunteerSlots : [],
      participants: Array.isArray(event.participants) ? event.participants : [],
      links: plannerState.links,
      sharePolicy: normalizeSharePolicy(event.sharePolicy)
    };
  }

  function visibilityOptionHtml(value, selected, label, description, disabled) {
    const active = value === selected;
    return `<label class="flex cursor-pointer gap-2 rounded-xl border p-3 transition ${active ? "border-christwood-blue bg-sky-50" : "border-slate-200 bg-white hover:border-slate-300"} ${disabled ? "cursor-not-allowed opacity-70" : ""}">
      <input type="radio" name="big-event-visibility-choice" value="${value}" ${active ? "checked" : ""} ${disabled ? "disabled" : ""} onchange="EventPlanner.updateVisibilityChoice(this.value)" class="mt-0.5" />
      <span class="min-w-0"><span class="block text-xs font-bold uppercase text-slate-700">${label}</span><span class="mt-0.5 block text-[11px] leading-4 text-slate-500">${description}</span></span>
    </label>`;
  }

  const SHARE_POLICY_OPTIONS = [
    { value: "ad_only", label: "Only the AD" },
    { value: "editors", label: "Event editors" },
    { value: "staff", label: "All staff (AD & coaches)" }
  ];

  function normalizeSharePolicy(policy) {
    const source = policy && typeof policy === "object" ? policy : {};
    return {
      fullPlan: SHARE_POLICY_OPTIONS.some(option => option.value === source.fullPlan) ? source.fullPlan : "ad_only",
      programs: SHARE_POLICY_OPTIONS.some(option => option.value === source.programs) ? source.programs : "editors",
      lock: Boolean(source.lock)
    };
  }

  function sharePolicyLabel(value) {
    return SHARE_POLICY_OPTIONS.find(option => option.value === value)?.label || "Only the AD";
  }

  function sharePolicySelectHtml(id, selected) {
    return `<select id="${id}" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-normal normal-case">${SHARE_POLICY_OPTIONS.map(option => `<option value="${option.value}" ${option.value === selected ? "selected" : ""}>${option.label}</option>`).join("")}</select>`;
  }

  function shareHelpText(visibility) {
    if (visibility === "public") return "Public plan: anyone with the link can view it and RSVP. Sharing sends notifications to the selected groups.";
    if (visibility === "staff") return "Staff plan: every AD and coach can already view it. Assigned event people can be notified; every student and parent need the Public page.";
    return "Private plan: only the AD and assigned event team can open it. Assigned people can be notified; every student and parent need the Public page.";
  }

  function updateVisibilityChoice(value) {
    const visibility = ["private", "staff", "public"].includes(value) ? value : "private";
    const hidden = document.getElementById("big-event-visibility");
    if (hidden) hidden.value = visibility;
    if (plannerState.bigEvent) plannerState.bigEvent.visibility = visibility;
    updateVisibilityHelp();
    markBigEventDraftDirty();
  }

  function updateVisibilityHelp() {
    const visibility = document.getElementById("big-event-visibility")?.value || "private";
    const help = document.getElementById("big-event-visibility-help");
    if (help) help.textContent = visibilityInfo(visibility).detail;
    const shareHelp = document.getElementById("big-share-help");
    if (shareHelp) shareHelp.textContent = shareHelpText(visibility);
    ["big-share-parents", "big-share-students-all"].forEach(id => {
      const checkbox = document.getElementById(id);
      if (!checkbox) return;
      checkbox.disabled = visibility !== "public" || !isAd();
      if (checkbox.disabled) checkbox.checked = false;
    });
    document.querySelectorAll('[name="big-event-visibility-choice"]').forEach(radio => {
      const card = radio.closest("label");
      if (!card) return;
      card.classList.toggle("border-christwood-blue", radio.checked);
      card.classList.toggle("bg-sky-50", radio.checked);
    });
  }

  function readinessPanelHtml() {
    const event = plannerState.bigEvent || defaultBigEvent();
    const readiness = bigEventReadiness(event, plannerState.checklist);
    const timeline = timelineStats();
    const missing = [];
    if (!event.eventDate) missing.push("date");
    if (!event.startTime) missing.push("start time");
    if (!event.location) missing.push("venue");
    if (!event.eventLead) missing.push("event lead");
    if (!event.contactEmail) missing.push("contact email");
    if (!plannerState.timeline.length) missing.push("run sheet");
    if (!plannerState.checklist.length) missing.push("checklist");
    const dateText = readiness.days === null
      ? "No date set"
      : readiness.days === 0
        ? "Today"
        : readiness.days > 0
          ? `${readiness.days} day${readiness.days === 1 ? "" : "s"} to go`
          : `${Math.abs(readiness.days)} day${Math.abs(readiness.days) === 1 ? "" : "s"} ago`;
    return `<section class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div><h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Event readiness</h3><p class="text-[11px] text-slate-500">A quick check before the event goes live.</p></div>
        <span class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${readiness.percent >= 100 ? "bg-emerald-50 text-emerald-700" : readiness.percent >= 50 ? "bg-sky-50 text-sky-700" : "bg-amber-50 text-amber-800"}">${readiness.total ? `${readiness.percent}% complete` : "No tasks yet"}</span>
      </div>
      <div class="grid sm:grid-cols-3 gap-3">
        <div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="text-[10px] font-bold uppercase text-slate-500">Checklist</div><div class="mt-1 text-xl font-bold text-christwood-blue">${readiness.done}/${readiness.total}</div><div class="text-[11px] text-slate-500">${readiness.overdue ? `${readiness.overdue} overdue` : "No overdue tasks"}</div></div>
        <div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="text-[10px] font-bold uppercase text-slate-500">Run sheet</div><div class="mt-1 text-xl font-bold text-christwood-blue">${timeline.total ? durationLabel(timeline.total) : "—"}</div><div class="text-[11px] text-slate-500">${timeline.count} point${timeline.count === 1 ? "" : "s"}${timeline.sports.length ? ` · ${timeline.sports.length} sport${timeline.sports.length === 1 ? "" : "s"}` : ""}</div></div>
        <div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="text-[10px] font-bold uppercase text-slate-500">Event date</div><div class="mt-1 text-xl font-bold text-christwood-blue">${esc(dateText)}</div><div class="text-[11px] text-slate-500">${esc(event.eventDate || "Set a date to count down")}</div></div>
      </div>
      <div class="h-2 overflow-hidden rounded-full bg-slate-100"><div class="h-full rounded-full bg-christwood-blue transition-all" style="width:${readiness.percent}%"></div></div>
      <p class="text-[11px] ${missing.length ? "text-amber-800" : "text-emerald-700"}">${missing.length ? `Still to add: ${missing.join(", ")}.` : "Core event details, run sheet, and checklist are in place."}</p>
    </section>`;
  }

  function shareLinkDateValue(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function shareLinkStatusLabel(event) {
    if (event.shareLinkRevoked) return { text: "Link revoked", tone: "bg-rose-50 text-rose-800 border-rose-200" };
    if (event.shareLinkExpiresAt && new Date(event.shareLinkExpiresAt).getTime() <= Date.now()) {
      return { text: "Link expired", tone: "bg-amber-50 text-amber-900 border-amber-200" };
    }
    if (event.shareLinkExpiresAt) return { text: `Expires ${new Date(event.shareLinkExpiresAt).toLocaleDateString()}`, tone: "bg-sky-50 text-sky-800 border-sky-200" };
    return { text: "No expiry", tone: "bg-emerald-50 text-emerald-800 border-emerald-200" };
  }

  function shareLinkControlsHtml(event) {
    const status = shareLinkStatusLabel(event);
    return `<div class="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 class="text-[10px] font-bold uppercase text-slate-500">Share-link controls</h4>
          <p class="text-[11px] text-slate-500">Expire or revoke the public link without changing the event plan.</p>
        </div>
        <span class="rounded-full border px-2 py-0.5 text-[10px] font-bold ${status.tone}">${esc(status.text)}</span>
      </div>
      <div class="grid sm:grid-cols-[1fr_auto_auto] gap-2">
        <label class="block text-[10px] font-bold uppercase text-slate-500">Expiry date
          <input id="big-share-link-expiry" type="date" value="${esc(shareLinkDateValue(event.shareLinkExpiresAt))}" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-normal normal-case" />
        </label>
        <button type="button" onclick="EventPlanner.saveShareLinkExpiry()" class="self-end px-3 py-2 rounded-lg bg-slate-800 text-white text-[11px] font-bold">Save expiry</button>
        <button type="button" onclick="EventPlanner.extendShareLink(7)" class="self-end px-3 py-2 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700">Extend 7 days</button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-[11px] font-semibold text-slate-500">${Number(event.shareLinkViews) || 0} link view${Number(event.shareLinkViews) === 1 ? "" : "s"}</span>
        <button type="button" onclick="EventPlanner.toggleShareLinkRevoked()" class="ml-auto px-3 py-1.5 rounded-lg ${event.shareLinkRevoked ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"} text-[11px] font-bold">${event.shareLinkRevoked ? "Restore link" : "Revoke link"}</button>
      </div>
    </div>`;
  }

  async function updateShareLinkControls(patch) {
    const event = plannerState.bigEvent;
    if (!event?.id || !supabaseClient) return;
    const { data, error } = await supabaseClient.rpc("set_csw_big_event_share_link", {
      p_event_id: event.id,
      p_expires_at: patch.expiresAt !== undefined ? patch.expiresAt : (event.shareLinkExpiresAt || null),
      p_revoked: patch.revoked !== undefined ? patch.revoked : Boolean(event.shareLinkRevoked)
    });
    if (error) {
      toast("Could not update the share link: " + error.message, "error");
      return;
    }
    Object.assign(event, data || patch);
    openShareSettings();
    toast("Share link updated.", "success");
  }

  function saveShareLinkExpiry() {
    const value = document.getElementById("big-share-link-expiry")?.value || "";
    const expiresAt = value ? new Date(`${value}T23:59:59`).toISOString() : null;
    void updateShareLinkControls({ expiresAt, revoked: false });
  }

  function extendShareLink(days) {
    const base = plannerState.bigEvent?.shareLinkExpiresAt ? new Date(plannerState.bigEvent.shareLinkExpiresAt) : new Date();
    base.setDate(base.getDate() + Number(days || 7));
    void updateShareLinkControls({ expiresAt: base.toISOString(), revoked: false });
  }

  async function toggleShareLinkRevoked() {
    const event = plannerState.bigEvent;
    if (!event) return;
    if (!event.shareLinkRevoked) {
      const confirmed = await appConfirm({
        title: "Revoke the share link?",
        message: "Anyone using the current public link will no longer be able to open this event page. You can restore the link later.",
        confirmLabel: "Revoke link"
      });
      if (!confirmed) return;
    }
    void updateShareLinkControls({ revoked: !event.shareLinkRevoked });
  }

  async function sendEventReminder() {
    const event = plannerState.bigEvent;
    if (!event?.id || !supabaseClient) return;
    const note = await appPrompt({
      title: "Send event reminder",
      message: "Send an in-app reminder to the event team and anyone who has RSVP'd. Add an optional note.",
      label: "Reminder note",
      required: false,
      confirmLabel: "Send reminder"
    });
    if (note === null || note === undefined) return;
    const { data, error } = await supabaseClient.rpc("send_csw_big_event_reminder", { p_event_id: event.id, p_note: String(note || "").slice(0, 1000) });
    if (error) {
      toast("Could not send the reminder: " + error.message, "error");
      return;
    }
    Object.assign(event, data || { reminderSentAt: new Date().toISOString() });
    openShareSettings();
    toast(`Reminder sent to ${Number(data?.sent) || 0} people.`, "success");
  }

  function shareSettingsContentHtml(event, saved, shareableLink) {
    const visibility = event.visibility || "private";
    const policy = normalizeSharePolicy(event.sharePolicy);
    const canShareFull = event.canShareFullPlan !== false;
    return `<div class="shrink-0 border-b border-emerald-200 bg-emerald-50 px-5 py-4">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 id="big-event-share-title" class="font-display text-lg font-bold uppercase text-emerald-900">Share &amp; access</h3>
          <p class="mt-1 text-[11px] text-emerald-800">Choose who can open the plan, then notify the groups that should know about it.</p>
        </div>
        <button type="button" onclick="EventPlanner.closeShareSettings()" class="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-300 bg-white text-lg font-bold text-emerald-800 hover:bg-emerald-100" aria-label="Close share settings">×</button>
      </div>
    </div>
    <div class="csw-stagger space-y-4 overflow-y-auto p-5">
      <div class="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
        <div>
          <h4 class="text-xs font-bold uppercase text-slate-600">Who can view this plan?</h4>
          <p class="text-[11px] text-slate-500">Visibility is separate from the planning status. Only an AD can change it.</p>
        </div>
        <div class="grid sm:grid-cols-3 gap-2">
          ${visibilityOptionHtml("private", visibility, "Private", "Only the AD and assigned event team can open it.", !isAd())}
          ${visibilityOptionHtml("staff", visibility, "All staff", "Every AD and coach can view it. Only assigned editors can change it.", !isAd())}
          ${visibilityOptionHtml("public", visibility, "Public page", "Anyone with the link can view it and submit an RSVP.", !isAd())}
        </div>
        <p id="big-event-visibility-help" class="rounded-lg bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-600">${visibilityInfo(visibility).detail}</p>
      </div>

      ${isAd() ? `<div class="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
        <div>
          <h4 class="text-xs font-bold uppercase text-slate-600">Sharing controls</h4>
          <p class="text-[11px] text-slate-500">Decide who else may share this plan. These controls only affect sharing, not editing or viewing.</p>
        </div>
        <div class="grid sm:grid-cols-2 gap-3">
          <label class="block text-[10px] font-bold uppercase text-slate-500">Who can share the full plan?
            ${sharePolicySelectHtml("big-share-policy-full", policy.fullPlan)}
          </label>
          <label class="block text-[10px] font-bold uppercase text-slate-500">Who can share individual programs?
            ${sharePolicySelectHtml("big-share-policy-programs", policy.programs)}
          </label>
        </div>
        <label class="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"><input id="big-share-policy-lock" type="checkbox" ${policy.lock ? "checked" : ""} /> Lock sharing controls for everyone except the AD</label>
        <button type="button" onclick="EventPlanner.saveSharePolicy()" class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold">Save sharing controls</button>
      </div>` : `<div class="rounded-xl border border-slate-200 bg-white p-3">
        <h4 class="text-xs font-bold uppercase text-slate-600">Sharing controls</h4>
        <p class="mt-1 text-[11px] text-slate-500">Full plan: ${esc(sharePolicyLabel(policy.fullPlan))}. Individual programs: ${esc(sharePolicyLabel(policy.programs))}.${policy.lock ? " Sharing controls are locked by the AD." : ""}</p>
      </div>`}

      ${saved ? `<div class="rounded-xl border border-emerald-200 bg-white p-3 space-y-3">
        <div>
          <h4 class="text-xs font-bold uppercase text-slate-600">Notify people</h4>
          <p class="text-[11px] text-slate-500">Sharing sends an in-app notification and email when configured. Assigned students are people on the event team; every student uses the public page.</p>
        </div>
        ${canShareFull ? `
        <div class="grid sm:grid-cols-2 gap-2">
          <label class="inline-flex items-center gap-2 rounded-lg bg-white border border-emerald-200 px-3 py-2 text-xs font-bold text-slate-700"><input id="big-share-coaches" type="checkbox" checked /> Assigned coaches &amp; ADs</label>
          <label class="inline-flex items-center gap-2 rounded-lg bg-white border border-emerald-200 px-3 py-2 text-xs font-bold text-slate-700"><input id="big-share-students" type="checkbox" /> Assigned event students</label>
          <label class="inline-flex items-center gap-2 rounded-lg bg-white border border-emerald-200 px-3 py-2 text-xs font-bold text-slate-700"><input id="big-share-students-all" type="checkbox" ${isAd() ? "" : "disabled"} /> Every student <span class="text-[10px] font-normal text-slate-500">(public page)</span></label>
          <label class="inline-flex items-center gap-2 rounded-lg bg-white border border-emerald-200 px-3 py-2 text-xs font-bold text-slate-700"><input id="big-share-parents" type="checkbox" ${isAd() ? "" : "disabled"} /> All parents <span class="text-[10px] font-normal text-slate-500">(public page)</span></label>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="EventPlanner.shareBigEvent()" class="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold">Share now</button>
          <button type="button" onclick="EventPlanner.sendEventReminder()" class="px-4 py-2.5 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-bold">Send reminder</button>
          <span id="big-share-help" class="text-[11px] text-emerald-800">${shareHelpText(visibility)}</span>
          ${isAd() ? "" : `<span class="text-[11px] font-semibold text-emerald-800">Only an AD can share with every student or all parents.</span>`}
        </div>` : `<p class="text-xs text-emerald-800">Only the AD can share the full plan. You can still share individual programs from a program page.</p>`}
        ${shareableLink ? `<div class="rounded-xl bg-white border border-emerald-200 p-3 space-y-2">
          <div class="text-[11px] font-bold uppercase text-slate-500">${visibility === "public" ? "Public page link" : visibility === "staff" ? "Staff event link" : "Assigned team link"}</div>
          <div class="break-all text-xs font-semibold text-christwood-blue">${esc(shareableLink)}</div>
          <div class="flex flex-wrap gap-2">
            <button type="button" onclick="EventPlanner.copyPublicLink('${esc(event.slug)}')" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700">Copy link</button>
            <button type="button" onclick="EventPlanner.openPublicPreview('${esc(event.slug)}')" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700">Open event page</button>
            ${visibility === "public" ? `<button type="button" onclick="EventPlanner.showPublicQr()" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700">Signup QR</button>` : ""}
          </div>
          <p class="text-[11px] text-slate-500">${visibility === "public" ? "Anyone with this link can view the plan and RSVP." : visibility === "staff" ? "Only signed-in AD and coach accounts can open this link." : "Only the AD and assigned event team can open this link."}</p>
          ${event.canManage !== false ? shareLinkControlsHtml(event) : ""}
        </div>` : `<p class="text-[11px] text-emerald-800">Save the project to create a shareable event link.</p>`}
        ${sharesHtml()}
      </div>` : `<p class="text-[11px] text-emerald-800">Save the project first to share it.</p>`}
    </div>`;
  }

  function renderBigEventModal(preserveForm = true) {
    if (preserveForm) syncBigEventFormToState();
    const event = plannerState.bigEvent || defaultBigEvent();
    setBigEventEditor(event.title || "New big event", "Event workspace");
    const body = bigEventEditorBody();
    if (!body) return;
    if (plannerState.activeProgramId) {
      const item = activeProgram();
      if (item) {
        setBigEventEditor(item.title || "Program", "Program workspace");
        body.innerHTML = programDetailHtml(item, programIndexById(item.id));
        return;
      }
      plannerState.activeProgramId = null;
    }
    const saved = Boolean(event.id);
    const publicLink = saved && event.visibility === "public" ? publicEventUrl(event.slug) : "";
    const runSheetStats = timelineStats();
    const canEdit = event.canManage !== false;
    body.innerHTML = `
      ${canEdit ? "" : `<div class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><strong>View-only event plan.</strong> Your Athletic Director has given you access to this event plan. You can read the details, run sheet, and checklist but cannot change them.</div>`}
      <form id="big-event-form" data-autosave="off" onsubmit="event.preventDefault(); EventPlanner.saveBigEvent();" class="space-y-5">
        <input type="hidden" id="big-event-visibility" value="${esc(event.visibility || "private")}" />
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span class="px-1 font-bold uppercase tracking-wide text-slate-400">Jump to</span>
            <button type="button" data-view-keep="true" onclick="EventPlanner.scrollToBigEventSection('big-event-section-details')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold hover:bg-slate-200">Details</button>
            <button type="button" data-view-keep="true" onclick="EventPlanner.scrollToBigEventSection('big-event-section-participants')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold hover:bg-slate-200">Students</button>
            <button type="button" data-view-keep="true" onclick="EventPlanner.scrollToBigEventSection('big-event-section-run-sheet')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold hover:bg-slate-200">Run sheet</button>
            <button type="button" data-view-keep="true" onclick="EventPlanner.scrollToBigEventSection('big-event-section-checklist')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold hover:bg-slate-200">Checklist</button>
            <button type="button" data-view-keep="true" onclick="EventPlanner.scrollToBigEventSection('big-event-section-team')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold hover:bg-slate-200">Team</button>
            <button type="button" data-view-keep="true" onclick="EventPlanner.scrollToBigEventSection('big-event-section-responses')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold hover:bg-slate-200">Responses</button>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onclick="EventPlanner.toggleLiveEdit()" class="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold">Live edit</button>
            <button type="button" onclick="EventPlanner.openEventPreview()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Preview page</button>
            <button type="button" onclick="EventPlanner.openShareSettings()" class="px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold">Share settings</button>
            <button type="button" onclick="EventPlanner.downloadIcs()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Add to calendar</button>
            ${publicLink ? `<button type="button" onclick="EventPlanner.showPublicQr()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Signup QR</button>` : ""}
            <button type="button" onclick="EventPlanner.printBigEvent()" class="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Print event packet</button>
          </div>
        </div>
        ${readinessPanelHtml()}
        <section id="big-event-section-details" data-live-anchor="hero" class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 scroll-mt-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Event details</h3>
              <p class="text-[11px] text-slate-500">The core information coaches, students, and parents will see.</p>
            </div>
            ${saved ? `<span class="text-[11px] font-semibold text-slate-500">Project ID: ${esc(event.id)}</span>` : `<span class="text-[11px] font-semibold text-amber-700">Save the project first to add collaborators and share it.</span>`}
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <label class="block text-xs font-bold uppercase text-slate-600">Event heading (required)
              <input id="big-event-title" value="${esc(event.title)}" required maxlength="180" placeholder="Christwood Sports Day" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" data-live-anchor="hero" />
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
            <label class="block text-xs font-bold uppercase text-slate-600">Ticket / RSVP link
              <input id="big-event-ticket-url" type="url" value="${esc(event.ticketUrl || "")}" maxlength="1000" placeholder="https://..." class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Planning status
              <select id="big-event-status" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case bg-white">${["Draft", "Planning", "Ready", "Live", "Complete", "Cancelled"].map(status => `<option value="${status}" ${status === event.status ? "selected" : ""}>${status}</option>`).join("")}</select>
              <span class="mt-1 block text-[11px] font-normal normal-case text-slate-500">Internal progress only. It does not control who can see the event.</span>
            </label>
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <label class="block text-xs font-bold uppercase text-slate-600">Short summary
              <textarea id="big-event-summary" rows="2" maxlength="600" placeholder="One or two lines for the project card" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" data-live-anchor="summary">${esc(event.summary)}</textarea>
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Public notes
              <textarea id="big-event-public-summary" rows="2" maxlength="2000" placeholder="What students and parents should know first" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" data-live-anchor="summary">${esc(event.publicSummary)}</textarea>
              <span class="mt-1 block text-[11px] font-normal normal-case text-slate-500">Shown on the public event page and in shared notifications.</span>
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Full public description
              <textarea id="big-event-description" rows="3" maxlength="6000" placeholder="Purpose, format, rules, what to bring" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" data-live-anchor="description">${esc(event.description)}</textarea>
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Private notes (staff only)
              <textarea id="big-event-logistics" rows="3" maxlength="6000" placeholder="Transport, equipment, permissions, safety, contingencies" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case">${esc(event.logisticsNotes)}</textarea>
              <span class="mt-1 block text-[11px] font-normal normal-case text-slate-500">Internal notes for staff and assigned event people. Not shown on the public page.</span>
            </label>
          </div>
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2"><h4 class="text-xs font-bold uppercase text-slate-600">Links and documents</h4><button type="button" onclick="EventPlanner.addLink()" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">+ Add link</button></div>
            <div class="space-y-2">${linksHtml()}</div>
          </div>
          <div class="grid sm:grid-cols-2 gap-3">
            <label class="block text-xs font-bold uppercase text-slate-600">Folder
              <input id="big-event-folder" value="${esc(event.folder || "")}" maxlength="80" placeholder="e.g., Season 1, Sports Day, Whole school" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
              <span class="mt-1 block text-[11px] font-normal normal-case text-slate-500">Group events in the event list and workspace.</span>
            </label>
            <label class="block text-xs font-bold uppercase text-slate-600">Tags
              <input id="big-event-tags" value="${esc((event.tags || []).join(", "))}" maxlength="400" placeholder="sports-day, primary, house-event" class="mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-normal normal-case" />
              <span class="mt-1 block text-[11px] font-normal normal-case text-slate-500">Comma-separated. Used for search and saved views.</span>
            </label>
          </div>
          ${publicSectionsHtml()}
          ${volunteerSlotsHtml()}
        </section>

        <section id="big-event-section-participants" data-live-anchor="programs" class="rounded-xl border border-slate-200 p-4 space-y-3 scroll-mt-4">
          <div>
            <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Participating students</h3>
            <p class="text-[11px] text-slate-500">Pick the students taking part in this event. Their names appear in the event packet and they can be notified from Share settings.</p>
          </div>
          ${bigEventParticipantsHtml()}
        </section>

        <section id="big-event-section-run-sheet" data-live-anchor="programs" class="rounded-xl border border-slate-200 p-4 space-y-3 scroll-mt-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div><h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Programs &amp; run sheet</h3><p class="text-[11px] text-slate-500">Each card is one program with its own students, notes, sharing, and public page. Open a card to edit it; reorder cards and the start times follow the list order. ${runSheetStats.count ? `<strong class="text-slate-700">${runSheetStats.count} program${runSheetStats.count === 1 ? "" : "s"} · ${durationLabel(runSheetStats.total)} total.${runSheetStats.sports.length ? ` Sports: ${runSheetStats.sports.map(esc).join(", ")}.` : ""}</strong>` : ""}</p></div>
            <button type="button" onclick="EventPlanner.addItem('timeline')" class="px-3 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">+ Add program</button>
          </div>
          <div id="event-plan-timeline" class="space-y-3">${timelineHtml()}</div>
          ${tagManagerHtml("timeline")}
        </section>

        <section id="big-event-section-checklist" data-live-anchor="checklist" class="rounded-xl border border-slate-200 p-4 space-y-3 scroll-mt-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div><h3 class="font-display text-lg font-bold uppercase text-christwood-blue">Task checklist</h3><p class="text-[11px] text-slate-500">Permissions, equipment, volunteers, safety, communications, and cleanup.</p></div>
            <button type="button" onclick="EventPlanner.addItem('checklist')" class="px-3 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">+ Add task</button>
          </div>
          <div id="event-plan-checklist" class="space-y-3">${checklistHtml()}</div>
          ${tagManagerHtml("checklist")}
        </section>

        ${saved ? `
        ${teamAccessSectionHtml()}

        <section id="big-event-section-team" data-live-anchor="team" class="rounded-xl border border-slate-200 p-4 space-y-3 scroll-mt-4">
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

        <section id="big-event-section-responses" data-manage-only="true" data-live-anchor="rsvp" class="rounded-xl border border-slate-200 p-4 space-y-3 scroll-mt-4">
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
      body.querySelectorAll("input, textarea, select").forEach(element => {
        if (element.dataset.coachShare === "true") return;
        element.disabled = true;
      });
      body.querySelectorAll("button").forEach(button => {
        if (button.dataset.viewKeep === "true") return;
        const label = button.textContent.trim().toLowerCase();
        if (!label.includes("print") && !label.includes("close") && !label.includes("calendar") && !label.includes("qr")) button.classList.add("hidden");
      });
    }
    bindPlannerDragAndDrop();
    updateVisibilityHelp();
    window.LiveEditPreview?.refresh?.();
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
      toast("Could not reload the event: " + error.message, "error");
      return;
    }
    const ticket = await supabaseClient.from("csw_big_events").select("ticket_url").eq("id", id).maybeSingle();
    const full = await mergeBigEventExtras(data);
    applyBigEventDraft({ ...full, ticketUrl: ticket.data?.ticket_url || full.ticketUrl || "" });
    preserveScroll(renderBigEventModal, false);
  }

  async function saveBigEvent(options = {}) {
    if (!supabaseClient) return;
    if (bigEventServerSaving) {
      if (options.auto) scheduleBigEventServerSave();
      return;
    }
    const auto = options.auto === true;
    const payload = bigEventFormValues();
    if (!payload.title) {
      if (!auto) toast("Add an event heading before saving.", "error");
      return;
    }
    if (plannerState.bigEvent?.canManage === false) return;
    bigEventServerSaving = true;
    if (auto) setBigEventAutosaveStatus("Saving…", "text-sky-600");
    const items = plannerState.timeline.map(item => ({
      id: item.id,
      title: item.title,
      details: item.details,
      watchOut: item.watchOut,
      owner: item.owner,
      category: item.category,
      teamId: item.teamId || "",
      teamName: item.teamName || "",
      startTime: item.startTime,
      durationMinutes: item.durationMinutes,
      participants: Array.isArray(item.participants) ? item.participants : [],
      notes: item.notes || "",
      publicNotes: item.publicNotes || "",
      shareVisibility: item.shareVisibility || "inherit",
      shareAudience: Array.isArray(item.shareAudience) ? item.shareAudience : []
    }));
    const checklist = plannerState.checklist.map(item => ({
      id: item.id,
      title: item.title,
      details: item.details,
      watchOut: item.watchOut,
      owner: item.owner,
      category: item.category,
      dueDate: item.dueDate,
      completed: Boolean(item.completed)
    }));
    try {
      const { data, error } = await supabaseClient.rpc("save_csw_big_event", {
        p_event_id: plannerState.bigEvent?.id || null,
        p_payload: payload,
        p_items: items,
        p_checklist: checklist
      });
      if (error) {
        if (auto) setBigEventAutosaveStatus("Autosave failed — draft kept locally", "text-rose-600");
        else toast("Could not save the event: " + error.message, "error");
        return;
      }
      if (window.CswDrafts) CswDrafts.clear("big-event", plannerState.bigEvent?.id || "new");
      bigEventDraftDirty = false;
      if (plannerState.bigEvent) {
        plannerState.bigEvent.id = data.id;
        plannerState.bigEvent.slug = data.slug;
      }
      const extrasPayload = {
        tags: payload.tags,
        folder: payload.folder,
        publicSections: payload.publicSections,
        volunteerSlots: payload.volunteerSlots
      };
      const extrasResult = await supabaseClient.rpc("save_csw_big_event_extras", {
        p_event_id: data.id,
        p_patch: extrasPayload
      });
      if (!extrasResult.error && plannerState.bigEvent) {
        Object.assign(plannerState.bigEvent, extrasResult.data || extrasPayload);
      } else if (extrasResult.error) {
        console.warn("Could not save event workspace extras:", extrasResult.error.message);
      }
      if (payload.ticketUrl !== undefined) {
        await supabaseClient.from("csw_big_events").update({ ticket_url: payload.ticketUrl || "" }).eq("id", data.id);
      }
      if (typeof EventPlanner.loadBigEvents === "function") EventPlanner.loadBigEvents();
      if (auto) {
        setBigEventAutosaveStatus(`Saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`, "text-emerald-600");
        startBigEventAutosave();
      } else {
        toast("Event saved.", "success");
        await reloadBigEvent(data.id);
        startBigEventAutosave();
      }
    } finally {
      bigEventServerSaving = false;
    }
  }

  async function duplicateBigEvent(id) {
    if (!id || !isAd() || !supabaseClient) return;
    const { data, error } = await supabaseClient.rpc("get_csw_big_event", { p_event_id: id });
    if (error || !data) {
      toast("Could not duplicate the big event: " + (error?.message || "event not found."), "error");
      return;
    }
    Object.assign(data, await mergeBigEventExtras(data));
    const ticket = await supabaseClient.from("csw_big_events").select("ticket_url").eq("id", id).maybeSingle();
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
      ticketUrl: ticket.data?.ticket_url || data.ticketUrl || "",
      status: "Draft",
      visibility: "private",
      publicSummary: data.publicSummary || "",
      logisticsNotes: data.logisticsNotes || "",
      folder: data.folder || "",
      tags: Array.isArray(data.tags) ? data.tags : [],
      publicSections: data.publicSections || {},
      volunteerSlots: Array.isArray(data.volunteerSlots) ? data.volunteerSlots : [],
      participants: Array.isArray(data.participants) ? data.participants : [],
      links: Array.isArray(data.links) ? data.links : []
    };
    const items = (data.timeline || []).map(item => ({
      title: item.title,
      details: item.details,
      watchOut: item.watchOut,
      owner: item.owner,
      category: item.category,
      teamId: item.teamId || "",
      teamName: item.teamName || "",
      startTime: item.startTime,
      durationMinutes: item.durationMinutes,
      participants: Array.isArray(item.participants) ? item.participants : [],
      notes: item.notes || "",
      publicNotes: item.publicNotes || ""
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
    if (payload.ticketUrl) await supabaseClient.from("csw_big_events").update({ ticket_url: payload.ticketUrl }).eq("id", result.data.id);
    await supabaseClient.rpc("save_csw_big_event_extras", {
      p_event_id: result.data.id,
      p_patch: {
        tags: payload.tags,
        folder: payload.folder,
        publicSections: payload.publicSections,
        volunteerSlots: payload.volunteerSlots
      }
    });
    toast("Big event duplicated as a private draft.", "success");
    await loadBigEvents();
    if (result.data?.id) openBigEvent(result.data.id);
  }

  async function deleteBigEvent(id) {
    if (!id) return;
    if (!isAd()) {
      toast("Only an Athletic Director can delete a big event.", "error");
      return;
    }
    if (!supabaseClient || !navigator.onLine) {
      toast("Reconnect to the internet before deleting a big event.", "error");
      return;
    }
    const confirmed = await requireAdPassword({
      title: "Delete big event?",
      message: "This permanently deletes the project, run sheet, checklist, collaborators, shares, and responses. This cannot be undone.",
      confirmLabel: "Delete project",
      requireText: "DELETE",
      inputLabel: "Type DELETE to confirm"
    });
    if (!confirmed) return;
    const { error } = await supabaseClient.rpc("delete_csw_big_event", { p_event_id: id });
    if (error) {
      toast("Could not delete the big event: " + error.message, "error");
      return;
    }
    if (window.CswDrafts) CswDrafts.clear("big-event", id);
    closeBigEventEditor({ flush: false });
    toast("Event deleted.", "success");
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
    const audience = [
      document.getElementById("big-share-coaches")?.checked ? "coaches" : null,
      document.getElementById("big-share-students")?.checked ? "students" : null,
      document.getElementById("big-share-students-all")?.checked ? "students_all" : null,
      document.getElementById("big-share-parents")?.checked ? "parents" : null
    ].filter(Boolean);
    if (!audience.length) {
      toast("Choose at least one audience.", "info");
      return;
    }
    if (!isAd() && (audience.includes("parents") || audience.includes("students_all"))) {
      toast("Only an Athletic Director can share with every student or all parents.", "error");
      return;
    }
    if ((audience.includes("parents") || audience.includes("students_all")) && plannerState.bigEvent?.visibility !== "public") {
      toast("Switch who can view this plan to Public and save before sharing with every student or parent.", "error");
      return;
    }
    if (bigEventDraftDirty) {
      await saveBigEvent();
      if (bigEventDraftDirty) return;
    }
    const event = plannerState.bigEvent;
    if (!event?.id) return;
    if (event.canShareFullPlan === false) {
      toast("Your AD has not allowed you to share the full plan.", "error");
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
    openShareSettings();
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
  EventPlanner.saveSharePolicy = saveSharePolicy;
  EventPlanner.openProgramDetail = openProgramDetail;
  EventPlanner.closeProgramDetail = closeProgramDetail;
  EventPlanner.updateProgramField = updateProgramField;
  EventPlanner.shareProgram = shareProgram;
  EventPlanner.copyProgramLink = copyProgramLink;
  EventPlanner.removeProgram = removeProgram;
  EventPlanner.printProgram = printProgram;
  EventPlanner.clearPublicProgramFilter = clearPublicProgramFilter;
  EventPlanner.setBigEventTeamAccess = setBigEventTeamAccess;
  EventPlanner.updateVisibilityHelp = updateVisibilityHelp;
  EventPlanner.updateVisibilityChoice = updateVisibilityChoice;
  EventPlanner.openShareSettings = openShareSettings;
  EventPlanner.toggleLiveEdit = toggleLiveEdit;
  EventPlanner.closeShareSettings = closeShareSettings;
  EventPlanner.toggleSharePanel = openShareSettings;
  EventPlanner.scrollToBigEventSection = scrollToBigEventSection;
  EventPlanner.updateTimelineTeam = updateTimelineTeam;
  EventPlanner.saveCustomTimelineTeam = saveCustomTimelineTeam;
  EventPlanner.cancelCustomTimelineTeam = cancelCustomTimelineTeam;
  EventPlanner.addBigEventTag = addBigEventTag;
  EventPlanner.removeBigEventTag = removeBigEventTag;
  EventPlanner.removeBigEventTagFromButton = removeBigEventTagFromButton;
  EventPlanner.downloadIcs = downloadIcs;
  EventPlanner.downloadPublicIcs = downloadPublicIcs;
  EventPlanner.downloadPublicIcsFor = downloadPublicIcsFor;
  EventPlanner.saveShareLinkExpiry = saveShareLinkExpiry;
  EventPlanner.extendShareLink = extendShareLink;
  EventPlanner.toggleShareLinkRevoked = toggleShareLinkRevoked;
  EventPlanner.sendEventReminder = sendEventReminder;
  EventPlanner.addVolunteerSlot = addVolunteerSlot;
  EventPlanner.updateVolunteerSlot = updateVolunteerSlot;
  EventPlanner.removeVolunteerSlot = removeVolunteerSlot;
  EventPlanner.setAllPublicPageSections = setAllPublicPageSections;
  EventPlanner.showPublicQr = showPublicQr;
  EventPlanner.closePublicQr = closePublicQr;
  EventPlanner.printPublicQr = printPublicQr;
  EventPlanner.addLink = addLink;
  EventPlanner.updateLink = updateLink;
  EventPlanner.removeLink = removeLink;
  EventPlanner.setTimelineOpen = setTimelineOpen;
  EventPlanner.toggleTimelineParticipant = toggleTimelineParticipant;
  EventPlanner.selectAllTimelineParticipants = selectAllTimelineParticipants;
  EventPlanner.clearTimelineParticipants = clearTimelineParticipants;
  EventPlanner.toggleBigEventParticipant = toggleBigEventParticipant;
  EventPlanner.selectAllBigEventParticipants = selectAllBigEventParticipants;
  EventPlanner.clearBigEventParticipants = clearBigEventParticipants;
  EventPlanner.exportRsvpsCsv = exportRsvpsCsv;

  function publicEventUrl(slug) {
    const base = window.location.href.split("#")[0];
    return `${base}#event/${encodeURIComponent(slug)}`;
  }

  function programEventUrl(slug, itemId) {
    return `${publicEventUrl(slug)}/program/${encodeURIComponent(itemId)}`;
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
      toast("Event link copied.", "success");
    } catch {
      await appPrompt({
        title: "Copy event link",
        message: "Automatic copy was blocked. Select and copy the link below.",
        label: "Event link",
        value: url,
        confirmLabel: "Done"
      });
    }
  }

  function openPublicPreview(slug) {
    const url = new URL(publicEventUrl(slug));
    url.searchParams.set("preview", "1");
    window.open(url.href, "_blank", "noopener,noreferrer");
  }

  function openEventPreview() {
    syncBigEventFormToState(false);
    const event = plannerState.bigEvent;
    if (!event?.slug) {
      toast("Save the event first to preview its page.", "info");
      return;
    }
    const url = new URL(publicEventUrl(event.slug));
    url.searchParams.set("preview", "1");
    if (typeof window.openUrlPreview === "function") {
      window.openUrlPreview({
        title: `${event.title || "Event"} — page preview`,
        url: url.href,
        note: "Preview only. You can click tabs, program cards, links, and forms inside this preview."
      });
    } else {
      openPublicPreview(event.slug);
    }
  }

  function liveEditValue(id) {
    return document.getElementById(id)?.value ?? "";
  }

  function liveEditMeta() {
    const time = [liveEditValue("big-event-start"), liveEditValue("big-event-end")].filter(Boolean).join(" – ");
    return [liveEditValue("big-event-date"), time, liveEditValue("big-event-location")].filter(Boolean).join(" · ");
  }

  function liveEditSummary() {
    return liveEditValue("big-event-public-summary") || liveEditValue("big-event-summary");
  }

  function liveEditSelectedText(id) {
    const select = document.getElementById(id);
    if (!select) return "";
    return select.selectedOptions?.[0]?.textContent?.trim() || select.options?.[select.selectedIndex]?.textContent?.trim() || "";
  }

  function liveEditProgramTime() {
    const start = liveEditValue("big-event-program-start");
    const duration = Number(liveEditValue("big-event-program-duration")) || 30;
    return timeRange(start, duration) || "Time TBD";
  }

  function liveEditFields() {
    if (activeProgram()) {
      return [
        { key: "programTitle", selector: "#big-event-program-title", label: "Program name", value: liveEditValue("big-event-program-title") },
        { key: "programTeam", selector: "#big-event-program-team", label: "Program sport", value: liveEditSelectedText("big-event-program-team") },
        { key: "programTime", selector: "#big-event-program-start, #big-event-program-duration", label: "Program time", value: liveEditProgramTime() },
        { key: "programOwner", selector: "#big-event-program-owner", label: "Program lead", value: liveEditValue("big-event-program-owner") },
        { key: "programCategory", selector: "#big-event-program-category", label: "Program category", value: liveEditSelectedText("big-event-program-category") },
        { key: "programPublicNotes", selector: "#big-event-program-public-notes", label: "Public notes", value: liveEditValue("big-event-program-public-notes") },
        { key: "programDetails", selector: "#big-event-program-details", label: "Program details", value: liveEditValue("big-event-program-details") },
        { key: "programWatchOut", selector: "#big-event-program-watch-out", label: "What to look out for", value: liveEditValue("big-event-program-watch-out") }
      ];
    }
    return [
      { key: "title", selector: "#big-event-title", label: "Event heading", value: liveEditValue("big-event-title") },
      { key: "summary", selector: "#big-event-public-summary, #big-event-summary", label: "Public summary", value: liveEditSummary() },
      { key: "description", selector: "#big-event-description", label: "Event description", value: liveEditValue("big-event-description") },
      { key: "date", selector: "#big-event-date", label: "Event date", value: liveEditValue("big-event-date") },
      { key: "timeStart", selector: "#big-event-start", label: "Start time", value: liveEditValue("big-event-start") },
      { key: "timeEnd", selector: "#big-event-end", label: "End time", value: liveEditValue("big-event-end") },
      { key: "location", selector: "#big-event-location", label: "Venue", value: liveEditValue("big-event-location") },
      { key: "meetingPoint", selector: "#big-event-meeting", label: "Meeting point", value: liveEditValue("big-event-meeting") },
      { key: "eventLead", selector: "#big-event-lead", label: "Event lead", value: liveEditValue("big-event-lead") },
      { key: "contactEmail", selector: "#big-event-contact", label: "Contact email", value: liveEditValue("big-event-contact") },
      { key: "whatToBring", selector: "#big-event-public-what", label: "What to bring", value: liveEditValue("big-event-public-what") },
      { key: "scheduleNotes", selector: "#big-event-public-schedule", label: "Schedule notes", value: liveEditValue("big-event-public-schedule") },
      { key: "venueNotes", selector: "#big-event-public-venue", label: "Venue notes", value: liveEditValue("big-event-public-venue") },
      { key: "contactNotes", selector: "#big-event-public-contact", label: "Contact on the day", value: liveEditValue("big-event-public-contact") },
      { key: "faq", selector: "#big-event-public-faq", label: "FAQ", value: liveEditValue("big-event-public-faq") }
    ];
  }

  function liveEditMessages(key, target) {
    const caret = typeof target.selectionStart === "number" ? target.selectionStart : null;
    const direct = (field, value = target.value) => [{ field, value, caret, focus: true }];
    switch (key) {
      case "title":
      case "description":
      case "meetingPoint":
      case "eventLead":
      case "contactEmail":
      case "whatToBring":
      case "scheduleNotes":
      case "venueNotes":
      case "contactNotes":
      case "faq":
        return direct(key);
      case "summary":
        return [{ field: "summary", value: liveEditSummary(), caret, focus: true }];
      case "programTitle":
      case "programOwner":
      case "programPublicNotes":
      case "programDetails":
      case "programWatchOut":
        return direct(key);
      case "programTeam":
        return [{ field: "programTeam", value: liveEditSelectedText("big-event-program-team"), focus: true }];
      case "programCategory":
        return [{ field: "programCategory", value: liveEditSelectedText("big-event-program-category"), focus: true }];
      case "programTime":
        return [{ field: "programTime", value: liveEditProgramTime(), focus: true }];
      case "date":
        return [{ field: "date", value: target.value, focus: false }, { field: "meta", value: liveEditMeta(), focus: true }];
      case "timeStart":
      case "timeEnd":
        return [{ field: "time", value: [liveEditValue("big-event-start"), liveEditValue("big-event-end")].filter(Boolean).join(" – "), focus: false }, { field: "meta", value: liveEditMeta(), focus: true }];
      case "location":
        return [{ field: "location", value: target.value, caret, focus: false }, { field: "meta", value: liveEditMeta(), focus: true }];
      default:
        return [];
    }
  }

  function toggleLiveEdit() {
    if (!window.LiveEditPreview) {
      toast("Live edit is unavailable right now.", "error");
      return;
    }
    if (window.LiveEditPreview.isOpen()) {
      window.LiveEditPreview.close();
      return;
    }
    syncBigEventFormToState(false);
    const event = plannerState.bigEvent;
    if (!event?.slug) {
      toast("Save the event first to use live edit.", "info");
      return;
    }
    const url = new URL(publicEventUrl(event.slug));
    url.searchParams.set("preview", "1");
    url.searchParams.set("liveedit", "1");
    window.LiveEditPreview.open({
      kind: "big-event",
      title: event.title || "Big event",
      url: url.href,
      openUrl: publicEventUrl(event.slug),
      slug: event.slug,
      getFields: liveEditFields,
      getMessages: liveEditMessages
    });
  }

  function icsEscape(value) {
    return String(value || "")
      .replace(/\\/g, "\\\\")
      .replace(/\r?\n/g, "\\n")
      .replace(/,/g, "\\,")
      .replace(/;/g, "\\;");
  }

  function icsLocalDateTime(dateValue, minutes) {
    const match = String(dateValue || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return "";
    const normalized = ((Number(minutes) || 0) % 1440 + 1440) % 1440;
    const hours = String(Math.floor(normalized / 60)).padStart(2, "0");
    const mins = String(normalized % 60).padStart(2, "0");
    return `${match[1]}${match[2]}${match[3]}T${hours}${mins}00`;
  }

  function downloadIcs(eventOverride = null) {
    if (!eventOverride) syncBigEventFormToState();
    const event = eventOverride || plannerState.bigEvent;
    if (!event) {
      toast("Open a big event before adding it to a calendar.", "error");
      return;
    }
    if (!event.eventDate) {
      toast("Add an event date before downloading a calendar invite.", "error");
      return;
    }
    const start = parseTimeValue(event.startTime) ?? 9 * 60;
    const parsedEnd = parseTimeValue(event.endTime);
    const end = parsedEnd !== null && parsedEnd > start ? parsedEnd : start + 60;
    const link = event.slug ? publicEventUrl(event.slug) : "";
    const details = [event.publicSummary || event.summary, event.description, event.meetingPoint ? `Meeting point: ${event.meetingPoint}` : "", link].filter(Boolean).join("\n\n");
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Christwood School Athletics//Big Event//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${event.id || event.slug || Date.now()}@christwood-sports`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
      `DTSTART;TZID=Asia/Kolkata:${icsLocalDateTime(event.eventDate, start)}`,
      `DTEND;TZID=Asia/Kolkata:${icsLocalDateTime(event.eventDate, end)}`,
      `SUMMARY:${icsEscape(event.title || "Christwood Athletics event")}`,
      `LOCATION:${icsEscape(event.location || "")}`,
      `DESCRIPTION:${icsEscape(details)}`,
      link ? `URL:${link}` : "",
      "STATUS:CONFIRMED",
      "END:VEVENT",
      "END:VCALENDAR"
    ].filter(Boolean);
    const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${String(event.slug || event.title || "christwood-event").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "christwood-event"}.ics`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Calendar invite downloaded.", "success");
  }

  function downloadPublicIcsFor(slug) {
    const event = (plannerState.publicEvents || []).find(item => item.slug === slug) ||
      (plannerState.publicEvent?.slug === slug ? plannerState.publicEvent : null);
    if (!event) {
      toast("Open the event page first, then try Add to calendar again.", "info");
      return;
    }
    downloadIcs(event);
  }

  function downloadPublicIcs() {
    if (!plannerState.publicEvent) {
      toast("Open an event page before adding it to a calendar.", "error");
      return;
    }
    downloadIcs(plannerState.publicEvent);
  }

  function publicQrUrl() {
    const event = plannerState.bigEvent;
    if (!event?.slug) return "";
    return `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(publicEventUrl(event.slug))}`;
  }

  function showPublicQr() {
    syncBigEventFormToState();
    const event = plannerState.bigEvent;
    if (!event?.id || !event.slug || event.visibility !== "public") {
      toast("Switch who can view this plan to Public, save, then open the signup QR.", "info");
      return;
    }
    const link = publicEventUrl(event.slug);
    const qr = publicQrUrl();
    document.getElementById("big-event-qr-dialog")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "big-event-qr-dialog";
    overlay.className = "fixed inset-0 z-[140] bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4";
    overlay.innerHTML = `<div role="dialog" aria-modal="true" aria-labelledby="big-event-qr-title" class="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
      <div class="border-b border-slate-200 bg-slate-50 px-5 py-4">
        <h3 id="big-event-qr-title" class="font-display text-lg font-bold uppercase text-christwood-blue">Event signup QR</h3>
        <p class="mt-1 text-xs text-slate-500">${esc(event.title || "Big event")}</p>
      </div>
      <div class="space-y-3 p-5 text-center">
        <img src="${qr}" alt="QR code for the public event page" class="mx-auto rounded-xl border border-slate-200 bg-white p-2" width="320" height="320" />
        <p class="break-all text-[11px] font-semibold text-christwood-blue">${esc(link)}</p>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="EventPlanner.printPublicQr()" class="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Print QR</button>
          <button type="button" onclick="EventPlanner.copyPublicLink('${esc(event.slug)}')" class="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Copy link</button>
        </div>
        <button type="button" onclick="EventPlanner.closePublicQr()" class="w-full rounded-xl bg-christwood-blue px-3 py-2.5 text-xs font-bold text-white">Close</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener("click", clickEvent => {
      if (clickEvent.target === overlay) closePublicQr();
    });
  }

  function closePublicQr() {
    document.getElementById("big-event-qr-dialog")?.remove();
  }

  function printPublicQr() {
    const event = plannerState.bigEvent;
    if (!event?.slug) return;
    const win = window.open("", "_blank");
    if (!win) {
      toast("Allow popups to print the QR code.", "error");
      return;
    }
    win.document.write(`<!doctype html><html><head><title>${esc(event.title || "Event signup QR")}</title>
      <style>body{font-family:Arial,sans-serif;margin:32px;text-align:center;color:#0f172a}h1{font-size:22px;margin:0 0 6px}p{font-size:12px;color:#475569;word-break:break-all}img{width:320px;height:320px;margin:20px auto;display:block}@media print{body{margin:12mm}}</style>
      </head><body><h1>${esc(event.title || "Event signup")}</h1><p>Scan to view the event plan and RSVP.</p><img src="${publicQrUrl()}" alt="Event signup QR code" /><p>${esc(publicEventUrl(event.slug))}</p></body></html>`);
    win.document.close();
    win.focus();
    win.print();
  }

  function publicProgramCardsHtml(items, slug, hiddenCount = 0) {
    if (!items?.length) {
      return `<p class="text-sm text-slate-500">The run sheet has not been published yet.</p>`;
    }
    return `<div class="space-y-3">${hiddenCount > 0 ? `<p class="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">Some programs are visible only to their assigned sport teams.</p>` : ""}<div class="grid sm:grid-cols-2 gap-3">${items.map((item, index) => `
      <a href="${esc(programEventUrl(slug, item.id))}" data-live-anchor="program-${esc(item.id)}" onclick="event.preventDefault(); EventPlanner.openPublicEvent('${esc(slug)}', false, '${esc(item.id)}')" class="group flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-christwood-blue hover:shadow-md">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-christwood-blue text-white text-[11px] font-bold">${index + 1}</span>
            <span class="text-[10px] font-bold uppercase tracking-wide text-slate-400">Program ${index + 1}</span>
          </div>
          ${item.shareVisibility === "public" ? `<span class="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700">Shared</span>` : ""}
        </div>
        <h3 class="mt-3 truncate font-display text-lg font-bold leading-tight text-christwood-blue" title="${esc(item.title || "Program")}">${esc(item.title || "Program")}</h3>
        <p class="mt-1 text-xs font-semibold text-slate-500">${esc(item.startTime ? timeRange(item.startTime, item.durationMinutes) : "Time TBD")}${item.teamName ? ` · ${esc(item.teamName)}` : ""}${item.category ? ` · ${esc(item.category)}` : ""}</p>
        ${item.owner ? `<p class="mt-1 text-[11px] font-semibold text-slate-500">Lead: ${esc(item.owner)}</p>` : ""}
        ${item.publicNotes ? `<p class="mt-2 max-h-10 overflow-hidden text-xs text-slate-600">${esc(item.publicNotes.slice(0, 180))}${item.publicNotes.length > 180 ? "…" : ""}</p>` : `<p class="mt-2 text-xs text-slate-400">Open this program for its full plan.</p>`}
        <span class="mt-auto pt-3 text-xs font-bold text-christwood-blue">View program →</span>
      </a>`).join("")}</div></div>`;
  }

  function publicTimelineHtml(items, viewerScope = "full", hiddenCount = 0) {
    if (!items?.length) {
      return `<p class="text-sm text-slate-500">${viewerScope === "full" ? "The run sheet has not been published yet." : "Detailed run-sheet points are not shared with you."}</p>`;
    }
    return `<div class="space-y-3">${hiddenCount > 0 ? `<p class="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">Some run-sheet points are visible only to their assigned sport teams.</p>` : ""}${items.map((item, index) => `
      <div class="rounded-xl border border-slate-200 bg-white p-4" data-live-anchor="program-${esc(item.id)}">
        <div class="flex flex-wrap items-center gap-2">
          <span class="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-christwood-blue text-white text-xs font-bold">${index + 1}</span>
          <span class="text-sm font-bold text-christwood-blue" data-live-field="programTime">${esc(item.startTime ? timeRange(item.startTime, item.durationMinutes) : "Time TBD")}</span>
          <span class="px-2 py-0.5 rounded-full bg-sky-50 text-[10px] font-bold uppercase text-sky-700" data-live-field="programTeam" data-live-reveal ${item.teamName ? "" : "hidden"}>${esc(item.teamName)}</span>
          <span class="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold uppercase text-slate-600" data-live-field="programCategory" data-live-reveal ${item.category ? "" : "hidden"}>${esc(item.category)}</span>
          <span class="text-[11px] text-slate-500" data-live-field="programOwner" data-live-reveal ${item.owner ? "" : "hidden"}>${item.owner ? `Lead: ${esc(item.owner)}` : ""}</span>
        </div>
        <h3 class="font-display text-lg font-bold text-slate-900 mt-2" data-live-field="programTitle">${esc(item.title || "Planner point")}</h3>
        <div class="mt-2 space-y-2" data-live-anchor="program-${esc(item.id)}-notes">
          <p class="text-sm text-slate-600 mt-1 whitespace-pre-line" data-live-field="programDetails" data-live-reveal ${item.details ? "" : "hidden"}>${esc(item.details || "")}</p>
          <div class="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-slate-700 whitespace-pre-line" data-live-field="programPublicNotes" data-live-reveal ${item.publicNotes ? "" : "hidden"}>${esc(item.publicNotes || "")}</div>
          <p class="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2 mt-2 whitespace-pre-line" data-live-reveal ${item.watchOut ? "" : "hidden"}><strong>Look out for:</strong> <span data-live-field="programWatchOut">${esc(item.watchOut || "")}</span></p>
        </div>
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

  function publicEventSectionsHtml(event) {
    const sections = event.publicSections && typeof event.publicSections === "object" ? event.publicSections : {};
    const faq = Array.isArray(sections.faq) ? sections.faq.filter(item => item?.question) : [];
    const cards = [
      ["whatToBring", "What to bring", sections.whatToBring],
      ["scheduleNotes", "Schedule notes", sections.scheduleNotes],
      ["venueNotes", "Venue notes", sections.venueNotes],
      ["contactNotes", "Contact on the day", sections.contactNotes]
    ].filter(([, , value]) => String(value || "").trim());
    if (!cards.length && !faq.length && !sections.mapUrl) return "";
    return `<section class="rounded-2xl border border-slate-200 bg-white p-5" data-live-anchor="goodToKnow">
      <h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">Good to know</h2>
      <div class="mt-3 grid sm:grid-cols-2 gap-3">
        ${cards.map(([key, label, value]) => `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3"><h3 class="text-[10px] font-bold uppercase tracking-wide text-slate-500">${esc(label)}</h3><p data-live-field="${key}" class="mt-1 text-sm text-slate-700 whitespace-pre-line">${esc(value)}</p></div>`).join("")}
        ${sections.mapUrl && safeLink(sections.mapUrl) ? `<div class="rounded-xl border border-sky-200 bg-sky-50 p-3"><h3 class="text-[10px] font-bold uppercase tracking-wide text-sky-700">Venue map</h3><a href="${esc(safeLink(sections.mapUrl))}" target="_blank" rel="noopener noreferrer" class="mt-1 inline-flex text-sm font-bold text-christwood-blue underline">Open in Maps ↗</a></div>` : ""}
      </div>
      ${faq.length ? `<div data-live-field="faq" class="mt-4 space-y-2">${faq.map(item => `<details class="rounded-xl border border-slate-200 p-3"><summary class="cursor-pointer text-sm font-bold text-slate-800">${esc(item.question)}</summary><p class="mt-2 text-sm text-slate-600 whitespace-pre-line">${esc(item.answer || "Please contact the Athletics Office for more information.")}</p></details>`).join("")}</div>` : ""}
    </section>`;
  }

  function publicEventContent(event) {
    const visibility = visibilityInfo(event.visibility);
    const isPublicPage = event.visibility === "public";
    const pageSettings = normalizePublicPageSettings(event.publicSections?.pageSettings);
    const showRsvp = Boolean(pageSettings.rsvp);
    const showVolunteer = Boolean(pageSettings.volunteer);
    const showTicket = Boolean(pageSettings.tickets) && Boolean(event.ticketUrl) && typeof safeExternalUrl === "function";
    const viewerScope = isPublicPage ? "full" : event.viewerScope || (event.canManage ? "full" : "overview");
    const viewerTeams = (event.teamAccess || []).map(row => row.teamName).filter(Boolean);
    const allTimeline = Array.isArray(event.timeline) ? event.timeline : [];
    const visibleTimeline = event.canManage
      ? allTimeline
      : allTimeline.filter(item => !["private", "staff"].includes(item.shareVisibility || "inherit"));
    const activeProgramId = plannerState.activeProgramPublicId;
    const activeProgram = pageSettings.programs && activeProgramId ? visibleTimeline.find(item => String(item.id) === String(activeProgramId)) : null;
    const timeline = activeProgram ? [activeProgram] : visibleTimeline;
    const team = (Array.isArray(event.collaborators) ? event.collaborators : []).filter(member => member?.name);
    const volunteerSlots = Array.isArray(event.volunteerSlots) ? event.volunteerSlots : [];
    const slotCounts = event.volunteerSlotCounts && typeof event.volunteerSlotCounts === "object" ? event.volunteerSlotCounts : {};
    const volunteerSlotOptions = volunteerSlots.map(slot => {
      const taken = Number(slotCounts[slot.id]) || 0;
      const capacity = Number(slot.capacity) || 0;
      const full = capacity > 0 && taken >= capacity;
      const remaining = capacity > 0 ? Math.max(0, capacity - taken) : null;
      return `<option value="${esc(slot.id)}" ${full ? "disabled" : ""}>${esc(slot.label || "Volunteer role")}${full ? " — full" : remaining !== null ? ` — ${remaining} place${remaining === 1 ? "" : "s"} left` : ""}</option>`;
    }).join("");
    const responseOptions = [
      showRsvp ? `<option value="attending">Attending</option><option value="maybe">Maybe</option><option value="not_attending">Not attending</option>` : "",
      showVolunteer ? `<option value="volunteer">I can volunteer</option>` : ""
    ].join("");
    const showResponseForm = isPublicPage && event.status !== "Cancelled" && (showRsvp || showVolunteer);
    const showResponseCard = isPublicPage && (showRsvp || showVolunteer || showTicket);
    const showEventInfo = Boolean(pageSettings.eventInfo);
    const showAside = showEventInfo || showResponseCard || !isPublicPage;
    const responseCardTitle = showRsvp && showVolunteer ? "RSVP / volunteer" : showVolunteer ? "Volunteer signup" : showRsvp ? "RSVP" : "Tickets";
    const programBanner = activeProgram
      ? `<div class="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs text-sky-900"><div><strong>Showing one program:</strong> ${esc(activeProgram.title || "Program")}. The rest of the run sheet is hidden from this link.</div><button type="button" onclick="EventPlanner.clearPublicProgramFilter()" class="rounded-lg border border-sky-300 bg-white px-3 py-1.5 font-bold text-sky-800 hover:bg-sky-100">View full event</button></div>`
      : pageSettings.programs && activeProgramId
        ? `<div class="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">That program is not available on this page. <button type="button" onclick="EventPlanner.clearPublicProgramFilter()" class="font-bold underline">View the full event</button>.</div>`
        : "";
    const accessNotice = isPublicPage
      ? ""
      : viewerScope === "full"
        ? ""
        : viewerScope === "team"
          ? `<div class="mb-6 rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs text-sky-900"><strong>Your sport's detailed plan.</strong> You can see run-sheet points for ${viewerTeams.length ? esc(viewerTeams.join(", ")) : "your assigned sport"}. Other sports' detailed points are hidden.</div>`
          : `<div class="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700"><strong>Event overview.</strong> Detailed run-sheet points are visible only to the assigned sport teams.</div>`;
    const details = [
      ["date", "Date", event.eventDate],
      ["time", "Time", [event.startTime, event.endTime].filter(Boolean).join(" – ")],
      ["location", "Venue", event.location],
      ["meetingPoint", "Meeting point", event.meetingPoint],
      ["eventLead", "Event lead", event.eventLead],
      ["contactEmail", "Contact", event.contactEmail]
    ].filter(([, , value]) => value);
    return `
      ${isPublicPage ? "" : `<div class="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900"><strong>${visibility.label} event plan.</strong> ${visibility.detail}</div>`}
      ${programBanner}
      ${activeProgram || !pageSettings.programs ? "" : accessNotice}
      <div class="grid ${showAside ? "lg:grid-cols-[2fr_1fr]" : ""} gap-6">
        <div class="space-y-6">
          ${pageSettings.summary && (event.publicSummary || event.summary) ? `<div class="rounded-2xl border border-slate-200 bg-white p-5" data-live-anchor="summary"><p data-live-field="summary" class="text-sm text-slate-700 whitespace-pre-line">${esc(event.publicSummary || event.summary)}</p></div>` : ""}
          ${pageSettings.description && event.description && !activeProgram ? `<section class="rounded-2xl border border-slate-200 bg-white p-5" data-live-anchor="description"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">About this event</h2><p data-live-field="event-description" class="text-sm text-slate-600 mt-2 whitespace-pre-line">${esc(event.description)}</p></section>` : ""}
          ${pageSettings.goodToKnow && !activeProgram ? publicEventSectionsHtml(event) : ""}
          ${pageSettings.programs ? `<section class="rounded-2xl border border-slate-200 bg-white p-5" data-live-anchor="programs"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">${activeProgram ? "Program" : "Programs"}</h2><p class="text-xs text-slate-500 mt-1">${activeProgram ? "This program only. The rest of the run sheet is hidden from this link." : "Choose a program to see its full plan, students, and notes."}</p><div class="mt-4">${activeProgram ? publicTimelineHtml(timeline, viewerScope, 0) : publicProgramCardsHtml(timeline, event.slug, Number(event.hiddenTimelineCount) || 0)}</div></section>` : ""}
          ${pageSettings.checklist && !activeProgram && event.checklist?.length ? `<section class="rounded-2xl border border-slate-200 bg-white p-5" data-live-anchor="checklist"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">Checklist</h2><div class="mt-4">${publicChecklistHtml(event.checklist)}</div></section>` : ""}
          ${!activeProgram && !isPublicPage && event.logisticsNotes && viewerScope !== "overview" ? `<section class="rounded-2xl border border-slate-200 bg-white p-5"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">Logistics</h2><p class="text-sm text-slate-600 mt-2 whitespace-pre-line">${esc(event.logisticsNotes)}</p></section>` : ""}
          ${pageSettings.links && !activeProgram && publicLinksHtml(event.links) ? `<section class="rounded-2xl border border-slate-200 bg-white p-5" data-live-anchor="links"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">Links and documents</h2><div class="mt-3">${publicLinksHtml(event.links)}</div></section>` : ""}
          ${pageSettings.team && !activeProgram && team.length ? `<section class="rounded-2xl border border-slate-200 bg-white p-5" data-live-anchor="team"><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue">Event team</h2><p class="text-xs text-slate-500 mt-1">Who is leading each part of the event.</p><div class="mt-3 space-y-2">${team.map(member => `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3"><div class="flex flex-wrap items-center gap-2"><span class="text-sm font-bold text-slate-800">${esc(member.name)}</span>${member.isLead || member.eventRole === "Lead" ? `<span class="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">Lead</span>` : ""}</div><div class="text-[11px] text-slate-500">${esc(member.eventRole || "Team")}${member.responsibility ? ` · ${esc(member.responsibility)}` : ""}</div></div>`).join("")}</div></section>` : ""}
        </div>
        ${showAside ? `<aside class="space-y-4">
          ${showEventInfo ? `<section class="rounded-2xl border border-slate-200 bg-white p-5" data-live-anchor="eventInfo">
            <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Event information</h2>
            <dl class="mt-3 space-y-2 text-sm">${details.map(([key, label, value]) => `<div><dt class="text-[10px] font-bold uppercase text-slate-500">${esc(label)}</dt><dd data-live-field="${key}" class="text-slate-800 font-semibold">${esc(value)}</dd></div>`).join("")}</dl>
            <div class="mt-4 flex flex-wrap gap-2">
              ${event.publicSections?.mapUrl && safeLink(event.publicSections.mapUrl) ? `<a href="${esc(safeLink(event.publicSections.mapUrl))}" target="_blank" rel="noopener noreferrer" class="px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Open in Maps ↗</a>` : ""}
              ${event.eventDate ? `<button type="button" onclick="EventPlanner.downloadPublicIcs()" class="px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">Add to calendar</button>` : ""}
            </div>
            ${event.canManage && !window.cswIsPreviewMode?.() ? `<button type="button" onclick="EventPlanner.openBigEvent('${esc(event.id)}')" class="mt-3 w-full px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Edit this project</button>` : ""}
          </section>` : ""}
          ${isPublicPage ? (showResponseCard ? `<section class="rounded-2xl border border-slate-200 bg-white p-5" data-live-anchor="rsvp">
            <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">${responseCardTitle}</h2>
            ${showRsvp || showVolunteer ? `<p class="text-xs text-slate-500 mt-1">${Number(event.rsvpCount) || 0} response(s) so far. Submit again with the same email to update your answer.</p>` : ""}
            ${showTicket ? `<a href="${esc(safeExternalUrl(event.ticketUrl))}" target="_blank" rel="noopener noreferrer" class="mt-3 inline-block px-3 py-2 rounded-lg bg-amber-400 text-slate-950 text-xs font-bold">Tickets / reserve a seat ↗</a>` : ""}
            ${event.status === "Cancelled" ? `<p class="text-xs text-rose-700 mt-2">This event has been cancelled.</p>` : showResponseForm ? `
            <form onsubmit="event.preventDefault(); EventPlanner.submitPublicRsvp(this)" class="mt-3 space-y-2">
              <input name="name" required maxlength="160" placeholder="Your name" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <input name="email" type="email" required maxlength="320" placeholder="Email address" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <select name="role" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"><option value="Student">Student</option><option value="Parent">Parent</option><option value="Coach">Coach</option><option value="Community">Community</option></select>
              ${showRsvp ? `<select name="response" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">${responseOptions}</select>` : `<input type="hidden" name="response" value="volunteer" />`}
              ${showVolunteer && volunteerSlotOptions ? `<select name="volunteer_slot" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"><option value="">Volunteer role (optional)</option>${volunteerSlotOptions}</select>` : ""}
              <textarea name="notes" rows="2" maxlength="2000" placeholder="${showVolunteer ? "Notes or volunteer offer" : "Notes (optional)"}" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"></textarea>
              <button type="submit" class="w-full px-3 py-2.5 rounded-xl bg-christwood-blue text-white text-xs font-bold">${showRsvp ? "Send response" : "Sign up to volunteer"}</button>
            </form>` : ""}
          </section>` : "") : `<section class="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 class="font-display text-xl font-bold uppercase text-christwood-blue">Event access</h2>
            <p class="mt-2 text-xs text-slate-600">${visibility.detail}</p>
            <p class="mt-2 text-xs text-slate-500">RSVP and volunteer signup are only available on the public event page.</p>
          </section>`}
        </aside>` : ""}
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
      const cached = raw ? JSON.parse(raw) : null;
      return cached?.visibility === "public" ? cached : null;
    } catch {
      return null;
    }
  }

  function writePublicEventCache(slug, event) {
    if (!slug || !event || event.visibility !== "public") return;
    try {
      localStorage.setItem(`${PUBLIC_EVENT_CACHE_PREFIX}${slug}`, JSON.stringify(event));
    } catch {}
  }

  async function loadPublicBigEvents(force = false) {
    if (!supabaseClient) return readPublicEventsCache();
    if (!force && plannerState.publicEvents.length && Date.now() - plannerState.publicEventsLoadedAt < 5 * 60 * 1000) {
      return plannerState.publicEvents;
    }
    const { data, error } = await supabaseClient.rpc("list_public_csw_big_events", { p_days: 60 });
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

  async function waitForSupabaseClient(timeoutMs = 2500) {
    const started = Date.now();
    while (!supabaseClient && Date.now() - started < timeoutMs) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return supabaseClient;
  }

  async function openPublicEvent(slug, fromHistory = false, programId = null) {
    const view = document.getElementById("big-event-view");
    const content = document.getElementById("public-big-event-content");
    if (!view || !content) return;
    plannerState.activeProgramPublicId = programId ? String(programId) : null;
    content.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading event…</div>`;
    ["public-view", "sport-detail-view", "custom-page-view", "page-editor-view", "big-event-editor-view", "team-chat-view", "student-portal-view", "parent-portal-view", "feature-guide-view", "admin-view"].forEach(id => document.getElementById(id)?.classList.add("hidden"));
    view.classList.remove("hidden");
    const online = navigator.onLine;
    await waitForSupabaseClient();
    if (supabaseClient) {
      try { await supabaseClient.auth.getSession(); } catch {}
    }
    let data = null;
    let unavailable = false;
    if (supabaseClient && online) {
      let result = await supabaseClient.rpc("get_public_csw_big_event", { p_slug: slug });
      if (!result.error && !result.data) {
        await new Promise(resolve => setTimeout(resolve, 350));
        try { await supabaseClient.auth.getSession(); } catch {}
        result = await supabaseClient.rpc("get_public_csw_big_event", { p_slug: slug });
      }
      if (result.error) {
        data = readPublicEventCache(slug);
      } else {
        data = result.data || null;
        unavailable = !data;
      }
    } else {
      data = readPublicEventCache(slug);
    }
    if (!data) {
      if (unavailable) {
        try { localStorage.removeItem(`${PUBLIC_EVENT_CACHE_PREFIX}${slug}`); } catch {}
      }
      view.classList.add("hidden");
      if (!fromHistory) history.replaceState(null, "", window.location.pathname + window.location.search);
      toast(online
        ? "That event page is not available. If the event is private, sign in as the owner or an assigned staff member."
        : "You are offline and this event is not saved on this device.", "error");
      switchMainView("public", true);
      return;
    }
    if (data.visibility === "public") {
      writePublicEventCache(slug, data);
    } else {
      try { localStorage.removeItem(`${PUBLIC_EVENT_CACHE_PREFIX}${slug}`); } catch {}
    }
    plannerState.publicOpen = true;
    plannerState.activeSlug = slug;
    plannerState.publicEvent = data;
    if (data.visibility === "public" && !data.canManage && !window.cswIsPreviewMode?.() && supabaseClient) {
      supabaseClient.rpc("record_csw_big_event_view", { p_slug: slug }).then(() => {}, () => {});
    }
    if (typeof setPortalDocumentTitle === "function") setPortalDocumentTitle(data.title);
    document.getElementById("public-big-event-kicker").textContent = "Big event";
    document.getElementById("public-big-event-title").textContent = data.title;
    document.getElementById("public-big-event-title").dataset.liveField = "title";
    document.getElementById("public-big-event-summary").textContent = data.publicSummary || data.summary || "";
    document.getElementById("public-big-event-summary").dataset.liveField = "summary";
    const meta = [data.eventDate, [data.startTime, data.endTime].filter(Boolean).join(" – "), data.location].filter(Boolean).join(" · ");
    document.getElementById("public-big-event-meta").textContent = meta;
    document.getElementById("public-big-event-meta").dataset.liveField = "meta";
    content.innerHTML = publicEventContent(data);
    if (!fromHistory) {
      const hash = `#event/${encodeURIComponent(slug)}${programId ? `/program/${encodeURIComponent(programId)}` : ""}`;
      history.pushState({ christwoodBigEvent: true, slug, programId }, "", hash);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function clearPublicProgramFilter() {
    if (!plannerState.activeSlug) return;
    openPublicEvent(plannerState.activeSlug, false, null);
  }

  function syncBigEventWithLocation() {
    const match = window.location.hash.match(/^#event\/([^/]+)(?:\/program\/([^/]+))?$/);
    if (!match) {
      if (plannerState.publicOpen) {
        plannerState.publicOpen = false;
        plannerState.activeSlug = null;
        plannerState.activeProgramPublicId = null;
        document.getElementById("big-event-view")?.classList.add("hidden");
        if (document.getElementById("public-view")?.classList.contains("hidden")) switchMainView("public", true);
      }
      return;
    }
    const slug = decodeURIComponent(match[1]);
    const programId = match[2] ? decodeURIComponent(match[2]) : null;
    if (plannerState.publicOpen && plannerState.activeSlug === slug && plannerState.activeProgramPublicId === programId && !document.getElementById("big-event-view")?.classList.contains("hidden")) return;
    openPublicEvent(slug, true, programId);
  }

  function closePublicEvent() {
    plannerState.publicOpen = false;
    plannerState.activeSlug = null;
    plannerState.activeProgramPublicId = null;
    history.replaceState(null, "", window.location.pathname + window.location.search);
    if (typeof setPortalDocumentTitle === "function") setPortalDocumentTitle("");
    switchMainView("public", true);
  }

  function resetPublicState() {
    plannerState.publicOpen = false;
    plannerState.activeSlug = null;
    plannerState.activeProgramPublicId = null;
  }

  async function submitPublicRsvp(form) {
    if (!form || !plannerState.activeSlug) return;
    const values = Object.fromEntries(new FormData(form).entries());
    const { error } = await supabaseClient.rpc("submit_csw_big_event_rsvp_v2", {
      p_slug: plannerState.activeSlug,
      p_name: values.name || "",
      p_email: values.email || "",
      p_role: values.role || "",
      p_response: values.response || "attending",
      p_notes: values.notes || "",
      p_volunteer_slot: values.volunteer_slot || ""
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
  EventPlanner.openEventPreview = openEventPreview;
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
