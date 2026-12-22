# Classic admin → React shell parity checklist

Audited against the classic admin navigation in `js/admin-portal.js` and the new shell registry in `admin-react/src/lib/features.js`.

## How the new shell covers the classic admin

- **Native React page** — the feature is implemented directly in `admin-react/`.
- **Bridge** — the classic pane is mounted inside the new shell with the same signed-in staff session.
- Every classic admin tab that is exposed in the classic navigation is reachable in the new shell.
- The classic `availability` panel is not linked from the classic navigation, and `honors` is an alias for `awards`; they are recorded at the bottom for completeness.

Summary: **53 classic admin tabs** = 3 native equivalents + 50 bridge modules. The new shell also has a native **Volunteer proof** page, which is an extra proof-letter workflow rather than a replacement for the classic Volunteers & Transport module.

## Checklist

### Overview

- [x] **Today** — native React. Next events, pending forms, media consent gaps, physical gaps, open safety cases, volunteer approvals, urgent alert, announcements.
- [x] **Dashboard** — bridge. KPI cards, recent activity, quick actions, command palette, next 7 days, needs attention, unified inbox, notification delivery log.
- [x] **Notification Center** — bridge. Notification list, filters, read state, delivery history.

### People

- [x] **Student Directory** — bridge. Add student-athlete, parent/guardian login, emergency contacts, grade level, school-domain validation, directory table, private notes, import/export and bulk actions.
- [x] **Staff Accounts** — bridge. Add staff, assign role, reset password, delete account, staff account status.
- [x] **Staff Directory** — bridge. Staff contact cards and directory search.
- [x] **Administration** — bridge. School domains, family resources, admissions/fees/quick links, administrative settings.
- [x] **Parents** — bridge. Parent accounts, link parent to one or more students, sibling links, password reset.
- [x] **Student Progress** — bridge. Private progress notes, status, and checklist progress by team.
- [x] **Volunteers & Transport** — bridge. Post volunteer events, confirm/decline signups, record hours, clearance/training/expiry, upload documents, reminders, QR check-in, proof letters, CSV export.
- [x] **Safety & Eligibility** — bridge. Injury/incident log, physical clearance, media consent, eligibility review.
- [x] **Physicals** — bridge. Nurse/AD physical clearance status updates.
- [x] **Compliance Center** — bridge. Combined view of physicals, emergency contacts, media consent, and required forms.
- [x] **Supervision** — bridge. Supervisor accounts, optional background certificates, event assignments and intake review.
- [x] **Coach Certifications** — bridge. CPR, first aid, background check, coaching license, concussion training, issuer, certificate number, issued/expiry dates, status, private certificate upload, external document link, delete.
- [x] **Alumni & Boosters** — bridge. Alumni/booster CRM, engagement status, outreach consent, import from honors, CSV export.
- [x] **Consent & Privacy** — native React Consent page. Medical clearance, media consent, and travel consent gaps.

### Programs & Teams

- [x] **Programs** — bridge. Team/program records, season, coach, record, roster summary.
- [x] **Sports Pages & Team Ops** — bridge. Public team page settings, player stats, practice plans, equipment, announcements.
- [x] **Roster & Player Info** — bridge. Roster groups, player details, jersey/position/grade, private roster notes.
- [x] **Events** — bridge. Big-event planning, event details, public sharing.
- [x] **Tryouts** — bridge. Evaluation templates, rubric editing, candidate scoring, private selections.
- [x] **Match Prep** — bridge. Starting lineups, depth charts, opponent scouting notes.
- [x] **Awards & Honors** — bridge. Student Athlete of the Week, award records, certificate upload/send, past rewards, alumni honors.
- [x] **Recruiting** — bridge. Recruiting profiles, GPA/test scores, eligibility center, profile/highlight/transcript links, target schools, status, checklist, college-contact log, edit selected profile.
- [x] **Film Room** — bridge. Film sessions, video links, timestamped clips, tags, staff review notes.

### Schedule & Game Day

