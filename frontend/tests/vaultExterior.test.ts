// Tests for the Vault's armoured outside (belt/vaultExterior.ts) and its emblem layouts
// (belt/vaultEmblem.ts): it stays inside the old Vault's footprint, keeps clear of the
// camera's keep-out zones, reads as armour (plates, rivets, bolts, ribs, hinges, a deep
// door frame) and its glow follows the look setting. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import { createStation } from "../src/belt/station.ts";
import { intrudes } from "../src/belt/stationKeepOut.ts";
import { createVaultExterior } from "../src/belt/vaultExterior.ts";
import { emblemLayout, type EmblemShape } from "../src/belt/vaultEmblem.ts";
import { stubKit } from "./growthStub.ts";

/** The old Vault's measured bounds (before the armour): x 6.25 to 14.75, |y| 3.60, |z| 3.01. */
const OLD = { x0: 6.25, x1: 14.75, y: 3.5964, z: 3.0051 };
const SLACK = 1.15;

const build = () => {
  const { kit, kept } = stubKit();
  const vault = createVaultExterior(kit);
  vault.update(0);
  vault.group.updateMatrixWorld(true);
  return { vault, kit, kept };
};

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
};
const named = (root: THREE.Object3D, name: string) => meshesOf(root).filter((m) => m.name === name);
/** Count of a part: each plain mesh is one, an instanced mesh counts its instances. */
const countOf = (root: THREE.Object3D, name: string) =>
  named(root, name).reduce(
    (n, m) =>
      n + ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1),
    0,
  );
const isHolo = (o: THREE.Object3D) => {
  for (let p: THREE.Object3D | null = o; p; p = p.parent)
    if (p.name.startsWith("vault-hologram")) return true;
  return false;
};

test("the armoured Vault stays within 15 percent of the old Vault's footprint", () => {
  const { vault } = build();
  const box = new THREE.Box3();
  for (const m of meshesOf(vault.group)) if (!isHolo(m)) box.expandByObject(m);
  const spanX = OLD.x1 - OLD.x0;
  assert.ok(box.min.x >= OLD.x0 - 0.15 * spanX, `x min ${box.min.x}`);
  assert.ok(box.max.x <= OLD.x1 + 0.15 * spanX, `x max ${box.max.x}`);
  assert.ok(box.max.x - box.min.x >= spanX * 0.85, "not much shorter than before");
  assert.ok(Math.max(-box.min.y, box.max.y) <= OLD.y * SLACK, `y ${box.min.y} ${box.max.y}`);
  assert.ok(Math.max(-box.min.z, box.max.z) <= OLD.z * SLACK, `z ${box.min.z} ${box.max.z}`);
});

test("no part of the Vault enters a camera keep-out zone", () => {
  const { vault } = build();
  for (const m of meshesOf(vault.group)) {
    const box = new THREE.Box3().setFromObject(m);
    assert.equal(intrudes(box)?.name ?? null, null, m.name);
  }
});

test("the station still tags the Vault finance and anchors its label at the same spot", () => {
  const station = createStation(stubKit().kit);
  assert.equal(station.pickables.length, 2);
  assert.equal(station.pickables[1]!.userData.buildingId, "finance");
  assert.ok(station.anchors.finance.equals(new THREE.Vector3(10.5, 4.0, 0)));
  assert.equal(station.moduleAnchors.finance.position.x, 10.5);
  assert.equal(station.moduleAnchors.finance, station.pickables[1]);
  let tagged = 0;
  station.moduleAnchors.finance.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.userData.buildingId === "finance") tagged++;
  });
  assert.ok(tagged >= 12, "every plate and part is clickable");
});

test("it reads as armour: plates, rivets and bolts, ribs, hinges and a deep door frame", () => {
  const { vault } = build();
  assert.ok(countOf(vault.group, "vault-plate") >= 12, "plates");
  const small = countOf(vault.group, "vault-rivet") + countOf(vault.group, "vault-locking-bolt");
  assert.ok(small >= 16, `rivets and bolts ${small}`);
  assert.ok(countOf(vault.group, "vault-rib") >= 2, "ribs");
  assert.equal(countOf(vault.group, "vault-hinge"), 4, "hinge blocks");
  assert.equal(countOf(vault.group, "vault-door-frame"), 1, "door frame");
  assert.equal(countOf(vault.group, "vault-door-frame-rim"), 1, "gold rim");
  assert.equal(countOf(vault.group, "vault-wheel"), 1, "wheel");
});

test("at least six locking bolts ring the wheel evenly", () => {
  const { vault } = build();
  const [bolts] = named(vault.group, "vault-locking-bolt") as THREE.InstancedMesh[];
  assert.ok(bolts && bolts.count >= 6);
  const [wheel] = named(vault.group, "vault-wheel");
  const centre = new THREE.Vector3().setFromMatrixPosition(wheel!.matrixWorld);
  const m = new THREE.Matrix4();
  const radii: number[] = [];
  const angles: number[] = [];
  for (let i = 0; i < bolts.count; i++) {
    bolts.getMatrixAt(i, m);
    const p = new THREE.Vector3().setFromMatrixPosition(m).applyMatrix4(bolts.matrixWorld);
    radii.push(Math.hypot(p.x - centre.x, p.y - centre.y));
    angles.push(Math.atan2(p.y - centre.y, p.x - centre.x));
    assert.ok(Math.abs(p.z - centre.z) < 0.6, "bolts sit at the wheel, not off to a side");
  }
  assert.ok(Math.max(...radii) - Math.min(...radii) < 1e-6, "one ring");
  angles.sort((a, b) => a - b);
  for (let i = 1; i < angles.length; i++) {
    assert.ok(Math.abs(angles[i]! - angles[i - 1]! - (2 * Math.PI) / bolts.count) < 1e-6, "even");
  }
});

