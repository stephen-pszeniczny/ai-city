// Tests for the nebula layout: distinct hues, shapes and sizes, kept off the sun and the planets.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as THREE from "three";

import {
  NEBULA_ALPHA_CAP,
  nebulaClouds,
  nebulaPeakAlpha,
  skyBodies,
} from "../src/belt/space/skyLayout.ts";
import { SUN_DIR } from "../src/belt/space/skyDirections.ts";

const SEEDS = [1, 77, 184, 9001, 123456];
const deg = (a: THREE.Vector3, b: THREE.Vector3) => (a.angleTo(b) * 180) / Math.PI;
const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};
const pairs = <T>(xs: T[]): [T, T][] =>
  xs.flatMap((a, i) => xs.slice(i + 1).map((b): [T, T] => [a, b]));

test("the same seed gives the same clouds", () => {
  const f = (s: number) => nebulaClouds(s).map((c) => [c.dir.toArray(), c.size, c.hue]);
  assert.deepEqual(f(184), f(184));
});

test("four to six clouds, each with two to five layers and no NaN", () => {
  for (const s of SEEDS) {
    const clouds = nebulaClouds(s);
    assert.ok(clouds.length >= 4 && clouds.length <= 6, `count ${clouds.length}`);
    for (const c of clouds) {
      assert.ok(c.layers >= 2 && c.layers <= 5 && Number.isInteger(c.layers));
      for (const v of [...c.dir.toArray(), c.size, c.hue, c.saturation, c.elongation])
        assert.ok(Number.isFinite(v));
    }
  }
});

test("hues are at least 50 degrees apart and saturation stays moderate", () => {
  for (const s of SEEDS) {
    const clouds = nebulaClouds(s);
    for (const [a, b] of pairs(clouds)) assert.ok(hueGap(a.hue, b.hue) >= 50, `seed ${s}`);
    for (const c of clouds) assert.ok(c.saturation >= 0.35 && c.saturation <= 0.6);
  }
});

test("each cloud has its own shape and size", () => {
  for (const s of SEEDS) {
    for (const [a, b] of pairs(nebulaClouds(s))) {
      assert.ok(Math.abs(a.elongation - b.elongation) >= 0.25, `elongation, seed ${s}`);
      const big = Math.max(a.size, b.size);
      const small = Math.min(a.size, b.size);
      assert.ok(big / small >= 1.25, `size, seed ${s}`);
    }
  }
});

test("no cloud sits near the sun, and none is centred on a planet or the galaxy", () => {
  for (const s of SEEDS) {
    const bodies = skyBodies(184);
    for (const c of nebulaClouds(s)) {
      assert.ok(deg(c.dir, SUN_DIR) > 25, `sun, seed ${s}`);
      for (const b of bodies) assert.ok(deg(c.dir, b.dir) >= 8, `${b.kind}, seed ${s}`);
    }
  }
});

test("combined peak brightness stays under the cap", () => {
  for (const s of SEEDS) {
    const total = nebulaClouds(s).reduce((sum, c) => sum + nebulaPeakAlpha(c), 0);
    assert.ok(total <= NEBULA_ALPHA_CAP, `total ${total}`);
  }
});
