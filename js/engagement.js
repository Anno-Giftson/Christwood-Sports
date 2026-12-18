const FAVORITE_TEAMS_KEY = "csw_forces_favorite_teams_v1";

function getFavoriteTeamIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(FAVORITE_TEAMS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(id => typeof id === "string" && id) : [];
  } catch {
    return [];
  }
}

function isFavoriteTeam(teamId) {
  return getFavoriteTeamIds().includes(String(teamId || ""));
}

function favoriteTeamButtonHtml(teamId, extraClass = "") {
  const active = isFavoriteTeam(teamId);
  return `<button type="button" data-ui-action="toggleFavoriteTeam" data-team-id="${escapeHtml(teamId)}" aria-pressed="${active}" aria-label="${active ? "Remove from My Teams" : "Add to My Teams"}" title="${active ? "Remove from My Teams" : "Add to My Teams"}" class="${extraClass} inline-flex items-center justify-center rounded-full border ${active ? "border-amber-300 bg-amber-50 text-amber-600" : "border-slate-200 bg-white text-slate-400 hover:text-amber-500"} transition">${active ? "★" : "☆"}</button>`;
}

function toggleFavoriteTeam(teamId) {
  const id = String(teamId || "");
  const team = state.teams.find(item => item.id === id);
  if (!team) return;
  const favorites = getFavoriteTeamIds();
  const next = favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id];
  try {
    localStorage.setItem(FAVORITE_TEAMS_KEY, JSON.stringify(next));
  } catch {
    showToast("This browser blocked local storage, so My Teams could not be saved.", "error");
    return;
  }
  renderTeamsGrid();
  renderFavoriteTeams();
  updateSportPageFavoriteButton(id);
  showToast(next.includes(id) ? `${team.name} added to My Teams.` : `${team.name} removed from My Teams.`, "info");
}

function updateSportPageFavoriteButton(teamId) {
  const target = document.getElementById("sport-page-favorite");
  if (!target) return;
  target.innerHTML = favoriteTeamButtonHtml(teamId, "w-9 h-9 text-lg");
}

function getNextTeamGame(teamId) {
  const now = Date.now();
  return (getCurrentSeasonData().games || [])
    .filter(game => game.teamId === teamId && !["Final", "Cancelled", "Postponed"].includes(game.status))
    .map(game => ({ game, start: PortalTools.parseGameStart(game.date, game.time) }))
    .filter(item => item.start && item.start.getTime() >= now - 3 * 60 * 60 * 1000)
    .sort((a, b) => a.start - b.start)[0] || null;
}

function getLastTeamResult(teamId) {
  return (getCurrentSeasonData().games || [])
    .filter(game => game.teamId === teamId && game.status === "Final" &&
      game.cswScore !== null && game.cswScore !== undefined &&
      game.oppScore !== null && game.oppScore !== undefined)
    .map(game => ({ game, start: PortalTools.parseGameStart(game.date, game.time) }))
    .filter(item => item.start && item.start.getTime() <= Date.now() + 24 * 60 * 60 * 1000)
    .sort((a, b) => b.start - a.start)[0] || null;
}

