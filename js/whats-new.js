(function (root) {
  "use strict";

  const VERSION = "2026-12-07";
  const STORAGE_PREFIX = "csw_whats_new_seen";
  const ALL_ROLES = ["AD", "COACH", "NURSE", "SUPERVISOR", "STUDENT", "PARENT"];

  const UPDATES = [
    {
      id: "scoreboard",
      icon: "🏟️",
      title: "Public scoreboard is live",
      body: "A clean public page shows recent finals, upcoming contests, and a sponsor spotlight. Share the link or embed it on the school site.",
      where: "Public scoreboard",
      link: "./scoreboard.html",
      linkLabel: "Open scoreboard",
      audience: ALL_ROLES
    },
    {
      id: "officials",
      icon: "🧑‍⚖️",
      title: "Officials & assignments",
      body: "Add officials, assign them to contests, track confirmation, and export a pay sheet. Coaches can see their own assignments.",
      where: "Admin Center → Schedule & Game Day → Officials",
      audience: ["AD", "COACH"]
    },
    {
      id: "budget",
      icon: "💵",
      title: "Budgets & purchasing",
      body: "Create program budgets, submit purchase or reimbursement requests, and approve them. Records and approvals only—no payments are processed.",
      where: "Admin Center → Administration → Budget & Purchasing",
      audience: ["AD", "COACH"]
    },
    {
      id: "certifications",
      icon: "🛡️",
      title: "Coach certifications",
      body: "Track CPR, first aid, background checks, coaching licenses, and expiry dates so nothing slips through.",
      where: "Admin Center → People → Coach Certifications",
      audience: ["AD", "COACH"]
    },
    {
      id: "recruiting",
      icon: "🎓",
      title: "Recruiting hub",
      body: "Build recruiting profiles, checklists, and college-coach contact logs for athletes on your teams.",
      where: "Admin Center → Programs & Teams → Recruiting",
      audience: ["AD", "COACH"]
    },
    {
      id: "film",
      icon: "🎬",
      title: "Film room",
      body: "Link game film, tag clips by timestamp, and keep review notes with the staff.",
      where: "Admin Center → Programs & Teams → Film Room",
      audience: ["AD", "COACH"]
    },
    {
      id: "alumni",
      icon: "🤝",
      title: "Alumni & boosters",
      body: "Keep alumni and booster contacts, engagement status, and outreach consent in one place. Import names from the alumni honors list.",
      where: "Admin Center → People → Alumni & Boosters",
      audience: ["AD"]
    },
    {
      id: "weather",
      icon: "🌦️",
      title: "Live weather check",
      body: "Load the current Chennai heat index and AQI with one click, then review the safety guidance before recording conditions.",
      where: "Admin Center → Safety & Weather",
      audience: ["AD", "COACH", "NURSE", "SUPERVISOR"]
    },
    {
      id: "recap",
      icon: "📝",
      title: "Instant recap drafts",
      body: "Use “Draft from score” on the Game Day page to turn a final score into a recap you can edit before saving.",
      where: "Game Day → Live scoring log & recap",
      audience: ["AD", "COACH"]
    },
    {
      id: "accessibility",
      icon: "♿",
      title: "Easier to use for everyone",
      body: "Keyboard focus rings, reduced-motion support, and screen-reader-friendly status messages are now built in.",
      where: "Everywhere",
      audience: ALL_ROLES
    },
    {
      id: "dollars",
      icon: "💲",
      title: "Dollars across the board",
      body: "Fees, budgets, official pay, sponsor amounts, and equipment costs now display in US dollars.",
      where: "Everywhere money is shown",
      audience: ALL_ROLES
    },
    {
      id: "guides",
      icon: "🧭",
      title: "Updated feature guides",
      body: "The AD and coach feature guides now explain the new department operations tools, step by step.",
      where: "Help → Feature Guide",
      audience: ["AD", "COACH"]
    }
  ];

  function currentUser() {
    try {
      return typeof currentSession !== "undefined" ? currentSession : null;
    } catch (error) {
      return null;
    }
  }

  function userKey(user = currentUser()) {
    return user?.id || user?.email || "guest";
  }

  function storageKey(user = currentUser()) {
    return `${STORAGE_PREFIX}:${VERSION}:${userKey(user)}`;
  }

  function storage() {
    try {
      return root.localStorage || null;
    } catch (error) {
      return null;
    }
  }

  function hasSeen(user = currentUser()) {
    const store = storage();
    if (!store) return false;
    try {
      return store.getItem(storageKey(user)) === "1";
    } catch (error) {
      return false;
    }
  }

  function markSeen(user = currentUser()) {
    const store = storage();
    if (!store) return;
    try {
      store.setItem(storageKey(user), "1");
    } catch (error) {
      // Ignore private-mode or storage-quota failures.
    }
  }

  function reset(user = currentUser()) {
    const store = storage();
    if (!store) return;
    try {
      store.removeItem(storageKey(user));
    } catch (error) {
      // Ignore storage failures.
    }
  }

  function updatesForRole(role) {
    return UPDATES.filter(update => update.audience.includes(role));
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function card(update) {
    return `<article class="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div class="flex items-start gap-3">
        <div class="text-2xl leading-none" aria-hidden="true">${update.icon}</div>
        <div class="min-w-0">
          <h3 class="font-display text-sm font-bold uppercase tracking-wide text-christwood-blue">${esc(update.title)}</h3>
          <p class="mt-1 text-xs leading-relaxed text-slate-600">${esc(update.body)}</p>
          <p class="mt-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">${esc(update.where)}</p>
          ${update.link ? `<a href="${esc(update.link)}" target="_blank" rel="noopener noreferrer" data-whats-new-link class="mt-2 inline-flex text-[11px] font-bold text-christwood-royal underline decoration-2 underline-offset-2">${esc(update.linkLabel || "Open")} ↗</a>` : ""}
        </div>
      </div>
    </article>`;
  }

  function closeModal(wrap, user, previousFocus) {
    if (!wrap || !wrap.isConnected) return;
    wrap.remove();
    document.body.style.overflow = "";
    markSeen(user);
    if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
  }

  function open(updates = updatesForRole(currentUser()?.role)) {
    if (typeof document === "undefined" || !document.body) return;
    if (document.getElementById("whats-new-modal")) return;
    const rows = Array.isArray(updates) ? updates : [];
    if (!rows.length) return;

    const user = currentUser();
    const previousFocus = document.activeElement;
    const wrap = document.createElement("div");
    wrap.id = "whats-new-modal";
    wrap.className = "fixed inset-0 z-[400] flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-sm sm:items-center sm:p-4";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", "whats-new-title");
    wrap.innerHTML = `
      <div class="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-white/20 bg-slate-50 shadow-2xl sm:rounded-3xl">
        <div class="relative overflow-hidden bg-gradient-to-br from-christwood-blue via-slate-900 to-christwood-royal px-5 py-6 text-white sm:px-7">
          <div class="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10 blur-2xl"></div>
          <div class="relative flex items-start justify-between gap-4">
            <div>
              <div class="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-sky-100">✨ Fresh for December 2026</div>
              <h2 id="whats-new-title" class="mt-3 font-display text-2xl font-bold uppercase tracking-tight sm:text-3xl">What's new in Christwood Athletics</h2>
              <p class="mt-1 text-sm text-slate-200">New tools you can use right now—no technical stuff, just the good part.</p>
            </div>
            <button type="button" data-whats-new-close aria-label="Close what's new" class="rounded-lg p-2 text-2xl leading-none text-white/70 transition hover:bg-white/10 hover:text-white">&times;</button>
          </div>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <div class="grid gap-3 sm:grid-cols-2">${rows.map(card).join("")}</div>
          <p class="mt-4 text-center text-[11px] text-slate-500">Some tools appear only for ADs, coaches, or supervisors. Your menu shows what your role can use.</p>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          <a href="./scoreboard.html" target="_blank" rel="noopener noreferrer" data-whats-new-link class="text-xs font-bold text-christwood-royal underline decoration-2 underline-offset-2">See the public scoreboard ↗</a>
          <button type="button" data-whats-new-close class="rounded-xl bg-christwood-blue px-4 py-2 text-xs font-bold text-white transition hover:bg-christwood-royal">Got it, let's go</button>
        </div>
      </div>`;

    document.body.appendChild(wrap);
    document.body.style.overflow = "hidden";

    const close = () => closeModal(wrap, user, previousFocus);
    wrap.querySelectorAll("[data-whats-new-close]").forEach(button => button.addEventListener("click", close));
    wrap.querySelectorAll("[data-whats-new-link]").forEach(link => link.addEventListener("click", () => setTimeout(close, 0)));
    wrap.addEventListener("click", event => { if (event.target === wrap) close(); });
    wrap.addEventListener("keydown", event => {
      if (event.key === "Escape") return close();
      if (event.key !== "Tab") return;
      const focusable = [...wrap.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")].filter(element => !element.disabled);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    wrap.querySelector("[data-whats-new-close]")?.focus();
  }

  function isEmbedded() {
    try {
      return root.self !== root.top;
    } catch (error) {
      return true;
    }
  }

  function schedule() {
    if (typeof document === "undefined" || isEmbedded()) return;
    let attempts = 0;
    const started = Date.now();

    function attempt() {
      attempts += 1;
      if (document.getElementById("whats-new-modal")) return;
      if (attempts > 30) return;
      const user = currentUser();
      if (!user?.id && !user?.email) {
        if (Date.now() - started < 45000) setTimeout(attempt, 1500);
        return;
      }
      if (!user.role) {
        if (Date.now() - started < 45000) setTimeout(attempt, 1500);
        return;
      }
      if (document.getElementById("role-tutorial-modal")) {
        setTimeout(attempt, 1200);
        return;
      }
      if (hasSeen(user)) return;
      const updates = updatesForRole(user.role);
      if (!updates.length) return;
      open(updates);
    }

    setTimeout(attempt, 3000);
  }

  root.WhatsNew = {
    VERSION,
    UPDATES,
    updatesForRole,
    hasSeen,
    markSeen,
    reset,
    open,
    schedule
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", schedule);
    } else {
      schedule();
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
