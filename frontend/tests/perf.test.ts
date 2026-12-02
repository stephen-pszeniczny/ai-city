// Tests for the frame meter and the frame-rate budget. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createFrameMeter, FPS_BUDGET, withinBudget } from "../src/belt/perf.ts";

function fill(m: ReturnType<typeof createFrameMeter>, n: number, ms: number) {
  for (let i = 0; i < n; i++) m.push(ms);
}

test("60 fps passes the High budget", () => {
  const m = createFrameMeter();
  fill(m, 100, 16.67);
  const s = m.stats();
  assert.ok(s);
  assert.ok(Math.abs(s.avgFps - 60) < 0.5);
  assert.equal(withinBudget(s, "high"), true);
  assert.equal(FPS_BUDGET.high.minAvgFps, 55);
  assert.equal(FPS_BUDGET.balanced.minAvgFps, 30);
});

test("40 fps fails High and passes Balanced", () => {
  const m = createFrameMeter();
  fill(m, 100, 25);
  assert.equal(withinBudget(m.stats(), "high"), false);
  assert.equal(withinBudget(m.stats(), "balanced"), true);
});

test("an empty meter has no stats and is out of budget", () => {
  const m = createFrameMeter();
  assert.equal(m.stats(), null);
  assert.equal(withinBudget(null, "balanced"), false);
});

test("invalid frame times are ignored", () => {
  const m = createFrameMeter();
  for (const v of [0, -5, NaN, Infinity]) m.push(v);
  assert.equal(m.stats(), null);
  m.push(16);
  assert.equal(m.stats()?.frames, 1);
});

test("one long frame raises worstMs but keeps avgFps finite", () => {
  const m = createFrameMeter(200);
  fill(m, 100, 16.67);
  m.push(5000);
  const s = m.stats();
  assert.ok(s);
  assert.equal(s.worstMs, 5000);
  assert.ok(Number.isFinite(s.avgFps));
});

test("the window keeps only the last frames", () => {
  const m = createFrameMeter(10);
  fill(m, 10, 100);
  fill(m, 10, 10);
  const s = m.stats();
  assert.equal(s?.frames, 10);
  assert.equal(s?.worstMs, 10);
});

test("reset clears the meter", () => {
  const m = createFrameMeter();
  fill(m, 5, 16);
  m.reset();
  assert.equal(m.stats(), null);
});
