# Visual Redesign Stage 7 (Day/Night Cinematic and Robot Jobs) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app shows the previous sky mode on open and plays one slow change (city lights in a wave), and the seven asteroid robots leave the desk now and then for small jobs at their own surface features, always back at the desk when visited.

**Architecture:** Day/night: a stored "last shown" mode in `dayNight.ts` decides the opening sequence; `BeltScene` plays it through the existing `space.setNight`; Earth's shader staggers each city light's switch-on. Robots: a pure job table (`robotJobs.ts`, built on `surfaceLayout`), a pure seeded belt-wide schedule (`robotJobSchedule.ts`, modelled on `trafficSchedule.ts`), and a pure motion function (`robotJobMotion.ts`, modelled on `vaultGreeting.ts`) that fills the existing `RobotAway` the `Robot` component already obeys.

**Tech Stack:** TypeScript, React Three Fiber, three.js, node:test (`npm test` in `frontend/`).

**Spec:** `docs/superpowers/specs/2026-12-07-visual-redesign-stage-7-design.md` (read it with this plan).

## Global Constraints

- About 60 fps on High, 30 on Balanced; no per-frame allocation (scratch objects, as `armPose` does).
- Every tuning value lives in `frontend/src/belt/look.ts` (the look-settings file).
- The camera never moves for the sky change; no input is ever blocked by it.
- A robot is never away from its desk in its own desk view (visited, flown to, or within the cooldown after leaving).
- At most `LOOK.robotJobs.maxOut` robots out at once (1 normally; 2 allowed rarely). Station robots (`planner`, `finance`) never get jobs.
- Robot jobs never cause, delay or change a rocket launch.
- Reduced motion: no cinematic (instant sky, as today); a robot out is instantly at its desk.
- Public repo: no personal data in code, tests, comments or commits. Run `graphify update .` after code changes.

## Review Focus

1. **App opened mid-change or with storage blocked:** no stored mode → no cinematic, current mode instantly (Task 1 test `opening with no stored mode shows now`).
2. **Day/Night pressed while the cinematic plays:** the quick button fade takes over from where the scene is, no snap (Task 2 test `a choice change mid-cinematic uses the button fade`).
3. **Click an asteroid while its robot is far out:** robot seated before arrival, even when the flight is skipped with a click or Escape (Task 5 test `a skipped flight finds the robot seated`; Task 6 wiring snaps to seated when `flightState.skipRequested()`).
4. **Level-up moment on an asteroid whose robot is out:** robot goes home first, and no job starts there during it (Task 5 test `a level-up sends the robot home`).
5. **Grown asteroid (tier up to about 1.3x):** job paths still clear features, pads, bays and level-up pieces at every tier (Task 3 tests run every tier).

---

## Part A: day/night cinematic (PR 1, branch `visual-redesign-cinematic-a`)

### Task 1: Remembered mode and the opening rule

**Files:**
- Modify: `frontend/src/belt/dayNight.ts`
- Test: `frontend/tests/dayNight.test.ts`

**Interfaces:**
- Produces:
  - `loadShown(storage: Pick<Storage,"getItem"> | null): boolean | null` (key `"aicity.skyShown"`, values `"day"`/`"night"`, anything else or a throw → `null`)
  - `saveShown(storage: Pick<Storage,"setItem"> | null, night: boolean): void` (guarded, swallows throws)
  - `openingSky(o: { stored: boolean | null; night: boolean; choice: SkyChoice; reducedMotion: boolean }): { startNight: boolean; play: boolean }`

- [ ] **Step 1: Write the failing tests**

```ts
test("opening with no stored mode shows now", () => {
  assert.deepEqual(openingSky({ stored: null, night: true, choice: "auto", reducedMotion: false }), { startNight: true, play: false });
});
test("opening after sunset on Auto starts at day and plays", () => {
  assert.deepEqual(openingSky({ stored: false, night: true, choice: "auto", reducedMotion: false }), { startNight: false, play: true });
});
test("same mode as last time plays nothing", () => {
  assert.deepEqual(openingSky({ stored: true, night: true, choice: "auto", reducedMotion: false }), { startNight: true, play: false });
});
test("a pinned Day or Night never plays", () => {
  for (const choice of ["day", "night"] as const)
    assert.equal(openingSky({ stored: !(choice === "night"), night: choice === "night", choice, reducedMotion: false }).play, false);
});
test("reduced motion never plays", () => {
  assert.equal(openingSky({ stored: false, night: true, choice: "auto", reducedMotion: true }).play, false);
});
test("shown mode round-trips and survives broken storage", () => {
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  saveShown(s, true); assert.equal(loadShown(s), true);
  saveShown(s, false); assert.equal(loadShown(s), false);
  m.set("aicity.skyShown", "noon"); assert.equal(loadShown(s), null);
  const bad = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
  assert.equal(loadShown(bad), null); assert.doesNotThrow(() => saveShown(bad, true));
});
```

