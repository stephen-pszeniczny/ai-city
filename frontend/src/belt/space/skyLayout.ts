// Where the distant planets and the second galaxy sit in the far sky. Pure: no drawing,
// so it can be tested. Three small worlds are placed in the part of the sky the home view
// looks at (so they are seen without orbiting); the galaxy sits well away from them.
import * as THREE from "three";

import { mulberry32 } from "../../interior/robotBrain.ts";
import { EARTH_POS, SUN_DIR } from "./skyDirections.ts";

export type SkyBody = {
  kind: "desert" | "ringed-gas" | "ice-moon" | "galaxy";
  dir: THREE.Vector3;
  /** Apparent width in radians. */
  angularSize: number;
  /** Tilt of the ring or spiral disc, radians. */
  tilt: number;
};

const MIN_SUN = 25;
const MIN_EARTH = 20;
const MIN_OTHER = 12;
const TRIES = 400;
const rad = (d: number) => (d * Math.PI) / 180;

/** The belt camera's home view: looking from (0, 22, 78) at the origin. */
const HOME_FORWARD = new THREE.Vector3(0, -22, -78).normalize();
const HOME_RIGHT = new THREE.Vector3(1, 0, 0);
const HOME_UP = HOME_RIGHT.clone().cross(HOME_FORWARD).normalize();

/** The home camera, to find where a direction lands on a 1440 x 900 screen. */
const HOME_CAMERA = new THREE.PerspectiveCamera(38, 1.6, 1, 20000);
HOME_CAMERA.position.set(0, 22, 78);
HOME_CAMERA.lookAt(0, 0, 0);
HOME_CAMERA.updateMatrixWorld();
HOME_CAMERA.updateProjectionMatrix();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const probe = new THREE.Vector3();

/** The home view's asteroid labels sit in these columns (screen x). */
const inLabelColumn = (x: number): boolean =>
  (x > 140 && x < 385) || (x > 925 && x < 1150) || x < 135 || x > 1190;

/**
 * True if the direction stays above the station, off the asteroid-label band and clear of
 * the top-right switches while the far sky turns by up to 20 degrees either way.
 */
function clearOfStation(d: THREE.Vector3): boolean {
  for (const turn of [-20, -10, 0, 10, 20]) {
    probe.copy(d).applyAxisAngle(Y_AXIS, rad(turn)).multiplyScalar(6500).project(HOME_CAMERA);
    const x = (probe.x + 1) * 720;
    const y = (1 - probe.y) * 450;
    if (x < 0 || x > 1440 || probe.z > 1) continue;
    if (y >= 325 || (x > 990 && x < 1270 && y < 95)) return false;
    if (Math.abs(turn) <= 10 && y > 185 && y <= 266 && inLabelColumn(x)) return false;
  }
  return true;
}

const EARTH_DIR = EARTH_POS.clone().normalize();

type Spec = { kind: SkyBody["kind"]; size: [number, number]; inView: boolean };
const SPECS: Spec[] = [
  { kind: "ringed-gas", size: [0.045, 0.058], inView: true },
  { kind: "desert", size: [0.028, 0.04], inView: true },
  { kind: "ice-moon", size: [0.016, 0.024], inView: true },
  { kind: "galaxy", size: [0.17, 0.23], inView: false },
];

export function skyBodies(seed: number): SkyBody[] {
  const rng = mulberry32(seed);
  const placed: SkyBody[] = [];
  const farEnough = (d: THREE.Vector3): boolean =>
    d.angleTo(SUN_DIR) > rad(MIN_SUN + 1) &&
    d.angleTo(EARTH_DIR) > rad(MIN_EARTH + 1) &&
    placed.every((b) => b.dir.angleTo(d) > rad(MIN_OTHER + 0.3));

  const inFrustum = (yawDeg: number, pitchDeg: number): THREE.Vector3 =>
    HOME_FORWARD.clone()
      .addScaledVector(HOME_RIGHT, Math.tan(rad(yawDeg)))
      .addScaledVector(HOME_UP, Math.tan(rad(pitchDeg)))
      .normalize();

  const candidate = (inView: boolean): THREE.Vector3 => {
    if (inView) return inFrustum(-27 + rng() * 54, 7 + rng() * 9); // kept off the frustum's edges
    // The galaxy: high and to the right of the home view, above the asteroid labels.
    return inFrustum(18 + rng() * 14, 9 + rng() * 8);
  };

  for (const spec of SPECS) {
    let dir: THREE.Vector3 | null = null;
    for (let i = 0; i < TRIES && !dir; i++) {
      const c = candidate(spec.inView);
      if (farEnough(c) && (!spec.inView || clearOfStation(c))) dir = c;
    }
    // Deterministic fallbacks so the call never fails: sweep a fixed grid, first keeping
    // clear of the station, then anywhere in view, then anywhere on the sky.
    for (const strict of [true, false]) {
      for (let yaw = -27; yaw <= 27 && !dir; yaw++) {
        for (let pitch = strict ? 5 : -3; pitch <= 17 && !dir; pitch++) {
          const c = spec.inView
            ? inFrustum(yaw, pitch)
            : new THREE.Vector3(Math.cos(rad(yaw * 13)), 0.2, Math.sin(rad(yaw * 13))).normalize();
          if (farEnough(c) && (!strict || !spec.inView || clearOfStation(c))) dir = c;
        }
      }
    }
    if (!dir) {
      // Last resort: the point of the whole sky that is farthest from everything placed.
      let best = -1;
      for (let i = 0; i < 2000; i++) {
        const y = 1 - (2 * (i + 0.5)) / 2000;
        const r = Math.sqrt(1 - y * y);
        const c = new THREE.Vector3(r * Math.cos(i * 2.39996), y, r * Math.sin(i * 2.39996));
        const margin = Math.min(
          c.angleTo(SUN_DIR),
          c.angleTo(EARTH_DIR),
          ...placed.map((o) => o.dir.angleTo(c)),
        );
        if (margin > best) {
          best = margin;
          dir = c;
        }
      }
    }
    if (!dir) continue;
    const [lo, hi] = spec.size;
    placed.push({
      kind: spec.kind,
      dir,
      angularSize: lo + rng() * (hi - lo),
      tilt: (spec.kind === "ringed-gas" ? 0.25 : 0) + rng() * 0.6,
    });
  }
  return placed;
}

