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

  function openCropEditor(file) {
    return new Promise(resolve => {
      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };
      image.onload = () => {
        const viewport = 320;
        let zoom = 1;
        let offsetX = 0;
        let offsetY = 0;
        let drag = null;

        const overlay = document.createElement("div");
        overlay.className = "fixed inset-0 z-[400] flex items-center justify-center bg-slate-900/70 p-3 sm:p-6";
        overlay.innerHTML = `
          <div class="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div class="border-b border-slate-200 px-4 py-3">
              <h2 class="font-display text-lg font-bold uppercase text-christwood-blue">Crop Profile Photo</h2>
              <p class="text-[11px] text-slate-500">Drag the photo to reposition it, then zoom in or out.</p>
            </div>
            <div class="p-4">
              <div id="pp-crop-stage" class="relative mx-auto overflow-hidden rounded-2xl border border-slate-300 bg-slate-900" style="width:${viewport}px;height:${viewport}px;touch-action:none;cursor:grab">
                <img id="pp-crop-image" alt="Profile photo preview" draggable="false" class="absolute left-1/2 top-1/2 max-w-none select-none" />
                <div class="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-inset ring-white/40"></div>
              </div>
              <div class="mt-4 flex items-center gap-3">
                <button type="button" data-crop-zoom="-0.1" class="h-9 w-9 rounded-xl border border-slate-300 bg-white text-lg font-bold text-slate-700">−</button>
                <input id="pp-crop-zoom" type="range" min="1" max="3" step="0.01" value="1" class="min-w-0 flex-1 accent-christwood-blue" aria-label="Zoom" />
                <button type="button" data-crop-zoom="0.1" class="h-9 w-9 rounded-xl border border-slate-300 bg-white text-lg font-bold text-slate-700">+</button>
                <button type="button" data-crop-reset class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700">Reset</button>
              </div>
              <div class="mt-4 flex items-center justify-end gap-2">
                <button type="button" data-crop-cancel class="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700">Cancel</button>
                <button type="button" data-crop-save class="rounded-xl bg-christwood-blue px-4 py-2 text-xs font-bold text-white">Save photo</button>
              </div>
            </div>
          </div>`;
        document.body.appendChild(overlay);

        const stage = overlay.querySelector("#pp-crop-stage");
        const preview = overlay.querySelector("#pp-crop-image");
        const slider = overlay.querySelector("#pp-crop-zoom");
        const baseScale = () => Math.max(viewport / image.naturalWidth, viewport / image.naturalHeight);
        const displayWidth = () => image.naturalWidth * baseScale() * zoom;
        const displayHeight = () => image.naturalHeight * baseScale() * zoom;

        const clampOffsets = () => {
          const maxX = Math.max(0, (displayWidth() - viewport) / 2);
          const maxY = Math.max(0, (displayHeight() - viewport) / 2);
          offsetX = Math.min(maxX, Math.max(-maxX, offsetX));
          offsetY = Math.min(maxY, Math.max(-maxY, offsetY));
        };

        const apply = () => {
          clampOffsets();
          preview.style.width = `${displayWidth()}px`;
          preview.style.height = `${displayHeight()}px`;
          preview.style.transform = `translate(-50%, -50%) translate(${offsetX}px, ${offsetY}px)`;
          slider.value = String(zoom);
        };

        const cleanup = () => {
          document.removeEventListener("keydown", onKey);
          URL.revokeObjectURL(objectUrl);
          overlay.remove();
        };

        const onKey = event => {
          if (event.key === "Escape") {
            cleanup();
            resolve(null);
          }
        };
        document.addEventListener("keydown", onKey);

        preview.src = objectUrl;
        apply();

        stage.addEventListener("pointerdown", event => {
          drag = { x: event.clientX, y: event.clientY, offsetX, offsetY };
          stage.setPointerCapture?.(event.pointerId);
          stage.style.cursor = "grabbing";
        });
        stage.addEventListener("pointermove", event => {
          if (!drag) return;
          offsetX = drag.offsetX + (event.clientX - drag.x);
          offsetY = drag.offsetY + (event.clientY - drag.y);
          apply();
        });
        const endDrag = () => {
          drag = null;
          stage.style.cursor = "grab";
        };
        stage.addEventListener("pointerup", endDrag);
        stage.addEventListener("pointercancel", endDrag);
        stage.addEventListener("pointerleave", endDrag);

        slider.addEventListener("input", () => {
          zoom = Number(slider.value) || 1;
          apply();
        });
        overlay.querySelectorAll("[data-crop-zoom]").forEach(button => {
          button.addEventListener("click", () => {
            zoom = Math.min(3, Math.max(1, zoom + Number(button.dataset.cropZoom)));
            apply();
          });
        });
        overlay.querySelector("[data-crop-reset]").addEventListener("click", () => {
          zoom = 1;
          offsetX = 0;
          offsetY = 0;
          apply();
        });
        overlay.querySelector("[data-crop-cancel]").addEventListener("click", () => {
          cleanup();
          resolve(null);
        });
        overlay.querySelector("[data-crop-save]").addEventListener("click", () => {
          const output = 512;
          const scale = baseScale() * zoom;
          const left = viewport / 2 + offsetX - displayWidth() / 2;
          const top = viewport / 2 + offsetY - displayHeight() / 2;
          const canvas = document.createElement("canvas");
          canvas.width = output;
          canvas.height = output;
          const context = canvas.getContext("2d");
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, output, output);
          context.drawImage(
            image,
            Math.max(0, -left / scale),
            Math.max(0, -top / scale),
            Math.min(image.naturalWidth, viewport / scale),
            Math.min(image.naturalHeight, viewport / scale),
            0,
            0,
            output,
            output
          );
          canvas.toBlob(blob => {
            cleanup();
            resolve(blob);
          }, "image/jpeg", 0.9);
        });
      };
      image.src = objectUrl;
    });
  }

  async function uploadBlob(blob) {
    const path = `${currentSession.id}/avatar-${Date.now()}.jpg`;
    const upload = await supabaseClient.storage.from("staff-avatars").upload(path, blob, { contentType: "image/jpeg", upsert: true });
    if (upload.error) throw new Error(upload.error.message);
    const { data } = supabaseClient.storage.from("staff-avatars").getPublicUrl(path);
    const publicUrl = data?.publicUrl || "";
    const { data: savedUrl, error } = await supabaseClient.rpc("update_my_avatar", { p_avatar_url: publicUrl });
    if (error) throw new Error(error.message);
    return savedUrl || publicUrl;
  }

  async function uploadFile(file) {
    if (!file) return "";
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) throw new Error("Choose a JPEG, PNG, WebP, or GIF image.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Choose an image smaller than 5 MB.");
    const cropped = await openCropEditor(file);
    if (!cropped) return "";
    return uploadBlob(cropped);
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
        const url = await uploadFile(file);
        if (!url) return;
        toast("Uploading profile photo...", "info");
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
