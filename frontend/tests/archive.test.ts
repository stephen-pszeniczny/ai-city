// Tests for the Archive app's rules. All data is made up. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { ArchiveMonthSummary, ArchiveView } from "../src/api.ts";
import {
  bulletPreview,
  columnLabel,
  columns,
  emptyChips,
  experienceChip,
  headerText,
  monthChips,
  monthTitle,
  pickMonth,
} from "../src/career/archive/archiveView.ts";

const month = (over: Partial<ArchiveMonthSummary> = {}): ArchiveMonthSummary => ({
  month: "2031-05",
  ready: 0,
  new: 0,
  levels_up: 0,
  new_skills: 0,
  bullets: 0,
  examples: 0,
  study_minutes: 0,
  resume_label: null,
  ...over,
});

const view = (months: string[], latest: string | null): ArchiveView => ({
  months: months.map((m) => month({ month: m })),
  latest,
  experience: { months: null, target: 24 },
});

const heights = (months: ArchiveMonthSummary[]) =>
  columns(months).map((c) => [c.readyPx, c.levelsPx]);

test("columns: no months, no columns", () => {
  assert.deepEqual(columns([]), []);
});

test("columns: all zero gives zero heights, never NaN", () => {
  assert.deepEqual(heights([month(), month({ month: "2031-06" })]), [
    [0, 0],
    [0, 0],
  ]);
});

test("columns: each part is scaled against its own largest, 110 px and 30 px", () => {
  assert.deepEqual(
    columns([
      month({ month: "2031-05", ready: 5, levels_up: 3 }),
      month({ month: "2031-09", ready: 10, levels_up: 1 }),
      month({ month: "2031-11" }),
    ]),
    [
      { month: "2031-05", label: "May", readyPx: 55, levelsPx: 30 },
      { month: "2031-09", label: "Sep", readyPx: 110, levelsPx: 10 },
      { month: "2031-11", label: "Nov", readyPx: 0, levelsPx: 0 },
    ],
  );
});

test("columns: anything above zero is at least 4 px", () => {
  assert.deepEqual(
    heights([month({ ready: 1, levels_up: 1 }), month({ ready: 100, levels_up: 100 })]),
    [
      [4, 4],
      [110, 30],
    ],
  );
});

test("a month's title carries its year, so two Mays read apart", () => {
  assert.equal(monthTitle("2031-05"), "May 2031");
  assert.equal(monthTitle("2032-05"), "May 2032");
});

test("a column's button names its month and year, ready count and levels", () => {
  assert.equal(
    columnLabel(month({ month: "2031-11", ready: 5, levels_up: 3 })),
    "November 2031: 5 ready, 3 levels up",
  );
  assert.equal(columnLabel(month({ levels_up: 1 })), "May 2031: 0 ready, 1 level up");
});

test("month chips: newly ready, not the saved total, then the rest in order", () => {
  assert.deepEqual(
    monthChips(
      month({
        ready: 9,
        new: 2,
        levels_up: 3,
        new_skills: 1,
        bullets: 6,
        examples: 4,
        study_minutes: 130,
        resume_label: "v5",
      }),
    ),
    ["+2 ready", "3 levels up", "1 new skill", "6 bullets", "2 h 10 min study", "Resume v5"],
  );
});

test("month chips: zeros and no resume change are left out", () => {
  assert.deepEqual(monthChips(month({ ready: 9, examples: 2 })), []);
});

test("month chips: singular and plural words", () => {
  assert.deepEqual(monthChips(month({ levels_up: 1, new_skills: 1, bullets: 1 })), [
    "1 level up",
    "1 new skill",
    "1 bullet",
  ]);
  assert.deepEqual(monthChips(month({ new_skills: 2 })), ["2 new skills"]);
});

test("bullet preview: the first three and how many more", () => {
  assert.deepEqual(bulletPreview(["a", "b", "c", "d", "e"]), { shown: ["a", "b", "c"], more: 2 });
  assert.deepEqual(bulletPreview(["a", "b", "c"]), { shown: ["a", "b", "c"], more: 0 });
  assert.deepEqual(bulletPreview([]), { shown: [], more: 0 });
});

test("bullet preview: a different number shown", () => {
  assert.deepEqual(bulletPreview(["a", "b"], 1), { shown: ["a"], more: 1 });
  assert.deepEqual(bulletPreview(["a", "b"], 2), { shown: ["a", "b"], more: 0 });
});

test("experience chip is labelled as an estimate, and needs a start date", () => {
  assert.equal(experienceChip({ months: 6, target: 24 }), "6 / 24 months · your estimate");
  assert.equal(experienceChip({ months: 0, target: 24 }), "0 / 24 months · your estimate");
  assert.equal(experienceChip({ months: null, target: 24 }), null);
});

test("with no months, the experience chip still shows beside the note", () => {
  assert.deepEqual(emptyChips({ months: 6, target: 24 }), [
    "No months logged yet",
    "6 / 24 months · your estimate",
  ]);
  assert.deepEqual(emptyChips({ months: null, target: 24 }), ["No months logged yet"]);
});

test("header counts the months, singular for one", () => {
  assert.equal(headerText(1), "1 month logged");
  assert.equal(headerText(7), "7 months logged");
});

test("the picked month: the latest finished, which needn't be the last column", () => {
  const v = view(["2031-05", "2031-06", "2031-07"], "2031-06");
  assert.equal(pickMonth(v, null), "2031-06");
  assert.equal(pickMonth(v, "2031-05"), "2031-05");
});

test("the picked month: one that isn't in the list falls back to the latest", () => {
  assert.equal(pickMonth(view(["2031-08", "2031-09"], "2031-09"), "2031-05"), "2031-09");
});

test("the picked month: the last column if latest is missing, nothing with no months", () => {
  assert.equal(pickMonth(view(["2031-05", "2031-06"], null), null), "2031-06");
  assert.equal(pickMonth(view([], null), "2031-05"), null);
});
