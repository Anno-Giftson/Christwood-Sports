let chatArchiveRows = [];
let chatArchiveLoaded = false;
let chatArchiveLoading = false;
let chatArchiveBusy = false;
let selectedChatArchiveId = "";

function chatArchiveIsAd() {
  return Boolean(currentSession && currentSession.role === "AD");
}

function chatArchiveDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
}

function chatArchiveDateTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

function chatArchiveRangeLabel(row) {
  const first = chatArchiveDate(row.first_message_at);
  const last = chatArchiveDate(row.last_message_at);
  if (first && last && first !== last) return `${first} – ${last}`;
  return first || last || "No messages";
}

function chatArchiveMatchesFilters(row, year, season, search) {
  if (year && row.academic_year !== year) return false;
  if (season && row.season !== season) return false;
  if (search) {
    const haystack = [
      row.channel_name,
      row.team_name,
      row.academic_year,
      row.season,
      row.channel_type
    ].join(" ").toLowerCase();
    if (!haystack.includes(search.toLowerCase())) return false;
  }
  return true;
}

function renderChatArchivePanel() {
  if (!chatArchiveIsAd()) return;
  const yearInput = document.getElementById("chat-archive-year-input");
  if (yearInput && !yearInput.value) {
    yearInput.value = typeof currentAcademicYear === "function" ? currentAcademicYear() : "";
  }
  if (!chatArchiveLoaded && !chatArchiveLoading) {
    loadChatArchives();
  } else {
    renderChatArchiveList();
  }
}

async function loadChatArchives() {
  if (!chatArchiveIsAd() || !supabaseClient) return;
  chatArchiveLoading = true;
  const list = document.getElementById("chat-archive-list");
  if (list) list.innerHTML = '<p class="text-sm text-slate-500 p-4">Loading chat archives...</p>';

  try {
    const { data, error } = await supabaseClient
      .from("csw_chat_archives")
      .select("id, academic_year, season, channel_id, channel_name, channel_type, team_id, team_name, message_count, first_message_at, last_message_at, archived_at, archived_by_name")
      .order("academic_year", { ascending: false })
      .order("archived_at", { ascending: false });
    if (error) throw error;
    chatArchiveRows = data || [];
    chatArchiveLoaded = true;
    populateChatArchiveYearFilter();
    renderChatArchiveList();
  } catch (error) {
    chatArchiveRows = [];
    chatArchiveLoaded = false;
    if (list) {
      list.innerHTML = `<p class="text-sm text-rose-700 p-4">Could not load chat archives: ${escapeHtml(error?.message || "unknown error")}</p>`;
    }
  } finally {
    chatArchiveLoading = false;
  }
}

function populateChatArchiveYearFilter() {
  const select = document.getElementById("chat-archive-filter-year");
  if (!select) return;
  const current = select.value;
  const currentYear = typeof currentAcademicYear === "function" ? currentAcademicYear() : "";
  const years = [...new Set(chatArchiveRows.map(row => row.academic_year).filter(Boolean))];
  if (currentYear && !years.includes(currentYear)) years.push(currentYear);
  years.sort((a, b) => b.localeCompare(a));
  select.innerHTML = '<option value="">All school years</option>' +
    years.map(year => `<option value="${escapeHtml(year)}">${escapeHtml(year)}</option>`).join("");
  if (years.includes(current)) select.value = current;
}

