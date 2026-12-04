# Visual Redesign, Stage 6: Traffic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the belt to life with calm rocket traffic:
- background rockets on varied paths that never look like a loop
- each asteroid's own rocket leaving and coming home
- data rockets with a distinct glow that fly when something real happens between two buildings
- a detailed new notification shuttle with fire trails, smoke and a small robot at the front window

**Architecture:** Every vehicle follows the pattern stages 3 to 5 used: pure modules for paths, schedules and styles, tested without a GPU, with thin three.js builders on top. Part A (Tasks 1 to 4) is one pull request: the rocket kit, background traffic, the returning rockets, the station's top landing pad and hover labels. Part B (Tasks 5 to 8) is a second pull request:
- the backend records a tiny "belt event" (a route and a time, nothing else)
- the first data rocket route is wired, then the second
- the notification shuttle is rebuilt

Screenshots go to the owner after each part.

**Tech Stack:** TypeScript, React Three Fiber, three.js 0.187, procedural geometry, `node --test`; Python 3 FastAPI and SQLite on the backend, with `pytest`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-01-visual-redesign-design.md` (stage 6, the anti-goals and constraints) and the private spec's section 7 visual redesign block ("Traffic" and "Traffic decisions", 2026-12-03).

## Owner decisions already made

- Ambient rockets fly varied, non-loop-looking paths.
- Each asteroid has its own returning rocket, styled individually.
- Data rockets carry real information between buildings, in a distinct colour or glow.
  - The visual system comes first, then one event is wired at a time.
  - The first two routes are **Flight School → Opportunity Office** and **Opportunity Office → The Vault**.
- A detailed new notification shuttle in the same style, with fire trails, smoke and a small robot in the front window. Its banner keeps the existing rule: large enough to read easily, and in proportion with the station and asteroids, never oversized.
- The Post Office is the departure terminal. Its rename ("Landing Bay" suggested) is later and not part of this stage.
- A landing pad goes on top of the station. The asteroids already have theirs from stage 4.
- Light traffic (owner, plan review 2026-12-03): **always 1 to 3 rockets flying**, on High and on Balanced alike. Never none, never more than 3. The count covers every rocket in the air (ambient, returning and data rockets); a data rocket waits for a free slot.
- Rockets are decoration and animation only, and none can be clicked. Hovering over one briefly says where it is going, and nothing else: no content labels, names, amounts or counts.

## Global Constraints

- **Never laggy.**
  - About 60 fps on High (average at least 55 via `window.__aicityPerf()`), and at least 30 on Balanced. Responses under 400 ms.
  - Rockets come from a fixed pool that is built once and reused; nothing is created per frame or per flight.
  - Trails and smoke are instanced, and Balanced trims them through `qualityPreset` (`particleScale`, `effectScale`).
- **The anti-goals.** One city (shared lighting, kit and motion; every rocket unique, no copy-paste), busy but tidy, calm kept. Text stays readable at night.
- **Settings.** All "how much" values live in `frontend/src/belt/look.ts`, in a new `LOOK.traffic` section. The notification shuttle keeps `LOOK.notifications`.
- **No click capture.** No rocket, trail or shuttle is clickable, and none may block a click.
  - A click on an asteroid or the station behind a passing rocket still opens that building, and a drag still turns the camera.
  - Hover uses its own pick, not R3F pointer events on the rocket meshes.
- **Hover text.** The hover text is only where the rocket is going: for example "To Opportunity Office", "Home to Flight School" or "Outbound".
  - It disappears after `LOOK.traffic.hoverSeconds`.
  - The building names come from the same display-name source the labels use, never hard-coded.
- **Privacy.**
  - A belt event stores only `route` (one of a fixed set) and `at`. It stores no proposal text, project title, pay, platform or count, and the API returns nothing more.
  - Sample mode uses its own database as today.
  - No personal data in tracked files; screenshots in Sample mode.
- **Keep clear.** Rocket paths stay clear of:
  - the station keep-out boxes (`STATION_KEEP_OUT`, `intrudes`)
  - every asteroid's rock (distance from the rock centre ≥ rock radius × growth + `LOOK.traffic.rockClear`)
  - the camera (≥ `LOOK.traffic.cameraGap` from the camera's position, at every view, so a rocket never flies through the screen)
- **The screen.** While a computer screen is open (`hold`), new launches pause and flights in the air finish. Reduced motion uses `motionScale`.
- **Existing tests keep passing**: notifications (`notifications.test.ts`, shuttle path), `cargoShuttle`, `surfaceLayout`, the flight tests and growth clearance.
- No new dependencies.

## Review Focus

- **Click-through.** Clicking an asteroid, the station or a desk screen while a rocket crosses in front must still open the building. This is the most likely regression from hover.
- **The app left open for hours.**
  - The rocket count stays inside the cap.
  - No mesh, material or trail particle is added after start-up.
  - Paths don't settle into a visible repeat.
- **Camera views.** At the asteroid desk view, in the station rooms looking out the windows, and during a flight, no rocket passes within `cameraGap` of the camera or through a window frame's near side.
- **A burst of real events**, for example approving many resume changes at once: the data rockets take free slots under `LOOK.traffic.maxInAir` (3) and the rest wait. None is dropped silently, and none is replayed on reload.
- **A mode switch** (Sample ↔ Personal): no event from the other mode ever flies, and the event cursor resets to that mode's latest event.

---

## Part A: background traffic (one pull request)

### Task 1: Rocket kit and styles

**Files:**
- Create: `frontend/src/belt/traffic/rocketStyles.ts` (pure)
- Create: `frontend/src/belt/traffic/rocketKit.ts` (builders, shared geometry and materials)
- Create: `frontend/src/belt/traffic/trails.ts` (instanced fire-and-smoke trail)
- Modify: `frontend/src/belt/look.ts` (add `LOOK.traffic`)
- Test: `frontend/tests/rocketStyles.test.ts`, `frontend/tests/trails.test.ts`

**Interfaces:**
- Produces:
  - `type RocketStyle = { body: "slim" | "stubby" | "capsule" | "lifter" | "dart" | "saucer-lifter" | "twin"; fins: number; nose: "cone" | "ogive" | "blunt" | "dome"; length: number; tint: string; stripe: string; engines: 1 | 2 | 3 }`
  - `ROCKET_STYLES: Record<AsteroidId, RocketStyle>`, where `AsteroidId` is the seven outer buildings
  - `AMBIENT_STYLES: RocketStyle[]` (at least 4)
  - `DATA_STYLE: RocketStyle`
  - `buildRocket(style: RocketStyle, kit: Kit): THREE.Group`. Its local +z is forward, its length is `style.length`, and it shares geometry and materials per style.
  - `createTrails(capacity: number, kit: Kit): { mesh: THREE.InstancedMesh; emit(at: Vec3, back: Vec3, heat: number): void; update(dt: number): void; dispose(): void }`
  - `LOOK.traffic`:
    `{ minInAir: 1, maxInAir: 3, speed: 7, returnEverySec: [70, 160], hoverSeconds: 2.5, rockClear: 2.0, cameraGap: 4.0, dataColor: "#7cf4ff", dataGlow: 1.6,  trailLife: 1.4, smokeLife: 3.0 }`

- [ ] **Step 1: Write the failing tests**
  - Every asteroid has a style.
  - No two styles in `ROCKET_STYLES` are equal as whole objects.
  - Each style's `tint` equals that asteroid's tint from `ASTEROIDS`.
  - Every length is in [1.2, 2.6]. The notification shuttle model is 3.5 long, so traffic rockets read smaller than it.
  - `DATA_STYLE` uses `LOOK.traffic.dataColor` and differs from every asteroid and ambient style.
  - `trails`: at most `capacity` particles are ever live. A particle's age past `smokeLife` frees its slot. `emit` beyond capacity reuses the oldest slot and never grows the buffer.
- [ ] **Step 2: Run them and confirm they fail**
  Run: `cd frontend && node --test tests/rocketStyles.test.ts tests/trails.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement the styles, `buildRocket` and `createTrails`**
  - Fire is a short additive orange-to-white core near the nozzle.
  - Smoke is a soft grey puff that grows and fades over `smokeLife`.
  - Balanced gets `capacity × particleScale`.
