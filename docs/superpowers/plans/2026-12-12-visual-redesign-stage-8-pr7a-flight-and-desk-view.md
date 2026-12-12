# Stage 8 PR 7a: Faster Station Flight and "Desk view" Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the faster station flight the owner approved, with tests that fit it, and add a labelled "Desk view" button at the top left of every computer page.

**Architecture:** The flight change already exists as uncommitted trial code on branch `try-faster-station-flight` (`look.ts`, `stationRoute.ts`); Task 1 finishes and tests it. The button is one small component in the page frame whose position follows the rail width.

**Tech Stack:** React, TypeScript, Three.js, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-12-stage-8-pr7a-flight-and-desk-view-design.md`

## Global Constraints

- Limits: `maxTurnRate` 1.8, `maxSpeedChange` 72, `maxTurnRateChange` 10, `insideBoost` 1.15.
- Targets: `toStationSeconds` 4.9, `fromStationSeconds` 4.4, `roomToRoomSeconds` 5.3 (unchanged).
- Real times from the home view: in about 6.8 s, out about 5.7 s.
- Asteroid flights do not change.
- Button label exactly `Desk view`; `Back to the room` is removed; Esc keeps working.
- Every "how much" value lives in `frontend/src/belt/look.ts`.
- No user's name or personal detail in any tracked file.
- Commands run from `frontend/` unless stated.

## Review Focus

1. Back or Escape pressed mid-flight (very short legs, shorter than the easing): the flight still finishes, with no NaN pose and no jump.
2. First Vault visit: the camera must arrive exactly as the robot sits down.
3. "Desk view" with unsaved edits: asks first, as Back does today.
4. Rail opening or closing: the button moves with the page and never sits under the rail.
5. Snow on: the button stays clickable and clear of the tree and the snowman.

---

### Task 1: Faster station flight, finished and tested

**Files:**
- Modify: `frontend/src/belt/look.ts`, `frontend/src/belt/stationRoute.ts`
- Test: `frontend/tests/stationRoute.test.ts`, `frontend/tests/flightLimits.test.ts`

**Interfaces:**
- Produces: `LOOK.flights.easeSeconds: 0.4` and `LOOK.flights.insideSurge: 1.15` (moved from the constants `EASE_SECONDS` and `SURGE` in `stationRoute.ts`). `EASE_HZ` and `MIN_CRUISE` stay constants, `MIN_CRUISE` with a one-line comment.

- [ ] **Step 1: Rename the branch**

Run (repo root): `git branch -m stage-8-pr7a-flight-desk-view`

- [ ] **Step 2: Update the tests that encode the old speed**

In `stationRoute.test.ts`:

```ts
// "durations match LOOK": the two station flights can't reach their targets once eased,
// so replace their equalities with these (hold, room-to-room and vault checks stay).
assert.ok(into.duration > 6.5 && into.duration < 7.1);
assert.ok(out.duration > 5.4 && out.duration < 6.0);
// the door visit's last equality becomes:
assert.ok(door.duration > into.duration);

// "no stop-and-go": the lurch bound follows the limits
const lurch = LOOK.flights.limits.maxSpeedChange * LOOK.flights.insideBoost * DT * 1.1;
assert.ok(Math.abs(speed - prevSpeed) < lurch, `...same message...`);

// "no side-to-side sway": the turn bound follows the limits
assert.ok(maxRate < LOOK.flights.limits.maxTurnRate * LOOK.flights.insideBoost, `...same message...`);
```

In `flightLimits.test.ts`, "still only during the stops it declares": tolerance `0.1` becomes `0.3` (an eased start stays near rest a little longer).

- [ ] **Step 3: Add the new tests**

`stationRoute.test.ts`:

```ts
test("every push and brake builds up gradually", () => {
  // Change in acceleration from one frame to the next; without easing it measures about 110.
  for (const [name, r] of allRoutes()) { /* sample at DT, take speed, then acceleration */
    assert.ok(worstStep < 55, `${name}: ${worstStep.toFixed(1)}`);
  }
});

test("flying in, the speed rises once and falls once after the door", () => {
  // Both rooms, from home, behind (0,5,-40), beside (60,10,0) and high behind (0,13.8,-19.7).
  // From hatch stop end + 0.1 s, speed every 0.1 s (central difference), floored at 2.
  // Up to the fastest sample: highest so far / current <= 1.3.
  // After it, ignoring the last 3 samples: current / lowest so far <= 1.3.
});

