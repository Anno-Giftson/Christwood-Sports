// Public game-day live page and the staff scoring log.
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function" ? escapeHtml(value) : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const sb = () => (typeof supabaseClient !== "undefined" ? supabaseClient : null);
  const appState = () => (typeof state !== "undefined" ? state : {});
  const teamName = id => (appState().teams || []).find(team => team.id === id)?.name || "Christwood";
  const gameFor = id => (appState().games || []).find(game => String(game.id) === String(id));
  const fmtDate = value => {
    if (!value) return "Date TBD";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };

  function shareUrl(gameId) {
    const url = new URL(location.href);
    url.hash = `game-day-live=${encodeURIComponent(gameId)}`;
    return url.href;
  }

  async function load(gameId) {
    const game = gameFor(gameId);
    if (!game) throw new Error("This contest is not in the public schedule.");
    const [live, events, matchDay] = await Promise.all([
      sb().from("csw_live_games").select("*").eq("game_id", String(gameId)).maybeSingle(),
      sb().from("csw_live_events").select("*").eq("game_id", String(gameId)).order("created_at", { ascending: false }).limit(120),
      sb().from("csw_match_day").select("*").eq("game_id", String(gameId)).maybeSingle()
    ]);
    return { game, live: live.data || null, events: events.data || [], matchDay: matchDay.data || null };
  }

  function embedUrl(value) {
    if (!value) return "";
    if (window.OperationsTools?.safeEmbedUrl) return window.OperationsTools.safeEmbedUrl(value);
    try {
      const url = new URL(value);
      if (url.hostname.includes("youtube.com") && url.searchParams.get("v")) return `https://www.youtube.com/embed/${url.searchParams.get("v")}`;
      if (url.hostname === "youtu.be") return `https://www.youtube.com/embed/${url.pathname.slice(1)}`;
      return url.protocol === "https:" ? url.href : "";
    } catch {
      return "";
    }
  }

  function rosterRows(game, matchDay) {
    if (Array.isArray(matchDay?.roster_public) && matchDay.roster_public.length) return matchDay.roster_public;
    const team = (appState().teams || []).find(item => item.id === game.teamId);
    return (team?.roster || []).map(player => ({ name: player.name, number: player.number, position: player.position, grade: player.grade }));
  }

  function render(data) {
    const { game, live, events, matchDay } = data;
    const score = live ? `${Number(live.home_score) || 0} – ${Number(live.away_score) || 0}` : game.status === "Final" && game.cswScore != null ? `${game.cswScore} – ${game.oppScore}` : "";
    const embed = embedUrl(matchDay?.stream_embed_url || "");
    const roster = rosterRows(game, matchDay);
    return `<div class="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-7">
      <div class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div><span class="text-[10px] font-extrabold uppercase tracking-widest text-christwood-royal">${live ? "● Live now" : game.status === "Final" ? "Final result" : "Game day"}</span><h2 class="font-display text-2xl font-bold uppercase text-christwood-blue mt-1">${esc(teamName(game.teamId))} <span class="text-slate-400">${game.homeAway === "Away" ? "@" : "vs"}</span> ${esc(game.opponent || "Opponent")}</h2><p class="text-xs text-slate-500 mt-1">${esc(fmtDate(game.date))}${game.time ? ` · ${esc(game.time)}` : ""}${game.location ? ` · ${esc(game.location)}` : ""}</p></div>
        <div class="flex flex-wrap gap-2"><button type="button" onclick="GameDayLive.copyLink('${esc(game.id)}')" class="rounded-xl bg-christwood-blue px-3 py-2 text-xs font-bold text-white">Copy live link</button><button type="button" onclick="GameDayLive.close()" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700">Close</button></div>
      </div>
      ${score ? `<div class="mt-4 rounded-2xl bg-slate-950 p-5 text-center text-white"><div class="font-display text-5xl font-bold">${esc(score)}</div><div class="mt-1 text-xs font-bold uppercase tracking-wider text-sky-300">${esc(live?.period || game.status || "")}${live?.clock ? ` · ${esc(live.clock)}` : ""}</div>${live?.note ? `<div class="mt-2 text-sm text-slate-200">${esc(live.note)}</div>` : ""}</div>` : ""}
      ${matchDay?.recap ? `<div class="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4"><div class="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Recap</div><p class="mt-1 whitespace-pre-line text-sm text-emerald-900">${esc(matchDay.recap)}</p></div>` : ""}
      ${embed ? `<div class="mt-4 aspect-video overflow-hidden rounded-xl border border-slate-200 bg-black"><iframe src="${esc(embed)}" title="Live stream" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen class="h-full w-full"></iframe></div>` : matchDay?.stream_url ? `<a href="${esc(matchDay.stream_url)}" target="_blank" rel="noopener noreferrer" class="mt-4 inline-block rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-white">Watch stream ↗</a>` : ""}
      <div class="mt-5 grid gap-4 lg:grid-cols-2">
        <div class="rounded-xl border border-slate-200 p-4"><h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Venue & notes</h3><p class="mt-2 whitespace-pre-line text-xs text-slate-600">${esc(matchDay?.venue_info || game.location || "Venue not posted")}${matchDay?.notes ? `\n\n${esc(matchDay.notes)}` : ""}</p></div>
        <div class="rounded-xl border border-slate-200 p-4"><h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Roster</h3><div class="mt-2 max-h-64 overflow-y-auto text-xs">${roster.length ? roster.map(player => `<div class="flex items-center justify-between border-b border-slate-100 py-1"><span>${player.number ? `#${esc(player.number)} ` : ""}${esc(player.name || "")}</span><span class="text-slate-500">${esc(player.position || "")}${player.grade ? ` · ${esc(player.grade)}` : ""}</span></div>`).join("") : `<p class="text-slate-500">Roster not posted.</p>`}</div></div>
      </div>
      <div class="mt-4 rounded-xl border border-slate-200 p-4"><h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Play-by-play / scoring log</h3><div class="mt-2 space-y-2">${events.length ? events.map(event => `<div class="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-slate-50 p-2 text-xs"><div><span class="font-bold text-slate-800">${esc(event.event_type || "note")}</span>${event.message ? `<span class="text-slate-600"> · ${esc(event.message)}</span>` : ""}</div><div class="text-[10px] text-slate-500">${event.home_score != null || event.away_score != null ? `${event.home_score ?? 0}–${event.away_score ?? 0} · ` : ""}${esc(event.period || "")}${event.clock ? ` · ${esc(event.clock)}` : ""} · ${esc(new Date(event.created_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}</div></div>`).join("") : `<p class="text-xs text-slate-500">No scoring updates yet.</p>`}</div></div>
    </div>`;
  }

  async function open(gameId) {
    if (!sb()) return toast("The portal is not connected.", "error");
    let modal = $("game-day-live-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "game-day-live-modal";
      modal.className = "fixed inset-0 z-[340] flex items-center justify-center bg-slate-950/70 p-4";
      document.body.appendChild(modal);
      modal.addEventListener("click", event => { if (event.target === modal) close(); });
    }
    modal.innerHTML = `<div class="rounded-2xl bg-white p-6 text-sm text-slate-500">Loading live page...</div>`;
    try {
      const data = await load(gameId);
      modal.innerHTML = render(data);
    } catch (error) {
      modal.innerHTML = `<div class="rounded-2xl bg-white p-6 text-sm text-rose-700">${esc(error.message)}</div>`;
    }
  }

  function close() {
    $("game-day-live-modal")?.remove();
    if (/^#game-day-live=/.test(location.hash || "")) history.replaceState(null, "", location.pathname + location.search);
  }

  async function copyLink(gameId) {
    const url = shareUrl(gameId);
    try {
      await navigator.clipboard.writeText(url);
      toast("Live page link copied.", "success");
    } catch {
      const field = document.createElement("textarea");
      field.value = url;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      try { document.execCommand("copy"); } catch {}
      field.remove();
      toast("Live page link copied.", "success");
    }
  }

  async function addEvent(event) {
    event.preventDefault();
    const form = event.target;
    const game = gameFor(form.elements.game_id.value);
    if (!game) return toast("Choose a contest.", "error");
    const payload = {
      game_id: String(game.id),
      team_id: game.teamId,
      event_type: form.elements.event_type.value,
      message: form.elements.message.value.trim().slice(0, 1000),
      home_score: form.elements.home_score.value === "" ? null : Number(form.elements.home_score.value),
      away_score: form.elements.away_score.value === "" ? null : Number(form.elements.away_score.value),
      period: form.elements.period.value.trim().slice(0, 40),
      clock: form.elements.clock.value.trim().slice(0, 20),
      created_by: (typeof currentSession !== "undefined" ? currentSession?.id : null) || null
    };
    const { error } = await sb().from("csw_live_events").insert(payload);
    if (error) return toast("Could not save the live event: " + error.message, "error");
    toast("Live event posted.", "success");
    form.reset();
  }

  async function saveRecap(event) {
    event.preventDefault();
    const form = event.target;
    const game = gameFor(form.elements.game_id.value);
    if (!game) return toast("Choose a contest.", "error");
    const payload = {
      game_id: game.id,
      team_id: game.teamId,
      recap: form.elements.recap.value.trim().slice(0, 4000),
      venue_info: form.elements.venue_info.value.trim().slice(0, 2000),
      live_page_enabled: true,
      updated_by: (typeof currentSession !== "undefined" ? currentSession?.id : null) || null,
      updated_at: new Date().toISOString()
    };
    const { error } = await sb().from("csw_match_day").upsert(payload, { onConflict: "game_id" });
    if (error) return toast("Could not save the game-day page: " + error.message, "error");
    toast("Game-day page saved.", "success");
  }

  function draftRecap(form) {
    if (!form) return;
    const game = gameFor(form.elements.game_id.value);
    if (!game) return toast("Choose a contest.", "error");
    const text = window.DepartmentTools?.buildRecapDraft({
      teamName: teamName(game.teamId),
      opponent: game.opponent,
      homeAway: game.homeAway,
      scoreUs: game.cswScore ?? game.scoreUs,
      scoreThem: game.oppScore ?? game.scoreThem,
      date: fmtDate(game.date),
      location: game.location,
      notes: form.elements.recap.value.trim()
    });
    if (!text) return toast("Recap drafting is not available.", "error");
    form.elements.recap.value = text.slice(0, 4000);
    toast("Draft recap generated. Review it before saving.", "success");
  }

  function adminTools() {
    const games = (appState().games || []).slice(0, 200);
    return `<div class="rounded-xl border border-slate-200 p-4 mt-4"><h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Live scoring log & recap</h3><p class="mt-1 text-[11px] text-slate-500">Post play-by-play updates and a final recap to the public live page.</p>
      <div class="grid lg:grid-cols-2 gap-4 mt-3">
        <form onsubmit="GameDayLive.addEvent(event)" class="space-y-2"><select name="game_id" required class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose contest</option>${games.map(game => `<option value="${esc(game.id)}">${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent)} · ${esc(fmtDate(game.date))}</option>`).join("")}</select><div class="grid grid-cols-2 gap-2"><select name="event_type" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="score">Score</option><option value="period">Period</option><option value="note">Note</option><option value="final">Final</option></select><input name="message" maxlength="1000" placeholder="What happened" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" /></div><div class="grid grid-cols-4 gap-2"><input name="home_score" type="number" min="0" max="999" placeholder="Us" class="px-2 py-2 rounded-xl border border-slate-300 text-xs" /><input name="away_score" type="number" min="0" max="999" placeholder="Them" class="px-2 py-2 rounded-xl border border-slate-300 text-xs" /><input name="period" maxlength="40" placeholder="Period" class="px-2 py-2 rounded-xl border border-slate-300 text-xs" /><input name="clock" maxlength="20" placeholder="Clock" class="px-2 py-2 rounded-xl border border-slate-300 text-xs" /></div><button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Post live update</button></form>
        <form onsubmit="GameDayLive.saveRecap(event)" class="space-y-2"><select name="game_id" required class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose contest</option>${games.map(game => `<option value="${esc(game.id)}">${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent)} · ${esc(fmtDate(game.date))}</option>`).join("")}</select><input name="venue_info" maxlength="2000" placeholder="Venue, gate, parking, meeting point" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" /><textarea id="gdl-recap-text" name="recap" rows="3" maxlength="4000" placeholder="Final recap or live notes" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea><div class="flex flex-wrap gap-2"><button type="button" onclick="GameDayLive.draftRecap(this.form)" class="px-3 py-2 rounded-xl bg-sky-100 text-sky-800 text-xs font-bold">Draft from score</button><button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">Save game-day page</button></div></form>
      </div></div>`;
  }

  function handleHash() {
    const match = /^#game-day-live=(.+)$/.exec(location.hash || "");
    if (match) open(decodeURIComponent(match[1]));
  }

  window.addEventListener("hashchange", handleHash);
  window.GameDayLive = { open, close, copyLink, addEvent, saveRecap, draftRecap, adminTools };
  if (document.readyState !== "loading") setTimeout(handleHash, 500);
  else document.addEventListener("DOMContentLoaded", () => setTimeout(handleHash, 500));
})();