- [ ] **Step 4: Run the tests and confirm they pass**, along with `npm test`, `npm run typecheck`, `npm run build` and `npx prettier --check src tests`.
- [ ] **Step 5: Commit**: `feat: rocket kit with a style for every asteroid and instanced trails`

### Task 2: Traffic paths

**Files:**
- Create: `frontend/src/belt/traffic/trafficPaths.ts` (pure)
- Create: `frontend/src/belt/traffic/padPoints.ts` (pure: pad world positions)
- Modify: `frontend/src/belt/station.ts` (a landing pad on top of the station)
- Modify: `frontend/src/belt/stationKeepOut.ts` (export a `STATION_TOP_PAD` point; the pad itself is not a keep-out)
- Test: `frontend/tests/trafficPaths.test.ts`, `frontend/tests/padPoints.test.ts`

**Interfaces:**
- Consumes:
  - `orbitPosition(angleDeg, t, speed)`, `ASTEROIDS`, `ORBIT_R` (`space/orbit.ts`)
  - `featureLayout(id).pad` and `FeatureSpot` (`surfaceLayout.ts`)
  - `STATION_KEEP_OUT` and `intrudes` (`stationKeepOut.ts`)
- Produces:
  - `padWorld(id: AsteroidId, t: number, speed: number, growth: number): Vec3`, with the same transform the asteroid group applies
  - `postOfficePads(t, speed, growth): [Vec3, Vec3]`, the two flank pads at the rocket terminal
  - `STATION_TOP_PAD: Vec3`
  - `type TrafficPath = { kind: "outbound" | "inbound" | "return" | "data"; from: () => Vec3; to: () => Vec3; c1: Vec3; c2: Vec3; seconds: number }`. The endpoints are live, because asteroids orbit.
  - `pointAt(path: TrafficPath, u: number, out: Vec3): Vec3` and `headingAt(path, u, out): Vec3`. Neither allocates.
  - `ambientPath(seed: number, t: number, ctx: PathContext): TrafficPath`
  - `returnPath(id: AsteroidId, seed: number, ctx: PathContext): TrafficPath`. This path is a loop out from the asteroid's own pad and back to it.
  - `type PathContext = { speed: number; growthOf(id: BuildingId): number; cameras: Vec3[] }`

