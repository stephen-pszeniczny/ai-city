// Tests for the belt rocks' variety. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { GLOW_COLOURS, rockSpecs } from "../src/belt/space/rockVariety.ts";

const OPTS = { shapes: 8, glowShare: 0.08 };

test("the same seed gives the same list, different seeds differ", () => {
  assert.deepEqual(rockSpecs(900, 5, OPTS), rockSpecs(900, 5, OPTS));
  assert.notDeepEqual(rockSpecs(900, 5, OPTS), rockSpecs(900, 6, OPTS));
});

test("returns exactly count specs", () => {
  assert.equal(rockSpecs(900, 1, OPTS).length, 900);
  assert.equal(rockSpecs(37, 1, OPTS).length, 37);
});

test("every shape index is in range and every shape is used", () => {
  const used = new Set<number>();
  for (const r of rockSpecs(900, 3, OPTS)) {
    assert.ok(Number.isInteger(r.shape) && r.shape >= 0 && r.shape < OPTS.shapes);
    used.add(r.shape);
  }
  assert.equal(used.size, OPTS.shapes);
});

test("sizes spread at least 5x between the 5th and 95th percentile, with a heavy tail", () => {
  const sizes = rockSpecs(900, 3, OPTS)
    .map((r) => r.size)
    .sort((a, b) => a - b);
  const at = (p: number) => sizes[Math.floor(p * (sizes.length - 1))]!;
  assert.ok(at(0.95) / at(0.05) >= 5);
  assert.ok(sizes[sizes.length - 1]! >= 4 * at(0.5));
  assert.ok(sizes.filter((s) => s >= 0.8).length >= 3);
  assert.ok(sizes.every((s) => Number.isFinite(s) && s > 0));
});

test("the glow share is within 25 percent of the target", () => {
  for (const seed of [1, 2, 3, 99]) {
    const glowing = rockSpecs(900, seed, OPTS).filter((r) => r.glow > 0).length;
    assert.ok(Math.abs(glowing - 900 * OPTS.glowShare) <= 900 * OPTS.glowShare * 0.25);
  }
});

test("glowing rocks glow above 0.3 with a palette colour, the others do not glow", () => {
  assert.equal(GLOW_COLOURS.length, 4); // ember orange, ice blue, mineral green, gold
  const colours = new Set<number>();
  for (const r of rockSpecs(900, 3, OPTS)) {
    assert.ok(r.glow >= 0 && r.glow <= 1);
    if (r.glow > 0) {
      assert.ok(r.glow > 0.3);
      assert.ok(Number.isInteger(r.glowColour) && r.glowColour >= 0);
      assert.ok(r.glowColour < GLOW_COLOURS.length);
      colours.add(r.glowColour);
    }
  }
  assert.equal(colours.size, GLOW_COLOURS.length);
});

test("neighbouring rocks rarely repeat both shape and colour", () => {
  const specs = rockSpecs(900, 3, OPTS);
  let same = 0;
  for (let i = 1; i < specs.length; i++) {
    if (specs[i]!.shape === specs[i - 1]!.shape && specs[i]!.colour === specs[i - 1]!.colour)
      same++;
  }
  assert.ok(same / (specs.length - 1) <= 0.15);
});

test("a bad count returns an empty list and never throws", () => {
  for (const n of [0, NaN, -5, Infinity, -Infinity]) {
    assert.deepEqual(rockSpecs(n, 1, OPTS), []);
  }
});
