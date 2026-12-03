// Tests for the realistic station rooms (interior/consoleParts.ts, roomParts.ts, robotPoses.ts):
// the rounded control desk with the computer built in, every control with a named purpose, the
// robot's hands on its keyboard and trackpad, the panelled walls with their windows, the clicks,
// and Balanced's lighter walls. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import {
  buildConsoleDesk,
  CONSOLE_PURPOSES,
  consoleMaterials,
  disposeConsoleMaterials,
} from "../src/interior/consoleParts.ts";
import { ROBOT, STATION_POSES, reachedHand } from "../src/interior/robotPoses.ts";
import {
  buildRoomWalls,
  disposeRoomMaterials,
  panelCanvasSize,
  roomMaterials,
} from "../src/interior/roomParts.ts";
import { openOnClick, robotOnClick } from "../src/interior/stationClicks.ts";
import {
  CONSOLE_DESK,
  ROOM_SIZE,
  ROOM_WINDOWS,
  roomView,
  roomWindowRects,
} from "../src/interior/stationLayout.ts";

const ROOMS = ["planner", "finance"] as const;
const OUTER = CONSOLE_DESK.innerR + CONSOLE_DESK.depth;

function consoleFor(id: (typeof ROOMS)[number]) {
  const mats = consoleMaterials("#64d2ff", "high");
  const group = buildConsoleDesk(mats, new THREE.MeshBasicMaterial(), roomView(id), true);
  group.updateMatrixWorld(true);
  return { mats, group };
}
const named = (root: THREE.Object3D, name: string) => {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => o.name === name && out.push(o));
  return out;
};

test("each room's console has the desk, the built-in screen, keyboard and trackpad", () => {
  for (const id of ROOMS) {
    const { mats, group } = consoleFor(id);
    assert.equal(group.name, "consoleDesk");
    for (const n of ["consoleTop", "consoleScreen", "consoleKeyboard", "consoleTrackpad"]) {
      assert.equal(named(group, n).length, 1, `${id} ${n}`);
    }
    disposeConsoleMaterials(mats);
  }
});

test("every control on the desk has a named purpose, and there are no stray buttons", () => {
  const seen = new Set<string>();
  for (const id of ROOMS) {
    const { mats, group } = consoleFor(id);
    group.traverse((o) => {
      const looksLikeControl = /^(button|led|slider|switch|knob)/.test(o.name);
      if (looksLikeControl) assert.equal(o.userData.control, true, `${id} ${o.name} is unnamed`);
      if (o.userData.control === true) {
        assert.ok(
          (CONSOLE_PURPOSES as readonly string[]).includes(o.userData.purpose),
          `${id} ${o.name} purpose ${o.userData.purpose}`,
        );
        seen.add(o.userData.purpose);
        // on the desk top, inside the ring
        const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
        if (o.userData.purpose !== "screen") {
          const r = Math.hypot(p.x, p.z - CONSOLE_DESK.z);
          assert.ok(r > CONSOLE_DESK.innerR - 0.2 && r < OUTER, `${id} ${o.name} r ${r}`);
          assert.ok(p.y >= CONSOLE_DESK.topY - 0.01 && p.y < CONSOLE_DESK.topY + 0.12, o.name);
        }
      }
    });
    disposeConsoleMaterials(mats);
  }
  assert.deepEqual([...seen].sort(), [...CONSOLE_PURPOSES].sort(), "every purpose is used");
});

test("the built-in screen sits where the camera and the screen overlay expect the monitor", () => {
  for (const id of ROOMS) {
    const { group } = consoleFor(id);
    const screen = named(group, "consoleScreen")[0]!;
    const box = new THREE.Box3().setFromObject(screen);
    const c = box.getCenter(new THREE.Vector3());
    assert.ok(c.distanceTo(roomView(id).screen) < 0.03, `${id} ${c.toArray()}`);
  }
});

