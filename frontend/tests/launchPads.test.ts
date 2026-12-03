// Tests for the launch pads built into the asteroids: a raised platform on the rim, a recessed
// bay in the flank, each in its asteroid's tint and with its own detail, and the pad's solid
// shape the paths are checked against. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import { featureLayout, type FeatureSpot } from "../src/belt/surfaceLayout.ts";
import {
  buildLaunchPad,
  isPadKind,
  padFootprint,
  padGeometry,
  rocketHitsPad,
} from "../src/belt/traffic/launchPads.ts";
import { stubKit } from "./growthStub.ts";

type Id = (typeof ASTEROIDS)[number]["id"];
const IDS = ASTEROIDS.map((a) => a.id);
const bays = featureLayout("mail").features.filter((s) => s.kind === "pad");

function points(root: THREE.Object3D): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const pos = o.geometry.attributes.position as THREE.BufferAttribute;
    const n = o instanceof THREE.InstancedMesh ? o.count : 1;
    const m = new THREE.Matrix4();
    for (let k = 0; k < n; k++) {
      if (o instanceof THREE.InstancedMesh) o.getMatrixAt(k, m).premultiply(o.matrixWorld);
      else m.copy(o.matrixWorld);
      for (let i = 0; i < pos.count; i++)
        out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
    }
  });
  return out;
}

const tintOf = (id: Id) => ASTEROIDS.find((a) => a.id === id)!.tint;
const sigOf = (g: THREE.Group) => points(g).length;

test("a rim pad is a raised platform: legs, a deck, a rim of lights and a gantry tower", () => {
  for (const id of IDS) {
    const spot = featureLayout(id).pad;
    assert.ok(isPadKind(spot.kind), id);
    const { kit } = stubKit();
    const g = buildLaunchPad(spot, kit, { tint: tintOf(id) });
    assert.equal(g.name, "platform", id);
    for (const part of ["legs", "deck", "lights", "gantry"]) {
      assert.ok((g.userData.parts as string[]).includes(part), `${id} lacks ${part}`);
    }
    assert.ok(g.children.length >= 4, `${id}: ${g.children.length} meshes`);
  }
});

test("a flank pad is a recessed bay: cavity, lit walls, collar, cradle, hub, gantry and lights", () => {
  assert.equal(bays.length, 2);
  for (const spot of bays) {
    const { kit } = stubKit();
    const g = buildLaunchPad(spot, kit, { tint: tintOf("mail") });
    assert.equal(g.name, "bay");
    for (const part of ["cavity", "lit-walls", "collar", "cradle", "hub", "gantry", "lights"]) {
      assert.ok((g.userData.parts as string[]).includes(part), `bay lacks ${part}`);
    }
    // The cavity is sunk into the rock: parts reach below the base plane, none above the cap.
    const ys = points(g).map((p) => p.y);
    assert.ok(Math.min(...ys) <= -0.2, "the cavity is not set into the rock");
    assert.equal(padGeometry(spot).kind, "bay");
  }
});

test("every pad fits its footprint and height cap, and stays above -0.4", () => {
  const all: [string, FeatureSpot][] = [
    ...IDS.map((id): [string, FeatureSpot] => [id, featureLayout(id).pad]),
    ...bays.map((s): [string, FeatureSpot] => ["bay", s]),
  ];
  for (const [label, spot] of all) {
    const { kit } = stubKit();
    const g = buildLaunchPad(spot, kit);
    const ps = points(g);
    assert.ok(
      Math.max(...ps.map((p) => Math.hypot(p.x, p.z))) <= spot.size + 0.02,
      `${label} radius`,
    );
    assert.ok(Math.max(...ps.map((p) => p.y)) <= spot.height + 0.02, `${label} height`);
    assert.ok(Math.min(...ps.map((p) => p.y)) >= -0.4 - 1e-6, `${label} sinks`);
    assert.ok(spot.size >= padFootprint(spot.kind, spot.onSide) - 1e-6, `${label} footprint`);
  }
});

