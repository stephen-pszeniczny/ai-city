// Tests for the station's outside (belt/station.ts): the tilted outer ring leaves
// the hatch's line of approach clear, nothing new enters a camera keep-out zone,
// and the holographic lights follow their look setting. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import { STATION_KEEP_OUT } from "../src/belt/stationKeepOut.ts";
import { createStation } from "../src/belt/station.ts";
import { HATCH, RING, ringCentreDistance } from "../src/interior/stationLayout.ts";
import { stubKit } from "./growthStub.ts";

const build = () => {
  const station = createStation(stubKit().kit);
  station.update(0);
  station.group.updateMatrixWorld(true);
  return station;
};

const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
};

const named = (root: THREE.Object3D, name: string): THREE.Mesh[] =>
  meshesOf(root).filter((m) => m.name === name);

/** Every triangle of a mesh in world space (each instance of an instanced mesh). */
function* trianglesOf(mesh: THREE.Mesh): Generator<THREE.Triangle> {
  const p = mesh.geometry.attributes.position as THREE.BufferAttribute;
  const index = mesh.geometry.index;
  const count = index ? index.count : p.count;
  const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
  const local = new THREE.Matrix4();
  const world = new THREE.Matrix4();
  for (let i = 0; i < (inst ? inst.count : 1); i++) {
    if (inst) {
      inst.getMatrixAt(i, local);
      world.multiplyMatrices(mesh.matrixWorld, local);
    } else world.copy(mesh.matrixWorld);
    const at = (k: number) =>
      new THREE.Vector3().fromBufferAttribute(p, index ? index.getX(k) : k).applyMatrix4(world);
    for (let k = 0; k < count; k += 3) yield new THREE.Triangle(at(k), at(k + 1), at(k + 2));
  }
}

/** Points on a mesh's surface no more than about `step` apart. */
function surfacePoints(mesh: THREE.Mesh, step: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const t of trianglesOf(mesh)) {
    const longest = Math.max(t.a.distanceTo(t.b), t.b.distanceTo(t.c), t.c.distanceTo(t.a));
    const n = Math.ceil(longest / step) || 1;
    const [ab, ac] = [t.b.clone().sub(t.a), t.c.clone().sub(t.a)];
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        out.push(
          t.a
            .clone()
            .addScaledVector(ab, i / n)
            .addScaledVector(ac, j / n),
        );
      }
    }
  }
  return out;
}

/** The kind of pre-existing part a mesh belongs to that may sit in a keep-out zone, if any. */
const exemptionOf = (o: THREE.Object3D | null): string | null => {
  for (; o; o = o.parent) if (o.userData.keepOutExempt) return o.userData.keepOutExempt as string;
  return null;
};

/** The ring's tube: one torus, built to RING. */
const ringTube = (station: ReturnType<typeof build>) => {
  const [tube] = named(station.group, "ring-tube");
  assert.ok(tube, "the ring's tube is named ring-tube");
  return tube;
};

/** The tube's centre circle in world space. */
const ringCentre = (tube: THREE.Mesh, steps = 720): THREE.Vector3[] => {
  const { radius } = (tube.geometry as THREE.TorusGeometry).parameters;
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0).applyMatrix4(
      tube.matrixWorld,
    );
  });
};

test("the ring is built to RING and tilted off the hatch's line", () => {
  const station = build();
  const tube = ringTube(station);
  const { radius, tube: r } = (tube.geometry as THREE.TorusGeometry).parameters;
  assert.equal(radius, RING.radius);
  assert.equal(r, RING.tube);
  // The model and the layout helper the routes use agree on where the tube is.
  for (const p of ringCentre(tube)) assert.ok(ringCentreDistance(p) < 1e-6);
  // It is really tilted: its plane is not x = 0.
  assert.ok(Math.max(...ringCentre(tube).map((p) => Math.abs(p.x))) > 2.5);
});

test("the ring's tube stays well clear of the hatch axis on the approach side", () => {
  const station = build();
  const fromAxis = (p: THREE.Vector3) => Math.hypot(p.x, p.y - HATCH.centreY);
  let nearest = Infinity;
  for (const p of ringCentre(ringTube(station))) {
    if (p.z > 3.0) nearest = Math.min(nearest, fromAxis(p));
  }
  assert.ok(nearest >= 2.4, `tube centre ${nearest.toFixed(2)} from the axis`);
  // Its surface stays out of the hatch corridor (1.2 wide) with room to spare.
  assert.ok(nearest - RING.tube > 1.2 + 0.6, `tube surface ${(nearest - RING.tube).toFixed(2)}`);
});

test("the ring passes through no hallway, module or solar wing", () => {
  const station = build();
  const tube = ringTube(station);
  const { radius, tube: r } = (tube.geometry as THREE.TorusGeometry).parameters;
  const others = [
    ...named(station.group, "hallway-tube"),
    ...meshesOf(station.moduleAnchors.planner),
    ...meshesOf(station.moduleAnchors.finance),
    ...named(station.group, "solar-panel"),
  ];
  assert.equal(named(station.group, "hallway-tube").length, 2);
  assert.equal(named(station.group, "solar-panel").length, 4);
  const toLocal = new THREE.Matrix4();
  const found = new Set<string>();
  for (const t of [0, 13, 31, 47]) {
    station.update(t); // the wings tilt slowly
    station.group.updateMatrixWorld(true);
    toLocal.copy(tube.matrixWorld).invert();
    for (const mesh of others) {
      for (const p of surfacePoints(mesh, 0.3)) {
        const q = p.applyMatrix4(toLocal);
        const d = Math.hypot(Math.hypot(q.x, q.y) - radius, q.z) - r;
        if (d < 0.05) found.add(mesh.name || mesh.parent?.name || "unnamed");
      }
    }
  }
  assert.deepEqual([...found], []);
});

