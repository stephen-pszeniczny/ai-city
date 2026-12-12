// Tests for the camera's station routes: in through the hatch (stopping at the
// dock while the door opens), out and between the two control rooms, plus the
// vault door stop the first time.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { pathMetrics } from "../src/belt/flightMetrics.ts";
import { LOOK } from "../src/belt/look.ts";
import type { Pose } from "../src/belt/flightPath.ts";
import {
  roomPose,
  route,
  routeBetween,
  routeIn,
  routeOut,
  type Route,
} from "../src/belt/stationRoute.ts";
import {
  HALL,
  HATCH,
  HATCH_DOCK,
  HUB,
  MODULE_X,
  ringTubeDistance,
  ROOM_SIZE,
  VAULT_DOOR,
  VAULT_GREETING as G,
} from "../src/interior/stationLayout.ts";

const BELT: Pose = { position: new THREE.Vector3(0, 22, 78), target: new THREE.Vector3(0, 0, 0) };
const DT = 1 / 60;
const near = (a: THREE.Vector3, b: THREE.Vector3, eps = 1e-6) => a.distanceTo(b) < eps;
const times = (r: Route) => {
  const out: number[] = [];
  for (let t = 0; t <= r.duration + 1e-9; t += DT) out.push(t);
  out.push(r.duration);
  return out;
};
const facing = (p: Pose) => p.target.clone().sub(p.position).normalize();
const held = (r: Route, t: number) =>
  r.stops.some((s) => t > s.at - 1e-9 && t < s.at + s.hold + 1e-9);

const allRoutes = (): [string, Route][] => [
  ["in planner", routeIn("planner", BELT, { stopAtDoor: false })],
  ["in finance", routeIn("finance", BELT, { stopAtDoor: false })],
  ["in finance, door", routeIn("finance", BELT, { stopAtDoor: true })],
  ["out planner", routeOut("planner", roomPose("planner"), BELT)],
  ["out finance", routeOut("finance", roomPose("finance"), BELT)],
  [
    "planner → finance",
    routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: false }),
  ],
  [
    "finance → planner",
    routeBetween("finance", "planner", roomPose("finance"), { stopAtDoor: false }),
  ],
  [
    "planner → finance, door",
    routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: true }),
  ],
];

test("routes start at the given pose and end exactly on the room pose", () => {
  const cases: [Route, Pose, Pose][] = [
    [routeIn("planner", BELT, { stopAtDoor: false }), BELT, roomPose("planner")],
    [routeIn("finance", BELT, { stopAtDoor: true }), BELT, roomPose("finance")],
    [
      routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: false }),
      roomPose("planner"),
      roomPose("finance"),
    ],
    [
      routeBetween("finance", "planner", roomPose("finance"), { stopAtDoor: false }),
      roomPose("finance"),
      roomPose("planner"),
    ],
  ];
  for (const [r, from, to] of cases) {
    const a = r.sample(0);
    assert.ok(near(a.position, from.position) && near(a.target, from.target), "start");
    const b = r.sample(r.duration + 5);
    assert.ok(near(b.position, to.position, 1e-5) && near(b.target, to.target, 1e-5), "end");
  }
});

test("routeOut ends exactly on the belt pose", () => {
  for (const room of ["planner", "finance"] as const) {
    const r = routeOut(room, roomPose(room), BELT);
    const end = r.sample(r.duration);
    assert.ok(near(end.position, BELT.position, 1e-5));
    assert.ok(near(end.target, BELT.target, 1e-5));
  }
});

