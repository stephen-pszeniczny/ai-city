# Flight School Skills Web and Overview (PR 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Flight School's computer opens on a working Skills app: the realistic 3D skills web from the approved v4 mockup, built from real (or Sample) data, with hover lighting, click panels, the "Next" competency, the Overview panel with the experience ring, and Send to to-dos.

**Architecture:** The server assembles the whole web as one keyed JSON graph (`flight_web.py`, ids, kinds, levels, months and skill names only, never bullet or example text) plus an overview route. The browser turns it into a seeded force layout (pure TypeScript, unit-tested) and draws it in a second React Three Fiber `<Canvas>` inside the Skills app window, with the mockup's glow shader and three's own bloom passes. Labels are DOM elements moved through refs each frame.

**Tech Stack:** FastAPI, SQLite, React 19 + TypeScript, TanStack Query, three 0.187 (`three/examples/jsm` post-processing), @react-three/fiber 9, @react-three/drei 10 (`OrbitControls`, already installed), pytest, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-28-flight-school-screens-design.md`, sections "The skills web", "Experience tracker" (ring), "Web routes", build order PR 2. Visual reference: `docs/superpowers/mockups/2026-11-28-flight-school/skills-web-v4.html`. The builder reproduces it, not reinterprets it: shader code, layout constants, hover values and bloom settings start as the mockup's. Depends on PR #48 (merged).

**Execution method (owner, 2026-11-29):** mixed. Tasks 1–4 subagent-driven (fresh implementer + reviewer per task); Tasks 5–6 native (the session builds them itself); Task 7 native; one whole-branch review at the end.

**Execution note (graphify):** before exploring code, run `graphify query "<question>"` first (CLAUDE.md); put that rule in every subagent prompt. After code changes, `graphify update .`.

## Global Constraints

- Every new `/api/career` route goes on the keyed `router` in `flight_routes.py` (403 "Flight School is locked." without `X-Career-Key` in Personal mode). Sample mode needs no key and never reads the private settings' dates.
- The web graph never carries bullet text, example text, level-event evidence or recommendation URLs. Skill names, competency names (public regulator names), recommendation title/provider/price/hours, month strings and counts only.
- No new dependencies. Bloom from `three/examples/jsm/postprocessing/` (`EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass`); no `@react-three/postprocessing`.
- Category colours (hues fixed, spec): 1 `#2fa8ff`, 2 `#19f0d2`, 3 `#ffc21a`, 4 `#9d5cff`, 5 `#ff5a3c`, 6 `#4cc93a`, 7 `#e23cf2`; orbs lerp 22 % toward white, links 25 %.
- Skill size `4 + 6 × level`. Idle brightness 0.4. Bloom start: strength 0.7, radius 0.45, threshold 0.3. Next breath 0.25 → 1.0 over 5 s.
- Pure modules under `frontend/src/career/web/` (`graph.ts`, `layout.ts`, `hover.ts`, `fit.ts`, `seen.ts`, `colours.ts`) import no React, DOM, `OrbitControls` or WebGL code, so `node --test` loads them.
- The layout is seeded from the data (same graph → same positions on every open).
- Label positions and per-frame attribute updates happen in `useFrame` through refs and typed arrays, never React state per frame.
- Reduced Motion: no drift, no particles, no build-in, no camera easing (jump), no swell animation (new size at once).
- Text on screen: short labels, numbers and chips only (spec section 7). No paragraphs.
- Flight School stays "under construction" on the belt and out of Belt XP (`BUILT`, `EARNING_BUILDINGS` unchanged until PR 5).
- Sample data is invented: generic skill names, nothing from the owner's real data or main job.
- Never edit applied migrations (019 is newest). This PR needs no migration.

## Review Focus

