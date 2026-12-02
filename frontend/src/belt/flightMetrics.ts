// Measures how smooth a camera flight is, by finite differences over samples. Used by the
// tests, and by the station routes to check each planned leg before it's flown.
import * as THREE from "three";

import type { Pose } from "./flightPath";

export type PathMetrics = {
  duration: number;
  /** Fastest the camera moves, units per second. */
  maxSpeed: number;
  /** Hardest push or brake, units per second squared. */
  maxSpeedChange: number;
  /** Fastest the look direction turns, radians per second. */
  maxTurnRate: number;
  /** Hardest start or stop of a turn, radians per second squared. */
  maxTurnRateChange: number;
  /** Total time with the camera moving slower than STOP_SPEED. */
  stopSeconds: number;
};

const STOP_SPEED = 0.05;

const zeros = (duration: number): PathMetrics => ({
  duration,
  maxSpeed: 0,
  maxSpeedChange: 0,
  maxTurnRate: 0,
  maxTurnRateChange: 0,
  stopSeconds: 0,
});

const finite = (v: THREE.Vector3) => Number.isFinite(v.x + v.y + v.z);

/**
 * Samples `sample(t)` at `fps` per second over `duration` seconds, or only over
 * the `window` of route time from `from` to `to` (clipped to the route; an empty
 * or inverted window gives zeros). Non-finite samples are skipped.
 */
export function pathMetrics(
  sample: (t: number) => Pose,
  duration: number,
  fps = 60,
  window?: { from: number; to: number },
): PathMetrics {
  if (!Number.isFinite(duration) || duration <= 0) return zeros(0);
  if (!Number.isFinite(fps) || fps <= 0) return zeros(duration);
  const from = window ? Math.max(0, window.from) : 0;
  const to = window ? Math.min(duration, window.to) : duration;
  if (!(to > from)) return zeros(0); // also catches NaN
  const out = zeros(to - from);
  const steps = Math.round((to - from) * fps);
  let prevT = from;
  let prevPos: THREE.Vector3 | null = null;
  let prevDir: THREE.Vector3 | null = null;
  // Each rate is measured over one step and belongs to that step's middle, so a
  // change between two rates is divided by the time between their middles.
  let prevSpeed: { value: number; dt: number } | null = null;
  let prevTurn: { value: number; dt: number } | null = null;
  for (let i = 0; i <= steps; i++) {
    // The last step can be shorter than a frame when the duration isn't a whole number of frames.
    const t = Math.min(from + i / fps, to);
    const dt = t - prevT;
    if (i > 0 && dt <= 1e-9) continue;
    const p = sample(t);
    const dir = p.target.clone().sub(p.position);
    if (!finite(p.position) || !finite(dir)) {
      // A bad sample breaks the chain: nothing is compared across the gap.
      prevPos = prevDir = null;
      prevSpeed = prevTurn = null;
      prevT = t;
      continue;
    }
    if (prevPos) {
      const speed = p.position.distanceTo(prevPos) / dt;
      out.maxSpeed = Math.max(out.maxSpeed, speed);
      if (speed < STOP_SPEED) out.stopSeconds += dt;
      if (prevSpeed !== null)
        out.maxSpeedChange = Math.max(
          out.maxSpeedChange,
          Math.abs(speed - prevSpeed.value) / ((dt + prevSpeed.dt) / 2),
        );
      prevSpeed = { value: speed, dt };
    }
    if (prevDir && prevDir.lengthSq() > 0 && dir.lengthSq() > 0) {
      const turn = prevDir.angleTo(dir) / dt;
      out.maxTurnRate = Math.max(out.maxTurnRate, turn);
      if (prevTurn !== null)
        out.maxTurnRateChange = Math.max(
          out.maxTurnRateChange,
          Math.abs(turn - prevTurn.value) / ((dt + prevTurn.dt) / 2),
        );
      prevTurn = { value: turn, dt };
    } else prevTurn = null;
    prevPos = p.position.clone();
    prevDir = dir;
    prevT = t;
  }
  return out;
}
