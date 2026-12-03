// Tests for the personalised desk items: each building's two or three small things, where they
// stand, that they clear everything else on the desk, are clickable and carry nothing personal.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import type { BuildingId } from "../src/api.ts";
import { LOOK } from "../src/belt/look.ts";
import { qualityPreset } from "../src/belt/quality.ts";
import { CURVED_DESK, PROP_ANCHORS, SIDE_MONITORS } from "../src/interior/deskLayout.ts";
import { DESK_ITEMS, ITEM_RADIUS, deskItemsFor, itemPlace } from "../src/interior/deskItems.ts";
import {
  ORB_BOB,
  ORB_CORE,
  orbBobs,
  ORB_REST_Y,
  buildDeskItem,
  orbLift,
  deskItemMaterials,
  disposeDeskItemMaterials,
} from "../src/interior/deskItemModels.ts";
import { stampBuilding } from "../src/interior/deskParts.ts";
import { SIDE_MONITOR_FOOT, SIDE_MONITOR_R } from "../src/interior/deskLayout.ts";
import { BODY_R } from "../src/interior/deskSize.ts";
import { ROBOT } from "../src/interior/robotPoses.ts";
import { DESK_SPOT, MONITOR_AT, WORK_SCALE, workToDeck } from "../src/interior/workspace.ts";

const ASTEROIDS: BuildingId[] = [
  "jobs",
  "career",
  "mail",
  "gym",
  "projects",
  "relationships",
  "library",
];
const CLEAR = 0.04;
const rad = (d: number) => (d * Math.PI) / 180;

/** Things on the desk as circles (x, z, radius) in work units. */
function obstacles(): { name: string; x: number; z: number; r: number }[] {
  const list = [
    { name: "mouse", x: ROBOT.mouse.x, z: ROBOT.mouse.z, r: 0.13 },
    { name: "glass", x: ROBOT.glass.x, z: ROBOT.glass.z, r: 0.06 },
    { name: "gadget", x: ROBOT.gadget.x, z: ROBOT.gadget.z, r: 0.1 },
    { name: "plant", x: PROP_ANCHORS.plant.x, z: PROP_ANCHORS.plant.z, r: 0.07 },
    { name: "lamp", x: PROP_ANCHORS.lamp.x, z: PROP_ANCHORS.lamp.z, r: 0.08 },
    { name: "desk rocket", x: PROP_ANCHORS.deskRocket.x, z: PROP_ANCHORS.deskRocket.z, r: 0.1 },
    { name: "projector", x: PROP_ANCHORS.projector.x, z: PROP_ANCHORS.projector.z, r: 0.11 },
    // the main screen's foot (0.3 wide, 0.19 deep) as a circle
    { name: "screen foot", x: MONITOR_AT.x, z: MONITOR_AT.z, r: 0.17 },
  ];
  for (const m of SIDE_MONITORS) {
    const a = rad(m.angleDeg);
    list.push({
      name: "side monitor",
      x: SIDE_MONITOR_R * Math.sin(a),
      z: CURVED_DESK.centreZ + SIDE_MONITOR_R * Math.cos(a),
      r: Math.hypot(SIDE_MONITOR_FOOT.width, SIDE_MONITOR_FOOT.depth) / 2,
    });
  }
  // the robot's reach poses: the keys and the mouse hand
  list.push({ name: "keys pose", x: ROBOT.keys.x, z: ROBOT.keys.z, r: 0.1 });
  return list;
}

test("every asteroid has two or three items, different from every other asteroid's", () => {
  const seen = new Set<string>();
  for (const id of ASTEROIDS) {
    const items = deskItemsFor(id);
    assert.ok(items.length >= 2 && items.length <= 3, `${id}: ${items.length}`);
    assert.equal(items, DESK_ITEMS[id]);
    for (const it of items) {
      assert.ok(!seen.has(it.kind), `${it.kind} used twice`);
      seen.add(it.kind);
      assert.ok(ITEM_RADIUS[it.kind] > 0, `${it.kind} has a footprint`);
    }
  }
});

