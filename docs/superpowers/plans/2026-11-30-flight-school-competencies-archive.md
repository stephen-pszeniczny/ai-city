# Flight School Competencies and Archive (PR 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two new apps on Flight School's computer: **Competencies** (34 dots in 7 rows, each example as limit bars, an editor sheet, Mark ready / Back to draft) and **Archive** (the growth timeline of finished months, each month's chips and bullets, plus the experience line).

**Architecture:** Two small read modules beside `flight_log.py` (`flight_competencies.py`, `flight_archive.py`) shape what the screens need from the engine's existing tables and store methods (`examples`, `edit_example`, `set_example_status`, `fs_progress`). New keyed routes in `flight_routes.py`. Two new frontend folders under `frontend/src/career/` with pure view helpers (tested) and thin React screens, registered in `apps.ts`/`Desktop.tsx`. No migration.

**Tech Stack:** FastAPI, SQLite, React 19, TanStack Query, node:test (as PR 3).

**Spec:** `docs/superpowers/specs/2026-11-28-flight-school-screens-design.md` (sections "Competencies", "Archive", "Web routes", "Decisions from the builder check", "Experience tracker"). Mockup: `docs/superpowers/mockups/2026-11-28-flight-school/other-apps.html` panels 2 and 3.

## Global Constraints

- No new dependencies. No migration (019 is the newest; never edit an applied one). Rows are never deleted.
- Every new route is on the keyed `router` (career lock); Sample mode needs no key and uses made-up data only.
- Limits come from `competencies.py` `LIMITS` (situation 300, action 1650, outcome 300 characters), served to the screen, never re-typed in the frontend. Lengths are code points after trimming, as the engine counts them.
- **Example text appears only inside the editor sheet** (spec: "Example text is shown only in that sheet"). Lists and cards carry lengths, status and month only, never text.
- Editing never changes an example's status; only Mark ready / Back to draft do (owner's decision).
- No text blocks: chips, dots, bars, short labels (spec §7). Competency names on screen use the approved short names (`Competency.short`); the official sentence appears only in small muted text inside the sheet.
- Writes carry the `mode` the page loaded in; a mismatch is refused (409 "The app's mode changed; reload to continue.") before any database opens, as `PUT /log/draft` does. Personal text must never land in the Sample database.
- Stored text the model wrote is shown through `visible()`/`visibleText` (hidden characters marked), as in PR 3.
- Archive and the experience line: the experience line is labelled as the owner's own estimate; dates never go in tracked files.
- No red, nothing nags. Category colours from `career/web/colours.ts`.

## Review Focus

- Switching mode or relocking while the editor sheet has unsaved text: the save is refused (mode tag / key) and the text stays in the sheet with the error shown; nothing lands in the other database. Pinned in Task 1 (route) and Task 3 (sheet keeps text on a failed save).
- An example changed elsewhere (CLI `flight.py example-edit`, or another window) while the sheet is open: saving is refused with 409 "This example changed since you opened it; close and reopen it." instead of silently overwriting. Pinned in Task 1 via `updated_at`.
- Text over the limit or empty after trimming: Save is disabled with the counter amber/over; the server still refuses (422) if it gets through. Pinned in Tasks 1 and 3.
- A month with zero bullets, zero level changes or no resume version, and an Archive with no finished months at all (a new Personal database): the timeline shows an empty state chip, never a crash or a divide by zero. Pinned in Tasks 2 and 4.
- Marking ready / back to draft updates the web, Overview, Next suggestion and robot monitor counts on the next look (query invalidation), and the dot changes state at once. Pinned in Task 3 (invalidation list test) and checked live.

---

### Task 1: Competencies read model and example routes

**Files:**
- Create: `src/aicity/flight_competencies.py`
- Modify: `src/aicity/flight_store.py` (one read method), `src/aicity/flight_routes.py` (routes, module docstring), `frontend/src/api.ts` (types + calls)
- Test: `tests/test_flight_competencies.py`, `tests/test_flight_routes.py`

