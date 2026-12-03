// Builds a traffic rocket from its style. Local +z is forward (the nose), the
// length is style.length, and every rocket of a style shares one set of geometry
// and materials (kept in the kit's dispose list, so nothing leaks). Rockets take
// no clicks. Stylised, with a thin layer of realism: a pale hull, a tinted nose,
// fins and stripe, metal nozzles and a faint glow in the engine mouth.
import * as THREE from "three";

import type { Kit } from "../materials.ts";
import { LOOK } from "../look.ts";
import { hasSkirt, type RocketStyle } from "./rocketStyles.ts";

/** Body radius as a share of the length. */
const RADIUS: Record<RocketStyle["body"], number> = {
  slim: 0.075,
  stubby: 0.2,
  capsule: 0.16,
  lifter: 0.12,
  dart: 0.06,
  "saucer-lifter": 0.11,
  twin: 0.065,
};
/** Nose length as a share of the whole length. */
const NOSE: Record<RocketStyle["nose"], number> = { cone: 0.3, ogive: 0.3, blunt: 0.14, dome: 0.1 };
/** Bodies that sit as two hulls side by side. */
const TWIN_GAP = 0.1;

type Part = {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  pos: [number, number, number];
  rot?: [number, number, number];
};
type Built = { parts: Part[] };
const cache = new WeakMap<Kit, Map<string, Built>>();
const matCache = new WeakMap<Kit, Map<string, THREE.Material>>();

const styleKey = (s: RocketStyle) => JSON.stringify(s);

function material(kit: Kit, key: string, make: () => THREE.Material): THREE.Material {
  let m = matCache.get(kit);
  if (!m) matCache.set(kit, (m = new Map()));
  let mat = m.get(key);
  if (!mat) {
    mat = kit.keep(make());
    m.set(key, mat);
  }
  return mat;
}

/** A revolved profile along z, from z = zBack to zFront. `pts` are [z, radius]. */
function lathe(kit: Kit, pts: [number, number][]): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(
    pts.map(([z, r]) => new THREE.Vector2(r, z)),
    20,
  );
  g.rotateX(Math.PI / 2); // lathe stands along y; turn it to lie along z
  return kit.keep(g);
}

function noseProfile(
  kind: RocketStyle["nose"],
  z0: number,
  len: number,
  r: number,
): [number, number][] {
  const out: [number, number][] = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let rr: number;
    if (kind === "cone") rr = r * (1 - t);
    else if (kind === "ogive") rr = r * Math.sqrt(Math.max(0, 1 - t * t)) * (1 - 0.35 * t);
    else if (kind === "blunt")
      rr = r * (1 - 0.45 * t * t * t); // squared-off, flat face
    else rr = r * Math.sqrt(Math.max(0, 1 - t * t)); // dome: a half ellipse
    out.push([z0 + len * t, Math.max(rr, 0)]);
  }
  if (kind === "blunt") out.push([z0 + len, 0]);
  return out;
}

