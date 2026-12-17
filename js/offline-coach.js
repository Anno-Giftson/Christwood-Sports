// Offline coach packet: caches assigned rosters, schedules, and coach notes,
// then syncs queued notes when the browser reconnects.
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function" ? escapeHtml(value) : String(value ?? ""));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const sb = () => (typeof supabaseClient !== "undefined" ? supabaseClient : null);
  const session = () => (typeof currentSession !== "undefined" ? currentSession : null);
  const appState = () => (typeof state !== "undefined" ? state : {});
  const key = suffix => `christwood_coach_${suffix}:${session()?.id || "guest"}`;

  function assignedTeams() {
    if (!session()) return [];
    if (session().role === "AD") return appState().teams || [];
    const ids = [...new Set([...(session().assignedTeamIds || []), session().teamId].filter(Boolean))];
    return (appState().teams || []).filter(team => ids.includes(team.id));
  }

  function readJson(storageKey, fallback) {
    try { return JSON.parse(localStorage.getItem(storageKey) || "null") ?? fallback; } catch { return fallback; }
  }

  function packet() {
    return readJson(key("packet_v1"), null);
  }

  function queue() {
    return readJson(key("note_queue_v1"), []);
  }

  function savePacket() {
    const teams = assignedTeams();
    if (!teams.length) return toast("No assigned programs are available to cache.", "error");
    const teamIds = new Set(teams.map(team => team.id));
    const today = new Date().toISOString().slice(0, 10);
    const payload = {
      savedAt: new Date().toISOString(),
      teams: teams.map(team => ({ id: team.id, name: team.name, roster: team.roster || [] })),
      games: (appState().games || []).filter(game => teamIds.has(game.teamId) && String(game.date || "") >= today).slice(0, 80),
      practices: (appState().practices || []).filter(item => teamIds.has(item.teamId) && String(item.date || "") >= today).slice(0, 80)
    };
    try {
      localStorage.setItem(key("packet_v1"), JSON.stringify(payload));
      toast("Coach packet saved for offline use.", "success");
      renderCard();
    } catch (error) {
      toast("Could not save the offline packet: " + error.message, "error");
    }
  }

  function queueNote(payload) {
    const rows = queue();
    rows.push({ ...payload, queuedAt: new Date().toISOString() });
    localStorage.setItem(key("note_queue_v1"), JSON.stringify(rows.slice(-300)));
    toast(navigator.onLine ? "Note saved." : "Note queued until you reconnect.", "success");
    if (navigator.onLine) flushNotes();
    renderCard();
  }

  async function flushNotes() {
    if (!navigator.onLine || !sb() || !session()) return 0;
    const rows = queue();
    if (!rows.length) return 0;
    const remaining = [];
    let synced = 0;
    for (const row of rows) {
      const table = row.kind === "attendance" ? "csw_coach_attendance_notes" : "csw_coach_roster_notes";
      const payload = row.kind === "attendance"
        ? { practice_id: row.practiceId, team_id: row.teamId, student_email: row.studentEmail, note: row.note, updated_by: session().id, updated_at: new Date().toISOString() }
        : { team_id: row.teamId, student_email: row.studentEmail, note: row.note, updated_by: session().id, updated_at: new Date().toISOString() };
      const { error } = await sb().from(table).upsert(payload, { onConflict: row.kind === "attendance" ? "practice_id,team_id,student_email" : "team_id,student_email" });
      if (error) remaining.push(row);
      else synced += 1;
    }
    localStorage.setItem(key("note_queue_v1"), JSON.stringify(remaining));
    if (synced) toast(`${synced} offline coach note${synced === 1 ? "" : "s"} synced.`, "success");
    renderCard();
    return synced;
  }

  function status() {
    const saved = packet();
    return {
      online: navigator.onLine,
      savedAt: saved?.savedAt || "",
      teams: saved?.teams?.length || 0,
      queued: queue().length
    };
  }

  function cardHtml() {
    const info = status();
    return `<div id="offline-coach-card" class="rounded-xl border border-slate-200 bg-white p-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div><h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Offline coach packet</h3><p class="text-[11px] text-slate-500 mt-1">Cache assigned rosters and schedules. Notes written offline sync when the connection returns.</p></div>
        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${info.online ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}">${info.online ? "Online" : "Offline"}</span>
      </div>
      <div class="mt-3 grid grid-cols-3 gap-2 text-center text-[10px]">
        <div class="rounded-lg bg-slate-50 p-2"><div class="text-lg font-bold text-slate-900">${info.teams}</div><div class="uppercase text-slate-500">Teams</div></div>
        <div class="rounded-lg bg-slate-50 p-2"><div class="text-lg font-bold text-slate-900">${info.queued}</div><div class="uppercase text-slate-500">Queued notes</div></div>
        <div class="rounded-lg bg-slate-50 p-2"><div class="text-lg font-bold text-slate-900">${info.savedAt ? new Date(info.savedAt).toLocaleDateString() : "—"}</div><div class="uppercase text-slate-500">Packet saved</div></div>
      </div>
      <div class="mt-3 flex flex-wrap gap-2">
        <button type="button" onclick="OfflineCoach.savePacket()" class="px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save packet</button>
        <button type="button" onclick="OfflineCoach.flushNotes()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Sync notes</button>
      </div>
      <div id="offline-coach-message" class="mt-2 text-[11px] text-slate-500">${info.queued ? `${info.queued} note${info.queued === 1 ? "" : "s"} waiting to sync.` : "No notes waiting to sync."}</div>
    </div>`;
  }

  function renderCard(targetId = "offline-coach-host") {
    const target = $(targetId);
    if (target) target.innerHTML = cardHtml();
  }

  function init() {
    window.addEventListener("online", () => { flushNotes(); renderCard(); });
    window.addEventListener("offline", () => renderCard());
    setTimeout(() => flushNotes(), 1500);
  }

  window.OfflineCoach = { savePacket, queueNote, flushNotes, status, cardHtml, renderCard, init };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