- [ ] **Step 1: Write the failing tests**
  - `padWorld` at t = 0 and t = 100 sits on the rock's surface near the pad spot (within 0.3 of the rock radius × growth at that bearing).
  - The two `postOfficePads` are at least 1.5 apart.
  - `STATION_TOP_PAD` sits on top of the hub (y above the hub's top, inside the hub's footprint) and `intrudes` is false for it.
  - Ambient paths:
    - `ambientPath` for seeds 0 to 199 gives an outbound or inbound path starting or ending at a Post Office pad or `STATION_TOP_PAD`, with the far end at least 70 from the station.
    - No two of those 200 paths have control points within 1.0 of each other (no repeats).
    - Two paths in a row never share the same far bearing within 20°.
  - Every path sampled at u = 0.00, 0.01 … 1.00:
    - never intrudes on `STATION_KEEP_OUT` beyond the first and last 0.08 of u (the take-off and landing at the pad)
    - stays outside every asteroid's rock + `rockClear`, except near its own pad
    - stays at least `cameraGap` from every point in `ctx.cameras`: `DESK_SPOT` camera positions for every asteroid, `roomView` for both rooms, and the belt start view
  - `returnPath` starts and ends at that asteroid's pad (live, at the path's start and end times). It reaches 15 to 30 out from the rock and back within `seconds` ∈ [12, 22].
  - Heading continuity: the angle between `headingAt` at consecutive samples is at most 6°. That means no kinks or sudden turns, the drone-smooth rule from stage 2.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement the pad points, the station top pad mesh and the path generators.** Paths are cubic Béziers with seeded control points, and are rejected and re-drawn (up to 8 tries, then the safest one) when a clearance check fails. The station pad is a low ringed disc with edge lights, sized for one rocket.
- [ ] **Step 4: Run the tests and confirm they pass**, along with the full frontend checks. `surfaceLayout`, `moduleClearance` and the flight tests stay green.
- [ ] **Step 5: Commit**: `feat: varied traffic paths and a landing pad on top of the station`

### Task 3: Traffic schedule

**Files:**
- Create: `frontend/src/belt/traffic/trafficSchedule.ts` (pure)
- Test: `frontend/tests/trafficSchedule.test.ts`

