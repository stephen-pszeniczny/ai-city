# Visual Redesign, Stage 2: Station Flights Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make flights into and out of the station read like a smooth drone tour: fly toward the hatch door, slow to a stop, the door slides open so the inside shows, fly in and bend left (Mission Control) or right (the Vault), with no jerks and no cutting into the hull.

**Architecture:** Station routes stay pure maths in `belt/stationRoute.ts` (tested without a GPU). A new pure `flightMetrics.ts` measures speed, turn rate and their changes along any route, so "no jerks" becomes a number the tests enforce. A new pure `hatchDoor.ts` holds the door's open/close timing; the station model gets sliding door panels and a doorway view into the interior. `CameraRig.tsx` schedules the door from the route's declared stops.

**Tech Stack:** TypeScript, React Three Fiber, three.js 0.187, `node --test`. No new dependencies (no animation library: paths and door are maths).

**Spec:** `docs/superpowers/specs/2026-12-01-visual-redesign-design.md` (stage 2), and the private spec's section 7 "Station flights" (revised 2026-12-01).

## Evidence this plan is built on (measured 2026-12-02 on the existing routes, 60 samples a second)

- Into Mission Control: at the inside/outside model swap (t about 3.9 s of 6.0 s, camera at about x -0.5, y 0.5, z 2.5, inside the hatch tunnel) the camera moves at 9 units/s and turns at 1.1 rad/s. That is the "jerk and strange rotation" at the door.
- Turn-rate change peaks at 6.5 rad/s² entering the Mission Control room (t 5.05 s) and 10.4 rad/s² in the Vault hallway before the door. The path's smooth middle is about 0.3 to 1.3 rad/s².
- Speed changes peak at about 35 units/s² near z 25 (outside speed blending into inside speed), and speed bottoms out at 3 units/s late in the flight.
- Headless frame times during a flight show no hitch (two 33 ms frames at the start only): the problem is the path, not rendering.
- Geometry facts: the hatch is on the hub's +z side; the station's outer ring (radius 6.6, tube 0.62) circles the hub in the x = 0 plane, so a path straight along the hatch axis would hit the ring at z about 6.6; the approach must reach the hatch axis inside the ring (r under 5.98). The outer hatch is a stub (cylinder radius 0.75, z 1.65 to 2.95) closed by a dark disc at z 1.9; the inside model's hatch frame is at z 3.05; the camera swaps models at |z| < 2.55.

## Global Constraints

- One stop only on the way in: at the hatch door, while it opens (the first-visit Vault door stop stays a second, separate stop). Everything else is one continuous curve with no stop-and-go.
- Gradual direction changes; never cuts into the hull; flying out mirrors flying in.
- Responses under 400 ms; about 60 fps on High (average at least 55) during flights, measured with `window.__aicityPerf()`.
- Reduced motion jumps instead of flying; a click or Escape during a flight skips to its end, with the door left open and state consistent.
- All "how much" settings live in `frontend/src/belt/look.ts`. No new dependencies. No personal data or day-job content in any tracked file.
- Stage 1 tokens and the shared font apply to anything drawn in the DOM; 3D colours follow the existing station palette.

## Review Focus

- Skipping (click or Escape) at each point of a flight: before the dock, during the hatch hold, inside, and during the Vault door hold; the door must end open and the camera exactly on the room pose.
- Interrupting an inbound flight with Back (a route that starts outside, or at the dock, or mid-hub) must not teleport or pass through the hull.
- Flying in again after a flight out finished: the door must be closed again at the start, then open on cue.
- Starting a flight from a belt view directly behind or beside the station: the approach still lines up with the hatch gradually and stays clear of the ring.
- Reduced motion: no door animation, camera jumps, door state open, no stuck hold timers.

---

## File Structure

- Create `frontend/src/belt/flightMetrics.ts`: path metrics.
- Create `frontend/src/belt/hatchDoor.ts`: door state and timing (pure).
- Create `frontend/src/belt/hatchDoorMesh.ts`: the door panels and the doorway view (three.js).
- Modify `frontend/src/belt/stationRoute.ts`, `frontend/src/belt/CameraRig.tsx`, `frontend/src/belt/look.ts`, `frontend/src/belt/station.ts`, `frontend/src/belt/BeltScene.tsx`, `frontend/src/belt/BeltCanvas.tsx`, `frontend/src/interior/stationLayout.ts`.
- Tests: `frontend/tests/flightMetrics.test.ts`, `hatchDoor.test.ts`, `flightLimits.test.ts` (new); `stationRoute.test.ts` (updated).

