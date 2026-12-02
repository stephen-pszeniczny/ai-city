// Tests for the 3D surface features and landing pads: they fit their spot's footprint and
// height cap, stand on the real rock, are cleaned up by the kit, and scale with quality.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { DECK_Y, ROCK_SCALE } from "../src/belt/growth/deck.ts";
import { rockGround } from "../src/belt/growth/ground.ts";
import { LOOK } from "../src/belt/look.ts";
import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import { rockGeometry } from "../src/belt/space/rock.ts";
import { BIN_NUDGE, createSurfaceFeatures } from "../src/belt/surfaceFeatures.ts";
import { featureLayout, SIDE_Y, type FeatureSpot } from "../src/belt/surfaceLayout.ts";
import { stubKit } from "./growthStub.ts";

type Id = (typeof ASTEROIDS)[number]["id"];
const TOL = 0.02;
const rad = (d: number) => (d * Math.PI) / 180;

const grounds = new Map<Id, ReturnType<typeof rockGround>>();
function groundOf(id: Id) {
  let g = grounds.get(id);
  if (!g) {
    const i = ASTEROIDS.findIndex((a) => a.id === id);
    g = rockGround(rockGeometry(i * 3.7 + 1.3, ASTEROIDS[i]!.tint), ROCK_SCALE, DECK_Y);
    grounds.set(id, g);
  }
  return g;
}

const build = (id: Id) => {
  const { kit, kept } = stubKit();
  const fx = createSurfaceFeatures(id, kit, groundOf(id));
  return { ...fx, kit, kept };
};
const spotsOf = (id: Id): FeatureSpot[] => {
  const l = featureLayout(id);
  return [...l.features, l.pad];
};

/** Every vertex of every mesh under `root` (instances included), in world space. */
function worldPoints(root: THREE.Object3D, each: (p: THREE.Vector3) => void) {
  root.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  const m = new THREE.Matrix4();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const pos = o.geometry.attributes.position as THREE.BufferAttribute;
    const n = o instanceof THREE.InstancedMesh ? o.count : 1;
    for (let k = 0; k < n; k++) {
      if (o instanceof THREE.InstancedMesh) {
        o.getMatrixAt(k, m);
        m.premultiply(o.matrixWorld);
      } else m.copy(o.matrixWorld);
      for (let i = 0; i < pos.count; i++) each(p.fromBufferAttribute(pos, i).applyMatrix4(m));
    }
  });
}

test("every model fits its spot's footprint and height cap, and stands on the rock", () => {
  for (const { id } of ASTEROIDS) {
    const fx = build(id);
    const spots = spotsOf(id);
    assert.equal(fx.group.children.length, spots.length, id);
    spots.forEach((s, i) => {
      const placed = fx.group.children[i]!;
      const label = `${id} ${s.kind}`;
      for (const t of [0, 0.9, 2.3, 4.1, 7.7]) {
        fx.update(t);
        // Work in the spot's own frame: origin at its base, +y along the surface normal.
        const inv = placed.quaternion.clone().invert();
        let radius = 0;
        let top = -Infinity;
        let bottom = Infinity;
        worldPoints(placed, (w) => {
          const q = w.clone().sub(placed.position).applyQuaternion(inv);
          assert.ok(Number.isFinite(q.x + q.y + q.z), `${label}: NaN`);
          radius = Math.max(radius, Math.hypot(q.x, q.z));
          top = Math.max(top, q.y);
          bottom = Math.min(bottom, q.y);
        });
        assert.ok(radius <= s.size + TOL, `${label} t=${t}: radius ${radius} > ${s.size}`);
        assert.ok(top <= s.height + TOL, `${label} t=${t}: height ${top} > ${s.height}`);
        assert.ok(bottom >= -0.35, `${label}: sinks ${bottom}`);
        assert.ok(top > 0.04, `${label}: has no height`);
      }
      // The base sits on the rock.
      const ground = groundOf(id);
      const { x, z } = placed.position;
      if (s.onSide) {
        const reach = ground.radius(rad(s.angleDeg) + BIN_NUDGE, SIDE_Y);
        assert.ok(Math.abs(Math.hypot(x, z) - reach) <= 0.1, `${label}: off the flank`);
        assert.ok(Math.abs(placed.position.y - SIDE_Y) <= 0.1, `${label}: wrong height`);
      } else {
        assert.ok(Math.abs(placed.position.y - ground.top(x, z)) <= 0.1, `${label}: off the top`);
        assert.ok(
          Math.abs(Math.atan2(z, x) - rad(s.angleDeg)) < 1e-6 ||
            Math.abs(Math.hypot(x, z) - s.radialOffset) < 1e-6,
          `${label}: moved`,
        );
      }
      // Not secretly squeezed: the safety fit leaves a design nearly as built.
      assert.ok(placed.children[0]!.scale.x >= 0.8, `${label}: fit ${placed.children[0]!.scale.x}`);
    });
  }
});