- **Personal mode right after merge (no finished log, no skills):** 7 hubs, Overview and 34 dashed rings draw; HUD shows `0 / 34`, `0` grew with no month caption, `0` skills; Next is still chosen (1.1 by list order); Overview rows show "—" where nothing exists; ring shows "No start date" when unset. Pinned in Tasks 1, 2 and 6.
- **All 34 ready:** `next` is null, the Next bar and breathing orb are absent, nothing crashes. Pinned in Task 1 and Task 6.
- **Send to to-dos twice (or on a sent recommendation):** second call answers 409 and the panel shows "Already in to-dos", never an error page; the to-do list and web refetch after success. Pinned in Tasks 2 and 6.
- **Mode round trip Personal → Sample → Personal:** the Skills app returns to the Touch ID lock (CareerGate) and never shows Sample's web under Personal or the reverse (query keys include the mode). Pinned in Task 6 (test) and Task 7 (live).
- **Opening and closing Skills 20+ times:** no "Too many active WebGL contexts" warning, frame rate unchanged. Checked live in Task 7.
- **A bullet naming a skill in different capitals, or a skill that no longer matches:** matched case-insensitively; unmatched names are not drawn and never crash. Pinned in Task 1.
- **Reloading after a level-up swell played:** it does not play again for the same log month in the same mode. Pinned in Task 5.

---

### Task 1: The web graph (server)

**Files:**
- Create: `src/aicity/flight_web.py`
- Test: `tests/test_flight_web.py`

**Interfaces:**
- Consumes: tables from migrations 016, 017, 019; `COMPETENCIES`, `CATEGORIES` from `competencies.py`.
- Produces: `web_graph(conn: sqlite3.Connection) -> dict` with exactly this shape:

```python
{
  "latest_month": "2026-10" | None,   # fs_months status 'done', newest done_at (rowid breaks ties)
  "nodes": [
    {"id": "o", "kind": "overview"},
    {"id": "h1", "kind": "hub", "category": 1, "name": CATEGORIES[1]},            # 7
    {"id": "c1.1", "kind": "competency", "category": 1, "name": "...",              # 34, COMPETENCIES order
     "status": "ready" | "draft" | "none", "next": bool},
    {"id": "s7", "kind": "skill", "category": 3, "name": "Python", "level": 4,
     "grew": bool, "new": bool, "evidence": int, "fresh": int, "supports": int,
     "top_rec": Rec | None},
    {"id": "b12-7", "kind": "evidence", "evidence": "bullet" | "example" | "course" | "task",
     "month": "2026-10" | None, "fresh": bool, "anchor": "s7" | "c1.1"},
  ],
  "links": [{"a": "s7", "b": "c1.1", "strength": 0.5}],
  "next": {"competency": "3.4", "name": "...", "rec": Rec | None} | None,
  "stats": {"ready": int, "total": 34, "grew": int, "skills": int},
}
# Rec = {"id", "kind", "title", "provider", "free", "price", "hours"}
```

Rules (pinned decisions):
- Competency `status`: "ready" if it has a ready example, else "draft" if it has any example, else "none".
- `latest_month` is by `done_at`, not the highest month string. Level events belong to the month of their proposal (`fs_level_events.proposal_id → fs_proposals.month`, as `_finish_if_done` does); events without a proposal belong to no month.
- `grew`: a level event in `latest_month` with `from_level` not null and `to_level > from_level`. `new`: the skill's first event (`from_level` null) is in `latest_month`. `stats.grew` counts skills with `grew` (new skills don't count).
- Evidence nodes: one per (bullet, matched skill) pair, id `b{bullet}-{skill}`, anchor that skill; names in `links_json["skills"]` match `fs_skills.name` case-insensitively, unmatched names and bullets with no match are skipped. One per example, id `e{id}`, anchor its competency, `evidence: "example"`. One per recommendation with status `open`, `sent` or `done` (never `dismissed`), id `r{id}`, anchor its skill, `evidence` = its kind.
- Evidence `month`: the bullet's and example's own month; recommendations have `month: None`. `fresh`: month == `latest_month`; a recommendation is fresh when its `created_at` is after the previous done month's `done_at` (or any time, if `latest_month` is the only done month) and not after `latest_month`'s `done_at`.
- Skill counts: `evidence` = evidence nodes anchored to it; `fresh` = those fresh; `supports` = distinct competencies in its `fs_skill_links`. `top_rec` = its newest open recommendation (highest id), else None.
- Links: `o`↔each hub strength 0 (drawn, no physics); competency↔its hub 0.9; skill↔its hub 0.35; skill↔competency and skill↔skill from `fs_skill_links` with the stored strength (skill pairs de-duplicated unordered, keeping the highest strength); evidence↔anchor 0.8.
- Next: among competencies not "ready", the one with the most distinct skills linked to it in `fs_skill_links`; ties go to a competency linked to the skill of the newest open recommendation (highest id); then position in `COMPETENCIES` (never string order: "1.10" must not sort before "1.2"). `next.rec` is the newest open recommendation whose skill links to that competency, else None. None when all 34 are ready. The chosen node has `"next": true`.

