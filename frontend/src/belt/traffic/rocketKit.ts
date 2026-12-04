// Builds a traffic rocket from its style. Local +z is forward (the nose), the
// length is style.length from nose to nozzle tip, and every rocket of a style shares
// one set of geometry and materials (kept in the kit's dispose list, so nothing leaks).
// Rockets take no clicks. Stylised, with a thin layer of realism: a pale hull with a
// tinted nose and livery stripe, panel lines and bands, a cockpit or portholes, finned
// tail (fins have a swept profile), real engine bells with a hot glow inside, small
// attitude thrusters, red/green navigation lights and a white strobe, and landing legs
// that fold flat in flight and splay out near a pad (setRocketPhase).
//
// Every static piece is merged into one mesh per material (about nine), so a rocket is
// about a dozen draw calls: those, the strobe and the landing legs (three or four).
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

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
/** Engine bell length as a share of the whole length. */
const BELL = 0.07;
/** How far a deployed landing leg splays from the rocket's axis. */
const SPLAY = (32 * Math.PI) / 180;

type Piece = { kind: string; geo: THREE.BufferGeometry; mat: THREE.Material; m: THREE.Matrix4 };
type LegSpot = { x: number; a: number };
type Built = {
  merged: { geo: THREE.BufferGeometry; mat: THREE.Material }[];
  strobe: { geo: THREE.BufferGeometry; mat: THREE.Material; pos: THREE.Vector3 };
  legGeo: THREE.BufferGeometry;
  legMat: THREE.Material;
  legs: { pos: THREE.Vector3; a: number }[];
  kinds: string[];
  parts: number;
};
/** What a built rocket keeps in group.userData.rocket. */
export type RocketRefs = {
  kinds: string[];
  parts: number;
  legs: THREE.Mesh[];
  strobe: THREE.Mesh;
  /** Where in its blink cycle this rocket's strobe starts (0 to 1). */
  phase: number;
  /** The data rocket only: its halo, and the (shared) tint material whose glow pulses. */
  glow?: { halo: THREE.Mesh; tint: THREE.MeshStandardMaterial };
};

const cache = new WeakMap<Kit, Map<string, Built>>();
const matCache = new WeakMap<Kit, Map<string, THREE.Material>>();
let strobeCount = 0;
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

/** The family's pale plated hull (the kit's panel texture, when the kit has one). Shared per kit. */
export function hullMaterial(kit: Kit): THREE.Material {
  return material(kit, "hull", () => {
    const map = (kit.mats as { hull?: THREE.MeshStandardMaterial }).hull?.map ?? null;
    return new THREE.MeshStandardMaterial({
      color: 0xe9edf3,
      map,
      bumpMap: map,
      bumpScale: 0.5,
      roughness: 0.5,
      metalness: 0.15,
      emissive: 0x20242c,
    });
  });
}

/** The nose, fins and livery colour (a hex string) as the family paints it. `glow` is the data rocket's lit version. */
export function tintMaterial(kit: Kit, hex: string, glow = false): THREE.MeshStandardMaterial {
  return material(kit, `tint:${hex}`, () => {
    const c = new THREE.Color(hex);
    return new THREE.MeshStandardMaterial({
      color: c,
      roughness: 0.4,
      metalness: 0.25,
      emissive: c,
      emissiveIntensity: glow ? LOOK.traffic.dataGlow : 0.18,
    });
  }) as THREE.MeshStandardMaterial;
}

/** The dark seam colour for panel lines, frames and hatches. */
export function seamMaterial(kit: Kit): THREE.Material {
  return material(
    kit,
    "seam",
    () => new THREE.MeshStandardMaterial({ color: 0x353b48, roughness: 0.7, metalness: 0.3 }),
  );
}

/** The family's lights: hot engine glow, red and green navigation lamps, and the white strobe. */
export function lightMaterials(kit: Kit) {
  return {
    hot: material(kit, "hot", () => kit.glow("#ff9a3d", 2.2)),
    red: material(kit, "navRed", () => kit.glow("#ff2a2a", 3)),
    green: material(kit, "navGreen", () => kit.glow("#2aff6a", 3)),
    white: material(kit, "strobe", () => kit.glow("#ffffff", 4)),
  };
}

