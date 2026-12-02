// Pure surface rules for the asteroids (no THREE, no DOM): the flat desk circle,
// thin cracks, glowing mineral veins and the colours of the rock.
import { mulberry32 } from "../../interior/robotBrain.ts";
import { perlin, smooth } from "./noise.ts";

/** The flat circle is fully flat out to its radius, then eases away over this many radii. */
const DECK_SHOULDER = 0.6;

/** 1 inside the desk circle, easing smoothly to 0 over a shoulder outside it. */
export function deckBlend(x: number, z: number, deckRadius: number): number {
  const d = Math.hypot(x, z);
  if (!(deckRadius > 0) || !Number.isFinite(d)) return 0;
  const over = (d - deckRadius) / (deckRadius * DECK_SHOULDER);
  return 1 - smooth(0, 1, over);
}

type Dir = [number, number, number];

/** A random point in noise space for a seed, so each seed gives a different pattern. */
function seedOffset(seed: number, salt: number): Dir {
  const rng = mulberry32((seed * 2654435761 + salt) >>> 0);
  return [rng() * 100, rng() * 100, rng() * 100];
}

/** 1 right on a zero-crossing of the noise, falling to 0 within `width` of it: a thin line. */
function ridge(n: number, width: number): number {
  return 1 - smooth(0, width, Math.abs(n));
}

/** How far the lines are bent sideways so they wind rather than run straight. */
const WIND = 0.35;

/** A thin winding line field: the zero-crossings of a warped noise. */
function lineField(dir: Dir, seed: number, freq: number, width: number, salt: number): number {
  const [ox, oy, oz] = seedOffset(seed, salt);
  const x = dir[0] * freq + ox;
  const y = dir[1] * freq + oy;
  const z = dir[2] * freq + oz;
  const wx = perlin.noise(x * 2.1, y * 2.1, z * 2.1) * WIND;
  const wy = perlin.noise(y * 2.1 + 17, z * 2.1, x * 2.1) * WIND;
  const n = perlin.noise(x + wx, y + wy, z);
  return ridge(n, width);
}

/** Crack lines: sparse thin lines (0..1, 0 away from cracks). */
const CRACK_FREQ = 2.4;
const CRACK_WIDTH = 0.045;
export function crackField(dir: Dir, seed: number): number {
  if (!dir.every(Number.isFinite)) return 0;
  return lineField(dir, seed, CRACK_FREQ, CRACK_WIDTH, 11);
}

/** Vein strength: two line sets at different scales so veins branch and cross (0..1). */
const VEIN_FREQ = 3.2;
const VEIN_WIDTH = 0.04;
const VEIN_BRANCH_FREQ = 6.5;
const VEIN_BRANCH_WIDTH = 0.025;
export function veinField(dir: Dir, seed: number): number {
  if (!dir.every(Number.isFinite)) return 0;
  const trunk = lineField(dir, seed, VEIN_FREQ, VEIN_WIDTH, 29);
  const branch = lineField(dir, seed, VEIN_BRANCH_FREQ, VEIN_BRANCH_WIDTH, 53);
  // Branches only grow where the trunk's neighbourhood is noisy, which keeps them sparse.
  const [gx, gy, gz] = seedOffset(seed, 71);
  const gate = smooth(
    0.1,
    0.5,
    perlin.noise(dir[0] * 1.7 + gx, dir[1] * 1.7 + gy, dir[2] * 1.7 + gz),
  );
  return Math.min(1, Math.max(trunk, branch * gate));
}

export interface RockPalette {
  base: number;
  dust: number;
  vein: number;
  rimLight: number;
}

/** Lightness and saturation of each colour, as fractions. Warm tints stay richer. */
const BASE_L = 0.5; // warm tints: bright enough to read as orange (not rust) after tone mapping
const COOL_BASE_L = 0.3;
const DUST_L = 0.42;
const WARM_DUST_L = 0.56;
const VEIN_L = 0.6;
const RIM_L = 0.75;
const WARM_SAT = 0.85;
/** Warm hues between these (degrees) are pushed up to at least ORANGE_MIN, so orange stays clear of red. */
const ORANGE_FROM = 10;
const ORANGE_TO = 35;
const ORANGE_MIN = 24;
const COOL_SAT = 0.4;

function hslToHex(h: number, s: number, l: number): number {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return (c(f(0)) << 16) | (c(f(8)) << 8) | c(f(4));
}

function hueOf(hex: number): number {
  const r = ((hex >> 16) & 255) / 255;
  const g = ((hex >> 8) & 255) / 255;
  const b = (hex & 255) / 255;
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** Hues from red to yellow-green (and magenta-pink) count as warm. */
function isWarm(hue: number): boolean {
  return hue < 60 || hue > 320;
}

function tintHue(tint: string): number {
  const hex = parseInt(tint.replace("#", ""), 16);
  return hueOf(Number.isFinite(hex) ? hex : 0x888888);
}

/** Whether a tint gets the rich warm rock colours. */
export function isWarmTint(tint: string): boolean {
  return isWarm(tintHue(tint));
}

/** Rock colours that follow the tint: a rust-orange rock for an orange tint, not brown. */
export function rockPalette(tint: string): RockPalette {
  let hue = tintHue(tint);
  const warm = isWarm(hue);
  if (hue >= ORANGE_FROM && hue <= ORANGE_TO) hue = Math.max(hue, ORANGE_MIN);
  const sat = warm ? WARM_SAT : COOL_SAT;
  return {
    base: hslToHex(hue, sat, warm ? BASE_L : COOL_BASE_L),
    dust: warm ? hslToHex(hue, sat * 0.8, WARM_DUST_L) : hslToHex(hue, sat * 0.7, DUST_L),
    vein: hslToHex(hue, 1, VEIN_L),
    rimLight: hslToHex(hue, 0.85, RIM_L),
  };
}

/** The private helpers and tuning values, so a change to any of them changes the stored-rock fingerprint. */
export const SURFACE_CODE = [
  seedOffset,
  ridge,
  lineField,
  hslToHex,
  hueOf,
  isWarm,
  tintHue,
  smooth,
  [DECK_SHOULDER, WIND, CRACK_FREQ, CRACK_WIDTH, VEIN_FREQ, VEIN_WIDTH, VEIN_BRANCH_FREQ].join(),
  [VEIN_BRANCH_WIDTH, BASE_L, COOL_BASE_L, DUST_L, VEIN_L, RIM_L, WARM_SAT, COOL_SAT].join(),
  [WARM_DUST_L, ORANGE_FROM, ORANGE_TO, ORANGE_MIN].join(),
];
