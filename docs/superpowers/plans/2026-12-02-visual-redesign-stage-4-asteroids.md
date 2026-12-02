# Visual Redesign, Stage 4: Asteroids Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the seven asteroids look rich and distinct: only the desk circle is flat and the rest is a rounded rock; terrain, craters, cracks and glowing mineral veins that read at night; vivid warm colours (Shipyard a true orange, not brown); a moving holographic haze below or behind each one; and a unique set of things on the surface of each (a building, a rover, a space bubble, lights, rigs, an excavation site) plus a landing pad of its own.

**Architecture:** The shape, cracks, veins and the palette are pure functions (tested without a GPU); the rock builder, the vein glow and the haze are thin visual code on top of them; surface features use a pure placement layer that keeps them out of the desk circle, the robot's view, the landmark and the level-up growth footprints. Part A (Tasks 1 to 3) is one pull request: shape, colour, veins, haze. Part B (Tasks 4 and 5) is a second pull request: surface features and landing pads.

**Tech Stack:** TypeScript, React Three Fiber, three.js 0.187, procedural geometry, `node --test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-01-visual-redesign-design.md` (stage 4, the five anti-goals) and the private spec's section 7 ("The belt", "Realistic detail", the robot's asteroid desk).

## Owner decisions already made (2026-12-02)

- Only the circle where the desk sits stays flat; everything else is rounded.
- More terrain and texture detail, especially at night (daytime already looks better, so less change there); craters, cracks and glowing mineral veins.
- A holographic glow below or behind each asteroid, with haze and motion, not a flat glow.
- Colours stay, except the brown Shipyard asteroid, which should be a vivid orange; the red, orange and yellow ones get more life (holographic accents and glow material).
- Unique features on each asteroid: a building, a rover, a space bubble, lights, rigs, an excavation site for one; related to each other but not identical; and a landing pad on each (some on the side), all different.
- The level-up growth (up to about 1.3 times) and the stage 2 and 3 work must keep working.

## Global Constraints

- Never laggy: about 60 fps on High (average at least 55 via `window.__aicityPerf()`), at least 30 on Balanced; everything built once and cached; rocks are cached between app opens (`belt/space/stored.ts`), so a changed rock builder must change its fingerprint; counts and texture sizes scale on Balanced (`qualityPreset`).
- Stylised with a thin layer of realism; night is slightly darker but never hides detail; glowing accents stay; text stays readable.
- Superseded by the owner's proportions (2026-12-02): rock 5.28, deck 2.7, fixed at every tier (the deck no longer grows with the tier). The `ROCK_SCALE` 4.8 and `DECK_R` 3.0 below are the old values.
- Shared geometry facts (`belt/growth/deck.ts`): `ROCK_SCALE` 4.8, `DECK_R` 3.0, `DECK_CENTRE_Y` 1.92, `DECK_Y` top of the deck; the rock is built unit-sized and scaled by `ROCK_SCALE`; the whole asteroid scales about the deck top during a level-up (`grown`), so the deck, desk and camera never move. The robot's desk, its projector, the landmark (or the under-construction hologram, worksite and banner), the level-up pieces and the camera's approach to the desk (`asteroidApproach`, `DESK_SPOT`) must stay clear of anything new.
- All "how much" settings in `frontend/src/belt/look.ts`. No new dependencies. No personal data in tracked files.
- Existing tests keep passing, including the growth clearance tests (`moduleClearance`, `growthClearance`, `moduleGrowth`) and the flight tests.

## Review Focus

- A new surface feature or landing pad colliding with the deck, the desk view, the landmark, the construction worksite, or a level-up piece at any tier (use the growth stub `shown(...)` to check tier 10).
- Cached rock geometry reused after the builder changed (fingerprint not bumped; the new vein attribute not stored).
- The rounded shoulder around the deck: a visible step or crease where the flat circle meets the dome; the deck rim and windows no longer sitting on the rock.
- Night look: veins, haze and lights readable but not garish; the rock itself still readable.
- Frame rate and memory with seven asteroids' extra meshes (Balanced preset).
- The flights: the camera's approach arc and the desk view unchanged; nothing new pokes into them.

---

## Part A: shape, colour, veins and haze

### Task 1: Rock surface functions (pure)