test("durations match LOOK", () => {
  const eq = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const hatchHold = LOOK.flights.hatchDoor.holdSeconds;
  // In: the hatch hold, plus a flight a little over its target (easing adds time).
  const into = routeIn("planner", BELT, { stopAtDoor: false });
  assert.deepEqual(
    into.stops.map((s) => [s.kind, s.hold]),
    [["hatch", hatchHold]],
  );
  assert.ok(into.duration > 6.5 && into.duration < 7.1, `in takes ${into.duration}`);
  // Out: the flight time, no stop (the door is already open).
  const out = routeOut("finance", roomPose("finance"), BELT);
  assert.deepEqual(out.stops, []);
  assert.ok(out.duration > 5.4 && out.duration < 6.0, `out takes ${out.duration}`);
  // Room to room: no hatch.
  const across = routeBetween("finance", "planner", roomPose("finance"), { stopAtDoor: false });
  assert.deepEqual(across.stops, []);
  assert.ok(eq(across.duration, LOOK.flights.roomToRoomSeconds));
  // First Vault visit: hatch hold, then the vault door hold and the glide in, on top.
  const door = routeIn("finance", BELT, { stopAtDoor: true });
  assert.deepEqual(
    door.stops.map((s) => s.kind),
    ["hatch", "vault"],
  );
  const vault = door.stops[1]!;
  assert.ok(vault.hold >= G.swing, "waits until the door is open");
  // After the stop the camera glides in with the robot, arriving as it sits down.
  assert.ok(eq(door.duration, vault.at + vault.hold + (G.seated - G.swing)));
  assert.ok(door.duration > into.duration);
});

test("no stop-and-go: still only during the declared stops", () => {
  // Legs ease to rest into a stop and out of it, so the half second each side is let off.
  const nearStop = (r: Route, t: number) =>
    r.stops.some((s) => t > s.at - 0.5 && t < s.at + s.hold + 0.5);
  for (const [name, r] of allRoutes()) {
    let prev = r.sample(0).position;
    let prevSpeed: number | null = null;
    for (const t of times(r).slice(1)) {
      const p = r.sample(t).position;
      const speed = p.distanceTo(prev) / DT;
      if (t > 0.3 && t < r.duration - 0.3 && !nearStop(r, t))
        assert.ok(speed > 0.2, `${name}: stalls at ${t.toFixed(2)}`);
      if (held(r, t - DT) && held(r, t))
        assert.ok(speed < 0.05, `${name}: moves during a stop at ${t.toFixed(2)}`);
      if (prevSpeed !== null && t < r.duration - DT)
        assert.ok(
          Math.abs(speed - prevSpeed) <
            LOOK.flights.limits.maxSpeedChange * LOOK.flights.insideBoost * DT * 1.1,
          `${name}: lurch at ${t.toFixed(2)} (${prevSpeed.toFixed(2)} → ${speed.toFixed(2)})`,
        );
      prev = p;
      prevSpeed = speed;
    }
  }
});

test("never spins", () => {
  for (const [name, r] of allRoutes()) {
    let prev = facing(r.sample(0));
    for (const t of times(r).slice(1)) {
      const pose = r.sample(t);
      const dir = facing(pose);
      const turn = THREE.MathUtils.radToDeg(dir.angleTo(prev));
      assert.ok(turn < 3, `${name}: turns ${turn.toFixed(1)}° in a frame at ${t.toFixed(2)}`);
      assert.ok(pose.target.distanceTo(pose.position) >= 1.0, `${name}: target too close at ${t}`);
      prev = dir;
    }
  }
});

test("room to room passes through the hub and stays in the hallways", () => {
  for (const [from, to] of [
    ["planner", "finance"],
    ["finance", "planner"],
  ] as const) {
    const r = routeBetween(from, to, roomPose(from), { stopAtDoor: false });
    let hub = false;
    for (const t of times(r)) {
      const p = r.sample(t).position;
      if (Math.hypot(p.x, p.z) < 1.0) hub = true;
      if (Math.abs(p.x) > HUB.radius && Math.abs(p.x) < HALL.endX)
        assert.ok(
          Math.abs(p.z - HALL.z) < HALL.width / 2 - 0.2,
          `${from}→${to}: off the hallway at ${t.toFixed(2)}`,
        );
    }
    assert.ok(hub, "passes through the hub");
  }
});