export type NebulaCloud = {
  dir: THREE.Vector3;
  /** Apparent width in radians of the cloud's long side. */
  size: number;
  /** Hue in degrees, 0 to 360. */
  hue: number;
  /** 0.35 to 0.6: more colour than a plain wash, never garish. */
  saturation: number;
  /** Aspect ratio: 1 is round, higher is a longer, thinner cloud. */
  elongation: number;
  /** Sprite layers stacked to build the cloud's depth. */
  layers: number;
};

/** The planets' seed (planets.ts): clouds keep clear of the bodies that seed produces. */
export const PLANET_SEED = 184;
const MIN_CLOUD_SUN = 26;
const MIN_CLOUD_BODY = 9;
const MIN_CLOUD_CLOUD = 16;

/** Blue, violet, magenta, coral and teal: a rich, space-like palette, 55 degrees or more apart. */
const NEBULA_HUES = [215, 275, 330, 25, 160];

/** Peak additive alpha of one cloud (its layers stacked at their brightest). */
export const nebulaPeakAlpha = (c: Pick<NebulaCloud, "layers">): number => 0.25 + 0.06 * c.layers;
/** The most all clouds together may add, so stars and planets are never washed out. */
export const NEBULA_ALPHA_CAP = 3.4;

/**
 * Four to six nebula clouds. Hues are spread round the colour wheel, and sizes and shapes
 * are spread so each cloud looks different. Pure: the same seed gives the same clouds.
 */
export function nebulaClouds(seed: number): NebulaCloud[] {
  const rng = mulberry32(seed);
  const count = 4 + Math.floor(rng() * 2);
  const shuffled = (n: number): number[] => {
    const a = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  };
  const hueOrder = shuffled(NEBULA_HUES.length);
  const sizeOrder = shuffled(count);
  const shapeOrder = shuffled(count);
  const bodies = skyBodies(PLANET_SEED);

  const placed: THREE.Vector3[] = [];
  const ok = (d: THREE.Vector3, gap: number): boolean =>
    d.angleTo(SUN_DIR) > rad(MIN_CLOUD_SUN) &&
    bodies.every((b) => b.dir.angleTo(d) >= rad(MIN_CLOUD_BODY)) &&
    placed.every((p) => p.angleTo(d) > rad(gap));

  const clouds: NebulaCloud[] = [];
  for (let k = 0; k < count; k++) {
    let dir: THREE.Vector3 | null = null;
    // The first two try the home view's sky (so they are seen without orbiting), then the
    // whole sky above Earth; the last resort is the point farthest from everything placed.
    for (const homeView of [k < 2, false]) {
      for (let i = 0; i < TRIES && !dir; i++) {
        let c: THREE.Vector3;
        if (homeView) {
          c = HOME_FORWARD.clone()
            .addScaledVector(HOME_RIGHT, Math.tan(rad(-30 + rng() * 60)))
            .addScaledVector(HOME_UP, Math.tan(rad(3 + rng() * 15)))
            .normalize();
        } else {
          const y = -0.25 + rng() * 1.2;
          const a = rng() * Math.PI * 2;
          const r = Math.sqrt(Math.max(0, 1 - y * y));
          c = new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a));
        }
        if (ok(c, MIN_CLOUD_CLOUD)) dir = c;
      }
    }
    if (!dir) {
      let best = -1;
      for (let i = 0; i < 1000; i++) {
        const y = 1 - (2 * (i + 0.5)) / 1000;
        const r = Math.sqrt(1 - y * y);
        const c = new THREE.Vector3(r * Math.cos(i * 2.39996), y, r * Math.sin(i * 2.39996));
        const margin = Math.min(
          c.angleTo(SUN_DIR) - rad(MIN_CLOUD_SUN),
          ...bodies.map((o) => o.dir.angleTo(c) - rad(MIN_CLOUD_BODY)),
          ...placed.map((o) => o.angleTo(c)),
        );
        if (margin > best) {
          best = margin;
          dir = c;
        }
      }
    }
    if (!dir) dir = new THREE.Vector3(0, 1, 0);
    placed.push(dir);
    clouds.push({
      dir,
      // Each size is 1.3 times the one below it, so any two differ by over 25 percent.
      size: 0.13 * Math.pow(1.3, sizeOrder[k]!) * (0.99 + rng() * 0.02),
      hue: (NEBULA_HUES[hueOrder[k]!]! + (rng() - 0.5) * 4 + 360) % 360,
      saturation: 0.4 + rng() * 0.15,
      elongation: 1 + shapeOrder[k]! * 0.4 + rng() * 0.08,
      layers: 2 + Math.floor(rng() * 4),
    });
  }
  return clouds;
}