**Interfaces:**
- Consumes: `ambientPath`, `returnPath` and `TrafficPath` (Task 2), and `LOOK.traffic`.
- Produces:
  - `type Flight = { id: number; style: RocketStyle; path: TrafficPath; startedAt: number; dest: Destination }`
  - `type Destination = { kind: "building"; id: BuildingId; home: boolean } | { kind: "outbound" }`
  - `createSchedule(opts: { quality: QualityLevel; seed: number }): { tick(t: number, hold: boolean, inView: (p: Vec3) => boolean): { launched: Flight[]; landed: number[] }; inAir(): readonly Flight[]; enqueueData(route: BeltRoute): void }`
  - `enqueueData` is used by Task 6.
  - `BeltRoute` is defined in Task 5. Until then this task declares `type BeltRoute = "career>jobs" | "jobs>finance"` in `trafficSchedule.ts`, and Task 5 moves it to `traffic/beltRoute.ts`.

- [ ] **Step 1: Write the failing tests**
  - Over 2 simulated hours at 60 Hz, the count of all flights in the air (ambient, returning and data together) stays in [`minInAir`, `maxInAir`] = [1, 3] at every tick once warmed up (within the first 5 s), on High and on Balanced alike. When a flight lands and the count would drop to 0, a new one launches in the same tick.
  - Each asteroid's returning rocket flies about once per `returnEverySec` window when a slot is free (it waits for one otherwise), with randomised start times so no two leave in the same second.
  - While `hold` is true, nothing new launches beyond keeping 1 in the air, and flights already in the air still land.
  - The total number of `Flight` objects the schedule ever holds stays within its pool size: `maxInAir` (3).
  - `enqueueData` when 3 are flying waits, and each queued route launches as a slot frees, ahead of ambient and returning flights. Six enqueued routes means six launches in order, never more than 3 in the air.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement the schedule** with a seeded PRNG and pooled flight records.
- [ ] **Step 4: Run the tests and confirm they pass**, along with the full frontend checks.
- [ ] **Step 5: Commit**: `feat: a calm traffic schedule with pooled flights`

### Task 4: Traffic in the belt, with hover