test("first vault visit stops before the door", () => {
  for (const [r, kinds] of [
    [routeIn("finance", BELT, { stopAtDoor: true }), ["hatch", "vault"]],
    [routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: true }), ["vault"]],
  ] as const) {
    assert.deepEqual(
      r.stops.map((s) => s.kind),
      kinds,
    );
    const stop = r.stops.at(-1)!;
    const a = r.sample(stop.at);
    const b = r.sample(stop.at + stop.hold);
    assert.ok(near(a.position, b.position) && near(a.target, b.target), "still during the hold");
    assert.ok(a.position.x < VAULT_DOOR.x - 1.2, "short of the door");
    assert.ok(facing(a).x > 0.9, "looking at the door");
  }
  assert.deepEqual(
    routeIn("finance", BELT, { stopAtDoor: false }).stops.map((s) => s.kind),
    ["hatch"],
  );
});

test("a route's duration is its legs plus its holds", () => {
  const eq = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const r = routeIn("finance", BELT, { stopAtDoor: true });
  const stop = r.stops.at(-1)!;
  assert.ok(eq(r.duration, stop.at + stop.hold + (G.seated - G.swing)));
});

test("route() rejects a hold count that does not match its legs", () => {
  const eq = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const leg = { duration: 1, sample: () => roomPose("planner") };
  const hold = (seconds: number, kind: "hatch" | "vault" = "vault") => ({ seconds, kind });
  assert.throws(() => route([leg], [hold(1)]), RangeError);
  assert.throws(() => route([leg, leg], []), RangeError);
  assert.throws(() => route([leg, leg], [hold(1), hold(2)]), RangeError);
  const r = route([leg, leg, leg], [hold(0.5, "hatch"), hold(0.25)]);
  assert.ok(eq(r.duration, 3.75));
  assert.deepEqual(
    r.stops.map((s) => [s.kind, s.at, s.hold]),
    [
      ["hatch", 1, 0.5],
      ["vault", 2.5, 0.25],
    ],
  );
});

test("flight in from behind the station stays outside the hull", () => {
  const behind: Pose = {
    position: new THREE.Vector3(0, 5, -40),
    target: new THREE.Vector3(0, 0, 0),
  };
  const r = routeIn("planner", behind, { stopAtDoor: false });
  const spine = (p: THREE.Vector3) =>
    Math.hypot(p.x - THREE.MathUtils.clamp(p.x, -13, 13), p.y, p.z);
  for (const t of times(r)) {
    const p = r.sample(t).position;
    if (Math.abs(p.x) < 0.6 && p.z <= HATCH.z + 0.7) break; // reached the hatch
    assert.ok(
      spine(p) > 3.0,
      `too close to the hull at ${t.toFixed(2)}: ${p.toArray().map((v) => v.toFixed(1))}`,
    );
  }
});

test("a route can start mid-hallway", () => {
  const mid: Pose = {
    position: new THREE.Vector3(5, HATCH.centreY + 0.3, 0),
    target: new THREE.Vector3(8, HATCH.centreY + 0.3, 0),
  };
  const r = routeOut("finance", mid, BELT);
  const a = r.sample(0);
  assert.ok(near(a.position, mid.position) && near(a.target, mid.target));
  let prev = facing(a);
  let prevPos = a.position;
  for (const t of times(r).slice(1)) {
    const pose = r.sample(t);
    assert.ok(THREE.MathUtils.radToDeg(facing(pose).angleTo(prev)) < 3, `spins at ${t.toFixed(2)}`);
    assert.ok(pose.position.x <= prevPos.x + 0.05, "heads back toward the hub, not into the Vault");
    prev = facing(pose);
    prevPos = pose.position;
    if (pose.position.z > HATCH.z + 1) break;
  }
});

