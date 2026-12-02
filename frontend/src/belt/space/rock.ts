// The shape of a large asteroid: lumpy rock with craters (dark bowls with
// raised, lighter rims), ridges and fine surface grit, and a flattened top
// where the building's deck sits. Tinted with its building's colour.
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

import {
  crackField,
  deckBlend,
  isWarmTint,
  rockPalette,
  SURFACE_CODE,
  veinField,
} from "./asteroidSurface.ts";
import { DECK_BOTTOM_Y, DECK_R, ROCK_SCALE } from "../growth/deck.ts";
import { fbm, perlin } from "./noise.ts";
import { fingerprint, geometryToArrays, rememberRock, setVersions, storedRock } from "./stored.ts";
import { mulberry32 } from "../../interior/robotBrain.ts";

/** Height of the flat desk circle (rock units): the deck's bottom, so the deck's windowed side shows above the rock. */
const FLAT_TOP = DECK_BOTTOM_Y / ROCK_SCALE;
/** How far the dome drops below the flat circle by the time the shoulder ends (fraction of FLAT_TOP). */
const DOME_DROP = 0.3;
/** The deck circle's radius in unit-rock space. */
const DECK_UNIT = DECK_R / ROCK_SCALE;

type Crater = { dir: THREE.Vector3; r: number; depth: number; reach: number };

function makeCraters(seed: number, count: number, tiny = false): Crater[] {
  const rng = mulberry32(Math.floor(seed * 1000) + (tiny ? 911 : 7));
  const out: Crater[] = [];
  while (out.length < count) {
    const dir = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
    if (dir.lengthSq() > 1 || dir.lengthSq() < 0.01) continue;
    dir.normalize();
    if (dir.y > 0.45) continue; // not on the flat top (the deck covers it)
    const big = !tiny && rng() < 0.2;
    const r = tiny ? 0.025 + rng() * 0.035 : big ? 0.22 + rng() * 0.18 : 0.05 + rng() * 0.1;
    // reach: cosine of the widest angle the crater affects (a quick test before acos).
    out.push({ dir, r, depth: tiny ? 0.012 : big ? 0.07 : 0.035, reach: Math.cos(r * 1.6) });
  }
  return out;
}

/** A smooth minimum: like Math.min but with no crease where the two meet. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

const rockCache = new Map<string, THREE.BufferGeometry>();

/**
 * Rock geometry: positions, normals and per-vertex colours (no UVs). `detail`
 * is the sphere's subdivision (faces = 20 × (detail + 1)²). Cached per session
 * (building one takes a moment); callers get their own copy, so disposing it
 * never breaks the cache.
 */
export function rockGeometry(seed: number, tint: string, detail = 38): THREE.BufferGeometry {
  const key = `${seed}:${tint}:${detail}`;
  let geo = rockCache.get(key);
  if (!geo) {
    // Kept from a previous open if possible (see stored.ts); otherwise built and kept.
    geo = storedRock(seed, tint, detail);
    if (!geo) {
      geo = buildRock(seed, tint, detail);
      rememberRock(seed, tint, detail, geometryToArrays(geo));
    }
    rockCache.set(key, geo);
  }
  return geo.clone();
}

