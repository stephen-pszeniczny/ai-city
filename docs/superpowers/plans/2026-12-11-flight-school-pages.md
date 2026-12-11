# Flight School pages (stage 8 PR 6) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put Flight School's Monthly log, Competencies, Archive, Resume and Study in the stage 8 kit, with three small new read/write functions (own review points, category progression, resume provenance).

**Architecture:** Three backend changes in `src/aicity/flight_*.py` and `flight_routes.py` (one write route, two read-model additions, no migration), then each app rewritten on the shared kit with pure, tested helpers. The skills web only gets kit-matching numbers and fonts.

**Tech Stack:** FastAPI, SQLite, React 19 + TypeScript, TanStack Query, `node:test`, pytest.

**Spec:** `docs/superpowers/specs/2026-12-11-flight-school-pages-design.md` (mockups: `docs/superpowers/mockups/2026-12-11-stage-8/3`–`7`; the stage 8 design `2026-12-08-visual-redesign-stage-8-design.md`).

## Global Constraints

- No migrations; rows never deleted (DB triggers forbid it).
- Behind the Flight School lock (`X-Career-Key`); the badge route stays open and counts only.
- Kit only: `frontend/src/ui/Kit.tsx` (`Hero`, `Tile`, `GlassPanel`, `Chip`, `CapsuleBar`, `CountNumber`, `Skeleton`), `useUndoToast` from `ui/KitMotion`, `runUndo` from `vault/undo`. Page roots keep class `sw`; button/field overrides use `.window__pane .sw button.<cls>:not(.x)` (and a `:hover:not(:disabled)` twin).
- Accent: Flight School violet `#9a86ff`; category colours from `career/web/colours.ts`.
- No text blocks; example data only in tracked files (no real names or employers; the blocked-words hook rejects them, so use "Platform A", "Nimbus Labs").
- Competency example limits come from `competencies.py` `LIMITS`, never re-typed.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## Review Focus

1. Own point on a month that is not `proposed` (draft or done) is refused (409); an empty, over-300-character or control-character text is refused (422); the Personal/Sample `mode` check still applies.
2. An own point shows in the list as pending, can be accepted, edited or rejected like any other, and Reject removes it from the open count; it never reaches the Archive unless accepted.
3. Category history: a month with no ready competency gives 0 (not missing); history is cumulative and never decreases; a ready example with no month uses the month of its `updated_at`; fewer than 6 months of data still returns 6 values; an example later set back to draft stops counting.
4. Resume provenance: the header section never sends item text; an item changed later keeps its first-added version; a removed item is not listed; with only one version every item is `imported`.
5. The Monthly log's three states cover every status (`null`, `draft`, `proposed`, `done`), a month change while open, a locked/unsaved draft, and the existing keyboard keys (A, E, R) still work; nothing is accepted unseen.
6. Every page handles empty data (no months, no examples, no resume imported) without blank boxes or errors.

---

### Task 1: Own review points (backend)

**Files:** Modify `src/aicity/flight_store.py`, `src/aicity/flight_routes.py`; test `tests/test_flight_store.py`, `tests/test_flight_routes.py`.

**Interfaces:**
- Produces: `FlightStore.add_own_point(month: str, text: str) -> int` (new proposal id); route `POST /api/career/log/points` body `{month: str, text: str, mode: "personal"|"sample"}` returning the same JSON as `GET /log` (`_log(request, store)`).