**Files:**
- Create: `frontend/src/belt/space/asteroidSurface.ts`
- Test: `frontend/tests/asteroidSurface.test.ts`

**Interfaces:**
- Produces (no THREE, no DOM):
  - `deckBlend(x: number, z: number, deckRadius: number): number` (0..1: 1 inside the deck circle, easing smoothly to 0 over a shoulder of about 0.6 deck radii; used to flatten only the desk circle);
  - `crackField(dir: [number, number, number], seed: number): number` (0..1, thin winding crack lines, 0 away from cracks);
  - `veinField(dir: [number, number, number], seed: number): number` (0..1 glowing mineral vein strength: branching thin veins, stronger deeper in crater bowls);
  - `rockPalette(tint: string): { base: number; dust: number; vein: number; rimLight: number }` (hex numbers: the base rock is a warm or cool grey-brown pulled toward the tint much more strongly than today for warm tints, so an orange tint gives a rust-orange rock and not brown; `vein` is a bright, saturated version of the tint; `rimLight` a lighter tint for the night rim).

- [ ] **Step 1: Write failing tests:** `deckBlend` is 1 at the centre and at 0.9 times the deck radius, 0 at 1.8 times, monotone non-increasing with distance, continuous (no step above 0.05 between samples 0.05 radii apart), and never NaN for any input including 0 and negatives; `crackField` and `veinField` are deterministic for a seed, always within 0..1, finite on the unit sphere sampled on a coarse grid, have a land share where the value is above 0.5 of between 1 and 15 percent (cracks and veins are thin), and different seeds give different fields; `rockPalette("#ff7a45")` produces a base whose hue is within 25 degrees of the tint's hue (so Shipyard reads orange, not brown) and whose saturation is at least 0.35, for each of the seven asteroid tints; `vein` is brighter than `base`; all outputs are valid colours.
- [ ] **Step 2:** Run `cd frontend && node --test tests/asteroidSurface.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement with the existing `fbm` and `perlin` from `space/noise.ts` and `mulberry32` where randomness is needed; keep it pure; name and comment the constants.
- [ ] **Step 4:** Run the test, `npm test`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: pure asteroid surface functions`.

### Task 2: Rounded rock with cracks, glowing veins and warm colours

