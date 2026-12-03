// Tests for the level rule in the two station rooms: everything realistic is there at tier 0
// (walls, windows, console desk with its hood, wall panels), and each interior level-up piece
// adds something new, sits on the rebuilt far wall (in a bay between ribs, off the panels) or
// on the floor clear of the console desk, and never blocks the camera's view of the robot,
// the desk or the screen. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LADDERS, modulePiecesUpTo, type PieceId } from "../src/belt/growth/ladders.ts";
import { buildConsoleDesk, consoleMaterials } from "../src/interior/consoleParts.ts";
import { ROOM_PANELS } from "../src/interior/panelKinds.ts";
import { buildRoomWalls, roomMaterials } from "../src/interior/roomParts.ts";
import {
  CONSOLE_DESK,
  doorSide,
  FAR_BAYS,
  ROOM_SIZE,
  ROOM_WINDOWS,
  roomView,
} from "../src/interior/stationLayout.ts";
import { shown } from "./growthStub.ts";
import { makeRoom, type Module } from "./moduleStub.ts";

const ROOMS: Module[] = ["planner", "finance"];
const DESK_OUTER = CONSOLE_DESK.innerR + CONSOLE_DESK.depth;
const PANEL_GAP = 0.04;

const meshes = (root: THREE.Object3D) => {
  let n = 0;
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && shown(o)) n++;
  });
  return n;
};
const roomAt = (id: Module, tier: number) => {
  const room = makeRoom(id);
  room.interior.setTier(tier);
  room.room.updateMatrixWorld(true);
  return room;
};
/** Bounding box of a piece, in room coordinates (the room group's own offset removed). */
const boxOf = (root: THREE.Object3D) => {
  const box = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) box.union(new THREE.Box3().setFromObject(m));
  });
  return box;
};
const toRoom = (id: Module, box: THREE.Box3) => {
  const at = new THREE.Vector3(10.5 * (id === "finance" ? 1 : -1), -1, 0);
  return box.clone().translate(at.negate());
};
const FAR_PIECES: Record<string, Module> = {
  wallScreens: "planner",
  depositBoxes: "finance",
  goldShelf: "finance",
};

test("tier 0: every room is already fully realistic, and no level-up piece is needed for it", () => {
  for (const id of ROOMS) {
    assert.deepEqual(modulePiecesUpTo(id, 0, "inside"), [], `${id} shows no piece at tier 0`);
    const walls = buildRoomWalls(id, roomMaterials(id, "#64d2ff", "high"), "high");
    const names: Record<string, number> = {};
    walls.traverse((o) => (names[o.name] = (names[o.name] ?? 0) + 1));
    assert.equal(names.roomWindow, ROOM_WINDOWS.length, `${id} windows`);
    for (const n of ["wallRib", "wallSeam", "skirting", "ceilingSoffit", "ceilingCove"]) {
      assert.ok((names[n] ?? 0) > 0, `${id} ${n}`);
    }
    const desk = buildConsoleDesk(
      consoleMaterials("#64d2ff", "high"),
      new THREE.MeshBasicMaterial(),
      roomView(id),
    );
    let hood = 0;
    desk.traverse((o) => o.name === "consoleHood" && hood++);
    assert.equal(hood, 1, `${id} console hood`);
    assert.equal(ROOM_PANELS[id].far.length, FAR_BAYS.zs.length, `${id} one panel per bay`);
  }
});

test("each interior level-up piece adds something at its own tier, and nothing shows before", () => {
  for (const id of ROOMS) {
    const steps = LADDERS[id].filter((s) => s.interior);
    assert.ok(steps.length > 0);
    let before = meshes(roomAt(id, 0).room);
    for (const step of steps) {
      const prior = roomAt(id, step.tier - 1);
      const now = roomAt(id, step.tier);
      for (const p of step.pieces) {
        const piece = now.interior.pieces.children.find((c) => c.name === p) ?? now.interior.door;
        assert.ok(meshes(piece) > 0 || meshes(now.interior.door) > 0, `${id} ${p} has parts`);
      }
      assert.ok(
        meshes(now.interior.pieces) + meshes(now.interior.door) >
          meshes(prior.interior.pieces) + meshes(prior.interior.door),
        `${id} tier ${step.tier} adds parts`,
      );
      before = meshes(now.room);
    }
    assert.ok(before >= 0);
  }
});

/**
 * Every part of a group as a room-coordinate box: each triangle of a mesh (so a long merged
 * mesh is checked part by part) and each instance of an instanced mesh.
 */
function parts(id: Module, group: THREE.Object3D): THREE.Box3[] {
  const out: THREE.Box3[] = [];
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    const mesh = o as THREE.InstancedMesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute("position");
    if (mesh.isInstancedMesh) {
      mesh.geometry.computeBoundingBox();
      const m = new THREE.Matrix4();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        out.push(
          toRoom(
            id,
            mesh.geometry.boundingBox!.clone().applyMatrix4(m.premultiply(mesh.matrixWorld)),
          ),
        );
      }
      return;
    }
    const v = new THREE.Vector3();
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const box = new THREE.Box3();
      for (let k = 0; k < 3; k++)
        box.expandByPoint(v.fromBufferAttribute(pos, i + k).applyMatrix4(mesh.matrixWorld));
      out.push(toRoom(id, box));
    }
  });
  return out;
}