test("features are off when disabled", () => {
  LOOK.asteroids.features.enabled = false;
  try {
    const { kit } = stubKit();
    const fx = createSurfaceFeatures("jobs", kit, groundOf("jobs"));
    assert.equal(fx.group.children.length, 0);
    fx.update(1);
  } finally {
    LOOK.asteroids.features.enabled = true;
  }
});

test("Balanced builds no more meshes and no more vertices than High", () => {
  const count = (id: Id) => {
    const fx = build(id);
    let meshes = 0;
    let verts = 0;
    fx.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        meshes++;
        verts += (o.geometry.attributes.position as THREE.BufferAttribute).count;
      }
    });
    return { meshes, verts };
  };
  let strictlyLess = 0;
  for (const { id } of ASTEROIDS) {
    LOOK.quality.level = "high";
    const high = count(id);
    LOOK.quality.level = "balanced";
    try {
      const lite = count(id);
      assert.ok(lite.meshes <= high.meshes, `${id}: ${lite.meshes} > ${high.meshes}`);
      assert.ok(lite.verts <= high.verts, `${id}: verts`);
      if (lite.verts < high.verts) strictlyLess++;
    } finally {
      LOOK.quality.level = "high";
    }
  }
  assert.ok(strictlyLess >= 4, `Balanced drops small parts on ${strictlyLess} asteroids only`);
});

test("every geometry and material is handed to the kit", () => {
  for (const { id } of ASTEROIDS) {
    const fx = build(id);
    let meshes = 0;
    fx.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes++;
      assert.ok(fx.kept.has(o.geometry), `${id}: a geometry is not kept`);
      for (const m of [o.material].flat())
        assert.ok(fx.kept.has(m), `${id}: a material is not kept`);
    });
    assert.ok(meshes > 0, id);
  }
});

test("update moves things, makes no objects, and reduced motion calms it", () => {
  const { kit } = stubKit();
  const fx = createSurfaceFeatures("library", kit, groundOf("library"));
  const snap = (t: number, motion?: number) => {
    fx.update(t, motion);
    const out: number[] = [];
    fx.group.traverse((o) => out.push(o.rotation.y, o.position.y, o.scale.x));
    return out;
  };
  const before = fx.group.children.length;
  const a = snap(1);
  const b = snap(3.3);
  assert.notDeepEqual(a, b, "something moves");
  assert.deepEqual(snap(3.3), b, "same time, same pose");
  const calm = snap(3.3, 0.3);
  assert.equal(fx.group.children.length, before);
  assert.ok(calm.every(Number.isFinite));
  LOOK.asteroids.features.motion = 0;
  try {
    assert.deepEqual(snap(1), snap(9), "motion 0 holds still");
  } finally {
    LOOK.asteroids.features.motion = 1;
  }
});

test("different asteroids build different models", () => {
  const sig = (id: Id) => {
    const fx = build(id);
    let v = 0;
    fx.group.traverse((o) => {
      if (o instanceof THREE.Mesh)
        v += (o.geometry.attributes.position as THREE.BufferAttribute).count;
    });
    return v;
  };
  const sigs = ASTEROIDS.map((a) => sig(a.id));
  assert.equal(new Set(sigs).size, 7, sigs.join());
});