**Files:**
- Modify: `frontend/src/belt/space/rock.ts`, `frontend/src/belt/space/stored.ts` (store the new attribute), `frontend/src/belt/asteroids.ts`, `frontend/src/belt/space/orbit.ts` (tints only if the test shows a need), `frontend/src/belt/look.ts`
- Test: `frontend/tests/rockGeometry.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `rockGeometry(seed, tint, detail?)` keeps its signature and still returns unit-size geometry with `position`, `normal`, `color` and now a `vein` float attribute (0..1), cached and stored between opens; the flat region is only the deck circle (use `deckBlend` with the deck radius divided by `ROCK_SCALE`), the rest of the top is a rounded dome that continues smoothly out to the existing silhouette, and the deck still sits flush on the flat circle (`DECK_Y` unchanged); `LOOK.asteroids = { veinGlow: 1, veinPulse: 1, rimLight: 1 }`.

- [ ] **Step 1: Write failing tests** (geometry builds in Node: `buildRock` uses only three geometry classes): the top of the built rock inside the deck circle is flat within 0.01 (max minus min y of vertices within the circle); outside the circle the top height falls away smoothly (the largest height step between neighbouring vertices does not exceed a stated limit, and the maximum surface slope at the shoulder is below a stated limit, so no crease); the `vein` attribute exists, is within 0..1, has between 1 and 12 percent of vertices above 0.5, and none on the flat deck circle; `color` has no NaN and the Shipyard rock's average colour hue is within 30 degrees of orange; the bounding box stays within 10 percent of the old rock's (the level-up scale limit of 1.3 and every flight and clearance test depend on it); the stored-rock round trip (`geometryToArrays` then `arraysToGeometry`) keeps the `vein` attribute.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** In `buildRock`: replace the global `v.y > FLAT_Y` squash with the `deckBlend` flattening of the deck circle only, keep an even, rounded dome elsewhere; add crack grooves (a thin dark channel) and vein attribute from the new fields; colour from `rockPalette`, with darker bowls, dusty rims and ridges; add more terrain detail at fine scale (small craters, grit, strata bands) while keeping vertex count and build cost near today's (measure the cold build time; report it). Store the `vein` attribute in `stored.ts` (extend the arrays type, keep old entries ignored by the fingerprint). Include every pure function it uses in the `fingerprint(...)` call at the bottom of `rock.ts` so old stored rocks are not reused. In `asteroids.ts` give the rock material an emissive vein glow: patch the material (`onBeforeCompile`) so vein strength times the vein colour adds to the emissive, pulsing slowly per asteroid (a shared uniform, a different phase for each), stronger at night (read the night amount the way other materials do) and scaled by `LOOK.asteroids.veinGlow`; add a faint rim light on the night side through `rimLight`; keep the material's other behaviour; guard the shader replace (warn once if the target string is not found).
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS (including the growth and clearance tests).
- [ ] **Step 5:** Commit `feat: rounded asteroids with cracks, glowing veins and warm colours`.

### Task 3: Holographic haze below and behind each asteroid

**Files:**
- Create: `frontend/src/belt/asteroidHaze.ts`
- Modify: `frontend/src/belt/asteroids.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/asteroidHaze.test.ts`

**Interfaces:**
- Produces: `hazeLayers(seed: number, tint: string, count: number): { y: number; radius: number; alpha: number; phase: number; drift: number }[]` (pure: layers stacked below the rock, widest near the rock and fading downward, different per asteroid); `createHaze(kit, tint, seed): { group: THREE.Group; update(t: number): void }`; `LOOK.asteroids.haze = { enabled: true, strength: 1, motion: 1 }`.

- [ ] **Step 1: Write failing tests:** `hazeLayers` is deterministic for a seed; returns `count` layers; radii between 0.6 and 1.6 times the rock's width and decreasing downward; total alpha under a stated cap so the haze never hides the rock or the stars; different seeds give different phases; count 0 or NaN returns `[]`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `createHaze`: a few soft, additive, `depthWrite: false` layered discs and a faint thin vertical shaft of light (a holographic projection feel: soft grid lines or scan bands that move slowly) below and slightly behind the rock, in the building's tint, with slow drift; it scales with the rock during a level-up (put it inside `grown`); its textures are built once and shared across the seven; `LOOK.asteroids.haze.enabled: false` adds nothing; Balanced uses fewer layers; dispose everything; no per-frame allocations. It must not appear inside the camera's desk view or the flight approach (it hangs under the rock) and must not cross the station or neighbouring asteroids at the belt radius (keep the radius within the rock's width times 1.6).
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: holographic haze under each asteroid`.

### Task A-live: Part A real-run check (controller-owned)

- [ ] On the throwaway server (`http://127.0.0.1:5173`, no backend): day and night screenshots of the belt view and close views of two or three asteroids (orbit the camera or fly to them with pushState to `/b/projects`, `/b/gym`, `/b/mail`); confirm the rounded shoulder (no crease), the flat desk circle, cracks and veins at night, Shipyard orange, the haze, and the desk view and flights unchanged; frame rate (High and Balanced); cold rock build time and the stored second load; write the handoff note, update the private spec, open the pull request (do not merge); update the installed app after the owner merges.

---

## Part B: surface features and landing pads

### Task 4: Surface features and landing pads (placement pure)

**Files:**
- Create: `frontend/src/belt/surfaceLayout.ts`, `frontend/src/belt/surfaceFeatures.ts`
- Modify: `frontend/src/belt/asteroids.ts`, `frontend/src/belt/look.ts`
- Test: `frontend/tests/surfaceLayout.test.ts`