/** Whether a strobe at blink phase `phase` (0 to 1) is lit at time t seconds. */
export const strobeOn = (t: number, phase: number): boolean => (t * 0.9 + phase) % 1 < 0.14;

/** A revolved profile along z, from the back to the front. `pts` are [z, radius]. A partial turn takes phiStart and phiLength (radians). */
export function lathe(
  pts: [number, number][],
  seg = 20,
  plated = false,
  phiStart = 0,
  phiLength = Math.PI * 2,
): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(
    pts.map(([z, r]) => new THREE.Vector2(r, z)),
    seg,
    phiStart,
    phiLength,
  );
  g.rotateX(Math.PI / 2); // lathe stands along y; turn it to lie along z
  if (plated) {
    // Stretch the texture's rows so the plates come out about square on this body.
    g.computeBoundingBox();
    const b = g.boundingBox!;
    const k = (b.max.z - b.min.z) / (2 * Math.PI * Math.max(b.max.x, 1e-3));
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.5, uv.getY(i) * k * 1.5);
  }
  return g;
}

export function noseProfile(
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

/** A swept fin standing on +y, root along z from 0 to c, tip height h, thin in x. */
export function finGeometry(c: number, h: number, thick: number): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  sh.lineTo(c, 0);
  sh.lineTo(c * 0.55, h);
  sh.lineTo(c * 0.1, h * 0.86);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick / 2);
  g.rotateY(-Math.PI / 2); // shape x runs along +z, thickness along x
  return g;
}

/** Where "up the side" is at angle a around the axis (a = 0 points to +y). */
const around = (a: number, r: number): [number, number] => [-Math.sin(a) * r, Math.cos(a) * r];

/** An engine bell (open lip at `tip`, narrowing to the throat) and its hot inner glow cone, built along z. */
export function bellGeometries(nozzleR: number, bellL: number, tip: number) {
  const bellOuter: [number, number][] = [];
  const bellInner: [number, number][] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5; // 0 at the lip, 1 at the throat
    const r = nozzleR * (0.55 + 0.45 * (1 - t) * (1 - t));
    bellOuter.push([tip + bellL * t, r]);
    bellInner.unshift([tip + bellL * t, r * 0.86]);
  }
  const bell = lathe([...bellOuter, ...bellInner], 16);
  const glow = new THREE.ConeGeometry(nozzleR * 0.74, bellL * 0.85, 12);
  glow.rotateX(-Math.PI / 2); // apex aft
  return { bell, glow };
}

/** The bell's length as a share of the whole length. */
export const BELL_SHARE = BELL;

