// What the asteroid's desk camera sees, as pure numbers: its lens, where the robot, the desk
// and the main screen land in the picture, and whether something between the camera and them
// would hide them. The launch pads are placed against this (surfaceLayout tests) and a
// rocket's take-off is kept out of the way of it (trafficPaths). Pure (three.js maths only).
//
// Screen places are in view heights, like cargoRoute.ts: (0, 0) is the middle, y goes up and
// the top edge is 0.5. The lens is a fixed vertical angle, so a place keeps its y and x at
// every window shape; only how far out the sides are (aspect / 2) changes.
import * as THREE from "three";

import { DESK_SPOT, workToDeck } from "../../interior/workspace.ts";

/** The desk camera's vertical field of view (degrees): FOV.inside in CameraRig.tsx. */
export const DESK_FOV = 55;
/** Window shapes the desk view is checked at: 16:10, 16:9 and 21:9. */
export const DESK_ASPECTS = [16 / 10, 16 / 9, 21 / 9] as const;

export type Rect = { x0: number; x1: number; y0: number; y1: number };

/**
 * Boxes round the things the desk view is about, in workspace coordinates (before
 * WORK_SCALE; x right, z toward the screen, origin at the robot's seat, desk top y = 0.75).
 * Generous: the robot with its chair and arms, the curved desk with the two side monitors,
 * and the main screen with its stand.
 */
export const DESK_SUBJECTS = {
  robot: { min: [-0.55, 0, -0.6], max: [0.55, 1.9, 0.5] },
  desk: { min: [-1.3, 0, -0.1], max: [1.3, 1.55, 1.15] },
  screen: { min: [-0.66, 0.75, 0.85], max: [0.66, 1.78, 1.05] },
} as const;
export type Subject = keyof typeof DESK_SUBJECTS;

const lens = new THREE.PerspectiveCamera(DESK_FOV, 1, 0.1, 100);
lens.position.copy(DESK_SPOT.camera);
lens.lookAt(DESK_SPOT.screen);
lens.updateMatrixWorld(true);
const scratch = new THREE.Vector3();

/** A deck-coordinate point on the desk camera's picture, in view heights. */
export function viewPlace(p: { x: number; y: number; z: number }, out: [number, number]) {
  scratch.set(p.x, p.y, p.z).project(lens);
  // project() gives -1..1 across (x scaled by the aspect of 1), so half of it is view heights.
  out[0] = scratch.x / 2;
  out[1] = scratch.y / 2;
  return scratch.z < 1;
}

/** The smallest rectangle round the given deck-coordinate points, on the picture. */
export function rectOf(points: Iterable<{ x: number; y: number; z: number }>): Rect {
  const r: Rect = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  const q: [number, number] = [0, 0];
  for (const p of points) {
    viewPlace(p, q);
    r.x0 = Math.min(r.x0, q[0]);
    r.x1 = Math.max(r.x1, q[0]);
    r.y0 = Math.min(r.y0, q[1]);
    r.y1 = Math.max(r.y1, q[1]);
  }
  return r;
}

/** The eight corners of a box in workspace coordinates, as deck coordinates. */
function corners(b: { min: readonly number[]; max: readonly number[] }): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const x of [b.min[0]!, b.max[0]!])
    for (const y of [b.min[1]!, b.max[1]!])
      for (const z of [b.min[2]!, b.max[2]!]) out.push(workToDeck(new THREE.Vector3(x, y, z)));
  return out;
}

/** Where the robot, the desk and the main screen are on the desk view's picture. */
export const DESK_RECTS: Record<Subject, Rect> = {
  robot: rectOf(corners(DESK_SUBJECTS.robot)),
  desk: rectOf(corners(DESK_SUBJECTS.desk)),
  screen: rectOf(corners(DESK_SUBJECTS.screen)),
};

/** True when the rectangles overlap or come within `margin` of each other. */
export function near(a: Rect, b: Rect, margin = 0): boolean {
  return (
    a.x0 < b.x1 + margin && a.x1 > b.x0 - margin && a.y0 < b.y1 + margin && a.y1 > b.y0 - margin
  );
}

/** The rectangle of a vertical cylinder (deck coordinates): centre, radius, lowest and highest y. */
export function cylinderRect(cx: number, cz: number, r: number, y0: number, y1: number): Rect {
  const pts: { x: number; y: number; z: number }[] = [];
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    for (const y of [y0, y1]) pts.push({ x: cx + Math.cos(a) * r, y, z: cz + Math.sin(a) * r });
  }
  return rectOf(pts);
}

// ---------------------------------------------------------------- what could hide the desk

/** Points to keep in sight: each subject's corners and middle, deck coordinates. */
export const DESK_SIGHTS: THREE.Vector3[] = (Object.keys(DESK_SUBJECTS) as Subject[]).flatMap(
  (k) => {
    const c = corners(DESK_SUBJECTS[k]);
    const mid = new THREE.Vector3();
    for (const p of c) mid.add(p);
    return [...c, mid.divideScalar(c.length)];
  },
);

const seg = new THREE.Line3();
const nearest = new THREE.Vector3();
/**
 * True when a sphere of radius `reach` at `p` would stand between the camera at `cam` and any
 * point of the robot, the desk or the screen (all in the same space, `sights` already placed
 * there): it is within `reach` of a sight line.
 */
export function hidesDesk(
  cam: THREE.Vector3,
  sights: readonly THREE.Vector3[],
  p: THREE.Vector3,
  reach: number,
): boolean {
  for (const s of sights) {
    seg.set(cam, s);
    seg.closestPointToPoint(p, true, nearest);
    if (nearest.distanceTo(p) < reach) return true;
  }
  return false;
}

/** The desk view's frustum test for a point: inside the picture at this aspect (in view heights). */
export function inDeskPicture(p: { x: number; y: number; z: number }, aspect: number): boolean {
  const q: [number, number] = [0, 0];
  if (!viewPlace(p, q)) return false;
  return Math.abs(q[0]) <= aspect / 2 && Math.abs(q[1]) <= 0.5;
}