test("nothing outside sits in a camera keep-out zone, except the named parts that must", () => {
  const station = build();
  const found = new Set<string>();
  const exempt = new Set<string>();
  for (const t of [0, 20, 40]) {
    station.update(t);
    station.group.updateMatrixWorld(true);
    for (const mesh of meshesOf(station.group)) {
      const why = exemptionOf(mesh);
      if (why) {
        exempt.add(why);
        continue;
      }
      const box = new THREE.Box3().setFromObject(mesh);
      const zones = STATION_KEEP_OUT.filter((z) => z.box.intersectsBox(box));
      if (!zones.length) continue;
      // The box is only a first look: a curved or tilted part's box is much bigger than it.
      for (const tri of trianglesOf(mesh)) {
        const hit = zones.find((z) => z.box.intersectsTriangle(tri));
        if (hit) {
          found.add(`${mesh.name || "unnamed"} in ${hit.name}`);
          break;
        }
      }
    }
  }
  assert.deepEqual([...found], []);
  // Only the hatch, the hub's own shell and the hallways' first stretch may be there.
  assert.deepEqual([...exempt].sort(), ["hallway start", "hatch assembly", "hub shell"]);
  assert.equal(exemptionOf(station.door.group), "hatch assembly");
});

test("the two modules are still the station's labelled, clickable parts", () => {
  const station = build();
  assert.equal(station.pickables.length, 2);
  for (const id of ["planner", "finance"] as const) {
    const m = station.moduleAnchors[id];
    assert.equal(m.parent, station.group);
    m.traverse((o) => assert.equal(o.userData.buildingId, id));
    assert.ok(station.pickables.includes(m));
  }
  assert.deepEqual(station.anchors.planner.toArray(), [-10.5, 3.2, 0]);
  assert.deepEqual(station.anchors.finance.toArray(), [10.5, 4.0, 0]);
});

/** Meshes before this task: 63 (stub kit, no blinkers). About 40 percent more at most. */
/**
 * Task 5's armoured Vault replaced 13 meshes with about 54 (its plates, door, ribs and
 * hologram). The Vault's dock port (one armour sleeve with its end and saddles, a collar, an iris) added 3.
 */
const MESH_BUDGET = 138;

test("the station stays within its mesh budget", () => {
  const count = meshesOf(build().group).length;
  assert.ok(count <= MESH_BUDGET, `${count} meshes`);
});

/** The station's new holographic materials (tagged userData.holo). */
const holoMaterials = (root: THREE.Object3D) => {
  const out = new Set<THREE.MeshStandardMaterial>();
  for (const m of meshesOf(root)) {
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.userData.holo) out.add(mat);
  }
  return [...out];
};

const withExterior = <T>(values: Partial<typeof LOOK.station.exterior>, run: () => T): T => {
  const ex = LOOK.station.exterior as unknown as Record<string, unknown>;
  const usual = { ...ex };
  Object.assign(ex, values);
  try {
    return run();
  } finally {
    Object.assign(ex, usual);
  }
};

test("turning the holographic glow off darkens every new light", () => {
  const lit = holoMaterials(build().group);
  assert.ok(lit.length >= 3, `${lit.length} holographic materials`);
  for (const m of lit) assert.ok(m.isMeshStandardMaterial && m.emissiveIntensity > 0);
  withExterior({ holoGlow: 0 }, () => {
    const station = build();
    for (const t of [0, 2.5, 9]) {
      station.update(t);
      for (const m of holoMaterials(station.group)) assert.equal(m.emissiveIntensity, 0);
    }
  });
});

test("the light strips are there, can be turned off, and their highlights travel", () => {
  const station = build();
  const strips = meshesOf(station.group).filter((m) => m.name.startsWith("light-strip"));
  assert.ok(strips.length >= 4, `${strips.length} strips`);
  const map = (strips[0]!.material as THREE.MeshStandardMaterial).emissiveMap!;
  assert.ok(map, "a strip's glow comes from a moving map");
  station.update(1);
  const a = map.offset.clone();
  station.update(4);
  assert.ok(map.offset.distanceTo(a) > 1e-3, "the highlights move");
  withExterior({ lightStrips: false }, () => {
    const off = meshesOf(build().group).filter((m) => m.name.startsWith("light-strip"));
    assert.equal(off.length, 0);
  });
});

test("one or two antenna masts with dishes stand on the ring without passing through it", () => {
  const station = build();
  const masts = named(station.group, "antenna-mast");
  const dishes = named(station.group, "antenna-dish");
  assert.ok(masts.length >= 1 && masts.length <= 2, `${masts.length} masts`);
  assert.equal(dishes.length, masts.length);
  const tube = ringTube(station);
  const toLocal = tube.matrixWorld.clone().invert();
  const { radius, tube: r } = (tube.geometry as THREE.TorusGeometry).parameters;
  const clearance = (mesh: THREE.Mesh) =>
    Math.min(
      ...surfacePoints(mesh, 0.1).map((p) => {
        const q = p.applyMatrix4(toLocal);
        return Math.hypot(Math.hypot(q.x, q.y) - radius, q.z) - r;
      }),
    );
  // A mast's foot is set into the tube's skin, no deeper.
  for (const mast of masts) assert.ok(clearance(mast) > -0.05, "a mast runs into the tube");
  for (const dish of dishes) assert.ok(clearance(dish) > 0.2, "a dish touches the tube");
});
