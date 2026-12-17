// Small, text-only family chat shared by a parent account and the students
// linked to it. Photos and videos stay in the team gallery; this keeps the
// family table small and private.
(function () {
  function escape(value) {
    return typeof window.escapeHtml === "function"
      ? window.escapeHtml(value)
      : String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }

  function formatWhen(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function hostId(which) {
    return which === "parent" ? "parent-family-chat" : "student-family-chat";
  }

  async function load() {
    if (window.cswPreviewState?.active) {
      if (currentSession?.role === "STUDENT" && currentSession.email && typeof supabaseClient !== "undefined" && supabaseClient) {
        const { data, error } = await supabaseClient.rpc("get_csw_family_chat", { p_student_email: currentSession.email });
        if (error) throw error;
        return data || null;
      }
      return window.cswPreviewFamilyChat || null;
    }
    if (typeof supabaseClient === "undefined" || !supabaseClient || !currentSession) return null;
    const { data, error } = await supabaseClient.rpc("get_csw_family_chat");
    if (error) throw error;
    return data || null;
  }

  function messageRows(messages) {
    if (!messages?.length) {
      return `<p class="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">No family messages yet. Start the conversation below.</p>`;
    }
    const myEmail = String(currentSession?.email || "").toLowerCase();
    return messages.map(message => {
      const mine = String(message.senderEmail || "").toLowerCase() === myEmail;
      return `<div class="flex ${mine ? "justify-end" : "justify-start"}">
        <div class="max-w-[85%] rounded-2xl px-3.5 py-2.5 ${mine ? "bg-christwood-blue text-white" : "bg-slate-100 text-slate-900"}">
          <div class="text-[10px] font-bold uppercase tracking-wide ${mine ? "text-sky-100" : "text-slate-500"}">${escape(message.senderName || message.senderEmail || "Family")} · ${escape(formatWhen(message.createdAt))}</div>
          <p class="mt-1 whitespace-pre-wrap break-words text-sm">${escape(message.message || "")}</p>
        </div>
      </div>`;
    }).join("");
  }

  function memberChips(members) {
    return (members || []).map(member => `<span class="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700">${escape(member.name || member.email)}${member.role === "PARENT" ? " · Parent" : ""}</span>`).join("");
  }

  async function render(which) {
    const host = document.getElementById(hostId(which));
    if (!host) return;
    if (!currentSession || !["PARENT", "STUDENT"].includes(currentSession.role)) {
      host.innerHTML = "";
      return;
    }
    host.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500 shadow-sm">Loading family chat...</div>`;
    let data = null;
    try {
      data = await load();
    } catch (error) {
      host.innerHTML = `<div class="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">Could not load family chat: ${escape(error?.message || "unknown error")}</div>`;
      return;
    }
    if (!data?.familyId) {
      host.innerHTML = `<div class="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">No family group is linked to this account yet. Ask the Athletics office to link a parent account to your student email.</div>`;
      return;
    }
    const preview = window.cswPreviewState?.active === true;
    host.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 class="font-display text-xl font-bold text-christwood-blue uppercase">Family chat</h3>
          <p class="text-xs text-slate-500 mt-0.5">${escape(data.familyName || "Your family")} · text messages only</p>
        </div>
        <div class="flex flex-wrap gap-1">${memberChips(data.members)}</div>
      </div>
      <div class="mt-4 max-h-80 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3">${messageRows(data.messages)}</div>
      <form onsubmit="FamilyChat.send(event, '${which}')" class="mt-3 flex items-center gap-2">
        <input id="family-chat-input-${which}" maxlength="2000" autocomplete="off" placeholder="${preview ? "Preview is read-only" : "Write a message to your family..."}" ${preview ? "disabled" : ""} class="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm disabled:bg-slate-100" />
        <button type="submit" ${preview ? "disabled" : ""} class="rounded-xl bg-christwood-blue px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">Send</button>
      </form>
      <p class="mt-2 text-[11px] text-slate-500">Only this parent account and its linked students can read these messages. Text only, so it uses very little database space.</p>
    </div>`;
    const stream = host.querySelector(".overflow-y-auto");
    if (stream) stream.scrollTop = stream.scrollHeight;
  }

  async function send(event, which) {
    event.preventDefault();
    if (window.cswPreviewState?.active) {
      if (typeof toast === "function") toast("Preview is read-only. Exit preview to send a family message.", "error");
      return;
    }
    const form = event.target;
    const input = form.querySelector("input");
    const text = String(input?.value || "").trim();
    if (!text) return;
    if (typeof supabaseClient === "undefined" || !supabaseClient) {
      if (typeof toast === "function") toast("The portal is not connected right now.", "error");
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = "Sending..."; }
    try {
      const { error } = await supabaseClient.rpc("send_csw_family_message", { p_message: text });
      if (error) {
        if (typeof toast === "function") toast("Could not send family message: " + error.message, "error");
        return;
      }
      input.value = "";
      await render(which);
    } finally {
      if (button) { button.disabled = false; button.textContent = "Send"; }
    }
  }

  window.FamilyChat = { render, send, load };
})();
