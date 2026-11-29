# Flight School Screens Foundation (PR 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everything Flight School's screens stand on: a third Touch ID lock (`career`), the unlock and badge routes, made-up Sample data dense enough for the skills web, the six apps registered on the desk computer (all "coming later" for now), the "Log due" belt badge and the robot monitor's count. Also the experience tracker's engine (its ring comes with the Overview in PR 2) and a helper command that shows one saved example.

**Architecture:** Copy the Opportunity Office pattern exactly: `VaultLock` instance on `app.state`, a `flight_routes.py` with an open router (unlock, badge) and a keyed router (filled by later PRs), an `X-Career-Key` header held in page memory, a `CareerGate` like `JobsGate`. Sample data is made through the real `FlightStore` proposal path so it obeys every engine rule.

**Tech Stack:** FastAPI, SQLite, React + TypeScript, TanStack Query, Swift (Touch ID helper), pytest, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-28-flight-school-screens-design.md` (Constraints, "Outside the computer", "Web routes", build order PR 1). Depends on step 0 (`2026-11-28-flight-school-engine-updates.md`) being merged.

## Global Constraints

- Career data is sensitive: every `/api/career` route except `unlock` and `badge` needs `X-Career-Key` in Personal mode (403 "Flight School is locked." without it). Sample mode needs no key.
- The badge needs no key and shows only "Log due" or nothing, plus counts (`ready`, `total`); it never fails (any settings or database problem gives `{"text": null, "ready": null, "total": 34}`).
- Any mode switch forgets the career key (as it does the Vault's and Opportunity Office's).
- Sample data is made up: generic skill names, no main-job content, no real platform or person names. Sample only; refuses a database not labelled Sample.
- Flight School stays "under construction" on the belt and out of Belt XP in this PR (`BUILT` and `EARNING_BUILDINGS` unchanged); both switch on in PR 5 when the building is finished.
- The Touch ID helper needs rebuilding for this PR; `scripts/app.py update` already does that. The runbook says what to run in a development folder.
- The experience tracker's dates live only in the private settings. Tracked files use made-up dates, and Sample mode never reads the settings' date.
- The experience tracker is shown nowhere in this PR and never in the no-key badge.
- No new dependencies.

## Review Focus

- The badge in Personal mode before step 0's migration has run, or with no `[career]` section: `{"text": null, ...}`, never a 500. Pinned in Task 2.
- "Log due" from the reminder day only: on the 1st before the reminder day setting (e.g. `reminder_day = 3`), not due; from the 3rd, due until last month is done. Pinned in Task 2.
- A Vault or Opportunity Office key never opens Flight School (and vice versa). Pinned in Task 1.
- Opening Flight School's computer in Personal mode with an old helper (no `career` operation) shows a clear "Touch ID didn't confirm" lock message, not a crash. Pinned in Task 1 (helper returns 1 → DECLINED).
- An older Sample database (made before this PR) gets the Flight School data on next start, once. Pinned in Task 3.
- Sample's progress checks show growth (not +0 every month) now that examples start as drafts. Pinned in Task 3.
- A Personal start date never appears in a Sample response; a start date in the future reads 0, never negative. Pinned in Task 5.

---

### Task 1: The `career` Touch ID lock

**Files:**
- Modify: `helpers/confirm_owner.swift` (reasons map, comment line 15)
- Modify: `src/aicity/main.py` (create `app.state.career_lock`; forget it in `change_mode`)
- Modify: `src/aicity/vault_lock.py` (docstring: three buildings)
- Test: `tests/test_vault_lock.py`

**Interfaces:**
- Produces: `app.state.career_lock: VaultLock` (place `"Flight School"`, real prompt via `ask_owner(operation="career")`).

- [ ] **Step 1: Write the failing tests**

```python
def test_career_refusal_names_flight_school():
    with pytest.raises(SwitchRefused, match="Flight School stays locked"):
        VaultLock(lambda: OwnerCheck.DECLINED, place="Flight School").unlock()


