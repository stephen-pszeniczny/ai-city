// Measures how smooth a camera flight is, by finite differences over samples. Run by tests, not the app.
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

/** Samples `sample(t)` at `fps` per second over `duration` seconds. Non-finite samples are skipped. */
export function pathMetrics(sample: (t: number) => Pose, duration: number, fps = 60): PathMetrics {
  if (!Number.isFinite(duration) || duration <= 0) return zeros(0);
  if (!Number.isFinite(fps) || fps <= 0) return zeros(duration);
  const out = zeros(duration);
  const steps = Math.round(duration * fps);
  let prevPos: THREE.Vector3 | null = null;
  let prevDir: THREE.Vector3 | null = null;
  let prevSpeed: number | null = null;
  let prevTurn: number | null = null;
  for (let i = 0; i <= steps; i++) {
    const p = sample(Math.min(i / fps, duration));
    const dir = p.target.clone().sub(p.position);
    if (!finite(p.position) || !finite(dir)) {
      // A bad sample breaks the chain: nothing is compared across the gap.
      prevPos = prevDir = null;
      prevSpeed = prevTurn = null;
      continue;
    }
    if (prevPos) {
      const speed = p.position.distanceTo(prevPos) * fps;
      out.maxSpeed = Math.max(out.maxSpeed, speed);
      if (speed < STOP_SPEED) out.stopSeconds += 1 / fps;
      if (prevSpeed !== null)
        out.maxSpeedChange = Math.max(out.maxSpeedChange, Math.abs(speed - prevSpeed) * fps);
      prevSpeed = speed;
    }
    if (prevDir && prevDir.lengthSq() > 0 && dir.lengthSq() > 0) {
      const turn = prevDir.angleTo(dir) * fps;
      out.maxTurnRate = Math.max(out.maxTurnRate, turn);
      if (prevTurn !== null)
        out.maxTurnRateChange = Math.max(out.maxTurnRateChange, Math.abs(turn - prevTurn) * fps);
      prevTurn = turn;
    } else prevTurn = null;
    prevPos = p.position.clone();
    prevDir = dir;
  }
  return out;
}
