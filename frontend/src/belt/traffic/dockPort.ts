// The data rocket docking at the Vault: from VAULT_DOCK, in front of the dock port's mouth, it slides
// nose first along the port's axis into the sleeve and glows once as it goes. It is left undrawn only when its
// tail is inside the mouth (the sleeve's closed end is beyond its nose), so the hull hides it and it never
// vanishes in open space. Pure (three.js maths only), shared by Traffic.tsx and the tests.
import * as THREE from "three";

import { LOOK } from "../look.ts";
import { VAULT_DOCK, VAULT_PORT } from "../stationKeepOut.ts";
import { smooth01 } from "./rocketPose.ts";

const D = LOOK.traffic.vaultDock;

export type DockOut = {
  /** The rocket's centre and unit nose direction. */
  p: THREE.Vector3;
  h: THREE.Vector3;
  /** How much brighter than usual its glow is (0 to 1): one swell over the slide. */
  boost: number;
  /** False once it is wholly inside the sleeve. */
  drawn: boolean;
};

/** The pose `age` seconds after the rocket reached VAULT_DOCK, for a rocket of length `L`. Allocates nothing. */
export function dockPose(age: number, L: number, out: DockOut): DockOut {
  const k = age <= 0 ? 0 : age >= D.slideSec ? 1 : age / D.slideSec;
  // From the dock point (nose `standoff` short of the mouth) until the tail is `tailMargin` inside it.
  const travel = L + D.standoff + D.tailMargin;
  out.h.copy(VAULT_PORT.axis);
  out.p.copy(VAULT_DOCK).addScaledVector(VAULT_PORT.axis, smooth01(k) * travel);
  const s = Math.sin(Math.PI * k);
  out.boost = s * s;
  out.drawn = age < D.slideSec;
  return out;
}
