# Flight School Resume, Study and "built" (PR 5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish Flight School: the **Resume** and **Study** apps, a **Study** chip in the Sunday check-in, Flight School marked built (sign down, spaceship landmark, earns Belt XP), and two privacy fixes from audit run 4 so a switch to Sample can't leave career text on screen.

**Architecture:** Two read modules beside the others (`flight_resume_view.py`, `flight_study.py`) shape the screens' data from existing tables and store methods; new keyed routes in `flight_routes.py`; a once-only Sample seeder adds a made-up resume. Two new frontend folders under `frontend/src/career/`. The check-in chip reuses the plan's block API. "Built" is the runbook's steps 1, 3 and 4. No migration.

**Tech Stack:** FastAPI, SQLite, python-docx (already used), React 19, TanStack Query, node:test.

**Spec:** `docs/superpowers/specs/2026-11-28-flight-school-screens-design.md` ("Resume", "Study", "Outside the computer", "Build order" item 5). Mockup: `docs/superpowers/mockups/2026-11-28-flight-school/other-apps.html` panels 4–6. Audit: `~/security-audit-skill/ai-city/run-4/REPORT.md` hardening notes 1–3 (private file outside the repo; the relevant text is copied into Task 6).

## Global Constraints

- No new dependencies. No migration (019 is the newest). Rows are never deleted.
- Every new route on the keyed `router`; Sample needs no key and uses made-up data only. Writes carry the page's `mode` and are refused with 409 "The app's mode changed; reload to continue." before any database opens (`_check_mode`).
- No text blocks: chips, bars, short lines (spec §7). Resume item text appears only in the "Changed in vN" lines, through `visibleText`. The resume header (name and contact details) is never shown on screen: its card shows a count only and its changes are not listed.
- Study: no red, no streaks, no reminders, never placed automatically (spec). The check-in chip adds a block only when tapped.
- Opportunity Office still never reads the resume: "Platforms to update" uses only version labels (`JobsStore.current_resume_label` rule).
- Sample text is invented; nothing from the owner's real resume, data or main job (spec §5).
- Category colours from `career/web/colours.ts`.

## Review Focus

- A switch to Sample made in another tab while a Personal career screen (or an example editor with typing) is open: within one mode check the Personal data and typing are gone from the screen. Pinned in Task 6.
- Export when no resume has been imported yet (a new Personal database): a 409 with "Import your resume first (flight.py resume-import)." and a disabled button, never a broken file. Pinned in Tasks 1 and 3.
- The first version (v1, no earlier snapshot): no "Changed in" list and no "+N" chips, no crash. Pinned in Task 1.
- A mis-tap on "+1 h": rows are never deleted, so the buttons need a clear one-tap confirmation chip ("+1 h logged · Cosmetics") and nothing else; the week bar updates at once. Pinned in Task 4.
- An older Sample database (made before this PR): it gets the resume once and Flight School's XP starts as already seen, so opening it doesn't play a burst of Flight School level-ups. Pinned in Task 5.

---

### Task 1: Resume read model, export, Sample resume

**Files:**
- Create: `src/aicity/flight_resume_view.py`
- Modify: `src/aicity/flight_routes.py`, `src/aicity/sample_data.py`, `frontend/src/api.ts`, `tests/test_get_routes_read_only.py`
- Test: `tests/test_flight_resume_view.py`, `tests/test_flight_routes.py`, `tests/test_sample_data.py`

**Interfaces:**
- Consumes: `fs_resume_*` tables, `resume_sections`, `export_docx`, `resume_imported`; Opportunity Office settings chosen as `jobs_routes._settings` does (Sample uses `sample_data.SAMPLE_JOBS`).
  - New shared helper `JobsStore.label_out_of_date() -> list[str]`: names of platforms (applied or further, not rejected) whose profile `resume_label` differs from `current_resume_label()`, sorted. `_refresh_due` uses the same comparison (refactor it to share it, no second copy). The Resume route calls this helper.