test("routes never pass through the station's outer ring", () => {
  // The ring (station.ts): RING, tilted about y off the x = 0 plane round the hub.
  // Clearance is the tube's radius plus 0.6 (ringTubeDistance already takes off the radius).
  const view = (x: number, y: number, z: number): Pose => ({
    position: new THREE.Vector3(x, y, z),
    target: new THREE.Vector3(0, 0, 0),
  });
  const up = (35 * Math.PI) / 180;
  const views: [string, Pose][] = [
    ["home", BELT],
    ["behind", view(0, 5, -40)],
    ["beside", view(60, 10, 0)],
    // 24 units out, 35 degrees up, straight behind (it grazed the tilted ring on the old approach).
    ["close behind, high", view(0, 24 * Math.sin(up), -24 * Math.cos(up))],
  ];
  const routes: [string, Route][] = [...allRoutes()];
  for (const [name, start] of views)
    for (const room of ["planner", "finance"] as const) {
      routes.push([`in ${room} from ${name}`, routeIn(room, start, { stopAtDoor: false })]);
      routes.push([`out ${room} to ${name}`, routeOut(room, roomPose(room), start)]);
    }
  for (const [name, r] of routes) {
    for (const t of times(r)) {
      const p = r.sample(t).position;
      assert.ok(
        ringTubeDistance(p) > 0.6,
        `${name}: ${ringTubeDistance(p).toFixed(2)} from the ring at ${t.toFixed(2)}`,
      );
    }
  }
});

test("no jog round the ring: once within 25 units, the approach runs smoothly to the dock", () => {
  const view = (x: number, y: number, z: number): Pose => ({
    position: new THREE.Vector3(x, y, z),
    target: new THREE.Vector3(0, 0, 0),
  });
  const views: [string, Pose][] = [
    ["home", BELT],
    ["behind", view(0, 5, -40)],
    ["beside", view(60, 10, 0)],
  ];
  /**
   * Sideways offset (flat, signed) of each camera position from the straight line
   * between where it first comes within 25 units of the hub and the dock, over
   * the given stretch of route times (in the order flown toward the dock).
   */
  const offsets = (r: Route, ts: number[]) => {
    const at = (t: number) => r.sample(t).position;
    const startT = ts.find((t) => at(t).length() <= 25);
    assert.ok(startT !== undefined, "comes within 25 units");
    const a = at(startT!);
    const dir = new THREE.Vector3(DOCK.x - a.x, 0, DOCK.z - a.z).normalize();
    return ts
      .filter((t) => ts.indexOf(t) >= ts.indexOf(startT!))
      .map((t) => {
        const d = at(t).sub(a);
        return dir.x * d.z - dir.z * d.x;
      });
  };
  const check = (name: string, lat: number[]) => {
    let flips = 0;
    let sign = 0;
    for (const x of lat) {
      assert.ok(Math.abs(x) <= 0.6, `${name}: ${x.toFixed(2)} sideways off the line to the dock`);
      if (Math.abs(x) < 0.02) continue; // on the line
      if (sign !== 0 && Math.sign(x) !== sign) flips++;
      sign = Math.sign(x);
    }
    assert.ok(flips <= 1, `${name}: swings from side to side (${flips} changes)`);
  };
  for (const [name, start] of views)
    for (const room of ["planner", "finance"] as const) {
      const into = routeIn(room, start, { stopAtDoor: false });
      const hatch = into.stops[0]!;
      check(
        `in ${room} from ${name}`,
        offsets(
          into,
          times(into).filter((t) => t <= hatch.at),
        ),
      );
      // Out mirrors it: flown backward from the belt view to the dock.
      const out = routeOut(room, roomPose(room), start);
      const pass = out.dockPass!;
      const back = times(out)
        .filter((t) => t >= pass)
        .reverse();
      check(`out ${room} to ${name}`, offsets(out, back));
    }
});

test("leaving or switching rooms while still outside never flies through the hull", () => {
  // Mid-way along the flight in, still outside the hatch.
  const r = routeIn("planner", BELT, { stopAtDoor: false });
  let outside = r.sample(0);
  for (const t of times(r)) {
    const p = r.sample(t);
    if (p.position.z < HATCH.z + 4) break;
    outside = p;
  }
  assert.ok(outside.position.z > HATCH.z + 3, "found a pose outside");
  const spine = (p: THREE.Vector3) =>
    Math.hypot(p.x - THREE.MathUtils.clamp(p.x, -13, 13), p.y, p.z);
  const out = routeOut("planner", outside, BELT);
  for (const t of times(out)) {
    assert.ok(spine(out.sample(t).position) > 2.5, `out: into the hull at ${t.toFixed(2)}`);
  }
  const across = routeBetween("planner", "finance", outside, { stopAtDoor: false });
  for (const t of times(across)) {
    const p = across.sample(t).position;
    if (Math.abs(p.x) < 0.6 && p.z <= HATCH.z + 0.7) break; // through the hatch: inside now
    assert.ok(spine(p) > 2.5, `between: into the hull at ${t.toFixed(2)}`);
  }
});

