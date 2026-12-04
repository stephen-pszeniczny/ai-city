// A data rocket's pre-launch, in the bay's own frame (y up from the deck's base plane, z out through
// the mouth): it starts inside the hangar lying down, nose out, and rolls out on a trolley (low
// enough to clear the mouth, lifted over the cradle plate once its tail is out); an erector arm then
// raises it upright onto the launch spot, where the usual engine-lit hold begins. It is always at
// full scale. Pure (plain numbers), shared by Traffic.tsx and the tests.
import { LOOK } from "../look.ts";

const R = LOOK.traffic.dataRoll;

/** Seconds from the start of the pre-launch to the start of the hold. */
export const PRE_SEC = R.rollSec + R.erectSec;

/** The bay and the rocket, in the bay's frame. `lean` is the cradle axis's tilt from vertical toward the mouth. */
export type RollGeom = {
  /** How far the hangar runs back from the mouth plane, and the opening's height. */
  depth: number;
  mouthH: number;
  /** The launch spot (where the standing rocket's tail rests) and the cradle plate's top. */
  restY: number;
  restZ: number;
  plateTop: number;
  lean: number;
  length: number;
};

/** Where the tail is and which way the rocket points (a unit vector in the y-z plane), legs and scale. */
export type RollPoseOut = {
  tailY: number;
  tailZ: number;
  headY: number;
  headZ: number;
  /** Landing legs, 0 folded to 1 out. */
  deploy: number;
  scale: number;
};

const smooth = (x: number): number => {
  const k = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return k * k * (3 - 2 * k);
};

/** The pose `tau` seconds into the pre-launch (it stays at the final one after PRE_SEC). */
export function rollPose(tau: number, g: RollGeom, out: RollPoseOut): RollPoseOut {
  const roll = smooth(tau / R.rollSec);
  const e = smooth((tau - R.rollSec) / R.erectSec);
  const tail0 = -g.depth + 0.05; // the tail starts at the hangar's back wall
  const tailZ = tail0 + (g.restZ - tail0) * roll;
  const theta = e * (Math.PI / 2 - g.lean);
  const cosT = Math.cos(theta);
  const liftY = g.plateTop + R.reach + R.clear;
  let tailY: number;
  if (e <= 0) {
    // Rolling: low through the mouth, then lifted clear of the cradle plate once the tail is out.
    tailY = R.lowY + (liftY - R.lowY) * smooth((tailZ - R.riseFrom) / (R.riseTo - R.riseFrom));
  } else {
    // Erecting: the tail lowers onto the spot as the nose rises, always above the plate.
    const base = g.plateTop + R.reach * cosT + R.clear;
    const settle = smooth((e - 0.8) / 0.2);
    tailY = base + (g.restY - base) * settle;
  }
  out.tailY = tailY;
  out.tailZ = tailZ;
  out.headY = Math.sin(theta);
  out.headZ = cosT;
  out.deploy = smooth((e - 0.5) / 0.5);
  out.scale = 1;
  return out;
}

/**
 * How far the erector arm is raised (0 down, 1 up) `tau` seconds into the pre-launch: down while the
 * rocket rolls, up with the erect, held a moment while the rocket stands, then lowered within the hold.
 */
export function erectorRaise(tau: number): number {
  if (tau <= R.rollSec) return 0;
  if (tau < PRE_SEC) return smooth((tau - R.rollSec) / R.erectSec);
  const into = tau - PRE_SEC - R.liftHoldSec;
  return into <= 0 ? 1 : 1 - smooth(into / R.lowerSec);
}
