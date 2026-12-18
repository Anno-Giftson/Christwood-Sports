(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const esc = value => (typeof window.escapeHtml === "function"
    ? window.escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])));
  const safeUrl = value => {
    try {
      const url = new URL(String(value || ""));
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch { return ""; }
  };
  const toast = (message, tone = "info") => {
    if (typeof window.showToast === "function") window.showToast(message, tone);
  };

  let faqEntries = [];
  let loadInFlight = false;

  function setTab(tab) {
    const section = $("athletics-hub-section");
    if (!section) return;
    section.querySelectorAll(".tab").forEach(button => {
      const active = button.dataset.hubTab === tab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
      button.tabIndex = active ? 0 : -1;
    });
    section.querySelectorAll(".panel").forEach(panel => panel.classList.toggle("is-active", panel.id === `public-hub-panel-${tab}`));
  }

  document.querySelectorAll("#athletics-hub-section [data-hub-tab]").forEach(button => {
    button.addEventListener("click", () => setTab(button.dataset.hubTab));
    button.addEventListener("keydown", event => {
      const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      const tabs = [...button.closest('[role="tablist"]').querySelectorAll('[role="tab"]')];
      const current = tabs.indexOf(button);
      const next = event.key === "Home" ? 0
        : event.key === "End" ? tabs.length - 1
          : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      tabs[next].focus();
      setTab(tabs[next].dataset.hubTab);
    });
  });

  function groupRecords(records) {
    const groups = new Map();
    (records || []).forEach(record => {
      const sport = record.sport || "Athletics";
      if (!groups.has(sport)) groups.set(sport, []);
      groups.get(sport).push(record);
    });
    return [...groups.entries()];
  }

  function renderRecords(records) {
    const body = $("records-body");
    if (!body) return;
    if (!records.length) {
      body.innerHTML = `<p class="empty">No record-book entries have been published yet.</p>`;
      return;
    }
    body.innerHTML = groupRecords(records).map(([sport, items]) => `
      <div class="section-head"><div><h2>${esc(sport)}</h2></div></div>
      <div class="grid grid-3">${items.map(item => `
        <article class="card">
          <span class="pill">${esc(item.category || "record")}</span>
          <h3>${esc(item.title)}</h3>
          ${item.value ? `<div class="record-value">${esc(item.value)}</div>` : ""}
          <p>${esc(item.athlete_name || item.team_name || "")}${item.season ? ` · ${esc(item.season)}` : ""}${item.year ? ` · ${esc(item.year)}` : ""}</p>
          ${item.notes ? `<p>${esc(item.notes)}</p>` : ""}
        </article>`).join("")}</div>
    `).join("");
  }

  function renderReels(reels) {
    const body = $("reels-body");
    if (!body) return;
    if (!reels.length) {
      body.innerHTML = `<p class="empty">No highlight reels have been published yet.</p>`;
      return;
    }
    body.innerHTML = `<div class="grid grid-2">${reels.map(reel => {
      const video = safeUrl(reel.video_url);
      const thumb = safeUrl(reel.thumbnail_url);
      return `<article class="card reel">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" />` : ""}<div class="reel-body"><h3>${esc(reel.title)}</h3><p>${esc(reel.description || "")}</p><div class="meta">${esc((reel.clip_ids || []).length)} clip(s)</div>${video ? `<a href="${esc(video)}" target="_blank" rel="noopener noreferrer">Watch the reel ↗</a>` : ""}</div></article>`;
    }).join("")}</div>`;
  }

  function renderFaq() {
    const query = ($("faq-search")?.value || "").trim().toLowerCase();
    const body = $("faq-body");
    if (!body) return;
    const rows = faqEntries.filter(item => !query || `${item.question} ${item.answer} ${item.category}`.toLowerCase().includes(query));
    if (!faqEntries.length) {
      body.innerHTML = `<p class="empty">No FAQ entries have been published yet.</p>`;
      return;
    }
    if (!rows.length) {
      body.innerHTML = `<p class="empty">No answers match “${esc(query)}”.</p>`;
      return;
    }
    body.innerHTML = rows.map(item => `<details class="faq"><summary>${esc(item.question)}</summary><p>${esc(item.answer)}</p><div class="meta">${esc(item.category || "General")}</div></details>`).join("");
  }

  $("faq-search")?.addEventListener("input", renderFaq);

  function surveyQuestions(raw) {
    const list = Array.isArray(raw) ? raw : [];
    return list.map((item, index) => {
      if (typeof item === "string") return { id: `q${index + 1}`, label: item, type: "text", options: [] };
      const label = String(item?.label || item?.question || "").trim();
      if (!label) return null;
      return {
        id: String(item?.id || `q${index + 1}`),
        label,
        type: ["text", "textarea", "rating", "select"].includes(item?.type) ? item.type : "text",
        options: Array.isArray(item?.options) ? item.options.map(String) : []
      };
    }).filter(Boolean);
  }

  function renderSurveys(surveys) {
    const body = $("surveys-body");
    if (!body) return;
    if (!surveys.length) {
      body.innerHTML = `<p class="empty">No surveys are open right now.</p>`;
      return;
    }
    body.innerHTML = surveys.map(survey => {
      const questions = surveyQuestions(survey.questions);
      return `<form class="survey" data-survey="${esc(survey.id)}"><h3>${esc(survey.title)}</h3><p>${esc(survey.description || "Your feedback helps the athletics office improve.")}</p>
        <div class="field"><label>Your name (optional)</label><input name="name" maxlength="200" /></div>
        <div class="field"><label>Email (optional, prevents duplicate responses)</label><input name="email" type="email" maxlength="320" /></div>
        ${questions.map(question => {
          if (question.type === "textarea") return `<div class="field"><label>${esc(question.label)}</label><textarea name="${esc(question.id)}" maxlength="4000"></textarea></div>`;
          if (question.type === "rating") return `<div class="field"><label>${esc(question.label)}</label><select name="${esc(question.id)}"><option value="">Choose</option>${[1, 2, 3, 4, 5].map(value => `<option value="${value}">${value} / 5</option>`).join("")}</select></div>`;
          if (question.type === "select") return `<div class="field"><label>${esc(question.label)}</label><select name="${esc(question.id)}"><option value="">Choose</option>${question.options.map(option => `<option value="${esc(option)}">${esc(option)}</option>`).join("")}</select></div>`;
          return `<div class="field"><label>${esc(question.label)}</label><input name="${esc(question.id)}" maxlength="500" /></div>`;
        }).join("")}
        <button class="btn" type="submit">Submit response</button>
        <p class="note">Responses are visible only to Athletic Directors. Do not include medical or payment-card information.</p>
      </form>`;
    }).join("");
    body.querySelectorAll("[data-survey]").forEach(form => {
      form.addEventListener("submit", async event => {
        event.preventDefault();
        const button = form.querySelector("button[type=submit]");
        button.disabled = true;
        const survey = surveys.find(item => String(item.id) === form.dataset.survey);
        const answers = {};
        surveyQuestions(survey?.questions).forEach(question => {
          answers[question.id] = form.elements[question.id]?.value || "";
        });
        try {
          const { error } = await supabaseClient.rpc("submit_csw_survey_response", {
            p_survey_id: form.dataset.survey,
            p_name: form.elements.name.value.trim(),
            p_email: form.elements.email.value.trim(),
            p_answers: answers
          });
          if (error) throw error;
          toast("Thank you — your response was recorded.", "success");
          form.reset();
        } catch (error) {
          toast(error.message || "Could not submit the survey.", "error");
        } finally {
          button.disabled = false;
        }
      });
    });
  }

  async function load() {
    if (loadInFlight || !$("athletics-hub-section") || typeof supabaseClient === "undefined" || !supabaseClient) return;
    loadInFlight = true;
    try {
      const { data, error } = await supabaseClient.rpc("get_csw_athletics_hub");
      if (error) throw error;
      renderRecords(Array.isArray(data?.record_book) ? data.record_book : []);
      renderReels(Array.isArray(data?.reels) ? data.reels : []);
      faqEntries = Array.isArray(data?.faqs) ? data.faqs : [];
      renderFaq();
      renderSurveys(Array.isArray(data?.surveys) ? data.surveys : []);
    } catch (error) {
      const message = `The Athletics Hub content is not available yet. ${error.message || ""}`;
      ["records-body", "reels-body", "faq-body", "surveys-body"].forEach(id => {
        const element = $(id);
        if (element) element.innerHTML = `<div class="error">${esc(message)}</div>`;
      });
    } finally {
      loadInFlight = false;
    }
  }

  window.PublicAthleticsHub = { load, setTab };
  let attempts = 0;
  function start() {
    if (typeof supabaseClient !== "undefined" && supabaseClient) {
      load();
      return;
    }
    if (attempts++ < 30) setTimeout(start, 1000);
  }
  start();
  setInterval(load, 60000);
})();
