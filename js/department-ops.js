// Department operations suite: officials, budgets, certifications, recruiting,
// film review, alumni/booster CRM, and public scoreboard tools.
(function () {
  "use strict";

  const D = window.DepartmentOps = window.DepartmentOps || {};
  const T = window.DepartmentTools || {};
  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const sb = () => (typeof supabaseClient !== "undefined" ? supabaseClient : null);
  const session = () => (typeof currentSession !== "undefined" ? currentSession : null);
  const appState = () => (typeof state !== "undefined" ? state : {});
  const isAd = () => session()?.role === "AD";
  const canManage = teamId => isAd() || (typeof canStaffManageTeam === "function" && canStaffManageTeam(session(), teamId));
  const teams = () => appState().teams || [];
  const teamName = teamId => teams().find(team => String(team.id) === String(teamId))?.name || teamId || "Unassigned";
  const fmtDate = value => {
    if (!value) return "—";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  const money = cents => (T.formatCurrency ? T.formatCurrency(cents) : `$${(Number(cents || 0) / 100).toFixed(2)}`);
  const chip = (label, tone = "slate") => {
    const tones = {
      green: "bg-emerald-100 text-emerald-800 border-emerald-200",
      amber: "bg-amber-100 text-amber-800 border-amber-200",
      red: "bg-rose-100 text-rose-800 border-rose-200",
      sky: "bg-sky-100 text-sky-800 border-sky-200",
      violet: "bg-violet-100 text-violet-800 border-violet-200",
      slate: "bg-slate-100 text-slate-700 border-slate-200"
    };
    return `<span class="inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${tones[tone] || tones.slate}">${esc(label)}</span>`;
  };
  const panel = (title, subtitle, body) => `<div class="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
    <div class="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div><h2 class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(title)}</h2><p class="text-xs text-slate-500 mt-1">${esc(subtitle)}</p></div>
    </div>
    ${body}
  </div>`;
  const teamOptions = (selected = "", includeAll = false) => `${includeAll ? `<option value="">All sports</option>` : ""}${teams().map(team => `<option value="${esc(team.id)}" ${String(team.id) === String(selected) ? "selected" : ""}>${esc(team.name)}</option>`).join("")}`;
  const gameOptions = (selected = "") => (appState().games || []).slice(0, 300).map(game => `<option value="${esc(game.id)}" ${String(game.id) === String(selected) ? "selected" : ""}>${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent || "Opponent")} · ${esc(fmtDate(game.date))}</option>`).join("");
  const studentOptions = () => {
    const rows = [];
    (appState().studentDirectory || []).forEach(student => rows.push({ email: String(student.email || "").toLowerCase(), name: student.name || student.email, grade: student.grade || "" }));
    teams().forEach(team => (team.roster || []).forEach(player => rows.push({ email: String(player.email || "").toLowerCase(), name: player.name || player.email, grade: player.grade || "", teamId: team.id })));
    return [...new Map(rows.filter(row => row.email.includes("@")).map(row => [row.email, row])).values()].sort((a, b) => a.name.localeCompare(b.name));
  };
  const staffOptions = () => (D._staff || []).map(row => `<option value="${esc(row.id)}">${esc(row.full_name || row.email)} · ${esc(row.role)}</option>`).join("");
  const downloadCsv = (filename, rows) => {
    const csv = rows.map(row => row.map(cell => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const confirmAction = async (title, message, confirmLabel = "Delete") => {
    if (typeof appConfirm !== "function") return false;
    return appConfirm({ title, message, confirmLabel });
  };
  const targetFor = id => $(id);
  const isRecruiter = () => session()?.recruiterAccess === true;
  const canEditRecruiting = () => isAd() || (session()?.role === "COACH" && !isRecruiter());
  const RECRUITING_VISIBILITY = [
    ["admins", "ADs only"],
    ["staff", "ADs and Coaches"],
    ["student", "ADs, Coaches, and student"],
    ["recruiters", "ADs and assigned recruiters"],
    ["all", "Everyone listed above"]
  ];
  const visibilityLabel = value => (RECRUITING_VISIBILITY.find(([key]) => key === value) || RECRUITING_VISIBILITY[1])[1];
  const visibilityTone = value => value === "admins" ? "red" : value === "staff" ? "sky" : value === "student" ? "green" : value === "recruiters" ? "violet" : "slate";

  D._state = {
    officials: [],
    officialAssignments: [],
    budgets: [],
    budgetEntries: [],
    certifications: [],
    staff: [],
    recruitingProfiles: [],
    recruitingChecklist: [],
    recruitingContacts: [],
    recruitingAccess: [],
    recruitingRecruiters: [],
    recruitingDefaultVisibility: "staff",
    filmSessions: [],
    filmClips: [],
    alumni: [],
    sponsors: [],
    publicSettings: null,
    selectedRecruitingProfile: "",
    selectedFilmSession: "",
    editingOfficial: "",
    editingAlumni: "",
    editingCertification: "",
    editingBudget: ""
  };

  async function loadStaff() {
    if (!sb()) return [];
    const columns = "id,full_name,email,role,team_id,assigned_team_ids,recruiter_access";
    let { data, error } = await sb().from("csw_profiles").select(columns).in("role", ["AD", "COACH", "NURSE", "SUPERVISOR"]).order("full_name");
    if (error && /recruiter_access/.test(error.message || "")) {
      ({ data, error } = await sb().from("csw_profiles").select(columns.replace(",recruiter_access", "")).in("role", ["AD", "COACH", "NURSE", "SUPERVISOR"]).order("full_name"));
    }
    if (error) throw new Error(error.message);
    D._staff = (data || []).filter(row => isAd() || String(row.id) === String(session()?.id));
    return D._staff;
  }

  async function renderOfficials() {
    const target = targetFor("admin-panel-officials");
    if (!target || !sb()) return;
    target.innerHTML = panel("Officials", "Assign referees and officials, confirm coverage, and export pay sheets.", `<p class="text-sm text-slate-500">Loading officials...</p>`);
    try {
      const [officials, assignments] = await Promise.all([
        sb().from("csw_officials").select("*").order("name"),
        sb().from("csw_official_assignments").select("*").order("created_at", { ascending: false }).limit(500)
      ]);
      if (officials.error) throw new Error(officials.error.message);
      if (assignments.error) throw new Error(assignments.error.message);
      D._state.officials = officials.data || [];
      D._state.officialAssignments = assignments.data || [];
      const active = D._state.officials.filter(row => row.status === "active").length;
      const confirmed = D._state.officialAssignments.filter(row => row.status === "confirmed" || row.status === "completed").length;
      const pending = D._state.officialAssignments.filter(row => row.status === "requested").length;
      const pay = D._state.officialAssignments.filter(row => ["confirmed", "completed"].includes(row.status)).reduce((total, row) => total + T.officialAssignmentTotal(row), 0);
      target.innerHTML = panel("Officials", "Assign referees and officials, confirm coverage, and export pay sheets.", `
        <div class="grid sm:grid-cols-4 gap-3 mb-4">
          <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-sky-800">${active}</div><div class="text-[10px] font-bold uppercase text-slate-500">Active officials</div></div>
          <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${confirmed}</div><div class="text-[10px] font-bold uppercase text-slate-500">Confirmed</div></div>
          <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-800">${pending}</div><div class="text-[10px] font-bold uppercase text-slate-500">Awaiting reply</div></div>
          <div class="rounded-xl bg-violet-50 border border-violet-200 p-3"><div class="text-2xl font-bold text-violet-800">${money(pay)}</div><div class="text-[10px] font-bold uppercase text-slate-500">Confirmed pay</div></div>
        </div>
        ${isAd() ? `<div class="rounded-xl border border-slate-200 p-4 mb-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Add official</h3>
          <form onsubmit="DepartmentOps.saveOfficial(event)" class="grid sm:grid-cols-3 gap-2 mt-3">
            <input name="name" required maxlength="200" placeholder="Official name" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="email" type="email" maxlength="320" placeholder="Email" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="phone" maxlength="100" placeholder="Phone" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="team_id" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${teamOptions("", true)}</select>
            <input name="certification" maxlength="200" placeholder="Certification / association" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="active">Active</option><option value="inactive">Inactive</option></select>
            <textarea name="notes" rows="2" maxlength="4000" placeholder="Notes" class="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="sm:col-span-3 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Add official</button>
          </form>
        </div>` : ""}
        <div class="rounded-xl border border-slate-200 p-4 mb-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Assign to contest</h3>
          ${isAd() ? `<form onsubmit="DepartmentOps.saveOfficialAssignment(event)" class="grid sm:grid-cols-4 gap-2 mt-3">
            <select name="game_id" required class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose contest</option>${gameOptions()}</select>
            <select name="official_id" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose official</option>${D._state.officials.filter(row => row.status === "active").map(row => `<option value="${esc(row.id)}">${esc(row.name)}</option>`).join("")}</select>
            <input name="role" maxlength="80" value="Referee" placeholder="Role" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="fee" type="number" min="0" step="0.01" placeholder="Fee ($)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="mileage" type="number" min="0" step="0.01" placeholder="Mileage ($)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="notes" maxlength="2000" placeholder="Notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <button type="submit" class="sm:col-span-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Assign official</button>
          </form>` : `<p class="text-xs text-slate-500 mt-2">Only an Athletic Director can assign officials.</p>`}
        </div>
        <div class="overflow-x-auto border border-slate-200 rounded-xl">
          <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Official</th><th class="p-2">Sport</th><th class="p-2">Certification</th><th class="p-2">Status</th><th class="p-2">Contact</th><th class="p-2">Action</th></tr></thead><tbody class="divide-y divide-slate-200">
            ${D._state.officials.length ? D._state.officials.map(row => `<tr><td class="p-2 font-bold">${esc(row.name)}</td><td class="p-2 text-[11px]">${esc(row.team_id ? teamName(row.team_id) : "All sports")}</td><td class="p-2 text-[11px]">${esc(row.certification || "—")}</td><td class="p-2">${chip(row.status, row.status === "active" ? "green" : "slate")}</td><td class="p-2 text-[11px]">${esc(row.email || "")}${row.phone ? `<div class="text-slate-500">${esc(row.phone)}</div>` : ""}</td><td class="p-2">${isAd() ? `<button type="button" onclick="DepartmentOps.deleteOfficial('${esc(row.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button>` : "—"}</td></tr>`).join("") : `<tr><td colspan="6" class="p-6 text-center text-slate-500">No officials yet.</td></tr>`}
          </tbody></table>
        </div>
        <div class="mt-4 rounded-xl border border-slate-200 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3"><h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Assignments</h3><button type="button" onclick="DepartmentOps.exportOfficialPaySheet()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Export pay sheet</button></div>
          <div class="overflow-x-auto border border-slate-200 rounded-xl">
            <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Contest</th><th class="p-2">Official</th><th class="p-2">Role</th><th class="p-2">Status</th><th class="p-2">Pay</th><th class="p-2">Action</th></tr></thead><tbody class="divide-y divide-slate-200">
              ${D._state.officialAssignments.length ? D._state.officialAssignments.map(row => {
                const official = D._state.officials.find(item => String(item.id) === String(row.official_id));
                const game = (appState().games || []).find(item => String(item.id) === String(row.game_id));
                return `<tr><td class="p-2 text-[11px]">${game ? `${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent || "Opponent")}<div class="text-slate-500">${esc(fmtDate(game.date))}</div>` : "Contest removed"}</td><td class="p-2 font-bold">${esc(official?.name || "Official")}</td><td class="p-2 text-[11px]">${esc(row.role || "Referee")}</td><td class="p-2">${chip(row.status, row.status === "confirmed" || row.status === "completed" ? "green" : row.status === "declined" || row.status === "cancelled" ? "red" : "amber")}</td><td class="p-2 text-[11px]">${money(T.officialAssignmentTotal(row))}</td><td class="p-2">${isAd() ? `<div class="flex flex-wrap gap-1">${row.status === "requested" ? `<button type="button" onclick="DepartmentOps.setOfficialAssignmentStatus('${esc(row.id)}','confirmed')" class="text-[10px] font-bold text-emerald-700">Confirm</button><button type="button" onclick="DepartmentOps.setOfficialAssignmentStatus('${esc(row.id)}','declined')" class="text-[10px] font-bold text-rose-600">Decline</button>` : ""}${row.status === "confirmed" ? `<button type="button" onclick="DepartmentOps.setOfficialAssignmentStatus('${esc(row.id)}','completed')" class="text-[10px] font-bold text-sky-700">Complete</button>` : ""}<button type="button" onclick="DepartmentOps.deleteOfficialAssignment('${esc(row.id)}')" class="text-[10px] font-bold text-slate-500">Remove</button></div>` : "—"}</td></tr>`;
              }).join("") : `<tr><td colspan="6" class="p-6 text-center text-slate-500">No officials assigned yet.</td></tr>`}
            </tbody></table>
          </div>
        </div>
      `);
    } catch (error) {
      target.innerHTML = panel("Officials", "Assign referees and officials, confirm coverage, and export pay sheets.", `<p class="text-sm text-rose-700">Could not load officials: ${esc(error.message)}</p>`);
    }
  }

  D.saveOfficial = async function (event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can add officials.", "error");
    const form = event.target;
    const payload = {
      name: form.elements.name.value.trim().slice(0, 200),
      email: form.elements.email.value.trim().slice(0, 320),
      phone: form.elements.phone.value.trim().slice(0, 100),
      team_id: form.elements.team_id.value,
      certification: form.elements.certification.value.trim().slice(0, 200),
      status: form.elements.status.value,
      notes: form.elements.notes.value.trim().slice(0, 4000),
      created_by: session()?.id || null
    };
    if (!payload.name) return toast("Enter the official name.", "error");
    const { error } = await sb().from("csw_officials").insert(payload);
    if (error) return toast("Could not add the official: " + error.message, "error");
    toast("Official added.", "success");
    renderOfficials();
  };

  D.deleteOfficial = async function (id) {
    if (!isAd()) return;
    if (!(await confirmAction("Delete official?", "This also removes their assignments.", "Delete"))) return;
    const { error } = await sb().from("csw_officials").delete().eq("id", id);
    if (error) return toast("Could not delete the official: " + error.message, "error");
    renderOfficials();
  };

  D.saveOfficialAssignment = async function (event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can assign officials.", "error");
    const form = event.target;
    const game = (appState().games || []).find(item => String(item.id) === String(form.elements.game_id.value));
    if (!game) return toast("Choose a contest.", "error");
    const payload = {
      official_id: form.elements.official_id.value,
      game_id: game.id,
      team_id: game.teamId,
      role: form.elements.role.value.trim().slice(0, 80) || "Referee",
      status: "requested",
      fee_cents: T.toCents(form.elements.fee.value),
      mileage_cents: T.toCents(form.elements.mileage.value),
      notes: form.elements.notes.value.trim().slice(0, 2000),
      created_by: session()?.id || null
    };
    const { error } = await sb().from("csw_official_assignments").insert(payload);
    if (error) return toast("Could not assign the official: " + error.message, "error");
    toast("Official assigned.", "success");
    renderOfficials();
  };

  D.setOfficialAssignmentStatus = async function (id, status) {
    if (!isAd()) return;
    const { error } = await sb().from("csw_official_assignments").update({ status }).eq("id", id);
    if (error) return toast("Could not update the assignment: " + error.message, "error");
    renderOfficials();
  };

  D.deleteOfficialAssignment = async function (id) {
    if (!isAd()) return;
    if (!(await confirmAction("Remove assignment?", "Remove this official from the contest?", "Remove"))) return;
    const { error } = await sb().from("csw_official_assignments").delete().eq("id", id);
    if (error) return toast("Could not remove the assignment: " + error.message, "error");
    renderOfficials();
  };

  D.exportOfficialPaySheet = function () {
    const rows = [["Contest", "Date", "Sport", "Official", "Role", "Status", "Fee", "Mileage", "Total"]];
    D._state.officialAssignments.forEach(row => {
      const official = D._state.officials.find(item => String(item.id) === String(row.official_id));
      const game = (appState().games || []).find(item => String(item.id) === String(row.game_id));
      rows.push([
        game ? `${teamName(game.teamId)} vs ${game.opponent || "Opponent"}` : "Contest removed",
        game?.date || "",
        game ? teamName(game.teamId) : "",
        official?.name || "Official",
        row.role || "Referee",
        row.status,
        (Number(row.fee_cents || 0) / 100).toFixed(2),
        (Number(row.mileage_cents || 0) / 100).toFixed(2),
        (T.officialAssignmentTotal(row) / 100).toFixed(2)
      ]);
    });
    downloadCsv("christwood-official-pay-sheet.csv", rows);
    toast("Pay sheet downloaded.", "success");
  };

  async function renderBudget() {
    const target = targetFor("admin-panel-budget");
    if (!target || !sb()) return;
    target.innerHTML = panel("Budget & Purchasing", "Track budgets, purchase requests, reimbursements, and approvals. No payments are processed here.", `<p class="text-sm text-slate-500">Loading budgets...</p>`);
    try {
      const [budgets, entries] = await Promise.all([
        sb().from("csw_budgets").select("*").order("created_at", { ascending: false }).limit(200),
        sb().from("csw_budget_entries").select("*").order("entry_date", { ascending: false }).limit(500)
      ]);
      if (budgets.error) throw new Error(budgets.error.message);
      if (entries.error) throw new Error(entries.error.message);
      D._state.budgets = budgets.data || [];
      D._state.budgetEntries = entries.data || [];
      const totals = T.budgetTotals(D._state.budgetEntries);
      const totalBudget = D._state.budgets.reduce((total, row) => total + Number(row.amount_cents || 0), 0);
      const remaining = totalBudget - totals.committed;
      const manageableBudgets = D._state.budgets.filter(row => canManage(row.team_id));
      target.innerHTML = panel("Budget & Purchasing", "Track budgets, purchase requests, reimbursements, and approvals. No payments are processed here.", `
        <div class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900 mb-4"><strong>Record only:</strong> this portal does not process payments, cards, bank transfers, or reimbursements. Use it to track requests and approvals, then settle through the school office.</div>
        <div class="grid sm:grid-cols-4 gap-3 mb-4">
          <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-sky-800">${money(totalBudget)}</div><div class="text-[10px] font-bold uppercase text-slate-500">Total budget</div></div>
          <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${money(totals.committed)}</div><div class="text-[10px] font-bold uppercase text-slate-500">Approved + settled</div></div>
          <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-800">${money(totals.pending)}</div><div class="text-[10px] font-bold uppercase text-slate-500">Pending</div></div>
          <div class="rounded-xl bg-violet-50 border border-violet-200 p-3"><div class="text-2xl font-bold text-violet-800">${money(remaining)}</div><div class="text-[10px] font-bold uppercase text-slate-500">Remaining</div></div>
        </div>
        ${isAd() ? `<div class="rounded-xl border border-slate-200 p-4 mb-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Add budget</h3>
          <form onsubmit="DepartmentOps.saveBudget(event)" class="grid sm:grid-cols-4 gap-2 mt-3">
            <input name="name" required maxlength="200" placeholder="Budget name" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="team_id" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${teamOptions("", true)}</select>
            <input name="amount" type="number" min="0" step="0.01" placeholder="Amount ($)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="season" maxlength="80" placeholder="Season" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="academic_year" maxlength="40" placeholder="Academic year" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="notes" maxlength="4000" placeholder="Notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <button type="submit" class="sm:col-span-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Add budget</button>
          </form>
        </div>` : ""}
        <div class="overflow-x-auto border border-slate-200 rounded-xl mb-4">
          <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Budget</th><th class="p-2">Sport</th><th class="p-2">Season / year</th><th class="p-2">Amount</th><th class="p-2">Action</th></tr></thead><tbody class="divide-y divide-slate-200">
            ${D._state.budgets.length ? D._state.budgets.map(row => `<tr><td class="p-2 font-bold">${esc(row.name)}${row.notes ? `<div class="text-[10px] text-slate-500">${esc(row.notes)}</div>` : ""}</td><td class="p-2 text-[11px]">${esc(row.team_id ? teamName(row.team_id) : "All sports")}</td><td class="p-2 text-[11px]">${esc([row.season, row.academic_year].filter(Boolean).join(" · ") || "—")}</td><td class="p-2 font-bold">${money(row.amount_cents)}</td><td class="p-2">${isAd() ? `<button type="button" onclick="DepartmentOps.deleteBudget('${esc(row.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button>` : "—"}</td></tr>`).join("") : `<tr><td colspan="5" class="p-6 text-center text-slate-500">No budgets yet.</td></tr>`}
          </tbody></table>
        </div>
        <div class="rounded-xl border border-slate-200 p-4 mb-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">New request</h3>
          <form onsubmit="DepartmentOps.saveBudgetEntry(event)" class="grid sm:grid-cols-4 gap-2 mt-3">
            <select name="budget_id" required class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose budget</option>${manageableBudgets.map(row => `<option value="${esc(row.id)}">${esc(row.name)} · ${esc(row.team_id ? teamName(row.team_id) : "All sports")}</option>`).join("")}</select>
            <select name="entry_type" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="purchase">Purchase</option><option value="reimbursement">Reimbursement</option><option value="adjustment">Adjustment</option><option value="income">Income</option></select>
            <input name="amount" type="number" min="0" step="0.01" placeholder="Amount ($)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="description" required maxlength="300" placeholder="Description" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="vendor" maxlength="200" placeholder="Vendor" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="requested_by" maxlength="200" placeholder="Requested by" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="entry_date" type="date" value="${new Date().toISOString().slice(0, 10)}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="receipt_url" type="url" maxlength="2000" placeholder="Receipt link (optional)" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="notes" maxlength="2000" placeholder="Notes" class="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <button type="submit" class="sm:col-span-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Submit request</button>
          </form>
        </div>
        <div class="overflow-x-auto border border-slate-200 rounded-xl">
          <div class="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50"><h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Requests</h3><button type="button" onclick="DepartmentOps.exportBudgetCsv()" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[10px] font-bold text-slate-700">Export CSV</button></div>
          <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Date</th><th class="p-2">Budget</th><th class="p-2">Description</th><th class="p-2">Amount</th><th class="p-2">Status</th><th class="p-2">Action</th></tr></thead><tbody class="divide-y divide-slate-200">
            ${D._state.budgetEntries.length ? D._state.budgetEntries.map(row => {
              const budget = D._state.budgets.find(item => String(item.id) === String(row.budget_id));
              return `<tr><td class="p-2 text-[11px]">${esc(fmtDate(row.entry_date))}</td><td class="p-2 text-[11px]">${esc(budget?.name || "Budget")}</td><td class="p-2"><div class="font-bold">${esc(row.description)}</div><div class="text-[10px] text-slate-500">${esc(row.vendor || "")}${row.requested_by ? ` · ${esc(row.requested_by)}` : ""}${row.receipt_url ? ` · <a href="${esc(row.receipt_url)}" target="_blank" rel="noopener" class="text-sky-700 underline">receipt</a>` : ""}</div></td><td class="p-2 font-bold">${money(row.amount_cents)}</td><td class="p-2">${chip(row.status, row.status === "approved" || row.status === "settled" ? "green" : row.status === "rejected" || row.status === "cancelled" ? "red" : "amber")}</td><td class="p-2">${isAd() ? `<div class="flex flex-wrap gap-1">${row.status === "pending" ? `<button type="button" onclick="DepartmentOps.setBudgetEntryStatus('${esc(row.id)}','approved')" class="text-[10px] font-bold text-emerald-700">Approve</button><button type="button" onclick="DepartmentOps.setBudgetEntryStatus('${esc(row.id)}','rejected')" class="text-[10px] font-bold text-rose-600">Reject</button>` : ""}${row.status === "approved" ? `<button type="button" onclick="DepartmentOps.setBudgetEntryStatus('${esc(row.id)}','settled')" class="text-[10px] font-bold text-sky-700">Mark settled</button>` : ""}<button type="button" onclick="DepartmentOps.deleteBudgetEntry('${esc(row.id)}')" class="text-[10px] font-bold text-slate-500">Delete</button></div>` : "—"}</td></tr>`;
            }).join("") : `<tr><td colspan="6" class="p-6 text-center text-slate-500">No requests yet.</td></tr>`}
          </tbody></table>
        </div>
      `);
    } catch (error) {
      target.innerHTML = panel("Budget & Purchasing", "Track budgets, purchase requests, reimbursements, and approvals. No payments are processed here.", `<p class="text-sm text-rose-700">Could not load budgets: ${esc(error.message)}</p>`);
    }
  }

  D.saveBudget = async function (event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can add budgets.", "error");
    const form = event.target;
    const payload = {
      name: form.elements.name.value.trim().slice(0, 200),
      team_id: form.elements.team_id.value,
      season: form.elements.season.value.trim().slice(0, 80),
      academic_year: form.elements.academic_year.value.trim().slice(0, 40),
      amount_cents: T.toCents(form.elements.amount.value),
      notes: form.elements.notes.value.trim().slice(0, 4000),
      created_by: session()?.id || null
    };
    if (!payload.name) return toast("Enter a budget name.", "error");
    const { error } = await sb().from("csw_budgets").insert(payload);
    if (error) return toast("Could not add the budget: " + error.message, "error");
    toast("Budget added.", "success");
    renderBudget();
  };

  D.deleteBudget = async function (id) {
    if (!isAd()) return;
    if (!(await confirmAction("Delete budget?", "This also deletes its requests.", "Delete"))) return;
    const { error } = await sb().from("csw_budgets").delete().eq("id", id);
    if (error) return toast("Could not delete the budget: " + error.message, "error");
    renderBudget();
  };

  D.saveBudgetEntry = async function (event) {
    event.preventDefault();
    const form = event.target;
    const budget = D._state.budgets.find(row => String(row.id) === String(form.elements.budget_id.value));
    if (!budget) return toast("Choose a budget.", "error");
    if (!canManage(budget.team_id)) return toast("That budget is outside your programs.", "error");
    const payload = {
      budget_id: budget.id,
      team_id: budget.team_id,
      entry_type: form.elements.entry_type.value,
      description: form.elements.description.value.trim().slice(0, 300),
      amount_cents: T.toCents(form.elements.amount.value),
      status: "pending",
      vendor: form.elements.vendor.value.trim().slice(0, 200),
      requested_by: form.elements.requested_by.value.trim().slice(0, 200),
      entry_date: form.elements.entry_date.value || new Date().toISOString().slice(0, 10),
      receipt_url: form.elements.receipt_url.value.trim().slice(0, 2000),
      notes: form.elements.notes.value.trim().slice(0, 2000),
      created_by: session()?.id || null
    };
    if (!payload.description) return toast("Enter a description.", "error");
    const { error } = await sb().from("csw_budget_entries").insert(payload);
    if (error) return toast("Could not submit the request: " + error.message, "error");
    toast("Request submitted for approval.", "success");
    renderBudget();
  };

  D.setBudgetEntryStatus = async function (id, status) {
    if (!isAd()) return;
    const patch = { status, approved_by: session()?.id || null, approved_at: status === "approved" ? new Date().toISOString() : null };
    if (status === "settled") patch.settled_at = new Date().toISOString();
    const { error } = await sb().from("csw_budget_entries").update(patch).eq("id", id);
    if (error) return toast("Could not update the request: " + error.message, "error");
    renderBudget();
  };

  D.deleteBudgetEntry = async function (id) {
    if (!isAd()) return;
    if (!(await confirmAction("Delete request?", "Remove this budget request?", "Delete"))) return;
    const { error } = await sb().from("csw_budget_entries").delete().eq("id", id);
    if (error) return toast("Could not delete the request: " + error.message, "error");
    renderBudget();
  };

  D.exportBudgetCsv = function () {
    const rows = [["Date", "Budget", "Sport", "Type", "Description", "Vendor", "Requested by", "Amount", "Status", "Receipt"]];
    D._state.budgetEntries.forEach(row => {
      const budget = D._state.budgets.find(item => String(item.id) === String(row.budget_id));
      rows.push([row.entry_date, budget?.name || "", row.team_id ? teamName(row.team_id) : "", row.entry_type, row.description, row.vendor, row.requested_by, (Number(row.amount_cents || 0) / 100).toFixed(2), row.status, row.receipt_url]);
    });
    downloadCsv("christwood-budget-requests.csv", rows);
    toast("Budget CSV downloaded.", "success");
  };

  async function renderCertifications() {
    const target = targetFor("admin-panel-certifications");
    if (!target || !sb()) return;
    target.innerHTML = panel("Coach Certifications", "Track CPR, first aid, background checks, coaching licenses, and expiry dates.", `<p class="text-sm text-slate-500">Loading certifications...</p>`);
    try {
      const [staff, certifications] = await Promise.all([loadStaff(), sb().from("csw_staff_certifications").select("*").order("expires_on", { ascending: true }).limit(500)]);
      if (certifications.error) throw new Error(certifications.error.message);
      D._state.certifications = certifications.data || [];
      const states = D._state.certifications.map(row => T.certificationState(row));
      const counts = {
        current: states.filter(state => state === "current").length,
        expiring: states.filter(state => state === "expiring").length,
        expired: states.filter(state => state === "expired").length,
        pending: states.filter(state => state === "pending").length
      };
      target.innerHTML = panel("Coach Certifications", "Track CPR, first aid, background checks, coaching licenses, and expiry dates.", `
        <div class="grid sm:grid-cols-4 gap-3 mb-4">
          <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${counts.current}</div><div class="text-[10px] font-bold uppercase text-slate-500">Current</div></div>
          <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-800">${counts.expiring}</div><div class="text-[10px] font-bold uppercase text-slate-500">Expiring in 60 days</div></div>
          <div class="rounded-xl bg-rose-50 border border-rose-200 p-3"><div class="text-2xl font-bold text-rose-800">${counts.expired}</div><div class="text-[10px] font-bold uppercase text-slate-500">Expired</div></div>
          <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-sky-800">${counts.pending}</div><div class="text-[10px] font-bold uppercase text-slate-500">Pending</div></div>
        </div>
        ${isAd() ? `<div class="rounded-xl border border-slate-200 p-4 mb-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Add certification</h3>
          <form onsubmit="DepartmentOps.saveCertification(event)" class="grid sm:grid-cols-4 gap-2 mt-3">
            <select name="profile_id" required class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose staff member</option>${staffOptions()}</select>
            <select name="certification_type" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="cpr">CPR</option><option value="first_aid">First aid</option><option value="background_check">Background check</option><option value="coaching_license">Coaching license</option><option value="concussion">Concussion training</option><option value="other">Other</option></select>
            <input name="issuer" maxlength="200" placeholder="Issuer" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="certificate_number" maxlength="120" placeholder="Certificate number (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="issued_on" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="expires_on" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="current">Current</option><option value="pending">Pending</option><option value="expired">Expired</option><option value="waived">Waived</option></select>
            <label class="sm:col-span-2 text-[10px] font-bold uppercase text-slate-600">Certificate file (optional)
              <input name="certificate_file" type="file" accept=".pdf,image/jpeg,image/png,image/webp" class="mt-1 block w-full text-[11px] font-normal normal-case text-slate-600" />
            </label>
            <input name="document_url" type="url" maxlength="2000" placeholder="Or paste a document link (optional)" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="notes" maxlength="2000" placeholder="Notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <p class="sm:col-span-4 text-[10px] text-slate-500">Certificate number is optional. Upload a PDF or image, or paste a document link. Files are private to the Athletic Director and the staff member.</p>
            <button type="submit" class="sm:col-span-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Add certification</button>
          </form>
        </div>` : ""}
        <div class="overflow-x-auto border border-slate-200 rounded-xl">
          <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Staff</th><th class="p-2">Certification</th><th class="p-2">Issuer</th><th class="p-2">Certificate</th><th class="p-2">Issued</th><th class="p-2">Expires</th><th class="p-2">Status</th><th class="p-2">Action</th></tr></thead><tbody class="divide-y divide-slate-200">
            ${D._state.certifications.length ? D._state.certifications.map(row => {
              const person = (D._staff || []).find(item => String(item.id) === String(row.profile_id));
              const state = T.certificationState(row);
              const hasFile = Boolean(row.certificate_path || row.document_url);
              return `<tr><td class="p-2"><div class="font-bold">${esc(person?.full_name || person?.email || "Staff")}</div><div class="text-[10px] text-slate-500">${esc(person?.role || "")}</div></td><td class="p-2 text-[11px]">${esc(String(row.certification_type || "").replace(/_/g, " "))}</td><td class="p-2 text-[11px]">${esc(row.issuer || "—")}</td><td class="p-2 text-[11px]"><div>${esc(row.certificate_number || "No number")}</div>${hasFile ? `<button type="button" onclick="DepartmentOps.openCertificationDocument('${esc(row.id)}')" class="text-[10px] font-bold text-sky-700">View file</button>` : `<span class="text-[10px] text-slate-400">No file</span>`}</td><td class="p-2 text-[11px]">${esc(fmtDate(row.issued_on))}</td><td class="p-2 text-[11px]">${esc(fmtDate(row.expires_on))}</td><td class="p-2">${chip(T.certificationLabel(state), state === "current" ? "green" : state === "expiring" || state === "pending" ? "amber" : state === "waived" ? "slate" : "red")}</td><td class="p-2">${isAd() ? `<button type="button" onclick="DepartmentOps.deleteCertification('${esc(row.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button>` : "—"}</td></tr>`;
            }).join("") : `<tr><td colspan="8" class="p-6 text-center text-slate-500">No certifications recorded yet.</td></tr>`}
          </tbody></table>
        </div>
      `);
    } catch (error) {
      target.innerHTML = panel("Coach Certifications", "Track CPR, first aid, background checks, coaching licenses, and expiry dates.", `<p class="text-sm text-rose-700">Could not load certifications: ${esc(error.message)}</p>`);
    }
  }

  D.saveCertification = async function (event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can add certifications.", "error");
    const form = event.target;
    const payload = {
      profile_id: form.elements.profile_id.value,
      certification_type: form.elements.certification_type.value,
      issuer: form.elements.issuer.value.trim().slice(0, 200),
      certificate_number: form.elements.certificate_number.value.trim().slice(0, 120),
      issued_on: form.elements.issued_on.value || null,
      expires_on: form.elements.expires_on.value || null,
      status: form.elements.status.value,
      document_url: form.elements.document_url.value.trim().slice(0, 2000),
      notes: form.elements.notes.value.trim().slice(0, 2000),
      certificate_path: "",
      certificate_file_name: "",
      certificate_mime: "",
      created_by: session()?.id || null
    };
    if (!payload.profile_id) return toast("Choose a staff member.", "error");

    const file = form.elements.certificate_file?.files?.[0] || null;
    if (file) {
      const allowed = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
      if (!allowed.includes(file.type)) return toast("Upload a PDF, JPEG, PNG, or WebP certificate.", "error");
      if (file.size > 10 * 1024 * 1024) return toast("Choose a certificate file smaller than 10 MB.", "error");
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "certificate";
      const path = `${payload.profile_id}/${Date.now()}-${safeName}`;
      const upload = await sb().storage.from("coach-certificates").upload(path, file, {
        contentType: file.type,
        upsert: false
      });
      if (upload.error) return toast("Could not upload the certificate: " + upload.error.message, "error");
      payload.certificate_path = path;
      payload.certificate_file_name = file.name.slice(0, 255);
      payload.certificate_mime = file.type;
    }

    const { error } = await sb().from("csw_staff_certifications").insert(payload);
    if (error) {
      if (payload.certificate_path) await sb().storage.from("coach-certificates").remove([payload.certificate_path]);
      return toast("Could not add the certification: " + error.message, "error");
    }
    toast("Certification added.", "success");
    renderCertifications();
  };

  D.openCertificationDocument = async function (id) {
    const row = D._state.certifications.find(item => String(item.id) === String(id));
    if (!row) return;
    if (row.certificate_path) {
      const { data, error } = await sb().storage.from("coach-certificates").createSignedUrl(row.certificate_path, 300);
      if (error || !data?.signedUrl) return toast("Could not open the certificate: " + (error?.message || "permission denied."), "error");
      window.open(data.signedUrl, "_blank", "noopener");
      return;
    }
    if (row.document_url) window.open(row.document_url, "_blank", "noopener");
  };

  D.deleteCertification = async function (id) {
    if (!isAd()) return;
    if (!(await confirmAction("Delete certification?", "Remove this certification record?", "Delete"))) return;
    const row = D._state.certifications.find(item => String(item.id) === String(id));
    const { error } = await sb().from("csw_staff_certifications").delete().eq("id", id);
    if (error) return toast("Could not delete the certification: " + error.message, "error");
    if (row?.certificate_path) await sb().storage.from("coach-certificates").remove([row.certificate_path]);
    renderCertifications();
  };

  async function renderRecruiting() {
    const target = targetFor("admin-panel-recruiting");
    if (!target || !sb()) return;
    target.innerHTML = panel("Recruiting", "Build college-recruiting profiles, checklists, and coach contact logs.", `<p class="text-sm text-slate-500">Loading recruiting records...</p>`);
    try {
      const [profiles, checklist, contacts, schoolSettings, accessRows, recruiterRows] = await Promise.all([
        sb().from("csw_recruiting_profiles").select("*").order("graduation_year", { ascending: false }).limit(300),
        sb().from("csw_recruiting_checklist").select("*").order("sort_order", { ascending: true }).limit(1000),
        sb().from("csw_recruiting_contacts").select("*").order("contact_date", { ascending: false }).limit(500),
        sb().from("csw_school_settings").select("recruiting_default_visibility").eq("id", "primary").maybeSingle(),
        isAd() ? sb().from("csw_recruiting_access").select("id,user_id,student_email") : Promise.resolve({ data: [] }),
        isAd() ? sb().from("csw_profiles").select("id,full_name,email,recruiter_access").eq("recruiter_access", true) : Promise.resolve({ data: [] })
      ]);
      if (profiles.error) throw new Error(profiles.error.message);
      if (checklist.error) throw new Error(checklist.error.message);
      if (contacts.error) throw new Error(contacts.error.message);
      D._state.recruitingProfiles = profiles.data || [];
      D._state.recruitingChecklist = checklist.data || [];
      D._state.recruitingContacts = contacts.data || [];
      D._state.recruitingDefaultVisibility = ["admins", "staff", "student", "recruiters", "all"].includes(schoolSettings.data?.recruiting_default_visibility)
        ? schoolSettings.data.recruiting_default_visibility
        : "staff";
      D._state.recruitingAccess = accessRows.data || [];
      D._state.recruitingRecruiters = recruiterRows.data || [];
      const requested = D._state.selectedRecruitingProfile;
      const selected = requested === "new"
        ? null
        : (D._state.recruitingProfiles.find(row => String(row.id) === String(requested)) || D._state.recruitingProfiles[0]);
      if (requested !== "new") D._state.selectedRecruitingProfile = selected?.id || "";
      const progress = selected ? T.recruitingChecklistProgress(D._state.recruitingChecklist.filter(row => String(row.profile_id) === String(selected.id))) : { done: 0, total: 0, percent: 0 };
      const students = studentOptions();
      const canEdit = canEditRecruiting();
      const selectedVisibility = selected?.visibility || D._state.recruitingDefaultVisibility;
      const selectedRecruiterAccess = selected
        ? D._state.recruitingAccess.filter(row => String(row.student_email || "").toLowerCase() === String(selected.student_email || "").toLowerCase())
        : [];
      target.innerHTML = panel("Recruiting", canEdit ? "Build college-recruiting profiles, checklists, and coach contact logs." : "Read-only profiles shared with your recruiter account.", `
        <div class="grid sm:grid-cols-4 gap-3 mb-4">
          <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-sky-800">${D._state.recruitingProfiles.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Profiles</div></div>
          <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${D._state.recruitingContacts.filter(row => row.status === "offer").length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Offers</div></div>
          <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-800">${D._state.recruitingContacts.filter(row => row.status === "interested").length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Interested</div></div>
          <div class="rounded-xl bg-violet-50 border border-violet-200 p-3"><div class="text-2xl font-bold text-violet-800">${progress.percent}%</div><div class="text-[10px] font-bold uppercase text-slate-500">Selected checklist</div></div>
        </div>
        ${!canEdit ? `<div class="rounded-xl border border-sky-200 bg-sky-50 p-3 mb-4 text-xs font-semibold text-sky-900">Read-only college recruiter view. You can see only the student profiles shared with your account.</div>` : ""}
        ${canEdit ? `<div class="rounded-xl border border-slate-200 p-4 mb-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">${selected ? "Update profile" : "Add profile"}</h3>
            ${selected ? `<button type="button" onclick="DepartmentOps.clearRecruitingProfile()" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">New profile</button>` : ""}
          </div>
          <form data-autosave="off" onsubmit="DepartmentOps.saveRecruitingProfile(event)" class="grid sm:grid-cols-4 gap-2 mt-3">
            <select name="student_email" required class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose athlete</option>${students.map(row => `<option value="${esc(row.email)}" ${selected && String(selected.student_email || "").toLowerCase() === row.email ? "selected" : ""}>${esc(row.name)}${row.grade ? ` · Grade ${esc(row.grade)}` : ""}</option>`).join("")}</select>
            <select name="team_id" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${teamOptions(selected?.team_id || "", true)}</select>
            <input name="graduation_year" type="number" min="2000" max="2100" value="${esc(selected?.graduation_year ?? "")}" placeholder="Graduation year" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="gpa" type="number" min="0" max="10" step="0.01" value="${esc(selected?.gpa ?? "")}" placeholder="GPA" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="sat" type="number" min="400" max="1600" value="${esc(selected?.sat ?? "")}" placeholder="SAT" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="act" type="number" min="1" max="36" value="${esc(selected?.act ?? "")}" placeholder="ACT" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="eligibility_center" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${[["none", "No eligibility center"], ["ncaa", "NCAA"], ["naia", "NAIA"]].map(([value, label]) => `<option value="${value}" ${String(selected?.eligibility_center || "none") === value ? "selected" : ""}>${label}</option>`).join("")}</select>
            <select name="visibility" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${RECRUITING_VISIBILITY.map(([value, label]) => `<option value="${value}" ${selectedVisibility === value ? "selected" : ""}>${label}</option>`).join("")}</select>
            <input name="ncaa_id" maxlength="80" value="${esc(selected?.ncaa_id || "")}" placeholder="NCAA / NAIA ID" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="profile_url" type="url" maxlength="2000" value="${esc(selected?.profile_url || "")}" placeholder="Profile URL" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="highlight_url" type="url" maxlength="2000" value="${esc(selected?.highlight_url || "")}" placeholder="Highlight video URL" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="transcript_url" type="url" maxlength="2000" value="${esc(selected?.transcript_url || "")}" placeholder="Transcript link" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="profile_status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${[["active", "Active"], ["paused", "Paused"], ["committed", "Committed"], ["closed", "Closed"]].map(([value, label]) => `<option value="${value}" ${String(selected?.status || "active") === value ? "selected" : ""}>${label}</option>`).join("")}</select>
            <input name="target_schools" maxlength="2000" value="${esc(selected?.target_schools || "")}" placeholder="Target schools (comma separated)" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <textarea name="notes" rows="2" maxlength="4000" placeholder="Notes" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs">${esc(selected?.notes || "")}</textarea>
            <button type="submit" class="sm:col-span-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">${selected ? "Update profile" : "Save profile"}</button>
          </form>
        </div>` : ""}
        ${isAd() && selected ? `<div class="rounded-xl border border-slate-200 p-4 mb-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Recruiter access</h3>
          <p class="text-xs text-slate-500 mt-1">Choose which Recruiter / College Coach accounts can see this student. Recruiters are read-only and see only the students you share.</p>
          <div class="mt-3 grid sm:grid-cols-2 gap-2">
            ${D._state.recruitingRecruiters.length ? D._state.recruitingRecruiters.map(recruiter => {
              const checked = selectedRecruiterAccess.some(row => String(row.user_id) === String(recruiter.id));
              return `<label class="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs font-semibold text-slate-700"><input type="checkbox" ${checked ? "checked" : ""} onchange="DepartmentOps.toggleRecruitingAccess('${esc(selected.student_email)}', '${esc(recruiter.id)}', this.checked)" class="mt-0.5 rounded" /><span>${esc(recruiter.full_name || recruiter.email)}<small class="block text-[10px] font-normal text-slate-500">${esc(recruiter.email)}</small></span></label>`;
            }).join("") : `<p class="text-xs text-slate-500">Create a Recruiter / College Coach account in Staff Accounts to share recruiting profiles.</p>`}
          </div>
          ${!["recruiters", "all"].includes(selectedVisibility) ? `<p class="mt-2 text-[11px] font-semibold text-amber-700">This profile is set to ${esc(visibilityLabel(selectedVisibility))}. Assigned recruiters will not see it until visibility includes recruiters.</p>` : ""}
        </div>` : ""}
        <div class="overflow-x-auto border border-slate-200 rounded-xl mb-4">
          <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Athlete</th><th class="p-2">Sport</th><th class="p-2">Class</th><th class="p-2">GPA / tests</th><th class="p-2">Eligibility</th><th class="p-2">Visible to</th><th class="p-2">Status</th><th class="p-2">Action</th></tr></thead><tbody class="divide-y divide-slate-200">
            ${D._state.recruitingProfiles.length ? D._state.recruitingProfiles.map(row => `<tr class="${String(row.id) === String(D._state.selectedRecruitingProfile) ? "bg-sky-50" : ""}"><td class="p-2"><div class="font-bold">${esc(row.student_name || row.student_email)}</div><div class="text-[10px] text-slate-500">${esc(row.student_email)}</div></td><td class="p-2 text-[11px]">${esc(row.team_id ? teamName(row.team_id) : "—")}</td><td class="p-2 text-[11px]">${esc(row.graduation_year || "—")}</td><td class="p-2 text-[11px]">${row.gpa != null ? `GPA ${esc(row.gpa)}` : "GPA —"}${row.sat ? ` · SAT ${esc(row.sat)}` : ""}${row.act ? ` · ACT ${esc(row.act)}` : ""}</td><td class="p-2 text-[11px]">${esc(String(row.eligibility_center || "none").toUpperCase())}</td><td class="p-2">${chip(visibilityLabel(row.visibility), visibilityTone(row.visibility))}</td><td class="p-2">${chip(row.status, row.status === "committed" ? "green" : row.status === "paused" ? "amber" : row.status === "closed" ? "red" : "sky")}</td><td class="p-2"><div class="flex flex-wrap gap-1"><button type="button" onclick="DepartmentOps.selectRecruitingProfile('${esc(row.id)}')" class="text-[10px] font-bold text-sky-700">Open</button>${canEdit ? `<button type="button" onclick="DepartmentOps.deleteRecruitingProfile('${esc(row.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button>` : ""}</div></td></tr>`).join("") : `<tr><td colspan="8" class="p-6 text-center text-slate-500">No recruiting profiles yet.</td></tr>`}
          </tbody></table>
        </div>
        ${selected ? `<div class="grid lg:grid-cols-2 gap-4">
          <div class="rounded-xl border border-slate-200 p-4">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">${esc(selected.student_name || selected.student_email)} checklist</h3>
            ${canEdit ? `<form onsubmit="DepartmentOps.addRecruitingChecklist(event)" class="flex flex-wrap gap-2 mt-3"><input type="hidden" name="profile_id" value="${esc(selected.id)}" /><input name="item" required maxlength="240" placeholder="Checklist item" class="min-w-0 flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs" /><input name="due_date" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" /><button type="submit" class="px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Add</button></form>` : ""}
            <div class="mt-3 space-y-2">${D._state.recruitingChecklist.filter(row => String(row.profile_id) === String(selected.id)).map(row => `<div class="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-xs"><input type="checkbox" ${row.completed ? "checked" : ""} ${canEdit ? `onchange="DepartmentOps.toggleRecruitingChecklist('${esc(row.id)}', this.checked)"` : "disabled"} class="mt-0.5 rounded" /><div class="min-w-0 flex-1"><div class="${row.completed ? "line-through text-slate-400" : "font-semibold text-slate-800"}">${esc(row.item)}</div><div class="text-[10px] text-slate-500">${row.due_date ? `Due ${esc(fmtDate(row.due_date))}` : "No due date"}</div></div>${canEdit ? `<button type="button" onclick="DepartmentOps.deleteRecruitingChecklist('${esc(row.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button>` : ""}</div>`).join("") || `<p class="text-xs text-slate-500">No checklist items yet.</p>`}</div>
          </div>
          <div class="rounded-xl border border-slate-200 p-4">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">College contacts</h3>
            ${canEdit ? `<form onsubmit="DepartmentOps.addRecruitingContact(event)" class="grid grid-cols-2 gap-2 mt-3"><input type="hidden" name="profile_id" value="${esc(selected.id)}" /><input name="school_name" required maxlength="240" placeholder="School" class="col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" /><input name="coach_name" maxlength="200" placeholder="Coach" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" /><input name="email" type="email" maxlength="320" placeholder="Email" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" /><input name="phone" maxlength="100" placeholder="Phone" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" /><input name="contact_date" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" /><select name="status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="planned">Planned</option><option value="contacted">Contacted</option><option value="interested">Interested</option><option value="offer">Offer</option><option value="declined">Declined</option></select><input name="notes" maxlength="2000" placeholder="Notes" class="col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" /><button type="submit" class="col-span-2 px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Add contact</button></form>` : ""}
            <div class="mt-3 space-y-2">${D._state.recruitingContacts.filter(row => String(row.profile_id) === String(selected.id)).map(row => `<div class="rounded-lg border border-slate-200 p-2 text-xs"><div class="flex items-start justify-between gap-2"><div><div class="font-bold">${esc(row.school_name)}</div><div class="text-[10px] text-slate-500">${esc(row.coach_name || "")}${row.email ? ` · ${esc(row.email)}` : ""}${row.contact_date ? ` · ${esc(fmtDate(row.contact_date))}` : ""}</div></div>${chip(row.status, row.status === "offer" ? "green" : row.status === "interested" ? "sky" : row.status === "declined" ? "red" : "slate")}</div>${row.notes ? `<div class="text-[10px] text-slate-500 mt-1">${esc(row.notes)}</div>` : ""}${canEdit ? `<button type="button" onclick="DepartmentOps.deleteRecruitingContact('${esc(row.id)}')" class="mt-1 text-[10px] font-bold text-rose-600">Delete</button>` : ""}</div>`).join("") || `<p class="text-xs text-slate-500">No contacts logged yet.</p>`}</div>
          </div>
        </div>` : ""}
      `);
    } catch (error) {
      target.innerHTML = panel("Recruiting", "Build college-recruiting profiles, checklists, and coach contact logs.", `<p class="text-sm text-rose-700">Could not load recruiting records: ${esc(error.message)}</p>`);
    }
  }

  D.saveRecruitingProfile = async function (event) {
    event.preventDefault();
    if (!canEditRecruiting()) return toast("Recruiter accounts have read-only recruiting access.", "error");
    const form = event.target;
    const email = form.elements.student_email.value.trim().toLowerCase();
    const student = studentOptions().find(row => row.email === email);
    if (!email || !student) return toast("Choose an athlete.", "error");
    const payload = {
      student_email: email,
      student_name: student.name || email,
      team_id: form.elements.team_id.value || student.teamId || "",
      graduation_year: form.elements.graduation_year.value ? Number(form.elements.graduation_year.value) : null,
      gpa: form.elements.gpa.value ? Number(form.elements.gpa.value) : null,
      sat: form.elements.sat.value ? Number(form.elements.sat.value) : null,
      act: form.elements.act.value ? Number(form.elements.act.value) : null,
      eligibility_center: form.elements.eligibility_center.value,
      ncaa_id: form.elements.ncaa_id.value.trim().slice(0, 80),
      profile_url: form.elements.profile_url.value.trim().slice(0, 2000),
      highlight_url: form.elements.highlight_url.value.trim().slice(0, 2000),
      transcript_url: form.elements.transcript_url.value.trim().slice(0, 2000),
      target_schools: form.elements.target_schools.value.trim().slice(0, 2000),
      notes: form.elements.notes.value.trim().slice(0, 4000),
      status: form.elements.profile_status.value,
      visibility: ["admins", "staff", "student", "recruiters", "all"].includes(form.elements.visibility.value) ? form.elements.visibility.value : "staff",
      created_by: session()?.id || null
    };
    let { data, error } = await sb().from("csw_recruiting_profiles").upsert(payload, { onConflict: "student_email" }).select("id").single();
    if (error && /visibility/.test(error.message || "")) {
      const legacyPayload = { ...payload };
      delete legacyPayload.visibility;
      ({ data, error } = await sb().from("csw_recruiting_profiles").upsert(legacyPayload, { onConflict: "student_email" }).select("id").single());
    }
    if (error) return toast("Could not save the recruiting profile: " + error.message, "error");
    if (data?.id) D._state.selectedRecruitingProfile = data.id;
    toast("Recruiting profile saved.", "success");
    renderRecruiting();
  };

  D.selectRecruitingProfile = function (id) {
    D._state.selectedRecruitingProfile = id;
    renderRecruiting();
  };

  D.clearRecruitingProfile = function () {
    D._state.selectedRecruitingProfile = "new";
    renderRecruiting();
  };

  D.deleteRecruitingProfile = async function (id) {
    if (!canEditRecruiting()) return toast("Recruiter accounts have read-only recruiting access.", "error");
    if (!(await confirmAction("Delete recruiting profile?", "This also removes checklist items and contacts.", "Delete"))) return;
    const { error } = await sb().from("csw_recruiting_profiles").delete().eq("id", id);
    if (error) return toast("Could not delete the profile: " + error.message, "error");
    D._state.selectedRecruitingProfile = "";
    renderRecruiting();
  };

  D.addRecruitingChecklist = async function (event) {
    event.preventDefault();
    if (!canEditRecruiting()) return toast("Recruiter accounts have read-only recruiting access.", "error");
    const form = event.target;
    const payload = {
      profile_id: form.elements.profile_id.value,
      item: form.elements.item.value.trim().slice(0, 240),
      due_date: form.elements.due_date.value || null
    };
    if (!payload.item) return toast("Enter a checklist item.", "error");
    const { error } = await sb().from("csw_recruiting_checklist").insert(payload);
    if (error) return toast("Could not add the checklist item: " + error.message, "error");
    renderRecruiting();
  };

  D.toggleRecruitingChecklist = async function (id, completed) {
    if (!canEditRecruiting()) return toast("Recruiter accounts have read-only recruiting access.", "error");
    const { error } = await sb().from("csw_recruiting_checklist").update({ completed: Boolean(completed) }).eq("id", id);
    if (error) return toast("Could not update the checklist: " + error.message, "error");
    renderRecruiting();
  };

  D.deleteRecruitingChecklist = async function (id) {
    if (!canEditRecruiting()) return toast("Recruiter accounts have read-only recruiting access.", "error");
    const { error } = await sb().from("csw_recruiting_checklist").delete().eq("id", id);
    if (error) return toast("Could not delete the checklist item: " + error.message, "error");
    renderRecruiting();
  };

  D.addRecruitingContact = async function (event) {
    event.preventDefault();
    if (!canEditRecruiting()) return toast("Recruiter accounts have read-only recruiting access.", "error");
    const form = event.target;
    const payload = {
      profile_id: form.elements.profile_id.value,
      school_name: form.elements.school_name.value.trim().slice(0, 240),
      coach_name: form.elements.coach_name.value.trim().slice(0, 200),
      email: form.elements.email.value.trim().slice(0, 320),
      phone: form.elements.phone.value.trim().slice(0, 100),
      contact_date: form.elements.contact_date.value || null,
      status: form.elements.status.value,
      notes: form.elements.notes.value.trim().slice(0, 2000)
    };
    if (!payload.school_name) return toast("Enter the school name.", "error");
    const { error } = await sb().from("csw_recruiting_contacts").insert(payload);
    if (error) return toast("Could not add the contact: " + error.message, "error");
    renderRecruiting();
  };

  D.deleteRecruitingContact = async function (id) {
    if (!canEditRecruiting()) return toast("Recruiter accounts have read-only recruiting access.", "error");
    const { error } = await sb().from("csw_recruiting_contacts").delete().eq("id", id);
    if (error) return toast("Could not delete the contact: " + error.message, "error");
    renderRecruiting();
  };

  D.toggleRecruitingAccess = async function (studentEmail, userId, granted) {
    if (!isAd()) return toast("Only an Athletic Director can manage recruiter access.", "error");
    if (!studentEmail || !userId) return;
    const email = String(studentEmail).trim().toLowerCase();
    if (granted) {
      const { error } = await sb().from("csw_recruiting_access").upsert({
        user_id: userId,
        student_email: email,
        created_by: session()?.id || null
      }, { onConflict: "user_id,student_email" });
      if (error) return toast("Could not share this profile: " + error.message, "error");
    } else {
      const { error } = await sb().from("csw_recruiting_access").delete().eq("user_id", userId).eq("student_email", email);
      if (error) return toast("Could not remove recruiter access: " + error.message, "error");
    }
    toast(granted ? "Recruiter access granted." : "Recruiter access removed.", granted ? "success" : "info");
    renderRecruiting();
  };

  async function renderFilm() {
    const target = targetFor("admin-panel-film");
    if (!target || !sb()) return;
    target.innerHTML = panel("Film Room", "Link game film, tag clips by timestamp, and share review notes with staff.", `<p class="text-sm text-slate-500">Loading film sessions...</p>`);
    try {
      const [sessions, clips] = await Promise.all([
        sb().from("csw_film_sessions").select("*").order("film_date", { ascending: false }).limit(200),
        sb().from("csw_film_clips").select("*").order("timestamp_seconds", { ascending: true }).limit(1000)
      ]);
      if (sessions.error) throw new Error(sessions.error.message);
      if (clips.error) throw new Error(clips.error.message);
      D._state.filmSessions = sessions.data || [];
      D._state.filmClips = clips.data || [];
      const selected = D._state.filmSessions.find(row => String(row.id) === String(D._state.selectedFilmSession)) || D._state.filmSessions[0];
      D._state.selectedFilmSession = selected?.id || "";
      target.innerHTML = panel("Film Room", "Link game film, tag clips by timestamp, and share review notes with staff.", `
        <div class="grid sm:grid-cols-3 gap-3 mb-4">
          <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-sky-800">${D._state.filmSessions.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Film sessions</div></div>
          <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${D._state.filmClips.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Tagged clips</div></div>
          <div class="rounded-xl bg-violet-50 border border-violet-200 p-3"><div class="text-2xl font-bold text-violet-800">${D._state.filmSessions.filter(row => row.visibility === "team").length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Team-visible sessions</div></div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4 mb-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Add film session</h3>
          <form onsubmit="DepartmentOps.saveFilmSession(event)" class="grid sm:grid-cols-4 gap-2 mt-3">
            <select name="team_id" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${teamOptions()}</select>
            <select name="game_id" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">No linked contest</option>${gameOptions()}</select>
            <input name="title" required maxlength="240" placeholder="Session title" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="film_date" type="date" value="${new Date().toISOString().slice(0, 10)}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="video_url" type="url" maxlength="2000" placeholder="Video URL (YouTube, Vimeo, Hudl, Drive)" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="visibility" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="staff">Staff only</option><option value="team">Team</option><option value="public">Public link</option></select>
            <textarea name="notes" rows="2" maxlength="4000" placeholder="Review notes" class="sm:col-span-4 px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
            <button type="submit" class="sm:col-span-4 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Add film session</button>
          </form>
        </div>
        <div class="overflow-x-auto border border-slate-200 rounded-xl mb-4">
          <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Session</th><th class="p-2">Sport</th><th class="p-2">Date</th><th class="p-2">Visibility</th><th class="p-2">Clips</th><th class="p-2">Action</th></tr></thead><tbody class="divide-y divide-slate-200">
            ${D._state.filmSessions.length ? D._state.filmSessions.map(row => `<tr class="${String(row.id) === String(D._state.selectedFilmSession) ? "bg-sky-50" : ""}"><td class="p-2"><div class="font-bold">${esc(row.title)}</div>${row.video_url ? `<a href="${esc(T.normalizeExternalUrl(row.video_url) || "#")}" target="_blank" rel="noopener" class="text-[10px] text-sky-700 underline">Open film</a>` : ""}</td><td class="p-2 text-[11px]">${esc(teamName(row.team_id))}</td><td class="p-2 text-[11px]">${esc(fmtDate(row.film_date))}</td><td class="p-2">${chip(row.visibility, row.visibility === "public" ? "green" : row.visibility === "team" ? "sky" : "slate")}</td><td class="p-2 text-[11px]">${D._state.filmClips.filter(clip => String(clip.session_id) === String(row.id)).length}</td><td class="p-2"><div class="flex flex-wrap gap-1"><button type="button" onclick="DepartmentOps.selectFilmSession('${esc(row.id)}')" class="text-[10px] font-bold text-sky-700">Open</button><button type="button" onclick="DepartmentOps.deleteFilmSession('${esc(row.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button></div></td></tr>`).join("") : `<tr><td colspan="6" class="p-6 text-center text-slate-500">No film sessions yet.</td></tr>`}
          </tbody></table>
        </div>
        ${selected ? `<div class="rounded-xl border border-slate-200 p-4">
          <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">${esc(selected.title)} clips</h3>
          <form onsubmit="DepartmentOps.addFilmClip(event)" class="grid sm:grid-cols-5 gap-2 mt-3">
            <input type="hidden" name="session_id" value="${esc(selected.id)}" />
            <input name="timestamp" required maxlength="20" placeholder="1:23" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="end_timestamp" maxlength="20" placeholder="End (optional)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="title" required maxlength="240" placeholder="Clip title" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="tag" maxlength="80" placeholder="Tag" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="notes" maxlength="2000" placeholder="Coaching note" class="sm:col-span-4 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <button type="submit" class="px-3 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Add clip</button>
          </form>
          <div class="mt-3 space-y-2">${D._state.filmClips.filter(clip => String(clip.session_id) === String(selected.id)).map(clip => {
            const video = T.normalizeExternalUrl(selected.video_url);
            const link = video ? `${video}${video.includes("#") ? "" : `#t=${Number(clip.timestamp_seconds) || 0}`}` : "";
            return `<div class="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-200 p-2 text-xs"><div><div class="font-bold">${esc(T.formatClipTimestamp(clip.timestamp_seconds))} · ${esc(clip.title)}</div><div class="text-[10px] text-slate-500">${esc(clip.tag || "")}${clip.notes ? ` · ${esc(clip.notes)}` : ""}</div></div><div class="flex items-center gap-2">${link ? `<a href="${esc(link)}" target="_blank" rel="noopener" class="text-[10px] font-bold text-sky-700">Open clip</a>` : ""}<button type="button" onclick="DepartmentOps.deleteFilmClip('${esc(clip.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button></div></div>`;
          }).join("") || `<p class="text-xs text-slate-500">No clips tagged yet.</p>`}</div>
        </div>` : ""}
      `);
    } catch (error) {
      target.innerHTML = panel("Film Room", "Link game film, tag clips by timestamp, and share review notes with staff.", `<p class="text-sm text-rose-700">Could not load film sessions: ${esc(error.message)}</p>`);
    }
  }

  D.saveFilmSession = async function (event) {
    event.preventDefault();
    const form = event.target;
    const payload = {
      team_id: form.elements.team_id.value,
      game_id: form.elements.game_id.value || null,
      title: form.elements.title.value.trim().slice(0, 240),
      film_date: form.elements.film_date.value || new Date().toISOString().slice(0, 10),
      video_url: form.elements.video_url.value.trim().slice(0, 2000),
      visibility: form.elements.visibility.value,
      notes: form.elements.notes.value.trim().slice(0, 4000),
      created_by: session()?.id || null
    };
    if (!payload.title) return toast("Enter a session title.", "error");
    const { error } = await sb().from("csw_film_sessions").insert(payload);
    if (error) return toast("Could not add the film session: " + error.message, "error");
    toast("Film session added.", "success");
    renderFilm();
  };

  D.selectFilmSession = function (id) {
    D._state.selectedFilmSession = id;
    renderFilm();
  };

  D.deleteFilmSession = async function (id) {
    if (!(await confirmAction("Delete film session?", "This also removes its tagged clips.", "Delete"))) return;
    const { error } = await sb().from("csw_film_sessions").delete().eq("id", id);
    if (error) return toast("Could not delete the film session: " + error.message, "error");
    D._state.selectedFilmSession = "";
    renderFilm();
  };

  D.addFilmClip = async function (event) {
    event.preventDefault();
    const form = event.target;
    const payload = {
      session_id: form.elements.session_id.value,
      timestamp_seconds: T.parseClipTimestamp(form.elements.timestamp.value),
      end_seconds: form.elements.end_timestamp.value ? T.parseClipTimestamp(form.elements.end_timestamp.value) : null,
      title: form.elements.title.value.trim().slice(0, 240),
      tag: form.elements.tag.value.trim().slice(0, 80),
      notes: form.elements.notes.value.trim().slice(0, 2000),
      created_by: session()?.id || null
    };
    if (!payload.title) return toast("Enter a clip title.", "error");
    const { error } = await sb().from("csw_film_clips").insert(payload);
    if (error) return toast("Could not add the clip: " + error.message, "error");
    renderFilm();
  };

  D.deleteFilmClip = async function (id) {
    const { error } = await sb().from("csw_film_clips").delete().eq("id", id);
    if (error) return toast("Could not delete the clip: " + error.message, "error");
    renderFilm();
  };

  async function renderAlumni() {
    const target = targetFor("admin-panel-alumni");
    if (!target || !sb()) return;
    target.innerHTML = panel("Alumni & Boosters", "Maintain alumni and booster contacts, engagement status, and consent for outreach.", `<p class="text-sm text-slate-500">Loading alumni...</p>`);
    try {
      const { data, error } = await sb().from("csw_alumni_contacts").select("*").order("graduation_year", { ascending: false }).limit(1000);
      if (error) throw new Error(error.message);
      D._state.alumni = data || [];
      const summary = T.alumniSummary(D._state.alumni);
      const editing = D._state.alumni.find(row => String(row.id) === String(D._state.editingAlumni));
      target.innerHTML = panel("Alumni & Boosters", "Maintain alumni and booster contacts, engagement status, and consent for outreach.", `
        <div class="grid sm:grid-cols-5 gap-3 mb-4">
          <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-sky-800">${summary.total}</div><div class="text-[10px] font-bold uppercase text-slate-500">Contacts</div></div>
          <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${summary.engaged}</div><div class="text-[10px] font-bold uppercase text-slate-500">Engaged</div></div>
          <div class="rounded-xl bg-violet-50 border border-violet-200 p-3"><div class="text-2xl font-bold text-violet-800">${summary.boosters}</div><div class="text-[10px] font-bold uppercase text-slate-500">Boosters</div></div>
          <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-800">${summary.classes}</div><div class="text-[10px] font-bold uppercase text-slate-500">Classes</div></div>
          <div class="rounded-xl bg-slate-50 border border-slate-200 p-3"><div class="text-2xl font-bold text-slate-800">${summary.consenting}</div><div class="text-[10px] font-bold uppercase text-slate-500">Consented</div></div>
        </div>
        <div class="rounded-xl border border-slate-200 p-4 mb-4">
          <div class="flex flex-wrap items-center justify-between gap-2"><h3 class="font-display text-sm font-bold uppercase text-christwood-blue">${editing ? "Edit contact" : "Add contact"}</h3><button type="button" onclick="DepartmentOps.importAlumniHonors()" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">Import from honors</button></div>
          <form onsubmit="DepartmentOps.saveAlumniContact(event)" class="grid sm:grid-cols-4 gap-2 mt-3">
            <input type="hidden" name="id" value="${esc(editing?.id || "")}" />
            <input name="full_name" required maxlength="200" placeholder="Full name" value="${esc(editing?.full_name || "")}" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="graduation_year" type="number" min="1900" max="2100" placeholder="Graduation year" value="${esc(editing?.graduation_year || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="sports" maxlength="300" placeholder="Sports" value="${esc(editing?.sports || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="email" type="email" maxlength="320" placeholder="Email" value="${esc(editing?.email || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="phone" maxlength="100" placeholder="Phone" value="${esc(editing?.phone || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="job_title" maxlength="200" placeholder="Current role" value="${esc(editing?.job_title || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="employer" maxlength="200" placeholder="Employer" value="${esc(editing?.employer || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <input name="city" maxlength="120" placeholder="City" value="${esc(editing?.city || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
            <select name="engagement_status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${["new", "contacted", "engaged", "inactive"].map(status => `<option value="${status}" ${editing?.engagement_status === status ? "selected" : ""}>${esc(status)}</option>`).join("")}</select>
            <label class="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" name="booster" ${editing?.booster ? "checked" : ""} class="rounded" /> Booster</label>
            <label class="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" name="consent_to_contact" ${editing?.consent_to_contact !== false ? "checked" : ""} class="rounded" /> Consent to contact</label>
            <textarea name="notes" rows="2" maxlength="4000" placeholder="Notes" class="sm:col-span-4 px-3 py-2 rounded-xl border border-slate-300 text-xs">${esc(editing?.notes || "")}</textarea>
            <div class="sm:col-span-4 flex gap-2"><button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">${editing ? "Save contact" : "Add contact"}</button>${editing ? `<button type="button" onclick="DepartmentOps.cancelAlumniEdit()" class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Cancel</button>` : ""}<button type="button" onclick="DepartmentOps.exportAlumniCsv()" class="ml-auto px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Export CSV</button></div>
          </form>
        </div>
        <div class="overflow-x-auto border border-slate-200 rounded-xl">
          <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Name</th><th class="p-2">Class</th><th class="p-2">Sports</th><th class="p-2">Now</th><th class="p-2">Contact</th><th class="p-2">Engagement</th><th class="p-2">Action</th></tr></thead><tbody class="divide-y divide-slate-200">
            ${D._state.alumni.length ? D._state.alumni.map(row => `<tr><td class="p-2 font-bold">${esc(row.full_name)}${row.booster ? ` ${chip("Booster", "violet")}` : ""}</td><td class="p-2 text-[11px]">${esc(row.graduation_year || "—")}</td><td class="p-2 text-[11px]">${esc(row.sports || "—")}</td><td class="p-2 text-[11px]">${esc([row.job_title, row.employer].filter(Boolean).join(" · ") || "—")}</td><td class="p-2 text-[11px]">${esc(row.email || "")}${row.phone ? `<div class="text-slate-500">${esc(row.phone)}</div>` : ""}${row.consent_to_contact === false ? `<div class="text-rose-600 font-bold">No outreach consent</div>` : ""}</td><td class="p-2">${chip(row.engagement_status, row.engagement_status === "engaged" ? "green" : row.engagement_status === "contacted" ? "sky" : row.engagement_status === "inactive" ? "red" : "slate")}</td><td class="p-2"><div class="flex flex-wrap gap-1"><button type="button" onclick="DepartmentOps.editAlumniContact('${esc(row.id)}')" class="text-[10px] font-bold text-sky-700">Edit</button><button type="button" onclick="DepartmentOps.deleteAlumniContact('${esc(row.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button></div></td></tr>`).join("") : `<tr><td colspan="7" class="p-6 text-center text-slate-500">No alumni contacts yet.</td></tr>`}
          </tbody></table>
        </div>
      `);
    } catch (error) {
      target.innerHTML = panel("Alumni & Boosters", "Maintain alumni and booster contacts, engagement status, and consent for outreach.", `<p class="text-sm text-rose-700">Could not load alumni: ${esc(error.message)}</p>`);
    }
  }

  D.saveAlumniContact = async function (event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can manage alumni contacts.", "error");
    const form = event.target;
    const id = form.elements.id.value;
    const payload = {
      full_name: form.elements.full_name.value.trim().slice(0, 200),
      email: form.elements.email.value.trim().slice(0, 320),
      phone: form.elements.phone.value.trim().slice(0, 100),
      graduation_year: form.elements.graduation_year.value ? Number(form.elements.graduation_year.value) : null,
      sports: form.elements.sports.value.trim().slice(0, 300),
      job_title: form.elements.job_title.value.trim().slice(0, 200),
      employer: form.elements.employer.value.trim().slice(0, 200),
      city: form.elements.city.value.trim().slice(0, 120),
      engagement_status: form.elements.engagement_status.value,
      booster: form.elements.booster.checked,
      consent_to_contact: form.elements.consent_to_contact.checked,
      notes: form.elements.notes.value.trim().slice(0, 4000),
      created_by: session()?.id || null
    };
    if (!payload.full_name) return toast("Enter the alumni name.", "error");
    const result = id ? await sb().from("csw_alumni_contacts").update(payload).eq("id", id) : await sb().from("csw_alumni_contacts").insert(payload);
    if (result.error) return toast("Could not save the alumni contact: " + result.error.message, "error");
    D._state.editingAlumni = "";
    toast("Alumni contact saved.", "success");
    renderAlumni();
  };

  D.editAlumniContact = function (id) {
    D._state.editingAlumni = id;
    renderAlumni();
  };

  D.cancelAlumniEdit = function () {
    D._state.editingAlumni = "";
    renderAlumni();
  };

  D.deleteAlumniContact = async function (id) {
    if (!isAd()) return;
    if (!(await confirmAction("Delete alumni contact?", "Remove this contact from the CRM?", "Delete"))) return;
    const { error } = await sb().from("csw_alumni_contacts").delete().eq("id", id);
    if (error) return toast("Could not delete the contact: " + error.message, "error");
    renderAlumni();
  };

  D.importAlumniHonors = async function () {
    if (!isAd()) return;
    const { data, error } = await sb().from("csw_alumni_honors").select("name,graduation_year,sport,honor").limit(500);
    if (error) return toast("Could not load honors: " + error.message, "error");
    const existing = new Set(D._state.alumni.map(row => `${String(row.full_name).toLowerCase()}|${row.graduation_year || ""}`));
    const rows = (data || []).filter(row => row.name && !existing.has(`${String(row.name).toLowerCase()}|${row.graduation_year || ""}`)).map(row => ({
      full_name: row.name,
      graduation_year: row.graduation_year || null,
      sports: row.sport || "",
      notes: row.honor ? `Imported honor: ${row.honor}` : "",
      engagement_status: "new",
      consent_to_contact: true,
      created_by: session()?.id || null
    }));
    if (!rows.length) return toast("No new honors to import.", "info");
    const { error: insertError } = await sb().from("csw_alumni_contacts").insert(rows);
    if (insertError) return toast("Could not import honors: " + insertError.message, "error");
    toast(`${rows.length} alumni contact(s) imported.`, "success");
    renderAlumni();
  };

  D.exportAlumniCsv = function () {
    const rows = [["Name", "Graduation year", "Sports", "Email", "Phone", "Role", "Employer", "City", "Engagement", "Booster", "Consent", "Notes"]];
    D._state.alumni.forEach(row => rows.push([row.full_name, row.graduation_year || "", row.sports, row.email, row.phone, row.job_title, row.employer, row.city, row.engagement_status, row.booster ? "yes" : "no", row.consent_to_contact === false ? "no" : "yes", row.notes]));
    downloadCsv("christwood-alumni-boosters.csv", rows);
    toast("Alumni CSV downloaded.", "success");
  };

  async function renderPublicTools() {
    const target = targetFor("admin-panel-publictools");
    if (!target || !sb()) return;
    target.innerHTML = panel("Public Scoreboard & Sponsors", "Manage the public scoreboard feed, sponsor recognition, and social share text.", `<p class="text-sm text-slate-500">Loading public settings...</p>`);
    try {
      const [settingsResult, sponsorsResult] = await Promise.all([
        sb().from("csw_public_scoreboard_settings").select("*").eq("id", true).maybeSingle(),
        sb().from("csw_sponsors").select("*").order("public_sort", { ascending: true }).order("name", { ascending: true }).limit(300)
      ]);
      if (settingsResult.error) throw new Error(settingsResult.error.message);
      if (sponsorsResult.error) throw new Error(sponsorsResult.error.message);
      D._state.publicSettings = settingsResult.data || {};
      D._state.sponsors = sponsorsResult.data || [];
      const settings = D._state.publicSettings;
      const finals = (appState().games || []).filter(game => game.status === "Final").slice(0, 40);
      const embedCode = T.scoreboardEmbedCode(location.origin);
      target.innerHTML = panel("Public Scoreboard & Sponsors", "Manage the public scoreboard feed, sponsor recognition, and social share text.", `
        <div class="rounded-xl border border-sky-200 bg-sky-50 p-3 text-[11px] text-sky-900 mb-4">The public scoreboard is read-only. It shows recent finals, upcoming contests, and active sponsor recognition. It does not collect payments or personal data.</div>
        <div class="grid lg:grid-cols-2 gap-4">
          <div class="rounded-xl border border-slate-200 p-4">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Scoreboard settings</h3>
            <form onsubmit="DepartmentOps.savePublicSettings(event)" class="grid gap-2 mt-3">
              <input name="headline" required maxlength="120" value="${esc(settings.headline || "Christwood Scoreboard")}" placeholder="Headline" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <input name="subtitle" maxlength="240" value="${esc(settings.subtitle || "Recent finals and upcoming contests")}" placeholder="Subtitle" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <label class="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" name="show_upcoming" ${settings.show_upcoming !== false ? "checked" : ""} class="rounded" /> Show upcoming contests</label>
              <label class="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" name="show_recent_finals" ${settings.show_recent_finals !== false ? "checked" : ""} class="rounded" /> Show recent finals</label>
              <label class="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" name="show_sponsors" ${settings.show_sponsors !== false ? "checked" : ""} class="rounded" /> Show sponsor recognition</label>
              <input name="sponsor_headline" maxlength="160" value="${esc(settings.sponsor_headline || "Thank you to our sponsors")}" placeholder="Sponsor heading" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
              <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save settings</button>
            </form>
            <div class="mt-3 flex flex-wrap gap-2"><button type="button" onclick="DepartmentOps.openScoreboard()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Open scoreboard</button><button type="button" onclick="DepartmentOps.copyScoreboardEmbed()" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Copy embed code</button></div>
            <textarea id="scoreboard-embed-code" readonly rows="3" class="mt-3 w-full px-3 py-2 rounded-xl border border-slate-300 text-[10px] font-mono text-slate-600">${esc(embedCode)}</textarea>
          </div>
          <div class="rounded-xl border border-slate-200 p-4">
            <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Social share text</h3>
            <p class="text-[11px] text-slate-500 mt-1">Generate a result post from a final contest. Copy it into the school's social account; nothing is posted automatically.</p>
            <select id="public-social-game" class="mt-3 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose final contest</option>${finals.map(game => `<option value="${esc(game.id)}">${esc(teamName(game.teamId))} ${game.homeAway === "Away" ? "@" : "vs"} ${esc(game.opponent || "Opponent")} · ${esc(fmtDate(game.date))}</option>`).join("")}</select>
            <button type="button" onclick="DepartmentOps.generateSocialPost()" class="mt-2 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Generate post</button>
            <textarea id="public-social-text" rows="5" class="mt-3 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" placeholder="Generated post appears here."></textarea>
            <button type="button" onclick="DepartmentOps.copySocialPost()" class="mt-2 px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Copy post</button>
          </div>
        </div>
        <div class="mt-4 overflow-x-auto border border-slate-200 rounded-xl">
          <div class="p-3 bg-slate-50"><h3 class="font-display text-sm font-bold uppercase text-christwood-blue">Sponsor recognition</h3><p class="text-[11px] text-slate-500">Active sponsors with a logo or recognition line can appear publicly. This is recognition only; the portal does not process payments.</p></div>
          <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Sponsor</th><th class="p-2">Package</th><th class="p-2">Recognition</th><th class="p-2">Public</th><th class="p-2">Sort</th></tr></thead><tbody class="divide-y divide-slate-200">
            ${D._state.sponsors.length ? D._state.sponsors.map(row => `<tr><td class="p-2 font-bold">${esc(row.name)}${row.logo_url ? `<div class="text-[10px] text-slate-500">Logo on file</div>` : ""}</td><td class="p-2 text-[11px]">${esc(row.package || "—")}</td><td class="p-2 text-[11px]">${esc(row.recognition || "—")}</td><td class="p-2"><input type="checkbox" ${row.public_visible !== false ? "checked" : ""} onchange="DepartmentOps.toggleSponsorPublic('${esc(row.id)}', this.checked)" class="rounded" /></td><td class="p-2"><input type="number" value="${Number(row.public_sort || 0)}" onchange="DepartmentOps.updateSponsorSort('${esc(row.id)}', this.value)" class="w-20 px-2 py-1 rounded-lg border border-slate-300 text-[11px]" /></td></tr>`).join("") : `<tr><td colspan="5" class="p-6 text-center text-slate-500">No sponsors yet. Add sponsors in the Sponsorship CRM.</td></tr>`}
          </tbody></table>
        </div>
      `);
    } catch (error) {
      target.innerHTML = panel("Public Scoreboard & Sponsors", "Manage the public scoreboard feed, sponsor recognition, and social share text.", `<p class="text-sm text-rose-700">Could not load public settings: ${esc(error.message)}</p>`);
    }
  }

  D.savePublicSettings = async function (event) {
    event.preventDefault();
    if (!isAd()) return toast("Only an Athletic Director can change public settings.", "error");
    const form = event.target;
    const payload = {
      id: true,
      headline: form.elements.headline.value.trim().slice(0, 120),
      subtitle: form.elements.subtitle.value.trim().slice(0, 240),
      show_upcoming: form.elements.show_upcoming.checked,
      show_recent_finals: form.elements.show_recent_finals.checked,
      show_sponsors: form.elements.show_sponsors.checked,
      sponsor_headline: form.elements.sponsor_headline.value.trim().slice(0, 160),
      updated_by: session()?.id || null,
      updated_at: new Date().toISOString()
    };
    const { error } = await sb().from("csw_public_scoreboard_settings").upsert(payload, { onConflict: "id" });
    if (error) return toast("Could not save the public settings: " + error.message, "error");
    toast("Public scoreboard settings saved.", "success");
    renderPublicTools();
  };

  D.toggleSponsorPublic = async function (id, visible) {
    if (!isAd()) return;
    const { error } = await sb().from("csw_sponsors").update({ public_visible: Boolean(visible) }).eq("id", id);
    if (error) return toast("Could not update sponsor visibility: " + error.message, "error");
  };

  D.updateSponsorSort = async function (id, value) {
    if (!isAd()) return;
    const { error } = await sb().from("csw_sponsors").update({ public_sort: Number(value) || 0 }).eq("id", id);
    if (error) return toast("Could not update sponsor order: " + error.message, "error");
  };

  D.openScoreboard = function () {
    window.open("scoreboard.html", "_blank", "noopener");
  };

  D.copyScoreboardEmbed = async function () {
    const field = $("scoreboard-embed-code");
    if (!field) return;
    try {
      await navigator.clipboard.writeText(field.value);
      toast("Embed code copied.", "success");
    } catch {
      field.select();
      document.execCommand("copy");
      toast("Embed code copied.", "success");
    }
  };

  D.generateSocialPost = function () {
    const id = $("public-social-game")?.value;
    const game = (appState().games || []).find(row => String(row.id) === String(id));
    if (!game) return toast("Choose a final contest.", "error");
    const text = T.buildSocialPost({
      teamName: teamName(game.teamId),
      opponent: game.opponent,
      scoreUs: game.cswScore ?? game.scoreUs,
      scoreThem: game.oppScore ?? game.scoreThem,
      date: fmtDate(game.date),
      homeAway: game.homeAway
    });
    const field = $("public-social-text");
    if (field) field.value = text;
  };

  D.copySocialPost = async function () {
    const field = $("public-social-text");
    if (!field || !field.value.trim()) return toast("Generate a post first.", "error");
    try {
      await navigator.clipboard.writeText(field.value);
      toast("Social post copied.", "success");
    } catch {
      field.select();
      document.execCommand("copy");
      toast("Social post copied.", "success");
    }
  };

  D.renderOfficials = renderOfficials;
  D.renderBudget = renderBudget;
  D.renderCertifications = renderCertifications;
  D.renderRecruiting = renderRecruiting;
  D.renderFilm = renderFilm;
  D.renderAlumni = renderAlumni;
  D.renderPublicTools = renderPublicTools;
})();