def test_career_key_is_its_own(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    app = create_app(dev=False, ask=confirmed)
    career = app.state.career_lock.unlock()
    vault = app.state.vault_lock.unlock()
    jobs = app.state.jobs_lock.unlock()
    assert not app.state.career_lock.allows(vault)
    assert not app.state.career_lock.allows(jobs)
    assert not app.state.vault_lock.allows(career)


def test_switching_mode_shuts_the_career_lock(tmp_path, monkeypatch):
    # same shape as test_switching_mode_shuts_the_jobs_lock
    ...
    assert not app.state.career_lock.allows(key)
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest tests/test_vault_lock.py -q` — Expected: FAIL (no attribute career_lock).

- [ ] **Step 3: Implement**

`main.py`: `career_ask = (lambda: ask_owner(operation="career")) if ask is ask_owner else ask`; `app.state.career_lock = VaultLock(career_ask, place="Flight School")`; add `request.app.state.career_lock.forget()` beside the other two in `change_mode` (update its comment). Swift: add `"career": "open Flight School in the Asteroid Belt"`.

- [ ] **Step 4: Run the tests** — `.venv/bin/python -m pytest tests/test_vault_lock.py tests/test_mode*.py -q` — Expected: PASS. Then `.venv/bin/python scripts/build_touch_id_helper.py` compiles cleanly.

- [ ] **Step 5: Commit** — `git commit -m "Flight School gets its own Touch ID lock"`

---

### Task 2: `flight_routes.py`: unlock and badge

**Files:**
- Create: `src/aicity/flight_routes.py`
- Modify: `src/aicity/flight_reminder.py` (add `log_due`)
- Modify: `src/aicity/main.py` (`flight_routes.register(app)`)
- Test: `tests/test_flight_routes.py` (new; fixtures copied from `tests/test_jobs_routes.py`), `tests/test_flight_reminder.py`

**Interfaces:**
- Consumes: `app.state.career_lock` (Task 1); `FlightStore.coverage()`; `CareerSettings.reminder_day`.
- Produces:
  - `log_due(conn: sqlite3.Connection, today: date, reminder_day: int) -> bool` in `flight_reminder.py`: True when `today.day >= reminder_day` and last month's `fs_months` row is missing or not `done`.
  - `KEY_HEADER = "X-Career-Key"`; `router = APIRouter(prefix="/api/career", dependencies=[Depends(_require_key)])` (empty for now, later PRs add to it) and `open_router` with:
    - `POST /api/career/unlock` → `{"key": str | None}` (None in Sample mode).
    - `GET /api/career/badge` → `{"text": "Log due" | None, "ready": int | None, "total": 34}`.
  - `_open(request) -> Iterator[FlightStore]` context manager (opens this request's mode database, closes it), reused by later PRs. Sample mode uses `reminder_day = 1`.

- [ ] **Step 1: Write the failing tests**

```python
@pytest.mark.parametrize("today, reminder_day, last_status, due", [
    (date(2026, 12, 1), 1, None, True),
    (date(2026, 12, 2), 3, None, False),
    (date(2026, 12, 3), 3, "proposed", True),
    (date(2026, 12, 9), 1, "done", False),
])
def test_log_due(conn, today, reminder_day, last_status, due): ...

def test_badge_needs_no_key_and_shows_counts(personal_client): 
    assert personal_client.get("/api/career/badge").json() == {"text": "Log due", "ready": 0, "total": 34}

def test_badge_never_fails(personal_client, monkeypatch):
    # settings file broken -> {"text": None, "ready": None, "total": 34}

def test_unlock_in_sample_mode_returns_no_key(sample_client): ...
def test_unlock_in_personal_mode_returns_a_key(personal_client): ...
def test_keyed_router_refuses_without_the_key(personal_client):
    # register a temporary GET on flight_routes.router in the test app (Task 5 replaces it
    # with the real experience route); 403 without key,
    # 200 with the key from unlock, 403 with a Vault key
```

- [ ] **Step 2: Run them to see them fail** — `.venv/bin/python -m pytest tests/test_flight_routes.py tests/test_flight_reminder.py -q` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

Module docstring lists the routes and the lock rule in the style of `jobs_routes.py`. `_require_key` copies `jobs_routes._require_key` with `career_lock` and "Flight School is locked.". The badge catches `SettingsError`, `OSError` and `sqlite3.Error`. `register(app)` includes both routers (match `jobs_routes.register`). Badge "today" is `request.app.state.clock().astimezone().date()`.

- [ ] **Step 4: Run the tests** — same command — Expected: PASS.

- [ ] **Step 5: Commit** — `git commit -m "Flight School routes: unlock and a counts-only badge"`

---

### Task 3: Sample Flight School data

**Files:**
- Modify: `src/aicity/sample_data.py` (`FLIGHT_SEEDED_KEY = "sample_flight_seeded"`, `seed_flight`, call it in `seed_sample_database` before `seed_xp`)
- Test: `tests/test_sample_data.py`

**Interfaces:**
- Produces: `seed_flight(conn: sqlite3.Connection, now: datetime) -> bool` (True if it seeded now; refuses a non-Sample database with `DatabaseError`).

Content (all invented, built through `FlightStore.add_proposals` + `decide("accept")` month by month with a `_StepClock`, so months finish and progress checks are saved):
- Six done months, the six before `now`'s month; each 3–6 bullets linked to skills, the first month introducing most skills via `new_skill`.
- 24–30 skills across all 7 categories, levels 1–5 (at least one of each level), names generic (reuse the mockup's list: Python, MATLAB, Data analysis, Statistics, Technical writing, Presenting, Scheduling, Cost estimating, Teamwork, Ethics, Self-review…), `related` links between some.
- Level changes in at least three months (so growth shows), three in the latest month.
- 14–18 examples; 10–13 marked ready with `set_example_status` (distinct competencies), the rest drafts. Mark them ready inside the month loop, before that month's last decision, so each progress check counts them; at least three months end with `competencies_new > 0`.
- 6–10 recommendations (mix of course and task, free and paid, some with `hours`).
- Study entries in the latest two months; weekly target left at 0.
- The current month's draft left empty.

- [ ] **Step 1: Write the failing tests**

```python
def test_sample_flight_school_is_dense_enough_for_the_web(sample_conn_after_seed):
    store = FlightStore(conn, TaskStore(conn, stale_after_days=7))
    skills = store.skills()
    assert 24 <= len(skills) <= 30
    assert {s["category"] for s in skills} == set(range(1, 8))
    assert {s["level"] for s in skills} == {1, 2, 3, 4, 5}
    ready, total = store.coverage()
    assert 10 <= ready <= 13 and total == 34
    assert any(e["status"] == "draft" for e in store.examples())
    assert conn.execute("SELECT count(*) FROM fs_months WHERE status = 'done'").fetchone()[0] == 6
    assert conn.execute("SELECT count(*) FROM fs_bullets").fetchone()[0] >= 18
    assert any(r["hours"] for r in store.recommendations())
    grew = conn.execute("SELECT count(*) FROM fs_progress WHERE competencies_new > 0").fetchone()[0]
    assert grew >= 3

def test_sample_flight_school_is_seeded_once(): ...
def test_an_older_sample_database_gets_flight_school_too(): ...
def test_seed_flight_refuses_the_personal_database(): ...
def test_sample_flight_school_uses_only_invented_text():
    # every bullet, example and skill name is in the module's own sample lists
```

- [ ] **Step 2: Run them to see them fail** — `.venv/bin/python -m pytest tests/test_sample_data.py -q` — Expected: FAIL.

- [ ] **Step 3: Implement** `seed_flight` as described (data as module-level tuples next to the function; one transaction per month is fine since `FlightStore` manages its own).

- [ ] **Step 4: Run the tests** — `.venv/bin/python -m pytest tests/test_sample_data.py tests/test_xp.py -q` — Expected: PASS (XP for career isn't earning yet, so `seed_xp` is unaffected).

- [ ] **Step 5: Commit** — `git commit -m "Sample mode gets six months of made-up Flight School logs"`

---

### Task 4: Frontend: key, gate, apps, badge and monitor

**Files:**
- Modify: `frontend/src/api.ts` (career key block after the jobs block)
- Create: `frontend/src/career/CareerGate.tsx`
- Modify: `frontend/src/desktop/apps.ts` (Flight School's six apps)
- Modify: `frontend/src/belt/Labels.tsx` (career badge)
- Modify: `frontend/src/interior/useLiveStat.ts`, `frontend/src/interior/liveStat.ts` (career count)
- Test: `frontend/tests/apps.test.ts`, `frontend/tests/liveStat.test.ts`

**Interfaces:**
- Consumes: Task 2's routes.
- Produces (in `api.ts`): `unlockCareer(): Promise<void>`, `hasCareerKey(): boolean`, `onCareerLocked(listener: () => void): () => void`, internal `career<T>(method, path, body?)` sending `X-Career-Key` and clearing the key on 403, `getCareerBadge(): Promise<{ text: string | null; ready: number | null; total: number }>` (query key `["career-badge"]`).
- `CareerGate({ children })`: same behaviour as `JobsGate`, `place="Flight School"`, `unlock={unlockCareer}`.
- `appsFor("career")` returns, in order: `skills` "Skills", `log` "Monthly log", `competencies` "Competencies", `archive` "Archive", `resume` "Resume", `study` "Study", all `ready: false` (later PRs flip each).
- `liveStat("career", { careerBadge })` where `careerBadge?: { text: string | null; ready: number | null; total: number }`: headline is the text if set ("Log due"), else `"{ready} / {total} ready"`; `gauge = ready / total`; style `"ring"`; null when not loaded or `ready` is null.

- [ ] **Step 1: Write the failing tests**

```ts
test("Flight School lists its six apps, Skills first, none ready yet", () => {
  assert.deepEqual(appsFor("career").map((a) => [a.id, a.ready]), [
    ["skills", false], ["log", false], ["competencies", false],
    ["archive", false], ["resume", false], ["study", false],
  ]);
});
test("Flight School: log due first, else ready count with a gauge", () => {
  assert.equal(liveStat("career", { careerBadge: { text: "Log due", ready: 3, total: 34 } })?.headline, "Log due");
  assert.deepEqual(liveStat("career", { careerBadge: { text: null, ready: 17, total: 34 } }),
    { headline: "17 / 34 ready", gauge: 0.5, style: "ring" });
  assert.equal(liveStat("career", { careerBadge: { text: null, ready: null, total: 34 } }), null);
});
```

Update the existing "every other building shows one under-construction app" test to exclude `career`.

- [ ] **Step 2: Run them to see them fail** — `cd frontend && npm test` — Expected: FAIL.

- [ ] **Step 3: Implement.** In `Labels.tsx` add a `career` query (`refetchInterval: 60_000`, `retry: false`) and `career: careerBadge.data?.text ?? null` in `badges`. In `useLiveStat` add the same query with `enabled: id === "career"`. `apps.ts`: update its header comment.

- [ ] **Step 4: Run all frontend checks** — `cd frontend && npm test && npm run typecheck && npm run build && npx --no-install prettier --check src tests` (skip prettier, and say so, if it isn't installed locally; never download it) — Expected: all pass.

- [ ] **Step 5: Commit** — `git commit -m "Flight School's desk lists its apps; belt badge and monitor count"`

---

### Task 5: Experience tracker (engine only)

**Files:**
- Create: `src/aicity/experience.py`
- Modify: `src/aicity/career_settings.py` (three optional keys), `settings.example.toml` (commented, made-up date), `src/aicity/flight_routes.py` (one keyed route), `scripts/flight.py` (`experience` command)
- Test: `tests/test_experience.py` (new), `tests/test_career_settings.py` (or where `parse_career` is tested), `tests/test_flight_routes.py`, `tests/test_flight_cli.py`

**Interfaces:**
- `CareerSettings` gains `experience_start: date | None` (a TOML date, default None; text or a date-time is refused), `experience_months: int` (1 to 120, default 24; the target) and `experience_paused_months: int` (0 to 600, default 0; whole months to take out for gaps). Check exact types (`type(v) is date`, `type(v) is int`): TOML date-times are a subclass of `date`, and `True` is an `int`. Errors name the key as `career.<key>`.
- `months_between(start: date, today: date) -> int`: whole months completed, never negative. A month is complete on the start's own day number, or on the last day of a month that has no such day; every month is measured from the original start day, never from an earlier shortened one.
- `progress(start: date | None, today: date, target: int, paused: int) -> dict` → `{"months": int | None, "target": int}`; months = max(0, months_between - paused), `None` when there is no start. Not capped at the target (capping is for the screen).
- `sample_start(today: date) -> date`: the first day of the month six months before `today`'s month (invented).
- `GET /api/career/experience` on the **keyed** router → `progress(...)`. Sample mode uses `sample_start`, target 24, paused 0, and does not read the settings' dates. Unreadable settings in Personal mode → 500 is not acceptable: answer `{"months": null, "target": 24}`.
- `flight.py experience` (read-only) prints `"{months} of {target} months"`, or `"No start date set: add experience_start under [career] in the settings file."`. It never prints the date.

- [ ] **Step 1: Failing tests**

```python
@pytest.mark.parametrize(
    "start, today, months",
    [
        (date(2020, 3, 10), date(2020, 4, 9), 0),
        (date(2020, 3, 10), date(2020, 4, 10), 1),
        (date(2020, 1, 31), date(2020, 2, 29), 1),
        (date(2021, 1, 31), date(2021, 2, 27), 0),
        (date(2021, 1, 31), date(2021, 2, 28), 1),
        (date(2021, 1, 31), date(2021, 3, 30), 1),
        (date(2021, 1, 31), date(2021, 3, 31), 2),
        (date(2020, 3, 10), date(2022, 3, 10), 24),
        (date(2020, 3, 10), date(2023, 3, 10), 36),
        (date(2030, 1, 1), date(2020, 1, 1), 0),
    ],
)
def test_months_between(start, today, months):
    assert months_between(start, today) == months


def test_progress_takes_out_paused_months_and_never_goes_negative():
    assert progress(date(2020, 3, 10), date(2020, 9, 10), 24, 2) == {"months": 4, "target": 24}
    assert progress(date(2020, 3, 10), date(2020, 4, 10), 24, 5) == {"months": 0, "target": 24}
    assert progress(None, date(2020, 4, 10), 24, 0) == {"months": None, "target": 24}
```

Also: settings accept the three keys and refuse `experience_start = "2020-03-10"`, a date-time, `experience_months = 0` and a negative pause, each naming the key; the route is 403 without the key in Personal mode and answers with it; in Sample mode (with a fixed clock) it answers 6 months of 24 even when the settings hold a different start date; the badge response has no `months` key; the command prints months only and never the date.

- [ ] **Step 2: See them fail.** - [ ] **Step 3: Implement.** - [ ] **Step 4:** `.venv/bin/python -m pytest -q`. - [ ] **Step 5: Commit** — `git commit -m "Experience tracker: months toward a target, behind Flight School's lock"`

Use this real route as the keyed-router test target in Task 2's test file instead of a throwaway route.

---

### Task 6: Show one saved example

**Files:**
- Modify: `scripts/flight.py` (`example-show ID`), `.claude/skills/flight-log/SKILL.md` (step 8), `docs/RUNBOOK.md` (the examples entry)
- Test: `tests/test_flight_cli.py`, `tests/test_claude_settings.py`

**Interfaces:**
- `flight.py example-show ID` (read-only) prints a first line `"{id} {competency_id} {status} {month or '-'}"`, then `Situation:`, `Action:` and `Outcome:` each followed by that saved text. Only that one example. Unknown id → exit 2, `"No example with that id."`.
- `examples` still prints lengths only.
- SKILL.md: run it only when the owner asks to see that example (or before marking it ready or editing it, if its text isn't in the session). Replace the lines that say no command prints saved text and the "ask him for all three parts" fallback: read it with `example-show`, never reconstruct it.
- It is not in the approval list; add it to the settings test's not-asking commands.

- [ ] **Step 1: Failing tests** (exact output for one of two saved examples, the other's text absent; unknown id; the settings case). - [ ] **Steps 2–4.** - [ ] **Step 5: Commit** — `git commit -m "Flight helper shows one saved example on request"`

---

### Task 7: Runbook, full checks, live run and pull request

**Files:**
- Modify: `docs/RUNBOOK.md` (section 2, after the Touch ID helper line: "Flight School's lock needs the current helper: `scripts/app.py update` rebuilds it; in a development folder run `scripts/build_touch_id_helper.py`." Also the optional `[career]` experience keys.)

- [ ] **Step 1: Fresh checks** — clear `__pycache__` and `.pytest_cache`; `.venv/bin/python -m pytest -q`; `ruff check . && ruff format --check src scripts tests` plus the docs this branch changed (two older plan files on main already fail a repo-wide format check); hook tests; `cd frontend && npm test && npm run typecheck && npm run build`; gitleaks over the full history; blocked words over every tracked file (scratch script, file names only). Expected: all clean.

- [ ] **Step 2: Live run (Sample mode, throwaway server on 127.0.0.1:5173 only)** — set `AICITY_DATA_DIR` to a new scratch folder first (never the real data folder), and tell the owner before `scripts/app.py stop`; run `scripts/app.py start` afterwards. Then open Flight School's computer: six apps listed, each "coming later"; belt label shows no badge in Sample (last month done) or "Log due" when the Sample's latest month is left open by a test toggle; robot monitor reads "N / 34 ready". Screenshot for the scorecard.

- [ ] **Step 3: Push and open the pull request** (code-only description). After merge: `scripts/app.py update` (it rebuilds the helper), quit and reopen. Security checkpoint due (a new lock and routes): say so in one line and ask the owner to check his usage limit before any audit.
