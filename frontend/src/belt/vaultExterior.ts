// The Vault's outside: an armoured vault on its side. Thick gunmetal plates with gold
// seams and rivets, heavy ribs, four hinge blocks, a deep door frame with a gold rim, a
// ring of locking bolts round a big gold wheel that turns very slowly, status lights, the
// owner's emblem glowing at the wheel's centre, and a small hologram hovering above.
// Front face toward +z. Everything is built once; update(t) only turns, tilts and pulses.
//
// Raised parts stay out of where the level-up pieces sit (see growth/modulePieces.ts):
// the plates' surface is a little under the old body's, and the door, ribs and hinges
// stand on the front face between x -2.45 and 2.45, where the growth keeps clear.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { LOOK } from "./look.ts";
import { irisOf } from "./traffic/dockState.ts";
import type { Kit } from "./materials";
import { qualityPreset } from "./quality.ts";
import { emblemTexture } from "./vaultEmblem.ts";

export type VaultExterior = { group: THREE.Group; update(t: number): void };

/** The module's x in station coordinates. */
const MODULE_X = 10.5;
/** Body: eight sides, 7.6 long, plates' outer surface (apothem) just under the old body's 2.078. */
const BODY_HALF = 3.8;
const SURFACE = 2.04;
const PLATE_THICK = 0.14;
const CORE_RADIUS = 2.05;
const FRONT_Z = SURFACE;

/** The wheel and emblem sit on the front, at the module's middle height. */
const DOOR_RADIUS = 1.65;
const FRAME_FLOOR_Z = 2.12;
const FRAME_RIM_Z = 2.5;
const BOLT_RING = 1.22;
const WHEEL_RADIUS = 0.88;
const WHEEL_Z = 2.46;
const EMBLEM_RADIUS = 0.72;
const EMBLEM_Z = 2.56;

/**
 * Radians per second the wheel turns at LOOK.station.vault.wheelSpin = 1 (a full turn
 * takes about a minute).
 */
const WHEEL_SPEED = 0.1;

const HOLO_Y = 4.3;

const named = <T extends THREE.Object3D>(o: T, name: string): T => {
  o.name = name;
  return o;
};

