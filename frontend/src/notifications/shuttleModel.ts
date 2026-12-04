// The notification shuttle's model, built once from the rocket kit's family: the kit's
// hull plating (with its panel texture), steel and dark metal, its glowing lights, and parts
// of its own: a glass cockpit section with a small robot inside, three engine bells, swept
// fins. Local +z is the nose and the length is SHUTTLE_LENGTH, nozzle tip to nose tip, so the
// banner's proportions (see Shuttle.tsx) hold. Nothing here takes a click. Geometry and
// the shuttle's own materials go through kit.keep so the caller can free them.
import * as THREE from "three";

import { LOOK } from "../belt/look.ts";
import type { Kit } from "../belt/materials.ts";

export const SHUTTLE_LENGTH = 3.5;
const R = 0.46; // hull radius
const TAIL = -1.25; // where the hull ends and the engine bells begin
const COCKPIT_FROM = 0.4;
const COCKPIT_TO = 1.05;
/** The cockpit's opening seen from the side: the robot's head centre sits inside this rectangle. */
export const SHUTTLE_WINDOW = {
  zMin: COCKPIT_FROM + 0.05,
  zMax: COCKPIT_TO - 0.05,
  yMin: -0.15,
  yMax: 0.32,
  radius: R,
};

export type ShuttleModel = {
  group: THREE.Group;
  robot: THREE.Object3D;
  nozzles: THREE.Object3D[];
  /** Pieces animate() moves, found once at build time. */
  head: THREE.Object3D;
  lights: { port: THREE.Object3D; starboard: THREE.Object3D; strobe: THREE.Object3D };
};

const AXIS_Z = Math.PI / 2; // turns a cylinder (along y) to lie along z

