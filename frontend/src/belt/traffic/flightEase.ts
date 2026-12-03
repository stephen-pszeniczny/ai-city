// How a flight's position moves along its path: slow at the ends, steady between. Pure.
import { LOOK } from "../look.ts";

/** Position along a flight (0 to 1) from time along it (0 to 1). */
export const ease = (u: number): number =>
  u - (LOOK.traffic.easeEnds * Math.sin(2 * Math.PI * u)) / (2 * Math.PI);