test("buildings without personalised items get none", () => {
  assert.deepEqual(deskItemsFor("planner"), []);
  assert.deepEqual(deskItemsFor("finance"), []);
});

test("each item stands wholly on the desk top inside the arc", () => {
  const { innerR, depth, sweepDeg, centreZ } = CURVED_DESK;
  for (const id of ASTEROIDS) {
    for (const it of deskItemsFor(id)) {
      const p = itemPlace(it);
      const r = Math.hypot(p.x, p.z - centreZ);
      const deg = (Math.atan2(p.x, p.z - centreZ) * 180) / Math.PI;
      const rr = ITEM_RADIUS[it.kind];
      assert.ok(r - rr >= innerR && r + rr <= innerR + depth, `${it.kind} radially`);
      const edge = Math.asin(Math.min(1, rr / r)) * (180 / Math.PI);
      assert.ok(Math.abs(deg) + edge <= sweepDeg / 2, `${it.kind} along the arc`);
      assert.equal(p.y, CURVED_DESK.topY);
    }
  }
});

test("items clear the keyboard, mouse, screen foot, side monitors, projector and robot poses", () => {
  const stuff = obstacles();
  for (const id of ASTEROIDS) {
    for (const it of deskItemsFor(id)) {
      const p = itemPlace(it);
      const rr = ITEM_RADIUS[it.kind];
      for (const o of stuff) {
        const gap = Math.hypot(p.x - o.x, p.z - o.z) - o.r - rr;
        assert.ok(gap >= CLEAR, `${id}/${it.kind} to ${o.name}: ${gap.toFixed(3)}`);
      }
      // the keyboard as a rectangle: 0.6 wide, 0.26 deep about ROBOT.keys
      const dx = Math.max(Math.abs(p.x - ROBOT.keys.x) - 0.3, 0);
      const dz = Math.max(Math.abs(p.z - ROBOT.keys.z) - 0.13, 0);
      assert.ok(Math.hypot(dx, dz) - rr >= CLEAR, `${id}/${it.kind} to the keyboard`);
    }
  }
});

test("items on one desk do not touch each other", () => {
  for (const id of ASTEROIDS) {
    const items = deskItemsFor(id);
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const [a, b] = [itemPlace(items[i]), itemPlace(items[j])];
        const gap =
          Math.hypot(a.x - b.x, a.z - b.z) -
          ITEM_RADIUS[items[i].kind] -
          ITEM_RADIUS[items[j].kind];
        assert.ok(gap >= CLEAR, `${id}: ${gap}`);
      }
  }
});

test("each item model fits its footprint, is low and is clickable as its building", () => {
  const mats = deskItemMaterials("#44aaff", "high");
  for (const id of ASTEROIDS) {
    for (const it of deskItemsFor(id)) {
      const g = buildDeskItem(it.kind, mats, true);
      stampBuilding(g, id);
      const box = new THREE.Box3().setFromObject(g);
      assert.ok(!box.isEmpty(), `${it.kind} has geometry`);
      assert.ok(box.min.y >= -1e-6, `${it.kind} sits on the top`);
      assert.ok(box.max.y <= 0.3, `${it.kind} stays low: ${box.max.y}`);
      // the farthest vertex from the item's centre, over the desk top
      g.updateMatrixWorld(true);
      let reach = 0;
      const v = new THREE.Vector3();
      g.traverse((o) => {
        const pos = (o as THREE.Mesh).geometry?.getAttribute("position");
        if (!pos) return;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          reach = Math.max(reach, Math.hypot(v.x, v.z));
        }
      });
      assert.ok(
        reach <= ITEM_RADIUS[it.kind] * LOOK.interiors.deskItems.size + 1e-6,
        `${it.kind} reach ${reach.toFixed(3)} > radius ${ITEM_RADIUS[it.kind]}`,
      );
      g.traverse((o) => {
        if (o !== g) assert.equal(o.userData.buildingId, id);
      });
    }
  }
  disposeDeskItemMaterials(mats);
});

