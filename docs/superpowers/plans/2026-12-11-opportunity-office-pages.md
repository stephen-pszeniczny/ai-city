# Opportunity Office pages and the weekly platform check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native execution, the owner's choice) or superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Make checking a platform one click (Open records the check, with Undo), make one check per Monday-to-Sunday week enough, show "N of M checked this week" on the Platforms page and in Mission Control, and rebuild the Platforms and Log pages in the aqua glass kit.

**Architecture:** Backend first: a calendar-week rule replaces the per-status intervals for the four counted statuses; checks and logged projects get soft "undone" marks (nothing deleted); new routes for Open-check, undo, remove-project and a counts-only weekly summary. Then the front end: one shared platform row used by the Platforms page and the Sunday check-in, a hero with the weekly bar and Open next, a counts-only strip in Mission Control, and the Log page in glass rows.

**Tech Stack:** Python 3.13, FastAPI, SQLite migrations, pytest; React 19 + TypeScript, TanStack Query, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-11-opportunity-office-pages-design.md` (mockups in `docs/superpowers/mockups/2026-12-11-stage-8/`: option A with extras is the target).

## Global Constraints
- Never delete rows: checks and projects are marked undone/removed (`undone_at`, `archived_at`) and left out of every list, count and the hit rate. The never-delete triggers stay.
- Counted statuses: `applied`, `assessment`, `onboarding`, `active` (constant `COUNTED`). `not_applied` and `rejected` are never due and never counted. `paused` keeps its monthly rolling check (`check_days["paused"]`, default 30) and is not counted.
- Week = Monday to Sunday of the Mac's local date (same as `plan.monday_of`). A platform that counts is "checked this week" when it has at least one live (not undone) check row whose local date is in the week.
- Mission Control and the belt show counts only (`checked`, `counted`): no platform names, pay or project text, no Touch ID, like `/api/jobs/badge`. Every other jobs route keeps the `X-Jobs-Key` lock.
- Settings files that still set `check_days.active|applied|assessment|onboarding` must keep loading (those keys are accepted and ignored).
- Tests use invented data only ("Platform A…", "Day job"); no real platform or employer names in tracked files.
- Commands from repo root: `.venv/bin/python -m pytest -q`; from `frontend/`: `npm test`, `npm run typecheck`, `npm run build`. Read every commit's output (gitleaks, blocked words). Commit message ends with the Co-Authored-By line.

## Review Focus
1. Week boundaries: a check made late Sunday counts for that week; Monday morning the platform is "to check" again; a platform moved from not applied to applied mid-week joins the goal at once and shows "to check".
2. Counted-set edges: paused, not applied and rejected platforms are never counted or due, even when they have checks; moving a platform out of the counted set mid-week changes M immediately and "checked" never exceeds "counted".
3. Open twice in one week records one check; Undo then Open records again; undoing the same check twice is refused; an undone check leaves the weekly count, hit rate and Mon–Sun strip.
4. The three places that show the weekly goal (Platforms hero, Daily plan strip, Sunday check-in section) and the belt badge give the same N and M for the same data.
5. Old settings files with `check_days.active` etc. still load; Sample mode (made-up settings, no key) works; the counts endpoint never fails (null when not set up) and leaks no names.
6. Undo after logging a project removes only that project and only while it is still `found`.

---

### Task 1: Migration 022 (soft marks) and schema test

**Files:** Create `src/aicity/migrations/022_weekly_platform_check.sql`; test `tests/test_jobs_week_schema.py`.

**Produces:** `platform_checks.undone_at TEXT NULL` and `job_projects.archived_at TEXT NULL`, each with the same `strftime('%Y-%m-%dT%H:%M:%SZ', x) IS x` CHECK used by migration 021.

- [ ] **Step 1:** Failing test (style of `tests/test_remove_schema.py`): migrate to 21, insert a platform check and a project, migrate to 22, assert both columns exist and read NULL for old rows, and a malformed value in either is rejected (`sqlite3.IntegrityError`).
- [ ] **Step 2:** `.venv/bin/python -m pytest tests/test_jobs_week_schema.py -q` — Expected: FAIL (no such column).
- [ ] **Step 3:** Write the migration with a header comment in the style of 021. Re-run — Expected: PASS; also run `tests/test_jobs_schema.py`.
- [ ] **Step 4:** Commit `feat: migration for undoing checks and removing logged projects`.

### Task 2: The weekly rule in the store

**Files:** Modify `src/aicity/jobs_store.py`, `src/aicity/jobs_settings.py` (comment only), `tests/test_jobs_store.py`.

**Interfaces — Produces:**
- Constant `COUNTED = ("applied", "assessment", "onboarding", "active")`.
- `PlatformCard` gains `counts: bool`, `checked_this_week: bool`, `week_days: list[bool]` (7 items, Monday first, True where a live check falls on that local date), `checks_total: int`, `finds_total: int`, `active_projects: int`.
- `PlatformCard.due`: for counted statuses, `not checked_this_week`; for `paused`, the existing monthly rule (`check_days["paused"]` days after the later of last live check and status change); never for `not_applied`/`rejected`. `next_check_on`: counted + checked this week → next Monday; counted + not checked → this week's Monday; paused as before; else None.
- All reads of `platform_checks` ignore rows with `undone_at` set.
- `JobsStore.week_summary(self) -> dict`: `{"week_start": "YYYY-MM-DD", "counted": int, "checked": int, "history": [{"week_start": str, "counted": int, "checked": int}] }` where history has the last 6 weeks oldest first, ending with the current week; `counted` is today's counted set size for every week, `checked` is how many of those platforms have a live check in that week.
- `due()` and `due_count()` use the new rule (so the belt badge follows it).

- [ ] **Step 1:** Rewrite the affected existing tests and add new ones in `tests/test_jobs_store.py` (fixed `NOW` = Sunday 2026-11-29 15:00 UTC; use a clock you move): applied/active due until checked this week; a check on Sunday counts for that week (not the next); on Monday 2026-11-30 they are due again; `week_days` marks the right weekdays; paused due only after 30 days and never in `counted`; not_applied and rejected never due, `counts` False; a platform moved to `applied` mid-week is counted and due; `checks_total`/`finds_total`/`active_projects` counts; `week_summary` for 6 weeks (checks in two earlier weeks show in `history`), `checked <= counted`; settings with `check_days={"active": 3, ...}` behave the same as defaults.
- [ ] **Step 2:** Run `tests/test_jobs_store.py` — Expected: FAIL (new fields and rule missing).
- [ ] **Step 3:** Implement in `_card`/`platforms`/`week_summary` with small private helpers `_week_start(day) -> date` and `_live_check_days(platform_id) -> list[date]` (local dates of live checks, via `_local_date`). Update the module docstring to describe the weekly rule. Keep `check_days` accepted in settings; only `paused` is read.
- [ ] **Step 4:** Run `tests/test_jobs_store.py tests/test_jobs_settings.py tests/test_jobs_routes.py tests/test_xp.py -q` — Expected: PASS (fix any route test that asserted the old intervals).
- [ ] **Step 5:** Commit `feat: platforms are checked once a week`.

### Task 3: Open-check, undo, remove project

**Files:** Modify `src/aicity/jobs_store.py`; tests in `tests/test_jobs_store.py`.

**Interfaces — Produces:**
- `JobsStore.open_check(platform_id: str) -> tuple[PlatformCard, int | None]` — records a `nothing` check and returns its id, unless the platform does not count or already has a live check this week (then records nothing and returns `None`). Unknown id → `JobsNotFound`.
- `record_check(platform_id, outcome)` now returns `PlatformCard` unchanged in shape (the Found-something path; keep it, and add `JobsStore.last_check_id(platform_id) -> int | None` only if the route needs it — prefer returning the id from a new `record_check_with_id` if simpler).
- `JobsStore.undo_check(check_id: int) -> PlatformCard` — sets `undone_at`; unknown id → `JobsNotFound`; already undone → `JobsConflict("That check was already undone.")`.
- `JobsStore.remove_project(project_id: int) -> None` — sets `archived_at`; allowed only while status is `found` (else `JobsConflict("Only a project still marked Found can be removed.")`); unknown → `JobsNotFound`; `projects()` and `_project` lookups skip archived.

- [ ] **Step 1:** Failing tests: Open twice in a week → second returns `None` and one row; Open on a not-applied platform → `None`; undo then Open records again; undo twice refused; undone check leaves `week_days`, `checked_this_week`, `checks_total`, `finds_total` and the week summary; remove_project hides the project, refuses a non-`found` one, and `active_projects` ignores it.
- [ ] **Step 2:** Run those tests — Expected: FAIL.
- [ ] **Step 3:** Implement as specified (one transaction each, via `_write`/`with_transaction` like neighbours).
- [ ] **Step 4:** Run `tests/test_jobs_store.py -q` — Expected: PASS.
- [ ] **Step 5:** Commit `feat: open-check, undo a check, remove a just-logged project`.

### Task 4: Routes

**Files:** Modify `src/aicity/jobs_routes.py` (update the module docstring route list); tests in `tests/test_jobs_routes.py`.

**Interfaces — Produces:**
- `POST /api/jobs/platforms/{platform_id}/open` → `{"platform": card, "check_id": int | null}` (locked).
- `POST /api/jobs/checks/{check_id}/undo` → the card (locked); 404 unknown, 409 already undone.
- `POST /api/jobs/projects/{project_id}/remove` → `{"removed": true}` (locked); 404/409 as above.
- `GET /api/jobs/week` (open router, counts only, never fails) → `{"checked": int, "counted": int}` or `{"checked": null, "counted": null}` when not set up; no names.
- `GET /api/jobs/platforms` adds `"week": week_summary()`; the old `"due"` list stays (now the new rule). The badge text stays "N platforms to check" using the new `due_count`.

- [ ] **Step 1:** Failing route tests: Open returns a check id once then null; undo restores "to check"; locked without `X-Jobs-Key` in Personal mode (403) for the three new locked routes; `/week` works without a key and its JSON has only the two integers; `/week` with no `[jobs]` settings gives nulls; remove-project 409 for a non-found project.
- [ ] **Step 2:** Run those — Expected: FAIL (404).
- [ ] **Step 3:** Implement; register error mapping like the existing routes.
- [ ] **Step 4:** Run the full backend suite `.venv/bin/python -m pytest -q` — Expected: all pass.
- [ ] **Step 5:** Commit `feat: open-check, undo and weekly-count routes`.

### Task 5: Front-end API and pure helpers

**Files:** Modify `frontend/src/api.ts`, `frontend/src/jobs/jobs.ts`; test `frontend/tests/jobs.test.ts` (extend; remove `checkLabel` tests together with `checkLabel`).

**Interfaces — Produces:**
- `PlatformCard` type gains the new fields (Task 2); `PlatformsView` gains `week: WeekSummary` with `WeekSummary = { week_start: string; counted: number; checked: number; history: {week_start: string; counted: number; checked: number}[] }`.
- `openPlatform(id): Promise<{platform: PlatformCard; check_id: number | null}>`, `undoCheck(checkId): Promise<PlatformCard>`, `removeProject(id): Promise<unknown>`, `getWeekCounts(): Promise<{checked: number | null; counted: number | null}>` (open route, `request(...)` like `getJobsBadge`).
- `jobs.ts` pure helpers: `groupPlatforms(cards): { toCheck: PlatformCard[]; checked: PlatformCard[]; notCounted: PlatformCard[] }` (order inside a group = roster order); `nextToOpen(cards): PlatformCard | null` (first in `toCheck`); `weekBarHeights(history: {counted:number; checked:number}[]): number[]` (percent 0–100 per week, 0 when counted is 0); `weekdayLabel` list `["M","T","W","T","F","S","S"]`; `hitRateText(c): string` ("found 3 in 12 checks" / "no finds yet" / "not checked yet" when 0 checks); `goalText(checked, counted): string` ("2 of 4").

- [ ] **Step 1:** Failing tests for each helper with invented cards (grouping puts paused/not_applied/rejected in `notCounted`, checked ones in `checked`; `nextToOpen` null when none due; bar heights with zero counted; hit-rate wording for 0, 0 finds and N finds).
- [ ] **Step 2:** `npm test` — Expected: FAIL.
- [ ] **Step 3:** Implement the helpers and API wrappers (typed against the routes above). Delete `checkLabel` and its test.
- [ ] **Step 4:** `npm run typecheck && npm test` — Expected: clean (type errors in the old panels are fixed in Tasks 6–8; if typecheck cannot pass yet, keep the old fields on the type until then).
- [ ] **Step 5:** Commit `feat: front-end calls and helpers for the weekly check`.

### Task 6: Platforms page (layout A with extras)

**Files:** Create `frontend/src/jobs/PlatformRow.tsx`, `frontend/src/jobs/WeekGoal.tsx`, `frontend/src/jobs/platformsPage.css`; rewrite `frontend/src/jobs/PlatformsPanel.tsx`; keep `ProfileEditor`/`TagInput` (restyled with kit fields; move to `ProfileEditor.tsx`).

**Interfaces — Produces:** `PlatformRow({card, onOpened})` (status dot + label, "to check" or "Checked today ✓/Checked Tue" chip, hit-rate chip, active-projects chip, pay and resume chips, "Refresh profile" chip, Mon–Sun strip with today outlined, actions; the platform name opens the profile editor in place); `WeekGoal({week, next, onOpenNext})` (hero bar "N of M", last-6-weeks bars, **Open next · name** button).

**Behaviour:** Open (and Open next) calls `openPlatform`, then opens `card.url` in a new tab (`window.open(url, "_blank", "noopener")` inside the click handler so the browser allows it), invalidates `["jobs-platforms"]`, `["jobs-week"]`, `["jobs-badge"]`, and shows the kit Undo toast (`useUndoToast` + `runUndo` from `../vault/undo`) when `check_id` is not null; the toast Undo calls `undoCheck`. Checked rows show **Found something** (opens the log-a-project form in place; saving records a `found` check via `checkPlatform`) and **Open again** (plain link, no check). Not-counted rows are dimmed; a not-applied row offers **Mark applied** (`setPlatformStatus`, with Undo back to its previous status); paused rows offer Open (no check recorded, the API returns null). Groups: To check / Checked this week / Not counted, via `groupPlatforms`. The Touch ID gate stays (`JobsGate`).

- [ ] **Step 1:** Implement per the interfaces; kit components only (`Hero`, `GlassPanel`, `Chip`, `CapsuleBar` where it fits); aqua theme through the existing page-theme mechanism (see how `vault` sets `--bar-gold`; use `#41c9d6`); remove the dead rules from `jobs.css` as each old class goes unused (`grep` every class before deleting; no dangling selectors); keep the `sw` wrapper class on the page root as in the Vault pages.
- [ ] **Step 2:** `npm run typecheck && npm test && npm run build` — Expected: clean.
- [ ] **Step 3:** Commit `feat: Platforms page rebuilt (check list, Open is the check)`.

