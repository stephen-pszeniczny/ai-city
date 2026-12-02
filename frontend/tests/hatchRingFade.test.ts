// Tests for the hatch glow ring's fade (it must be gone before the camera crosses its plane).
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hatchRingFade } from "../src/belt/hatchDoorMesh.ts";

test("the ring is fully lit from far out and gone inside the throat", () => {
  assert.equal(hatchRingFade(10), 1);
  assert.equal(hatchRingFade(4.2), 1);
  assert.equal(hatchRingFade(3.3), 0);
  assert.equal(hatchRingFade(2.97), 0);
  assert.equal(hatchRingFade(-5), 0);
});

test("the fade is bounded and never rises as the camera goes in", () => {
  let last = 1;
  for (let z = 6; z >= 2; z -= 0.01) {
    const f = hatchRingFade(z);
    assert.ok(f >= 0 && f <= 1, `z ${z}: ${f}`);
    assert.ok(f <= last + 1e-12, `z ${z}: ${f} rose above ${last}`);
    last = f;
  }
});

test("the fade depends only on the camera's z, and is half way in the middle", () => {
  assert.ok(Math.abs(hatchRingFade(3.75) - 0.5) < 1e-9);
  assert.equal(hatchRingFade(3.6), hatchRingFade(3.6));
});

test("a NaN z leaves the ring fully lit", () => {
  assert.equal(hatchRingFade(Number.NaN), 1);
});

test("a camera far from the hatch's axis keeps the ring fully lit at any z", () => {
  assert.equal(hatchRingFade(0, 5), 1);
  assert.equal(hatchRingFade(3.3, 3.5), 1);
  assert.equal(hatchRingFade(-5, 10), 1);
});

test("a camera near the axis fades as before", () => {
  assert.equal(hatchRingFade(3.3, 0.5), 0);
  assert.equal(hatchRingFade(3.3, 3), 0);
  assert.equal(hatchRingFade(3.3), 0);
});
