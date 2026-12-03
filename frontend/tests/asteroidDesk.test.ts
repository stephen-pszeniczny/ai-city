// Tests for the open desk under the stars: its parts, its clicks, what stands on it, how it
// follows the quality level, and that it keeps clear of the camera's approach and the level-up
// pieces. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { asteroidApproach, type Pose } from "../src/belt/flightPath.ts";
import { DECK_Y } from "../src/belt/growth/deck.ts";
import { LOOK } from "../src/belt/look.ts";
import { qualityPreset } from "../src/belt/quality.ts";
import {
  buildCurvedDesk,
  buildKeyboard,
  disposeParts,
  buildPad,
  buildSideMonitor,
  deskMaterials,
  disposeDeskMaterials,
  sideCanvasSize,
  stampBuilding,
} from "../src/interior/deskParts.ts";
import {
  CURVED_DESK,
  PAD,
  PROP_ANCHORS,
  SIDE_MONITORS,
  SIDE_MONITOR_FOOT,
  SIDE_MONITOR_R,
} from "../src/interior/deskLayout.ts";
import { SIDE_MONITOR_SIZE } from "../src/interior/deskSize.ts";
import { deskItemsFor, ITEM_RADIUS, itemPlace } from "../src/interior/deskItems.ts";
import { ROBOT } from "../src/interior/robotPoses.ts";
import {
  DESK_SPOT,
  MONITOR_AT,
  WORK_AT,
  WORK_SCALE,
  deckToWork,
} from "../src/interior/workspace.ts";
import { ASTEROIDS, make, shown } from "./growthStub.ts";

const rad = (d: number) => (d * Math.PI) / 180;
const polar = (x: number, z: number) => ({
  r: Math.hypot(x, z - CURVED_DESK.centreZ),
  deg: (Math.atan2(x, z - CURVED_DESK.centreZ) * 180) / Math.PI,
});
/** On the desk strip, at least `inset` inside every edge. */
const onDesk = (x: number, z: number, inset = 0) => {
  const p = polar(x, z);
  return (
    p.r >= CURVED_DESK.innerR + inset &&
    p.r <= CURVED_DESK.innerR + CURVED_DESK.depth - inset &&
    Math.abs(p.deg) <= CURVED_DESK.sweepDeg / 2 - (inset / p.r) * (180 / Math.PI)
  );
};
/** Epsilon for comparing built numbers. */
const EPS = 1e-9;

const set = () => {
  const mats = deskMaterials("#41c9d6", "high");
  const screen = new THREE.MeshBasicMaterial();
  const root = new THREE.Group();
  root.add(
    buildCurvedDesk(mats, true),
    buildSideMonitor("left", mats, screen),
    buildSideMonitor("right", mats, screen),
    buildPad(mats),
  );
  return { mats, root };
};

test("the asteroid desk has a curved desk, two side monitors and a pad with an edge glow", () => {
  const { root } = set();
  assert.ok(root.getObjectByName("curvedDesk"), "curved desk");
  assert.ok((root.getObjectByName("curvedDesk") as THREE.Mesh).isMesh);
  assert.ok(root.getObjectByName("deskTrim"), "trim light under the front edge");
  const left = root.getObjectByName("sideMonitorLeft");
  const right = root.getObjectByName("sideMonitorRight");
  assert.ok(left && right, "two side monitors");
  assert.ok(left.position.x < 0 && right.position.x > 0, "one each side");
  assert.ok(root.getObjectByName("pad"), "pad");
  assert.ok((root.getObjectByName("padEdgeGlow") as THREE.Mesh).isMesh, "pad edge glow");
  // the main monitor is Monitor.tsx's, unchanged: its place stands on the strip
  assert.ok(onDesk(MONITOR_AT.x, MONITOR_AT.z));
});

