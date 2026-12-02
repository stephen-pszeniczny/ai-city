// Tests for the hatch door's timing and for the door commands a flight asks for.
// Run: npm test.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as THREE from "three";

import type { Pose } from "../src/belt/flightPath.ts";
import { doorEnd, doorPlan, hatchDoor } from "../src/belt/hatchDoor.ts";
import { LOOK } from "../src/belt/look.ts";
import { roomPose, routeBetween, routeIn, routeOut } from "../src/belt/stationRoute.ts";
import { HATCH_DOCK } from "../src/interior/stationLayout.ts";

const OPEN_MS = LOOK.flights.hatchDoor.openSeconds * 1000;
const CLOSE_MS = LOOK.flights.hatchDoor.closeSeconds * 1000;
const BELT: Pose = { position: new THREE.Vector3(0, 22, 78), target: new THREE.Vector3(0, 0, 0) };
const DOCK = new THREE.Vector3(HATCH_DOCK.x, HATCH_DOCK.y, HATCH_DOCK.z);

beforeEach(() => hatchDoor.resetForTests());

test("closed by default", () => {
  assert.equal(hatchDoor.amount(0), 0);
  assert.equal(hatchDoor.isOpen(0), false);
});

test("openAt eases from 0 to 1 over openSeconds", () => {
  hatchDoor.openAt(1000);
  assert.equal(hatchDoor.amount(1000), 0);
  assert.equal(hatchDoor.amount(500), 0);
  assert.ok(Math.abs(hatchDoor.amount(1000 + OPEN_MS / 2) - 0.5) < 1e-9);
  assert.equal(hatchDoor.amount(1000 + OPEN_MS), 1);
  assert.equal(hatchDoor.amount(1000 + OPEN_MS * 5), 1);
  assert.equal(hatchDoor.isOpen(1000 + OPEN_MS), true);
  let prev = 0;
  for (let t = 900; t < 1000 + OPEN_MS + 100; t += 10) {
    const a = hatchDoor.amount(t);
    assert.ok(a >= prev && a <= 1);
    prev = a;
  }
});

test("closeAt mirrors it", () => {
  hatchDoor.snapOpen();
  hatchDoor.closeAt(2000);
  assert.equal(hatchDoor.amount(2000), 1);
  assert.ok(Math.abs(hatchDoor.amount(2000 + CLOSE_MS / 2) - 0.5) < 1e-9);
  assert.equal(hatchDoor.amount(2000 + CLOSE_MS), 0);
  let prev = 1;
  for (let t = 1900; t < 2000 + CLOSE_MS + 100; t += 10) {
    const a = hatchDoor.amount(t);
    assert.ok(a <= prev && a >= 0);
    prev = a;
  }
});

test("openAt mid-close continues from the current amount, with time in proportion", () => {
  hatchDoor.snapOpen();
  hatchDoor.closeAt(0);
  const t = CLOSE_MS * 0.4;
  const before = hatchDoor.amount(t);
  hatchDoor.openAt(t);
  assert.ok(Math.abs(hatchDoor.amount(t) - before) < 1e-12);
  // Only the distance left to open is travelled: done sooner than a full opening.
  const remaining = OPEN_MS * (1 - before);
  assert.equal(hatchDoor.amount(t + remaining), 1);
  assert.ok(hatchDoor.amount(t + remaining * 0.99) < 1);
  assert.ok(remaining < OPEN_MS);
});

test("closeAt mid-open continues from the current amount", () => {
  hatchDoor.openAt(0);
  const t = OPEN_MS * 0.3;
  const before = hatchDoor.amount(t);
  hatchDoor.closeAt(t);
  assert.ok(Math.abs(hatchDoor.amount(t) - before) < 1e-12);
  assert.equal(hatchDoor.amount(t + CLOSE_MS * before), 0);
});

test("a move scheduled later keeps the old motion until it starts", () => {
  hatchDoor.openAt(0);
  hatchDoor.closeAt(OPEN_MS * 2); // opened fully by then
  assert.equal(hatchDoor.amount(OPEN_MS * 2), 1);
  assert.equal(hatchDoor.amount(OPEN_MS * 2 + CLOSE_MS), 0);
});

test("snapOpen and snapClosed are exact at any time", () => {
  hatchDoor.snapOpen();
  for (const t of [-5, 0, 1e9, NaN]) assert.equal(hatchDoor.amount(t), 1);
  hatchDoor.snapClosed();
  for (const t of [-5, 0, 1e9, NaN]) assert.equal(hatchDoor.amount(t), 0);
});