- [ ] **Step 1: Write the failing tests** (build rows with `FlightStore.add_proposals` + `decide`, as `tests/test_flight_store.py` does)

```python
def test_empty_database_still_has_the_frame(conn):
    g = web_graph(conn)
    kinds = Counter(n["kind"] for n in g["nodes"])
    assert kinds == {"overview": 1, "hub": 7, "competency": 34}
    assert g["latest_month"] is None
    assert g["stats"] == {"ready": 0, "total": 34, "grew": 0, "skills": 0}
    assert g["next"]["competency"] == COMPETENCIES[0].id

def test_next_prefers_most_linked_skills_then_list_order(conn): ...
def test_next_tie_goes_to_the_newest_open_recommendations_skill(conn): ...
def test_next_tie_uses_list_position_not_string_order(conn):
    # make 1.10 and 1.2 tie with no recommendations: 1.2 wins
def test_no_next_when_all_34_are_ready(conn):
    assert web_graph(conn)["next"] is None
    assert not any(n.get("next") for n in web_graph(conn)["nodes"])
def test_latest_month_is_the_last_finished_not_the_highest(conn):
    # finish 2026-10, then a late 2026-09: latest_month == "2026-09"
def test_grew_and_new_count_only_the_latest_month(conn): ...
def test_bullet_draws_one_point_per_matched_skill_case_insensitive(conn):
    # links_json skills ["python", "Nowhere"] with skill "Python": one node b{id}-{sid}
def test_dismissed_recommendations_are_not_drawn(conn): ...
def test_competency_status_ready_draft_none(conn): ...
def test_graph_never_contains_stored_text(conn):
    body = json.dumps(web_graph(conn))
    for text in [*bullet_texts, *example_parts, *evidence_texts, *urls]:
        assert text not in body
def test_skill_pairs_are_deduplicated(conn): ...
```

- [ ] **Step 2: Run them to see them fail** — `.venv/bin/python -m pytest tests/test_flight_web.py -q` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement `web_graph`** with plain SQL reads (a handful of queries, assembled in Python). Module docstring states the "never stored text" rule.
- [ ] **Step 4: Run** — same command — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Flight School web graph: nodes, links and the next competency, no stored text"`

---

### Task 2: Overview numbers and the three routes

**Files:**
- Modify: `src/aicity/flight_web.py` (add `overview`)
- Modify: `src/aicity/flight_routes.py` (routes; docstring list; factor the experience lookup into `_experience(request, today) -> dict` used by both routes)
- Test: `tests/test_flight_web.py`, `tests/test_flight_routes.py`

**Interfaces:**
- Produces: `overview(conn: sqlite3.Connection, today: date, reminder_day: int) -> dict`:

