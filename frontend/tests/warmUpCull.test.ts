import assert from "node:assert/strict";
import { test } from "node:test";
import { cullingOff, type Cullable } from "../src/belt/warmUpCull.ts";

test("culling goes off for all and each flag is restored exactly", () => {
  const objs: Cullable[] = [
    { frustumCulled: true },
    { frustumCulled: false },
    { frustumCulled: true },
  ];
  const root = { traverse: (fn: (o: Cullable) => void) => objs.forEach(fn) };
  const restore = cullingOff(root);
  assert.deepEqual(
    objs.map((o) => o.frustumCulled),
    [false, false, false],
  );
  restore();
  assert.deepEqual(
    objs.map((o) => o.frustumCulled),
    [true, false, true],
  );
});
