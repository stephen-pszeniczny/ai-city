// The central space station: a sleek hub with holographic light lines, a tilted
// habitat ring hung on two pylons (antennas above and below), hallways with
// travelling light strips, solar wings, and the two building modules: Mission
// Control (white, a soft glass window band, dish) on the left and the Vault
// (an armoured vault with a glowing emblem) on the right.
import * as THREE from "three";

import { RING } from "../interior/stationLayout.ts";
import { createHatchDoor, type HatchDoor } from "./hatchDoorMesh.ts";
import { LOOK } from "./look.ts";
import type { Kit } from "./materials";
import { qualityPreset } from "./quality.ts";
import { STATION_TOP_PAD, STATION_TOP_PAD_RADIUS } from "./stationKeepOut.ts";
import { createVaultExterior } from "./vaultExterior.ts";

export type StationModule = "planner" | "finance";

export type Station = {
  group: THREE.Group;
  /** Where each module's label sits (local to the station, which doesn't move). */
  anchors: Record<StationModule, THREE.Vector3>;
  /** Each module's own group, centred on it: upgrades are added here (see growth/). */
  moduleAnchors: Record<StationModule, THREE.Group>;
  /** Clickable meshes, tagged with userData.buildingId. */
  pickables: THREE.Object3D[];
  /** The hatch's sliding door and its doorway mask. */
  door: HatchDoor;
  /** The glow ring round the hatch: faded out as the camera nears (see hatchRingFade). */
  hatchRing: THREE.Mesh;
  update(t: number): void;
};

const cylX = (r: number, len: number, mat: THREE.Material, seg = 40) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.rotation.z = Math.PI / 2;
  return m;
};

const shadowed = <T extends THREE.Object3D>(o: T): T => {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return o;
};

const tag = (o: THREE.Object3D, id: StationModule) => {
  o.traverse((c) => (c.userData.buildingId = id));
  return o;
};

/**
 * Pre-existing parts that sit inside a camera keep-out zone (stationKeepOut.ts) on
 * purpose: the hatch the camera flies through, the hub's own shell round the inside
 * path, and the hallways' first stretch out of the hub. Nothing else may.
 */
const exempt = <T extends THREE.Object3D>(
  o: T,
  why: "hatch assembly" | "hub shell" | "hallway start",
) => {
  o.userData.keepOutExempt = why;
  return o;
};

const named = <T extends THREE.Object3D>(o: T, name: string): T => {
  o.name = name;
  return o;
};

/**
 * Ring angle (radians about the ring's own axis) that stands its two pylons
 * upright, along the tilt axis (y), well clear of the hatch's line of approach.
 * The pylons are built at 0.4 rad from upright, so the hold turns them back by that.
 */
const RING_CLEAR_ANGLE = -0.4;
const PYLON_ANGLE = 0.4;

/** Where the ring's light strips sit on its tube: this far round from its plane, both faces. */
const STRIP_AROUND = (65 * Math.PI) / 180;

