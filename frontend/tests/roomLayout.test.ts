// Tests for the station rooms' layout (interior/stationLayout.ts): the wider room fits the
// hull and hallway door, the camera still frames robot and desk, windows have clear
// spots, the rounded desk leaves a walkway, and level-up pieces land on solid wall.
// Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { depositBoxes, goldShelf, mapTable, wallScreens } from "../src/belt/growth/roomPieces.ts";
import { greetingAt, greetingPoints } from "../src/interior/vaultGreeting.ts";
import {
  CONSOLE_DESK,
  doorSide,
  HALL,
  MODULE_X,
  ROOM_BACK_SPOTS,
  insideStation,
  ROOM_DOOR,
  ROOM_OFFSET,
  ROOM_SIZE,
  roomSpanX,
  ROOM_WINDOWS,
  roomClear,
  roomView,
  roomWindowRects,
  VAULT_DOOR,
} from "../src/interior/stationLayout.ts";
import { stubKit } from "./growthStub.ts";

const ROOMS = ["planner", "finance"] as const;
/** The module hull (station.ts): a cylinder of this radius, 8 long, round its x axis. */
const HULL = { radius: 2.15, halfLength: 4 };
/** Today's room, for "more" and "at most this far back" comparisons. */
const OLD = {
  width: 4.4,
  back: -2.4,
  front: 1.9,
  windows: 1,
  camera: new THREE.Vector3(1.2, 2.3, -2.2),
};
const FRAME = 0.12;

test("the room is bigger than today's, and still ends exactly at the hallway", () => {
  assert.ok(
    ROOM_SIZE.width > OLD.width && ROOM_SIZE.back < OLD.back && ROOM_SIZE.front > OLD.front,
  );
  assert.ok(Math.abs(ROOM_SIZE.near + ROOM_SIZE.far - ROOM_SIZE.width) < 1e-9);
  for (const id of ROOMS) {
    // The door-side wall is the hallway's end wall, so the hallway never pokes into the room.
    const doorWallX = MODULE_X[id] + doorSide(id) * ROOM_SIZE.near;
    assert.ok(Math.abs(Math.abs(doorWallX) - HALL.endX) < 1e-9, `${id} door wall ${doorWallX}`);
  }
  assert.ok(Math.abs(VAULT_DOOR.x - HALL.endX) < 1e-9);
});

test("the wider room fits the module hull lengthwise, and the hallway door fits its wall", () => {
  for (const id of ROOMS) {
    const far = MODULE_X[id] - doorSide(id) * ROOM_SIZE.far;
    assert.ok(
      Math.abs(far - MODULE_X[id]) <= HULL.halfLength,
      `${id} far wall inside the cylinder`,
    );
  }
  assert.ok(ROOM_DOOR.half * 2 > HALL.width && ROOM_DOOR.half < -ROOM_SIZE.back - 0.5);
  assert.ok(ROOM_DOOR.half < ROOM_SIZE.front - 0.5, "the front wall's frame clears the door");
  assert.ok(ROOM_DOOR.top < ROOM_SIZE.height);
  // The box's back corners (floor and ceiling) stand proud of the hull's round section, as
  // today's room did; that bounded protrusion is hidden by the inside/outside swap (below). Keep it
  // bounded: no corner farther from the module axis than 3.6 (the ceiling corners are the farthest).
  const protrusion = Math.max(
    ...[0, ROOM_SIZE.height].map((y) => Math.hypot(ROOM_SIZE.back, y + ROOM_OFFSET.y)),
  );
  assert.ok(protrusion < 3.6, `back corner ${protrusion.toFixed(2)} from the module axis`);
});

