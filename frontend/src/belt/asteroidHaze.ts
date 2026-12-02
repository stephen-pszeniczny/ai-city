// The holographic haze under each large asteroid: a few soft, additive discs
// stacked below the rock (widest nearest it, fading downward) and a thin shaft
// of light with scan bands that drift slowly, in the building's tint. It hangs
// under the rock, so the desk view and the flights never see it.
import * as THREE from "three";

import { ROCK_SCALE } from "./growth/deck.ts";
import { LOOK } from "./look.ts";
import type { Kit } from "./materials.ts";
import { qualityPreset } from "./quality.ts";
import { mulberry32 } from "../interior/robotBrain.ts";

/** The unit rock reaches about 1.5 sideways; this is that times ROCK_SCALE (the rock's radius, in scene units). */
export const ROCK_WIDTH = 1.5 * ROCK_SCALE;
/** The highest a layer may sit (rock-centred, before growth): under the lowest rock bottom (unit rock about -0.9). */
export const HAZE_TOP_Y = -1.0 * ROCK_SCALE;
/** Gap between layers, and the radius range as a share of the rock's width. */
const SPACING = 1.1;
const R_MAX = 1.6;
const R_MIN = 0.6;
/** The layers' alpha, summed (before LOOK strength). */
const TOTAL_ALPHA = LOOK.asteroids.haze.layerAlpha;
const SHAFT_ALPHA = LOOK.asteroids.haze.shaftAlpha;
const LAYERS_HIGH = 5;
const LAYERS_BALANCED = 3;

export type HazeLayer = { y: number; radius: number; alpha: number; phase: number; drift: number };

/** Layers stacked below the rock: radius and alpha shrink downward; phase and drift differ per seed. */
export function hazeLayers(seed: number, tint: string, count: number): HazeLayer[] {
  const n = Math.floor(count);
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(seed)) return [];
  let h = Math.floor(seed * 1000) | 0;
  for (let i = 0; i < tint.length; i++) h = (Math.imul(h, 31) + tint.charCodeAt(i)) | 0;
  const rnd = mulberry32(h >>> 0);
  const weights = Array.from({ length: n }, (_, i) => 0.7 ** i);
  const sum = weights.reduce((s, w) => s + w, 0);
  return weights.map((w, i) => {
    const f = n === 1 ? 0 : i / (n - 1);
    return {
      y: HAZE_TOP_Y - i * SPACING,
      radius: ROCK_WIDTH * (R_MAX - (R_MAX - R_MIN) * f),
      alpha: (TOTAL_ALPHA * w) / sum,
      phase: rnd() * Math.PI * 2,
      drift: 0.15 + rnd() * 0.2,
    };
  });
}

const VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vPos;
  void main() {
    vUv = uv;
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Disc: soft radial falloff with faint rings that slide outward.
const DISC_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uAlpha; uniform float uPhase;
  uniform float uTime; uniform float uNight;
  varying vec2 vUv; varying vec3 vPos;
  void main() {
    float r = length(vPos.xy);
    float soft = 1.0 - smoothstep(0.15, 1.0, r);
    float rings = 0.65 + 0.35 * sin(r * 22.0 - uTime * 0.5 + uPhase);
    float a = uAlpha * soft * rings * (1.0 + 0.6 * uNight);
    gl_FragColor = vec4(uColor, a);
  }
`;

// Shaft: fades out toward the bottom, with scan bands that move down slowly.
const SHAFT_FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uAlpha; uniform float uPhase;
  uniform float uTime; uniform float uNight;
  varying vec2 vUv; varying vec3 vPos;
  void main() {
    float fade = vUv.y;
    float bands = 0.5 + 0.5 * sin(vUv.y * 40.0 + uTime * 0.8 + uPhase);
    float a = uAlpha * fade * (0.4 + 0.6 * bands) * (1.0 + 0.6 * uNight);
    gl_FragColor = vec4(uColor, a);
  }
`;

type Shared = { disc: THREE.BufferGeometry; shaft: THREE.BufferGeometry };
const shared = new WeakMap<object, Shared>();

function sharedGeometry(kit: Kit): Shared {
  let s = shared.get(kit);
  if (!s) {
    s = {
      disc: kit.keep(new THREE.CircleGeometry(1, 48)),
      // Open-ended and thin; uv.y runs 0 at the bottom to 1 at the top.
      shaft: kit.keep(new THREE.CylinderGeometry(0.18, 0.5, 1, 20, 1, true)),
    };
    shared.set(kit, s);
  }
  return s;
}

function hazeMaterial(
  kit: Kit,
  frag: string,
  tint: string,
  alpha: number,
  phase: number,
): THREE.ShaderMaterial {
  return kit.keep(
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: frag,
      uniforms: {
        uColor: { value: new THREE.Color(tint) },
        uAlpha: { value: alpha * LOOK.asteroids.haze.strength },
        uPhase: { value: phase },
        uTime: kit.rockGlow.time, // the shared clock
        uNight: kit.rockGlow.night,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
}

/** The haze for one asteroid. Put it in the rock's `grown` group (rock-centred) so it grows with it. */
export function createHaze(
  kit: Kit,
  tint: string,
  seed: number,
): { group: THREE.Group; update(t: number, motion?: number): void } {
  const group = new THREE.Group();
  const cfg = LOOK.asteroids.haze;
  if (!cfg.enabled) return { group, update() {} };
  const count = qualityPreset(LOOK.quality.level).particleScale < 1 ? LAYERS_BALANCED : LAYERS_HIGH;
  const layers = hazeLayers(seed, tint, count);
  const geo = sharedGeometry(kit);
  const discs = layers.map((l) => {
    const mesh = new THREE.Mesh(geo.disc, hazeMaterial(kit, DISC_FRAG, tint, l.alpha, l.phase));
    mesh.rotation.x = -Math.PI / 2; // lies flat, facing up
    mesh.scale.setScalar(l.radius);
    mesh.position.y = l.y;
    mesh.renderOrder = -1;
    return mesh;
  });
  group.add(...discs);
  // The shaft runs from just under the rock down through the last layer.
  const last = layers[layers.length - 1];
  const length = HAZE_TOP_Y - (last ? last.y : HAZE_TOP_Y) + SPACING;
  const shaft = new THREE.Mesh(
    geo.shaft,
    hazeMaterial(kit, SHAFT_FRAG, tint, SHAFT_ALPHA, layers[0]?.phase ?? 0),
  );
  shaft.scale.set(ROCK_WIDTH * 0.35, length, ROCK_WIDTH * 0.35);
  shaft.position.y = HAZE_TOP_Y - length / 2;
  shaft.renderOrder = -1;
  group.add(shaft);
  return {
    group,
    update(t, motionFactor = 1) {
      const m = cfg.motion * motionFactor;
      for (let i = 0; i < discs.length; i++) {
        const l = layers[i]!;
        const a = t * l.drift + l.phase;
        const disc = discs[i]!;
        disc.position.x = Math.sin(a) * 0.05 * ROCK_WIDTH * m;
        disc.position.z = Math.cos(a * 0.8) * 0.05 * ROCK_WIDTH * m;
      }
    },
  };
}