**Files:**
- Create: `frontend/src/belt/traffic/Traffic.tsx` (R3F: pooled rockets, trails, schedule tick)
- Create: `frontend/src/belt/traffic/trafficHover.ts` (pure: ray versus rocket bounding spheres; hover text)
- Create: `frontend/src/belt/traffic/TrafficHoverLabel.tsx` (DOM label in the label layer)
- Modify: `frontend/src/belt/BeltScene.tsx` (mount `Traffic`, and pass cameras and growth)
- Test: `frontend/tests/trafficHover.test.ts`, `frontend/tests/trafficClicks.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 3; building display names from the same source as `Labels.tsx`; `useHold`, `motionScale` and `qualityPreset`.
- Produces:
  - `pickRocket(ray: { origin: Vec3; dir: Vec3 }, flights: readonly { id: number; at: Vec3; radius: number }[]): number | null`
  - `hoverText(dest: Destination, names: Record<BuildingId, string>): string`, which returns "To {name}", "Home to {name}" or "Outbound"
  - Rocket meshes carry `raycast = () => {}`, so R3F never hits them.

- [ ] **Step 1: Write the failing tests**
  - `pickRocket` returns the nearest sphere the ray crosses, and null when it crosses none.
  - `hoverText` gives exactly those three forms with the display name, and never anything else. It is tested with a stub names map that contains a sample rename.
  - `trafficClicks` builds the rocket group with `buildRocket`. A `THREE.Raycaster` through a rocket placed in front of an asteroid mesh tagged `userData.buildingId` intersects only the asteroid, so the existing click helper still gets the building.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement `Traffic` and the hover label.**
  - Rockets fly their paths with `pointAt` and `headingAt` into reused vectors and emit trails.
  - On landing, a rocket settles on its pad and is hidden.
  - Hover checks run at most every 3rd frame from the last pointer position. The label shows for `hoverSeconds`, follows the rocket, and never changes the cursor.
  - Hidden while `insideStation`.
- [ ] **Step 4: Run the tests and confirm they pass**, along with the full frontend checks.
- [ ] **Step 5: Live check.** The dev server runs on 127.0.0.1:5173. Using the scripts in `.playwright-mcp/scripts/`, shoot:
  - the belt by day and by night
  - one asteroid desk view, the Mission Control window view, and the belt on Balanced once

  Report `window.__aicityPerf()` for each. View the shots and confirm:
  - 1 to 3 rockets fly at all times on the belt
  - trails show by day and by night
  - nothing crosses the camera
  - a click on an asteroid behind a rocket still flies there (script it)

  Owner's shot list (2026-12-03), each by day and one set by night:
  - **starting points**: rockets on their pads just before take-off (the station top pad, a Post Office flank pad, one asteroid's own pad)
  - **in flight**: rockets mid-path with trails
  - **landing**: a rocket coming down onto its pad
  - **landed**: a rocket settled on its pad
  - **desk view with the rocket**: an asteroid's desk view with its own rocket in frame (taking off or landing)

  The script may force a flight (a dev-only hook, gated like `?growthPreview`) so every phase can be captured on cue.
- [ ] **Step 6: Commit**: `feat: rocket traffic in the belt, hover says where each is going`

### Task 4b: Intentional rockets and built-in launch pads (owner, after the first traffic shots)

Owner feedback (2026-12-03), verbatim essentials:
- Most flights pass through the main belt view so a rocket is usually visible crossing the scene (done in the Task 4 fix round).
- Rockets about **1.25x** bigger and **much more detailed**: "they look way too basic right now ... make these rockets look intentional".
- Landing pads built into the asteroids properly: "either an elevated platform, or for the ones in the side of the asteroid, create a hole in the asteroid where a proper launch and hub can be located".
- Rockets fly past the station room windows (done in the Task 4 fix round).
- Desk view: "have the rocket pads sitting in view in front of the desk so the robot can see it launch away. I want the pad to be kind of behind the flat deck so it doesn't obstruct the view of the desk."

**Files:**
- Modify: `frontend/src/belt/traffic/rocketStyles.ts`, `rocketKit.ts` (detail pass and the 1.25 scale)
- Modify: `frontend/src/belt/surfaceLayout.ts` (each asteroid's own pad moves to the far side of the deck, inside the desk camera's view, beyond the deck rim and lower than the deck top)
- Create: `frontend/src/belt/traffic/launchPads.ts` (builders: a raised launch platform for rim pads, a recessed launch bay with a hub for flank pads)
- Modify: `frontend/src/belt/surfaceFeatures.ts` (draw the new pads; the old flat pad discs go)
- Modify: `frontend/src/belt/traffic/trafficPaths.ts` and `padPoints.ts` (pad points follow the new pads; the home-window camera rule allows the take-off and landing inside the desk view as long as the rocket never passes in front of the robot, desk or screen)
- Test: `frontend/tests/rocketStyles.test.ts`, `launchPads.test.ts`, `surfaceLayout.test.ts`, `trafficPaths.test.ts`

**Interfaces:**
- Produces: `buildLaunchPad(spot: FeatureSpot, kit: Kit): THREE.Group`; for flank spots the group includes the recess (a dark inset bay set into the rock, with lit walls, gantry and hub), for rim spots a raised platform (legs or pylon, deck, lights, gantry).

- [ ] **Step 1: Write the failing tests**
  - Every rocket length is the old length × 1.25 (± 0.01), still shorter than the notification shuttle (3.5).
  - Detail: each rocket has at least 12 distinct parts. Count the meshes: panel lines or bands, windows, fins, engine bells, a landing-leg set or a gantry clamp, and lights. No two asteroid rockets share a silhouette.
  - Pad placement (pure):
    - each asteroid's own pad projects inside the desk camera's view (`DESK_SPOT.camera` looking at its target), beyond the deck rim
    - the pad's top is below the deck top in screen space and never overlaps the screen-space rectangle of the robot, the desk or the main screen at the desk view
    - the pads stay clear of the landmark, the level-up pieces (growth clearance tests stay green), surface features and the approach path
  - A rocket taking off from that pad is in the desk camera's frustum for at least 2 s of its climb, and never passes between the camera and the robot, desk or screen.
  - The flank bays sit inside the rock with their mouth on the surface: the raycast surface check from Task 2 still finds every path clear outside the bay.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement the detail pass, the pads and the moved pad spots.** One kit and one material set, with each asteroid's pad styled to match its rocket.
- [ ] **Step 4: Run the tests and confirm they pass,** along with the full frontend checks.
- [ ] **Step 5: Live check.** Re-shoot the owner's list, a set by day and a set by night:
  - starting points, in flight, landing and landed
  - the desk view with the asteroid's rocket launching away, with no camera turn
  - the belt view showing a rocket crossing
  - a room window with a rocket passing
- [ ] **Step 6: Commit**: `feat: detailed rockets and launch pads built into the asteroids, visible from the desk`

**Part A ends:** whole-part review, then fresh verification (frontend tests, typecheck, build, prettier, pytest, ruff, gitleaks). Screenshots go to the owner, then the pull request.

---

## Part B: data rockets and the new shuttle (one pull request)

### Task 5: Belt events (backend)

**Files:**
- Create: `src/aicity/migrations/020_belt_events.sql`, containing `CREATE TABLE belt_events (id INTEGER PRIMARY KEY, route TEXT NOT NULL CHECK (route IN ('career>jobs','jobs>finance')), at TEXT NOT NULL)`
- Create: `src/aicity/belt_events.py` (`BeltEventStore`)
- Create: `src/aicity/belt_routes.py` (`GET /api/belt/events`)
- Modify: `src/aicity/flight_store.py` (`decide`: record `career>jobs` when a `resume_change` is approved or edited-and-approved, in the same transaction)
- Modify: `src/aicity/jobs_store.py` (`add_project`: record `jobs>finance`, in the same transaction)
- Modify: `src/aicity/main.py` (register the router)
- Create: `frontend/src/belt/traffic/beltRoute.ts` (move `BeltRoute` here)
- Test: `tests/test_belt_events.py`

**Interfaces:**
- Produces:
  - `BeltEventStore(conn, clock)` with `.record(route: str) -> int` and `.after(event_id: int, limit: int = 20) -> list[dict]`. Each dict is exactly `{"id": int, "route": str}`.
  - `.latest_id() -> int`
  - `GET /api/belt/events?after=<id>&mode=<mode>` returns `{"events": [{"id", "route"}], "latest": int}`
  - Frontend: `type BeltRoute = "career>jobs" | "jobs>finance"`

- [ ] **Step 1: Write the failing tests**
  - Approving a `resume_change` proposal records one `career>jobs` event.
  - Rejecting one records none.
  - Approving a non-resume proposal (for example a skill update) records none.
  - Adding a project records one `jobs>finance` event.
  - A failing approval records nothing, because the same transaction rolls back.
  - The endpoint returns only `id` and `route`. Assert the exact key set, and that the response body contains no title, pay, platform or proposal text from the fixtures.
  - `after` paging works, with at most 20 events.
  - Sample and Personal modes read their own databases.
  - An unknown route is refused by the CHECK constraint.
- [ ] **Step 2: Run them and confirm they fail**
  Run: `.venv/bin/python -m pytest tests/test_belt_events.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement the migration, store, route and the two hooks.**
