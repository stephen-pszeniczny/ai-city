// The station rooms' shell as plain three.js objects (no React), so tests can build and measure
// it: light panelled walls with seams, structural ribs and recessed light strips, a skirting
// trim, warm light coves along the ceiling, and the framed windows from ROOM_WINDOWS (the sky
// shows through them). Room coordinates: origin on the floor under the robot, window toward +z.
// The Vault gets warmer, gold-trimmed finishes. Balanced skips the window glow pass.
import * as THREE from "three";

import { LOOK } from "../belt/look.ts";
import { qualityPreset, type QualityLevel } from "../belt/quality.ts";
import {
  doorSide,
  FAR_RIBS,
  ROOM_DOOR as DOOR,
  ROOM_SIZE,
  roomMidX,
  roomSpanX,
  roomWindowRects,
} from "./stationLayout.ts";

type Module = "planner" | "finance";

/** The wall-panel canvases' size: half on Balanced. */
export function panelCanvasSize(level: QualityLevel): { width: number; height: number } {
  const k = level === "balanced" ? 0.5 : 1;
  return { width: 256 * k, height: 384 * k };
}

/** Does this quality level draw the glow round the windows? */
export const windowGlowOn = (level: QualityLevel) => qualityPreset(level).effectScale >= 1;

const WALL_T = 0.1;
const FRAME_T = 0.05;
const FRAME_D = 0.16;

/** The room's materials in the building's tint (one set, freed by the parent). */
export function roomMaterials(id: Module, tint: string, level: QualityLevel) {
  const t = new THREE.Color(tint);
  const vault = id === "finance";
  const look = LOOK.interiors.room;
  const strip = look.stripLight;
  const std = (color: number, roughness: number, metalness: number) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  return {
    wall: std(vault ? 0xcbbfa6 : 0xb4bdcc, 0.62, 0.2),
    ceiling: std(vault ? 0xd9cfba : 0xd7dce6, 0.7, 0.1),
    floor: std(vault ? 0x211e1a : 0x1b2029, 0.55, 0.45),
    skirting: std(vault ? 0x4a3d22 : 0x2a303d, 0.4, 0.7),
    rib: std(vault ? 0xa8996f : 0x8f99ab, 0.5, 0.45),
    seam: std(vault ? 0x6a5d44 : 0x5b6478, 0.7, 0.3),
    frame: std(vault ? 0x3a3326 : 0x2d3442, 0.4, 0.8),
    gold: std(0xd19a35, 0.3, 1),
    cove: new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfff1dc).multiplyScalar(1.3 * look.coveLight),
      toneMapped: false,
    }),
    strip: new THREE.MeshBasicMaterial({
      color: t.clone().multiplyScalar(1.3 * strip),
      toneMapped: false,
    }),
    ceilingLight: new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfff1dc).multiplyScalar(1.3),
      toneMapped: false,
    }),
    glass: new THREE.MeshBasicMaterial({
      color: 0x9fb6ff,
      transparent: true,
      opacity: 0.05,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    glow: new THREE.MeshBasicMaterial({
      color: 0x9fb6ff,
      transparent: true,
      opacity: Math.min(1, look.windowGlow * qualityPreset(level).effectScale),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
  };
}
export type RoomMats = ReturnType<typeof roomMaterials>;

/** Frees a room's material set. */
export function disposeRoomMaterials(mats: RoomMats): void {
  for (const m of Object.values(mats)) m.dispose();
}

function box(
  parent: THREE.Object3D,
  name: string,
  mat: THREE.Material,
  size: [number, number, number],
  at: [number, number, number],
) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
  m.name = name;
  m.position.set(...at);
  parent.add(m);
  return m;
}

/**
 * A wall along x at depth z with a band of openings (all from y0 to y1): solid below and above
 * the band and between the openings.
 */
function bandWall(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x0: number,
  x1: number,
  z: number,
  y0: number,
  y1: number,
  holes: { x0: number; x1: number }[],
) {
  const H = ROOM_SIZE.height;
  const mid = (x0 + x1) / 2;
  box(parent, "wall", mat, [x1 - x0, y0, WALL_T], [mid, y0 / 2, z]);
  box(parent, "wall", mat, [x1 - x0, H - y1, WALL_T], [mid, (y1 + H) / 2, z]);
  const edges = [...holes].sort((a, b) => a.x0 - b.x0);
  let from = x0;
  for (const h of [...edges, { x0: x1, x1 }]) {
    if (h.x0 - from > 1e-6) {
      box(
        parent,
        "wall",
        mat,
        [h.x0 - from, y1 - y0, WALL_T],
        [(from + h.x0) / 2, (y0 + y1) / 2, z],
      );
    }
    from = h.x1;
  }
}

/** One window: the glass, a frame round the opening and (High only) a soft spill of light on the wall. */
function windowGroup(
  mats: RoomMats,
  r: { x0: number; x1: number; y0: number; y1: number; wall: "window" | "back" },
  index: number,
  glow: boolean,
) {
  const front = r.wall === "window";
  const z = front ? ROOM_SIZE.front : ROOM_SIZE.back;
  // toward the inside of the room
  const inward = front ? -1 : 1;
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  const g = new THREE.Group();
  g.name = "roomWindow";
  g.userData.index = index;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mats.glass);
  glass.name = "windowGlass";
  glass.position.set(cx, cy, z);
  g.add(glass);
  const fz = z + inward * 0.02;
  box(
    g,
    "windowFrame",
    mats.frame,
    [w + 2 * FRAME_T, FRAME_T, FRAME_D],
    [cx, r.y1 + FRAME_T / 2, fz],
  );
  box(
    g,
    "windowFrame",
    mats.frame,
    [w + 2 * FRAME_T, FRAME_T, FRAME_D],
    [cx, r.y0 - FRAME_T / 2, fz],
  );
  for (const s of [-1, 1]) {
    box(
      g,
      "windowFrame",
      mats.frame,
      [FRAME_T, h, FRAME_D],
      [cx + (s * (w + FRAME_T)) / 2, cy, fz],
    );
  }
  // A thin light line round the lower edge of the opening.
  box(g, "windowLight", mats.strip, [w, 0.012, 0.02], [cx, r.y0 + 0.01, z + inward * 0.05]);
  if (glow) {
    const halo = new THREE.Group();
    halo.name = "windowGlow";
    [0.1, 0.22].forEach((margin, i) => {
      const outer = new THREE.Shape();
      const hw = w / 2 + margin;
      const hh = h / 2 + margin;
      outer.moveTo(-hw, -hh);
      outer.lineTo(hw, -hh);
      outer.lineTo(hw, hh);
      outer.lineTo(-hw, hh);
      outer.closePath();
      const hole = new THREE.Path();
      const iw = w / 2 + (i ? 0.1 : 0);
      const ih = h / 2 + (i ? 0.1 : 0);
      hole.moveTo(-iw, -ih);
      hole.lineTo(-iw, ih);
      hole.lineTo(iw, ih);
      hole.lineTo(iw, -ih);
      hole.closePath();
      outer.holes.push(hole);
      const ring = new THREE.Mesh(new THREE.ShapeGeometry(outer), mats.glow);
      ring.name = "windowGlowRing";
      ring.position.set(cx, cy, z + inward * (0.055 + i * 0.001));
      ring.renderOrder = 2;
      halo.add(ring);
    });
    g.add(halo);
  }
  return g;
}