// --- Smooth everyday flights (Steve, 2026-11-18) -------------------------------

/** Belt views the camera may start from: the home view, turned to one side, turned away. */
const STARTS: [string, Pose][] = [
  ["home", BELT],
  ["turned", { position: new THREE.Vector3(70, 22, -38), target: new THREE.Vector3() }],
  ["other side", { position: new THREE.Vector3(-75, 30, 25), target: new THREE.Vector3() }],
  ["behind", { position: new THREE.Vector3(5, 20, -80), target: new THREE.Vector3() }],
];

/** How often the camera's turning direction flips (sway), and its fastest turn. */
function yawMotion(r: Route) {
  const n = 600;
  let prevYaw: number | null = null;
  let prevRate = 0;
  let flips = 0;
  let maxRate = 0;
  for (let i = 0; i <= n; i++) {
    const d = facing(r.sample((i / n) * r.duration));
    const yaw = Math.atan2(d.x, d.z);
    if (prevYaw !== null) {
      let step = yaw - prevYaw;
      step = Math.atan2(Math.sin(step), Math.cos(step));
      maxRate = Math.max(maxRate, (Math.abs(step) * n) / r.duration);
      if (Math.abs(step) > 2e-3) {
        if (prevRate && Math.sign(step) !== Math.sign(prevRate)) flips++;
        prevRate = step;
      }
    }
    prevYaw = yaw;
  }
  return { flips, maxRate };
}

test("no side-to-side sway: flights in and out turn smoothly", () => {
  for (const [name, start] of STARTS) {
    for (const room of ["planner", "finance"] as const) {
      const into = routeIn(room, start, { stopAtDoor: false });
      const out = routeOut(room, into.sample(into.duration), start);
      for (const [dir, r] of [
        ["in", into],
        ["out", out],
      ] as const) {
        const { flips, maxRate } = yawMotion(r);
        assert.ok(
          flips <= 2,
          `${dir} ${room} from ${name}: turning direction flips ${flips} times`,
        );
        assert.ok(
          maxRate < LOOK.flights.limits.maxTurnRate * LOOK.flights.insideBoost,
          `${dir} ${room} from ${name}: turns at ${maxRate.toFixed(2)} rad/s`,
        );
      }
    }
  }
});

test("the camera lines up with the hatch on the way in, not by circling the station", () => {
  for (const [name, start] of STARTS) {
    const r = routeIn("planner", start, { stopAtDoor: false });
    for (let i = 0; i <= 400; i++) {
      const p = r.sample((i / 400) * r.duration).position;
      const flat = Math.hypot(p.x, p.z);
      if (flat < 9) break; // reached the station: only the approach counts
      if (flat > 16) continue; // the ring just outside the station
      const around = Math.abs(Math.atan2(p.x, p.z)); // 0 = straight out from the hatch
      assert.ok(
        around < THREE.MathUtils.degToRad(35),
        `from ${name}: ${((around * 180) / Math.PI).toFixed(0)}° round the station when close`,
      );
    }
  }
});

// --- The hatch dock (stage 2) ------------------------------------------------

