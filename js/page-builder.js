let activeCustomPageSlug = null;
let pageBuilderDraft = null;
let pageBuilderIsNew = false;
let pageBuilderDragBlockId = null;
let pageDraftAutosaveTimer = null;
let pageDraftDirty = false;
let pageDraftLastSnapshot = "";

function setPageAutosaveStatus(text, tone = "text-emerald-600") {
  const status = document.getElementById("page-builder-autosave-status");
  if (!status) return;
  status.textContent = text;
  status.className = `ml-2 text-[11px] font-semibold ${tone}`;
}

function capturePageBuilderDraft() {
  if (!pageBuilderDraft) return null;
  const value = id => document.getElementById(id)?.value ?? "";
  return {
    ...pageBuilderDraft,
    title: value("page-builder-title-input"),
    slug: value("page-builder-slug-input"),
    navLabel: value("page-builder-nav-input"),
    summary: value("page-builder-summary-input"),
    status: value("page-builder-status-input") || pageBuilderDraft.status,
    blocks: pageBuilderDraft.blocks
  };
}

function persistPageBuilderDraft() {
  if (!pageBuilderDraft || !pageDraftDirty || !window.CswDrafts) return;
  const draft = capturePageBuilderDraft();
  const serialized = JSON.stringify(draft);
  if (serialized === pageDraftLastSnapshot) {
    pageDraftDirty = false;
    return;
  }
  if (!CswDrafts.save("page", draft.id, { draft, isNew: pageBuilderIsNew })) return;
  pageDraftLastSnapshot = serialized;
  pageDraftDirty = false;
  setPageAutosaveStatus(`Draft auto-saved ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
}

function startPageDraftAutosave() {
  if (!pageBuilderDraft) return;
  if (!window.CswDrafts) {
    setPageAutosaveStatus("Autosave unavailable", "text-rose-600");
    return;
  }
  stopPageDraftAutosave();
  window.CswDrafts.activate("page", pageBuilderDraft.id);
  pageDraftLastSnapshot = JSON.stringify(capturePageBuilderDraft());
  pageDraftDirty = false;
  setPageAutosaveStatus("Draft autosave on", "text-slate-500");
  pageDraftAutosaveTimer = window.setInterval(persistPageBuilderDraft, 1500);
}

function stopPageDraftAutosave() {
  if (pageDraftAutosaveTimer) window.clearInterval(pageDraftAutosaveTimer);
  pageDraftAutosaveTimer = null;
}

function markPageDraftDirty() {
  if (!pageBuilderDraft) return;
  pageDraftDirty = true;
  setPageAutosaveStatus("Unsaved changes — autosaving…", "text-amber-600");
}

if (typeof document !== "undefined" && document.addEventListener) {
  document.addEventListener("input", event => {
    if (event.target.closest("#page-editor-view")) markPageDraftDirty();
  });
  document.addEventListener("change", event => {
    if (event.target.closest("#page-editor-view")) markPageDraftDirty();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) persistPageBuilderDraft();
  });
}
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("pagehide", persistPageBuilderDraft);
}

const PAGE_FORM_FILE_ACCEPT = "image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv";
const PAGE_FORM_FILE_MAX_BYTES = 25 * 1024 * 1024;

function pageBlockTypeLabel(type) {
  return {
    heading: "Heading",
    text: "Text",
    image: "Image",
    button: "Button / Link",
    callout: "Callout Box",
    divider: "Divider",
    spacer: "Spacer",
    form: "Form"
  }[type] || "Block";
}

function safePageColor(value, fallback = "#0f172a") {
  const color = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function safePageLink(value) {
  const raw = String(value || "").trim();
  if (/^#(?:page|team)\/[A-Za-z0-9._~-]+$/.test(raw)) return raw;
  if (/^mailto:/i.test(raw)) {
    const email = safeEmailAddress(raw.slice(7));
    return email ? `mailto:${email}` : "";
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return "";
    return url.href;
  } catch {
    return "";
  }
}

function safePageImageUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return "";
    return url.href;
  } catch {
    return "";
  }
}

function slugifyPageTitle(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function uniquePageSlug(base, ignoreId = "") {
  const clean = slugifyPageTitle(base) || "page";
  let slug = clean;
  let suffix = 2;
  while (customPages.some(page => page.slug === slug && page.id !== ignoreId)) {
    slug = `${clean.slice(0, 74)}-${suffix}`;
    suffix += 1;
  }
  return slug;
}

function newPageBlock(type) {
  const id = `block-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  if (type === "heading") {
    return { id, type, text: "New section heading", level: "h2", color: "#0f172a", align: "left" };
  }
  if (type === "text") {
    return { id, type, text: "Add your text here. You can use line breaks to separate paragraphs.", color: "#334155", size: "base", align: "left" };
  }
  if (type === "image") {
    return { id, type, url: "", alt: "", caption: "", width: "full" };
  }
  if (type === "button") {
    return { id, type, label: "Learn more", url: "", style: "primary", align: "left" };
  }
  if (type === "callout") {
    return { id, type, title: "Important information", text: "Add the details you want to highlight.", background: "#eff6ff", color: "#0f172a" };
  }
  if (type === "divider") {
    return { id, type, color: "#cbd5e1" };
  }
  if (type === "spacer") {
    return { id, type, height: 24 };
  }
  return {
    id,
    type: "form",
    title: "Contact the Athletics Office",
    description: "Send a question to the Christwood School Athletics Department.",
    submitLabel: "Submit",
    successMessage: "Thank you! Your response was received.",
    submissionLimit: 0,
    fields: [
      { label: "Name", type: "text", required: true, optionsText: "" },
      { label: "Email", type: "email", required: true, optionsText: "" },
      { label: "Message", type: "textarea", required: false, optionsText: "" }
    ]
  };
}

function rowToCustomPage(row) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary || "",
    navLabel: row.nav_label || "",
    status: row.status || "draft",
    blocks: Array.isArray(row.blocks) ? row.blocks : [],
    sortOrder: Number(row.sort_order || 0),
    updatedAt: row.updated_at || ""
  };
}

async function loadCustomPages() {
  if (!supabaseClient) return false;
  const { data, error } = await supabaseClient
    .from("csw_custom_pages")
    .select("id, slug, title, summary, nav_label, status, blocks, sort_order, updated_at")
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true });
  if (error) {
    console.error("Could not load custom pages:", error.message);
    return false;
  }
  customPages = (data || []).map(rowToCustomPage);
  renderCustomPages();
  if (getCustomPageRouteSlug()) syncCustomPageWithLocation();
  return true;
}

function getPublishedCustomPages() {
  return customPages.filter(page => page.status === "published");
}

