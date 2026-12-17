// Self-service profile photos for students and coaches.
(function () {
  "use strict";

  const PP = window.ProfilePhoto = window.ProfilePhoto || {};
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const currentRole = () => currentSession?.role || "";
  const permissions = { student: true, coach: true };
  let permissionsLoaded = false;

  function safeUrl(value) {
    try {
      const url = new URL(String(value || ""));
      const projectOrigin = new URL(typeof SUPABASE_DEFAULT !== "undefined" ? SUPABASE_DEFAULT.url : "").origin;
      if (url.protocol === "https:" && url.origin === projectOrigin &&
          url.pathname.startsWith("/storage/v1/object/public/staff-avatars/")) return url.href;
    } catch {}
    return "";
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

  function avatarMarkup(name, url) {
    const safe = safeUrl(url);
    if (safe) {
      return `<img src="${esc(safe)}" alt="${esc(name)}" class="h-16 w-16 rounded-2xl object-cover border border-slate-200 bg-slate-100 shrink-0" />`;
    }
    return `<div class="h-16 w-16 rounded-2xl bg-christwood-blue text-white flex items-center justify-center font-display text-xl font-bold shrink-0" aria-hidden="true">${esc(initials(name))}</div>`;
  }

  async function loadPermissions(force = false) {
    if (permissionsLoaded && !force) return permissions;
    if (!supabaseClient) return permissions;
    const { data, error } = await supabaseClient
      .from("csw_school_settings")
      .select("student_avatar_updates_enabled, coach_avatar_updates_enabled")
      .eq("id", "primary")
      .maybeSingle();
    if (!error && data) {
      permissions.student = data.student_avatar_updates_enabled !== false;
      permissions.coach = data.coach_avatar_updates_enabled !== false;
      permissionsLoaded = true;
    }
    return permissions;
  }

  function canUpdate(role = currentRole()) {
    if (role === "STUDENT") return permissions.student !== false;
    if (role === "COACH") return permissions.coach !== false;
    return ["AD", "SUPERVISOR", "NURSE"].includes(role);
  }

  function updateLocalAvatar(url) {
    if (!currentSession) return;
    currentSession.avatarUrl = url || "";
    if (Array.isArray(state.staffUsers)) {
      const staff = state.staffUsers.find(person => person.id === currentSession.id);
      if (staff) staff.avatarUrl = url || "";
    }
    if (Array.isArray(state.studentDirectory)) {
      const student = state.studentDirectory.find(person => person.id === currentSession.id);
      if (student) student.avatarUrl = url || "";
    }
    try { window.persistCurrentSession?.(); } catch {}
    try { window.renderStaffDirectory?.(); } catch {}
    try { window.renderPublicPortal?.(); } catch {}
  }

  async function uploadFile(file) {
    if (!file) return "";
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) throw new Error("Choose a JPEG, PNG, WebP, or GIF image.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Choose an image smaller than 5 MB.");
    const extension = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = `${currentSession.id}/avatar-${Date.now()}.${extension}`;
    const upload = await supabaseClient.storage.from("staff-avatars").upload(path, file, { contentType: file.type, upsert: true });
    if (upload.error) throw new Error(upload.error.message);
    const { data } = supabaseClient.storage.from("staff-avatars").getPublicUrl(path);
    const publicUrl = data?.publicUrl || "";
    const { data: savedUrl, error } = await supabaseClient.rpc("update_my_avatar", { p_avatar_url: publicUrl });
    if (error) throw new Error(error.message);
    return savedUrl || publicUrl;
  }

  function pick(role) {
    if (!currentSession || currentRole() !== role) return;
    if (!canUpdate(role)) return toast("Profile photo updates are turned off by the Athletic Director.", "error");
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp,image/gif";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        toast("Uploading profile photo...", "info");
        const url = await uploadFile(file);
        updateLocalAvatar(url);
        await renderForRole();
        await renderSettingsCard();
        toast("Profile photo updated.", "success");
      } catch (error) {
        toast("Could not update the profile photo: " + (error?.message || "Upload failed."), "error");
      }
    };
    input.click();
  }

  async function remove(role) {
    if (!currentSession || currentRole() !== role) return;
    if (!canUpdate(role)) return toast("Profile photo updates are turned off by the Athletic Director.", "error");
    if (typeof appConfirm === "function" && !(await appConfirm({
      title: "Remove profile photo?",
      message: "Your profile will use your initials until you upload another photo.",
      confirmLabel: "Remove photo",
      tone: "warning"
    }))) return;
    try {
      const { error } = await supabaseClient.rpc("update_my_avatar", { p_avatar_url: "" });
      if (error) throw new Error(error.message);
      updateLocalAvatar("");
      await renderForRole();
      await renderSettingsCard();
      toast("Profile photo removed.", "success");
    } catch (error) {
      toast("Could not remove the profile photo: " + (error?.message || "Request failed."), "error");
    }
  }

  function setActions(actionsId, noteId, allowed) {
    const actions = $(actionsId);
    const note = $(noteId);
    if (actions) actions.classList.toggle("hidden", !allowed);
    if (note) {
      note.textContent = allowed
        ? "JPEG, PNG, WebP, or GIF up to 5 MB."
        : "Profile photo updates are turned off by the Athletic Director.";
    }
  }

  async function renderStudentCard() {
    const card = $("student-profile-photo-card");
    if (!card || !currentSession || currentRole() !== "STUDENT") return;
    await loadPermissions();
    const avatar = $("student-profile-avatar");
    if (avatar) avatar.innerHTML = avatarMarkup(currentSession.name, currentSession.avatarUrl);
    setActions("student-profile-photo-actions", "student-profile-photo-note", canUpdate("STUDENT"));
    window.AthleteProfile?.renderStudentCard?.();
  }

  async function renderStaffCard() {
    const card = $("staff-profile-photo-card");
    if (!card) return;
    if (!currentSession || currentRole() !== "COACH") {
      card.classList.add("hidden");
      return;
    }
    card.classList.remove("hidden");
    await loadPermissions();
    const avatar = $("staff-profile-avatar");
    if (avatar) avatar.innerHTML = avatarMarkup(currentSession.name, currentSession.avatarUrl);
    setActions("staff-profile-photo-actions", "staff-profile-photo-note", canUpdate("COACH"));
  }

  async function renderForRole() {
    if (currentRole() === "STUDENT") return renderStudentCard();
    if (currentRole() === "COACH") return renderStaffCard();
  }

  async function renderSettingsCard() {
    const host = $("settings-profile-photo-card");
    if (!host) return;
    if (!currentSession) {
      host.innerHTML = "";
      return;
    }
    await loadPermissions();
    const role = currentRole();
    const allowed = canUpdate(role);
    host.innerHTML = `
      <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-center gap-4">
          <div id="settings-profile-avatar">${avatarMarkup(currentSession.name, currentSession.avatarUrl)}</div>
          <div>
            <h3 class="font-display text-lg font-bold uppercase text-christwood-blue">${esc(currentSession.name || "My profile")}</h3>
            <p class="text-xs text-slate-500 mt-0.5">${esc(currentSession.email || "")} · ${esc(role.toLowerCase())}</p>
            <p id="settings-profile-photo-note" class="text-[11px] text-slate-500 mt-1">${allowed ? "JPEG, PNG, WebP, or GIF up to 5 MB." : "Profile photo updates are turned off by the Athletic Director."}</p>
          </div>
        </div>
        <div id="settings-profile-photo-actions" class="${allowed ? "flex" : "hidden"} flex-wrap gap-2">
          <button type="button" onclick="ProfilePhoto.pick('${esc(role)}')" class="px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Change photo</button>
          <button type="button" onclick="ProfilePhoto.remove('${esc(role)}')" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Remove</button>
        </div>
      </div>`;
  }

  PP.loadPermissions = loadPermissions;
  PP.canUpdate = canUpdate;
  PP.pick = pick;
  PP.remove = remove;
  PP.renderStudentCard = renderStudentCard;
  PP.renderStaffCard = renderStaffCard;
  PP.renderSettingsCard = renderSettingsCard;
})();