function renderChatArchiveList() {
  const list = document.getElementById("chat-archive-list");
  const summary = document.getElementById("chat-archive-summary");
  if (!list) return;

  const year = document.getElementById("chat-archive-filter-year")?.value || "";
  const season = document.getElementById("chat-archive-filter-season")?.value || "";
  const search = document.getElementById("chat-archive-filter-search")?.value.trim() || "";
  const rows = chatArchiveRows.filter(row => chatArchiveMatchesFilters(row, year, season, search));
  const totalMessages = rows.reduce((sum, row) => sum + Number(row.message_count || 0), 0);

  if (summary) {
    summary.innerHTML = `
      <span class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold">${rows.length} archive${rows.length === 1 ? "" : "s"}</span>
      <span class="px-3 py-1.5 rounded-lg bg-sky-50 text-forces-blue text-xs font-bold">${totalMessages} message${totalMessages === 1 ? "" : "s"}</span>
    `;
  }

  if (!rows.length) {
    list.innerHTML = `<p class="text-sm text-slate-500 p-4">${chatArchiveRows.length ? "No archives match these filters." : "No chat archives yet. Archive a season above to create one."}</p>`;
    return;
  }

  list.innerHTML = rows.map(row => `
    <div class="rounded-xl border border-slate-200 bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide bg-forces-blue text-white">${escapeHtml(row.season)} ${escapeHtml(row.academic_year)}</span>
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold uppercase tracking-wide ${row.channel_type === "TEAM" ? "bg-emerald-50 text-emerald-700" : "bg-violet-50 text-violet-700"}">${escapeHtml(row.channel_type)}</span>
        </div>
        <h4 class="font-bold text-forces-blue mt-1 truncate">${escapeHtml(row.channel_name || row.channel_id)}</h4>
        <p class="text-xs text-slate-500 mt-0.5">${escapeHtml(row.team_name || "Custom group")} • ${row.message_count} message${Number(row.message_count) === 1 ? "" : "s"} • ${escapeHtml(chatArchiveRangeLabel(row))}</p>
        <p class="text-[11px] text-slate-400 mt-0.5">Archived ${escapeHtml(chatArchiveDateTime(row.archived_at))}${row.archived_by_name ? ` by ${escapeHtml(row.archived_by_name)}` : ""}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2 shrink-0">
        <button type="button" onclick="openChatArchive('${escapeHtml(row.id)}')" class="px-3 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-forces-blue border border-sky-200 text-xs font-bold transition">View</button>
        <button type="button" onclick="exportChatArchive('${escapeHtml(row.id)}')" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition">CSV</button>
        <button type="button" onclick="deleteChatArchive('${escapeHtml(row.id)}')" class="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition">Delete</button>
      </div>
    </div>
  `).join("");
}

async function openChatArchive(archiveId) {
  if (!chatArchiveIsAd() || !archiveId) return;
  const viewer = document.getElementById("chat-archive-viewer");
  const messages = document.getElementById("chat-archive-messages");
  if (!viewer || !messages) return;

  messages.innerHTML = '<p class="text-sm text-slate-500 p-4">Loading archived messages...</p>';
  viewer.classList.remove("hidden");
  try {
    const { data, error } = await supabaseClient
      .from("csw_chat_archives")
      .select("*")
      .eq("id", archiveId)
      .single();
    if (error) throw error;
    selectedChatArchiveId = archiveId;
    renderChatArchiveViewer(data);
  } catch (error) {
    messages.innerHTML = `<p class="text-sm text-rose-700 p-4">Could not load this archive: ${escapeHtml(error?.message || "unknown error")}</p>`;
  }
}

function renderChatArchiveViewer(archive) {
  const title = document.getElementById("chat-archive-viewer-title");
  const meta = document.getElementById("chat-archive-viewer-meta");
  const messages = document.getElementById("chat-archive-messages");
  if (!messages) return;

  if (title) title.textContent = `${archive.channel_name} — ${archive.season} ${archive.academic_year}`;
  if (meta) {
    meta.textContent = `${archive.team_name || "Custom group"} • ${archive.message_count} messages • ${chatArchiveRangeLabel(archive)} • archived ${chatArchiveDateTime(archive.archived_at)}`;
  }

  const rows = Array.isArray(archive.messages) ? archive.messages : [];
  messages.innerHTML = rows.length
    ? rows.map(message => {
      const reactions = Array.isArray(message.reactions) ? message.reactions : [];
      return `
        <div class="rounded-xl border border-slate-200 bg-white p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <strong class="text-sm text-forces-blue">${escapeHtml(message.senderName || "Unknown")}</strong>
              <span class="text-[11px] font-bold uppercase tracking-wide text-slate-400">${escapeHtml(message.senderRole || "STUDENT")}</span>
            </div>
            <span class="text-[11px] text-slate-400">${escapeHtml(chatArchiveDateTime(message.createdAt))}</span>
          </div>
          <p class="text-sm text-slate-700 mt-2 whitespace-pre-wrap break-words">${escapeHtml(message.message || "")}</p>
          ${message.mediaName ? `<p class="text-xs text-slate-500 mt-1.5">📎 ${escapeHtml(message.mediaName)}</p>` : ""}
          ${reactions.length ? `<p class="text-xs text-slate-500 mt-1.5">${reactions.map(reaction => escapeHtml(reaction.emoji || "")).join(" ")}</p>` : ""}
        </div>
      `;
    }).join("")
    : '<p class="text-sm text-slate-500 p-4">This archive has no messages.</p>';
}