test("every new part is clickable as its building", () => {
  const { root } = set();
  stampBuilding(root, "jobs");
  let meshes = 0;
  root.traverse((o) => {
    if (o !== root) assert.equal(o.userData.buildingId, "jobs", o.name || o.type);
    if ((o as THREE.Mesh).isMesh) meshes++;
  });
  assert.ok(meshes > 10);
});

test("the pad lies under the desk and the chair, and the glow ring sits on its rim", () => {
  const { root } = set();
  const top = root.getObjectByName("padTop") as THREE.Mesh;
  const ring = root.getObjectByName("padEdgeGlow") as THREE.Mesh;
  new THREE.Box3().setFromObject(top).getSize(new THREE.Vector3());
  const box = new THREE.Box3().setFromObject(top);
  assert.ok(Math.abs(box.max.x - PAD.radius) < 0.01, "pad radius");
  assert.ok(box.max.y <= 0.06 && box.min.y >= -0.01, "a thin platform");
  const ringBox = new THREE.Box3().setFromObject(ring);
  assert.ok(Math.abs(ringBox.max.x - PAD.radius) < 0.01, "glow on the rim");
  assert.ok(
    Math.abs(ringBox.max.x - ringBox.min.x - 2 * PAD.radius) < 0.01,
    "the glow does not widen the pad",
  );
  assert.equal(ring.material.blending, THREE.AdditiveBlending);
});

test("the desk top is at topY and the curved slab spans the arc", () => {
  const { root } = set();
  const box = new THREE.Box3().setFromObject(root.getObjectByName("curvedDesk")!);
  assert.ok(Math.abs(box.max.y - CURVED_DESK.topY) < EPS + 0.001, `top ${box.max.y}`);
  const outer = CURVED_DESK.innerR + CURVED_DESK.depth;
  const a = rad(CURVED_DESK.sweepDeg / 2);
  assert.ok(box.max.x >= outer * Math.sin(a) - 0.001, "reaches the arc's end");
  assert.ok(box.max.z >= CURVED_DESK.centreZ + outer - 0.03, "reaches the front");
});

test("the props stand on the desk top, inside the arc, apart from each other", () => {
  const spots = Object.entries(PROP_ANCHORS);
  for (const [name, p] of spots) {
    assert.ok(Math.abs(p.y - CURVED_DESK.topY) <= 0.02, `${name} height`);
    assert.ok(onDesk(p.x, p.z, 0.05), `${name} inside the arc`);
  }
  for (let i = 0; i < spots.length; i++) {
    for (let j = i + 1; j < spots.length; j++) {
      const [a, b] = [spots[i]![1], spots[j]![1]];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.15, `${spots[i]![0]} and ${spots[j]![0]}`);
    }
  }
});

/** A side monitor's stand centre, work units. */
const standOf = (angleDeg: number) => ({
  x: SIDE_MONITOR_R * Math.sin(rad(angleDeg)),
  z: CURVED_DESK.centreZ + SIDE_MONITOR_R * Math.cos(rad(angleDeg)),
});

test("the robot's poses land on the desk top, clear of the side monitors", () => {
  const poses = {
    keys: ROBOT.keys,
    mouse: ROBOT.mouse,
    glass: ROBOT.glass,
    gadget: ROBOT.gadget,
  };
  for (const [name, p] of Object.entries(poses)) {
    assert.ok(onDesk(p.x, p.z, 0.04), `${name} on the strip`);
    for (const m of SIDE_MONITORS) {
      const s = standOf(m.angleDeg);
      const gap = Math.hypot(p.x - s.x, p.z - s.z);
      assert.ok(
        gap >= SIDE_MONITOR_FOOT.width / 2 + 0.08,
        `${name} ${gap.toFixed(2)} from a stand`,
      );
    }
  }
  // the desk-surface heights the robot's hands rest at
  assert.ok(Math.abs(ROBOT.glass.y - CURVED_DESK.topY) <= 0.02);
  for (const p of Object.values(PROP_ANCHORS)) {
    for (const m of SIDE_MONITORS) {
      const s = standOf(m.angleDeg);
      assert.ok(Math.hypot(p.x - s.x, p.z - s.z) >= SIDE_MONITOR_FOOT.width / 2 + 0.08);
    }
  }
});

