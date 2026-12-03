# Visual Redesign, Stage 5: Interiors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every place the robots work feel real from level 1: a much more detailed open desk under the stars on each asteroid, realistic and more spacious Mission Control and Vault rooms with a rounded control desk that has the computer built in, robots that no longer phase through their chairs, and a Vault hallway where the robot is close enough to see.

**Architecture:** Each piece gets a pure layout module (sizes, positions, clearances; tested without a GPU) and thin React Three Fiber builders on top, the pattern stages 3 and 4 used. Part A (Tasks 1 to 3) is one pull request: the asteroid desk and the robot's chair. Part B (Tasks 4 to 7) is a second pull request: the station rooms, the Vault hallway and the level rule. Screenshots go to the owner after each part.

**Tech Stack:** TypeScript, React Three Fiber, three.js 0.187, procedural geometry, `node --test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-01-visual-redesign-design.md` (stage 5, the computer-screen rules for what stays clickable) and the private spec's section 7 visual redesign block ("Interiors", "Computers").

## Owner decisions already made

- The asteroid desk setting is the open desk under the stars, much more detailed: a wide curved desk, a main screen, two decorative vertical side monitors, a glowing pad edge.
- Mission Control and the Vault: realistic interior walls, more windows, a wide ergonomic rounded control-panel desk with the computer built in, a more spacious and welcoming room, stray buttons removed (every piece has a purpose), the moving wall panels kept and made more realistic.
- Robots no longer phase through the chair: the chair back bends with the lean.
- Vault flight: the robot is closer in the hallway, or the hallway is wider.
- Level rule: every room is fully realistic from level 1; levelling up adds features (windows, panels, depth), not first-time realism.
- Desk screens are for show; clicking one opens the full-screen page (the pages themselves are stage 8). No sound.
- Proportions from stage 4: robot and desk at `WORK_SCALE` 0.6825 on a fixed deck of radius `DECK_R` 2.7.
- Plan review (owner, 2026-12-02): the desk may grow about 10 percent even on the smaller deck (controller's reading of "5-100%"; the deck itself stays 2.7); the desk is upgraded with personalised items for each location; the station rooms look quite modern, like the inside of a mission control or a spaceship; the Vault hallway is widened so the robot on its chair fits inside the hallway instead of in the wall.

## Global Constraints

- Never laggy: about 60 fps on High (average at least 55 via `window.__aicityPerf()`), at least 30 on Balanced; responses under 400 ms. Built once and shared (materials and geometry cached per kit); Balanced trims detail (`qualityPreset`: `particleScale`, `effectScale`).
- Stylised with a thin layer of realism; lighting is the biggest lever; night slightly darker but never hides detail; one city: shared lighting, glass and motion kit, unique parts, no copy-paste.
- All "how much" values in `frontend/src/belt/look.ts`, in a new `LOOK.interiors` section.
- Every screen and desk stays clickable as its building (existing click helpers: drags over 5 px ignored, robot clicks go to the robot).
- The camera views do not move unless a task says so: `DESK_SPOT` (asteroid desk view and `screenCamera`), `roomView` (station rooms), the Vault greeting framing. The asteroid desk and everything on it stay on the fixed deck and out of the approach path.
- Existing tests keep passing: growth clearance (`moduleClearance`, `growthClearance`, `moduleGrowth`), flights (`flightPath`, `flightLimits`, `hatchDoor`, `vaultKey`), `vaultGreeting`, `surfaceLayout` (desk cone), `workScreen`, `deskTheme`, `robotBrain`.
- No new dependencies. No personal data in tracked files; screenshots in Sample mode.

## Review Focus

- The robot clipping anything: the chair back at every lean (stretch, read, cheer, hop), the curved desk's inner edge when the robot swivels, the side monitors when it turns.
- The full-screen click: clicking the new main screen, the side monitors and the built-in console computer opens the building's page; a drag still turns the camera.
- The camera views: the asteroid desk view still shows the robot small with the screen readable; the station room view frames the new console; the hallway greeting shows the robot clearly.
- Level-up interior pieces (`wallScreens`, `mapTable`, `depositBoxes`, `goldShelf`, `goldVaultDoor`) placed against the old walls: they must sit on the new walls, not float or sink into windows.
- Frame rate in the rooms on Balanced: more windows and wall detail must not cost the budget.

---

## Part A: the asteroid desk and the chair (one pull request)

### Task 1: Curved desk layout (pure)

**Files:**
- Create: `frontend/src/interior/deskLayout.ts`
- Modify: `frontend/src/interior/deskSize.ts` (keep `SCREEN`; the straight `DESK` stays for the station rooms until Task 5)
- Test: `frontend/tests/deskLayout.test.ts`

**Interfaces:**
- Produces: `CURVED_DESK` `{ innerR: number; depth: number; sweepDeg: number; topY: number; centreZ: number }` (work units, centred on the robot's seat); `SIDE_MONITORS: { angleDeg: number; width: number; height: number }[]` (two, mirrored); `PAD` `{ radius: number; edgeGlowWidth: number }` (the round platform the desk and chair stand on); `deskFootprint(): { maxRadius: number }` measured from the work origin.

- [ ] **Step 1: Write the failing tests** (`deskLayout.test.ts`):
  - the curved desk, side monitors and pad fit on the fixed deck: `deskFootprint().maxRadius * WORK_SCALE + WORK_AT radial offset <= DECK_R - 0.15`;
  - the main screen keeps its size and place (`SCREEN` 1.28 x 0.8 at `MONITOR_AT`) so `DESK_SPOT.screenCamera` still frames it;
  - the side monitors are vertical (height > width), mirrored (`angleDeg` = ±a with 35 <= a <= 60), and stand on the desk top (inside the arc);
  - the desk's inner edge leaves the robot room to swivel: `innerR >= BODY_R + 0.12` from the seat;
  - starting values: `innerR` 0.68, `depth` 0.64, `sweepDeg` 150, `topY` 0.75 (the current desk height); the desk's outer radius is about 10 percent larger than a 0.62/0.58 desk (owner: the desk may grow about 10 percent).
- [ ] **Step 2: Run** `cd frontend && node --test tests/deskLayout.test.ts`; expected FAIL (module missing).
- [ ] **Step 3: Implement `deskLayout.ts`** with the values above; tune only if a test fails, and say which in the report.
- [ ] **Step 4: Run** the same command; expected PASS. Run `npm test`; expected all pass.
- [ ] **Step 5: Commit** `feat: curved desk layout for the asteroid desks`.

### Task 2: The open desk under the stars (builders)

**Files:**
- Create: `frontend/src/interior/CurvedDesk.tsx`, `frontend/src/interior/SideMonitor.tsx`
- Modify: `frontend/src/interior/AsteroidDesk.tsx` (use the curved desk, the side monitors and the pad), `frontend/src/interior/DeskProps.tsx` (place props on the curved top), `frontend/src/belt/look.ts` (`LOOK.interiors.desk`: pad edge glow strength, side-monitor brightness, desk trim light)
- Test: `frontend/tests/asteroidDesk.test.ts`

**Interfaces:**
- Consumes: Task 1 (`CURVED_DESK`, `SIDE_MONITORS`, `PAD`).
- Produces: `<CurvedDesk />`, `<SideMonitor side="left" | "right" />` (decorative animated content from the existing `WallPanels` canvas drawers `drawBars` and `drawWave`, never real data).

- [ ] **Step 1: Write the failing tests** (build the scene graph headlessly as `growth.test.ts` does):
  - the asteroid desk contains a curved desk (a mesh named `curvedDesk`), two side monitors, the main monitor and a pad with an edge-glow mesh;
  - every new part is clickable as its building (same rule as `growth.test.ts` "every part is clickable as its building");
  - the props (mouse, plant, lamp, cable, the projector while unbuilt) sit on the desk top (y within 0.02 of `topY`) and inside the arc;
  - on Balanced the side monitors' canvases are half size and the pad glow uses `effectScale`.
- [ ] **Step 2: Run** `node --test tests/asteroidDesk.test.ts`; expected FAIL.
- [ ] **Step 3: Implement.** Desk: a curved slab with a rounded front lip, a thin emissive trim under the front edge, cable tray and legs; materials from the shared kit. Main screen unchanged. Side monitors: slim vertical frames on stands, angled toward the robot. Pad: a round platform under desk and chair with a soft glowing edge (additive, no bloom dependency). Keep the desk keyboard and the robot's key and mouse positions (`ROBOT.keys`, `ROBOT.mouse`) working against the new desk.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`; expected pass. Live check: the asteroid desk view at two asteroids, day and night (screen readable, robot small in frame, side monitors visible, nothing in the approach); 60 fps.
- [ ] **Step 5: Commit** `feat: wide curved desk with side monitors on the asteroid desks`.

### Task 3: The chair back bends with the lean

**Files:**
- Create: `frontend/src/interior/chairLean.ts`
- Modify: `frontend/src/interior/Robot.tsx` (the chair back follows `chairBackTilt`; split the chair model out into `frontend/src/interior/Chair.tsx` while there)
- Test: `frontend/tests/chairLean.test.ts`

**Interfaces:**
- Produces: `chairBackTilt(lean: number): number` (radians, the back's rotation about its hinge at the cushion); `backClearance(lean: number): number` (smallest gap between the robot's body capsule and the back panel, metres in work units).

- [ ] **Step 1: Write the failing tests:**
  - `backClearance(lean) >= 0.01` for every lean in the robot's range (sample from `LOOK.robot` stretch -0.22 to cheer +0.24, plus the hop pose), using the real `BODY_R`, seat height and back panel size;
  - `chairBackTilt(0) === 0`; the back follows a lean back (negative lean tilts it back) and never tilts forward into the robot; it is capped at 0.35 rad;
  - a check against today's numbers: with the back fixed (tilt 0) the clearance is negative at stretch (this test proves the bug exists).
- [ ] **Step 2: Run** `node --test tests/chairLean.test.ts`; expected FAIL.
- [ ] **Step 3: Implement** the pure functions; in `Robot.tsx` hinge the back at the cushion's rear edge and set its rotation from `chairBackTilt(body.rotation.x)` each frame (no allocation per frame); move the back's resting position so the capsule clears it at rest too.
- [ ] **Step 4: Run** `npm test`; expected pass. Live check of a stretch and a cheer at one asteroid desk and in Mission Control: no clipping.
- [ ] **Step 5: Commit** `fix: the chair back bends with the robot's lean`.

### Task 3b: Personalised desk items for each location

**Files:**
- Create: `frontend/src/interior/deskItems.ts` (pure table and placement), `frontend/src/interior/DeskItems.tsx` (builders)
- Modify: `frontend/src/interior/AsteroidDesk.tsx` (render the building's items), `frontend/src/belt/look.ts` (`LOOK.interiors.deskItems`: glow and size)
- Test: `frontend/tests/deskItems.test.ts`

**Interfaces:**
- Consumes: Task 1 (`CURVED_DESK`, `SIDE_MONITORS`), Task 2 (the curved desk top).
- Produces: `DESK_ITEMS: Record<AsteroidId, DeskItemSpot[]>` with `DeskItemSpot { kind: string; angleDeg: number; inset: number; yaw: number }`; `deskItemsFor(id): DeskItemSpot[]`.

Themes (the plan's starting set; builder may refine the models, not the theme): Opportunity Office (`jobs`): a small satellite-dish desk toy and a stack of folders. Flight School (`career`): a model rocket on a stand and a pilot's logbook. Post Office (`mail`): a parcel stack and a letter tray. Training Bay (`gym`): a dumbbell and a water bottle. Shipyard (`projects`): a rolled blueprint and a wrench. Crew Quarters (`relationships`): a framed photo (an abstract pattern, never a real photo) and a mug. Data Core (`library`): a short book stack and a glowing data crystal.

- [ ] **Step 1: Write the failing tests:** every asteroid has two or three items, distinct from every other asteroid's set; each item sits on the desk top inside the arc, clear of the keyboard, the mouse, the main screen's foot, the side monitors and the robot's reach poses (`ROBOT.keys`, `ROBOT.mouse`) by at least 0.04; items are clickable as their building; nothing personal (no text, no names, no photos) is drawn on them.
- [ ] **Step 2: Run** `node --test tests/deskItems.test.ts`; expected FAIL.
- [ ] **Step 3: Implement** the table, placement and small shared-material models (low poly, cached per kit; Balanced drops the smallest detail).
- [ ] **Step 4: Run** `npm test`; expected pass. Live check of all seven desk views.
- [ ] **Step 5: Commit** `feat: personalised desk items for each asteroid`.

**Part A ends:** a live check (desk views of all seven asteroids, day and night; Balanced once; frame stats), screenshots to the owner, then the pull request.

---

## Part B: the station rooms (one pull request)

### Task 4: Room layout (pure)

**Files:**
- Modify: `frontend/src/interior/stationLayout.ts` (`ROOM_SIZE`, new `ROOM_WINDOWS`, new `CONSOLE_DESK`)
- Test: `frontend/tests/roomLayout.test.ts`

**Interfaces:**
- Produces: `ROOM_SIZE` wider and deeper (start: width 5.4, back -3.0, front 2.2, height 2.8 — "more spacious"); `ROOM_WINDOWS: { wall: "window" | "back"; x: number; y: number; w: number; h: number }[]` (more glass than today); `CONSOLE_DESK` `{ innerR: number; depth: number; sweepDeg: number; topY: number; z: number }` (the rounded control desk); `roomClear(point): boolean`.

- [ ] **Step 1: Write the failing tests:**
  - the wider room still fits the module hull and the hallway door (`ROOM_DOOR`, `HALL`), and the station exterior clearance tests still pass;
  - `roomView` still frames the robot and the console desk from the same direction (the camera may move back by at most the depth added);
  - windows never overlap each other, the door or the back wall's panel spots, and there are more of them than today;
  - the console desk leaves a walkway of at least 0.7 from the door to the chair (the greeting glide path in `vaultGreeting.ts` stays clear);
  - every interior level-up spot (`wallScreens`, `mapTable`, `depositBoxes`, `goldShelf`, `goldVaultDoor` via `roomPieces.farWall`) lands on a solid wall section of the new layout, not a window.
- [ ] **Step 2: Run** `node --test tests/roomLayout.test.ts`; expected FAIL.
- [ ] **Step 3: Implement** the constants and `roomClear`; move the interior piece spots in `roomPieces.ts` if a test shows a clash.
- [ ] **Step 4: Run** `npm test` (flight, greeting, growth clearance included); expected pass.
- [ ] **Step 5: Commit** `feat: more spacious station rooms with more windows (layout)`.

### Task 5: Realistic rooms with a rounded control desk

**Files:**
- Create: `frontend/src/interior/ConsoleDesk.tsx` (the rounded desk with the computer built in), `frontend/src/interior/RoomWalls.tsx` (panelled walls, trims, ceiling light coves, the windows)
- Modify: `frontend/src/interior/ControlStation.tsx` (use them; the separate `Console` and standalone monitor go), `frontend/src/interior/WallPanels.tsx` (more realistic: framed displays with scan lines, slower and smoother motion, content that reads as status, not noise), `frontend/src/belt/look.ts` (`LOOK.interiors.room`: cove light, window glow, panel brightness)
- Delete: `frontend/src/interior/Console.tsx` once nothing imports it
- Test: `frontend/tests/stationRoom.test.ts`

**Interfaces:**
- Consumes: Task 4 (`ROOM_SIZE`, `ROOM_WINDOWS`, `CONSOLE_DESK`).
- Produces: `<ConsoleDesk building />` with a built-in screen that is the click target for the full-screen page; `<RoomWalls />`.

- [ ] **Step 1: Write the failing tests:**
  - each room has the console desk, a built-in screen named `consoleScreen`, the windows from `ROOM_WINDOWS` and the wall panels;
  - every control on the desk has a named purpose: each button or switch mesh carries `userData.purpose` (one of a fixed list: `screen`, `keyboard`, `trackpad`, `call`, `lights`, `status`), and there are no unnamed buttons (the "stray buttons removed" rule);
  - clicking the console screen or the desk opens the building (same click rule as today); the robot click still goes to the robot;
  - Balanced halves the wall-panel canvas size and skips the window glow pass.
- [ ] **Step 2: Run** `node --test tests/stationRoom.test.ts`; expected FAIL.
- [ ] **Step 3: Implement.** Style (owner): quite modern, like the inside of a mission control or a spaceship: clean light panelling with recessed light strips, a few structural ribs, flush displays, soft cove light, no clutter. Walls: panel seams, a skirting trim, ceiling light coves, framed windows looking out on the stars and Earth (the existing sky shows through). Console desk: a wide rounded desk with the screen set into it, a keyboard and trackpad in the surface, a few lit controls with a purpose. Robot keys and mouse (`ROBOT.keys`, `ROBOT.mouse`) re-pointed to the new keyboard and trackpad.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`; expected pass. Live check of both rooms, day and night; 60 fps; Balanced once.
- [ ] **Step 5: Commit** `feat: realistic station rooms with a rounded control desk`.

### Task 6: The Vault hallway greeting, closer

**Files:**
- Modify: `frontend/src/interior/stationLayout.ts` (`HALL_SEAT`, `VAULT_GREETING`), `frontend/src/interior/vaultGreeting.ts` if the glide path changes
- Test: `frontend/tests/vaultGreeting.test.ts` (extend)

**Interfaces:**
- Consumes: Task 4 (room layout and walkway).

Owner decision: the hallway is widened so the robot on its chair fits inside the hallway instead of in the wall. Widening `HALL.width` moves `ROOM_DOOR.half`, the hub openings and the module exteriors, so those tests are part of this task. Also modify: `frontend/src/interior/Hallway.tsx`, the hub and exterior module code that reads `HALL.width`, `frontend/tests/stationExterior.test.ts` and `frontend/tests/vaultExterior.test.ts` if their numbers move.

- [ ] **Step 1: Write the failing tests:** the robot seated on `HALL_SEAT` (body capsule plus chair footprint) lies inside the hallway walls with at least 0.1 to spare (today it overlaps the wall: the test proves it first); the hallway still fits inside the module hull and the exterior clearance tests pass; the camera's hallway path keeps at least 0.3 from the seated robot; the robot still cracks the wheel, glides to the desk and hops into the chair (existing tests).
- [ ] **Step 2: Run** `node --test tests/vaultGreeting.test.ts`; expected FAIL on the new test.
- [ ] **Step 3: Implement:** widen `HALL.width` (start 2.3 to 3.0; the smallest width that passes) and place `HALL_SEAT` inside it, keeping the camera path (`flightPath` tests) and the door clear.
- [ ] **Step 4: Run** `npm test`; expected pass. Live check of the first Vault visit (the greeting) frame by frame.
- [ ] **Step 5: Commit** `feat: a wider Vault hallway so the waiting robot fits inside it`.

### Task 7: The level rule (realistic from level 1)

**Files:**
- Modify: `frontend/src/belt/growth/roomPieces.ts` (pieces sized and placed for the new walls), `frontend/src/belt/growth/ladders.ts` only if a piece must move tier
- Test: `frontend/tests/roomLevels.test.ts`

- [ ] **Step 1: Write the failing tests:**
  - at tier 0 each room already has the full realism set from Tasks 4 and 5 (walls, windows, console desk, wall panels); no level-up piece is needed for realism;
  - each interior level-up piece adds something new (a feature, more windows, panels or depth) and sits on the new walls at every tier (growth stub `shown(...)`), clear of the console desk, the walkway and the camera's room view;
  - the room at tier 10 still holds 55+ fps by budget estimate (draw-call count under a fixed cap set from the tier-0 count plus 40).
- [ ] **Step 2: Run** `node --test tests/roomLevels.test.ts`; expected FAIL.
- [ ] **Step 3: Implement** the placement changes the tests demand.
- [ ] **Step 4: Run** `npm test`; expected pass. Live check of both rooms at tiers 0, 5 and 10 (`?growthPreview=N`), screenshots to the owner.
- [ ] **Step 5: Commit** `feat: room level-ups add features on the new walls`.

**Part B ends:** a live check (both rooms, hallway greeting, day and night, Balanced once, frame stats), screenshots to the owner, then the pull request.