function build(kit: Kit, s: RocketStyle): Built {
  const L = s.length;
  const R = L * RADIUS[s.body];
  const nose = L * NOSE[s.nose];
  const bellL = L * BELL;
  const tip = -L / 2; // nozzle tip
  const back = tip + bellL * 0.75; // hull's tail plane
  const mid = L / 2 - nose;
  const hullLen = mid - back;
  const twin = s.body === "twin";
  const hullX = twin ? [-L * TWIN_GAP, L * TWIN_GAP] : [0];
  const taper = s.body === "dart" ? 0.7 : s.body === "lifter" ? 0.85 : 0.95;
  const Rm = R * taper; // radius where the nose begins
  /** Hull radius at a share of the hull's length. */
  const rAt = (f: number) => R * (1 - ((1 - taper) * Math.max(0, f - 0.15)) / 0.85);
  const zAt = (f: number) => back + hullLen * f;

  const hull = hullMaterial(kit);
  const tint = tintMaterial(kit, s.tint, s.glow);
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
  const seam = seamMaterial(kit);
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
  const steel = kit.mats.steel;
  const { hot, red, green, white } = lightMaterials(kit);

  // Temporary geometry (disposed once merged) and the pieces placed with it.
  const temps: THREE.BufferGeometry[] = [];
  const T = <G extends THREE.BufferGeometry>(g: G): G => (temps.push(g), g);
  const pieces: Piece[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const put = (
    kind: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    rot: [number, number, number] = [0, 0, 0],
    scl: [number, number, number] = [1, 1, 1],
  ) => {
    q.setFromEuler(e.set(rot[0], rot[1], rot[2]));
    pieces.push({
      kind,
      geo,
      mat,
      m: new THREE.Matrix4().compose(
        new THREE.Vector3(...pos),
        q.clone(),
        new THREE.Vector3(...scl),
      ),
    });
  };
  const flat: [number, number, number] = [Math.PI / 2, 0, 0];

  // ---- hull, nose, stripe
  const hullGeo = T(
    lathe(
      [
        [back, 0],
        [back, R * 0.9],
        [back + hullLen * 0.15, R],
        [mid, Rm],
      ],
      20,
      true,
    ),
  );
  const noseGeo = T(lathe(noseProfile(s.nose, mid, nose, Rm)));
  const ringGeo = T(new THREE.CylinderGeometry(Rm * 1.07, Rm * 1.07, hullLen * 0.1, 20));
  // Panel lines: thin dark rings round the hull, and a seam down each side.
  const panelGeos = [0.3, 0.46, 0.82].map((f) =>
    T(new THREE.CylinderGeometry(rAt(f) * 1.012, rAt(f) * 1.012, hullLen * 0.012, 20)),
  );
  const seamGeo = T(new THREE.BoxGeometry(R * 0.025, R * 0.025, hullLen * 0.62));
  const hatchGeo = T(new THREE.BoxGeometry(R * 0.04, R * 0.34, hullLen * 0.16));
  const liveryGeo = T(new THREE.BoxGeometry(R * 0.34, R * 0.07, hullLen * 0.26));
  for (const x of hullX) {
    put("hull", hullGeo, hull, [x, 0, 0]);
    put("nose", noseGeo, tint, [x, 0, 0]);
    put("stripe", ringGeo, stripeMat, [x, 0, zAt(0.62)], flat);
    panelGeos.forEach((g, i) => put("panel", g, seam, [x, 0, zAt([0.3, 0.46, 0.82][i]!)], flat));
    for (const sx of [-1, 1]) {
      put("seam", seamGeo, seam, [x + sx * rAt(0.5) * 0.99, 0, zAt(0.55)]);
      put("hatch", hatchGeo, seam, [x + sx * rAt(0.7) * 0.985, R * 0.12, zAt(0.7)]);
    }
    // The livery stripe runs down the back in the asteroid's tint.
    put("livery", liveryGeo, tint, [x, rAt(0.45) * 0.985, zAt(0.46)]);
  }

  // ---- windows: a canopy, portholes, or both, by body
  const canopy = ["slim", "dart", "twin", "capsule"].includes(s.body);
  const ports = { stubby: 2, capsule: 2, lifter: 2, "saucer-lifter": 2, slim: 0, dart: 0, twin: 0 }[
    s.body
  ];
  const canopyGeo = T(new THREE.SphereGeometry(1, 16, 10));
  const portGeo = T(new THREE.SphereGeometry(1, 10, 8));
  for (const x of hullX) {
    if (canopy) {
      const big = s.body === "capsule" ? 0.85 : 1;
      put(
        "window",
        canopyGeo,
        glass,
        [x, rAt(0.88) * 0.8, zAt(0.9)],
        [0, 0, 0],
        [Rm * 0.3 * big, Rm * 0.22 * big, Rm * 0.62 * big],
      );
    }
    for (let i = 0; i < ports; i++) {
      for (const sx of [-1, 1]) {
        const f = 0.6 + i * 0.17;
        put(
          "window",
          portGeo,
          glass,
          [x + sx * rAt(f) * 0.93, rAt(f) * 0.32, zAt(f)],
          [0, 0, 0],
          [R * 0.09, R * 0.15, R * 0.15],
        );
      }
    }
  }

  // ---- body-specific signature cues
  const cueDark = seam;
  // Wing tip and nav-light spots for the bodies that grow wings (set below).
  let wingTip: [number, number] | null = null;
  if (s.body === "slim") {
    // A courier's swept delta wings.
    const wc = hullLen * 0.4;
    const wh = R * 2.1;
    const wing = T(finGeometry(wc, wh, R * 0.08));
    for (const sx of [-1, 1])
      put("cue", wing, tint, [sx * R * 0.9, 0, zAt(0.3)], [0, 0, -sx * (Math.PI / 2)]);
    wingTip = [R * 0.9 + wh * 0.86, zAt(0.3) + wc * 0.3];
  } else if (s.body === "stubby") {
    // Cargo pods strapped to the flanks.
    const pod = T(new THREE.BoxGeometry(R * 0.38, R * 0.55, hullLen * 0.3));
    for (const sx of [-1, 1]) put("cue", pod, tint, [sx * R * 1.02, -R * 0.05, zAt(0.4)]);
  } else if (s.body === "dart") {
    // Canards near the nose.
    const can = T(finGeometry(hullLen * 0.16, Rm * 0.9, R * 0.1));
    for (const sx of [-1, 1])
      put("cue", can, tint, [sx * Rm * 0.9, 0, zAt(0.78)], [0, 0, -sx * (Math.PI / 2)]);
  } else if (s.body === "lifter") {
    // Strap-on boosters.
    const br = R * 0.36;
    const bl = hullLen * 0.62;
    const boost = T(
      lathe(
        [
          [-bl / 2, 0],
          [-bl / 2, br * 0.85],
          [-bl / 2 + br * 0.3, br],
          [bl / 2 - br * 2.4, br],
          [bl / 2 - br * 1.2, br * 0.62],
          [bl / 2, 0],
        ],
        14,
        true,
      ),
    );
    const cap = T(new THREE.CylinderGeometry(br * 1.03, br * 1.03, bl * 0.06, 14));
    for (const sx of [-1, 1]) {
      put("cue", boost, hull, [sx * R * 1.5, 0, zAt(0.4)]);
      put("cue", cap, tint, [sx * R * 1.5, 0, zAt(0.3)], flat);
    }
  } else if (s.body === "capsule") {
    // A docking collar round the nose.
    put("cue", T(new THREE.TorusGeometry(Rm * 0.98, Rm * 0.07, 6, 24)), stripeMat, [0, 0, mid]);
  } else if (s.body === "saucer-lifter") {
    // The saucer ring, with a light round its rim.
    const disc = T(new THREE.CylinderGeometry(R * 2.4, R * 1.6, R * 0.35, 28));
    put("cue", disc, tint, [0, 0, zAt(0.42)], flat);
    put("cue", T(new THREE.TorusGeometry(R * 2.4, R * 0.07, 6, 28)), stripeMat, [0, 0, zAt(0.42)]);
    const lamp = T(new THREE.SphereGeometry(R * 0.07, 6, 4));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      put("cue", lamp, hot, [Math.sin(a) * R * 2.0, Math.cos(a) * R * 2.0, zAt(0.42) - R * 0.2]);
    }
    const band = T(new THREE.CylinderGeometry(R * 1.06, R * 1.06, hullLen * 0.14, 20));
    put("cue", band, tint, [0, 0, zAt(0.2)], flat);
  } else if (s.body === "twin") {
    // Cross-braces between the hulls.
    const bar = T(new THREE.BoxGeometry(L * TWIN_GAP * 2 - R * 1.4, R * 0.3, hullLen * 0.05));
    for (const f of [0.3, 0.7]) put("cue", bar, cueDark, [0, 0, zAt(f)]);
  }
  if (s.body === "lifter" || s.body === "stubby") {
    const band = T(new THREE.CylinderGeometry(R * 1.05, R * 1.05, hullLen * 0.16, 20));
    put("livery", band, tint, [0, 0, zAt(0.2)], flat);
  }
  if (s.body === "capsule") {
    // Two livery rings round the middle of the capsule.
    const ring = T(
      new THREE.CylinderGeometry(rAt(0.55) * 1.03, rAt(0.55) * 1.03, hullLen * 0.07, 24),
    );
    put("livery", ring, tint, [0, 0, zAt(0.55)], flat);
    put("livery", ring, tint, [0, 0, zAt(0.68)], flat);
  }
  if (hasSkirt(s)) {
    const skirt = T(new THREE.CylinderGeometry(R, R * 1.7, hullLen * 0.28, 20, 1, true));
    skirt.rotateX(Math.PI / 2); // wide end at the back
    put("cue", skirt, tint, [0, 0, zAt(0.14)]);
  }

  // ---- fins: swept, with a profile
  if (s.fins > 0) {
    const big = s.body === "dart" || s.body === "lifter" ? 1.5 : 1;
    const fin = T(finGeometry(hullLen * 0.34 * big, R * 1.15 * big, R * 0.1));
    for (const x of hullX) {
      for (let i = 0; i < s.fins; i++) {
        const a = (i / s.fins) * Math.PI * 2;
        const [dx, dy] = around(a, R * 0.92);
        put("fin", fin, tint, [x + dx, dy, back], [0, 0, a]);
      }
    }
  }

  // ---- engines: a bell with an inner glow, hull-side
  const nozzleR = Math.min(R * 0.5, L * 0.05) * (s.engines === 1 ? 1.4 : 1);
  const bg = bellGeometries(nozzleR, bellL, tip);
  const bellGeo = T(bg.bell);
  const glowGeo = T(bg.glow);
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
      const k = twin ? 0.5 : 1;
      put("bell", bellGeo, steel, [hx + dx * k, dy * k, 0]);
      put("bell-glow", glowGeo, hot, [hx + dx * k, dy * k, tip + bellL * 0.55]);
    }
  }

  // ---- attitude thrusters (four nubs by the nose), nav lights and the strobe
  const rcs = T(new THREE.BoxGeometry(Rm * 0.2, Rm * 0.2, Rm * 0.34));
  const rcsNub = T(new THREE.ConeGeometry(Rm * 0.07, Rm * 0.14, 6));
  for (const x of hullX) {
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const [dx, dy] = around(a, Rm * 1.02);
      put("rcs", rcs, steel, [x + dx, dy, mid - Rm * 0.35], [0, 0, a]);
      put("rcs", rcsNub, steel, [x + dx * 1.05, dy * 1.05, mid - Rm * 0.62], [-Math.PI / 2, 0, a]);
    }
  }
  const lamp = T(new THREE.SphereGeometry(Math.max(R * 0.1, L * 0.011), 8, 6));
  // Starboard (right, facing forward) is -x and green; port is +x and red. Each lamp sits
  // in the face of something solid (a wing tip, pod, booster, rim or the hull), half sunk in.
  let lampX: number;
  let lampZ: number;
  if (s.body === "saucer-lifter") [lampX, lampZ] = [R * 2.4, zAt(0.42)];
  else if (s.body === "lifter") [lampX, lampZ] = [R * 1.5 + R * 0.36, zAt(0.4)];
  else if (s.body === "stubby") [lampX, lampZ] = [R * 1.21, zAt(0.4)];
  else if (s.body === "dart") [lampX, lampZ] = [Rm * 1.75, zAt(0.78) + hullLen * 0.16 * 0.3];
  else if (wingTip) [lampX, lampZ] = wingTip;
  else if (twin) [lampX, lampZ] = [hullX[1]! + rAt(0.92) * 0.97, zAt(0.92)];
  else [lampX, lampZ] = [rAt(0.92) * 0.97, zAt(0.92)];
  put("nav-starboard", lamp, green, [-lampX, 0, lampZ]);
  put("nav-port", lamp, red, [lampX, 0, lampZ]);
  const strobeGeo = new THREE.SphereGeometry(Math.max(R * 0.12, L * 0.013), 8, 6);
  kit.keep(strobeGeo);
  const strobePos = new THREE.Vector3(0, twin ? R * 0.5 : rAt(0.72) * 0.98, zAt(0.72));
  if (s.body === "saucer-lifter") strobePos.set(0, R * 0.7, zAt(0.72));

  // ---- landing legs (separate meshes: they swing)
  const legSpots: LegSpot[] = [];
  if (twin) {
    for (const [hi, x] of hullX.entries()) {
      const out = hi === 0 ? Math.PI / 2 : -Math.PI / 2;
      legSpots.push({ x, a: out + 0.8 }, { x, a: out - 0.8 });
    }
  } else {
    const n = s.fins === 3 ? 3 : 4;
    const off = s.fins === 3 ? Math.PI / 3 : Math.PI / 4;
    for (let i = 0; i < n; i++) legSpots.push({ x: 0, a: off + (i / n) * Math.PI * 2 });
  }
  const footR = Math.max(R * 0.24, L * 0.018);
  const pivotZ = zAt(0.3);
  const legLen = (pivotZ - tip - footR * 0.9) / Math.cos(SPLAY);
  const strutR = Math.max(R * 0.16, L * 0.018);
  const strut = new THREE.CylinderGeometry(strutR, strutR * 1.3, legLen, 6);
  strut.rotateX(Math.PI / 2);
  strut.translate(0, 0, legLen / 2);
  const brace = new THREE.CylinderGeometry(strutR * 0.75, strutR * 0.75, legLen * 0.55, 6);
  brace.rotateX(Math.PI / 2);
  brace.rotateX(0.35);
  brace.translate(0, -legLen * 0.1, legLen * 0.45);
  const foot = new THREE.SphereGeometry(footR, 8, 6);
  foot.scale(1.3, 0.55, 1.3);
  foot.translate(0, 0, legLen);
  // A fairing along the strut, so folded legs lie flush against the hull as part of it.
  // Short and close to the pivot, so a folded leg reads as a bump in the hull, not a tube beside it.
  const fairing = new THREE.BoxGeometry(strutR * 3.4, strutR * 1.5, legLen * 0.45);
  fairing.translate(0, 0, legLen * 0.27);
  const parts = [strut, brace, foot, fairing];
  const legGeo = kit.keep(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!);
  for (const g of parts) g.dispose();
  const legs = legSpots.map(({ x, a }) => {
    const [dx, dy] = around(a, rAt(0.3) * 0.97);
    return { pos: new THREE.Vector3(x + dx, dy, pivotZ), a };
  });
  // The legs count as parts too.
  for (let i = 0; i < legs.length; i++) pieces.push(legPiece(legGeo, steel));

  // ---- merge what is static, by material
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const kinds = new Set<string>();
  for (const p of pieces) {
    kinds.add(p.kind);
    if (p.kind === "leg") continue;
    const g = (p.geo.index ? p.geo.toNonIndexed() : p.geo.clone()).applyMatrix4(p.m);
    for (const name of Object.keys(g.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    }
    let l = byMat.get(p.mat);
    if (!l) byMat.set(p.mat, (l = []));
    l.push(g);
  }
  kinds.add("strobe");
  const merged: Built["merged"] = [];
  for (const [mat, list] of byMat) {
    merged.push({ geo: kit.keep(mergeGeometries(list)!), mat });
    for (const g of list) g.dispose();
  }
  for (const g of temps) g.dispose();
  return {
    merged,
    strobe: { geo: strobeGeo, mat: white, pos: strobePos },
    legGeo,
    legMat: hull,
    legs,
    kinds: [...kinds],
    parts: pieces.length + 1,
  };
}