function getCustomPageRouteSlug() {
  const match = window.location.hash.match(/^#page\/([^/]+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

function renderCustomPages() {
  const published = getPublishedCustomPages();
  const section = document.getElementById("custom-pages-section");
  if (section) section.classList.toggle("hidden", published.length === 0);
  ["nav-pages-btn", "mobile-nav-pages-btn"].forEach(id => {
    const button = document.getElementById(id);
    if (button) button.classList.toggle("hidden", published.length === 0);
  });
  const grid = document.getElementById("custom-pages-grid");
  if (grid) {
    grid.innerHTML = published.map(page => `
      <article class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
        <div>
          <span class="text-[11px] font-bold uppercase tracking-wider text-christwood-royal">Department Page</span>
          <h3 class="font-display text-2xl font-bold text-christwood-blue uppercase mt-1">${escapeHtml(page.title)}</h3>
          <p class="text-sm text-slate-600 mt-2">${escapeHtml(page.summary || "Open this page for more information from Christwood Athletics.")}</p>
        </div>
        <div class="pt-4 mt-4 border-t border-slate-100 flex justify-end">
          <button type="button" data-ui-action="openCustomPage" data-page-slug="${escapeHtml(page.slug)}" class="px-3.5 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold transition">Open Page →</button>
        </div>
      </article>
    `).join("");
  }
  if (activeCustomPageSlug && !document.getElementById("custom-page-view")?.classList.contains("hidden")) {
    const active = customPages.find(page => page.slug === activeCustomPageSlug);
    if (active) renderCustomPageView(active);
  }
}

function syncCustomPageWithLocation() {
  const slug = getCustomPageRouteSlug();
  if (!slug) {
    if (activeCustomPageSlug) {
      activeCustomPageSlug = null;
      switchMainView("public", true);
    }
    return;
  }
  if (!customPages.length) return;
  const page = customPages.find(item => item.slug === slug);
  if (!page || (page.status !== "published" && currentSession?.role !== "AD")) {
    history.replaceState(null, "", window.location.pathname + window.location.search);
    if (activeCustomPageSlug) closeCustomPage();
    return;
  }
  if (activeCustomPageSlug !== slug || document.getElementById("custom-page-view")?.classList.contains("hidden")) {
    openCustomPage(slug, true);
  }
}

function openCustomPage(slug, fromHistory = false) {
  const page = customPages.find(item => item.slug === slug);
  if (!page || (page.status !== "published" && currentSession?.role !== "AD")) {
    showToast("That page is not available.", "error");
    return;
  }
  activeSportPageId = null;
  activeCustomPageSlug = slug;
  ["public-view", "sport-detail-view", "big-event-view", "page-editor-view", "big-event-editor-view", "team-chat-view", "student-portal-view", "feature-guide-view", "admin-view"].forEach(id => {
    document.getElementById(id)?.classList.add("hidden");
  });
  document.getElementById("custom-page-view")?.classList.remove("hidden");
  if (typeof setPortalDocumentTitle === "function") setPortalDocumentTitle(page.title);
  renderCustomPageView(page);
  if (!fromHistory) {
    history.pushState({ christwoodCustomPage: true, slug }, "", `#page/${encodeURIComponent(slug)}`);
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function closeCustomPage() {
  activeCustomPageSlug = null;
  if (getCustomPageRouteSlug()) {
    history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  if (typeof setPortalDocumentTitle === "function") setPortalDocumentTitle("");
  switchMainView("public", true);
  scrollToSection("custom-pages-section");
}

function renderCustomPageView(page) {
  document.getElementById("custom-page-title").textContent = page.title;
  const summary = document.getElementById("custom-page-summary");
  if (summary) {
    summary.textContent = page.summary || "";
    summary.classList.toggle("hidden", !page.summary);
  }
  const content = document.getElementById("custom-page-content");
  if (!content) return;
  const blocks = Array.isArray(page.blocks) ? page.blocks : [];
  content.innerHTML = blocks.length
    ? blocks.map(block => renderCustomPageBlock(block, page)).join("")
    : `<p class="text-sm text-slate-500">This page does not have any content yet.</p>`;
}

function renderCustomPageBlock(block, page) {
  if (!block || typeof block !== "object") return "";
  if (block.type === "heading") {
    const level = ["h2", "h3", "h4"].includes(block.level) ? block.level : "h2";
    const className = level === "h2"
      ? "font-display text-3xl sm:text-4xl font-bold uppercase"
      : level === "h3"
        ? "font-display text-2xl font-bold uppercase"
        : "font-display text-xl font-bold uppercase";
    return `<${level} class="${className}" style="color:${safePageColor(block.color)};text-align:${["left", "center", "right"].includes(block.align) ? block.align : "left"}">${escapeHtml(block.text || "")}</${level}>`;
  }
  if (block.type === "text") {
    const sizeClass = { sm: "text-sm", base: "text-base", lg: "text-lg" }[block.size] || "text-base";
    return `<p class="${sizeClass} leading-relaxed whitespace-pre-line" style="color:${safePageColor(block.color, "#334155")};text-align:${["left", "center", "right"].includes(block.align) ? block.align : "left"}">${escapeHtml(block.text || "")}</p>`;
  }
  if (block.type === "image") {
    const url = safePageImageUrl(block.url);
    if (!url) return "";
    const widthClass = { full: "w-full", "75": "w-full sm:w-3/4", "50": "w-full sm:w-1/2" }[block.width] || "w-full";
    return `<figure class="text-center">
      <img src="${escapeHtml(url)}" alt="${escapeHtml(block.alt || "")}" class="mx-auto ${widthClass} rounded-2xl border border-slate-200 shadow-sm" loading="lazy" />
      ${block.caption ? `<figcaption class="text-xs text-slate-500 mt-2">${escapeHtml(block.caption)}</figcaption>` : ""}
    </figure>`;
  }
  if (block.type === "button") {
    const url = safePageLink(block.url);
    if (!url) return "";
    const styleClass = {
      primary: "bg-christwood-blue text-white hover:bg-christwood-royal",
      secondary: "bg-sky-100 text-christwood-blue border border-sky-200 hover:bg-sky-200",
      outline: "bg-white text-christwood-blue border border-christwood-blue hover:bg-sky-50"
    }[block.style] || "bg-christwood-blue text-white hover:bg-christwood-royal";
    const align = ["left", "center", "right"].includes(block.align) ? block.align : "left";
    return `<div style="text-align:${align}"><a href="${escapeHtml(url)}" ${url.startsWith("#") ? "" : 'target="_blank" rel="noopener noreferrer"'} class="inline-flex items-center justify-center px-5 py-3 rounded-xl text-sm font-bold transition ${styleClass}">${escapeHtml(block.label || "Learn more")}</a></div>`;
  }
  if (block.type === "callout") {
    return `<div class="rounded-2xl border border-slate-200 p-5" style="background:${safePageColor(block.background, "#eff6ff")};color:${safePageColor(block.color, "#0f172a")}">
      ${block.title ? `<h3 class="font-display text-xl font-bold uppercase">${escapeHtml(block.title)}</h3>` : ""}
      <p class="text-sm leading-relaxed whitespace-pre-line mt-1">${escapeHtml(block.text || "")}</p>
    </div>`;
  }
  if (block.type === "divider") {
    return `<hr class="border-t" style="border-color:${safePageColor(block.color, "#cbd5e1")}" />`;
  }
  if (block.type === "spacer") {
    const height = Math.min(240, Math.max(8, Number(block.height) || 24));
    return `<div style="height:${height}px" aria-hidden="true"></div>`;
  }
  if (block.type === "form") {
    return renderCustomPageFormBlock(block, page);
  }
  return "";
}

function renderCustomPageFormBlock(block, page) {
  const fields = Array.isArray(block.fields) ? block.fields.filter(field => String(field.label || "").trim()) : [];
  if (!fields.length) return "";
  const limit = Number(block.submissionLimit) > 0 ? Math.min(100, Math.floor(Number(block.submissionLimit))) : 0;
  const reached = limit > 0 && getLocalFormSubmissionCount(`${page.id}:${block.id}`) >= limit;
  return `<div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
    ${block.title ? `<h3 class="font-display text-2xl font-bold text-christwood-blue uppercase">${escapeHtml(block.title)}</h3>` : ""}
    ${block.description ? `<p class="text-sm text-slate-600 mt-1">${escapeHtml(block.description)}</p>` : ""}
    ${limit > 0 ? `<p class="text-[11px] font-semibold text-slate-500 mt-1">Limit: ${limit} submission${limit === 1 ? "" : "s"} per person.</p>` : ""}
    ${reached
      ? `<div class="mt-4 rounded-xl border border-slate-200 bg-slate-100 p-4 text-sm font-semibold text-slate-700">You have reached the submission limit for this form.</div>`
      : `<form data-ui-submit="submitCustomPageForm" data-page-id="${escapeHtml(page.id)}" data-block-id="${escapeHtml(block.id)}" class="space-y-3 mt-4">
      <input type="text" name="__hp" class="hidden" tabindex="-1" autocomplete="off" aria-hidden="true" />
      ${fields.map((field, index) => renderCustomPageFormField(field, index)).join("")}
      <button type="submit" class="px-5 py-2.5 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-sm font-bold">${escapeHtml(block.submitLabel || "Submit")}</button>
    </form>`}
  </div>`;
}

function renderCustomPageFormField(field, index) {
  const label = escapeHtml(field.label || "");
  const name = `field_${index}`;
  const required = field.required ? "required" : "";
  const labelHtml = `<label class="block text-xs font-bold uppercase text-slate-600 mb-1">${label}${field.required ? ' <span class="text-rose-600">*</span>' : ""}</label>`;
  const common = `name="${name}" data-field-label="${label}" ${required}`;
  if (field.type === "textarea") {
    return `<div>${labelHtml}<textarea ${common} rows="4" maxlength="4000" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"></textarea></div>`;
  }
  if (field.type === "select") {
    const options = String(field.optionsText || "").split(/[,\n]/).map(option => option.trim()).filter(Boolean);
    return `<div>${labelHtml}<select ${common} class="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm">
      <option value="">Choose an option</option>
      ${options.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join("")}
    </select></div>`;
  }
  if (field.type === "checkbox") {
    return `<label class="flex items-center gap-2 text-sm font-semibold text-slate-700"><input type="checkbox" ${common} value="Yes" class="rounded text-christwood-blue" />${label}</label>`;
  }
  if (field.type === "file") {
    return `<div>${labelHtml}<input type="file" ${common} accept="${PAGE_FORM_FILE_ACCEPT}" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" /><p class="text-[11px] text-slate-500 mt-1">Photos, videos, PDFs, documents, or spreadsheets. Maximum 25 MB.</p></div>`;
  }
  const inputType = field.type === "email" ? "email" : field.type === "phone" ? "tel" : "text";
  return `<div>${labelHtml}<input type="${inputType}" ${common} maxlength="500" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm" /></div>`;
}

async function submitCustomPageForm(event, target) {
  const form = event.target;
  const pageId = target.dataset.pageId;
  const blockId = target.dataset.blockId;
  if (!supabaseClient) {
    showToast("The form could not be submitted because the cloud connection is unavailable.", "error");
    return;
  }
  if (form.querySelector('[name="__hp"]')?.value) return;

  const page = customPages.find(item => item.id === pageId);
  const block = page?.blocks?.find(item => item.id === blockId);
  if (!block) {
    showToast("This form is no longer available.", "error");
    return;
  }
  const limit = Number(block.submissionLimit) > 0 ? Math.min(100, Math.floor(Number(block.submissionLimit))) : 0;
  if (limit > 0 && getLocalFormSubmissionCount(`${pageId}:${blockId}`) >= limit) {
    showToast("You have reached the submission limit for this form.", "info");
    return;
  }

  const payload = {};
  let missing = "";
  try {
    for (const input of form.querySelectorAll("[data-field-label]")) {
      const label = input.dataset.fieldLabel || "Field";
      if (input.type === "checkbox") {
        if (input.required && !input.checked && !missing) missing = label;
        payload[label] = input.checked ? "Yes" : "No";
        continue;
      }
      if (input.type === "file") {
        const file = input.files?.[0];
        if (input.required && !file && !missing) missing = label;
        payload[label] = file
          ? await uploadPublicFormFile(file, `page-forms/${pageId}/${blockId}`)
          : "";
        continue;
      }
      const value = String(input.value || "").trim();
      if (input.required && !value && !missing) missing = label;
      payload[label] = value;
    }
  } catch (error) {
    showToast(error?.message || "The file could not be uploaded.", "error");
    return;
  }
  if (missing) {
    showToast(`Please complete the required field: ${missing}`, "error");
    return;
  }

  const submittedBy = currentSession
    ? `${currentSession.name || "Christwood User"} (${currentSession.email || currentSession.id || "signed in"})`
    : "Public Visitor";
  const { data, error } = await supabaseClient.rpc("submit_custom_page_form", {
    p_page_id: pageId,
    p_block_id: blockId,
    p_submitter_key: getFormSubmitterKey(),
    p_submitted_by: submittedBy,
    p_payload: payload
  });
  if (error) {
    console.error("Could not submit page form:", error.message);
    if (/submission limit/i.test(error.message)) {
      setLocalFormSubmissionCount(`${pageId}:${blockId}`, limit || 1);
    }
    showToast("Could not submit the form: " + error.message, "error");
    return;
  }

  incrementLocalFormSubmissionCount(`${pageId}:${blockId}`);
  if (data && data.remaining === 0) setLocalFormSubmissionCount(`${pageId}:${blockId}`, limit);
  if (data?.id && typeof sendSubmissionPush === "function") {
    void sendSubmissionPush("page_form", data.id);
  }

  const success = document.createElement("div");
  success.className = "rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm font-semibold text-emerald-900";
  success.textContent = block?.successMessage || "Thank you! Your response was received.";
  form.replaceWith(success);
}

function renderAdminPages() {
  const container = document.getElementById("admin-pages-list");
  if (!container || currentSession?.role !== "AD") return;
  if (!customPages.length) {
    container.innerHTML = `<p class="text-sm text-slate-500 sm:col-span-2">No custom pages yet. Create one to publish department information without editing code.</p>`;
    return;
  }
  container.innerHTML = customPages.map(page => `
    <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between gap-3 cursor-pointer hover:border-christwood-royal hover:shadow-sm transition" role="button" tabindex="0" onclick="openPageBuilderFromCard(event, '${escapeHtml(page.id)}')" onkeydown="if((event.key==='Enter'||event.key===' ')&&!event.target.closest('button,a,input,select,textarea')){event.preventDefault();openPageBuilder('${escapeHtml(page.id)}')}">
      <div>
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="font-bold text-christwood-blue">${escapeHtml(page.title)}</h3>
            <p class="text-[11px] text-slate-500 mt-0.5">#page/${escapeHtml(page.slug)} • ${page.blocks.length} block${page.blocks.length === 1 ? "" : "s"}</p>
          </div>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${page.status === "published" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}">${page.status}</span>
        </div>
        ${page.summary ? `<p class="text-xs text-slate-600 mt-2">${escapeHtml(page.summary)}</p>` : ""}
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" data-ui-action="editCustomPage" data-page-id="${escapeHtml(page.id)}" class="px-3 py-1.5 rounded-lg bg-christwood-blue text-white text-xs font-bold hover:bg-christwood-royal">Edit</button>
        <button type="button" data-ui-action="previewCustomPage" data-page-id="${escapeHtml(page.id)}" class="px-3 py-1.5 rounded-lg bg-white text-christwood-blue border border-slate-300 text-xs font-bold hover:bg-slate-50">Preview</button>
        <button type="button" data-ui-action="toggleCustomPageStatus" data-page-id="${escapeHtml(page.id)}" class="px-3 py-1.5 rounded-lg bg-sky-100 text-christwood-blue text-xs font-bold hover:bg-sky-200">${page.status === "published" ? "Unpublish" : "Publish"}</button>
        <button type="button" data-ui-action="openPageSubmissions" data-page-id="${escapeHtml(page.id)}" class="px-3 py-1.5 rounded-lg bg-white text-slate-700 border border-slate-300 text-xs font-bold hover:bg-slate-50">Responses</button>
        <button type="button" data-ui-action="deleteCustomPage" data-page-id="${escapeHtml(page.id)}" class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100">Delete</button>
      </div>
    </div>
  `).join("");
}

function showPageEditorView() {
  ["public-view", "sport-detail-view", "custom-page-view", "big-event-view", "big-event-editor-view", "team-chat-view", "student-portal-view", "parent-portal-view", "feature-guide-view", "admin-view", "attendance-checkin-view"].forEach(id => {
    document.getElementById(id)?.classList.add("hidden");
  });
  document.getElementById("page-editor-view")?.classList.remove("hidden");
  document.body.classList.remove("overflow-hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function closePageBuilder({ clearDraft = false } = {}) {
  const draftId = pageBuilderDraft?.id;
  stopPageDraftAutosave();
  if (draftId && window.CswDrafts) {
    if (clearDraft) CswDrafts.clear("page", draftId);
    else CswDrafts.clearActive("page", draftId);
  }
  pageBuilderDraft = null;
  pageBuilderIsNew = false;
  pageDraftDirty = false;
  setPageAutosaveStatus("");
  document.getElementById("page-editor-view")?.classList.add("hidden");
  if (typeof openAdminWorkspace === "function") openAdminWorkspace("pages", { preserveScroll: true, switchOptions: { scroll: false } });
  else {
    if (typeof switchMainView === "function") switchMainView("admin", true);
    if (typeof switchAdminTab === "function") switchAdminTab("pages", { scroll: false });
  }
}

function openPageBuilderFromCard(event, pageId) {
  if (event.target.closest("button, a, input, select, textarea")) return;
  openPageBuilder(pageId);
}

function openPageBuilder(pageId = "", restoredDraft = null) {
  if (currentSession?.role !== "AD") {
    showToast("Only an Athletic Director can build pages.", "error");
    return;
  }
  const existing = pageId ? customPages.find(page => page.id === pageId) : null;
  const stored = !restoredDraft && pageId ? window.CswDrafts?.load("page", pageId) : null;
  const draftToRestore = restoredDraft?.draft || stored?.data?.draft || null;
  if (draftToRestore) {
    pageBuilderDraft = JSON.parse(JSON.stringify(draftToRestore));
    pageBuilderIsNew = Boolean(restoredDraft ? restoredDraft.isNew : stored?.data?.isNew);
  } else if (existing) {
    pageBuilderDraft = JSON.parse(JSON.stringify(existing));
    pageBuilderIsNew = false;
  } else {
    pageBuilderDraft = {
      id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      slug: "",
      title: "",
      summary: "",
      navLabel: "",
      status: "draft",
      blocks: [newPageBlock("heading"), newPageBlock("text")],
      sortOrder: customPages.length
    };
    pageBuilderIsNew = true;
  }
  showPageEditorView();
  document.getElementById("page-builder-title").textContent = pageBuilderIsNew ? "Create New Page" : `Edit: ${pageBuilderDraft.title}`;
  document.getElementById("page-builder-title-input").value = pageBuilderDraft.title;
  document.getElementById("page-builder-slug-input").value = pageBuilderDraft.slug;
  document.getElementById("page-builder-nav-input").value = pageBuilderDraft.navLabel || "";
  document.getElementById("page-builder-status-input").value = pageBuilderDraft.status;
  document.getElementById("page-builder-summary-input").value = pageBuilderDraft.summary || "";
  document.getElementById("page-builder-delete-btn").classList.toggle("hidden", pageBuilderIsNew);
  renderPageBuilderBlocks();
  startPageDraftAutosave();
  if (draftToRestore) {
    setPageAutosaveStatus("Unsaved draft restored", "text-sky-600");
    showToast("Unsaved page draft restored.", "info");
  }
}

function pageBuilderInput(block, field, label, options = {}) {
  const type = options.type || "text";
  const value = options.value !== undefined ? options.value : (block[field] ?? "");
  if (type === "textarea") {
    return `<label class="block text-xs font-bold uppercase text-slate-600">${label}<textarea rows="${options.rows || 3}" data-ui-event="input" data-ui-action="pageBuilderAction" data-page-action="updateField" data-block-id="${escapeHtml(block.id)}" data-page-field="${field}" class="block mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">${escapeHtml(value)}</textarea></label>`;
  }
  if (type === "select") {
    return `<label class="block text-xs font-bold uppercase text-slate-600">${label}<select data-ui-event="change" data-ui-action="pageBuilderAction" data-page-action="updateField" data-block-id="${escapeHtml(block.id)}" data-page-field="${field}" class="block mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm">${(options.options || []).map(option => `<option value="${escapeHtml(option.value)}" ${String(value) === String(option.value) ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}</select></label>`;
  }
  if (type === "color") {
    return `<label class="block text-xs font-bold uppercase text-slate-600">${label}<input type="color" value="${safePageColor(value)}" data-ui-event="input" data-ui-action="pageBuilderAction" data-page-action="updateField" data-block-id="${escapeHtml(block.id)}" data-page-field="${field}" class="block mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white" /></label>`;
  }
  return `<label class="block text-xs font-bold uppercase text-slate-600">${label}<input type="${type}" value="${escapeHtml(value)}" ${options.maxlength ? `maxlength="${options.maxlength}"` : ""} ${options.placeholder ? `placeholder="${escapeHtml(options.placeholder)}"` : ""} data-ui-event="input" data-ui-action="pageBuilderAction" data-page-action="updateField" data-block-id="${escapeHtml(block.id)}" data-page-field="${field}" class="block mt-1 w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" /></label>`;
}

function pageBuilderBlockShell(block, body) {
  return `<div draggable="true" data-page-block="${escapeHtml(block.id)}" class="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
    <div class="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
      <div class="flex items-center gap-2">
        <span class="cursor-grab text-slate-400 select-none" title="Drag to reorder">⋮⋮</span>
        <span class="text-xs font-bold uppercase tracking-wider text-slate-600">${pageBlockTypeLabel(block.type)}</span>
      </div>
      <div class="flex items-center gap-1">
        <button type="button" data-ui-action="pageBuilderAction" data-page-action="moveUp" data-block-id="${escapeHtml(block.id)}" class="px-2 py-1 rounded text-xs text-slate-600 hover:bg-white" title="Move up">↑</button>
        <button type="button" data-ui-action="pageBuilderAction" data-page-action="moveDown" data-block-id="${escapeHtml(block.id)}" class="px-2 py-1 rounded text-xs text-slate-600 hover:bg-white" title="Move down">↓</button>
        <button type="button" data-ui-action="pageBuilderAction" data-page-action="duplicateBlock" data-block-id="${escapeHtml(block.id)}" class="px-2 py-1 rounded text-xs text-slate-600 hover:bg-white" title="Duplicate">Duplicate</button>
        <button type="button" data-ui-action="pageBuilderAction" data-page-action="removeBlock" data-block-id="${escapeHtml(block.id)}" class="px-2 py-1 rounded text-xs text-rose-600 hover:bg-rose-50" title="Delete block">✕</button>
      </div>
    </div>
    <div class="p-3 space-y-3">${body}</div>
  </div>`;
}

function renderPageBuilderBlocks() {
  const container = document.getElementById("page-builder-blocks");
  if (!container || !pageBuilderDraft) return;
  const blocks = Array.isArray(pageBuilderDraft.blocks) ? pageBuilderDraft.blocks : [];
  if (!blocks.length) {
    container.innerHTML = `<div class="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Add a block from the left to start building this page.</div>`;
    return;
  }
  container.innerHTML = blocks.map(block => {
    let body = "";
    if (block.type === "heading") {
      body = `${pageBuilderInput(block, "text", "Heading text", { maxlength: 160 })}<div class="grid grid-cols-3 gap-2">
        ${pageBuilderInput(block, "level", "Size", { type: "select", options: [{ value: "h2", label: "Large" }, { value: "h3", label: "Medium" }, { value: "h4", label: "Small" }] })}
        ${pageBuilderInput(block, "color", "Color", { type: "color" })}
        ${pageBuilderInput(block, "align", "Alignment", { type: "select", options: [{ value: "left", label: "Left" }, { value: "center", label: "Center" }, { value: "right", label: "Right" }] })}
      </div>`;
    } else if (block.type === "text") {
      body = `${pageBuilderInput(block, "text", "Text", { type: "textarea", rows: 5 })}<div class="grid grid-cols-3 gap-2">
        ${pageBuilderInput(block, "size", "Text size", { type: "select", options: [{ value: "sm", label: "Small" }, { value: "base", label: "Normal" }, { value: "lg", label: "Large" }] })}
        ${pageBuilderInput(block, "color", "Color", { type: "color" })}
        ${pageBuilderInput(block, "align", "Alignment", { type: "select", options: [{ value: "left", label: "Left" }, { value: "center", label: "Center" }, { value: "right", label: "Right" }] })}
      </div>`;
    } else if (block.type === "image") {
      body = `<div class="grid sm:grid-cols-2 gap-2">
        <label class="block text-xs font-bold uppercase text-slate-600">Upload image<input type="file" accept="image/*" data-ui-event="change" data-ui-action="pageBuilderAction" data-page-action="uploadImage" data-block-id="${escapeHtml(block.id)}" class="block mt-1 w-full text-xs text-slate-600" /></label>
        ${pageBuilderInput(block, "url", "Or paste an image URL", { type: "url", placeholder: "https://..." })}
      </div>
      <div class="grid sm:grid-cols-2 gap-2">
        ${pageBuilderInput(block, "alt", "Alt text", { maxlength: 160 })}
        ${pageBuilderInput(block, "caption", "Caption (optional)", { maxlength: 200 })}
      </div>
      ${pageBuilderInput(block, "width", "Image width", { type: "select", options: [{ value: "full", label: "Full width" }, { value: "75", label: "75% width" }, { value: "50", label: "50% width" }] })}
      ${safePageImageUrl(block.url) ? `<img src="${escapeHtml(safePageImageUrl(block.url))}" alt="Preview" class="max-h-40 rounded-lg border border-slate-200 object-cover" />` : `<p class="text-xs text-slate-500">Upload an image or paste a public HTTPS image URL.</p>`}`;
    } else if (block.type === "button") {
      body = `<div class="grid sm:grid-cols-2 gap-2">
        ${pageBuilderInput(block, "label", "Button label", { maxlength: 80 })}
        ${pageBuilderInput(block, "url", "Link (https://, mailto:, #team/..., or #page/...)", { placeholder: "https://..." })}
      </div>
      <div class="grid sm:grid-cols-2 gap-2">
        ${pageBuilderInput(block, "style", "Style", { type: "select", options: [{ value: "primary", label: "Solid blue" }, { value: "secondary", label: "Light blue" }, { value: "outline", label: "Outline" }] })}
        ${pageBuilderInput(block, "align", "Alignment", { type: "select", options: [{ value: "left", label: "Left" }, { value: "center", label: "Center" }, { value: "right", label: "Right" }] })}
      </div>`;
    } else if (block.type === "callout") {
      body = `${pageBuilderInput(block, "title", "Title", { maxlength: 120 })}${pageBuilderInput(block, "text", "Text", { type: "textarea", rows: 3 })}<div class="grid grid-cols-2 gap-2">${pageBuilderInput(block, "background", "Background", { type: "color" })}${pageBuilderInput(block, "color", "Text color", { type: "color" })}</div>`;
    } else if (block.type === "divider") {
      body = pageBuilderInput(block, "color", "Line color", { type: "color" });
    } else if (block.type === "spacer") {
      body = pageBuilderInput(block, "height", "Height in pixels (8–240)", { type: "number", placeholder: "24" });
    } else if (block.type === "form") {
      const fields = Array.isArray(block.fields) ? block.fields : [];
      body = `<div class="grid sm:grid-cols-2 gap-2">
        ${pageBuilderInput(block, "title", "Form title", { maxlength: 120 })}
        ${pageBuilderInput(block, "submitLabel", "Submit button label", { maxlength: 40 })}
      </div>
      ${pageBuilderInput(block, "description", "Description", { type: "textarea", rows: 2 })}
      ${pageBuilderInput(block, "successMessage", "Success message", { type: "textarea", rows: 2 })}
      <div class="grid sm:grid-cols-2 gap-2">
        ${pageBuilderInput(block, "submissionLimit", "Submissions per person (0 = unlimited)", { type: "number", placeholder: "0" })}
      </div>
      <div class="space-y-2">
        <p class="text-xs font-bold uppercase text-slate-600">Form fields</p>
        ${fields.map((field, index) => `<div class="grid sm:grid-cols-12 gap-2 items-end rounded-lg border border-slate-200 bg-slate-50 p-2">
          <div class="sm:col-span-4">${pageBuilderInput({ id: block.id }, "label", "Label", { maxlength: 80, value: field.label }).replace('data-page-action="updateField"', `data-page-action="updateFormField" data-form-field-index="${index}"`)}</div>
          <div class="sm:col-span-3"><label class="block text-xs font-bold uppercase text-slate-600">Type<select data-ui-event="change" data-ui-action="pageBuilderAction" data-page-action="updateFormField" data-block-id="${escapeHtml(block.id)}" data-form-field-index="${index}" data-page-field="type" class="block mt-1 w-full px-2 py-2 rounded-lg border border-slate-300 bg-white text-xs">${[{ value: "text", label: "Short text" }, { value: "email", label: "Email" }, { value: "phone", label: "Phone" }, { value: "textarea", label: "Long text" }, { value: "select", label: "Dropdown" }, { value: "checkbox", label: "Checkbox" }, { value: "file", label: "File / Media Upload" }].map(option => `<option value="${option.value}" ${field.type === option.value ? "selected" : ""}>${option.label}</option>`).join("")}</select></label></div>
          <div class="sm:col-span-3">${pageBuilderInput({ id: block.id }, "optionsText", "Choices (comma separated)", { maxlength: 300, value: field.optionsText }).replace('data-page-action="updateField"', `data-page-action="updateFormField" data-form-field-index="${index}"`)}</div>
          <div class="sm:col-span-2 flex items-center justify-between gap-1 pb-1">
            <label class="flex items-center gap-1 text-[11px] font-bold text-slate-600"><input type="checkbox" ${field.required ? "checked" : ""} data-ui-event="change" data-ui-action="pageBuilderAction" data-page-action="updateFormField" data-block-id="${escapeHtml(block.id)}" data-form-field-index="${index}" data-page-field="required" class="rounded text-christwood-blue" />Required</label>
            <button type="button" data-ui-action="pageBuilderAction" data-page-action="removeFormField" data-block-id="${escapeHtml(block.id)}" data-form-field-index="${index}" class="text-xs font-bold text-rose-600 hover:underline">✕</button>
          </div>
        </div>`).join("")}
        <button type="button" data-ui-action="pageBuilderAction" data-page-action="addFormField" data-block-id="${escapeHtml(block.id)}" class="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">+ Add field</button>
      </div>`;
    }
    return pageBuilderBlockShell(block, body);
  }).join("") + `<div data-page-builder-drop-end class="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs font-bold text-slate-400">Drop a block here to move it to the end</div>`;
  attachPageBuilderDragEvents();
  if (pageDraftAutosaveTimer) markPageDraftDirty();
}

function attachPageBuilderDragEvents() {
  const container = document.getElementById("page-builder-blocks");
  if (!container) return;
  container.querySelectorAll("[data-page-block]").forEach(card => {
    card.addEventListener("dragstart", event => {
      pageBuilderDragBlockId = card.dataset.pageBlock;
      event.dataTransfer.effectAllowed = "move";
      card.classList.add("opacity-50");
    });
    card.addEventListener("dragend", () => {
      pageBuilderDragBlockId = null;
      card.classList.remove("opacity-50");
    });
    card.addEventListener("dragover", event => {
      event.preventDefault();
      card.classList.add("ring-2", "ring-christwood-royal");
    });
    card.addEventListener("dragleave", () => card.classList.remove("ring-2", "ring-christwood-royal"));
    card.addEventListener("drop", event => {
      event.preventDefault();
      card.classList.remove("ring-2", "ring-christwood-royal");
      reorderPageBuilderBlock(pageBuilderDragBlockId, card.dataset.pageBlock);
    });
  });
  const endZone = container.querySelector("[data-page-builder-drop-end]");
  if (endZone) {
    endZone.addEventListener("dragover", event => {
      event.preventDefault();
      endZone.classList.add("border-christwood-royal", "text-christwood-blue");
    });
    endZone.addEventListener("dragleave", () => endZone.classList.remove("border-christwood-royal", "text-christwood-blue"));
    endZone.addEventListener("drop", event => {
      event.preventDefault();
      endZone.classList.remove("border-christwood-royal", "text-christwood-blue");
      movePageBuilderBlockToEnd(pageBuilderDragBlockId);
    });
  }
}

function movePageBuilderBlockToEnd(blockId) {
  if (!pageBuilderDraft || !blockId) return;
  const index = pageBuilderDraft.blocks.findIndex(block => block.id === blockId);
  if (index < 0 || index === pageBuilderDraft.blocks.length - 1) return;
  const [moved] = pageBuilderDraft.blocks.splice(index, 1);
  pageBuilderDraft.blocks.push(moved);
  renderPageBuilderBlocks();
}

function reorderPageBuilderBlock(draggedId, targetId) {
  if (!pageBuilderDraft || !draggedId || !targetId || draggedId === targetId) return;
  const blocks = pageBuilderDraft.blocks;
  const from = blocks.findIndex(block => block.id === draggedId);
  const target = blocks.findIndex(block => block.id === targetId);
  if (from < 0 || target < 0) return;
  const [moved] = blocks.splice(from, 1);
  blocks.splice(from < target ? target - 1 : target, 0, moved);
  renderPageBuilderBlocks();
}

async function uploadPageImage(blockId, file) {
  if (!file || !pageBuilderDraft) return;
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
    showToast("Choose a JPEG, PNG, WebP, or GIF image.", "error");
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    showToast("Images must be 5 MB or smaller.", "error");
    return;
  }
  if (!supabaseClient) {
    showToast("Cloud connection is unavailable; the image was not uploaded.", "error");
    return;
  }
  const block = pageBuilderDraft.blocks.find(item => item.id === blockId);
  if (!block) return;
  const extension = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `pages/${pageBuilderDraft.id}/${blockId}-${Date.now()}.${extension}`;
  showToast("Uploading image...", "info");

  const previousUrl = safePageImageUrl(block.url);
  const previousStoragePath = block.mediaStoragePath ||
    getCloudinaryStorageRefFromUrl(block.url) ||
    "";
  let uploaded;
  if (isCloudinaryMediaEnabled()) {
    uploaded = await uploadCloudinaryMediaObject(file, path);
    if (!uploaded.ok) {
      showToast("Could not upload image: " + uploaded.error, "error");
      return;
    }
  } else {
    const { error } = await supabaseClient.storage.from("page-media").upload(path, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type
    });
    if (error) {
      console.error("Could not upload page image:", error.message);
      showToast("Could not upload image: " + error.message, "error");
      return;
    }
    const { data } = supabaseClient.storage.from("page-media").getPublicUrl(path);
    uploaded = { ok: true, publicUrl: data?.publicUrl || "", storagePath: path };
  }

  block.url = uploaded.publicUrl;
  block.mediaStoragePath = uploaded.storagePath || path;
  renderPageBuilderBlocks();
  showToast("Image uploaded.", "success");

  if (previousStoragePath && previousStoragePath !== block.mediaStoragePath) {
    if (isCloudinaryMediaRef(previousStoragePath)) await deleteCloudinaryMediaObject(previousStoragePath);
    else if (previousStoragePath.startsWith(`pages/${pageBuilderDraft.id}/`)) {
      await supabaseClient.storage.from("page-media").remove([previousStoragePath]);
    }
  } else {
    const previousMatch = previousUrl.match(/\/storage\/v1\/object\/public\/page-media\/(.+)$/);
    if (previousMatch) {
      const previousPath = decodeURIComponent(previousMatch[1]);
      if (previousPath.startsWith(`pages/${pageBuilderDraft.id}/`)) {
        await supabaseClient.storage.from("page-media").remove([previousPath]);
      }
    }
  }
}

function handlePageBuilderAction(target, event) {
  if (!pageBuilderDraft) return;
  const action = target.dataset.pageAction;
  const blockId = target.dataset.blockId;
  const block = pageBuilderDraft.blocks.find(item => item.id === blockId);
  if (action === "addBlock") {
    pageBuilderDraft.blocks.push(newPageBlock(target.dataset.blockType));
    renderPageBuilderBlocks();
    return;
  }
  if (!block) return;

  if (action === "moveUp" || action === "moveDown") {
    const index = pageBuilderDraft.blocks.indexOf(block);
    const next = action === "moveUp" ? index - 1 : index + 1;
    if (next < 0 || next >= pageBuilderDraft.blocks.length) return;
    pageBuilderDraft.blocks.splice(index, 1);
    pageBuilderDraft.blocks.splice(next, 0, block);
    renderPageBuilderBlocks();
    return;
  }
  if (action === "duplicateBlock") {
    const index = pageBuilderDraft.blocks.indexOf(block);
    const copy = JSON.parse(JSON.stringify(block));
    copy.id = `block-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    pageBuilderDraft.blocks.splice(index + 1, 0, copy);
    renderPageBuilderBlocks();
    return;
  }
  if (action === "removeBlock") {
    pageBuilderDraft.blocks = pageBuilderDraft.blocks.filter(item => item.id !== block.id);
    renderPageBuilderBlocks();
    return;
  }
  if (action === "updateField") {
    const field = target.dataset.pageField;
    if (!field) return;
    block[field] = target.type === "checkbox" ? target.checked : target.value;
    if (block.type === "heading" && field === "text") {
      const titleInput = document.getElementById("page-builder-title-input");
      if (titleInput && !titleInput.value.trim()) titleInput.value = String(target.value || "").trim().slice(0, 120);
    }
    return;
  }
  if (action === "addFormField") {
    block.fields = Array.isArray(block.fields) ? block.fields : [];
    block.fields.push({ label: "New field", type: "text", required: false, optionsText: "" });
    renderPageBuilderBlocks();
    return;
  }
  if (action === "removeFormField") {
    block.fields.splice(Number(target.dataset.formFieldIndex), 1);
    renderPageBuilderBlocks();
    return;
  }
  if (action === "updateFormField") {
    const field = block.fields?.[Number(target.dataset.formFieldIndex)];
    const name = target.dataset.pageField;
    if (!field || !name) return;
    field[name] = target.type === "checkbox" ? target.checked : target.value;
    if (name === "type") renderPageBuilderBlocks();
    return;
  }
  if (action === "uploadImage") {
    return uploadPageImage(block.id, target.files?.[0]);
  }
}

async function savePageBuilder() {
  if (!pageBuilderDraft || currentSession?.role !== "AD") return;
  const titleInput = document.getElementById("page-builder-title-input");
  const firstHeading = (pageBuilderDraft.blocks || []).find(block => block.type === "heading" && String(block.text || "").trim());
  const title = titleInput.value.trim() || String(firstHeading?.text || "").trim().slice(0, 120);
  const rawSlug = document.getElementById("page-builder-slug-input").value.trim();
  const navLabel = document.getElementById("page-builder-nav-input").value.trim();
  const summary = document.getElementById("page-builder-summary-input").value.trim();
  const status = document.getElementById("page-builder-status-input").value;
  if (!title) {
    showToast("Enter a page heading, or add a Heading block first.", "error");
    return;
  }
  titleInput.value = title;
  if (title.length > 120 || summary.length > 300 || navLabel.length > 40) {
    showToast("One or more page fields are too long.", "error");
    return;
  }
  const slug = uniquePageSlug(rawSlug || title, pageBuilderDraft.id);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    showToast("Use letters, numbers, and hyphens for the web address.", "error");
    return;
  }
  if (!supabaseClient) {
    showToast("Cloud connection is unavailable; the page was not saved.", "error");
    return;
  }

  pageBuilderDraft.blocks = pageBuilderDraft.blocks.map(block => block.type === "form"
    ? { ...block, submissionLimit: Math.max(0, Math.min(100, Math.floor(Number(block.submissionLimit) || 0))) }
    : block);

  const payload = {
    id: pageBuilderDraft.id,
    slug,
    title,
    summary,
    nav_label: navLabel,
    status: status === "published" ? "published" : "draft",
    blocks: pageBuilderDraft.blocks,
    sort_order: Number(pageBuilderDraft.sortOrder || 0),
    updated_at: new Date().toISOString()
  };
  if (pageBuilderIsNew) payload.created_by = currentSession.id;

  const { data, error } = await supabaseClient
    .from("csw_custom_pages")
    .upsert(payload, { onConflict: "id" })
    .select("id, slug, title, summary, nav_label, status, blocks, sort_order, updated_at")
    .single();
  if (error) {
    console.error("Could not save custom page:", error.message);
    showToast("Could not save page: " + error.message, "error");
    return;
  }

  const saved = rowToCustomPage(data);
  const index = customPages.findIndex(page => page.id === saved.id);
  if (index >= 0) customPages[index] = saved;
  else customPages.push(saved);
  customPages.sort((a, b) => (a.sortOrder - b.sortOrder) || a.title.localeCompare(b.title));
  closePageBuilder({ clearDraft: true });
  renderAdminPages();
  renderCustomPages();
  if (activeCustomPageSlug === saved.slug) renderCustomPageView(saved);
  showToast(saved.status === "published" ? "Page published." : "Draft saved.", "success");
}

async function deleteCustomPage(pageId, skipConfirm = false) {
  const page = customPages.find(item => item.id === pageId);
  if (!page) return;
  if (!skipConfirm && !(await appConfirm({
    title: "Delete this page?",
    message: `Delete the page "${page.title}"? This cannot be undone.`,
    confirmLabel: "Delete Page"
  }))) return;
  if (!supabaseClient) {
    showToast("Cloud connection is unavailable; the page was not deleted.", "error");
    return;
  }
  const { error } = await supabaseClient.from("csw_custom_pages").delete().eq("id", pageId);
  if (error) {
    showToast("Could not delete page: " + error.message, "error");
    return;
  }
  customPages = customPages.filter(item => item.id !== pageId);
  for (const block of page.blocks || []) {
    const mediaRef = block.mediaStoragePath || getCloudinaryStorageRefFromUrl(block.url);
    if (isCloudinaryMediaRef(mediaRef)) await deleteCloudinaryMediaObject(mediaRef);
  }
  const { data: pageFiles } = await supabaseClient.storage.from("page-media").list(`pages/${pageId}`, { limit: 1000 });
  if (pageFiles?.length) {
    await supabaseClient.storage.from("page-media").remove(pageFiles.map(file => `pages/${pageId}/${file.name}`));
  }
  if (activeCustomPageSlug === page.slug) closeCustomPage();
  renderAdminPages();
  renderCustomPages();
  showToast("Page deleted.", "success");
}

async function deletePageFromBuilder() {
  if (!pageBuilderDraft || pageBuilderIsNew) return;
  const page = customPages.find(item => item.id === pageBuilderDraft.id);
  if (!page) return;
  if (!(await appConfirm({
    title: "Delete this page?",
    message: `Delete the page "${page.title}"? This cannot be undone.`,
    confirmLabel: "Delete Page"
  }))) return;
  const pageId = pageBuilderDraft.id;
  closePageBuilder({ clearDraft: true });
  await deleteCustomPage(pageId, true);
}

async function toggleCustomPageStatus(pageId) {
  const page = customPages.find(item => item.id === pageId);
  if (!page || !supabaseClient) return;
  const status = page.status === "published" ? "draft" : "published";
  const { error } = await supabaseClient
    .from("csw_custom_pages")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", pageId);
  if (error) {
    showToast("Could not update page status: " + error.message, "error");
    return;
  }
  page.status = status;
  renderAdminPages();
  renderCustomPages();
  showToast(status === "published" ? "Page published." : "Page moved to draft.", "success");
}

async function publishAllDraftCustomPages() {
  if (!supabaseClient || currentSession?.role !== "AD") return;
  const drafts = customPages.filter(page => page.status !== "published");
  if (!drafts.length) {
    showToast("There are no draft pages to publish.", "info");
    return;
  }
  const confirmed = await appConfirm({
    title: "Publish all drafts?",
    message: `Publish ${drafts.length} draft page${drafts.length === 1 ? "" : "s"} so they appear on the public portal?`,
    confirmLabel: "Publish all"
  });
  if (!confirmed) return;
  const { error } = await supabaseClient
    .from("csw_custom_pages")
    .update({ status: "published", updated_at: new Date().toISOString() })
    .in("id", drafts.map(page => page.id));
  if (error) {
    showToast("Could not publish the draft pages: " + error.message, "error");
    return;
  }
  drafts.forEach(page => { page.status = "published"; });
  renderAdminPages();
  renderCustomPages();
  showToast(`${drafts.length} page${drafts.length === 1 ? "" : "s"} published.`, "success");
}

let pagePreviewDevice = "desktop";
let pagePreviewPage = null;

function ensurePagePreviewModal() {
  let modal = document.getElementById("page-preview-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "page-preview-modal";
    modal.className = "hidden fixed inset-0 z-[120] bg-slate-950/70 backdrop-blur-sm";
    modal.innerHTML = `<div class="flex h-full flex-col">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 bg-slate-900 px-3 py-2 text-white sm:px-5">
        <div class="min-w-0">
          <p class="text-[10px] font-bold uppercase tracking-widest text-sky-300">Preview</p>
          <h2 id="page-preview-title" class="truncate font-display text-base font-bold uppercase sm:text-lg">Page preview</h2>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <div class="flex rounded-lg border border-slate-600 p-0.5" role="group" aria-label="Preview width">
            <button type="button" data-preview-device="desktop" onclick="setPagePreviewDevice('desktop')" class="rounded-md px-2.5 py-1 text-[11px] font-bold">Desktop</button>
            <button type="button" data-preview-device="mobile" onclick="setPagePreviewDevice('mobile')" class="rounded-md px-2.5 py-1 text-[11px] font-bold">Mobile</button>
          </div>
          <button id="page-preview-live-btn" type="button" class="rounded-lg border border-slate-600 px-3 py-1.5 text-[11px] font-bold hover:bg-slate-800">Open live page</button>
          <button type="button" onclick="closePagePreview()" class="rounded-lg bg-white px-3 py-1.5 text-[11px] font-bold text-slate-900 hover:bg-slate-100">Close</button>
        </div>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-2 sm:p-5">
        <div id="page-preview-shell" class="mx-auto w-full max-w-5xl overflow-hidden rounded-xl bg-white shadow-2xl transition-all">
          <div id="page-preview-content" class="min-h-[70vh]"></div>
        </div>
      </div>
    </div>`;
    document.body.appendChild(modal);
  }
  return modal;
}

function setPagePreviewDevice(device) {
  pagePreviewDevice = device === "mobile" ? "mobile" : "desktop";
  const shell = document.getElementById("page-preview-shell");
  if (shell) {
    shell.className = pagePreviewDevice === "mobile"
      ? "mx-auto w-full max-w-[390px] overflow-hidden rounded-[2rem] border-[10px] border-slate-900 bg-white shadow-2xl transition-all"
      : "mx-auto w-full max-w-5xl overflow-hidden rounded-xl bg-white shadow-2xl transition-all";
  }
  document.querySelectorAll("#page-preview-modal [data-preview-device]").forEach(button => {
    const active = button.dataset.previewDevice === pagePreviewDevice;
    button.className = `rounded-md px-2.5 py-1 text-[11px] font-bold ${active ? "bg-white text-slate-900" : "text-slate-300 hover:bg-slate-800"}`;
  });
}

function previewPageHtml(page) {
  const blocks = Array.isArray(page.blocks) ? page.blocks : [];
  return `<div class="px-4 py-6 sm:px-8 sm:py-10">
    <div class="mx-auto max-w-3xl">
      <p class="text-[11px] font-bold uppercase tracking-widest text-christwood-royal">Christwood Athletics</p>
      <h1 class="mt-1 font-display text-3xl font-bold uppercase text-christwood-blue sm:text-4xl">${escapeHtml(page.title || "Untitled page")}</h1>
      ${page.summary ? `<p class="mt-2 text-sm leading-relaxed text-slate-600">${escapeHtml(page.summary)}</p>` : ""}
      <div class="mt-7 space-y-5">${blocks.length ? blocks.map(block => renderCustomPageBlock(block, page)).join("") : `<p class="text-sm text-slate-500">This page does not have any content yet.</p>`}</div>
    </div>
  </div>`;
}

function openPagePreview(page, options = {}) {
  if (!page) return;
  const modal = ensurePagePreviewModal();
  pagePreviewPage = page;
  modal.classList.remove("hidden");
  document.getElementById("page-preview-title").textContent = page.title || "Page preview";
  const content = document.getElementById("page-preview-content");
  content.innerHTML = previewPageHtml(page);
  const liveButton = document.getElementById("page-preview-live-btn");
  const canOpenLive = Boolean(page.slug && (page.status === "published" || currentSession?.role === "AD"));
  liveButton.classList.toggle("hidden", !canOpenLive);
  liveButton.onclick = () => {
    closePagePreview();
    if (options.teamId) {
      openSportPage(options.teamId);
    } else if (canOpenLive) {
      openCustomPage(page.slug);
    }
  };
  content.querySelectorAll("form").forEach(form => {
    form.addEventListener("submit", event => {
      event.preventDefault();
      showToast("This is a preview. Forms can only be submitted on the live page.", "info");
    });
  });
  content.onclick = event => {
    const link = event.target.closest("a");
    if (!link) return;
    const href = link.getAttribute("href") || "";
    if (href.startsWith("#page/")) {
      event.preventDefault();
      const slug = decodeURIComponent(href.slice(6));
      const next = customPages.find(item => item.slug === slug);
      if (next) openPagePreview(next, options);
      return;
    }
    if (href.startsWith("#team/")) {
      event.preventDefault();
      const teamId = decodeURIComponent(href.slice(6));
      closePagePreview();
      openSportPage(teamId);
    }
  };
  setPagePreviewDevice(pagePreviewDevice);
  window.scrollTo({ top: 0, behavior: "auto" });
}

function openPagePreviewDraft() {
  if (!pageBuilderDraft) return;
  const draft = capturePageBuilderDraft();
  const page = {
    ...draft,
    slug: draft.slug || pageBuilderDraft.slug || "",
    status: draft.status || pageBuilderDraft.status || "draft",
    blocks: Array.isArray(draft.blocks) ? draft.blocks : []
  };
  openPagePreview(page);
}

function closePagePreview() {
  document.getElementById("page-preview-modal")?.classList.add("hidden");
  pagePreviewPage = null;
}

function openTeamPagePreview(teamId) {
  if (!teamId) return;
  const team = state.teams.find(item => item.id === teamId);
  if (!team) {
    showToast("Choose a program before previewing its page.", "info");
    return;
  }
  const modal = ensurePagePreviewModal();
  modal.classList.remove("hidden");
  document.getElementById("page-preview-title").textContent = `${team.name} — live public preview`;
  const content = document.getElementById("page-preview-content");
  const url = new URL(`${window.location.origin}${window.location.pathname}${window.location.search}`);
  url.searchParams.set("preview", "1");
  url.hash = `team/${encodeURIComponent(teamId)}`;
  content.innerHTML = `<div class="border-b border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
    <strong>Live public page.</strong> Save your program changes first to see them here. You can click tabs, links, and photos inside this preview.
  </div>
  <iframe title="${escapeHtml(team.name)} public page preview" src="${escapeHtml(url.href)}" class="h-[calc(100vh-12rem)] min-h-[480px] w-full border-0 bg-white"></iframe>`;
  const liveButton = document.getElementById("page-preview-live-btn");
  liveButton.classList.remove("hidden");
  liveButton.onclick = () => {
    closePagePreview();
    openSportPage(teamId);
  };
  setPagePreviewDevice("desktop");
}

function openUrlPreview({ title = "Page preview", url = "", note = "" } = {}) {
  if (!url) return;
  const modal = ensurePagePreviewModal();
  modal.classList.remove("hidden");
  document.getElementById("page-preview-title").textContent = title;
  const content = document.getElementById("page-preview-content");
  content.onclick = null;
  content.innerHTML = `${note ? `<div class="border-b border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">${escapeHtml(note)}</div>` : ""}
    <iframe title="${escapeHtml(title)}" src="${escapeHtml(url)}" class="h-[calc(100vh-12rem)] min-h-[480px] w-full border-0 bg-white"></iframe>`;
  const liveButton = document.getElementById("page-preview-live-btn");
  liveButton.classList.remove("hidden");
  liveButton.onclick = () => {
    const liveUrl = new URL(url, window.location.href);
    liveUrl.searchParams.delete("preview");
    window.open(liveUrl.href, "_blank", "noopener,noreferrer");
  };
  setPagePreviewDevice("desktop");
}

window.openUrlPreview = openUrlPreview;

function previewCustomPage(pageId) {
  const page = customPages.find(item => item.id === pageId);
  if (page) openPagePreview(page);
}

window.openPagePreview = openPagePreview;
window.openPagePreviewDraft = openPagePreviewDraft;
window.closePagePreview = closePagePreview;
window.setPagePreviewDevice = setPagePreviewDevice;
window.openTeamPagePreview = openTeamPagePreview;

async function openPageSubmissions(pageId) {
  const page = customPages.find(item => item.id === pageId);
  if (!page || !supabaseClient) return;
  const { data, error } = await supabaseClient
    .from("csw_custom_page_submissions")
    .select("id, block_id, payload, created_at")
    .eq("page_id", pageId)
    .order("created_at", { ascending: false });
  if (error) {
    showToast("Could not load form responses: " + error.message, "error");
    return;
  }
  const submissions = data || [];
  const keys = Array.from(new Set(submissions.flatMap(row => Object.keys(row.payload || {}))));
  document.getElementById("form-results-modal-title").textContent = `${page.title} Responses (${submissions.length})`;
  const exportButton = document.getElementById("form-results-export-btn");
  if (exportButton) exportButton.onclick = () => exportPageSubmissionsCsv(pageId);
  const body = document.getElementById("form-results-modal-body");
  if (!submissions.length) {
    body.innerHTML = `<p class="text-sm text-slate-500 py-8 text-center">No responses have been received for this page yet.</p>`;
  } else {
    body.innerHTML = `<div class="overflow-x-auto border border-slate-200 rounded-xl">
      <table class="w-full text-left border-collapse text-xs">
        <thead><tr class="bg-slate-100 border-b border-slate-200 font-bold uppercase text-slate-600">
          <th class="py-2.5 px-3">Submitted</th>
          ${keys.map(key => `<th class="py-2.5 px-3">${escapeHtml(key)}</th>`).join("")}
        </tr></thead>
        <tbody class="divide-y divide-slate-200">
          ${submissions.map(row => `<tr class="hover:bg-slate-50">
            <td class="py-2.5 px-3 text-slate-500 whitespace-nowrap">${escapeHtml(new Date(row.created_at).toLocaleString())}</td>
            ${keys.map(key => `<td class="py-2.5 px-3 text-slate-700">${renderFormAnswerHtml(row.payload?.[key])}</td>`).join("")}
          </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
  }
  document.getElementById("form-results-modal").classList.remove("hidden");
}

async function exportPageSubmissionsCsv(pageId) {
  const page = customPages.find(item => item.id === pageId);
  if (!page || !supabaseClient) return;
  const { data, error } = await supabaseClient
    .from("csw_custom_page_submissions")
    .select("payload, created_at")
    .eq("page_id", pageId)
    .order("created_at", { ascending: true });
  if (error) {
    showToast("Could not export responses: " + error.message, "error");
    return;
  }
  const rows = data || [];
  const keys = Array.from(new Set(rows.flatMap(row => Object.keys(row.payload || {}))));
  const csvEscape = value => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["Submitted", ...keys].map(csvEscape).join(","),
    ...rows.map(row => [new Date(row.created_at).toLocaleString(), ...keys.map(key => formatFormAnswerText(row.payload?.[key]))].map(csvEscape).join(","))
  ];
  downloadTextFile(`christwood-page-${page.slug}-responses.csv`, lines.join("\r\n"), "text/csv;charset=utf-8");
}
