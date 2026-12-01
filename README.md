# Forces Sports

Forces Sports is a static athletics portal backed by Supabase. It includes public program pages, schedules and results, announcements, family resources, authenticated staff/student areas, team messaging, roster tools, forms, media, archives, and exports.

The repository is not a self-contained database bootstrap: migrations expect existing CSW tables and helper functions. Do not treat a successful static-site build or the presence of a migration file as proof that a database has been migrated or that a workflow is production-ready.

## Local development

Requirements: a current browser and Node.js 20 or later for the automated tests.

Serve the repository root over HTTP rather than opening `index.html` directly:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000`. The app uses the configured Supabase project; use a school-approved staging project for any authenticated or database testing. Never place a Supabase `service_role` key or other secret in browser code.

Run the available automated checks:

```sh
node --test tests/*.test.js
find js tests -name '*.js' -print0 | xargs -0 -n1 node --check
git diff --check
```

These checks cover selected browser-independent helpers and JavaScript syntax. They do not exercise Supabase RLS, authentication, browser accessibility, or full AD/coach/student workflows.

## Database changes

1. Review every migration and its prerequisites; migrations are ordered by timestamp.
2. Back up the staging database and verify restoration to a separate disposable project.
3. Apply migrations to staging only, in order, and inspect the SQL output.
4. Run `supabase/tests/public_roster_and_program_settings.sql` against that staging database using an administrator connection. This test assumes the complete pre-existing CSW schema and all prior migrations are present; it is not a clean-database bootstrap.
5. Test public access, AD access, coach access for assigned and unassigned teams, student access, denied access, and concurrent edits using separate test accounts and fictional data.
6. Obtain explicit school approval before scheduling any production migration. No migration should be applied directly to production from this repository without a reviewed backup and rollback decision.

The new schedule privacy and practice/attendance migrations are additive and are not applied by the app. A migration failure caused by duplicate or invalid legacy practice data must be investigated and reconciled in staging; do not bypass the precondition checks.

## Backups, restore, and rollback

- The school’s Supabase project owner must configure and verify a backup schedule appropriate to the service plan and retention requirements. Backup availability and successful recovery are deployment settings, not established by this repository.
- Before a production migration, capture a database backup/export and record its timestamp and destination. Restore it to a separate project and verify the site against that restored copy before relying on it.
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