- [ ] **Step 2: Run** `cd frontend && npm test -- tests/dayNight.test.ts`. Expected: FAIL (`openingSky` not exported).
- [ ] **Step 3: Implement** the three functions in `dayNight.ts` next to `loadChoice`/`saveChoice`, same guard style.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: remember the last sky mode shown and decide the opening change`.

### Task 2: Play the opening change in the belt

**Files:**
- Modify: `frontend/src/belt/BeltScene.tsx:150-163` (the `space.setNight` effect)
- Modify: `frontend/src/belt/dayNight.ts` (one helper below)
- Test: `frontend/tests/dayNight.test.ts`

**Interfaces:**
- Consumes: Task 1's `loadShown`, `saveShown`, `openingSky`; existing `space.setNight(night, { instant, seconds })`, `fadeSecondsFor`.
- Produces: `skyStep(o: { first: boolean; opening: { startNight: boolean; play: boolean } | null; night: boolean; lastChoice: SkyChoice; choice: SkyChoice; reducedMotion: boolean }): Array<{ night: boolean; instant: boolean; seconds?: number }>`: the `setNight` calls to make, in order.

- [ ] **Step 1: Write the failing tests**

```ts
test("first frame with a pending change: instant old mode, then the slow change", () => {
  assert.deepEqual(
    skyStep({ first: true, opening: { startNight: false, play: true }, night: true, lastChoice: "auto", choice: "auto", reducedMotion: false }),
    [{ night: false, instant: true }, { night: true, instant: false, seconds: LOOK.dayNight.fadeSeconds }],
  );
});
test("first frame without a change: one instant call", () => {
  assert.deepEqual(
    skyStep({ first: true, opening: { startNight: true, play: false }, night: true, lastChoice: "auto", choice: "auto", reducedMotion: false }),
    [{ night: true, instant: true }],
  );
});
test("a choice change mid-cinematic uses the button fade", () => {
  assert.deepEqual(
    skyStep({ first: false, opening: null, night: false, lastChoice: "auto", choice: "day", reducedMotion: false }),
    [{ night: false, instant: false, seconds: LOOK.dayNight.buttonFadeSeconds }],
  );
});
test("sunset while open uses the slow change", () => {
  assert.deepEqual(
    skyStep({ first: false, opening: null, night: true, lastChoice: "auto", choice: "auto", reducedMotion: false }),
    [{ night: true, instant: false, seconds: LOOK.dayNight.fadeSeconds }],
  );
});
```

- [ ] **Step 2: Run** `npm test -- tests/dayNight.test.ts`. Expected: FAIL (`skyStep` not exported).
- [ ] **Step 3: Implement `skyStep`** in `dayNight.ts`; in `BeltScene`, compute `opening` once on the first ready frame (`openingSky` with `loadShown(window.localStorage guarded)`), apply each returned step to `space.setNight`, and `saveShown(storage, sky.night)` after every effect run. `space.setNight` already continues a fade from the current amount, so a mid-cinematic button press needs no change there.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat: on open after sunrise or sunset, show the old sky and play the change once`.

### Task 3: City lights switch on in a wave

**Files:**
- Modify: `frontend/src/belt/space/earth.ts:178-202` (surface shader)
- Modify: `frontend/src/belt/look.ts` (`earth` block)
- Create: `frontend/src/belt/space/lightWave.ts`
- Test: `frontend/tests/lightWave.test.ts`

**Interfaces:**
- Produces: `lightOnAt(jitter: number, brightness: number, look: { spread: number; megacityLead: number }): number`: the night amount (0..1, the shader's `1 - dayAmt`) at which a light with this jitter (0..1) and brightness (0..1, the light map's luminance) switches on. The GLSL mirrors it exactly; the shader's per-light jitter is a hash of the light-map texel (`floor(vUv * textureSize)`), so one light switches as a unit.
- New look values: `LOOK.earth.lightWave = { spread: 0.6, megacityLead: 0.25, edge: 0.06 }` (`edge` is the soft width of each switch).