### Task 7: Log page in the kit

**Files:** Rewrite `frontend/src/jobs/LogPanel.tsx`, `frontend/src/jobs/ProjectForm.tsx` styling, create `frontend/src/jobs/logPage.css`.

**Behaviour:** Hero "Log" with "N open · N active · pay floor $F USD/hr"; Open and Finished groups of glass rows (title, platform chip, status chip, `payText`, hours/week, "Below floor" chip, one-tap move buttons from `nextProjectStatuses`); "+ Log a project" opens `ProjectForm` in a glass card with Cancel; after saving, an Undo toast calls `removeProject(id)` (the new project's id comes from `addProject`'s result) and refreshes `["jobs-projects"]`, `["jobs-platforms"]`; failures show "Couldn't undo: …" as in the Vault pages. Empty state is a single "Nothing logged" chip.

- [ ] **Step 1:** Implement; keep `["sidework"]` invalidation on status moves (active projects hand their company name to Side work); remove dead CSS.
- [ ] **Step 2:** `npm run typecheck && npm test && npm run build` — Expected: clean.
- [ ] **Step 3:** Commit `feat: Log page rebuilt in the kit, with Undo`.

### Task 8: Mission Control and the Sunday check-in

**Files:** Create `frontend/src/plan/PlatformGoal.tsx` (+ small css in `planPage.css`); modify `frontend/src/plan/PlanPanel.tsx` (or `PlanPageView.tsx`, wherever the page header sits), `frontend/src/jobs/CheckRound.tsx`, `frontend/src/plan/CheckinBoard.tsx` only if its markup needs the new section title.

