// Solid triangles of what a scene group shows, in deck coordinates, and how near a spot comes
// to them: shared by the layout and robot path clearance tests.
import * as THREE from "three";

import { solidOf } from "./collide.ts";
import { shown } from "./growthStub.ts";

/** A piece's horizontal footprint: its triangles, each with its height range. */
export type Tri = { t: THREE.Triangle; lo: number; hi: number };
const flat = new THREE.Triangle();
const probe = new THREE.Vector3();
const nearest = new THREE.Vector3();
/** Horizontal distance from (x, z) to a triangle (flattened), when its height range touches [y0, y1]. */
export function gap(tri: Tri, x: number, z: number, y0: number, y1: number): number {
  if (tri.hi < y0 || tri.lo > y1) return Infinity;
  flat.a.set(tri.t.a.x, 0, tri.t.a.z);
  flat.b.set(tri.t.b.x, 0, tri.t.b.z);
  flat.c.set(tri.t.c.x, 0, tri.t.c.z);
  probe.set(x, 0, z);
  flat.closestPointToPoint(probe, nearest);
  return nearest.distanceTo(probe);
}

/** Solid triangles of what is shown under `roots`, in deck coordinates (undoing the growth scale). */
export function trianglesOf(roots: THREE.Object3D[], scale: number): Tri[] {
  const out: Tri[] = [];
  for (const root of roots) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !shown(mesh)) return;
      if ((mesh.material as THREE.Material).blending === THREE.AdditiveBlending) return; // light
      for (const { t } of solidOf(mesh).triangles) {
        const q = new THREE.Triangle(
          t.a.clone().divideScalar(scale),
          t.b.clone().divideScalar(scale),
          t.c.clone().divideScalar(scale),
        );
        out.push({ t: q, lo: Math.min(q.a.y, q.b.y, q.c.y), hi: Math.max(q.a.y, q.b.y, q.c.y) });
      }
    });
  }
  return out;
}
