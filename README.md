# Christwood School Athletics

Christwood School Athletics is a static athletics portal backed by Supabase. It includes public program pages, schedules and results, announcements, family resources, authenticated staff/student areas, team messaging, roster tools, forms, media, archives, and exports.

## Branding

- School: Christwood School, No 23, Vengadamangalam Main Road, Ponmar, Chennai 600 048.
- Website: https://christwood.edu.in/
- Logo files: `christwood-logo.png` (wide header logo), `christwood-logo-192.png`, `christwood-logo-512.png`, and `christwood-favicon.png`.
- Brand colors: primary navy `#0B2341`, royal blue `#004088`, deep navy `#061529`, red `#B02820`, and gray `#788890`.
- The sports catalog follows the school's activities page: football, basketball, volleyball, archery, and athletics, with boys and girls teams kept separate.
- The internal Supabase table and RPC names retain the legacy `csw_` prefix so existing deployments continue to work.

The public site also includes a keyless Google Maps directions link for each venue and schedule row, a month-view game calendar, per-game and per-practice "Add to Google Calendar" links, a Today's Games panel, season records computed from posted final scores, participation-fee guidance, and a short list of official athletics links. These links use plain Google URLs, so they do not need an API key or a paid maps/calendar service. The calendar and map features are convenience links, not live integrations; a school network that blocks Google will still show the schedule and venue text.

The repository is not a self-contained database bootstrap: migrations expect existing Christwood tables and helper functions. Do not treat a successful static-site build or the presence of a migration file as proof that a database has been migrated or that a workflow is production-ready.

## Local development

Requirements: a current browser and Node.js 20 or later for the automated tests. Deno 2 is required to type-check Edge Functions.

Serve the repository root over HTTP rather than opening `index.html` directly:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000`. The app uses the configured Supabase project; use a school-approved staging project for any authenticated or database testing. Never place a Supabase `service_role` key or other secret in browser code.

Run the available automated checks:

```sh
npm test
npm run check
deno check supabase/functions/admin-provision-account/index.ts supabase/functions/schedule-alerts/index.ts supabase/functions/send-push/index.ts supabase/functions/submission-push/index.ts supabase/functions/weekly-digest/index.ts
git diff --check
```

The Node checks cover selected browser-independent helpers and JavaScript syntax. They do not exercise Supabase RLS, authentication, browser accessibility, or full AD/coach/student workflows.

For browser smoke tests, install Playwright once and run the focused suite:

```sh
npm ci
npx playwright install chromium
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/lib/chromium/chromium npm run test:e2e
```

The suite mocks Supabase REST calls, so it does not need credentials. It covers the public page, volunteer proof PDF generation/download, Season Reports CSV, Consent register CSV, Today cockpit rendering, the React admin shell, and mobile overflow. CI runs the same suite in `.github/workflows/e2e.yml`.

## React admin shell

The React admin shell is embedded in the main portal. Clicking **Admin Center**, **Supervisor**, or signing in as staff opens `react-admin/shell.html` inside `index.html#view/admin`, below the normal site header. The header stays visible, and the React **Public site** control switches back to the public portal without leaving the site. Its source is in `admin-react/` and the built output is committed in `react-admin/` because GitHub Pages serves the repository root without a build step. The React shell keeps every sidebar module, action modal, and retry inside the embedded panel; it does not link out to the separate `/admin/` page. `/admin/` remains available only as a direct fallback URL. In **Browser tabs** mode, React supports multiple real tabs, multiple searchable **New tab** pages, dragging tabs onto the left/right split drop zones, and a draggable split divider. Coach preview keeps the same shell, exposes **Command Center View**, and exits back to the AD tab even when the shell is embedded.

Build it locally with:

```sh
npm ci --prefix admin-react
npm run build:admin
```

Open `http://localhost:8000/` after serving the repository root, then use the staff/admin entry. The shell uses the same Supabase Auth accounts as the main portal and allows AD and coach profiles. Standalone React debugging is still possible at `/react-admin/` (or `/react-admin/shell.html`), while `/admin/` loads the classic admin in a separate full-page wrapper.