- [ ] **Step 1: Write the failing tests**

```ts
test("every light is on by full night", () => {
  for (const j of [0, 0.5, 1]) for (const b of [0, 0.5, 1])
    assert.ok(lightOnAt(j, b, LOOK.earth.lightWave) + LOOK.earth.lightWave.edge <= 1);
});
test("lights are spread out, not all at once", () => {
  assert.ok(lightOnAt(1, 0.2, LOOK.earth.lightWave) - lightOnAt(0, 0.2, LOOK.earth.lightWave) >= 0.4);
});
test("bright cities come on earlier than dim ones with the same jitter", () => {
  assert.ok(lightOnAt(0.5, 1, LOOK.earth.lightWave) < lightOnAt(0.5, 0.1, LOOK.earth.lightWave));
});
test("never below zero (no light on in full day)", () => {
  assert.ok(lightOnAt(0, 1, LOOK.earth.lightWave) > 0);
});
test("the shader uses the same rule", () => {
  // earth.ts exports the fragment source for this check
  assert.match(EARTH_SURFACE_FRAGMENT, /uniform float waveSpread/);
  assert.match(EARTH_SURFACE_FRAGMENT, /uniform float megacityLead/);
});
```

- [ ] **Step 2: Run** `npm test -- tests/lightWave.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `lightOnAt` (on-point = small floor + jitter × spread − brightness × megacityLead, clamped so on-point + edge ≤ 1 and > 0), export the surface fragment source from `earth.ts` as `EARTH_SURFACE_FRAGMENT`, and replace `lights * (1.0 - dayAmt) * 3.0 * cityLights` with `lights * smoothstep(on, on + edge, 1.0 - dayAmt) * 3.0 * cityLights` using new uniforms `waveSpread`, `megacityLead`, `waveEdge`.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS, clean.
- [ ] **Step 5: Live check.** Start the app in Sample mode; set the stored mode to the opposite of now in the browser (`localStorage.setItem("aicity.skyShown", ...)`), reload, and screenshot Earth at 0, 7, 14 and 20 s. Show Steve. Record FPS from the perf window during the change on High and Balanced.
- [ ] **Step 6: Commit** `feat: city lights switch on and off in a wave with the edge of night`.

Part A ends: full verification pass (SPEC section 2), PR, Steve's look check.

---

## Part B: robot jobs system with one asteroid (PR 2, branch `visual-redesign-robot-jobs`)

### Task 4: The job table and paths (Opportunity Office first)

**Files:**
- Create: `frontend/src/belt/robotJobs.ts`
- Modify: `frontend/src/belt/look.ts` (new `robotJobs` block)
- Test: `frontend/tests/robotJobs.test.ts`

**Interfaces:**
- Consumes: `featureLayout(id)`, `FeatureSpot`, `AsteroidId` (`surfaceLayout.ts`); `Ground` (`growth/ground.ts`); `WORK_AT`, `deckToWork`, `DESK_SPOT` (`interior/workspace.ts`).
- Produces:
  - `type Gesture = "reach" | "wipe" | "tap" | "peer" | "wave" | "lap"`
  - `type JobStop = { feature: number /* index into featureLayout(id).features */; gesture: Gesture; seconds: [number, number] }`
  - `const JOBS: Partial<Record<AsteroidId, JobStop[][]>>` (each inner array is one job: one or two stops). Part B fills `jobs` only:
    `[[{feature:1 /*scanDish*/, gesture:"reach", seconds:[8,14]}], [{feature:0 /*observatoryDome*/, gesture:"peer", seconds:[8,14]}]]`
  - `jobPath(id: AsteroidId, job: number, ground: Ground): { points: THREE.Vector3[]; stops: { at: number /* 0..1 along path */; facing: number /* yaw */ }[] }`: deck coordinates, starting and ending at the chair (`WORK_AT`), hovering `LOOK.robotJobs.hover` above `ground.top`, ending each stop `LOOK.robotJobs.standOff` short of the feature's edge (`size`), facing it.
- New look values: `robotJobs = { hover: 0.35, standOff: 0.25, glideSpeed: 0.9, rushSpeed: 4.0, everySec: [120, 300], maxOut: 1, twoOutShare: 0.1, cooldownSec: 60 }`.

- [ ] **Step 1: Write the failing tests** (build `ground` from the real rock as `surfaceLayout.test.ts` and `growthClearance.test.ts` do, at every growth tier):
  - `job paths start and end at the chair`
  - `job paths never enter a feature, the pad, the visitor bay or the desk` (min distance from each path sample to each feature centre ≥ that feature's `size`, likewise pad and bay; desk keep-out from `deskSize.ts`)
  - `job paths stay above the rock and below hover + 0.3`
  - `job paths stay out of the desk-view camera line` (segment `DESK_SPOT.camera` → `DESK_SPOT.screen`, clearance 0.4)
  - `job paths clear level-up pieces at every tier` (reuse the piece boxes `growthClearance.test.ts` builds)
  - `every stop faces its feature` (yaw within 0.2 rad of the bearing to the feature centre)
- [ ] **Step 2: Run** `npm test -- tests/robotJobs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `jobPath` as a smooth curve (CatmullRom through chair → side gate past the deck edge behind the desk → stop(s) → back), sampled to points; route round blockers by adding a waypoint at the blocker's tangent, not by special cases per asteroid.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: robot job table and paths, Opportunity Office first`.

