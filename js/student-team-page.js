// Private team page for student-athletes. Coaches choose which tabs are visible.
(function () {
  "use strict";

  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const state = { teamId: "", data: null, tab: "overview", overlay: null, profileModal: null };

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function initials(name) {
    return String(name || "?")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part[0])
      .join("")
      .toUpperCase() || "?";
  }

  function avatarMarkup(profile, size = "h-11 w-11") {
    let url = "";
    try {
      const parsed = new URL(String(profile?.avatarUrl || ""));
      if (parsed.protocol === "https:") url = parsed.href;
    } catch {}
    return url
      ? `<img src="${esc(url)}" alt="${esc(profile?.name || "Athlete")}" class="${size} rounded-xl border border-slate-200 object-cover bg-white shrink-0" loading="lazy" />`
      : `<div class="${size} rounded-xl bg-christwood-blue text-white flex items-center justify-center text-sm font-bold shrink-0">${esc(initials(profile?.name))}</div>`;
  }

  function linkMarkup(links) {
    return String(links || "")
      .split(/\s+/)
      .map(value => value.trim())
      .filter(Boolean)
      .slice(0, 10)
      .map(value => {
        try {
          const url = new URL(value);
          if (!["https:", "http:"].includes(url.protocol)) return "";
          return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer" class="text-xs font-bold text-christwood-royal underline break-all">${esc(url.hostname.replace(/^www\./, ""))}${esc(url.pathname === "/" ? "" : url.pathname)}</a>`;
        } catch {
          return "";
        }
      })
      .filter(Boolean)
      .join("");
  }

  function tabsFor(data) {
    const tabs = [{ id: "overview", label: "Overview" }];
    if (data?.settings?.showAnnouncements) tabs.push({ id: "announcements", label: "Announcements" });
    if (data?.settings?.showRoster) tabs.push({ id: "roster", label: "Roster" });
    if (data?.settings?.showSchedule) tabs.push({ id: "schedule", label: "Schedule" });
    if (data?.settings?.showStats) tabs.push({ id: "stats", label: "Points & Stats" });
    return tabs;
  }

  function renderHeader() {
    const team = state.data?.team || {};
    return `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-christwood-blue">${esc(team.season || "Season")}</span>
            ${team.level ? `<span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">${esc(team.level)}</span>` : ""}
          </div>
          <h1 class="mt-1 font-display text-3xl font-bold uppercase text-christwood-blue">${esc(team.name || "My Team")}</h1>
          <p class="mt-1 text-xs text-slate-600">${team.coach ? `Coach: ${esc(team.coach)} · ` : ""}Record: ${esc(team.record || "0-0")}</p>
        </div>
        <button type="button" onclick="StudentTeamPage.close()" class="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">← Back to My Sports</button>
      </div>
      ${state.data?.intro ? `<p class="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 whitespace-pre-line">${esc(state.data.intro)}</p>` : ""}
      <div class="mt-4 flex flex-wrap gap-2" role="group" aria-label="Team page sections">
        ${tabsFor(state.data).map(tab => `<button type="button" aria-pressed="${state.tab === tab.id}" onclick="StudentTeamPage.setTab('${tab.id}')" class="rounded-xl px-3 py-2 text-xs font-bold transition ${state.tab === tab.id ? "bg-christwood-blue text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}">${esc(tab.label)}</button>`).join("")}
      </div>
    </div>`;
  }

  function nextItems() {
    const today = new Date().toISOString().slice(0, 10);
    const upcoming = (items, mapper) => (items || [])
      .filter(item => String(item.date || "") >= today)
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")))
      .slice(0, 3)
      .map(mapper);
    return {
      practices: upcoming(state.data?.practices, item => `<div class="rounded-xl border border-slate-200 bg-white p-3 text-xs"><div class="font-bold text-slate-900">Practice · ${esc(formatDate(item.date))}</div><div class="text-slate-500">${esc(item.time || "")}${item.location ? ` · ${esc(item.location)}` : ""}</div></div>`),
      games: upcoming(state.data?.games, item => `<div class="rounded-xl border border-slate-200 bg-white p-3 text-xs"><div class="font-bold text-slate-900">${item.homeAway === "Away" ? "@" : "vs"} ${esc(item.opponent || "Opponent")}</div><div class="text-slate-500">${esc(formatDate(item.date))} · ${esc(item.time || "")}${item.location ? ` · ${esc(item.location)}` : ""}</div></div>`)
    };
  }

  function renderOverview() {
    const latest = (state.data?.announcements || [])[0];
    const next = nextItems();
    return `<div class="mt-5 grid gap-4 lg:grid-cols-2">
      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 class="font-display text-lg font-bold uppercase text-christwood-blue">Next up</h2>
        <div class="mt-3 space-y-2">
          ${[...next.games, ...next.practices].slice(0, 4).join("") || `<p class="text-xs text-slate-500">Nothing scheduled yet.</p>`}
        </div>
      </div>
      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 class="font-display text-lg font-bold uppercase text-christwood-blue">Latest announcement</h2>
        ${latest ? `<div class="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div class="flex items-center gap-2">${latest.pinned ? `<span class="rounded bg-amber-200 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-900">Pinned</span>` : ""}<div class="text-sm font-bold text-slate-900">${esc(latest.title)}</div></div>
          <p class="mt-1 text-xs text-slate-700 whitespace-pre-line">${esc(latest.body)}</p>
          <div class="mt-2 text-[10px] text-slate-500">${esc(latest.postedByName || "Coach")} · ${esc(formatDate(latest.publishedAt))}</div>
        </div>` : `<p class="mt-3 text-xs text-slate-500">No team announcements yet.</p>`}
      </div>
    </div>`;
  }

  function renderAnnouncements() {
    const announcements = state.data?.announcements || [];
    return `<div class="mt-5 space-y-3">${announcements.length ? announcements.map(item => `<article class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="flex items-center gap-2">${item.pinned ? `<span class="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">Pinned</span>` : ""}<h2 class="font-display text-lg font-bold text-christwood-blue">${esc(item.title)}</h2></div>
        <span class="text-[10px] text-slate-500">${esc(formatDate(item.publishedAt))}</span>
      </div>
      <p class="mt-2 text-xs text-slate-600 whitespace-pre-line">${esc(item.body)}</p>
      <div class="mt-2 text-[10px] font-semibold text-slate-500">Posted by ${esc(item.postedByName || "Coach")}</div>
    </article>`).join("") : `<p class="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">No announcements yet.</p>`}</div>`;
  }

  function renderRoster() {
    const roster = state.data?.roster || [];
    return `<div class="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">${roster.length ? roster.map((player, index) => `<button type="button" onclick="StudentTeamPage.openProfile(${index})" class="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-sky-300 hover:bg-sky-50">
      ${avatarMarkup(player)}
      <div class="min-w-0 flex-1">
        <div class="flex items-start justify-between gap-2">
          <div class="font-bold text-sm text-slate-900">${esc(player.name || "Athlete")}</div>
          ${player.number ? `<span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">#${esc(player.number)}</span>` : ""}
        </div>
        <div class="text-[11px] text-slate-500">${esc(player.grade ? `Grade ${player.grade}` : "")}${player.position ? ` · ${esc(player.position)}` : ""}${player.title ? ` · ${esc(player.title)}` : ""}</div>
        ${player.headline ? `<div class="mt-1 text-xs font-semibold text-christwood-royal">${esc(player.headline)}</div>` : ""}
      </div>
    </button>`).join("") : `<p class="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">The roster has not been posted yet.</p>`}</div>`;
  }

  function renderSchedule() {
    const practices = state.data?.practices || [];
    const games = state.data?.games || [];
    return `<div class="mt-5 grid gap-4 lg:grid-cols-2">
      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 class="font-display text-lg font-bold uppercase text-christwood-blue">Practices</h2>
        <div class="mt-3 space-y-2">${practices.length ? practices.map(item => `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"><div class="font-bold text-slate-900">${esc(formatDate(item.date))} · ${esc(item.time || "")}</div><div class="text-slate-500">${esc(item.location || "")}</div></div>`).join("") : `<p class="text-xs text-slate-500">No practices posted.</p>`}</div>
      </div>
      <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 class="font-display text-lg font-bold uppercase text-christwood-blue">Games</h2>
        <div class="mt-3 space-y-2">${games.length ? games.map(item => `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"><div class="font-bold text-slate-900">${item.homeAway === "Away" ? "@" : "vs"} ${esc(item.opponent || "Opponent")}</div><div class="text-slate-500">${esc(formatDate(item.date))} · ${esc(item.time || "")}${item.location ? ` · ${esc(item.location)}` : ""}</div>${item.status === "Final" ? `<div class="mt-1 font-bold text-christwood-blue">Final ${esc(item.cswScore ?? "-")}-${esc(item.oppScore ?? "-")}</div>` : `<div class="mt-1 text-slate-500">${esc(item.status || "Scheduled")}</div>`}</div>`).join("") : `<p class="text-xs text-slate-500">No games posted.</p>`}</div>
      </div>
    </div>`;
  }

  function renderStats() {
    const labels = (state.data?.statLabels || []).filter(item => item && item.key);
    const stats = state.data?.stats || [];
    const keys = labels.length ? labels : [{ key: "points", label: "Points" }, { key: "goals", label: "Goals" }, { key: "assists", label: "Assists" }];
    return `<div class="mt-5 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
      <table class="w-full text-left text-xs">
        <thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-3">Athlete</th>${keys.map(item => `<th class="p-3">${esc(item.label || item.key)}</th>`).join("")}</tr></thead>
        <tbody class="divide-y divide-slate-200">
          ${stats.length ? stats.map(row => `<tr><td class="p-3 font-bold text-slate-900">${esc(row.studentName || "Athlete")}</td>${keys.map(item => `<td class="p-3 text-slate-700">${esc(row.stats?.[item.key] ?? "-")}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${keys.length + 1}" class="p-5 text-slate-500">No points or stats have been posted yet.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  }

  function render() {
    if (!state.overlay) return;
    const allowed = tabsFor(state.data).some(tab => tab.id === state.tab);
    if (!allowed) state.tab = "overview";
    const body = state.tab === "announcements" ? renderAnnouncements()
      : state.tab === "roster" ? renderRoster()
      : state.tab === "schedule" ? renderSchedule()
      : state.tab === "stats" ? renderStats()
      : renderOverview();
    state.overlay.innerHTML = `<div class="min-h-full max-w-6xl mx-auto p-3 sm:p-6">
      ${renderHeader()}
      <div id="stp-tab-content">${body}</div>
    </div>`;
  }

  function ensureOverlay() {
    if (state.overlay) return;
    const overlay = document.createElement("div");
    overlay.id = "student-team-page";
    overlay.className = "fixed inset-0 z-[240] overflow-y-auto bg-slate-100";
    document.body.appendChild(overlay);
    state.overlay = overlay;
  }

  async function open(teamId) {
    if (!currentSession || currentSession.role !== "STUDENT") return toast("Sign in as a student to open your team page.", "error");
    if (!supabaseClient) return toast("The cloud connection is not ready.", "error");
    state.teamId = String(teamId || "");
    state.data = null;
    state.tab = "overview";
    ensureOverlay();
    state.overlay.innerHTML = `<div class="mx-auto max-w-3xl p-8"><p class="text-sm text-slate-500">Loading your team page...</p></div>`;
    const rpcArgs = { p_team_id: state.teamId };
    if (window.cswPreviewState?.active && currentSession?.email) {
      rpcArgs.p_student_email = currentSession.email;
    }
    const { data, error } = await supabaseClient.rpc("get_csw_student_team_page", rpcArgs);
    if (error) {
      state.overlay.innerHTML = `<div class="mx-auto max-w-3xl p-8"><div class="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">Could not open this team page: ${esc(error.message)}</div><button type="button" onclick="StudentTeamPage.close()" class="mt-4 rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-700 border border-slate-300">← Back to My Sports</button></div>`;
      return;
    }
    state.data = data || {};
    render();
  }

  function close() {
    state.overlay?.remove();
    state.overlay = null;
    state.data = null;
    state.teamId = "";
    closeProfile();
  }

  function setTab(tab) {
    if (!tabsFor(state.data).some(item => item.id === tab)) return;
    state.tab = tab;
    render();
  }

  function openProfile(index) {
    const player = (state.data?.roster || [])[index];
    if (!player) return;
    closeProfile();
    const modal = document.createElement("div");
    modal.id = "student-team-profile-modal";
    modal.className = "fixed inset-0 z-[260] flex items-center justify-center bg-slate-900/60 p-4";
    modal.onclick = event => { if (event.target === modal) closeProfile(); };
    modal.innerHTML = `<div class="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 p-4">
        <div class="flex items-center gap-3">${avatarMarkup(player, "h-14 w-14")}<div><h2 class="font-display text-xl font-bold text-christwood-blue">${esc(player.name || "Athlete")}</h2><p class="text-xs text-slate-500">${esc(player.grade ? `Grade ${player.grade}` : "")}${player.position ? ` · ${esc(player.position)}` : ""}${player.number ? ` · #${esc(player.number)}` : ""}</p></div></div>
        <button type="button" onclick="StudentTeamPage.closeProfile()" aria-label="Close profile" class="rounded-lg p-1 text-2xl leading-none text-slate-400 hover:bg-slate-100">&times;</button>
      </div>
      <div class="max-h-[70vh] space-y-3 overflow-y-auto p-4">
        ${player.title ? `<div class="text-[11px] font-bold uppercase tracking-wide text-christwood-royal">${esc(player.title)}</div>` : ""}
        ${player.headline ? `<p class="text-sm font-semibold text-slate-800">${esc(player.headline)}</p>` : ""}
        ${player.bio ? `<p class="text-xs text-slate-600 whitespace-pre-line">${esc(player.bio)}</p>` : `<p class="text-xs text-slate-500">No bio yet.</p>`}
        ${linkMarkup(player.links) ? `<div class="border-t border-slate-200 pt-3"><div class="text-[10px] font-bold uppercase text-slate-500">Links</div><div class="mt-1 flex flex-col gap-1">${linkMarkup(player.links)}</div></div>` : ""}
      </div>
    </div>`;
    document.body.appendChild(modal);
    state.profileModal = modal;
  }

  function closeProfile() {
    state.profileModal?.remove();
    state.profileModal = null;
  }

  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (state.profileModal) closeProfile();
    else if (state.overlay) close();
  });

  window.StudentTeamPage = { open, close, setTab, openProfile, closeProfile };
})();