- Produces:
  - `resume_view(conn, platforms_to_update: list[str]) -> dict` → `{"imported": bool, "label": str|None, "versions": int, "sections": [{"title": str, "header": bool, "items": int, "added": int}], "changed": [{"change": "add"|"replace"|"remove", "section": str, "text": str}], "platforms_to_update": [str]}`. Sections in order; the header section is sent with the fixed title "Name and contact" (never its stored title, which is the owner's name) and a count only. `added`/`changed` compare the newest snapshot with the one before it by item id (`replace` = same id, new text; `remove` = id gone); header-section items are never in `changed`; with fewer than two versions `added` is 0 and `changed` is `[]`. `changed` at most 12 lines (newest snapshot order).
  - `GET /api/career/resume` → `resume_view` with `platforms_to_update` = `JobsStore.label_out_of_date()`.
  - `GET /api/career/resume/export` → the `.docx` bytes (`application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `Content-Disposition: attachment; filename="resume-<label with spaces as ->.docx"`), built in memory (`export_docx` into a `BytesIO`; refactor `export_docx` to accept a path or a binary stream, keeping the CLI working). 409 "Import your resume first (flight.py resume-import)." when none. Never written to disk by the app.
  - `seed_flight_resume(conn, now) -> bool` in `sample_data.py`, key `sample_flight_resume_seeded`, called after the other Flight School seeders: refuses a non-Sample database; once only; imports made-up sections (a header "Sample Person" with a made-up email `sample@example.com`, Experience, Skills, Education, Certifications; generic AI-evaluation/engineering-student lines) via `confirm_import`, then two later versions through `apply_resume_change` + `bump_version` (adds, one replace, one remove) so the newest is `v3 <Mon YYYY>` and two Sample platforms show "to update".
  - `api.ts`: `ResumeView`, `getResume()`, `exportResume(): Promise<{ blob: Blob; filename: string }>` (keyed fetch, reads the filename from the header).
- [ ] **Step 1: Failing tests** (`tests/test_flight_resume_view.py`, made-up data): not imported → `imported` false, label None, sections `[]`; v1 only → `added` 0, `changed` `[]`; v1→v2 with an add, a replace and a remove → the three lines and the right `added`; a header change never listed; more than 12 changes → 12; the view's JSON never contains the header's stored title or item text. Route tests: keyed in Personal, open in Sample; export returns a parseable docx (open it with python-docx) whose headings match; export with no resume → 409; `platforms_to_update` names only label-stale platforms. Sample: the seeder runs once, refuses Personal, an older Sample database gets it once, and `resume_view` on Sample has `versions` 3 and two platforms to update.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** full backend checks (`pytest -q`, `ruff check .`, `ruff format --check src tests scripts`) → PASS.
- [ ] **Step 5: Commit** `Resume: read model, Word export route and a made-up Sample resume`.

### Task 2: Study routes and mode tags on decide and send

**Files:**
- Create: `src/aicity/flight_study.py`
- Modify: `src/aicity/flight_routes.py`, `frontend/src/api.ts`, `frontend/src/career/log/ReviewView.tsx` and `frontend/src/career/web/WebPanel.tsx` (send the mode), `tests/test_get_routes_read_only.py`
- Test: `tests/test_flight_study.py`, `tests/test_flight_routes.py`, frontend tests that build these calls

**Interfaces:**
- Consumes: `FlightStore.log_study`, `study_target`, `set_study_target`, `skills`, `recommendations`, `send_recommendation`; `plan.monday_of`; the route's `_today`.
- Produces:
  - `study_view(conn, today: date) -> dict` → `{"month_minutes": int, "target_minutes": int, "weeks": [{"start": "YYYY-MM-DD", "minutes": int}], "skills": [{"name": str, "category": int}], "recommendations": [{"id", "skill", "category", "kind", "title", "free", "price", "hours"}]}`. `weeks` = the five Monday-weeks ending with the current one, oldest first (current week last). `month_minutes` = this calendar month. Recommendations = status `open` only, oldest first.
  - `GET /api/career/study` → `study_view`.
  - `POST /api/career/study` body `{"minutes": 15|30|60, "skill": str|null, "mode"}` → the new `study_view`. Logged for `today`; an unknown skill → 422 (the store's error).
  - `PUT /api/career/study/target` body `{"minutes_per_week": int 0..3000, "mode"}` → the new `study_view`.
  - **Mode tags (audit run 4, note 1):** `DecisionIn` gains `mode`; `POST /recommendations/{id}/send` takes a body `{"mode"}`; both call `_check_mode` first. The frontend sends the page's mode on both.
  - Bodies strict (`_StrictBody`), `minutes` a `Literal[15, 30, 60]`.
  - `api.ts`: `StudyView`, `getStudy()`, `logStudy(minutes, skill, mode)`, `setStudyTarget(minutesPerWeek, mode)`; `decideProposal` and `sendRecommendation` take `mode`.
- [ ] **Step 1: Failing tests:** weeks span exactly five Mondays with the current week last (a Sunday `today` belongs to the week that started six days earlier); minutes summed per week and month; target default 0; only open recommendations; POST logs today and returns the new totals; minutes 20 → 422; unknown skill → 422; target 3001 → 422; wrong mode → 409 with the database untouched, on study, target, decide and send; keyed in Personal, open in Sample.
- [ ] **Step 2–4:** Run → FAIL, implement, full backend and frontend checks → PASS.
- [ ] **Step 5: Commit** `Study routes, and the page's mode on decide and send`.

### Task 3: Resume app

**Files:**
- Create: `frontend/src/career/resume/{ResumeApp.tsx, resumeView.ts, resume.css}`
- Modify: `frontend/src/desktop/apps.ts` (`resume` ready), `frontend/src/desktop/Desktop.tsx`, `frontend/tests/apps.test.ts`
- Test: `frontend/tests/resume.test.ts`

**Interfaces:**
- Consumes: Task 1's `getResume`, `exportResume`; `CareerGate`; `visibleText`.
- Produces (pure, `resumeView.ts`): `headerText(view)` → `"v3 · Oct 2026"` from the label `"v3 Oct 2026"` (null label → "No resume yet"); `sectionChips(s)` → `["4 items", "+2 this version"]` (`"1 item"`; "+N" omitted at 0; the header card shows only its count); `changeLine(c)` → `` `${sign} ${section}: ${text}` `` with sign `+` (add), `~` (replace), `−` (remove), e.g. `"+ Skills: Rubric writing"`; `platformChips(names)` → `[]` or `["Platforms to update: 2", "A · B"]`.
- Screen (mockup panel 4): header label, versions chip, **Export Word file** (disabled with chip "Import your resume first" when `imported` is false; while exporting shows "Exporting…"; on success saves through an object URL with the server's filename and revokes it; errors as a short note). Section cards; "Changed in vN" lines (green edge) through `visibleText`; platform chips. Query key `["career-resume", mode]`.
- [ ] Tests for the four helpers (v1, singulars, header count only, empty platforms), `apps.test.ts`; implement; `npm test`, typecheck, build, prettier → PASS; commit `Resume app: version, sections, changes, platforms to update, Word export`.

### Task 4: Study app

**Files:**
- Create: `frontend/src/career/study/{StudyApp.tsx, studyView.ts, study.css}`
- Modify: `frontend/src/desktop/apps.ts` (`study` ready; update the top comment: all six apps ready), `frontend/src/desktop/Desktop.tsx`, `frontend/tests/apps.test.ts`
- Test: `frontend/tests/study.test.ts`

**Interfaces:**
- Consumes: Task 2's calls; `minutesText` from `career/web/panelRows.ts`; `recChip`; colours; `visibleText`.
- Produces (pure, `studyView.ts`): `weekBars(weeks)` → heights 0–100 % against the largest week (all zero → all 0, no NaN), labels `"Nov 2"`… and `"This week"` for the last; `targetChip(min)` → `"Weekly target: none"` at 0, else `"Weekly target: 2 h"`; `TARGET_CHOICES = [0, 60, 120, 180, 300]` minutes; `loggedChip(minutes, skill)` → `"+1 h logged · Statistics"` / `"+15 min logged"`.
- Screen (mockup panel 5): header `"{minutesText} this month"`; target chip with **Change** (opens the five choices as chips; picking one saves); five week bars (current week dimmer, as the mockup); **+15 min / +30 min / +1 h** and a skill picker (`<select>`, "No skill" first, skills by name); after a log, the confirmation chip for 4 s and the bars update from the reply; recommended rows (skill chip in its category colour, title through `visibleText`, `recChip`, **→ To-dos** sending with the page's mode, then the row shows "Sent"). Buttons disabled while a request is in flight. Query key `["career-study", mode]`; after a log or send also invalidate `["career-web", mode]`, `["career-overview", mode]`, `["xp"]`, and after a send `["tasks", "open"]`.
- [ ] Tests for the helpers and the invalidation list; implement; frontend checks → PASS; commit `Study app: month total, weekly bars, quick log, target, recommendations to to-dos`.

### Task 5: Study chip in the check-in, Flight School built

**Files:**
- Modify: `frontend/src/plan/CheckinPanel.tsx`, `frontend/src/plan/checkin.ts`, `frontend/src/plan/plan.css`; `src/aicity/xp_rules.py` (`EARNING_BUILDINGS` + `"career"`), `src/aicity/sample_data.py` (`SAMPLE_XP_HEAD_START["career"]`, `seed_xp_career`), `frontend/src/belt/built.ts`, the tests the runbook lists (`frontend/tests/badges.test.ts`, `ladders.test.ts`, `growthStub.ts`, `tests/test_xp.py`, `tests/test_xp_routes.py`, `tests/test_sample_data.py`), `docs/RUNBOOK.md`
- Test: `frontend/tests/checkin.test.ts` (or the existing check-in test file)

**Interfaces:**
- **Study chip:** a fixed chip **+ Study** (learn colour, `colours.ts` category 7) after the usual-event chips, shown whenever events can still be added. Tapping it opens the existing `BlockForm` pre-filled with title "Study", kind "other", 19:00–20:00 and the first open day; saving uses `addPlanBlock`. Nothing is added unless the owner saves. Ruling: kind "other" (block kinds are fixed by migration 010's CHECK; a "study" kind would need a table rebuild). `checkin.ts` exports `STUDY_CHIP = { title: "Study", kind: "other", start: "19:00", end: "20:00" }` for the test.
- **Built:** `"career"` added to `EARNING_BUILDINGS` and `BUILT` (the cross-check test passes); the sign comes down and the spaceship landmark shows (already drawn by `landmarks.ts`; verify, don't redraw). Follow `docs/RUNBOOK.md` "Belt XP: adding a building" steps 1, 3, 4 and 9.
- `seed_xp_career(conn, now) -> bool`, key `sample_xp_career_seeded`: Sample only, once; marks Flight School's current level seen and its tier celebrated, and the belt's new level seen (same rules as `seed_xp`), so an existing Sample database replays neither Flight School's level-ups nor a belt level-up. A fresh Sample database gets it through `seed_xp` as well (no double effect: the store only goes up).
- Runbook: one line each for the Resume app, Study app and Study chip; update the "Flight School … switching it on" line to say it's on.
- [ ] Tests: the chip constant and that it renders only while days are open; XP tests updated for career earning; Sample: an older database gets `seed_xp_career` once; after it, career's `upgrade_waiting` is false and the belt level is not above its seen level. Implement; both suites, lint, build → PASS; commit `Flight School built: Study chip in the check-in, earns Belt XP`.

### Task 6: No career text left on screen after a mode change (audit run 4, notes 2–3)

**Files:**
- Modify: `frontend/src/belt/ModeSwitch.tsx` (or wherever the mode switch lives), `frontend/src/career/CareerGate.tsx`, `frontend/src/career/gateView.ts`, `frontend/src/career/competencies/ExampleSheet.tsx`, `frontend/src/career/competencies/competencyView.ts` (`keepSheet`), `frontend/src/career/log/MonthlyLogApp.tsx`
- Test: `frontend/tests/careerRecheck.test.ts`, `frontend/tests/competencies.test.ts`, `frontend/tests/monthlyLogApp.test.ts`

**Audit text (copied):** "A dirty Personal example sheet stays on screen after a mode switch to Sample made in another tab (keepSheet returns true when changed). Saves are refused server-side, but the Personal text remains visible during a Sample-mode session in that tab." "A Personal Flight School tab left open while the mode is switched to Sample from another tab keeps showing cached Personal career data until the tab refocuses and refetches /api/mode." "MonthlyLogApp: when held typing coincides with a mode change … shownView can pass the held Personal view to a WriteUp keyed and saving under the new mode for one render cycle."

**Interfaces:**
- **Tell other tabs at once:** `ModeSwitch` posts the new mode on a `BroadcastChannel("aicity-mode")` (built into the browser) after a successful switch. CareerGate listens; on a message whose mode differs from its own it drops the career queries and remounts immediately, even in a hidden tab, so a returning tab never shows a frame of Personal data. The existing `["mode"]` poll (Desktop, every 30 s) and focus refetch stay as the backup; no new poll is added.
- `modeChanged(previous: Mode | undefined, next: Mode | undefined) -> boolean` in `gateView.ts` (true only when both are known and differ). When it fires (from the channel or the poll), CareerGate removes every `"career-"` query (`removeQueries` with the same predicate as `recheckCareer`) before rendering children for the new mode, and the children remount (key the children by mode).
- `keepSheet` returns false when the mode changed (the sheet closes and its typing is dropped); the leave guard is cleared. Ruling: the owner's spec makes a Personal leak during a Sample recording impossible by design (§7), which outweighs keeping typing.
- MonthlyLogApp clears its held view when the mode changes.
- [ ] Tests: a pure `onModeMessage(own, message)` decision (ignores its own mode and malformed messages); `modeChanged` cases (undefined→x false, x→x false, personal→sample true); `keepSheet` false on a mode change even with typing; the held log view cleared on a mode change (pure helper). Implement; frontend checks → PASS; commit `Career screens drop Personal data and typing when the mode changes`.

### Task 7: Checks, live run, PR

- [ ] Fresh checks (clear caches): pytest, ruff, format (code folders), hook tests, frontend tests/typecheck/build/prettier, gitleaks full history, blocked words, `graphify update .`.
- [ ] Live in Sample (scratch data, port 5173, installed app paused then restarted): Resume (cards, changes, platforms, export downloads a docx that opens); Study (log +15 min with a skill, bars and month update, target change, → To-dos); check-in Study chip adds a block only on save; Flight School on the belt shows the spaceship and no sign, and its XP bar shows; mode switch from a second tab with an editor open → editor and Personal data gone. Reduce Motion.
- [ ] Handoff note with requirements→evidence table and scorecard; PR; GitHub green. Then: a security audit is due (building finished; new export route and mode tags), plus run 4's deferred CLI unit.
