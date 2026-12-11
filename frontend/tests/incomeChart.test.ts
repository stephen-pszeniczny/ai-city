// Tests for the Vault month chart's layout and colours. Run: npm test. Values are invented.
import assert from "node:assert/strict";
import { test } from "node:test";

import { chartLayout, sourceColour } from "../src/vault/incomeChart.ts";

const month = (m: string, by: [string, number][]) => ({
  month: m,
  by_source: by.map(([key, cents]) => ({ key, cents })),
  total_cents: by.reduce((t, [, c]) => t + c, 0),
});

test("main job and extra keep fixed colours; a platform keeps its colour in every month", () => {
  const keys = ["main_job", "p1", "p2", "extra"];
  assert.equal(sourceColour("main_job", keys), "#e8c46a");
  assert.equal(sourceColour("extra", keys), "#7fd8a4");
  assert.equal(sourceColour("p1", keys), "#5b8bff");
  assert.equal(sourceColour("p2", keys), "#c58aff");
  assert.equal(sourceColour("p1", ["p1", "main_job"]), "#5b8bff");
});

test("platform colours wrap after the palette runs out", () => {
  const keys = ["a", "b", "c", "d", "e"];
  assert.equal(sourceColour("e", keys), sourceColour("a", keys));
});

test("layout scales to the goal plus 8% and places the goal line", () => {
  const out = chartLayout(
    [month("2026-11", [["main_job", 300000], ["p1", 100000]])],
    750000,
    200,
  );
  const scale = 750000 * 1.08;
  assert.ok(Math.abs((out.goalFromTop ?? -1) - (200 - (750000 / scale) * 200)) < 1e-9);
  assert.equal(out.bars[0]?.label, "Nov");
  assert.equal(out.bars[0]?.totalCents, 400000);
  assert.equal(out.bars[0]?.segments.length, 2);
});

test("no goal: no goal line, bars still scale", () => {
  const out = chartLayout([month("2026-11", [["main_job", 100000]])], 0, 200);
  assert.equal(out.goalFromTop, null);
  assert.ok((out.bars[0]?.segments[0]?.h ?? 0) > 0);
});

test("no months: nothing to draw, no crash", () => {
  assert.deepEqual(chartLayout([], 750000, 200).bars, []);
});

test("an empty month gives zero-height pieces and no NaN", () => {
  const out = chartLayout([month("2026-11", [["main_job", 0]]), month("2026-12", [])], 0, 200);
  for (const b of out.bars) for (const s of b.segments) assert.ok(Number.isFinite(s.y) && Number.isFinite(s.h));
  assert.equal(out.bars[0]?.segments[0]?.h, 0);
});

test("a month far above the goal still fits inside the plot", () => {
  const out = chartLayout([month("2026-11", [["main_job", 3000000]])], 750000, 200);
  const seg = out.bars[0]?.segments[0];
  assert.ok((seg?.y ?? -1) >= 0);
});
