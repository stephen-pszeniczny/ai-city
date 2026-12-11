// Tests for Opportunity Office's small display rules. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkedLabel,
  checkLabel,
  goalText,
  groupPlatforms,
  hitRateText,
  nextProjectStatuses,
  nextToOpen,
  payText,
  todayIndex,
  weekBarHeights,
} from "../src/jobs/jobs.ts";

test("project statuses move forward, or to rejected before active", () => {
  assert.deepEqual(nextProjectStatuses("found"), [
    "applied",
    "assessment",
    "accepted",
    "active",
    "ended",
    "rejected",
  ]);
  assert.deepEqual(nextProjectStatuses("accepted"), ["active", "ended", "rejected"]);
  assert.deepEqual(nextProjectStatuses("active"), ["ended"]);
  assert.deepEqual(nextProjectStatuses("ended"), []);
  assert.deepEqual(nextProjectStatuses("rejected"), []);
});

test("check label: due, tomorrow, later, never", () => {
  assert.equal(checkLabel({ next_check_on: "2026-11-29" }, "2026-11-29"), "Due today");
  assert.equal(checkLabel({ next_check_on: "2026-11-27" }, "2026-11-29"), "Due today");
  assert.equal(checkLabel({ next_check_on: "2026-11-30" }, "2026-11-29"), "Due tomorrow");
  assert.equal(checkLabel({ next_check_on: "2026-12-02" }, "2026-11-29"), "Due in 3 days");
  assert.equal(checkLabel({ next_check_on: null }, "2026-11-29"), "—");
});

test("pay text shows the other currency when the rate is known", () => {
  const usd = { pay_cents: 4500, currency: "USD", pay_usd_cents: 4500, pay_cad_cents: 6120 };
  assert.equal(payText(usd), "$45 USD/hr · $61.20 CAD");
  const cad = { pay_cents: 5500, currency: "CAD", pay_usd_cents: 4044, pay_cad_cents: 5500 };
  assert.equal(payText(cad), "$55 CAD/hr · $40.44 USD");
  const noRate = { pay_cents: 5500, currency: "CAD", pay_usd_cents: null, pay_cad_cents: 5500 };
  assert.equal(payText(noRate), "$55 CAD/hr");
  const none = { pay_cents: null, currency: null, pay_usd_cents: null, pay_cad_cents: null };
  assert.equal(payText(none), "Pay not set");
});

const card = (id: string, counts: boolean, due: boolean) => ({ id, counts, due });

test("platforms group into to check, checked and not counted, in roster order", () => {
  const cards = [
    card("a", true, false),
    card("b", true, true),
    card("c", false, false),
    card("d", true, true),
    card("e", false, true), // paused and due: still not counted
  ];
  const g = groupPlatforms(cards);
  assert.deepEqual(g.toCheck.map((c) => c.id), ["b", "d"]);
  assert.deepEqual(g.checked.map((c) => c.id), ["a"]);
  assert.deepEqual(g.notCounted.map((c) => c.id), ["c", "e"]);
});

test("open next is the first platform still to check, or none", () => {
  assert.equal(nextToOpen([card("a", true, false), card("b", true, true)])?.id, "b");
  assert.equal(nextToOpen([card("a", true, false), card("c", false, true)]), null);
  assert.equal(nextToOpen([]), null);
});

test("weekly bars are percent of the counted platforms checked, zero when none count", () => {
  assert.deepEqual(
    weekBarHeights([
      { counted: 4, checked: 4 },
      { counted: 4, checked: 3 },
      { counted: 4, checked: 0 },
      { counted: 0, checked: 0 },
    ]),
    [100, 75, 0, 0],
  );
});

test("hit rate wording", () => {
  assert.equal(hitRateText({ checks_total: 0, finds_total: 0 }), "not checked yet");
  assert.equal(hitRateText({ checks_total: 6, finds_total: 0 }), "no finds yet");
  assert.equal(hitRateText({ checks_total: 12, finds_total: 3 }), "found 3 in 12 checks");
  assert.equal(hitRateText({ checks_total: 1, finds_total: 1 }), "found 1 in 1 check");
});

test("goal text", () => {
  assert.equal(goalText(2, 4), "2 of 4");
  assert.equal(goalText(0, 0), "0 of 0");
});

test("checked label says today or the weekday", () => {
  const days = (n: number) => Array.from({ length: 7 }, (_, i) => i === n);
  assert.equal(checkedLabel(days(3), 3), "Checked today");
  assert.equal(checkedLabel(days(1), 3), "Checked Tue");
  assert.equal(checkedLabel([false, true, false, false, true, false, false], 5), "Checked Fri");
  assert.equal(checkedLabel(days(0).map(() => false), 3), null);
});

test("today index runs Monday 0 to Sunday 6", () => {
  assert.equal(todayIndex(new Date(2026, 10, 30, 12)), 0); // Monday
  assert.equal(todayIndex(new Date(2026, 10, 29, 12)), 6); // Sunday
  assert.equal(todayIndex(new Date(2026, 11, 3, 12)), 3); // Thursday
});
