// Where the distant planets and the second galaxy sit in the far sky. Pure: no drawing,
// so it can be tested. Three small worlds are placed in the part of the sky the home view
// looks at (so they are seen without orbiting); the galaxy sits well away from them.
import * as THREE from "three";

import { mulberry32 } from "../../interior/robotBrain.ts";
import { EARTH_POS, MOON_DIR, SUN_DIR } from "./skyDirections.ts";

export type SkyBody = {
  kind: "desert" | "ringed-gas" | "ice-moon" | "galaxy";
  dir: THREE.Vector3;
  /** Apparent width in radians. */
  angularSize: number;
  /** Tilt of the ring or spiral disc, radians. */
  tilt: number;
};

const MIN_SUN = 25;
const MIN_EARTH = 20;
const MIN_OTHER = 12;
const TRIES = 400;
const rad = (d: number) => (d * Math.PI) / 180;

/** The belt camera's home view: looking from (0, 22, 78) at the origin. */
const HOME_FORWARD = new THREE.Vector3(0, -22, -78).normalize();
const HOME_RIGHT = new THREE.Vector3(1, 0, 0);
const HOME_UP = HOME_RIGHT.clone().cross(HOME_FORWARD).normalize();

const EARTH_DIR = EARTH_POS.clone().normalize();

type Spec = { kind: SkyBody["kind"]; size: [number, number]; inView: boolean };
const SPECS: Spec[] = [
  { kind: "ringed-gas", size: [0.045, 0.058], inView: true },
  { kind: "desert", size: [0.028, 0.04], inView: true },
  { kind: "ice-moon", size: [0.016, 0.024], inView: true },
  { kind: "galaxy", size: [0.17, 0.23], inView: false },
];

export function skyBodies(seed: number): SkyBody[] {
  const rng = mulberry32(seed);
  const placed: SkyBody[] = [];
  const farEnough = (d: THREE.Vector3): boolean =>
    d.angleTo(SUN_DIR) > rad(MIN_SUN + 1) &&
    d.angleTo(EARTH_DIR) > rad(MIN_EARTH + 1) &&
    d.angleTo(MOON_DIR) > rad(MIN_OTHER + 1) &&
    placed.every((b) => b.dir.angleTo(d) > rad(MIN_OTHER + 0.3));

  const inFrustum = (yawDeg: number, pitchDeg: number): THREE.Vector3 =>
    HOME_FORWARD.clone()
      .addScaledVector(HOME_RIGHT, Math.tan(rad(yawDeg)))
      .addScaledVector(HOME_UP, Math.tan(rad(pitchDeg)))
      .normalize();

  const candidate = (inView: boolean): THREE.Vector3 => {
    if (inView) return inFrustum(-27 + rng() * 54, 3 + rng() * 12); // kept off the frustum's edges
    // The galaxy: beside the home view, so it drifts into sight as the sky turns.
    return inFrustum(34 + rng() * 40, -2 + rng() * 22);
  };

  for (const spec of SPECS) {
    let dir: THREE.Vector3 | null = null;
    for (let i = 0; i < TRIES && !dir; i++) {
      const c = candidate(spec.inView);
      if (farEnough(c)) dir = c;
    }
    // Deterministic fallback so the call never fails: sweep a fixed grid.
    for (let yaw = -27; yaw <= 27 && !dir; yaw++) {
      for (let pitch = -3; pitch <= 17 && !dir; pitch++) {
        const c = spec.inView
          ? inFrustum(yaw, pitch)
          : new THREE.Vector3(Math.cos(rad(yaw * 13)), 0.2, Math.sin(rad(yaw * 13))).normalize();
        if (farEnough(c)) dir = c;
      }
    }
    if (!dir) throw new Error(`skyBodies: no free spot for ${spec.kind}`);
    const [lo, hi] = spec.size;
    placed.push({
      kind: spec.kind,
      dir,
      angularSize: lo + rng() * (hi - lo),
      tilt: (spec.kind === "ringed-gas" ? 0.25 : 0) + rng() * 0.6,
    });
  }
  return placed;
}