test("each side monitor's stand and panel stay on the strip", () => {
  for (const m of SIDE_MONITORS) {
    const s = standOf(m.angleDeg);
    // the stand's four corners, turned with the monitor (it faces the arc centre)
    const turn = rad(m.angleDeg);
    for (const [u, v] of [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ] as const) {
      const [du, dv] = [(u * SIDE_MONITOR_FOOT.width) / 2, (v * SIDE_MONITOR_FOOT.depth) / 2];
      const x = s.x + du * Math.cos(turn) + dv * Math.sin(turn);
      const z = s.z - du * Math.sin(turn) + dv * Math.cos(turn);
      assert.ok(onDesk(x, z), `stand corner ${u},${v} of ${m.angleDeg}`);
    }
    assert.equal(m.width, SIDE_MONITOR_SIZE.width);
  }
});

test("on Balanced the side monitor canvases are half size and the pad glow uses effectScale", () => {
  const high = sideCanvasSize("high");
  const balanced = sideCanvasSize("balanced");
  assert.deepEqual(balanced, { width: high.width / 2, height: high.height / 2 });
  const [h, b] = [deskMaterials("#41c9d6", "high"), deskMaterials("#41c9d6", "balanced")];
  const strength = LOOK.interiors.desk.padEdgeGlow;
  const fx = qualityPreset("balanced").effectScale;
  const opacity = (m: { padGlow: THREE.Material }) => m.padGlow.opacity;
  assert.ok(Math.abs(opacity(h) - Math.min(1, strength)) < EPS);
  assert.ok(Math.abs(opacity(b) - Math.min(1, strength * fx)) < EPS);
  assert.ok(opacity(b) < opacity(h));
});

// ---- Clearance against the camera's approach and the level-up pieces ----------------------

/** Belt camera spots all round an asteroid, in its deck coordinates (as growthClearance does). */
function beltSpots(): Pose[] {
  const out: Pose[] = [];
  for (const elevation of [5, 20, 35]) {
    for (let degrees = 0; degrees < 360; degrees += 15) {
      for (const distance of degrees % 30 ? [45] : [45, 80]) {
        const [e, a] = [rad(elevation), rad(degrees)];
        out.push({
          position: new THREE.Vector3(
            distance * Math.cos(e) * Math.cos(a),
            distance * Math.sin(e) - DECK_Y,
            distance * Math.cos(e) * Math.sin(a),
          ),
          target: new THREE.Vector3(0, -DECK_Y, 38),
        });
      }
    }
  }
  return out;
}

const PAD_THICK = 0.03;
/** The tallest thing on the desk: the side monitors' tops (stand and panel). */
const TALLEST = CURVED_DESK.topY + 0.12 + SIDE_MONITOR_SIZE.height + 0.08;

/** Horizontal gap (work units) from a work-space point to the desk strip. */
function gapToStrip(x: number, z: number): number {
  const { innerR, depth, sweepDeg, centreZ } = CURVED_DESK;
  const { r, deg } = polar(x, z);
  const half = sweepDeg / 2;
  if (Math.abs(deg) <= half) return Math.max(0, innerR - r, r - (innerR + depth));
  // beyond an end: the nearest point of that end's straight edge
  const a = rad(half) * Math.sign(deg);
  const dir = { x: Math.sin(a), z: Math.cos(a) };
  const [px, pz] = [x, z - centreZ];
  const along = Math.min(innerR + depth, Math.max(innerR, px * dir.x + pz * dir.z));
  return Math.hypot(px - dir.x * along, pz - dir.z * along);
}