test("a flight turned round partway still finishes", () => {
  const into = routeIn("planner", BELT, { stopAtDoor: false });
  for (const share of [0.02, 0.3, 0.6, 0.98]) {
    const r = routeOut("planner", into.sample(into.duration * share), BELT);
    assert.ok(Number.isFinite(r.duration) && r.duration > 0);
    for (const t of times(r)) assert.ok(Number.isFinite(r.sample(t).position.lengthSq()));
    assert.ok(near(r.sample(r.duration).position, BELT.position, 1e-5));
  }
});
```

- [ ] **Step 4: Run the tests to see what still fails**

Run: `npm test`
Expected: FAIL only on "a route's duration is its legs plus its holds" and the vault equality (the glide is capped at 2.15 s instead of 2.2 s).

- [ ] **Step 5: Fix the glide and move the two values**

In `stationRoute.ts` add `const atLeast = (plan: Plan, seconds: number): Leg => plan.leg(Math.max(plan.minSeconds, seconds));` and use it for both the vault glide in `legsToRoom` and the leg in `routeBetween`. Move the two values into `look.ts`, and update the `limits` and `toStationSeconds` comments so they describe the new speed.

- [ ] **Step 6: Run the checks**

Run: `npm test && npx tsc --noEmit -p . && npm run build`
Expected: 0 failures, no type errors, build succeeds.

- [ ] **Step 7: Commit (repo root)**

```bash
git add frontend/src/belt frontend/tests docs/superpowers
git commit -m "feat: faster station flight with gentler starts and stops"
```

### Task 2: "Desk view" button

**Files:**
- Create: `frontend/src/desktop/DeskViewButton.tsx`
- Modify: `frontend/src/desktop/ScreenPage.tsx`, `Rail.tsx` (remove the `onBack` prop and its row), `railKeys.ts`, `screenPage.css`
- Test: `frontend/tests/railKeys.test.ts`

**Interfaces:**
- Produces: `deskViewLeft(open: boolean): number` in `railKeys.ts` (page left padding 14 + `railWidth(open)` + gap 18); `DeskViewButton({ open: boolean; onBack: () => void })`.

- [ ] **Step 1: Write the failing test**

```ts
test("the Desk view button sits just right of the rail, open or closed", () => {
  assert.equal(deskViewLeft(false), 96);
  assert.equal(deskViewLeft(true), 280);
});
```

- [ ] **Step 2: Run it** — `npm test` — Expected: FAIL, `deskViewLeft` not exported.

- [ ] **Step 3: Implement**

A `<button type="button" className="page__deskview">` with the `back` icon and `Desk view`, rendered in `ScreenPage` between `Rail` and the app pane (so Tab reaches it after the rail). CSS: absolute, `top: 24px`, `z-index: 3`, the same glass as the panels, visible focus ring, `left` transition equal to `LOOK.screens.rail.seconds`, none under reduced motion. `onBack` is the page's existing prop, so the unsaved-edits question is unchanged.

- [ ] **Step 4: Run the checks** — `npm test && npx tsc --noEmit -p . && npm run build` — Expected: all pass.

- [ ] **Step 5: Commit (repo root)**

```bash
git add frontend/src/desktop frontend/tests/railKeys.test.ts
git commit -m "feat: Desk view button on every computer page"
```

### Task 3: Check it for real and hand over

- [ ] **Step 1:** Run the full fresh set from the repo root (backend tests, hook tests, lint, format, types, frontend tests and build, gitleaks over history, blocked words). Expected: all clean.
- [ ] **Step 2:** Live check in Sample mode on scratch data (ask the owner before pausing the Dock app; confirm with `scripts/app.py status` that it restarted). Every building's page: button visible, rail closed and open, snow on; click it; Esc; with an unsaved edit it asks first. Fly into both station rooms and out, and do the first Vault visit.
- [ ] **Step 3:** One review of the whole branch on the most capable model; fix what it finds.
- [ ] **Step 4:** Update the private `SPEC.md` (flight times and limits replace the 2026-12-02 ones; Desk view button), write the handoff note, run `graphify update .`.
- [ ] **Step 5:** Open the pull request with a code-only description; merge and update the app only after the owner says yes and has looked at the flight and button.
