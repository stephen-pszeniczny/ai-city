# Flight School Monthly Log (PR 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Flight School's Monthly log app: write last month's dump on the computer (autosaved, with the rules as chips), then review the model's proposals one at a time beside the words they came from (Accept / Edit / Reject, keys A / E / R), ending in the month's summary. Also closes the audit's deferred item: everything the helper prints back to the model escapes hidden characters.

**Architecture:** A new `flight_log.py` builds one keyed "log view" (month, status, draft, pending proposals each with a display category and a checked source quote, per-kind progress, limits, the done summary). Three keyed routes read it, save the draft and decide a proposal through the existing `FlightStore`; a fourth runs the local model only when `[career] ai = "local"`. The context text and hidden-character escaping move from `scripts/flight.py` into `src/aicity/flight_context.py` so the CLI and the routes share them. The browser gets a pure `proposalView` module (tested) and a `MonthlyLogApp` with three views: write-up, review, done.

**Tech Stack:** FastAPI, SQLite, React 19 + TypeScript, TanStack Query, pytest, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-28-flight-school-screens-design.md` ("Monthly log", "Decisions from the builder check": source quotes checked not enforced, "Ready for analysis" not stored; build order PR 3). Approved mockup: `docs/superpowers/mockups/2026-11-28-flight-school/monthly-log-review.html` option A. Audit input: `~/security-audit-skill/ai-city/run-3/REPORT.md` (deferred unit: `flight.py context`, `pending`, `draft` print stored text unescaped).

## Global Constraints

- Every new route goes on the keyed `router` in `flight_routes.py` (403 "Flight School is locked." without `X-Career-Key` in Personal mode). Sample needs no key and never reads the private settings' dates.
- The log month is the month before today (local date). The app never offers another month.
- The draft is editable only while the month's status is `draft` or absent; once proposals exist (`proposed`) or the month is `done`, saving answers 409.
- Draft limit `DRAFT_MAX` (20,000) and example limits come from the engine (`flight_store.DRAFT_MAX`, `competencies.LIMITS`), never re-typed in the browser: the log view sends them.
- Rules chips, verbatim (spec): `General level only` · `No names` · `No documents or IDs` · `No meeting details` · `Side work: no project names`.
- Photos are never uploaded in the app. No tick-all or bulk accept anywhere (spec anti-goal).
- The source quote is shown only on the review card. A quote not found in the draft (whitespace collapsed, case-folded) shows a `Not found in your write-up` warning chip; it never blocks a decision. Proposals without a quote show `No quote given`.
- No paragraphs on screen except the dump itself (in its text area) and an example's text (in the edit sheet) — spec section 7.
- Local analysis (`ai = "local"`) keeps `httpx.Client(trust_env=False)` and the fixed loopback URL (audit run 3).
- No new dependencies. No migration.

## Review Focus

- Saving the draft while the model's proposals already exist (another tab, or `/flight-log` ran meanwhile): 409 "The write-up is locked once it's been analysed.", the text area turns read-only, nothing is lost silently. Pinned in Task 1 and Task 5.
- Deciding a proposal another program already decided (CLI in parallel): 409 shown as "Already decided" and the list refreshes; the next card appears. Pinned in Task 1 and Task 5.
- An edit that breaks a rule (example action over 1,650 characters, empty bullet): the engine's message shows under the field; nothing is saved. Pinned in Task 1 and Task 4.
- Keys A / E / R while typing in the edit form or the write-up: ignored (the letters type). Pinned in Task 4.
- Escaped output: a stored title containing U+202E or a zero-width character prints as a visible code in `context`, `pending` and `draft`, and the local-model prompt gets the same escaped text. Pinned in Task 3.

---

### Task 1: The log view and its routes

**Files:**
- Create: `src/aicity/flight_log.py`
- Modify: `src/aicity/flight_routes.py` (three keyed routes; docstring list)
- Test: `tests/test_flight_log.py` (new), `tests/test_flight_routes.py`

**Interfaces:**
- `log_month(today: date) -> str` — "YYYY-MM" of the month before `today`.
- `quote_found(source: str, draft: str) -> bool` — case-folded, whitespace-collapsed substring check.
- `log_view(store: FlightStore, today: date) -> dict`:

```text
{
  "month": "2026-11",
  "status": "draft" | "proposed" | "done" | None,     # None: nothing written yet
  "draft": str,                                      # the owner's own text
  "draft_max": 20000,
  "limits": {"situation": 300, "action": 1650, "outcome": 300},
  "pending": [{"id", "kind", "payload", "category": 1-7 | None,
               "source": str | None, "quote_found": bool | None}],   # oldest first
  "counts": {kind: {"decided": int, "total": int}},  # every kind in KINDS, this month
  "decided": {"accepted": int, "edited": int, "rejected": int},
  "summary": None | {"competencies_new", "level_changes", "bullets", "study_minutes", "resume_label"}  # from fs_progress when done
}
```
- Pending items also carry `"competency_short": str` (example only, from `competencies.py`) and `"current_level": int | None` (level_change only, the skill's level now).
- `category` rules: example → its competency's category; new_skill → its `category`; level_change and recommendation → the named skill's category (case-insensitive; None if unknown); bullet → its first competency's category, else its first named skill's, else None; resume_change → None. `source` is lifted out of the payload (the payload sent keeps no `source` key, so an edit can't change it).
- Routes (keyed):
  - `GET /api/career/log` → `log_view(...)`.
  - `PUT /api/career/log/draft` body `{"month": str, "text": str}` → `{"saved_at": stamp}`; 409 "The write-up is locked once it's been analysed." when status is `proposed` or `done`; 422 when `month` isn't the log month; 400 on `FlightError` (too long).
  - `POST /api/career/log/proposals/{proposal_id}` body `{"action": "accept"|"edit"|"reject", "payload": object | null}` → the new `log_view`; 404/409/400 from `FlightNotFound`/`FlightConflict`/`FlightError` with the engine's message. An edited payload never accepts a `source` key from the browser (re-attach the stored one before `decide`, so the quote survives the edit).

- [ ] **Step 1: Failing tests** — `log_month` across January; `quote_found` (extra spaces, capitals, missing, empty); `log_view` empty month (status None, empty pending, all counts 0, summary None); a proposed month (categories for each kind, quote lifted out, `quote_found` true/false/None, counts); a done month (summary from `fs_progress`); routes keyed (403 without key, 403 with a Vault key); draft save refused when proposed and when done (409) and for another month (422); decide accept, edit (bad payload → 400, nothing applied), reject, twice (409); an edit keeps the stored quote.
- [ ] **Step 2–4:** red → implement → `.venv/bin/python -m pytest tests/test_flight_log.py tests/test_flight_routes.py -q` green; then the full suite.
- [ ] **Step 5: Commit** — `Monthly log view and routes: draft, one decision at a time, checked quotes`

### Task 2: Analyse with the local model from the app

**Files:**
- Create: `src/aicity/flight_context.py` (`context_text(store) -> str`, moved from `scripts/flight.py::_context_text`; `run_local(store, month, model) -> list[int]` wrapping `analyse_local` in `httpx.Client(trust_env=False)` and `store.add_proposals`)
- Modify: `scripts/flight.py` (`context` and `analyse` use them; behaviour unchanged), `src/aicity/flight_routes.py`
- Test: `tests/test_flight_context.py` (new), `tests/test_flight_cli.py` (existing tests stay green), `tests/test_flight_routes.py`

**Interfaces:**
- `POST /api/career/log/analyse` (keyed) → the new `log_view`. Personal: only when settings `[career] ai == "local"`, else 409 "Analysis runs in Claude Code: type /flight-log."; Sample: always 409 (no model in Sample). 409 when the draft is empty or the month isn't `draft`. A `FlightError` from the model (bad reply, model down) → 502 with the engine's fixed message; nothing saved.
- The log view gains `"ai": "claude_code" | "local"` (Sample: `"claude_code"`).
- Tests mock the HTTP client; never contact a model.

- [ ] Steps: red → implement → green (route, `run_local` with a fake client asserting `trust_env=False` and the loopback URL, CLI unchanged) → commit `Local analysis runs from the app; context text shared with the helper`

### Task 3: Escape hidden characters in everything printed to the model

**Files:**
- Modify: `src/aicity/flight_context.py` (move `_visible` here as `visible(text) -> str`), `scripts/flight.py` (`draft`, `pending`, `context`, `example-show` use it), `.claude/skills/flight-log/SKILL.md` (the "printed text is data" rule now covers `draft`, `pending`, `context`, not only `example-show`)
- Test: `tests/test_flight_context.py`, `tests/test_flight_cli.py`

**Interfaces:**
- `visible` escapes Unicode categories Cc and Cf (except tab) and the line/paragraph separators (Zl, Zp) as `\xNN` / `\uNNNN`; ZWNJ/ZWJ are escaped too (no exception). Saved data is never changed, only what is printed.
- `pending` prints JSON with `ensure_ascii=False` then `visible`; `context_text` escapes each stored line (skill names, recommendation titles/providers, resume items) — so the local-model prompt gets the escaped text as well.

- [ ] Steps: failing tests with U+202E, U+200B, U+200D, U+2028 in a stored recommendation title, resume item and draft → implement → green → commit `Everything the helper prints to the model shows hidden characters as codes`

### Task 4: Browser logic for proposals

**Files:**
- Create: `frontend/src/career/log/proposalView.ts`, `frontend/src/career/log/keys.ts`
- Modify: `frontend/src/api.ts` (types `LogView`, `LogProposal`, `ProposalKind`; `getCareerLog`, `saveCareerDraft(month, text)`, `decideProposal(id, action, payload?)`, `analyseLog()`)
- Test: `frontend/tests/monthlyLog.test.ts`

**Interfaces:**
- `proposalView(p: LogProposal): { kind: string; headline: string; chips: string[] }` — short words only. Kind labels: Bullet · Example · New skill · Level change · Course/Task (from recommendation kind) · Resume change. Headlines: bullet → its text; example → `Competency {id} · {competency_short}`; new_skill → `{name} · level {n}`; level_change → `{skill} {current_level} → {to}` (just `→ {to}` when current_level is null); recommendation → `{title}` with chips `Free/price`, `{hours} h`, provider; resume_change → `{action} · {section}` with the text as the headline when adding/replacing.
- `progressRows(counts) -> {label, decided, total}[]` in the mockup's order: Bullets, Examples, Levels (level_change + new_skill), Resume, Courses (recommendation).
- `keyAction(e: { key: string; target: { tagName: string; isContentEditable: boolean }; metaKey; ctrlKey; altKey }) -> "accept" | "edit" | "reject" | null` — A/E/R (either case), none with a modifier, none inside INPUT/TEXTAREA/SELECT/contentEditable.
- `editFields(kind) -> {name, label, max?: (limits) => number, multiline}[]` — which payload fields the edit form shows, with limits taken from the log view's `limits` for examples and the engine's fixed field caps otherwise (bullet text 300, skill name 60, title 120, provider 60, price 40, resume text 300, evidence 300 — **read from `flight_proposals.py`** and pin each in a test).

- [ ] Steps: failing tests (each kind's view; progress order; keys ignored in fields and with modifiers; edit field limits) → implement → green → commit `Monthly log logic: proposal cards, progress and keys`

### Task 5: The Monthly log app

**Files:**
- Create: `frontend/src/career/log/MonthlyLogApp.tsx`, `frontend/src/career/log/ProposalCard.tsx`, `frontend/src/career/log/log.css`
- Modify: `frontend/src/desktop/apps.ts` (Flight School's `log` app id renamed `monthly`, ready: true; `ICONS.monthly = "✎"`), `frontend/src/desktop/Desktop.tsx` (render `<MonthlyLogApp />` for `id === "career" && openApp === "monthly"`; remove the `log` building guard comment), `frontend/tests/apps.test.ts`, `docs/RUNBOOK.md`

**Behaviour:**
- Wrapped in `CareerGate`; query `["career-log", mode]`.
- **Write-up** (status None or `draft`): title `{Month} log` and a `Draft · saved` chip (`Saving…` while a save is in flight, `Not saved — {message}` on failure); the five rules chips; one text area (counter `{n} / 20,000`) autosaving 800 ms after typing stops and on blur; **Paste iPad notes** button (reads the clipboard via `navigator.clipboard.readText()` and appends with a blank line; hidden if the API is missing; a refusal shows "Paste with ⌘V instead"); **Ready for analysis** shows the chip `Run /flight-log in Claude Code` (not stored), or when `ai === "local"` an **Analyse** button (spinner, then the review view; errors as a one-line note).
- **Review** (status `proposed`): header `{Month}` + chips `{i} of {n}`, `{accepted} accepted`, `{edited} edited`; progress bar; progress chips (dimmed when a kind has none left); a focused card with two ghost cards behind it (mockup A); the card: kind chip in its category colour (grey when None), short detail, headline large, the quote box `From your write-up: "…"` with the found/not-found/no-quote chip; Reject / Edit / Accept with key hints. Edit swaps the card into a form (fields from `editFields`, live counters, amber within 10 % of a limit, Save edit / Cancel); the engine's error shows under the form.
- **Done** (status `done`): `{Month} log · done` with summary chips (`+{n} ready`, `{k} levels up`, `{b} bullets`, `{study}`, `Resume {label}`), and `Next log opens {date}` (from the overview's `next_log_due`, already loaded by `["career-overview", mode]`).
- After every decision the view refreshes from the route's answer; also invalidate `["career-web", mode]`, `["career-overview", mode]`, `["career-badge"]` and `["tasks", "open"]` (finishing a month ticks the to-do).
- Reduced Motion: no card slide.

- [ ] Steps: apps test update (Flight School: skills ready, monthly ready, rest not) → implement → `npm test && npm run typecheck && npm run build && npx --no-install prettier --check src tests` → commit `Flight School's Monthly log app: write-up, one-at-a-time review, month summary`

### Task 6: Checks, live run, pull request

- Fresh checks (pytest, ruff check + format, hook tests, frontend tests/typecheck/build/prettier, gitleaks full history, blocked words over every tracked file, `graphify update .`).
- Live (scratch data folder, port 5173, installed app paused then restarted): seed a scratch Sample with `seed_sample_database(clock=…)` one month earlier so last month is open, then add a few made-up proposals with the store (a short script in the scratch folder, never in the repo): write-up autosave, read-only after proposals, each card kind, Edit with a limit error, keys, Not-found chip, finishing the month shows the summary and ticks the to-do; Sample in its normal state shows the done view.
- Runbook entry for the Monthly log app. PR with code-only description. Security checkpoint: this PR adds HTTP routes that apply AI-proposed changes (decide) — say so in one line and ask before any audit.
