// Tests for the robot's arm maths: the scratch form writes into the vectors it is given and
// allocates nothing new, and gives the same answer as the allocating form. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { ARM, armPose } from "../src/interior/robotPoses.ts";

const shoulder = new THREE.Vector3(ARM.shoulder.x, ARM.shoulder.y, ARM.shoulder.z);
const targets = [
  new THREE.Vector3(0.3, 0.8, 0.5),
  new THREE.Vector3(0.6, 1.45, 0.1),
  new THREE.Vector3(2, 2, 2), // out of reach: clamped
];

test("armPose with an out argument returns that same out and its vectors", () => {
  const out = { elbow: new THREE.Vector3(), hand: new THREE.Vector3() };
  const { elbow, hand } = out;
  for (const t of targets) {
    const r = armPose(shoulder, t, 1, out);
    assert.equal(r, out);
    assert.equal(r.elbow, elbow);
    assert.equal(r.hand, hand);
  }
});

test("the scratch form gives the allocating form's answer, even with the target as out.hand", () => {
  for (const side of [-1, 1]) {
    for (const t of targets) {
      const fresh = armPose(shoulder, t, side);
      const out = { elbow: new THREE.Vector3(), hand: t.clone() };
      armPose(shoulder, out.hand, side, out);
      assert.ok(out.elbow.distanceTo(fresh.elbow) < 1e-9);
      assert.ok(out.hand.distanceTo(fresh.hand) < 1e-9);
    }
  }
});

test("the allocating form hands back fresh vectors each time and leaves the target alone", () => {
  const t = targets[0]!.clone();
  const a = armPose(shoulder, t, 1);
  const b = armPose(shoulder, t, 1);
  assert.notEqual(a.hand, b.hand);
  assert.notEqual(a.elbow, b.elbow);
  assert.ok(t.equals(targets[0]!));
});
