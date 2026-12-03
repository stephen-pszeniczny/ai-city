// Tests for the chair back that bends with the robot's lean. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BODY_BOB,
  BODY_HOP,
  LEAN_RANGE,
  MAX_BACK_TILT,
  backClearance,
  chairBackSlide,
  chairBackTilt,
} from "../src/interior/chairLean.ts";

/** Every lean the robot reaches (stretch to read), every lift (low bob, high bob, hop peak). */
function* poses(): Generator<{ lean: number; lift: number }> {
  const lifts = [-BODY_BOB, 0, BODY_BOB, BODY_HOP - BODY_BOB, BODY_HOP + BODY_BOB];
  for (let lean = LEAN_RANGE.stretch; lean <= LEAN_RANGE.read + 1e-9; lean += 0.005)
    for (const lift of lifts) yield { lean, lift };
}

test("the body clears the chair back by 1 cm in every pose", () => {
  let worst = Infinity;
  for (const { lean, lift } of poses()) worst = Math.min(worst, backClearance(lean, lift));
  assert.ok(worst >= 0.01, `worst clearance ${worst}`);
});

test("the named poses clear the back (rest, read, cheer peak, stretch, hop)", () => {
  for (const lean of [0.06, LEAN_RANGE.read, LEAN_RANGE.cheer, LEAN_RANGE.stretch])
    for (const lift of [-BODY_BOB, BODY_BOB, BODY_HOP])
      assert.ok(backClearance(lean, lift) >= 0.01);
});

test("the back follows a lean back and never tilts forward", () => {
  assert.equal(chairBackTilt(0), 0);
  assert.equal(chairBackSlide(0), 0);
  assert.ok(chairBackTilt(-0.1) < 0, "a lean back tilts it back");
  assert.ok(chairBackTilt(-0.1) > chairBackTilt(-0.2) - 1e-12, "more lean, more tilt");
  for (const lean of [0.001, 0.06, 0.14, 1]) assert.equal(chairBackTilt(lean), 0);
});

test("the back tilts at most 0.35 rad", () => {
  assert.equal(MAX_BACK_TILT, 0.35);
  for (const lean of [-0.22, -0.5, -3]) assert.ok(Math.abs(chairBackTilt(lean)) <= 0.35 + 1e-12);
  assert.equal(chairBackTilt(-3), -0.35);
});

test("with the back fixed the body goes through it at the stretch (the bug)", () => {
  assert.ok(backClearance(LEAN_RANGE.stretch, 0, 0, 0) < 0);
});