/** The station's outline (hub, hallways, rooms), as the route module draws it. */
const HULL = new THREE.Box3(
  new THREE.Vector3(MODULE_X.planner - ROOM_SIZE.far, -2, ROOM_SIZE.back - 0.2),
  new THREE.Vector3(MODULE_X.finance + ROOM_SIZE.far, 2.5, HATCH.z),
);
const DOCK = new THREE.Vector3(HATCH_DOCK.x, HATCH_DOCK.y, HATCH_DOCK.z);
const HATCH_CENTRE = new THREE.Vector3(0, HATCH.centreY, HATCH.z);
const OUTSIDE_STARTS: [string, Pose][] = [
  ...STARTS,
  ["right behind", { position: new THREE.Vector3(0, 5, -40), target: new THREE.Vector3() }],
  ["beside", { position: new THREE.Vector3(60, 10, 0), target: new THREE.Vector3() }],
];
const inbound = (): [string, "planner" | "finance", Route][] =>
  OUTSIDE_STARTS.flatMap(([name, start]): [string, "planner" | "finance", Route][] => [
    [`planner from ${name}`, "planner", routeIn("planner", start, { stopAtDoor: false })],
    [`finance from ${name}`, "finance", routeIn("finance", start, { stopAtDoor: false })],
    [`first vault visit from ${name}`, "finance", routeIn("finance", start, { stopAtDoor: true })],
  ]);

test("every flight in from outside stops first at the hatch dock, still, facing the hatch", () => {
  for (const [name, , r] of inbound()) {
    const stop = r.stops[0]!;
    assert.equal(stop.kind, "hatch", name);
    assert.equal(stop.hold, LOOK.flights.hatchDoor.holdSeconds, name);
    let prev = r.sample(stop.at).position;
    for (let t = stop.at; t <= stop.at + stop.hold + 1e-9; t += DT) {
      const pose = r.sample(t);
      assert.ok(pose.position.distanceTo(DOCK) < 0.05, `${name}: off the dock at ${t.toFixed(2)}`);
      assert.ok(pose.position.distanceTo(prev) / DT < 0.05, `${name}: moving at ${t.toFixed(2)}`);
      const toHatch = HATCH_CENTRE.clone().sub(pose.position).normalize();
      assert.ok(facing(pose).angleTo(toHatch) < 0.01, `${name}: not facing the hatch`);
      prev = pose.position;
    }
  }
});

test("flights between rooms or starting inside have no hatch stop", () => {
  const mid: Pose = {
    position: new THREE.Vector3(-5, HATCH.centreY + 0.3, 0),
    target: new THREE.Vector3(-8, HATCH.centreY + 0.3, 0),
  };
  for (const r of [
    routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: false }),
    routeBetween("finance", "planner", roomPose("finance"), { stopAtDoor: false }),
    routeBetween("planner", "finance", roomPose("planner"), { stopAtDoor: true }),
    routeIn("planner", mid, { stopAtDoor: false }),
    routeOut("planner", roomPose("planner"), BELT),
  ])
    assert.ok(r.stops.every((s) => s.kind !== "hatch"));
});

test("the camera stays clear of the hull until the hatch stop ends", () => {
  for (const [name, , r] of inbound()) {
    const end = r.stops[0]!.at + r.stops[0]!.hold;
    for (const t of times(r)) {
      if (t > end) break;
      const p = r.sample(t).position;
      assert.ok(HULL.distanceToPoint(p) > 0.5, `${name}: inside the hull at ${t.toFixed(2)}`);
    }
  }
});

test("after the dock the camera bends toward its room and keeps to the hub and hallway", () => {
  for (const [name, room, r] of inbound()) {
    const s = room === "planner" ? -1 : 1;
    const end = r.stops[0]!.at + r.stops[0]!.hold;
    assert.ok(Math.abs(r.sample(end).position.x) < 0.05, `${name}: off the hatch axis at the dock`);
    for (const t of times(r)) {
      if (t < end) continue;
      const p = r.sample(t).position;
      assert.ok(p.x * s > -0.05, `${name}: bends the wrong way at ${t.toFixed(2)}`);
      if (Math.abs(p.x) > HUB.radius && Math.abs(p.x) < HALL.endX)
        assert.ok(
          Math.abs(p.z - HALL.z) < HALL.width / 2 - 0.2,
          `${name}: off the hallway at ${t.toFixed(2)}`,
        );
    }
  }
});

