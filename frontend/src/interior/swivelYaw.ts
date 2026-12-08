// Which way the robot's chair (and, while seated, the robot) is turned. Its own actions turn it
// (a spin, a wave to the camera, a turn toward the gadget); while it is about to get up, is off
// the chair or is putting its hands back on the keys, the chair turns back to face the desk, the
// short way round, at a steady rate, so nothing ever snaps. Plain maths so tests can check it.
import * as THREE from "three";

import type { RobotAction } from "./robotBrain.ts";

const TAU = Math.PI * 2;
/** How fast the chair turns back to the desk (radians a second): half a turn in about 0.5 s. */
export const SWIVEL_RATE = 6;

const ease = (x: number) => x * x * (3 - 2 * x);
const ramp = (p: number, a: number, b: number) => ease(Math.min(1, Math.max(0, (p - a) / (b - a))));
const window01 = (p: number, a: number, b: number, w: number) =>
  Math.min(ramp(p, a, a + w), 1 - ramp(p, b - w, b));

/** The turn an action makes at progress `p` (0 to 1); the cheer's turn to the camera is separate. */
export function actionYaw(action: RobotAction, p: number): number {
  if (action === "spin") return ease(p) * TAU;
  if (action === "wave") return window01(p, 0, 1, 0.22) * 2.3;
  if (action === "gadget") return window01(p, 0, 1, 0.25) * 0.55;
  return 0;
}

/** One per robot: the chair's turn so far (not wrapped), and whether it is easing on its own. */
export type SwivelState = { yaw: number; easing: boolean };
export const newSwivel = (): SwivelState => ({ yaw: 0, easing: false });

/**
 * The chair's turn this frame. `actionTurn` is what the robot's action wants; `away` is true while
 * it is off the chair; `handWeight` above 0 means it is about to get up or just sat down. Then the
 * chair heads for the desk at SWIVEL_RATE, and afterwards it catches up with the action the same
 * way before following it directly again.
 */
export function swivelYaw(
  s: SwivelState,
  actionTurn: number,
  away: boolean,
  handWeight: number,
  dt: number,
): number {
  const hold = away || handWeight > 0;
  const want = hold ? 0 : actionTurn;
  // The same direction, the nearest way round from where it is now.
  const target = want + TAU * Math.round((s.yaw - want) / TAU);
  if (!hold && !s.easing) {
    s.yaw = target;
    return s.yaw;
  }
  s.easing = true;
  const step = SWIVEL_RATE * Math.min(Math.max(dt, 0), 0.1);
  s.yaw += Math.min(step, Math.max(-step, target - s.yaw));
  if (!hold && Math.abs(target - s.yaw) < 1e-3) s.easing = false;
  return s.yaw;
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Off the chair, the robot hangs from the chair's swivel, so its spot and turn are written in the
 * swivel's frame: `away` (the chair's frame, as RobotAway gives it) turned back by the chair's own
 * turn, lifted by `hover`. Then the robot stays on its path however the chair is turned.
 * Writes the position into `out` and returns the turn.
 */
export function awayInSwivel(
  position: THREE.Vector3,
  yaw: number,
  chairYaw: number,
  hover: number,
  out: THREE.Vector3,
): number {
  out.copy(position).applyAxisAngle(UP, -chairYaw);
  out.y += hover;
  return yaw - chairYaw;
}
