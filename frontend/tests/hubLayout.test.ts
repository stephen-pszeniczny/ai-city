// Tests for the hub's layout: the central column stays small, every camera route
// through the hub keeps clear of every solid part, the walls have eight panels with
// ribs at the corners, and nothing blocks the hatch or the two hallway openings.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import type { Pose } from "../src/belt/flightPath.ts";
import { roomPose, routeBetween, routeIn, routeOut, type Route } from "../src/belt/stationRoute.ts";
import { DOOR } from "../src/belt/hatchDoorMesh.ts";
import {
  HUB_FEATURES,
  hubClearance,
  hubOpenings,
  hubSolids,
  WALL_FACES,
  WALL_PANEL_BANDS,
} from "../src/interior/hubLayout.ts";
import { FLOOR_Y, HALL, HATCH, HUB } from "../src/interior/stationLayout.ts";

const views: Pose[] = [
  [0, 22, 78], // home
  [0, 22, -78], // behind
  [78, 22, 0], // beside
  [-60, 10, 30],
].map(([x, y, z]) => ({ position: new THREE.Vector3(x, y, z), target: new THREE.Vector3() }));

function allRoutes(): [string, Route][] {
  const out: [string, Route][] = [];
  views.forEach((v, i) => {
    for (const room of ["planner", "finance"] as const) {
      out.push([`in ${room} ${i}`, routeIn(room, v, { stopAtDoor: false })]);
      out.push([`in ${room} ${i}, door`, routeIn(room, v, { stopAtDoor: true })]);
      out.push([`out ${room} ${i}`, routeOut(room, roomPose(room), v)]);
    }
  });
  for (const [a, b] of [
    ["planner", "finance"],
    ["finance", "planner"],
  ] as const) {
    for (const stopAtDoor of [false, true]) {
      out.push([
        `${a} → ${b}${stopAtDoor ? ", door" : ""}`,
        routeBetween(a, b, roomPose(a), { stopAtDoor }),
      ]);
    }
  }
  return out;
}

test("the central column is small enough for the camera to pass beside it", () => {
  assert.ok(HUB_FEATURES.column.radius <= 0.7, `column radius ${HUB_FEATURES.column.radius}`);
  assert.ok(HUB_FEATURES.holo.radius <= HUB_FEATURES.column.radius);
  assert.ok(HUB_FEATURES.column.height < HUB.height);
});

test("every route through the hub keeps at least 0.35 from every solid part", () => {
  const p = new THREE.Vector3();
  let checked = 0;
  for (const [name, r] of allRoutes()) {
    let worst = Infinity;
    let at = new THREE.Vector3();
    for (let t = 0; t <= r.duration + 1e-9; t += 1 / 120) {
      p.copy(r.sample(Math.min(t, r.duration)).position);
      if (Math.abs(p.x) > HUB.radius || Math.abs(p.z) > HUB.radius) continue;
      checked++;
      const c = hubClearance(p);
      if (c < worst) {
        worst = c;
        at = p.clone();
      }
    }
    assert.ok(worst >= 0.35, `${name}: clearance ${worst.toFixed(3)} at ${at.toArray()}`);
  }
  assert.ok(checked > 500, "the routes really pass through the hub");
});

test("the hub draws wall panels on its solid faces, with a rib at each octagon corner", () => {
  const { ribAngles } = HUB_FEATURES.panels;
  // The renderer builds one panel per band on each solid face (StationInterior.tsx).
  assert.equal(WALL_FACES.length * WALL_PANEL_BANDS.length, 15);
  assert.equal(ribAngles.length, 8);
  // Face i is centred on angle i·π/4 (0 = the hatch, +z); corners sit half a step round.
  ribAngles.forEach((a, i) => {
    assert.ok(Math.abs(a - (i + 0.5) * (Math.PI / 4)) < 1e-9, `rib ${i} at ${a}`);
  });
  const corner = HUB.radius / Math.cos(Math.PI / 8);
  const ribs = hubSolids().filter((s) => s.name.startsWith("rib"));
  assert.equal(ribs.length, 8);
  for (const [i, s] of ribs.entries()) {
    const c = s.box.getCenter(new THREE.Vector3());
    const a = ribAngles[i];
    const flat = Math.hypot(c.x - Math.sin(a) * corner, c.z - Math.cos(a) * corner);
    assert.ok(flat < 0.2, `rib ${i} is ${flat.toFixed(3)} from its corner`);
  }
});

test("no solid part blocks the hatch or either hallway opening", () => {
  const { hatch, hallways } = hubOpenings();
  assert.ok(hatch.radius >= DOOR.radius, "the hatch opening is at least the outside door's size");
  for (const s of hubSolids()) {
    for (const h of hallways) {
      assert.ok(!s.box.intersectsBox(h), `${s.name} intersects a hallway opening`);
    }
    // The hatch opening: a short cylinder on the hatch's axis.
    const b = s.box;
    if (b.max.z < hatch.zMin || b.min.z > hatch.zMax) continue;
    const cx = THREE.MathUtils.clamp(0, b.min.x, b.max.x);
    const cy = THREE.MathUtils.clamp(hatch.centreY, b.min.y, b.max.y);
    assert.ok(Math.hypot(cx, cy - hatch.centreY) >= hatch.radius, `${s.name} blocks the hatch`);
  }
  const { frameRadius, frameTube } = HUB_FEATURES.hatch;
  assert.ok(frameRadius - frameTube >= hatch.radius - 1e-9, "the hatch frame rings the opening");
});

test("the openings match the station layout", () => {
  const { hatch, hallways } = hubOpenings();
  assert.equal(hatch.centreY, HATCH.centreY);
  assert.equal(hallways.length, 2);
  for (const h of hallways) {
    const size = h.getSize(new THREE.Vector3());
    assert.ok(Math.abs(size.z - HALL.width) < 0.02);
    assert.ok(h.min.y >= FLOOR_Y && h.max.y <= FLOOR_Y + HALL.height + 1e-9);
  }
});

test("hubClearance is positive in open space and zero inside the column", () => {
  assert.ok(hubClearance(new THREE.Vector3(0, FLOOR_Y + 0.4, 0)) === 0);
  assert.ok(hubClearance(new THREE.Vector3(1.6, FLOOR_Y + 1.5, -1.0)) > 0.5);
  assert.ok(Number.isFinite(hubClearance(new THREE.Vector3(0, 0, 0))));
});

test("HUB_FEATURES has no NaN", () => {
  const walk = (v: unknown, path: string) => {
    if (typeof v === "number") assert.ok(Number.isFinite(v), `${path} is ${v}`);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(HUB_FEATURES, "HUB_FEATURES");
  for (const s of hubSolids()) {
    for (const n of [...s.box.min.toArray(), ...s.box.max.toArray()])
      assert.ok(Number.isFinite(n), s.name);
  }
});