test("the robot's keys and mouse poses are the console's keyboard and trackpad, and the asteroid desks keep theirs", () => {
  assert.deepEqual(ROBOT.keys.toArray(), [0, 0.78, 0.6]);
  assert.deepEqual(ROBOT.mouse.toArray(), [0.42, 0.77, 0.6]);
  const { group } = consoleFor("planner");
  const kb = new THREE.Box3().setFromObject(named(group, "consoleKeyboard")[0]!);
  const pad = new THREE.Box3().setFromObject(named(group, "consoleTrackpad")[0]!);
  const near = (b: THREE.Box3, p: THREE.Vector3, pad2 = 0.0) =>
    p.x >= b.min.x - pad2 &&
    p.x <= b.max.x + pad2 &&
    p.z >= b.min.z - pad2 &&
    p.z <= b.max.z + pad2 &&
    Math.abs(p.y - b.max.y) < 0.04;
  assert.ok(near(kb, STATION_POSES.keys), "keys pose over the keyboard");
  assert.ok(near(pad, STATION_POSES.mouse), "mouse pose over the trackpad");
  // Where the hands really end up (the arms are limited in length): both hands on the keys, and
  // the right hand on the trackpad.
  const R = new THREE.Vector3(0.3, 0.97, 0.04);
  const L = new THREE.Vector3(-0.3, 0.97, 0.04);
  const k = STATION_POSES.keys;
  const typingL = reachedHand(L, new THREE.Vector3(k.x - 0.17, k.y + 0.02, k.z - 0.05));
  const typingR = reachedHand(R, new THREE.Vector3(k.x + 0.17, k.y + 0.02, k.z - 0.05));
  assert.ok(near(kb, typingL), `left hand ${typingL.toArray()}`);
  assert.ok(near(kb, typingR), `right hand ${typingR.toArray()}`);
  const clicking = reachedHand(R, STATION_POSES.mouse.clone());
  assert.ok(near(pad, clicking), `right hand on the trackpad ${clicking.toArray()}`);
  // The glass and the gadget stand on the desk top, inside the ring.
  for (const p of [STATION_POSES.glass, STATION_POSES.gadget]) {
    const r = Math.hypot(p.x, p.z - CONSOLE_DESK.z);
    assert.ok(r > CONSOLE_DESK.innerR && r < OUTER, `r ${r}`);
  }
  assert.ok(Math.abs(STATION_POSES.glass.y - CONSOLE_DESK.topY) < 0.02);
});

test("the room shell has the windows from ROOM_WINDOWS, solid wall around them, trims and coves", () => {
  for (const id of ROOMS) {
    const mats = roomMaterials(id, "#64d2ff", "high");
    const shell = buildRoomWalls(id, mats, "high");
    shell.updateMatrixWorld(true);
    const windows = named(shell, "roomWindow");
    assert.equal(windows.length, ROOM_WINDOWS.length, id);
    const rects = roomWindowRects(id);
    windows.forEach((w, i) => {
      const r = rects[w.userData.index ?? i]!;
      const b = new THREE.Box3().setFromObject(named(w, "windowGlass")[0]!);
      assert.ok(Math.abs(b.min.x - r.x0) < 0.01 && Math.abs(b.max.x - r.x1) < 0.01, `${id} x`);
      assert.ok(Math.abs(b.min.y - r.y0) < 0.01 && Math.abs(b.max.y - r.y1) < 0.01, `${id} y`);
    });
    // No solid wall piece covers a window's opening.
    const solids: THREE.Box3[] = [];
    shell.traverse((o) => {
      if (o instanceof THREE.Mesh && o.name === "wall")
        solids.push(new THREE.Box3().setFromObject(o));
    });
    for (const w of windows) {
      const b = new THREE.Box3().setFromObject(named(w, "windowGlass")[0]!).expandByScalar(-0.02);
      for (const s of solids) assert.ok(!s.intersectsBox(b), `${id} wall covers a window`);
    }
    assert.ok(named(shell, "skirting").length >= 3, "skirting trims");
    assert.ok(named(shell, "ceilingCove").length >= 4, "ceiling coves");
    assert.ok(named(shell, "wallSeam").length >= 6, "panel seams");
    assert.ok(named(shell, "wallRib").length >= 2, "structural ribs");
    // Inside the room box.
    const box = new THREE.Box3().setFromObject(shell);
    assert.ok(box.max.z <= ROOM_SIZE.front + 0.2 && box.min.z >= ROOM_SIZE.back - 0.2);
    disposeRoomMaterials(mats);
  }
});

test("Balanced halves the wall-panel canvas and skips the window glow pass", () => {
  const hi = panelCanvasSize("high");
  const lo = panelCanvasSize("balanced");
  assert.equal(lo.width, hi.width / 2);
  assert.equal(lo.height, hi.height / 2);
  const count = (level: "high" | "balanced") => {
    const mats = roomMaterials("planner", "#64d2ff", level);
    const n = named(buildRoomWalls("planner", mats, level), "windowGlow").length;
    disposeRoomMaterials(mats);
    return n;
  };
  assert.equal(count("high"), ROOM_WINDOWS.length);
  assert.equal(count("balanced"), 0);
});

test("clicking the desk or its screen opens the building; drags over 5 px are ignored; the robot gets its own clicks", () => {
  const ev = (delta: number) => {
    const e = { delta, stopped: false, stopPropagation: () => void (e.stopped = true) };
    return e;
  };
  let opened = 0;
  let reacted = 0;
  const open = openOnClick(() => opened++);
  const robot = robotOnClick(
    () => reacted++,
    () => false,
  );
  const drag = ev(6);
  open(drag);
  robot(drag);
  assert.deepEqual([opened, reacted, drag.stopped], [0, 0, false]);
  const edge = ev(5);
  open(edge);
  assert.equal(opened, 1);
  assert.ok(edge.stopped, "the click stops here");
  const click = ev(0);
  robot(click);
  assert.deepEqual([opened, reacted, click.stopped], [1, 1, true]);
  // A level-up that swallows the click leaves the robot alone, but still stops the click.
  const swallowed = robotOnClick(
    () => reacted++,
    () => true,
  );
  const s = ev(0);
  swallowed(s);
  assert.deepEqual([reacted, s.stopped], [1, true]);
});