const legPiece = (geo: THREE.BufferGeometry, mat: THREE.Material): Piece => ({
  kind: "leg",
  geo,
  mat,
  m: new THREE.Matrix4(),
});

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
  const hullMeshes: THREE.Mesh[] = [];
  for (const p of built.merged) {
    const m = new THREE.Mesh(p.geo, p.mat);
    m.raycast = () => {};
    group.add(m);
    hullMeshes.push(m);
  }
  const strobe = new THREE.Mesh(built.strobe.geo, built.strobe.mat);
  strobe.position.copy(built.strobe.pos);
  strobe.raycast = () => {};
  group.add(strobe);
  const legs: THREE.Mesh[] = [];
  for (const l of built.legs) {
    const m = new THREE.Mesh(built.legGeo, built.legMat);
    m.name = "leg";
    m.rotation.order = "ZXY";
    m.rotation.set(0, 0, l.a);
    m.position.copy(l.pos);
    m.raycast = () => {};
    group.add(m);
    legs.push(m);
  }
  group.raycast = () => {};
  let glow: RocketRefs["glow"];
  if (style.glow) {
    // A soft additive halo round the hull (an ellipsoid a little shorter than the rocket, so its length is the rocket's).
    const geo = haloGeometry(kit);
    const mat = material(kit, "dataHalo", () => haloMaterial()) as THREE.ShaderMaterial;
    const halo = new THREE.Mesh(geo, mat);
    const w = style.length * 0.3 * LOOK.traffic.dataHaloScale;
    halo.scale.set(w, w, style.length * 0.45);
    halo.userData.halo = true;
    halo.raycast = () => {};
    halo.renderOrder = 2;
    group.add(halo);
    const tint = matCache.get(kit)?.get(`tint:${style.tint}`) as THREE.MeshStandardMaterial;
    glow = { halo, tint };
  }
  const refs: RocketRefs = {
    kinds: built.kinds,
    parts: built.parts,
    legs,
    strobe,
    phase: (strobeCount++ * 0.618034) % 1,
    glow,
  };
  group.userData.rocket = refs;
  return group;
}