/** Closest the camera comes (deck units) to the pad and to the desk with its monitors. */
function approachGaps(): { pad: number; desk: number } {
  const goal: Pose = { position: DESK_SPOT.camera.clone(), target: DESK_SPOT.screen.clone() };
  let [pad, desk] = [Infinity, Infinity];
  const padR = PAD.radius * WORK_SCALE;
  for (const from of beltSpots()) {
    const turn = {};
    for (let i = 0; i <= 100; i++) {
      // the swing round the asteroid is checked too, from half way to the desk
      const at = asteroidApproach(from, goal, 0.5 + i / 200, turn).position;
      const across = Math.max(0, Math.hypot(at.x - WORK_AT.x, at.z - WORK_AT.z) - padR);
      pad = Math.min(pad, Math.hypot(across, Math.max(0, at.y - PAD_THICK * WORK_SCALE)));
      const w = deckToWork(at);
      const strip = gapToStrip(w.x, w.z) * WORK_SCALE;
      desk = Math.min(desk, Math.hypot(strip, Math.max(0, at.y - TALLEST * WORK_SCALE)));
    }
  }
  return { pad, desk };
}

test("the camera's desk approach stays 0.5 clear of the pad and the desk with its monitors", () => {
  // The desk keeps its size while the rock grows (x1 to x1.3), and the path ends at the fixed
  // desk spot, so the gap is the same at both scales.
  const gaps = approachGaps();
  console.log("approach gaps (deck units)", gaps);
  assert.ok(gaps.pad >= 0.5, `pad ${gaps.pad.toFixed(2)}`);
  assert.ok(gaps.desk >= 0.5, `desk ${gaps.desk.toFixed(2)}`);
});

test("at tier 10 no level-up piece or landmark part reaches the pad, with a margin of 0.03", () => {
  const padR = PAD.radius * WORK_SCALE;
  for (const id of ASTEROIDS) {
    const a = make(id);
    a.growth.setTier(10);
    a.growth.update(0);
    a.world.updateMatrixWorld(true);
    let closest = Infinity;
    let which = "";
    for (const root of [...a.growth.pieces.children, a.growth.landmark()]) {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !shown(mesh) || mesh.userData.reaches) return;
        if ((mesh.material as THREE.Material).blending === THREE.AdditiveBlending) return;
        // vertices, not boxes: a flat ring round the deck has a box over the whole pad
        const p = mesh.geometry.attributes.position as THREE.BufferAttribute;
        const v = new THREE.Vector3();
        let gap = Infinity;
        for (let k = 0; k < p.count; k++) {
          v.fromBufferAttribute(p, k).applyMatrix4(mesh.matrixWorld);
          if (v.y > 1.2) continue; // well above the pad
          gap = Math.min(gap, Math.hypot(v.x - WORK_AT.x, v.z - WORK_AT.z) - padR);
        }
        if (gap < closest) {
          closest = gap;
          which = `${id} ${root.name}/${o.name}`;
        }
      });
    }
    console.log("tier 10 closest piece to the pad rim", id, which, closest.toFixed(3));
    assert.ok(closest >= 0.03, `${which} ${closest.toFixed(3)}`);
  }
});

test("one desk set shares one material set, which is freed once", () => {
  const mats = deskMaterials("#41c9d6", "high");
  const screens = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
  const root = new THREE.Group();
  root.add(
    buildCurvedDesk(mats, true),
    buildSideMonitor("left", mats, screens[0]!),
    buildSideMonitor("right", mats, screens[1]!),
    buildPad(mats),
  );
  const shared = new Set<THREE.Material>(Object.values(mats));
  const used = new Set<THREE.Material>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (m) used.add(m);
  });
  for (const m of used) assert.ok(shared.has(m) || screens.includes(m as never), "own material");
  assert.equal(shared.size, Object.keys(mats).length, "no material appears twice in the set");
  const freed = new Map<THREE.Material, number>();
  for (const m of shared)
    m.addEventListener("dispose", () => freed.set(m, (freed.get(m) ?? 0) + 1));
  disposeDeskMaterials(mats);
  assert.equal(freed.size, shared.size);
  for (const n of freed.values()) assert.equal(n, 1);
});

