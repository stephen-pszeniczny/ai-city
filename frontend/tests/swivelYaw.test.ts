// Tests for the chair's turn as a robot gets up for a job: whatever it was doing (a spin, a wave,
// a turn to the gadget), the chair and the robot turn back to the desk the short way before it
// rises, with no snap, and catch up with its actions again afterwards. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import { DURATIONS, type RobotAction } from "../src/interior/robotBrain.ts";
import { actionYaw, awayInSwivel, newSwivel, swivelYaw } from "../src/interior/swivelYaw.ts";

const DT = 1 / 60;
const J = LOOK.robotJobs;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (u: number) => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};
const ACTIONS = Object.keys(DURATIONS) as RobotAction[];

test("through the lead and the rise, for every action at any point, no yaw step over 0.12 rad", () => {
  for (const action of ACTIONS) {
    if (action === "cheer") continue; // turns to the camera; never during a job (a level-up rushes it)
    for (const length of DURATIONS[action]) {
      for (let p0 = 0; p0 <= 1; p0 += 0.05) {
        const s = newSwivel();
        // Seated and busy with the action, then the lead (hands lift) and the rise (away, yaw 0).
        let body = 0;
        let prevBody = NaN;
        let prevChair = NaN;
        const total = J.leadSec + J.riseSec;
        for (let t = -0.5; t <= total; t += DT) {
          const p = p0 + Math.max(t + 0.5, 0) / length;
          const turn = p < 1 ? actionYaw(action, p) : 0; // then back to typing
          const lead = t >= 0 && t < J.leadSec;
          const away = t >= J.leadSec;
          const w = lead ? smooth(t / J.leadSec) : away ? 1 : 0;
          const chair = swivelYaw(s, turn, away, away ? 0 : w, DT);
          body = away ? 0 : chair; // away, the robot's own yaw (0 facing the desk) takes over
          if (t >= 0) {
            const at = `${action} ${length}s from ${p0.toFixed(2)} at ${t.toFixed(3)}`;
            assert.ok(
              Math.abs(wrap(body - prevBody)) <= 0.12,
              `${at}: body ${body} after ${prevBody}`,
            );
            assert.ok(Math.abs(chair - prevChair) <= 0.12, `${at}: chair step`);
          }
          prevBody = body;
          prevChair = chair;
        }
        assert.ok(Math.abs(wrap(body)) < 1e-6);
      }
    }
  }
});

test("a full spin is not unwound: it turns back the short way", () => {
  const s = newSwivel();
  swivelYaw(s, Math.PI * 2 - 0.3, false, 0, DT);
  let moved = 0;
  let prev = s.yaw;
  for (let i = 0; i < 60; i++) {
    const y = swivelYaw(s, Math.PI * 2 - 0.3, false, 0.5, DT);
    moved += Math.abs(y - prev);
    prev = y;
  }
  assert.ok(moved < 0.31, `turned ${moved}`);
  assert.ok(Math.abs(wrap(s.yaw)) < 1e-6);
});

test("follows its actions directly when nothing is going on, and catches up smoothly after", () => {
  const s = newSwivel();
  for (let p = 0; p <= 1; p += 0.01)
    assert.equal(wrap(swivelYaw(s, actionYaw("wave", p), false, 0, DT) - actionYaw("wave", p)), 0);
  // Just sat down mid-wave (hands still easing back): it holds at the desk, then eases over.
  for (let i = 0; i < 30; i++) swivelYaw(s, 2.3, false, 1 - i / 30, DT);
  let prev = s.yaw;
  for (let i = 0; i < 60; i++) {
    const y = swivelYaw(s, 2.3, false, 0, DT);
    assert.ok(Math.abs(y - prev) <= 0.12);
    prev = y;
  }
  assert.ok(Math.abs(wrap(s.yaw - 2.3)) < 1e-6);
  assert.equal(s.easing, false);
});

test("away, the robot stays on its path however the chair is turned", () => {
  const swivel = new THREE.Object3D();
  const root = new THREE.Object3D();
  swivel.add(root);
  const spot = new THREE.Vector3();
  const world = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const s = newSwivel();
  // A chair frozen mid-spin (off screen) easing back while the robot glides along.
  s.yaw = 2.7;
  for (let i = 0; i < 90; i++) {
    const t = i * DT;
    spot.set(Math.sin(t) * 1.5, 0.3 + 0.1 * t, -1 - t);
    const yaw = 0.4 + t;
    const chair = swivelYaw(s, 0, true, 0, DT);
    swivel.rotation.y = chair;
    root.rotation.y = awayInSwivel(spot, yaw, chair, 0.14, root.position);
    swivel.updateMatrixWorld(true);
    root.getWorldPosition(world);
    assert.ok(
      world.distanceTo(spot.clone().setY(spot.y + 0.14)) < 1e-9,
      `at ${t}: ${world.toArray()}`,
    );
    facing.set(0, 0, 1).transformDirection(root.matrixWorld);
    assert.ok(Math.abs(wrap(Math.atan2(facing.x, facing.z) - yaw)) < 1e-9);
  }
});