export function createVaultExterior(kit: Kit): VaultExterior {
  const { mats, keep } = kit;
  const look = LOOK.station.vault;
  const quality = qualityPreset(LOOK.quality.level).particleScale;
  const seg = (n: number) => Math.max(16, Math.round(n * (0.5 + 0.5 * quality)));
  const group = new THREE.Group();
  group.position.x = MODULE_X;

  const geo = <T extends THREE.BufferGeometry>(g: T) => keep(g);
  const std = (p: THREE.MeshStandardMaterialParameters) => keep(new THREE.MeshStandardMaterial(p));
  const add = (parent: THREE.Object3D, m: THREE.Mesh, name: string) => {
    parent.add(named(m, name));
    return m;
  };

  // --- Glow materials: their own, each at `base` times the glow setting, set every update.
  const lights: { mat: THREE.MeshStandardMaterial; base: number; pulse?: (t: number) => number }[] =
    [];
  const glowMat = (
    hex: THREE.ColorRepresentation,
    base: number,
    extra: THREE.MeshStandardMaterialParameters = {},
    pulse?: (t: number) => number,
  ) => {
    const mat = std({
      color: 0x05070c,
      roughness: 0.4,
      metalness: 0.1,
      emissive: hex,
      emissiveIntensity: base * look.glow,
      ...extra,
    });
    mat.userData.vaultGlow = true;
    lights.push({ mat, base, pulse });
    return mat;
  };

  // --- Materials
  const plateMats = [0xb8b6b8, 0xaaa9ae, 0x9d9ca3].map((color) =>
    std({ color, roughness: 0.7, metalness: 0.1, emissive: 0x34353b, emissiveIntensity: 1 }),
  );
  const coreMat = std({ color: 0x0d1018, roughness: 0.7, metalness: 0.6 });
  const heavyMat = std({ color: 0xa3adc4, roughness: 0.4, metalness: 0.9 });
  const frameMat = std({
    color: 0x1d222c,
    roughness: 0.4,
    metalness: 0.9,
    side: THREE.DoubleSide,
  });
  const faceMat = std({ color: 0x838da4, roughness: 0.42, metalness: 0.9 });
  // Edging, rim, wheel and bolt caps: bright gold with a slow gleam (scaled by the glow setting).
  const gold = glowMat(
    0xd19a35,
    0.55,
    { color: 0xeab446, metalness: 0.75, roughness: 0.32 },
    (t) => 0.8 + 0.2 * Math.sin(t * 0.8),
  );

  // --- Hull: a dark core, with the plates over it.
  add(
    group,
    new THREE.Mesh(geo(new THREE.CylinderGeometry(CORE_RADIUS, CORE_RADIUS, 7.6, 8)), coreMat),
    "vault-hull-core",
  ).rotation.set(Math.PI / 8, 0, Math.PI / 2);

  const faceWidth = 2 * SURFACE * Math.tan(Math.PI / 8) - 0.12;
  const PLATE_X = [-2.55, 0, 2.55];
  const plateGeos = [2.42, 2.42].map((w, i) =>
    geo(new THREE.BoxGeometry(i === 0 ? w : 2.3, faceWidth, PLATE_THICK)),
  );
  const plateR = SURFACE - PLATE_THICK / 2;
  const onHull = (x: number, degrees: number, r: number) => {
    const a = (degrees * Math.PI) / 180;
    return new THREE.Vector3(x, Math.sin(a) * r, Math.cos(a) * r);
  };
  const rivetSpots: THREE.Vector3[] = [];
  const rivetsPerPlate = quality < 0.75 ? 2 : 4;
  for (let face = 0; face < 8; face++) {
    const degrees = face * 45;
    PLATE_X.forEach((x, seg_) => {
      if (face === 0 && x === 0) return; // under the door
      const plate = new THREE.Mesh(
        plateGeos[seg_ === 1 ? 1 : 0]!,
        plateMats[(face + seg_) % plateMats.length]!,
      );
      plate.position.copy(onHull(x, degrees, plateR));
      plate.rotation.x = (-degrees * Math.PI) / 180;
      add(group, plate, "vault-plate");
      const w = seg_ === 1 ? 2.3 : 2.42;
      const corners: [number, number][] = [
        [-1, -1],
        [1, 1],
        [-1, 1],
        [1, -1],
      ];
      for (const [sx, sy] of corners.slice(0, rivetsPerPlate)) {
        const tangent = new THREE.Vector3(
          0,
          Math.cos((degrees * Math.PI) / 180),
          -Math.sin((degrees * Math.PI) / 180),
        );
        rivetSpots.push(
          onHull(x + sx * (w / 2 - 0.16), degrees, SURFACE + 0.005).addScaledVector(
            tangent,
            sy * (faceWidth / 2 - 0.16),
          ),
        );
      }
    });
  }

  // Gold edging: a seam across every face at each plate gap, and a line down every corner.
  {
    const parts: THREE.BufferGeometry[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const put = (g: THREE.BufferGeometry, p: THREE.Vector3, rotX: number) => {
      q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX);
      m.compose(p, q, new THREE.Vector3(1, 1, 1));
      parts.push(g.applyMatrix4(m));
    };
    for (let face = 0; face < 8; face++) {
      const degrees = face * 45;
      const rot = (-degrees * Math.PI) / 180;
      for (const x of [-1.275, 1.275]) {
        put(
          new THREE.BoxGeometry(0.16, faceWidth + 0.12, 0.05),
          onHull(x, degrees, SURFACE - 0.03),
          rot,
        );
      }
      // The corner after this face (22.5 degrees on from its middle).
      put(
        new THREE.BoxGeometry(2 * BODY_HALF, 0.13, 0.13),
        onHull(0, degrees + 22.5, SURFACE / Math.cos(Math.PI / 8) - 0.05),
        (-(degrees + 22.5) * Math.PI) / 180,
      );
    }
    const merged = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    add(group, new THREE.Mesh(geo(merged), gold), "vault-gold-edging");
  }

  // Dark end rings, as before, with their gold lips.
  for (const s of [-1, 1]) {
    const ring = new THREE.Mesh(geo(new THREE.CylinderGeometry(2.0, 2.3, 0.5, 8)), mats.darkMetal);
    ring.rotation.set(Math.PI / 8, 0, Math.PI / 2);
    ring.position.x = s * 4;
    add(group, ring, "vault-end-ring");
  }

  // Rivets: one instanced mesh.
  {
    const rivets = new THREE.InstancedMesh(
      geo(new THREE.SphereGeometry(0.055, 8, 6)),
      heavyMat,
      rivetSpots.length,
    );
    const m = new THREE.Matrix4();
    rivetSpots.forEach((p, i) => rivets.setMatrixAt(i, m.setPosition(p)));
    rivets.instanceMatrix.needsUpdate = true;
    rivets.userData.noShadow = true;
    add(group, rivets, "vault-rivet");
  }

  // --- The door assembly on the front face.
  const doorCentre = new THREE.Vector3(0, 0, 0);
  // Deep frame: a cup, rim out, floor in.
  const frame = new THREE.Mesh(
    geo(
      new THREE.LatheGeometry(
        [
          [0, 1.2],
          [DOOR_RADIUS, 1.2],
          [DOOR_RADIUS, FRAME_RIM_Z],
          [DOOR_RADIUS - 0.2, FRAME_RIM_Z],
          [DOOR_RADIUS - 0.2, FRAME_FLOOR_Z],
          [0, FRAME_FLOOR_Z],
        ].map(([r, z]) => new THREE.Vector2(r, z)),
        seg(64),
      ).rotateX(Math.PI / 2),
    ),
    frameMat,
  );
  add(group, frame, "vault-door-frame");
  const rim = new THREE.Mesh(
    geo(new THREE.TorusGeometry(DOOR_RADIUS - 0.08, 0.085, 12, seg(80))),
    gold,
  );
  rim.position.set(0, 0, FRAME_RIM_Z);
  add(group, rim, "vault-door-frame-rim");
  const face = new THREE.Mesh(
    geo(new THREE.CylinderGeometry(DOOR_RADIUS - 0.22, DOOR_RADIUS - 0.22, 0.1, seg(64))),
    faceMat,
  );
  face.rotation.x = Math.PI / 2;
  face.position.set(0, 0, FRAME_FLOOR_Z + 0.05);
  add(group, face, "vault-door-face");
  const innerRing = new THREE.Mesh(
    geo(new THREE.TorusGeometry(DOOR_RADIUS - 0.3, 0.03, 8, seg(64))),
    gold,
  );
  innerRing.position.set(0, 0, FRAME_FLOOR_Z + 0.1);
  add(group, innerRing, "vault-door-inner-ring");

  // Six massive locking bolts, with gold caps, round the wheel.
  {
    const bolts = new THREE.InstancedMesh(
      geo(new THREE.CylinderGeometry(0.19, 0.21, 0.3, 14).rotateX(Math.PI / 2)),
      heavyMat,
      6,
    );
    const caps = new THREE.InstancedMesh(
      geo(new THREE.CylinderGeometry(0.11, 0.11, 0.34, 12).rotateX(Math.PI / 2)),
      gold,
      6,
    );
    const m = new THREE.Matrix4();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 3;
      m.setPosition(
        doorCentre.x + Math.cos(a) * BOLT_RING,
        doorCentre.y + Math.sin(a) * BOLT_RING,
        FRAME_FLOOR_Z + 0.2,
      );
      bolts.setMatrixAt(i, m);
      caps.setMatrixAt(i, m);
    }
    bolts.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true;
    add(group, bolts, "vault-locking-bolt");
    add(group, caps, "vault-bolt-cap");
  }

  // The wheel: a gold rim, six handles and three spokes in one mesh, turning very slowly.
  const wheelParts: THREE.BufferGeometry[] = [
    new THREE.TorusGeometry(WHEEL_RADIUS, 0.08, 12, seg(64)),
  ];
  for (let i = 0; i < 3; i++) {
    wheelParts.push(new THREE.BoxGeometry(2 * WHEEL_RADIUS, 0.12, 0.1).rotateZ((i * Math.PI) / 3));
  }
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    wheelParts.push(
      new THREE.SphereGeometry(0.11, 12, 8).translate(
        Math.cos(a) * (WHEEL_RADIUS + 0.06),
        Math.sin(a) * (WHEEL_RADIUS + 0.06),
        0,
      ),
    );
  }
  const wheelGeo = geo(mergeGeometries(wheelParts)!);
  wheelParts.forEach((p) => p.dispose());
  const wheel = new THREE.Mesh(wheelGeo, gold);
  wheel.position.set(0, 0, WHEEL_Z);
  add(group, wheel, "vault-wheel");

  // The emblem: a dark round plate with a gold rim, the picture glowing on it.
  const plate = new THREE.Mesh(
    geo(new THREE.CylinderGeometry(EMBLEM_RADIUS + 0.05, EMBLEM_RADIUS + 0.05, 0.1, seg(64))),
    mats.darkMetal,
  );
  plate.rotation.x = Math.PI / 2;
  plate.position.set(0, 0, EMBLEM_Z - 0.06);
  add(group, plate, "vault-emblem-plate");
  const emblemRim = new THREE.Mesh(
    geo(new THREE.TorusGeometry(EMBLEM_RADIUS + 0.05, 0.035, 8, seg(64))),
    gold,
  );
  emblemRim.position.set(0, 0, EMBLEM_Z - 0.02);
  add(group, emblemRim, "vault-emblem-rim");
  const tex = keep(emblemTexture());
  const emblemMat = glowMat(
    0xffffff,
    2.4,
    { map: tex, emissiveMap: tex, color: 0xffffff, roughness: 0.5, metalness: 0 },
    (t) => 0.86 + 0.14 * Math.sin(t * 1.5),
  );
  const emblem = new THREE.Mesh(geo(new THREE.CircleGeometry(EMBLEM_RADIUS, seg(64))), emblemMat);
  emblem.position.set(0, 0, EMBLEM_Z);
  add(group, emblem, "vault-emblem");

  // Heavy ribs beside the door, and four hinge blocks with gold pins.
  const ribV = geo(new THREE.BoxGeometry(0.14, 1.58, 0.2));
  const ribH = geo(new THREE.BoxGeometry(0.68, 0.2, 0.2));
  const hingeGeo = geo(new THREE.BoxGeometry(0.4, 0.42, 0.4));
  const pins = new THREE.InstancedMesh(
    geo(new THREE.CylinderGeometry(0.06, 0.06, 0.46, 10)),
    gold,
    4,
  );
  const pm = new THREE.Matrix4();
  let pi = 0;
  for (const s of [-1, 1]) {
    const rv = new THREE.Mesh(ribV, heavyMat);
    rv.position.set(s * 2.4, 0, FRONT_Z + 0.08);
    add(group, rv, "vault-rib");
    const rh = new THREE.Mesh(ribH, heavyMat);
    rh.position.set(s * 1.99, 0, FRONT_Z + 0.08);
    add(group, rh, "vault-rib");
    for (const sy of [-1, 1]) {
      const hinge = new THREE.Mesh(hingeGeo, heavyMat);
      hinge.position.set(s * 1.98, sy * 0.5, FRONT_Z + 0.18);
      add(group, hinge, "vault-hinge");
      pins.setMatrixAt(pi++, pm.setPosition(s * 1.98, sy * 0.5, FRONT_Z + 0.4));
    }
  }
  pins.userData.noShadow = true;
  add(group, pins, "vault-hinge-pin");

  // Status lights beside the door.
  const statusMats = [
    glowMat(0x3dff7a, 2.2, {}, (t) => 0.7 + 0.3 * Math.sin(t * 0.9)),
    glowMat(0xffb23d, 2.2, {}, (t) => 0.65 + 0.35 * Math.sin(t * 0.6 + 1.3)),
    glowMat(0x3dff7a, 2.2, {}, (t) => 0.75 + 0.25 * Math.sin(t * 1.1 + 2.4)),
  ];
  const lightGeo = geo(new THREE.SphereGeometry(0.065, 12, 8));
  const lightSpots: THREE.Vector3[] = [];
  for (const s of [-1, 1]) {
    for (const y of [-0.58, -0.3, 0.3, 0.58])
      lightSpots.push(new THREE.Vector3(s * 2.25, y, FRONT_Z + 0.04));
  }
  statusMats.forEach((mat, k) => {
    const mine = lightSpots.filter((_, i) => i % statusMats.length === k);
    const lamps = new THREE.InstancedMesh(lightGeo, mat, mine.length);
    mine.forEach((p, i) => lamps.setMatrixAt(i, pm.setPosition(p)));
    lamps.userData.noShadow = true;
    add(group, lamps, "vault-status-light");
  });

  // Radiators, as before.
  for (const s of [-1, 1]) {
    const rad = new THREE.Mesh(geo(new THREE.BoxGeometry(5.2, 0.05, 2.2)), mats.radiator);
    // The top radiator sits a little toward the hub so its edge clears the dock port's sleeve on that side.
    const dx = s > 0 ? -0.3 : 0;
    rad.position.set(dx, s * 3.3, 0);
    rad.rotation.x = s * 0.25;
    const strut = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 6)), mats.steel);
    strut.position.set(dx, s * 2.7, 0);
    add(group, rad, "vault-radiator");
    add(group, strut, "vault-radiator-strut");
  }

  // --- Dock port: a sleeve of pale riveted armour like the hull's plates, lying along the top of the hull, open at its
  // back (-z) end and shut at the far end, with gold edging, where the Opportunity Office's data rocket slides in
  // (traffic/dockPort.ts). An iris at the mouth closes behind the rocket. The sleeve is opaque, so it hides what is inside.
  let iris: THREE.Mesh | null = null;
  {
    const D = LOOK.traffic.vaultDock;
    const port = named(new THREE.Group(), "vault-dock-port");
    port.position.set(D.x - MODULE_X, D.y, D.mouthZ);
    const outer = D.bore + D.wall;
    // The hull's own plate colour (double-sided: the sleeve's inside is seen through the mouth).
    const armour = std({
      color: 0xb8b6b8,
      roughness: 0.7,
      metalness: 0.1,
      emissive: 0x34353b,
      emissiveIntensity: 1,
      side: THREE.DoubleSide,
    });
    const pieces: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(outer, outer, D.length, seg(32), 1, true)
        .rotateX(Math.PI / 2)
        .translate(0, 0, D.length / 2),
      new THREE.CircleGeometry(outer, seg(32)).translate(0, 0, D.length),
    ];
    // Rivets round both ends and the middle, like the hull plates'.
    for (const z of [0.12, D.length / 2, D.length - 0.12])
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        pieces.push(
          new THREE.SphereGeometry(0.035, 6, 4).translate(
            Math.cos(ang) * (outer + 0.005),
            Math.sin(ang) * (outer + 0.005),
            z,
          ),
        );
      }
    // Two saddles carry the sleeve clear above the hull's gold edge strips and lamps, standing on the top plate between
    // them (the strips run along the top face's two edges, 0.88 either side of the middle). Their tops stop at the
    // sleeve's outer wall, never in the bore.
    const bottom = -D.y + 1.95; // just inside the plate
    const top = -0.58; // the sleeve's outer wall, at the saddle's width
    for (const wz of [-0.3, 0.3])
      pieces.push(
        new THREE.BoxGeometry(outer * 0.9, top - bottom, 0.3).translate(
          0,
          (top + bottom) / 2,
          wz - D.mouthZ,
        ),
      );
    const sleeve = new THREE.Mesh(geo(mergeGeometries(pieces)!), armour);
    pieces.forEach((g) => g.dispose());
    add(port, sleeve, "vault-dock-sleeve");
    // Gold edging: a collar at the mouth, a band at the far end and one between.
    const bands = [0, D.length * 0.5, D.length].map((z) =>
      new THREE.TorusGeometry(outer + 0.02, 0.055, 8, seg(32)).translate(0, 0, z),
    );
    const collar = new THREE.Mesh(geo(mergeGeometries(bands)!), gold);
    bands.forEach((g) => g.dispose());
    add(port, collar, "vault-dock-collar");
    // The iris: a disc across the whole mouth (out to the wall) just inside it, shut behind the rocket (grows from the middle).
    iris = new THREE.Mesh(geo(new THREE.CircleGeometry(outer, seg(32))), armour);
    iris.position.z = D.irisZ;
    add(port, iris, "vault-dock-iris");
    group.add(port);
  }

  // --- Hologram: a small gold bar chart and a thin tilting ring, hovering above.
  const holo = named(new THREE.Group(), "vault-hologram");
  holo.position.set(0, HOLO_Y, 0);
  const holoMat = (base: number, opacity: number) =>
    glowMat(0xffc24a, base, {
      color: 0x000000,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  const barMat = holoMat(1.5, 0.55);
  const barGeo = geo(new THREE.BoxGeometry(0.24, 1, 0.24).translate(0, 0.5, 0));
  const bars: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const bar = new THREE.Mesh(barGeo, barMat);
    bar.position.set((i - 2.5) * 0.4, -0.5, 0);
    bar.userData.noShadow = true;
    holo.add(named(bar, "vault-hologram-bar"));
    bars.push(bar);
  }
  const baseLine = new THREE.Mesh(geo(new THREE.BoxGeometry(2.6, 0.03, 0.3)), holoMat(1.2, 0.5));
  baseLine.position.y = -0.52;
  baseLine.userData.noShadow = true;
  holo.add(named(baseLine, "vault-hologram-base"));
  const orbitRing = new THREE.Mesh(
    geo(new THREE.TorusGeometry(1.35, 0.018, 6, seg(96))),
    holoMat(1.4, 0.7),
  );
  orbitRing.userData.noShadow = true;
  holo.add(named(orbitRing, "vault-hologram-ring"));
  group.add(holo);

  // The level-30 gold dome (growth/modulePieces.ts) stands where the hologram hovers.
  // Growth pieces are added to this group inside a child named "pieces", one child per
  // piece named by its id, and removed when not shown: so the dome is on show exactly
  // when such a child exists, and the hologram hides then.
  let pieces: THREE.Object3D | undefined;
  const domeShown = () => {
    pieces ??= group.children.find((c) => c.name === "pieces");
    return !!pieces && pieces.children.some((c) => c.name === "goldDome");
  };

  const setGlow = (t: number) => {
    for (const l of lights)
      l.mat.emissiveIntensity = l.base * look.glow * (l.pulse ? l.pulse(t) : 1);
  };
  setGlow(0);

  return {
    group,
    update(t) {
      if (iris) {
        const k = irisOf();
        iris.visible = k > 0.001;
        iris.scale.setScalar(Math.max(k, 0.001));
      }
      holo.visible = !domeShown();
      wheel.rotation.z = t * WHEEL_SPEED * look.wheelSpin;
      const h = t * 0.45 * look.hologramMotion;
      for (let i = 0; i < bars.length; i++) {
        bars[i]!.scale.y = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(h + i * 0.85));
      }
      orbitRing.rotation.x = Math.PI / 2 + Math.sin(h * 0.5) * 0.28;
      orbitRing.rotation.y = Math.cos(h * 0.37) * 0.18;
      setGlow(t);
    },
  };
}