function buildRock(seed: number, tint: string, detail: number): THREE.BufferGeometry {
  let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  geo = mergeVertices(geo); // shared vertices give smooth rock instead of facets
  const p = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(p.count * 3);
  const veins = new Float32Array(p.count);
  const pal = rockPalette(tint);
  const warm = isWarmTint(tint);
  const base = new THREE.Color(pal.base);
  const dust = new THREE.Color(pal.dust);
  const veinCol = new THREE.Color(pal.vein);
  const craters = makeCraters(seed, 34);
  const pits = makeCraters(seed, 70, true);
  const v = new THREE.Vector3();
  const d3: [number, number, number] = [0, 0, 0];
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    d3[0] = v.x;
    d3[1] = v.y;
    d3[2] = v.z;
    const n = fbm(v.x * 1.4 + seed, v.y * 1.4, v.z * 1.4 - seed, 4);
    const ridge = 1 - Math.abs(perlin.noise(v.x * 3.2 + seed, v.y * 3.2, v.z * 3.2));
    const grit = fbm(v.x * 9, v.y * 9 + seed, v.z * 9, 2);
    const fine = fbm(v.x * 22 + seed, v.y * 22, v.z * 22 - seed, 2);
    // Craters: a bowl inside, a raised rim just outside.
    let crater = 0;
    let rim = 0;
    for (const k of craters) {
      const dot = v.dot(k.dir);
      if (dot < k.reach) continue;
      const d = Math.acos(Math.min(1, dot));
      const x = d / k.r;
      if (x < 1) crater = Math.min(crater, -k.depth * (1 - x * x));
      rim = Math.max(rim, k.depth * 0.45 * Math.exp(-((x - 1) * (x - 1)) / 0.04));
    }
    let pit = 0; // small pits: fine terrain
    for (const k of pits) {
      const dot = v.dot(k.dir);
      if (dot < k.reach) continue;
      const x = Math.acos(Math.min(1, dot)) / k.r;
      if (x < 1) pit = Math.min(pit, -k.depth * (1 - x * x));
    }
    const crack = crackField(d3, seed);
    const strata = Math.sin(v.y * 34 + n * 5) * 0.5 + 0.5;
    const small = ridge * ridge * 0.1 + grit * 0.035 + fine * 0.012 + pit + crater + rim;
    const r = 1 + n * 0.42 + small - crack * 0.014;
    const nat = v.clone().multiplyScalar(r);
    nat.x *= 1.25;
    nat.y *= 0.78;
    nat.z *= 1.08;
    // Natural height of the smooth lumpy shape, and of the fine terrain on top of it.
    const yLumpy = v.y * (1 + n * 0.42) * 0.78;
    const yDetail =
      (r - 1 - n * 0.42) * v.y * 0.78 + (r - 1 - n * 0.42) * (1 - Math.abs(v.y)) * 0.3;
    let y = nat.y;
    let flat = 0;
    if (v.y > 0) {
      // Only the desk circle is flat; outside it the top is a dome that rolls off
      // smoothly (deckBlend eases it) and joins the old silhouette.
      flat = deckBlend(nat.x, nat.z, DECK_UNIT);
      const cap = FLAT_TOP * (1 - DOME_DROP * (1 - flat));
      const dome = smin(yLumpy, cap, 0.18);
      y = flat > 0.999 ? FLAT_TOP : dome + yDetail * (1 - flat) - crack * 0.01 * (1 - flat);
    }
    v.set(nat.x, y, nat.z);
    p.setXYZ(i, v.x, v.y, v.z);
    // Veins: stronger in bowls, never on the flat desk circle.
    const bowl = THREE.MathUtils.clamp(-crater / 0.07, 0, 1);
    const vein = veinField(d3, seed) * (0.55 + 0.45 * bowl) * (1 - flat);
    veins[i] = flat > 0.999 ? 0 : THREE.MathUtils.clamp(vein, 0, 1);
    // Colour: tinted rock, darker in bowls and crevices, dusty on rims and ridges.
    const shade =
      0.62 + 0.75 * (0.5 + fbm(v.x * 5 + 3, v.y * 5, v.z * 5, 2)) + (strata - 0.5) * 0.12;
    const cavity = THREE.MathUtils.clamp(
      1 + crater * 9 + pit * 6 - (1 - ridge) * 0.25 - crack * 0.5,
      warm ? 0.5 : 0.35,
      1.1,
    );
    c.copy(base)
      .lerp(dust, THREE.MathUtils.clamp(rim * 10 + grit * 0.6 + ridge * ridge * 0.12, 0, 0.5))
      .lerp(veinCol, (veins[i] ?? 0) * 0.25)
      .multiplyScalar(shade * cavity * (flat > 0.5 ? 1.1 : 1));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("vein", new THREE.BufferAttribute(veins, 1));
  geo.computeVertexNormals();
  return geo;
}

/** A small lumpy boulder or belt rock (keeps UVs so a bump map works). */
export function pebbleGeometry(seed: number, detail = 2): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const stretch = new THREE.Vector3(
    0.8 + ((seed * 7) % 5) / 10,
    0.6 + ((seed * 3) % 4) / 10,
    0.8 + ((seed * 5) % 3) / 10,
  );
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const r = 1 + fbm(v.x * 1.8 + seed, v.y * 1.8, v.z * 1.8, 3) * 0.55;
    v.multiplyScalar(r).multiply(stretch);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Stored rocks from older versions of this code are ignored (see stored.ts).
setVersions({
  rock: fingerprint(
    buildRock,
    makeCraters,
    smin,
    DECK_UNIT,
    mulberry32,
    SURFACE_CODE,
    fbm,
    perlin.noise,
    deckBlend,
    crackField,
    veinField,
    rockPalette,
    FLAT_TOP,
    DOME_DROP,
    isWarmTint,
  ),
});