function renderFavoriteTeams() {
  const section = document.getElementById("my-teams-section");
  const grid = document.getElementById("my-teams-grid");
  if (!section || !grid) return;
  const teams = getFavoriteTeamIds()
    .map(id => state.teams.find(team => team.id === id))
    .filter(Boolean);
  if (teams.length === 0) {
    section.classList.add("hidden");
    grid.innerHTML = "";
    return;
  }
  section.classList.remove("hidden");
  grid.innerHTML = teams.map(team => {
    const next = getNextTeamGame(team.id);
    const game = next?.game;
    const last = getLastTeamResult(team.id);
    const lastGame = last?.game;
    const mapUrl = game ? PortalTools.getGoogleMapsSearchUrl(game.location) : "";
    const lastResult = lastGame
      ? `<div class="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-600"><span class="font-bold uppercase tracking-wide text-slate-500">Last result</span><br><span class="font-bold text-slate-800">${escapeHtml(lastGame.date)} · ${lastGame.cswScore}-${lastGame.oppScore} vs ${escapeHtml(lastGame.opponent || "TBD")}</span></div>`
      : "";
    return `<article class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
      <div>
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-[10px] font-bold uppercase tracking-widest text-christwood-royal">${escapeHtml(PortalTools.formatSeason(team.season))}</span>
            <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mt-1">${escapeHtml(team.name)}</h3>
          </div>
          ${favoriteTeamButtonHtml(team.id, "w-8 h-8 text-base shrink-0")}
        </div>
        <p class="text-xs text-slate-600 mt-2">${game
          ? `<span class="font-bold text-slate-800">${escapeHtml(game.date)} • ${escapeHtml(game.time || "Time TBD")}</span><br>${game.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(game.opponent || "TBD")} at ${escapeHtml(game.location || "Location TBD")}`
          : "No upcoming contests are posted yet."}</p>
        ${lastResult}
      </div>
      <div class="flex flex-wrap items-center gap-3 mt-4 pt-3 border-t border-slate-100">
        <button type="button" data-ui-action="openSportPage" data-team-id="${escapeHtml(team.id)}" class="text-xs font-bold text-christwood-royal hover:underline">Team Page →</button>
        ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="text-xs font-bold text-christwood-royal hover:underline">Directions ↗</a>` : ""}
      </div>
    </article>`;
  }).join("");
}

function formatGameCountdown(start) {
  if (!start) return "";
  const diff = start.getTime() - Date.now();
  if (diff <= 0 && diff > -3 * 60 * 60 * 1000) return "Happening now";
  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  if (days <= 0) return `Today at ${start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

function renderGameDayPanel() {
  const section = document.getElementById("game-day-section");
  const content = document.getElementById("game-day-content");
  if (!section || !content) return;
  const upcoming = (getCurrentSeasonData().games || [])
    .filter(game => !["Final", "Cancelled", "Postponed"].includes(game.status))
    .map(game => ({ game, start: PortalTools.parseGameStart(game.date, game.time) }))
    .filter(item => item.start && item.start.getTime() >= Date.now() - 3 * 60 * 60 * 1000)
    .sort((a, b) => a.start - b.start)[0];
  if (!upcoming) {
    section.classList.add("hidden");
    content.innerHTML = "";
    return;
  }
  const { game, start } = upcoming;
  const team = state.teams.find(item => item.id === game.teamId);
  const mapUrl = PortalTools.getGoogleMapsSearchUrl(game.location);
  const calendarUrl = PortalTools.getGoogleCalendarUrl(game, team);
  const weatherUrl = `https://www.google.com/search?q=${encodeURIComponent(`weather ${game.location || "Ponmar, Chennai"}`)}`;
  section.classList.remove("hidden");
  content.innerHTML = `<div class="grid lg:grid-cols-12 gap-5 items-center">
    <div class="lg:col-span-7">
      <div class="flex flex-wrap items-center gap-2">
        <span class="px-2.5 py-0.5 rounded-md bg-sky-100 text-christwood-blue text-[10px] font-extrabold uppercase tracking-widest">Next Christwood Contest</span>
        <span class="text-xs font-bold text-amber-700">${escapeHtml(formatGameCountdown(start))}</span>
      </div>
      <h2 class="font-display text-3xl sm:text-4xl font-bold text-christwood-blue uppercase mt-2">${escapeHtml(team?.name || "Christwood")} <span class="text-slate-400">${game.homeAway === "Away" ? "@" : "vs"}</span> ${escapeHtml(game.opponent || "TBD")}</h2>
      <p class="text-sm text-slate-600 mt-1">${escapeHtml(game.date)} • ${escapeHtml(game.time || "Time TBD")} • ${escapeHtml(game.location || "Location TBD")} <span class="font-semibold text-slate-700">(${escapeHtml(game.homeAway || "Home")})</span></p>
    </div>
    <div class="lg:col-span-5 flex flex-wrap lg:justify-end items-center gap-2">
      <button type="button" data-ui-action="openSportPage" data-team-id="${escapeHtml(game.teamId)}" class="px-4 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold transition">Team Page</button>
      ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold transition">Directions ↗</a>` : ""}
      ${calendarUrl ? `<a href="${escapeHtml(calendarUrl)}" target="_blank" rel="noopener noreferrer" class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold transition">Add to Calendar ↗</a>` : ""}
      <a href="${escapeHtml(weatherUrl)}" target="_blank" rel="noopener noreferrer" class="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold transition">Weather ↗</a>
    </div>
  </div>`;
}

function renderTrophyRoom() {
  const section = document.getElementById("trophy-room-section");
  const grid = document.getElementById("trophy-room-grid");
  if (!section || !grid) return;
  const entries = [];
  (state.archivedSports || []).forEach(archive => {
    (archive.teams || []).forEach(team => {
      entries.push({
        academicYear: archive.academicYear || "",
        season: team.season || archive.season || "",
        name: team.name || "Program",
        record: team.record || "0-0",
        coach: team.coach || ""
      });
    });
  });
  entries.sort((a, b) => String(b.academicYear).localeCompare(String(a.academicYear)) || a.name.localeCompare(b.name));
  if (entries.length === 0) {
    section.classList.add("hidden");
    grid.innerHTML = "";
    return;
  }
  section.classList.remove("hidden");
  grid.innerHTML = entries.slice(0, 18).map(entry => `<article class="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-5 shadow-sm">
    <div class="flex items-start justify-between gap-2">
      <span class="text-2xl" aria-hidden="true">🏆</span>
      <span class="text-[10px] font-bold uppercase tracking-widest text-amber-700">${escapeHtml(entry.academicYear || "Archive")}</span>
    </div>
    <h3 class="font-display text-lg font-bold text-christwood-blue uppercase mt-2">${escapeHtml(entry.name)}</h3>
    <p class="text-xs font-semibold text-slate-600 mt-1">${escapeHtml(PortalTools.formatSeason(entry.season))} • Record ${escapeHtml(entry.record)}</p>
    ${entry.coach ? `<p class="text-[11px] text-slate-500 mt-1">${escapeHtml(entry.coach)}</p>` : ""}
  </article>`).join("");
}

async function renderSponsorSpotlight() {
  const section = document.getElementById("sponsors-section");
  const grid = document.getElementById("sponsors-grid");
  if (!section || !grid) return;
  let publicSponsors = [];
  if (typeof supabaseClient !== "undefined" && supabaseClient) {
    try {
      const { data } = await supabaseClient.rpc("get_csw_public_scoreboard");
      publicSponsors = Array.isArray(data?.sponsors) ? data.sponsors : [];
    } catch {}
  }
  const announcementSponsors = (getPublicSeasonData().announcements || [])
    .filter(item => item && /sponsor|booster|supporter/i.test(String(item.tag || "")) && isAnnouncementVisibleToSession(item))
    .slice(0, 6);
  const publicCards = publicSponsors.slice(0, 6).map(sponsor => {
    const linkUrl = safeExternalUrl(sponsor.link_url);
    const logoUrl = safeExternalUrl(sponsor.logo_url);
    return `<article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between">
      <div>
        ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="" loading="lazy" class="h-14 w-14 object-contain rounded-xl bg-slate-50 p-1 mb-3" />` : ""}
        <span class="text-[10px] font-bold uppercase tracking-widest text-christwood-royal">${escapeHtml(sponsor.package || "Sponsor")}</span>
        <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mt-1">${escapeHtml(sponsor.name || "Team Sponsor")}</h3>
        <p class="text-sm text-slate-600 mt-2 whitespace-pre-line">${escapeHtml(sponsor.recognition || "Thank you for supporting Christwood Athletics.")}</p>
      </div>
      ${linkUrl ? `<a href="${escapeHtml(linkUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex self-start mt-4 px-4 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold transition">Visit sponsor ↗</a>` : ""}
    </article>`;
  });
  const announcementCards = announcementSponsors.map(item => {
    const linkUrl = safeExternalUrl(item.linkUrl);
    return `<article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between">
      <div>
        <span class="text-[10px] font-bold uppercase tracking-widest text-christwood-royal">${escapeHtml(item.tag || "Sponsor")}</span>
        <h3 class="font-display text-xl font-bold text-christwood-blue uppercase mt-1">${escapeHtml(item.title || "Team Sponsor")}</h3>
        <p class="text-sm text-slate-600 mt-2 whitespace-pre-line">${escapeHtml(item.body || "")}</p>
      </div>
      ${linkUrl ? `<a href="${escapeHtml(linkUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex self-start mt-4 px-4 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold transition">${escapeHtml(item.linkText || "Learn more")} ↗</a>` : ""}
    </article>`;
  });
  const cards = [...publicCards, ...announcementCards].slice(0, 6);
  if (cards.length === 0) {
    section.classList.add("hidden");
    grid.innerHTML = "";
    return;
  }
  section.classList.remove("hidden");
  grid.innerHTML = cards.join("");
}