const smooth = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};

/**
 * How far the landing legs are out (0 folded flat, 1 splayed): out on the pad before
 * lift-off, folding soon after it, and unfolding in the last seconds of a landing.
 * `elapsed` is seconds since the flight began, `left` seconds until touchdown.
 */
export function legDeploy(
  elapsed: number,
  left: number,
  hasStart: boolean,
  hasEnd: boolean,
): number {
  const T = LOOK.traffic;
  let d = 0;
  if (hasStart) d = 1 - smooth((elapsed - T.legHoldSec) / T.legInSec);
  if (hasEnd) d = Math.max(d, smooth((T.legOutBeforeSec - left) / T.legOutSec));
  return d;
}

/**
 * Per frame: swing the landing legs to `deploy` (0 to 1) and blink the strobe at time t
 * (seconds). Allocates nothing.
 */
export function setRocketPhase(group: THREE.Group, deploy: number, t: number): void {
  const r = group.userData.rocket as RocketRefs | undefined;
  if (!r) return;
  const x = -deploy * (Math.PI - SPLAY);
  for (let i = 0; i < r.legs.length; i++) r.legs[i]!.rotation.x = x;
  r.strobe.visible = strobeOn(t, r.phase);
}

/** A soft glow: brightest where the surface faces the camera, fading to nothing at the rim, added to what is behind. */
function haloMaterial(): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(LOOK.traffic.dataColor) },
      uOpacity: { value: LOOK.traffic.dataHaloOpacity.day },
    },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float f = pow(clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 2.4);
        gl_FragColor = vec4(uColor, f * uOpacity);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  m.opacity = LOOK.traffic.dataHaloOpacity.day;
  return m;
}

