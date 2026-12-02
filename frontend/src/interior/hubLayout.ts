// The hub's furniture as numbers: the navigation column, floor inlays, wall panels
// and ribs, light strips, screens, doorway frames and the hatch frame. Pure (three.js
// maths only), so the camera routes can be checked against it in Node, and the 3D
// hub (StationInterior.tsx) builds every solid piece from these same numbers.
//
// Heights are measured from the hub's floor (FLOOR_Y). Plan angles: face i of the
// octagon is centred on angle i·π/4, measured from +z (the hatch) toward +x (the
// Vault), so face 0 is the hatch, face 2 the Vault's hallway, face 6 Mission
// Control's. hubSolids() and hubClearance() work in station coordinates.
import * as THREE from "three";

import { FLOOR_Y, HALL, HATCH, HUB } from "./stationLayout.ts";

/** Angle between neighbouring faces. */
export const STEP = Math.PI / 4;
/** Distance from the hub's centre to a corner of the octagon. */
export const CORNER = HUB.radius / Math.cos(Math.PI / 8);
/** Length of one octagon side. */
export const SIDE = 2 * HUB.radius * Math.tan(Math.PI / 8);

/** Which faces are open: the hatch (0) and the two hallways (2: Vault, 6: Mission Control). */
export const HATCH_FACE = 0;
export const HALL_FACES = [2, 6] as const;
/** Faces with a solid wall. */
export const WALL_FACES = [1, 3, 4, 5, 7] as const;

/** The raised wall panels the renderer draws on each solid face: [bottom, top] heights. */
export const WALL_PANEL_BANDS: readonly (readonly [number, number])[] = [
  [0.4, 0.98],
  [1.02, 1.94],
  [1.98, 2.38],
];

export type HubScreen = {
  face: number;
  kind: "bars" | "wave";
  /** Offset along the face (to the right when facing the wall from inside). */
  along: number;
  /** Centre height above the floor. */
  y: number;
  width: number;
  height: number;
};

export const HUB_FEATURES = {
  /** The navigation column's solid pedestal (a hologram floats above it). */
  column: { radius: 0.55, height: 0.9 },
  /**
   * The hologram's envelope above the pedestal. Kept low: the room-to-room flights
   * cross about 0.55 from the centre at about 1.6 above the floor.
   */
  holo: { radius: 0.38, base: 0.96, top: 1.18 },
  /** A shallow light fitting on the ceiling over the column. */
  ceilingEmitter: { radius: 0.55, depth: 0.18 },
  /** Floor inlays: glowing rings (radius) and radial lines between the first and last ring. */
  floor: { rings: [0.78, 1.5, 2.3], ringWidth: 0.03, radialLines: 8, lineWidth: 0.025 },
  /** Wall panelling: one panel per octagon face, ribs at the corners. */
  panels: {
    count: 8,
    ribAngles: Array.from({ length: 8 }, (_, i) => (i + 0.5) * STEP),
    ribWidth: 0.16,
    ribDepth: 0.14,
  },
  /** Recessed light strips along the solid walls (heights above the floor). */
  lightStrips: { heights: [0.3, 2.45], thickness: 0.035 },
  /**
   * Wall screens (moving bars or waveform panels). Face 4 faces the hatch, so it is seen
   * from the dock.
   */
  screens: [
    { face: 4, kind: "bars", along: 0, y: 1.45, width: 0.62, height: 0.93 },
    { face: 4, kind: "wave", along: -0.8, y: 1.4, width: 0.42, height: 0.63 },
    { face: 4, kind: "wave", along: 0.8, y: 1.4, width: 0.42, height: 0.63 },
    { face: 3, kind: "bars", along: 0, y: 1.4, width: 0.55, height: 0.82 },
    { face: 5, kind: "wave", along: 0, y: 1.4, width: 0.55, height: 0.82 },
    { face: 1, kind: "wave", along: 0.1, y: 1.35, width: 0.48, height: 0.72 },
    { face: 7, kind: "bars", along: -0.1, y: 1.35, width: 0.48, height: 0.72 },
  ] as readonly HubScreen[],
  /** Screens stand this far in front of the wall's inner face, and are this deep. */
  screenInset: { gap: 0.02, depth: 0.05 },
  /**
   * Hallway doorway frames: jamb width, frame depth through the wall, gap left round the
   * opening.
   */
  doorFrame: { jamb: 0.18, lintel: 0.3, depth: 0.26, gap: 0.01 },
  /** The hatch: a round opening in the +z bulkhead, a heavy frame and a lit ring round it. */
  hatch: {
    openingRadius: 0.88,
    frameRadius: 0.96,
    frameTube: 0.08,
    ringRadius: 1.13,
    ringTube: 0.025,
    bolts: 12,
  },
  /** Wall thickness (the walls are centred on the apothem, HUB.radius). */
  wall: 0.1,
} as const;

