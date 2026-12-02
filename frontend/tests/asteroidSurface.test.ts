// Tests for the pure asteroid surface functions. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  crackField,
  deckBlend,
  rockPalette,
  veinField,
} from "../src/belt/space/asteroidSurface.ts";

const R = 3 / 4.8;
const TINTS = ["#41c9d6", "#ffb547", "#ff5d6c", "#ff7a45", "#ff7ab8", "#9b7bff", "#55d39a"];
const WARM = new Set(["#ff5d6c", "#ffb547", "#ff7a45", "#ff7ab8"]);

function hsl(n: number): [number, number, number] {
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return [h, s, l];
}
const hexToNum = (h: string) => parseInt(h.slice(1), 16);
const hueDiff = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

test("deckBlend is 1 inside the deck and 0 well outside", () => {
  assert.equal(deckBlend(0, 0, R), 1);
  assert.equal(deckBlend(0.9 * R, 0, R), 1);
  assert.equal(deckBlend(0, -0.9 * R, R), 1);
  assert.equal(deckBlend(1.8 * R, 0, R), 0);
});

test("deckBlend never rises with distance and has no big jump", () => {
  let prev = 1;
  for (let i = 0; i <= 80; i++) {
    const v = deckBlend(i * 0.05 * R, 0, R);
    assert.ok(v <= prev + 1e-12, `rose at step ${i}`);
    // Smoothstep over a 0.6-radius shoulder has a steepest step of 0.125 per 0.05 radii.
    assert.ok(prev - v <= 0.13, `jump at step ${i}`);
    prev = v;
  }
});

test("deckBlend is never NaN", () => {
  for (const [x, z] of [
    [0, 0],
    [-1, -2],
    [5, -5],
    [1e-9, 0],
    [-0.3, 0.4],
  ]) {
    const v = deckBlend(x, z, R);
    assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
  }
});

for (const [name, fn] of [
  ["crackField", crackField],
  ["veinField", veinField],
] as const) {
  const grid: [number, number, number][] = [];
  // Fibonacci sphere: even coverage with no extra crowding at the poles.
  const POINTS = 7000;
  for (let i = 0; i < POINTS; i++) {
    const y = 1 - (2 * (i + 0.5)) / POINTS;
    const r = Math.sqrt(1 - y * y);
    const ph = i * Math.PI * (3 - Math.sqrt(5));
    grid.push([r * Math.cos(ph), y, r * Math.sin(ph)]);
  }
  test(`${name} is deterministic, in range and thin`, () => {
    let above = 0;
    for (const p of grid) {
      const v = fn(p, 7);
      assert.equal(v, fn(p, 7));
      assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
      if (v > 0.5) above++;
    }
    const share = above / grid.length;
    assert.ok(share > 0.01 && share < 0.15, `share ${share}`);
  });
  test(`${name} differs between seeds`, () => {
    let diff = 0;
    for (const p of grid) if (Math.abs(fn(p, 1) - fn(p, 2)) > 0.1) diff++;
    assert.ok(diff / grid.length >= 0.02, `only ${diff} differing samples`);
  });
}

test("rockPalette pulls the rock toward each tint", () => {
  for (const t of TINTS) {
    const p = rockPalette(t);
    for (const k of ["base", "dust", "vein", "rimLight"] as const) {
      assert.ok(Number.isInteger(p[k]) && p[k] >= 0 && p[k] <= 0xffffff, `${t} ${k}`);
    }
    const [th] = hsl(hexToNum(t));
    const [bh, bs, bl] = hsl(p.base);
    const warm = WARM.has(t);
    assert.ok(hueDiff(bh, th) <= (warm ? 25 : 40), `${t} hue ${bh} vs ${th}`);
    assert.ok(bs >= (warm ? 0.35 : 0.25), `${t} saturation ${bs}`);
    if (warm) assert.ok(bl >= 0.33, `${t} base lightness ${bl} reads brown`);
    assert.ok(hsl(p.vein)[2] > bl, `${t} vein not brighter`);
  }
});