**Behaviour:** `PlatformGoal` queries `["jobs-week"]` (`getWeekCounts`, `retry: false`, refetch every 60 s) and renders a glass strip "Check your platforms" with a ring or capsule bar and "2 of 4" plus an **Open Platforms** button (`useOpenApp` for the `jobs` building's Platforms app), nothing when `counted` is null or 0 and nothing else (no names). It sits at the top of the Daily plan page. `CheckRound` becomes: heading "Platforms to check" with the same counts line, then the shared `PlatformRow` list for the To-check group only (the same Open-is-the-check behaviour and Undo toast), still inside `JobsGate`; "No platforms due" when none. The old Open / Nothing new / Found something trio is removed.

- [ ] **Step 1:** Implement; make sure the counts line in all three places comes from the same data (`/api/jobs/platforms` `week` when unlocked, `/api/jobs/week` otherwise).
- [ ] **Step 2:** `npm run typecheck && npm test && npm run build` — Expected: clean.
- [ ] **Step 3:** Commit `feat: weekly platform goal in Mission Control and the Sunday check-in`.

### Task 9: Live check, review, PR

- [ ] **Step 1:** Stop the installed app (`scripts/app.py stop`); run the dev app on the scratch data folder in Sample mode (`AICITY_DEV=1 AICITY_DATA_DIR=/tmp/claude-501/s/590430575017/scratchpad/data .venv/bin/python scripts/run_app.py` and `npm run dev`); check: Platforms hero counts, Open on a due platform checks it off with a working Undo, Open again records nothing, Found something logs a project with Undo, not-applied rows dimmed and uncounted, Mark applied joins the goal, the Daily plan strip and the Sunday check-in show the same "N of M", belt badge text, Log page rows and Undo, narrow window. Restart the installed app afterwards (`scripts/app.py start`).
- [ ] **Step 2:** Fresh full re-run (backend, `npm test`, typecheck, build, ruff, gitleaks, blocked words); one fresh Opus whole-branch review given the Review Focus and the lessons from the Vault PRs (dangling CSS, specificity vs `appsOnKit.css`, swallowed errors, `backdrop-filter` and fixed positioning); fix Critical/Important findings test-first.
- [ ] **Step 3:** `graphify update .`; push; open the PR (code-only description); merge only when the owner says so; then `scripts/app.py update`, update the private SPEC.md (section 8 Opportunity Office: weekly rule, Open is the check, weekly goal in Mission Control; section 7 stage 8 status) and write the handoff note.