- [ ] **Step 1: Failing store tests.** `test_add_own_point_makes_a_pending_bullet` (month in `proposed`; afterwards `store.pending(month)` holds a `bullet` whose payload is `{"text": ..., "skills": [], "competencies": [], "source": "Added by you"}`), `test_add_own_point_refused_unless_month_is_proposed` (`draft` and `done` raise `FlightConflict`; unknown month with no row raises `FlightConflict`), `test_add_own_point_validates_text` (empty, 301 characters, and a control character raise `FlightError`), `test_an_own_point_can_be_accepted_into_the_archive` (accept → `fs_bullets` has the text).
- [ ] **Step 2:** Run `.venv/bin/python -m pytest tests/test_flight_store.py -q -k own_point` → FAIL (no attribute).
- [ ] **Step 3: Implement `add_own_point`** in `flight_store.py`: check the month's status via `self.month_status(month)["status"] == "proposed"` inside the immediate transaction, build the payload with `validate_payload("bullet", {"text": text, "skills": [], "competencies": [], "source": "Added by you"})`, insert one pending proposal row exactly as `add_proposals` does (do not change the month status), return its id.
- [ ] **Step 4:** Failing route tests in `test_flight_routes.py` using that file's existing client fixtures: `test_post_own_point_returns_the_log_with_it_pending`, `test_post_own_point_needs_the_key` (add the route to the file's locked-routes list), `test_post_own_point_wrong_mode_is_refused` (mirror the existing proposal route's mode test), `test_post_own_point_on_a_draft_month_is_409`.
- [ ] **Step 5: Implement** `@router.post("/log/points")` with a `PointIn(_StrictBody)` model (`month: str`, `text: str`, `mode`), calling `_check_mode`, `_open(request)`, `_engine_errors()`, then `return _log(request, store)`.
- [ ] **Step 6:** `.venv/bin/python -m pytest tests/test_flight_store.py tests/test_flight_routes.py -q` → PASS; `ruff format` and `ruff check`.
- [ ] **Step 7: Commit** `feat: add your own point during the monthly review`.

### Task 2: Category progression (backend)

**Files:** Modify `src/aicity/flight_competencies.py`; test `tests/test_flight_competencies.py`.

**Interfaces:**
- Consumes: `store.examples()` (add `updated_at` to its select and keys if missing; extend its callers' tests only if they compare whole dicts).
- Produces: `competencies_view(store, today: date)` result gains `"history_months": [ "YYYY-MM" x6, oldest first ]` and per category `"history": [int x6]` (cumulative ready competencies at the end of each month) . The route passes `_today(request)`.

- [ ] **Step 1: Failing tests** with fixed examples and `today=date(2026, 12, 11)`: `test_history_is_cumulative_and_has_six_months` (months Jul–Dec 2026), `test_a_month_with_nothing_ready_is_zero`, `test_ready_without_a_month_uses_updated_at`, `test_an_example_set_back_to_draft_stops_counting`, `test_history_with_no_examples_is_six_zeros`, `test_two_ready_examples_for_one_competency_count_once`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement** a pure helper `ready_history(rows, today) -> dict[category, list[int]]` where a competency's ready month is the earliest `month` (or `updated_at[:7]`) among its currently-ready examples; wire into `competencies_view` and the route (`def competencies(request)` passes `_today(request)`). Update the existing route test for the new keys.
- [ ] **Step 4:** `pytest tests/test_flight_competencies.py tests/test_flight_routes.py -q` → PASS; ruff.
- [ ] **Step 5: Commit** `feat: competencies view carries six months of progress per category`.

### Task 3: Resume item provenance (backend)

**Files:** Modify `src/aicity/flight_resume_view.py`; test `tests/test_flight_resume_view.py`.

**Interfaces:** `resume_view(...)` sections gain `"items_detail": [{"text": str, "added_version": str, "added_month": "YYYY-MM", "source": "imported"|"log"}]` (empty for the header) and the view gains `"last_changed": "YYYY-MM-DD" | None` (newest version's `created_at` date).

- [ ] **Step 1: Failing tests:** `test_each_item_knows_its_first_version_and_month`, `test_first_version_items_are_imported_later_ones_are_from_the_log`, `test_a_changed_item_keeps_its_first_version`, `test_removed_items_are_not_listed`, `test_the_header_sends_no_item_text`, `test_one_version_means_all_imported`, `test_no_versions_gives_empty_details_and_no_last_changed`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3: Implement** by walking all versions oldest first (`SELECT label, snapshot_json, created_at FROM fs_resume_versions ORDER BY id`), recording the first version label and `created_at[:7]` per item id; list only items in `resume_sections(conn)` (current, not archived); the header section is skipped.
- [ ] **Step 4:** `pytest tests/test_flight_resume_view.py -q` → PASS; ruff.
- [ ] **Step 5: Commit** `feat: resume view says when and where each item came from`.

### Task 4: API types and pure helpers (front end)

**Files:** Modify `frontend/src/api.ts`, `frontend/src/career/log/logText.ts`, `.../competencies/competencyView.ts`, `.../resume/resumeView.ts`, `.../archive/archiveView.ts`, `.../study/studyView.ts`; tests in the matching `frontend/tests/*.test.ts` files.

**Interfaces:**
- `api.ts`: `addOwnPoint(month: string, text: string, mode: Mode) => career<LogView>("POST", "/log/points", {month, text, mode})`; `CompetenciesView.history_months: string[]` and `categories[].history: number[]`; `ResumeView.last_changed`, section `items_detail`.
- Helpers (pure, exported): `stepperState(status: LogStatus | null): ("done"|"on"|"todo")[]` (3 entries); `isShortNote(p: {quote?: string|null; quote_found?: boolean}): boolean` (no quote, not found, or under 40 characters); `pointsChecked(view): {done: number; total: number}`; `sinceText(history: number[], months: string[]): {text: string; good: boolean}` (e.g. `+2 since Sep`, `no change since Sep`, comparing the last value with the value three months back); `sparkHeights(history: number[], total: number): number[]` (px 4 to 26); `segments(total, ready, drafts): ("ready"|"draft"|"none")[]`; `percent(ready: number, total: number): number` (0 when total is 0); `addedChip(item): string` (e.g. `Added Nov 2026 · v3`); `sourceChip(source): string` (`typed by you` is never used; `imported` → `from your Word file`, `log` → `from the <Month> log`); barHeights for archive and study (value to px, with a minimum for non-zero).

- [ ] **Step 1: Failing `node:test` tests** with the exact expected strings above for each helper, including empty and edge inputs (empty history, total 0, 0 ready, a history shorter than 4).
- [ ] **Step 2:** `cd frontend && npm test 2>&1 | grep -E "^ℹ (pass|fail)"` → FAIL.
- [ ] **Step 3: Implement** the helpers and types; `npm run typecheck` clean.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat: front-end calls and helpers for the Flight School pages`.

### Task 5: Shared page style and the Monthly log

**Files:** Create `frontend/src/career/flightPage.css`, `frontend/src/career/Stepper.tsx`; modify `log/MonthlyLogApp.tsx`, `log/ReviewView.tsx`, `log/ProposalCard.tsx`, `log/log.css` (replace its rules with the kit's), `log/proposalView.ts` if wording changes.

**Interfaces:** `<Stepper active={0|1|2|3} />` renders the Write/Review/Done steps (`stepperState`); every Flight School page root is `<div className="sw fs-page">`.

- [ ] **Step 1:** `flightPage.css` with the shared pieces from the mockups (`fs-page` grid gap 14px, `fs-steps`, `fs-pt` list row, `fs-seg`, `fs-spark`, glass rows); no dangling selectors, accent `--page-accent`.
- [ ] **Step 2: Write state.** Hero (Tanker month title, hint chip, Stepper); two columns: notes panel (tools row: Paste iPad notes, Add a photo of a page, save-state chip, count chip; the textarea keeps its existing save queue, leave-guard and length rules untouched) and a side column (rules checklist built from the existing `RULES`, "what happens next" tile); footer with the existing Summarise action. The photo button reuses whatever the current log does for photos; if none exists, it is not shown and the plan gets a ledger ruling.
- [ ] **Step 3: Review state.** Hero with `pointsChecked` capsule and Stepper; left glass list of all proposals (kind, one-line headline, state mark), the open one highlighted; right glass card (kind chip, `isShortNote` warning chip, headline, "From your notes" quote with the stored highlight, existing details, Accept / Edit / Reject with the existing kbd keys and handlers). **Add my own point** opens an inline field (maxLength 300, Add / Cancel), calls `addOwnPoint`, refreshes the log query, selects the new point; an Undo toast rejects the new point (`decide` reject). Keep `proposalView`, the edit form and the hidden-character rule.
- [ ] **Step 4: Done state.** Hero with a done Stepper, four `Tile`s from `summaryChips` data, highlights list (three bullets plus "+ N more in the Archive →" which calls `useOpenApp()("archive")`), footer chips (Next log opens …).
- [ ] **Step 5:** Update `monthlyLog*.test.ts` only where text or structure they assert changed; `npm test`, `npm run typecheck`, `npm run build` pass.
- [ ] **Step 6: Commit** `feat: Monthly log in the stage 8 kit, with your own points`.

### Task 6: Competencies page (option A)

**Files:** Modify `career/competencies/CompetenciesApp.tsx`, `competencies.css`, `competencyView.ts`; keep `ExampleSheet.tsx` behaviour.

- [ ] **Step 1:** Hero (title, `CountNumber` "N of 34 ready", capsule, legend chips). One glass panel per category: colour dot, name, `segments` bar, "+N since" chip (`sinceText`), `sparkHeights` sparkline, percent, "r of t"; below it named tiles (ready glowing check, draft pencil with outline, none dashed number). Tiles open the existing example sheet. Font at least 13px, tiles at least 34px high.
- [ ] **Step 2:** Empty and loading states (`Skeleton`); error chip.
- [ ] **Step 3:** `npm test`, typecheck, build.
- [ ] **Step 4: Commit** `feat: Competencies in the kit, named, with progress per category`.

### Task 7: Archive page

**Files:** Modify `career/archive/ArchiveApp.tsx`, `archive.css`, `archiveView.ts`.

- [ ] **Step 1:** Hero (title, months logged, legend chips); chart panel with values on each bar and the selected month outlined; experience ring tile (conic ring, "of 24 months", "your estimate" chip, target from the existing view); selected month panel (chips, three bullets, "+ N more" expander using the existing month route).
- [ ] **Step 2:** No months logged shows an empty chart with a chip, never a blank box.
- [ ] **Step 3:** tests/typecheck/build. **Step 4: Commit** `feat: Archive in the kit`.

### Task 8: Resume page

**Files:** Modify `career/resume/ResumeApp.tsx`, `resume.css`, `resumeView.ts`.

- [ ] **Step 1:** Hero (title, version label, versions chip, Export Word file primary button keeping its existing handler). Accordion glass rows per section (title, item count chip, "+N this version" chip, caret; one open at a time). An open section lists items with `addedChip` and `sourceChip` chips (green accent for items added in the newest version), then a three-box facts row: items, added this version, last changed (`last_changed`). The header section opens to a single "Name and contact · 1 item" line with no text. Platforms-to-update chips stay at the bottom.
- [ ] **Step 2:** Not-imported state and a one-version resume render correctly.
- [ ] **Step 3:** tests/typecheck/build. **Step 4: Commit** `feat: Resume in the kit with when and where each line came from`.

### Task 9: Study page and the skills web numbers

**Files:** Modify `career/study/StudyApp.tsx`, `study.css`, `studyView.ts`; `career/web/web.css`, `career/SkillsApp.tsx` (numbers only).

- [ ] **Step 1:** Study: hero with `CountNumber` hours and a capsule toward the weekly target (hidden when no target), target chip with Change, weekly bars with hours on top, quick-log buttons (+15 min, +30 min, +1 h) and skill select (behaviour and the "write goes once" rule unchanged), recommendation cards tinted by category colour with price/time chip and "→ To-dos".
- [ ] **Step 2:** Skills web: the three top-left numbers use the kit's number font and size (`SF Pro` numerals via `.num`, same scale as the other pages' tiles); nothing else on the web changes.
- [ ] **Step 3:** tests/typecheck/build. **Step 4: Commit** `feat: Study in the kit; skills web numbers match`.

### Task 10: Live check, final review, PR

- [ ] **Step 1: Sample data.** Ensure Sample mode shows every state (a proposed month with a short note, a done month, drafts and ready competencies over several months, a resume with several versions); extend `sample_data.py` only with made-up values and a test that Sample seeding is idempotent.
- [ ] **Step 2: Live check** with the recipe in the project memory (scratch data dir, `AICITY_DEV=1`, vite, Playwright): screenshots of every page and state; add an own point and Undo it; accept, edit and reject with the A/E/R keys; confirm snow on every page except the web (falling flakes only there); measure opening a page and switching apps (< 400 ms).
- [ ] **Step 3: Fresh re-run:** clear caches, full backend suite, ruff, frontend tests, typecheck, build, gitleaks, blocked words.
- [ ] **Step 4:** One fresh Opus whole-branch review given the Review Focus; fix Critical/Important findings test-first.
- [ ] **Step 5:** `graphify update .`; push; open the PR (code-only description, screenshots of the pages); merge only when the owner says so; then `scripts/app.py update`, update the private SPEC.md (stage 8 status and the new Flight School functions), write the handoff note (list the new route and read models for the next security audit).
