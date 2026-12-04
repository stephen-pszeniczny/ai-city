// The data rocket docking at the Vault: it reaches VAULT_DOCK, in front of the dock port's mouth, at its flight
// speed, and slides nose first along the port's axis into the sleeve, slowing smoothly to a stop with its tail well
// inside the mouth. Its engine is cut as the slide begins and its halo and glow fade to nothing; it glows once, early.
// An iris then closes the mouth behind it, and only then is the rocket left undrawn, so it never vanishes in open
// space. Pure (three.js maths only), shared by Traffic.tsx and the tests.
import * as THREE from "three";

import { LOOK } from "../look.ts";
import { VAULT_DOCK, VAULT_PORT } from "../stationKeepOut.ts";
import { ease } from "./flightEase.ts";
import { smooth01 } from "./rocketPose.ts";
import { pointAt, type TrafficPath } from "./trafficPaths.ts";

const D = LOOK.traffic.vaultDock;
const a = new THREE.Vector3();
const b = new THREE.Vector3();

export type DockOut = {
  /** The rocket's centre and unit nose direction. */
  p: THREE.Vector3;
  h: THREE.Vector3;
  /** How much brighter than usual its glow is (0 to 1): one swell early in the slide. */
  boost: number;
  /** How much of its halo and glow is left (1 to 0 over the slide). */
  fade: number;
  /** How far the iris is closed (0 open, 1 shut). */
  iris: number;
  /** The engine is lit only until the slide begins. */
  burning: boolean;
  /** False once the iris is shut behind the rocket. */
  drawn: boolean;
};

/** The rocket's speed at the end of its flight (units a second), from the path and the pose's own easing. Allocates nothing. */
export function arrivalSpeed(path: TrafficPath): number {
  const life = path.seconds - LOOK.traffic.holdSec;
  const d = 0.002;
  pointAt(path, ease(1), a);
  pointAt(path, ease(1 - d), b);
  return a.sub(b).length() / (d * life);
}

/** The iris during the flight's last seconds: shut until `irisLead` seconds from the end, open on arrival. */
export const irisApproach = (secondsLeft: number): number => smooth01(secondsLeft / D.irisLead);

/** The pose `age` seconds after the rocket reached VAULT_DOCK at speed `v0`, for a rocket of length `L`. Allocates nothing. */
export function dockPose(age: number, L: number, v0: number, out: DockOut): DockOut {
  // From the dock point (nose `standoff` short of the mouth) until the tail is `tailMargin` inside it.
  const travel = L + D.standoff + D.tailMargin;
  const T = THREE.MathUtils.clamp((2 * travel) / Math.max(v0, 0.05), D.slideMin, D.slideMax);
  const v = Math.min(v0, (3 * travel) / T); // keeps the slide from ever backing up
  const t = age <= 0 ? 0 : age >= T ? 1 : age / T;
  // Cubic Hermite from rest at the dock point carrying speed v, to rest at the end.
  const s = (t * t * t - 2 * t * t + t) * v * T + (-2 * t * t * t + 3 * t * t) * travel;
  out.h.copy(VAULT_PORT.axis);
  out.p.copy(VAULT_DOCK).addScaledVector(VAULT_PORT.axis, s);
  const g = THREE.MathUtils.clamp(age / (0.6 * T), 0, 1);
  const sw = Math.sin(Math.PI * g);
  out.boost = sw * sw;
  out.fade = 1 - smooth01(t);
  out.iris = age < T ? 0 : smooth01((age - T) / D.irisSec);
  out.burning = age <= 0;
  out.drawn = age < T + D.irisSec;
  return out;
}