**Interfaces:**
- Consumes: `FlightStore.examples()`, `edit_example`, `set_example_status`, `COMPETENCIES`, `LIMITS`, `Competency.short`, `CATEGORY` names as used by `flight_web.py`.
- Produces:
  - `FlightStore.example(example_id: int) -> dict` (keys of `examples()` plus `updated_at`; `FlightNotFound` when missing).
  - `competencies_view(store: FlightStore) -> dict` →
    `{"ready": int, "total": 34, "drafts": int, "limits": {"situation": 300, "action": 1650, "outcome": 300}, "categories": [{"category": 1..7, "name": str, "competencies": [{"id": "1.1", "short": str, "status": "ready"|"draft"|"none", "examples": [{"id": int, "status": "draft"|"ready", "month": "YYYY-MM"|None, "lengths": {"situation": int, "action": int, "outcome": int}}]}]}]}`.
    `ready` = competencies with ≥1 ready example (same as `coverage()`); `drafts` = **competencies** in progress (status `draft`), matching the outlined dots (ruling: the mockup's "3 drafts" sits over three outlined dots); competency `status`: ready if any ready example, else draft if any example, else none.
  - `competency_statuses(rows: Iterable[tuple[str, str]]) -> dict[str, str]` in `flight_competencies.py`: (competency_id, example status) pairs → `{"1.1": "ready"|"draft"|"none", ...}` for all 34. **`flight_web.py` switches to it** in place of its own `ready`/`drafted` sets, so the web's lit competencies and the dots can never disagree; `tests/test_flight_web.py` keeps passing unchanged. Competencies in official order; examples oldest first. **No text in this view.**
  - `example_view(store, example_id) -> dict` → `{"id", "competency_id", "short", "official": <official sentence>, "status", "month", "situation", "action", "outcome", "updated_at", "limits"}`.
  - Routes (keyed `router`):
    - `GET /api/career/competencies` → `competencies_view`.
    - `GET /api/career/examples/{id}` → `example_view` (404 when missing).
    - `PUT /api/career/examples/{id}` body `{"situation", "action", "outcome", "updated_at", "mode"}` → the new `example_view`. 409 mode mismatch (checked first, as the draft route); 409 "This example changed since you opened it; close and reopen it." when `updated_at` differs (checked and written in one write transaction); 422 engine limit errors; 404 missing.
    - `POST /api/career/examples/{id}/status` body `{"status": "draft"|"ready", "mode"}` → `{"status"}`. Same mode check; 422 for any other status.
  - Bodies are pydantic models with `extra="forbid"`, strict strings, `mode` in `("personal","sample")`.
  - `api.ts`: types `CompetencyView`, `ExampleView`; `getCompetencies()`, `getExample(id)`, `saveExample(id, body)`, `setExampleStatus(id, status, mode)` sending the career key as the other career calls do.

- [ ] **Step 1: Write failing tests** in `tests/test_flight_competencies.py` (made-up data only): empty database → 34 competencies all `none`, ready 0, drafts 0, 7 categories with 10/3/5/2/6/5/3 competencies; one draft example on 1.3 → 1.3 `draft`, drafts 1; a ready and a draft on 1.3 → `ready`, drafts 0, ready 1; lengths are trimmed code-point counts (an emoji counts 1); the serialised view contains no example text (assert a unique made-up phrase is absent from `json.dumps(view)`); `limits == LIMITS`.
- [ ] **Step 2: Write failing route tests** in `tests/test_flight_routes.py` following its existing Personal/Sample helpers: Personal without key → 401/403 as other keyed routes; Sample works without key; GET one returns text and `official`; PUT saves and keeps status `ready`; PUT with stale `updated_at` → 409 and text unchanged; PUT with the other mode → 409 and the database untouched (assert the Sample database has no row changed when the page's mode was `personal`); PUT over limit → 422; status route flips draft↔ready and refuses `"done"` with 422; unknown id → 404.
- [ ] **Step 3: Run** `.venv/bin/pytest tests/test_flight_competencies.py tests/test_flight_routes.py -q` → new tests FAIL.
- [ ] **Step 4: Implement** the store method, module and routes. The stale check and update run in one `with_transaction(..., immediate=True)` (add `expected_updated_at: str | None = None` to `edit_example`; raise `FlightConflict` with the message above when it differs). Update the routes module docstring list.
- [ ] **Step 5: Run** the two test files, then the full `.venv/bin/pytest -q`, `ruff check`, `ruff format --check` → PASS.
- [ ] **Step 6: Commit** `Competencies: read model and example edit/status routes`.

### Task 2: Archive read model and routes

**Files:**
- Create: `src/aicity/flight_archive.py`
- Modify: `src/aicity/flight_routes.py`, `frontend/src/api.ts`
- Test: `tests/test_flight_archive.py`, `tests/test_flight_routes.py`

**Interfaces:**
- Consumes: `fs_progress`, `fs_months`, `fs_bullets`, `fs_examples`, `fs_level_events`; `_experience(request, today)` in `flight_routes.py`.
- Produces:
  - `archive_view(conn) -> dict` → `{"months": [{"month": "YYYY-MM", "ready": int, "new": int, "levels_up": int, "new_skills": int, "bullets": int, "examples": int, "study_minutes": int, "resume_label": str|None}], "latest": "YYYY-MM"|None}`. Only months with a progress check (finished), oldest first. `levels_up` = sum of rises (`to - from` where `from` is not null and `to > from`) from that month's `level_changes_json`, the same rule as the Overview's `levels_this_year`; `new_skills` = changes with `from` null. `bullets`/`examples` count rows whose `month` is that month. `latest` = the most recently finished month (by `done_at`, then month), the spec's "this month".
  - `archive_month(conn, month) -> dict` → `{"month", <same counts>, "bullets": [str, ...]}` (bullet text oldest first; 404 for a month without a progress check; 422 bad month format).
  - Routes (keyed): `GET /api/career/archive` → `archive_view` plus `"experience": {"months", "target"}` from `_experience`; `GET /api/career/archive/{month}` → `archive_month`.
  - `api.ts`: `ArchiveView`, `ArchiveMonth`, `getArchive()`, `getArchiveMonth(month)`.

- [ ] **Step 1: Write failing tests** in `tests/test_flight_archive.py`: empty database → months `[]`, latest None; two finished months built through the store's own flow (proposals → decide → `_finish_if_done`) give the right counts; a level change 2→4 plus a new skill gives `levels_up` 2, `new_skills` 1; a lowered level counts 0; a month in `proposed` status is absent; `latest` follows `done_at` (finish an older month after a newer one: the older one is latest); `archive_month` lists bullets oldest first and 404s on an unfinished month.
- [ ] **Step 2: Write failing route tests**: keyed in Personal, open in Sample; Sample's archive has six months and an `experience.months` number; a bad month string → 422.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** full backend checks → PASS.
- [ ] **Step 6: Commit** `Archive: finished months, chips and bullets routes`.

### Task 3: Competencies app

**Files:**
- Create: `frontend/src/career/competencies/{CompetenciesApp.tsx, ExampleSheet.tsx, competencyView.ts, competencies.css}`
- Modify: `frontend/src/desktop/apps.ts` (`competencies` ready), `frontend/src/desktop/Desktop.tsx` (render it), `frontend/tests/apps.test.ts`
- Test: `frontend/tests/competencies.test.ts`

**Interfaces:**
- Consumes: Task 1's `api.ts` calls and types; `CareerGate`; `colours.ts` category colours; `visibleText` from `career/log/visible.ts`; `charCount` from `career/log/proposalView.ts`; `leaveGuard` `setDirty`/`confirmLeave`; `monthName` from `career/web/panelRows.ts`.
- Produces (pure, in `competencyView.ts`):
  - `dotState(c) -> "ready" | "draft" | "none"` (from `status`).
  - `fillLevel(length: number, limit: number) -> { fraction: number; tone: "ok" | "near" | "over" }` — fraction capped at 1; `near` from 90 % of the limit, `over` above it; limit 0 → fraction 0, tone ok.
  - `headerChips(view) -> string[]` → `["12 / 34 ready", "3 drafts"]` (drafts chip omitted at 0; "1 draft" singular).
  - `selection` helpers: `examplesFor(view, {category} | {competency})` → the examples to show with their competency id/short, row = whole category, dot = one competency.
  - `canSave(fields, limits) -> boolean` — every part 1..limit after trimming, and something changed from the loaded text.
  - Query keys (exact): the screen reads `["career-competencies", mode]`; the sheet reads `["career-example", id, mode]`. `afterExampleChange(mode) -> QueryKey[]` returns `[["career-competencies", mode], ["career-web", mode], ["career-overview", mode], ["career-badge"]]` (`career-web`/`career-overview` are `SkillsApp`'s keys; `career-badge` feeds the belt label and the robot monitor's ready count). Used after Save and after Mark ready / Back to draft; the test pins this exact list.
- Screen (matches mockup panel 2): header `N / 34 ready` with drafts chip; coverage bar; seven rows (category name + dots in its colour; filled glow = ready, solid outline = draft, dashed = none; each dot a button with an accessible name `"{id} {short}, {ready|draft|no example yet}"` and the short name shown on hover/focus as a label above the dot). Clicking a row or dot shows its example cards below: title `{id} {short}`, status chip, `from {Month}` (or "no month"), three limit bars (situation / action / outcome with `n/limit`), **Open to edit** and **Mark ready** (or **Back to draft**). A dot with no examples shows one chip "No example yet". Keyboard: rows and dots are focusable buttons.
- `ExampleSheet`: opened by Open to edit; fetches `getExample(id)`; a glass sheet over the app with the competency title, the official sentence in small muted text, three textareas with live counters `n / limit` (amber near, over shown with the bar full and the counter marked), a "Has hidden characters" chip under a field whose loaded text differs from `visibleText(text)`, **Save** (disabled unless `canSave`), **Close**. Unsaved changes set the leave guard; Close and Escape (capture phase) ask before discarding unsaved text; a failed save keeps the text and shows the server's message; on success the competencies query refreshes and the sheet shows "Saved". The sheet never changes status.

- [ ] **Step 1: Write failing tests** in `frontend/tests/competencies.test.ts` for `dotState`, `fillLevel` (0, 269/300 ok, 270/300 near, 300/300 near, 301/300 over capped at 1, limit 0), `headerChips` (singular/plural, zero drafts), `examplesFor` (row vs dot), `canSave` (unchanged → false, empty after trim → false, over limit → false, emoji counted as 1), and `afterExampleChange("sample")` equals the exact list; plus `apps.test.ts` updated so Competencies is ready.
- [ ] **Step 2: Run** `cd frontend && npm test` → FAIL. **Step 3: Implement** helpers, screen, sheet, CSS (design kit glass, mockup sizes; respects Reduce Motion for any transition).
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests` → PASS.
- [ ] **Step 5: Commit** `Competencies app: dots by category, limit bars, editor sheet, mark ready`.

### Task 4: Archive app

**Files:**
- Create: `frontend/src/career/archive/{ArchiveApp.tsx, archiveView.ts, archive.css}`
- Modify: `frontend/src/desktop/apps.ts` (`archive` ready; update the top comment), `frontend/src/desktop/Desktop.tsx`, `frontend/tests/apps.test.ts`, `docs/RUNBOOK.md` (one line each for Competencies and Archive)
- Test: `frontend/tests/archive.test.ts`

**Interfaces:**
- Consumes: Task 2's calls/types; `monthName`, `minutesText`, `ringFraction` from `career/web/panelRows.ts`; `visibleText`.
- Produces (pure, in `archiveView.ts`):
  - `columns(months) -> {month, label: "May", readyPx, levelsPx}[]` — heights scaled to a 110 px track: ready against the largest `ready` (min 4 px when > 0), levels against the largest `levels_up` scaled to at most 30 px; all zero → zero heights, no NaN.
  - `monthChips(m) -> string[]` → e.g. `["+2 ready", "3 levels up", "1 new skill", "6 bullets", "2 h 10 min study", "Resume v5"]`, each omitted at zero/none, singular forms ("1 level up", "1 bullet").
  - `bulletPreview(bullets, shown = 3) -> { shown: string[]; more: number }`.
  - `experienceChip(exp) -> string | null` → `"6 / 24 months · your estimate"`, null when `months` is null.
- Screen (mockup panel 3): header `N months logged` (singular "1 month logged"), legend chips, experience chip when present; the timeline columns (blue ready, green levels on top; the `latest` month outlined and brighter); clicking a column (a button with name `"{Month}: {ready} ready, {levels} levels up"`) selects it and shows its chips and bullets (first three, then a "+ N more" button that shows the rest, each line through `visibleText`). Opens on `latest`. No finished months → one chip "No months logged yet".

- [ ] **Step 1: Write failing tests** for `columns` (empty, all-zero, scaling, min height), `monthChips` (zeros omitted, singulars, resume none), `bulletPreview`, `experienceChip`; `apps.test.ts` Archive ready.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** frontend checks → PASS.
- [ ] **Step 5: Commit** `Archive app: growth timeline, month chips and bullets, experience line`.

### Task 5: Checks, live run, PR

- [ ] Fresh checks (clear `__pycache__`/`.pytest_cache`): pytest, ruff, format, hooks tests, frontend tests/typecheck/build/prettier, gitleaks full history, blocked words over every tracked file, `graphify update .`.
- [ ] Live in Sample (scratch data dir, port 5173, installed app paused then restarted): Competencies dots/rows/cards against the mockup; edit an example, counters, over-limit Save disabled, Escape asks, save; Mark ready → dot fills, Skills web competency lights and Overview count rises; Back to draft; mode switch with the sheet open → refused, text kept. Archive: columns, latest outlined, month chips, "+ N more", experience chip. Reduce Motion.
- [ ] Handoff note for the session with requirements→evidence table and scorecard; PR with a code-only description; GitHub checks green. Security audit checkpoint follows (owner said "PR 4 then audit").
