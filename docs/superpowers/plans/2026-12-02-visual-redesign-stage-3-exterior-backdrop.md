# Visual Redesign, Stage 3: Exterior and Backdrop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the belt view look rich and believable: a sleek modern station with holographic lights, solar arrays and antennas; a Vault exterior that belongs to it; a more detailed Earth with dramatic night; distant planets, a second galaxy and a livelier nebula; and a varied, partly glowing rock field.

**Architecture:** Visual builders (three.js) stay thin; every decision that can be a number is a pure, tested function: keep-out zones for camera routes, planet and galaxy placement, rock variety, Earth surface functions. Part A (Tasks 1 to 3) is one pull request: the station and the Vault. Part B (Tasks 4 to 7) is a second pull request: Earth, the backdrop and the belt rocks. The live check and handoff close each part.

**Tech Stack:** TypeScript, React Three Fiber, three.js 0.187, procedural canvas textures, `node --test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-01-visual-redesign-design.md` (stage 3, the lighting rule, the five anti-goals) and the private spec's section 7 "The belt" and "Realistic detail".

## Owner decision needed before Task 3

The Vault exterior direction, chosen from the mockups in `.superpowers/brainstorm/*/content/vault-exterior-options.html` (local only): **A** same family as Mission Control (white hull, gold band, lit bar chart); **B** armoured gunmetal capsule with a glowing gold vault-wheel, gold ring and a small hologram bar chart; **C** gold crystal hull lit from inside with a coin hologram. The chosen letter is written here before execution: `VAULT_DIRECTION = ____`. Tasks 1, 2 and Part B do not depend on it.

## Global Constraints

- Style: stylised with a thin layer of realism; lighting is the biggest lever; night is slightly darker than day but never hides detail; glowing accents stay.
- Never laggy: about 60 fps on High (average at least 55 via `window.__aicityPerf()`), no worse on Balanced than 30; anything heavy is built once and cached, or built in idle callbacks, never in the click frame. A flight from the belt must still build its route in under 15 ms.
- Everything must feel like one city: shared palette and lighting; unique parts, no copy-pasted repeats; the quality setting (`LOOK.quality.level`, presets in `belt/quality.ts`) scales counts and texture sizes for Balanced.
- All "how much" settings live in `frontend/src/belt/look.ts`. No new dependencies. No personal data or day-job content in any tracked file.
- Do not move anything the camera routes, the dock or the stage 2 door depend on (see Keep-out facts). Existing tests, including `moduleClearance.test.ts`, `stationRoute.test.ts` and `flightLimits.test.ts`, must keep passing; extend their stubs when the real station changes.
- Cached textures (Earth) and rocks are stored between app opens (`belt/space/stored.ts`); a changed builder must change its fingerprint so old caches are not reused.

## Keep-out facts (station coordinates; hub at the origin, +x toward the Vault, Mission Control at -x, the hatch and dock on +z)

- Hatch stub: cylinder radius 0.75 on the z axis, z 1.65 to 2.95; dock camera spot (0, about 1.7, 5.2) looking along -z; the camera flies in along the z axis from outside the ring.
- Outer ring: radius 6.6, tube 0.62, circling the hub in the x = 0 plane, held at an angle whose spokes are diagonal.
- Solar wings at x = -17.2 and 17.2, 3.4 wide, panels out to z about plus or minus 12.4.
- Hub sphere radius 2.0; hallway tubes radius 0.85 along x to the modules; module centres at x = -10.5 (Mission Control) and 10.5 (Vault); station labels and pickables are the two module groups (`tag(..., "planner" | "finance")`), clickable for the building view.
- The route code treats the hull as the box x from -12.9 to 12.9, y -2 to 2.5, z up to the hatch; routes keep at least 2.2 units from it until the door hold ends.

## Review Focus

