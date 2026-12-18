(function (root) {
  "use strict";

  const VERSION = "2026-12-10";
  const STORAGE_PREFIX = "csw_whats_new_seen";
  const ALL_ROLES = ["AD", "COACH", "NURSE", "SUPERVISOR", "STUDENT", "PARENT"];

  const ICONS = {
    scoreboard: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h4M7 13h4M15 9h2M15 13h2"/>',
    officials: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 2.5-5 6-5s6 2 6 5"/><path d="m16 11 2 2 4-4"/>',
    budget: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/><path d="M16 15h2"/>',
    certifications: '<path d="M12 3 20 6v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    recruiting: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/><path d="M22 9v6"/>',
    film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9h4M17 9h4M3 15h4M17 15h4"/><path d="m10 9 5 3-5 3z"/>',
    alumni: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 2.5-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2"/><path d="M15 15c3 0 5 1.5 5 4"/>',
    weather: '<circle cx="8" cy="8" r="3"/><path d="M8 2v2M8 12v2M2 8h2M12 8h2M3.5 3.5l1.5 1.5M11 11l1.5 1.5M12.5 3.5 11 5M5 11l-1.5 1.5"/><path d="M13 18h6a3 3 0 0 0 0-6 4 4 0 0 0-7.5-1"/>',
    recap: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="m13 5 4 4"/>',
    accessibility: '<circle cx="12" cy="4" r="2"/><path d="M4 8h16M12 8v6M8 22l4-8 4 8"/>',
    dollars: '<path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    guides: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>'
  };

  function iconSvg(name) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.guides}</svg>`;
  }

  const UPDATES = [
    {
      id: "scoreboard",
      icon: "scoreboard",
      title: "The scoreboard got a glow-up",
      body: "A bold new broadcast-style page shows recent finals, upcoming contests, and a sponsor spotlight. Open it from the public page in one tap.",
      where: "Public scoreboard",
      link: "./scoreboard.html",
      linkLabel: "Open scoreboard",
      audience: ALL_ROLES
    },
    {
      id: "officials",
      icon: "officials",
      title: "Officials & assignments",
      body: "Add officials, assign them to contests, track confirmation, and export a pay sheet. Coaches can see their own assignments.",
      where: "Admin Center → Schedule & Game Day → Officials",
      audience: ["AD", "COACH"]
    },
    {
      id: "budget",
      icon: "budget",
      title: "Budgets & purchasing",
      body: "Create program budgets, submit purchase or reimbursement requests, and approve them. Records and approvals only—no payments are processed.",
      where: "Admin Center → Administration → Budget & Purchasing",
      audience: ["AD", "COACH"]
    },
    {
      id: "certifications",
      icon: "certifications",
      title: "Coach certifications",
      body: "Track CPR, first aid, background checks, coaching licenses, and expiry dates so nothing slips through.",
      where: "Admin Center → People → Coach Certifications",
      audience: ["AD", "COACH"]
    },
    {
      id: "recruiting",
      icon: "recruiting",
      title: "Recruiting hub",
      body: "Build recruiting profiles, checklists, and college-coach contact logs for athletes on your teams.",
      where: "Admin Center → Programs & Teams → Recruiting",
      audience: ["AD", "COACH"]
    },
    {
      id: "film",
      icon: "film",
      title: "Film room",
      body: "Link game film, tag clips by timestamp, and keep review notes with the staff.",
      where: "Admin Center → Programs & Teams → Film Room",
      audience: ["AD", "COACH"]
    },
    {
      id: "alumni",
      icon: "alumni",
      title: "Alumni & boosters",
      body: "Keep alumni and booster contacts, engagement status, and outreach consent in one place. Import names from the alumni honors list.",
      where: "Admin Center → People → Alumni & Boosters",
      audience: ["AD"]
    },
    {
      id: "weather",
      icon: "weather",
      title: "Live weather check",
      body: "Load the current Chennai heat index and AQI with one click, then review the safety guidance before recording conditions.",
      where: "Admin Center → Safety & Weather",
      audience: ["AD", "COACH", "NURSE", "SUPERVISOR"]
    },
    {
      id: "recap",
      icon: "recap",
      title: "Instant recap drafts",
      body: "Use “Draft from score” on the Game Day page to turn a final score into a recap you can edit before saving.",
      where: "Game Day → Live scoring log & recap",
      audience: ["AD", "COACH"]
    },
    {
      id: "record-book",
      icon: "scoreboard",
      title: "The record book is open",
      body: "School records. Championship banners. Milestone moments. The new public Record Book puts Christwood history front and center.",
      where: "Public page → Athletics Hub → Record Book",
      link: "#athletics-hub-section",
      linkLabel: "Open record book",
      audience: ALL_ROLES
    },
    {
      id: "athletics-hub",
      icon: "guides",
      title: "One page. All of athletics.",
      body: "The record book, highlight reels, family FAQ, and pulse surveys now live right on the main athletics page — no second site needed.",
      where: "Public page → Athletics Hub",
      link: "#athletics-hub-section",
      linkLabel: "Open Athletics Hub",
      audience: ALL_ROLES
    },
    {
      id: "kiosk",
      icon: "scoreboard",
      title: "Lobby-ready scoreboard",
      body: "Fire up a full-screen, auto-refreshing scoreboard for the gym, gate, or event desk. Sponsor cards rotate on their own.",
      where: "Public scoreboard",
      link: "./scoreboard.html?kiosk=1",
      linkLabel: "Open kiosk",
      audience: ALL_ROLES
    },
    {
      id: "growth-suite",
      icon: "certifications",
      title: "Fourteen new staff tools",
      body: "Scouting, playing time, reel publishing, sponsor fulfillment, concessions, maintenance, trip packets, development reports, weather automation, and more—ready in one Growth Suite.",
      where: "Admin Center → Growth Suite",
      audience: ["AD", "COACH", "NURSE", "SUPERVISOR"]
    },
    {
      id: "accessibility",
      icon: "accessibility",
      title: "Easier to use for everyone",
      body: "Keyboard focus rings, reduced-motion support, and screen-reader-friendly status messages are now built in.",
      where: "Everywhere",
      audience: ALL_ROLES
    },
    {
      id: "dollars",
      icon: "dollars",
      title: "Dollars across the board",
      body: "Fees, budgets, official pay, sponsor amounts, and equipment costs now display in US dollars.",
      where: "Everywhere money is shown",
      audience: ALL_ROLES
    },
    {
      id: "guides",
      icon: "guides",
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
    const samePage = String(update.link || "").startsWith("#");
    return `<article class="csw-whats-new__card">
      <div class="flex items-start gap-3">
        <div class="csw-whats-new__icon" aria-hidden="true">${iconSvg(update.icon)}</div>
        <div class="min-w-0">
          <h3 class="csw-whats-new__title font-display text-sm uppercase tracking-wide">${esc(update.title)}</h3>
          <p class="csw-whats-new__body mt-1 text-xs leading-relaxed">${esc(update.body)}</p>
          <p class="csw-whats-new__where mt-2 text-[10px] font-bold uppercase tracking-wide">${esc(update.where)}</p>
          ${update.link ? `<a href="${esc(update.link)}" ${samePage ? "" : 'target="_blank" rel="noopener noreferrer"'} data-whats-new-link class="csw-whats-new__link mt-2 inline-flex text-[11px] font-bold">${esc(update.linkLabel || "Open")} ↗</a>` : ""}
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
    wrap.className = "csw-whats-new";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", "whats-new-title");
    wrap.innerHTML = `
      <div class="csw-whats-new__panel">
        <div class="csw-whats-new__header">
          <div class="csw-whats-new__orb"></div>
          <div class="relative flex items-start justify-between gap-4">
            <div>
              <div class="csw-whats-new__badge">Fresh for December 2026</div>
              <h2 id="whats-new-title" class="mt-3 font-display text-2xl font-bold uppercase tracking-tight sm:text-3xl">What's new in Christwood Athletics</h2>
              <p class="mt-1 text-sm text-slate-200">New tools you can use right now—no technical stuff, just the good part.</p>
            </div>
            <button type="button" data-whats-new-close aria-label="Close what's new" class="csw-whats-new__close">&times;</button>
          </div>
        </div>
        <div class="csw-whats-new__scroll">
          <div class="csw-whats-new__grid">${rows.map(card).join("")}</div>
          <p class="mt-4 text-center text-[11px] text-slate-500">Some tools appear only for ADs, coaches, or supervisors. Your menu shows what your role can use.</p>
        </div>
        <div class="csw-whats-new__footer">
          <a href="./scoreboard.html" target="_blank" rel="noopener noreferrer" data-whats-new-link class="csw-whats-new__link text-xs font-bold">See the public scoreboard ↗</a>
          <button type="button" data-whats-new-close class="csw-whats-new__button">Got it, let's go</button>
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
