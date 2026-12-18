    function normalizeChatSettings(source = {}) {
      const retention = Number(source.retentionDays ?? source.retention_days);
      return {
        description: typeof source.description === "string" ? source.description.slice(0, 200) : "",
        allowReactions: source.allowReactions !== false,
        allowAttachments: source.allowAttachments !== false,
        deletePermission: ["AUTHOR_OR_AD", "STAFF", "AD"].includes(source.deletePermission)
          ? source.deletePermission
          : "AUTHOR_OR_AD",
        retentionDays: [0, 30, 60, 90].includes(retention) ? retention : 0,
        quietHoursEnabled: source.quietHoursEnabled === true || source.quiet_hours_enabled === true,
        quietStart: /^\d{2}:\d{2}$/.test(source.quietStart || source.quiet_start || "") ? (source.quietStart || source.quiet_start) : "21:00",
        quietEnd: /^\d{2}:\d{2}$/.test(source.quietEnd || source.quiet_end || "") ? (source.quietEnd || source.quiet_end) : "06:00",
        staffOnlyMode: source.staffOnlyMode === true || source.staff_only_mode === true
      };
    }

    function chatSchoolMinutes() {
      try {
        const parts = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        }).formatToParts(new Date());
        const hour = Number(parts.find(part => part.type === "hour")?.value || 0) % 24;
        const minute = Number(parts.find(part => part.type === "minute")?.value || 0);
        return (hour * 60) + minute;
      } catch {
        const now = new Date();
        return (now.getHours() * 60) + now.getMinutes();
      }
    }

    function chatTimeToMinutes(value, fallback) {
      const match = /^(\d{2}):(\d{2})$/.exec(String(value || ""));
      if (!match) return fallback;
      const hours = Number(match[1]);
      const minutes = Number(match[2]);
      if (hours > 23 || minutes > 59) return fallback;
      return (hours * 60) + minutes;
    }

    function isChatQuietNow(active) {
      if (!active) return false;
      if (active.staffOnlyMode === true) return true;
      if (active.quietHoursEnabled !== true) return false;
      const now = chatSchoolMinutes();
      const start = chatTimeToMinutes(active.quietStart, 21 * 60);
      const end = chatTimeToMinutes(active.quietEnd, 6 * 60);
      return start <= end
        ? now >= start && now < end
        : now >= start || now < end;
    }

    function getAccessibleChatChannels() {
      if (!currentSession || currentSession.role === "PARENT") return [];
      const channels = [];
      const role = currentSession.role;
      const myEmail = (currentSession.email || "").toLowerCase();

      let accessibleTeamIds = [];
      if (role === "AD") {
        accessibleTeamIds = state.teams.map(t => t.id);
      } else if (role === "COACH") {
        accessibleTeamIds = getCoachTeamIds(currentSession);
      } else if (role === "STUDENT") {
        accessibleTeamIds = getStudentTeamIds(myEmail);
      }

      accessibleTeamIds.forEach(tid => {
        const team = state.teams.find(t => t.id === tid);
        if (!team) return;
        const channelId = `team:${team.id}`;
        const perm = state.teamChatPermissions[channelId] || "ALL";
        const settings = normalizeChatSettings(state.teamChatSettings?.[channelId] || {});
        channels.push({
          id: channelId,
          type: "TEAM",
          teamId: team.id,
          name: `${team.name} (Official Team)`,
          subtitle: `${team.season} • ${(team.roster || []).length} Athletes`,
          permission: perm,
          ...settings
        });
      });

      state.chatGroups.forEach(grp => {
        if (grp.isDirect) {
          const isParticipant = (grp.memberEmails || []).some(e => e.toLowerCase() === myEmail);
          if (role === "AD" || isParticipant) {
            channels.push({
              id: grp.id,
              type: "DM",
              teamId: null,
              name: grp.name,
              subtitle: "Direct Conversation",
              permission: "ALL",
              memberEmails: grp.memberEmails || [],
              ...normalizeChatSettings({})
            });
          }
          return;
        }

        const isMember = (grp.memberEmails || []).some(e => e.toLowerCase() === myEmail);
        const isCreator = (grp.createdByEmail || "").toLowerCase() === myEmail;
        const coachesTeam = grp.teamId && canStaffManageTeam(currentSession, grp.teamId);

        const expired = grp.expiresAt && new Date(grp.expiresAt).getTime() <= Date.now();
        if (expired && role !== "AD") return;
        if (role === "AD" || isMember || isCreator || coachesTeam) {
          const team = state.teams.find(t => t.id === grp.teamId);
          channels.push({
            id: grp.id,
            type: "GROUP",
            teamId: grp.teamId,
            name: grp.name,
            subtitle: `${team ? team.name : "Custom Group"} • ${(grp.memberEmails || []).length} Members${expired ? " • Expired" : ""}`,
            permission: grp.permission || "ALL",
            memberEmails: grp.memberEmails || [],
            expiresAt: grp.expiresAt || null,
            syncRoster: grp.syncRoster === true,
            ...normalizeChatSettings(grp)
          });
        }
      });

      return channels;
    }

    function isChatViewOpen() {
      const el = document.getElementById("team-chat-view");
      return !!el && !el.classList.contains("hidden");
    }

    // Read state is tracked per signed-in user (shared devices no longer mix up unread counts)
    function readMapKey() {
      const email = ((currentSession && currentSession.email) || "").toLowerCase();
      return `${CHAT_READ_KEY}:${email}`;
    }

    function getReadMap() {
      try {
        return JSON.parse(localStorage.getItem(readMapKey()) || "{}");
      } catch {
        return {};
      }
    }

    function markChannelAsRead(channelId) {
      if (!channelId || !currentSession) return;
      const map = getReadMap();
      map[channelId] = Date.now();
      try {
        localStorage.setItem(readMapKey(), JSON.stringify(map));
      } catch {}
      updateUnreadChatBadges();
    }

    // First time on this device: don't flag the entire history as "unread"
    function seedReadMapIfFirstVisit() {
      if (!currentSession) return;
      let existing = null;
      try { existing = localStorage.getItem(readMapKey()); } catch {}
      if (existing) return;
      const map = {};
      getAccessibleChatChannels().forEach(c => { map[c.id] = Date.now(); });
      try { localStorage.setItem(readMapKey(), JSON.stringify(map)); } catch {}
    }

    function getUnreadCountForChannel(channelId) {
      if (!currentSession || currentSession.role === "PARENT") return 0;
      const readMap = getReadMap();
      const lastRead = readMap[channelId] || 0;
      const myEmail = (currentSession.email || "").toLowerCase();
      return state.chatMessages.filter(m =>
        m.channelId === channelId &&
        (m.timestamp || 0) > lastRead &&
        (m.senderEmail || "").toLowerCase() !== myEmail
      ).length;
    }

    function updateUnreadChatBadges() {
      const isParent = currentSession?.role === "PARENT";
      const channels = isParent ? [] : getAccessibleChatChannels();
      const viewing = isChatViewOpen() && !document.hidden;
      let totalUnread = 0;
      channels.forEach(c => {
        if (getChatPrefs().muted[c.id]) return;
        if (viewing && c.id === activeChatChannelId) return;
        totalUnread += getUnreadCountForChannel(c.id);
      });

      ["nav-chat-unread-badge", "mobile-chat-unread-badge"].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (totalUnread > 0) {
          el.textContent = totalUnread > 99 ? "99+" : String(totalUnread);
          el.classList.remove("hidden");
        } else {
          el.classList.add("hidden");
        }
      });

      const baseTitle = document.title.replace(/^\(\d+\+?\)\s*/, "") || ORIGINAL_PAGE_TITLE;
      document.title = (currentSession && !isParent && totalUnread > 0)
        ? `(${totalUnread > 99 ? "99+" : totalUnread}) ${baseTitle}`
        : baseTitle;
    }

    function openTeamChatDirect(teamId) {
      activeChatChannelId = `team:${teamId}`;
      switchMainView("chat");
    }

    function renderTeamChatHub() {
      if (!currentSession) return;
      const roleText = currentSession.role === "AD"
        ? "Athletic Director"
        : currentSession.role === "COACH"
          ? "Head Coach"
          : "Student-Athlete";
      document.getElementById("chat-role-badge").textContent = `${currentSession.name} • ${roleText}`;

      const createBtn = document.getElementById("btn-create-chat-group");
      if (currentSession.role === "AD" || currentSession.role === "COACH") {
        createBtn.classList.remove("hidden");
        createBtn.classList.add("inline-flex");
      } else {
        createBtn.classList.add("hidden");
        createBtn.classList.remove("inline-flex");
      }

      const adToolIds = ["btn-chat-archives", "btn-chat-broadcast", "btn-chat-scheduled", "btn-chat-audit"];
      adToolIds.forEach(id => {
        const button = document.getElementById(id);
        if (!button) return;
        button.classList.toggle("hidden", currentSession.role !== "AD");
        button.classList.toggle("inline-flex", currentSession.role === "AD");
      });

      const moderationBtn = document.getElementById("btn-chat-moderation");
      if (moderationBtn) {
        const canModerate = currentSession.role === "AD" || currentSession.role === "COACH";
        moderationBtn.classList.toggle("hidden", !canModerate);
        moderationBtn.classList.toggle("inline-flex", canModerate);
      }

      const mediaLimitNote = document.getElementById("chat-media-limit-note");
      if (mediaLimitNote) {
        mediaLimitNote.classList.toggle("hidden", !["AD", "COACH"].includes(currentSession.role));
      }

      const channels = getAccessibleChatChannels();
      if (!activeChatChannelId || !channels.some(c => c.id === activeChatChannelId)) {
        activeChatChannelId = channels[0]?.id || null;
      }

      renderChatSidebar();
      renderActiveChatChannel();
    }

    function renderChatSidebar() {
      const channels = getAccessibleChatChannels();
      const query = (document.getElementById("chat-channel-search")?.value || "").trim().toLowerCase();
      const filtered = query
        ? channels.filter(c => c.name.toLowerCase().includes(query) || c.subtitle.toLowerCase().includes(query))
        : channels;

      document.getElementById("chat-channel-count").textContent = filtered.length;
      const listEl = document.getElementById("chat-channels-list");

      if (filtered.length === 0) {
        listEl.innerHTML = `<div class="p-4 text-xs text-slate-500 text-center">No team channels or groups available yet.</div>`;
        return;
      }

      listEl.innerHTML = filtered.map(c => {
        const isActive = c.id === activeChatChannelId;
        const unread = isActive ? 0 : getUnreadCountForChannel(c.id);
        const typeTag = c.type === "TEAM" ? "TEAM" : c.type === "DM" ? "DM" : "GROUP";
        return `
          <button type="button" data-ui-action="selectChatChannel" data-channel-id="${escapeHtml(c.id)}" class="w-full text-left p-3 rounded-xl border transition flex items-start justify-between gap-2 ${
            isActive
              ? "bg-christwood-blue text-white border-christwood-blue shadow-sm"
              : "bg-white hover:bg-slate-100 text-slate-800 border-slate-200"
          }">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
                  isActive ? "bg-white/20 text-sky-200" : "bg-slate-100 text-slate-600"
                }">${typeTag}</span>
                <span class="font-bold text-xs truncate">${escapeHtml(c.name)}</span>
              </div>
              <div class="text-[11px] truncate mt-1 ${isActive ? "text-sky-200" : "text-slate-500"}">${escapeHtml(c.subtitle)}</div>
            </div>
            ${unread > 0 ? `<span class="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold shrink-0">${unread}</span>` : ""}
          </button>
        `;
      }).join("");
    }

    function selectChatChannel(channelId) {
      activeChatChannelId = channelId;
      markChannelAsRead(channelId);
      renderChatSidebar();
      renderActiveChatChannel();
    }

    function openChatSearchModal() {
      if (!currentSession) return;
      const modal = document.getElementById("chat-search-modal");
      if (!modal) return;
      modal.classList.remove("hidden");
      const input = document.getElementById("chat-search-input");
      if (input) {
        input.value = "";
        setTimeout(() => input.focus(), 30);
      }
      renderChatSearchResults("");
    }

    function closeChatSearchModal() {
      document.getElementById("chat-search-modal")?.classList.add("hidden");
    }

    function renderChatSearchResults(value) {
      const target = document.getElementById("chat-search-results");
      if (!target) return;
      const query = String(value || "").trim().toLowerCase();
      if (query.length < 2) {
        target.innerHTML = `<div class="p-4 text-xs text-slate-500">Type at least two characters to search messages you can access.</div>`;
        return;
      }
      const channels = new Map(getAccessibleChatChannels().map(channel => [channel.id, channel]));
      const matches = state.chatMessages
        .filter(message => channels.has(message.channelId) &&
          `${message.text || ""} ${message.senderName || ""}`.toLowerCase().includes(query))
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
        .slice(0, 50);
      if (matches.length === 0) {
        target.innerHTML = `<div class="p-4 text-sm text-slate-500">No messages match “${escapeHtml(value)}”.</div>`;
        return;
      }
      target.innerHTML = matches.map(message => {
        const channel = channels.get(message.channelId);
        const snippet = String(message.text || "").replace(/\s+/g, " ").slice(0, 160);
        return `<button type="button" data-ui-action="selectChatSearchResult" data-channel-id="${escapeHtml(message.channelId)}" data-message-id="${escapeHtml(String(message.id))}" class="w-full text-left px-4 py-3 border-b border-slate-100 hover:bg-sky-50">
          <div class="flex flex-wrap items-center gap-2 text-[11px]">
            <span class="font-bold text-christwood-blue">${escapeHtml(channel?.name || "Conversation")}</span>
            <span class="text-slate-500">${escapeHtml(message.senderName || "")}</span>
            <span class="text-slate-400">${escapeHtml(message.timeLabel || "")}</span>
          </div>
          <div class="text-xs text-slate-700 mt-1 break-words">${escapeHtml(snippet || "Media attachment")}</div>
        </button>`;
      }).join("");
    }

    function selectChatSearchResult(channelId, messageId) {
      closeChatSearchModal();
      switchMainView("chat");
      selectChatChannel(channelId);
      setTimeout(() => {
        const row = [...document.querySelectorAll("[data-chat-message-row]")]
          .find(element => element.dataset.chatMessageRow === String(messageId));
        if (!row) return;
        row.scrollIntoView({ behavior: "smooth", block: "center" });
        row.classList.add("ring-2", "ring-christwood-royal", "rounded-2xl");
        setTimeout(() => row.classList.remove("ring-2", "ring-christwood-royal", "rounded-2xl"), 2500);
      }, 300);
    }

    // ---------------------------------------------------------
    // CHAT: preferences, notifications, realtime, reactions
    // ---------------------------------------------------------
    const REACTION_EMOJIS = [
      "👍", "❤️", "😂", "🔥", "👏", "😮",
      "😀", "😁", "😊", "😍", "😘", "😎", "🤩", "🥳",
      "😢", "😭", "😡", "😤", "😱", "🤔", "🤯", "😴", "🤒",
      "🙌", "👊", "🤝", "🙏", "💪", "✌️", "🤞", "👌",
      "💯", "✅", "❌", "⚠️", "🎉", "🏆", "🥇", "🥈", "🥉",
      "⚽", "🏀", "🏈", "⚾", "🎾", "🏐", "🏃", "👀", "💬", "💡"
    ];
    let chatChannelRealtime = null;
    let reactionChannelRealtime = null;
    let chatRealtimeConnected = false;
    let chatPollTimer = null;
    let reactionsTableMissing = false;
    let openReactionPickerId = null;
    document.addEventListener?.("click", event => {
      if (openReactionPickerId === null) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest("[data-chat-reaction-picker]") || target.closest('[data-chat-reaction-action="picker"]')) return;
      openReactionPickerId = null;
      if (isChatViewOpen()) renderActiveChatChannel();
    });
    document.addEventListener?.("keydown", event => {
      if (event.key !== "Escape" || openReactionPickerId === null) return;
      openReactionPickerId = null;
      if (isChatViewOpen()) renderActiveChatChannel();
    });
    let lastRenderedChannelId = null;
    const chatMediaSignedUrlCache = new Map();
    let sendingChat = false;
    let audioCtx = null;
    let rosterSyncInFlight = false;
    const chatReadReceiptTimers = new Map();
    const CHAT_ATTACHMENT_LIMITS = {
      image: {
        maxBytes: 15 * 1024 * 1024,
        label: "15 MB",
        types: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"],
        extensions: /\.(jpe?g|png|webp|heic|heif)$/i
      },
      video: {
        maxBytes: 75 * 1024 * 1024,
        label: "75 MB",
        types: ["video/mp4", "video/webm", "video/quicktime"],
        extensions: /\.(mp4|webm|mov|m4v)$/i
      }
    };

    function chatAttachmentKind(file) {
      const type = String(file?.type || "").toLowerCase();
      if (type.startsWith("video/")) return "video";
      if (type.startsWith("image/")) return "image";
      const name = String(file?.name || "");
      if (CHAT_ATTACHMENT_LIMITS.video.extensions.test(name)) return "video";
      if (CHAT_ATTACHMENT_LIMITS.image.extensions.test(name)) return "image";
      return null;
    }

    function validateChatAttachment(file) {
      const kind = chatAttachmentKind(file);
      if (!kind) {
        return { ok: false, message: "Attach a photo (JPG, PNG, WEBP, HEIC) or a short video (MP4, WEBM, MOV)." };
      }
      const limit = CHAT_ATTACHMENT_LIMITS[kind];
      const type = String(file?.type || "").toLowerCase();
      if (type && !limit.types.includes(type)) {
        return { ok: false, message: `That ${kind} type is not supported. Use ${limit.types.map(value => value.split("/")[1]).join(", ")}.` };
      }
      if (Number(file?.size) > limit.maxBytes) {
        return { ok: false, message: `That ${kind} is too large. Keep ${kind}s under ${limit.label}.` };
      }
      return { ok: true, kind, limit };
    }

    function getChatPrefs() {
      try {
        const p = JSON.parse(localStorage.getItem(CHAT_PREFS_KEY) || "{}");
        return {
          desktop: !!p.desktop,
          sound: p.sound !== false,
          muted: (p.muted && typeof p.muted === "object") ? p.muted : {}
        };
      } catch {
        return { desktop: false, sound: true, muted: {} };
      }
    }

    function saveChatPrefs(p) {
      try { localStorage.setItem(CHAT_PREFS_KEY, JSON.stringify(p)); } catch {}
    }

    function updateChatNotifyButtons() {
      const prefs = getChatPrefs();
      const n = document.getElementById("chat-notify-btn");
      const so = document.getElementById("chat-sound-btn");
      const mu = document.getElementById("chat-mute-btn");
      const granted = ("Notification" in window) && Notification.permission === "granted";
      if (n) n.textContent = `🔔 Desktop Alerts: ${prefs.desktop && granted ? "On" : "Off"}`;
      if (so) so.textContent = `🔊 Sound: ${prefs.sound ? "On" : "Off"}`;
      if (mu) {
        const muted = !!(activeChatChannelId && prefs.muted[activeChatChannelId]);
        mu.textContent = muted ? "🔔 Unmute Channel" : "🔕 Mute Channel";
        mu.classList.toggle("hidden", !activeChatChannelId);
      }
    }

    async function toggleDesktopNotifications() {
      const prefs = getChatPrefs();
      if (!("Notification" in window)) {
        showToast("This browser doesn't support desktop notifications.", "error");
        return;
      }
      if (prefs.desktop) {
        prefs.desktop = false;
        saveChatPrefs(prefs);
        updateChatNotifyButtons();
        showToast("Desktop alerts turned off.", "info");
        return;
      }
      let perm = Notification.permission;
      if (perm === "default") {
        try { perm = await Notification.requestPermission(); } catch {}
      }
      if (perm !== "granted") {
        showToast("Notifications are blocked. Allow them in your browser's site settings, then try again.", "error");
        updateChatNotifyButtons();
        return;
      }
      prefs.desktop = true;
      saveChatPrefs(prefs);
      updateChatNotifyButtons();
      showToast("Desktop alerts on. You'll be pinged when this tab is in the background.", "success");
    }

    function toggleChatSound() {
      const prefs = getChatPrefs();
      prefs.sound = !prefs.sound;
      saveChatPrefs(prefs);
      updateChatNotifyButtons();
      if (prefs.sound) playChatPing();
    }

    function toggleMuteActiveChannel() {
      if (!activeChatChannelId) return;
      const prefs = getChatPrefs();
      if (prefs.muted[activeChatChannelId]) {
        delete prefs.muted[activeChatChannelId];
        showToast("Notifications unmuted for this conversation.", "info");
      } else {
        prefs.muted[activeChatChannelId] = true;
        showToast("Notifications muted for this conversation.", "info");
      }
      saveChatPrefs(prefs);
      updateChatNotifyButtons();
      updateUnreadChatBadges();
      renderChatSidebar();
    }

    function playChatPing() {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = audioCtx || new AC();
        if (audioCtx.state === "suspended") audioCtx.resume();
        const t = audioCtx.currentTime;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(880, t);
        osc.frequency.exponentialRampToValueAtTime(660, t + 0.15);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.15, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(t);
        osc.stop(t + 0.3);
      } catch {}
    }

    function openChannelFromNotification(channelId) {
      activeChatChannelId = channelId;
      switchMainView("chat");
    }

    function raiseChatNotification(channelId, title, body) {
      const prefs = getChatPrefs();
      if (prefs.muted[channelId]) return;
      const viewing = isChatViewOpen() && activeChatChannelId === channelId && !document.hidden;
      if (viewing) return;

      const preview = body.length > 90 ? body.slice(0, 87) + "…" : body;
      showToast(`💬 ${title}: ${preview}`, "info");
      if (prefs.sound) playChatPing();

      if (prefs.desktop && document.hidden && ("Notification" in window) && Notification.permission === "granted") {
        try {
          const n = new Notification(title, {
            body: preview,
            tag: "csw-chat-" + channelId,
            icon: "./christwood-favicon.png"
          });
          n.onclick = () => {
            window.focus();
            openChannelFromNotification(channelId);
            n.close();
          };
        } catch {}
      }
    }

    function mapChatRow(m) {
      const dt = new Date(m.created_at);
      return {
        id: m.id,
        channelId: m.channel_id || `team:${m.team_id}`,
        senderName: m.sender_name,
        senderEmail: m.sender_email || "",
        senderRole: m.sender_role || "STUDENT",
        text: m.message,
        timestamp: dt.getTime(),
        timeLabel: dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        pinnedAt: m.pinned_at || null,
        editedAt: m.edited_at || null,
        editedBy: m.edited_by || null,
        replyToId: m.reply_to_id || null,
        mentionedEmails: Array.isArray(m.mentioned_emails) ? m.mentioned_emails : []
      };
    }

    function mapReactionRow(r) {
      return {
        id: r.id,
        messageId: String(r.message_id),
        channelId: r.channel_id || null,
        emoji: r.emoji,
        email: (r.user_email || "").toLowerCase(),
        name: r.user_name || r.user_email || "Someone"
      };
    }

    function isMissingTableError(err) {
      const txt = `${(err && err.code) || ""} ${(err && err.message) || ""}`;
      return /42P01|PGRST205|PGRST200|does not exist|schema cache/i.test(txt);
    }

    let pendingChatMediaFile = null;
    let activeChatReplyToId = null;

    function handleChatAttachmentSelect(e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const active = getAccessibleChatChannels().find(c => c.id === activeChatChannelId);
      if (active && active.allowAttachments === false) {
        clearChatAttachment();
        showToast("Photos and videos are turned off for this group.", "error");
        return;
      }
      const validation = validateChatAttachment(file);
      if (!validation.ok) {
        clearChatAttachment();
        showToast(validation.message, "error");
        return;
      }
      pendingChatMediaFile = file;
      const preview = document.getElementById("chat-attachment-preview");
      const label = document.getElementById("chat-attachment-label");
      const isVid = (file.type || "").startsWith("video/");
      if (label) label.textContent = `${isVid ? "🎬 Video" : "🖼️ Photo"} attached: ${file.name}`;
      if (preview) preview.classList.remove("hidden");
    }

    function clearChatAttachment() {
      pendingChatMediaFile = null;
      const input = document.getElementById("chat-media-input");
      if (input) input.value = "";
      const preview = document.getElementById("chat-attachment-preview");
      if (preview) preview.classList.add("hidden");
    }

    function formatChatText(text) {
      const raw = String(text || "");
      const mediaMatch = raw.match(/\[MEDIA:(image|video):([^\]]+)\]/);
      let mediaHtml = "";
      let cleanText = raw;
      if (mediaMatch) {
        const mType = mediaMatch[1];
        cleanText = raw.replace(mediaMatch[0], "").trim();
        const mediaRef = mediaMatch[2];
        if (mediaRef.startsWith("chat-media/") &&
            /^chat-media\/[a-zA-Z0-9._/-]+$/.test(mediaRef) &&
            !mediaRef.split("/").some(part => part === "." || part === "..")) {
          if (mType === "video") {
            mediaHtml = `<div class="mt-1.5 rounded-xl overflow-hidden bg-slate-900"><video data-chat-media-path="${escapeHtml(mediaRef.slice("chat-media/".length))}" controls playsinline preload="metadata" class="max-h-72 w-auto max-w-full"></video></div>`;
          } else {
            mediaHtml = `<div data-chat-media-path="${escapeHtml(mediaRef.slice("chat-media/".length))}" data-chat-media-type="image" role="button" tabindex="0" aria-label="View chat attachment" class="mt-1.5 rounded-xl overflow-hidden cursor-zoom-in"><img alt="Chat attachment" class="max-h-72 w-auto max-w-full object-contain rounded-xl" /></div>`;
          }
        } else {
          mediaHtml = `<div class="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">This legacy attachment is unavailable. Please contact staff to share it again.</div>`;
        }
      }
      const linked = cleanText
        ? escapeHtml(cleanText)
            .replace(/(https?:\/\/[^\s<]+)/g, (u) =>
              `<a href="${u}" target="_blank" rel="noopener noreferrer" class="underline break-all">${u}</a>`
            )
            .replace(/(^|\s)(@[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '$1<span class="rounded bg-amber-100 px-1 py-0.5 font-semibold text-amber-900">$2</span>')
        : "";
      return `${linked}${mediaHtml}`;
    }

    function chatMentionNameForEmail(email) {
      const lower = String(email || "").toLowerCase();
      if (!lower) return "";
      const staff = (state.staffUsers || []).find(user => String(user.email || "").toLowerCase() === lower);
      if (staff?.name) return staff.name;
      const student = (state.studentDirectory || []).find(user => String(user.email || "").toLowerCase() === lower);
      if (student?.name) return student.name;
      for (const team of state.teams || []) {
        const player = (team.roster || []).find(row => String(row.email || "").toLowerCase() === lower);
        if (player?.name) return player.name;
      }
      return lower;
    }

    function getChatMentionCandidates(active) {
      if (!active) return [];
      const myEmail = (currentSession?.email || "").toLowerCase();
      const emails = active.type === "TEAM"
        ? (state.teams.find(team => team.id === active.teamId)?.roster || []).map(row => row.email)
        : (active.memberEmails || []);
      const seen = new Set();
      return emails
        .map(email => String(email || "").trim().toLowerCase())
        .filter(email => email && email !== myEmail && !seen.has(email) && seen.add(email))
        .map(email => ({ email, name: chatMentionNameForEmail(email) }))
        .slice(0, 40);
    }

    function populateChatMentionOptions(active) {
      const list = document.getElementById("chat-mention-options");
      if (!list) return;
      list.innerHTML = getChatMentionCandidates(active)
        .map(candidate => `<option value="@${escapeHtml(candidate.email)}">${escapeHtml(candidate.name)}</option>`)
        .join("");
    }

    function renderChatReplyPreview() {
      const box = document.getElementById("chat-reply-preview");
      const label = document.getElementById("chat-reply-label");
      if (!box || !label) return;
      const message = activeChatReplyToId
        ? state.chatMessages.find(row => String(row.id) === String(activeChatReplyToId))
        : null;
      if (!message) {
        activeChatReplyToId = null;
        box.classList.add("hidden");
        label.textContent = "";
        return;
      }
      const plain = String(message.text || "").replace(/\[MEDIA:(?:image|video):[^\]]+\]/g, "").trim() || "Attachment";
      label.textContent = `${message.senderName || "Member"}: ${plain.slice(0, 140)}${plain.length > 140 ? "…" : ""}`;
      box.classList.remove("hidden");
    }

    function setChatReply(messageId) {
      if (!messageId) return;
      activeChatReplyToId = String(messageId);
      renderChatReplyPreview();
      document.getElementById("chat-message-input")?.focus();
    }

    function cancelChatReply() {
      activeChatReplyToId = null;
      renderChatReplyPreview();
    }

    function extractChatMentionEmails(text) {
      const found = new Set();
      for (const match of String(text || "").matchAll(/@([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) {
        found.add(match[1].toLowerCase());
      }
      return [...found].slice(0, 20);
    }

    async function getSignedChatMediaUrl(path) {
      if (!/^[a-zA-Z0-9._/-]+$/.test(path) || path.split("/").some(part => part === "." || part === "..")) {
        throw new Error("Invalid chat media path.");
      }
      const cached = chatMediaSignedUrlCache.get(path);
      if (cached && cached.expiresAt > Date.now() + 30000) return cached.url;

      const { data, error } = await supabaseClient.storage
        .from("chat-media")
        .createSignedUrl(path, 300);
      if (error || !data?.signedUrl) {
        throw new Error(error?.message || "Could not create a temporary chat media link.");
      }
      chatMediaSignedUrlCache.set(path, { url: data.signedUrl, expiresAt: Date.now() + 270000 });
      return data.signedUrl;
    }

    async function hydratePrivateChatMedia(root) {
      const mediaNodes = [...root.querySelectorAll("[data-chat-media-path]")];
      await Promise.all(mediaNodes.map(async node => {
        if (node.dataset.chatMediaHydrated === "true") return;
        node.dataset.chatMediaHydrated = "true";
        try {
          const signedUrl = await getSignedChatMediaUrl(node.dataset.chatMediaPath);
          if (node instanceof HTMLVideoElement) node.src = signedUrl;
          else if (node instanceof HTMLImageElement) node.src = signedUrl;
          else {
            const media = node.querySelector("img, video");
            if (media) media.src = signedUrl;
          }
        } catch (error) {
          node.dataset.chatMediaHydrated = "error";
          console.error("Could not load private chat media:", error);
          node.setAttribute("aria-label", "Chat attachment could not be loaded.");
        }
      }));
    }

    async function openPrivateChatMedia(path, type, caption) {
      try {
        const signedUrl = await getSignedChatMediaUrl(path);
        const modal = document.getElementById("media-lightbox-modal");
        const capEl = document.getElementById("media-lightbox-caption");
        const bodyEl = document.getElementById("media-lightbox-body");
        if (!modal || !bodyEl) return;
        if (capEl) capEl.textContent = caption || "Chat Attachment";
        bodyEl.replaceChildren();
        const media = document.createElement(type === "video" ? "video" : "img");
        media.src = signedUrl;
        if (type === "video") {
          media.controls = true;
          media.autoplay = true;
          media.playsInline = true;
          media.className = "max-h-[78vh] w-auto max-w-full rounded-lg";
        } else {
          media.alt = caption || "Chat attachment";
          media.className = "max-h-[78vh] w-auto max-w-full object-contain rounded-lg";
        }
        bodyEl.append(media);
        modal.classList.remove("hidden");
      } catch (error) {
        showToast("Could not open chat attachment: " + error.message, "error");
      }
    }

    function handleIncomingChatMessage(row) {
      if (!currentSession || !row || !row.id) return;
      if (state.chatMessages.some(m => m.id === row.id)) return;
      const msg = mapChatRow(row);
      state.chatMessages.push(msg);
      state.chatMessages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
      state.chatMessages = state.chatMessages.slice(-500);
      saveLocalCache();

      const channel = getAccessibleChatChannels().find(c => c.id === msg.channelId);
      if (channel) {
        const mine = (msg.senderEmail || "").toLowerCase() === (currentSession.email || "").toLowerCase();
        if (!mine) {
          raiseChatNotification(channel.id, `${msg.senderName} · ${channel.name}`, msg.text);
        }
      }

      if (isChatViewOpen()) {
        renderChatSidebar();
        if (msg.channelId === activeChatChannelId) renderActiveChatChannel();
      }
      updateUnreadChatBadges();
    }

    function handleRemoteMessageDelete(oldRow) {
      if (!oldRow || !oldRow.id) return;
      const before = state.chatMessages.length;
      state.chatMessages = state.chatMessages.filter(m => m.id !== oldRow.id);
      state.chatReactions = state.chatReactions.filter(r => r.messageId !== String(oldRow.id));
      if (state.chatMessages.length === before) return;
      saveLocalCache();
      if (isChatViewOpen()) {
        renderChatSidebar();
        renderActiveChatChannel();
      }
      updateUnreadChatBadges();
    }

    function handleIncomingReaction(row) {
      if (!currentSession || !row || !row.id) return;
      const r = mapReactionRow(row);
      const key = reactionDedupeKey(r);
      const existing = state.chatReactions.find(x => reactionDedupeKey(x) === key);
      if (existing) {
        if (String(existing.id).startsWith("tmp-") || existing.id === r.id) {
          Object.assign(existing, r);
        }
        dedupeChatReactions();
        if (isChatViewOpen()) renderActiveChatChannel();
        return;
      }
      state.chatReactions.push(r);
      dedupeChatReactions();

      const myEmail = (currentSession.email || "").toLowerCase();
      const msg = state.chatMessages.find(m => String(m.id) === r.messageId);
      if (msg && (msg.senderEmail || "").toLowerCase() === myEmail && r.email !== myEmail) {
        raiseChatNotification(msg.channelId, `${r.name} reacted ${r.emoji}`, msg.text);
      }
      if (isChatViewOpen() && msg && msg.channelId === activeChatChannelId) renderActiveChatChannel();
    }

    function reactionDedupeKey(reaction) {
      return JSON.stringify([
        String(reaction.messageId),
        reaction.emoji,
        (reaction.email || "").toLowerCase()
      ]);
    }

    function dedupeChatReactions() {
      const unique = new Map();
      state.chatReactions.forEach(reaction => {
        const key = reactionDedupeKey(reaction);
        const current = unique.get(key);
        if (!current || (String(current.id).startsWith("tmp-") && !String(reaction.id).startsWith("tmp-"))) {
          unique.set(key, reaction);
        }
      });
      state.chatReactions = [...unique.values()];
    }

    function handleRemoteReactionDelete(oldRow) {
      if (!oldRow || !oldRow.id) return;
      const before = state.chatReactions.length;
      state.chatReactions = state.chatReactions.filter(r => r.id !== oldRow.id);
      if (before !== state.chatReactions.length && isChatViewOpen()) renderActiveChatChannel();
    }

    async function fetchChatReactions() {
      if (!supabaseClient || !currentSession || reactionsTableMissing) return;
      const { data, error } = await supabaseClient
        .from("csw_chat_reactions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(3000);
      if (error) {
        if (isMissingTableError(error)) reactionsTableMissing = true;
        return;
      }
      state.chatReactions = (data || []).map(mapReactionRow);
    }

    async function fetchChatChannelSettings() {
      if (!supabaseClient || !currentSession) return;
      const { data, error } = await supabaseClient
        .from("csw_chat_channel_settings")
        .select("*");
      if (error) {
        console.warn("Could not load group settings:", error.message);
        return;
      }
      state.teamChatSettings = state.teamChatSettings || {};
      (data || []).forEach(row => {
        if (!row.channel_id || !row.channel_id.startsWith("team:")) return;
        state.teamChatPermissions[row.channel_id] = row.permission || "ALL";
        state.teamChatSettings[row.channel_id] = {
          description: row.description || "",
          allowReactions: row.allow_reactions !== false,
          allowAttachments: row.allow_attachments !== false,
          deletePermission: row.delete_permission || "AUTHOR_OR_AD",
          retentionDays: [0, 30, 60, 90].includes(Number(row.retention_days)) ? Number(row.retention_days) : 0,
          quietHoursEnabled: row.quiet_hours_enabled === true,
          quietStart: row.quiet_start ? String(row.quiet_start).slice(0, 5) : "21:00",
          quietEnd: row.quiet_end ? String(row.quiet_end).slice(0, 5) : "06:00",
          staffOnlyMode: row.staff_only_mode === true
        };
      });
    }

    async function fetchChatData() {
      if (!supabaseClient || !currentSession) return;
      if (typeof triggerScheduledChatMessages === "function") await triggerScheduledChatMessages();
      const { data, error } = await supabaseClient
        .from("csw_chat_messages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (!error && data) {
        state.chatMessages = data.slice().reverse().map(mapChatRow);
        saveLocalCache();
      }
      await fetchChatChannelSettings();
      await fetchChatReactions();
      if (typeof syncRosterGroupMemberships === "function") await syncRosterGroupMemberships();
      seedReadMapIfFirstVisit();
      updateUnreadChatBadges();
      if (isChatViewOpen()) renderTeamChatHub();
    }

    async function pollChat() {
      if (!supabaseClient || !currentSession) return;
      const latest = state.chatMessages.reduce((mx, m) => Math.max(mx, m.timestamp || 0), 0);
      const { data } = await supabaseClient
        .from("csw_chat_messages")
        .select("*")
        .gt("created_at", new Date(latest).toISOString())
        .order("created_at", { ascending: true })
        .limit(200);
      (data || []).forEach(handleIncomingChatMessage);
      if (!reactionsTableMissing) {
        await fetchChatReactions();
        if (isChatViewOpen()) renderActiveChatChannel();
      }
    }

    function startChatRealtime() {
      if (!supabaseClient || !currentSession) return;
      if (!chatChannelRealtime) {
        try {
          chatChannelRealtime = supabaseClient
            .channel("csw-christwood-chat-messages")
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "csw_chat_messages" },
              (p) => handleIncomingChatMessage(p.new))
            .on("postgres_changes", { event: "DELETE", schema: "public", table: "csw_chat_messages" },
              (p) => handleRemoteMessageDelete(p.old))
            .subscribe((status) => { chatRealtimeConnected = status === "SUBSCRIBED"; });
        } catch (err) {
          chatRealtimeConnected = false;
        }
      }
      if (!reactionChannelRealtime && !reactionsTableMissing) {
        try {
          reactionChannelRealtime = supabaseClient
            .channel("csw-christwood-chat-reactions")
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "csw_chat_reactions" },
              (p) => handleIncomingReaction(p.new))
            .on("postgres_changes", { event: "DELETE", schema: "public", table: "csw_chat_reactions" },
              (p) => handleRemoteReactionDelete(p.old))
            .subscribe();
        } catch (err) {}
      }
      // Safety net: if realtime can't connect (blocked network, sandbox), poll instead
      if (!chatPollTimer) {
        chatPollTimer = setInterval(() => {
          if (!chatRealtimeConnected && !document.hidden) pollChat();
        }, 20000);
      }
    }

    function stopChatRealtime() {
      try {
        if (chatChannelRealtime && supabaseClient) supabaseClient.removeChannel(chatChannelRealtime);
        if (reactionChannelRealtime && supabaseClient) supabaseClient.removeChannel(reactionChannelRealtime);
      } catch {}
      chatChannelRealtime = null;
      reactionChannelRealtime = null;
      chatRealtimeConnected = false;
      if (chatPollTimer) clearInterval(chatPollTimer);
      chatPollTimer = null;
    }

    // Call after any successful sign-in (RLS hides chat from anonymous visitors, so load it now)
    async function initChatSession(showLoading = true) {
      if (!currentSession || !supabaseClient) return;
      const finishLoading = showLoading ? beginAppLoading() : () => {};
      try {
        const [staffDirectory, channelRows, excusalRows] = await Promise.allSettled([
          supabaseClient.rpc("get_csw_staff_directory"),
          supabaseClient.from("csw_chat_channels").select("*"),
          supabaseClient.from("csw_excusals").select("*").order("date", { ascending: true })
        ]);
        if (staffDirectory.status === "fulfilled" && !staffDirectory.value.error) {
          state.staffUsers = (staffDirectory.value.data || []).map(profile => ({
            id: profile.id,
            role: profile.role,
            name: profile.full_name,
            email: profile.email,
            phone: profile.phone || "",
            assignedTeamIds: profile.assigned_team_ids || (profile.team_id ? [profile.team_id] : []),
            avatarUrl: profile.avatar_url || "",
            adminTitle: profile.admin_title || "",
            isAdministrator: profile.is_administrator === true,
            nurseAccess: profile.nurse_access === true,
            directoryVisible: profile.directory_visible !== false
          }));
        } else {
          console.warn("Could not load the staff directory:", staffDirectory.reason || staffDirectory.value?.error?.message);
        }
        if (channelRows.status === "fulfilled" && !channelRows.value.error) {
          state.chatGroups = (channelRows.value.data || []).map(mapChatChannelRow);
        } else {
          console.warn("Could not load chat channels:", channelRows.reason || channelRows.value?.error?.message);
        }
        if (excusalRows.status === "fulfilled" && !excusalRows.value.error) {
          state.excusals = (excusalRows.value.data || []).map(mapExcusalRow);
        } else {
          console.warn("Could not load class excusals:", excusalRows.reason || excusalRows.value?.error?.message);
        }

        const { data: students, error: studentDirectoryError } = await supabaseClient.rpc("get_csw_student_directory");
        if (studentDirectoryError) {
          console.warn("Could not load the student directory:", studentDirectoryError.message);
          state.studentDirectory = [];
        } else {
          state.studentDirectory = (students || []).map(profile => ({
            id: profile.id,
            name: profile.full_name,
            email: profile.email || "",
            grade: profile.grade || "9",
            teamIds: Array.isArray(profile.team_ids) ? profile.team_ids : [],
            avatarUrl: profile.avatar_url || ""
          }));
        }

        if (currentSession.role === "AD") {
          void window.HealthGameday?.autoSyncEligibility?.({ force: true });
        }

        await fetchChatData();
        startChatRealtime();
        saveLocalCache();
        renderStaffDirectory();
        if (["AD", "COACH"].includes(currentSession.role)) {
          renderStudentDirectoryTable();
          const selectedGameTeamId = document.getElementById("new-game-team")?.value;
          if (selectedGameTeamId && typeof renderGameParticipantPicker === "function") {
            renderGameParticipantPicker("new-game-participants", selectedGameTeamId);
          }
        }
        if (currentSession.role === "STUDENT") renderStudentDirectoryForStudents();
        renderAdminExcusals();
      } catch (error) {
        console.error("Could not initialize private user data:", error);
        showToast(error.message || "Could not load private user data.", "error");
      } finally {
        finishLoading();
      }
    }

    function mapChatChannelRow(row) {
      return {
        id: row.id,
        name: row.name,
        teamId: row.team_id,
        isDirect: row.is_direct,
        permission: row.permission || "ALL",
        memberEmails: row.member_emails || [],
        description: row.description || "",
        allowReactions: row.allow_reactions !== false,
        allowAttachments: row.allow_attachments !== false,
        deletePermission: row.delete_permission || "AUTHOR_OR_AD",
        retentionDays: [0, 30, 60, 90].includes(Number(row.retention_days)) ? Number(row.retention_days) : 0,
        quietHoursEnabled: row.quiet_hours_enabled === true,
        quietStart: row.quiet_start ? String(row.quiet_start).slice(0, 5) : "21:00",
        quietEnd: row.quiet_end ? String(row.quiet_end).slice(0, 5) : "06:00",
        staffOnlyMode: row.staff_only_mode === true,
        syncRoster: row.sync_roster === true,
        expiresAt: row.expires_at || null,
        createdByEmail: row.created_by_email || ""
      };
    }

    function mapExcusalRow(row) {
      return {
        id: row.id,
        teamId: row.team_id,
        teamName: row.team_name,
        date: row.date,
        time: row.time,
        reason: row.reason,
        students: Array.isArray(row.students) ? row.students : [],
        issuedBy: row.issued_by
      };
    }

    function toggleReactionPicker(msgId) {
      openReactionPickerId = openReactionPickerId === String(msgId) ? null : String(msgId);
      renderActiveChatChannel();
    }

    async function getAuthenticatedChatIdentity() {
      if (!supabaseClient || !currentSession) throw new Error("Sign in to use chat reactions.");
      const { data: authData, error: authError } = await supabaseClient.auth.getUser();
      const user = authData?.user;
      if (authError || !user?.id || user.id !== currentSession.id || !user.email) {
        throw new Error(authError?.message || "Your sign-in has expired. Sign in again.");
      }

      const { data: profile, error: profileError } = await supabaseClient
        .from("csw_profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) throw new Error("Could not verify your chat profile: " + profileError.message);
      if (typeof profile?.full_name !== "string" || !profile.full_name.trim()) {
        throw new Error("Your chat profile is missing a display name.");
      }

      return { email: user.email.toLowerCase(), name: profile.full_name };
    }

    function openChatReactionDetails(msgId, emoji) {
      const reactions = state.chatReactions.filter(reaction =>
        String(reaction.messageId) === String(msgId) && reaction.emoji === emoji);
      if (!reactions.length) return;
      const myEmail = String(currentSession?.email || "").toLowerCase();
      const mine = reactions.some(reaction => String(reaction.email || "").toLowerCase() === myEmail);
      const names = reactions.map(reaction => reaction.name || reaction.email || "Member").join(", ");
      const rows = reactions.map(reaction => `
        <div class="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-700">${escapeHtml((reaction.name || reaction.email || "?").slice(0, 1).toUpperCase())}</span>
          <div class="min-w-0">
            <p class="truncate text-sm font-bold text-slate-800">${escapeHtml(reaction.name || reaction.email || "Member")}</p>
            <p class="truncate text-[11px] text-slate-500">${escapeHtml(reaction.email || "")}</p>
          </div>
        </div>`).join("");
      const body = `<div class="space-y-3">
        <div class="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3">
          <span class="text-2xl leading-none">${escapeHtml(emoji)}</span>
          <span class="text-sm font-bold text-slate-800">${reactions.length} reaction${reactions.length === 1 ? "" : "s"}</span>
        </div>
        ${rows}
        ${mine ? `<button type="button" data-chat-remove-reaction class="w-full rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100">Remove my reaction</button>` : ""}
      </div>`;
      if (typeof openChatToolModal !== "function") {
        showToast(`Reacted ${emoji}: ${names}`, "info");
        return;
      }
      const overlay = openChatToolModal("Who reacted", body, {
        subtitle: "Everyone who used this emoji on the message."
      });
      overlay?.querySelector("[data-chat-remove-reaction]")?.addEventListener("click", () => {
        if (typeof chatCloseToolModal === "function") chatCloseToolModal();
        void toggleReaction(msgId, emoji);
      });
    }

    async function toggleReaction(msgId, emoji) {
      if (!currentSession) return;
      const active = getAccessibleChatChannels().find(c => c.id === activeChatChannelId);
      if (active && active.allowReactions === false) {
        showToast("Reactions are turned off for this group.", "error");
        return;
      }
      if (!REACTION_EMOJIS.includes(emoji)) {
        showToast("That reaction is not supported.", "error");
        return;
      }
      let identity;
      try {
        identity = await getAuthenticatedChatIdentity();
      } catch (error) {
        showToast(error.message || "Could not verify your chat identity.", "error");
        return;
      }

      msgId = String(msgId);
      const email = identity.email;
      openReactionPickerId = null;
      dedupeChatReactions();

      const idx = state.chatReactions.findIndex(r => r.messageId === msgId && r.emoji === emoji && r.email === email);
      if (idx >= 0) {
        const [removed] = state.chatReactions.splice(idx, 1);
        renderActiveChatChannel();
        if (reactionsTableMissing) return;
        const { error } = await supabaseClient
          .from("csw_chat_reactions")
          .delete()
          .eq("message_id", msgId)
          .eq("user_email", email)
          .eq("emoji", emoji);
        if (error) {
          if (isMissingTableError(error)) {
            reactionsTableMissing = true;
          } else {
            state.chatReactions.push(removed);
            dedupeChatReactions();
            renderActiveChatChannel();
            showToast("Could not remove reaction: " + error.message, "error");
          }
        }
        return;
      }

      const msg = state.chatMessages.find(m => String(m.id) === msgId);
      const row = { id: "tmp-" + crypto.randomUUID(), messageId: msgId, emoji, email, name: identity.name };
      state.chatReactions.push(row);
      dedupeChatReactions();
      renderActiveChatChannel();
      if (reactionsTableMissing) return;

      const { data, error } = await supabaseClient
        .from("csw_chat_reactions")
        .insert({
          message_id: msgId,
          channel_id: msg ? msg.channelId : null,
          user_email: email,
          user_name: identity.name,
          emoji
        })
        .select()
        .single();

      if (error) {
        if (isMissingTableError(error)) {
          reactionsTableMissing = true;
          showToast("Reactions are only saved on this device until the reactions table is added (see supabase-setup.sql).", "info");
        } else {
          state.chatReactions = state.chatReactions.filter(r => r !== row);
          renderActiveChatChannel();
          showToast("Could not add reaction: " + error.message, "error");
        }
        return;
      }
      if (state.chatReactions.some(r => r.id === data.id)) {
        state.chatReactions = state.chatReactions.filter(r => r !== row);
      } else {
        row.id = data.id;
      }
      dedupeChatReactions();
      if (isChatViewOpen()) renderActiveChatChannel();
    }

    function renderActiveChatChannel() {
      const channels = getAccessibleChatChannels();
      const active = channels.find(c => c.id === activeChatChannelId);

      const titleEl = document.getElementById("chat-active-title");
      const subEl = document.getElementById("chat-active-subtitle");
      const descriptionEl = document.getElementById("chat-active-description");
      const modeBadge = document.getElementById("chat-active-mode-badge");
      const manageBtn = document.getElementById("btn-manage-active-group");
      const streamEl = document.getElementById("chat-messages-stream");
      const composerForm = document.getElementById("chat-composer-form");
      const readonlyNotice = document.getElementById("chat-readonly-notice");
      const attachBtn = document.getElementById("chat-attach-btn");
      const mediaInput = document.getElementById("chat-media-input");

      if (!active) {
        activeChatReplyToId = null;
        renderChatReplyPreview();
        populateChatMentionOptions(null);
        titleEl.textContent = "No Channel Selected";
        subEl.textContent = "You are not assigned to any team chats yet.";
        if (descriptionEl) { descriptionEl.textContent = ""; descriptionEl.classList.add("hidden"); }
        modeBadge.classList.add("hidden");
        manageBtn.classList.add("hidden");
        streamEl.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400">No messages to display.</div>`;
        composerForm.classList.add("hidden");
        readonlyNotice.classList.add("hidden");
        if (attachBtn) attachBtn.classList.remove("hidden");
        if (mediaInput) mediaInput.disabled = false;
        lastRenderedChannelId = null;
        updateChatNotifyButtons();
        return;
      }

      if (lastRenderedChannelId && lastRenderedChannelId !== active.id) activeChatReplyToId = null;
      if (!document.hidden) markChannelAsRead(active.id);
      if (!document.hidden && typeof markChannelReadReceipt === "function") void markChannelReadReceipt(active.id);
      renderChatReplyPreview();
      populateChatMentionOptions(active);
      titleEl.textContent = active.name;
      subEl.textContent = active.subtitle;
      if (descriptionEl) {
        descriptionEl.textContent = active.description || "";
        descriptionEl.classList.toggle("hidden", !active.description);
      }
      updateChatNotifyButtons();

      modeBadge.classList.remove("hidden");
      if (active.permission === "AD_ONLY") {
        modeBadge.textContent = "Athletic Directors Only";
        modeBadge.className = "px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800";
      } else if (active.permission === "STAFF_ONLY") {
        modeBadge.textContent = "Coaches & ADs Only";
        modeBadge.className = "px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800";
      } else {
        modeBadge.textContent = "Two-Way Group Chat";
        modeBadge.className = "px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800";
      }

      const canManage = currentSession.role === "AD" ||
        (currentSession.role === "COACH" && (active.type === "GROUP" || (active.teamId && canStaffManageTeam(currentSession, active.teamId))));
      if (canManage && active.type !== "DM") {
        manageBtn.classList.remove("hidden");
        manageBtn.classList.add("inline-flex");
      } else {
        manageBtn.classList.add("hidden");
        manageBtn.classList.remove("inline-flex");
      }

      const canSend = currentSession.role === "AD" ||
        (currentSession.role === "COACH" && active.permission !== "AD_ONLY") ||
        (active.permission === "ALL" && !isChatQuietNow(active));
      if (canSend) {
        composerForm.classList.remove("hidden");
        readonlyNotice.classList.add("hidden");
      } else {
        composerForm.classList.add("hidden");
        readonlyNotice.classList.remove("hidden");
        readonlyNotice.textContent = active.staffOnlyMode
          ? "Game-day lockdown: Only coaches and Athletic Directors can send messages right now."
          : isChatQuietNow(active)
            ? "Quiet hours: Only coaches and Athletic Directors can send messages right now."
            : active.permission === "AD_ONLY"
              ? "Athletic Director Channel: Only Athletic Directors can send messages in this group."
              : "Announcement-Only Channel: Only Coaches and Athletic Directors can send messages in this group.";
      }

      if (attachBtn) attachBtn.classList.toggle("hidden", !active.allowAttachments);
      if (mediaInput) mediaInput.disabled = !active.allowAttachments;
      if (!active.allowAttachments) clearChatAttachment();

      // Keep the reader's place when a reaction/new message re-renders the list
      const wasNearBottom = streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight < 80;
      const prevScrollTop = streamEl.scrollTop;
      const sameChannel = lastRenderedChannelId === active.id;
      lastRenderedChannelId = active.id;

      if (typeof renderPinnedChatMessages === "function") renderPinnedChatMessages(active);

      const msgs = state.chatMessages.filter(m => m.channelId === active.id);
      if (msgs.length === 0) {
        streamEl.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400 py-12">No messages yet. Start the conversation below!</div>`;
        return;
      }

      const myEmail = (currentSession.email || "").toLowerCase();
      const reactionGroups = new Map();
      const canReact = active.allowReactions !== false;
      const messageActionClass = "inline-flex items-center whitespace-nowrap rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50";
      streamEl.innerHTML = msgs.map(m => {
        const mid = escapeHtml(String(m.id));
        const isMine = (m.senderEmail || "").toLowerCase() === myEmail;
        const canDelete = currentSession.role === "AD" ||
          (active.deletePermission === "STAFF" && (currentSession.role === "COACH" || isMine)) ||
          (active.deletePermission === "AUTHOR_OR_AD" && isMine);
        const canPin = canManage && active.type !== "DM";
        const hasMedia = /\[MEDIA:(?:image|video):[^\]]+\]/.test(m.text || "");
        const roleChip = m.senderRole === "AD"
          ? `<span class="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">AD</span>`
          : m.senderRole === "COACH"
            ? `<span class="px-1.5 py-0.2 rounded bg-sky-100 text-christwood-blue text-[10px] font-extrabold">COACH</span>`
            : "";
        const replied = m.replyToId ? msgs.find(row => String(row.id) === String(m.replyToId)) : null;
        const repliedText = replied
          ? (String(replied.text || "").replace(/\[MEDIA:(?:image|video):[^\]]+\]/g, "").trim() || "Attachment").slice(0, 160)
          : "";

        const grouped = new Map();
        state.chatReactions.forEach(r => {
          if (r.messageId !== String(m.id) || !REACTION_EMOJIS.includes(r.emoji)) return;
          if (!grouped.has(r.emoji)) grouped.set(r.emoji, []);
          grouped.get(r.emoji).push(r);
        });
        reactionGroups.set(String(m.id), grouped);

        return `
          <div data-chat-message-row="${mid}" class="flex flex-col ${isMine ? "items-end" : "items-start"}">
            <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1 mb-1 px-1">
              <span class="text-[11px] font-bold text-slate-700">${escapeHtml(m.senderName)}</span>
              ${roleChip}
              <span class="text-[10px] text-slate-400">${escapeHtml(m.timeLabel || "")}</span>
              ${m.pinnedAt ? `<span class="text-[10px] text-amber-600 font-bold" title="Pinned message">📌 Pinned</span>` : ""}
              ${m.editedAt ? `<span class="text-[10px] text-slate-400 italic">edited</span>` : ""}
              <span class="flex flex-wrap items-center gap-1">
                <button type="button" data-chat-reply-id="${escapeHtml(mid)}" class="${messageActionClass}" title="Reply in thread">Reply</button>
                ${canPin ? `<button type="button" data-chat-pin-id="${escapeHtml(mid)}" data-chat-pinned="${m.pinnedAt ? "true" : "false"}" class="${messageActionClass} ${m.pinnedAt ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100" : ""}" title="${m.pinnedAt ? "Unpin message" : "Pin message"}">${m.pinnedAt ? "Unpin" : "Pin"}</button>` : ""}
                ${isMine ? `<button type="button" data-chat-edit-id="${escapeHtml(mid)}" class="${messageActionClass}" title="Edit message">Edit</button>` : ""}
                ${!isMine ? `<button type="button" data-chat-report-id="${escapeHtml(mid)}" class="${messageActionClass}" title="Report message">Report</button>` : ""}
                ${canManage ? `<button type="button" data-chat-readers-id="${escapeHtml(mid)}" class="${messageActionClass}" title="See who has read this message">Seen by</button>` : ""}
                ${hasMedia && (canManage || isMine) ? `<button type="button" data-chat-remove-media-id="${escapeHtml(mid)}" class="${messageActionClass} border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100" title="Remove attachment only">Remove media</button>` : ""}
                ${m.editedAt && (isMine || currentSession.role === "AD") ? `<button type="button" data-chat-history-id="${escapeHtml(mid)}" class="${messageActionClass}" title="View edit history">History</button>` : ""}
                ${canDelete ? `<button type="button" data-chat-delete-id="${escapeHtml(mid)}" class="${messageActionClass} border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100" title="Delete message">Delete</button>` : ""}
              </span>
            </div>
            <div class="max-w-[82%] sm:max-w-[70%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed shadow-sm break-words ${
              isMine
                ? "bg-christwood-blue text-white rounded-br-sm"
                : "bg-white border border-slate-200 text-slate-800 rounded-bl-sm"
            }">
              ${replied ? `<div class="mb-1.5 rounded-lg border-l-2 px-2 py-1 text-[11px] ${isMine ? "border-sky-200 bg-white/15 text-sky-50" : "border-slate-300 bg-slate-100 text-slate-600"}"><span class="font-bold">${escapeHtml(replied.senderName || "Member")}</span> · ${escapeHtml(repliedText)}</div>` : ""}
              ${formatChatText(m.text)}
            </div>
            ${canReact ? `<div class="flex flex-wrap items-center gap-1 mt-1 px-1 ${isMine ? "justify-end" : "justify-start"}">
              <div data-chat-reaction-list="${escapeHtml(mid)}" class="flex flex-wrap items-center gap-1"></div>
              <button type="button" data-chat-reaction-action="picker" data-chat-message-id="${escapeHtml(mid)}" aria-label="Add reaction" title="Add reaction" class="px-2 py-0.5 rounded-full border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-500 transition">☺ +</button>
            </div>
            <div data-chat-reaction-picker="${escapeHtml(mid)}"></div>` : ""}
          </div>
        `;
      }).join("");

      if (streamEl.dataset.chatActionsBound !== "true") {
        streamEl.addEventListener("click", event => {
          const target = event.target instanceof Element ? event.target : null;
          if (!target) return;

          const replyButton = target.closest("button[data-chat-reply-id]");
          if (replyButton && streamEl.contains(replyButton)) {
            setChatReply(replyButton.dataset.chatReplyId);
            return;
          }

          const deleteButton = target.closest("button[data-chat-delete-id]");
          if (deleteButton && streamEl.contains(deleteButton)) {
            void deleteChatMessage(deleteButton.dataset.chatDeleteId);
            return;
          }

          const pinButton = target.closest("button[data-chat-pin-id]");
          if (pinButton && streamEl.contains(pinButton)) {
            void toggleChatMessagePin(pinButton.dataset.chatPinId, pinButton.dataset.chatPinned !== "true");
            return;
          }

          const editButton = target.closest("button[data-chat-edit-id]");
          if (editButton && streamEl.contains(editButton)) {
            void editChatMessage(editButton.dataset.chatEditId);
            return;
          }

          const reportButton = target.closest("button[data-chat-report-id]");
          if (reportButton && streamEl.contains(reportButton)) {
            void reportChatMessage(reportButton.dataset.chatReportId);
            return;
          }

          const readersButton = target.closest("button[data-chat-readers-id]");
          if (readersButton && streamEl.contains(readersButton)) {
            void openChatReadReceipts(readersButton.dataset.chatReadersId);
            return;
          }

          const removeMediaButton = target.closest("button[data-chat-remove-media-id]");
          if (removeMediaButton && streamEl.contains(removeMediaButton)) {
            void removeChatMessageMedia(removeMediaButton.dataset.chatRemoveMediaId);
            return;
          }

          const historyButton = target.closest("button[data-chat-history-id]");
          if (historyButton && streamEl.contains(historyButton)) {
            void openChatMessageEditHistory(historyButton.dataset.chatHistoryId);
            return;
          }

          const reactionButton = target.closest("button[data-chat-reaction-action]");
          if (reactionButton && streamEl.contains(reactionButton)) {
            const messageId = reactionButton.dataset.chatMessageId;
            if (reactionButton.dataset.chatReactionAction === "picker") {
              toggleReactionPicker(messageId);
            } else if (reactionButton.dataset.chatReactionAction === "pick" &&
                       REACTION_EMOJIS.includes(reactionButton.dataset.chatEmoji)) {
              void toggleReaction(messageId, reactionButton.dataset.chatEmoji);
            } else if (reactionButton.dataset.chatReactionAction === "react" &&
                       REACTION_EMOJIS.includes(reactionButton.dataset.chatEmoji)) {
              openChatReactionDetails(messageId, reactionButton.dataset.chatEmoji);
            }
            return;
          }

          const privateMedia = target.closest("[data-chat-media-path]");
          if (privateMedia && streamEl.contains(privateMedia)) {
            if (!(privateMedia instanceof HTMLVideoElement)) {
              void openPrivateChatMedia(privateMedia.dataset.chatMediaPath, "image", "Chat Photo");
            }
          }
        });
        streamEl.addEventListener("keydown", event => {
          if (event.key !== "Enter" && event.key !== " ") return;
          const target = event.target instanceof Element ? event.target : null;
          const media = target?.closest("[data-chat-media-path]");
          if (!media || !streamEl.contains(media) || ["BUTTON", "A", "VIDEO"].includes(media.tagName)) return;
          event.preventDefault();
          void openPrivateChatMedia(media.dataset.chatMediaPath, "image", "Chat Photo");
        });
        streamEl.dataset.chatActionsBound = "true";
      }

      streamEl.querySelectorAll("[data-chat-reaction-list]").forEach(container => {
        const messageId = container.dataset.chatReactionList;
        const grouped = reactionGroups.get(messageId);
        if (!grouped) return;
        grouped.forEach((list, emoji) => {
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.chatReactionAction = "react";
          button.dataset.chatMessageId = messageId;
          button.dataset.chatEmoji = emoji;
          const names = list.map(reaction => reaction.name || reaction.email || "Member").join(", ");
          button.title = names;
          button.setAttribute("aria-label", `${emoji}, ${list.length} reaction${list.length === 1 ? "" : "s"}. ${names}`);
          button.className = "px-2 py-0.5 rounded-full border text-[11px] font-semibold transition " +
            (list.some(reaction => reaction.email === myEmail)
              ? "bg-sky-100 border-sky-300 text-christwood-blue"
              : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100");
          button.textContent = `${emoji} ${list.length}`;
          container.append(button);
        });
      });

      streamEl.querySelectorAll("[data-chat-reaction-picker]").forEach(container => {
        const messageId = container.dataset.chatReactionPicker;
        if (openReactionPickerId !== messageId) return;
        const picker = document.createElement("div");
        picker.className = "grid grid-cols-10 gap-0.5 mt-1 p-1.5 rounded-xl bg-white border border-slate-200 shadow-sm w-[min(100%,22rem)]";
        REACTION_EMOJIS.forEach(emoji => {
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.chatReactionAction = "pick";
          button.dataset.chatMessageId = messageId;
          button.dataset.chatEmoji = emoji;
          button.setAttribute("aria-label", `React with ${emoji}`);
          button.className = "flex h-7 w-7 items-center justify-center rounded-lg hover:bg-slate-100 text-lg leading-none";
          button.textContent = emoji;
          picker.append(button);
        });
        container.append(picker);
      });

      void hydratePrivateChatMedia(streamEl);
      streamEl.scrollTop = (!sameChannel || wasNearBottom) ? streamEl.scrollHeight : prevScrollTop;
    }

    async function sendChatMessage(e) {
      e.preventDefault();
      if (sendingChat || !currentSession || !activeChatChannelId) return;
      const input = document.getElementById("chat-message-input");
      const text = input.value.trim();
      const file = pendingChatMediaFile;
      const replyToId = activeChatReplyToId;
      const mentionedEmails = extractChatMentionEmails(text);
      if (!text && !file) return;
      if (text.length > 1000) {
        showToast("Messages are limited to 1,000 characters.", "error");
        return;
      }

      const active = getAccessibleChatChannels().find(c => c.id === activeChatChannelId);
      if (!active) {
        showToast("This conversation is no longer available.", "error");
        return;
      }
      const isStaffSender = currentSession.role === "AD" || currentSession.role === "COACH";
      const canSend = currentSession.role === "AD" ||
        (currentSession.role === "COACH" && active.permission !== "AD_ONLY") ||
        (active.permission === "ALL" && !isChatQuietNow(active));
      if (!canSend) {
        showToast(isChatQuietNow(active) && !isStaffSender
          ? "This chat is in quiet hours or game-day lockdown. Only coaches and ADs can send right now."
          : "Only staff can send messages in this group.", "error");
        return;
      }
      if (file && active.allowAttachments === false) {
        showToast("Photos and videos are turned off for this group.", "error");
        return;
      }
      if (file) {
        const validation = validateChatAttachment(file);
        if (!validation.ok) {
          clearChatAttachment();
          showToast(validation.message, "error");
          return;
        }
      }

      sendingChat = true;
      const submitBtn = e.target.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      let uploadedMediaPath = null;
      try {
        let finalPayload = text;
        const { data: authData, error: authError } = await supabaseClient.auth.getUser();
        const sender = authData?.user;
        if (authError || !sender?.id || sender.id !== currentSession.id || !sender.email) {
          showToast(authError?.message || "Your sign-in has expired. Sign in again.", "error");
          return;
        }

        if (file) {
          const isVideo = (file.type || "").startsWith("video/");
          const safeChannel = getChatMediaChannelKey(activeChatChannelId);
          const path = `${safeChannel}/${sender.id}/${crypto.randomUUID()}_${file.name.replace(/[^a-z0-9._-]/gi, "_")}`;
          showToast(isVideo ? "Preparing chat video. Compression can take as long as the clip..." : "Uploading photo to chat...", "info");
          const upload = await uploadChatMediaObject(path, file);
          if (!upload.ok) {
            showToast("Media upload failed: " + upload.error + (upload.cleanupError ? " Cleanup also failed: " + upload.cleanupError : ""), "error");
            return;
          }
          uploadedMediaPath = upload.storagePath || path;
          if (upload.compressed) {
            showToast(`Media optimized from ${PortalTools.formatStorageBytes(upload.originalSize)} to ${PortalTools.formatStorageBytes(upload.newSize)}.`, "info");
          }
          const tag = `[MEDIA:${isVideo ? "video" : "image"}:chat-media/${uploadedMediaPath}]`;
          finalPayload = text ? `${text}\n${tag}` : tag;
        }

        const teamId = activeChatChannelId.startsWith("team:")
          ? activeChatChannelId.replace("team:", "")
          : activeChatChannelId;

        const { data, error } = await supabaseClient
          .from("csw_chat_messages")
          .insert({
            team_id: teamId,
            channel_id: activeChatChannelId,
            sender_id: sender.id,
            sender_name: currentSession.name,
            sender_email: sender.email,
            sender_role: currentSession.role,
            message: finalPayload,
            reply_to_id: replyToId || null,
            mentioned_emails: mentionedEmails
          })
          .select()
          .single();

        if (error) {
          const cleanup = uploadedMediaPath ? await removeChatMediaObject(uploadedMediaPath) : { ok: true };
          uploadedMediaPath = null;
          showToast(
            "Message blocked or failed: " + error.message +
              (!cleanup.ok ? " Uploaded media cleanup failed: " + cleanup.error : ""),
            "error"
          );
          return;
        }
        if (!data?.id) throw new Error("The portal did not return the saved message.");
        uploadedMediaPath = null;
        if (typeof sendPushNotification === "function") {
          void sendPushNotification({ type: "chat", messageId: data.id });
        }

        // Realtime may already have delivered our own message; don't duplicate it
        if (!state.chatMessages.some(m => m.id === data.id)) {
          state.chatMessages.push(mapChatRow({ ...data, channel_id: activeChatChannelId }));
        }

        input.value = "";
        clearChatAttachment();
        cancelChatReply();
        markChannelAsRead(activeChatChannelId);
        saveLocalCache();
        renderActiveChatChannel();
        renderChatSidebar();
        input.focus();
      } catch (error) {
        let cleanupError = "";
        if (uploadedMediaPath) {
          const cleanup = await removeChatMediaObject(uploadedMediaPath);
          if (!cleanup.ok) cleanupError = cleanup.error;
        }
        showToast(
          "Message could not be sent: " + (error?.message || "Unexpected error.") +
            (cleanupError ? " Uploaded media cleanup failed: " + cleanupError : ""),
          "error"
        );
      } finally {
        sendingChat = false;
        if (submitBtn) submitBtn.disabled = false;
      }
    }

    async function deleteChatMessage(msgId) {
      const message = state.chatMessages.find(item => String(item.id) === String(msgId));
      const active = getAccessibleChatChannels().find(c => c.id === activeChatChannelId);
      const isMine = (message?.senderEmail || "").toLowerCase() === (currentSession?.email || "").toLowerCase();
      const canDelete = currentSession?.role === "AD" ||
        (active?.deletePermission === "STAFF" && (currentSession?.role === "COACH" || isMine)) ||
        (active?.deletePermission === "AUTHOR_OR_AD" && isMine);
      if (!canDelete) {
        showToast("You do not have permission to delete this message.", "error");
        return;
      }
      if (!(await appConfirm({
        title: "Delete this message?",
        message: "This removes the message for everyone in the conversation.",
        confirmLabel: "Delete Message"
      }))) return;
      const { error } = await supabaseClient.from("csw_chat_messages").delete().eq("id", msgId);
      if (error) {
        showToast("Could not delete message: " + error.message, "error");
        return;
      }
      const mediaPaths = PortalTools.filterOwnedChatMediaPaths(
        [...(message?.text || "").matchAll(/\[MEDIA:(?:image|video):chat-media\/([a-zA-Z0-9._/-]+)\]/g)]
          .map(match => match[1]),
        currentSession?.id,
        currentSession?.role === "AD"
      );
      const mediaCleanupErrors = [];
      for (const path of mediaPaths) {
        const cleanup = await removeChatMediaObject(path);
        if (!cleanup.ok) mediaCleanupErrors.push(cleanup.error);
      }
      let reactionCleanupError = "";
      if (!reactionsTableMissing) {
        const { error: cleanupError } = await supabaseClient
          .from("csw_chat_reactions")
          .delete()
          .eq("message_id", String(msgId));
        if (cleanupError && !isMissingTableError(cleanupError)) {
          reactionCleanupError = cleanupError.message;
        }
      }
      state.chatMessages = state.chatMessages.filter(m => String(m.id) !== String(msgId));
      state.chatReactions = state.chatReactions.filter(r => r.messageId !== String(msgId));
      saveLocalCache();
      renderActiveChatChannel();
      renderChatSidebar();
      const cleanupMessages = [
        reactionCleanupError ? "Some reactions could not be cleaned up: " + reactionCleanupError : "",
        mediaCleanupErrors.length ? "Some attachments could not be removed: " + mediaCleanupErrors.join("; ") : ""
      ].filter(Boolean);
      showToast(
        cleanupMessages.length ? "Message removed. " + cleanupMessages.join(" ") : "Message removed.",
        cleanupMessages.length ? "error" : "info"
      );
    }

    function openCreateGroupModal() {
      if (!currentSession || currentSession.role === "STUDENT") return;
      const allowedTeams = currentSession.role === "AD"
        ? state.teams
        : state.teams.filter(t => canStaffManageTeam(currentSession, t.id));

      const teamSel = document.getElementById("new-group-team");
      teamSel.innerHTML = `<option value="">No program (optional)</option>` + allowedTeams.map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${escapeHtml(t.season)})</option>`).join("");
      teamSel.value = "";
      populateGroupMemberCheckboxes();
      document.getElementById("create-group-modal").classList.remove("hidden");
    }

    function groupMemberCandidates(teamId) {
      const candidates = new Map();
      const add = (email, name, detail, isTeamMember = false) => {
        const key = String(email || "").trim().toLowerCase();
        if (!key) return;
        const existing = candidates.get(key);
        if (existing) {
          if (isTeamMember) existing.isTeamMember = true;
          return;
        }
        candidates.set(key, {
          email: String(email).trim(),
          name: String(name || email).trim(),
          detail: detail || "",
          isTeamMember
        });
      };

      const selectedTeam = state.teams.find(t => t.id === teamId);
      (selectedTeam?.roster || []).forEach(player => {
        add(player.email, player.name, player.number ? `#${player.number} • Team roster` : "Team roster", true);
      });

      (state.studentDirectory || []).forEach(student => {
        const teamNames = (student.teamIds || []).map(id => state.teams.find(t => t.id === id)?.name).filter(Boolean);
        add(student.email, student.name, `Grade ${student.grade || "—"}${teamNames.length ? ` • ${teamNames.join(", ")}` : ""}`);
      });

      const accessibleTeamIds = currentSession?.role === "AD" ? state.teams.map(t => t.id) : getCoachTeamIds(currentSession || {});
      accessibleTeamIds.forEach(id => {
        const team = state.teams.find(t => t.id === id);
        (team?.roster || []).forEach(player => add(player.email, player.name, team.name));
      });

      return [...candidates.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    }

    function renderGroupMemberCheckboxes(container, candidates, selectedEmails, checkboxName) {
      if (!container) return;
      if (!candidates.length) {
        container.innerHTML = `<p class="text-xs text-slate-500">No students available yet. You can still create the group and add members later.</p>`;
        return;
      }
      const selected = new Set((selectedEmails || []).map(email => String(email).toLowerCase()));
      container.innerHTML = candidates.map(candidate => `
        <label class="flex items-center gap-2 p-2 rounded-lg bg-white border border-slate-200 text-xs font-medium cursor-pointer">
          <input type="checkbox" name="${escapeHtml(checkboxName)}" value="${escapeHtml(candidate.email)}" ${selected.has(candidate.email.toLowerCase()) ? "checked" : ""} class="w-4 h-4 rounded text-christwood-blue" />
          <span class="min-w-0">
            <span class="block font-semibold text-slate-800 truncate">${escapeHtml(candidate.name)}</span>
            <span class="block text-[10px] text-slate-500 truncate">${escapeHtml(candidate.email)}${candidate.detail ? ` • ${escapeHtml(candidate.detail)}` : ""}</span>
          </span>
        </label>
      `).join("");
    }

    function syncGroupSelectAllLabel() {
      const boxes = [...document.querySelectorAll('input[name="new-group-member"]')];
      const button = document.getElementById("new-group-select-all");
      if (!button) return;
      const allSelected = boxes.length > 0 && boxes.every(box => box.checked);
      button.textContent = allSelected ? "Clear all" : "Select all";
      button.disabled = boxes.length === 0;
    }

    function populateGroupMemberCheckboxes() {
      const teamId = document.getElementById("new-group-team").value;
      const candidates = groupMemberCandidates(teamId);
      const selected = teamId ? candidates.filter(candidate => candidate.isTeamMember).map(candidate => candidate.email) : [];
      renderGroupMemberCheckboxes(document.getElementById("new-group-members-list"), candidates, selected, "new-group-member");
      const syncEl = document.getElementById("new-group-sync-roster");
      if (syncEl) {
        syncEl.disabled = !teamId;
        if (!teamId) syncEl.checked = false;
      }
      syncGroupSelectAllLabel();
    }

    function toggleAllGroupMembers() {
      const boxes = document.querySelectorAll('input[name="new-group-member"]');
      const anyUnchecked = [...boxes].some(b => !b.checked);
      boxes.forEach(b => { b.checked = anyUnchecked; });
      syncGroupSelectAllLabel();
    }

    async function createCustomChatGroup(e) {
      e.preventDefault();
      const name = document.getElementById("new-group-name").value.trim();
      const teamId = document.getElementById("new-group-team").value || "";
      const permission = document.getElementById("new-group-permission").value;
      const memberEmails = [...document.querySelectorAll('input[name="new-group-member"]:checked')].map(b => b.value);
      const syncRoster = Boolean(teamId) && document.getElementById("new-group-sync-roster")?.checked === true;
      const expiresValue = document.getElementById("new-group-expires")?.value || "";
      const expiresAt = expiresValue ? new Date(`${expiresValue}T23:59:59`).toISOString() : null;
      if (!name || !["ALL", "STAFF_ONLY", "AD_ONLY"].includes(permission)) {
        showToast("Enter a group name and choose who can send messages.", "error");
        return;
      }

      if (!memberEmails.includes(currentSession.email)) {
        memberEmails.push(currentSession.email);
      }

      const { data: row, error } = await supabaseClient.from("csw_chat_channels").insert({
        id: `grp-${crypto.randomUUID()}`,
        name,
        team_id: teamId || null,
        permission,
        member_emails: memberEmails,
        created_by: currentSession.id,
        created_by_email: currentSession.email,
        is_direct: false,
        sync_roster: syncRoster,
        expires_at: expiresAt
      }).select("*").single();
      if (error) {
        showToast("Could not create chat group: " + error.message, "error");
        return;
      }

      const newGroup = mapChatChannelRow(row);
      state.chatGroups.push(newGroup);
      activeChatChannelId = newGroup.id;
      closeModal("create-group-modal");
      document.getElementById("new-group-name").value = "";
      document.getElementById("new-group-team").value = "";
      document.getElementById("new-group-expires").value = "";
      document.getElementById("new-group-sync-roster").checked = false;
      renderTeamChatHub();
      showToast(`Created group "${name}"!`, "success");
    }

    async function openManageGroupModal() {
      const channels = getAccessibleChatChannels();
      const active = channels.find(c => c.id === activeChatChannelId);
      if (!active) return;

      let moderationOverride = null;
      let moderationData = null;
      const canSetAutoModeration = currentSession?.role === "AD";
      if (supabaseClient) {
        const { data, error } = await supabaseClient.rpc("get_chat_moderation_channel_setting", {
          p_channel_id: active.id
        });
        if (error) showToast("Could not load chat moderation setting: " + error.message, "error");
        if (!error && data) {
          moderationData = data;
          moderationOverride = data.override;
        }
      }

      document.getElementById("manage-group-title").textContent = active.name;
      document.getElementById("manage-group-name").value = active.name;
      document.getElementById("manage-group-description").value = active.description || "";
      document.getElementById("manage-group-permission").value = active.permission || "ALL";
      document.getElementById("manage-group-allow-reactions").checked = active.allowReactions !== false;
      document.getElementById("manage-group-allow-attachments").checked = active.allowAttachments !== false;
      document.getElementById("manage-group-delete-permission").value = active.deletePermission || "AUTHOR_OR_AD";

      const nameWrap = document.getElementById("manage-group-name-wrapper");
      const membersWrap = document.getElementById("manage-custom-members-wrapper");
      const deleteBtn = document.getElementById("btn-delete-custom-group");
      const dangerZone = document.getElementById("manage-chat-danger-zone");
      if (dangerZone) dangerZone.classList.toggle("hidden", currentSession?.role !== "AD" || active.type === "DM");

      const retentionEl = document.getElementById("manage-group-retention");
      if (retentionEl) retentionEl.value = String([0, 30, 60, 90].includes(Number(active.retentionDays)) ? active.retentionDays : 0);
      const quietEnabledEl = document.getElementById("manage-group-quiet-enabled");
      const quietStartEl = document.getElementById("manage-group-quiet-start");
      const quietEndEl = document.getElementById("manage-group-quiet-end");
      const staffOnlyEl = document.getElementById("manage-group-staff-only");
      if (quietEnabledEl) quietEnabledEl.checked = active.quietHoursEnabled === true;
      if (quietStartEl) quietStartEl.value = active.quietStart || "21:00";
      if (quietEndEl) quietEndEl.value = active.quietEnd || "06:00";
      if (staffOnlyEl) staffOnlyEl.checked = active.staffOnlyMode === true;

      const groupOnly = document.getElementById("manage-group-only-settings");
      if (groupOnly) groupOnly.classList.toggle("hidden", active.type !== "GROUP");
      const expiresEl = document.getElementById("manage-group-expires");
      if (expiresEl) expiresEl.value = active.expiresAt ? new Date(active.expiresAt).toISOString().slice(0, 10) : "";
      const syncEl = document.getElementById("manage-group-sync-roster");
      if (syncEl) {
        syncEl.checked = active.type === "GROUP" && active.syncRoster === true && Boolean(active.teamId);
        syncEl.disabled = !active.teamId;
      }
      const autoModEl = document.getElementById("manage-group-auto-moderation");
      if (autoModEl) {
        autoModEl.value = moderationOverride === true ? "on" : moderationOverride === false ? "off" : "inherit";
        autoModEl.disabled = !canSetAutoModeration;
        autoModEl.classList.toggle("opacity-60", !canSetAutoModeration);
      }
      const autoModNote = document.getElementById("manage-group-auto-moderation-note");
      if (autoModNote && moderationData) {
        const refreshAutoModNote = () => {
          const selection = autoModEl?.value || "inherit";
          const effective = selection === "on" ? true : selection === "off" ? false : Boolean(moderationData.global);
          autoModNote.textContent = `School default: ${moderationData.global ? "enabled" : "disabled"}. This chat: ${effective ? "enabled" : "disabled"}.${canSetAutoModeration ? "" : " Only ADs can change this."}`;
        };
        if (autoModEl) autoModEl.onchange = refreshAutoModNote;
        refreshAutoModNote();
      }

      if (active.type === "GROUP") {
        nameWrap.classList.remove("hidden");
        membersWrap.classList.remove("hidden");
        deleteBtn.classList.remove("hidden");
        const currentMembers = (active.memberEmails || []).map(e => e.toLowerCase());
        const candidates = groupMemberCandidates(active.teamId);
        const seen = new Set(candidates.map(candidate => candidate.email.toLowerCase()));
        currentMembers.forEach(email => {
          if (!seen.has(email)) {
            candidates.push({ email, name: email, detail: "Current member", isTeamMember: false });
            seen.add(email);
          }
        });
        renderGroupMemberCheckboxes(document.getElementById("manage-group-members-list"), candidates, currentMembers, "manage-group-member");
      } else {
        nameWrap.classList.add("hidden");
        membersWrap.classList.add("hidden");
        deleteBtn.classList.add("hidden");
      }

      document.getElementById("manage-group-modal").classList.remove("hidden");
    }

    async function saveGroupSettings(e) {
      e.preventDefault();
      const perm = document.getElementById("manage-group-permission").value;
      const deletePermission = document.getElementById("manage-group-delete-permission").value;
      const description = document.getElementById("manage-group-description").value.trim().slice(0, 200);
      const allowReactions = document.getElementById("manage-group-allow-reactions").checked;
      const allowAttachments = document.getElementById("manage-group-allow-attachments").checked;
      const retentionValue = Number(document.getElementById("manage-group-retention").value);
      const retentionDays = [0, 30, 60, 90].includes(retentionValue) ? retentionValue : 0;
      const quietHoursEnabled = document.getElementById("manage-group-quiet-enabled").checked;
      const quietStart = document.getElementById("manage-group-quiet-start").value || "21:00";
      const quietEnd = document.getElementById("manage-group-quiet-end").value || "06:00";
      const staffOnlyMode = document.getElementById("manage-group-staff-only").checked;
      const syncRoster = document.getElementById("manage-group-sync-roster")?.checked === true;
      const autoModerationValue = document.getElementById("manage-group-auto-moderation")?.value || "inherit";
      const autoModeration = autoModerationValue === "on" ? true : autoModerationValue === "off" ? false : null;
      const expiresValue = document.getElementById("manage-group-expires")?.value || "";
      const expiresAt = activeChatChannelId.startsWith("team:") || !expiresValue
        ? null
        : new Date(`${expiresValue}T23:59:59`).toISOString();
      if (!["ALL", "STAFF_ONLY", "AD_ONLY"].includes(perm)) {
        showToast("Choose who can send messages in this group.", "error");
        return;
      }
      if (!["AUTHOR_OR_AD", "STAFF", "AD"].includes(deletePermission)) {
        showToast("Choose who can delete messages in this group.", "error");
        return;
      }
      if (activeChatChannelId.startsWith("team:")) {
        const channelId = activeChatChannelId;
        const teamId = channelId.slice("team:".length);
        const settingsRow = {
          channel_id: channelId,
          team_id: teamId,
          permission: perm,
          description,
          allow_reactions: allowReactions,
          allow_attachments: allowAttachments,
          delete_permission: deletePermission,
          retention_days: retentionDays,
          quiet_hours_enabled: quietHoursEnabled,
          quiet_start: quietStart,
          quiet_end: quietEnd,
          staff_only_mode: staffOnlyMode,
          updated_by: currentSession.id,
          updated_at: new Date().toISOString()
        };
        const { data: existing, error: lookupError } = await supabaseClient
          .from("csw_chat_channel_settings")
          .select("channel_id")
          .eq("channel_id", channelId)
          .maybeSingle();
        if (lookupError) {
          showToast("Could not update group settings: " + lookupError.message, "error");
          return;
        }
        const { error } = existing
          ? await supabaseClient.from("csw_chat_channel_settings").update(settingsRow).eq("channel_id", channelId)
          : await supabaseClient.from("csw_chat_channel_settings").insert(settingsRow);
        if (error) {
          showToast("Could not update group settings: " + error.message, "error");
          return;
        }
        state.teamChatPermissions[channelId] = perm;
        state.teamChatSettings = state.teamChatSettings || {};
        state.teamChatSettings[channelId] = {
          description,
          allowReactions,
          allowAttachments,
          deletePermission,
          retentionDays,
          quietHoursEnabled,
          quietStart,
          quietEnd,
          staffOnlyMode
        };
        if (currentSession.role === "AD") persistState();
        else saveLocalCache();
      } else {
        const grp = state.chatGroups.find(g => g.id === activeChatChannelId);
        if (grp) {
          const name = document.getElementById("manage-group-name").value.trim().slice(0, 80);
          if (!name) {
            showToast("Enter a group name.", "error");
            return;
          }
          let checkedMembers = [...document.querySelectorAll('input[name="manage-group-member"]:checked')].map(b => b.value);
          if (syncRoster && grp.teamId) {
            const team = state.teams.find(t => t.id === grp.teamId);
            checkedMembers = (team?.roster || []).map(r => r.email).filter(Boolean);
          }
          if (!checkedMembers.includes(currentSession.email)) checkedMembers.push(currentSession.email);
          const { data: row, error } = await supabaseClient.from("csw_chat_channels")
            .update({
              name,
              permission: perm,
              member_emails: checkedMembers,
              description,
              allow_reactions: allowReactions,
              allow_attachments: allowAttachments,
              delete_permission: deletePermission,
              retention_days: retentionDays,
              quiet_hours_enabled: quietHoursEnabled,
              quiet_start: quietStart,
              quiet_end: quietEnd,
              staff_only_mode: staffOnlyMode,
              sync_roster: Boolean(grp.teamId) && syncRoster,
              expires_at: expiresAt
            })
            .eq("id", grp.id)
            .select("*")
            .single();
          if (error) {
            showToast("Could not update chat group: " + error.message, "error");
            return;
          }
          Object.assign(grp, mapChatChannelRow(row));
        }
      }

      if (currentSession?.role === "AD") {
        const { error: moderationError } = await supabaseClient.rpc("set_chat_moderation_channel_setting", {
          p_channel_id: activeChatChannelId,
          p_enabled: autoModeration
        });
        if (moderationError) {
          showToast("Could not update automatic flagging for this chat: " + moderationError.message, "error");
          return;
        }
      }

      closeModal("manage-group-modal");
      renderTeamChatHub();
      showToast("Group settings updated.", "success");
    }

    async function clearActiveChatHistory() {
      if (!currentSession || currentSession.role !== "AD") {
        showToast("Only an Athletic Director can clear chat history.", "error");
        return;
      }
      const active = getAccessibleChatChannels().find(channel => channel.id === activeChatChannelId);
      if (!active || active.type === "DM") {
        showToast("Choose a team or group chat to clear.", "error");
        return;
      }
      if (!supabaseClient) {
        showToast("Chat history cannot be cleared while the portal is offline.", "error");
        return;
      }
      const confirmed = await appConfirm({
        title: `Clear ${active.name} history?`,
        message: "This permanently removes every message and reaction in this chat for everyone. Chat archives are not affected.",
        confirmLabel: "Clear History",
        tone: "warning"
      });
      if (!confirmed) return;

      const button = document.getElementById("btn-clear-chat-history");
      if (button) button.disabled = true;
      try {
        const { data, error } = await supabaseClient.rpc("admin_clear_chat_history", { p_channel_id: active.id });
        if (error) {
          showToast("Could not clear chat history: " + error.message, "error");
          return;
        }
        const clearedMessageIds = new Set(
          state.chatMessages
            .filter(message => message.channelId === active.id)
            .map(message => String(message.id))
        );
        state.chatMessages = state.chatMessages.filter(message => message.channelId !== active.id);
        state.chatReactions = state.chatReactions.filter(reaction =>
          reaction.channelId !== active.id && !clearedMessageIds.has(reaction.messageId)
        );
        saveLocalCache();
        closeModal("manage-group-modal");
        renderTeamChatHub();
        updateUnreadChatBadges();
        const count = Number(data?.messages) || 0;
        showToast(`${count} message${count === 1 ? "" : "s"} cleared from ${active.name}.`, "success");
      } finally {
        if (button) button.disabled = false;
      }
    }

    async function deleteActiveCustomGroup() {
      const { error } = await supabaseClient.from("csw_chat_channels").delete().eq("id", activeChatChannelId);
      if (error) {
        showToast("Could not delete chat group: " + error.message, "error");
        return;
      }
      state.chatGroups = state.chatGroups.filter(g => g.id !== activeChatChannelId);
      state.chatMessages = state.chatMessages.filter(m => m.channelId !== activeChatChannelId);
      activeChatChannelId = null;
      closeModal("manage-group-modal");
      renderTeamChatHub();
      showToast("Custom group deleted.", "info");
    }

    function openDirectMessageModal() {
      if (!currentSession) return;
      const recipients = [];
      const myEmail = (currentSession.email || "").toLowerCase();

      state.staffUsers.forEach(s => {
        if (s.email.toLowerCase() !== myEmail) {
          recipients.push({ name: `${s.name} (${s.role === "AD" ? "Athletic Director" : "Coach"})`, email: s.email });
        }
      });

      if (currentSession.role === "AD") {
        state.studentDirectory.forEach(st => {
          if (st.email.toLowerCase() !== myEmail) {
            recipients.push({ name: `${st.name} (Grade ${st.grade})`, email: st.email });
          }
        });
      } else {
        const teamIds = currentSession.role === "COACH" ? getCoachTeamIds(currentSession) : getStudentTeamIds(myEmail);
        const seen = new Set(recipients.map(r => r.email.toLowerCase()));
        teamIds.forEach(tid => {
          const team = state.teams.find(t => t.id === tid);
          (team?.roster || []).forEach(r => {
            const em = (r.email || "").toLowerCase();
            if (em && em !== myEmail && !seen.has(em)) {
              seen.add(em);
              recipients.push({ name: `${r.name} (${team.name})`, email: r.email });
            }
          });
        });
      }

      const sel = document.getElementById("dm-recipient-select");
      sel.innerHTML = recipients.length === 0
        ? `<option value="">No recipients available yet</option>`
        : recipients.map(r => `<option value="${escapeHtml(r.email)}" data-name="${escapeHtml(r.name)}">${escapeHtml(r.name)}</option>`).join("");

      document.getElementById("direct-message-modal").classList.remove("hidden");
    }

    async function startDirectMessage(e) {
      e.preventDefault();
      const sel = document.getElementById("dm-recipient-select");
      const targetEmail = sel.value;
      if (!targetEmail) return;
      const targetName = sel.options[sel.selectedIndex]?.dataset?.name || targetEmail;
      const pairKey = [currentSession.email.toLowerCase(), targetEmail.toLowerCase()].sort().join("__");
      const dmId = `dm-${pairKey}`;

      let existing = state.chatGroups.find(g => g.id === dmId);
      if (!existing) {
        const { data: row, error } = await supabaseClient.from("csw_chat_channels").insert({
          id: dmId,
          is_direct: true,
          name: `${currentSession.name} ↔ ${targetName.split(" (")[0]}`,
          member_emails: [currentSession.email, targetEmail],
          created_by: currentSession.id,
          created_by_email: currentSession.email
        }).select("*").single();
        if (error) {
          showToast("Could not start direct message: " + error.message, "error");
          return;
        }
        existing = mapChatChannelRow(row);
        state.chatGroups.push(existing);
      }

      activeChatChannelId = dmId;
      closeModal("direct-message-modal");
      renderTeamChatHub();
    }

    // ---------------------------------------------------------
    // STAFF ADMIN PORTAL (AD & MULTI-SPORT COACHES)
    // ---------------------------------------------------------