test("the standing surface is drawn at the geometry's top", () => {
  for (const id of IDS) {
    const spot = featureLayout(id).pad;
    const { kit } = stubKit();
    const geo = padGeometry(spot);
    const ps = points(buildLaunchPad(spot, kit));
    // The deck's flat steel plate (a vertex ring at its edge) lies at the top, to within its 0.012 thickness.
    const plate = ps.filter(
      (p) => Math.abs(p.y - geo.top) < 0.015 && Math.hypot(p.x, p.z) > geo.radius * 0.9,
    );
    assert.ok(plate.length >= 8, `${id}: no deck plate at ${geo.top}`);
  }
});

test("each asteroid's pad carries its tint and has its own look", () => {
  const { kit, kept } = stubKit();
  const sigs = new Set<number>();
  for (const id of IDS) {
    sigs.add(sigOf(buildLaunchPad(featureLayout(id).pad, kit, { tint: tintOf(id) })));
  }
  assert.equal(sigs.size, 7, "two pads share a silhouette");
  // One kit, many tints: each tint makes its own paint, so jobs' teal never reaches gym.
  const paints = new Set<number>();
  for (const m of kept) {
    if (m instanceof THREE.MeshStandardMaterial && m.emissiveIntensity === 0.22)
      paints.add(m.emissive.getHex());
  }
  for (const id of IDS) assert.ok(paints.has(new THREE.Color(tintOf(id)).getHex()), `${id} tint`);
});

test("every pad geometry and material is handed to the kit, and a lite build is lighter", () => {
  for (const spot of [featureLayout("library").pad, bays[0]!]) {
    const { kit, kept } = stubKit();
    const g = buildLaunchPad(spot, kit);
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      assert.ok(kept.has(o.geometry), "geometry not kept");
      for (const m of [o.material].flat()) assert.ok(kept.has(m), "material not kept");
    });
    const full = sigOf(g);
    const lite = sigOf(buildLaunchPad(spot, stubKit().kit, { lite: true }));
    assert.ok(lite < full, `lite ${lite} !< ${full}`);
  }
});

const axisAt = (x: number, z: number, y0: number, len: number, n = 7) =>
  Array.from({ length: n }, (_, k) => ({ x, z, y: y0 + (k / (n - 1)) * len }));

test("a rocket standing on its pad is clear; sunk into the deck, a tower or a bay wall it is not", () => {
  for (const id of IDS) {
    const spot = featureLayout(id).pad;
    const g = padGeometry(spot);
    const reach = LOOK.traffic.paths.rocketRadius[id];
    // Straight above the middle of the deck, legs just touching.
    assert.equal(rocketHitsPad(g, axisAt(0, 0, g.top, 2.5), reach), null, `${id} standing`);
    // Below the deck: the deck is hit.
    assert.equal(rocketHitsPad(g, axisAt(0, 0, g.top - 0.3, 2.5), reach), "deck", `${id} sunk`);
    // Through the gantry tower.
    const t = g.towers[0]!;
    assert.equal(
      rocketHitsPad(g, axisAt(t.x, t.z, g.top + 0.2, 2.5), reach),
      "tower",
      `${id} tower`,
    );
  }
  const bay = padGeometry(bays[0]!);
  const ambient = LOOK.traffic.paths.rocketRadius.ambient;
  assert.equal(rocketHitsPad(bay, axisAt(0, 0, bay.top, 2.6), ambient), null, "ambient in the bay");
  assert.equal(
    rocketHitsPad(bay, axisAt(0.4, 0, bay.top, 2.6), ambient),
    "wall",
    "off-centre in the bay",
  );
  assert.equal(
    rocketHitsPad(bay, axisAt(0, 0, bay.top - 0.3, 2.6), ambient),
    "floor",
    "through the floor",
  );
});

test("the tower stands clear of the rocket's reach and the deck holds the legs", () => {
  for (const id of IDS) {
    const g = padGeometry(featureLayout(id).pad);
    const reach = LOOK.traffic.paths.rocketRadius[id];
    for (const t of g.towers)
      assert.ok(Math.hypot(t.x, t.z) - t.r >= reach + 0.05, `${id} tower too near`);
    assert.ok(g.radius >= reach * 0.9, `${id} deck narrower than the rocket's legs`);
    assert.ok(g.top > 0.3, `${id} is not raised`);
  }
  const bay = padGeometry(bays[0]!);
  assert.ok(
    bay.wall!.r >= LOOK.traffic.paths.rocketRadius.ambient + 0.05,
    "the bay is narrower than the widest ambient rocket",
  );
});
