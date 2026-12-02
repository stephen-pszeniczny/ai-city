// Every station flight stays inside the smoothness limits in LOOK.flights.limits
// while outside the hull, and inside them times LOOK.flights.insideBoost once in
// (after the hatch hold going in, until the dock going out, all of room to room);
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
 * The stretch of a route inside the hull, where the boosted limits apply: after
 * the hatch hold going in, until the camera passes the dock going out, and all of
 * a flight that starts inside and never leaves (room to room).
 */
function insideWindow(name: string, r: Route): { from: number; to: number } {
  const hatch = r.stops.find((s) => s.kind === "hatch");
  if (hatch) return { from: hatch.at + hatch.hold, to: r.duration };
  if (name.startsWith("out")) return { from: 0, to: r.dockPass ?? 0 };
  return { from: 0, to: r.duration };
}

test("outside the hull every flight stays within the limits; inside, within them times the boost", () => {
  const L = LOOK.flights.limits;
  const boost = LOOK.flights.insideBoost;
  assert.equal(boost, 1.15);
  const f = (x: number) => x.toFixed(2);
  for (const [name, r] of routes()) {
    const inside = insideWindow(name, r);
    const parts: [string, { from: number; to: number }, number][] = [
      ["inside", inside, boost],
      // Going out, the outside part follows the inside one; going in, it comes first.
      ...(inside.from > 0
        ? ([["outside", { from: 0, to: inside.from }, 1]] as const)
        : ([["outside", { from: inside.to, to: r.duration }, 1]] as const)),
    ];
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
      Math.abs(m.stopSeconds - holds) <= 0.1,
      `${name}: still for ${m.stopSeconds.toFixed(2)} s, declared ${holds.toFixed(2)} s`,
    );
  }
});
