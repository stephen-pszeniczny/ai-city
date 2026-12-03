// The upgrades inside the two control rooms. Coordinates are the room's own (see
// ControlStation): the floor under the robot, the window toward +z. The camera
// sits behind the robot and sees the far side wall (away from the hallway door)
// from about z = -0.3 to the window, so that's where new things go. That wall has three
// bays between its ribs (FAR_BAYS), each with a flush display from 0.825 to 2.175: wall
// pieces fill the strips under and over the displays and stay inside the ribs. The gold
// vault door is drawn on the door itself: its centre, its outer face toward -x.
import * as THREE from "three";

import { doorSide, FAR_BAYS, ROOM_SIZE, VAULT_DOOR } from "../../interior/stationLayout.ts";
import { ASTEROIDS } from "../space/orbit.ts";
import { LOOK } from "../look.ts";
import type { Kit } from "../materials.ts";
import { builder, noClicks, palette, still, type Piece } from "./parts.ts";

/** The far side wall's inner face, and which way it faces into the room. */
const farWall = (room: "planner" | "finance") => {
  const side = doorSide(room);
  return { x: -side * (ROOM_SIZE.far - 0.06), out: side };
};
const ROYAL_BLUE = 0x4169e1;

/**
 * Gold for a control room, with a faint glow of its own (the room is dim, and without it
 * gold reads as olive). The glow follows the growth glow setting.
 */
const roomGold = (
  kit: Kit,
  look: { color: number; roughness: number; metalness: number; emissive: number; glow: number },
) =>
  kit.keep(
    new THREE.MeshStandardMaterial({
      color: look.color,
      roughness: look.roughness,
      metalness: look.metalness,
      emissive: look.emissive,
      emissiveIntensity: look.glow * LOOK.growth.pieceGlow,
    }),
  );

/**
 * The room's smooth gold. (The hull's crumpled foil, right for the outside, turns to
 * speckles this close up.)
 */
const smoothGold = (kit: Kit) =>
  roomGold(kit, {
    color: 0xd9a63e,
    roughness: 0.3,
    metalness: 0.9,
    emissive: 0x6a4708,
    glow: 0.45,
  });

/**
 * Many little animated parts in one draw call: one instance each, all the same shape, set each
 * frame by `place`. (`mesh` is the one mesh to add to a group.)
 */