- [ ] **Step 4: Run them and confirm they pass**, along with `.venv/bin/python -m pytest -q` and `.venv/bin/ruff check .`.
- [ ] **Step 5: Commit**: `feat: record belt events for the first data rocket routes (route and time only)`

### Task 6: The data rocket, and the first route (Flight School → Opportunity Office)

**Files:**
- Create: `frontend/src/belt/traffic/useBeltEvents.ts` (polling, cursor per mode)
- Create: `frontend/src/belt/traffic/dataPaths.ts` (pure: `dataPath(route, seed, ctx)`)
- Modify: `frontend/src/belt/traffic/Traffic.tsx` (data rockets: `DATA_STYLE`, a glow and a pulse in `dataColor`)
- Modify: `frontend/src/api.ts` (`getBeltEvents(after, mode)`)
- Test: `frontend/tests/dataPaths.test.ts`, `frontend/tests/beltEvents.test.ts`

**Interfaces:**
- Consumes: Task 5's endpoint; `enqueueData` (Task 3); `padWorld` and `PathContext` (Task 2).
- Produces:
  - `dataPath(route: BeltRoute, seed: number, ctx: PathContext): TrafficPath`. For `career>jobs` it runs from Flight School's pad to Opportunity Office's pad, with both endpoints live.
  - `nextCursor(state: { mode: Mode; cursor: number | null }, reply: { events: { id: number; route: BeltRoute }[]; latest: number }, mode: Mode): { cursor: number; launch: BeltRoute[] }`

- [ ] **Step 1: Write the failing tests**
  - First load: the cursor is null, so it is set to `latest` and nothing launches (no replay on reload).
  - New events after the cursor launch in id order.
  - A mode change resets the cursor to that mode's `latest` and launches nothing.
  - `dataPath("career>jobs")` meets every clearance rule from Task 2 and lands on Opportunity Office's pad at u = 1.
  - Its hover text is "To Opportunity Office".
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement it.**
  - Poll every 30 s, plus straight after the Flight School page approves (invalidate the query on that mutation).
  - The data rocket's glow is `dataColor` at `dataGlow`, with a soft pulse, and its trail is tinted to match. It must read differently from the asteroid rockets by day and by night.