/**
 * The whole shell: floor with seams, ceiling with coves and a light panel, the four walls (the
 * door wall with its opening onto the hallway), skirting, ribs, seams and light strips, and the
 * windows. The wall displays and the Vault's deposit boxes are added by the parent.
 */
export function buildRoomWalls(id: Module, mats: RoomMats, level: QualityLevel): THREE.Group {
  const { back: BACK, front: FRONT, height: H } = ROOM_SIZE;
  const side = doorSide(id);
  const vault = id === "finance";
  const [lo, hi] = roomSpanX(id);
  const mid = roomMidX(id);
  const depth = FRONT - BACK;
  const midZ = (BACK + FRONT) / 2;
  const g = new THREE.Group();
  g.name = "roomWalls";
  const skirtMat = mats.skirting;
  const glow = windowGlowOn(level);

  // Floor, with seams between the floor plates; the Vault's gold ring round the desk.
  box(g, "floor", mats.floor, [hi - lo, 0.1, depth], [mid, -0.05, midZ]);
  for (let k = -2; k <= 2; k++) {
    box(g, "floorSeam", mats.seam, [0.012, 0.004, depth - 0.2], [mid + k * 1.1, 0.002, midZ]);
  }
  for (const z of [-1.9, -0.8, 0.3, 1.4]) {
    box(g, "floorSeam", mats.seam, [hi - lo - 0.2, 0.004, 0.012], [mid, 0.002, z]);
  }
  if (vault) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.32, 64), mats.gold);
    ring.name = "floorRing";
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.004;
    g.add(ring);
  }

  // Ceiling with a recessed light panel and a cove along each wall.
  box(g, "ceiling", mats.ceiling, [hi - lo, 0.1, depth], [mid, H + 0.05, midZ]);
  // A dropped soffit round the edge (the coves sit on it), then a grid of recessed plates with
  // seams between them and three long light troughs running front to back.
  const SOF = 0.3;
  const SOF_DROP = 0.1;
  box(
    g,
    "ceilingSoffit",
    mats.frame,
    [hi - lo, SOF_DROP, SOF],
    [mid, H - SOF_DROP / 2, FRONT - SOF / 2],
  );
  box(
    g,
    "ceilingSoffit",
    mats.frame,
    [hi - lo, SOF_DROP, SOF],
    [mid, H - SOF_DROP / 2, BACK + SOF / 2],
  );
  box(
    g,
    "ceilingSoffit",
    mats.frame,
    [SOF, SOF_DROP, depth],
    [lo + SOF / 2, H - SOF_DROP / 2, midZ],
  );
  box(
    g,
    "ceilingSoffit",
    mats.frame,
    [SOF, SOF_DROP, depth],
    [hi - SOF / 2, H - SOF_DROP / 2, midZ],
  );
  const cx0 = lo + SOF;
  const cx1 = hi - SOF;
  const cz0 = BACK + SOF;
  const cz1 = FRONT - SOF;
  const COLS = 4;
  const ROWS = 3;
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS; r++) {
      const pw = (cx1 - cx0) / COLS;
      const pd = (cz1 - cz0) / ROWS;
      box(
        g,
        "ceilingPlate",
        mats.ceiling,
        [pw - 0.04, 0.012, pd - 0.04],
        [cx0 + pw * (c + 0.5), H - 0.006, cz0 + pd * (r + 0.5)],
      );
    }
  }
  for (let c = 1; c < COLS; c++) {
    box(
      g,
      "ceilingSeam",
      mats.seam,
      [0.014, 0.01, cz1 - cz0],
      [cx0 + ((cx1 - cx0) / COLS) * c, H - 0.002, (cz0 + cz1) / 2],
    );
  }
  for (let r = 1; r < ROWS; r++) {
    box(
      g,
      "ceilingSeam",
      mats.seam,
      [cx1 - cx0, 0.01, 0.014],
      [(cx0 + cx1) / 2, H - 0.002, cz0 + ((cz1 - cz0) / ROWS) * r],
    );
  }
  for (const dx of [-1.4, 0, 1.4]) {
    const x = mid + dx;
    box(
      g,
      "ceilingTroughHousing",
      mats.frame,
      [0.26, 0.04, cz1 - cz0 - 0.4],
      [x, H - 0.02, (cz0 + cz1) / 2],
    );
    box(
      g,
      "ceilingTrough",
      mats.ceilingLight,
      [0.14, 0.012, cz1 - cz0 - 0.5],
      [x, H - 0.046, (cz0 + cz1) / 2],
    );
  }
  const cove = (
    name: string,
    along: "x" | "z",
    len: number,
    at: [number, number],
    facing: number,
  ) => {
    const c = new THREE.Group();
    c.name = name;
    const size = (a: number, b: number, d: number): [number, number, number] =>
      along === "x" ? [a, b, d] : [d, b, a];
    const off = (n: number): [number, number, number] =>
      along === "x" ? [at[0], H - 0.08, at[1] + facing * n] : [at[0] + facing * n, H - 0.08, at[1]];
    box(c, "coveLedge", mats.frame, size(len, 0.05, 0.16), off(0.08));
    box(c, "coveLight", mats.cove, size(len - 0.1, 0.012, 0.05), off(0.1));
    g.add(c);
  };
  cove("ceilingCove", "x", hi - lo, [mid, FRONT - 0.06], -1);
  cove("ceilingCove", "x", hi - lo, [mid, BACK + 0.05], 1);
  cove("ceilingCove", "z", depth, [-side * ROOM_SIZE.far + 0.05, midZ], side);
  cove("ceilingCove", "z", depth, [side * ROOM_SIZE.near - 0.05, midZ], -side);

  // Front wall (windows) and back wall (clerestory).
  const rects = roomWindowRects(id);
  const front = rects.filter((r) => r.wall === "window");
  const back = rects.filter((r) => r.wall === "back");
  const yBand = (rs: typeof rects) =>
    [Math.min(...rs.map((r) => r.y0)), Math.max(...rs.map((r) => r.y1))] as const;
  const [fy0, fy1] = yBand(front);
  const [by0, by1] = yBand(back);
  bandWall(g, mats.wall, lo, hi, FRONT, fy0, fy1, front);
  bandWall(g, mats.wall, lo, hi, BACK, by0, by1, back);
  rects.forEach((r, i) => g.add(windowGroup(mats, r, i, glow)));
  // A light line under the front windows and gold on the Vault's header.
  box(g, "lightStrip", mats.strip, [hi - lo - 0.3, 0.012, 0.02], [mid, fy0 - 0.06, FRONT - 0.07]);
  if (vault)
    box(g, "trimGold", mats.gold, [hi - lo - 0.3, 0.03, 0.02], [mid, H - 0.17, FRONT - 0.07]);

  // Far side wall: solid, with ribs between the displays, seams and a light strip.
  const farX = -side * ROOM_SIZE.far;
  box(g, "wall", mats.wall, [WALL_T, H, depth], [farX, H / 2, midZ]);
  const inFar = farX + side * (WALL_T / 2);
  for (const z of FAR_RIBS) {
    box(g, "wallRib", mats.rib, [0.05, H - 0.1, 0.14], [inFar + side * 0.025, H / 2, z]);
  }
  // A seam 0.4 beyond each end rib.
  for (const z of [FAR_RIBS[0]! - 0.4, FAR_RIBS[FAR_RIBS.length - 1]! + 0.4]) {
    box(g, "wallSeam", mats.seam, [0.008, H - 0.3, 0.012], [inFar + side * 0.004, H / 2, z]);
  }
  box(
    g,
    "lightStrip",
    mats.strip,
    [0.02, 0.03, depth - 0.5],
    [inFar + side * 0.01, H - 0.42, midZ],
  );
  box(g, "skirting", skirtMat, [0.04, 0.12, depth], [inFar + side * 0.02, 0.06, midZ]);

  // Door side wall: an opening onto the hallway, with skirting on both sides of it.
  const doorX = side * ROOM_SIZE.near;
  const inDoor = doorX - side * (WALL_T / 2);
  for (const [z0, z1] of [
    [BACK, -DOOR.half],
    [DOOR.half, FRONT],
  ] as const) {
    box(g, "wall", mats.wall, [WALL_T, H, z1 - z0], [doorX, H / 2, (z0 + z1) / 2]);
    box(
      g,
      "skirting",
      skirtMat,
      [0.04, 0.12, z1 - z0],
      [inDoor - side * 0.02, 0.06, (z0 + z1) / 2],
    );
  }
  box(g, "wall", mats.wall, [WALL_T, H - DOOR.top, DOOR.half * 2], [doorX, (DOOR.top + H) / 2, 0]);
  box(
    g,
    "wallSeam",
    mats.seam,
    [0.008, H - 0.3, 0.012],
    [inDoor - side * 0.004, H / 2, BACK + 0.75],
  );
  box(
    g,
    "lightStrip",
    mats.strip,
    [0.02, 0.03, DOOR.half * 2],
    [inDoor - side * 0.01, DOOR.top + 0.06, 0],
  );
  if (!vault) {
    for (const s of [-1, 1]) {
      box(g, "doorPost", mats.frame, [0.16, DOOR.top, 0.1], [doorX, DOOR.top / 2, s * DOOR.half]);
    }
  }

  // Back wall: seams below the clerestory, ribs at the sides, a skirting, and the strip under it.
  for (let k = -2; k <= 2; k++) {
    box(
      g,
      "wallSeam",
      mats.seam,
      [0.012, by0 - 0.2, 0.008],
      [mid + k * 0.9, by0 / 2 + 0.05, BACK + WALL_T / 2 + 0.004],
    );
  }
  for (const x of [-2.1, 2.1]) {
    box(g, "wallRib", mats.rib, [0.14, H - 0.1, 0.05], [mid + x, H / 2, BACK + WALL_T / 2 + 0.025]);
  }
  box(g, "skirting", skirtMat, [hi - lo, 0.12, 0.04], [mid, 0.06, BACK + WALL_T / 2 + 0.02]);
  box(g, "skirting", skirtMat, [hi - lo, 0.12, 0.04], [mid, 0.06, FRONT - WALL_T / 2 - 0.02]);
  return g;
}
