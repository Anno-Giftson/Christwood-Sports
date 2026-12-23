# AGENTS.md — Christwood Athletics Portal

Repository-specific context for coding agents and maintainers.

## What this is

A static, vanilla-JavaScript athletics portal for Christwood School, backed by Supabase. There is no application bundler: `index.html` loads classic scripts in order, and the same page hosts public, student, parent, coach, supervisor, and AD views. GitHub Pages serves the repository root.

## Commands

```sh
# Serve locally
npm run serve            # http://127.0.0.1:8000
# or: python3 -m http.server 8000

# Unit tests and syntax
npm test
npm run check

# Browser smoke tests (first run)
npm ci
npx playwright install chromium
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/lib/chromium/chromium npm run test:e2e
# In CI, omit PLAYWRIGHT_CHROMIUM_EXECUTABLE; Playwright uses its bundled browser.

# Supabase
npx supabase migration list
npx supabase db push --dry-run
npx supabase functions deploy <function-name>
```

The E2E suite uses mocked Supabase REST responses and does not require credentials. It covers the public page, volunteer proof PDFs, the Season Reports CSV, the Consent register CSV, the Today cockpit, and mobile overflow.

## Important files

- `index.html` — all public, student, parent, and admin markup. Large by design; avoid adding another top-level view unless necessary.
- `js/app-state.js` — Supabase URL/publishable key, default teams, shared state shape.
- `js/core.js` — auth/session, public rendering, schedule loading, shared UI.
- `js/public-portal.js` — public portal rendering and navigation, including the signed-in Team Hub on normal sport pages.
- `js/admin-portal.js` — admin shell, tab registry (`ADMIN_TAB_META`), tab switching, core admin workflows.
- `js/admin-workspace.js` — tab/browser/workspace behavior; default tab is `today`.
- `js/today-center.js`, `js/report-center.js`, `js/consent-center.js`, `js/volunteer-proof.js` — newer admin centers.
- `js/advanced-core.js`, `js/advanced-admin.js` — advanced features and admin tools.
- `js/event-planner.js`, `js/page-builder.js`, `js/chat*.js` — heavy feature modules.
- `supabase/migrations/` — 146+ ordered SQL migrations. Never edit an applied migration; add a new one.
- `supabase/functions/` — Edge Functions (Cloudinary media, push, digests, account provisioning).
- `sw.js` — service worker shell cache. Bump `CACHE_NAME` when shell assets change.
- `tests/*.test.js` — Node unit tests.
- `tests/e2e/*.spec.js` — Playwright smoke tests.

## Data and security rules

- The browser only ever receives the Supabase publishable/anon key. Never put a `service_role` key or Edge Function secret in client code.
- UI role checks are not security. Every sensitive table and RPC must be protected by RLS and database grants. Add or update RLS tests when changing access rules.
- New public read paths should use the existing public projection/RPC patterns rather than exposing raw tables.
- Do not seed real schedules, scores, student data, or medical data into the repository. Use staging/demo data only.
- Do not ship placeholder people or events. Empty coach fields are intentional; the public UI hides the coach line rather than printing "Coach TBD".
- Keep medical data out of free-text coach notes. Use the school office process for medical records.
- Escape user-controlled values before inserting into `innerHTML`. Prefer `textContent` or the existing `esc()` helpers for new code.

## Admin centers

`ADMIN_TAB_META` lives in `js/admin-portal.js`. Current IDs include:

- `today` — Today cockpit
- `reports` — Season Reports (AD only)
- `privacy` — Consent & Privacy (AD/coach)
- `dashboard`, `games`, `practices`, `teams`, `rosters`, `students`, `safety`, `nurse`, `access`, `sis`, `dataquality`, `archives`, `publictools`, `staffdirectory`, `volunteers`, `progress`, `supervisor`, `certifications`, `alumni`, `opsdesk`, `facilities`, `schoolsettings`, `rollover`, `analytics`, `budget`

When adding a tab, update `ADMIN_TAB_META`, `ADMIN_NAV_GROUPS`, the panel host in `index.html`, and `isAdminTabAllowed()` behavior. Add a unit test for the registry and an E2E assertion for the panel.

## Testing expectations

- Run `npm run check` before committing.
- Run the E2E suite when changing shared rendering, auth, admin navigation, downloads, or responsive layout.
- For new admin panels, assert the panel renders with mocked data and has no horizontal overflow at 390px.
- For CSV/PDF exports, assert the downloaded file content, not just that a download happened.
- Keep tests deterministic: mock Supabase REST, avoid live auth, and set fixed dates where the logic is date-sensitive.

