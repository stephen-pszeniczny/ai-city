// The chair back follows the robot's lean: it hinges at the cushion's rear edge and tilts so the
// robot's body never passes through it. Plain numbers apart from the
// component so tests can check the clearance. Work units, robot-local, +z toward the desk.
import { LOOK } from "../belt/look.ts";
import { BODY_R } from "./deskSize.ts";
import { BODY_AXIS, BODY_PIVOT_Y, ROBOT } from "./robotPoses.ts";

/** The cushion's radius (its top). */
export const CUSHION_R = 0.3;

/** The back panel (a box) and where it hinges. */
export const CHAIR_BACK = {
  width: 0.46,
  height: 0.22,
  thickness: 0.05,
  /** The hinge: the cushion's rear edge (height, and how far behind the seat's centre at rest). */
  hingeY: ROBOT.seatY + 0.02,
  restZ: -(CUSHION_R + 0.01),
  /** The panel's lowest edge above the hinge. */
  panelStart: 0.03,
} as const;

/** The back never tilts more than this (radians). */
export const MAX_BACK_TILT = 0.35;

/** The body's gentle bob and its highest hop (cheering). */
export const BODY_BOB = 0.012;
export const BODY_HOP = 0.2;

/** The back panel's rotation about its hinge (radians, negative = tilted back). */
export function chairBackTilt(lean: number): number {
  if (!(lean < 0)) return 0;
  return Math.max(-MAX_BACK_TILT, lean * LOOK.interiors.chair.backFollow);
}

/** Signed distance from a point (y, z) to the back panel; negative inside. */
function panelDistance(py: number, pz: number, tilt: number, hingeZ: number): number {
  const { hingeY, panelStart, height, thickness } = CHAIR_BACK;
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  const dy = py - hingeY;
  const dz = pz - hingeZ;
  // Into the panel's own frame (undo the tilt about the hinge).
  const ly = dy * c + dz * s;
  const lz = -dy * s + dz * c;
  const qy = Math.abs(ly - (panelStart + height / 2)) - height / 2;
  const qz = Math.abs(lz) - thickness / 2;
  return Math.hypot(Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qy, qz), 0);
}

/**
 * The smallest gap (metres) between the robot's body capsule and the back panel at this lean,
 * the body lifted `lift` (bob or hop). Negative means the body passes through the back.
 * `tilt` defaults to what the chair does for this lean; pass 0 for a fixed back.
 */
export function backClearance(lean: number, lift = 0, tilt = chairBackTilt(lean)): number {
  const hingeZ = CHAIR_BACK.restZ;
  const c = Math.cos(lean);
  const s = Math.sin(lean);
  // The capsule axis is a segment; the distance to a convex panel is convex along it.
  const f = (t: number) => {
    // The body leans about the hips: a point `r` above the pivot swings back by r * sin(lean).
    const r = BODY_AXIS.low + (BODY_AXIS.high - BODY_AXIS.low) * t - BODY_PIVOT_Y;
    return panelDistance(BODY_PIVOT_Y + r * c + lift, r * s, tilt, hingeZ);
  };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 50; i++) {
    const a = lo + (hi - lo) / 3;
    const b = hi - (hi - lo) / 3;
    if (f(a) < f(b)) hi = b;
    else lo = a;
  }
  return f((lo + hi) / 2) - BODY_R;
}
