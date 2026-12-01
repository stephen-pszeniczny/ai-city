// The Monthly log screen's small sums: autosaving without lost text, hidden characters
// on cards, which refusals move to the next card, and the month's summary. Run: npm test.
import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { afterDecision, summaryChips } from "../src/career/log/logText.ts";
import {
  createSaveQueue,
  flushOnLeave,
  isMonthChanged,
  type SaveState,
  shownView,
  warnOnLeave,
} from "../src/career/log/saveQueue.ts";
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
  assert.equal(afterDecision(409, "The app's mode changed; reload to continue."), "stay");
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

const LOCKED_WORDS = "The write-up is locked once it's been analysed.";
const MONTH_WORDS = "Only the current log month's write-up can be saved.";

/** "one" is on its way and "two" is waiting, its pause over, when "one" fails. */
async function failWithNewerWaiting(message: string) {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, save } = slowSave();
  const states: SaveState[] = [];
  const q = createSaveQueue({ save, delayMs: 800, onState: (s) => states.push(s) });
  q.change("one");
  mock.timers.tick(800);
  q.change("two");
  mock.timers.tick(800);
  calls[0]!.fail(new Error(message));
  await tick();
  mock.timers.reset();
  return { q, calls, states };
}

test("after a failed save, newer waiting text is sent without another keystroke", async () => {
  const { q, calls, states } = await failWithNewerWaiting("offline");
  assert.deepEqual(
    calls.map((c) => c.text),
    ["one", "two"],
  );
  calls[1]!.done();
  await tick();
  assert.equal(q.dirty(), false);
  assert.equal(states.at(-1)?.kind, "saved");
});

test("a retry that fails too is not repeated on its own", async () => {
  const { q, calls } = await failWithNewerWaiting("offline");
  calls[1]?.fail(new Error("offline"));
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(q.dirty(), true);
});

test("flush reports the newer text's save when the one before it fails", async () => {
  const { calls, save } = slowSave();
  const q = createSaveQueue({ save, delayMs: 800, onState: () => {} });
  q.change("one");
  void q.flush();
  q.change("two");
  const done = q.flush();
  calls[0]!.fail(new Error("offline"));
  await tick();
  calls[1]?.done();
  assert.equal(await done, true);
});

test("after a locked or month-changed refusal, waiting text is not sent", async () => {
  for (const message of [LOCKED_WORDS, MONTH_WORDS]) {
    const { q, calls, states } = await failWithNewerWaiting(message);
    assert.equal(await q.flush(), false);
    q.change("three");
    assert.equal(await q.flush(), false);
    assert.equal(calls.length, 1, message);
    assert.equal(q.dirty(), true, "the text is still unsaved");
    assert.equal(states.at(-1)?.kind, "error");
    q.abandon();
    assert.equal(q.dirty(), false);
  }
});

// React's StrictMode runs the mount cleanup (flush, then dispose) and mounts again.
test("a disposed queue that is used again still saves everything", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { calls, save } = slowSave();
  const q = createSaveQueue({ save, delayMs: 800, onState: () => {} });
  await q.flush();
  q.dispose();
  q.change("a");
  mock.timers.tick(800);
  q.change("ab");
  mock.timers.tick(800);
  calls[0]!.done();
  await tick();
  assert.deepEqual(
    calls.map((c) => c.text),
    ["a", "ab"],
  );
  mock.timers.reset();
});

const failure = (message: string, locked = false): SaveState => ({
  kind: "error",
  message,
  locked,
});

test("leaving asks only while a failed save leaves text unsaved", () => {
  const offline = failure("offline");
  assert.equal(warnOnLeave(offline, true, false), true);
  assert.equal(warnOnLeave(offline, false, true), false);
  assert.equal(warnOnLeave(failure(LOCKED_WORDS, true), true, true), false);
  assert.equal(warnOnLeave({ kind: "saved" }, false, true), false);
  assert.equal(warnOnLeave(failure(MONTH_WORDS), true, false), true);
  // A retry on its way changes nothing: the text still isn't saved.
  assert.equal(warnOnLeave({ kind: "saving" }, true, true), true);
  assert.equal(warnOnLeave({ kind: "saving" }, true, false), false);
});

test("only the wrong-month refusal means the month changed", () => {
  assert.equal(isMonthChanged(failure(MONTH_WORDS)), true);
  assert.equal(isMonthChanged(failure("offline")), false);
  assert.equal(isMonthChanged({ kind: "saved" }), false);
});

test("unsaved text keeps its month's write-up on screen when a new month arrives", () => {
  const old = { month: "2026-10", draft: "a" };
  const next = { month: "2026-11", draft: "" };
  const sameMonth = { month: "2026-10", draft: "b" };
  const mine = (view: typeof old) => ({ mode: "personal" as const, view });
  assert.equal(shownView(mine(old), mine(next), true).view, old);
  assert.equal(shownView(mine(old), mine(next), false).view, next);
  assert.equal(shownView(mine(old), mine(sameMonth), true).view, sameMonth);
  assert.equal(shownView(undefined, mine(next), true).view, next);
});

test("a held write-up is cleared by a mode change, even with unsaved typing", () => {
  const held = { mode: "personal" as const, view: { month: "2026-10" } };
  const latest = { mode: "sample" as const, view: { month: "2026-11" } };
  assert.equal(shownView(held, latest, true), latest);
});

test("leaving saves what's typed only while the app is still in its mode", () => {
  assert.equal(flushOnLeave("personal", "personal"), true);
  assert.equal(flushOnLeave("personal", "sample"), false);
  assert.equal(flushOnLeave("sample", "personal"), false);
  assert.equal(flushOnLeave("personal", undefined), false); // a switch was just heard of
});

test("a stopped queue sends nothing more, not even what a running save left", async () => {
  const { calls, save } = slowSave();
  const queue = createSaveQueue({ save, delayMs: 0, onState: () => {} });
  queue.change("first");
  const first = queue.flush();
  queue.change("second");
  const waiting = queue.flush(); // as "Ready for analysis" would
  queue.stop();
  calls[0]!.done();
  await first;
  assert.equal(await waiting, false);
  queue.change("third"); // a late paste
  assert.equal(await queue.flush(), false);
  assert.deepEqual(
    calls.map((c) => c.text),
    ["first"],
  );
  assert.equal(queue.dirty(), false);
});

test("a stopped queue doesn't retry a save that failed", async () => {
  const { calls, save } = slowSave();
  const queue = createSaveQueue({ save, delayMs: 0, onState: () => {} });
  queue.change("first");
  const first = queue.flush();
  queue.stop();
  calls[0]!.fail(new Error("no"));
  assert.equal(await first, false);
  assert.equal(await queue.flush(), false);
  assert.equal(calls.length, 1);
});
