// Tests for the Competencies app's pure rules, with made-up data. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { CompetencyView, ExampleView } from "../src/api.ts";
import {
  afterExampleChange,
  canSave,
  dotLabel,
  dotState,
  examplesFor,
  fillLevel,
  headerChips,
  isChanged,
  keepSheet,
  openSheet,
  typeInto,
  withExampleStatus,
} from "../src/career/competencies/competencyView.ts";

// Made-up limits: the real ones come from the engine.
const LIMITS = { situation: 10, action: 20, outcome: 10 };

type Comp = CompetencyView["categories"][number]["competencies"][number];

const example = (id: number, status: "draft" | "ready" = "draft") => ({
  id,
  status,
  month: "2026-10",
  lengths: { situation: 1, action: 2, outcome: 3 },
});

const comp = (id: string, examples: Comp["examples"] = []): Comp => ({
  id,
  short: `Made-up ${id}`,
  status: examples.some((e) => e.status === "ready") ? "ready" : examples.length ? "draft" : "none",
  examples,
});

const view: CompetencyView = {
  ready: 1,
  total: 34,
  drafts: 1,
  limits: LIMITS,
  categories: [
    {
      category: 1,
      name: "First",
      competencies: [
        comp("1.1", [example(1, "ready"), example(2)]),
        comp("1.2", [example(3)]),
        comp("1.3"),
      ],
    },
    { category: 2, name: "Second", competencies: [comp("2.1")] },
  ],
};

const loaded: ExampleView = {
  id: 7,
  competency_id: "1.2",
  short: "Made-up 1.2",
  official: "A made-up sentence.",
  status: "draft",
  month: null,
  updated_at: "2026-11-30T10:00:00",
  revision: "rev-1",
  situation: "I was",
  action: "I did",
  outcome: "It worked",
  limits: LIMITS,
};

test("a dot is ready, draft or none, from the competency's status", () => {
  const [first] = view.categories;
  assert.deepEqual(first!.competencies.map(dotState), ["ready", "draft", "none"]);
});

test("a dot's accessible name says its number, short name and state", () => {
  const [a, b, c] = view.categories[0]!.competencies;
  assert.equal(dotLabel(a!), "1.1 Made-up 1.1, ready");
  assert.equal(dotLabel(b!), "1.2 Made-up 1.2, draft");
  assert.equal(dotLabel(c!), "1.3 Made-up 1.3, no example yet");
});

test("a limit bar fills, turns near at 90 % and over above the limit", () => {
  assert.deepEqual(fillLevel(0, 300), { fraction: 0, tone: "ok" });
  assert.deepEqual(fillLevel(269, 300), { fraction: 269 / 300, tone: "ok" });
  assert.deepEqual(fillLevel(270, 300), { fraction: 0.9, tone: "near" });
  assert.deepEqual(fillLevel(300, 300), { fraction: 1, tone: "near" });
  assert.deepEqual(fillLevel(301, 300), { fraction: 1, tone: "over" });
  assert.deepEqual(fillLevel(5, 0), { fraction: 0, tone: "ok" });
});

test("header chips: ready of total, then drafts only when there are some", () => {
  const counts = (ready: number, drafts: number) => ({ ...view, ready, drafts });
  assert.deepEqual(headerChips(counts(12, 3)), ["12 / 34 ready", "3 drafts"]);
  assert.deepEqual(headerChips(counts(12, 1)), ["12 / 34 ready", "1 draft"]);
  assert.deepEqual(headerChips(counts(0, 0)), ["0 / 34 ready"]);
});

test("a row shows its whole category's examples; a dot only its own", () => {
  const ids = (list: ReturnType<typeof examplesFor>) =>
    list.map((e) => [e.competency, e.short, e.category, e.example.id]);
  assert.deepEqual(ids(examplesFor(view, { category: 1 })), [
    ["1.1", "Made-up 1.1", 1, 1],
    ["1.1", "Made-up 1.1", 1, 2],
    ["1.2", "Made-up 1.2", 1, 3],
  ]);
  assert.deepEqual(ids(examplesFor(view, { competency: "1.2" })), [["1.2", "Made-up 1.2", 1, 3]]);
  assert.deepEqual(examplesFor(view, { competency: "1.3" }), []);
  assert.deepEqual(examplesFor(view, { category: 2 }), []);
});