---

### Task 1: Flight metrics

**Files:**
- Create: `frontend/src/belt/flightMetrics.ts`
- Modify: `frontend/src/belt/look.ts`
- Test: `frontend/tests/flightMetrics.test.ts`

**Interfaces:**
- Produces: `type PathMetrics = { duration: number; maxSpeed: number; maxSpeedChange: number; maxTurnRate: number; maxTurnRateChange: number; stopSeconds: number }`; `pathMetrics(sample: (t: number) => Pose, duration: number, fps?: number): PathMetrics` (`Pose` from `flightPath.ts`; default fps 60; speed in units/s, speed change in units/s², turn rate in rad/s from the change of the look direction, turn-rate change in rad/s²; `stopSeconds` is total time with speed under 0.05 units/s). `LOOK.flights.limits = { maxSpeedChange: 18, maxTurnRate: 0.9, maxTurnRateChange: 2.5 }` (starting values; see Task 3).

- [ ] **Step 1: Write failing tests** in `flightMetrics.test.ts`: a straight constant-speed path of 10 units over 5 s gives `maxSpeed` about 2, `maxSpeedChange` near 0, `maxTurnRate` 0; a path that is still for 1 s in the middle reports `stopSeconds` about 1; a camera that yaws a steady 1 rad/s reports `maxTurnRate` about 1 and `maxTurnRateChange` near 0; a path that jumps from 0 to 4 units/s in one frame reports `maxSpeedChange` about 240; `duration` 0 or `fps` 0 or NaN samples return all zeros and never NaN; a single-sample path returns zeros.
- [ ] **Step 2:** Run `cd frontend && node --test tests/flightMetrics.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `pathMetrics` as above, finite-difference, ignoring non-finite samples. Add `flights.limits` to `LOOK` with a comment on what each number protects.
- [ ] **Step 4:** Run the new test, `npm test`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: flight metrics and smoothness limits`.

### Task 2: Route stops (refactor, no behaviour change)

**Files:**
- Modify: `frontend/src/belt/stationRoute.ts`, `frontend/src/belt/CameraRig.tsx`
- Test: `frontend/tests/stationRoute.test.ts`

**Interfaces:**
- Consumes: existing `Route`, `route()`, `doorRoute()`.
- Produces: `type RouteStop = { kind: "hatch" | "vault"; at: number; hold: number }`; `Route = { duration: number; sample(t: number): Pose; stops: RouteStop[] }` (replaces `doorStop`); `route(legs: Leg[], holds: number[]): Route` where `holds.length === legs.length - 1` (throws `RangeError` otherwise).

