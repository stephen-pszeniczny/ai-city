// Every station flight stays inside the smoothness limits in LOOK.flights.limits,
// and its only still moments are the stops it declares. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { pathMetrics } from "../src/belt/flightMetrics.ts";
import type { Pose } from "../src/belt/flightPath.ts";
import { LOOK } from "../src/belt/look.ts";
import { roomPose, routeBetween, routeIn, routeOut, type Route } from "../src/belt/stationRoute.ts";

const view = (x: number, y: number, z: number): Pose => ({
  position: new THREE.Vector3(x, y, z),
  target: new THREE.Vector3(0, 0, 0),
});
/** The home belt view, a view from behind the station, and one from beside it. */
const STARTS: [string, Pose][] = [
  ["home", view(0, 22, 78)],
  ["behind", view(0, 5, -40)],
  ["beside", view(60, 10, 0)],
];

const routes = (): [string, Route][] => {
  const out: [string, Route][] = [];
  for (const [name, start] of STARTS) {
    for (const room of ["planner", "finance"] as const) {
      out.push([`in ${room} from ${name}`, routeIn(room, start, { stopAtDoor: false })]);
      out.push([`out ${room} to ${name}`, routeOut(room, roomPose(room), start)]);
    }
    out.push([`first vault visit from ${name}`, routeIn("finance", start, { stopAtDoor: true })]);
  }
  out.push([
    "planner → finance",
    routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: false }),
  ]);
  out.push([
    "finance → planner",
    routeBetween("finance", "planner", roomPose("finance"), { stopAtDoor: false }),
  ]);
  out.push([
    "planner → finance, first vault visit",
    routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: true }),
  ]);
  return out;
};

test("every station flight stays within the smoothness limits", () => {
  const L = LOOK.flights.limits;
  for (const [name, r] of routes()) {
    const m = pathMetrics((t) => r.sample(t), r.duration);
    const f = (x: number) => x.toFixed(2);
    assert.ok(m.maxSpeedChange <= L.maxSpeedChange, `${name}: speed change ${f(m.maxSpeedChange)}`);
    assert.ok(m.maxTurnRate <= L.maxTurnRate, `${name}: turn rate ${f(m.maxTurnRate)}`);
    assert.ok(
      m.maxTurnRateChange <= L.maxTurnRateChange,
      `${name}: turn rate change ${f(m.maxTurnRateChange)}`,
    );
  }
});

test("a flight is still only during the stops it declares", () => {
  for (const [name, r] of routes()) {
    const m = pathMetrics((t) => r.sample(t), r.duration);
    const holds = r.stops.reduce((sum, s) => sum + s.hold, 0);
    assert.ok(
      Math.abs(m.stopSeconds - holds) <= 0.1,
      `${name}: still for ${m.stopSeconds.toFixed(2)} s, declared ${holds.toFixed(2)} s`,
    );
  }
});