- A new exterior piece intersecting a camera route (hatch corridor, ring hole, the dock) or the stage 2 door.
- A new piece intersecting the level-up growth pieces that attach to the station modules.
- Cached Earth or rock data reused after the builder changed (fingerprint not bumped).
- Frame rate and memory when more objects, bigger textures and more rocks are added (Balanced preset).
- Night look: anything new that vanishes, glows too much or hides detail at night; the sun and moon still lighting correctly.

---

## Part A: the station and the Vault

### Task 1: Keep-out zones (pure)

**Files:**
- Create: `frontend/src/belt/stationKeepOut.ts`
- Test: `frontend/tests/stationKeepOut.test.ts`

**Interfaces:**
- Produces: `type KeepOut = { name: string; box: THREE.Box3 }`; `STATION_KEEP_OUT: readonly KeepOut[]` (the hatch corridor: x and y within 1.2 of the axis, z from 1.65 to 20; the doorway and dock zone; the ring's hole); `intrudes(box: THREE.Box3, zones?: readonly KeepOut[]): KeepOut | null` returning the first zone a box overlaps, or `null`.

- [ ] **Step 1: Write failing tests:** a small box at the origin offset from the corridor returns null; a box on the hatch axis at z 8 intrudes with name `"hatch corridor"`; a box at x 3, z 8 (off the axis) returns null; a box overlapping the dock point (0, 1.7, 5.2) intrudes; an empty box (inverted) returns null and never throws; `STATION_KEEP_OUT` has no overlapping contradictions (every zone is a valid box with min below max).
- [ ] **Step 2:** Run `cd frontend && node --test tests/stationKeepOut.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement with the numbers in the Keep-out facts, constants named and commented.
- [ ] **Step 4:** Run the test, `npm test`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: station keep-out zones for new exterior parts`.

### Task 2: Sleek hub, ring, arrays and antennas

**Files:**
- Modify: `frontend/src/belt/station.ts`, `frontend/src/belt/materials.ts`, `frontend/src/belt/look.ts`, `frontend/tests/moduleStub.ts`
- Test: `frontend/tests/stationExterior.test.ts`

**Interfaces:**
- Consumes: `intrudes`, `STATION_KEEP_OUT` (Task 1).
- Produces: `createStation(kit)` keeps its current return shape (`group`, `anchors`, `moduleAnchors`, `pickables`, `door`, `update`) and every existing coordinate in the Keep-out facts; `LOOK.station.exterior = { holoGlow: 1, lightStrips: true, antennaBlink: 1 }`.

- [ ] **Step 1: Write failing tests** in `stationExterior.test.ts`: build the station with the test stub kit (see `tests/moduleStub.ts`; extend it as needed so the real `createStation` runs in Node) and assert: for every mesh not part of the hatch assembly (door, rim, glow ring), `intrudes(new Box3().setFromObject(mesh))` is null; the group still contains the two tagged modules and `pickables` has length 2; the number of distinct materials grows but total mesh count stays under a stated budget (set it from the current count plus about 40 percent); all lights and glow materials respond to `LOOK.station.exterior.holoGlow` (set to 0 and the emissive intensities are 0).
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Restyle the hub, ring and wings in `station.ts` into a sleek modern look, keeping every coordinate in the Keep-out facts: holographic light strips along the hallways and the ring (thin emissive bands, slowly travelling highlights driven from `update(t)`), a cleaner panelled hub shell with recessed light lines, solar arrays with a visible cell grid and a slight reflective sheen, one or two thin antenna masts with small dishes and blinking tips (extend the existing blinker kit). Keep Mission Control's capsule recognisable but bring its materials in line (soft glass band, panel lines); its dish stays. No new objects inside the keep-out zones. Update the `tests/moduleStub.ts` station stub so the growth tests in `moduleClearance.test.ts` still exercise the real silhouette.
- [ ] **Step 4:** Run `npm test` (all, including `moduleClearance`, `stationRoute`, `flightLimits`), `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: sleek station exterior with holographic lights and arrays`.

### Task 3: The Vault exterior (direction picked by the owner)

**Files:**
- Modify: `frontend/src/belt/station.ts` (the Vault module block, currently a gold eight-sided prism with dark end rings, a glowing bar chart on its front face and two radiators), `frontend/src/belt/look.ts`, `frontend/tests/moduleStub.ts`
- Test: `frontend/tests/vaultExterior.test.ts`

**Interfaces:**
- Consumes: `intrudes`, `STATION_KEEP_OUT` (Task 1); `VAULT_DIRECTION` (header).
- Produces: the Vault module group at x = 10.5 keeps its tag `"finance"`, anchor (10.5, 4.0, 0), the front face toward +z where the flight and labels expect it, and the same overall bounds within 15 percent so route clearances and growth pieces stay valid; `LOOK.station.vault = { glow: 1, hologramMotion: 1 }`.

Directions (build exactly the one chosen):
- **A:** the same white hull and glass band as Mission Control, with a gold band (gold material) and a softly lit gold bar chart on the face; a short dish or antenna in gold trim.
- **B:** a dark gunmetal hull with gold seam lines; on the front face a large glowing gold vault-wheel (ring plus four spokes, slowly turning) inside a thin gold ring that tilts gently; a small holographic bar chart hovering above the module, its bars rising and falling slowly.
- **C:** a faceted gold-glass hull (translucent, with visible facets) lit from inside by a glowing core; above it a slowly turning hologram of stacked coins; thin gold ring at each end.

- [ ] **Step 1: Write failing tests** in `vaultExterior.test.ts`: the Vault group's bounding box is within 15 percent of the old one (x from 6.5 to 14.5 and y and z within about 3.3 of the axis, taken from the current build before the change) and `intrudes(...)` is null for every mesh; its tag and anchor are unchanged; with `LOOK.station.vault.glow = 0` every glow material is 0; the hologram parts (if any) stay within 4 units above the module (so they never reach the camera corridors); the front-face feature exists on the +z side.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement the chosen direction in `station.ts` (extract the Vault into its own builder function in a new file `frontend/src/belt/vaultExterior.ts` to keep `station.ts` focused), driven from `update(t)` for the moving parts.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: new Vault exterior`.

### Task A-live: Part A real-run check (controller-owned)

- [ ] On the throwaway server (`http://127.0.0.1:5173`, no backend) take day and night screenshots of the station from the belt view, a close view of the hub and ring, the Vault, and the dock during a flight in; read `window.__aicityPerf()` on the belt and during a flight; compare against the stage 2 numbers; write the handoff note, update the private spec, open the pull request (do not merge); then update the installed app after the owner merges.

---

## Part B: Earth, the backdrop and the belt rocks

### Task 4: Rock variety (pure) and the belt rocks

**Files:**
- Create: `frontend/src/belt/space/rockVariety.ts`
- Modify: `frontend/src/belt/space/belt.ts`, `frontend/src/belt/space/rock.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/rockVariety.test.ts`

**Interfaces:**
- Produces: `type RockSpec = { shape: number; size: number; colour: number; glow: number /* 0..1 */; glowColour: number; spin: number }`; `rockSpecs(count: number, seed: number, opts: { shapes: number; glowShare: number }): RockSpec[]` deterministic for a seed (mulberry32); `LOOK.belt = { rocks: 900, shapes: 8, glowShare: 0.08, sizeSpread: 1 }` (the rock count and shape count scale down on the Balanced quality preset through `qualityPreset(...).particleScale`).

- [ ] **Step 1: Write failing tests:** the same seed gives the same list; different seeds differ; `count` specs returned; every shape index in `[0, shapes)` and every shape used at least once for 900 rocks; sizes spread with at least a 5x ratio between the 5th and 95th percentile and a heavy tail (a few large rocks); the glow share is within 25 percent of `glowShare`; glowing rocks have `glow` above 0.3 and a glow colour from a stated palette (ember orange, ice blue, mineral green, gold), non-glowing have glow 0; no two adjacent specs are identical in shape and colour more than 15 percent of the time (no visible repetition); `count` 0 returns `[]`; NaN or negative count returns `[]` and never throws.
- [ ] **Step 2:** Run `node --test tests/rockVariety.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `rockSpecs`. In `belt.ts` use it: eight pebble shapes instead of four (`pebbleGeometry` seeds), wider size distribution with a few big boulders, a richer colour palette (greys, browns, reddish, bluish, one dusty gold), and glowing rocks as a separate `InstancedMesh` per glow colour with an emissive material whose intensity pulses slowly per instance (instance colour times a shared pulse uniform; no per-rock lights). Keep orbit speed and ring distribution; build everything once; the Balanced preset reduces counts. Bump the rock fingerprint if the shared rock builder changes.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: varied and glowing belt rocks`.

### Task 5: Distant planets and a second galaxy (placement pure)

**Files:**
- Create: `frontend/src/belt/space/skyLayout.ts`, `frontend/src/belt/space/planets.ts`
- Modify: `frontend/src/belt/space/sky.ts`, `frontend/src/belt/space/index.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/skyLayout.test.ts`

**Interfaces:**
- Produces: `type SkyBody = { kind: "desert" | "ringed-gas" | "ice-moon" | "galaxy"; dir: THREE.Vector3; angularSize: number /* radians */; tilt: number }`; `skyBodies(seed: number): SkyBody[]` (at least a desert world, a ringed gas giant, an ice moon and a second galaxy); `createPlanets(): { group: THREE.Group; update(t: number): void; setNight(a: number): void; dispose(): void }` returning meshes placed at a sky radius beyond the stars' inner radius and turning with the far-sky group; `LOOK.space.planets = { enabled: true, brightness: 1, ringTilt: 0.35 }`.

- [ ] **Step 1: Write failing tests:** the layout is deterministic; at least the four kinds exist; every body is more than 25 degrees from the sun direction (`SUN_DIR`) and more than 20 degrees from the Earth direction (so none hides in glare or behind Earth) and more than 12 degrees from every other body; planets have angular sizes between 0.01 and 0.06 radians (visible but small) and the galaxy up to 0.25; bodies sit within the default belt view's wider field so at least three are inside the belt camera's frustum at the home view (position (0, 22, 78) looking at the origin, field of view 38); no NaN directions.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `skyBodies`; `createPlanets` builds small sphere meshes with procedural canvas textures (sand dunes and dark basins with an atmosphere rim for the desert world; banded gas giant with a thin tilted ring (ring mesh with a soft alpha ramp) lit from the sun side; icy moon with craters), shading from `SUN_DIR`, cheap materials, textures sized by the quality preset and cached in memory (not stored between opens unless cheap), and a flat fuzzy spiral-galaxy sprite for the galaxy (additive blending, very faint). Add them to the far-sky group in `createSpace`, brightened slightly at night like the stars through `setNight`.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: distant planets and a second galaxy`.

### Task 6: A livelier nebula

**Files:**
- Modify: `frontend/src/belt/space/sky.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/skyNebula.test.ts`

**Interfaces:**
- Produces: `nebulaClouds(seed: number): { dir: THREE.Vector3; size: number; hue: number; layers: number }[]` (pure, exported from `skyLayout.ts`); `LOOK.space.nebula = { brightness: 1, drift: 1 }`.

- [ ] **Step 1: Write failing tests:** deterministic for a seed; at least three clouds with distinct hues (at least 40 degrees of hue apart) and sizes; each cloud direction is more than 25 degrees from `SUN_DIR`; layers between 2 and 5; no NaN.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Rework the nebulae in `sky.ts`: layered soft clouds with slow drift and a few bright star clusters inside them, colours from the generated hues, built from cheap sprite layers with additive blending, texture sizes by the quality preset; never washing out the stars or hiding detail at night.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: layered nebula clouds`.

### Task 7: A more detailed Earth

**Files:**
- Create: `frontend/src/belt/space/earthSurface.ts`
- Modify: `frontend/src/belt/space/earth.ts`, `frontend/src/belt/space/stored.ts` (only the fingerprint call sites), `frontend/src/belt/look.ts`
- Test: `frontend/tests/earthSurface.test.ts`

**Interfaces:**
- Produces: pure functions (no THREE): `terrain(lat: number, lon: number): { elevation: number; land: boolean; ice: boolean; shallow: number /* 0..1 depth cue near coasts */ }`; `cityLight(lat: number, lon: number, terrainValue: ReturnType<typeof terrain>): number /* 0..1 */` (zero over open ocean and ice, clustered along coasts, with a few larger bright clusters); `cloudDensity(lat: number, lon: number, t: number): number`; `LOOK.earth` gains `{ textureScale: 1, nightGlow: 1.4 }` (texture width 1536 times `textureScale`, reduced on Balanced).

- [ ] **Step 1: Write failing tests:** deterministic; `cityLight` is 0 for ocean points and ice points and above 0 for at least 3 percent of land samples on a 2-degree grid; the share of land is between 25 and 40 percent; `shallow` is above 0 near coasts and 0 far from land; elevation range is finite; cloud density between 0 and 1; poles are ice; all outputs finite for latitudes plus or minus 90 and longitudes plus or minus 180.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Extract the per-pixel land, ice, coast and city-light logic from `earthTextures()` into `earthSurface.ts` (same look first), then add the detail: shallow-water turquoise bands along coasts and deeper blue offshore, mountain ridges and desert, forest and ice tones on the day map, a normal or bump cue for relief, denser and warmer city-light clusters with a few bright megacities on the night map, a stronger atmosphere glow at night (`LOOK.earth.nightGlow`) and a soft limb in daylight (keep the existing glow the owner likes, do not remove it). Include every extracted function in the `fingerprint(...)` call at the bottom of `earth.ts` (`earthTextures`, `fbm`, `perlin.noise`, `terrain`, `cityLight`, `cloudDensity`) so cached maps from before are not reused. Texture size by `LOOK.earth.textureScale` and the quality preset; build once per session and keep it stored as today. Keep Earth's size and position (`EARTH_R`, `EARTH_POS`) unchanged.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: more detailed Earth`.

### Task B-live: Part B real-run check (controller-owned)

- [ ] On the throwaway server take day and night screenshots of the belt view and a wider view showing the backdrop; check that stars, planets, nebula and Earth do not hide each other, the sun and moon still light correctly, the rocks look varied and some glow, the frame rate stays at least 55 average on High and 30 on Balanced (switch `LOOK.quality.level` temporarily), the first-load time of Earth with and without the cache; write the handoff note, open the pull request (do not merge); update the installed app after the owner merges.

---

## Self-review

- **Spec coverage (stage 3):** sleek modern hub with holographic light sources, solar arrays and antennas (Task 2); Vault exterior redesigned, owner picks the direction (Task 3); Earth detail in land, water and city lights with a more dramatic night glow, size unchanged (Task 7); nebula (Task 6); a second galaxy in another direction and a few small planets (desert, ringed gas giant, ice moon) with some life (Task 5); belt rocks with variance and some glowing (Task 4).
- **Types:** `KeepOut`, `STATION_KEEP_OUT` and `intrudes` (Task 1) are used in Tasks 2 and 3; `rockSpecs` (Task 4) feeds `belt.ts`; `skyBodies` and `nebulaClouds` are pure and tested before the meshes use them; `terrain`, `cityLight`, `cloudDensity` (Task 7) feed `earthTextures`.
- **Review Focus** lines map to tests: keep-out and growth clearance (Tasks 1 to 3 and the existing `moduleClearance` tests with the updated stub), fingerprint bump (Task 7 step 3), performance (live checks and the quality presets), night look (live checks).
- **Plan calls (flag to the owner):** the split into two pull requests; the planet kinds and the 25 and 20 degree clearances; the rock glow share 8 percent and eight shapes; the Vault bounds tolerance of 15 percent; the Earth texture scaling; the keep-out corridor widths.
