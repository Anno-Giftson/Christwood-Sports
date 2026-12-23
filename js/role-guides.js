(function (root) {
  "use strict";

  const TUTORIAL_KEY_PREFIX = "csw_role_tutorial_seen_v1";

  const TUTORIALS = {
    AD: {
      label: "Athletic Director",
      title: "Welcome to your Athletics Dashboard",
      subtitle: "A quick tour of the tools that run the department.",
      steps: [
        {
          title: "Start on the dashboard",
          body: "See key numbers, the next seven days, items that need attention, and recent notification and audit activity. Use Quick Actions or Ctrl/Cmd + K to jump straight to a task."
        },
        {
          title: "Run programs and people",
          body: "Programs, Sports Pages & Team Ops, and Roster & Player Info have separate tabs in the left navigation, alongside Student Directory, Student Progress, Volunteers, and Tryouts. Sports Pages & Team Ops includes public page content, player stats, practice plans, equipment, team page settings, and announcements. Each program keeps its own roster tabs, titles, schedule, attendance, forms, and media."
        },
        {
          title: "Communicate and control access",
          body: "Publish announcements, send push alerts, open Team Chat, review photos and forms, and manage feature grants. Limited grants send actions to the review queue; sensitive features stay AD-only."
        }
      ]
    },
    COACH: {
      label: "Head Coach",
      title: "Welcome to your Coach Portal",
      subtitle: "Everything below is limited to the programs assigned to you.",
      steps: [
        {
          title: "Your assigned programs",
          body: "Your portal shows only the sports you lead. Open Programs to update public program details, or Roster & Player Info to manage athletes, jersey numbers, positions, roster tabs, and titles for those teams. Grades come from the Student Directory and are read-only for coaches."
        },
        {
          title: "Game day and attendance",
          body: "Use Games & Contests for contests and final scores, Practices & Attendance for sessions and check-in links, and Game Day for travel, bus, and RSVP details."
        },
        {
          title: "Review and communicate",
          body: "Review team forms and family photos, manage volunteers and team operations, and message families in Team Chat. If your access is limited, submit the action for AD or head-coach review."
        }
      ]
    },
    STUDENT: {
      label: "Student-Athlete",
      title: "Welcome to My Sports",
      subtitle: "Your teams, schedules, and team tools in one place.",
      steps: [
        {
          title: "See your teams",
          body: "My Sports lists the programs you are rostered on, your jersey number, position, and any team title such as Captain or Leader. Open a team card to see that team's roster, schedule, points, and coach announcements."
        },
        {
          title: "Know your schedule",
          body: "Upcoming practices and games show maps and calendar links. For away games you can record whether you are riding the bus, and travel details appear when your team has them."
        },
        {
          title: "Use your team tools",
          body: "Open Team Chat, complete team forms, upload family photos, and volunteer. If you have limited feature access, some actions are sent to a coach or AD for review first."
        }
      ]
    }
  };

  const GUIDES = {
    AD: {
      label: "Athletic Director",
      title: "AD Feature Guide",
      summary: "Every department tool, who can use it, and where to find it. This page is visible only to Athletic Directors.",
      sections: [
        {
          title: "Command center and oversight",
          features: [
            { name: "Dashboard", where: "Admin Center → Dashboard", body: "Key counts, the next seven days, items needing attention, and quick actions for common tasks." },
            { name: "Preview as a portal user", where: "Admin Center → Preview as", body: "Choose a sport, then preview the coach, student, or parent portal. Preview is read-only; edits are not saved." },
            { name: "Quick Actions and Command Palette", where: "Dashboard or Ctrl/Cmd + K", body: "Jump directly to adding a contest, registering a student, publishing news, importing a roster, or reviewing forms and photos." },
            { name: "Notification delivery log", where: "Dashboard → Notification Delivery Log", body: "Recent roster blasts, class excusals, schedule alerts, and push requests. Delivery is not guaranteed." },
            { name: "Audit log", where: "Dashboard → Audit Log", body: "Filter and export recent inserts, updates, and deletes. Use it to investigate changes and account activity." },
            { name: "Backup and download", where: "Dashboard → Backup & Download", body: "Download a full data backup plus games and roster spreadsheets before large changes." }
          ]
        },
        {
          title: "Programs, people, and operations",
          features: [
            { name: "Programs", where: "Programs & Teams → Programs", body: "Create sports, edit public program details, assign coaching staff, build team forms, and archive a sport." },
            { name: "Sports Pages & Team Ops", where: "Programs & Teams → Sports Pages & Team Ops", body: "Pick one sport and edit its public page content, player stats and stat leader visibility, practice plans, equipment, team page settings, and announcements. Rosters, schedules, forms, and payments stay in their own sections." },
            { name: "Roster & Player Info", where: "Programs & Teams → Roster & Player Info", body: "Build roster tabs, edit jersey numbers and positions, add student titles, import or export rosters, and email a full roster. Grades are managed in the Student Directory." },
            { name: "Student Directory", where: "Details → Student Directory", body: "Register or bulk-import student accounts, assign teams, export student information, promote a grade, archive graduates, and delete accounts when required. Changing a grade requires your AD password." },
            { name: "Student Progress", where: "Details → Student Progress", body: "Private, non-medical coach notes and progress observations. Keep medical and eligibility records with the school office." },
            { name: "Volunteers", where: "Details → Volunteers", body: "Create volunteer events, review sign-ups, and send reminders to families." },
            { name: "Tryouts", where: "Programs & Teams → Tryouts", body: "Publish tryout details and manage tryout interest without exposing selection decisions publicly." }
          ]
        },
        {
          title: "Schedule, attendance, and game day",
          features: [
            { name: "Games & Contests", where: "Schedule & Game Day → Games & Contests", body: "Add contests, bulk-import schedules, edit matchups, post final scores, set bus details, and send schedule or score push alerts." },
            { name: "Practices & Attendance", where: "Schedule & Game Day → Practices & Attendance", body: "Schedule practices, open attendance sessions, share kiosk check-in links, mark students present, tardy, excused, or absent, and choose the default for unmarked students." },
            { name: "Attendance summary", where: "Games & Contests → Season Attendance Summary", body: "See present, tardy, excused, absent, unmarked, and attendance percentage totals for a program, and download the spreadsheet." },
            { name: "Game Day", where: "Schedule & Game Day → Game Day", body: "Review travel, bus assignments, family bus RSVPs, and game-day volunteer needs." },
            { name: "Class Excusals", where: "Schedule & Game Day → Class Excusals", body: "Release an early-dismissal pass, notify the faculty mailing list, and keep an issued-pass log." }
          ]
        },
        {
          title: "Content, communication, and media",
          features: [
            { name: "Announcements", where: "Content → Announcements", body: "Publish department news, schedule posts, target students, parents, or staff by role and grade, mark urgent or pinned items, and send an announcement push." },
            { name: "Photos & Media", where: "Content → Photos & Media", body: "Review family submissions, approve or reject with a reason, manage program galleries, and clean up orphaned or old chat media." },
            { name: "Forms", where: "Content → Forms", body: "Build team forms, set per-person and total submission limits, collect private uploads, and review responses with status, notes, and follow-up dates." },
            { name: "Pages", where: "Content → Pages", body: "Create public department pages with headings, text, images, buttons, callouts, dividers, and forms using the page builder." },
            { name: "Team Chat", where: "Team Chat", body: "Message staff and students in team channels, manage announcement-only channels, create groups, and archive or export conversations." },
            { name: "Push notifications", where: "Header → Alerts", body: "Enable device alerts for announcements, schedules, scores, chat, forms, photos, volunteers, and equipment. Preferences are respected per user." }
          ]
        },
        {
          title: "Administration and security",
          features: [
            { name: "School settings and identity", where: "Administration → Settings", body: "Edit conference and division labels, public program identity, and family resources. Set each season's rollover month, day, and time, choose the school time zone, and enable automatic season rollover. Only ADs can change school-wide settings." },
            { name: "Staff accounts and account health", where: "People → Staff Accounts; Administration → Settings", body: "Provision AD, head-coach, nurse-only, and nurse + AD accounts. Assign programs, grant or remove Physicals access for AD accounts, reset passwords or 2FA, and review profile and email-confirmation health." },
            { name: "Physicals list and profile photos", where: "People → Physicals; Administration → Settings", body: "Students and roster athletes are added to the Physicals list automatically. Use Refresh student list if someone was just added. The list does not upload medical records. Under Settings, turn student or coach profile-photo updates on or off." },
            { name: "Access Control", where: "Administration → Settings → Access Control", body: "Grant full or limited feature access to staff and students. Sensitive features cannot be delegated. Limited actions go to the review queue." },
            { name: "Archives and season rollover", where: "Administration → Archives", body: "Archive a sport or season, edit archived records, snapshot team chat, export archives, and run end-of-year cleanup." },
            { name: "Data Quality and cleanup", where: "Administration → Data Quality", body: "Find duplicate or incomplete records, clean stale data, and remove orphaned files. Destructive actions require confirmation." }
          ]
        },
        {
          title: "Access rules to remember",
          features: [
            { name: "Full access", where: "Access Control", body: "The user can use the feature immediately for the selected sport, or across all sports when no sport is selected." },
            { name: "Limited access", where: "Access Control → Review Queue", body: "The user can prepare an action but it is applied only after an AD or assigned head coach approves it. Reviewers cannot approve their own request." },
            { name: "Sensitive features", where: "Access Control", body: "Sensitive features such as staff accounts, parent accounts, access control, school settings, data cleanup, and archives stay AD-only and cannot be delegated." }
          ]
        }
      ]
    },
    COACH: {
      label: "Head Coach",
      title: "Coach Feature Guide",
      summary: "Your coach tools, scoped to the programs assigned to you by the Athletic Director.",
      sections: [
        {
          title: "Your portal",
          features: [
            { name: "Assigned programs", where: "Coach Portal header", body: "The portal lists the sports you lead. You cannot see or edit another coach's program." },
            { name: "My profile photo", where: "Coach Portal header", body: "Upload, change, or remove your own profile photo when the Athletic Director has enabled coach photo updates." },
            { name: "Dashboard shortcuts", where: "Coach Portal", body: "Use the navigation to reach schedules, rosters, attendance, forms, photos, volunteers, and team operations for your teams." }
          ]
        },
        {
          title: "Roster and student progress",
          features: [
            { name: "Programs", where: "Programs & Teams → Programs", body: "Update public program details and coaching staff for your teams." },
            { name: "Sports Pages & Team Ops", where: "Programs & Teams → Sports Pages & Team Ops", body: "Pick one of your teams and edit its public page content, player stats and stat leader visibility, practice plans, equipment, team page settings, and announcements." },
            { name: "Roster & Player Info", where: "Programs & Teams → Roster & Player Info", body: "Add or remove athletes, edit jersey numbers and positions, organize roster tabs, and set a student title such as Captain. Grades are managed in the Student Directory." },
            { name: "Student titles", where: "Programs & Teams → Roster & Player Info", body: "Titles appear beside the athlete's name on the public roster and in the student portal." },
            { name: "Student Progress", where: "Details → Student Progress", body: "Record private, non-medical progress notes for athletes on your teams. Do not store medical or eligibility records here." },
            { name: "Student Directory", where: "Details → Student Directory", body: "View students and their team memberships read-only. Only Athletic Directors can add, edit, or delete student accounts." }
          ]
        },
        {
          title: "Schedule and game day",
          features: [
            { name: "Games & Contests", where: "Schedule & Game Day → Games & Contests", body: "View and edit contests for your teams and post final scores. If your access is limited, score changes are sent for review." },
            { name: "Practices & Attendance", where: "Schedule & Game Day → Practices & Attendance", body: "Schedule practices and run attendance sessions. Mark present, tardy, excused, or absent and use bulk marking for the rest of the roster." },
            { name: "Attendance kiosk", where: "Attendance session → Check-in link", body: "Share the kiosk link with athletes or open attendance mode on your device. Kiosk lock prevents students from changing the session." },
            { name: "Game Day", where: "Schedule & Game Day → Game Day", body: "See travel plans, bus assignments, and family bus RSVPs for your away contests." },
            { name: "Class Excusals", where: "Schedule & Game Day → Class Excusals", body: "Release an early-dismissal pass for your athletes and notify the faculty mailing list." }
          ]
        },
        {
          title: "Content and family tools",
          features: [
            { name: "Photos & Media", where: "Content → Photos & Media", body: "Upload team photos and videos, review family photo submissions, and approve or reject with a reason. Limited reviewers send decisions for approval." },
            { name: "Forms", where: "Content → Forms", body: "Create team forms, set submission limits, collect private uploads, and review responses. Limited reviewers send review decisions for approval." },
            { name: "Volunteers", where: "Details → Volunteers", body: "Create volunteer needs for your teams, review sign-ups, and send reminders." },
            { name: "Facilities", where: "Administration → Facilities", body: "View facility and venue information available to coaches. School-wide settings remain AD-only." }
          ]
        },
        {
          title: "Communication and access",
          features: [
            { name: "Team Chat", where: "Header → Team Chat", body: "Message athletes and staff in your team channels. Announcement-only channels restrict posting to head coaches and ADs." },
            { name: "Push alerts", where: "Header → Alerts", body: "Send schedule and score push alerts for your teams and enable device notifications for your own account." },
            { name: "Limited access review", where: "Any guarded action", body: "If you have limited access, the action is queued for an AD or assigned head coach. You cannot approve your own request." },
            { name: "Access requests", where: "Review queue", body: "Track pending, approved, and rejected requests. Only full-access reviewers can approve them." }
          ]
        }
      ]
    },
    STUDENT: {
      label: "Student-Athlete",
      title: "Student Feature Guide",
      summary: "Your teams, schedule, team chat, forms, and game-day tools.",
      sections: [
        {
          title: "My Sports",
          features: [
            { name: "My teams", where: "My Sports", body: "See every program you are rostered on, your jersey number, position, and any team title such as Captain or Leader." },
            { name: "Program pages", where: "Teams & Rosters → Open Team Page", body: "View your team's public overview, roster, schedule, results, photos, and team forms." },
            { name: "Team pages", where: "My Sports → Open team hub", body: "Open the normal team page. When you are signed in, a Team Hub tab adds coach announcements, next practices and contests, and team stats that visitors cannot see." },
            { name: "My profile photo", where: "My Sports → Settings", body: "Upload, change, or remove your own profile photo when the Athletic Director has enabled student photo updates." },
            { name: "Athlete profile and portfolio", where: "My Sports → Settings", body: "Add your sports, headline, bio, achievements, stats, links, and highlight video when the Athletic Director allows student profile updates." }
          ]
        },
        {
          title: "Schedule and game day",
          features: [
            { name: "Practices", where: "My Sports → Upcoming Practice Schedule", body: "See practice date, time, and location with map and calendar links. You get an alert when a coach adds a practice. If you have attendance access, a Take Attendance button may appear." },
            { name: "Games", where: "My Sports → Upcoming Games", body: "See opponents, dates, times, locations, results, and travel details your coach has shared." },
            { name: "Bus RSVP", where: "My Sports → Away game", body: "Mark whether you are riding the bus or not riding. Coaches see the response in the Game Day travel log." },
            { name: "Early dismissal", where: "My Sports → Upcoming Games & Dismissals", body: "See early-dismissal information released by your coach or AD." }
          ]
        },
        {
          title: "Team communication and forms",
          features: [
            { name: "Team Chat", where: "Header → Team Chat", body: "Read and send messages in your team channels. Some channels are announcement-only and restrict posting to coaches and ADs." },
            { name: "Team forms", where: "Team page → Team Forms", body: "Complete registration, jersey, event RSVP, and parent volunteer forms. Some forms allow one response per person and some have a total cap." },
            { name: "Private uploads", where: "Team forms", body: "Upload files only when the form asks for them. Private uploads are visible to authorized staff, not the public." },
            { name: "Family photos", where: "Families → Family Photos", body: "Submit a game or practice photo for review. Photos appear publicly only after the Athletics office approves them." },
            { name: "Volunteers", where: "Families → Volunteer & Transport", body: "Sign up for snacks, gate duty, carpool, or travel support when your team posts a need." }
          ]
        },
        {
          title: "Access and privacy",
          features: [
            { name: "Limited access", where: "Any guarded action", body: "If a coach or AD gives you limited access, the action is sent to them for review before it takes effect. You cannot approve your own request." },
            { name: "Your account", where: "My Sports → Account Security", body: "Change your password after the temporary first-login password. Keep your login private and sign out on shared devices." },
            { name: "Privacy", where: "Portal privacy notice", body: "Your own teams and records stay private. The student directory shows names, grades, and team memberships only; contact details are not shown. Do not post medical, payment-card, or other sensitive information in forms or chat." }
          ]
        }
      ]
    }
  };

  function esc(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function tutorialKey(role, userId) {
    return `${TUTORIAL_KEY_PREFIX}_${role}_${userId}`;
  }

  function canViewGuide(role) {
    if (!currentSession) return false;
    if (currentSession.role === "AD") return true;
    if (currentSession.role === "COACH") return role === "COACH";
    if (currentSession.role === "STUDENT") return role === "STUDENT";
    return false;
  }

  function visibleGuideRoles() {
    if (!currentSession) return [];
    if (currentSession.role === "AD") return ["AD", "COACH", "STUDENT"];
    if (currentSession.role === "COACH") return ["COACH"];
    if (currentSession.role === "STUDENT") return ["STUDENT"];
    return [];
  }

  function guideRoleForSession() {
    if (!currentSession) return "STUDENT";
    return ["AD", "COACH", "STUDENT"].includes(currentSession.role) ? currentSession.role : "STUDENT";
  }

  function renderGuide(role) {
    const guide = GUIDES[role];
    const view = document.getElementById("feature-guide-view");
    if (!guide || !view) return;

    document.getElementById("feature-guide-eyebrow").textContent = guide.label;
    document.getElementById("feature-guide-title").textContent = guide.title;
    document.getElementById("feature-guide-summary").textContent = guide.summary;
    document.getElementById("feature-guide-back").onclick = () => switchMainView(
      currentSession?.role === "STUDENT" ? "student" : currentSession?.role === "COACH" ? "admin" : "admin"
    );

    const tabs = visibleGuideRoles();
    document.getElementById("feature-guide-tabs").innerHTML = tabs.length > 1
      ? tabs.map(item => `<button type="button" onclick="openFeatureGuide('${item}')" class="px-3.5 py-2 rounded-xl text-xs font-bold border transition ${item === role ? "bg-christwood-blue text-white border-christwood-blue" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}">${esc(GUIDES[item].label)} Guide</button>`).join("")
      : "";

    document.getElementById("feature-guide-content").innerHTML = guide.sections.map(section => `
      <section class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-200 bg-slate-50">
          <h2 class="font-display text-lg font-bold uppercase tracking-wide text-christwood-blue">${esc(section.title)}</h2>
        </div>
        <div class="divide-y divide-slate-100">
          ${section.features.map(feature => `
            <article class="p-5 grid sm:grid-cols-[minmax(0,220px)_1fr] gap-2 sm:gap-5">
              <div>
                <h3 class="text-sm font-bold text-slate-900">${esc(feature.name)}</h3>
                <p class="text-[11px] font-semibold uppercase tracking-wide text-christwood-royal mt-1">${esc(feature.where)}</p>
              </div>
              <p class="text-sm leading-relaxed text-slate-600">${esc(feature.body)}</p>
            </article>
          `).join("")}
        </div>
      </section>
    `).join("");
  }

  function openFeatureGuide(role) {
    if (!currentSession) {
      showToast("Sign in to open a feature guide.", "error");
      return;
    }
    const target = role || guideRoleForSession();
    if (!canViewGuide(target)) {
      showToast(target === "AD"
        ? "Only an Athletic Director can open the AD guide."
        : "This guide is not available for your account.", "error");
      return;
    }
    window.currentGuideRole = target;
    switchMainView("guide");
  }

  function copyFeatureGuideLink() {
    if (!currentSession) {
      showToast("Sign in to copy a feature guide link.", "error");
      return;
    }
    const role = window.currentGuideRole || guideRoleForSession();
    if (!canViewGuide(role)) {
      showToast("This guide is not available for your account.", "error");
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}#guide/${role.toLowerCase()}`;
    if (typeof copyPortalLink === "function") {
      return copyPortalLink(url, "Feature guide link copied.");
    }
    if (!navigator.clipboard?.writeText) {
      showToast("Could not copy the link. Copy it from the address bar instead.", "error");
      return;
    }
    navigator.clipboard.writeText(url)
      .then(() => showToast("Feature guide link copied.", "success"))
      .catch(() => showToast("Could not copy the link. Copy it from the address bar instead.", "error"));
  }

  function markTutorialSeen(role) {
    if (!currentSession?.id) return;
    try {
      localStorage.setItem(tutorialKey(role, currentSession.id), "true");
    } catch (error) {
      console.warn("Could not save tutorial state:", error);
    }
  }

  function showRoleTutorial(role) {
    const tutorial = TUTORIALS[role];
    if (!tutorial || document.getElementById("role-tutorial-modal")) return;
    markTutorialSeen(role);

    let step = 0;
    const wrap = document.createElement("div");
    wrap.id = "role-tutorial-modal";
    wrap.className = "fixed inset-0 z-[95] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", "role-tutorial-title");
    wrap.innerHTML = `
      <div class="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-4">
          <div>
            <p class="text-[11px] font-bold uppercase tracking-wider text-christwood-royal">${esc(tutorial.label)} quick start</p>
            <h2 id="role-tutorial-title" class="font-display text-xl font-bold text-christwood-blue uppercase mt-1">${esc(tutorial.title)}</h2>
            <p class="text-xs text-slate-500 mt-1">${esc(tutorial.subtitle)}</p>
          </div>
          <button type="button" id="role-tutorial-close" aria-label="Close tutorial" class="text-slate-400 hover:text-slate-700 text-2xl leading-none">×</button>
        </div>
        <div class="p-5 sm:p-6">
          <div id="role-tutorial-step" class="min-h-[150px]"></div>
          <div id="role-tutorial-dots" class="flex items-center gap-1.5 mt-4"></div>
        </div>
        <div class="px-5 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <button type="button" id="role-tutorial-skip" class="text-xs font-bold text-slate-500 hover:text-slate-800">Skip tutorial</button>
          <div class="flex items-center gap-2 ml-auto">
            <button type="button" id="role-tutorial-back" class="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50">Back</button>
            <button type="button" id="role-tutorial-guide" class="px-3.5 py-2 rounded-xl bg-sky-50 text-christwood-blue border border-sky-200 text-xs font-bold hover:bg-sky-100">Open full guide</button>
            <button type="button" id="role-tutorial-next" class="px-4 py-2 rounded-xl bg-christwood-blue hover:bg-christwood-royal text-white text-xs font-bold">Next</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);

    const stepBox = wrap.querySelector("#role-tutorial-step");
    const dots = wrap.querySelector("#role-tutorial-dots");
    const backBtn = wrap.querySelector("#role-tutorial-back");
    const nextBtn = wrap.querySelector("#role-tutorial-next");
    const close = () => wrap.remove();

    const paint = () => {
      const item = tutorial.steps[step];
      stepBox.innerHTML = `
        <div class="flex items-start gap-3">
          <span class="shrink-0 w-8 h-8 rounded-xl bg-christwood-blue text-white flex items-center justify-center text-sm font-bold">${step + 1}</span>
          <div>
            <h3 class="text-base font-bold text-slate-900">${esc(item.title)}</h3>
            <p class="text-sm leading-relaxed text-slate-600 mt-1.5">${esc(item.body)}</p>
          </div>
        </div>
      `;
      dots.innerHTML = tutorial.steps.map((_, index) => `<span class="h-1.5 rounded-full ${index === step ? "w-6 bg-christwood-blue" : "w-1.5 bg-slate-300"}"></span>`).join("");
      backBtn.classList.toggle("invisible", step === 0);
      nextBtn.textContent = step === tutorial.steps.length - 1 ? "Finish" : "Next";
    };

    wrap.querySelector("#role-tutorial-close").onclick = close;
    wrap.querySelector("#role-tutorial-skip").onclick = close;
    backBtn.onclick = () => { if (step > 0) { step -= 1; paint(); } };
    nextBtn.onclick = () => {
      if (step >= tutorial.steps.length - 1) {
        close();
        return;
      }
      step += 1;
      paint();
    };
    wrap.querySelector("#role-tutorial-guide").onclick = () => {
      close();
      openFeatureGuide(role);
    };
    wrap.addEventListener("click", event => { if (event.target === wrap) close(); });
    document.addEventListener("keydown", function onKey(event) {
      if (!document.getElementById("role-tutorial-modal")) {
        document.removeEventListener("keydown", onKey);
        return;
      }
      if (event.key === "Escape") close();
    });

    paint();
  }

  function maybeShowRoleTutorial(role) {
    if (!currentSession || !["AD", "COACH", "STUDENT"].includes(role)) return;
    if (currentSession.mustChangePassword) return;
    if (document.getElementById("role-tutorial-modal")) return;
    let seen = false;
    try {
      seen = localStorage.getItem(tutorialKey(role, currentSession.id)) === "true";
    } catch (error) {
      seen = false;
    }
    if (seen) return;
    showRoleTutorial(role);
  }

  GUIDES.AD.sections.push({
    title: "Department operations",
    features: [
      { name: "Officials & assignments", where: "Admin Center → Schedule & Game Day → Officials", body: "Add officials, assign them to contests, track confirmation and completion, and export a pay sheet. Pay values are records only; the portal does not process payments." },
      { name: "Budget & purchasing", where: "Admin Center → Administration → Budget & Purchasing", body: "Create program budgets, review purchase and reimbursement requests, approve or reject them, and export a CSV. Settlement happens outside the portal." },
      { name: "Coach certifications", where: "Admin Center → People → Coach Certifications", body: "Track CPR, first aid, background checks, coaching licenses, and expiry dates for staff." },
      { name: "Recruiting", where: "Admin Center → Programs & Teams → Recruiting", body: "Build college-recruiting profiles, checklists, and college-coach contact logs for athletes." },
      { name: "Film room", where: "Admin Center → Programs & Teams → Film Room", body: "Link game film, tag clips by timestamp, and keep review notes with the staff." },
      { name: "Alumni & boosters", where: "Admin Center → People → Alumni & Boosters", body: "Maintain alumni and booster contacts, engagement status, and consent for outreach. Import names from the alumni honors list." },
      { name: "Public scoreboard", where: "Admin Center → Administration → Public Scoreboard", body: "Configure the public scoreboard, choose which sponsors appear, copy an embed code, and generate social share text." }
    ]
  });

  GUIDES.COACH.sections.push({
    title: "Program operations",
    features: [
      { name: "Officials", where: "Admin Center → Schedule & Game Day → Officials", body: "See officials assigned to your contests and export your team's pay sheet. Only an AD can add or assign officials." },
      { name: "Budget requests", where: "Admin Center → Administration → Budget & Purchasing", body: "Submit purchase or reimbursement requests for your program. An AD approves them. The portal does not process payments." },
      { name: "My certifications", where: "Admin Center → People → Coach Certifications", body: "View your own certification records and expiry dates." },
      { name: "Recruiting", where: "Admin Center → Programs & Teams → Recruiting", body: "Build recruiting profiles, checklists, and college-coach contact logs for athletes on your teams." },
      { name: "Film room", where: "Admin Center → Programs & Teams → Film Room", body: "Link film for your teams, tag clips by timestamp, and keep review notes." }
    ]
  });

  root.FeatureGuideTools = {
    GUIDES,
    TUTORIALS,
    canViewGuide,
    visibleGuideRoles,
    renderGuide,
    openFeatureGuide,
    copyFeatureGuideLink,
    maybeShowRoleTutorial,
    showRoleTutorial
  };
  root.openFeatureGuide = openFeatureGuide;
  root.copyFeatureGuideLink = copyFeatureGuideLink;
  root.maybeShowRoleTutorial = maybeShowRoleTutorial;
})(typeof globalThis !== "undefined" ? globalThis : window);