### Task 5: The belt-wide job schedule

**Files:**
- Create: `frontend/src/belt/robotJobSchedule.ts`
- Test: `frontend/tests/robotJobSchedule.test.ts`

**Interfaces:**
- Consumes: `JOBS`, `LOOK.robotJobs`, `mulberry32` (`interior/robotBrain.ts`).
- Produces:
  - `type JobRun = { id: AsteroidId; job: number; start: number; phase: "out" | "home" | "rush"; rushFrom?: number /* path progress when rush began */ }`
  - `class RobotJobSchedule { constructor(seed: number, ids?: readonly AsteroidId[]); tick(t: number, ctx: { visiting: BuildingId | null; hold: boolean; levelUp: BuildingId | null; reducedMotion: boolean; skip: boolean }): readonly JobRun[]; }`: returns the runs out now (reused array). `visiting` is the `insideId` from `BeltScene` (set from the click, so it covers the flight in). Leaving a visit starts that asteroid's cooldown.

- [ ] **Step 1: Write the failing tests:**
  - `at most maxOut robots out, two only rarely` (simulate 6 h at 10 Hz: never above 2; share of time with 2 out ≤ `twoOutShare` + 0.05)
  - `gaps between starts follow everySec` (mean between 120 and 300 s)
  - `a visited asteroid's robot is never picked`
  - `clicking an asteroid turns its run into a rush home` (phase `rush`, then gone within `pathLength / rushSpeed` ≤ 2.5 s for every job path, so it is seated before the ~3 s flight ends)
  - `a skipped flight finds the robot seated` (`tick` with `visiting` set and `skip` true, the flight skipped by a click or Escape → run removed at once); `reduced motion sends a robot home at once` (`reducedMotion` true → removed at once)
  - `no job during the cooldown after a visit` (cooldownSec)
  - `a level-up sends the robot home` (rush) and `no job starts while hold is true`
  - `only asteroids with jobs are picked` (Part B: only `jobs`)
  - `same seed, same schedule`
- [ ] **Step 2: Run** `npm test -- tests/robotJobSchedule.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** in the style of `trafficSchedule.ts` (pooled, seeded, no allocation per tick).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: belt-wide robot job schedule with rush home and cooldown`.

### Task 6: Robot motion and wiring

**Files:**
- Create: `frontend/src/interior/robotJobMotion.ts`
- Modify: `frontend/src/interior/AsteroidDesk.tsx` (pass `away` to `<Robot>`)
- Modify: `frontend/src/belt/BeltScene.tsx` (own one `RobotJobSchedule`, tick it once per frame, share runs through a small module store `robotJobRuns` like `deskLights`)
- Test: `frontend/tests/robotJobMotion.test.ts`

**Interfaces:**
- Consumes: `jobPath`, `JobRun`, `RobotAway` (`Robot.tsx`), `HOVER_HANDS`, `LAP_HANDS` (`robotPoses.ts`); the rise/sit timing shape from `vaultGreeting.ts`.
- Produces: `jobPoseAt(run: JobRun, t: number, path: ReturnType<typeof jobPath>, out: RobotAway): void`: writes position (workspace frame: `deckToWork` of the path point, relative to the chair), yaw, hands (gesture hand targets in the body frame) and `handWeight`; `active` false when seated. A rush follows the path back from `rushFrom` at `rushSpeed`.