```python
{
  "ready": int, "total": 34, "skills": int,
  "levels_this_year": int,        # sum(to - from) of events with from_level not null whose proposal month starts with today's year
  "months_logged": int,           # fs_months done
  "last_month": "2026-10" | None, # same as web_graph's latest_month
  "next_log_due": "2026-12-01",   # see below
  "study_minutes": int,           # fs_study in today's calendar month
  "resume_label": str | None,     # newest fs_resume_versions label
  "strongest": {"category": int, "ready": int, "total": int} | None,
  "thinnest":  {"category": int, "ready": int, "total": int},
}
```
- `next_log_due`: if last month (the month before `today`) isn't done, `today`'s month on `reminder_day`; else next month on `reminder_day` (1–28, so always a real date). It may be in the past (then the screen says "Due now").
- strongest/thinnest by ready ÷ total in the category; ties to the lower category number. `strongest` is None when no category has any ready.
- Routes (keyed):
  - `GET /api/career/web` → `web_graph(...)`.
  - `GET /api/career/overview` → `overview(...) | {"experience": _experience(...)}`. Sample: `reminder_day = 1`. Personal: `career.reminder_day`; no `[career]` section or unreadable settings → reminder day 1 (never 500).
  - `POST /api/career/recommendations/{rec_id}/send` → `{"task_id": int}`; `FlightNotFound` → 404, `FlightConflict` → 409, with the store's message as `detail`.

- [ ] **Step 1: Write the failing tests**

```python
def test_overview_empty(conn):
    o = overview(conn, date(2026, 12, 2), 1)
    assert o["last_month"] is None and o["strongest"] is None and o["resume_label"] is None
    assert o["next_log_due"] == "2026-12-01"
def test_next_log_due_moves_on_when_last_month_is_done(conn): ...  # -> "2027-01-03" with reminder_day 3
def test_strongest_and_thinnest_ties_go_to_the_lower_category(conn): ...
def test_levels_this_year_counts_only_rises_from_this_years_months(conn): ...

def test_web_and_overview_are_keyed(personal_client): ...       # 403 without, 200 with career key, 403 with vault key
def test_overview_in_sample_never_reads_the_private_start(sample_client, settings_with_start): ...
def test_overview_survives_broken_settings(personal_client, broken_settings): ...  # 200
def test_send_twice_is_409(sample_client):
    rid = an open recommendation id
    assert sample_client.post(f"/api/career/recommendations/{rid}/send").status_code == 200
    assert sample_client.post(f"/api/career/recommendations/{rid}/send").status_code == 409
def test_send_unknown_is_404(sample_client): ...
```

- [ ] **Step 2: See them fail** — `.venv/bin/python -m pytest tests/test_flight_web.py tests/test_flight_routes.py -q`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — same command, then `.venv/bin/python -m pytest -q` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Flight School routes: web graph, overview and send to to-dos"`

---

### Task 3: Denser Sample web

Today's Sample draws about 115 points (27 skills, 23 bullets naming 38 skill pairs, 16 examples, 8 recommendations); the v4 mockup about 410. Top it up so Sample looks like a year of use.

**Files:**
- Modify: `src/aicity/sample_data.py` (`FLIGHT_EVIDENCE_SEEDED_KEY = "sample_flight_evidence_seeded"`, `seed_flight_evidence`, called right after `seed_flight` in `seed_sample_database`)
- Test: `tests/test_sample_data.py`

**Interfaces:**
- Produces: `seed_flight_evidence(conn: sqlite3.Connection, now: datetime) -> bool`. Inserts extra `fs_bullets` rows straight into the six done months (`proposal_id` NULL; Sample only, refuses a non-Sample database with `DatabaseError` like `seed_flight`), runs once (meta key), and also runs on an older Sample database that already has Flight School data. Bullet texts come from a new module-level tuple of invented generic lines; each names 1–3 existing Sample skills. It touches nothing else (no progress checks, XP or levels).
- Target after both seeds: 60–75 bullets, at least 120 (bullet, skill) pairs, every skill with at least 2 pairs, the latest month with at least 10.

- [ ] **Step 1: Failing tests**

```python
def test_sample_web_is_dense(sample_conn_after_seed):
    g = web_graph(conn)
    evidence = [n for n in g["nodes"] if n["kind"] == "evidence"]
    assert len(evidence) >= 150
    assert all(n["evidence"] >= 2 for n in g["nodes"] if n["kind"] == "skill")
    assert sum(n["fresh"] for n in evidence) >= 10
def test_an_older_sample_database_gets_the_extra_evidence_once(): ...
def test_seed_flight_evidence_refuses_the_personal_database(): ...
def test_extra_bullets_use_only_invented_text(): ...
```
Existing PR 1 tests (`test_sample_flight_school_is_dense_enough_for_the_web` etc.) must still pass unchanged.

