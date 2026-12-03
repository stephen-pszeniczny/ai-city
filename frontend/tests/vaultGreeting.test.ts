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
import { ARM, armPose } from "../src/interior/robotPoses.ts";
import { greetingAt, greetingClock, greetingPoints } from "../src/interior/vaultGreeting.ts";
import {
  HALL,
  HALL_SEAT,
  HALL_WALL_HALF,
  MODULE_X,
  VAULT_DOOR,
  VAULT_GREETING as G,
} from "../src/interior/stationLayout.ts";

type GreetingHands = [THREE.Vector3, THREE.Vector3] | null;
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
    // (At G.seated the hands are still held for 0.6 s, easing onto the desk pose.)
    if (s === 99) assert.equal(f.robot.hands, null);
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
  const face = HALL.z - HALL.width / 2 + HALL_WALL_HALF; // the wall's inner face, not its centre
  const gap = HALL_SEAT.z - SEATED_R - face;
  assert.ok(gap >= 0.1, `${gap.toFixed(3)} from the window wall's face`);
  const front = HALL.z + HALL.width / 2 - HALL_WALL_HALF - (HALL_SEAT.z + SEATED_R);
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

/** Station-frame (x, y, z) of the robot's elbows and hands at `s`: arms as the robot draws them. */
function armPoints(s: number) {
  const f = greetingAt(s, pts);
  const hands = f.robot.hands ?? [
    new THREE.Vector3(-0.33, 0.74, 0.1),
    new THREE.Vector3(0.33, 0.74, 0.1),
  ];
  const origin = new THREE.Vector3(MODULE_X.finance, 0, 0);
  const out: THREE.Vector3[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Vector3(side * ARM.shoulder.x, ARM.shoulder.y, ARM.shoulder.z);
    const { elbow, hand } = armPose(shoulder, hands[side < 0 ? 0 : 1]!, side);
    for (const p of [elbow, hand])
      out.push(
        p
          .applyAxisAngle(new THREE.Vector3(0, 1, 0), f.robot.yaw)
          .add(f.robot.position)
          .add(origin),
      );
  }
  return out;
}

test("while it waits and rises, its elbows and hands stay inside the wall's face", () => {
  const face = HALL.z - HALL.width / 2 + HALL_WALL_HALF;
  for (const s of frames(-0.5, G.toWheel)) {
    for (const p of armPoints(s))
      assert.ok(p.z >= face + 0.03, `s ${s.toFixed(2)}: z ${p.z.toFixed(3)}`);
  }
});

test("while it waits and rises, its arms keep 0.3 from the camera's hallway path", () => {
  const r = routeIn(
    "finance",
    { position: new THREE.Vector3(0, 22, 78), target: new THREE.Vector3() },
    { stopAtDoor: true },
  );
  const path: THREE.Vector3[] = [];
  for (let t = 0; t <= r.duration; t += 1 / 30) {
    const p = r.sample(t).position;
    if (p.x >= HALL.startX) path.push(p);
  }
  for (const s of frames(-0.5, G.rise)) {
    for (const a of armPoints(s)) {
      const d = Math.min(...path.map((p) => Math.hypot(p.x - a.x, p.z - a.z)));
      assert.ok(d >= 0.3, `s ${s.toFixed(2)}: ${d.toFixed(2)}`);
    }
  }
});

test("the hands are continuous across the whole greeting, off the wheel and onto the keyboard", () => {
  // Hand targets are in the robot's own frame, so a jump here is a jump of the hand on screen.
  // While the robot is on the chair, `handWeight` is how much of these hands the keyboard pose
  // still gives way to, so its steps count as hand moves of up to 0.6 m (hover to keys).
  const MAX_STEP = 0.04; // metres per 1/60 s
  const SPAN = 0.6;
  let prev: { hands: GreetingHands; w: number } | null = null;
  for (const s of frames(-0.5, G.seated + 0.9)) {
    const f = greetingAt(s, pts);
    const w = f.robot.handWeight;
    const hands = f.robot.hands;
    if (w > 0) assert.ok(hands, `hands are held at ${s.toFixed(2)}s`);
    else assert.equal(hands, null, `hands let go at ${s.toFixed(2)}s`);
    if (prev) {
      assert.ok(
        Math.abs(w - prev.w) * SPAN < MAX_STEP,
        `hand weight jumps ${(w - prev.w).toFixed(3)} at ${s.toFixed(2)}s`,
      );
      if (hands && prev.hands)
        for (const i of [0, 1])
          assert.ok(
            hands[i]!.distanceTo(prev.hands[i]!) < MAX_STEP,
            `hand ${i} jumps ${hands[i]!.distanceTo(prev.hands[i]!).toFixed(3)} at ${s.toFixed(2)}s`,
          );
    }
    prev = { hands: hands && [hands[0].clone(), hands[1].clone()], w };
  }
  assert.equal(greetingAt(G.seated + 1, pts).robot.handWeight, 0);
});

test("greetingAt with a scratch frame reuses it and agrees with the allocating form", () => {
  const out = greetingAt(0, pts);
  const { position } = out.robot;
  for (const s of [-1, 0.4, 1, 2.5, 4, 6, 7.3, 9]) {
    const r = greetingAt(s, pts, out);
    assert.equal(r, out);
    assert.equal(r.robot.position, position);
    const fresh = greetingAt(s, pts);
    assert.ok(r.robot.position.distanceTo(fresh.robot.position) < 1e-9, `position ${s}`);
    assert.equal(r.robot.yaw, fresh.robot.yaw);
    assert.equal(r.robot.onChair, fresh.robot.onChair);
    assert.equal(r.wheel, fresh.wheel);
    assert.equal(!!r.robot.hands, !!fresh.robot.hands);
    if (r.robot.hands && fresh.robot.hands)
      for (const i of [0, 1])
        assert.ok(r.robot.hands[i]!.distanceTo(fresh.robot.hands[i]!) < 1e-9, `hand ${i} ${s}`);
  }
});
