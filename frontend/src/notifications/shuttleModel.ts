// The notification shuttle's model, built once from the rocket kit's own parts so it reads
// as one of the traffic rockets: the family's pale plated hull, blue tint, seam colour, swept
// fins, hot-glow engine bells and lights all come from rocketKit.ts. What is the shuttle's own
// is the framed glass cockpit with a small robot inside, and its proportions (three bells, a
// short ogive nose). Local +z is the nose and the length is SHUTTLE_LENGTH, nozzle tip to nose
// tip, so the banner's proportions (see Shuttle.tsx) hold. Nothing here takes a click. Its own
// geometry and materials go through `keep` so the caller can free them; the kit's shared
// materials are never disposed here.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { LOOK } from "../belt/look.ts";
import type { Kit } from "../belt/materials.ts";
import { qualityPreset } from "../belt/quality.ts";
import {
  BELL_SHARE,
  bellGeometries,
  finGeometry,
  hullMaterial,
  lathe,
  lightMaterials,
  noseProfile,
  seamMaterial,
  strobeOn,
  tintMaterial,
} from "../belt/traffic/rocketKit.ts";
import { createTrails } from "../belt/traffic/trails.ts";

export const SHUTTLE_LENGTH = 3.5;
const R = 0.46; // hull radius
const L2 = SHUTTLE_LENGTH / 2;
const BELL_LEN = SHUTTLE_LENGTH * BELL_SHARE;
const BACK = -L2 + BELL_LEN * 0.75; // the hull's tail plane, as the rockets have it
const NOSE_FROM = 1.0;
/** The blue of the shuttle's nose, fins and stripe: the family's tint material in royal blue. */
export const SHUTTLE_BLUE = "#3456e0";
/** The cockpit's two windows seen from the side: the robot's head centre sits inside this rectangle. */
export const SHUTTLE_WINDOW = { zMin: 0.45, zMax: 1.0, yMin: -0.15, yMax: 0.32, radius: R };

export type ShuttleModel = {
  group: THREE.Group;
  robot: THREE.Object3D;
  nozzles: THREE.Object3D[];
  /** The projector lenses, port and starboard: where the banner's light cone starts. */
  emitters: THREE.Object3D[];
  /** Pieces animate() moves, found once at build time. */
  head: THREE.Object3D;
  strobe: THREE.Object3D;
  /** Where in its blink cycle the strobe starts (0 to 1). */
  phase: number;
};

type Piece = { geo: THREE.BufferGeometry; mat: THREE.Material; m: THREE.Matrix4 };

/** The angle round the axis (0 at the bottom, pi at the top) where the hull's surface is at height y. */
const arcAt = (y: number) => Math.acos(-y / R);
/** Where "up the side" is at angle a around the axis (a = 0 points to +y). */
const around = (a: number, r: number): [number, number] => [-Math.sin(a) * r, Math.cos(a) * r];