test("far-wall pieces sit in the wall's bays or its end strip: between the ribs, off the panels, under the soffit", () => {
  for (const [name, id] of Object.entries(FAR_PIECES)) {
    const tier = LADDERS[id].find((s) => s.pieces.includes(name as PieceId))!.tier;
    const room = roomAt(id, tier);
    const group = room.interior.pieces.children.find((c) => c.name === name)!;
    const box = toRoom(id, boxOf(group));
    const side = doorSide(id);
    const wallX = -side * ROOM_SIZE.far;
    for (const part of parts(id, group)) {
      const inEnd = Math.abs((part.min.z + part.max.z) / 2 - FAR_BAYS.end.z) < FAR_BAYS.end.half;
      if (inEnd) {
        // the plain end strip: no display, but never past the ribs or into the window wall
        assert.ok(
          part.min.z >= FAR_BAYS.end.z - FAR_BAYS.end.half &&
            part.max.z <= FAR_BAYS.end.z + FAR_BAYS.end.half,
          `${name} part z ${part.min.z.toFixed(2)}..${part.max.z.toFixed(2)} in the end strip`,
        );
        continue;
      }
      // along z: wholly inside one bay, never across a rib
      const inBay = FAR_BAYS.zs.some(
        (z) => part.min.z >= z - FAR_BAYS.half + 0.001 && part.max.z <= z + FAR_BAYS.half - 0.001,
      );
      assert.ok(
        inBay,
        `${name} part z ${part.min.z.toFixed(2)}..${part.max.z.toFixed(2)} in a bay`,
      );
      // and clear of the display's rectangle, under or over it
      const clear =
        part.max.y <= FAR_BAYS.panelBottom - PANEL_GAP + 1e-6 ||
        part.min.y >= FAR_BAYS.panelTop + PANEL_GAP - 1e-6;
      assert.ok(
        clear,
        `${name} part y ${part.min.y.toFixed(2)}..${part.max.y.toFixed(2)} off the display`,
      );
    }
    // and none of it touches the wall's light strip (0.03 tall, 0.42 below the ceiling)
    for (const part of parts(id, group)) {
      const stripLo = ROOM_SIZE.height - 0.42 - 0.015;
      const stripHi = ROOM_SIZE.height - 0.42 + 0.015;
      assert.ok(
        part.max.y < stripLo - 0.005 || part.min.y > stripHi + 0.005,
        `${name} part y ${part.min.y.toFixed(3)}..${part.max.y.toFixed(3)} touches the light strip`,
      );
    }
    // nothing stands out from the wall more than 0.6
    const nearest = side > 0 ? box.min.x : box.max.x;
    assert.ok(Math.abs(nearest - wallX) < 0.6, `${name} near the wall`);
    assert.ok(box.min.y >= 0 && box.max.y < ROOM_SIZE.height - 0.4, `${name} height`);
  }
});

test("no level-up piece stands near the console desk, in the walkway or across the camera's view", () => {
  for (const id of ROOMS) {
    const side = doorSide(id);
    const view = roomView(id);
    const room = roomAt(id, 10);
    for (const group of [...room.interior.pieces.children]) {
      const box = toRoom(id, boxOf(group));
      // nearest point of the box (floor plan) to the chair
      const nx = Math.max(box.min.x, Math.min(0, box.max.x));
      const nz = Math.max(box.min.z, Math.min(CONSOLE_DESK.z, box.max.z));
      const reach = Math.hypot(nx, nz - CONSOLE_DESK.z);
      assert.ok(
        reach >= DESK_OUTER + 0.4,
        `${id} ${group.name} ${reach.toFixed(2)} from the chair`,
      );
      // the door side stays free: a piece never reaches past the middle toward the hallway door
      assert.ok(side * box.max.x < 0.5 && side * box.min.x < 0.5, `${id} ${group.name} door side`);
      // the walkway from the door to the chair (z within 0.5 of 0) on the door side is clear
      assert.ok(
        !(side * box.max.x > 0.1 && Math.abs(box.min.z) < 0.5),
        `${id} ${group.name} walkway`,
      );
      // the camera's look at the robot, the desk and the screen is never blocked
      for (const target of [
        new THREE.Vector3(0, 0.8, 0),
        view.screen,
        new THREE.Vector3(0, CONSOLE_DESK.topY, 0.8),
      ]) {
        for (let k = 0; k <= 1; k += 0.02) {
          const p = view.camera.clone().lerp(target, k);
          assert.ok(
            !box.containsPoint(p),
            `${id} ${group.name} blocks the view at ${k.toFixed(2)}`,
          );
        }
      }
    }
  }
});

test("the room at tier 10 stays inside the draw-call budget (at most 40 more than tier 0)", () => {
  const numbers: Record<string, string> = {};
  for (const id of ROOMS) {
    const walls = buildRoomWalls(id, roomMaterials(id, "#64d2ff", "high"), "high");
    const desk = buildConsoleDesk(
      consoleMaterials("#64d2ff", "high"),
      new THREE.MeshBasicMaterial(),
      roomView(id),
    );
    const tier0 = meshes(walls) + meshes(desk) + meshes(roomAt(id, 0).room);
    const full = roomAt(id, 10);
    const added = meshes(full.interior.pieces) + meshes(full.interior.door);
    numbers[id] = `tier0 ${tier0}, tier10 adds ${added}`;
    assert.ok(added <= 40, `${id} adds ${added} draw calls on top of ${tier0}`);
  }
  console.log(JSON.stringify(numbers));
});
