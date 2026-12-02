// Tests for the OKLCH colour and gradient helpers. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { oklch, oklchGradient } from "../src/ui/oklch.ts";

test("oklch builds a colour string", () => {
  assert.equal(oklch(0.62, 0.19, 264), "oklch(0.62 0.19 264)");
});

test("oklch writes alpha with the slash form", () => {
  assert.ok(oklch(0.62, 0.19, 264, 0.5).endsWith("/ 0.5)"));
});

test("oklch rejects out-of-range values", () => {
  assert.throws(() => oklch(1.2, 0, 0), RangeError);
  assert.throws(() => oklch(0.5, 0.2, 400), RangeError);
  assert.throws(() => oklch(0.5, 0.2, 10, 2), RangeError);
});

test("oklchGradient interpolates in oklch", () => {
  const a = oklch(0.5, 0.1, 10);
  const b = oklch(0.7, 0.1, 200);
  const g = oklchGradient(135, [a, b]);
  assert.ok(g.startsWith("linear-gradient(in oklch 135deg,"));
  assert.ok(g.includes(a) && g.includes(b));
});

test("oklchGradient needs at least two stops", () => {
  assert.throws(() => oklchGradient(90, [oklch(0.5, 0.1, 10)]), RangeError);
});