- [ ] **Step 1:** Update the existing test "first vault visit stops before the door" to read `r.stops` (one stop of kind `"vault"`, same assertions on position, hold and facing), and `routeIn("finance", BELT, { stopAtDoor: false }).stops` equals `[]`. Add: `route()` with mismatched hold count throws `RangeError`; a route's `duration` equals the sum of its legs plus holds.
- [ ] **Step 2:** Run `node --test tests/stationRoute.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Generalise `route()` to N legs with holds and make `stops` carry the start time and length of each hold (kind `"vault"` for the existing one). Replace the `doorStop` use in `CameraRig.tsx` (`claimVault(now + route.doorStop.at * 1000)`) with a loop over `route.stops` that does the same for kind `"vault"`. No change to any path.
- [ ] **Step 4:** Run `npm test` and `npm run typecheck`. Expected: PASS, all existing route tests unchanged in meaning.
- [ ] **Step 5:** Commit `refactor: routes declare their stops`.

### Task 3: Dock stop and smooth bend (the new inbound path)

**Files:**
- Modify: `frontend/src/belt/stationRoute.ts`, `frontend/src/belt/look.ts`, `frontend/src/interior/stationLayout.ts`
- Test: `frontend/tests/flightLimits.test.ts` (new), `frontend/tests/stationRoute.test.ts`

**Interfaces:**
- Consumes: `pathMetrics`, `LOOK.flights.limits` (Task 1); `RouteStop`, `route(legs, holds)` (Task 2).
- Produces: `HATCH_DOCK` in `stationLayout.ts`: `{ x: 0, y: number /* EYE + 0.25 */, z: 5.2 }` (inside the ring's inner radius 5.98 so the hatch axis is reachable); `LOOK.flights.hatchDoor = { holdSeconds: 1.8, openSeconds: 1.4, closeSeconds: 1.0 }`; `routeIn`, `routeOut`, `routeBetween` unchanged in signature; every route that starts outside the station now has a first stop `{ kind: "hatch", at, hold: LOOK.flights.hatchDoor.holdSeconds }` located at `HATCH_DOCK`, camera still and looking at the hatch centre during the hold; a first-visit Vault flight has two stops, hatch then vault, in that order.

- [ ] **Step 1: Write failing tests.**
  - `flightLimits.test.ts`: for each of these routes (from `BELT`, from a belt view behind the station (0, 5, -40), from beside it (60, 10, 0), into `planner` and `finance`, out to `BELT`, between rooms, first-visit Vault with `stopAtDoor: true`): `pathMetrics` stays within `LOOK.flights.limits` for `maxSpeedChange`, `maxTurnRate`, `maxTurnRateChange`; `stopSeconds` equals the sum of the declared holds within 0.1 s.
  - `stationRoute.test.ts`: every route in from outside has `stops[0].kind === "hatch"` with the camera within 0.05 units of `HATCH_DOCK` and speed under 0.05 for the hold; `routeBetween` and routes that start inside the station have no hatch stop; the camera never goes inside the hull before the hatch stop ends (distance from the hull box greater than 0.5 until the hold finishes); the camera is on the hatch axis (|x| under 0.05) at the dock and after the hold bends toward the room's side (x sign matches Mission Control negative, Vault positive) without leaving the hub/hallway line; update "no stop-and-go" to allow exactly the declared stops; update "durations match LOOK" to include holds.
- [ ] **Step 2:** Run both files. Expected: FAIL (the current routes exceed the limits and have no hatch stop).
- [ ] **Step 3:** Rebuild the inbound path of `routeIn` as: approach leg (the existing wide arc, ending at `HATCH_DOCK`, easing to rest), the hatch hold, then an inside leg from rest through the hatch, round the hub and down the hallway to the room (the existing hallway points, reshaped so the bend starts after the camera has passed the hatch and the turn rate rises and falls smoothly). Rebuild `routeOut` as the mirror (inside leg out to the dock, hold while the door is already open, approach leg back). First-visit Vault: three legs and two holds. Total time of a flight in stays within `LOOK.flights.toStationSeconds` plus the holds. If a limit in `LOOK.flights.limits` cannot be met without breaking another constraint, loosen that one limit by the smallest amount and record why in your report; never loosen more than 1.5x.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: fly to the hatch, stop at the dock, bend into the room`.

### Task 4: Hatch door timing and scheduling

**Files:**
- Create: `frontend/src/belt/hatchDoor.ts`
- Modify: `frontend/src/belt/CameraRig.tsx`
- Test: `frontend/tests/hatchDoor.test.ts`

**Interfaces:**
- Consumes: `RouteStop` (Task 2), `LOOK.flights.hatchDoor` (Task 3).
- Produces: `hatchDoor.amount(nowMs: number): number` (0 closed to 1 open, eased); `hatchDoor.openAt(startMs: number): void`; `hatchDoor.closeAt(startMs: number): void`; `hatchDoor.snapOpen(): void`; `hatchDoor.snapClosed(): void`; `hatchDoor.isOpen(nowMs: number): boolean` (amount above 0.95); `hatchDoor.resetForTests(): void`. In-memory only.

- [ ] **Step 1: Write failing tests:** closed by default (`amount(0) === 0`); `openAt(1000)` gives 0 at 1000, about 0.5 at 1000 plus half of `openSeconds`, 1 at and after `1000 + openSeconds * 1000`; amount never decreases while opening and never exceeds 1; `closeAt` mirrors it; calling `openAt` mid-close continues from the current amount without a jump (amount at the call time equals amount just before); `snapOpen` and `snapClosed` give exactly 1 and 0 at any time; NaN or negative times return 0 or 1 safely and never NaN.
- [ ] **Step 2:** Run `node --test tests/hatchDoor.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `hatchDoor` as a small state machine (target, start time, start amount, duration). In `CameraRig.tsx`: for each stop of kind `"hatch"` call `hatchDoor.openAt(now + stop.at * 1000)`; when a route out finishes or passes the dock, call `hatchDoor.closeAt(...)`; on skip or reduced motion call `hatchDoor.snapOpen()` when ending inside a room and `snapClosed()` when ending on the belt.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: hatch door timing`.