- [x] **Games & Contests** — bridge. Add/edit games, scores, status, venue, home/away, participant selection.
- [x] **Practices & Attendance** — bridge. Practice schedule, attendance, safety cards, offline attendance status.
- [x] **Attendance** — bridge. Attendance mode/kiosk, QR check-in, attendance summaries.
- [x] **Game Day** — bridge. Game-day operations and volunteer assignments.
- [x] **Game Day Live** — bridge. Live score updates, field/venue status, rainouts, live-stream links.
- [x] **Class Excusals** — bridge. Excusal requests and approval records.
- [x] **Bus & Weather** — bridge. Transport and weather operations.
- [x] **Safety & Weather** — bridge. Venue safety packets, heat/lightning decisions, return-to-play status.
- [x] **Gate Passes** — bridge. QR gate passes, Google Forms import, entry/re-entry management.
- [x] **Officials** — bridge. Officials list, contest assignments, confirm/decline/complete, pay-sheet CSV.

### Content

- [x] **Announcements** — bridge. Publish/edit/delete announcements, pinning, card size, page creation, family resources.
- [x] **Pages** — bridge. Custom page builder, preview, publish/unpublish, submissions.
- [x] **Photos & Media** — bridge. Media manager, storage cleanup, orphaned media tools.
- [x] **Photos** — bridge. Family photo submissions, approve/reject, public gallery.
- [x] **Forms** — bridge. Form builder, response review, deadlines/caps, duplicate/template, CSV export, delete.

### Administration

- [x] **Operations Desk** — bridge. Cross-department operations overview.
- [x] **Facilities** — bridge. Gym/field/court bookings, overlap prevention, approvals.
- [x] **Archives** — bridge. Archived seasons/teams and archive editor options.
- [x] **School Settings** — bridge. School profile, domains, family resources, settings.
- [x] **Access & Permissions** — bridge. Delegated access, limited-access review, sensitive-tool restrictions.
- [x] **SIS Sync** — bridge. SIS/Google Classroom CSV or published-sheet import, roster and eligibility flags.
- [x] **Data Quality** — bridge. Data checks and cleanup.
- [x] **Season Rollover** — bridge. Season rollover, timezone default, promotion guard.
- [x] **Engagement** — bridge. Safety compliance, family participation, portal usage, field status, public match-day widgets.
- [x] **Budget & Purchasing** — bridge. Budgets, purchase/reimbursement requests, approvals, receipts, CSV export.
- [x] **Public Scoreboard** — bridge. Scoreboard feed, sponsors, social share text, embed code.
- [x] **Season Reports** — native React. Season summary, participation, safety, budget, volunteer hours, CSV downloads.

### Not linked from the classic navigation

- [ ] **Availability** — classic panel exists (`Game & Practice Availability`) but is not in `ADMIN_NAV_GROUPS`. The new shell does not add a nav entry for it.
- [x] **Honors** — classic `honors` tab is redirected to `awards`; the Awards & Honors bridge covers it.

## Runtime verification

- `tests/e2e/react-admin.spec.js` checks the new shell login, live Today/Reports/Consent/Volunteer proof tabs, unique athlete counting, the Volunteers & Transport bridge entry, CSV/PDF downloads, and mobile overflow.
- `tests/e2e/admin-parity.spec.js` loads every classic admin tab in pane mode with a mocked AD session and asserts the expected panel becomes visible without page errors.
- `npm test` covers the classic portal logic, including the new recruiting/certification code paths where the test harness supports them.

## Manual verification notes

- The duplicate-athlete count is fixed by counting unique roster identities (email first, then name + grade) instead of raw roster rows.
- The recruiting profile form now populates from the selected student, keeps the panel open, and supports editing status instead of only creating a new record.
- Coach certification numbers are optional. The table shows `No number` when blank.
- Coach certificate files upload to the private `coach-certificates` bucket and open through a short-lived signed URL. Only ADs and the staff member whose folder it belongs to can read the file.