const haloGeos = new WeakMap<Kit, THREE.BufferGeometry>();
function haloGeometry(kit: Kit): THREE.BufferGeometry {
  let g = haloGeos.get(kit);
  if (!g) haloGeos.set(kit, (g = kit.keep(new THREE.SphereGeometry(1, 14, 10))));
  return g;
}

/**
 * Per frame: the data rocket's soft pulse (its hull glow and halo swell and ease together, a few
 * per cycle: LOOK dataPulseHz and dataPulseDepth), swelling once more with `boost` while it docks and fading to nothing with `fade`. Does nothing for any other rocket. Allocates nothing.
 */
export function pulseRocket(
  group: THREE.Group,
  t: number,
  night = false,
  boost = 0,
  fade = 1,
): void {
  const g = (group.userData.rocket as RocketRefs | undefined)?.glow;
  if (!g) return;
  const T = LOOK.traffic;
  // Peaks at the settings' values (dataGlow, the day or night halo) and dips by dataPulseDepth below them.
  const k =
    (1 + T.dataPulseDepth * Math.sin(2 * Math.PI * T.dataPulseHz * t)) / (1 + T.dataPulseDepth);
  const m = g.halo.material as THREE.ShaderMaterial;
  // `boost` (0 to 1) is the one extra swell as the rocket docks at the Vault (LOOK vaultDock.glowBoost).
  const swell = 1 + boost * T.vaultDock.glowBoost;
  m.opacity =
    Math.min(1, (night ? T.dataHaloOpacity.night : T.dataHaloOpacity.day) * k * swell) * fade;
  m.uniforms.uOpacity!.value = m.opacity;
  g.tint.emissiveIntensity = T.dataGlow * k * swell * fade;
}
