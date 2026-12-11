// Shared field-level autosave and undo for admin forms and editors.
(function () {
  "use strict";

  const MAX_HISTORY = 20;
  const history = [];
  const saveTimers = new Map();
  let applying = false;

  const fieldSelector = 'input:not([type="password"]):not([type="file"]):not([type="hidden"]):not([type="search"]), select, textarea';
  const rootSelector = "#admin-view, #big-event-editor-view, #edit-staff-modal, #edit-student-modal, #af-form-review-modal";

  function toast(message, tone = "info") {
    if (typeof showToast === "function") showToast(message, tone);
  }

  function inEditableRoot(element) {
    return Boolean(element?.closest?.(rootSelector));
  }

  function fieldValue(element) {
    return element.type === "checkbox" ? String(element.checked) : element.value;
  }

  function fieldLabel(element) {
    const label = element.closest("label")?.querySelector("span, strong")?.textContent?.trim();
    if (label) return label;
    if (element.getAttribute("aria-label")) return element.getAttribute("aria-label");
    if (element.placeholder) return element.placeholder;
    if (element.name) return element.name.replace(/[_-]+/g, " ");
    return element.id || "field";
  }

  function remember(element) {
    if (applying || !inEditableRoot(element) || element.disabled || element.readOnly) return;
    if (!Object.prototype.hasOwnProperty.call(element.dataset, "autosaveInitial")) {
      element.dataset.autosaveInitial = fieldValue(element);
    }
  }

  function commit(element) {
    if (applying || !inEditableRoot(element) || element.disabled || element.readOnly) return;
    if (!Object.prototype.hasOwnProperty.call(element.dataset, "autosaveInitial")) return;
    const previous = element.dataset.autosaveInitial;
    delete element.dataset.autosaveInitial;
    const current = fieldValue(element);
    if (previous === current) return;
    history.push({
      id: element.id || "",
      name: element.name || "",
      formId: element.form?.id || "",
      type: element.type || element.tagName.toLowerCase(),
      previous,
      next: current,
      label: fieldLabel(element),
      at: Date.now()
    });
    if (history.length > MAX_HISTORY) history.shift();
    updateButtons();
    scheduleSave(element);
  }

  function formCanAutosave(form) {
    if (!form || form.dataset.autosave === "off") return false;
    if (form.dataset.autosave === "on") return true;
    if (form.querySelector('input[type="password"], input[type="file"]')) return false;
    const submit = form.querySelector('button[type="submit"], input[type="submit"]');
    if (!submit) return false;
    const text = String(submit.textContent || submit.value || "").trim().toLowerCase();
    if (!/^(save|update|apply)/.test(text)) return false;
    if (/(delete|remove|send|share|create|add|login|sign|reset|password|invite|subscribe|download)/.test(text)) return false;
    return true;
  }

  function scheduleSave(element) {
    const form = element.form;
    if (!formCanAutosave(form)) return;
    window.clearTimeout(saveTimers.get(form));
    saveTimers.set(form, window.setTimeout(() => submitForm(form), 700));
  }

  function submitForm(form) {
    saveTimers.delete(form);
    if (!form?.isConnected || form.dataset.autosaveBusy === "1") return;
    form.dataset.autosaveBusy = "1";
    form.dataset.autosaveSilent = "1";
    try {
      if (typeof form.requestSubmit === "function") form.requestSubmit();
      else form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    } finally {
      window.setTimeout(() => {
        delete form.dataset.autosaveBusy;
        delete form.dataset.autosaveSilent;
      }, 1600);
    }
  }

  function findField(entry) {
    if (entry.id) {
      const element = document.getElementById(entry.id);
      if (element) return element;
    }
    if (entry.formId && entry.name) {
      const form = document.getElementById(entry.formId);
      return form?.elements?.[entry.name] || null;
    }
    return null;
  }

  function applyUndo(entry) {
    const element = findField(entry);
    if (!element) return false;
    applying = true;
    try {
      if (entry.type === "checkbox") element.checked = entry.previous === "true";
      else element.value = entry.previous;
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    } finally {
      applying = false;
    }
    scheduleSave(element);
    return true;
  }

  function undo() {
    while (history.length) {
      const entry = history.pop();
      updateButtons();
      if (applyUndo(entry)) {
        toast(`Undid change to ${entry.label}.`, "info");
        return true;
      }
    }
    toast("Nothing to undo right now.", "info");
    return false;
  }

  function updateButtons() {
    const buttons = document.querySelectorAll("#admin-undo-btn, [data-undo-button]");
    buttons.forEach(button => {
      button.classList.toggle("hidden", history.length === 0);
      button.disabled = history.length === 0;
      const label = button.dataset.undoLabel;
      if (label) button.textContent = history.length ? `${label} (${history.length})` : label;
    });
  }

  document.addEventListener("focusin", event => {
    if (event.target.matches?.(fieldSelector)) remember(event.target);
  }, true);

  document.addEventListener("focusout", event => {
    if (event.target.matches?.(fieldSelector)) commit(event.target);
  }, true);

  document.addEventListener("change", event => {
    if (event.target.matches?.(fieldSelector)) commit(event.target);
  }, true);

  window.CswAutoSave = { undo, updateButtons, canAutosave: formCanAutosave };
})();