**Interfaces:**
- Produces: `type FeatureSpot = { kind: string; angleDeg: number; radialOffset: number; yaw: number; size: number; onSide: boolean }`; `featureLayout(id: BuildingId): { features: FeatureSpot[]; pad: FeatureSpot }` (pure, one fixed distinct layout per asteroid; positions are on the rock's rounded surface outside the deck circle; `pad.onSide` true for some asteroids); `createSurfaceFeatures(id: BuildingId, kit: Kit, ground: Ground): { group: THREE.Group; update(t: number): void }` (visual builders per kind, placed with `rockGround`); `LOOK.asteroids.features = { enabled: true, lights: 1, motion: 1 }`.

Proposed designs (the owner can edit this list before the task starts; each asteroid gets a related but different set: a building or dome, a rover or vehicle, lights or rigs, and one landing pad):
- **jobs** (Opportunity Office, teal): a glass space-bubble observatory dome with a small scanning dish; a small rover; a flat pad on the top shoulder.
- **mail** (Post Office, amber): a rocket terminal: a sorting hall with a gantry and two landing pads on the side (it is where the rockets start); small beacon lights.
- **gym** (Training Bay, red): an obstacle track of lit hoops round part of the shoulder; a rover with a pennant; a pad on the side.
- **projects** (Shipyard, orange): an excavation site: a drilling pit with glowing ore, a crane and a hauling rover; a pad on the far shoulder.
- **relationships** (Crew Quarters, pink): three small habitat cabins with warm lit windows and a garden bubble; a small rover; a pad near the cabins.
- **career** (Flight School, violet): a short lit runway strip on the shoulder with a small rocket on a pad on the side; windsock light.
- **library** (Data Core, green): server crystal spires with travelling light pulses, a satellite dish and a rover; a pad on the top shoulder.

- [ ] **Step 1: Write failing tests:** `featureLayout` is deterministic and has an entry for each of the seven asteroids; every feature and pad lies outside the deck circle plus a margin of 0.5 and on the rock's rounded surface (use `rockGround` on the built rock geometry from Task 2, in Node); none lies within the robot's desk view cone (the sector behind the desk that the camera sees: take it from `DESK_SPOT` in `frontend/src/interior/workspace.ts`) or within 1.0 of the landmark's footprint or the construction worksite (`createWorksite` position (-1.3, 0, -2.4) scaled 0.7); no two features on one asteroid overlap (distance larger than the sum of their sizes); at the highest level-up tier none collides with any growth piece (`shown(...)` in `tests/growthStub.ts`, same method as `tests/growthClearance.test.ts`); at least three asteroids have a pad on the side; the seven layouts are pairwise different (kinds and angles); no NaN.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `featureLayout` and the visual builders (merge by material, instance repeated parts, cheap materials, glow through the kit; each asteroid's tint on its lights; each pad a distinct design: a round lit pad, a hex pad, a cross pad, a runway strip, a pair of pads, and so on), attach inside `grown` so features scale with the rock during a level-up; dispose everything; quality scaling on Balanced (fewer small parts); `LOOK.asteroids.features.enabled: false` adds nothing.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck`, `npm run build`, `npx prettier --check src tests`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: unique surface features and landing pads`.

### Task B-live: Part B real-run check (controller-owned)

- [ ] On the throwaway server: screenshots of the belt view and close views of each asteroid (fly to each with pushState and read the desk view too): the features and pads read, are all different, sit on the rock without floating or clipping, and never block the desk view or the flights; frame rate; write the handoff note, open the pull request (do not merge), update the installed app after the owner merges.

---

## Self-review

- **Spec coverage (stage 4):** only the desk circle flat and the rest rounded (Tasks 1 and 2); terrain, craters, cracks and glowing veins at night (Task 2); a holographic haze with motion (Task 3); orange Shipyard and livelier warm colours (Tasks 1 and 2); unique features and landing pads per asteroid (Task 4).
- **Types:** `deckBlend`, `crackField`, `veinField`, `rockPalette` (Task 1) feed `buildRock` (Task 2); the `vein` attribute is stored (Task 2) and read by the material patch; `hazeLayers` (Task 3) is pure and tested before the mesh; `featureLayout` (Task 4) is pure and tested against the real rock, the desk view and the growth footprints before the builders place anything.
- **Review Focus** lines map to tests: collisions (Task 4 tests with the growth stub), fingerprint and stored attribute (Task 2 tests), crease (Task 2 slope test), night look and performance (the live checks).
- **Plan calls (flag to the owner):** the per-asteroid feature list above; the shoulder width of 0.6 deck radii; the rock bounding box staying within 10 percent of today's; vein share 1 to 12 percent; cracks and veins as emissive glow through a patched material; the haze as soft layered discs with a faint light shaft.
