# Visual Redesign, Stage 3: Exterior and Backdrop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the belt view and the way into the station look rich and believable: a sleek modern station whose outer ring no longer forces the camera to dodge it, a smoother and slightly quicker entry, a hub interior worth seeing through the door, an armoured Vault exterior with a presentable logo, a more detailed Earth with a dramatic night, distant planets, a second galaxy, distinct and slightly more colourful nebulas, and a varied, partly glowing rock field.

**Architecture:** Visual builders (three.js) stay thin; every decision that can be a number is a pure, tested function: keep-out zones, route limits per segment, hub layout, planet and galaxy placement, nebula parameters, rock variety, Earth surface functions. Part A (Tasks 1 to 5) is one pull request: the station, the flights and the Vault. Part B (Tasks 6 to 9) is a second pull request: Earth, the backdrop and the belt rocks. A live check and handoff close each part.

**Tech Stack:** TypeScript, React Three Fiber, three.js 0.187, procedural canvas textures, `node --test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-01-visual-redesign-design.md` (stage 3, the lighting rule, the five anti-goals) and the private spec's section 7 "The belt" and "Realistic detail".

## Owner decisions

- Vault direction: **B, an armoured vault** (decided 2026-12-02). It must read as an armoured vault, not a black capsule: thick riveted plates with gold edging, heavy reinforcing ribs, a deep door frame with large hinge blocks, a ring of massive locking bolts around a big wheel, status lights.
- Vault logo: chosen from the three designs in `.superpowers/brainstorm/*/content/vault-armoured-logo.html` (local only): **1** hex badge with a V and a glowing coin; **2** shield with a glowing keyhole; **3** ring with rising bars and an orbiting satellite. **Chosen by the owner on 2026-12-02: `VAULT_LOGO = 3`** (ring with rising bars and an orbiting satellite): a dark disc with a thin gold ring (dashed inner ring), three rising gold bars and a small glowing satellite on a tilted orbit ellipse. Nothing else depends on it.
- Flights (owner, 2026-12-02): stop the camera from jogging around the ring (come in on a smooth angle with nothing to avoid); open the door earlier and pause only for the final half of its opening; speed the stretch from the pause to the hallway up slightly.
- Nebulas: more distinct, slightly more colour, not overdone.

## Global Constraints

- Style: stylised with a thin layer of realism; lighting is the biggest lever; night is slightly darker than day but never hides detail; glowing accents stay. Every room is fully realistic from level 1 (the interior level rule).
- Never laggy: about 60 fps on High (average at least 55 via `window.__aicityPerf()`), at least 30 on Balanced; anything heavy is built once and cached, or built in idle callbacks, never in the click frame. Route building stays under 15 ms warm.
- Everything must feel like one city: shared palette and lighting; unique parts, no copy-pasted repeats; the quality setting (`LOOK.quality.level`, presets in `belt/quality.ts`) scales counts and texture sizes for Balanced.
- Smoothness limits `LOOK.flights.limits` (18 units/s², 0.9 rad/s, 2.5 rad/s²) hold on every route at 1x, except the one owner-directed relaxation in Task 3 (a modest boost for the stretch inside the hull only).
- All "how much" settings live in `frontend/src/belt/look.ts`. No new dependencies. No personal data or day-job content in any tracked file.
- Existing tests, including `moduleClearance.test.ts`, `stationRoute.test.ts`, `flightLimits.test.ts` and `hatchDoor.test.ts`, keep passing; extend stubs when the real station changes.
- Cached textures (Earth) and rocks are stored between app opens (`belt/space/stored.ts`); a changed builder must change its fingerprint.

## Geometry facts (station coordinates; hub at the origin, +x toward the Vault, Mission Control at -x, the hatch and dock on +z)