/** A soft travelling highlight over a dim base, along one direction of a tiny texture. */
function pulseTexture(n: number, vertical: boolean): THREE.DataTexture {
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const x = i / n - 0.5;
    const v = 0.3 + 0.7 * Math.exp(-((x / 0.07) ** 2));
    data.set([v * 255, v * 255, v * 255, 255], i * 4);
  }
  const t = new THREE.DataTexture(data, vertical ? 1 : n, vertical ? n : 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createStation(kit: Kit): Station {
  const { mats, addBlinker } = kit;
  const ex = LOOK.station.exterior;
  const quality = qualityPreset(LOOK.quality.level).particleScale;
  const group = new THREE.Group();
  group.name = "station";

  // Holographic lights: their own materials (never the shared kit.glow ones), each
  // glowing at `base` times LOOK.station.exterior.holoGlow, set again every update.
  const holo: { mat: THREE.MeshStandardMaterial; base: number; pulse?: (t: number) => number }[] =
    [];
  const holoMat = (
    hex: THREE.ColorRepresentation,
    base: number,
    extra: THREE.MeshStandardMaterialParameters = {},
    pulse?: (t: number) => number,
  ) => {
    const mat = kit.keep(
      new THREE.MeshStandardMaterial({
        color: 0x05070c,
        roughness: 0.4,
        metalness: 0.1,
        emissive: hex,
        emissiveIntensity: base * ex.holoGlow,
        ...extra,
      }),
    );
    mat.userData.holo = true;
    holo.push({ mat, base, pulse });
    return mat;
  };
  const HOLO_BLUE = 0x5b8cff;
  const HOLO_CYAN = 0x6fd8ff;
  const ringMap = kit.keep(pulseTexture(64, false));
  ringMap.repeat.x = 6;
  const hallMap = kit.keep(pulseTexture(64, true));
  const stripMat = holoMat(HOLO_CYAN, 2.2, { emissiveMap: ringMap });
  const hallStripMat = holoMat(HOLO_CYAN, 2.0, { emissiveMap: hallMap });

  // Truss: one instanced mesh of thin rods, from each module's far end out to its
  // solar wing (inside the modules and hallways it would be hidden).
  {
    const rodGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 6);
    const rods: [THREE.Vector3, THREE.Vector3][] = [];
    for (const s of [-1, 1]) {
      for (const [y, z] of [
        [0.45, 0.45],
        [0.45, -0.45],
        [-0.45, 0.45],
        [-0.45, -0.45],
      ] as const) {
        rods.push([new THREE.Vector3(s * 12, y, z), new THREE.Vector3(s * 17, y, z)]);
      }
      for (let k = 0; k < 4; k++) {
        const x = s * (12 + k * 1.2);
        const x2 = x + s * 1.2;
        rods.push([new THREE.Vector3(x, 0.45, 0.45), new THREE.Vector3(x2, -0.45, 0.45)]);
        rods.push([new THREE.Vector3(x, 0.45, -0.45), new THREE.Vector3(x2, -0.45, -0.45)]);
        rods.push([new THREE.Vector3(x, 0.45, 0.45), new THREE.Vector3(x, 0.45, -0.45)]);
        rods.push([new THREE.Vector3(x, -0.45, 0.45), new THREE.Vector3(x2, -0.45, -0.45)]);
      }
    }
    const inst = new THREE.InstancedMesh(rodGeo, mats.steel, rods.length);
    const up = new THREE.Vector3(0, 1, 0);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    rods.forEach(([a, b], i) => {
      const d = b.clone().sub(a);
      const len = d.length();
      q.setFromUnitVectors(up, d.normalize());
      m.compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, len, 1));
      inst.setMatrixAt(i, m);
    });
    group.add(named(shadowed(inst), "truss"));
  }

  // Hub: a panelled sphere with four ports. The front port is the hatch you fly in
  // through: open-ended, with the sliding door in its mouth (hatchDoorMesh.ts);
  // through the open door the station's inside shows (see BeltScene.tsx).
  const hatchMaterial = kit.keep(
    new THREE.MeshStandardMaterial({
      color: 0x9aa7c4,
      roughness: 0.5,
      metalness: 0.4,
      side: THREE.DoubleSide,
    }),
  );
  {
    const shell = exempt(new THREE.Group(), "hub shell");
    shell.name = "hub-shell";
    shell.add(named(new THREE.Mesh(new THREE.SphereGeometry(2.0, 48, 32), mats.hull), "hub"));
    for (const [x, y, z] of [
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ] as const) {
      const front = z === 1;
      const port = new THREE.Mesh(
        new THREE.CylinderGeometry(0.75, 0.75, 1.3, 32, 1, front),
        front ? hatchMaterial : mats.hull,
      );
      port.position.set(x * 2.3, y * 2.3, z * 2.3);
      if (z) port.rotation.x = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.08, 8, 32), mats.darkMetal);
      rim.position.copy(port.position).multiplyScalar(1.28);
      if (!z) rim.rotation.x = Math.PI / 2;
      if (front) {
        group.add(exempt(named(shadowed(port), "hatch-port"), "hatch assembly"));
        group.add(exempt(named(shadowed(rim), "hatch-rim"), "hatch assembly"));
      } else shell.add(named(port, "hub-port"), named(rim, "hub-port-rim"));
    }
    group.add(shadowed(shell));

    // Recessed light lines on the shell, kept off the camera's ways in (the hatch
    // corridor in front, the inside path through the hub's upper half): a ring low
    // round the hub, an arc round its back between the hallways, a collar on the
    // top port, and two holographic halos floating above it.
    const lineGeo = (r: number, arc = Math.PI * 2) =>
      new THREE.TorusGeometry(r, 0.03, 6, Math.max(24, Math.round(96 * quality)), arc);
    const lineMat = holoMat(HOLO_BLUE, 1.8);
    const low = named(
      new THREE.Mesh(lineGeo(Math.sqrt(4 - 1.25 ** 2) + 0.01), lineMat),
      "hub-light",
    );
    low.rotation.x = Math.PI / 2;
    low.position.y = -1.25;
    const backArc = (2 * Math.PI) / 3; // 30° to 150° round the back, from +x toward -z
    const back = named(new THREE.Mesh(lineGeo(2.01, backArc), lineMat), "hub-light");
    back.rotation.set(-Math.PI / 2, 0, Math.PI / 6);
    const collar = named(new THREE.Mesh(lineGeo(0.77), lineMat), "hub-light");
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 2.55;
    group.add(low, back, collar);
    [
      [1.25, 2.35, 0],
      [1.0, 2.75, 1.7],
    ].forEach(([r, y, phase]) => {
      const mat = holoMat(
        HOLO_CYAN,
        1.4,
        { transparent: true, opacity: 0.75 },
        (t) => 0.75 + 0.25 * Math.sin(t * 0.8 + phase!),
      );
      const halo = named(
        new THREE.Mesh(
          new THREE.TorusGeometry(r!, 0.022, 6, Math.max(32, Math.round(96 * quality))),
          mat,
        ),
        "hub-halo",
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = y!;
      group.add(halo);
    });
  }

  // The landing pad: a low ringed disc with edge lights, hung on a strut over the hub's
  // back shoulder (STATION_TOP_PAD), big enough for one rocket.
  {
    const pad = new THREE.Group();
    pad.name = "top-pad";
    const R = STATION_TOP_PAD_RADIUS;
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.1, 40), mats.darkMetal);
    disc.position.y = -0.05;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.05, 8, 40), mats.steel);
    rim.rotation.x = Math.PI / 2;
    const mark = new THREE.Mesh(
      new THREE.TorusGeometry(R * 0.62, 0.02, 6, 40),
      holoMat(HOLO_CYAN, 1.6),
    );
    mark.rotation.x = Math.PI / 2;
    mark.position.y = 0.005;
    const lights = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.045, 8, 6),
      holoMat(HOLO_CYAN, 2.4),
      8,
    );
    const lm = new THREE.Matrix4();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      lm.makeTranslation(Math.cos(a) * R, 0.04, Math.sin(a) * R);
      lights.setMatrixAt(i, lm);
    }
    // An arm runs back from the pad's underside to the pylon's foot on the top port (0, 2.9, 0),
    // above the halos, so the pad hangs off to one side of the ring's plane.
    const armStart = new THREE.Vector3(0, 2.9, 0).sub(STATION_TOP_PAD);
    const armEnd = new THREE.Vector3(0, -0.1, 0);
    const armDir = armEnd.clone().sub(armStart);
    const strut = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, armDir.length(), 12),
      mats.steel,
    );
    strut.position.copy(armStart).add(armEnd).multiplyScalar(0.5);
    strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), armDir.normalize());
    pad.add(disc, rim, mark, lights, strut);
    pad.position.copy(STATION_TOP_PAD);
    group.add(shadowed(pad));
  }

  // The habitat ring, tilted about y (RING.tilt) so the hatch's axis passes through
  // its hole well clear of the tube; it holds still on two upright pylons.
  const ringTilt = new THREE.Group();
  ringTilt.name = "ring-tilt";
  ringTilt.rotation.y = RING.tilt;
  const ring = new THREE.Group();
  ring.name = "ring";
  ringTilt.add(ring);
  {
    const torus = named(
      new THREE.Mesh(
        new THREE.TorusGeometry(
          RING.radius,
          RING.tube,
          Math.max(12, Math.round(28 * quality)),
          Math.max(64, Math.round(160 * quality)),
        ),
        mats.hull,
      ),
      "ring-tube",
    );
    torus.rotation.y = Math.PI / 2;
    ring.add(torus);
    for (const a of [PYLON_ANGLE, PYLON_ANGLE + Math.PI]) {
      // From inside the top or bottom port (2.9 out) to inside the tube (6.3 out).
      const pylon = named(
        new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 3.4, 16), mats.steel),
        "ring-pylon",
      );
      pylon.position.set(0, Math.cos(a) * 4.6, Math.sin(a) * 4.6);
      pylon.rotation.x = a;
      ring.add(pylon);
    }
    const wins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.16, 0.06), mats.window, 96);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      e.set(-a, 0, 0);
      q.setFromEuler(e);
      m.compose(
        new THREE.Vector3(i % 2 ? 0.34 : -0.34, Math.cos(a) * 7.2, Math.sin(a) * 7.2),
        q,
        new THREE.Vector3(1, 1, 1),
      );
      wins.setMatrixAt(i, m);
    }
    ring.add(named(wins, "ring-windows"));
    if (ex.lightStrips) {
      const r = RING.radius + RING.tube * Math.cos(STRIP_AROUND);
      const segs = Math.max(96, Math.round(220 * quality));
      for (const side of [-1, 1]) {
        const strip = named(
          new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 6, segs), stripMat),
          "light-strip-ring",
        );
        strip.rotation.y = Math.PI / 2;
        strip.position.x = side * RING.tube * Math.sin(STRIP_AROUND);
        ring.add(strip);
      }
    }
    group.add(shadowed(ringTilt));

    // Antenna masts standing on the ring's top and hanging from its bottom (the
    // tilt axis, so they stay upright), each with a small dish and a blinking tip.
    for (const s of [1, -1]) {
      const foot = RING.radius + RING.tube - 0.02; // set into the tube's skin
      const len = s > 0 ? 1.7 : 1.3;
      const mast = named(
        new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 8), mats.steel),
        "antenna-mast",
      );
      mast.position.y = s * (foot + len / 2);
      const dish = named(
        new THREE.Mesh(
          new THREE.LatheGeometry(
            [0, 0.1, 0.2, 0.3, 0.36].map((x) => new THREE.Vector2(x, x * x * 0.7)),
            24,
          ),
          mats.radiator,
        ),
        "antenna-dish",
      );
      dish.position.set(s * 0.34, s * (foot + len * 0.62), 0);
      dish.rotation.z = s > 0 ? -0.9 : Math.PI - 0.9;
      group.add(shadowed(mast), shadowed(dish));
      addBlinker(
        group,
        new THREE.Vector3(0, s * (foot + len + 0.06), 0),
        s > 0 ? 0xff3b30 : 0xffffff,
        s > 0 ? 1.6 : 2.1,
        s > 0 ? 0 : 0.5,
        { size: 0.12, strength: ex.antennaBlink },
      );
    }
  }

  // The hatch's glow ring: its own transparent material, so it can fade out near the camera.
  const hatchRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.62, 0.05, 8, 40),
    kit.keep(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x4169e1).multiplyScalar(2.2),
        transparent: true,
      }),
    ),
  );

  // Pressurised hallways joining the hub to both modules, with a row of lit
  // windows behind, travelling light strips in front, and a glowing ring round the
  // hub's hatch (where you fly in).
  {
    for (const s of [-1, 1]) {
      const tube = cylX(0.85, 4.6, mats.hull, 32);
      tube.position.x = s * 4.3;
      group.add(exempt(named(shadowed(tube), "hallway-tube"), "hallway start"));
      for (const x of [2.3, 6.3]) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.07, 8, 32), mats.darkMetal);
        collar.rotation.y = Math.PI / 2;
        collar.position.x = s * x;
        group.add(
          x < 3
            ? exempt(named(collar, "hallway-collar"), "hallway start")
            : named(collar, "hallway-collar"),
        );
      }
      const wins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.16, 0.05), mats.window, 7);
      const m = new THREE.Matrix4();
      for (let i = 0; i < 7; i++) {
        m.makeTranslation(s * (2.7 + i * 0.55), 0.15, -0.85);
        wins.setMatrixAt(i, m);
      }
      group.add(named(wins, "hallway-windows"));
      if (ex.lightStrips) {
        // Front face, above and below the middle; from just past the hub's inside
        // path (x 3) to the outer collar.
        for (const around of [0.7, -0.7]) {
          const strip = named(
            new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 2.9, 6, 1, true), hallStripMat),
            "light-strip-hall",
          );
          strip.rotation.z = Math.PI / 2;
          strip.position.set(s * 4.55, Math.sin(around) * 0.86, Math.cos(around) * 0.86);
          group.add(strip);
        }
      }
    }
    hatchRing.position.set(0, 0, 2.97);
    group.add(exempt(named(hatchRing, "hatch-glow"), "hatch assembly"));
  }
  const door = createHatchDoor(kit);
  group.add(exempt(door.group, "hatch assembly"));

  // Mission Control module: white, with lit window bands under a soft glass band,
  // panel lines and a dish.
  const planner = new THREE.Group();
  {
    planner.position.x = -10.5;
    planner.add(cylX(2.15, 8, mats.hull, 48));
    for (const s of [-1, 1]) {
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(2.15, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
        mats.hull,
      );
      cap.rotation.z = (-s * Math.PI) / 2;
      cap.scale.y = 0.45;
      cap.position.x = s * 4;
      planner.add(cap);
    }
    for (const x of [-3.1, -2.4, 1.2, 1.9]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(2.17, 0.06, 6, 64), mats.darkMetal);
      band.rotation.y = Math.PI / 2;
      band.position.x = x;
      planner.add(band);
    }
    // Thin panel lines between the bands.
    for (const x of [-3.7, 2.7]) {
      const seam = new THREE.Mesh(new THREE.TorusGeometry(2.155, 0.025, 4, 64), mats.darkMetal);
      seam.rotation.y = Math.PI / 2;
      seam.position.x = x;
      planner.add(named(seam, "planner-seam"));
    }
    const wins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.24, 0.05), mats.window, 72);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    let k = 0;
    for (const x of [-1.6, -0.6, 0.4]) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        e.set(-a, 0, 0);
        q.setFromEuler(e);
        m.compose(
          new THREE.Vector3(x, Math.cos(a) * 2.17, Math.sin(a) * 2.17),
          q,
          new THREE.Vector3(1, 1, 1),
        );
        wins.setMatrixAt(k++, m);
      }
    }
    planner.add(wins);
    // The soft glass band over the windows, edged with two light lines.
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(2.22, 2.22, 2.75, 48, 1, true),
      holoMat(0x2a4f9a, 0.35, {
        color: 0x9fc4ff,
        roughness: 0.08,
        metalness: 0.2,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
      }),
    );
    glass.rotation.z = Math.PI / 2;
    glass.position.x = -0.6;
    planner.add(named(glass, "planner-glass"));
    const rimMat = holoMat(HOLO_BLUE, 1.6);
    for (const x of [-1.98, 0.78]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(2.22, 0.03, 6, 64), rimMat);
      rim.rotation.y = Math.PI / 2;
      rim.position.x = x;
      planner.add(named(rim, "planner-glass-rim"));
    }
    const dish = new THREE.Mesh(
      new THREE.LatheGeometry(
        [0, 0.3, 0.6, 0.9, 1.1].map((x) => new THREE.Vector2(x, x * x * 0.35)),
        32,
      ),
      mats.radiator,
    );
    dish.position.set(1.5, 3.1, 0);
    dish.rotation.set(0.5, 0, -0.4);
    const dishMast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 6), mats.steel);
    dishMast.position.set(1.5, 2.5, 0);
    planner.add(dish, dishMast);
    group.add(tag(shadowed(planner), "planner"));
    addBlinker(group, new THREE.Vector3(-15.4, 0, 0), 0xff2d2d, 2.2, 0.3);
  }

  // The Vault module: an armoured vault with a glowing emblem (vaultExterior.ts).
  const vault = createVaultExterior(kit);
  const finance = vault.group;
  {
    shadowed(finance);
    finance.traverse((o) => {
      if (o.userData.noShadow) o.castShadow = o.receiveShadow = false;
    });
    group.add(tag(finance, "finance"));
    addBlinker(group, new THREE.Vector3(15.4, 0, 0), 0x30ff6a, 2.2, 0.3);
  }

  // Solar wings at both ends.
  const wings: THREE.Group[] = [];
  for (const sx of [-17.2, 17.2]) {
    const pivot = new THREE.Group();
    pivot.position.x = sx;
    for (const sz of [-1, 1]) {
      const panel = named(
        new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.05, 11), mats.solar),
        "solar-panel",
      );
      panel.position.z = sz * 6.8;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 12.6), mats.steel);
      frame.position.z = sz * 6.6;
      pivot.add(panel, frame);
      addBlinker(pivot, new THREE.Vector3(0, 0.15, sz * 12.4), 0xffffff, 1.3, sz > 0 ? 0 : 0.15, {
        double: true,
        size: 0.12,
      });
    }
    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.6, 16), mats.darkMetal);
    mount.rotation.z = Math.PI / 2;
    pivot.add(mount);
    group.add(shadowed(pivot));
    wings.push(pivot);
  }

  return {
    group,
    anchors: {
      planner: new THREE.Vector3(-10.5, 3.2, 0),
      finance: new THREE.Vector3(10.5, 4.0, 0),
    },
    moduleAnchors: { planner, finance },
    pickables: [planner, finance],
    door,
    hatchRing,
    update(t) {
      // The ring holds still at an angle where its pylons stand upright, clear of the
      // hatch's line of approach (a spinning ring could put a pylon in the camera's way).
      ring.rotation.x = RING_CLEAR_ANGLE;
      // Slow travelling highlights along the strips; halos breathe gently.
      ringMap.offset.x = -t * 0.17;
      hallMap.offset.y = t * 0.3;
      for (const h of holo) {
        h.mat.emissiveIntensity =
          h.base * LOOK.station.exterior.holoGlow * (h.pulse ? h.pulse(t) : 1);
      }
      vault.update(t);
      wings.forEach((w) => (w.rotation.x = Math.sin(t * 0.05) * 0.25 + 0.2));
    },
  };
}
