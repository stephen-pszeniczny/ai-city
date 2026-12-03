// A coarse model of the station's solid parts, for keeping rockets off them: the hub, the
// ring's tube, its pylons and antenna masts on the axis, the modules with their hallways,
// and the solar wings. Pure (three.js maths only). Station coordinates: hub at the origin.
import * as THREE from "three";

import { ringTubeDistance } from "../../interior/stationLayout.ts";

const HUB_RADIUS = 2.0;
/** The ring's pylons and antennas stand on the y axis: [from y, to y, radius]. */
const MASTS: [number, number, number][] = [
  [2.9, 8.9, 0.25],
  [-8.5, -2.9, 0.25],
];
/** The hallways (slim) and modules (fat), cylinders along x either side of the hub. */
const HALLWAY = { from: 0, to: 6.5, radius: 0.95 };
const MODULE = { from: 6.5, to: 15, radius: 2.3 };
/** The solar wings at both ends: the panels turn about x, so one box holds every pose. */
const WINGS = { x0: 15.5, x1: 18.9, halfY: 5.6, halfZ: 12.6 };
const box = new THREE.Box3();

/** Distance from p to the nearest solid part of the station (0 or less is touching). */
export function stationGap(p: THREE.Vector3): number {
  let gap = p.length() - HUB_RADIUS;
  gap = Math.min(gap, ringTubeDistance(p));
  for (const [y0, y1, r] of MASTS) {
    gap = Math.min(gap, Math.hypot(p.x, p.y - THREE.MathUtils.clamp(p.y, y0, y1), p.z) - r);
  }
  for (const part of [HALLWAY, MODULE]) {
    const x = THREE.MathUtils.clamp(Math.abs(p.x), part.from, part.to);
    gap = Math.min(gap, Math.hypot(Math.abs(p.x) - x, p.y, p.z) - part.radius);
  }
  for (const s of [-1, 1]) {
    box.min.set(Math.min(s * WINGS.x0, s * WINGS.x1), -WINGS.halfY, -WINGS.halfZ);
    box.max.set(Math.max(s * WINGS.x0, s * WINGS.x1), WINGS.halfY, WINGS.halfZ);
    gap = Math.min(gap, box.distanceToPoint(p));
  }
  return gap;
}
