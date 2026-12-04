// Tests for the notification shuttle's model. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import type { Kit } from "../src/belt/materials.ts";
import {
  hullMaterial,
  lightMaterials,
  seamMaterial,
  tintMaterial,
} from "../src/belt/traffic/rocketKit.ts";
import {
  animateShuttle,
  buildShuttle,
  createShuttleRig,
  SHUTTLE_LENGTH,
  SHUTTLE_WINDOW,
} from "../src/notifications/shuttleModel.ts";

const owned: { dispose(): void }[] = [];
const shared = {
  hull: new THREE.MeshStandardMaterial(),
  steel: new THREE.MeshStandardMaterial(),
  darkMetal: new THREE.MeshStandardMaterial(),
};
const SHUTTLE_BLUE = "#3456e0";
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
    const family = new Set<THREE.Material>([
      hullMaterial(kit),
      tintMaterial(kit, SHUTTLE_BLUE),
      shared.steel,
      ...Object.values(lightMaterials(kit)),
    ]);
    assert.ok(
      family.has(mat) || owned.includes(mat) || mat === seamMaterial(kit),
      "kept or shared",
    );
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

const meshes = (g: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  g.traverse((o) => (o as THREE.Mesh).isMesh && out.push(o as THREE.Mesh));
  return out;
};

test("the hull, nose, seams and lights are the rocket kit's own materials", () => {
  const { group } = build();
  const mats = new Set(meshes(group).map((m) => m.material));
  const hull = hullMaterial(kit) as THREE.MeshStandardMaterial;
  assert.ok(mats.has(hull), "the kit's hull material");
  assert.equal(hull.color.getHex(), 0xe9edf3, "white, not the station's plating");
  assert.ok(mats.has(tintMaterial(kit, SHUTTLE_BLUE)), "the kit's tint on the nose and fins");
  const l = lightMaterials(kit);
  assert.ok(mats.has(l.hot) && mats.has(l.red) && mats.has(l.green) && mats.has(l.white));
  assert.ok(!mats.has(shared.hull), "not the station's hull plating");
});

test("fins sit at the tail and the bells reach the far end", () => {
  const { group } = build();
  const fins = meshes(group).filter(
    (m) => m.material === tintMaterial(kit, SHUTTLE_BLUE) && m.name === "",
  );
  assert.ok(fins.length > 0);
  // The tint's merged mesh reaches the tail (fins), not only the nose.
  const box = new THREE.Box3().setFromObject(fins[0]!);
  assert.ok(box.min.z < -1.3, `tinted parts start at ${box.min.z}`);
});

test("the cockpit hull is opaque all round the window openings", () => {
  const { group } = build();
  const hull = group.getObjectByName("cockpitHull") as THREE.Mesh;
  assert.ok(hull, "a cockpit hull");
  const hm = hull.material as THREE.Material;
  assert.ok(!hm.transparent && hm.opacity === 1);
  const w = SHUTTLE_WINDOW;
  const pos = hull.geometry.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (Math.abs(x) > w.radius * 0.5 && z > w.zMin && z < w.zMax) {
      assert.ok(
        y <= w.yMin + 1e-6 || y >= w.yMax - 1e-6,
        `a hull vertex inside the opening at y ${y}`,
      );
    }
  }
  // A window on each side, each with glass of real opacity and a frame.
  const glass = meshes(group).filter((m) => m.name === "cockpitGlass");
  assert.equal(glass.length, 2);
  for (const g of glass) {
    const gm = g.material as THREE.Material;
    assert.ok(
      gm.transparent && gm.opacity >= 0.3 && gm.opacity <= 0.7,
      `glass opacity ${gm.opacity}`,
    );
  }
  assert.ok(meshes(group).some((m) => m.name === "windowFrame"));
});

test("the shuttle's rig frees its trail's mesh, geometry and material", () => {
  owned.length = 0;
  const rig = createShuttleRig(kit);
  let meshDisposed = 0;
  rig.trails.mesh.addEventListener("dispose", () => meshDisposed++);
  const geoDisposed: string[] = [];
  const trailGeo = rig.trails.mesh.geometry;
  trailGeo.addEventListener("dispose", () => geoDisposed.push("geo"));
  const trailMat = rig.trails.mesh.material as THREE.Material;
  trailMat.addEventListener("dispose", () => geoDisposed.push("mat"));
  rig.dispose();
  assert.equal(meshDisposed, 1, "the instanced mesh is disposed");
  assert.deepEqual(geoDisposed.sort(), ["geo", "mat"]);
});

test("a fast shuttle's trail is a stream: puffs along the whole distance travelled", () => {
  const rig = createShuttleRig(kit);
  const g = rig.model.group;
  g.position.set(0, 0, 0);
  rig.emit(g, 0.016); // first frame: nothing to interpolate from
  g.position.set(0, 0, 12); // 12 units in one frame
  rig.emit(g, 0.5);
  rig.trails.update(0); // writes the instance matrices
  const m = rig.trails.mesh.instanceMatrix.array as Float32Array;
  const zs: number[] = [];
  for (let i = 0; i < m.length / 16; i++) if (m[i * 16]! > 0) zs.push(m[i * 16 + 14]!);
  assert.ok(zs.length > 10, `${zs.length} puffs`);
  const span = Math.max(...zs) - Math.min(...zs);
  assert.ok(span > 8, `puffs spread over ${span}`);
});