function openGlobalSearch() {
  const modal = document.getElementById("global-search-modal");
  if (!modal) return;
  modal.classList.remove("hidden");
  const input = document.getElementById("global-search-input");
  if (input) {
    input.value = "";
    setTimeout(() => input.focus(), 30);
  }
  renderGlobalSearchResults("");
}

function closeGlobalSearch() {
  document.getElementById("global-search-modal")?.classList.add("hidden");
}

function handleGlobalSearchInput(value) {
  renderGlobalSearchResults(value);
}

function renderGlobalSearchResults(value) {
  const results = document.getElementById("global-search-results");
  if (!results) return;
  const query = String(value || "").trim().toLowerCase();
  if (query.length < 2) {
    results.innerHTML = `<div class="p-3 text-xs text-slate-500">Search teams, games, announcements, or resources. Try a sport name, opponent, or keyword.</div>
      <div class="grid sm:grid-cols-2 gap-2 p-2">
        ${[["schedules-section", "Schedules & Scores"], ["teams-section", "Teams & Rosters"], ["announcements-section", "News"], ["family-resources-section", "Family Resources"]].map(([id, label]) => `<button type="button" data-ui-action="selectGlobalSearchResult" data-result-type="page" data-result-id="${id}" class="text-left px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 hover:bg-sky-50">${label}</button>`).join("")}
      </div>`;
    return;
  }
  const { teams, games, announcements } = getCurrentSeasonData();
  const teamMatches = teams.filter(team => `${team.name} ${team.season} ${PortalTools.formatSeason(team.season)} ${team.coach || ""}`.toLowerCase().includes(query)).slice(0, 5);
  const gameMatches = games.filter(game => {
    const team = teams.find(item => item.id === game.teamId);
    return `${team?.name || ""} ${game.opponent || ""} ${game.location || ""} ${game.date || ""} ${game.status || ""}`.toLowerCase().includes(query);
  }).slice(0, 5);
  const announcementMatches = announcements
    .filter(item => isAnnouncementVisibleToSession(item) && `${item.title || ""} ${item.tag || ""} ${item.body || ""}`.toLowerCase().includes(query))
    .slice(0, 5);
  const pageMatches = typeof getPublishedCustomPages === "function"
    ? getPublishedCustomPages().filter(page => `${page.title} ${page.summary || ""} ${page.navLabel || ""}`.toLowerCase().includes(query)).slice(0, 5)
    : [];
  const resourceMatches = /fee|register|registration|eligib|resource|family/i.test(query)
    ? [{ type: "resource", label: "Family Resources", detail: "Admissions, fees, and official links" }]
    : [];
  const sections = [];
  if (teamMatches.length) {
    sections.push(`<div class="p-2"><div class="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">Teams</div>${teamMatches.map(team => `<button type="button" data-ui-action="selectGlobalSearchResult" data-result-type="team" data-result-id="${escapeHtml(team.id)}" class="w-full text-left px-3 py-2 rounded-xl hover:bg-sky-50"><div class="text-sm font-bold text-christwood-blue">${escapeHtml(team.name)}</div><div class="text-xs text-slate-500">${escapeHtml(PortalTools.formatSeason(team.season))}${team.coach ? ` • ${escapeHtml(team.coach)}` : ""}</div></button>`).join("")}</div>`);
  }
  if (gameMatches.length) {
    sections.push(`<div class="p-2 border-t border-slate-100"><div class="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">Games</div>${gameMatches.map(game => {
      const team = teams.find(item => item.id === game.teamId);
      return `<button type="button" data-ui-action="selectGlobalSearchResult" data-result-type="game" data-result-id="${escapeHtml(game.id)}" data-team-id="${escapeHtml(game.teamId)}" class="w-full text-left px-3 py-2 rounded-xl hover:bg-sky-50"><div class="text-sm font-bold text-christwood-blue">${escapeHtml(team?.name || "Christwood")} ${game.homeAway === "Away" ? "@" : "vs"} ${escapeHtml(game.opponent || "TBD")}</div><div class="text-xs text-slate-500">${escapeHtml(game.date || "")} • ${escapeHtml(game.time || "")} • ${escapeHtml(game.status || "")}</div></button>`;
    }).join("")}</div>`);
  }
  if (announcementMatches.length) {
    sections.push(`<div class="p-2 border-t border-slate-100"><div class="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">News</div>${announcementMatches.map(item => `<button type="button" data-ui-action="selectGlobalSearchResult" data-result-type="announcement" data-result-id="${escapeHtml(item.id)}" class="w-full text-left px-3 py-2 rounded-xl hover:bg-sky-50"><div class="text-sm font-bold text-christwood-blue">${escapeHtml(item.title || "Announcement")}</div><div class="text-xs text-slate-500">${escapeHtml(item.tag || "")} • ${escapeHtml(item.date || "")}</div></button>`).join("")}</div>`);
  }
  if (pageMatches.length) {
    sections.push(`<div class="p-2 border-t border-slate-100"><div class="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">Department Pages</div>${pageMatches.map(page => `<button type="button" data-ui-action="selectGlobalSearchResult" data-result-type="custom-page" data-result-id="${escapeHtml(page.slug)}" class="w-full text-left px-3 py-2 rounded-xl hover:bg-sky-50"><div class="text-sm font-bold text-christwood-blue">${escapeHtml(page.title)}</div><div class="text-xs text-slate-500">${escapeHtml(page.summary || "Christwood Athletics")}</div></button>`).join("")}</div>`);
  }
  if (resourceMatches.length) {
    sections.push(`<div class="p-2 border-t border-slate-100"><div class="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">Resources</div>${resourceMatches.map(item => `<button type="button" data-ui-action="selectGlobalSearchResult" data-result-type="resource" data-result-id="family-resources" class="w-full text-left px-3 py-2 rounded-xl hover:bg-sky-50"><div class="text-sm font-bold text-christwood-blue">${escapeHtml(item.label)}</div><div class="text-xs text-slate-500">${escapeHtml(item.detail)}</div></button>`).join("")}</div>`);
  }
  results.innerHTML = sections.join("") || `<div class="p-4 text-sm text-slate-500">No matches for “${escapeHtml(value)}”.</div>`;
}

function selectGlobalSearchResult(type, id, teamId = "") {
  closeGlobalSearch();
  switchMainView("public");
  if (type === "team") {
    openSportPage(id);
  } else if (type === "game") {
    openSportPage(teamId || state.games.find(game => String(game.id) === String(id))?.teamId, "schedule");
  } else if (type === "announcement") {
    scrollToSection("announcements-section");
  } else if (type === "resource") {
    scrollToSection("family-resources-section");
  } else if (type === "custom-page") {
    openCustomPage(id);
  } else if (type === "page") {
    scrollToSection(id);
  }
}
