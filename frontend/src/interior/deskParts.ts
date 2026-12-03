// The open desk's parts as plain three.js objects (no React), so tests can build and measure them:
// the curved desk slab with its trim, the two side monitors and the round pad with its glowing
// edge. Work units, x right, z toward the screen, origin at the robot's seat.
import * as THREE from "three";

import { LOOK } from "../belt/look.ts";
import { qualityPreset, type QualityLevel } from "../belt/quality.ts";
import { CURVED_DESK, PAD, SIDE_MONITOR_FOOT, SIDE_MONITOR_R } from "./deskLayout.ts";
import { SIDE_MONITOR_SIZE } from "./deskSize.ts";

export type DeskMats = ReturnType<typeof deskMaterials>;

const rad = (d: number) => (d * Math.PI) / 180;

/** The desk set's materials in the building's tint. The pad glow follows the quality level. */
export function deskMaterials(tint: string, level: QualityLevel) {
  const t = new THREE.Color(tint);
  const fx = qualityPreset(level).effectScale;
  const look = LOOK.interiors.desk;
  return {
    top: new THREE.MeshPhysicalMaterial({
      color: t.clone().multiplyScalar(0.55),
      roughness: 0.3,
      metalness: 0.2,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
    }),
    trim: new THREE.MeshBasicMaterial({
      color: t.clone().multiplyScalar(1.6 * look.deskTrimLight),
      toneMapped: false,
    }),
    // the keyboard (asteroid desks and the station's console share these)
    key: new THREE.MeshStandardMaterial({ color: 0x3d4558, roughness: 0.55, metalness: 0.2 }),
    keyGlow: new THREE.MeshBasicMaterial({
      color: t.clone().multiplyScalar(0.9),
      toneMapped: false,
    }),
    leg: new THREE.MeshStandardMaterial({ color: 0x2b313c, roughness: 0.45, metalness: 0.8 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x1a1e27, roughness: 0.45, metalness: 0.7 }),
    padTop: new THREE.MeshStandardMaterial({
      color: t.clone().multiplyScalar(0.18),
      roughness: 0.6,
      metalness: 0.5,
    }),
    padGlow: new THREE.MeshBasicMaterial({
      color: t.clone().multiplyScalar(1.4),
      transparent: true,
      opacity: Math.min(1, look.padEdgeGlow * fx),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    padHalo: new THREE.MeshBasicMaterial({
      color: t.clone().multiplyScalar(1.1),
      transparent: true,
      opacity: Math.min(1, look.padEdgeGlow * fx * 0.22),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  };
}

/** Frees a desk's material set (one set per desk, shared by every part). */
export function disposeDeskMaterials(mats: DeskMats): void {
  for (const m of Object.values(mats)) m.dispose();
}

/** The side monitors' canvas size: half on Balanced. */
export function sideCanvasSize(level: QualityLevel): { width: number; height: number } {
  const k = level === "balanced" ? 0.5 : 1;
  return { width: 256 * k, height: 384 * k };
}

/**
 * A flat ring sector standing `height` tall (bottom at y 0), about the arc centre (0, centreZ),
 * swept `sweepDeg` about +z. A bevel rounds the top edges (it adds `bevel` on every side).
 */
export function sectorGeometry(
  r0: number,
  r1: number,
  sweepDeg: number,
  height: number,
  bevel = 0,
  centreZ: number = CURVED_DESK.centreZ,
): THREE.BufferGeometry {
  const half = rad(sweepDeg / 2);
  const steps = Math.max(8, Math.round(sweepDeg / 3));
  // the shape's y is -z: rotating by -90 degrees about x turns it into z and its depth into up
  const at = (r: number, a: number) => new THREE.Vector2(r * Math.sin(a), -r * Math.cos(a));
  const shape = new THREE.Shape();
  for (let i = 0; i <= steps; i++) {
    const p = at(r1, -half + (2 * half * i) / steps);
    if (i === 0) shape.moveTo(p.x, p.y);
    else shape.lineTo(p.x, p.y);
  }
  for (let i = steps; i >= 0; i--) {
    const p = at(r0, -half + (2 * half * i) / steps);
    shape.lineTo(p.x, p.y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: 0,
    bevelSegments: 3,
    curveSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bevel, centreZ);
  return geo;
}

const named = <T extends THREE.Object3D>(o: T, name: string): T => {
  o.name = name;
  return o;
};

const KEY_ROWS = 5;
const KEY_COLS = 14;

/**
 * The keyboard: a base, the keys as one instanced mesh (near only) and a thin tint backlight.
 * Centred on its own origin, lying flat (the base's top 0.009 above it).
 */
/** Frees what a built group owns on the GPU: every geometry, and the instance buffer of each InstancedMesh. */
export function disposeParts(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh | THREE.InstancedMesh;
    m.geometry?.dispose();
    if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
  });
}

export function buildKeyboard(mats: DeskMats, near: boolean): THREE.Group {
  const g = named(new THREE.Group(), "keyboard");
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.018, 0.25), mats.frame);
  base.castShadow = true;
  g.add(base);
  if (near) {
    const keys = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.034, 0.012, 0.03),
      mats.key,
      KEY_ROWS * KEY_COLS + 1,
    );
    const o = new THREE.Object3D();
    let i = 0;
    for (let r = 0; r < KEY_ROWS; r++) {
      for (let c = 0; c < KEY_COLS; c++) {
        o.position.set((c - (KEY_COLS - 1) / 2) * 0.04, 0.012, (r - (KEY_ROWS - 1) / 2) * 0.036);
        o.scale.set(1, 1, 1);
        o.updateMatrix();
        keys.setMatrixAt(i++, o.matrix);
      }
    }
    o.position.set(0, 0.012, ((KEY_ROWS + 1) / 2) * 0.036);
    o.scale.set(6, 1, 1);
    o.updateMatrix();
    keys.setMatrixAt(i, o.matrix);
    keys.instanceMatrix.needsUpdate = true;
    g.add(keys);
  }
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.004, 0.003), mats.keyGlow);
  glow.position.set(0, -0.006, -0.126);
  g.add(glow);
  return g;
}

