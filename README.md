# Forces Sports

Forces Sports is a static athletics portal backed by Supabase. It includes public program pages, schedules and results, announcements, family resources, authenticated staff/student areas, team messaging, roster tools, forms, media, archives, and exports.

The repository is not a self-contained database bootstrap: migrations expect existing CSW tables and helper functions. Do not treat a successful static-site build or the presence of a migration file as proof that a database has been migrated or that a workflow is production-ready.

## Local development

Requirements: a current browser and Node.js 20 or later for the automated tests. Deno 2 is required to type-check Edge Functions.

Serve the repository root over HTTP rather than opening `index.html` directly:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000`. The app uses the configured Supabase project; use a school-approved staging project for any authenticated or database testing. Never place a Supabase `service_role` key or other secret in browser code.

Run the available automated checks:

```sh
node --test tests/*.test.js
find js tests -name '*.js' -print0 | xargs -0 -n1 node --check
deno check supabase/functions/admin-provision-account/index.ts supabase/functions/schedule-alerts/index.ts
git diff --check
```

These checks cover selected browser-independent helpers and JavaScript syntax. They do not exercise Supabase RLS, authentication, browser accessibility, or full AD/coach/student workflows.

## Database changes

1. Review every migration and its prerequisites; migrations are ordered by timestamp.
2. Back up the staging database and verify restoration to a separate disposable project.
3. Apply migrations to staging only, in order, and inspect the SQL output.
4. Run `supabase/tests/public_roster_and_program_settings.sql` and `supabase/tests/account_health_and_alerts.sql` against that staging database using an administrator connection. These tests assume the complete pre-existing CSW schema and migrations are present; they are not a clean-database bootstrap.
5. Test public access, AD access, coach access for assigned and unassigned teams, student access, denied access, and concurrent edits using separate test accounts and fictional data.
6. Obtain explicit school approval before scheduling any production migration. No migration should be applied directly to production from this repository without a reviewed backup and rollback decision.

The new schedule privacy and practice/attendance migrations are additive and are not applied by the app. A migration failure caused by duplicate or invalid legacy practice data must be investigated and reconciled in staging; do not bypass the precondition checks.

Roster tabs (named groups such as Varsity or JV within a sport) are stored in the shared state payload as `teams[].rosterGroups` and `teams[].roster[].groupId`. Until `20261203110000_private_roster_groups.sql` is applied, ADs see tabs but coaches' scoped state will not include them; the migration also keeps tab names out of the public projection. Coaches cannot write the shared state row directly, so roster and tab edits by coaches are saved through `save_csw_team_roster` (`20261203113000_save_team_roster.sql`), which only accepts the coach's assigned teams and rejects saves based on an outdated `teams[].rosterVersion` (a trigger bumps it whenever a team's roster or tabs change).

## First Athletic Director account and recovery

- This application has no public first-run administrator setup. Do not add an open registration or client-side "first admin" switch.
- For the first account, create and confirm an Auth user in the Supabase dashboard, then run `supabase/bootstrap_first_ad.sql` in the SQL Editor after replacing its email and name placeholders. It refuses to run if an AD already exists.
- If the only AD is locked out, use Supabase's dashboard password recovery first. If that is not possible, the Supabase project owner must verify the replacement person's identity, create and confirm a replacement Auth user in the dashboard, then run `supabase/recover_ad_access.sql` with that user's email and name. This adds an AD profile without deleting the existing account; sign in and review the staff directory before removing any obsolete account.
- ADs provision staff and student accounts through a server-side Edge Function. It creates a high-entropy password that is never shown or stored by the portal, then requests a private password setup email. Configure Supabase Auth SMTP, its Site URL, and allowed redirect URLs before provisioning real users; check Auth logs because an accepted request does not prove delivery.
- Never send a password, service-role key, reset token, or recovery link through chat or commit it to the repository. Account-health reporting is AD-only and never exposes passwords.

## Schedule email alerts

- Public schedule-alert signup uses the `schedule-alerts` Supabase Edge Function. Subscribers receive nothing until they confirm their email; each alert includes an unsubscribe link.
- In the connected project, the client-privilege and account-health migrations are applied, and `admin-provision-account` is deployed with JWT verification. The schedule-alert schema migration and `schedule-alerts` function are intentionally pending until an email provider and verified sender are chosen.
- For a future staging deployment, apply the schedule-alert migration after review, then deploy the relevant function:

  ```sh
  supabase functions deploy schedule-alerts
  ```

- `admin-provision-account` is separate from schedule notifications. It uses Supabase Auth to request password-setup emails; accepted requests do not guarantee delivery. Configure and test Supabase Auth SMTP, Site URL, and allowed redirects before provisioning real users.
- Configure schedule-alert provider secrets in the Supabase project, never in browser code:

  ```sh
  supabase secrets set RESEND_API_KEY=<provider-key> EMAIL_FROM=<verified-sender> SCHEDULE_ALERT_RATE_LIMIT_SECRET=<random-secret>
  ```

- `EMAIL_FROM` must be a sender verified by the email provider. Generate the rate-limit secret using a secure password manager or secret generator; do not reuse an account password.
- Test confirmation, alert delivery to controlled test inboxes, cancellation/postponement notices, and unsubscribe. Check the email provider's event log for acceptance, bounce, and delivery results. The portal can confirm a subscriber and report provider acceptance, but cannot guarantee inbox delivery. Do not rely on email alerts for emergencies.
- Alerts are rate-limited and sent only to confirmed subscribers. Coaches may notify subscribers only for their assigned teams; ADs can notify across teams.

## Backups, restore, and rollback

- The school’s Supabase project owner must check which managed backups and point-in-time recovery options the current plan supports, configure the required schedule and retention, and record the recovery owner. Availability and successful recovery are deployment settings, not established by this repository.
- At least monthly, verify that a recent backup is listed in the Supabase dashboard and record its timestamp, retention, and project. Alert the owner if the expected backup is missing or stale.
- At least quarterly, restore a recent backup into a separate, access-restricted staging project. Verify staff/student sign-in, schedules, roles, assigned-team access, roster privacy, and private attendance/notes with fictional test accounts. Confirm public and unauthorized users cannot access private records.
- Keep a dated restore-test record containing the source backup timestamp, target project, checks performed, failures, and corrective actions. Do not copy production data into an unapproved environment; securely remove temporary restored projects and credentials when the rehearsal is complete.
- Before a production migration or recovery, capture and verify a backup and record its timestamp and destination. Restore it to a separate project and validate it before relying on it.
- The new migrations do not include destructive down-migrations. If a deployment fails, pause further changes, preserve logs, and restore the pre-migration backup to a separate project for validation. Production restoration or replacement requires the school database owner’s approval.
- Prefer a forward corrective migration after diagnosis when the migrated data is valid. Never drop the new attendance/audit tables as a routine rollback; they may contain new records.

## Deployment and operations

- Host the static site on an HTTPS-only origin and restrict production database credentials to the browser-safe publishable key. Database policies and RPCs—not hidden controls—must enforce access.
- Maintain distinct staging and production Supabase projects, auth settings, redirect URLs, storage buckets, and test accounts. Do not test imports or destructive account workflows against production.
- Enable Supabase leaked-password protection and review the project’s database security advisor before production use.
- Configure and test authentication email delivery, monitoring/error reporting, backups, support ownership, outage communication, and rollback procedures in the deployment environment. This repository does not verify these services.
- Registration, eligibility, deadlines, and medical information remain in the school-approved Arbiter process. This app must not collect medical records or payment-card data.
- Email/SMS notifications, calendar subscriptions, external media delivery, and vendor integrations must not be represented as operational until school IT has configured and verified them end-to-end.

## Pilot gate

Before a team pilot, the Athletic Director and school IT should verify privacy boundaries and role permissions in staging with fictional accounts. Coaches and families should receive a short workflow walkthrough, and the current platform’s exports should remain available for rollback. Do not use real student information until the school approves the privacy, retention, support, and incident-response procedures.