### Task 5: Door panels and the view into the station

**Files:**
- Create: `frontend/src/belt/hatchDoorMesh.ts`
- Modify: `frontend/src/belt/station.ts`, `frontend/src/belt/BeltScene.tsx`, `frontend/src/belt/BeltCanvas.tsx`

**Interfaces:**
- Consumes: `hatchDoor.amount(nowMs)` (Task 4); `HATCH_DOCK` and `HATCH` from `stationLayout.ts`.
- Produces: `createHatchDoor(kit: Kit): { group: THREE.Group; update(amount: number): void; doorway: THREE.Mesh /* mask disc */ }`; the dark end disc at z 1.9 in `station.ts` is removed (the door replaces it).

- [ ] **Step 1:** Add a test (pure, no GPU) that `update(0)` places the two panels so together they cover the doorway disc (radius 0.74) with no gap wider than 0.01, and `update(1)` leaves the doorway clear (no panel inside radius 0.74); intermediate amounts move monotonically. Use a plain-data panel layout function exported from the module so the test can read it.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Build two sliding half-disc panels in the stub's mouth (slide sideways behind the rim, never into the camera's path along the hatch axis), in the station palette with the blue glow ring already at z 2.97. In `BeltScene.tsx`'s `useFrame`, call `update(hatchDoor.amount(performance.now()))`.
- [ ] **Step 4: The view inside.** While the door is more than 5% open and the camera is outside the station, show the inside only through the doorway: enable the stencil buffer on the Canvas (`gl={{ stencil: true }}`), draw the doorway disc as a mask (no colour, no depth write, writes stencil 1, renders before the interior), set the interior's materials to draw only where the stencil is 1 and to ignore the outer hub's depth there, make the interior group visible, and keep the existing full swap (outside hidden, inside shown) once the camera is inside. When the camera is inside, every interior material must draw normally. If one focused attempt does not render correctly inside the frame budget, use the fallback: replace the mask with a lit panel at the doorway showing the hub's inner wall and lights, and say in your report which was used.
- [ ] **Step 5:** Run `npm test`, `npm run typecheck`, `npm run build`. The controller verifies the visuals live (Task 6).
- [ ] **Step 6:** Commit `feat: sliding hatch door with a view into the station`.

### Task 6: Real-run verification (controller-owned)

- [ ] **Step 1:** On the throwaway server (`http://127.0.0.1:5173` only, no backend), trigger flights with `history.pushState` to `/b/planner` and `/b/finance` and back to `/`; record per-frame times and, with the probe from `pathMetrics`, the real camera path; compare against the measured baseline above in a before/after table.
- [ ] **Step 2:** Screenshots at the dock before the door opens, with the door half open, fully open, and just after entering; read `window.__aicityPerf()` during a flight; check skip (click mid-flight), Back mid-flight, a second flight in after one out, and reduced motion.
- [ ] **Step 3:** Update the private spec's flights lines (door shown through the doorway only), write the handoff note with the scorecard, open the pull request (do not merge).

---

## Self-review

- **Spec coverage:** fly toward the door, slow, door slides open, inside visible, then fly in and bend left or right (Tasks 3, 4, 5); gradual changes with no jerks, enforced as numbers (Tasks 1, 3); flying out mirrors it (Task 3); never cutting into the hull (Task 3 tests); one stop only (Task 3 tests); reduced motion and skip (Task 4, Review Focus).
- **Types:** `RouteStop` and `route(legs, holds)` defined in Task 2 are used in Tasks 3 and 4; `LOOK.flights.hatchDoor` defined in Task 3 is used in Task 4; `hatchDoor.amount` defined in Task 4 is used in Task 5.
- **Review Focus** lines map to tests: skip and snap (Task 4), mid-flight Back and route starts (Task 3 limits and hull tests), second flight in (Task 4 `closeAt` and Task 6), approach from behind and beside (Task 3), reduced motion (Task 4).
- **Plan calls (flag to owner):** the three limit values; dock position (0, 5.2); door timings 1.8 s hold, 1.4 s open; the doorway view technique with its fallback; this plan changes the spec rule "inside and outside never visible together" to "only through the doorway".
