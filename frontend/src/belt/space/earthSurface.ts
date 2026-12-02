// Earth's surface as pure maths: where land, ice, shallow water, city lights and
// clouds are, for any latitude and longitude in degrees. earth.ts paints these
// into its textures; nothing here touches the browser, so it is tested directly.
import { fbm, lerp, perlin, smooth } from "./noise.ts";

export type Terrain = {
  /** Height above the shore in noise units: negative at sea, rises with mountains. */
  elevation: number;
  land: boolean;
  ice: boolean;
  /** 0..1: 1 right at a coast, fading to 0 a short way out to sea. */
  shallow: number;
};

/** The shoreline sits where the base noise crosses this value. */
export const SEA = 0.045;
/** How far offshore (in noise units) the shallow water reaches. */
export const SHALLOW_REACH = 0.05;
/** Land height (noise units) at which mountains and snow are at full strength. */
export const HIGH_LAND = 0.35;

const DEG = Math.PI / 180;

type P = { x: number; y: number; z: number; absLat: number };
export function point(lat: number, lon: number): P {
  const la = lat * DEG;
  const lo = lon * DEG;
  const cl = Math.cos(la);
  return { x: cl * Math.cos(lo), y: Math.sin(la), z: cl * Math.sin(lo), absLat: Math.abs(la) };
}

export const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** Land, ice and shallow water at a point. */
export function terrain(lat: number, lon: number): Terrain {
  const { x, y, z, absLat } = point(lat, lon);
  const e = fbm(x * 1.7 + 11, y * 1.7 + 3, z * 1.7 + 7, 5);
  const ice = absLat > 1.18 + 0.12 * perlin.noise(x * 5, y * 5, z * 5);
  const above = e - SEA;
  const land = above > 0;
  let elevation = above;
  if (land) {
    // Mountain ridges: thin crests where a noise field crosses zero, only well inland.
    const ridge = 1 - Math.abs(perlin.noise(x * 6 + 21, y * 6 - 4, z * 6 + 8));
    elevation += 0.14 * ridge * ridge * smooth(0.03, 0.2, above);
  }
  const shallow = land ? 0 : 1 - smooth(0, SHALLOW_REACH, -above);
  return { elevation, land, ice, shallow };
}

/** Night-side light of cities, 0..1: nothing at sea or on ice. */
export function cityLight(lat: number, lon: number, t: Terrain): number {
  if (!t.land || t.ice) return 0;
  const { x, y, z, absLat } = point(lat, lon);
  // Cities cluster in some regions, along coasts and along rivers.
  const temperate = 1 - smooth(0.9, 1.15, absLat);
  const region = smooth(0.0, 0.22, fbm(x * 7 + 3, y * 7, z * 7, 3));
  const coast = 1 - smooth(0.0, 0.05, t.elevation);
  const river = smooth(0.93, 0.99, 1 - Math.abs(perlin.noise(x * 9 + 5, y * 9, z * 9 - 2)));
  // A few large bright clusters (megacities), strongest on a coast or river.
  const mega =
    smooth(0.2, 0.3, fbm(x * 3.4 + 17, y * 3.4 - 6, z * 3.4 + 2, 3)) * Math.min(1, coast + river);
  const density = Math.min(
    1,
    temperate * (region * 0.5 + coast * (0.3 + region) * 0.7 + river * 0.5) * (1 + mega * 2.2),
  );
  const roll = hash(lat, lon);
  const spark = hash(lon + 3.1, lat - 7.7);
  let v = 0;
  if (roll < density * 0.2) v = 0.6 + 0.4 * spark;
  else if (roll < density * 0.55) v = 0.16 + 0.2 * spark;
  else if (roll < density * 0.92) v = 0.05 + 0.06 * spark;
  return Math.min(1, v + (v > 0 ? mega * 0.3 : 0));
}

/** Cloud cover 0..1. t is seconds; the pattern drifts slowly eastward. */
export function cloudDensity(lat: number, lon: number, t: number): number {
  const { x, y, z, absLat } = point(lat, lon + t * 0.004);
  const warp = perlin.noise(x * 1.6 + 30, y * 1.6, z * 1.6) * 0.5;
  const base = fbm(x * 2.6 + 90 + warp, y * 4.2 + warp, z * 2.6 + 5, 5);
  // A little more cloud in the stormy mid-latitudes and the tropics than the dry subtropics.
  const bands = 0.05 * Math.cos(absLat * 5.2);
  return smooth(0.0, 0.32, base + bands);
}

/** Day-side colour (0..255 each) of a point: ocean depth, coasts, forest, desert, rock, snow, ice. */
export function dayColor(lat: number, lon: number, t: Terrain): [number, number, number] {
  const { x, y, z, absLat } = point(lat, lon);
  const grain = perlin.noise(x * 60, y * 60, z * 60) * 0.5 + 0.5;
  if (t.ice) {
    const v = 226 + 12 * grain;
    return [v, v + 8, 244];
  }
  if (!t.land) {
    const depth = Math.min(1, -t.elevation * 4);
    let r = lerp(22, 5, depth);
    let g = lerp(78, 22, depth);
    let b = lerp(122, 56, depth);
    // Turquoise shallows along coasts.
    const s = t.shallow;
    r = lerp(r, 40, s);
    g = lerp(g, 168, s);
    b = lerp(b, 170, s);
    return [r, g, b];
  }
  const h = Math.min(1, t.elevation / HIGH_LAND);
  const m = fbm(x * 4 + 40, y * 4, z * 4 + 9, 3);
  const dry = smooth(0.0, 0.18, m) * (1 - smooth(0.35, 0.75, absLat));
  const leaf = smooth(-0.1, 0.15, fbm(x * 9 + 7, y * 9, z * 9 - 3, 3));
  // Lowland: forest and plain greens; highland: brown then grey rock; dry: desert sand.
  let r = lerp(lerp(46, 28, leaf), 112, smooth(0.35, 0.8, h));
  let g = lerp(lerp(80, 62, leaf), 100, smooth(0.35, 0.8, h));
  let b = lerp(lerp(38, 34, leaf), 88, smooth(0.35, 0.8, h));
  const sand = dry * (1 - smooth(0.5, 0.9, h));
  r = lerp(r, 194 - 14 * grain, sand);
  g = lerp(g, 160 - 12 * grain, sand);
  b = lerp(b, 108 - 8 * grain, sand);
  // Snow caps on the highest ridges, and a cold fringe towards the poles.
  const snow = Math.max(smooth(0.78, 0.98, h), smooth(0.8, 1.05, absLat) * 0.7);
  r = lerp(r, 236, snow);
  g = lerp(g, 240, snow);
  b = lerp(b, 246, snow);
  // A narrow pale beach where land meets the turquoise, so the shoreline isn't a hard step.
  const beach = 1 - smooth(0, 0.014, t.elevation);
  r = lerp(r, 150, beach * 0.7);
  g = lerp(g, 178, beach * 0.7);
  b = lerp(b, 150, beach * 0.7);
  return [r, g, b];
}

/** Texture width for a size multiplier and the quality preset's scale: a multiple of 64, at least 512. */
export function textureWidth(textureScale: number, effectScale: number): number {
  return Math.max(512, Math.round((1536 * textureScale * effectScale) / 64) * 64);
}