- [ ] **Step 4: Run the tests and confirm they pass**, along with the full frontend checks.
- [ ] **Step 5: Live check.**
  1. Approve a resume change in Sample mode on the dev server: there is a scripted path via the Flight School page or the API.
  2. Shoot the data rocket leaving Flight School and arriving at the Opportunity Office.
  3. Reload and confirm nothing replays.
- [ ] **Step 6: Commit**: `feat: data rockets, first route Flight School to Opportunity Office`

### Task 7: The second route (Opportunity Office → The Vault)

**Files:**
- Modify: `frontend/src/belt/traffic/dataPaths.ts` (`jobs>finance`: from the Opportunity Office pad to the Vault's exterior dock point)
- Modify: `frontend/src/belt/stationKeepOut.ts` (export `VAULT_DOCK: Vec3` on the Vault's outer hull, outside every keep-out box)
- Modify: the Opportunity Office project mutation (invalidate the belt events query)
- Test: extend `frontend/tests/dataPaths.test.ts`

**Interfaces:**
- Consumes: Task 6.
- Produces: `VAULT_DOCK: Vec3`.

- [ ] **Step 1: Write the failing tests**
  - `dataPath("jobs>finance")` meets every clearance rule and ends at `VAULT_DOCK` at u = 1.
  - `VAULT_DOCK` is on the Vault side of the station (the same side as the Vault module) and `intrudes` is false for it.
  - Its hover text is "To The Vault", using the display name.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement it.** At the dock the rocket docks, glows once and hides.
- [ ] **Step 4: Run the tests and confirm they pass**, along with the full frontend checks.
- [ ] **Step 5: Live check.** Add a project in Sample mode and shoot the rocket from the Opportunity Office docking at the Vault.
- [ ] **Step 6: Commit**: `feat: data rocket route Opportunity Office to the Vault`

### Task 8: The new notification shuttle

**Files:**
- Modify: `frontend/src/notifications/Shuttle.tsx` (replace `rocketParts` with a detailed shuttle from the rocket kit's family)
- Create: `frontend/src/notifications/shuttleModel.ts` (builder: hull, cockpit window, a small robot at the window, engines)
- Modify: `frontend/src/belt/traffic/trails.ts` if needed (the shuttle uses the same trail system)
- Test: `frontend/tests/shuttleModel.test.ts`

**Interfaces:**
- Consumes: the rocket kit's materials and `createTrails` (Task 1); the existing `shuttlePath`, `bannerText` and `LOOK.notifications`.
- Produces: `buildShuttle(kit: Kit): { group: THREE.Group; robot: THREE.Object3D; nozzles: THREE.Object3D[] }`. Its length stays `MODEL_LENGTH` (3.5), so the banner's proportion rule still holds.

- [ ] **Step 1: Write the failing tests**
  - The model's bounding-box length is 3.5 ± 0.05.
  - The robot sits behind the front window: inside the hull, visible through the window's opening, with its head centre within the window rectangle when seen from the side.
  - There are 2 or 3 nozzles at the back.
  - The existing shuttle path and banner tests (`notifications.test.ts`) stay unchanged and green.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement the shuttle.**
  - Fire trails and smoke come from the nozzles through the shared trail system.
  - The robot is a small version of the desk robot, tinted neutral, with a slow head turn.
  - Keep the tow line and banner as they are.
- [ ] **Step 4: Run the tests and confirm they pass**, along with the full frontend checks.
- [ ] **Step 5: Live check.** Trigger a Sample notification and shoot the shuttle crossing by day and by night, with the banner readable. Report the frame rate.
- [ ] **Step 6: Commit**: `feat: a detailed notification shuttle with fire trails and a robot at the window`

**Part B ends:**
1. Whole-part review.
2. Fresh verification.
3. Screenshots to the owner: both data routes, the shuttle by day and night, and the belt on Balanced.
4. The pull request.

## Deferred (not in this stage)

- More data routes as other buildings are built, one at a time. The owner chooses each.
- The Post Office rename.
- Camera flight routes that avoid asteroids. That is the existing deferred item; this stage keeps rockets clear of asteroids but does not change camera flights.

### Task 5b: Visiting rockets, visitor bays, calmer schedule (owner revision, 2026-12-03)

Owner's words: "the empty rockets that leave the planets currently only travel back to their own planet, they also go off more frequently than necessary, there doesnt even need to be multiple going at the same time or even 1 going all times, it can be reduced to less frequent. have those blank rockets travel to different asteroids." Then: "have each planet have their own version of a hanger bay (this doesnt apply to the post office) that doesnt normally hold a rocket and is only there for landing other rockets. also it appears that once the rockets land they disappear they dont stay permanent." Frequency chosen: about once a minute.

**Files:**
- Modify: `frontend/src/belt/look.ts` (`LOOK.traffic`: plain-launch gap about 45 to 90 s; at most 1 plain rocket in the air; visit stay range; visitor-bay sizes)
- Modify: `frontend/src/belt/traffic/trafficSchedule.ts` (plain flights are visits: home → another asteroid's visitor bay, park, later visit → home; the bay and the home pad are occupancy-tracked so two rockets never share one; data rockets still go through `enqueueData` and do not count toward the plain limit)
- Modify: `frontend/src/belt/traffic/trafficPaths.ts` (a `visitPath(from, to, …)` pad-to-bay and bay-to-pad, same clearance checks and the same pose function; the approved flight and landing feel is unchanged)
- Modify: `frontend/src/belt/traffic/launchPads.ts`, `padPoints.ts`, `surfaceLayout.ts`/`surfaceFeatures.ts` (one visitor bay per asteroid except the Post Office, each styled to its asteroid (related, not identical, no copy-paste), built into the rock like the Post Office hangar but smaller, never in the desk-view rectangles and never touching the asteroid's own pad or features; the Post Office keeps its two hangars)
- Modify: `frontend/src/belt/traffic/Traffic.tsx` (parked rockets: every rocket is always shown, either flying or parked on its pad or bay; touchdown hands the rocket to its parked spot with no pop; hover on a flying visitor reads "To {name}", and on the way back "Home to {name}")
- Tests: `trafficSchedule.test.ts`, `trafficPaths.test.ts`, `launchPads.test.ts`, `surfaceLayout.test.ts`

**Requirements (tests first):**
- Over a simulated hour, plain launches average 45 to 90 s apart; never more than 1 plain rocket in the air; the sky is empty a good share of the time.
- Every plain trip goes to a different asteroid than it started from, and every visitor eventually goes home; destinations vary (no asteroid gets all the visits).
- No pad or bay ever holds two rockets; a rocket never launches toward an occupied bay.
- Each of the seven own asteroids has exactly one visitor bay; the Post Office has none beyond its two hangars; bays clear the desk-view rectangles, the own pad, the surface features, and growth up to 1.3.
- A landed rocket stays drawn at its spot: the parked count plus flying count always equals the number of rockets.
- Visit paths keep every clearance test the home paths keep, through `padEnds`.
- Data rockets (Tasks 6 and 7) land in the destination's visitor bay; if it is taken, the data rocket waits.

Commit: `feat: plain rockets visit other asteroids' visitor bays, launch about once a minute, and stay parked after landing`

### Task 8b: Hologram banner projector (owner revision, 2026-12-04)

Owner's words: "i dont like the way the banner is connected to the notification rocket". Chosen: hologram projector. No tow line. A small emitter on the shuttle's side projects the banner as a hologram: a soft light cone fans out from the emitter to the banner's edge, and the banner flickers in when the shuttle appears.

**Files:** `frontend/src/notifications/Shuttle.tsx`, `frontend/src/notifications/shuttleModel.ts` (the emitter part), `frontend/src/belt/look.ts` (`LOOK.notifications`: cone opacity, flicker timing), `frontend/tests/shuttleModel.test.ts`, `frontend/tests/notifications.test.ts` only where the tow-line geometry is asserted.

**Requirements (tests first):**
- No tow-line mesh remains; an emitter exists on the shuttle's side facing the banner.
- The cone's apex is at the emitter and its wide end meets the banner's near edge every frame along the path (no gap, no overshoot).
- The banner keeps its size, position rule, proportion to MODEL_LENGTH and text; readability beats glow: the cone is soft, behind the banner text, never over it, and dimmer at night than the text.
- The flicker-in is short (well under a second) and plays once per trip.
- No per-frame allocation; values in LOOK.notifications; disposed on unmount.

Commit: `feat: notification banner is projected by a hologram emitter on the shuttle`
