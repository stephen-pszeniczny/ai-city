// Tests for the snow shape and the season rule. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { snowShape, surfaceAt } from "../src/desktop/snow/snowShape.ts";
import { nextSnowMode, parseSnowMode, snowActive } from "../src/desktop/snowSeason.ts";
import { LOOK } from "../src/belt/look.ts";

const wide = { width: 900, radius: 20, maxH: 22 };

test("the same seed gives the same drift, another seed another", () => {
  assert.deepEqual(snowShape({ ...wide, seed: 7 }), snowShape({ ...wide, seed: 7 }));
  assert.notDeepEqual(snowShape({ ...wide, seed: 7 }).h, snowShape({ ...wide, seed: 8 }).h);
});
test("drift heights stay within their limits", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    for (const h of snowShape({ ...wide, seed }).h) assert.ok(h >= 2.5 && h <= 22, `${h}`);
    for (const h of snowShape({ width: 200, radius: 20, maxH: 16, seed }).h) assert.ok(h >= 4 && h <= 16, `${h}`);
  }
});
test("a narrow panel gets one smooth mound, tallest in the middle third", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = snowShape({ width: 100, radius: 20, maxH: 9, seed });
    assert.equal(s.tiny, true);
    const top = s.h.indexOf(Math.max(...s.h)) / (s.h.length - 1);
    assert.ok(top > 0.25 && top < 0.75, `${top}`);
  }
  assert.equal(snowShape({ ...wide, seed: 1 }).tiny, false);
});
test("corner rolls stay within their length limits", () => {
  const { cornerRollMin, cornerRollMax } = LOOK.snow;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    for (const l of snowShape({ ...wide, seed }).cornerLen) assert.ok(l >= cornerRollMin && l <= cornerRollMax, `${l}`);
  }
});
test("the overhang follows the drift: deepest snow spills furthest", () => {
  for (const seed of [1, 2, 3, 4]) {
    const s = snowShape({ ...wide, seed });
    const hi = s.h.indexOf(Math.max(...s.h));
    const lo = s.h.indexOf(Math.min(...s.h));
    assert.ok(s.lip[hi] >= s.lip[lo], `${seed}`);
  }
});
test("surfaceAt reads the drift height and clamps outside the panel", () => {
  const s = snowShape({ ...wide, seed: 3 });
  assert.equal(surfaceAt(s, -50), s.h[0]);
  assert.equal(surfaceAt(s, 5000), s.h[s.h.length - 1]);
});
test("a zero or negative width never makes NaN paths", () => {
  for (const width of [0, -10, 5]) {
    const s = snowShape({ width, radius: 20, maxH: 22, seed: 1 });
    assert.ok(!s.topPath.includes("NaN") && !s.lipPath.includes("NaN"));
    assert.ok(s.h.every(Number.isFinite));
  }
});
test("auto snow runs December 1 to January 6", () => {
  assert.equal(snowActive("auto", new Date(2026, 11, 1)), true);
  assert.equal(snowActive("auto", new Date(2027, 0, 6)), true);
  assert.equal(snowActive("auto", new Date(2027, 0, 7)), false);
  assert.equal(snowActive("auto", new Date(2026, 10, 30)), false);
  assert.equal(snowActive("off", new Date(2026, 11, 25)), false);
  assert.equal(snowActive("on", new Date(2026, 6, 1)), true);
});
test("a bad stored snow mode falls back to auto, and the toggle cycles", () => {
  assert.equal(parseSnowMode("junk"), "auto");
  assert.equal(parseSnowMode(null), "auto");
  assert.equal(parseSnowMode("on"), "on");
  assert.equal(nextSnowMode("off"), "on");
  assert.equal(nextSnowMode("on"), "auto");
  assert.equal(nextSnowMode("auto"), "off");
});
test("a forced mound keeps the same shape type at any width (the rail while it slides)", () => {
  for (const width of [64, 184, 248, 900]) assert.equal(snowShape({ width, radius: 22, maxH: 9, seed: 3, mound: true }).tiny, true);
});
