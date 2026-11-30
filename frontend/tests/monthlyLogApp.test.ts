// The Monthly log screen's small sums: autosaving without lost text, hidden characters
// on cards, which refusals move to the next card, and the month's summary. Run: npm test.
import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { afterDecision, summaryChips } from "../src/career/log/logText.ts";
import { createSaveQueue, type SaveState } from "../src/career/log/saveQueue.ts";
import { visibleText } from "../src/career/log/visible.ts";

/** A save that waits until the test lets it finish. */
function slowSave() {
  const calls: { text: string; done: () => void; fail: (e: Error) => void }[] = [];
  const save = (text: string) =>
    new Promise<void>((resolve, reject) => calls.push({ text, done: resolve, fail: reject }));
  return { calls, save };
}
const tick = () => new Promise((r) => setImmediate(r));

test("typing saves once, after a pause, with the latest text", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, save } = slowSave();
  const q = createSaveQueue({ save, delayMs: 800, onState: () => {} });
  q.change("a");
  mock.timers.tick(500);
  q.change("ab");
  mock.timers.tick(799);
  assert.equal(calls.length, 0);
  mock.timers.tick(1);
  assert.deepEqual(
    calls.map((c) => c.text),
    ["ab"],
  );
  mock.timers.reset();
});

test("only one save runs at a time, and the newest text goes next", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, save } = slowSave();
  const states: SaveState[] = [];
  const q = createSaveQueue({ save, delayMs: 800, onState: (s) => states.push(s) });
  q.change("one");
  mock.timers.tick(800);
  q.change("two");
  mock.timers.tick(800);
  q.change("three");
  mock.timers.tick(800);
  assert.deepEqual(
    calls.map((c) => c.text),
    ["one"],
    "an older save must never land last",
  );
  assert.equal(q.dirty(), true);
  calls[0]!.done();
  await tick();
  assert.deepEqual(
    calls.map((c) => c.text),
    ["one", "three"],
  );
  calls[1]!.done();
  await tick();
  assert.equal(q.dirty(), false);
  assert.equal(states.at(-1)?.kind, "saved");
  mock.timers.reset();
});

test("flush saves at once and says whether everything is saved", async () => {
  const { calls, save } = slowSave();
  const q = createSaveQueue({ save, delayMs: 800, onState: () => {} });
  assert.equal(await q.flush(), true, "nothing typed: nothing to save");
  q.change("x");
  const done = q.flush();
  await tick();
  assert.deepEqual(
    calls.map((c) => c.text),
    ["x"],
  );
  calls[0]!.done();
  assert.equal(await done, true);
  q.change("y");
  const failed = q.flush();
  await tick();
  calls[1]!.fail(new Error("offline"));
  assert.equal(await failed, false);
  assert.equal(q.dirty(), true, "unsaved text stays unsaved");
});

test("a failed save keeps the text and says why", async () => {
  const states: SaveState[] = [];
  const q = createSaveQueue({
    save: () => Promise.reject(new Error("The write-up is locked once it's been analysed.")),
    delayMs: 0,
    onState: (s) => states.push(s),
  });
  q.change("z");
  await q.flush();
  const last = states.at(-1)!;
  assert.equal(last.kind, "error");
  assert.equal(last.kind === "error" && last.locked, true);
});

test("disposing stops a waiting save", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, save } = slowSave();
  const q = createSaveQueue({ save, delayMs: 800, onState: () => {} });
  q.change("late");
  q.dispose();
  mock.timers.tick(5000);
  assert.equal(calls.length, 0);
  mock.timers.reset();
});

test("hidden characters show as codes, new lines and emoji stay", () => {
  assert.equal(visibleText("a‮b"), "a\\u202eb");
  assert.equal(visibleText("zero​width‍"), "zero\\u200bwidth\\u200d");
  assert.equal(visibleText("x y"), "x\\u2028y");
  assert.equal(visibleText("t\u{e0041}g"), "t\\U000e0041g");
  assert.equal(visibleText("c\u0007"), "c\\x07");
  assert.equal(visibleText("line\nnext\tok ❤️"), "line\nnext\tok ❤️");
  assert.equal(visibleText("ㅤ͏"), "\\u3164\\u034f\\ue000");
});

test("only an already-decided or missing card moves on; other refusals stay", () => {
  assert.equal(afterDecision(409, "That proposal has already been decided."), "refresh");
  assert.equal(afterDecision(404, "No proposal with that id."), "refresh");
  assert.equal(afterDecision(409, "A skill with that name already exists."), "stay");
  assert.equal(
    afterDecision(
      409,
      "Import your resume first (flight.py resume-import), or reject this change.",
    ),
    "stay",
  );
  assert.equal(afterDecision(400, "text can be at most 300 characters."), "stay");
});

test("the month's summary chips count only real level rises", () => {
  assert.deepEqual(
    summaryChips({
      competencies_new: 2,
      level_changes: [
        { skill: "a", from: 1, to: 2 },
        { skill: "b", from: null, to: 3 },
        { skill: "c", from: 3, to: 2 },
      ],
      bullets: 4,
      study_minutes: 90,
      resume_label: "v3 Oct 2026",
    }),
    ["+2 ready", "1 level up", "4 bullets", "1 h 30 min study", "Resume v3 Oct 2026"],
  );
  assert.deepEqual(
    summaryChips({
      competencies_new: 0,
      level_changes: [],
      bullets: 1,
      study_minutes: 0,
      resume_label: null,
    }),
    ["+0 ready", "0 levels up", "1 bullet", "0 min study"],
  );
});

test("once locked, nothing is sent again, and leaving releases the text", async () => {
  let sends = 0;
  const states: SaveState[] = [];
  const q = createSaveQueue({
    save: () => {
      sends++;
      return Promise.reject(new Error("The write-up is locked once it's been analysed."));
    },
    delayMs: 0,
    onState: (s) => states.push(s),
  });
  q.change("typed");
  await q.flush();
  const before = states.length;
  assert.equal(await q.flush(), false, "leaving the text box must not try again");
  assert.equal(sends, 1);
  assert.equal(states.length, before);
  q.change("more");
  await q.flush();
  assert.equal(sends, 1);
  q.abandon(); // the owner chose to review
  assert.equal(q.dirty(), false);
});