- [ ] **Steps 2–4:** `.venv/bin/python -m pytest tests/test_sample_data.py tests/test_xp.py -q`.
- [ ] **Step 5: Commit** — `git commit -m "Sample Flight School gets a year's worth of made-up evidence"`

---

### Task 4: Pure web logic (browser)

**Files:**
- Create: `frontend/src/career/web/colours.ts`, `graph.ts`, `layout.ts`, `hover.ts`, `fit.ts`, `seen.ts`
- Modify: `frontend/src/api.ts` (types and getters)
- Test: `frontend/tests/skillsWeb.test.ts`

**Interfaces:**
- `api.ts`: types `WebGraph`, `WebNode`, `WebLink`, `WebRec`, `CareerOverview` mirroring Tasks 1–2 exactly; `getCareerWeb(): Promise<WebGraph>` (`career("GET", "/web")`), `getCareerOverview(): Promise<CareerOverview>`, `sendRecommendation(id: number): Promise<{ task_id: number }>`. Drop the "Exported until the first one exists" comment on `career`.
- `colours.ts`: `CATEGORY_COLOURS: Record<1..7, string>` (Global Constraints), `CATEGORY_SHORT` names for the legend (mockup's short names), `orbColour(category)`, `linkColour(category)` (22 % / 25 % toward white; Overview white; still-to-do competency `#5a6376`; Next white).
- `graph.ts`: `buildScene(g: WebGraph): Scene` where `Scene = { nodes: SceneNode[]; links: {a: number; b: number; s: number}[]; adj: number[][]; crossOf: Set<number>[] }` and `SceneNode = { id; kind: "overview"|"hub"|"competency"|"skill"|"evidence"; category: number /* -1 for overview */; size; shade: number /* shader kind code: 0 overview/hub, 1 competency ready/draft, 1.5 to-do, 1.8 next, 2 skill, 3 evidence */; born: number; colour: [r,g,b]; label: string | null; src: WebNode }`. Sizes: overview 22, hub 26, competency ready 7 / other 5.5, next 16, skill `4 + 6 * level`, evidence example 3.6 / other 2.6. Evidence colour: anchor colour lerped 45 % to white, ×1.15 fresh / ×0.75 otherwise. `born`: hubs and competencies `0–0.25`, skills `0.3–0.6`, evidence `0.6 + monthRank * 0.22 (+ jitter 0–0.2)` where monthRank orders the graph's distinct evidence months oldest first, with the latest month last and month-less recommendations at the latest month's rank if fresh, else at rank 0; the build-in finishes in about 3 s. Jitter from the same seeded random as the layout. `crossOf[c]` = non-evidence nodes in other categories linked to category `c` (mockup logic).
- `layout.ts`: `seedFrom(g: WebGraph): number` (a hash of the sorted node ids) and `layout(scene: Scene, seed: number): Float32Array` (x,y,z per node). Port the mockup's `step` exactly (repulsion −900 with evidence weight 0.22 and cutoff r² > 160000; rest lengths 9 evidence / 55 hub / 65 other; spring 0.09 evidence / 0.06 × s; hubs pinned on the tilted ring radius 190, y = sin(2a) × 26; Overview fixed at origin; centre pull 0.0016; damping 0.82; speed cap 12; 340 steps with alpha `1 − k/400`). Links with strength 0 (Overview↔hub) have no spring. Random from the mockup's Park–Miller generator seeded with `seed`.
- `hover.ts`: `dimTarget(scene, i, lit: number): number` and `linkAlpha(scene, linkIndex, lit: number): number` and `labelOpacity(scene, i, lit: number): number`, with `lit = -1` for nothing. Values from the mockup's frame loop (0.4 idle; 0.95 node and neighbours; same category 0.55 / evidence 0.22; cross-category 0.38; else 0.03. Links: base `(ev ? 0.07 : 0.10) + s * 0.10`; touching lit 0.6; cross-category from lit's category 0.32; inside the category 0.16 / evidence 0.05; else 0.008. Labels: hubs and Overview 0.9 idle, 1 if in lit's category or a neighbour, else 0.45; others only when lit: neighbour 1, same category 0.75).
- `fit.ts`: `fitDistance(positions: Float32Array, fovDeg: number, aspect: number): number` — distance so the bounding sphere of all nodes fills about 85 % of the smaller view dimension, clamped to [120, 1100] (the zoom limits).
- `seen.ts`: `swellDue(latestMonth: string | null, seen: string | null): boolean` (true only when latestMonth is set and differs from seen) and `seenKey(mode: "personal" | "sample"): string` → `"aicity.flight.webSeen." + mode`.

- [ ] **Step 1: Failing tests**

```ts
test("an empty graph still builds 42 frame nodes and no evidence", ...);
test("skill size grows strongly with level", () => {
  assert.equal(sizeOf(skill(1)), 10); assert.equal(sizeOf(skill(5)), 34);
});
test("layout is the same for the same data", () => {
  assert.deepEqual(layout(s, seedFrom(g)), layout(s, seedFrom(g)));
});
test("layout keeps Overview at the origin and never explodes", () => {
  const p = layout(s, 7); assert.deepEqual([p[0], p[1], p[2]], [0, 0, 0]);
  assert.ok(p.every((v) => Number.isFinite(v) && Math.abs(v) < 2000));
});
test("evidence sits close to its anchor", ...);           // mean distance < 40
test("nothing lit: every orb at 40 %", ...);
test("hovering a skill: neighbours full, own category half, cross-category 0.38, rest 0.03", ...);
test("hub labels always show; other labels only when lit", ...);
test("older evidence builds in before the latest month's", ...);
test("fitDistance stays within the zoom limits", ...);
test("swell plays once per log month", () => {
  assert.equal(swellDue("2026-10", null), true);
  assert.equal(swellDue("2026-10", "2026-10"), false);
  assert.equal(swellDue(null, null), false);
});
```

- [ ] **Step 2: See them fail** — `cd frontend && npm test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — `cd frontend && npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Skills web logic: scene, seeded layout, hover lighting and camera fit"`

---

### Task 5: Drawing the web

**Files:**
- Create: `frontend/src/career/web/WebCanvas.tsx`, `frontend/src/career/web/shaders.ts`, `frontend/src/career/web/web.css`

**Interfaces:**
- Consumes: Task 4's modules.
- Produces: `WebCanvas({ graph, mode, selected, onHover, onSelect, flyTo }: { graph: WebGraph; mode: "personal" | "sample"; selected: number | null; onHover: (i: number) => void; onSelect: (i: number | null) => void; flyTo: number | null })`. Node index = position in `buildScene(graph).nodes`.

What it does (all from the mockup unless stated):
- `<Canvas dpr={[1, 2]} gl={{ antialias: true, powerPreference: "high-performance" }} camera={{ fov: 42, near: 1, far: 5000 }}>`; ACES tone mapping, exposure 1.05; `FogExp2(0x020306, 0.0011)`; background `#03050a`.
- Starting camera: direction of the mockup's `(80, 170, 560)` at `fitDistance(...)`.
- Dust (2600 points), node `Points` with the mockup's vertex and fragment shaders (copied into `shaders.ts`), link `LineSegments` with its shader, flow particles (2 per skill→competency link and per fresh evidence link).
- Bloom: build `EffectComposer` + `RenderPass` + `UnrealBloomPass(0.7, 0.45, 0.3)` + `OutputPass` once; `useFrame((state) => composer.render(), 1)` takes over rendering; resize the composer and bloom with the canvas size; set `uScale = height / 900`.
- drei `<OrbitControls>`: damping 0.06, auto-rotate 0.22 (stops on first select), min 120, max 1100.
- Each frame: drift around home positions (±1.6), screen-space nearest-node hover (mockup radius rule), dims eased toward `dimTarget` (×0.12 per frame), link alphas from `linkAlpha`, labels moved and faded through refs, camera eased to the selected/`flyTo` node (lerp 0.06; jump with Reduced Motion), and the swell tween (900 ms ease-out cubic with a sin flash of 0.35).
- The swell: on mount, when `swellDue(graph.latest_month, localStorage.getItem(seenKey(mode)))`, every skill with `grew` or `new` swells from its previous size (`4 + 6 × (level − 1)`; new skills from 0) to its size, then `localStorage.setItem(seenKey(mode), latest_month)` is written when the swell starts. Reduced Motion: no swell, but the marker is still written.
- Click without drag (< 4 px) on a node → `onSelect(i)`; on empty space → `onSelect(null)`.
- Escape: a capture-phase `window` keydown listener that, while `selected !== null`, calls `onSelect(null)` and `preventDefault()` (App's Back handler ignores prevented events, `App.tsx:103`). With nothing selected it does nothing.
- Unmount disposes geometries, materials and the composer; R3F releases the WebGL context.

- [ ] **Step 1: Write the component.** Drawing has no unit tests (spec: "drawing is checked by eye"); its logic is Task 4's, tested there. It is checked live in Task 7.
- [ ] **Step 1b: Build** — `cd frontend && npm run typecheck && npm run build` — Expected: clean.
- [ ] **Step 2: Commit** — `git commit -m "Skills web drawn: glow orbs, hair-thin links, bloom, hover and swell"`

---

### Task 6: Skills app: HUD, Next bar, panels, Overview ring, Send to to-dos

**Files:**
- Create: `frontend/src/career/SkillsApp.tsx`, `frontend/src/career/web/WebPanel.tsx`, `frontend/src/career/web/panelRows.ts`
- Modify: `frontend/src/desktop/apps.ts` (`skills` ready: true; header comment), `frontend/src/desktop/Desktop.tsx` (render `<SkillsApp />` when `id === "career" && openApp === "skills"`; keep Opportunity Office's `log` branch guarded so Flight School's "log" never opens it)
- Test: `frontend/tests/apps.test.ts`, `frontend/tests/skillsPanel.test.ts`

**Interfaces:**
- `SkillsApp()` = `<CareerGate>` around: queries `["career-web", mode]` and `["career-overview", mode]` (mode from the existing `["mode"]` query, so a mode switch never shows the other mode's data), `WebCanvas`, and the overlays from the mockup's CSS (moved into `web.css`, Liquid Glass panels):
  - HUD top-left: `ready / 34` "competencies ready"; `grew ▲` with caption "in the {Month} log" (no caption, no ▲, when `latest_month` is null); skill count "skills".
  - Next bar bottom-left: breathing dot, "Next: {name}" and " · Free course, 6 h" style chip from `next.rec` (hours only when present; "Free" or price); click → `flyTo` that node and select it. Hidden when `next` is null.
  - Legend bottom-right: seven dots with short category names.
  - Side panel (`WebPanel`) top-right for the selected node.
- `panelRows.ts` (pure, tested): `skillRows(n, latestMonth)`, `competencyRows(n, graph)`, `hubRows(n, graph)`, `evidenceRows(n, graph)`, `overviewRows(o: CareerOverview, today: Date)`, each returning `{ label: string; value: string }[]`, plus `ringFraction(experience) : number | null` (months ÷ target capped at 1; null when months is null). Month strings render as "October"; `next_log_due` as "1 December" or "Due now" when past; minutes as "2 h 10 min"; missing values as "—". Overview rows (spec): Competencies ready · Skills (+ levels this year) · Months logged · last · Next log due · Study this month · Resume · Strongest · Thinnest. Skill panel: name, category, 5-segment level bar, "▲ up in the {Month} log" when grew, Evidence, New in the latest log, Supports N competencies, Next step (top_rec chip), **Send to to-dos**. Competency: status, skills feeding it; for Next, its rec and **Send to to-dos**. Hub: ready / total, skills. Evidence: kind, month, linked skill (no text).
- Overview panel also shows the experience ring (SVG, fills `ringFraction`, stops at full) with "{months} of {target} months" and a small "Your own estimate" chip; "No start date" chip when months is null.
- Send to to-dos: `useMutation(sendRecommendation)`; on success invalidate `["career-web", mode]`, `["tasks", "open"]` and the button reads "In to-dos"; on a 409 the button reads "Already in to-dos" (refetch the web); other errors show a one-line note.

- [ ] **Step 1: Failing tests**

```ts
test("Flight School opens on Skills, the only ready app", () => {
  assert.deepEqual(appsFor("career").map((a) => [a.id, a.ready]), [
    ["skills", true], ["log", false], ["competencies", false],
    ["archive", false], ["resume", false], ["study", false],
  ]);
});
test("overview rows for an empty Personal database", () => {
  const rows = overviewRows(emptyOverview, new Date(2026, 11, 2));
  assert.equal(value(rows, "Months logged"), "0");
  assert.equal(value(rows, "Strongest"), "—");
  assert.equal(value(rows, "Next log due"), "Due now");
});
test("ring caps at full and is absent without a start date", () => {
  assert.equal(ringFraction({ months: 30, target: 24 }), 1);
  assert.equal(ringFraction({ months: null, target: 24 }), null);
});
test("skill rows say which log it grew in", ...);
test("Next chip shows hours only when given", ...);
```

- [ ] **Step 2: See them fail** — `cd frontend && npm test`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: All frontend checks** — `cd frontend && npm test && npm run typecheck && npm run build && npx --no-install prettier --check src tests` (skip prettier, and say so, if it isn't installed locally; never download it).
- [ ] **Step 5: Commit** — `git commit -m "Flight School's Skills app: web, numbers, panels, Overview ring and send to to-dos"`

---

### Task 7: Runbook, fresh checks, live run and pull request

**Files:**
- Modify: `docs/RUNBOOK.md` (Flight School entry: Skills app opens first; Sample has made-up data; the swell plays once per log month per mode, cleared by removing the `aicity.flight.webSeen.*` key in the browser's storage)

- [ ] **Step 1: Fresh checks** — clear `__pycache__` and `.pytest_cache`; `.venv/bin/python -m pytest -q`; `ruff check . && ruff format --check src scripts tests`; hook tests; `cd frontend && npm test && npm run typecheck && npm run build`; gitleaks over the full history; blocked words over every tracked file (scratch script, file names only); `graphify update .`. Expected: all clean.
- [ ] **Step 2: Live run (Sample, throwaway server on 127.0.0.1:5173 only, `AICITY_DATA_DIR` set to a new scratch folder; tell the owner before `scripts/app.py stop`, run `scripts/app.py start` afterwards).** Check and record:
  1. Flight School's computer opens on Skills; web builds in (older first) in about 3 s; side-by-side screenshot with the v4 mockup for the owner to compare by eye.
  2. Hover a skill: neighbours lit, category half-lit with labels, cross-category dim, rest faded. Click: camera eases, panel opens; Escape closes the panel without leaving the computer; a second Escape goes Back.
  3. Overview panel with the ring; Next bar flies to the breathing orb; Send to to-dos adds a to-do (visible in Mission Control), second click says "Already in to-dos".
  4. Frame rate with the belt running behind (`performance.now()` sampling over 5 s through the browser tool); record the number in the scorecard.
  5. Switch apps away from Skills and back 20 times: no WebGL context warning in the console.
  6. Reduced Motion emulated: no drift, build-in or swell.
  7. Mode round trip on the installed app is the owner's (Touch ID): ask him to try Personal → Sample → Personal and confirm the lock returns.
- [ ] **Step 3: Push and open the pull request** (code-only description). After merge: switch the folder to `main`, `scripts/app.py update`, quit and reopen. Security checkpoint: new keyed routes over Flight School data, say so in one line and ask the owner to check his usage limit before any audit.
