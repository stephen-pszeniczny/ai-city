// The personal desk items as plain three.js objects (no React), low poly, all drawn with one
// shared material set per desk (deskItemMaterials). Nothing is textured or lettered: the Crew
// Quarters frame shows an abstract pattern of plain shapes. Each model stands on y 0, centred on
// its own origin and facing +z, inside its footprint radius (deskItems.ts ITEM_RADIUS).
// `fine` adds the smallest details (Balanced leaves them out).
import * as THREE from "three";

import { LOOK } from "../belt/look.ts";
import { qualityPreset, type QualityLevel } from "../belt/quality.ts";

export type DeskItemMats = ReturnType<typeof deskItemMaterials>;

/** The shared materials of one desk's items, in the building's tint. */
export function deskItemMaterials(tint: string, level: QualityLevel) {
  const t = new THREE.Color(tint);
  const glow = LOOK.interiors.deskItems.glow * qualityPreset(level).effectScale ** 0.5;
  const std = (color: number | THREE.Color, roughness = 0.6, metalness = 0.1) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
  return {
    tint: std(t.clone().multiplyScalar(0.9)),
    glow: new THREE.MeshBasicMaterial({
      color: t
        .clone()
        .lerp(new THREE.Color(0xffffff), 0.25)
        .multiplyScalar(1.5 * glow),
      toneMapped: false,
    }),
    crystal: new THREE.MeshBasicMaterial({
      color: t
        .clone()
        .lerp(new THREE.Color(0x7fe8ff), 0.55)
        .multiplyScalar(2 * glow),
      toneMapped: false,
    }),
    paper: std(0xe8e4da, 0.8),
    kraft: std(0xb8905a, 0.85),
    metal: std(0x9aa3b2, 0.3, 0.9),
    dark: std(0x22262f, 0.5, 0.6),
    red: std(0xc0463a, 0.55),
    blue: std(0x3a6fb0, 0.55),
    green: std(0x3f8f5a, 0.6),
  };
}

export function disposeDeskItemMaterials(mats: DeskItemMats): void {
  for (const m of Object.values(mats)) m.dispose();
}

type Mat = THREE.Material;
const add = (
  g: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: Mat,
  x: number,
  y: number,
  z: number,
  rot: [number, number, number] = [0, 0, 0],
): THREE.Mesh => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(...rot);
  m.castShadow = true;
  g.add(m);
  return m;
};
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 12) =>
  new THREE.CylinderGeometry(rt, rb, h, seg);
const HALF_PI = Math.PI / 2;

type Builder = (m: DeskItemMats, fine: boolean) => THREE.Group;

