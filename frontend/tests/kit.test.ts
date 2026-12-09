// Tests for the design kit's small helpers. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { clamp01, progressPercent } from "../src/ui/kitMath.ts";

test("clamp01 keeps values between 0 and 1", () => {
  assert.equal(clamp01(-1), 0);
  assert.equal(clamp01(0.4), 0.4);
  assert.equal(clamp01(2), 1);
  assert.equal(clamp01(Number.NaN), 0);
});

test("progressPercent rounds to a whole percent", () => {
  assert.equal(progressPercent(0.425), "43%");
  assert.equal(progressPercent(-1), "0%");
  assert.equal(progressPercent(2), "100%");
  assert.equal(progressPercent(Number.NaN), "0%");
});

import { countFrame, rubberBand, weekStrip } from "../src/ui/kitMath.ts";

test("count-through starts at the old value and lands exactly on the new one", () => {
  assert.equal(countFrame(6240, 7490, 0), 6240);
  assert.equal(countFrame(6240, 7490, 1), 7490);
  assert.equal(countFrame(6240, 7490, 2), 7490);
  const mid = countFrame(0, 100, 0.5);
  assert.ok(mid > 50 && mid < 100); // eases out: past halfway at half time
});
test("count-through works downward", () => assert.equal(countFrame(12, 11, 1), 11));
test("rubber band gives a little and never passes its limit", () => {
  assert.equal(rubberBand(0), 0);
  assert.ok(rubberBand(10) > 0 && rubberBand(10) < 10);
  assert.ok(rubberBand(10_000) <= 22);
  assert.equal(rubberBand(-40), -rubberBand(40));
});
test("week strip runs Monday to Sunday around today", () => {
  const s = weekStrip(new Date(2026, 11, 8)); // a Tuesday
  assert.deepEqual(s.map((d) => d.label), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  assert.deepEqual(s.slice(0, 3).map((d) => d.state), ["done", "today", "ahead"]);
  assert.equal(s[0].day, 7);
});
