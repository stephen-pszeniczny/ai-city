// Where the robot's hands and the things it reaches for stand, robot-local (work units, the robot
// at the origin facing +z). Plain numbers apart from the component so tests can check them against the desk.
import * as THREE from "three";

/** Robot-local layout, shared with the desk so hands land on the keys. */
export const ROBOT = {
  seatY: 0.5,
  /** Centre of the keyboard, robot-local. */
  keys: new THREE.Vector3(0, 0.78, 0.6),
  /** The mouse, to the right of the keyboard. */
  mouse: new THREE.Vector3(0.42, 0.77, 0.6),
  /** Where the robot's water glass stands on the desk. */
  glass: new THREE.Vector3(0.62, 0.75, 0.48),
  /** The desk gadget (front left of the desk). */
  gadget: new THREE.Vector3(-0.6, 0.85, 0.66),
} as const;

/** What the robot's hands reach for: where the keyboard, the mouse, its glass and the gadget stand. */
export type RobotPoses = {
  keys: THREE.Vector3;
  mouse: THREE.Vector3;
  glass: THREE.Vector3;
  gadget: THREE.Vector3;
};

/**
 * The station rooms' poses: the rounded control desk's top is at 0.78 and its inner edge 0.62 from
 * the chair, so the keyboard stands on a small shelf at the inner edge (the arms reach about 0.55
 * ahead), the trackpad to its right, the glass beyond them and the gadget front left.
 */
export const STATION_POSES: RobotPoses = {
  keys: new THREE.Vector3(0, 0.8, 0.64),
  mouse: new THREE.Vector3(0.48, 0.8, 0.6),
  glass: new THREE.Vector3(0.74, 0.78, 0.48),
  gadget: new THREE.Vector3(-0.56, 0.88, 0.68),
};

/** The robot's arms: right shoulder (the left is mirrored in x) and the two bone lengths. */
export const ARM = {
  shoulder: new THREE.Vector3(0.3, 0.97, 0.04),
  upper: 0.27,
  lower: 0.27,
} as const;

/** Where a hand ends up reaching for `target` from `shoulder`: the arm is only so long. */
export function reachedHand(shoulder: THREE.Vector3, target: THREE.Vector3): THREE.Vector3 {
  const dir = target.clone().sub(shoulder);
  const reach = Math.min(dir.length(), ARM.upper + ARM.lower - 0.001);
  return shoulder.clone().add(dir.setLength(reach));
}

const armDir = new THREE.Vector3();
const armBend = new THREE.Vector3();
/** Where `armPose` writes when the caller passes its own vectors (so a frame allocates nothing). */
export type ArmOut = { elbow: THREE.Vector3; hand: THREE.Vector3 };

/**
 * A two-bone arm's elbow and clamped hand for a hand target: the elbow bends outward (`side` -1
 * left, 1 right) and down, keeping the arm's length. The robot draws its arms with this, and tests
 * use it to see where the elbows go. With `out` it writes into those vectors (the target may be
 * `out.hand`) and returns `out`; without, it returns fresh ones.
 */
export function armPose(
  shoulder: THREE.Vector3,
  target: THREE.Vector3,
  side: number,
  out: ArmOut = { elbow: new THREE.Vector3(), hand: new THREE.Vector3() },
): ArmOut {
  const dir = armDir.subVectors(target, shoulder);
  const reach = Math.min(dir.length(), ARM.upper + ARM.lower - 0.001);
  dir.setLength(reach);
  out.hand.copy(shoulder).add(dir);
  const sag = Math.sqrt(Math.max(0, ARM.upper * ARM.upper - (reach / 2) * (reach / 2)));
  const bend = armBend.set(side * 0.6, -0.8, 0).normalize();
  bend.addScaledVector(dir, -bend.dot(dir) / dir.lengthSq()).normalize();
  out.elbow.copy(shoulder).addScaledVector(dir, 0.5).addScaledVector(bend, sag);
  return out;
}

/** Hands while hovering with the arms hanging at its sides (left, right), robot-local. */
export const HOVER_HANDS = [
  new THREE.Vector3(-0.33, 0.74, 0.1),
  new THREE.Vector3(0.33, 0.74, 0.1),
] as const;
/** Hands tucked in the lap, close to the body, for the waiting robot beside a wall. */
export const LAP_HANDS = [
  new THREE.Vector3(-0.12, 0.66, 0.24),
  new THREE.Vector3(0.12, 0.66, 0.24),
] as const;

/** The body capsule's axis, robot-local: the centre of its rounded bottom and of its head. */
export const BODY_AXIS = { low: 0.76, high: 1.06 } as const;
/** The body leans about the hips (robot-local height), a little above the seat, not the floor. */
export const BODY_PIVOT_Y = 0.6;
/** The body's lean about x (radians, negative = back): rest, stretch, read, and the cheer's swing. */
export const LEAN = { rest: 0.06, stretch: -0.22, read: 0.14, cheerSwing: 0.18 } as const;
/** The lean at the top of a cheer. */
export const LEAN_CHEER_PEAK = LEAN.rest - LEAN.cheerSwing;
