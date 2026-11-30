// The Monthly log's browser logic: proposal cards, progress, keys, the edit form and
// the calls to the engine. Made-up data only. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  analyseLog,
  decideProposal,
  getCareerLog,
  saveCareerDraft,
  type LogProposal,
  type LogView,
  type ProposalKind,
  unlockCareer,
} from "../src/api.ts";
import { keyAction, type KeyPress } from "../src/career/log/keys.ts";
import {
  charCount,
  editedPayload,
  editFields,
  isOtherMonthRefusal,
  progressRows,
  proposalView,
} from "../src/career/log/proposalView.ts";

const shared = { id: 70, category: 1, source: null, quote_found: null };

const bullet: LogProposal = {
  ...shared,
  kind: "bullet",
  payload: { text: "Practised sketching a made-up bracket", skills: [], competencies: [] },
};
const example: LogProposal = {
  ...shared,
  kind: "example",
  competency_short: "Engineering design",
  payload: { competency: "1.4", situation: "I s", action: "I a", outcome: "I o" },
};
const newSkill: LogProposal = {
  ...shared,
  kind: "new_skill",
  payload: { name: "Origami", category: 1, level: 2, related: ["Folding"], competencies: ["1.4"] },
};
const levelChange: Extract<LogProposal, { kind: "level_change" }> = {
  ...shared,
  kind: "level_change",
  current_level: 2,
  payload: { skill: "Origami", to: 3, evidence: "Folded a crane" },
};
const course: Extract<LogProposal, { kind: "recommendation" }> = {
  ...shared,
  kind: "recommendation",
  payload: {
    skill: "Origami",
    kind: "course",
    title: "Paper folding basics",
    provider: "Example School",
    url: "https://example.com/folding",
    price: "",
    free: true,
    hours: 6,
  },
};
const resume: Extract<LogProposal, { kind: "resume_change" }> = {
  ...shared,
  kind: "resume_change",
  payload: { section: "Projects", action: "add", item: null, text: "Built a paper bridge" },
};

test("a bullet's card is its text", () => {
  assert.deepEqual(proposalView(bullet), {
    kind: "Bullet",
    headline: "Practised sketching a made-up bracket",
    chips: [],
  });
});

test("an example's card names the competency, not the proposal id", () => {
  assert.deepEqual(proposalView(example), {
    kind: "Example",
    headline: "Competency 1.4 · Engineering design",
    chips: [],
  });
});

test("a new skill's card has its name and level", () => {
  assert.deepEqual(proposalView(newSkill), {
    kind: "New skill",
    headline: "Origami · level 2",
    chips: [],
  });
});

test("a level change shows from and to, or only to for a skill with no level now", () => {
  assert.deepEqual(proposalView(levelChange), {
    kind: "Level change",
    headline: "Origami 2 → 3",
    chips: [],
  });
  assert.equal(proposalView({ ...levelChange, current_level: null }).headline, "Origami → 3");
});

test("a recommendation is a Course or a Task, with price, hours and provider chips", () => {
  assert.deepEqual(proposalView(course), {
    kind: "Course",
    headline: "Paper folding basics",
    chips: ["Free", "6 h", "Example School"],
  });
  const paid = { ...course.payload, free: false, price: "$20", provider: "" };
  delete paid.hours;
  assert.deepEqual(proposalView({ ...course, payload: { ...paid, kind: "task" } }), {
    kind: "Task",
    headline: "Paper folding basics",
    chips: ["$20"],
  });
});

test("a paid recommendation with no price given says Paid, never nothing", () => {
  const payload = { ...course.payload, free: false };
  assert.equal(proposalView({ ...course, payload }).chips[0], "Paid");
});

test("a resume add or replace leads with the text; a removal with what it does", () => {
  assert.deepEqual(proposalView(resume), {
    kind: "Resume change",
    headline: "Built a paper bridge",
    chips: ["add · Projects"],
  });
  const replaced = { ...resume.payload, action: "replace" as const, item: 4 };
  assert.deepEqual(proposalView({ ...resume, payload: replaced }).chips, ["replace · Projects"]);
  const removed = { ...resume.payload, action: "remove" as const, item: 4, text: "" };
  assert.deepEqual(proposalView({ ...resume, payload: removed }), {
    kind: "Resume change",
    headline: "remove · Projects",
    chips: [],
  });
});

test("progress runs Bullets, Examples, Levels, Resume, Courses; Levels counts two kinds", () => {
  const counts: LogView["counts"] = {
    bullet: { decided: 4, total: 6 },
    example: { decided: 1, total: 3 },
    new_skill: { decided: 1, total: 2 },
    level_change: { decided: 2, total: 5 },
    recommendation: { decided: 0, total: 6 },
    resume_change: { decided: 0, total: 0 },
  };
  assert.deepEqual(progressRows(counts), [
    { label: "Bullets", decided: 4, total: 6 },
    { label: "Examples", decided: 1, total: 3 },
    { label: "Levels", decided: 3, total: 7 },
    { label: "Resume", decided: 0, total: 0 },
    { label: "Courses", decided: 0, total: 6 },
  ]);
});

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({
  key,
  target: { tagName: "DIV", isContentEditable: false },
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...extra,
});