test("items carry nothing personal: no textures, no text, no photos", () => {
  const mats = deskItemMaterials("#44aaff", "high");
  for (const m of Object.values(mats)) {
    const mat = m as THREE.MeshStandardMaterial;
    assert.equal(mat.map ?? null, null);
    assert.equal(mat.alphaMap ?? null, null);
    assert.equal(mat.emissiveMap ?? null, null);
  }
  for (const id of ASTEROIDS) {
    for (const it of deskItemsFor(id)) {
      buildDeskItem(it.kind, mats, true).traverse((o) => {
        assert.equal(o.userData.text, undefined);
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) assert.ok(Object.values(mats).includes(mesh.material as never));
        if (o.name) assert.ok(!/photo|name|text|label/i.test(o.name), `name "${o.name}"`);
      });
    }
  }
  disposeDeskItemMaterials(mats);
});

test("one shared material set serves every item, and Balanced drops the smallest detail", () => {
  const mats = deskItemMaterials("#44aaff", "high");
  const count = (fine: boolean) =>
    ASTEROIDS.flatMap((id) => deskItemsFor(id)).reduce((n, it) => {
      let c = 0;
      buildDeskItem(it.kind, mats, fine).traverse((o) => {
        if ((o as THREE.Mesh).isMesh) c++;
      });
      return n + c;
    }, 0);
  assert.ok(count(false) < count(true));
  disposeDeskItemMaterials(mats);
});

test("the look knobs exist: item glow and size", () => {
  assert.ok(LOOK.interiors.deskItems.glow >= 0);
  assert.ok(LOOK.interiors.deskItems.size > 0);
});

test("seen from the desk camera, each item is clear of the robot and big enough to read", () => {
  const cam = new THREE.PerspectiveCamera(55, 1440 / 900, 0.05, 100);
  cam.position.copy(DESK_SPOT.camera);
  cam.lookAt(DESK_SPOT.screen);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const shot = (deck: THREE.Vector3) => {
    const p = deck.clone().project(cam);
    return { x: ((p.x + 1) / 2) * 1440, y: ((1 - p.y) / 2) * 900 };
  };
  // the robot's body: a cylinder about the seat (work units), y 0.5 to 1.32, BODY_R wide
  const camWork = new THREE.Vector3(1.7, 3.4, -3.7);
  const blocked = (pt: THREE.Vector3) => {
    const d = pt.clone().sub(camWork);
    // march along the ray from the camera to the point
    for (let t = 0; t < 1; t += 0.004) {
      const q = camWork.clone().addScaledVector(d, t);
      if (q.y >= 0.5 && q.y <= 1.32 && Math.hypot(q.x, q.z) <= BODY_R) return true;
    }
    return false;
  };
  const mats = deskItemMaterials("#44aaff", "high");
  for (const id of ASTEROIDS) {
    for (const it of deskItemsFor(id)) {
      const g = buildDeskItem(it.kind, mats, true);
      g.scale.setScalar(LOOK.interiors.deskItems.size);
      const place = itemPlace(it);
      g.rotation.y = place.yaw;
      g.position.set(place.x, place.y, place.z);
      g.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(g);
      const pts: THREE.Vector3[] = [];
      for (const x of [bb.min.x, (bb.min.x + bb.max.x) / 2, bb.max.x])
        for (const y of [bb.min.y, (bb.min.y + bb.max.y) / 2, bb.max.y])
          for (const z of [bb.min.z, (bb.min.z + bb.max.z) / 2, bb.max.z])
            pts.push(new THREE.Vector3(x, y, z));
      const seen = pts.filter((p) => !blocked(p)).length / pts.length;
      assert.equal(seen, 1, `${id}/${it.kind}: only ${(seen * 100).toFixed(0)}% visible`);
      const px = pts.map((p) => shot(workToDeck(p)));
      const w = Math.max(...px.map((p) => p.x)) - Math.min(...px.map((p) => p.x));
      const h = Math.max(...px.map((p) => p.y)) - Math.min(...px.map((p) => p.y));
      assert.ok(Math.max(w, h) >= 36, `${id}/${it.kind}: ${w.toFixed(0)}x${h.toFixed(0)} px`);
      if (it.kind === "orb") {
        // the solid sphere alone (not the plinth or the halo) must read from the desk camera
        const core = new THREE.Box3().setFromObject(g.getObjectByName(ORB_CORE)!);
        const cp: { x: number; y: number }[] = [];
        for (const x of [core.min.x, core.max.x])
          for (const y of [core.min.y, core.max.y])
            for (const z of [core.min.z, core.max.z])
              cp.push(shot(workToDeck(new THREE.Vector3(x, y, z))));
        const cw = Math.max(...cp.map((p) => p.x)) - Math.min(...cp.map((p) => p.x));
        const ch = Math.max(...cp.map((p) => p.y)) - Math.min(...cp.map((p) => p.y));
        assert.ok(Math.max(cw, ch) >= 30, `orb sphere ${cw.toFixed(0)}x${ch.toFixed(0)} px`);
      }
    }
  }
  disposeDeskItemMaterials(mats);
  assert.ok(WORK_SCALE > 0);
});

