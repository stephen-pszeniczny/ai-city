// Pure description of the belt's rocks: which shape, how big, which stone
// colour, and whether (and in what colour) it glows. No THREE, no DOM, and the
// same seed always gives the same list.
import { mulberry32 } from "../../interior/robotBrain.ts";

export type RockSpec = {
  /** Index of the pebble shape, 0 to shapes - 1. */
  shape: number;
  /** Relative size (a few big boulders in a tail of small stones). */
  size: number;
  /** Index into the stone palette (see STONE_COLOURS). */
  colour: number;
  /** 0 = no glow, otherwise 0.35 to 1 (how bright it pulses at most). */
  glow: number;
  /** Index into GLOW_COLOURS (0 when the rock doesn't glow). */
  glowColour: number;
  /** Tumble speed. */
  spin: number;
};

/** Stone colours: greys, browns, reddish, bluish and one dusty gold. */
export const STONE_COLOURS = [
  0x5b5652, 0x4a4743, 0x6b6159, 0x7a6a5c, 0x5c5f66, 0x4d5560, 0x6e5348, 0x7a4f45, 0x6a5e3c,
  0x8a7a52,
] as const;

/** Glow colours: ember orange, ice blue, mineral green, gold. */
export const GLOW_COLOURS = [0xff7a2e, 0x7fd4ff, 0x5fe08a, 0xffd36a] as const;

export function rockSpecs(
  count: number,
  seed: number,
  opts: { shapes: number; glowShare: number },
): RockSpec[] {
  if (!Number.isFinite(count) || count < 1) return [];
  const n = Math.floor(count);
  const shapes = Math.max(1, Math.floor(opts.shapes) || 1);
  const share = Number.isFinite(opts.glowShare) ? Math.min(1, Math.max(0, opts.glowShare)) : 0;
  const rng = mulberry32(Math.floor(Number.isFinite(seed) ? seed : 0) * 7919 + 13);

  // Exactly round(n * share) rocks glow: draw their places up front.
  const glowAt = new Set<number>();
  const want = Math.min(n, Math.round(n * share));
  while (glowAt.size < want) glowAt.add(Math.floor(rng() * n));

  const specs: RockSpec[] = [];
  for (let i = 0; i < n; i++) {
    // Mostly pebbles, a thin tail of boulders (about 1 in 60).
    const boulder = rng() < 1 / 60;
    const size = boulder ? 0.8 + rng() * 0.6 : 0.05 + Math.pow(rng(), 3) * 0.55;
    const glows = glowAt.has(i);
    specs.push({
      shape: Math.floor(rng() * shapes),
      size,
      colour: Math.floor(rng() * STONE_COLOURS.length),
      glow: glows ? 0.35 + rng() * 0.65 : 0,
      glowColour: glows ? Math.floor(rng() * GLOW_COLOURS.length) : 0,
      spin: rng() * 1.5,
    });
  }
  return specs;
}
