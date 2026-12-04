// Tests for the notification shuttle's model. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  flickerLevel,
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

// ---- Task 8b: the hologram projector (no tow line)
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("an emitter sits on each side of the hull, facing out, and takes no click", () => {
  const { group } = build();
  group.updateMatrixWorld(true);
  const em = meshes(group).filter((m) => m.name === "emitter");
  assert.equal(em.length, 2, "one emitter a side");
  const xs = em.map((m) => m.getWorldPosition(new THREE.Vector3()).x).sort((a, b) => a - b);
  assert.ok(xs[0]! < -0.3 && xs[1]! > 0.3, `sides ${xs}`);
  for (const m of em) {
    const p = m.getWorldPosition(new THREE.Vector3());
    assert.ok(p.z > -1.3 && p.z < 0.45, `amidships z ${p.z}`);
    const hits: unknown[] = [];
    m.raycast({} as never, hits as never);
    assert.equal(hits.length, 0);
  }
});

test("the 3D cone: apex at the emitter, far corners land on the banner's near edge within 1 px", () => {
  const rig = createShuttleRig(kit);
  const cam = new THREE.PerspectiveCamera(38, 1440 / 900, 0.5, 20000);
  cam.position.set(30, 20, 80);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld(true);
  const W = 1440;
  const H = 900;
  const apex = new THREE.Vector3(2, 1, 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < 25; i++) {
    const bx = 100 + i * 47.3;
    const top = 60 + i * 11.1;
    const bottom = top + 34;
    apex.set(i - 12, (i % 5) - 2, (i % 7) - 3);
    rig.aimCone(apex, cam, bx, top, bottom, W, H);
    const pos = rig.cone.geometry.getAttribute("position");
    v.fromBufferAttribute(pos, 0);
    assert.ok(v.distanceTo(apex) < 1e-6, "apex is the emitter");
    for (const [k, py] of [
      [1, top],
      [2, bottom],
    ] as const) {
      v.fromBufferAttribute(pos, k).project(cam);
      const px = (v.x * 0.5 + 0.5) * W;
      const pyy = (-v.y * 0.5 + 0.5) * H;
      assert.ok(Math.abs(px - bx) < 1, `x ${px} vs ${bx}`);
      assert.ok(Math.abs(pyy - py) < 1, `y ${pyy} vs ${py}`);
    }
  }
  rig.dispose();
});

test("the cone is depth-tested (the hull hides what is behind it), soft, unclickable and freed", () => {
  const rig = createShuttleRig(kit);
  const m = rig.cone.material as THREE.MeshBasicMaterial;
  assert.equal(m.depthTest, true);
  assert.equal(m.depthWrite, false);
  assert.equal(m.transparent, true);
  assert.equal(m.blending, THREE.AdditiveBlending);
  assert.equal(m.toneMapped, false);
  const hits: unknown[] = [];
  rig.cone.raycast({} as never, hits as never);
  assert.equal(hits.length, 0);
  let n = 0;
  rig.cone.geometry.addEventListener("dispose", () => n++);
  m.addEventListener("dispose", () => n++);
  rig.dispose();
  assert.equal(n, 2, "cone geometry and material disposed");
});

test("the cone can be hidden and shown without allocation (apex behind the camera)", () => {
  const rig = createShuttleRig(kit);
  rig.cone.visible = true;
  rig.hideCone();
  assert.equal(rig.cone.visible, false);
  rig.dispose();
});

test("the emitter is small and on the upper flank", () => {
  const { group, emitters } = build();
  group.updateMatrixWorld(true);
  const base = meshes(group).filter((m) => m.name === "emitter");
  for (const b of base) {
    const g = b.geometry as THREE.CylinderGeometry;
    assert.ok(g.parameters.radiusBottom <= 0.07, `housing ${g.parameters.radiusBottom}`);
  }
  for (const e of emitters) {
    const p = e.getWorldPosition(new THREE.Vector3());
    assert.ok(p.y > 0.15, `upper flank y ${p.y}`);
    assert.ok(Math.abs(p.x) > 0.25, `to the side x ${p.x}`);
  }
});

test("flicker-in is a short stutter that ends at full brightness", () => {
  assert.equal(flickerLevel(0, 0.45), 0);
  assert.equal(flickerLevel(0.45, 0.45), 1);
  assert.equal(flickerLevel(5, 0.45), 1);
  let dim = 0;
  for (let t = 0; t < 0.45; t += 0.01) if (flickerLevel(t, 0.45) < 0.9) dim++;
  assert.ok(dim > 5, "it does stutter");
});

test("no tow line is left anywhere", () => {
  for (const f of [
    "../src/notifications/Shuttle.tsx",
    "../src/notifications/notifications.css",
    "../src/belt/BeltCanvas.tsx",
  ]) {
    assert.ok(
      !/\btow(ed|ing)?\b|__tow|--tow|TOW_/i.test(read(f)),
      `${f} still mentions a tow line`,
    );
  }
});

test("cone and flicker values: soft, dimmer at night, short, once", () => {
  const n = LOOK.notifications;
  assert.ok(n.coneOpacity > 0 && n.coneOpacity <= 0.35, "soft cone");
  assert.ok(n.coneNightShare > 0 && n.coneNightShare < 1, "dimmer at night");
  assert.ok(n.flickerSeconds > 0 && n.flickerSeconds < 0.6, "well under a second");
  const css = read("../src/notifications/notifications.css");
  assert.match(css, /animation:[^;]*holo-flicker[^;]*\b1\b[^;]*;/, "plays once");
  assert.ok(!/infinite/.test(css.slice(css.indexOf("holo-flicker"))), "never loops");
  // The cone is real 3D now: no page-space overlay is left.
  assert.ok(!/shuttle-banner__cone|--cone-/.test(css), "no CSS cone");
});

test("the flight loop allocates nothing for the cone: no new objects in useFrame", () => {
  const src = read("../src/notifications/Shuttle.tsx");
  const frame = src.slice(src.indexOf("useFrame("));
  assert.ok(!/new THREE\./.test(frame), "no THREE allocation per frame");
  assert.match(frame, /aimCone\(/);
  assert.match(frame, /flicker/i);
});