function closeChatArchiveViewer() {
  selectedChatArchiveId = "";
  document.getElementById("chat-archive-viewer")?.classList.add("hidden");
  const messages = document.getElementById("chat-archive-messages");
  if (messages) messages.innerHTML = "";
}

function exportSelectedChatArchive() {
  if (selectedChatArchiveId) exportChatArchive(selectedChatArchiveId);
}

async function exportChatArchive(archiveId) {
  if (!chatArchiveIsAd() || !archiveId) return;
  try {
    const { data, error } = await supabaseClient
      .from("csw_chat_archives")
      .select("*")
      .eq("id", archiveId)
      .single();
    if (error) throw error;

    const cell = typeof csvCell === "function"
      ? csvCell
      : value => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const header = ["Sent At", "Sender", "Email", "Role", "Message", "Media Type", "Media Name", "Reactions"];
    const lines = [header.map(cell).join(",")];
    (Array.isArray(data.messages) ? data.messages : []).forEach(message => {
      lines.push([
        chatArchiveDateTime(message.createdAt),
        message.senderName || "",
        message.senderEmail || "",
        message.senderRole || "",
        message.message || "",
        message.mediaType || "",
        message.mediaName || "",
        (Array.isArray(message.reactions) ? message.reactions : []).map(reaction => reaction.emoji || "").join(" ")
      ].map(cell).join(","));
    });

    const safeName = `${data.academic_year}_${data.season}_${data.channel_name || data.channel_id}`
      .replace(/[^a-z0-9_-]+/gi, "_")
      .replace(/^_+|_+$/g, "");
    const filename = `CSW_Chat_${safeName || "Archive"}.csv`;
    if (typeof downloadTextFile === "function") {
      downloadTextFile(filename, lines.join("\r\n"), "text/csv;charset=utf-8");
    } else {
      const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    }
  } catch (error) {
    showToast("Could not export this archive: " + (error?.message || "unknown error"), "error");
  }
}

async function archiveChatSeason(event) {
  event.preventDefault();
  if (!chatArchiveIsAd() || chatArchiveBusy) return;

  const year = document.getElementById("chat-archive-year-input")?.value.trim() || "";
  const season = document.getElementById("chat-archive-season-input")?.value || "";
  if (!/^[0-9]{4}-[0-9]{4}$/.test(year)) {
    showToast("Enter the school year like 2026-2027.", "error");
    return;
  }
  if (!["Fall", "Winter", "Spring"].includes(season)) {
    showToast("Choose a season.", "error");
    return;
  }
  if (!confirm(`Archive all non-direct team and group messages from ${season} ${year}? This creates a private AD-only snapshot. It does not delete the live messages.`)) {
    return;
  }

  const button = document.getElementById("btn-archive-chat-season");
  chatArchiveBusy = true;
  if (button) {
    button.disabled = true;
    button.textContent = "Archiving...";
  }
  try {
    const { data, error } = await supabaseClient.rpc("admin_archive_chat_period", {
      p_academic_year: year,
      p_season: season
    });
    if (error) throw error;
    if (!data?.messages) {
      showToast(`No messages were found for ${season} ${year}.`, "info");
    } else {
      showToast(`Archived ${data.archives} conversation${data.archives === 1 ? "" : "s"} and ${data.messages} message${data.messages === 1 ? "" : "s"}.`, "success");
    }
    chatArchiveLoaded = false;
    await loadChatArchives();
  } catch (error) {
    showToast("Could not archive chats: " + (error?.message || "unknown error"), "error");
  } finally {
    chatArchiveBusy = false;
    if (button) {
      button.disabled = false;
      button.textContent = "Archive This Season";
    }
  }
}