function swarm(kit: Kit, shape: THREE.BufferGeometry, material: THREE.Material, count: number) {
  const mesh = kit.keep(new THREE.InstancedMesh(shape, material, Math.max(1, count)));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  return {
    mesh,
    place(i: number, at: THREE.Vector3, scale: THREE.Vector3) {
      mesh.setMatrixAt(i, m.compose(at, turn, scale));
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/**
 * Level 50, Mission Control: a raised readout screen under each of the two wall displays
 * the camera sees and a thin ticker above it, their bars moving (every bar in its own phase).
 */
export function wallScreens(tint: string, kit: Kit): Piece {
  const c = palette(tint, kit);
  const wall = farWall("planner");
  const group = new THREE.Group();
  const face = kit.keep(new THREE.MeshBasicMaterial({ color: 0x0a1430, toneMapped: false }));
  const rim = c.glow(ROYAL_BLUE, 2.2);
  const colours = [c.glow(0x64d2ff, 1.4), c.glow(0x30d158, 1.3), c.glow(0xffb340, 1.3)];
  const barGeo = kit.keep(new THREE.BoxGeometry(0.012, 1, 0.055));
  barGeo.translate(0, 0.5, 0); // grows up from its foot
  const b = builder(kit);
  type Bar = { colour: number; index: number; at: THREE.Vector3; height: number; phase: number };
  const bars: Bar[] = [];
  const counts = [0, 0, 0];
  const dots: { at: THREE.Vector3; phase: number }[] = [];
  /** One screen, w along the wall by h tall, centred at height y and bay centre z. */
  const screen = (z: number, y: number, w: number, h: number, n: number, ticker = false) => {
    const at = (depth: number, dy = 0, dz = 0) =>
      new THREE.Vector3(wall.x + wall.out * depth, y + dy, z + dz);
    b.box(0.05, h + 0.04, w + 0.04, c.dark, at(0.025));
    b.box(0.012, h, w, face, at(0.056));
    for (const lift of [-1, 1])
      b.box(0.014, 0.012, w + 0.03, rim, at(0.06, lift * (h / 2 + 0.014)));
    for (const along of [-1, 1]) {
      b.box(0.014, h + 0.03, 0.012, rim, at(0.06, 0, along * (w / 2 + 0.014)));
    }
    const pitch = ticker ? 0.06 : 0.085;
    const lead = ticker ? 0.07 : 0.09;
    const slots = Math.floor((w - lead * 2) / pitch) + 1;
    for (let i = 0; i < slots; i++) {
      const colour = (i + n) % colours.length;
      bars.push({
        colour,
        index: counts[colour]!++,
        at: at(0.068, -h / 2 + (ticker ? 0.02 : 0.05), -w / 2 + lead + i * pitch),
        height: h - (ticker ? 0.04 : 0.12),
        phase: n * 1.9 + i * 0.8,
      });
    }
    if (!ticker) {
      b.box(0.008, 0.012, w - 0.1, c.soft, at(0.064, h / 2 - 0.045));
      dots.push({ at: at(0.068, h / 2 - 0.022, w / 2 - 0.05), phase: n });
    }
  };
  // The first bay is behind the camera's view, so the screens go in the two it sees.
  FAR_BAYS.zs.slice(1).forEach((z, i) => {
    screen(z, 0.52, FAR_BAYS.panelWidth, 0.42, i);
    screen(z, 2.285, FAR_BAYS.panelWidth, 0.08, i + 1, true);
  });
  b.into(group);
  const swarms = colours.map((m, k) => {
    const bank = swarm(kit, barGeo, m, counts[k]!);
    group.add(bank.mesh);
    return bank;
  });
  const lamps = swarm(kit, kit.keep(new THREE.SphereGeometry(0.018, 8, 6)), c.lamp, dots.length);
  group.add(lamps.mesh);
  const size = new THREE.Vector3();
  const lampSize = new THREE.Vector3();
  const update = (t: number) => {
    for (const bar of bars) {
      const k = 0.55 + 0.42 * Math.sin(t * 1.3 + bar.phase) * Math.cos(t * 0.47 + bar.phase * 2);
      swarms[bar.colour]!.place(bar.index, bar.at, size.set(1, bar.height * k, 1));
    }
    dots.forEach((d, i) =>
      lamps.place(i, d.at, lampSize.setScalar(Math.sin(t * 2 + d.phase) > 0 ? 1.2 : 0.6)),
    );
  };
  update(0);
  return { group, update };
}

/** The table stands clear of the console desk (its outer edge is 1.1 out) and of the far wall. */
const TABLE_AT = { x: -2.0, z: 0.42 } as const;

/** Level 90, Mission Control: a table projecting a live-looking map of the belt. */
export function mapTable(tint: string, kit: Kit): Piece {
  const c = palette(tint, kit);
  const group = new THREE.Group();
  group.position.set(TABLE_AT.x, 0, TABLE_AT.z);
  const rim = c.glow(ROYAL_BLUE, 2.4);
  const b = builder(kit);
  b.cylinder(0.3, 0.36, 0.08, c.dark, [0, 0.04, 0], { sides: 32 });
  b.cylinder(0.12, 0.16, 0.62, c.hull, [0, 0.38, 0], { sides: 20 });
  b.cylinder(0.47, 0.4, 0.12, c.dark, [0, 0.72, 0], { sides: 40 });
  b.cylinder(0.43, 0.43, 0.012, c.glow(0x16306e, 1.4), [0, 0.787, 0], { sides: 40 });
  b.hoop(0.47, 0.018, rim, [0, 0.78, 0]);
  b.hoop(0.3, 0.006, c.soft, [0, 0.796, 0]);
  b.hoop(0.16, 0.026, rim, [0, 0.14, 0]);
  b.into(group);

  // The hologram: the station in the middle, the seven asteroids turning round it.
  const holo = new THREE.Group();
  const add = (parent: THREE.Object3D, shape: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.Mesh(kit.keep(shape), m);
    parent.add(mesh);
    return mesh;
  };
  const cone = add(holo, new THREE.CylinderGeometry(0.46, 0.4, 0.34, 40, 1, true), c.beam(0.07));
  cone.position.y = 0.96;
  const map = new THREE.Group();
  map.position.y = 1.08;
  map.rotation.x = -0.12;
  const light = c.glow(0xbfe8ff, 2);
  add(map, new THREE.SphereGeometry(0.055, 14, 10), light);
  add(map, new THREE.BoxGeometry(0.28, 0.018, 0.018), light);
  for (const x of [-0.12, 0.12]) {
    add(map, new THREE.CapsuleGeometry(0.028, 0.05, 4, 8), light).geometry.rotateZ(Math.PI / 2);
    map.children.at(-1)!.position.x = x;
  }
  const orbit = add(map, new THREE.TorusGeometry(0.34, 0.004, 4, 64), c.beam(0.8));
  orbit.rotation.x = Math.PI / 2;
  const inner = add(map, new THREE.TorusGeometry(0.17, 0.003, 4, 48), c.beam(0.5));
  inner.rotation.x = Math.PI / 2;
  const ring = new THREE.Group();
  const rockGeo = kit.keep(new THREE.DodecahedronGeometry(0.04, 0));
  const rocks = ASTEROIDS.map((a) => {
    const angle = (a.angleDeg * Math.PI) / 180;
    const rock = new THREE.Mesh(rockGeo, c.glow(a.tint, 1.8));
    rock.position.set(Math.cos(angle) * 0.34, 0, Math.sin(angle) * 0.34);
    ring.add(rock);
    return rock;
  });
  map.add(ring);
  const sweep = add(map, new THREE.CircleGeometry(0.34, 24, 0, 0.7), c.beam(0.22));
  sweep.geometry.rotateX(-Math.PI / 2);
  holo.add(map);
  noClicks(holo);
  group.add(holo);
  return {
    group,
    update(t) {
      ring.rotation.y = -t * 0.22;
      sweep.rotation.y = t * 0.9;
      map.position.y = 1.08 + Math.sin(t * 1.1) * 0.015;
      rocks.forEach((r, i) => r.rotation.set(t * 0.5 + i, t * 0.7, 0));
    },
  };
}

/**
 * Level 50, the Vault: gold-framed deposit boxes with steel doors, in two rows under the two wall
 * displays the camera sees. Each has a gold light that blinks.
 */
export function depositBoxes(tint: string, kit: Kit): Piece {
  const c = palette(tint, kit);
  const gold = smoothGold(kit);
  const wall = farWall("finance");
  const group = new THREE.Group();
  const steel = kit.keep(
    new THREE.MeshStandardMaterial({ color: 0x8b93a3, roughness: 0.35, metalness: 0.9 }),
  );
  const slot = c.glow(0xffc24a, 2.2);
  const blinks: THREE.Vector3[] = [];
  const b = builder(kit);
  const H = 0.26;
  const box = (y: number, z: number) => {
    const at = (depth: number, dy = 0, dz = 0) =>
      new THREE.Vector3(wall.x + wall.out * depth, y + dy, z + dz);
    b.box(0.09, H + 0.03, 0.33, gold, at(0.045));
    b.box(0.03, H - 0.02, 0.28, steel, at(0.1));
    b.box(0.014, 0.022, 0.15, slot, at(0.118, -H / 2 + 0.065));
    b.box(0.03, 0.02, 0.09, gold, at(0.125, 0.02), { near: true });
    blinks.push(at(0.118, H / 2 - 0.06, 0.1));
  };
  for (const z of FAR_BAYS.zs.slice(1)) {
    for (const y of [0.29, 0.6]) for (const k of [-1, 0, 1]) box(y, z + k * 0.37);
  }
  b.into(group);
  const lamps = swarm(
    kit,
    kit.keep(new THREE.BoxGeometry(0.012, 0.03, 0.05)),
    c.lamp,
    blinks.length,
  );
  group.add(lamps.mesh);
  const size = new THREE.Vector3();
  const update = (t: number) =>
    blinks.forEach((at, i) =>
      lamps.place(
        i,
        at,
        size.set(1, 1, 1).multiplyScalar(Math.sin(t * 1.7 + i * 2.4) > -0.4 ? 1 : 0.45),
      ),
    );
  update(0);
  return { group, update };
}

/** The cabinet stands 0.24 off the far wall, in the plain strip of wall by the window wall. */
const SHELF_AT = { x: ROOM_SIZE.far - 0.06 - 0.24, z: FAR_BAYS.end.z } as const;

/**
 * Level 70, the Vault: a tall gold display cabinet in the plain strip of far wall beside the
 * windows (where no wall display hangs): four shelves of stacked bars, a trophy cup and a gold
 * orb, a lit edge under each shelf and a few sparkles.
 */
export function goldShelf(tint: string, kit: Kit): Piece {
  const c = palette(tint, kit);
  const gold = smoothGold(kit);
  const bright = roomGold(kit, {
    color: 0xffd36a,
    roughness: 0.22,
    metalness: 1,
    emissive: 0x6b4a08,
    glow: 0.55,
  });
  const group = new THREE.Group();
  group.position.set(SHELF_AT.x, 0, SHELF_AT.z);
  const b = builder(kit);
  const W = 0.34; // along the wall
  const D = 0.3;
  b.box(D, 0.16, W + 0.03, c.dark, [0, 0.08, 0]);
  for (const z of [-W / 2, W / 2]) {
    for (const x of [-D / 2, D / 2]) b.box(0.03, 1.36, 0.03, gold, [x, 0.84, z]);
  }
  const shelves = [0.26, 0.6, 0.94, 1.28];
  for (const y of shelves) {
    b.box(D, 0.025, W, gold, [0, y, 0]);
    b.box(0.012, 0.012, W - 0.04, c.glow(0xffc24a, 2), [-D / 2 - 0.008, y - 0.02, 0]);
  }
  b.box(D + 0.04, 0.05, W + 0.02, gold, [0, 1.54, 0]);
  /** A gold bar: narrower at the top, lying along the shelf's depth. */
  const bar = (y: number, z: number) => {
    const shape = new THREE.CylinderGeometry(0.052, 0.072, 0.065, 4, 1);
    shape.rotateY(Math.PI / 4);
    b.add(shape, bright, [0, y + 0.033, z], { size: [1.9, 1, 1] });
  };
  for (const [y, rows] of [
    [shelves[0]!, 3],
    [shelves[1]!, 2],
  ] as const) {
    for (let level = 0; level < rows; level++) {
      const n = 3 - level;
      for (let i = 0; i < n; i++) bar(y + 0.015 + level * 0.066, (i - (n - 1) / 2) * 0.1);
    }
  }
  // A trophy cup, then a gold orb on its little stand.
  const cup = new THREE.LatheGeometry(
    [
      [0, 0],
      [0.06, 0],
      [0.02, 0.03],
      [0.016, 0.08],
      [0.07, 0.13],
      [0.085, 0.21],
    ].map(([r, y]) => new THREE.Vector2(r!, y!)),
    24,
  );
  b.add(cup, bright, [0, shelves[2]! + 0.015, 0]);
  b.ball(0.08, bright, [0, shelves[3]! + 0.11, 0]);
  b.cylinder(0.045, 0.06, 0.03, gold, [0, shelves[3]! + 0.0275, 0]);
  b.into(group);
  const sparkGeo = kit.keep(new THREE.OctahedronGeometry(0.02, 0));
  const sparks = [
    [shelves[1]! + 0.2, 0.08],
    [shelves[2]! + 0.26, -0.06],
    [shelves[3]! + 0.22, 0.06],
  ].map(([y, z]) => {
    const spark = new THREE.Mesh(sparkGeo, c.glow(0xfff2c8, 2.6));
    spark.position.set(-0.12, y!, z!);
    group.add(spark);
    return spark;
  });
  return {
    group,
    update(t) {
      sparks.forEach((s, i) => s.scale.setScalar(Math.max(0, Math.sin(t * 1.8 + i * 2.1)) ** 3));
    },
  };
}

/** Level 90, the Vault: a gold finish on the round vault door. */
export function goldVaultDoor(tint: string, kit: Kit): Piece {
  const c = palette(tint, kit);
  const gold = smoothGold(kit);
  const bright = roomGold(kit, {
    color: 0xffd36a,
    roughness: 0.2,
    metalness: 1,
    emissive: 0x5c3f06,
    glow: 0.5,
  });
  const R = VAULT_DOOR.radius;
  const face = -VAULT_DOOR.thickness / 2;
  return still(kit, (b) => {
    const across: [number, number, number] = [0, 0, Math.PI / 2];
    const hoop = (r: number, tube: number, m: THREE.Material, x: number) =>
      b.add(new THREE.TorusGeometry(r, tube, 8, 72), m, [x, 0, 0], {
        turn: [0, Math.PI / 2, 0],
      });
    // A gold face over the steel, behind the wheel.
    b.cylinder(R - 0.015, R - 0.015, 0.02, gold, [face - 0.012, 0, 0], {
      turn: across,
      sides: 72,
    });
    hoop(R - 0.04, 0.032, bright, face - 0.035);
    hoop(R * 0.68, 0.022, bright, face - 0.03);
    hoop(R * 0.34, 0.018, bright, face - 0.028);
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const from = new THREE.Vector3(face - 0.026, Math.cos(a) * 0.3, Math.sin(a) * 0.3);
      const to = new THREE.Vector3(face - 0.026, Math.cos(a) * 0.46, Math.sin(a) * 0.46);
      b.rod(from, to, k % 2 ? 0.008 : 0.016, bright);
      if (k % 2 === 0) {
        b.ball(0.027, bright, [face - 0.035, Math.cos(a) * 0.6, Math.sin(a) * 0.6]);
      }
    }
    // A lit seam just inside the rim, and a gold crest over the wheel.
    hoop(R * 0.83, 0.009, c.lit, face - 0.032);
    b.add(new THREE.OctahedronGeometry(0.06, 0), bright, [face - 0.04, 0.55, 0], {
      size: [0.5, 1.3, 1],
    });
  });
}