The Vite build uses relative asset paths (`base: './'`), so it works both at `/react-admin/` locally and under the GitHub Pages project path. `admin-react/package-lock.json` is committed, and the Validate workflow builds the React app on every push.

## Sports coverage

`tests/portal-tools.test.js` compares the app's default program catalog with the sports listed on christwood.edu.in/activities (captured 2026-12-04). The current catalog covers football, basketball, volleyball, archery, and athletics, with boys and girls teams kept separate so schedules and rosters stay distinct.

When the school adds a sport to the official activities page, add the program to `DEFAULT_TEAMS` in `js/app-state.js` and update `OFFICIAL_SPORTS` in `js/portal-tools.js`. The coverage test will fail until both sides are covered.

## Seasons and sport assignments

Seasons are no longer hardcoded. An AD manages them in **Admin Center → Programs & Rosters → Seasons & Sport Assignments**: create a season, rename one, or move any sport to another season. The public team tabs, sport filter, and admin team selectors all read the same season list.

Seasons are stored in `csw_forces_state.payload.seasons` as `{ id, name, order }` objects. Each team keeps its `season` string matched to the season name. `20261210240000_public_seasons.sql` adds the seasons array to the public projection; `20261210241000_seed_default_seasons.sql` seeds Fall, Winter, and Spring for existing deployments without changing custom season lists.

Chat archives still use the fixed Fall/Winter/Spring date ranges. Custom seasons work for teams, schedules, and season archives, but the rollover chat-archive step is skipped for a custom season because its dates are not defined.

## Schedule and records data

The repository ships with no official games, scores, practices, or season records. `js/app-state.js` starts `games` and `practices` empty, and the public Today's Games, game calendar, and Season Records sections show empty states until an AD posts data. Do not seed the repository with schedules or results copied from another school.

## Participation fees

The public family resources card links families to Christwood admissions, activities, transport, and school contact pages. Athletics participation fees and eligibility are managed by the school office; the portal does not publish fee amounts or collect payments. An AD can replace the card text in the portal.

The public **Family Quick Links** card is also AD-managed. An AD can use **Edit links** on the public card or **Admin Center → Department Announcements → Family Resources** to change the label and HTTPS URL for each link, up to 12 links. Coaches do not see the news tab or the edit button. Links are stored in `familyResources.officialLinks` and exposed through the public projection by `20261206130000_add_public_official_links.sql`.

## Media storage and automatic compression

Photos and videos are optimized in the browser before upload. `js/media-optimizer.js` resizes photos to at most 1600 px and re-encodes them as WebP or JPEG at quality 0.78. Videos larger than 4 MB are re-encoded to MP4 (H.264/AAC when the browser supports it) at no more than 1280×720, with a target output size under 42 MB. A progress bar appears while a video is compressed; compression runs at roughly real time, so a 2-minute clip can take about 2 minutes. Coach and AD upload screens show a reminder to keep videos to roughly 30–60 seconds and to prefer photos, because video consumes Cloudinary storage and bandwidth much faster.

Public team photos, announcement media, and custom-page images use Cloudinary when `CLOUDINARY_MEDIA_CONFIG.cloudName` is set in `js/media-storage.js`. Private chat media stays in the private Supabase `chat-media` bucket. If Cloudinary is not configured, public uploads fall back to Supabase Storage.

The browser still streams the stored file through an `<img>` or `<video>` element, so parents and athletes can view it without downloading it first. Uploads are capped at 50 MB. If a browser cannot produce an MP4 encoder, the original video is kept rather than converting it to WebM, because iPhones cannot play WebM. Long videos should be trimmed to short highlights; 30–60 seconds is the recommended upload length.

To enable Cloudinary public media:

1. Create a free Cloudinary account. The free plan requires no credit card and includes 25 monthly credits shared across storage, bandwidth, and transformations. The account has hard caps instead of overage billing.
2. Copy the **Cloud name**, **API Key**, and **API Secret** from the Cloudinary Console.
3. Set the Supabase Edge Function secrets `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.
4. Deploy the `cloudinary-media` Edge Function and apply the `20261207120000_allow_cloudinary_public_media.sql` migration.
5. Set the Cloudinary cloud name in `js/media-storage.js`.

The browser requests a short-lived signature from the Edge Function, then uploads directly to Cloudinary. The API secret never reaches the browser. The admin **Photos & Media → Storage Cleanup** card remains the way to find orphaned chat media and unused Supabase team photos. Cloudinary assets are deleted when their team photo, announcement, page image, or custom page is deleted.

## Supabase credentials

The browser uses the publishable (anon) key in `js/app-state.js`. A Supabase personal access token is only needed for the Supabase CLI, the Management API, SQL migrations, or Edge Function deployment. Do not put a personal access token or a `service_role` key in browser code or in the repository.

## Database changes

1. Review every migration and its prerequisites; migrations are ordered by timestamp.
2. Back up the staging database and verify restoration to a separate disposable project.
3. Apply migrations to staging only, in order, and inspect the SQL output.
4. Run `supabase/tests/public_roster_and_program_settings.sql` and `supabase/tests/account_health_and_alerts.sql` against that staging database using an administrator connection. These tests assume the complete pre-existing school schema and migrations are present; they are not a clean-database bootstrap.
5. Test public access, AD access, coach access for assigned and unassigned teams, student access, denied access, and concurrent edits using separate test accounts and fictional data.
6. Obtain explicit school approval before scheduling any production migration. No migration should be applied directly to production from this repository without a reviewed backup and rollback decision.

The new schedule privacy and practice/attendance migrations are additive and are not applied by the app. A migration failure caused by duplicate or invalid legacy practice data must be investigated and reconciled in staging; do not bypass the precondition checks.

Roster tabs (named groups such as Senior School or Middle School within a sport) are stored in the shared state payload as `teams[].rosterGroups` and `teams[].roster[].groupId`. Until `20261203110000_private_roster_groups.sql` is applied, ADs see tabs but coaches' scoped state will not include them; the migration also keeps tab names out of the public projection. Coaches cannot write the shared state row directly, so roster and tab edits by coaches are saved through `save_csw_team_roster` (`20261203113000_save_team_roster.sql`), which only accepts the coach's assigned teams and rejects saves based on an outdated `teams[].rosterVersion` (a trigger bumps it whenever a team's roster or tabs change).

`20261201173312_private_public_rosters.sql` is idempotent. It drops and recreates its `roster_players` policy and conditionally renames the base state functions, so it is safe to re-run after a partial failure. If the SQL editor reports that the policy already exists, run the current version of the file rather than the older one.

`20261204130000_add_pinned_announcements_to_public_state.sql` adds the `pinned` boolean to the sanitized public announcement projection. It runs after the roster and travel sanitizers, so only the pin flag is exposed; the rest of the stored announcement payload stays private. `20261209170000_restore_public_extras_in_public_state.sql` keeps the honors and ticket/booster/spirit-wear links in the same projection after later migrations replaced `get_public_forces_state()`.

`20261207120000_allow_cloudinary_public_media.sql` lets the public projection keep team-photo and announcement media URLs that point at the configured Cloudinary cloud, alongside the existing Supabase `team-photos` URLs. It does not change private chat media, which stays in Supabase Storage.

`20261208120000_team_form_submissions.sql` moves team form responses out of the shared `csw_forces_state` payload and into `csw_team_form_submissions`. Existing responses still stored in the shared payload are copied into the table first. Public and signed-in submissions go through the `submit_team_form_response` RPC, which checks the form audience, enforces the form's `submissionLimit`, and records a per-browser or per-account submitter key. Custom-page forms use the matching `submit_custom_page_form` RPC and the existing `csw_custom_page_submissions` table. Coaches save and delete individual forms through the targeted `save_team_form` and `delete_team_form` RPCs instead of rewriting the whole shared state row, so a coach action cannot erase another sport's forms. The migration also adds the public `form-uploads` Storage bucket (25 MB limit, images/videos/documents only) and adds `submissionLimit` to the public and scoped form projections. Apply this migration before using form submissions or file-upload questions; forms created before it default to unlimited submissions. Form uploads are public files, so do not collect medical records, payment-card data, or other sensitive documents through a form.

`20261209120000_advanced_core.sql`, `20261209130000_attendance_and_live_scoring.sql`, and `20261209140000_team_operations.sql` add parent accounts and family dashboards, per-user notification preferences, live score updates, attendance check-in sessions, volunteer sign-ups, photo review, alumni honors, and team operations. The public form RPC now enforces per-person and total submission limits plus open/close windows, and private form uploads go to the non-public `form-private-uploads` bucket. Apply these migrations before enabling parent login, private uploads, attendance links, live scoring, volunteer sign-ups, or photo review.

`20261210160000_operations_engagement_and_push.sql` adds public stat leaders, scheduled and audience-targeted announcements, bus RSVPs, volunteer hours and reminders, equipment checkouts with low-stock thresholds, facility-overlap warnings, and the push delivery log. `20261210170000_game_rsvp_team_validation.sql` validates RSVP team ownership; `20261210180000_push_parent_preferences.sql` resolves parent push preferences; `20261210190000_parent_portal_state.sql` adds the parent dashboard projection; and `20261210200000_game_push_recipients.sql` sends schedule and score alerts to rostered athletes, staff, and linked parents without exposing team chat to parents.

`20261210210000_attendance_access_and_titles.sql` adds the school-wide unmarked-attendance default, bulk status marking, per-sport roster titles, and delegated feature access with a limited-access review queue. Limited access never applies a change directly; it creates a request that an AD or the assigned coach reviews. Sensitive tools such as account management, archives, student directory, cleanup, rollover, and school settings are never delegable. `20261210240000_public_seasons.sql` adds the AD-managed seasons array to the public state projection, and `20261210241000_seed_default_seasons.sql` adds the three default seasons to existing payloads that do not have a season list yet.

`supabase/manual/rename_csw_to_christwood.sql` is an optional, manual schema rename from the legacy `csw_*` names to `christwood_*`. It is not in `supabase/migrations` because the browser code still calls the legacy names. Run it only with a matching code deployment, a database backup, and a staging rehearsal first.

`20261207130000_add_chat_archives.sql` adds the AD-only `csw_chat_archives` table and the `admin_archive_chat_period`, `admin_delete_chat_archive`, `admin_delete_all_chat_archives`, and `admin_delete_all_chats` RPCs. A season archive snapshots non-direct team and group messages into private JSONB rows, keyed by school year, season, and channel. Season 1 covers June 1–September 30, Season 2 covers October 1–January 31, and Season 3 covers February 1–May 31. Re-archiving a period replaces that snapshot. The admin **Archives** tab combines sports season archives and chat archives. It filters chat snapshots by school year, season, channel, and team; it can view or export an archive as CSV, delete one archive, delete all archives, or delete all live chats. Deleting all chats removes every message and reaction plus all custom groups and direct-message channels, while keeping official team channels. Direct messages are never included in season archives. Chat media files are not deleted by these RPCs; the **Photos & Media → Storage Cleanup** card handles orphaned files. `20261210250000_clear_chat_history.sql` adds the AD-only `admin_clear_chat_history(p_channel_id)` RPC for clearing one team or group chat from its settings. It removes that chat's messages and reactions, keeps the channel and its settings, refuses direct-message channels, and writes an audit-log entry. Archives are snapshots and are not changed.

`20261210260000_chat_admin_controls.sql` adds the live chat controls. Group and team settings can set a 30/60/90-day message retention window, quiet hours, a game-day staff-only lockdown, an auto-hide date for custom groups, and roster-synced membership. The same migration adds message pins, author edits with an AD-visible edit history, attachment-only removal, member reports with an AD review queue, per-channel read receipts, AD chat export (CSV/print), date-range clearing, and scheduled announcements. `20261210270000_schedule_chat_messages_cron.sql` installs `pg_cron` and runs `csw_send_due_scheduled_chat_messages()` every minute; the AD chat screen also calls `trigger_due_scheduled_chat_messages()` when it loads, so due messages still go out if the cron extension is unavailable. Scheduled sends create normal chat messages and in-app notifications. Chat exports and audit views are AD-only.

`20261210280000_chat_auto_moderation.sql` adds optional automatic flagging for team and group chat. ADs and coaches can add or remove monitored terms from the **Moderation / Chat Safety** screen. Terms are stored only in Supabase; they are not seeded or written in this repository, and the term list is returned masked so the full words are not shown in the UI. ADs set a school-wide on/off switch, and each team or group chat can inherit it, force it on, or force it off. Only ADs can change either switch; coaches can view the effective setting but cannot override it. Matching messages are placed in the same AD-only report queue with an automatic-filter reason. Direct messages are not scanned. The migration ships with no terms.

`20261207140000_add_bulk_graduation_actions.sql` adds two AD-only RPCs for end-of-year cleanup. `admin_archive_graduated_students()` changes every `Graduated` student profile to `Archived`, keeping the profile and history while blocking sign-in. `admin_delete_students_by_status(p_status)` deletes every student account with the requested `Graduated` or `Archived` status through the existing `admin_delete_user` path. The Student Directory has a **Graduated & Archived Seniors** card with counts and one-click actions for archive all, delete all graduated, and delete all archived. The browser also removes deleted students from every roster and saves the updated roster state.

`20261209160000_bulk_delete_students_by_grade.sql` adds `admin_delete_students_by_grade(p_grade)`. It accepts `ALL`, `9`, `10`, `11`, `12`, `Graduated`, or `Archived`, deletes each matching student through `admin_delete_user`, and writes one audit entry. The Student Directory **Bulk Delete Student Accounts** card exposes both **Delete All Students** and **Delete Students in Selected Grade**. Both actions require the AD password and the typed confirmation `DELETE`.

`20261206100000_harden_chat_and_client_privileges.sql` is the final client-privilege pass. It revokes anonymous table and RPC access everywhere except the public practice schedule and program-settings tables/RPCs, makes `chat-media` private, and leaves `team-photos` public. The base school schema owns the chat membership rules; this migration verifies those helper functions and policies exist but does not create permissive chat policies, because permissive policies are OR'ed together and would weaken the base rules. Run it after the base chat tables exist, then run `supabase/tests/security_hardening.sql`. It is idempotent.

`20261206110000_add_admin_chat_media_cleanup.sql` adds the AD-only `admin_cleanup_old_chat_media(p_days)` RPC. It replaces media tags in messages older than the selected age with `[media removed]`, clears the legacy `media_url`, writes an audit-log entry, and returns the storage paths so the browser can delete the objects through the Storage API. It returns only paths whose first two segments match the message's channel key and sender, so a crafted message cannot make an AD delete another user's file. The migration also adds AD-only storage policies so an AD can list and remove orphaned chat media even after its channel is deleted. The admin **Photos & Media** tab has a **Storage Cleanup** card that scans `chat-media` and `team-photos`, reports orphaned or unused files, and offers the matching cleanup actions. Only an AD can see or run the card. Run `supabase/tests/chat_media_cleanup.sql` to verify the ownership check.

`20261206120000_add_web_push_subscriptions.sql` creates `csw_push_subscriptions`, the two browser-facing subscription RPCs, and the service-role-only `csw_chat_push_recipients` helper used by `send-push`. `20261206130000_add_public_official_links.sql` adds the sanitized `familyResources.officialLinks` array to `get_public_forces_state`; it is additive and idempotent.

### Legacy games, practices, and announcements

`supabase/migrations/20261205120000_archive_and_clear_legacy_sports_tables.sql` copies the unused legacy `games`, `practices`, and `announcements` tables into `legacy_archive_<table>_20261205`, deletes the legacy rows, and revokes anonymous access to the leftover legacy tables. It does not touch `csw_forces_state`, `csw_games`, `csw_practices`, or any current table. The archive tables are owned by the database owner and are not exposed to the API roles.

Run it in staging first. To roll back, copy rows from `legacy_archive_games_20261205` (and the matching practice/announcement archives) back into the legacy tables. Keep the archive tables until the school confirms it no longer needs the old rows. The migration is idempotent: if an archive already exists, it leaves that legacy table unchanged. Authenticated access to `roster_players` is intentionally left in place because the current roster/attendance policies and tests still use it.

## Sign-in and password email delivery

The portal uses Supabase Auth email for three flows: the 6-digit sign-in code, password setup for provisioned accounts, and password reset. Supabase's built-in mailer only delivers to members of the Supabase organization or project team and applies a low hourly limit. For a real school account it can fail with:

```text
Could not send email verification code: Error sending magic link email
```

That message means Supabase Auth could not hand the message to a mail provider. It is not a password error. Configure custom SMTP before provisioning staff or students:

1. Verify a sending domain with an email provider such as Resend, SendGrid, or Postmark.
2. In the Supabase Dashboard, open **Authentication → Emails → SMTP Settings**, enable custom SMTP, and enter the provider host, port, username, password, and a From address on the verified domain.
3. In **Authentication → URL Configuration**, set the Site URL to the deployed HTTPS origin and add the same origin to the allowed Redirect URLs.
4. Send a test message and check **Authentication → Logs** and the provider's event log. Supabase accepting the request does not prove inbox delivery.
5. Apply the same settings to the staging and production projects, then repeat the test with a controlled inbox.

Temporary workaround: add the AD's address to the Supabase organization or project team. The built-in mailer can deliver to team members, but its rate limit still applies.

### Email OTP mode

The browser reads `AUTH_EMAIL_OTP_MODE` from `js/app-state.js`. A deployment can override it before that script loads with `window.CHRISTWOOD_AUTH_EMAIL_OTP_MODE`.

- `"required"` — fail closed when the email code cannot be sent. Use this after custom SMTP is verified.
- `"fallback"` — the shipped default. If Supabase rejects the email send after the password is verified, the app completes sign-in with that password session and shows a warning. The code screen also offers **Sign in with password only** when the code does not arrive.
- `"disabled"` — skip the email code entirely. Use only when another second factor protects the account.

Password-only fallback trades the email second factor for availability during a mail outage. Switch to `"required"` once SMTP delivery is confirmed. The fallback works for an account that already has a password. When email is unavailable, an AD can issue a temporary password from the Student Directory and hand it over privately.

## First Athletic Director account and recovery

- This application has no public first-run administrator setup. Do not add an open registration or client-side "first admin" switch.
- For the first account, create and confirm an Auth user in the Supabase dashboard, then run `supabase/bootstrap_first_ad.sql` in the SQL Editor after replacing its email and name placeholders. It refuses to run if an AD already exists.
- If the only AD is locked out, use Supabase's dashboard password recovery first. If that is not possible, the Supabase project owner must verify the replacement person's identity, create and confirm a replacement Auth user in the dashboard, then run `supabase/recover_ad_access.sql` with that user's email and name. This adds an AD profile without deleting the existing account; sign in and review the staff directory before removing any obsolete account.
- ADs provision staff and student accounts through a server-side Edge Function. New student accounts receive a policy-compliant temporary password that is returned once to the signed-in AD, who can hand it over privately. Students must change it at first sign-in. The function also requests a private password setup email when SMTP is configured, but email delivery is optional for students. Staff and parent accounts still use the password setup email. Configure Supabase Auth SMTP, its Site URL, and allowed redirect URLs before relying on email (see **Sign-in and password email delivery**); check Auth logs because an accepted request does not prove delivery.
- Never send a password, service-role key, reset token, or recovery link through chat or commit it to the repository. Account-health reporting is AD-only and never exposes passwords.
- Destructive bulk actions, account deletions, and archive deletions ask the signed-in AD to re-enter their password. The check uses an isolated Supabase Auth client and does not start a new email 2FA flow. All confirmation prompts use the portal's own modal dialog; browser-native `confirm`, `prompt`, and `alert` popups are not used. The highest-risk actions also require typing a confirmation phrase inside that modal.

### Password recovery landing

A Supabase recovery link creates an authenticated session before the person has signed in. The app detects the recovery parameters in the URL, clears the cached portal session and local state cache, and keeps the landing on the public projection. The person sees only the "Set a New Password" form, or an expired-link message, never the previous user's staff or student UI.

If a recovery link is opened in a browser where an AD is already signed in, the app does not reuse the AD session for the landing and does not load the staff payload. The reset form still updates the recovering account, then signs that recovery session out.

## Schedule email alerts

- Public schedule-alert signup uses the `schedule-alerts` Supabase Edge Function. Subscribers receive nothing until they confirm their email; each alert includes an unsubscribe link.
- In the connected project, the client-privilege, account-health, and schedule-alert schema migrations are applied. `admin-provision-account` is deployed with JWT verification. `schedule-alerts`, `calendar-feed`, and `weekly-digest` are deployed; schedule email delivery stays disabled until the provider secrets below are set.
- For a future staging deployment, apply the schedule-alert migration after review, then deploy the relevant functions:

  ```sh
  supabase functions deploy schedule-alerts calendar-feed weekly-digest
  ```

- `admin-provision-account` is separate from schedule notifications. It returns a temporary password to the AD for new student accounts and also uses Supabase Auth to request password-setup emails; accepted requests do not guarantee delivery. Configure and test Supabase Auth SMTP, Site URL, and allowed redirects before relying on email (see **Sign-in and password email delivery**).
- Configure schedule-alert provider secrets in the Supabase project, never in browser code:

  ```sh
  supabase secrets set RESEND_API_KEY=<provider-key> EMAIL_FROM=<verified-sender> PORTAL_URL=https://<portal-host>/ SCHEDULE_ALERT_RATE_LIMIT_SECRET=<random-secret>
  ```

- `EMAIL_FROM` must be a sender verified by the email provider. `PORTAL_URL` is the public portal address used in weekly-digest emails; if it is omitted, the email says “Open the portal for details” without a link. Generate the rate-limit secret using a secure password manager or secret generator; do not reuse an account password.
- Test confirmation, alert delivery to controlled test inboxes, cancellation/postponement notices, and unsubscribe. Check the email provider's event log for acceptance, bounce, and delivery results. The portal can confirm a subscriber and report provider acceptance, but cannot guarantee inbox delivery. Do not rely on email alerts for emergencies.
- Alerts are rate-limited and sent only to confirmed subscribers. Coaches may notify subscribers only for their assigned teams; ADs can notify across teams.

## Background push notifications

Signed-in users can turn on **Alerts** in the top bar. The browser subscribes to Web Push through `sw.js`, and `send-push` delivers alerts for:

- New team-chat messages to the channel's members.
- New department announcements to the audience selected on the announcement (public, students, parents, staff, and optional grades).
- New contests, schedule changes, final scores, and newly added practices to the team's roster, staff, and linked parents.
- New photo, team-form, page-form, and volunteer submissions to the staff who manage that sport.
- Volunteer reminders to the volunteer's portal account and browser subscription.

The subscription is tied to the signed-in account. Signing out removes the browser subscription so a shared device does not keep the previous user's alerts. Notifications only work on HTTPS (or localhost). On iPhone and iPad, Web Push requires iOS 16.4 or later and the portal added to the Home Screen.

`js/app-state.js` contains the VAPID **public** key. The VAPID private key, public key, and contact subject are Supabase Edge Function secrets, never browser code:

```sh
supabase secrets set \
  VAPID_PUBLIC_KEY=<public-key> \
  VAPID_PRIVATE_KEY=<private-key> \
  VAPID_SUBJECT=mailto:askus@christwood.edu.in