const BUILDERS: Record<string, Builder> = {
  /** A satellite-dish desk toy: round base, stem, tilted dish with a glowing feed. */
  dish: (m, fine) => {
    const g = new THREE.Group();
    add(g, cyl(0.035, 0.04, 0.012), m.dark, 0, 0.006, 0);
    add(g, cyl(0.008, 0.008, 0.05, 8), m.metal, 0, 0.037, 0);
    const head = new THREE.Group();
    head.position.set(0, 0.07, 0);
    head.rotation.x = -0.8;
    const cap = new THREE.SphereGeometry(0.06, 14, 5, 0, Math.PI * 2, 0, 1.05);
    cap.rotateX(Math.PI); // open side up
    add(head, cap, m.paper, 0, 0.02, 0);
    add(head, cyl(0.004, 0.004, 0.07, 6), m.metal, 0, 0.055, 0);
    add(head, new THREE.SphereGeometry(0.008, 8, 6), m.glow, 0, 0.09, 0);
    if (fine) add(head, cyl(0.014, 0.014, 0.012, 8), m.dark, 0, -0.004, 0);
    g.add(head);
    return g;
  },
  /** A stack of three folders, each a little turned, with tabs. */
  folders: (m, fine) => {
    const g = new THREE.Group();
    const cols = [m.kraft, m.tint, m.blue];
    cols.forEach((c, i) => {
      const f = new THREE.Group();
      f.position.y = 0.006 + i * 0.012;
      f.rotation.y = (i - 1) * 0.09;
      add(f, box(0.12, 0.01, 0.15), c, 0, 0, 0);
      if (fine) add(f, box(0.04, 0.01, 0.014), c, (i - 1) * 0.03, 0, -0.082);
      g.add(f);
    });
    if (fine) add(g, box(0.1, 0.002, 0.13), m.paper, 0, 0.042, 0, [0, 0.12, 0]);
    return g;
  },
  /** A model rocket on a little launch stand. */
  rocket: (m, fine) => {
    const g = new THREE.Group();
    add(g, cyl(0.05, 0.055, 0.012), m.dark, 0, 0.006, 0);
    add(g, cyl(0.006, 0.006, 0.04, 6), m.metal, 0, 0.03, 0);
    add(g, cyl(0.02, 0.02, 0.1, 12), m.paper, 0, 0.1, 0);
    add(g, cyl(0.002, 0.02, 0.045, 12), m.red, 0, 0.1725, 0);
    add(g, cyl(0.02, 0.016, 0.012, 12), m.dark, 0, 0.044, 0);
    add(g, new THREE.SphereGeometry(0.009, 8, 6), m.glow, 0, 0.12, 0.018);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const fin = add(
        g,
        box(0.004, 0.04, 0.03),
        m.tint,
        Math.sin(a) * 0.03,
        0.07,
        Math.cos(a) * 0.03,
      );
      fin.rotation.y = a;
      if (fine)
        add(g, box(0.003, 0.03, 0.04), m.metal, Math.sin(a) * 0.045, 0.026, Math.cos(a) * 0.045, [
          0,
          a,
          0,
        ]);
    }
    return g;
  },
  /** A pilot's logbook: a closed book with a cover band and a ribbon. */
  logbook: (m, fine) => {
    const g = new THREE.Group();
    add(g, box(0.1, 0.022, 0.14), m.tint, 0, 0.011, 0);
    add(g, box(0.094, 0.014, 0.136), m.paper, 0.003, 0.011, 0.002);
    add(g, box(0.01, 0.022, 0.14), m.dark, -0.045, 0.011, 0);
    add(g, box(0.1, 0.0035, 0.012), m.glow, 0, 0.0235, 0.03);
    if (fine) add(g, box(0.008, 0.002, 0.05), m.red, 0.03, 0.0235, 0.075);
    return g;
  },
  /** A stack of brown parcels with tape. */
  parcels: (m, fine) => {
    const g = new THREE.Group();
    add(g, box(0.11, 0.06, 0.085), m.kraft, -0.005, 0.03, 0.005, [0, 0.1, 0]);
    add(g, box(0.112, 0.06, 0.016), m.paper, -0.005, 0.03, 0.005, [0, 0.1, 0]);
    add(g, box(0.075, 0.05, 0.065), m.kraft, 0.005, 0.085, 0, [0, -0.25, 0]);
    add(g, box(0.077, 0.05, 0.014), m.tint, 0.005, 0.085, 0, [0, -0.25, 0]);
    if (fine) add(g, box(0.05, 0.04, 0.045), m.kraft, 0.045, 0.02, 0.04, [0, 0.5, 0]);
    return g;
  },
  /** A letter tray holding a few envelopes. */
  letterTray: (m, fine) => {
    const g = new THREE.Group();
    add(g, box(0.17, 0.008, 0.12), m.dark, 0, 0.004, 0);
    add(g, box(0.17, 0.05, 0.008), m.dark, 0, 0.03, -0.056);
    add(g, box(0.008, 0.035, 0.12), m.dark, -0.081, 0.022, 0);
    add(g, box(0.008, 0.035, 0.12), m.dark, 0.081, 0.022, 0);
    for (let i = 0; i < (fine ? 3 : 2); i++) {
      const e = add(g, box(0.12, 0.09, 0.003), m.paper, (i - 1) * 0.012, 0.05, -0.02 + i * 0.012);
      e.rotation.x = -0.3 - i * 0.06;
      if (fine)
        add(
          g,
          box(0.014, 0.014, 0.004),
          m.red,
          (i - 1) * 0.012,
          0.075 - i * 0.003,
          -0.016 + i * 0.012,
          [-0.3 - i * 0.06, 0, 0],
        );
    }
    return g;
  },
  /** A dumbbell lying on the desk: hexagonal heads on a short bar. */
  dumbbell: (m, fine) => {
    const g = new THREE.Group();
    add(g, cyl(0.008, 0.008, 0.1, 8), m.metal, 0, 0.032, 0, [0, 0, HALF_PI]);
    for (const s of [-1, 1]) {
      add(g, cyl(0.03, 0.03, 0.028, 6), m.dark, s * 0.06, 0.032, 0, [0, 0, HALF_PI]);
      if (fine) add(g, cyl(0.022, 0.022, 0.006, 6), m.tint, s * 0.077, 0.032, 0, [0, 0, HALF_PI]);
    }
    add(g, box(0.1, 0.004, 0.012), m.glow, 0, 0.002, 0);
    return g;
  },
  /** A sports water bottle with a cap and a tint band. */
  bottle: (m, fine) => {
    const g = new THREE.Group();
    add(g, cyl(0.03, 0.03, 0.11, 14), m.tint, 0, 0.055, 0);
    add(g, cyl(0.018, 0.03, 0.02, 14), m.tint, 0, 0.12, 0);
    add(g, cyl(0.016, 0.016, 0.022, 10), m.dark, 0, 0.141, 0);
    if (fine) add(g, cyl(0.0305, 0.0305, 0.008, 14), m.glow, 0, 0.04, 0);
    return g;
  },
  /** Two rolled blueprints with ties. */
  blueprint: (m, fine) => {
    const g = new THREE.Group();
    add(g, cyl(0.022, 0.022, 0.15, 12), m.blue, 0, 0.0235, -0.015, [0, 0, HALF_PI]);
    add(g, cyl(0.016, 0.016, 0.13, 10), m.paper, 0.005, 0.0165, 0.03, [0, 0, HALF_PI]);
    add(g, cyl(0.0235, 0.0235, 0.01, 12), m.tint, -0.03, 0.0235, -0.015, [0, 0, HALF_PI]);
    if (fine) {
      add(g, cyl(0.0235, 0.0235, 0.01, 12), m.tint, 0.03, 0.0235, -0.015, [0, 0, HALF_PI]);
      add(g, cyl(0.0165, 0.0165, 0.008, 10), m.red, 0.005, 0.0165, 0.03, [0, 0, HALF_PI]);
    }
    return g;
  },
  /** An open-ended wrench lying flat. */
  wrench: (m, fine) => {
    const g = new THREE.Group();
    add(g, box(0.12, 0.008, 0.02), m.metal, 0, 0.004, 0);
    const jaw = new THREE.TorusGeometry(0.018, 0.007, 5, 10, 5.2);
    add(g, jaw, m.metal, 0.07, 0.007, 0, [HALF_PI, 0, 0.5]).rotation.set(HALF_PI, 0, -2.6);
    const ring = fine ? new THREE.TorusGeometry(0.016, 0.006, 5, 10) : jaw;
    add(g, ring, m.metal, -0.07, 0.007, 0, [HALF_PI, 0, 0.5]);
    if (fine) add(g, box(0.05, 0.002, 0.008), m.tint, 0, 0.0085, 0);
    return g;
  },
  /** A standing frame holding an abstract pattern of plain shapes (never a photo). */
  frame: (m, fine) => {
    const g = new THREE.Group();
    const f = new THREE.Group();
    f.position.set(0, 0.015, 0);
    f.rotation.x = -0.2;
    add(f, box(0.13, 0.1, 0.012), m.metal, 0, 0.05, 0);
    add(f, box(0.11, 0.08, 0.004), m.dark, 0, 0.05, 0.005);
    add(f, box(0.05, 0.07, 0.002), m.tint, -0.027, 0.05, 0.0075);
    add(f, box(0.04, 0.032, 0.002), m.kraft, 0.03, 0.073, 0.0075);
    add(f, box(0.04, 0.03, 0.002), m.paper, 0.03, 0.03, 0.0075);
    if (fine) {
      const dot = add(f, cyl(0.009, 0.009, 0.002, 12), m.glow, 0.03, 0.05, 0.0085);
      dot.rotation.x = HALF_PI;
    }
    add(g, box(0.05, 0.075, 0.006), m.metal, 0, 0.04, -0.034, [0.45, 0, 0]);
    return g;
  },
  /** A mug with a handle and a dark drink. */
  mug: (m, fine) => {
    const g = new THREE.Group();
    add(g, cyl(0.027, 0.024, 0.065, 14), m.paper, 0, 0.0325, 0);
    add(g, cyl(0.0235, 0.0235, 0.002, 14), m.dark, 0, 0.0645, 0);
    add(g, new THREE.TorusGeometry(0.016, 0.0045, 6, 10), m.paper, 0.033, 0.034, 0);
    if (fine) add(g, cyl(0.0272, 0.0272, 0.008, 14), m.tint, 0, 0.02, 0);
    return g;
  },
  /** A short stack of books, each a little turned. */
  books: (m, fine) => {
    const g = new THREE.Group();
    const cols = [m.tint, m.red, m.blue];
    cols.forEach((c, i) => {
      const b = new THREE.Group();
      b.position.y = 0.012 + i * 0.025;
      b.rotation.y = (i - 1) * 0.14;
      add(b, box(0.12, 0.022, 0.085), c, 0, 0, 0);
      if (fine) add(b, box(0.112, 0.014, 0.006), m.paper, 0, 0, 0.0425);
      g.add(b);
    });
    return g;
  },
  /** A glowing data crystal floating over a little hexagonal plinth. */
  crystal: (m, fine) => {
    const g = new THREE.Group();
    add(g, cyl(0.04, 0.045, 0.014, 6), m.dark, 0, 0.007, 0);
    add(g, cyl(0.026, 0.03, 0.006, 6), m.glow, 0, 0.017, 0);
    const c = add(g, new THREE.OctahedronGeometry(0.03), m.crystal, 0, 0.085, 0);
    c.scale.set(1, 1.7, 1);
    c.castShadow = false;
    if (fine) {
      add(g, new THREE.OctahedronGeometry(0.011), m.crystal, 0.03, 0.06, 0.012).castShadow = false;
      add(g, new THREE.OctahedronGeometry(0.008), m.crystal, -0.028, 0.105, -0.01).castShadow =
        false;
    }
    return g;
  },
};

/** Builds one item by its kind. */
export function buildDeskItem(kind: string, mats: DeskItemMats, fine: boolean): THREE.Group {
  const build = BUILDERS[kind];
  if (!build) throw new Error(`no desk item "${kind}"`);
  const g = build(mats, fine);
  g.name = `deskItem-${kind}`;
  return g;
}
