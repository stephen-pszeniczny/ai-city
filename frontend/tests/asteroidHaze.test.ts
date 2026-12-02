// Tests for the holographic haze under each asteroid. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { HAZE_TOP_Y, ROCK_WIDTH, createHaze, hazeLayers } from "../src/belt/asteroidHaze.ts";
import { ROCK_SCALE } from "../src/belt/growth/deck.ts";
import { LOOK } from "../src/belt/look.ts";
import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import { rockGeometry } from "../src/belt/space/rock.ts";

/**
 * Most the summed layer alpha may reach, including the night boost (the shader
 * multiplies by 1 + 0.6 * night): the haze must never hide the rock or the stars.
 * The plain sum is layerAlpha (0.6), so a doubled layer set would break this cap.
 */
const ALPHA_CAP = 1.0;
const NIGHT_BOOST = 1 + 0.6;
const TINT = "#41c9d6";

test("hazeLayers is deterministic for a seed", () => {
  assert.deepEqual(hazeLayers(3, TINT, 5), hazeLayers(3, TINT, 5));
});

test("hazeLayers returns count layers", () => {
  for (const n of [1, 3, 5]) assert.equal(hazeLayers(2, TINT, n).length, n);
});

test("radii stay within 0.6 to 1.6 of the rock's width and shrink downward", () => {
  for (const seed of [1, 2, 3.7, 9]) {
    const layers = hazeLayers(seed, TINT, 5);
    for (const l of layers) {
      assert.ok(l.radius >= 0.6 * ROCK_WIDTH - 1e-9 && l.radius <= 1.6 * ROCK_WIDTH + 1e-9);
    }
    for (let i = 1; i < layers.length; i++) {
      assert.ok(layers[i].y < layers[i - 1].y, "y goes down");
      assert.ok(layers[i].radius < layers[i - 1].radius, "radius shrinks");
      assert.ok(layers[i].alpha <= layers[i - 1].alpha, "alpha fades");
    }
  }
});

test("total alpha stays under the cap", () => {
  for (const seed of [1, 2, 3.7, 9]) {
    for (const n of [1, 3, 5]) {
      const sum = hazeLayers(seed, TINT, n).reduce((s, l) => s + l.alpha, 0);
      assert.ok(sum > 0 && sum * NIGHT_BOOST <= ALPHA_CAP, `sum ${sum}`);
    }
  }
});

test("different seeds give different phases", () => {
  const a = hazeLayers(1, TINT, 4).map((l) => l.phase);
  const b = hazeLayers(2, TINT, 4).map((l) => l.phase);
  assert.notDeepEqual(a, b);
});

test("count 0 or NaN returns no layers", () => {
  assert.deepEqual(hazeLayers(1, TINT, 0), []);
  assert.deepEqual(hazeLayers(1, TINT, NaN), []);
});

test("every layer hangs below each asteroid's rock", () => {
  ASTEROIDS.forEach((def, i) => {
    const g = rockGeometry(i * 3.7 + 1.3, def.tint);
    g.computeBoundingBox();
    const bottom = g.boundingBox!.min.y * ROCK_SCALE;
    for (const l of hazeLayers(i, def.tint, 5)) assert.ok(l.y < bottom, `${def.id}: ${l.y}`);
    assert.ok(HAZE_TOP_Y < bottom);
  });
});

test("the haze is off when disabled and cleans up when disposed", () => {
  const owned: { dispose(): void }[] = [];
  const kit = {
    keep: <T>(x: T) => (owned.push(x as unknown as { dispose(): void }), x),
    rockGlow: { time: { value: 0 }, night: { value: 0 } },
  } as unknown as Parameters<typeof createHaze>[0];
  const on = createHaze(kit, TINT, 1);
  assert.ok(on.group.children.length > 0);
  on.update(1.5);
  assert.ok(owned.length > 0);
  LOOK.asteroids.haze.enabled = false;
  try {
    assert.equal(createHaze(kit, TINT, 1).group.children.length, 0);
  } finally {
    LOOK.asteroids.haze.enabled = true;
  }
});

test("reduced motion shrinks the haze drift by the motion factor", () => {
  const kit = {
    keep: <T>(x: T) => x,
    rockGlow: { time: { value: 0 }, night: { value: 0 } },
  } as unknown as Parameters<typeof createHaze>[0];
  const haze = createHaze(kit, TINT, 1);
  const disc = haze.group.children[0]!;
  haze.update(2.5, 1);
  const full = Math.hypot(disc.position.x, disc.position.z);
  haze.update(2.5, 0.3);
  const calm = Math.hypot(disc.position.x, disc.position.z);
  assert.ok(full > 0);
  assert.ok(Math.abs(calm - full * 0.3) < 1e-9, `${calm} vs ${full * 0.3}`);
});