supabase functions deploy send-push submission-push
```

The function has JWT verification enabled. It checks the caller's portal profile before sending: ADs can send announcements, ADs and coaches can send schedule updates for their assigned teams, and chat alerts are only sent for a message the caller just inserted into a channel they can access. Delivery is best-effort; do not use it for emergencies.

The client subscription table is `csw_push_subscriptions`. It is RLS-protected and written only through `csw_register_push_subscription` and `csw_delete_push_subscription`. The Edge Function removes subscriptions whose push service returns 404 or 410.

## Backups, restore, and rollback

- The school’s Supabase project owner must check which managed backups and point-in-time recovery options the current plan supports, configure the required schedule and retention, and record the recovery owner. Availability and successful recovery are deployment settings, not established by this repository.
- At least monthly, verify that a recent backup is listed in the Supabase dashboard and record its timestamp, retention, and project. Alert the owner if the expected backup is missing or stale.
- At least quarterly, restore a recent backup into a separate, access-restricted staging project. Verify staff/student sign-in, schedules, roles, assigned-team access, roster privacy, and private attendance/notes with fictional test accounts. Confirm public and unauthorized users cannot access private records.
- Keep a dated restore-test record containing the source backup timestamp, target project, checks performed, failures, and corrective actions. Do not copy production data into an unapproved environment; securely remove temporary restored projects and credentials when the rehearsal is complete.
- Before a production migration or recovery, capture and verify a backup and record its timestamp and destination. Restore it to a separate project and validate it before relying on it.
- The new migrations do not include destructive down-migrations. If a deployment fails, pause further changes, preserve logs, and restore the pre-migration backup to a separate project for validation. Production restoration or replacement requires the school database owner’s approval.
- Prefer a forward corrective migration after diagnosis when the migrated data is valid. Never drop the new attendance/audit tables as a routine rollback; they may contain new records.

## Supabase Free Plan limits

The Free Plan does not limit the number of rows. Its practical limits are:

- 500 MB of database space per project.
- 1 GB of file storage for private chat media and any legacy Supabase files.
- 5 GB of data transfer (egress) per month, plus 5 GB of cached egress.
- 50,000 monthly active users.
- Two free projects per organization.
- A free project is paused after seven days without activity. Restore it from the dashboard; the current resume window is up to one year.
- Free projects have no automatic backups. Keep your own exports and the migration archive tables for recovery.

Text rows such as games, practices, rosters, and announcements are small. A 500 MB database holds far more of those rows than the school is likely to create. With public photos and videos on Cloudinary, the Supabase 1 GB storage and 5 GB egress limits mainly cover private chat media and legacy files. New uploads are compressed automatically, but existing files still count toward the limit. Use the AD-only **Storage Cleanup** card in **Photos & Media** to remove orphaned chat media and unused legacy team photos.

The app does not require a paid plan for the features in this repository. Paid plans add larger limits, longer backup retention, and point-in-time recovery. Confirm the current limits in the Supabase dashboard and the Cloudinary Console because plan terms can change.

## Deployment and operations

- Host the static site on an HTTPS-only origin and restrict production database credentials to the browser-safe publishable key. Database policies and RPCs—not hidden controls—must enforce access.
- Maintain distinct staging and production Supabase projects, auth settings, redirect URLs, storage buckets, and test accounts. Do not test imports or destructive account workflows against production.
- Leaked-password protection is intentionally off for this deployment (owner decision). Do not describe password screening as enabled. Revisit the decision if the school’s policy changes, and review the project’s database security advisor before production use.
- Configure and test authentication email delivery, monitoring/error reporting, backups, support ownership, outage communication, and rollback procedures in the deployment environment. This repository does not verify these services.
- Admissions, eligibility, deadlines, and medical information remain with the school office. This app must not collect medical records or payment-card data.
- Email/SMS notifications, calendar subscriptions, external media delivery, and vendor integrations must not be represented as operational until school IT has configured and verified them end-to-end. The Google Maps and Google Calendar links are outbound convenience links, not subscriptions, and they work without an API key.

## Pilot gate

Before a team pilot, the Athletic Director and school IT should verify privacy boundaries and role permissions in staging with fictional accounts. Coaches and families should receive a short workflow walkthrough, and the current platform’s exports should remain available for rollback. Do not use real student information until the school approves the privacy, retention, support, and incident-response procedures.