test("Flight School's signature item is a floating orb with a bob and a halo that follow the settings", () => {
  assert.equal(deskItemsFor("career")[0]!.kind, "orb");
  assert.ok(!deskItemsFor("career").some((it) => it.kind === "rocket"));
  const high = deskItemMaterials("#9b7bff", "high");
  const balanced = deskItemMaterials("#9b7bff", "balanced");
  const orb = buildDeskItem("orb", high, true);
  const bob = orb.getObjectByName(ORB_BOB)!;
  assert.ok(bob, "a bobbing group");
  assert.ok(bob.position.y >= ORB_REST_Y - 1e-9, "hovers over the plinth");
  assert.ok(LOOK.interiors.deskItems.orbBob > 0 && LOOK.interiors.deskItems.orbHalo > 0);
  const amp = LOOK.interiors.deskItems.orbBob;
  assert.equal(orbLift(1.3, amp, true), 0, "still on reduced motion");
  assert.ok(Math.abs(orbLift(0.98, amp, false)) > 0, "bobs otherwise");
  assert.ok(Math.abs(orbLift(0.98, amp, false)) <= amp + 1e-9);
  const fx = qualityPreset("balanced").effectScale;
  assert.ok(
    Math.abs(balanced.orbHalo.opacity - Math.min(1, high.orbHalo.opacity * fx)) < 1e-9 ||
      high.orbHalo.opacity === 1,
  );
  assert.ok(balanced.orbHalo.opacity < high.orbHalo.opacity);
  disposeDeskItemMaterials(high);
  disposeDeskItemMaterials(balanced);
});

test("the orb's bob stops while the computer is open and at far detail, and its colour keeps the tint", () => {
  assert.equal(orbBobs({ detail: "near", hold: false }), true);
  assert.equal(orbBobs({ detail: "near", hold: true }), false, "paused with the desk");
  assert.equal(orbBobs({ detail: "far", hold: false }), false, "no work at far detail");
  const mats = deskItemMaterials("#9b7bff", "high");
  const c = (mats.orb as THREE.MeshBasicMaterial).color;
  assert.ok(Math.max(c.r, c.g, c.b) <= 1 + 1e-9, "not blown past white");
  assert.ok(c.b - c.r > 0.1 && c.b - c.g > 0.1, `still violet: ${c.getHexString()}`);
  disposeDeskItemMaterials(mats);
});
