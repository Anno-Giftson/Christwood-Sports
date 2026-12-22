// Administration roster and staff directory cards.
(function () {
  "use strict";

  const SD = window.StaffDirectory = window.StaffDirectory || {};
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const role = () => currentSession?.role || "";
  const isAd = () => role() === "AD";
  const staff = () => Array.isArray(state.staffUsers) ? state.staffUsers : [];
  const teamName = teamId => (state.teams || []).find(team => team.id === teamId)?.name || teamId || "";
  const safeUrl = value => {
    try {
      const url = new URL(String(value || ""));
      const projectOrigin = new URL(typeof SUPABASE_DEFAULT !== "undefined" ? SUPABASE_DEFAULT.url : "").origin;
      if (url.protocol === "https:" && url.origin === projectOrigin &&
          url.pathname.startsWith("/storage/v1/object/public/staff-avatars/")) return url.href;
      if (typeof isCloudinaryMediaUrl === "function" && isCloudinaryMediaUrl(url.href)) return url.href;
    } catch {}
    return "";
  };

  function mapProfile(profile) {
    return {
      id: profile.id,
      name: profile.full_name || profile.email || "Staff member",
      email: profile.email || "",
      role: profile.role || "",
      phone: profile.phone || "",
      assignedTeamIds: profile.assigned_team_ids || (profile.team_id ? [profile.team_id] : []),
      avatarUrl: profile.avatar_url || "",
      adminTitle: profile.admin_title || "",
      isAdministrator: profile.is_administrator === true,
      nurseAccess: profile.nurse_access === true,
      recruiterAccess: profile.recruiter_access === true,
      directoryVisible: profile.directory_visible !== false
    };
  }

  async function loadDirectory() {
    if (!supabaseClient) return false;
    const { data, error } = await supabaseClient.rpc("get_csw_staff_directory");
    if (error) {
      console.warn("Could not load the staff directory:", error.message);
      return false;
    }
    state.staffUsers = (data || []).map(mapProfile);
    if (typeof saveLocalCache === "function") saveLocalCache();
    return true;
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

  function avatar(person, size = "w-16 h-16") {
    const url = safeUrl(person.avatarUrl);
    if (url) {
      return `<img src="${esc(url)}" alt="${esc(person.name)}" class="${size} rounded-2xl object-cover border border-slate-200 bg-slate-100 shrink-0" loading="lazy" />`;
    }
    return `<div class="${size} rounded-2xl bg-christwood-blue text-white flex items-center justify-center font-display text-xl font-bold shrink-0" aria-hidden="true">${esc(initials(person.name))}</div>`;
  }

  function contact(person) {
    return `<div class="mt-2 space-y-0.5 text-xs text-slate-600">
      <div class="break-all leading-relaxed"><span class="font-semibold text-slate-500">Email</span> ${esc(person.email || "Not provided")}</div>
      <div><span class="font-semibold text-slate-500">Phone</span> ${esc(person.phone || "Not shared")}</div>
    </div>`;
  }

  function panel(title, subtitle, body) {
    return `<div class="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
      <div class="mb-4">
        <h2 class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(title)}</h2>
        <p class="text-xs text-slate-500 mt-1">${esc(subtitle)}</p>
      </div>
      ${body}
    </div>`;
  }

  function emptyState(message) {
    return `<div class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">${esc(message)}</div>`;
  }

  function adminCard(person) {
    return `<article class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex gap-4">
      ${avatar(person, "w-20 h-20")}
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <h3 class="font-display text-base font-bold text-slate-900 break-words">${esc(person.name)}</h3>
            <p class="text-xs font-bold uppercase tracking-wide text-christwood-royal break-words">${esc(person.adminTitle || "Administrator")}</p>
          </div>
          ${person.directoryVisible === false ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-[9px] font-bold uppercase text-slate-500">Hidden from staff page</span>` : ""}
        </div>
        ${contact(person)}
        <form onsubmit="StaffDirectory.saveAdministratorTitle(event, '${esc(person.id)}')" class="mt-3 flex flex-wrap items-center gap-2">
          <input name="title" maxlength="120" value="${esc(person.adminTitle || "")}" aria-label="Administrator title for ${esc(person.name)}" placeholder="Administrator title" class="flex-1 min-w-[10rem] px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs" />
          <button type="submit" class="px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-xs font-bold">Save title</button>
        </form>
        ${isAd() ? `<div class="mt-2 flex flex-wrap gap-2 text-xs font-bold">
          <button type="button" onclick="StaffDirectory.uploadAvatar('${esc(person.id)}')" class="px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-800">Photo</button>
          <button type="button" onclick="StaffDirectory.setDirectoryVisible('${esc(person.id)}', ${person.directoryVisible === false ? "true" : "false"})" class="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700">${person.directoryVisible === false ? "Show on public staff page" : "Hide from public staff page"}</button>
          <button type="button" onclick="StaffDirectory.removeAdministrator('${esc(person.id)}')" class="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700">Remove from administration</button>
        </div>` : ""}
      </div>
    </article>`;
  }

  function staffCard(person, options = {}) {
    const isAdmin = person.role === "AD";
    const isHidden = options.hidden === true;
    const sports = (person.assignedTeamIds || []).map(teamName).filter(Boolean).join(", ");
    const adminSubtitle = person.nurseAccess ? `${person.adminTitle || "Administrator"} · Nurse access` : (person.adminTitle || "Administrator");
    const subtitle = isAdmin ? adminSubtitle : (sports ? `Head Coach · ${sports}` : "Head Coach");
    const isMe = person.id === currentSession?.id;
    return `<article class="rounded-2xl border ${isHidden ? "border-dashed border-slate-300" : "border-slate-200"} bg-white p-4 shadow-sm flex gap-4">
      ${avatar(person, "w-20 h-20")}
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <h3 class="font-display text-base font-bold text-slate-900 break-words">${esc(person.name)}</h3>
            <p class="text-xs font-bold uppercase tracking-wide text-christwood-royal break-words">${esc(subtitle)}</p>
          </div>
          ${isHidden ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-[9px] font-bold uppercase text-slate-500">Hidden from public staff page</span>` : ""}
        </div>
        ${contact(person)}
        ${isAd() ? `<div class="mt-2 flex flex-wrap gap-2 text-xs font-bold">
          <button type="button" onclick="StaffDirectory.uploadAvatar('${esc(person.id)}')" class="px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-800">Photo</button>
          ${isAdmin && person.id !== currentSession?.id ? `<button type="button" onclick="StaffDirectory.setNurseAccess('${esc(person.id)}', ${person.nurseAccess ? "false" : "true"})" class="px-2.5 py-1.5 rounded-lg ${person.nurseAccess ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"}">${person.nurseAccess ? "Remove Physicals access" : "Give Physicals access"}</button>` : ""}
          ${isHidden
            ? `<button type="button" onclick="StaffDirectory.setDirectoryVisible('${esc(person.id)}', true)" class="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800">Show on public staff page</button>`
            : `<button type="button" onclick="StaffDirectory.setDirectoryVisible('${esc(person.id)}', false)" class="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700">Hide from public staff page</button>`}
        </div>` : (isMe && person.role === "COACH" ? `<div class="mt-2 text-xs font-bold">
          <button type="button" onclick="ProfilePhoto.pick('COACH')" class="px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-800">Change my photo</button>
        </div>` : "")}
      </div>
    </article>`;
  }

  async function renderAdministrationPanel(options = {}) {
    const target = $("admin-panel-administration");
    if (!target) return;
    if (!isAd()) {
      target.innerHTML = panel("Administration", "Only an Athletic Director can manage the administration roster.", emptyState("You do not have access to this page."));
      return;
    }
    if (options.reload !== false) await loadDirectory();
    const admins = staff().filter(person => person.role === "AD" && person.isAdministrator);
    const candidates = staff().filter(person => person.role === "AD" && !person.isAdministrator);
    const addForm = `<form onsubmit="StaffDirectory.addAdministrator(event)" class="rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label class="block text-[11px] font-bold uppercase text-slate-600">Registered AD account
          <select id="admin-roster-person" required class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white">
            ${candidates.length
              ? candidates.map(person => `<option value="${esc(person.id)}">${esc(person.name)} · ${esc(person.email)}</option>`).join("")
              : `<option value="">All registered AD accounts are already administrators</option>`}
          </select>
        </label>
        <label class="block text-[11px] font-bold uppercase text-slate-600">Administrator title
          <input id="admin-roster-title" required maxlength="120" placeholder="e.g., Director of Athletics" class="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
        </label>
        <label class="block text-[11px] font-bold uppercase text-slate-600">Profile photo (optional)
          <input id="admin-roster-photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" class="mt-1 w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-white" />
        </label>
        <div class="flex items-end">
          <button type="submit" ${candidates.length ? "" : "disabled"} class="w-full px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold disabled:opacity-50">Add administrator</button>
        </div>
      </div>
      <p class="mt-2 text-[11px] text-slate-500">Only accounts already registered as Athletic Directors can be added. Removing a card never deletes the account.</p>
    </form>`;

    target.innerHTML = panel("Administration", "Select registered AD accounts, give them a public-facing title, and manage their staff directory cards.", `
      ${addForm}
      <div class="mt-5">
        <h3 class="font-display text-sm font-bold uppercase text-christwood-blue mb-3">Administration roster</h3>
        ${admins.length ? `<div class="grid gap-4 lg:grid-cols-2">${admins.map(adminCard).join("")}</div>` : emptyState("No administrators have been added yet.")}
      </div>
    `);
  }

  async function renderStaffDirectoryPanel(options = {}) {
    const target = $("admin-panel-staffdirectory");
    if (!target) return;
    if (!["AD", "COACH"].includes(role())) {
      target.innerHTML = panel("Staff Directory", "Staff cards for coaches and the administration team.", emptyState("You do not have access to this page."));
      return;
    }
    if (options.reload !== false) await loadDirectory();
    const admins = staff().filter(person => person.role === "AD" && person.directoryVisible !== false);
    const coaches = staff().filter(person => person.role === "COACH" && person.directoryVisible !== false);
    const hidden = isAd()
      ? staff().filter(person => person.directoryVisible === false && (person.role === "COACH" || person.role === "AD"))
      : [];
    const section = (title, people) => people.length ? `<div class="mb-5">
      <h3 class="font-display text-sm font-bold uppercase text-christwood-blue mb-3">${esc(title)}</h3>
      <div class="grid gap-4 lg:grid-cols-2">${people.map(person => staffCard(person)).join("")}</div>
    </div>` : "";
    target.innerHTML = panel("Staff Directory", "All ADs and coaches are public by default. Only people explicitly hidden are left out.", `
      <div class="mb-4 flex justify-end">
        <button type="button" onclick="switchMainView('public', true); scrollToSection('staff-directory-section')" class="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">View public staff page</button>
      </div>
      ${section("Administration", admins)}
      ${section("Coaches", coaches)}
      ${!admins.length && !coaches.length ? emptyState("No staff cards to show yet.") : ""}
      ${isAd() && hidden.length ? `<div class="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
        <h3 class="font-display text-sm font-bold uppercase text-slate-700 mb-3">Hidden from public staff page</h3>
        <div class="grid gap-4 lg:grid-cols-2">${hidden.map(person => staffCard(person, { hidden: true })).join("")}</div>
      </div>` : ""}
    `);
  }

  async function refreshViews() {
    await loadDirectory();
    await renderAdministrationPanel({ reload: false });
    await renderStaffDirectoryPanel({ reload: false });
    if (typeof renderStaffDirectory === "function") renderStaffDirectory();
    if (typeof refreshPublicStaffDirectory === "function") refreshPublicStaffDirectory();
  }

  async function uploadAvatarFile(file, profileId) {
    if (!file) return "";
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) throw new Error("Choose a JPEG, PNG, WebP, or GIF image.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Choose an image smaller than 5 MB.");
    const extension = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = `${profileId}/avatar-${Date.now()}.${extension}`;
    const upload = await supabaseClient.storage.from("staff-avatars").upload(path, file, { contentType: file.type, upsert: true });
    if (upload.error) throw new Error(upload.error.message);
    const { data } = supabaseClient.storage.from("staff-avatars").getPublicUrl(path);
    return data?.publicUrl || "";
  }

  SD.renderAdministrationPanel = renderAdministrationPanel;
  SD.renderStaffDirectoryPanel = renderStaffDirectoryPanel;
  SD.refresh = refreshViews;

  SD.addAdministrator = async function (event) {
    event.preventDefault();
    if (!isAd() || !supabaseClient) return;
    const select = $("admin-roster-person");
    const id = select?.value || "";
    const person = staff().find(item => item.id === id);
    const title = String($("admin-roster-title")?.value || "").trim();
    const file = $("admin-roster-photo")?.files?.[0] || null;
    if (!person || person.role !== "AD") return toast("Choose a registered AD account.", "error");
    if (!title) return toast("Enter an administrator title.", "error");

    let avatarUrl = person.avatarUrl || "";
    try {
      if (file) avatarUrl = await uploadAvatarFile(file, id);
      const { error } = await supabaseClient.from("csw_profiles").update({
        is_administrator: true,
        admin_title: title,
        avatar_url: avatarUrl || null
      }).eq("id", id).eq("role", "AD");
      if (error) return toast("Could not add the administrator: " + error.message, "error");
      event.target.reset();
      toast(`${person.name} was added to the administration roster.`, "success");
      await refreshViews();
    } catch (error) {
      toast("Could not add the administrator: " + (error?.message || "Upload failed."), "error");
    }
  };

  SD.saveAdministratorTitle = async function (event, id) {
    event.preventDefault();
    if (!isAd() || !supabaseClient) return;
    const person = staff().find(item => item.id === id);
    const title = String(event.target.elements.title.value || "").trim();
    if (!person || person.role !== "AD") return;
    if (!title) return toast("Enter an administrator title.", "error");
    const { error } = await supabaseClient.from("csw_profiles").update({ admin_title: title }).eq("id", id).eq("role", "AD");
    if (error) return toast("Could not save the title: " + error.message, "error");
    toast("Administrator title updated.", "success");
    await refreshViews();
  };

  SD.removeAdministrator = async function (id) {
    if (!isAd() || !supabaseClient) return;
    const person = staff().find(item => item.id === id);
    if (!person) return;
    if (typeof appConfirm !== "function") return;
    const confirmed = await appConfirm({
      title: "Remove from administration?",
      message: `${person.name} will be removed from the administration roster and staff directory cards. Their AD account stays active.`,
      confirmLabel: "Remove from administration",
      tone: "warning",
      icon: "🛡️"
    });
    if (!confirmed) return;
    const { error } = await supabaseClient.from("csw_profiles").update({
      is_administrator: false,
      admin_title: null
    }).eq("id", id).eq("role", "AD");
    if (error) return toast("Could not remove the administrator: " + error.message, "error");
    toast(`${person.name} was removed from administration. The account is still active.`, "success");
    await refreshViews();
  };

  SD.setNurseAccess = async function (id, enabled) {
    if (!isAd() || !supabaseClient) return;
    const person = staff().find(item => item.id === id);
    if (!person || person.role !== "AD") return;
    const { error } = await supabaseClient.from("csw_profiles").update({ nurse_access: Boolean(enabled) }).eq("id", id).eq("role", "AD");
    if (error) return toast("Could not update Physicals access: " + error.message, "error");
    person.nurseAccess = Boolean(enabled);
    toast(enabled ? `${person.name} can now open Physicals.` : `${person.name} can no longer open Physicals.`, "success");
    await refreshViews();
  };

  SD.setDirectoryVisible = async function (id, visible) {
    if (!isAd() || !supabaseClient) return;
    const person = staff().find(item => item.id === id);
    if (!person) return;
    const { error } = await supabaseClient.from("csw_profiles").update({ directory_visible: Boolean(visible) }).eq("id", id);
    if (error) return toast("Could not update the staff page: " + error.message, "error");
    toast(visible ? `${person.name} is shown on the public staff page.` : `${person.name} is hidden from the public staff page. The account is still active.`, "success");
    await refreshViews();
  };

  SD.uploadAvatar = function (id) {
    if (!isAd() || !supabaseClient) return;
    const person = staff().find(item => item.id === id);
    if (!person) return;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp,image/gif";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const avatarUrl = await uploadAvatarFile(file, id);
        const { error } = await supabaseClient.from("csw_profiles").update({ avatar_url: avatarUrl }).eq("id", id);
        if (error) return toast("Could not save the profile photo: " + error.message, "error");
        toast("Profile photo updated.", "success");
        await refreshViews();
      } catch (error) {
        toast("Could not upload the profile photo: " + (error?.message || "Upload failed."), "error");
      }
    };
    input.click();
  };
})();