test("at every tier what stands on the desk top keeps clear of the monitors, props, items and poses", () => {
  const CLEAR_GAP = 0.04;
  for (const id of ASTEROIDS) {
    const a = make(id);
    for (let tier = 0; tier <= 10; tier++) {
      a.growth.setTier(tier);
      a.growth.update(0);
      a.world.updateMatrixWorld(true);
      const circles: { name: string; x: number; z: number; r: number }[] = [
        { name: "mouse", x: ROBOT.mouse.x, z: ROBOT.mouse.z, r: 0.13 },
        { name: "glass", x: ROBOT.glass.x, z: ROBOT.glass.z, r: 0.06 },
        { name: "gadget", x: ROBOT.gadget.x, z: ROBOT.gadget.z, r: 0.1 },
        { name: "plant", x: PROP_ANCHORS.plant.x, z: PROP_ANCHORS.plant.z, r: 0.07 },
        { name: "lamp", x: PROP_ANCHORS.lamp.x, z: PROP_ANCHORS.lamp.z, r: 0.08 },
        { name: "screen foot", x: MONITOR_AT.x, z: MONITOR_AT.z, r: 0.17 },
      ];
      for (const it of deskItemsFor(id)) {
        const p = itemPlace(it);
        circles.push({ name: it.kind, x: p.x, z: p.z, r: ITEM_RADIUS[it.kind] });
      }
      for (const m of SIDE_MONITORS) {
        const s = standOf(m.angleDeg);
        // the stand and the panel above it: a line across the monitor, 0.05 thick
        const t = rad(m.angleDeg);
        for (let k = -5; k <= 5; k++) {
          const u = (k / 5) * (SIDE_MONITOR_SIZE.width / 2);
          circles.push({
            name: `side monitor ${m.angleDeg}`,
            x: s.x + u * Math.cos(t),
            z: s.z - u * Math.sin(t),
            r: 0.05,
          });
        }
      }
      const onDesk3 = a.desk.children.flatMap((c) => c.children);
      const v = new THREE.Vector3();
      const inverse = new THREE.Matrix4();
      for (const piece of onDesk3) {
        inverse.copy(piece.parent!.matrixWorld).invert();
        piece.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
            assert.ok(onDesk(v.x, v.z), `${id} tier ${tier} ${piece.name} on the desk top`);
            for (const c of circles) {
              const gap = Math.hypot(v.x - c.x, v.z - c.z) - c.r;
              assert.ok(gap >= CLEAR_GAP, `${id} tier ${tier} ${piece.name} to ${c.name}: ${gap}`);
            }
            const dx = Math.max(Math.abs(v.x - ROBOT.keys.x) - 0.3, 0);
            const dz = Math.max(Math.abs(v.z - ROBOT.keys.z) - 0.13, 0);
            assert.ok(Math.hypot(dx, dz) >= CLEAR_GAP, `${id} tier ${tier} ${piece.name} to keys`);
          }
        });
      }
      if (id === "career" && tier >= 5)
        assert.ok(onDesk3.length > 0, "the desk rocket is on the desk");
    }
  }
});

test("disposing a rebuilt keyboard frees the keys' instance buffer as well as its geometry", () => {
  const mats = deskMaterials("#64d2ff", "high");
  for (const near of [true, false]) {
    const keyboard = buildKeyboard(mats, near);
    let instanced = 0;
    let freed = 0;
    let geometries = 0;
    keyboard.traverse((o) => {
      const mesh = o as THREE.Mesh | THREE.InstancedMesh;
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
        instanced++;
        mesh.addEventListener("dispose", () => freed++);
      }
      mesh.geometry?.addEventListener("dispose", () => geometries++);
    });
    disposeParts(keyboard);
    assert.equal(instanced, near ? 1 : 0);
    assert.equal(freed, instanced, "every InstancedMesh is disposed");
    assert.ok(geometries >= 2);
  }
  disposeDeskMaterials(mats);
});