async function deleteChatArchive(archiveId) {
  if (!chatArchiveIsAd() || !archiveId || chatArchiveBusy) return;
  if (!confirm("Delete this chat archive permanently? The live chat messages are not affected.")) return;
  if (!(await requireAdPassword({
    title: "Delete this archive?",
    message: "This permanently deletes the selected chat archive. Live chat messages are not affected.",
    confirmLabel: "Delete Archive"
  }))) return;

  chatArchiveBusy = true;
  try {
    const { error } = await supabaseClient.rpc("admin_delete_chat_archive", { p_archive_id: archiveId });
    if (error) throw error;
    if (selectedChatArchiveId === archiveId) closeChatArchiveViewer();
    chatArchiveLoaded = false;
    await loadChatArchives();
    showToast("Chat archive deleted.", "success");
  } catch (error) {
    showToast("Could not delete the archive: " + (error?.message || "unknown error"), "error");
  } finally {
    chatArchiveBusy = false;
  }
}

async function deleteAllChatArchives() {
  if (!chatArchiveIsAd() || chatArchiveBusy) return;
  if (!confirm("Delete every chat archive? Live chat messages are not affected.")) return;
  const typed = prompt('Type DELETE ALL ARCHIVES to confirm.');
  if (typed !== "DELETE ALL ARCHIVES") {
    if (typed !== null) showToast("Archive deletion cancelled.", "info");
    return;
  }
  if (!(await requireAdPassword({
    title: "Delete all archives?",
    message: "This permanently deletes every chat archive. Live chat messages are not affected.",
    confirmLabel: "Delete All Archives"
  }))) return;

  chatArchiveBusy = true;
  try {
    const { data, error } = await supabaseClient.rpc("admin_delete_all_chat_archives");
    if (error) throw error;
    closeChatArchiveViewer();
    chatArchiveLoaded = false;
    await loadChatArchives();
    showToast(`Deleted ${data?.deleted || 0} chat archive${data?.deleted === 1 ? "" : "s"}.`, "success");
  } catch (error) {
    showToast("Could not delete chat archives: " + (error?.message || "unknown error"), "error");
  } finally {
    chatArchiveBusy = false;
  }
}

async function deleteAllChats() {
  if (!chatArchiveIsAd() || chatArchiveBusy) return;
  const first = confirm("Permanently delete ALL chat messages and reactions, plus every custom group and direct-message channel? Official team channels stay, but their entire message history is erased. This cannot be undone.");
  if (!first) return;
  const typed = prompt('Type DELETE ALL CHATS to confirm.');
  if (typed !== "DELETE ALL CHATS") {
    if (typed !== null) showToast("Chat deletion cancelled.", "info");
    return;
  }
  if (!(await requireAdPassword({
    title: "Delete all chats?",
    message: "This permanently deletes every chat message and reaction, plus all custom groups and direct-message channels. Official team channels stay, but their history is erased.",
    confirmLabel: "Delete ALL Chats"
  }))) return;

  chatArchiveBusy = true;
  try {
    const { data, error } = await supabaseClient.rpc("admin_delete_all_chats");
    if (error) throw error;
    if (Array.isArray(state.chatMessages)) state.chatMessages = [];
    if (Array.isArray(state.chatGroups)) state.chatGroups = [];
    if (typeof fetchChatData === "function") await fetchChatData();
    showToast(`Deleted ${data?.messages || 0} messages, ${data?.reactions || 0} reactions, and ${data?.channels || 0} custom/DM channels.`, "success");
  } catch (error) {
    showToast("Could not delete all chats: " + (error?.message || "unknown error"), "error");
  } finally {
    chatArchiveBusy = false;
  }
}

function openChatArchives() {
  if (!chatArchiveIsAd()) {
    showToast("Only an Athletic Director can open chat archives.", "error");
    return;
  }
  switchMainView("admin");
  switchAdminTab("archives");
}
