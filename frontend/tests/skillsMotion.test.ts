// The drawing's small sums: which orb the pointer is on, the level-up swell and which
// links carry particles. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { WebGraph } from "../src/api.ts";
import { buildScene } from "../src/career/web/graph.ts";
import {
  SWELL_AFTER,
  SWELL_SECONDS,
  bloomScale,
  flowLinks,
  pickNode,
  swell,
} from "../src/career/web/motion.ts";

test("the pointer picks the nearest orb within reach, else nothing", () => {
  const xy = new Float32Array([100, 100, 130, 100, 400, 400]);
  const size = [10, 10, 34];
  assert.equal(pickNode(xy, size, 104, 100), 0);
  assert.equal(pickNode(xy, size, 126, 100), 1);
  assert.equal(pickNode(xy, size, 250, 250), -1);
});

test("a big orb can be picked from farther out than a small one", () => {
  assert.equal(pickNode(new Float32Array([0, 0]), [34], 20, 0), 0);
  assert.equal(pickNode(new Float32Array([0, 0]), [3], 20, 0), -1);
});

test("orbs behind the camera are never picked", () => {
  assert.equal(pickNode(new Float32Array([Number.NaN, Number.NaN]), [10], 0, 0), -1);
});

test("a swell waits for the build-in, then grows and settles at the new size", () => {
  assert.deepEqual(swell(16, 22, 0), { size: 16, done: false, ease: 0 });
  assert.deepEqual(swell(16, 22, SWELL_AFTER), { size: 16, done: false, ease: 0 });
  const mid = swell(16, 22, SWELL_AFTER + SWELL_SECONDS / 2);
  assert.ok(mid.size > 22, "it flashes past the new size on the way");
  assert.deepEqual(swell(16, 22, SWELL_AFTER + SWELL_SECONDS), { size: 22, done: true, ease: 1 });
});

test("particles drift along skill-competency links and fresh evidence links only", () => {
  const g: WebGraph = {
    latest_month: "2026-10",
    next: null,
    stats: { ready: 0, total: 34, grew: 0, skills: 1 },
    nodes: [
      { id: "h1", kind: "hub", category: 1, name: "T" },
      {
        id: "c1.1",
        kind: "competency",
        category: 1,
        name: "C",
        short: "C",
        status: "none",
        next: false,
      },
      {
        id: "s1",
        kind: "skill",
        category: 1,
        name: "S",
        level: 2,
        grew: false,
        new: false,
        evidence: 2,
        fresh: 1,
        supports: 1,
        top_rec: null,
      },
      {
        id: "b1-1",
        kind: "evidence",
        evidence: "bullet",
        month: "2026-10",
        fresh: true,
        anchor: "s1",
      },
      {
        id: "b2-1",
        kind: "evidence",
        evidence: "bullet",
        month: "2026-09",
        fresh: false,
        anchor: "s1",
      },
    ],
    links: [
      { a: "s1", b: "h1", strength: 0.35 },
      { a: "s1", b: "c1.1", strength: 0.5 },
      { a: "b1-1", b: "s1", strength: 0.8 },
      { a: "b2-1", b: "s1", strength: 0.8 },
    ],
  };
  const scene = buildScene(g);
  const ids = flowLinks(scene).map(
    ([from, to]) => `${scene.nodes[from]!.id}>${scene.nodes[to]!.id}`,
  );
  assert.deepEqual(ids.sort(), ["b1-1>s1", "s1>c1.1"]);
});

test("the glow is worked out as if the screen were the mockup's height, never smaller", () => {
  assert.ok(Math.abs(bloomScale(519) - 822 / 519) < 1e-9);
  assert.equal(bloomScale(822), 1);
  assert.equal(bloomScale(1200), 1);
  assert.equal(bloomScale(0), 1);
  assert.equal(bloomScale(Number.NaN), 1);
  assert.equal(bloomScale(60), 2); // capped: a very short window keeps small buffers
});