test("A, E and R decide, in either case", () => {
  assert.equal(keyAction(press("a")), "accept");
  assert.equal(keyAction(press("A")), "accept");
  assert.equal(keyAction(press("e")), "edit");
  assert.equal(keyAction(press("E")), "edit");
  assert.equal(keyAction(press("r")), "reject");
  assert.equal(keyAction(press("R")), "reject");
});

test("other keys do nothing", () => {
  for (const key of ["b", "Enter", "Escape", " ", "Alt", "constructor"]) {
    assert.equal(keyAction(press(key)), null, key);
  }
});

test("a key with Command, Control or Option held does nothing", () => {
  for (const modifier of ["metaKey", "ctrlKey", "altKey"] as const) {
    for (const key of ["a", "e", "r"]) {
      assert.equal(keyAction(press(key, { [modifier]: true })), null, `${modifier} ${key}`);
    }
  }
});

test("a held key doesn't run through the cards", () => {
  assert.equal(keyAction(press("a", { repeat: true })), null);
  assert.equal(keyAction(press("a", { repeat: false })), "accept");
});

test("letters typed into a field are left alone", () => {
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT", "textarea"]) {
    for (const key of ["a", "e", "r"]) {
      const target = { tagName, isContentEditable: false };
      assert.equal(keyAction(press(key, { target })), null, `${tagName} ${key}`);
    }
  }
  const editable = { tagName: "DIV", isContentEditable: true };
  assert.equal(keyAction(press("a", { target: editable })), null);
});

// Deliberately not the engine's numbers: example caps must come from the view.
const limits = { situation: 11, action: 22, outcome: 33 };

const form = (kind: ProposalKind) =>
  editFields(kind).map((f) => [f.name, f.label, f.max?.(limits), f.multiline]);

test("a bullet's edit form: its text, 300", () => {
  assert.deepEqual(form("bullet"), [["text", "Bullet", 300, true]]);
});

test("an example's edit form takes its limits from the log view", () => {
  assert.deepEqual(form("example"), [
    ["situation", "Situation", 11, true],
    ["action", "Action", 22, true],
    ["outcome", "Outcome", 33, true],
  ]);
});

test("a new skill's edit form: its name, 60", () => {
  assert.deepEqual(form("new_skill"), [["name", "Name", 60, false]]);
});

test("a level change's edit form: the evidence, 300", () => {
  assert.deepEqual(form("level_change"), [["evidence", "Evidence", 300, true]]);
});

test("a recommendation's edit form: title 120, provider 60, price 40", () => {
  assert.deepEqual(form("recommendation"), [
    ["title", "Title", 120, false],
    ["provider", "Provider", 60, false],
    ["price", "Price", 40, false],
  ]);
});

test("a resume change's edit form: its text, 300", () => {
  assert.deepEqual(form("resume_change"), [["text", "Text", 300, true]]);
});

test("an edit sends the whole payload with only the form's fields changed", () => {
  const before = structuredClone(course.payload);
  assert.deepEqual(editedPayload(course, { title: "Folding, part two", price: "$5" }), {
    ...before,
    title: "Folding, part two",
    price: "$5",
  });
  assert.deepEqual(course.payload, before, "the proposal itself is untouched");
});

test("an edit ignores anything that isn't on the form", () => {
  assert.deepEqual(editedPayload(levelChange, { evidence: "", to: "5", source: "x" }), {
    skill: "Origami",
    to: 3,
    evidence: "",
  });
});

test("characters are counted as the engine counts them", () => {
  assert.equal(charCount(""), 0);
  assert.equal(charCount("abc"), 3);
  assert.equal(charCount("a\u{1F600}"), 2); // two UTF-16 units, one character
});

test("the draft's wrong-month refusal is told apart by its words", () => {
  const routes = readFileSync(
    new URL("../../src/aicity/flight_routes.py", import.meta.url),
    "utf8",
  );
  const detail = "Only the current log month's write-up can be saved.";
  assert.ok(routes.includes(`"${detail}"`), "the engine still sends these words");
  assert.equal(isOtherMonthRefusal(detail), true);
  assert.equal(isOtherMonthRefusal("text: Input should be a valid string"), false);
});

test("the log calls send what the routes expect, with the key", async () => {
  const sent: unknown[] = [];
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    if (path !== "/api/career/unlock") {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body));
      sent.push([init?.method, path, new Headers(init?.headers).get("X-Career-Key"), body]);
    }
    return new Response(JSON.stringify({ key: "k1" }), {
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  await unlockCareer();

  await getCareerLog();
  await saveCareerDraft("2026-10", "made-up notes");
  await decideProposal(7, "accept");
  await decideProposal(8, "edit", { text: "new words" });
  await analyseLog();

  assert.deepEqual(sent, [
    ["GET", "/api/career/log", "k1", undefined],
    ["PUT", "/api/career/log/draft", "k1", { month: "2026-10", text: "made-up notes" }],
    ["POST", "/api/career/log/proposals/7", "k1", { action: "accept", payload: null }],
    [
      "POST",
      "/api/career/log/proposals/8",
      "k1",
      { action: "edit", payload: { text: "new words" } },
    ],
    ["POST", "/api/career/log/analyse", "k1", undefined],
  ]);
});
