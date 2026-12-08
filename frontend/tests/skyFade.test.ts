// Tests for the day/night fade state. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createSkyFade } from "../src/belt/space/skyFade.ts";

test("pressing Night mid-way through the long auto fade finishes in the short time, no jump", () => {
  const f = createSkyFade(20);
  f.update(0);
  f.request(true, {}, 0); // auto fade, 20 s
  f.update(0);
  const mid = f.update(10);
  assert.ok(mid > 0.4 && mid < 0.6);
  f.request(true, { seconds: 3 }, 10);
  assert.equal(f.update(10.0001) > mid - 0.01, true); // continues from here (start at next frame)
  const first = f.update(10.1);
  assert.ok(Math.abs(first - mid) < 0.05);
  assert.equal(f.update(13.2), 1);
});

test("a repeat request with the same seconds keeps the fade's start", () => {
  const f = createSkyFade(20);
  f.request(true, { seconds: 3 }, 0);
  f.update(0);
  const a = f.update(1.5);
  f.request(true, { seconds: 3 }, 1.5);
  assert.equal(f.update(1.5), a);
  assert.equal(f.update(3), 1);
});

test("a request already at its target does nothing; instant jumps", () => {
  const f = createSkyFade(20);
  f.request(true, { instant: true }, 0);
  assert.equal(f.amount(), 1);
  f.request(true, { seconds: 3 }, 0);
  assert.equal(f.update(5), 1);
  f.request(false, { instant: true }, 5);
  assert.equal(f.update(6), 0);
});
