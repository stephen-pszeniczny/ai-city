// Tests for the snowman scene's timeline and rules. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { LOOK } from "../src/belt/look.ts";
import {
  faceStep,
  shouldStartSnowman,
  snowmanAt,
  snowmanChunks,
  snowmanStop,
  snowmanTotal,
  type SnowmanPhase,
} from "../src/desktop/snow/snowmanPlan.ts";

const ORDER: SnowmanPhase[] = [
  "push",
  "pause",
  "back",
  "roll",
  "lift",
  "settle",
  "face",
  "flyOff",
  "stand",
  "wobble",
  "tip",
  "spread",
  "merge",
];

test("the phases come in order and fill the whole timeline", () => {
  const seen: SnowmanPhase[] = [];
  const total = snowmanTotal();
  for (let t = 0; t < total; t += 0.05) {
    const { phase } = snowmanAt(t);
    if (seen[seen.length - 1] !== phase) seen.push(phase);
  }
  assert.deepEqual(seen, ORDER);
  const s = LOOK.snow.snowman;
  const sum =
    s.push +
    s.pause +
    s.back +
    s.roll +
    s.lift +
    s.settle +
    s.face +
    s.flyOff +
    s.stand +
    s.wobble +
    s.tip +
    s.spread +
    s.merge;
  assert.ok(Math.abs(sum - total) < 1e-9);
});
test("the scene starts at the beginning of the push and ends done", () => {
  assert.deepEqual(snowmanAt(0), { phase: "push", p: 0 });
  assert.equal(snowmanAt(snowmanTotal()).phase, "done");
  assert.equal(snowmanAt(snowmanTotal() + 5).phase, "done");
  const mid = snowmanAt(LOOK.snow.snowman.push / 2);
  assert.equal(mid.phase, "push");
  assert.ok(Math.abs(mid.p - 0.5) < 1e-9);
});
test("it starts once, after 20 seconds, never with reduced motion", () => {
  assert.equal(
    shouldStartSnowman({ openSeconds: 19, alreadyShown: false, reducedMotion: false }),
    false,
  );
  assert.equal(
    shouldStartSnowman({ openSeconds: 20, alreadyShown: false, reducedMotion: false }),
    true,
  );
  assert.equal(
    shouldStartSnowman({ openSeconds: 60, alreadyShown: true, reducedMotion: false }),
    false,
  );
  assert.equal(
    shouldStartSnowman({ openSeconds: 60, alreadyShown: false, reducedMotion: true }),
    false,
  );
});
test("the stop spot is random but stays clear of the tree, and is deterministic per seed", () => {
  const { stopMin, stopMax } = LOOK.snow.snowman;
  assert.ok(stopMax < LOOK.snow.treeAt - 0.1);
  for (let seed = 1; seed <= 200; seed++) {
    const x = snowmanStop(seed);
    assert.ok(x >= stopMin && x <= stopMax, `${x}`);
    assert.equal(snowmanStop(seed), x);
  }
  assert.ok(new Set(Array.from({ length: 50 }, (_, i) => snowmanStop(i + 1))).size > 10);
});
test("the broken snowman makes the set number of chunks, small and spread both ways", () => {
  const c = snowmanChunks(5);
  assert.equal(c.length, LOOK.snow.snowman.chunks);
  for (const k of c) assert.ok(k.r >= 3 && k.r <= 9 && k.delay >= 0 && k.delay <= 1);
  assert.ok(c.some((k) => k.dx < 0) && c.some((k) => k.dx > 0));
  assert.deepEqual(snowmanChunks(5), c);
});
test("the face goes on in order: eyes, nose, smile, then the hat last", () => {
  assert.deepEqual(faceStep(0), {
    eyeL: false,
    eyeR: false,
    nose: false,
    smile: false,
    hat: false,
  });
  assert.deepEqual(faceStep(1), { eyeL: true, eyeR: true, nose: true, smile: true, hat: true });
  let last = -1;
  for (const key of ["eyeL", "eyeR", "nose", "smile", "hat"] as const) {
    let at = -1;
    for (let p = 0; p <= 1; p += 0.01)
      if (faceStep(p)[key]) {
        at = p;
        break;
      }
    assert.ok(at >= last, key);
    last = at;
  }
});
