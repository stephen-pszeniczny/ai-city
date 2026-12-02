// Tests for the hatch door's sliding panels: closed they cover the doorway, open
// they leave it clear, and in between they only ever move outward. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createHatchDoor, DOOR, panelLayout, type PanelPlace } from "../src/belt/hatchDoorMesh.ts";
import { stubKit } from "./growthStub.ts";

const R = 0.74; // the doorway's radius

/** True if the point (x, y) in the door's plane lies on one of the panels. */
function covered(panels: PanelPlace[], x: number, y: number): boolean {
  return panels.some((p) => {
    const dx = x - p.edge;
    return p.side * dx >= 0 && dx * dx + y * y <= DOOR.radius * DOOR.radius;
  });
}

test("closed: the two panels cover the doorway with no gap wider than 0.01", () => {
  const panels = panelLayout(0);
  assert.equal(panels.length, 2);
  // Any uncovered strip wider than 0.01 would contain one of these sample points.
  const step = 0.0049;
  for (let x = -R; x <= R; x += step) {
    for (let y = -R; y <= R; y += step) {
      if (x * x + y * y > (R - 0.005) ** 2) continue;
      if (covered(panels, x, y)) continue;
      // Not covered: only allowed inside the seam, which must be narrower than 0.01.
      const [a, b] = panels.map((p) => p.edge);
      assert.ok(Math.abs(a! - b!) < 0.01, `gap at (${x.toFixed(3)}, ${y.toFixed(3)})`);
    }
  }
});

test("open: no panel reaches inside the doorway", () => {
  for (const p of panelLayout(1)) {
    // A half disc's nearest point to the doorway's centre is on its flat edge.
    assert.ok(p.side * p.edge >= R, `panel edge at ${p.edge}`);
  }
});

/** Each panel's geometry vertices in the door's plane (x, y), placed at `amount` open. */
function placedVertices(amount: number): { side: number; pts: [number, number][] }[] {
  const door = createHatchDoor(stubKit().kit);
  door.update(amount);
  return door.panels.map((mesh, k) => {
    const pos = mesh.geometry.getAttribute("position");
    const pts: [number, number][] = [];
    for (let i = 0; i < pos.count; i++) pts.push([pos.getX(i) + mesh.position.x, pos.getY(i)]);
    return { side: panelLayout(amount)[k]!.side, pts };
  });
}

test("closed: the real panel shapes span the doorway, meeting in the middle", () => {
  const [left, right] = placedVertices(0).map(({ pts }) => {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  });
  assert.ok(left!.minX <= -R + 1e-6 && right!.maxX >= R - 1e-6, "panels don't reach the sides");
  for (const b of [left!, right!]) assert.ok(b.minY <= -R + 1e-6 && b.maxY >= R - 1e-6);
  assert.ok(right!.minX - left!.maxX < 0.01, "gap in the middle");
  assert.ok(right!.minX - left!.maxX >= 0, "panels overlap");
  // Each panel's curved edge is a circle of the doorway's radius about the middle of the seam.
  for (const [k, { pts }] of placedVertices(0).entries()) {
    const cx = k === 0 ? left!.maxX : right!.minX;
    const far = Math.max(...pts.map(([x, y]) => Math.hypot(x - cx, y)));
    assert.ok(Math.abs(far - R) < 1e-6, `panel ${k} radius ${far}`);
  }
});

test("open: no panel vertex is inside the doorway", () => {
  for (const { pts } of placedVertices(1)) {
    for (const [x, y] of pts) assert.ok(Math.hypot(x, y) >= R, `vertex at (${x}, ${y})`);
  }
});

test("the hatch's wall (where open panels are hidden) is just outside the doorway", () => {
  assert.ok(DOOR.wall >= R && DOOR.wall - R < 0.02);
});

test("in between, each panel only moves outward as the door opens", () => {
  let last = panelLayout(0);
  for (let i = 1; i <= 50; i++) {
    const now = panelLayout(i / 50);
    now.forEach((p, k) => {
      assert.equal(p.side, last[k]!.side);
      assert.ok(p.side * p.edge >= last[k]!.side * last[k]!.edge);
    });
    last = now;
  }
});

test("out-of-range amounts are held to closed and fully open", () => {
  assert.deepEqual(panelLayout(-1), panelLayout(0));
  assert.deepEqual(panelLayout(2), panelLayout(1));
  assert.deepEqual(panelLayout(Number.NaN), panelLayout(0));
});

test("update moves the panel meshes to the layout", () => {
  const door = createHatchDoor(stubKit().kit);
  for (const a of [0, 0.3, 1]) {
    door.update(a);
    const want = panelLayout(a);
    door.panels.forEach((mesh, k) => assert.ok(Math.abs(mesh.position.x - want[k]!.edge) < 1e-9));
  }
});
