// Tests for the chair back that bends with the robot's lean. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LOOK } from "../src/belt/look.ts";
import {
  BODY_BOB,
  BODY_HOP,
  CHAIR_BACK,
  CUSHION_R,
  MAX_BACK_TILT,
  backClearance,
  chairBackTilt,
} from "../src/interior/chairLean.ts";
import { BODY_PIVOT_Y, LEAN, LEAN_CHEER_PEAK, ROBOT } from "../src/interior/robotPoses.ts";

/** Every lean the robot reaches (stretch to read), every lift (low bob, high bob, hop peak). */
function* poses(): Generator<{ lean: number; lift: number }> {
  const bob = BODY_BOB * LOOK.robot.bob;
  const lifts = [-bob, 0, bob, BODY_HOP - bob, BODY_HOP + bob];
  for (let lean = LEAN.stretch; lean <= LEAN.read + 1e-9; lean += 0.005)
    for (const lift of lifts) yield { lean, lift };
}

test("the body clears the chair back by 1 cm in every pose", () => {
  let worst = Infinity;
  for (const { lean, lift } of poses()) worst = Math.min(worst, backClearance(lean, lift));
  assert.ok(worst >= 0.01, `worst clearance ${worst}`);
});

test("the named poses clear the back (rest, read, cheer peak, stretch, hop)", () => {
  for (const lean of [0.06, LEAN.read, LEAN_CHEER_PEAK, LEAN.stretch])
    for (const lift of [-BODY_BOB * LOOK.robot.bob, BODY_BOB * LOOK.robot.bob, BODY_HOP])
      assert.ok(backClearance(lean, lift) >= 0.01);
});

test("the back follows a lean back and never tilts forward", () => {
  assert.equal(chairBackTilt(0), 0);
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
  assert.ok(backClearance(LEAN.stretch, 0, 0, 0) < 0);
});

test("the hinge stays on the cushion's rear edge at every lean", () => {
  // The back only rotates about its hinge: the hinge is fixed, within 2 cm of the cushion's edge.
  assert.ok(Math.abs(CHAIR_BACK.restZ) >= CUSHION_R - 0.01);
  assert.ok(Math.abs(CHAIR_BACK.restZ) - CUSHION_R <= 0.02, "the back sits on the seat");
  assert.ok(Math.abs(CHAIR_BACK.hingeY - ROBOT.seatY) <= 0.03, "the hinge is at seat height");
});

test("the robot leans from its hips, near the seat", () => {
  assert.ok(Math.abs(BODY_PIVOT_Y - ROBOT.seatY) <= 0.15);
});

test("the body does not slide off the cushion when it leans back", () => {
  // The capsule's lowest point (the bottom of the body) moves back less than 6 cm at the stretch.
  const bottomShift = Math.abs((0.5 - BODY_PIVOT_Y) * Math.sin(LEAN.stretch));
  assert.ok(bottomShift < 0.06, `bottom shifts ${bottomShift}`);
});
