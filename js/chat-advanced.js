// Advanced chat controls: pins, edits, reports, receipts, exports,
// broadcasts, scheduled messages, templates, and audit views.

function chatAdOnly() {
  return Boolean(currentSession && currentSession.role === "AD");
}

function chatActiveChannel() {
  return getAccessibleChatChannels().find(channel => channel.id === activeChatChannelId) || null;
}

function chatPlainMessage(value) {
  return String(value || "")
    .replace(/\[MEDIA:(?:image|video):[^\]]+\]/g, "")
    .trim();
}

function chatShortDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

function chatCloseToolModal() {
  document.getElementById("chat-tool-modal")?.remove();
}

function openChatToolModal(title, bodyHtml, options = {}) {
  chatCloseToolModal();
  const overlay = document.createElement("div");
  overlay.id = "chat-tool-modal";
  overlay.className = "fixed inset-0 z-[100] bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5";
  overlay.innerHTML = `
    <div role="dialog" aria-modal="true" class="w-full ${options.wide ? "max-w-3xl" : "max-w-lg"} max-h-[92vh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col">
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
        <div>
          <h3 class="font-display text-xl font-bold uppercase text-christwood-blue">${escapeHtml(title)}</h3>
          ${options.subtitle ? `<p class="text-xs text-slate-500 mt-0.5">${escapeHtml(options.subtitle)}</p>` : ""}
        </div>
        <button type="button" data-chat-tool-close aria-label="Close" class="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200">✕</button>
      </div>
      <div class="overflow-y-auto p-5">${bodyHtml}</div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener("click", event => {
    if (event.target === overlay || event.target.closest("[data-chat-tool-close]")) chatCloseToolModal();
  });
  return overlay;
}

function renderPinnedChatMessages(active) {
  const banner = document.getElementById("chat-pinned-banner");
  if (!banner) return;
  const pinned = state.chatMessages
    .filter(message => message.channelId === active.id && message.pinnedAt)
    .sort((a, b) => new Date(b.pinnedAt).getTime() - new Date(a.pinnedAt).getTime())
    .slice(0, 3);

  if (!pinned.length) {
    banner.classList.add("hidden");
    banner.innerHTML = "";
    return;
  }

  const canUnpin = currentSession.role === "AD" || currentSession.role === "COACH";
  banner.classList.remove("hidden");
  banner.innerHTML = `
    <div class="flex items-start gap-2">
      <span class="text-sm" aria-hidden="true">📌</span>
      <div class="min-w-0 flex-1 space-y-1">
        ${pinned.map(message => `
          <div class="flex items-start gap-2 text-[11px] text-amber-950">
            <span class="font-bold shrink-0">${escapeHtml(message.senderName)}:</span>
            <span class="line-clamp-2 break-words">${escapeHtml(chatPlainMessage(message.text) || "Attachment")}</span>
            ${canUnpin ? `<button type="button" onclick="toggleChatMessagePin('${escapeHtml(message.id)}', false)" class="ml-auto shrink-0 font-bold text-amber-700 hover:underline">Unpin</button>` : ""}
          </div>
        `).join("")}
      </div>
    </div>`;
}

async function toggleChatMessagePin(messageId, pinned) {
  if (!supabaseClient) return;
  const { error } = await supabaseClient.rpc("set_chat_message_pin", {
    p_message_id: messageId,
    p_pinned: Boolean(pinned)
  });
  if (error) {
    showToast("Could not update pin: " + error.message, "error");
    return;
  }
  const message = state.chatMessages.find(item => String(item.id) === String(messageId));
  if (message) message.pinnedAt = pinned ? new Date().toISOString() : null;
  saveLocalCache();
  renderActiveChatChannel();
  showToast(pinned ? "Message pinned." : "Message unpinned.", "success");
}

function editChatMessage(messageId) {
  const message = state.chatMessages.find(item => String(item.id) === String(messageId));
  if (!message) return;
  openChatToolModal("Edit Message", `
    <form id="chat-edit-form" class="space-y-3">
      <label class="block text-xs font-bold uppercase text-slate-600">Message
        <textarea id="chat-edit-text" rows="4" maxlength="1000" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm normal-case">${escapeHtml(chatPlainMessage(message.text))}</textarea>
      </label>
      <p class="text-[11px] text-slate-500">The previous version is kept in the edit history for ADs.</p>
      <div class="flex justify-end gap-2">
        <button type="button" data-chat-tool-close class="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button type="submit" class="rounded-xl bg-christwood-blue px-4 py-2.5 text-xs font-bold text-white hover:bg-christwood-royal">Save Edit</button>
      </div>
    </form>`);
  const form = document.getElementById("chat-edit-form");
  const textarea = document.getElementById("chat-edit-text");
  textarea?.focus();
  form?.addEventListener("submit", async event => {
    event.preventDefault();
    const next = textarea.value.trim();
    if (!next) {
      showToast("Enter message text.", "error");
      return;
    }
    const { data, error } = await supabaseClient.rpc("edit_chat_message", {
      p_message_id: messageId,
      p_message: next
    });
    if (error) {
      showToast("Could not edit message: " + error.message, "error");
      return;
    }
    message.text = data?.message || next;
    message.editedAt = data?.edited_at || new Date().toISOString();
    saveLocalCache();
    chatCloseToolModal();
    renderActiveChatChannel();
    showToast("Message updated.", "success");
  });
}

async function openChatMessageEditHistory(messageId) {
  const { data, error } = await supabaseClient.rpc("get_chat_message_edits", { p_message_id: messageId });
  if (error) {
    showToast("Could not load edit history: " + error.message, "error");
    return;
  }
  const edits = Array.isArray(data) ? data : [];
  openChatToolModal("Message Edit History", `
    <div class="space-y-3">
      ${edits.length ? edits.map(edit => `
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p class="text-[11px] font-bold text-slate-500">${escapeHtml(edit.edited_by_name || "Staff")} • ${escapeHtml(chatShortDate(edit.edited_at))}</p>
          <p class="mt-2 text-xs text-slate-500 line-through whitespace-pre-wrap">${escapeHtml(chatPlainMessage(edit.old_message) || "Attachment")}</p>
          <p class="mt-1 text-sm text-slate-800 whitespace-pre-wrap">${escapeHtml(chatPlainMessage(edit.new_message) || "Attachment")}</p>
        </div>
      `).join("") : '<p class="text-sm text-slate-500">No edits recorded yet.</p>'}
    </div>`, { wide: true });
}

function reportChatMessage(messageId) {
  const message = state.chatMessages.find(item => String(item.id) === String(messageId));
  if (!message) return;
  openChatToolModal("Report Message", `
    <form id="chat-report-form" class="space-y-3">
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <p class="text-[11px] font-bold text-slate-500">${escapeHtml(message.senderName)}</p>
        <p class="mt-1 text-sm text-slate-800 whitespace-pre-wrap">${escapeHtml(chatPlainMessage(message.text) || "Attachment")}</p>
      </div>
      <label class="block text-xs font-bold uppercase text-slate-600">Why are you reporting this?
        <textarea id="chat-report-reason" rows="3" maxlength="500" required placeholder="Example: This message is inappropriate or off-topic." class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm normal-case"></textarea>
      </label>
      <div class="flex justify-end gap-2">
        <button type="button" data-chat-tool-close class="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button type="submit" class="rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-amber-700">Send Report</button>
      </div>
    </form>`);
  document.getElementById("chat-report-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const reason = document.getElementById("chat-report-reason").value.trim();
    if (!reason) return;
    const { data, error } = await supabaseClient.rpc("report_chat_message", {
      p_message_id: messageId,
      p_reason: reason
    });
    if (error) {
      showToast("Could not send report: " + error.message, "error");
      return;
    }
    chatCloseToolModal();
    showToast(data?.reported === false ? "You already reported this message." : "Report sent to the AD team.", "success");
  });
}

async function openChatReadReceipts(messageId) {
  const { data, error } = await supabaseClient.rpc("get_chat_message_readers", { p_message_id: messageId });
  if (error) {
    showToast("Could not load read receipts: " + error.message, "error");
    return;
  }
  const readers = Array.isArray(data?.readers) ? data.readers : [];
  openChatToolModal("Seen By", `
    <div class="space-y-3">
      <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm font-bold text-emerald-800">
        ${escapeHtml(String(data?.count || 0))} member${Number(data?.count) === 1 ? "" : "s"} have seen this message.
      </div>
      ${readers.length ? readers.map(reader => `
        <div class="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-800 truncate">${escapeHtml(reader.name || reader.email || "Member")}</p>
            <p class="text-[11px] text-slate-500 truncate">${escapeHtml(reader.email || "")}</p>
          </div>
          <span class="text-[11px] text-slate-500 shrink-0">${escapeHtml(chatShortDate(reader.last_read_at))}</span>
        </div>
      `).join("") : '<p class="text-sm text-slate-500">No one else has seen this message yet.</p>'}
    </div>`);
}

async function removeChatMessageMedia(messageId) {
  if (!(await appConfirm({
    title: "Remove this attachment?",
    message: "The photo or video will be removed for everyone, but the message text and chat history stay.",
    confirmLabel: "Remove Attachment",
    tone: "warning"
  }))) return;

  const { data, error } = await supabaseClient.rpc("remove_chat_message_media", { p_message_id: messageId });
  if (error) {
    showToast("Could not remove attachment: " + error.message, "error");
    return;
  }

  const message = state.chatMessages.find(item => String(item.id) === String(messageId));
  if (message) message.text = data?.message || message.text;
  const cleanupErrors = [];
  for (const path of (Array.isArray(data?.media_paths) ? data.media_paths : [])) {
    const cleanup = await removeChatMediaObject(String(path).replace(/^chat-media\//, ""));
    if (!cleanup.ok) cleanupErrors.push(cleanup.error);
  }
  saveLocalCache();
  renderActiveChatChannel();
  showToast(cleanupErrors.length ? "Attachment removed, but storage cleanup failed: " + cleanupErrors.join(" ") : "Attachment removed.", cleanupErrors.length ? "error" : "success");
}

async function markChannelReadReceipt(channelId) {
  if (!supabaseClient || !channelId || !currentSession) return;
  const last = chatReadReceiptTimers.get(channelId) || 0;
  if (Date.now() - last < 60000) return;
  chatReadReceiptTimers.set(channelId, Date.now());
  try {
    await supabaseClient.rpc("mark_chat_channel_read", { p_channel_id: channelId });
  } catch (error) {
    console.warn("Could not record chat read receipt:", error?.message || error);
  }
}

async function triggerScheduledChatMessages() {
  if (!supabaseClient || !chatAdOnly()) return;
  try {
    await supabaseClient.rpc("trigger_due_scheduled_chat_messages");
  } catch (error) {
    console.warn("Could not send due scheduled chat messages:", error?.message || error);
  }
}

async function syncRosterGroupMemberships() {
  if (!supabaseClient || !currentSession || currentSession.role === "STUDENT" || rosterSyncInFlight) return;
  rosterSyncInFlight = true;
  try {
    for (const group of state.chatGroups.filter(item => !item.isDirect && item.syncRoster && item.teamId)) {
      const team = state.teams.find(item => item.id === group.teamId);
      if (!team) continue;
      const desired = [...new Set([
        ...(team.roster || []).map(student => student.email).filter(Boolean),
        group.createdByEmail,
        currentSession.email
      ].filter(Boolean).map(email => String(email).toLowerCase()))];
      const current = [...new Set((group.memberEmails || []).map(email => String(email).toLowerCase()))];
      if (desired.length === current.length && desired.every(email => current.includes(email))) continue;
      const { data, error } = await supabaseClient.from("csw_chat_channels")
        .update({ member_emails: desired })
        .eq("id", group.id)
        .select("*")
        .single();
      if (!error && data) Object.assign(group, mapChatChannelRow(data));
    }
  } finally {
    rosterSyncInFlight = false;
  }
}

function applyChatGroupTemplate(template) {
  const teamSelect = document.getElementById("new-group-team");
  const team = state.teams.find(item => item.id === teamSelect?.value);
  if (!team) {
    showToast("Choose a program first, or select members manually.", "info");
    return;
  }
  const nameInput = document.getElementById("new-group-name");
  const permissionInput = document.getElementById("new-group-permission");
  const syncInput = document.getElementById("new-group-sync-roster");
  const expiresInput = document.getElementById("new-group-expires");
  const memberBoxes = [...document.querySelectorAll('input[name="new-group-member"]')];

  permissionInput.value = template === "travel" ? "ALL" : "STAFF_ONLY";
  syncInput.checked = template !== "staff";
  expiresInput.value = "";
  nameInput.value = `${team.name} ${template === "announcements" ? "Announcements" : template === "staff" ? "Staff" : "Travel"}`;

  if (template === "staff") {
    memberBoxes.forEach(box => { box.checked = false; });
  } else {
    memberBoxes.forEach(box => { box.checked = true; });
  }
  if (template === "travel") {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    expiresInput.value = date.toISOString().slice(0, 10);
  }
}

function chatCsvEscape(value) {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function chatDownloadText(filename, text, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function loadActiveChatExport() {
  const active = chatActiveChannel();
  if (!active) {
    showToast("Choose a chat first.", "error");
    return null;
  }
  const { data, error } = await supabaseClient.rpc("admin_export_chat_history", { p_channel_id: active.id });
  if (error) {
    showToast("Could not export chat history: " + error.message, "error");
    return null;
  }
  return { active, messages: Array.isArray(data?.messages) ? data.messages : [] };
}

async function exportActiveChatHistory() {
  if (!chatAdOnly()) return;
  const result = await loadActiveChatExport();
  if (!result) return;
  const header = ["Sent at", "Sender", "Email", "Role", "Message"];
  const lines = [header.join(",")].concat(result.messages.map(message => [
    message.created_at,
    message.sender_name,
    message.sender_email,
    message.sender_role,
    message.message
  ].map(chatCsvEscape).join(",")));
  const safeName = result.active.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "chat";
  chatDownloadText(`${safeName}-history.csv`, lines.join("\r\n"), "text/csv;charset=utf-8");
  showToast(`${result.messages.length} message${result.messages.length === 1 ? "" : "s"} exported.`, "success");
}

async function printActiveChatHistory() {
  if (!chatAdOnly()) return;
  const result = await loadActiveChatExport();
  if (!result) return;
  const win = window.open("", "_blank");
  if (!win) {
    showToast("Allow popups to print or save this chat as a PDF.", "error");
    return;
  }
  win.document.write(`<!doctype html><html><head><title>${escapeHtml(result.active.name)} history</title>
    <style>body{font-family:Arial,sans-serif;margin:24px;color:#1e293b}h1{font-size:20px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;vertical-align:top}th{background:#f1f5f9}small{color:#64748b}.msg{white-space:pre-wrap}</style>
    </head><body><h1>${escapeHtml(result.active.name)}</h1><p><small>Exported ${escapeHtml(new Date().toLocaleString())}</small></p>
    <table><thead><tr><th>Sent</th><th>Sender</th><th>Message</th></tr></thead><tbody>
    ${result.messages.map(message => `<tr><td><small>${escapeHtml(chatShortDate(message.created_at))}</small></td><td><strong>${escapeHtml(message.sender_name || "")}</strong><br><small>${escapeHtml(message.sender_email || "")}</small></td><td class="msg">${escapeHtml(chatPlainMessage(message.message) || "Attachment")}</td></tr>`).join("")}
    </tbody></table></body></html>`);
  win.document.close();
  win.focus();
  win.print();
}

async function clearActiveChatHistoryBefore() {
  if (!chatAdOnly()) return;
  const active = chatActiveChannel();
  const dateValue = document.getElementById("manage-clear-before-date")?.value || "";
  if (!active || !dateValue) {
    showToast("Choose a chat and a cutoff date.", "error");
    return;
  }
  const cutoff = new Date(`${dateValue}T00:00:00`);
  if (!(await appConfirm({
    title: `Clear ${active.name} before ${dateValue}?`,
    message: "This permanently removes older messages and reactions for everyone. Newer messages stay. Chat archives are not affected.",
    confirmLabel: "Clear Older Messages",
    tone: "warning"
  }))) return;

  const { data, error } = await supabaseClient.rpc("admin_clear_chat_history_before", {
    p_channel_id: active.id,
    p_before: cutoff.toISOString()
  });
  if (error) {
    showToast("Could not clear older messages: " + error.message, "error");
    return;
  }
  const removed = state.chatMessages.filter(message => message.channelId === active.id && message.timestamp < cutoff.getTime());
  const removedIds = new Set(removed.map(message => String(message.id)));
  state.chatMessages = state.chatMessages.filter(message => message.channelId !== active.id || message.timestamp >= cutoff.getTime());
  state.chatReactions = state.chatReactions.filter(reaction => !removedIds.has(reaction.messageId));
  saveLocalCache();
  closeModal("manage-group-modal");
  renderTeamChatHub();
  updateUnreadChatBadges();
  showToast(`${Number(data?.messages) || 0} older message${Number(data?.messages) === 1 ? "" : "s"} cleared.`, "success");
}

function openChatBroadcastModal() {
  if (!chatAdOnly()) return;
  const channels = getAccessibleChatChannels().filter(channel => channel.type !== "DM");
  openChatToolModal("Broadcast Announcement", `
    <form id="chat-broadcast-form" class="space-y-4">
      <label class="block text-xs font-bold uppercase text-slate-600">Message
        <textarea id="chat-broadcast-message" rows="4" maxlength="1000" required placeholder="One announcement for every selected team and group..." class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm normal-case"></textarea>
      </label>
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div class="flex items-center justify-between gap-2 mb-2">
          <p class="text-xs font-bold uppercase text-slate-700">Send to</p>
          <button type="button" id="chat-broadcast-select-all" class="text-xs font-semibold text-christwood-royal hover:underline disabled:opacity-50">Select all</button>
        </div>
        <div class="grid sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
          ${channels.map(channel => `
            <label class="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-2 text-xs cursor-pointer">
              <input type="checkbox" name="chat-broadcast-channel" value="${escapeHtml(channel.id)}" class="mt-0.5 w-4 h-4 rounded text-christwood-blue" />
              <span class="min-w-0">
                <span class="block font-bold text-slate-800 truncate">${escapeHtml(channel.name)}</span>
                <span class="block text-[11px] text-slate-500 truncate">${escapeHtml(channel.subtitle)}</span>
              </span>
            </label>
          `).join("") || '<p class="text-xs text-slate-500">No team or group chats available.</p>'}
        </div>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" data-chat-tool-close class="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">Cancel</button>
        <button type="submit" class="rounded-xl bg-violet-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-violet-800">Broadcast Now</button>
      </div>
    </form>`, { wide: true });

  const broadcastForm = document.getElementById("chat-broadcast-form");
  const broadcastBoxes = [...(broadcastForm?.querySelectorAll('input[name="chat-broadcast-channel"]') || [])];
  const broadcastSelectAll = document.getElementById("chat-broadcast-select-all");
  const syncBroadcastSelectAll = () => {
    if (!broadcastSelectAll) return;
    const allSelected = broadcastBoxes.length > 0 && broadcastBoxes.every(box => box.checked);
    broadcastSelectAll.textContent = allSelected ? "Clear all" : "Select all";
    broadcastSelectAll.disabled = broadcastBoxes.length === 0;
  };
  broadcastSelectAll?.addEventListener("click", () => {
    const allSelected = broadcastBoxes.length > 0 && broadcastBoxes.every(box => box.checked);
    broadcastBoxes.forEach(box => { box.checked = !allSelected; });
    syncBroadcastSelectAll();
  });
  broadcastBoxes.forEach(box => box.addEventListener("change", syncBroadcastSelectAll));
  syncBroadcastSelectAll();

  broadcastForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const text = document.getElementById("chat-broadcast-message").value.trim();
    const ids = [...document.querySelectorAll('input[name="chat-broadcast-channel"]:checked')].map(box => box.value);
    if (!text || !ids.length) {
      showToast("Write a message and choose at least one chat.", "error");
      return;
    }
    const { data: authData, error: authError } = await supabaseClient.auth.getUser();
    const sender = authData?.user;
    if (authError || !sender?.id || sender.id !== currentSession.id || !sender.email) {
      showToast("Your sign-in has expired. Sign in again.", "error");
      return;
    }
    const byId = new Map(channels.map(channel => [channel.id, channel]));
    const rows = ids.map(id => {
      const channel = byId.get(id);
      return {
        team_id: channel.type === "TEAM" ? channel.teamId : channel.id,
        channel_id: channel.id,
        sender_id: sender.id,
        sender_name: currentSession.name,
        sender_email: sender.email,
        sender_role: currentSession.role,
        message: text
      };
    });
    const { data, error } = await supabaseClient.from("csw_chat_messages").insert(rows).select();
    if (error) {
      showToast("Could not broadcast: " + error.message, "error");
      return;
    }
    (data || []).forEach(handleIncomingChatMessage);
    chatCloseToolModal();
    renderTeamChatHub();
    showToast(`Announcement sent to ${ids.length} chat${ids.length === 1 ? "" : "s"}.`, "success");
  });
}

async function openScheduledChatModal() {
  if (!chatAdOnly()) return;
  const active = chatActiveChannel();
  if (!active) {
    showToast("Choose a chat to schedule a message.", "error");
    return;
  }
  openChatToolModal("Scheduled Announcements", `
    <div class="space-y-4">
      <p class="text-xs text-slate-500">Scheduling for <strong class="text-slate-800">${escapeHtml(active.name)}</strong>.</p>
      <form id="chat-schedule-form" class="space-y-3">
        <label class="block text-xs font-bold uppercase text-slate-600">Message
          <textarea id="chat-schedule-message" rows="3" maxlength="1000" required placeholder="Write the announcement..." class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm normal-case"></textarea>
        </label>
        <label class="block text-xs font-bold uppercase text-slate-600">Send at
          <input id="chat-schedule-at" type="datetime-local" required class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm normal-case" />
        </label>
        <button type="submit" class="w-full rounded-xl bg-indigo-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-800">Schedule Message</button>
      </form>
      <div>
        <h4 class="text-xs font-bold uppercase text-slate-600 mb-2">Pending messages</h4>
        <div id="scheduled-chat-list" class="space-y-2"><p class="text-sm text-slate-500">Loading...</p></div>
      </div>
    </div>`, { wide: true });

  document.getElementById("chat-schedule-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const message = document.getElementById("chat-schedule-message").value.trim();
    const sendAt = document.getElementById("chat-schedule-at").value;
    if (!message || !sendAt) return;
    const { error } = await supabaseClient.rpc("schedule_chat_announcement", {
      p_channel_id: active.id,
      p_message: message,
      p_send_at: new Date(sendAt).toISOString()
    });
    if (error) {
      showToast("Could not schedule message: " + error.message, "error");
      return;
    }
    document.getElementById("chat-schedule-message").value = "";
    showToast("Announcement scheduled.", "success");
    loadScheduledChatMessages();
  });
  loadScheduledChatMessages();
}

async function loadScheduledChatMessages() {
  const list = document.getElementById("scheduled-chat-list");
  if (!list) return;
  const { data, error } = await supabaseClient.rpc("list_scheduled_chat_announcements");
  if (error) {
    list.innerHTML = `<p class="text-sm text-rose-700">Could not load scheduled messages: ${escapeHtml(error.message)}</p>`;
    return;
  }
  const rows = Array.isArray(data) ? data : [];
  const byId = new Map(getAccessibleChatChannels().map(channel => [channel.id, channel]));
  list.innerHTML = rows.length ? rows.map(row => `
    <div class="rounded-xl border border-slate-200 p-3">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-[11px] font-bold text-indigo-700">${escapeHtml(chatShortDate(row.send_at))}</p>
          <p class="text-[11px] text-slate-500">${escapeHtml(byId.get(row.channel_id)?.name || row.channel_id)}</p>
          <p class="mt-1 text-sm text-slate-800 whitespace-pre-wrap">${escapeHtml(chatPlainMessage(row.message))}</p>
        </div>
        <button type="button" onclick="cancelScheduledChatMessage('${escapeHtml(row.id)}')" class="shrink-0 text-[11px] font-bold text-rose-600 hover:underline">Cancel</button>
      </div>
    </div>
  `).join("") : '<p class="text-sm text-slate-500">No pending scheduled messages.</p>';
}

async function cancelScheduledChatMessage(id) {
  const { error } = await supabaseClient.rpc("cancel_scheduled_chat_announcement", { p_id: id });
  if (error) {
    showToast("Could not cancel scheduled message: " + error.message, "error");
    return;
  }
  showToast("Scheduled message cancelled.", "success");
  loadScheduledChatMessages();
}

function chatCanManageModeration() {
  return Boolean(currentSession && ["AD", "COACH"].includes(currentSession.role));
}

function chatMaskModerationTerm(term) {
  return String(term || "")
    .split(/\s+/)
    .filter(Boolean)
    .map(word => word.slice(0, 1) + "*".repeat(Math.max(2, word.length - 1)))
    .join(" ");
}

function chatModerationConfigHtml(config, isAd) {
  const terms = Array.isArray(config?.terms) ? config.terms : [];
  const enabled = config?.enabled !== false;
  return `
    <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-extrabold uppercase tracking-wide text-slate-700">Automatic flagging</p>
          <p class="mt-1 text-[11px] text-slate-500">Team and group messages that match a saved term go into the report queue. Direct messages are not scanned.</p>
        </div>
        <label class="flex items-center gap-2 text-[11px] font-bold text-slate-700 ${isAd ? "" : "opacity-60"}">
          <input type="checkbox" id="chat-auto-moderation-enabled" onchange="toggleChatAutoModeration(this.checked)" ${enabled ? "checked" : ""} ${isAd ? "" : "disabled"} class="h-4 w-4 rounded border-slate-300">
          School-wide
        </label>
      </div>
      <form onsubmit="addChatModerationTerm(event)" class="mt-3 flex flex-col sm:flex-row gap-2">
        <input id="chat-moderation-term-input" maxlength="80" autocomplete="off" spellcheck="false" placeholder="Add a word or phrase" class="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm">
        <button type="submit" class="px-3 py-2 rounded-lg bg-christwood-blue text-white text-xs font-bold hover:bg-christwood-royal">Add term</button>
      </form>
      <div class="mt-3 flex flex-wrap gap-2">
        ${terms.length ? terms.map(item => `
          <span class="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-mono text-slate-600">
            ${escapeHtml(item.masked || chatMaskModerationTerm(item.term))}
            <button type="button" onclick="removeChatModerationTerm('${escapeHtml(item.id)}')" class="text-rose-500 hover:text-rose-700 font-bold" title="Remove term" aria-label="Remove term">×</button>
          </span>
        `).join("") : '<p class="text-[11px] text-slate-500">No terms saved yet.</p>'}
      </div>
      <p class="mt-2 text-[10px] text-slate-400">Saved terms are stored in Supabase and masked here. ${isAd ? "Coaches can view these settings and manage the term list, but cannot change the on/off switches." : "Only Athletic Directors can change the school-wide or per-chat on/off switches. You can still manage this term list."}</p>
    </div>
  `;
}

async function openChatModerationModal() {
  if (!chatCanManageModeration()) return;
  const isAd = chatAdOnly();
  const [configResult, reportResult] = await Promise.all([
    supabaseClient.rpc("get_chat_moderation_config"),
    isAd ? supabaseClient.rpc("get_chat_message_reports") : Promise.resolve({ data: [], error: null })
  ]);
  if (configResult.error) {
    showToast("Could not load moderation settings: " + configResult.error.message, "error");
    return;
  }
  if (isAd && reportResult.error) {
    showToast("Could not load chat reports: " + reportResult.error.message, "error");
  }
  const config = configResult.data || { enabled: true, terms: [] };
  const reports = isAd && Array.isArray(reportResult.data) ? reportResult.data : [];
  openChatToolModal(isAd ? "Chat Moderation" : "Chat Safety", `
    <div class="space-y-4">
      ${chatModerationConfigHtml(config, isAd)}
      ${isAd ? `<div class="space-y-3">
        ${reports.length ? reports.map(report => `
          <div class="rounded-xl border ${report.status === "OPEN" ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-white"} p-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${report.status === "OPEN" ? "bg-amber-200 text-amber-900" : "bg-slate-200 text-slate-700"}">${escapeHtml(report.status)}</span>
              <span class="text-[11px] text-slate-500">${escapeHtml(chatShortDate(report.created_at))}</span>
              <span class="text-[11px] text-slate-500">Reported by ${escapeHtml(report.reporter_email || "member")}</span>
            </div>
            <p class="mt-2 text-xs font-semibold text-slate-700">Reason: ${escapeHtml(report.reason)}</p>
            <div class="mt-2 rounded-lg border border-slate-200 bg-white p-2">
              <p class="text-[11px] font-bold text-slate-500">${escapeHtml(report.sender_name || "Unknown")}</p>
              <p class="text-sm text-slate-800 whitespace-pre-wrap">${escapeHtml(chatPlainMessage(report.message) || "Attachment")}</p>
            </div>
            ${report.status === "OPEN" ? `
              <div class="mt-2 flex flex-wrap gap-2">
                <button type="button" onclick="resolveChatReport('${escapeHtml(report.id)}', 'DISMISSED')" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200">Dismiss</button>
                <button type="button" onclick="resolveChatReport('${escapeHtml(report.id)}', 'RESOLVED')" class="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold hover:bg-emerald-100">Mark Resolved</button>
                <button type="button" onclick="deleteReportedChatMessage('${escapeHtml(report.message_id)}')" class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-[11px] font-bold hover:bg-rose-100">Delete Message</button>
              </div>` : ""}
          </div>
        `).join("") : '<p class="text-sm text-slate-500">No chat reports yet.</p>'}
      </div>` : ""}
    </div>`, { wide: true });
}

async function toggleChatAutoModeration(enabled) {
  const { error } = await supabaseClient.rpc("set_chat_moderation_enabled", { p_enabled: enabled });
  if (error) {
    showToast("Could not update automatic flagging: " + error.message, "error");
    openChatModerationModal();
    return;
  }
  showToast(enabled ? "Automatic flagging enabled." : "Automatic flagging disabled.", "success");
}

async function addChatModerationTerm(event) {
  event.preventDefault();
  const input = document.getElementById("chat-moderation-term-input");
  const term = input?.value.trim() || "";
  if (term.length < 2) {
    showToast("Enter at least two characters.", "error");
    return;
  }
  const { error } = await supabaseClient.rpc("add_chat_moderation_term", { p_term: term });
  if (error) {
    showToast("Could not add moderation term: " + error.message, "error");
    return;
  }
  if (input) input.value = "";
  showToast("Moderation term saved.", "success");
  openChatModerationModal();
}

async function removeChatModerationTerm(id) {
  if (!(await appConfirm({
    title: "Remove this moderation term?",
    message: "Messages will stop being auto-flagged for this term.",
    confirmLabel: "Remove Term",
    tone: "warning"
  }))) return;
  const { error } = await supabaseClient.rpc("remove_chat_moderation_term", { p_id: id });
  if (error) {
    showToast("Could not remove moderation term: " + error.message, "error");
    return;
  }
  showToast("Moderation term removed.", "success");
  openChatModerationModal();
}

async function resolveChatReport(reportId, status) {
  const { error } = await supabaseClient.rpc("resolve_chat_message_report", {
    p_report_id: reportId,
    p_status: status
  });
  if (error) {
    showToast("Could not update report: " + error.message, "error");
    return;
  }
  showToast("Report updated.", "success");
  openChatModerationModal();
}

async function deleteReportedChatMessage(messageId) {
  if (!(await appConfirm({
    title: "Delete this reported message?",
    message: "The message and its reactions are removed for everyone. The report is marked resolved.",
    confirmLabel: "Delete Message",
    tone: "warning"
  }))) return;
  const { error } = await supabaseClient.from("csw_chat_messages").delete().eq("id", messageId);
  if (error) {
    showToast("Could not delete reported message: " + error.message, "error");
    return;
  }
  state.chatMessages = state.chatMessages.filter(message => String(message.id) !== String(messageId));
  saveLocalCache();
  renderTeamChatHub();
  showToast("Reported message deleted.", "success");
  openChatModerationModal();
}

async function openChatAuditLogModal() {
  if (!chatAdOnly()) return;
  const { data, error } = await supabaseClient
    .from("csw_audit_log")
    .select("id, actor_id, action, entity, record_id, team_id, occurred_at")
    .in("entity", ["csw_chat_messages", "csw_chat_channels", "csw_chat_archives", "csw_chat_message_reports", "csw_chat_channel_settings", "csw_chat_moderation_terms", "csw_chat_moderation_settings", "csw_chat_moderation_channel_settings"])
    .order("occurred_at", { ascending: false })
    .limit(100);
  if (error) {
    showToast("Could not load chat audit log: " + error.message, "error");
    return;
  }
  const rows = Array.isArray(data) ? data : [];
  const actorIds = [...new Set(rows.map(row => row.actor_id).filter(Boolean))];
  let names = new Map();
  if (actorIds.length) {
    const { data: profiles } = await supabaseClient.from("csw_profiles").select("id, full_name, email").in("id", actorIds);
    names = new Map((profiles || []).map(profile => [profile.id, profile.full_name || profile.email || "Staff"]));
  }
  openChatToolModal("Chat Audit Log", `
    <div class="space-y-2">
      ${rows.length ? rows.map(row => `
        <div class="rounded-xl border border-slate-200 p-3">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${row.action === "DELETE" ? "bg-rose-100 text-rose-800" : row.action === "INSERT" ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800"}">${escapeHtml(row.action)}</span>
            <span class="text-[11px] font-bold text-slate-700">${escapeHtml(row.entity)}</span>
            <span class="text-[11px] text-slate-500">${escapeHtml(chatShortDate(row.occurred_at))}</span>
          </div>
          <p class="mt-1 text-[11px] text-slate-500">${escapeHtml(names.get(row.actor_id) || "Staff")} • ${escapeHtml(row.record_id || "—")}${row.team_id ? ` • ${escapeHtml(row.team_id)}` : ""}</p>
        </div>
      `).join("") : '<p class="text-sm text-slate-500">No chat audit entries yet.</p>'}
    </div>`, { wide: true });
}