test("the emblem faces +z, centred on the wheel", () => {
  const { vault } = build();
  const [emblem] = named(vault.group, "vault-emblem");
  const [wheel] = named(vault.group, "vault-wheel");
  assert.ok(emblem && wheel);
  const a = new THREE.Vector3().setFromMatrixPosition(emblem.matrixWorld);
  const b = new THREE.Vector3().setFromMatrixPosition(wheel.matrixWorld);
  assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6, "centred");
  assert.ok(a.z >= b.z, "in front of the wheel");
  const normal = new THREE.Vector3(0, 0, 1).transformDirection(emblem.matrixWorld);
  assert.ok(normal.z > 0.99, "faces +z");
});

test("the wheel turns, slowly", () => {
  const { vault } = build();
  const [wheel] = named(vault.group, "vault-wheel");
  const at = (t: number) => {
    vault.update(t);
    return wheel!.rotation.z;
  };
  const turn = Math.abs(at(10) - at(0));
  assert.ok(turn > 0.05, "it moves");
  assert.ok(turn / 10 < 0.3, "slower than anything else on the station");
});

test("the hologram hovers within 4 units above the module", () => {
  const { vault } = build();
  const parts = meshesOf(vault.group).filter(isHolo);
  assert.ok(parts.length >= 4, "bars and a ring");
  const hull = new THREE.Box3();
  for (const m of meshesOf(vault.group)) if (!isHolo(m)) hull.expandByObject(m);
  for (const t of [0, 3, 7, 11]) {
    vault.update(t);
    vault.group.updateMatrixWorld(true);
    for (const m of parts) {
      const box = new THREE.Box3().setFromObject(m);
      assert.ok(box.min.y >= hull.max.y - 0.5, `above the module, ${m.name} ${box.min.y}`);
      assert.ok(box.max.y <= hull.max.y + 4, `within 4 units, ${m.name} ${box.max.y}`);
    }
  }
});

test("glow 0 turns every glow material off", () => {
  const v = LOOK.station.vault;
  const before = v.glow;
  try {
    v.glow = 0;
    const { vault } = build();
    vault.update(2.5);
    let seen = 0;
    for (const m of meshesOf(vault.group)) {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (!mat.userData.vaultGlow) continue;
      seen++;
      assert.equal(mat.emissiveIntensity, 0, m.name);
    }
    assert.ok(seen >= 5, "there are glow materials to check");
    v.glow = 1;
    const lit = build();
    lit.vault.update(2.5);
    assert.ok(
      meshesOf(lit.vault.group).some(
        (m) =>
          (m.material as THREE.MeshStandardMaterial).userData.vaultGlow &&
          (m.material as THREE.MeshStandardMaterial).emissiveIntensity > 0.2,
      ),
      "and they glow when it is 1",
    );
  } finally {
    v.glow = before;
  }
});

test("every texture and material the Vault makes is freed through the kit", () => {
  const { vault, kept } = build();
  for (const m of meshesOf(vault.group)) {
    assert.ok(kept.has(m.material), `${m.name} material`);
    assert.ok(kept.has(m.geometry), `${m.name} geometry`);
  }
});

const nums = (s: EmblemShape): number[] => {
  const out: number[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "number") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(s);
  return out;
};

test("emblemLayout is deterministic, has shapes for each logo and no NaN", () => {
  for (const logo of [1, 2, 3] as const) {
    const a = emblemLayout(logo);
    assert.ok(a.length >= 4, `logo ${logo} has shapes`);
    assert.deepEqual(emblemLayout(logo), a);
    for (const s of a)
      for (const n of nums(s)) assert.ok(Number.isFinite(n), `logo ${logo} ${s.kind}`);
  }
  assert.notDeepEqual(emblemLayout(1), emblemLayout(2));
  assert.notDeepEqual(emblemLayout(2), emblemLayout(3));
});

test("logo 3 is the ring with three rising bars and an orbiting satellite", () => {
  const shapes = emblemLayout(3);
  const bars = shapes.filter((s) => s.kind === "rect" && s.tag === "bar");
  assert.equal(bars.length, 3);
  const heights = bars.map((s) => (s.kind === "rect" ? s.h : 0));
  assert.ok(heights[0]! < heights[1]! && heights[1]! < heights[2]!, "rising");
  assert.ok(
    shapes.some((s) => s.kind === "ellipse"),
    "orbit",
  );
  assert.ok(
    shapes.some((s) => s.kind === "circle" && s.tag === "satellite"),
    "satellite",
  );
  for (const s of shapes) for (const n of nums(s)) assert.ok(Math.abs(n) <= 1.5, "fits the plate");
});

test("wheelSpin 0 holds the wheel still and hologramMotion 0 holds the bars still", () => {
  const v = LOOK.station.vault;
  const [spin, motion] = [v.wheelSpin, v.hologramMotion];
  try {
    v.wheelSpin = 0;
    v.hologramMotion = 0;
    const { vault } = build();
    const [wheel] = named(vault.group, "vault-wheel");
    const bars = named(vault.group, "vault-hologram-bar");
    vault.update(0);
    const before = [wheel!.rotation.z, ...bars.map((b) => b.scale.y)];
    vault.update(37);
    assert.deepEqual([wheel!.rotation.z, ...bars.map((b) => b.scale.y)], before);
  } finally {
    v.wheelSpin = spin;
    v.hologramMotion = motion;
  }
});
