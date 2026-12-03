// Tests for the Vault greeting: the robot waits on its hallway seat, cracks the
// door's wheel, the door swings open, and it glides in and hops into its chair.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as THREE from "three";

import { vaultDoor } from "../src/belt/vaultDoor.ts";
import { routeIn } from "../src/belt/stationRoute.ts";
import { CUSHION_R } from "../src/interior/chairLean.ts";
import { BODY_R } from "../src/interior/deskSize.ts";
import { greetingAt, greetingClock, greetingPoints } from "../src/interior/vaultGreeting.ts";
import { HALL, HALL_SEAT, VAULT_DOOR, VAULT_GREETING as G } from "../src/interior/stationLayout.ts";

const pts = greetingPoints();
const near = (a: { distanceTo(b: unknown): number }, b: unknown, eps = 1e-6) =>
  a.distanceTo(b) < eps;
const frames = (from: number, to: number) => {
  const out: number[] = [];
  for (let s = from; s <= to + 1e-9; s += 1 / 60) out.push(s);
  return out;
};

test("waits on the hallway seat", () => {
  const f = greetingAt(-1, pts);
  assert.ok(near(f.robot.position, pts.seat));
  assert.equal(f.door, 0);
  assert.equal(f.wheel, 0);
  assert.equal(f.robot.onChair, false);
});

test("cracks the wheel slowly at first", () => {
  const span = G.crack - G.toWheel;
  const end = greetingAt(G.crack, pts).wheel;
  const quarter = greetingAt(G.toWheel + span * 0.25, pts).wheel;
  assert.ok(end > Math.PI, "turns more than half a turn");
  assert.ok(quarter < end * 0.15, `quarter ${quarter} vs end ${end}`);
  let prev = -Infinity;
  for (const s of frames(G.toWheel, G.crack)) {
    const w = greetingAt(s, pts).wheel;
    assert.ok(w >= prev - 1e-9, "never turns back");
    prev = w;
  }
  assert.notEqual(greetingAt(G.toWheel + span / 2, pts).robot.hands, null, "hands on the wheel");
});

test("bolts are back before the door moves", () => {
  for (const s of frames(0, G.seated)) {
    const f = greetingAt(s, pts);
    if (f.door > 0.01) {
      assert.equal(f.bolts, 1);
      return;
    }
  }
  assert.fail("door never opened");
});

test("robot stays in the hallway until the door is mostly open", () => {
  for (const s of frames(-0.5, G.seated + 0.5)) {
    const f = greetingAt(s, pts);
    if (f.robot.position.x > pts.doorway.x) assert.ok(f.door >= 0.9, `at ${s}`);
  }
});

test("hops into the chair", () => {
  let top = -Infinity;
  for (const s of frames(G.glide, G.seated))
    top = Math.max(top, greetingAt(s, pts).robot.position.y);
  assert.ok(top >= pts.chair.y + 0.2, `peak ${top}`);
  for (const s of [G.seated, 99]) {
    const f = greetingAt(s, pts);
    assert.ok(near(f.robot.position, pts.chair));
    assert.equal(f.robot.onChair, true);
    assert.equal(f.door, 1);
    assert.equal(f.robot.hands, null);
  }
});

test("no jumps", () => {
  let prev = greetingAt(-0.5, pts);
  for (const s of frames(-0.5 + 1 / 60, G.seated + 0.5)) {
    const f = greetingAt(s, pts);
    assert.ok(f.robot.position.distanceTo(prev.robot.position) < 0.1, `robot jump at ${s}`);
    assert.ok(Math.abs(f.wheel - prev.wheel) < 0.3, `wheel jump at ${s}`);
    assert.ok(Math.abs(f.robot.yaw - prev.robot.yaw) < 0.2, `turn jump at ${s}`);
    prev = f;
  }
});

test("finishNow reads as finished", () => {
  vaultDoor.resetForTests();
  vaultDoor.claimFirstOpening();
  vaultDoor.finishNow(1000);
  const f = greetingAt((1000 - vaultDoor.openingStart()!) / 1000, pts);
  assert.equal(f.robot.onChair, true);
  assert.equal(f.door, 1);
});

test("reduced motion opening is already over", () => {
  const start = vaultDoor.openingTimeFor(5000, true);
  const f = greetingAt((5000 - start) / 1000, pts);
  assert.equal(f.robot.onChair, true);
  assert.equal(f.door, 1);
});

test("greeting clock: waiting before the first visit, running after, finished if unscheduled", () => {
  vaultDoor.resetForTests();
  assert.ok(greetingClock(1000) < 0, "not opened yet: waiting");
  vaultDoor.claimFirstOpening();
  assert.equal(greetingClock(1000), Infinity, "open with no schedule: finished");
  vaultDoor.scheduleOpening(3000);
  assert.ok(greetingClock(2000) < 0, "scheduled later: still waiting");
  assert.equal(greetingClock(4500), 1.5);
});

// The seated robot's footprint: its body, or the seat's cushion if wider.
const SEATED_R = Math.max(BODY_R, CUSHION_R);

test("the seated robot and seat lie inside the hallway walls, 0.1 to spare", () => {
  const wall = HALL.z - HALL.width / 2;
  const gap = HALL_SEAT.z - SEATED_R - wall;
  assert.ok(gap >= 0.1, `${gap.toFixed(2)} from the window wall`);
  const front = HALL.z + HALL.width / 2 - (HALL_SEAT.z + SEATED_R);
  assert.ok(front >= 0.1, `${front.toFixed(2)} from the panel wall`);
});

test("the camera's hallway path keeps 0.3 clear of the seated robot", () => {
  const r = routeIn(
    "finance",
    { position: new THREE.Vector3(0, 22, 78), target: new THREE.Vector3() },
    { stopAtDoor: true },
  );
  let least = Infinity;
  for (let t = 0; t <= r.duration; t += 1 / 60) {
    const p = r.sample(t).position;
    if (p.x < HALL.startX) continue;
    least = Math.min(least, Math.hypot(p.x - HALL_SEAT.x, p.z - HALL_SEAT.z) - SEATED_R);
  }
  assert.ok(least >= 0.3, `closest ${least.toFixed(2)}`);
});

test("the seat stays clear of the door's swing and in reach of the wheel", () => {
  assert.ok(HALL_SEAT.x + SEATED_R < VAULT_DOOR.x - VAULT_DOOR.thickness / 2, "short of the door");
  const wheel = pts.wheel;
  const seat = pts.seat;
  assert.ok(Math.hypot(wheel.x - seat.x, wheel.z - seat.z) < 1.5, "wheel a short glide away");
});