test("backing out from the dock never flies through the ring or the hull", () => {
  const atDock: Pose = { position: DOCK.clone(), target: HATCH_CENTRE.clone() };
  for (const room of ["planner", "finance"] as const) {
    const r = routeOut(room, atDock, BELT);
    for (const t of times(r)) {
      const p = r.sample(t).position;
      assert.ok(ringTubeDistance(p) > 0.3, `${room}: through the ring at ${t.toFixed(2)}`);
      assert.ok(HULL.distanceToPoint(p) > 0.5, `${room}: into the hull at ${t.toFixed(2)}`);
    }
  }
});

test("switching rooms at or just past the dock carries straight on in: no new hold, no backing up", () => {
  const L = LOOK.flights.limits;
  for (const startRoom of ["planner", "finance"] as const) {
    const into = routeIn(startRoom, BELT, { stopAtDoor: false });
    const hold = into.stops[0]!;
    const end = hold.at + hold.hold;
    // The first moment after the hold that the camera reaches a given z on its way in.
    const reach = (z: number) => {
      for (let t = end; t <= into.duration; t += 1 / 240)
        if (into.sample(t).position.z <= z) return t;
      throw new Error(`never reaches z ${z}`);
    };
    const starts: [string, Pose][] = [
      ["at the dock", into.sample(hold.at + hold.hold / 2)],
      ["1 unit past the dock", into.sample(reach(HATCH_DOCK.z - 1))],
      ["midway to the hatch", into.sample(reach((HATCH_DOCK.z + HATCH.z) / 2))],
    ];
    for (const [where, from] of starts) {
      for (const toRoom of ["planner", "finance"] as const) {
        const name = `${startRoom} → ${toRoom}, ${where}`;
        const r =
          toRoom === startRoom
            ? routeIn(toRoom, from, { stopAtDoor: false })
            : routeBetween(startRoom, toRoom, from, { stopAtDoor: false });
        assert.deepEqual(r.stops, [], `${name}: holds again`);
        let minZ = from.position.z;
        for (const t of times(r)) {
          const p = r.sample(t).position;
          // From the start until it is through the hatch, it only moves in (toward lower z).
          if (minZ > HATCH.z - 1)
            assert.ok(
              p.z <= minZ + 0.05,
              `${name}: backs up to z ${p.z.toFixed(2)} at ${t.toFixed(2)}`,
            );
          minZ = Math.min(minZ, p.z);
          // Until it is through the hatch it stays on the hatch's axis (never into the hull).
          if (p.z > HATCH.z + 0.3) assert.ok(Math.abs(p.x) < 0.6, `${name}: off the hatch axis`);
        }
        const m = pathMetrics((t) => r.sample(t), r.duration);
        assert.ok(m.maxSpeedChange <= L.maxSpeedChange, `${name}: speed change`);
        assert.ok(m.maxTurnRate <= L.maxTurnRate, `${name}: turn rate`);
        assert.ok(m.maxTurnRateChange <= L.maxTurnRateChange, `${name}: turn-rate change`);
        assert.ok(near(r.sample(r.duration).position, roomPose(toRoom).position, 1e-5), name);
      }
    }
  }
});