test("roomView frames the robot and the desk from the same direction, at most the added depth further back", () => {
  const added =
    OLD.front - OLD.back < ROOM_SIZE.front - ROOM_SIZE.back
      ? ROOM_SIZE.front - ROOM_SIZE.back - (OLD.front - OLD.back)
      : 0;
  for (const id of ROOMS) {
    const v = roomView(id);
    const side = doorSide(id);
    assert.equal(Math.sign(v.camera.x), side, "camera on the door side, as today");
    assert.ok(v.camera.z > ROOM_SIZE.back + 0.3, "inside the room");
    assert.ok(Math.abs(v.camera.x) < (v.camera.x * side > 0 ? ROOM_SIZE.near : ROOM_SIZE.far));
    const was = new THREE.Vector3(OLD.camera.x * side, OLD.camera.y, OLD.camera.z).distanceTo(
      v.screen,
    );
    assert.ok(v.camera.distanceTo(v.screen) <= was + added + 1e-9);
    // The robot and the whole desk are in front of the camera along its look direction.
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(v.turn).negate();
    const around = [
      new THREE.Vector3(0, 0.8, 0),
      ...deskOutline().map((p) => new THREE.Vector3(p.x, CONSOLE_DESK.topY, p.z)),
    ];
    for (const p of around) {
      assert.ok(
        p.clone().sub(v.camera).dot(forward) > 0.5,
        `${id} ${p.x.toFixed(2)},${p.z.toFixed(2)} in front`,
      );
    }
  }
});

test("there are more windows and more glass than today, as panoramic bands", () => {
  assert.ok(ROOM_WINDOWS.length > OLD.windows);
  const glass = ROOM_WINDOWS.reduce((n, w) => n + w.w * w.h, 0);
  assert.ok(
    glass > (OLD.width - 0.2) * (ROOM_SIZE.height - 0.32 - 0.12),
    `glass ${glass.toFixed(1)}`,
  );
  assert.ok(
    ROOM_WINDOWS.some((w) => w.wall === "window" && w.w >= 1.2),
    "wide bays on the window wall",
  );
  for (const w of ROOM_WINDOWS) {
    assert.ok(
      w.w > 0 && w.h > 0 && w.y > 0 && w.y + w.h < ROOM_SIZE.height - FRAME,
      JSON.stringify(w),
    );
  }
});

test("windows stay inside their wall's frame and never overlap each other, the door or the back wall's spots", () => {
  for (const id of ROOMS) {
    const rects = roomWindowRects(id);
    assert.equal(rects.length, ROOM_WINDOWS.length);
    const [lo, hi] = roomSpanX(id);
    rects.forEach((a, i) => {
      assert.ok(
        a.x0 >= lo + FRAME - 1e-9 && a.x1 <= hi - FRAME + 1e-9,
        `${id} window ${i} in the frame`,
      );
      rects.forEach((b, j) => {
        if (j <= i || a.wall !== b.wall) return;
        const apart =
          a.x1 <= b.x0 - 0.04 || b.x1 <= a.x0 - 0.04 || a.y1 <= b.y0 - 0.04 || b.y1 <= a.y0 - 0.04;
        assert.ok(apart, `${id} windows ${i} and ${j} overlap`);
      });
      if (a.wall === "back") {
        for (const s of ROOM_BACK_SPOTS(id)) {
          const apart = a.x1 <= s.x0 || s.x1 <= a.x0 || a.y1 <= s.y0 || s.y1 <= a.y0;
          assert.ok(apart, `${id} back window ${i} over a ${s.name}`);
        }
      }
    });
    // The hallway door is in a side wall, which has no window.
    assert.ok(rects.every((r) => r.wall === "window" || r.wall === "back"));
  }
});

/** The desk's outline: its arc corners and a few points along both edges (room coordinates). */
function deskOutline() {
  const out: { x: number; z: number }[] = [];
  const half = (CONSOLE_DESK.sweepDeg / 2) * (Math.PI / 180);
  for (const r of [CONSOLE_DESK.innerR, CONSOLE_DESK.innerR + CONSOLE_DESK.depth]) {
    for (let i = 0; i <= 8; i++) {
      const a = -half + (i / 8) * 2 * half;
      out.push({ x: Math.sin(a) * r, z: CONSOLE_DESK.z + Math.cos(a) * r });
    }
  }
  return out;
}

