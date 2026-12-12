// Every station flight stays inside the smoothness limits in LOOK.flights.limits;
// flights in get them times LOOK.flights.insideBoost after the hatch hold (flights
// out and room to room plan at 1x, so the plain limits hold for all of them);
// its only still moments are the stops it declares. Run: npm test.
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
  // 24 units out, 35 degrees up, straight behind the station.
  [
    "close behind, high",
    view(0, 24 * Math.sin((35 * Math.PI) / 180), -24 * Math.cos((35 * Math.PI) / 180)),
  ],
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

/**
 * The stretch of a route where the boosted limits apply: only flights IN, after the
 * hatch hold. Flights out and room to room plan at 1x (inside: false), so they get
 * no window and the plain limits hold for their whole length.
 */
function boostedWindow(r: Route): { from: number; to: number } | null {
  const hatch = r.stops.find((s) => s.kind === "hatch");
  return hatch ? { from: hatch.at + hatch.hold, to: r.duration } : null;
}

test("every flight stays within the plain limits, except flights in, which get the boost after the hatch hold", () => {
  const L = LOOK.flights.limits;
  const boost = LOOK.flights.insideBoost;
  assert.equal(boost, 1.15);
  const f = (x: number) => x.toFixed(2);
  for (const [name, r] of routes()) {
    const boosted = boostedWindow(r);
    const parts: [string, { from: number; to: number }, number][] = boosted
      ? [
          ["inside", boosted, boost],
          ["outside", { from: 0, to: boosted.from }, 1],
        ]
      : [["whole flight", { from: 0, to: r.duration }, 1]];
    for (const [where, window, k] of parts) {
      const m = pathMetrics((t) => r.sample(t), r.duration, 60, window);
      const what = `${name}, ${where}`;
      assert.ok(
        m.maxSpeedChange <= k * L.maxSpeedChange,
        `${what}: speed change ${f(m.maxSpeedChange)}`,
      );
      assert.ok(m.maxTurnRate <= k * L.maxTurnRate, `${what}: turn rate ${f(m.maxTurnRate)}`);
      assert.ok(
        m.maxTurnRateChange <= k * L.maxTurnRateChange,
        `${what}: turn rate change ${f(m.maxTurnRateChange)}`,
      );
    }
  }
});

test("a flight is still only during the stops it declares", () => {
  for (const [name, r] of routes()) {
    const m = pathMetrics((t) => r.sample(t), r.duration);
    const holds = r.stops.reduce((sum, s) => sum + s.hold, 0);
    assert.ok(
      Math.abs(m.stopSeconds - holds) <= 0.2 + 0.2 * r.stops.length,
      `${name}: still for ${m.stopSeconds.toFixed(2)} s, declared ${holds.toFixed(2)} s`,
    );
  }
});