test("marking an example ready or back to draft updates dots and counts by the engine's rule", () => {
  const ready = withExampleStatus(view, 3, "ready");
  assert.deepEqual([ready.ready, ready.drafts], [2, 0]);
  assert.equal(ready.categories[0]!.competencies[1]!.status, "ready");
  assert.equal(ready.categories[0]!.competencies[1]!.examples[0]!.status, "ready");

  const back = withExampleStatus(view, 1, "draft");
  assert.deepEqual([back.ready, back.drafts], [0, 2]);
  assert.equal(back.categories[0]!.competencies[0]!.status, "draft");

  // One ready example is enough to keep its competency ready.
  const two = withExampleStatus(withExampleStatus(view, 2, "ready"), 1, "draft");
  assert.equal(two.categories[0]!.competencies[0]!.status, "ready");
  assert.equal(two.categories[0]!.competencies[2]!.status, "none");
  assert.equal(view.ready, 1); // the old copy is untouched
});

test("opening a sheet takes the text and the revision together", () => {
  const sheet = openSheet(loaded);
  assert.deepEqual(sheet.fields, { situation: "I was", action: "I did", outcome: "It worked" });
  assert.deepEqual(sheet.loaded, sheet.fields);
  assert.equal(sheet.revision, "rev-1");
});

test("save is off until something changed from the loaded text", () => {
  const sheet = openSheet(loaded);
  assert.equal(canSave(sheet, LIMITS), false);
  assert.equal(isChanged(sheet), false);
  // The engine trims, so spaces at the ends change nothing.
  assert.equal(canSave(typeInto(sheet, "action", "  I did  "), LIMITS), false);
  assert.equal(canSave(typeInto(sheet, "action", "I did it"), LIMITS), true);
  assert.equal(canSave(typeInto(typeInto(sheet, "action", "x"), "action", "I did"), LIMITS), false);
});

test("save is off with an empty or over-long part, but that typing still counts as unsaved", () => {
  const sheet = openSheet(loaded);
  for (const text of ["   ", "x".repeat(11)]) {
    const typed = typeInto(sheet, "situation", text);
    assert.equal(canSave(typed, LIMITS), false, text);
    assert.equal(isChanged(typed), true, text);
  }
  assert.equal(canSave(typeInto(sheet, "situation", ` ${"x".repeat(10)} `), LIMITS), true);
});

test("an emoji counts as one character", () => {
  const sheet = openSheet(loaded);
  assert.equal(canSave(typeInto(sheet, "situation", "😀".repeat(10)), LIMITS), true);
  assert.equal(canSave(typeInto(sheet, "situation", "😀".repeat(11)), LIMITS), false);
});

test("after a save, text and revision both come from the engine's reply", () => {
  const typed = typeInto(openSheet(loaded), "action", "I did more  ");
  const saved = openSheet({ ...loaded, action: "I did more", revision: "rev-2" });
  assert.equal(typed.revision, "rev-1");
  assert.equal(saved.revision, "rev-2");
  assert.equal(isChanged(saved), false);
});

test("a mode change closes a sheet only when nothing typed would be lost", () => {
  assert.equal(keepSheet("sample", "sample", false), true);
  assert.equal(keepSheet("sample", "personal", false), false);
  assert.equal(keepSheet("sample", "personal", true), true);
  assert.equal(keepSheet("sample", undefined, false), true); // still asking
});

test("after a change to an example, exactly these answers are fetched again", () => {
  assert.deepEqual(afterExampleChange("sample"), [
    ["career-competencies", "sample"],
    ["career-web", "sample"],
    ["career-overview", "sample"],
    ["career-badge"],
    ["xp"],
  ]);
});
