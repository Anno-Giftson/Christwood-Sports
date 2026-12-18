(function () {
  let activePrompt = null;

  function settle(value) {
    if (!activePrompt) return;
    const { resolve, overlay, keyHandler } = activePrompt;
    activePrompt = null;
    document.removeEventListener("keydown", keyHandler);
    overlay.remove();
    resolve(value);
  }

  function appConfirm(options = {}) {
    if (activePrompt) settle(false);

    const {
      title = "Confirm this action",
      message = "",
      confirmLabel = "Confirm",
      cancelLabel = "Cancel",
      tone = "danger",
      icon = "⚠️",
      requireText = "",
      inputLabel = ""
    } = options;

    const toneClass = tone === "warning"
      ? "bg-amber-600 hover:bg-amber-700"
      : tone === "primary"
        ? "bg-christwood-blue hover:bg-christwood-royal"
        : "bg-rose-600 hover:bg-rose-700";

    return new Promise(resolve => {
      const overlay = document.createElement("div");
      overlay.id = "app-confirm-dialog";
      overlay.className = "fixed inset-0 bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4";
      overlay.style.zIndex = "1200";
      overlay.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="app-confirm-title" class="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div class="border-b border-slate-200 bg-slate-50 px-6 py-5">
            <div class="flex items-start gap-3">
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-christwood-blue text-lg text-white">${escapeHtml(icon)}</div>
              <div>
                <h3 id="app-confirm-title" class="font-display text-lg font-bold uppercase text-christwood-blue">${escapeHtml(title)}</h3>
                ${message ? `<p class="mt-1 whitespace-pre-line text-xs leading-5 text-slate-600">${escapeHtml(message)}</p>` : ""}
              </div>
            </div>
          </div>
          <form class="space-y-4 p-6">
            ${requireText ? `<label class="block text-xs font-bold uppercase text-slate-600">${escapeHtml(inputLabel || `Type ${requireText} to confirm`)}
              <input id="app-confirm-input" type="text" autocomplete="off" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal normal-case" />
            </label>
            <p id="app-confirm-error" class="hidden rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700"></p>` : ""}
            <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" data-app-confirm-cancel class="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">${escapeHtml(cancelLabel)}</button>
              <button type="submit" class="rounded-xl px-4 py-2.5 text-xs font-bold text-white ${toneClass}" ${requireText ? "disabled" : ""}>${escapeHtml(confirmLabel)}</button>
            </div>
          </form>
        </div>`;
      document.body.appendChild(overlay);

      const form = overlay.querySelector("form");
      const input = overlay.querySelector("#app-confirm-input");
      const errorEl = overlay.querySelector("#app-confirm-error");
      const submitBtn = form.querySelector('button[type="submit"]');
      const keyHandler = event => {
        if (event.key === "Escape") settle(false);
      };
      document.addEventListener("keydown", keyHandler);
      activePrompt = { resolve, overlay, keyHandler };

      overlay.addEventListener("click", event => {
        if (event.target === overlay) settle(false);
      });
      overlay.querySelector("[data-app-confirm-cancel]").addEventListener("click", () => settle(false));

      if (requireText) {
        const updateSubmit = () => {
          const matches = input.value === requireText;
          submitBtn.disabled = !matches;
          submitBtn.classList.toggle("opacity-50", !matches);
          submitBtn.classList.toggle("cursor-not-allowed", !matches);
          if (matches) errorEl.classList.add("hidden");
        };
        input.addEventListener("input", updateSubmit);
        updateSubmit();
      }

      form.addEventListener("submit", event => {
        event.preventDefault();
        if (requireText && input.value !== requireText) {
          errorEl.textContent = `Type ${requireText} exactly to confirm.`;
          errorEl.classList.remove("hidden");
          input.focus();
          return;
        }
        settle(true);
      });

      setTimeout(() => {
        if (requireText) input.focus();
        else submitBtn.focus();
      }, 0);
    });
  }

  function requireAdPassword(options = {}) {
    if (!currentSession || currentSession.role !== "AD") {
      showToast("Only an Athletic Director can do that.", "error");
      return Promise.resolve(false);
    }
    if (!currentSession.email) {
      showToast("Your AD email is missing. Sign in again.", "error");
      return Promise.resolve(false);
    }
    if (activePrompt) settle(false);

    const {
      title = "Confirm with your password",
      message = "For your security, re-enter your AD password to continue.",
      confirmLabel = "Continue",
      tone = "danger",
      requireText = "",
      inputLabel = ""
    } = options;

    return new Promise(resolve => {
      const overlay = document.createElement("div");
      overlay.id = "ad-password-confirm";
      overlay.className = "fixed inset-0 bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4";
      overlay.style.zIndex = "1200";
      overlay.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="ad-password-confirm-title" class="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div class="border-b border-slate-200 bg-slate-50 px-6 py-5">
            <div class="flex items-start gap-3">
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-christwood-blue text-lg text-white">🔒</div>
              <div>
                <h3 id="ad-password-confirm-title" class="font-display text-lg font-bold uppercase text-christwood-blue">${escapeHtml(title)}</h3>
                <p class="mt-1 text-xs text-slate-500">Signed in as ${escapeHtml(currentSession.email)}</p>
              </div>
            </div>
          </div>
          <form class="space-y-4 p-6">
            <p class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-semibold leading-5 text-slate-700">${escapeHtml(message)}</p>
            ${requireText ? `<label class="block text-xs font-bold uppercase text-slate-600">${escapeHtml(inputLabel || `Type ${requireText} to confirm`)}
              <input id="ad-password-confirm-text" type="text" autocomplete="off" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal normal-case" />
            </label>` : ""}
            <label class="block text-xs font-bold uppercase text-slate-600">Your AD password
              <input id="ad-password-confirm-input" type="password" required autocomplete="current-password" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal normal-case" />
            </label>
            <p id="ad-password-confirm-error" class="hidden rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700"></p>
            <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" data-ad-password-cancel class="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="submit" class="rounded-xl px-4 py-2.5 text-xs font-bold text-white ${tone === "warning" ? "bg-amber-600 hover:bg-amber-700" : "bg-rose-600 hover:bg-rose-700"}">${escapeHtml(confirmLabel)}</button>
            </div>
          </form>
        </div>`;
      document.body.appendChild(overlay);

      const form = overlay.querySelector("form");
      const input = overlay.querySelector("#ad-password-confirm-input");
      const typedInput = overlay.querySelector("#ad-password-confirm-text");
      const errorEl = overlay.querySelector("#ad-password-confirm-error");
      const submitBtn = form.querySelector('button[type="submit"]');
      const keyHandler = event => {
        if (event.key === "Escape") settle(false);
      };
      document.addEventListener("keydown", keyHandler);
      activePrompt = { resolve, overlay, keyHandler };

      overlay.addEventListener("click", event => {
        if (event.target === overlay) settle(false);
      });
      overlay.querySelector("[data-ad-password-cancel]").addEventListener("click", () => settle(false));
      form.addEventListener("submit", async event => {
        event.preventDefault();
        if (requireText && typedInput.value !== requireText) {
          errorEl.textContent = `Type ${requireText} exactly to confirm.`;
          errorEl.classList.remove("hidden");
          typedInput.focus();
          return;
        }
        const password = input.value;
        if (!password) {
          input.focus();
          return;
        }
        errorEl.classList.add("hidden");
        const restore = setButtonLoading(submitBtn, "Checking...");
        try {
          const error = await verifyCurrentPassword(currentSession.email, password);
          if (error) {
            errorEl.textContent = error;
            errorEl.classList.remove("hidden");
            input.value = "";
            input.focus();
            return;
          }
          settle(true);
        } catch (error) {
          console.error("Could not verify the AD password:", error);
          errorEl.textContent = "Could not verify the password. Check your connection and try again.";
          errorEl.classList.remove("hidden");
        } finally {
          restore();
        }
      });
      setTimeout(() => (requireText ? typedInput : input).focus(), 0);
    });
  }

  function appPrompt(options = {}) {
    if (activePrompt) settle(null);

    const {
      title = "Enter a value",
      message = "",
      label = "",
      placeholder = "",
      value = "",
      confirmLabel = "Save",
      cancelLabel = "Cancel",
      required = true,
      maxlength = 500
    } = options;

    return new Promise(resolve => {
      const overlay = document.createElement("div");
      overlay.id = "app-prompt-dialog";
      overlay.className = "fixed inset-0 bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4";
      overlay.style.zIndex = "1200";
      overlay.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="app-prompt-title" class="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div class="border-b border-slate-200 bg-slate-50 px-6 py-5">
            <h3 id="app-prompt-title" class="font-display text-lg font-bold uppercase text-christwood-blue">${escapeHtml(title)}</h3>
            ${message ? `<p class="mt-1 whitespace-pre-line text-xs leading-5 text-slate-600">${escapeHtml(message)}</p>` : ""}
          </div>
          <form class="space-y-4 p-6">
            <label class="block text-xs font-bold uppercase text-slate-600">${escapeHtml(label || "Value")}
              <input id="app-prompt-input" type="text" maxlength="${Number(maxlength) || 500}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal normal-case" />
            </label>
            <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" data-app-prompt-cancel class="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50">${escapeHtml(cancelLabel)}</button>
              <button type="submit" class="rounded-xl bg-christwood-blue px-4 py-2.5 text-xs font-bold text-white hover:bg-christwood-royal">${escapeHtml(confirmLabel)}</button>
            </div>
          </form>
        </div>`;
      document.body.appendChild(overlay);

      const form = overlay.querySelector("form");
      const input = overlay.querySelector("#app-prompt-input");
      const keyHandler = event => {
        if (event.key === "Escape") settle(null);
      };
      document.addEventListener("keydown", keyHandler);
      activePrompt = { resolve: value => resolve(value), overlay, keyHandler };

      overlay.addEventListener("click", event => {
        if (event.target === overlay) settle(null);
      });
      overlay.querySelector("[data-app-prompt-cancel]").addEventListener("click", () => settle(null));
      form.addEventListener("submit", event => {
        event.preventDefault();
        const next = input.value.trim();
        if (required && !next) {
          input.focus();
          return;
        }
        settle(next);
      });
      setTimeout(() => input.focus(), 0);
    });
  }

  window.appConfirm = appConfirm;
  window.appPrompt = appPrompt;
  window.requireAdPassword = requireAdPassword;
})();
