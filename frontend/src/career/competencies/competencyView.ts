// The Competencies app's rules: dots, limit bars, which examples show, and the editor
// sheet's unsaved text. No React or DOM code here. The limits always come from the engine.

import type {
  CompetencyStatus,
  CompetencyView,
  ExampleParts,
  ExampleStatus,
  ExampleView,
} from "../../api.ts";
import { charCount } from "../log/proposalView.ts";

type Category = CompetencyView["categories"][number];
type Competency = Category["competencies"][number];
export type ListedExample = Competency["examples"][number];

export const PARTS = ["situation", "action", "outcome"] as const;
export type Part = (typeof PARTS)[number];
export const PART_NAMES: Record<Part, string> = {
  situation: "Situation",
  action: "Action",
  outcome: "Outcome",
};

export const dotState = (c: Pick<Competency, "status">): CompetencyStatus => c.status;

const STATE_WORDS: Record<CompetencyStatus, string> = {
  ready: "ready",
  draft: "draft",
  none: "no example yet",
};

/** A dot's accessible name. */
export const dotLabel = (c: Competency) => `${c.id} ${c.short}, ${STATE_WORDS[dotState(c)]}`;

export type Tone = "ok" | "near" | "over";

/** How full a limit bar is: "near" from 90 % of the limit, "over" above it. */
export function fillLevel(length: number, limit: number): { fraction: number; tone: Tone } {
  if (limit <= 0) return { fraction: 0, tone: "ok" };
  const tone = length > limit ? "over" : length * 10 >= limit * 9 ? "near" : "ok";
  return { fraction: Math.min(1, length / limit), tone };
}

export function headerChips(view: Pick<CompetencyView, "ready" | "total" | "drafts">): string[] {
  const chips = [`${view.ready} / ${view.total} ready`];
  if (view.drafts > 0) chips.push(view.drafts === 1 ? "1 draft" : `${view.drafts} drafts`);
  return chips;
}

/** A clicked row (a whole category) or a clicked dot (one competency). */
export type Selection = { category: number } | { competency: string };

export interface ShownExample {
  competency: string;
  short: string;
  category: number;
  example: ListedExample;
}

export function examplesFor(view: CompetencyView, selection: Selection): ShownExample[] {
  return view.categories.flatMap(({ category, competencies }) =>
    competencies
      .filter((c) =>
        "category" in selection ? category === selection.category : c.id === selection.competency,
      )
      .flatMap((c) =>
        c.examples.map((example) => ({ competency: c.id, short: c.short, category, example })),
      ),
  );
}

/**
 * The list as it reads once an example's status has changed, shown while it's fetched
 * again. Same rule as the engine: ready if any example is, else draft if there is one.
 */
export function withExampleStatus(
  view: CompetencyView,
  exampleId: number,
  status: ExampleStatus,
): CompetencyView {
  const categories = view.categories.map((category) => ({
    ...category,
    competencies: category.competencies.map((c): Competency => {
      if (!c.examples.some((e) => e.id === exampleId)) return c;
      const examples = c.examples.map((e) => (e.id === exampleId ? { ...e, status } : e));
      return {
        ...c,
        examples,
        status: examples.some((e) => e.status === "ready") ? "ready" : "draft",
      };
    }),
  }));
  const all = categories.flatMap((category) => category.competencies);
  return {
    ...view,
    categories,
    ready: all.filter((c) => c.status === "ready").length,
    drafts: all.filter((c) => c.status === "draft").length,
  };
}

// --- The editor sheet --------------------------------------------------------

/** What's typed, the text it started from, and that text's revision (the two stay paired). */
export interface Sheet {
  fields: ExampleParts<string>;
  loaded: ExampleParts<string>;
  revision: string;
}

/** A sheet for an example as the engine sent it: on opening, and again after a save. */
export function openSheet({ situation, action, outcome, revision }: ExampleView): Sheet {
  const text = { situation, action, outcome };
  return { fields: text, loaded: text, revision };
}

export const typeInto = (sheet: Sheet, part: Part, value: string): Sheet => ({
  ...sheet,
  fields: { ...sheet.fields, [part]: value },
});

/** Unsaved typing, savable or not. The engine trims, so spaces at the ends don't count. */
export const isChanged = ({ fields, loaded }: Sheet) =>
  PARTS.some((part) => fields[part].trim() !== loaded[part].trim());

/** Every part 1 to its limit after trimming, and something to save. */
export function canSave(sheet: Sheet, limits: ExampleParts<number>): boolean {
  return (
    isChanged(sheet) &&
    PARTS.every((part) => {
      const length = charCount(sheet.fields[part]);
      return length >= 1 && length <= limits[part];
    })
  );
}

/**
 * Whether an open sheet stays up. After the app's mode changes it closes, so the other
 * mode's text doesn't linger, unless there is typing that would be lost.
 */
export const keepSheet = (openedIn: string, now: string | undefined, changed: boolean) =>
  changed || now === undefined || now === openedIn;

// --- After a change ------------------------------------------------------------

/** What to fetch again after a save, Mark ready or Back to draft. */
export const afterExampleChange = (mode: string): string[][] => [
  ["career-competencies", mode],
  ["career-web", mode], // the skills web lights ready competencies
  ["career-overview", mode],
  ["career-badge"], // the ready count on the belt label and the robot's monitor
  ["xp"], // ready examples earn Flight School XP
];