export function buildShuttle(kit: Kit, keep: Kit["keep"] = kit.keep): ShuttleModel {
  const W = SHUTTLE_WINDOW;
  const hull = hullMaterial(kit);
  const tint = tintMaterial(kit, SHUTTLE_BLUE);
  const seam = seamMaterial(kit);
  const lights = lightMaterials(kit);
  const steel = kit.mats.steel;
  const std = (o: THREE.MeshStandardMaterialParameters) => keep(new THREE.MeshStandardMaterial(o));
  const glass = keep(
    new THREE.MeshStandardMaterial({
      color: 0x0b1a40,
      roughness: 0.08,
      metalness: 0.3,
      emissive: 0x2a56c0,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const shell = std({ color: 0xd6dce6, roughness: 0.4, metalness: 0.15, emissive: 0x20242c });
  const visor = std({ color: 0x05070c, roughness: 0.1, metalness: 0.6, emissive: 0x6a7686 });

  const group = new THREE.Group();
  group.name = "shuttle";
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, name = "") => {
    const m = new THREE.Mesh(keep(geo), mat);
    m.name = name;
    return m;
  };

  // ---- hull, nose, panel lines: static pieces merged by material, as the rockets do
  const pieces: Piece[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const put = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
  ) => {
    q.setFromEuler(e.set(rot[0], rot[1], rot[2]));
    pieces.push({
      geo,
      mat,
      m: new THREE.Matrix4().compose(
        new THREE.Vector3(...pos),
        q.clone(),
        new THREE.Vector3(1, 1, 1),
      ),
    });
  };
  const temps: THREE.BufferGeometry[] = [];
  const T = <G extends THREE.BufferGeometry>(g: G): G => (temps.push(g), g);
  const flat: [number, number, number] = [Math.PI / 2, 0, 0];

  const hullLen = W.zMin - BACK;
  put(
    T(
      lathe(
        [
          [BACK, 0],
          [BACK, R * 0.9],
          [BACK + hullLen * 0.15, R],
          [W.zMin, R],
        ],
        28,
        true,
      ),
    ),
    hull,
  );
  put(T(lathe(noseProfile("ogive", NOSE_FROM, L2 - NOSE_FROM, R), 28)), tint);
  // The livery stripe, and thin dark panel rings, as on the rockets.
  put(T(new THREE.CylinderGeometry(R * 1.04, R * 1.04, 0.14, 28)), tint, [0, 0, -0.35], flat);
  for (const z of [-1.1, -0.7, 0.1]) {
    put(T(new THREE.CylinderGeometry(R * 1.012, R * 1.012, 0.03, 28)), seam, [0, 0, z], flat);
  }
  // Seams down each side of the rear hull.
  const seamGeo = T(new THREE.BoxGeometry(R * 0.025, R * 0.025, 0.9));
  for (const sx of [-1, 1]) put(seamGeo, seam, [sx * R * 0.99, 0, -0.65]);

  // The cockpit section: opaque hull above and below two window openings, one on each side.
  // A lathe over part of a turn: angle 0 is the bottom of the hull, pi the top.
  const lo = arcAt(W.yMin); // the window's lower edge
  const hi = arcAt(W.yMax); // its upper edge
  const cockpitPts: [number, number][] = [
    [W.zMin, R],
    [W.zMax, R],
  ];
  const bottom = lathe(cockpitPts, 14, true, -lo, 2 * lo);
  const top = lathe(cockpitPts, 14, true, hi, 2 * Math.PI - 2 * hi);
  const cockpitHull = mesh(
    mergeGeometries([bottom, top].map((g) => g.toNonIndexed()))!,
    hull,
    "cockpitHull",
  );
  bottom.dispose();
  top.dispose();
  group.add(cockpitHull);
  // Bulkheads close the cabin at each end.
  const bulk = T(new THREE.CircleGeometry(R, 20));
  put(bulk, seam, [0, 0, W.zMin]);
  put(bulk.clone().rotateY(Math.PI), seam, [0, 0, W.zMax]);

  // Glass in each opening (a slice of the hull's curve, tinted and see-through) in a tint-blue frame.
  const winGeo = (sx: number) =>
    lathe(cockpitPts, 10, false, sx > 0 ? lo : 2 * Math.PI - hi, hi - lo);
  const frameGeos: THREE.BufferGeometry[] = [];
  for (const sx of [1, -1]) {
    const gl = mesh(winGeo(sx), glass, "cockpitGlass");
    gl.scale.set(0.985, 0.985, 1);
    gl.renderOrder = 2;
    group.add(gl);
    const yTop = W.yMax;
    const yBot = W.yMin;
    const xTop = Math.sqrt(R * R - yTop * yTop) * sx;
    const xBot = Math.sqrt(R * R - yBot * yBot) * sx;
    const len = W.zMax - W.zMin;
    const t = 0.05;
    const mid = (W.zMin + W.zMax) / 2;
    // Top and bottom bars along the opening's long edges; front and back bars along its curve.
    frameGeos.push(
      new THREE.BoxGeometry(t, t, len + t).translate(xTop * 1.02, yTop, mid),
      new THREE.BoxGeometry(t, t, len + t).translate(xBot * 1.02, yBot, mid),
    );
    const dx = xTop - xBot;
    const dy = yTop - yBot;
    const barLen = Math.hypot(dx, dy) + t;
    for (const z of [W.zMin, W.zMax]) {
      const g = new THREE.BoxGeometry(t, barLen, t);
      g.rotateZ(-Math.atan2(dx, dy));
      g.translate(((xTop + xBot) / 2) * 1.02, (yTop + yBot) / 2, z);
      frameGeos.push(g);
    }
  }
  const frame = mesh(mergeGeometries(frameGeos.map((g) => g.toNonIndexed()))!, tint, "windowFrame");
  frameGeos.forEach((g) => g.dispose());
  group.add(frame);

  // ---- fins: the family's swept fin, at the tail
  const finLen = 0.75;
  const finH = R * 1.15;
  const fin = T(finGeometry(finLen, finH, R * 0.1));
  const finAngles = [Math.PI, Math.PI + (2 * Math.PI) / 3, Math.PI - (2 * Math.PI) / 3];
  for (const a of finAngles) {
    const [dx, dy] = around(a, R * 0.92);
    put(fin, tint, [dx, dy, BACK], [0, 0, a]);
  }
  // The navigation lamps sit in the fin tips (red on the left, green on the right, facing forward).
  const lamp = mesh(new THREE.SphereGeometry(0.05, 8, 6), lights.red);
  const tipZ = BACK + finLen * 0.3;
  const [tx, ty] = around(finAngles[1]!, R * 0.92 + finH * 0.9);
  const [ux, uy] = around(finAngles[2]!, R * 0.92 + finH * 0.9);
  const port = lamp.clone();
  port.position.set(Math.max(tx, ux), Math.max(ty, uy) > 0 ? ty : uy, tipZ);
  const starboard = new THREE.Mesh(lamp.geometry, lights.green);
  starboard.position.set(Math.min(tx, ux), port.position.y, tipZ);
  group.add(port, starboard);

  // ---- engines: the family's bells with a hot glow, three at the back
  const nozzleR = Math.min(R * 0.5, SHUTTLE_LENGTH * 0.05);
  const bg = bellGeometries(nozzleR, BELL_LEN, -L2);
  const bell = T(bg.bell);
  const bellGlow = T(bg.glow);
  const nozzles: THREE.Object3D[] = [];
  const spots: [number, number][] = [
    [0, R * 0.45],
    [-R * 0.5, -R * 0.3],
    [R * 0.5, -R * 0.3],
  ];
  for (const [dx, dy] of spots) {
    put(bell, steel, [dx, dy, 0]);
    put(bellGlow, lights.hot, [dx, dy, -L2 + BELL_LEN * 0.55]);
    const tip = new THREE.Object3D();
    tip.position.set(dx, dy, -L2);
    group.add(tip);
    nozzles.push(tip);
  }
  // ---- the hologram projector: a small emitter on each side of the hull, a steel housing
  // with a glowing cyan lens (the city's hologram colour), facing out toward the banner.
  const lens = keep(
    new THREE.MeshBasicMaterial({ color: 0x7fe8ff, toneMapped: false, fog: false }),
  );
  const housing = keep(new THREE.CylinderGeometry(0.045, 0.06, 0.04, 12));
  const lensGeo = keep(new THREE.SphereGeometry(0.035, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2));
  const emitters: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const emitter = new THREE.Group();
    emitter.position.set(s * R * Math.cos(0.55) * 0.99, R * Math.sin(0.55) * 0.99, -0.2);
    emitter.rotation.set(-0.35, 0, -s * (Math.PI / 2 - 0.55)); // +y points out of the hull, a little back
    emitter.rotation.order = "ZXY";
    const base = new THREE.Mesh(housing, steel);
    base.position.y = 0.02;
    const dome = new THREE.Mesh(lensGeo, lens);
    dome.position.y = 0.04;
    emitter.add(base, dome);
    // The one mesh the cone starts from, named for the tests and the live check.
    base.name = "emitter";
    emitters.push(dome);
    group.add(emitter);
  }
  // A small antenna on the top, with a red bead.
  put(T(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6)), steel, [0, R + 0.1, 0.05]);
  put(T(new THREE.SphereGeometry(0.04, 8, 6)), lights.red, [0, R + 0.27, 0.05]);

  // Merge the static pieces by material.
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const p of pieces) {
    const g = (p.geo.index ? p.geo.toNonIndexed() : p.geo.clone()).applyMatrix4(p.m);
    for (const name of Object.keys(g.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    }
    let l = byMat.get(p.mat);
    if (!l) byMat.set(p.mat, (l = []));
    l.push(g);
  }
  for (const [mat, list] of byMat) {
    group.add(mesh(mergeGeometries(list)!, mat));
    for (const g of list) g.dispose();
  }
  for (const g of temps) g.dispose();

  // The strobe on the top of the hull, blinking as the rockets' do.
  const strobe = mesh(new THREE.SphereGeometry(0.055, 8, 6), lights.white);
  strobe.position.set(0, R * 0.98, 0.2);
  group.add(strobe);

  // ---- the robot: a small, neutral cousin of the desk robot, behind the glass and facing forward
  const robot = new THREE.Group();
  robot.name = "robot";
  const seat = (W.zMin + W.zMax) / 2;
  robot.position.set(0, W.yMin - 0.02, seat);
  const part = (
    g: THREE.BufferGeometry,
    m: THREE.Material,
    f: (o: THREE.Mesh) => void,
    to: THREE.Object3D,
  ) => {
    const o = mesh(g, m);
    f(o);
    to.add(o);
  };
  part(new THREE.CapsuleGeometry(0.1, 0.1, 4, 12), shell, (m) => m.position.set(0, 0.1, 0), robot);
  const head = new THREE.Group();
  head.name = "head";
  head.position.set(0, 0.3, 0);
  robot.add(head);
  part(new THREE.SphereGeometry(0.095, 16, 12), shell, () => {}, head);
  part(
    new THREE.SphereGeometry(0.075, 14, 10, 0, Math.PI),
    visor,
    (m) => {
      m.scale.set(1.05, 0.7, 1.05);
      m.position.set(0, 0.01, 0.03);
    },
    head,
  );
  part(
    new THREE.CylinderGeometry(0.006, 0.006, 0.08, 6),
    steel,
    (m) => m.position.set(0, 0.13, 0),
    head,
  );
  const arm = keep(new THREE.CapsuleGeometry(0.03, 0.12, 3, 8));
  for (const s of [-1, 1]) {
    const o = new THREE.Mesh(arm, shell);
    o.position.set(s * 0.13, 0.08, 0.05);
    o.rotation.x = -0.9; // hands out toward the controls
    robot.add(o);
  }
  group.add(robot);

  group.traverse((o) => {
    o.raycast = () => {};
  });
  return { group, robot, nozzles, emitters, head, strobe, phase: 0.3 };
}