export type HubSolid = { name: string; box: THREE.Box3 };

/** Face-local (u along the face, w out from the centre) → station x, z. */
function faceToWorld(face: number, u: number, w: number): [number, number] {
  const a = face * STEP;
  return [u * Math.cos(a) + w * Math.sin(a), -u * Math.sin(a) + w * Math.cos(a)];
}

/** Station x, z → face-local u (along) and w (outward). */
function worldToFace(face: number, x: number, z: number): [number, number] {
  const a = face * STEP;
  return [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
}

/** Axis-aligned box of a face-local box (corners turned into station coordinates). */
function faceBox(
  face: number,
  u: [number, number],
  y: [number, number],
  w: [number, number],
): THREE.Box3 {
  const b = new THREE.Box3();
  for (const uu of u)
    for (const ww of w) {
      const [x, z] = faceToWorld(face, uu, ww);
      b.expandByPoint(new THREE.Vector3(x, FLOOR_Y + y[0], z));
      b.expandByPoint(new THREE.Vector3(x, FLOOR_Y + y[1], z));
    }
  return b;
}

/** Face-local extent of a screen (its frame included). */
export function screenExtent(s: HubScreen) {
  const { gap, depth } = HUB_FEATURES.screenInset;
  const inner = HUB.radius - HUB_FEATURES.wall / 2;
  return {
    u: [s.along - s.width / 2 - 0.03, s.along + s.width / 2 + 0.03] as [number, number],
    y: [s.y - s.height / 2 - 0.03, s.y + s.height / 2 + 0.03] as [number, number],
    w: [inner - gap - depth, inner - gap] as [number, number],
  };
}

/** Doorway frame pieces for one hallway face, face-local (u across the opening). */
export function doorFramePieces() {
  const { jamb, lintel, depth, gap } = HUB_FEATURES.doorFrame;
  const hw = HALL.width / 2;
  const w: [number, number] = [HUB.radius - depth / 2, HUB.radius + depth / 2];
  return [
    { name: "jamb left", u: [-hw - gap - jamb, -hw - gap], y: [0, HALL.height + gap], w },
    { name: "jamb right", u: [hw + gap, hw + gap + jamb], y: [0, HALL.height + gap], w },
    {
      name: "lintel",
      u: [-hw - gap - jamb, hw + gap + jamb],
      y: [HALL.height + gap, HALL.height + gap + lintel],
      w,
    },
  ] as { name: string; u: [number, number]; y: [number, number]; w: [number, number] }[];
}

/**
 * Every solid piece small enough to bump into, as station-space boxes (walls are handled
 * apart).
 */
export function hubSolids(): HubSolid[] {
  const F = HUB_FEATURES;
  const out: HubSolid[] = [];
  const cyl = (name: string, r: number, y0: number, y1: number) =>
    out.push({
      name,
      box: new THREE.Box3(
        new THREE.Vector3(-r, FLOOR_Y + y0, -r),
        new THREE.Vector3(r, FLOOR_Y + y1, r),
      ),
    });
  cyl("column", F.column.radius, 0, F.column.height);
  cyl("hologram", F.holo.radius, F.holo.base, F.holo.top);
  cyl("ceiling light", F.ceilingEmitter.radius, HUB.height - F.ceilingEmitter.depth, HUB.height);
  // Ribs: a post in each corner, its inner face just proud of the walls.
  const { ribWidth } = F.panels;
  F.panels.ribAngles.forEach((a, i) => {
    const r = CORNER - 0.02; // centred on the corner, so it clears the openings beside it
    const c = new THREE.Vector3(Math.sin(a) * r, FLOOR_Y + HUB.height / 2, Math.cos(a) * r);
    const half = ribWidth / 2;
    out.push({
      name: `rib ${i}`,
      box: new THREE.Box3().setFromCenterAndSize(
        c,
        new THREE.Vector3(2 * half, HUB.height, 2 * half),
      ),
    });
  });
  for (const [i, s] of F.screens.entries()) {
    const e = screenExtent(s);
    out.push({ name: `screen ${i}`, box: faceBox(s.face, e.u, e.y, e.w) });
  }
  for (const face of HALL_FACES)
    for (const p of doorFramePieces())
      out.push({ name: `door ${face} ${p.name}`, box: faceBox(face, p.u, p.y, p.w) });
  return out;
}

/** The three openings the camera uses, in station coordinates. */
export function hubOpenings() {
  const hw = HALL.width / 2;
  const hallways = HALL_FACES.map((face) =>
    faceBox(face, [-hw, hw], [0.02, HALL.height], [HUB.radius - 0.3, HUB.radius + 0.3]),
  );
  return {
    hatch: {
      radius: HUB_FEATURES.hatch.openingRadius,
      centreY: HATCH.centreY,
      zMin: HUB.radius - 0.3,
      zMax: HUB.radius + 0.3,
    },
    hallways,
  };
}

const solids = hubSolids();
const boxDistance = (b: THREE.Box3, p: THREE.Vector3) => b.distanceToPoint(p);

/** Distance from p to a vertical capped cylinder on the y axis. */
function cylinderDistance(p: THREE.Vector3, r: number, y0: number, y1: number) {
  const out = Math.max(0, Math.hypot(p.x, p.z) - r);
  const up = Math.max(0, FLOOR_Y + y0 - p.y, p.y - (FLOOR_Y + y1));
  return Math.hypot(out, up);
}

/** Distance from p (station coordinates) to the nearest solid part of the hub. */
export function hubClearance(p: THREE.Vector3): number {
  const F = HUB_FEATURES;
  const t = F.wall / 2;
  let d = Math.min(p.y - FLOOR_Y, FLOOR_Y + HUB.height - p.y);
  d = Math.min(d, cylinderDistance(p, F.column.radius, 0, F.column.height));
  d = Math.min(d, cylinderDistance(p, F.holo.radius, F.holo.base, F.holo.top));
  const e = F.ceilingEmitter;
  d = Math.min(d, cylinderDistance(p, e.radius, HUB.height - e.depth, HUB.height));
  // Solid wall faces: slabs centred on the apothem.
  const yOut = Math.max(0, FLOOR_Y - p.y, p.y - (FLOOR_Y + HUB.height));
  for (const face of WALL_FACES) {
    const [u, w] = worldToFace(face, p.x, p.z);
    const du = Math.max(0, Math.abs(u) - SIDE / 2);
    const dw = Math.max(0, Math.abs(w - HUB.radius) - t);
    d = Math.min(d, Math.hypot(du, dw, yOut));
  }
  // The hatch bulkhead: a slab with a round hole on the hatch's axis.
  {
    const [u, w] = worldToFace(HATCH_FACE, p.x, p.z);
    const fromAxis = Math.hypot(u, p.y - HATCH.centreY);
    const dw = Math.max(0, Math.abs(w - HUB.radius) - t);
    const du = Math.max(0, Math.abs(u) - SIDE / 2);
    const slab =
      fromAxis < F.hatch.openingRadius
        ? Math.hypot(F.hatch.openingRadius - fromAxis, dw)
        : Math.hypot(du, dw, yOut);
    d = Math.min(d, slab);
    // The frame: a torus round the opening, just inside the bulkhead.
    const torus =
      Math.hypot(fromAxis - F.hatch.frameRadius, w - (HUB.radius - t)) - F.hatch.frameTube;
    d = Math.min(d, Math.max(0, torus));
  }
  for (const s of solids) d = Math.min(d, boxDistance(s.box, p));
  return Math.max(0, d);
}