test("the rounded desk leaves a walkway of 0.7 from the door to the chair, and the greeting glides clear", () => {
  assert.ok(CONSOLE_DESK.sweepDeg > 90 && CONSOLE_DESK.sweepDeg < 200);
  assert.ok(CONSOLE_DESK.innerR > 0.5, "room for the chair inside the curve");
  assert.ok(
    !roomClear("finance", { x: 0, z: CONSOLE_DESK.z + CONSOLE_DESK.innerR + 0.1 }),
    "the desk is solid",
  );
  assert.ok(roomClear("finance", { x: 0, z: 0 }), "the chair is clear");
  for (const id of ROOMS) {
    const doorX = doorSide(id) * ROOM_SIZE.near;
    // From the door's line (z = 0) to the chair: the gap between the wall and the desk's side.
    const reach = Math.max(...deskOutline().map((p) => Math.abs(p.x)));
    assert.ok(
      ROOM_SIZE.near - reach >= 0.7,
      `${id} walkway ${(ROOM_SIZE.near - reach).toFixed(2)}`,
    );
    // The door's whole opening is clear a little way in, and the chair is reachable along z = -0.3.
    for (let z = -ROOM_DOOR.half; z <= ROOM_DOOR.half; z += 0.1) {
      assert.ok(
        roomClear(id, { x: doorX - doorSide(id) * 0.3, z }),
        `${id} inside the door at z ${z}`,
      );
    }
    for (let k = 0.1; k <= 1; k += 0.1) {
      assert.ok(roomClear(id, { x: doorX * (1 - k), z: -0.3 * k }), `${id} path ${k}`);
    }
  }
  const pts = greetingPoints();
  for (let s = 0; s <= 8; s += 0.1) {
    const p = greetingAt(s, pts).robot.position;
    if (p.x < -ROOM_SIZE.near + 0.1) continue; // in the hallway or the doorway
    assert.ok(
      roomClear("finance", { x: p.x, z: p.z }),
      `greeting at ${s.toFixed(1)}s (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`,
    );
  }
});

test("every interior level-up spot lands on a solid wall section, not a window", () => {
  const pieces = [
    ["planner", "wallScreens", wallScreens, "far"],
    ["planner", "mapTable", mapTable, "floor"],
    ["finance", "depositBoxes", depositBoxes, "far"],
    ["finance", "goldShelf", goldShelf, "far"],
  ] as const;
  for (const [id, name, make, where] of pieces) {
    const group = make("#64d2ff", stubKit().kit).group;
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    const [lo, hi] = roomSpanX(id);
    assert.ok(
      box.min.x > lo - 0.001 && box.max.x < hi + 0.001,
      `${name} x ${box.min.x}..${box.max.x}`,
    );
    // Not on the window wall or the back wall (the only walls with glass), clear of their frames.
    assert.ok(
      box.min.z > ROOM_SIZE.back + FRAME && box.max.z < ROOM_SIZE.front - FRAME,
      `${name} z`,
    );
    if (where === "far") {
      const wallX = -doorSide(id) * ROOM_SIZE.far;
      const nearest =
        Math.abs(box.min.x - wallX) < Math.abs(box.max.x - wallX) ? box.min.x : box.max.x;
      assert.ok(
        Math.abs(nearest - wallX) < 0.6,
        `${name} hugs the far wall (${nearest.toFixed(2)} vs ${wallX})`,
      );
    }
    // And never in front of a window: the wall pieces are on a side wall; the table keeps its distance.
    for (const r of roomWindowRects(id)) {
      const wall = r.wall === "window" ? ROOM_SIZE.front : ROOM_SIZE.back;
      const gap = Math.min(Math.abs(box.max.z - wall), Math.abs(box.min.z - wall));
      assert.ok(gap > 0.1, `${name} stays off the ${r.wall} wall (${gap.toFixed(2)})`);
    }
  }
  // The gold vault door is the door itself, in the hallway end wall.
  assert.ok(Math.abs(VAULT_DOOR.x - MODULE_X.finance + ROOM_SIZE.near) < 1e-9);
});

test("no camera inside a room ever flips to the exterior view", () => {
  for (const id of ROOMS) {
    const [lo, hi] = roomSpanX(id);
    const view = roomView(id);
    const at = (p: THREE.Vector3) => ({
      x: MODULE_X[id] + p.x,
      y: ROOM_OFFSET.y + p.y,
      z: p.z,
    });
    // every corner of the room, the room camera and the screen camera
    const spots = [lo, hi].flatMap((x) =>
      [ROOM_SIZE.back, ROOM_SIZE.front].flatMap((z) =>
        [0, ROOM_SIZE.height].map((y) => new THREE.Vector3(x, y, z)),
      ),
    );
    for (const p of [...spots, view.camera, view.screenCamera]) {
      assert.ok(insideStation(at(p)), `${id} ${p.toArray()} shows the exterior`);
    }
  }
});