test("through the hatch's mouth the camera stays on the hatch axis and looks along it", () => {
  // Where the camera swaps between the outside and inside models (BeltScene), widened
  // to the hatch's mouth (z up to 2.9): until the camera is past z 2.7, a view turned
  // off the axis would show past the doorway's edge while the outside is still drawn.
  const inSwapZone = (p: THREE.Vector3) =>
    Math.abs(p.x) <= 12.9 && p.y > -1.3 && p.y < 2.2 && Math.abs(p.z) <= 2.9;
  const AXIS = new THREE.Vector3(0, 0, -1);
  const offAxis = (d: THREE.Vector3) => Math.min(d.angleTo(AXIS), d.angleTo(AXIS.clone().negate()));
  const views: [string, Pose][] = [
    ["home", BELT],
    ["behind", { position: new THREE.Vector3(0, 5, -40), target: new THREE.Vector3() }],
    ["beside", { position: new THREE.Vector3(60, 10, 0), target: new THREE.Vector3() }],
  ];
  for (const [view, start] of views) {
    for (const room of ["planner", "finance"] as const) {
      const into = routeIn(room, start, { stopAtDoor: false });
      const routes: [string, Route, boolean][] = [
        [`in ${room} from ${view}`, into, true],
        [`out ${room} to ${view}`, routeOut(room, roomPose(room), start), false],
      ];
      for (const [name, r, inbound] of routes) {
        let throughHatch = false; // going in: once past z 2.7, the bend may start
        for (const t of times(r)) {
          const pose = r.sample(t);
          const p = pose.position;
          if (inbound && p.z < 2.7) throughHatch = true;
          if (inSwapZone(p) && p.z > 2.7)
            assert.ok(
              offAxis(facing(pose)) < 0.1,
              `${name}: looks ${offAxis(facing(pose)).toFixed(3)} rad off the hatch axis at z ${p.z.toFixed(2)}`,
            );
          if (inbound && !throughHatch && p.z < HATCH_DOCK.z - 0.05)
            assert.ok(Math.abs(p.x) < 0.05, `${name}: off the hatch axis (x ${p.x.toFixed(3)})`);
        }
        if (inbound) assert.ok(throughHatch, `${name}: never got through the hatch`);
      }
    }
  }
});

test("every push and brake builds up gradually", () => {
  // The biggest change in acceleration from one frame to the next (about 110 without easing).
  for (const [name, r] of allRoutes()) {
    const at = times(r).slice(0, -1);
    const speeds = at
      .slice(1)
      .map((t, i) => r.sample(t).position.distanceTo(r.sample(at[i]!).position) / DT);
    const pushes = speeds.slice(1).map((s, i) => (s - speeds[i]!) / DT);
    const worst = Math.max(...pushes.slice(1).map((a, i) => Math.abs(a - pushes[i]!)));
    assert.ok(worst < 55, `${name}: ${worst.toFixed(1)}`);
  }
});

test("flying in, the speed rises once and falls once after the door", () => {
  const starts: [number, number, number][] = [
    [0, 22, 78],
    [0, 5, -40],
    [60, 10, 0],
    [0, 13.8, -19.7],
  ];
  for (const room of ["planner", "finance"] as const) {
    for (const [x, y, z] of starts) {
      const from = { position: new THREE.Vector3(x, y, z), target: new THREE.Vector3() };
      const r = routeIn(room, from, { stopAtDoor: false });
      const hatch = r.stops[0]!;
      const speeds: number[] = [];
      for (let t = hatch.at + hatch.hold + 0.1; t < r.duration; t += 0.1) {
        const step = r.sample(t + 0.05).position.distanceTo(r.sample(t - 0.05).position);
        speeds.push(Math.max(2, step / 0.1));
      }
      const top = speeds.indexOf(Math.max(...speeds));
      const what = `${room} from ${x},${y},${z}`;
      let high = 0;
      for (const s of speeds.slice(0, top + 1)) {
        high = Math.max(high, s);
        assert.ok(high / s <= 1.3, `${what}: dips to ${s.toFixed(1)} from ${high.toFixed(1)}`);
      }
      let low = Infinity;
      for (const s of speeds.slice(top, -3)) {
        low = Math.min(low, s);
        assert.ok(s / low <= 1.3, `${what}: picks up to ${s.toFixed(1)} from ${low.toFixed(1)}`);
      }
    }
  }
});

test("a flight turned round partway still finishes", () => {
  const into = routeIn("planner", BELT, { stopAtDoor: false });
  for (const share of [0.02, 0.3, 0.6, 0.98]) {
    const r = routeOut("planner", into.sample(into.duration * share), BELT);
    assert.ok(Number.isFinite(r.duration) && r.duration > 0, `from ${share}`);
    for (const t of times(r)) assert.ok(Number.isFinite(r.sample(t).position.lengthSq()));
    assert.ok(near(r.sample(r.duration).position, BELT.position, 1e-5), `from ${share}`);
  }
});