- Hatch stub: cylinder radius 0.75 on the z axis, z 1.65 to 2.95; dock camera spot (0, about 1.7, 5.2) looking along -z. The inside hub is an octagon of radius 3.0, hatch frame at z 3.05; the camera swaps between the outside and inside models at |x| < 12.9, -1.3 < y < 2.2, |z| < 2.55 (and in the hatch's mouth).
- Today the outer ring (radius 6.6, tube 0.62) circles the hub in the plane x = 0, which contains the hatch axis, so its tube crosses the axis at z about 6.6 and the approach has to jog around it. **Task 2 tilts the ring about the y axis by `RING.tilt` = 0.44 rad (about 25 degrees)**, so the hatch axis meets the ring plane only at the hub's centre; the nearest the tube comes to the axis is 6.6 times sin(tilt), about 2.8, so the camera can fly straight along the axis with nothing to avoid. The hallway tubes (radius 0.85 along x) and the modules (radius 2.15) stay clear of the tilted ring (its distance from the x axis is at least 6.6 times cos(tilt), about 6.0).
- Solar wings at x = -17.2 and 17.2, panels out to z about plus or minus 12.4. Module centres at x = -10.5 (Mission Control) and 10.5 (Vault); station labels and pickables are the two tagged module groups.
- Route code treats the hull as the box x from -12.9 to 12.9, y -2 to 2.5, z up to the hatch.

## Review Focus

- A new exterior piece intersecting a camera route (the hatch corridor, the dock, the inside leg through the hub) or the stage 2 door.
- A new piece intersecting the level-up growth pieces that attach to the station modules.
- The tilted ring against the solar wings, hallways, modules and labels (no intersection), and against the camera approach from the default, behind and beside belt views.
- Cached Earth or rock data reused after the builder changed (fingerprint not bumped).
- Frame rate and memory with more objects, bigger textures and more rocks (Balanced preset).
- Night look: anything new that vanishes, glows too much or hides detail at night.
- The inside leg boost: no route may exceed 1x limits outside the hull, or the boosted limits inside it.

---

## Part A: the station, the flights and the Vault

### Task 1: Keep-out zones (pure)

**Files:**
- Create: `frontend/src/belt/stationKeepOut.ts`
- Test: `frontend/tests/stationKeepOut.test.ts`

**Interfaces:**
- Produces: `type KeepOut = { name: string; box: THREE.Box3 }`; `STATION_KEEP_OUT: readonly KeepOut[]` (the hatch corridor: x and y within 1.2 of the axis, z from 1.65 to 20; the dock and doorway zone; the hub's inside path box used by the inside leg); `intrudes(box: THREE.Box3, zones?: readonly KeepOut[]): KeepOut | null` returning the first zone a box overlaps, or `null`.

- [ ] **Step 1: Write failing tests:** a small box away from the corridor returns null; a box on the hatch axis at z 8 intrudes with name `"hatch corridor"`; a box at x 3, z 8 returns null; a box overlapping the dock point (0, 1.7, 5.2) intrudes; an empty (inverted) box returns null and never throws; every zone in `STATION_KEEP_OUT` is a valid box (min below max).
- [ ] **Step 2:** Run `cd frontend && node --test tests/stationKeepOut.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement with the numbers in the Geometry facts, constants named and commented.
- [ ] **Step 4:** Run the test, `npm test`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: station keep-out zones for new exterior parts`.

### Task 2: Sleek hub, tilted ring, arrays and antennas

**Files:**
- Modify: `frontend/src/belt/station.ts`, `frontend/src/belt/materials.ts`, `frontend/src/belt/look.ts`, `frontend/src/interior/stationLayout.ts`, `frontend/tests/moduleStub.ts`, the existing ring-clearance tests in `frontend/tests/stationRoute.test.ts` and `frontend/tests/moduleClearance.test.ts` (updated to the new ring)
- Test: `frontend/tests/stationExterior.test.ts`

**Interfaces:**
- Consumes: `intrudes`, `STATION_KEEP_OUT` (Task 1).
- Produces: `RING = { radius: 6.6, tube: 0.62, tilt: 0.44 }` exported from `stationLayout.ts` and used by both the model and the route and test code; `createStation(kit)` keeps its current return shape and every coordinate in the Geometry facts except the ring's orientation; `LOOK.station.exterior = { holoGlow: 1, lightStrips: true, antennaBlink: 1 }`.

- [ ] **Step 1: Write failing tests** in `stationExterior.test.ts`: build the real station with the test stub kit (extend `tests/moduleStub.ts` so `createStation` runs in Node) and assert: the ring's world-space tube stays at least 2.4 units from the hatch axis for z above 3.0 (so the corridor is clear); the ring (tube radius included) does not intersect the hallway tubes, the module capsules or the solar wings (use bounding geometry from the built meshes); for every mesh not part of the hatch assembly, `intrudes(Box3.setFromObject(mesh))` is null; the group still contains the two tagged modules and `pickables` has length 2; mesh count stays under a stated budget (current count plus about 40 percent); with `LOOK.station.exterior.holoGlow` set to 0 all new glow materials have emissive intensity 0.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** In `station.ts` tilt the ring by `RING.tilt` about y (keeping its spin hold angle logic, spokes still clear of the hatch axis), and update every test and route helper that assumed the ring in the x = 0 plane to read `RING`. Restyle the hub, ring and wings into a sleek modern look: holographic light strips along the hallways and the ring (thin emissive bands with slow travelling highlights driven by `update(t)`), a cleaner panelled hub shell with recessed light lines, solar arrays with a visible cell grid and a slight sheen, one or two thin antenna masts with small dishes and blinking tips (extend the blinker kit). Mission Control's capsule stays recognisable; bring its materials in line (soft glass band, panel lines); its dish stays. Nothing new inside a keep-out zone. Update the station stub in `tests/moduleStub.ts` so the growth tests keep exercising the real silhouette.
- [ ] **Step 4:** Run `npm test` (all), `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS (route tests will need the new ring from `RING`; the approach itself changes in Task 3).
- [ ] **Step 5:** Commit `feat: sleek station exterior with a tilted ring and holographic lights`.

### Task 3: Straight approach, earlier door, quicker inside leg

**Files:**
- Modify: `frontend/src/belt/stationRoute.ts`, `frontend/src/belt/flightMetrics.ts`, `frontend/src/belt/hatchDoor.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/stationRoute.test.ts`, `frontend/tests/flightLimits.test.ts`, `frontend/tests/flightMetrics.test.ts`, `frontend/tests/hatchDoor.test.ts`

**Interfaces:**
- Consumes: `RING` (Task 2); `LOOK.flights.hatchDoor`, `LOOK.flights.limits`.
- Produces: `LOOK.flights.hatchDoor = { openSeconds: 1.4, openLeadSeconds: 0.7, holdSeconds: 0.7, closeSeconds: 1.0 }` (the door is half open when the camera stops and fully open when it moves on); `LOOK.flights.insideBoost = 1.15`; `pathMetrics(sample, duration, fps?, window?: { from: number; to: number })` measuring only a time window; routes unchanged in signature.

- [ ] **Step 1: Write failing tests:**
  - `stationRoute.test.ts`: on every route in from outside (home, behind, beside views), the camera never moves sideways away from the line toward the dock by more than 0.6 units once within 25 units of the hub (no jog around the ring): measure the lateral deviation of the position from the straight chord between the point 25 units out and the dock; assert it is smooth (the lateral deviation changes sign at most once); the ring (tube radius plus 0.6) is cleared on every route; flights out mirror this.
  - `hatchDoor.test.ts`: with lead 0.7 and hold 0.7 the door amount at the stop's start is between 0.4 and 0.6 and at the end of the hold is 1.0 (the lead plus the hold equals `openSeconds`); a test asserting `openLeadSeconds + holdSeconds >= openSeconds` stays.
  - `flightLimits.test.ts`: for every route, `pathMetrics` over the part before the end of the hatch hold stays within `LOOK.flights.limits` at 1x, and over the part after it stays within the limits times `LOOK.flights.insideBoost`; stop seconds equal the declared holds.
  - `flightMetrics.test.ts`: the window argument measures only that stretch (a spike outside the window is ignored; an empty or inverted window returns zeros).
- [ ] **Step 2:** Run these files. Expected: FAIL (the current approach jogs around the old ring, the hold is 1.2 s, no window argument).
- [ ] **Step 3:** In `stationRoute.ts` remove the sideways `outsideHatch` jog: the approach is one smooth arc that lines up on the hatch axis well before the dock and then runs straight in (the ring no longer needs avoiding), keeping the earlier "line up gradually, never circle the station" behaviour. Set the new door numbers and use the larger inside limits (times `insideBoost`) for the stretch after the hold (plan it from the dock to the room with the boosted limits, and the part before with 1x). Keep route build under 15 ms warm and the cache keys correct. If the quicker inside leg changes any total, the budget lines and the "durations match LOOK" test move with it (smallest 0.1 s steps; record what changed).
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: straight approach, earlier door, quicker inside leg`.

### Task 4: A better hub interior

**Files:**
- Create: `frontend/src/interior/hubLayout.ts`
- Modify: `frontend/src/interior/StationInterior.tsx`, `frontend/src/interior/stationLayout.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/hubLayout.test.ts`

**Interfaces:**
- Produces: `HUB_FEATURES` (pure data: the central column's radius and height, the floor inlay rings, the wall panel count and rib angles, light-strip heights, screen positions) and `hubClearance(point: THREE.Vector3): number` (distance from a point to the nearest solid feature); `LOOK.station.hub = { holoMotion: 1, lightStrips: true }`.

- [ ] **Step 1: Write failing tests:** the central column radius is at most 0.7 (the camera passes within about 1 unit of the centre); every sample of every route into and out of either room keeps `hubClearance` of at least 0.35 while inside the hub (|x|, |z| within 3.0); the wall panel count is 8 with ribs at the octagon's corners; no feature intersects the hatch opening or the two hallway openings (check their openings' boxes); `HUB_FEATURES` has no NaN.
- [ ] **Step 2:** Run `node --test tests/hubLayout.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Rebuild the hub interior in `StationInterior.tsx` so it looks good from the dock through the open door and as the camera passes through: panelled octagonal walls with ribs and recessed light strips, a lit floor with inlaid rings and radial lines, a holographic navigation column in the centre (slow rotating star map or orbit rings, soft blue and warm white, small enough to keep clear of the route), wall status screens with moving bars, framed doorways to both hallways with direction glyphs, a proper hatch frame and the lit ring around it; the lighting stays soft and readable (no hard shadows needed), realistic from level 1, using the stage 1 palette and glow rules. Keep all openings and the hub's radius unchanged.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: upgraded hub interior`.

### Task 5: The armoured Vault exterior with its logo

**Files:**
- Create: `frontend/src/belt/vaultExterior.ts`, `frontend/src/belt/vaultEmblem.ts`
- Modify: `frontend/src/belt/station.ts` (the Vault module block), `frontend/src/belt/look.ts`, `frontend/tests/moduleStub.ts`
- Test: `frontend/tests/vaultExterior.test.ts`

**Interfaces:**
- Consumes: `intrudes`, `STATION_KEEP_OUT` (Task 1); `VAULT_LOGO` (header).
- Produces: `createVaultExterior(kit: Kit): { group: THREE.Group; update(t: number): void }` placed at x = 10.5 with tag `"finance"` and anchor (10.5, 4.0, 0) unchanged, front face toward +z, overall bounds within 15 percent of the old Vault; `emblemLayout(logo: 1 | 2 | 3): EmblemShape[]` (pure vector shapes, for the canvas-drawn emblem texture); `LOOK.station.vault = { glow: 1, wheelSpin: 1, hologramMotion: 1 }`.

- [ ] **Step 1: Write failing tests:** the Vault group's bounds are within 15 percent of the old ones (x from about 6.5 to 14.5, y and z within about 3.3 of the axis, measured from the current build before the change) and every mesh passes `intrudes`; tag and anchor unchanged; the armour reads as armour: at least 12 plate meshes, at least 16 rivet or bolt instances (an instanced mesh counts by its instance count), at least 6 locking bolts in a ring around the wheel, at least 2 reinforcing ribs, 4 hinge blocks and a door-frame ring (check by named children, giving each part a stable name); the emblem exists on the +z face centred on the wheel; the hologram parts (bar chart) stay within 4 units above the module; with `LOOK.station.vault.glow = 0` all glow materials are 0; `emblemLayout` is deterministic, has shapes for each of the three logos, no NaN.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Build `vaultExterior.ts` (the Vault leaves `station.ts` into its own file): dark gunmetal hull made of visibly separate thick plates with gold edging and seam lines, heavy ribs, rivet rows (instanced), four large hinge blocks, a deep door-frame ring with a gold rim, a ring of massive locking bolts around a big gold wheel that turns slowly (`update(t)`, slower than anything else on the station so it feels heavy), status lights along the base, a small holographic bar chart hovering above (bars rising and falling slowly), thin gold ring that tilts gently; the chosen logo drawn on a canvas texture on a round plate at the wheel's centre (emissive gold on dark, crisp at belt-view size, with a soft glow pulse), reading clearly from the belt view. Keep radiators and keep within the bounds above.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: armoured Vault exterior with an emblem`.

### Task A-live: Part A real-run check (controller-owned)

- [ ] On the throwaway server (`http://127.0.0.1:5173`, no backend): day and night screenshots of the station from the belt view, of the Vault close up (is it clearly armoured; is the logo clear), the ring against the wings and hallways from several angles; flights in and out from the home, behind and beside views, with the metrics probe: no sideways jog, door half open at the stop, the stretch to the hallway quicker; the hub interior through the open door and while passing through; frame rate on the belt and during flights (at least 55 average); write the handoff note, update the private spec, open the pull request (do not merge); update the installed app after the owner merges.

---

## Part B: Earth, the backdrop and the belt rocks

### Task 6: Rock variety (pure) and the belt rocks

**Files:**
- Create: `frontend/src/belt/space/rockVariety.ts`
- Modify: `frontend/src/belt/space/belt.ts`, `frontend/src/belt/space/rock.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/rockVariety.test.ts`

**Interfaces:**
- Produces: `type RockSpec = { shape: number; size: number; colour: number; glow: number /* 0..1 */; glowColour: number; spin: number }`; `rockSpecs(count: number, seed: number, opts: { shapes: number; glowShare: number }): RockSpec[]` deterministic for a seed (mulberry32); `LOOK.belt = { rocks: 900, shapes: 8, glowShare: 0.08, sizeSpread: 1 }` (counts scale down on Balanced through `qualityPreset(...).particleScale`).

- [ ] **Step 1: Write failing tests:** the same seed gives the same list; different seeds differ; `count` specs returned; every shape index in `[0, shapes)` and every shape used at least once for 900 rocks; sizes spread with at least a 5x ratio between the 5th and 95th percentile and a heavy tail; the glow share is within 25 percent of `glowShare`; glowing rocks have `glow` above 0.3 and a glow colour from a stated palette (ember orange, ice blue, mineral green, gold), non-glowing have glow 0; adjacent specs identical in shape and colour no more than 15 percent of the time; `count` 0, NaN or negative returns `[]` and never throws.
- [ ] **Step 2:** Run `node --test tests/rockVariety.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `rockSpecs`. In `belt.ts` use it: eight pebble shapes instead of four, wider sizes with a few big boulders, a richer palette (greys, browns, reddish, bluish, one dusty gold), and glowing rocks as a separate `InstancedMesh` per glow colour with an emissive material whose intensity pulses slowly per instance (instance colour times a shared pulse uniform; no per-rock lights). Keep orbit speed and ring distribution; build everything once; Balanced reduces counts. Bump the rock fingerprint if the shared builder changes.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: varied and glowing belt rocks`.

### Task 7: Distant planets and a second galaxy (placement pure)

**Files:**
- Create: `frontend/src/belt/space/skyLayout.ts`, `frontend/src/belt/space/planets.ts`
- Modify: `frontend/src/belt/space/sky.ts`, `frontend/src/belt/space/index.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/skyLayout.test.ts`

**Interfaces:**
- Produces: `type SkyBody = { kind: "desert" | "ringed-gas" | "ice-moon" | "galaxy"; dir: THREE.Vector3; angularSize: number /* radians */; tilt: number }`; `skyBodies(seed: number): SkyBody[]` (at least a desert world, a ringed gas giant, an ice moon and a second galaxy); `createPlanets(): { group: THREE.Group; update(t: number): void; setNight(a: number): void; dispose(): void }` placed beyond the stars' inner radius and turning with the far-sky group; `LOOK.space.planets = { enabled: true, brightness: 1, ringTilt: 0.35 }`.

- [ ] **Step 1: Write failing tests:** deterministic; at least the four kinds exist; every body is more than 25 degrees from `SUN_DIR`, more than 20 degrees from the Earth direction, and more than 12 degrees from every other body; planets have angular sizes between 0.01 and 0.06 radians and the galaxy up to 0.25; at least three bodies are inside the belt camera's frustum at the home view (position (0, 22, 78) looking at the origin, field of view 38); no NaN.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `skyBodies`; `createPlanets` builds small sphere meshes with procedural canvas textures (sand dunes and dark basins with an atmosphere rim for the desert world; a banded gas giant with a thin tilted ring (soft alpha ramp) lit from the sun side; an icy moon with craters), shading from `SUN_DIR`, cheap materials, texture sizes by the quality preset, cached in memory; and a faint fuzzy spiral-galaxy sprite for the galaxy (additive blending). Add them to the far-sky group in `createSpace`, brightened slightly at night like the stars through `setNight`.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: distant planets and a second galaxy`.

### Task 8: Distinct, slightly more colourful nebulas

**Files:**
- Modify: `frontend/src/belt/space/sky.ts`, `frontend/src/belt/space/skyLayout.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/skyNebula.test.ts`

**Interfaces:**
- Produces: `nebulaClouds(seed: number): { dir: THREE.Vector3; size: number; hue: number; saturation: number; elongation: number; layers: number }[]` (pure, exported from `skyLayout.ts`); `LOOK.space.nebula = { brightness: 1, drift: 1, colour: 1 }`.

- [ ] **Step 1: Write failing tests:** deterministic for a seed; between 4 and 6 clouds; hues at least 50 degrees apart from each other; saturation between 0.35 and 0.6 (more colour than before but not garish); elongation values differ by at least 0.25 between any two clouds and sizes differ by at least 25 percent (each nebula has its own shape); every cloud direction is more than 25 degrees from `SUN_DIR`; layers between 2 and 5; the combined peak brightness stays under a stated cap so stars and planets are never washed out; no NaN.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Rework the nebulae in `sky.ts`: each cloud a distinct, clearly edged shape (elongated or ringed, with brighter filaments and darker lanes) in its own hue at moderate saturation, with slow drift and a few bright star clusters inside; cheap sprite layers with additive blending, texture sizes by the quality preset; never washing out the stars or hiding detail at night.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: distinct nebula clouds`.

### Task 9: A more detailed Earth

**Files:**
- Create: `frontend/src/belt/space/earthSurface.ts`
- Modify: `frontend/src/belt/space/earth.ts`, `frontend/src/belt/space/stored.ts` (only the fingerprint call sites), `frontend/src/belt/look.ts`
- Test: `frontend/tests/earthSurface.test.ts`

**Interfaces:**
- Produces: pure functions (no THREE): `terrain(lat: number, lon: number): { elevation: number; land: boolean; ice: boolean; shallow: number /* 0..1 */ }`; `cityLight(lat: number, lon: number, terrainValue: ReturnType<typeof terrain>): number /* 0..1 */` (zero over open ocean and ice, clustered along coasts, with a few larger bright clusters); `cloudDensity(lat: number, lon: number, t: number): number`; `LOOK.earth` gains `{ textureScale: 1, nightGlow: 1.4 }` (texture width 1536 times `textureScale`, reduced on Balanced).

- [ ] **Step 1: Write failing tests:** deterministic; `cityLight` is 0 for ocean and ice points and above 0 for at least 3 percent of land samples on a 2-degree grid; the land share is between 25 and 40 percent; `shallow` is above 0 near coasts and 0 far from land; elevation finite; cloud density between 0 and 1; the poles are ice; all outputs finite for latitudes plus or minus 90 and longitudes plus or minus 180.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Extract the per-pixel land, ice, coast and city-light logic from `earthTextures()` into `earthSurface.ts` (same look first), then add the detail: shallow-water turquoise bands along coasts and deeper blue offshore, mountain ridges and desert, forest and ice tones on the day map, a bump cue for relief, denser warmer city-light clusters with a few bright megacities on the night map, a stronger atmosphere glow at night (`LOOK.earth.nightGlow`) and a soft limb in daylight (keep the existing glow the owner likes). Include every extracted function in the `fingerprint(...)` call at the bottom of `earth.ts` (`earthTextures`, `fbm`, `perlin.noise`, `terrain`, `cityLight`, `cloudDensity`). Texture size by `LOOK.earth.textureScale` and the quality preset; built once per session and stored as today. Keep `EARTH_R` and `EARTH_POS`.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: more detailed Earth`.

### Task B-live: Part B real-run check (controller-owned)

- [ ] On the throwaway server: day and night screenshots of the belt view and a wider view of the backdrop; check stars, planets, nebula and Earth do not hide each other and the nebulas read as distinct with a touch more colour; the sun and moon still light correctly; the rocks look varied and some glow; frame rate at least 55 average on High and 30 on Balanced (temporarily switch `LOOK.quality.level`); the first-load time of Earth with and without the cache; write the handoff note, open the pull request (do not merge); update the installed app after the owner merges.

---

## Self-review

- **Spec coverage (stage 3):** sleek station with holographic lights, arrays and antennas (Task 2); armoured Vault with a logo (Task 5); hub interior upgrade (Task 4); the ring jog removed by tilting the ring and flying straight in, the door earlier with a shorter pause, the inside leg quicker (Tasks 2 and 3); Earth detail (Task 9); distinct nebulas with a little more colour (Task 8); a second galaxy and small planets (Task 7); varied, partly glowing belt rocks (Task 6).
- **Types:** `KeepOut`, `STATION_KEEP_OUT`, `intrudes` (Task 1) are used in Tasks 2 and 5; `RING` (Task 2) is used in Task 3 and the tests; `LOOK.flights.hatchDoor` and `insideBoost` (Task 3) are used by existing door code; `pathMetrics` window (Task 3) feeds `flightLimits`; `HUB_FEATURES` and `hubClearance` (Task 4) are tested against routes; `rockSpecs`, `skyBodies`, `nebulaClouds`, `terrain`, `cityLight`, `cloudDensity` are pure and tested before the meshes use them.
- **Review Focus** lines map to tests: keep-out and growth clearance (Tasks 1, 2, 5 and the existing `moduleClearance` tests), ring clearance (Task 2 test), limits inside and outside the hull (Task 3), fingerprint bump (Task 9), performance and night look (live checks).
- **Plan calls (flag to the owner):** the ring tilt of 0.44 rad; the inside boost of 1.15 (a deliberate relaxation of the smoothness limits for the stretch after the hold only); the 0.7 s lead and 0.7 s hold; the planet kinds and the 25 and 20 degree clearances; the rock glow share of 8 percent and eight shapes; the Vault bounds tolerance of 15 percent; the nebula saturation range 0.35 to 0.6; the Earth texture scaling.
