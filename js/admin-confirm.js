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
      tone = "danger"
    } = options;

    return new Promise(resolve => {
      const overlay = document.createElement("div");
      overlay.id = "ad-password-confirm";
      overlay.className = "fixed inset-0 z-[110] bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4";
      overlay.innerHTML = `
        <div role="dialog" aria-modal="true" aria-labelledby="ad-password-confirm-title" class="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div class="border-b border-slate-200 bg-slate-50 px-6 py-5">
            <div class="flex items-start gap-3">
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-forces-blue text-lg text-white">🔒</div>
              <div>
                <h3 id="ad-password-confirm-title" class="font-display text-lg font-bold uppercase text-forces-blue">${escapeHtml(title)}</h3>
                <p class="mt-1 text-xs text-slate-500">Signed in as ${escapeHtml(currentSession.email)}</p>
              </div>
            </div>
          </div>
          <form class="space-y-4 p-6">
            <p class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-semibold leading-5 text-slate-700">${escapeHtml(message)}</p>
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
      setTimeout(() => input.focus(), 0);
    });
  }

  window.requireAdPassword = requireAdPassword;
})();
