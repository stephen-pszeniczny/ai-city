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

/** The body capsule's axis, robot-local: the centre of its rounded bottom and of its head. */
export const BODY_AXIS = { low: 0.76, high: 1.06 } as const;
/** The body leans about the hips (robot-local height), a little above the seat, not the floor. */
export const BODY_PIVOT_Y = 0.6;
/** The body's lean about x (radians, negative = back): rest, stretch, read, and the cheer's swing. */
export const LEAN = { rest: 0.06, stretch: -0.22, read: 0.14, cheerSwing: 0.18 } as const;
/** The lean at the top of a cheer. */
export const LEAN_CHEER_PEAK = LEAN.rest - LEAN.cheerSwing;