## Performance notes

- 50 non-critical scripts are `defer`red; scripts before `program-settings.js` remain synchronous because of the `portal-tools.js` fallback.
- The public page still ships admin markup and admin scripts. Lazy-loading admin-only bundles is the next high-impact performance project.
- Add `loading="lazy"` and explicit dimensions to below-the-fold images; keep the header logo eager/high priority.
- Do not add another large dependency without checking the payload impact. There is no bundler or tree-shaking.

## Deployment

- Push to `main`; GitHub Pages deploys the root.
- CI: `Validate` runs unit tests and syntax checks; `E2E` runs Playwright; CodeQL runs separately.
- If shell files change, bump `CACHE_NAME` in `sw.js`.
- Confirm migrations are applied with `npx supabase migration list` and `npx supabase db push --dry-run` before claiming a database change is live.

## React admin shell

- Source: `admin-react/` (Vite + React + Supabase JS). Built output: `react-admin/`, committed because GitHub Pages serves the repo root.
- Phase 1 tabs: Today, Reports, Consent, Volunteer proof. It uses the same Supabase Auth and `csw_profiles` roles as the classic portal.
- Build: `npm ci --prefix admin-react && npm run build:admin`.
- The public site and classic admin stay vanilla JS. Do not remove the classic admin until the React shell covers every workflow.
- Vite uses `base: './'` so the same build works at `/react-admin/` and under the GitHub Pages project path.
- The React shell is embedded in the main portal. Public "Admin Center", "Supervisor", and signed-in "Staff Login" actions call `openAdminWorkspace()` in `js/core.js`, which shows `#react-admin-frame` below the site header and navigates it to `react-admin/shell.html?tab=<classic tab>` (plus `?team=<id>` when editing a program). The root URL stays `index.html#view/admin` (with matching `adminTab`/`team` query params). The site header remains usable, and the React "Public site" control posts `csw-open-public` to `js/core.js` so users can switch back without a reload.
- The classic admin is now the separate fallback page at `/admin/`. Its wrapper loads the root portal in `?classic=1#view/admin` mode. React classic-feature panes use `?pane=1&classic=1` so they render without the site chrome, while `/admin/shell.html` redirects old links to the React build. Do not add `target="_blank"` or `target="_top"` links from the React shell to `/admin/`; all shell navigation must stay inside the embedded panel.
- `sw.js` only treats the exact root and `/index.html` as portal shell pages. Do not go back to `endsWith("/")`; it makes `/admin/` return the classic wrapper. The portal embeds `react-admin/shell.html` so clients with an old root worker still reach the current React build.
- React browser tabs are entry objects (`{ id, featureId }`), not feature IDs, so multiple New tabs can coexist. Split panes store tab entry IDs too. Keep the tab drag/drop zones and split divider in `Layout.jsx`; do not collapse the tab model back to plain feature IDs.
- Classic modules broadcast `csw-workspace-prefs-updated` on every apply, including their local defaults. Accept it from `window.parent`, or from a child frame only when `userInitiated === true` (set by `WorkspacePreferences.save/reset`). Do not listen to `storage` events for workspace prefs; classic iframes would otherwise reset the React shell from Browser tabs back to Classic when a module opens.
- Coach preview must navigate the iframe to `previewReturn` when exiting. Embedded previews cannot rely on a parent message alone, and the classic module iframe should let its URL bootstrap preview once instead of calling `AdminPreview.start` a second time.
- The React Browser tabs layout supports a real New Tab search page and a two-pane split view. Keep those controls working when changing the shell layout.
- E2E coverage: `tests/e2e/react-admin.spec.js` mocks Supabase REST and checks login, tabs, New Tab search, split view, public/admin switching, CSV/PDF downloads, and mobile overflow.
- Volunteer signups are authenticated-only. Do not grant `anon` SELECT on `csw_volunteer_signups`; use an authenticated admin session with the existing RLS policies.

## Known risks

- `admin-portal.js` is ~7k lines and `index.html` is ~3.8k lines. Split by feature when touching them, not as a drive-by rewrite.
- There are many inline `onclick` handlers and `innerHTML` assignments. A full React/Vite rewrite is not required; incremental modules, event delegation, and lint/type checking are lower risk.
- GitHub Pages cannot set custom response headers. A strict CSP would require removing inline handlers/scripts first.