/** The flicker-in's brightness steps (0 to 1), spread evenly over the flicker's seconds. */
const FLICKER = [0, 0.85, 0.15, 1, 0.4, 1, 1] as const;
/** The projection's brightness `sec` seconds after it starts, over `dur` seconds: a stutter that ends full. Allocates nothing. */
export function flickerLevel(sec: number, dur: number): number {
  if (sec >= dur) return 1;
  return FLICKER[Math.floor((Math.max(0, sec) / dur) * FLICKER.length)]!;
}

/** Per frame, with the time in seconds: the head turn and the strobe. Allocates nothing. */
export function animateShuttle(s: ShuttleModel, t: number): void {
  const n = LOOK.notifications;
  s.head.rotation.y = Math.sin(t * n.headTurnHz * Math.PI * 2) * n.headTurnAngle;
  s.strobe.visible = strobeOn(t, s.phase);
}

/** The shuttle with its fire-and-smoke trail, and everything that has to be freed with it. */
export function createShuttleRig(kit: Kit) {
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T): T => (owned.push(x), x);
  const model = buildShuttle(kit, own);
  // The trail frees itself (dispose below), so it is not also put on the keep list.
  const trails = createTrails(LOOK.notifications.trailCapacity, {
    ...kit,
    keep: <T extends { dispose(): void }>(x: T) => x,
  });
  // The hologram projector's light cone: one preallocated triangle, apex at the emitter, the two
  // far corners on the banner's near edge. Bright at the apex and fading to nothing at the far
  // end (additive, so the black corners add no light), so it never washes over the banner text.
  // It is a real mesh in the scene: depth-tested, so the hull hides the part behind it.
  const coneGeo = own(new THREE.BufferGeometry());
  const conePos = new THREE.BufferAttribute(new Float32Array(9), 3);
  conePos.setUsage(THREE.DynamicDrawUsage);
  coneGeo.setAttribute("position", conePos);
  coneGeo.setAttribute(
    "color",
    new THREE.BufferAttribute(new Float32Array([0.5, 0.91, 1, 0, 0, 0, 0, 0, 0]), 3),
  );
  const coneMat = own(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: LOOK.notifications.coneOpacity,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    }),
  );
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.name = "projectorCone";
  cone.frustumCulled = false;
  cone.visible = false;
  cone.raycast = () => {};
  const ndc = new THREE.Vector3();
  const nozzles = model.nozzles;
  const prev = nozzles.map(() => new THREE.Vector3());
  const cur = nozzles.map(() => new THREE.Vector3());
  const step = new THREE.Vector3();
  const back = new THREE.Vector3();
  const rate = () =>
    LOOK.notifications.emitPerSec *
    LOOK.notifications.glowStrength *
    qualityPreset(LOOK.quality.level).particleScale;
  let acc = 0;
  let havePrev = false;
  return {
    model,
    trails,
    cone,
    /**
     * Points the cone from `apex` (the emitter, world space) at the banner's near edge, a
     * vertical line at pixel x = bx from `top` to `bottom` on a w by h screen: the far corners
     * are those two pixels unprojected at the emitter's own depth. Hides it if the emitter
     * is behind the camera. Allocates nothing.
     */
    aimCone(
      apex: THREE.Vector3,
      camera: THREE.Camera,
      bx: number,
      top: number,
      bottom: number,
      w: number,
      h: number,
    ) {
      ndc.copy(apex).project(camera);
      if (ndc.z >= 1) {
        cone.visible = false;
        return;
      }
      const z = ndc.z;
      const nx = (bx / w) * 2 - 1;
      conePos.setXYZ(0, apex.x, apex.y, apex.z);
      ndc.set(nx, -((top / h) * 2 - 1), z).unproject(camera);
      conePos.setXYZ(1, ndc.x, ndc.y, ndc.z);
      ndc.set(nx, -((bottom / h) * 2 - 1), z).unproject(camera);
      conePos.setXYZ(2, ndc.x, ndc.y, ndc.z);
      conePos.needsUpdate = true;
      cone.visible = true;
    },
    hideCone() {
      cone.visible = false;
    },
    /**
     * Fire and smoke from each nozzle, spread along the way the nozzle has come since the
     * last frame, so a fast crossing leaves a stream, not a dotted row. Allocates nothing.
     */
    emit(g: THREE.Group, dt: number) {
      g.updateMatrixWorld(true);
      back.set(0, 0, -1).transformDirection(g.matrixWorld);
      for (let i = 0; i < nozzles.length; i++) nozzles[i]!.getWorldPosition(cur[i]!);
      if (!havePrev) {
        for (let i = 0; i < nozzles.length; i++) prev[i]!.copy(cur[i]!);
        havePrev = true;
      }
      acc += dt * rate();
      const k = Math.min(24, Math.floor(acc));
      acc -= Math.floor(acc);
      for (let j = 1; j <= k; j++) {
        for (let i = 0; i < nozzles.length; i++) {
          step.lerpVectors(prev[i]!, cur[i]!, j / k);
          trails.emit(step, back, LOOK.traffic.cruiseHeat);
        }
      }
      for (let i = 0; i < nozzles.length; i++) prev[i]!.copy(cur[i]!);
    },
    dispose() {
      owned.forEach((o) => o.dispose());
      trails.dispose();
    },
  };
}
