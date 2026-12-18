// Athletics Operations Desk: compliance worklist, sponsor CRM, uniform
// issuance, return-to-play workflow, content approval, and profile controls.
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const esc = value => (typeof escapeHtml === "function"
    ? escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const toast = (message, tone = "info") => (typeof showToast === "function" ? showToast(message, tone) : console.log(message));
  const sb = () => (typeof supabaseClient !== "undefined" ? supabaseClient : null);
  const session = () => (typeof currentSession !== "undefined" ? currentSession : null);
  const appState = () => (typeof state !== "undefined" ? state : {});
  const isAd = () => session()?.role === "AD";
  const ops = { tab: "compliance", compliance: [], sponsors: [], uniforms: [], rtp: [], content: [], teamFilter: "", levelFilter: "all", query: "", editingSponsor: "" };

  function teams() {
    const ids = session()?.role === "AD" ? null : [...new Set([...(session()?.assignedTeamIds || []), session()?.teamId].filter(Boolean))];
    return (appState().teams || []).filter(team => !ids || ids.includes(team.id));
  }

  function teamName(id) {
    return (appState().teams || []).find(team => team.id === id)?.name || "Program";
  }

  function canManage(teamId) {
    return isAd() || teams().some(team => team.id === teamId);
  }

  function fmtDate(value) {
    if (!value) return "Not set";
    const date = new Date(String(value).length === 10 ? `${value}T12:00:00` : value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function money(cents) {
    return `$${(Number(cents || 0) / 100).toFixed(2)}`;
  }

  function chip(text, tone = "slate") {
    const colors = {
      red: "bg-rose-100 text-rose-800 border-rose-200",
      amber: "bg-amber-100 text-amber-800 border-amber-200",
      green: "bg-emerald-100 text-emerald-800 border-emerald-200",
      sky: "bg-sky-100 text-sky-800 border-sky-200",
      slate: "bg-slate-100 text-slate-700 border-slate-200",
      violet: "bg-violet-100 text-violet-800 border-violet-200"
    };
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${colors[tone] || colors.slate}">${esc(text)}</span>`;
  }

  function panel(title, subtitle, body) {
    return `<div class="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-3 mb-4"><div><h2 class="font-display text-xl font-bold text-christwood-blue uppercase">${esc(title)}</h2><p class="text-xs text-slate-500 mt-1">${esc(subtitle)}</p></div></div>
      ${body}
    </div>`;
  }

  function sectionTabs() {
    const tabs = [
      ["compliance", "Compliance"],
      ["profiles", "Athlete Profiles"],
      ["sponsors", "Sponsors"],
      ["uniforms", "Uniforms"],
      ["rtp", "Return to Play"],
      ["content", "Content Review"]
    ];
    return `<div class="flex flex-wrap gap-2 mb-4">${tabs.map(([id, label]) => `<button type="button" onclick="AthleticsOps.setSection('${id}')" class="px-3 py-2 rounded-xl text-xs font-bold ${ops.tab === id ? "bg-christwood-blue text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}">${esc(label)}</button>`).join("")}</div>`;
  }

  // ---------- Compliance ----------
  function attendanceFor(email, attendance) {
    const key = String(email || "").toLowerCase();
    const rows = attendance.filter(row => String(row.student_email || "").toLowerCase() === key);
    if (!rows.length) return null;
    const good = rows.filter(row => ["Present", "Tardy", "Excused"].includes(row.status)).length;
    return { total: rows.length, good, rate: Math.round((good / rows.length) * 100) };
  }

  function riskFor(row, attendance, injuries, rtp) {
    const issues = [];
    let level = "green";
    const set = (next, issue) => { issues.push(issue); if (next === "red" || level === "green") level = next; };
    const physical = String(row.physicalStatus || "").toLowerCase();
    if (!["current", "waived"].includes(physical)) set(physical === "expired" ? "red" : "amber", `Physical ${physical || "missing"}`);
    if (!row.emergencyContactConfirmed) set("red", "Missing emergency contact");
    if (row.academicEligible === false) set("red", "Academic eligibility flag");
    const att = attendanceFor(row.studentEmail, attendance);
    if (att && att.rate < 70) set("red", `Attendance ${att.rate}%`);
    else if (att && att.rate < 85) set("amber", `Attendance ${att.rate}%`);
    const injury = injuries.find(item => String(item.student_email || "").toLowerCase() === String(row.studentEmail || "").toLowerCase());
    if (injury) set(injury.severity === "severe" ? "red" : "amber", `Injury: ${injury.status || "open"}`);
    const rtpCase = rtp.find(item => String(item.student_email || "").toLowerCase() === String(row.studentEmail || "").toLowerCase());
    if (rtpCase) set("red", `Return-to-play stage ${Number(rtpCase.stage) || 0}/5`);
    if (row.paymentStatus === "overdue") set("red", "Payment overdue");
    else if (["unpaid", "partial"].includes(row.paymentStatus)) set("amber", `Payment ${row.paymentStatus}`);
    if (row.mediaConsent === false) set("amber", "Media consent withheld");
    if (Number(row.formsSubmitted || 0) < Number(row.formsRequired || 0)) set("amber", "Required forms incomplete");
    return { level, issues };
  }

  async function loadCompliance() {
    if (!sb()) return;
    const [complianceResult, attendanceResult, injuryResult, rtpResult] = await Promise.all([
      sb().rpc("get_csw_athlete_compliance"),
      sb().from("csw_practice_attendance").select("student_email,status,updated_at").gte("updated_at", new Date(Date.now() - 90 * 86400000).toISOString()).limit(10000),
      sb().from("csw_injury_reports").select("student_email,status,severity,return_to_play_date").in("status", ["open", "monitoring", "return_to_play"]).limit(1000),
      sb().from("csw_return_to_play_cases").select("id,student_email,stage,status,doctor_clearance,parent_signoff,coach_ack").neq("status", "closed").limit(1000)
    ]);
    if (complianceResult.error) throw new Error(complianceResult.error.message);
    const attendance = attendanceResult.data || [];
    const injuries = injuryResult.data || [];
    const rtp = rtpResult.data || [];
    ops.compliance = (Array.isArray(complianceResult.data) ? complianceResult.data : []).map(row => {
      const enriched = {
        ...row,
        team_ids: row.teamIds || [],
        physical_status: row.physicalStatus,
        physical_expires_on: row.physicalExpiresOn,
        emergency_contact_name: row.emergencyContactName || "",
        emergency_contact_phone: row.emergencyContactPhone || "",
        emergencyContactConfirmed: row.emergencyContactConfirmed === true,
        academic_eligible: row.academicEligible !== false,
        paymentStatus: row.paymentStatus || "not_required",
        paymentDueCents: Number(row.paymentDueCents || 0),
        formsRequired: Number(row.formsRequired || 0),
        formsSubmitted: Number(row.formsSubmitted || 0),
        media_consent: row.mediaConsent
      };
      enriched._attendance = attendanceFor(enriched.studentEmail, attendance);
      enriched._injury = injuries.find(item => String(item.student_email || "").toLowerCase() === String(enriched.studentEmail || "").toLowerCase()) || null;
      enriched._rtp = rtp.find(item => String(item.student_email || "").toLowerCase() === String(enriched.studentEmail || "").toLowerCase()) || null;
      enriched._risk = riskFor(enriched, attendance, injuries, rtp);
      return enriched;
    });
  }

  function renderCompliance() {
    const rows = ops.compliance.filter(row => {
      if (ops.teamFilter && !(row.team_ids || []).includes(ops.teamFilter)) return false;
      if (ops.levelFilter && ops.levelFilter !== "all" && row._risk.level !== ops.levelFilter) return false;
      if (ops.query && !`${row.studentName || ""} ${row.studentEmail || ""}`.toLowerCase().includes(ops.query.toLowerCase())) return false;
      return true;
    });
    const red = ops.compliance.filter(row => row._risk.level === "red").length;
    const amber = ops.compliance.filter(row => row._risk.level === "amber").length;
    const green = ops.compliance.filter(row => row._risk.level === "green").length;
    return panel("Athlete Compliance Command Center", "One daily worklist for physicals, consent, attendance, fees, academics, emergency contacts, injuries, and return-to-play holds.", `
      <div class="grid sm:grid-cols-3 gap-3 mb-4">
        <div class="rounded-xl bg-rose-50 border border-rose-200 p-3"><div class="text-2xl font-bold text-rose-700">${red}</div><div class="text-[10px] font-bold uppercase text-slate-500">Not cleared</div></div>
        <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-700">${amber}</div><div class="text-[10px] font-bold uppercase text-slate-500">Needs attention</div></div>
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-700">${green}</div><div class="text-[10px] font-bold uppercase text-slate-500">Cleared</div></div>
      </div>
      <div class="flex flex-wrap items-end gap-2 mb-3">
        <label class="text-[10px] font-bold uppercase text-slate-600">Sport<select onchange="AthleticsOps.setFilter('team', this.value)" class="mt-1 block px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">All sports</option>${teams().map(team => `<option value="${esc(team.id)}" ${ops.teamFilter === team.id ? "selected" : ""}>${esc(team.name)}</option>`).join("")}</select></label>
        <label class="text-[10px] font-bold uppercase text-slate-600">Status<select onchange="AthleticsOps.setFilter('level', this.value)" class="mt-1 block px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="all" ${!ops.levelFilter || ops.levelFilter === "all" ? "selected" : ""}>All</option><option value="red" ${ops.levelFilter === "red" ? "selected" : ""}>Not cleared</option><option value="amber" ${ops.levelFilter === "amber" ? "selected" : ""}>Attention</option><option value="green" ${ops.levelFilter === "green" ? "selected" : ""}>Cleared</option></select></label>
        <label class="text-[10px] font-bold uppercase text-slate-600 flex-1 min-w-[12rem]">Search<input value="${esc(ops.query || "")}" oninput="AthleticsOps.setFilter('query', this.value)" placeholder="Name or email" class="mt-1 block w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" /></label>
      </div>
      <div class="overflow-x-auto border border-slate-200 rounded-xl">
        <table class="w-full text-left text-xs">
          <thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Athlete</th><th class="p-2">Sports</th><th class="p-2">Physical</th><th class="p-2">Emergency</th><th class="p-2">Attendance</th><th class="p-2">Fees</th><th class="p-2">Injury / RTP</th><th class="p-2">Status</th><th class="p-2">Action</th></tr></thead>
          <tbody class="divide-y divide-slate-200">
            ${rows.length ? rows.map(row => {
              const att = row._attendance;
              return `<tr>
                <td class="p-2"><div class="font-bold text-slate-900">${esc(row.studentName || row.studentEmail)}</div><div class="text-[10px] text-slate-500">${esc(row.studentEmail)}${row.grade ? ` · Grade ${esc(row.grade)}` : ""}</div></td>
                <td class="p-2 text-[11px]">${esc((row.team_ids || []).map(teamName).join(", ") || "Unassigned")}</td>
                <td class="p-2 text-[11px]">${chip(String(row.physicalStatus || "missing").replace(/_/g, " "), row.physicalStatus === "current" || row.physicalStatus === "waived" ? "green" : row.physicalStatus === "expired" ? "red" : "amber")}${row.physicalExpiresOn ? `<div class="text-[10px] text-slate-500">${esc(fmtDate(row.physicalExpiresOn))}</div>` : ""}</td>
                <td class="p-2 text-[11px]">${row.emergencyContactConfirmed ? `<span class="text-emerald-700 font-bold">Confirmed</span>` : `<span class="text-rose-700 font-bold">Missing</span>`}</td>
                <td class="p-2 text-[11px]">${att ? `${att.rate}%<div class="text-[10px] text-slate-500">${att.good}/${att.total}</div>` : `<span class="text-slate-400">No records</span>`}</td>
                <td class="p-2 text-[11px]">${esc(String(row.paymentStatus || "not_required").replace(/_/g, " "))}${row.paymentDueCents ? `<div class="text-[10px] text-slate-500">${esc(money(row.paymentDueCents))}</div>` : ""}</td>
                <td class="p-2 text-[11px]">${row._injury ? `${esc(row._injury.severity || "injury")} · ${esc(row._injury.status || "open")}` : row._rtp ? `RTP stage ${Number(row._rtp.stage) || 0}/5` : `<span class="text-slate-400">None</span>`}</td>
                <td class="p-2">${chip(row._risk.level === "red" ? "Not cleared" : row._risk.level === "amber" ? "Attention" : "Cleared", row._risk.level)}<div class="text-[10px] text-slate-500 mt-1">${esc(row._risk.issues.join(" · ") || "No issues")}</div></td>
                <td class="p-2"><div class="flex flex-wrap gap-1"><button type="button" onclick="AthleticsOps.remind('${esc(row.studentEmail)}', '${esc((row.team_ids || [])[0] || "")}')" class="text-[10px] font-bold text-christwood-royal hover:underline">Send reminder</button><button type="button" onclick="AthleticsOps.openPortfolio('${esc(row.studentEmail)}')" class="text-[10px] font-bold text-sky-700 hover:underline">Portfolio</button><button type="button" onclick="switchAdminTab('compliance')" class="text-[10px] font-bold text-slate-600 hover:underline">Full record</button></div></td>
              </tr>`;
            }).join("") : `<tr><td colspan="9" class="p-6 text-center text-slate-500">No athletes match these filters.</td></tr>`}
          </tbody>
        </table>
      </div>
    `);
  }

  async function remind(email, teamId) {
    if (!email || !teamId) return toast("This athlete has no sport assignment, so no team reminder can be sent.", "error");
    const row = ops.compliance.find(item => String(item.studentEmail).toLowerCase() === String(email).toLowerCase());
    const issues = row?._risk?.issues || ["Compliance record needs attention"];
    const { data, error } = await sb().rpc("csw_send_compliance_reminder", {
      p_student_email: email,
      p_team_id: teamId,
      p_title: `Compliance reminder: ${row?.studentName || email}`,
      p_body: issues.join("; ").slice(0, 900)
    });
    if (error) return toast("Could not send the reminder: " + error.message, "error");
    toast(`${Number(data) || 0} in-app reminder${Number(data) === 1 ? "" : "s"} sent to the athlete, family, and coaches.`, "success");
  }

  function openPortfolio(email) {
    const student = (appState().studentDirectory || []).find(item => String(item.email || "").toLowerCase() === String(email).toLowerCase());
    if (student && window.CommandCenter?.openAthletePortfolio) return window.CommandCenter.openAthletePortfolio(student.id);
    toast("The athlete portfolio is not available from this view.", "info");
  }

  async function loadSponsors() {
    if (!sb() || !isAd()) return;
    const { data, error } = await sb().from("csw_sponsors").select("*").order("renewal_date", { ascending: true }).limit(500);
    if (error) throw new Error(error.message);
    ops.sponsors = data || [];
  }

  function renderSponsors() {
    if (!isAd()) return panel("Sponsorship CRM", "Only an Athletic Director can manage sponsors.", `<p class="text-sm text-slate-500">This section is restricted to the Athletic Director.</p>`);
    const active = ops.sponsors.filter(row => row.status === "active" || row.status === "renewal");
    const committed = active.reduce((sum, row) => sum + Number(row.amount_cents || 0), 0);
    const paid = ops.sponsors.reduce((sum, row) => sum + Number(row.paid_cents || 0), 0);
    const renewals = ops.sponsors.filter(row => row.renewal_date && row.renewal_date <= new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10) && row.status !== "lapsed");
    const editing = ops.sponsors.find(row => String(row.id) === String(ops.editingSponsor));
    return panel("Sponsorship & Booster CRM", "Packages, invoices, recognition placement, renewals, and fundraising totals.", `
      <div class="grid sm:grid-cols-4 gap-3 mb-4">
        <div class="rounded-xl bg-sky-50 border border-sky-200 p-3"><div class="text-2xl font-bold text-sky-800">${ops.sponsors.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Sponsors</div></div>
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div class="text-2xl font-bold text-emerald-800">${money(committed)}</div><div class="text-[10px] font-bold uppercase text-slate-500">Committed</div></div>
        <div class="rounded-xl bg-violet-50 border border-violet-200 p-3"><div class="text-2xl font-bold text-violet-800">${money(paid)}</div><div class="text-[10px] font-bold uppercase text-slate-500">Received</div></div>
        <div class="rounded-xl bg-amber-50 border border-amber-200 p-3"><div class="text-2xl font-bold text-amber-800">${renewals.length}</div><div class="text-[10px] font-bold uppercase text-slate-500">Renewals · 60 days</div></div>
      </div>
      <div class="rounded-xl border border-slate-200 p-4 mb-4">
        <h3 class="font-display text-sm font-bold uppercase text-christwood-blue">${editing ? "Edit sponsor" : "Add sponsor"}</h3>
        <form onsubmit="AthleticsOps.saveSponsor(event)" class="grid sm:grid-cols-3 gap-2 mt-3">
          <input type="hidden" name="id" value="${esc(editing?.id || "")}" />
          <input name="name" required maxlength="200" placeholder="Sponsor name" value="${esc(editing?.name || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="contact_name" maxlength="200" placeholder="Contact name" value="${esc(editing?.contact_name || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="email" type="email" maxlength="320" placeholder="Email" value="${esc(editing?.email || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="phone" maxlength="100" placeholder="Phone" value="${esc(editing?.phone || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="package" maxlength="120" placeholder="Package / tier" value="${esc(editing?.package || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <select name="status" class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${["prospect", "active", "renewal", "lapsed", "declined"].map(status => `<option value="${status}" ${editing?.status === status ? "selected" : ""}>${esc(status)}</option>`).join("")}</select>
          <input name="amount" type="number" min="0" step="0.01" placeholder="Committed amount ($)" value="${editing ? (Number(editing.amount_cents || 0) / 100).toFixed(2) : ""}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="paid" type="number" min="0" step="0.01" placeholder="Received ($)" value="${editing ? (Number(editing.paid_cents || 0) / 100).toFixed(2) : ""}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="renewal_date" type="date" value="${esc(editing?.renewal_date || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="recognition" maxlength="1000" placeholder="Recognition placement" value="${esc(editing?.recognition || "")}" class="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="logo_url" type="url" maxlength="2000" placeholder="Logo URL" value="${esc(editing?.logo_url || "")}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <textarea name="notes" rows="2" maxlength="4000" placeholder="Notes" class="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-300 text-xs">${esc(editing?.notes || "")}</textarea>
          <div class="sm:col-span-3 flex gap-2"><button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">${editing ? "Save sponsor" : "Add sponsor"}</button>${editing ? `<button type="button" onclick="AthleticsOps.cancelSponsorEdit()" class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">Cancel</button>` : ""}</div>
        </form>
      </div>
      <div class="space-y-2">
        ${ops.sponsors.length ? ops.sponsors.map(row => `<div class="rounded-xl border border-slate-200 p-3 text-xs">
          <div class="flex flex-wrap items-start justify-between gap-2"><div><span class="font-bold text-slate-900">${esc(row.name)}</span> ${chip(row.status, row.status === "active" ? "green" : row.status === "renewal" ? "amber" : row.status === "lapsed" ? "red" : "slate")}<div class="text-[11px] text-slate-500">${esc(row.package || "No package")} · ${money(row.amount_cents)} committed · ${money(row.paid_cents)} received${row.renewal_date ? ` · renews ${esc(fmtDate(row.renewal_date))}` : ""}</div>${row.recognition ? `<div class="text-[11px] text-slate-600 mt-1">Recognition: ${esc(row.recognition)}</div>` : ""}${row.notes ? `<div class="text-[11px] text-slate-500 mt-1 whitespace-pre-line">${esc(row.notes)}</div>` : ""}</div>
          <div class="flex flex-wrap gap-2"><button type="button" onclick="AthleticsOps.editSponsor('${esc(row.id)}')" class="text-[10px] font-bold text-sky-700">Edit</button><button type="button" onclick="AthleticsOps.markSponsorPaid('${esc(row.id)}')" class="text-[10px] font-bold text-emerald-700">Mark paid</button><button type="button" onclick="AthleticsOps.deleteSponsor('${esc(row.id)}')" class="text-[10px] font-bold text-rose-600">Delete</button></div></div>
        </div>`).join("") : `<p class="text-xs text-slate-500">No sponsors yet.</p>`}
      </div>
    `);
  }

  async function saveSponsor(event) {
    event.preventDefault();
    if (!isAd()) return;
    const form = event.target;
    const id = form.elements.id.value;
    const payload = {
      name: form.elements.name.value.trim().slice(0, 200),
      contact_name: form.elements.contact_name.value.trim().slice(0, 200),
      email: form.elements.email.value.trim().slice(0, 320),
      phone: form.elements.phone.value.trim().slice(0, 100),
      package: form.elements.package.value.trim().slice(0, 120),
      status: form.elements.status.value,
      amount_cents: Math.max(0, Math.round((Number(form.elements.amount.value) || 0) * 100)),
      paid_cents: Math.max(0, Math.round((Number(form.elements.paid.value) || 0) * 100)),
      renewal_date: form.elements.renewal_date.value || null,
      recognition: form.elements.recognition.value.trim().slice(0, 1000),
      logo_url: form.elements.logo_url.value.trim().slice(0, 2000),
      notes: form.elements.notes.value.trim().slice(0, 4000),
      updated_at: new Date().toISOString()
    };
    if (!payload.name) return toast("Enter the sponsor name.", "error");
    const result = id ? await sb().from("csw_sponsors").update(payload).eq("id", id) : await sb().from("csw_sponsors").insert({ ...payload, created_by: session()?.id || null });
    if (result.error) return toast("Could not save the sponsor: " + result.error.message, "error");
    ops.editingSponsor = "";
    toast("Sponsor saved.", "success");
    await loadSponsors();
    renderPanel();
  }

  function editSponsor(id) { ops.editingSponsor = id; renderPanel(); }
  function cancelSponsorEdit() { ops.editingSponsor = ""; renderPanel(); }
  async function markSponsorPaid(id) {
    const row = ops.sponsors.find(item => String(item.id) === String(id));
    if (!row) return;
    const { error } = await sb().from("csw_sponsors").update({ paid_cents: row.amount_cents, status: "active", updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast("Could not update the sponsor: " + error.message, "error");
    await loadSponsors(); renderPanel();
  }
  async function deleteSponsor(id) {
    if (!(await appConfirm({ title: "Delete sponsor?", message: "Remove this sponsor record?", confirmLabel: "Delete" }))) return;
    const { error } = await sb().from("csw_sponsors").delete().eq("id", id);
    if (error) return toast("Could not delete the sponsor: " + error.message, "error");
    await loadSponsors(); renderPanel();
  }

  // ---------- Uniforms ----------
  async function loadUniforms() {
    if (!sb()) return;
    const { data, error } = await sb().from("csw_uniform_assignments").select("*").order("issued_at", { ascending: false }).limit(1000);
    if (error) throw new Error(error.message);
    ops.uniforms = (data || []).filter(row => canManage(row.team_id));
  }

  function athleteOptions() {
    const rows = [];
    teams().forEach(team => (team.roster || []).forEach(player => rows.push({ email: String(player.email || "").toLowerCase(), name: player.name || player.email, teamId: team.id, teamName: team.name })));
    (appState().studentDirectory || []).forEach(student => {
      const email = String(student.email || "").toLowerCase();
      if (email && !rows.some(row => row.email === email)) rows.push({ email, name: student.name || email, teamId: "", teamName: "Unassigned" });
    });
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }

  function renderUniforms() {
    const athletes = athleteOptions();
    return panel("Uniform & Equipment Issuance", "Assign uniforms and gear to athletes, track sizes, returns, damage, and replacement charges.", `
      <div class="rounded-xl border border-slate-200 p-4 mb-4">
        <form onsubmit="AthleticsOps.saveUniform(event)" class="grid sm:grid-cols-3 gap-2">
          <select name="teamId" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${teams().map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}</select>
          <select name="athlete" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose athlete</option>${athletes.map(row => `<option value="${esc(row.email)}">${esc(row.name)}${row.teamName ? ` · ${esc(row.teamName)}` : ""}</option>`).join("")}</select>
          <input name="item" required maxlength="160" placeholder="Item, e.g. Home jersey" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="uniform_number" maxlength="40" placeholder="Uniform number" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="size" maxlength="40" placeholder="Size" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="issued_at" type="date" value="${new Date().toISOString().slice(0, 10)}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="due_at" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="replacement_cost" type="number" min="0" step="0.01" placeholder="Replacement cost ($)" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="notes" maxlength="2000" placeholder="Notes" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <button type="submit" class="sm:col-span-3 px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Issue uniform / equipment</button>
        </form>
      </div>
      <div class="overflow-x-auto border border-slate-200 rounded-xl">
        <table class="w-full text-left text-xs"><thead class="bg-slate-100 text-[10px] uppercase text-slate-600"><tr><th class="p-2">Athlete</th><th class="p-2">Sport</th><th class="p-2">Item</th><th class="p-2">Number / size</th><th class="p-2">Issued / due</th><th class="p-2">Status</th><th class="p-2">Action</th></tr></thead><tbody class="divide-y divide-slate-200">
          ${ops.uniforms.length ? ops.uniforms.map(row => `<tr><td class="p-2"><div class="font-bold">${esc(row.student_name || row.student_email)}</div><div class="text-[10px] text-slate-500">${esc(row.student_email)}</div></td><td class="p-2 text-[11px]">${esc(teamName(row.team_id))}</td><td class="p-2 text-[11px]">${esc(row.item)}${row.replacement_cost_cents ? `<div class="text-[10px] text-slate-500">${esc(money(row.replacement_cost_cents))}</div>` : ""}</td><td class="p-2 text-[11px]">${esc(row.uniform_number || "—")} · ${esc(row.size || "—")}</td><td class="p-2 text-[11px]">${esc(fmtDate(row.issued_at))}${row.due_at ? `<div class="text-[10px] text-slate-500">Due ${esc(fmtDate(row.due_at))}</div>` : ""}</td><td class="p-2">${chip(row.status, row.status === "returned" ? "green" : row.status === "damaged" || row.status === "lost" ? "red" : "amber")}</td><td class="p-2"><div class="flex flex-wrap gap-1">${row.status !== "returned" ? `<button type="button" onclick="AthleticsOps.returnUniform('${esc(row.id)}')" class="text-[10px] font-bold text-emerald-700">Return</button><button type="button" onclick="AthleticsOps.markUniform('${esc(row.id)}','damaged')" class="text-[10px] font-bold text-amber-700">Damaged</button><button type="button" onclick="AthleticsOps.markUniform('${esc(row.id)}','lost')" class="text-[10px] font-bold text-rose-600">Lost</button>` : `<span class="text-[10px] text-slate-500">Returned ${esc(fmtDate(row.returned_at))}</span>`}</div></td></tr>`).join("") : `<tr><td colspan="7" class="p-6 text-center text-slate-500">No uniform assignments yet.</td></tr>`}
        </tbody></table>
      </div>
    `);
  }

  async function saveUniform(event) {
    event.preventDefault();
    const form = event.target;
    const email = String(form.elements.athlete.value || "").toLowerCase();
    const athlete = athleteOptions().find(row => row.email === email);
    if (!email || !athlete) return toast("Choose an athlete.", "error");
    const { error } = await sb().from("csw_uniform_assignments").insert({
      team_id: form.elements.teamId.value,
      student_email: email,
      student_name: athlete.name,
      item: form.elements.item.value.trim().slice(0, 160),
      uniform_number: form.elements.uniform_number.value.trim().slice(0, 40),
      size: form.elements.size.value.trim().slice(0, 40),
      issued_at: form.elements.issued_at.value || new Date().toISOString().slice(0, 10),
      due_at: form.elements.due_at.value || null,
      replacement_cost_cents: Math.max(0, Math.round((Number(form.elements.replacement_cost.value) || 0) * 100)),
      notes: form.elements.notes.value.trim().slice(0, 2000),
      created_by: session()?.id || null
    });
    if (error) return toast("Could not issue the uniform: " + error.message, "error");
    toast("Uniform issued.", "success");
    await loadUniforms(); renderPanel();
  }

  async function returnUniform(id) {
    if (!(await appConfirm({ title: "Return this item?", message: "Mark the item returned today.", confirmLabel: "Mark returned" }))) return;
    const { error } = await sb().from("csw_uniform_assignments").update({ status: "returned", returned_at: new Date().toISOString().slice(0, 10), updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast("Could not mark the item returned: " + error.message, "error");
    await loadUniforms(); renderPanel();
  }

  async function markUniform(id, status) {
    const { error } = await sb().from("csw_uniform_assignments").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast("Could not update the item: " + error.message, "error");
    await loadUniforms(); renderPanel();
  }

  // ---------- Return to play ----------
  async function loadRtp() {
    if (!sb()) return;
    const { data, error } = await sb().from("csw_return_to_play_cases").select("*").order("created_at", { ascending: false }).limit(500);
    if (error) throw new Error(error.message);
    ops.rtp = (data || []).filter(row => canManage(row.team_id));
  }

  function renderRtp() {
    const athletes = athleteOptions();
    return panel("Return-to-Play Workflow", "Staged concussion and injury return with doctor clearance, coach acknowledgment, and parent sign-off.", `
      <div class="rounded-xl border border-slate-200 p-4 mb-4">
        <form onsubmit="AthleticsOps.saveRtpCase(event)" class="grid sm:grid-cols-4 gap-2">
          <select name="teamId" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs">${teams().map(team => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("")}</select>
          <select name="athlete" required class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">Choose athlete</option>${athletes.map(row => `<option value="${esc(row.email)}">${esc(row.name)}</option>`).join("")}</select>
          <input name="injury_date" type="date" value="${new Date().toISOString().slice(0, 10)}" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="expected_return" type="date" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <input name="notes" maxlength="4000" placeholder="Injury / protocol notes" class="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Open RTP case</button>
        </form>
      </div>
      <div class="space-y-3">
        ${ops.rtp.length ? ops.rtp.map(row => {
          const stage = Number(row.stage) || 0;
          return `<div class="rounded-xl border border-slate-200 p-4 text-xs">
            <div class="flex flex-wrap items-start justify-between gap-2"><div><div class="font-bold text-slate-900">${esc(row.student_name || row.student_email)}</div><div class="text-[11px] text-slate-500">${esc(teamName(row.team_id))} · injury ${esc(fmtDate(row.injury_date))}${row.expected_return ? ` · target ${esc(fmtDate(row.expected_return))}` : ""}</div></div><div class="flex items-center gap-2">${chip(row.status, row.status === "cleared" ? "green" : row.status === "closed" ? "slate" : "amber")}<span class="font-bold text-christwood-blue">Stage ${stage}/5</span></div></div>
            <div class="mt-3 flex flex-wrap gap-1">${[0,1,2,3,4,5].map(step => `<span class="h-2 flex-1 rounded-full ${step <= stage ? "bg-christwood-blue" : "bg-slate-200"}"></span>`).join("")}</div>
            <div class="mt-3 grid sm:grid-cols-3 gap-2 text-[11px]">
              <div class="rounded-lg bg-slate-50 p-2">Doctor clearance: <strong>${row.doctor_clearance ? "Yes" : "Pending"}</strong>${row.doctor_name ? `<div class="text-slate-500">${esc(row.doctor_name)}${row.clearance_date ? ` · ${esc(fmtDate(row.clearance_date))}` : ""}</div>` : ""}</div>
              <div class="rounded-lg bg-slate-50 p-2">Parent sign-off: <strong>${row.parent_signoff ? "Yes" : "Pending"}</strong></div>
              <div class="rounded-lg bg-slate-50 p-2">Coach acknowledgment: <strong>${row.coach_ack ? "Yes" : "Pending"}</strong></div>
            </div>
            ${row.notes ? `<p class="mt-2 text-[11px] text-slate-600 whitespace-pre-line">${esc(row.notes)}</p>` : ""}
            <div class="mt-3 flex flex-wrap items-end gap-2">
              <label class="text-[10px] font-bold uppercase text-slate-600">Advance stage<select onchange="AthleticsOps.advanceRtp('${esc(row.id)}', this.value)" class="mt-1 block px-2 py-1 rounded-lg border border-slate-300 text-[11px]">${[0,1,2,3,4,5].map(step => `<option value="${step}" ${stage === step ? "selected" : ""}>${step}</option>`).join("")}</select></label>
              <form onsubmit="AthleticsOps.saveRtpMedical(event, '${esc(row.id)}', ${stage})" class="flex flex-wrap items-end gap-2"><input name="doctor_name" maxlength="200" placeholder="Doctor name" value="${esc(row.doctor_name || "")}" class="px-2 py-1 rounded-lg border border-slate-300 text-[11px]" /><input name="clearance_date" type="date" value="${esc(row.clearance_date || "")}" class="px-2 py-1 rounded-lg border border-slate-300 text-[11px]" /><button type="submit" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">Save doctor clearance</button></form>
              ${!row.coach_ack ? `<button type="button" onclick="AthleticsOps.ackRtp('${esc(row.id)}')" class="px-3 py-1.5 rounded-lg bg-sky-100 text-sky-800 text-[10px] font-bold">Coach acknowledge</button>` : ""}
              ${row.status !== "closed" ? `<button type="button" onclick="AthleticsOps.closeRtp('${esc(row.id)}')" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold">Close case</button>` : ""}
            </div>
          </div>`;
        }).join("") : `<p class="text-xs text-slate-500">No return-to-play cases yet.</p>`}
      </div>
    `);
  }

  async function saveRtpCase(event) {
    event.preventDefault();
    const form = event.target;
    const email = String(form.elements.athlete.value || "").toLowerCase();
    const athlete = athleteOptions().find(row => row.email === email);
    if (!athlete) return toast("Choose an athlete.", "error");
    const { error } = await sb().from("csw_return_to_play_cases").insert({
      team_id: form.elements.teamId.value,
      student_email: email,
      student_name: athlete.name,
      injury_date: form.elements.injury_date.value || new Date().toISOString().slice(0, 10),
      expected_return: form.elements.expected_return.value || null,
      notes: form.elements.notes.value.trim().slice(0, 4000),
      created_by: session()?.id || null
    });
    if (error) return toast("Could not open the RTP case: " + error.message, "error");
    toast("Return-to-play case opened.", "success");
    await loadRtp(); renderPanel();
  }

  async function advanceRtp(id, stage) {
    const { error } = await sb().rpc("csw_advance_return_to_play", { p_case_id: id, p_stage: Number(stage), p_notes: "" });
    if (error) return toast("Could not update the RTP stage: " + error.message, "error");
    await loadRtp(); renderPanel();
  }

  async function saveRtpMedical(event, id, stage) {
    event.preventDefault();
    const form = event.target;
    const { error } = await sb().from("csw_return_to_play_cases").update({
      doctor_clearance: true,
      doctor_name: form.elements.doctor_name.value.trim().slice(0, 200),
      clearance_date: form.elements.clearance_date.value || new Date().toISOString().slice(0, 10),
      updated_at: new Date().toISOString()
    }).eq("id", id);
    if (error) return toast("Could not save the doctor clearance: " + error.message, "error");
    await sb().rpc("csw_advance_return_to_play", { p_case_id: id, p_stage: Number(stage), p_notes: "" });
    toast("Doctor clearance saved.", "success");
    await loadRtp(); renderPanel();
  }

  async function ackRtp(id) {
    const { error } = await sb().rpc("csw_coach_ack_return_to_play", { p_case_id: id });
    if (error) return toast("Could not acknowledge the plan: " + error.message, "error");
    await loadRtp(); renderPanel();
  }

  async function closeRtp(id) {
    const { error } = await sb().from("csw_return_to_play_cases").update({ status: "closed", updated_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast("Could not close the case: " + error.message, "error");
    await loadRtp(); renderPanel();
  }

  // ---------- Content approval ----------
  async function loadContent() {
    if (!sb()) return;
    const { data, error } = await sb().from("csw_content_versions").select("*").order("created_at", { ascending: false }).limit(300);
    if (error) throw new Error(error.message);
    ops.content = data || [];
  }

  function announcementOptions() {
    return (appState().announcements || []).map(item => `<option value="${esc(item.id)}">${esc(item.title || "Untitled")}</option>`).join("");
  }

  function renderContent() {
    return panel("Content Review & Version History", "Draft, review, publish, and restore announcements. Coaches can submit drafts; an AD publishes them.", `
      <div class="rounded-xl border border-slate-200 p-4 mb-4">
        <form onsubmit="AthleticsOps.saveContentDraft(event)" class="space-y-2">
          <div class="grid sm:grid-cols-2 gap-2">
            <select name="announcement_id" class="px-3 py-2 rounded-xl border border-slate-300 text-xs"><option value="">New announcement draft</option>${announcementOptions()}</select>
            <input name="tag" maxlength="80" placeholder="Tag, e.g. Schedule" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          </div>
          <input name="title" required maxlength="200" placeholder="Headline" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs" />
          <textarea name="body" rows="3" maxlength="5000" placeholder="Announcement details" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"></textarea>
          <div class="grid sm:grid-cols-2 gap-2"><input name="linkUrl" type="url" maxlength="1000" placeholder="Optional link URL" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" /><input name="linkText" maxlength="120" placeholder="Link label" class="px-3 py-2 rounded-xl border border-slate-300 text-xs" /></div>
          <button type="submit" class="px-4 py-2 rounded-xl bg-christwood-blue text-white text-xs font-bold">Save draft for review</button>
        </form>
      </div>
      <div class="space-y-3">
        ${ops.content.length ? ops.content.map(row => `<div class="rounded-xl border border-slate-200 p-3 text-xs">
          <div class="flex flex-wrap items-start justify-between gap-2"><div><span class="font-bold text-slate-900">${esc(row.title || "Untitled")}</span> ${chip(row.status, row.status === "published" ? "green" : row.status === "review" ? "amber" : row.status === "archived" ? "slate" : "sky")}<div class="text-[10px] text-slate-500">v${Number(row.version) || 1} · ${esc(fmtDate(row.created_at))}${row.content_id ? ` · ${esc(row.content_id)}` : ""}</div></div><div class="flex flex-wrap gap-2">${row.status === "draft" ? `<button type="button" onclick="AthleticsOps.submitContent('${esc(row.id)}')" class="text-[10px] font-bold text-sky-700">Submit for review</button>` : ""}${isAd() && row.status === "review" ? `<button type="button" onclick="AthleticsOps.publishContent('${esc(row.id)}')" class="text-[10px] font-bold text-emerald-700">Publish</button>` : ""}${isAd() ? `<button type="button" onclick="AthleticsOps.restoreContent('${esc(row.id)}')" class="text-[10px] font-bold text-violet-700">Restore</button>` : ""}</div></div>
          <p class="mt-2 text-[11px] text-slate-600 whitespace-pre-line">${esc((row.payload || {}).body || "")}</p>
        </div>`).join("") : `<p class="text-xs text-slate-500">No content versions yet.</p>`}
      </div>
    `);
  }

  async function saveContentDraft(event) {
    event.preventDefault();
    const form = event.target;
    const selectedId = form.elements.announcement_id.value;
    const existing = (appState().announcements || []).find(item => String(item.id) === String(selectedId));
    const contentId = selectedId || `announcement-${Date.now()}`;
    const payload = {
      title: form.elements.title.value.trim().slice(0, 200),
      body: form.elements.body.value.trim().slice(0, 5000),
      tag: form.elements.tag.value.trim().slice(0, 80) || existing?.tag || "Announcement",
      audienceRoles: existing?.audienceRoles || [],
      audienceGrades: existing?.audienceGrades || [],
      linkUrl: form.elements.linkUrl.value.trim().slice(0, 1000),
      linkText: form.elements.linkText.value.trim().slice(0, 120),
      expiresAt: existing?.expiresAt || "",
      urgent: existing?.urgent === true,
      pinned: existing?.pinned === true
    };
    if (!payload.title) return toast("Enter a headline.", "error");
    const { data: latest } = await sb().from("csw_content_versions").select("version").eq("content_type", "announcement").eq("content_id", contentId).order("version", { ascending: false }).limit(1);
    const version = (latest?.[0]?.version || 0) + 1;
    const { error } = await sb().from("csw_content_versions").insert({ content_type: "announcement", content_id: contentId, title: payload.title, payload, status: "draft", version, created_by: session()?.id || null });
    if (error) return toast("Could not save the draft: " + error.message, "error");
    toast("Draft saved.", "success");
    await loadContent(); renderPanel();
  }

  async function submitContent(id) {
    const { error } = await sb().from("csw_content_versions").update({ status: "review" }).eq("id", id);
    if (error) return toast("Could not submit the draft: " + error.message, "error");
    await loadContent(); renderPanel();
  }

  async function publishContent(id) {
    if (!isAd()) return;
    const row = ops.content.find(item => String(item.id) === String(id));
    if (!row) return;
    const payload = row.payload || {};
    const announcements = appState().announcements || [];
    const existing = announcements.find(item => String(item.id) === String(row.content_id));
    const next = {
      ...(existing || {}),
      id: row.content_id,
      title: payload.title || row.title || "Announcement",
      body: payload.body || "",
      tag: payload.tag || "Announcement",
      date: new Date().toISOString().slice(0, 10),
      audienceRoles: payload.audienceRoles || [],
      audienceGrades: payload.audienceGrades || [],
      linkUrl: payload.linkUrl || "",
      linkText: payload.linkText || "",
      expiresAt: payload.expiresAt || "",
      urgent: payload.urgent === true,
      pinned: payload.pinned === true
    };
    if (existing) Object.assign(existing, next);
    else announcements.unshift(next);
    appState().announcements = announcements;
    if (typeof persistState === "function") persistState();
    const { error } = await sb().from("csw_content_versions").update({ status: "published", published_at: new Date().toISOString(), reviewed_by: session()?.id || null, reviewed_at: new Date().toISOString() }).eq("id", id);
    if (error) return toast("Published in the portal, but the version log failed: " + error.message, "error");
    if (typeof renderAdminNews === "function") renderAdminNews();
    if (typeof renderPublicPortal === "function") renderPublicPortal();
    toast("Announcement published.", "success");
    await loadContent(); renderPanel();
  }

  async function restoreContent(id) {
    if (!isAd()) return;
    const row = ops.content.find(item => String(item.id) === String(id));
    if (!row) return;
    const payload = row.payload || {};
    const announcements = appState().announcements || [];
    const existing = announcements.find(item => String(item.id) === String(row.content_id));
    if (existing) Object.assign(existing, { title: payload.title || row.title, body: payload.body || "", tag: payload.tag || existing.tag, linkUrl: payload.linkUrl || "", linkText: payload.linkText || "" });
    else announcements.unshift({ id: row.content_id, title: payload.title || row.title || "Announcement", body: payload.body || "", tag: payload.tag || "Announcement", date: new Date().toISOString().slice(0, 10), ...payload });
    appState().announcements = announcements;
    if (typeof persistState === "function") persistState();
    const { data: latest } = await sb().from("csw_content_versions").select("version").eq("content_type", "announcement").eq("content_id", row.content_id).order("version", { ascending: false }).limit(1);
    const version = (latest?.[0]?.version || 0) + 1;
    await sb().from("csw_content_versions").insert({ content_type: "announcement", content_id: row.content_id, title: payload.title || row.title, payload, status: "published", version, created_by: session()?.id || null, published_at: new Date().toISOString() });
    if (typeof renderAdminNews === "function") renderAdminNews();
    if (typeof renderPublicPortal === "function") renderPublicPortal();
    toast("Previous version restored and published.", "success");
    await loadContent(); renderPanel();
  }

  // ---------- Shell ----------
  async function renderPanel() {
    let target = $("admin-panel-opsdesk");
    if (!target) {
      const host = $("admin-panels") || $("admin-view");
      if (!host) return;
      target = document.createElement("div");
      target.id = "admin-panel-opsdesk";
      target.className = "hidden space-y-6";
      host.appendChild(target);
    }
    target.classList.remove("hidden");
    target.innerHTML = `<div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p class="text-sm text-slate-500">Loading operations desk...</p></div>`;
    try {
      if (ops.tab === "profiles") {
        target.innerHTML = sectionTabs() + `<div id="opsdesk-profiles"></div>`;
        await window.AthleteProfile?.renderAdminPanel?.("opsdesk-profiles");
        return;
      }
      if (ops.tab === "compliance") await loadCompliance();
      if (ops.tab === "sponsors") await loadSponsors();
      if (ops.tab === "uniforms") await loadUniforms();
      if (ops.tab === "rtp") await loadRtp();
      if (ops.tab === "content") await loadContent();
      target.innerHTML = sectionTabs() + (ops.tab === "compliance" ? renderCompliance() : ops.tab === "sponsors" ? renderSponsors() : ops.tab === "uniforms" ? renderUniforms() : ops.tab === "rtp" ? renderRtp() : renderContent());
    } catch (error) {
      target.innerHTML = sectionTabs() + `<div class="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">Could not load the operations desk: ${esc(error.message)}</div>`;
    }
  }

  function setSection(section) {
    ops.tab = section;
    return renderPanel();
  }

  function setFilter(kind, value) {
    if (kind === "team") ops.teamFilter = value;
    if (kind === "level") ops.levelFilter = value;
    if (kind === "query") ops.query = value;
    const target = $("admin-panel-opsdesk");
    if (target) target.innerHTML = sectionTabs() + renderCompliance();
  }

  window.AthleticsOps = {
    renderPanel,
    setSection,
    setFilter,
    remind,
    openPortfolio,
    saveSponsor,
    editSponsor,
    cancelSponsorEdit,
    markSponsorPaid,
    deleteSponsor,
    saveUniform,
    returnUniform,
    markUniform,
    saveRtpCase,
    advanceRtp,
    saveRtpMedical,
    ackRtp,
    closeRtp,
    saveContentDraft,
    submitContent,
    publishContent,
    restoreContent
  };
})();