test("NaN, negative and infinite times are safe", () => {
  hatchDoor.openAt(NaN); // treated as opening at once
  assert.equal(hatchDoor.amount(0), 1);
  hatchDoor.closeAt(Infinity);
  for (const t of [NaN, -1, -Infinity, 0, Infinity, 1e300]) {
    const a = hatchDoor.amount(t);
    assert.ok(Number.isFinite(a) && a >= 0 && a <= 1, `amount(${t}) = ${a}`);
  }
  hatchDoor.resetForTests();
  hatchDoor.openAt(-1000);
  assert.equal(hatchDoor.amount(-1000 + OPEN_MS), 1);
  assert.equal(hatchDoor.amount(NaN), 1);
  assert.equal(hatchDoor.isOpen(NaN), true);
});

test("doorPlan: inbound opens the door at each hatch stop", () => {
  const r = routeIn("planner", BELT, { stopAtDoor: false });
  const hatch = r.stops.find((s) => s.kind === "hatch")!;
  assert.deepEqual(doorPlan(r, 5000, { direction: "in" }), [
    { kind: "openAt", atMs: 5000 + hatch.at * 1000 },
  ]);
});

test("doorPlan: inbound with the vault door still opens only at the hatch stop", () => {
  const r = routeIn("finance", BELT, { stopAtDoor: true });
  const hatch = r.stops.find((s) => s.kind === "hatch")!;
  assert.deepEqual(doorPlan(r, 0, { direction: "in" }), [
    { kind: "openAt", atMs: hatch.at * 1000 },
  ]);
});

test("doorPlan: inbound carrying on from the dock snaps the door open", () => {
  const from: Pose = { position: DOCK.clone(), target: new THREE.Vector3(0, 0, 0) };
  const r = routeIn("planner", from, { stopAtDoor: false });
  assert.equal(r.stops.length, 0);
  assert.deepEqual(doorPlan(r, 0, { direction: "in" }), [{ kind: "snapOpen" }]);
});

test("doorPlan: between rooms snaps the door open", () => {
  const r = routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: false });
  assert.deepEqual(doorPlan(r, 0, { direction: "between" }), [{ kind: "snapOpen" }]);
});

test("doorPlan: between rooms from outside follows the hatch stop", () => {
  const r = routeBetween("planner", "finance", BELT, { stopAtDoor: false });
  const hatch = r.stops.find((s) => s.kind === "hatch")!;
  assert.deepEqual(doorPlan(r, 0, { direction: "between" }), [
    { kind: "openAt", atMs: hatch.at * 1000 },
  ]);
});

test("doorPlan: out from a room opens the door, then closes it as the dock is passed", () => {
  const r = routeOut("planner", roomPose("planner"), BELT);
  assert.deepEqual(doorPlan(r, 100, { direction: "out", startsInside: true }), [
    { kind: "snapOpen" },
    { kind: "closeAt", atMs: 100 + r.dockPass! * 1000 },
  ]);
});

test("doorPlan: out that never reaches the dock closes at once", () => {
  const r = routeOut("planner", roomPose("planner"), BELT);
  const noDock = { ...r, dockPass: null };
  assert.deepEqual(doorPlan(noDock, 100, { direction: "out", startsInside: false }), [
    { kind: "closeAt", atMs: 100 },
  ]);
});

test("doorEnd: a flight ending in a room leaves the door open, on the belt closed", () => {
  assert.deepEqual(doorEnd(true), [{ kind: "snapOpen" }]);
  assert.deepEqual(doorEnd(false), [{ kind: "snapClosed" }]);
});

test("dockPass: out is within the duration and the camera is by the dock then", () => {
  for (const room of ["planner", "finance"] as const) {
    const r = routeOut(room, roomPose(room), BELT);
    assert.ok(r.dockPass !== null && r.dockPass >= 0 && r.dockPass <= r.duration);
    assert.ok(r.sample(r.dockPass).position.distanceTo(DOCK) < 1);
  }
});

test("dockPass: inbound routes with a hatch stop use its time; between is null", () => {
  for (const door of [false, true]) {
    const r = routeIn("finance", BELT, { stopAtDoor: door });
    assert.equal(r.dockPass, r.stops.find((s) => s.kind === "hatch")!.at);
  }
  const b = routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: false });
  assert.equal(b.dockPass, null);
  const carry = routeIn(
    "planner",
    { position: DOCK.clone(), target: BELT.target },
    {
      stopAtDoor: false,
    },
  );
  assert.equal(carry.dockPass, null);
});
