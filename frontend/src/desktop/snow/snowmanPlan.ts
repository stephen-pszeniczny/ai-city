// The snowman scene as pure rules: when it starts, the timeline, where it stands, how it
// breaks up. The component only draws what these say.
import { LOOK } from "../../belt/look.ts";

export type SnowmanPhase =
  | "push"
  | "pause"
  | "back"
  | "roll"
  | "lift"
  | "settle"
  | "face"
  | "flyOff"
  | "stand"
  | "wobble"
  | "tip"
  | "spread"
  | "merge"
  | "done";

const ORDER = [
  "push",
  "pause",
  "back",
  "roll",
  "lift",
  "settle",
  "face",
  "flyOff",
  "stand",
  "wobble",
  "tip",
  "spread",
  "merge",
] as const;

export function snowmanTotal(): number {
  const s = LOOK.snow.snowman;
  return ORDER.reduce((sum, k) => sum + s[k], 0);
}

/** Which step the scene is in `t` seconds after it begins, and how far through that step (0..1). */
export function snowmanAt(t: number): { phase: SnowmanPhase; p: number } {
  const s = LOOK.snow.snowman;
  if (t >= snowmanTotal()) return { phase: "done", p: 1 };
  let left = Math.max(0, t);
  for (const k of ORDER) {
    if (left < s[k]) return { phase: k, p: left / s[k] };
    left -= s[k];
  }
  return { phase: "done", p: 1 };
}

export function shouldStartSnowman(a: {
  openSeconds: number;
  alreadyShown: boolean;
  reducedMotion: boolean;
}): boolean {
  return (
    !a.reducedMotion && !a.alreadyShown && a.openSeconds >= LOOK.snow.snowman.startAfterSeconds
  );
}

function rng(seed: number): () => number {
  let s = Math.max(1, Math.floor(seed) % 2147483647);
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Where the snowman stands, as a fraction of the panel's width. */
export function snowmanStop(seed: number): number {
  const { stopMin, stopMax } = LOOK.snow.snowman;
  return stopMin + rng(seed * 7 + 3)() * (stopMax - stopMin);
}

/** The chunks the balls break into: sideways travel (px), size (px radius), and start delay (0..1 of the spread). */
export function snowmanChunks(seed: number): { dx: number; r: number; delay: number }[] {
  const r = rng(seed * 13 + 5);
  const n = LOOK.snow.snowman.chunks;
  return Array.from({ length: n }, (_, i) => {
    const side = i % 2 === 0 ? -1 : 1;
    return { dx: side * (14 + r() * 70), r: 3 + r() * 6, delay: r() * 0.6 };
  });
}

/** What has been added to the face by `p` (0..1 through the face step), in order. */
export function faceStep(p: number): {
  eyeL: boolean;
  eyeR: boolean;
  nose: boolean;
  smile: boolean;
  hat: boolean;
} {
  return { eyeL: p >= 0.12, eyeR: p >= 0.27, nose: p >= 0.42, smile: p >= 0.57, hat: p >= 0.75 };
}