function build(kit: Kit, s: RocketStyle): Built {
  const L = s.length;
  const R = L * RADIUS[s.body];
  const nose = L * NOSE[s.nose];
  const hullLen = L - nose;
  const back = -L / 2;
  const mid = back + hullLen;
  const parts: Part[] = [];

  const hull = material(
    kit,
    "hull",
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xe9edf3,
        roughness: 0.5,
        metalness: 0.15,
        emissive: 0x20242c,
      }),
  );
  const tint = material(kit, `tint:${s.tint}`, () => {
    const c = new THREE.Color(s.tint);
    return new THREE.MeshStandardMaterial({
      color: c,
      roughness: 0.4,
      metalness: 0.25,
      emissive: c,
      emissiveIntensity: s.glow ? LOOK.traffic.dataGlow * 0.6 : 0.18,
    });
  });
  const stripeMat = material(
    kit,
    `stripe:${s.stripe}`,
    () =>
      new THREE.MeshStandardMaterial({
        color: s.stripe,
        roughness: 0.5,
        metalness: 0.1,
        emissive: s.stripe,
        emissiveIntensity: 0.25,
      }),
  );
  const metal = kit.mats.steel;
  const mouth = kit.glow(new THREE.Color(1, 0.55, 0.2), 1.8);

  // Hulls: one, or two side by side for the twin.
  const hullX = s.body === "twin" ? [-L * TWIN_GAP, L * TWIN_GAP] : [0];
  // The body tapers a little toward the nose; the dart and lifter more so.
  const taper = s.body === "dart" ? 0.7 : s.body === "lifter" ? 0.85 : 0.95;
  const hullGeo = lathe(kit, [
    [back, 0],
    [back, R * 0.9],
    [back + hullLen * 0.15, R],
    [mid, R * taper],
  ]);
  const noseGeo = lathe(kit, noseProfile(s.nose, mid, nose, R * taper));
  const ringGeo = kit.keep(
    new THREE.CylinderGeometry(
      R * taper * 1.04 + R * 0.03,
      R * taper * 1.04 + R * 0.03,
      hullLen * 0.1,
      20,
    ),
  );
  for (const x of hullX) {
    parts.push({ geo: hullGeo, mat: hull, pos: [x, 0, 0] });
    parts.push({ geo: noseGeo, mat: tint, pos: [x, 0, 0] });
    parts.push({
      geo: ringGeo,
      mat: stripeMat,
      pos: [x, 0, back + hullLen * 0.62],
      rot: [Math.PI / 2, 0, 0],
    });
  }

  // A capsule or stubby gets a window; a lifter gets a tinted band at the tail; a finless
  // capsule flares into a skirt.
  if (s.body === "capsule" || s.body === "stubby") {
    const win = kit.keep(new THREE.SphereGeometry(R * 0.32, 12, 8));
    const glass = material(
      kit,
      "glass",
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x0b1a40,
          roughness: 0.1,
          metalness: 0.7,
          emissive: 0x2a56c0,
          emissiveIntensity: 0.8,
        }),
    );
    parts.push({ geo: win, mat: glass, pos: [0, R * 0.72, back + hullLen * 0.78] });
  }
  if (s.body === "lifter" || s.body === "saucer-lifter") {
    const band = kit.keep(new THREE.CylinderGeometry(R * 1.06, R * 1.06, hullLen * 0.18, 20));
    parts.push({
      geo: band,
      mat: tint,
      pos: [0, 0, back + hullLen * 0.2],
      rot: [Math.PI / 2, 0, 0],
    });
  }
  if (s.body === "saucer-lifter") {
    const disc = kit.keep(new THREE.CylinderGeometry(R * 2.4, R * 1.6, R * 0.35, 28));
    parts.push({
      geo: disc,
      mat: tint,
      pos: [0, 0, back + hullLen * 0.42],
      rot: [Math.PI / 2, 0, 0],
    });
    const rim = kit.keep(new THREE.TorusGeometry(R * 2.4, R * 0.07, 6, 28));
    parts.push({ geo: rim, mat: stripeMat, pos: [0, 0, back + hullLen * 0.42] });
  }

  if (hasSkirt(s)) {
    const skirt = kit.keep(new THREE.CylinderGeometry(R, R * 1.7, hullLen * 0.28, 20, 1, true));
    skirt.rotateX(Math.PI / 2); // wide end at the back
    parts.push({ geo: skirt, mat: tint, pos: [0, 0, back + hullLen * 0.14] });
  }

  // Fins around the tail, evenly spread, the first pointing up.
  if (s.fins > 0) {
    const big = s.body === "dart" || s.body === "lifter" ? 1.5 : 1;
    const finH = R * 1.1 * big;
    const finL = hullLen * 0.34 * big;
    const finGeo = kit.keep(new THREE.BoxGeometry(R * 0.12, finH, finL));
    for (const x of hullX) {
      for (let i = 0; i < s.fins; i++) {
        const a = (i / s.fins) * Math.PI * 2;
        const d = R * 0.95 + finH / 2 - R * 0.1;
        parts.push({
          geo: finGeo,
          mat: tint,
          pos: [x - Math.sin(a) * d, Math.cos(a) * d, back + finL * 0.5 + hullLen * 0.02],
          rot: [0, 0, a],
        });
      }
    }
  }

  // Engines: nozzles across the tail, each with a faint hot mouth.
  const nozzleR = Math.min(R * 0.5, L * 0.05) * (s.engines === 1 ? 1.4 : 1);
  const nozzleGeo = kit.keep(
    new THREE.CylinderGeometry(nozzleR * 0.7, nozzleR, L * 0.09, 14, 1, true),
  );
  const mouthGeo = kit.keep(new THREE.CircleGeometry(nozzleR * 0.7, 14));
  const spots: [number, number][] =
    s.engines === 1
      ? [[0, 0]]
      : s.engines === 2
        ? [
            [-R * 0.5, 0],
            [R * 0.5, 0],
          ]
        : [
            [0, R * 0.45],
            [-R * 0.5, -R * 0.3],
            [R * 0.5, -R * 0.3],
          ];
  for (const hx of hullX) {
    for (const [dx, dy] of spots) {
      const sp = s.body === "twin" ? [dx * 0.5, dy * 0.5] : [dx, dy];
      parts.push({
        geo: nozzleGeo,
        mat: metal,
        pos: [hx + sp[0]!, sp[1]!, back - L * 0.03],
        rot: [Math.PI / 2, 0, 0],
      });
      parts.push({
        geo: mouthGeo,
        mat: mouth,
        pos: [hx + sp[0]!, sp[1]!, back],
        rot: [Math.PI, 0, 0],
      });
    }
  }
  return { parts };
}

/** A rocket built along +z, `style.length` long. Geometry and materials are shared per style. */
export function buildRocket(style: RocketStyle, kit: Kit): THREE.Group {
  let byStyle = cache.get(kit);
  if (!byStyle) cache.set(kit, (byStyle = new Map()));
  const key = styleKey(style);
  let built = byStyle.get(key);
  if (!built) {
    built = build(kit, style);
    byStyle.set(key, built);
  }
  const group = new THREE.Group();
  group.name = "rocket";
  for (const p of built.parts) {
    const m = new THREE.Mesh(p.geo, p.mat);
    m.position.set(...p.pos);
    if (p.rot) m.rotation.set(...p.rot);
    m.raycast = () => {};
    group.add(m);
  }
  group.raycast = () => {};
  return group;
}
