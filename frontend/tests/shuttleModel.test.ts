// Tests for the notification shuttle's model. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import type { Kit } from "../src/belt/materials.ts";
import {
  animateShuttle,
  buildShuttle,
  SHUTTLE_LENGTH,
  SHUTTLE_WINDOW,
} from "../src/notifications/shuttleModel.ts";

const owned: { dispose(): void }[] = [];
const shared = {
  hull: new THREE.MeshStandardMaterial(),
  steel: new THREE.MeshStandardMaterial(),
  darkMetal: new THREE.MeshStandardMaterial(),
};
const sharedGlow = new THREE.MeshBasicMaterial();
const kit = {
  keep: <T extends { dispose(): void }>(x: T) => (owned.push(x), x),
  mats: shared,
  glow: () => sharedGlow,
} as unknown as Kit;

const build = () => buildShuttle(kit);

test("the shuttle is 3.5 long, nose along +z", () => {
  const { group } = build();
  const box = new THREE.Box3().setFromObject(group);
  assert.ok(Math.abs(box.max.z - box.min.z - 3.5) < 0.05, `${box.max.z - box.min.z}`);
  assert.equal(SHUTTLE_LENGTH, 3.5);
  assert.ok(box.max.z > 0 && box.min.z < 0);
});

test("the robot sits inside the hull, behind the front window", () => {
  const { group, robot } = build();
  group.updateMatrixWorld(true);
  const head = robot.getObjectByName("head")!;
  const p = head.getWorldPosition(new THREE.Vector3());
  const w = SHUTTLE_WINDOW;
  // Seen from the side the head centre is inside the window rectangle.
  assert.ok(p.z > w.zMin && p.z < w.zMax, `z ${p.z}`);
  assert.ok(p.y > w.yMin && p.y < w.yMax, `y ${p.y}`);
  // Inside the hull, and behind the glass that fills the window's opening.
  const hull = new THREE.Box3().setFromObject(group);
  assert.ok(hull.containsPoint(p));
  assert.ok(Math.hypot(p.x, p.y) < w.radius);
  const glass = group.getObjectByName("cockpitGlass") as THREE.Mesh;
  assert.ok(glass, "a cockpit glass");
  const mat = glass.material as THREE.Material;
  assert.ok(mat.transparent && mat.opacity < 1, "see-through glass");
});

test("two or three nozzles at the back", () => {
  const { group, nozzles } = build();
  group.updateMatrixWorld(true);
  assert.ok(nozzles.length >= 2 && nozzles.length <= 3);
  for (const n of nozzles) {
    const p = n.getWorldPosition(new THREE.Vector3());
    assert.ok(p.z < -1.2, `nozzle z ${p.z}`);
  }
});

test("nothing takes a click", () => {
  const { group } = build();
  group.traverse((o) => {
    const hits: unknown[] = [];
    o.raycast({} as never, hits as never);
    assert.equal(hits.length, 0);
  });
});

test("every geometry and own material is kept for disposal", () => {
  owned.length = 0;
  const { group } = build();
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    assert.ok(owned.includes(m.geometry), `geometry of ${m.name || m.type}`);
    const mat = m.material as THREE.Material;
    const isKits = mat === shared.hull || mat === shared.steel || mat === shared.darkMetal;
    assert.ok(isKits || mat === sharedGlow || owned.includes(mat), "material kept or shared");
  });
});

test("the head turns slowly, within its limit", () => {
  const s = build();
  const head = s.robot.getObjectByName("head")!;
  let min = 0;
  let max = 0;
  for (let t = 0; t < 60; t += 0.1) {
    animateShuttle(s, t);
    min = Math.min(min, head.rotation.y);
    max = Math.max(max, head.rotation.y);
  }
  const lim = LOOK.notifications.headTurnAngle;
  assert.ok(max <= lim + 1e-9 && min >= -lim - 1e-9);
  assert.ok(max > lim * 0.9 && min < -lim * 0.9, "it does turn");
});