- [ ] **Step 1: Write the failing tests:**
  - `no jumps at any step` (sample every 1/60 s across a full job and a rush from mid-path: position step ≤ `rushSpeed / 60 + 0.01`, hand step ≤ 0.05, yaw step ≤ 0.12 rad; same style as `vaultGreeting.test.ts`)
  - `starts and ends seated` (`active` false at start and end, handWeight eases 1 → 0 on sitting)
  - `each gesture moves the hands` (hand targets differ from `HOVER_HANDS` mid-stop for every `Gesture`)
  - `no allocation per call` (call 10 000 times; `global.gc` heap delta under 200 kB, as other tests do with `--expose-gc`)
- [ ] **Step 2: Run** `npm test -- tests/robotJobMotion.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `jobPoseAt`; wire `AsteroidDesk` to read its run from `robotJobRuns` each frame and fill a memoised `RobotAway`; in `BeltScene` pass `insideId`, `useHold()`, the running level-up moment's building id (`levelUp.running()`), `reducedMotion` and `skip: flightState.skipRequested()` to `tick`.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, `npm run lint`. Expected: PASS, clean.
- [ ] **Step 5: Live check.** Sample mode; set `LOOK.robotJobs.everySec` to `[5, 10]` locally (not committed); watch Opportunity Office from the belt, click it mid-job, and record a short screen capture for Steve. Check the desk view never shows the robot away. Record FPS on High and Balanced.
- [ ] **Step 6: Commit** `feat: robots glide out to their jobs and rush back when visited`.

Part B ends: full verification pass, PR, Steve's look check of the Opportunity Office robot.

---

## Part C: the other six asteroids (PR 3, branch `visual-redesign-robot-jobs-all`)

### Task 7: Six more job sets

**Files:**
- Modify: `frontend/src/belt/robotJobs.ts` (`JOBS`)
- Test: `frontend/tests/robotJobs.test.ts` (the Task 4 tests already loop over `JOBS`; add `every asteroid has two jobs`)

Jobs (feature indexes from `surfaceLayout.ts`):

| id | job 1 | job 2 |
|---|---|---|
| `mail` | hangars: stop above each `pad` (indexes 4, 5), `peer` | gantry (1), `tap` |
| `gym` | hoopTrack (0), `lap` (the path passes through the hoops' line) | pennantRover (1), `wipe` |
| `projects` | drillPit (0), `peer` | crane (1), `tap` |
| `relationships` | gardenBubble (3), `reach` | a cabin (0, 1 or 2 by seed), `tap` |
| `career` | runway (0), glide its length then `peer` at the end | windsock (1), `tap` |
| `library` | crystalSpires (0), `wipe` | dish (1), `reach` |

- [ ] **Step 1:** Add `every asteroid has two jobs` and run `npm test -- tests/robotJobs.test.ts`. Expected: FAIL.
- [ ] **Step 2:** Fill `JOBS`. Post Office hangar stops sit on the rim above the hangar mouth (top spot), not on the flank.
- [ ] **Step 3: Run** the test file. Expected: PASS (all clearance tests now cover all seven, every tier).
- [ ] **Step 4: Commit** `feat: robot jobs for every asteroid`.

### Task 8: The Post Office wave

**Files:**
- Modify: `frontend/src/belt/robotJobSchedule.ts`, `frontend/src/interior/robotJobMotion.ts`
- Modify: `frontend/src/belt/traffic/Traffic.tsx` (publish the tick's `launched` list to a read-only store; nothing else changes)
- Test: `frontend/tests/robotJobSchedule.test.ts`, `frontend/tests/robotJobMotion.test.ts`

**Interfaces:**
- `tick` ctx gains `launchedFrom: readonly string[]` (spot names that launched this tick, read only). `JobRun` gains `waveUntil?: number`.

- [ ] **Step 1: Write the failing tests:** `a launch from a Post Office hangar while its robot is at the hangars starts a wave` (`waveUntil` = t + 2.5), `no launch, no wave`, `robot jobs never change the traffic schedule` (run the traffic schedule with and without robot jobs ticking: identical launches).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement**; the wave turns the robot toward the rising rocket and swaps the gesture to `wave` until `waveUntil`.
- [ ] **Step 4: Run** `npm test`, typecheck, lint. Expected: PASS, clean.
- [ ] **Step 5: Live check** of all seven from the belt (short capture), FPS on both quality settings.
- [ ] **Step 6: Commit** `feat: the Post Office robot waves off rockets that launch while it works`.

Part C ends: full verification pass, PR, then update SPEC.md section 7 (stage 7 complete; SPEC.md is gitignored, never committed) and write the handoff note.
