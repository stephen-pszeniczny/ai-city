// The drawing's small sums, kept apart from the drawing so they can be tested. The
// values are the approved mockup's.

import type { Scene } from "./graph.ts";

/** The swell starts once the web has built in, so it reads as its own moment. */
export const SWELL_AFTER = 3; // seconds
export const SWELL_SECONDS = 0.9;
const FLASH = 0.35;

/** An orb part-way through swelling from `from` to `to`, `t` seconds after the web opened. */
export function swell(from: number, to: number, t: number) {
  const u = Math.min(1, Math.max(0, (t - SWELL_AFTER) / SWELL_SECONDS));
  if (u > 1 - 1e-9) return { size: to, done: true, ease: 1 };
  const ease = 1 - (1 - u) ** 3;
  return {
    size: (from + (to - from) * ease) * (1 + Math.sin(u * Math.PI) * FLASH),
    done: false,
    ease,
  };
}

const NEAR = 14; // pixels

/**
 * The orb under the pointer: the nearest on screen within 14 px, or within its own
 * drawn reach if that is bigger. `xy` holds each orb's screen position (NaN when it
 * is behind the camera). -1 for none.
 */
export function pickNode(xy: Float32Array, sizes: ArrayLike<number>, x: number, y: number): number {
  let best = -1;
  let bestDistance = NEAR;
  for (let i = 0; i < sizes.length; i++) {
    const d = Math.hypot(xy[i * 2]! - x, xy[i * 2 + 1]! - y);
    const reach = Math.max(6, sizes[i]! * 0.9);
    if (d < Math.max(bestDistance, reach) && d < bestDistance + reach) {
      bestDistance = d;
      best = i;
    }
  }
  return best;
}

/** [from, to] node indexes: skill to competency, and the latest log's evidence to its skill. */
export function flowLinks(scene: Scene): [number, number][] {
  const out: [number, number][] = [];
  for (const { a, b } of scene.links) {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      const A = scene.nodes[from]!;
      const B = scene.nodes[to]!;
      const fed = A.kind === "skill" && B.kind === "competency";
      const arrived = A.src.kind === "evidence" && A.src.fresh && B.kind === "skill";
      if (fed || arrived) out.push([from, to]);
    }
  }
  return out;
}

/** The approved mockup's canvas height, in CSS pixels. */
const MOCKUP_HEIGHT = 822;
/** A very short window mustn't make the glow's buffers huge. */
const MAX_BLOOM_SCALE = 2;

/**
 * How much bigger than the canvas to work out the glow. The glow's blur is a fixed
 * number of pixels, so on a smaller screen it would cover more of the picture and blur
 * the orbs together; working it out at the mockup's height keeps them sharp. Never
 * below the canvas's own size.
 */
export function bloomScale(cssHeight: number): number {
  if (!(cssHeight > 0) || cssHeight >= MOCKUP_HEIGHT) return 1;
  return Math.min(MAX_BLOOM_SCALE, MOCKUP_HEIGHT / cssHeight);
}