/** The curved desk: slab with a rounded lip, a thin light under the front edge, legs, cable tray. */
export function buildCurvedDesk(mats: DeskMats, near: boolean): THREE.Group {
  const { innerR, depth, sweepDeg, topY, centreZ } = CURVED_DESK;
  const outer = innerR + depth;
  const g = named(new THREE.Group(), "curvedDeskGroup");
  const slab = named(
    new THREE.Mesh(sectorGeometry(innerR, outer, sweepDeg, 0.04, 0.01), mats.top),
    "curvedDesk",
  );
  slab.position.y = topY - 0.04;
  slab.castShadow = slab.receiveShadow = true;
  const trim = named(
    new THREE.Mesh(sectorGeometry(innerR - 0.016, innerR + 0.05, sweepDeg - 1, 0.012), mats.trim),
    "deskTrim",
  );
  trim.position.y = topY - 0.056;
  g.add(slab, trim);
  // two legs near the ends of the arc, running across it, with feet
  for (const s of [-1, 1]) {
    const a = rad(s * (sweepDeg / 2 - 14));
    const mid = innerR + depth / 2;
    const leg = named(new THREE.Group(), "deskLeg");
    leg.position.set(mid * Math.sin(a), 0, centreZ + mid * Math.cos(a));
    leg.rotation.y = a;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, topY - 0.04, depth - 0.1), mats.leg);
    post.position.y = (topY - 0.04) / 2;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.024, depth), mats.leg);
    foot.position.y = 0.012;
    leg.add(post, foot);
    g.add(leg);
  }
  if (near) {
    const tray = named(
      new THREE.Mesh(sectorGeometry(outer - 0.1, outer - 0.04, sweepDeg - 40, 0.04), mats.leg),
      "cableTray",
    );
    tray.position.y = topY - 0.1;
    g.add(tray);
  }
  return g;
}

/** A slim vertical monitor on a stand, turned toward the arc centre and leaning back a little. */
export function buildSideMonitor(
  side: "left" | "right",
  mats: DeskMats,
  screen: THREE.Material,
): THREE.Group {
  const s = side === "left" ? -1 : 1;
  const a = rad(s * 45);
  const { width: w, height: h } = SIDE_MONITOR_SIZE;
  const g = named(new THREE.Group(), side === "left" ? "sideMonitorLeft" : "sideMonitorRight");
  g.position.set(
    SIDE_MONITOR_R * Math.sin(a),
    CURVED_DESK.topY,
    CURVED_DESK.centreZ + SIDE_MONITOR_R * Math.cos(a),
  );
  g.rotation.y = a + Math.PI; // its front looks back toward the arc centre
  const foot = new THREE.Mesh(
    new THREE.BoxGeometry(SIDE_MONITOR_FOOT.width, 0.02, SIDE_MONITOR_FOOT.depth),
    mats.frame,
  );
  foot.position.y = 0.01;
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.03), mats.leg);
  neck.position.set(0, 0.08, 0);
  const panel = new THREE.Group();
  panel.position.y = 0.14;
  panel.rotation.x = -0.1;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, h + 0.04, 0.03), mats.frame);
  body.position.y = h / 2;
  const face = named(new THREE.Mesh(new THREE.PlaneGeometry(w, h), screen), "sideScreen");
  face.position.set(0, h / 2, 0.0165);
  panel.add(body, face);
  g.add(foot, neck, panel);
  return g;
}

/** The round platform under the desk and chair, with a soft glowing edge (additive, no bloom). */
export function buildPad(mats: DeskMats): THREE.Group {
  const thick = 0.03;
  const g = named(new THREE.Group(), "pad");
  const top = named(
    new THREE.Mesh(new THREE.CylinderGeometry(PAD.radius, PAD.radius, thick, 96), mats.padTop),
    "padTop",
  );
  top.position.y = thick / 2;
  top.receiveShadow = true;
  const flat = (r0: number, r1: number, mat: THREE.Material, name: string, y: number) => {
    const m = named(new THREE.Mesh(new THREE.RingGeometry(r0, r1, 96), mat), name);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.renderOrder = 2;
    return m;
  };
  g.add(
    top,
    flat(PAD.radius - 0.25, PAD.radius, mats.padHalo, "padEdgeHalo", thick + 0.002),
    flat(PAD.radius - PAD.edgeGlowWidth, PAD.radius, mats.padGlow, "padEdgeGlow", thick + 0.003),
  );
  return g;
}

/** Marks every part as belonging to a building (a click on it opens that building). */
export function stampBuilding(root: THREE.Object3D, id: string): void {
  root.traverse((o) => {
    if (o !== root) o.userData.buildingId = id;
  });
}