export function buildShuttle(kit: Kit): ShuttleModel {
  const { keep } = kit;
  const std = (o: THREE.MeshStandardMaterialParameters) => keep(new THREE.MeshStandardMaterial(o));
  const blue = std({ color: 0x3456e0, roughness: 0.4, metalness: 0.3, emissive: 0x0a1640 });
  const glass = keep(
    new THREE.MeshStandardMaterial({
      color: 0x9fc4ff,
      roughness: 0.05,
      metalness: 0.2,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const shell = std({ color: 0xd6dce6, roughness: 0.4, metalness: 0.15, emissive: 0x20242c });
  const visor = std({ color: 0x05070c, roughness: 0.1, metalness: 0.6, emissive: 0x6a7686 });
  const floorMat = kit.mats.darkMetal;
  const bellInner = kit.glow(0xff9a40, 3.5);
  const red = kit.glow(0xff2614, 3);
  const green = kit.glow(0x1aff59, 3);
  const strobeMat = kit.glow(0xffffff, 3);

  const group = new THREE.Group();
  group.name = "shuttle";
  const add = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    f: (m: THREE.Mesh) => void,
    parent: THREE.Object3D = group,
  ) => {
    const m = new THREE.Mesh(keep(geo), mat);
    f(m);
    parent.add(m);
    return m;
  };
  const alongZ = (z: number) => (m: THREE.Mesh) => {
    m.rotation.x = AXIS_Z;
    m.position.z = z;
  };

  // Hull: plated rear, the glass cockpit section, the blue nose.
  const rearLen = COCKPIT_FROM - TAIL;
  add(
    new THREE.CylinderGeometry(R, R, rearLen, 28),
    kit.mats.hull,
    alongZ((COCKPIT_FROM + TAIL) / 2),
  );
  const cockpitLen = COCKPIT_TO - COCKPIT_FROM;
  const glassMesh = add(
    new THREE.CylinderGeometry(R - 0.01, R - 0.01, cockpitLen, 28, 1, true),
    glass,
    alongZ((COCKPIT_FROM + COCKPIT_TO) / 2),
  );
  glassMesh.name = "cockpitGlass";
  glassMesh.renderOrder = 2;
  const noseLen = SHUTTLE_LENGTH / 2 - COCKPIT_TO;
  add(new THREE.ConeGeometry(R, noseLen, 28), blue, alongZ(COCKPIT_TO + noseLen / 2));
  // Steel ribs round the cockpit, and a blue livery stripe on the hull.
  const rib = keep(new THREE.TorusGeometry(R + 0.005, 0.025, 8, 28));
  for (const z of [COCKPIT_FROM, (COCKPIT_FROM + COCKPIT_TO) / 2, COCKPIT_TO]) {
    add(rib, kit.mats.steel, (m) => (m.position.z = z));
  }
  add(keep(new THREE.TorusGeometry(R + 0.008, 0.05, 8, 28)), blue, (m) => (m.position.z = -0.25));
  // The cockpit's deck, under the robot.
  add(new THREE.BoxGeometry(0.62, 0.04, cockpitLen - 0.04), floorMat, (m) =>
    m.position.set(0, SHUTTLE_WINDOW.yMin - 0.04, (COCKPIT_FROM + COCKPIT_TO) / 2),
  );

  // The robot: a small, neutral cousin of the desk robot, facing forward. Its head turns slowly.
  const robot = new THREE.Group();
  robot.name = "robot";
  const seatY = SHUTTLE_WINDOW.yMin - 0.02;
  robot.position.set(0, seatY, (COCKPIT_FROM + COCKPIT_TO) / 2);
  add(new THREE.CapsuleGeometry(0.1, 0.1, 4, 12), shell, (m) => m.position.set(0, 0.1, 0), robot);
  const head = new THREE.Group();
  head.name = "head";
  head.position.set(0, 0.3, 0);
  robot.add(head);
  add(new THREE.SphereGeometry(0.095, 16, 12), shell, () => {}, head);
  add(
    new THREE.SphereGeometry(0.075, 14, 10, 0, Math.PI),
    visor,
    (m) => {
      m.scale.set(1.05, 0.7, 1.05);
      m.position.set(0, 0.01, 0.03);
    },
    head,
  );
  add(
    new THREE.CylinderGeometry(0.006, 0.006, 0.08, 6),
    kit.mats.steel,
    (m) => m.position.set(0, 0.13, 0),
    head,
  );
  const arm = keep(new THREE.CapsuleGeometry(0.03, 0.12, 3, 8));
  for (const s of [-1, 1]) {
    add(
      arm,
      shell,
      (m) => {
        m.position.set(s * 0.13, 0.08, 0.05);
        m.rotation.x = -0.9; // hands out toward the controls
      },
      robot,
    );
  }
  group.add(robot);

  // Three engine bells at the back, the bell tips at the model's far end.
  const bellLen = SHUTTLE_LENGTH / 2 + TAIL;
  const bell = keep(new THREE.CylinderGeometry(0.2, 0.12, Math.abs(bellLen), 16, 1, true));
  const bellDisc = keep(new THREE.CircleGeometry(0.115, 14));
  const nozzles: THREE.Object3D[] = [];
  const spots: [number, number][] = [
    [0, 0.2],
    [-0.19, -0.12],
    [0.19, -0.12],
  ];
  for (const [x, y] of spots) {
    const mid = TAIL - Math.abs(bellLen) / 2;
    add(bell, kit.mats.steel, (m) => {
      m.rotation.x = AXIS_Z;
      m.position.set(x, y, mid);
    });
    add(bellDisc, bellInner, (m) => {
      m.rotation.y = Math.PI; // faces back
      m.position.set(x, y, TAIL - Math.abs(bellLen) * 0.35);
    });
    const tip = new THREE.Object3D();
    tip.position.set(x, y, -SHUTTLE_LENGTH / 2);
    group.add(tip);
    nozzles.push(tip);
  }

  // Three swept fins, with navigation lights on their tips.
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.5, 0);
  finShape.lineTo(0.4, 0.55);
  finShape.lineTo(0.2, 0.55);
  finShape.closePath();
  const finGeo = keep(new THREE.ExtrudeGeometry(finShape, { depth: 0.05, bevelEnabled: false }));
  const bead = keep(new THREE.SphereGeometry(0.05, 8, 6));
  const tips: THREE.Vector3[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI;
    const pivot = new THREE.Group();
    pivot.rotation.z = -a;
    pivot.position.set(0, 0, 0);
    const fin = new THREE.Mesh(finGeo, blue);
    // Extrude draws in x/y with depth along z: turn it so the span goes out along y, the sweep along z.
    fin.rotation.y = Math.PI / 2;
    fin.position.set(-0.025, R - 0.04, -0.15);
    pivot.add(fin);
    group.add(pivot);
    tips.push(new THREE.Vector3(Math.sin(a) * (R + 0.55), Math.cos(a) * (R + 0.55), -0.45));
  }
  const [lowTip, minusX, plusX] = tips as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  // Facing +z with +y up, left is +x: red on the left, green on the right, as on aircraft.
  const port = add(bead, red, (m) => m.position.copy(plusX));
  const starboard = add(bead, green, (m) => m.position.copy(minusX));
  const strobe = add(bead, strobeMat, (m) => m.position.copy(lowTip));
  // Antenna with a red bead.
  add(keep(new THREE.CylinderGeometry(0.012, 0.012, 0.35, 6)), kit.mats.steel, (m) =>
    m.position.set(0, R + 0.1, -0.05),
  );
  add(bead, red, (m) => m.position.set(0, R + 0.3, -0.05));

  group.traverse((o) => {
    o.raycast = () => {};
  });
  return { group, robot, nozzles, head, lights: { port, starboard, strobe } };
}

/** Per frame, with the time in seconds: the head turn and the lights' blink. Allocates nothing. */
export function animateShuttle(s: ShuttleModel, t: number): void {
  const n = LOOK.notifications;
  s.head.rotation.y = Math.sin(t * n.headTurnHz * Math.PI * 2) * n.headTurnAngle;
  const blink = (t % 1.2) / 1.2;
  s.lights.port.visible = s.lights.starboard.visible = blink < 0.6;
  const k = (t % 1.6) / 1.6;
  s.lights.strobe.visible = k < 0.05 || (k > 0.12 && k < 0.17);
}
