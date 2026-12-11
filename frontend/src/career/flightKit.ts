// Small display rules shared by Flight School's pages (pure, so they are tested on their own).

import type { LogView } from "../api.ts";
import { monthName } from "./web/panelRows.ts";

/** Which of the three steps (Write, Review, Done) are done, current or still to come. */
export function stepperState(status: LogView["status"]): ("done" | "on" | "todo")[] {
  if (status === "done") return ["done", "done", "done"];
  if (status === "proposed") return ["done", "on", "todo"];
  return ["on", "todo", "todo"];
}

const SHORT_NOTE = 40;

/** A point whose words in the notes are missing or very short: worth a second look. */
export function isShortNote(p: { own?: boolean; source: string | null; quote_found: boolean | null }) {
  if (p.own) return false;
  if (p.source === null || p.quote_found === false) return true;
  return [...p.source.trim()].length < SHORT_NOTE;
}

/** How many of the month's points have been decided, out of all of them. */
export function pointsChecked(view: Pick<LogView, "counts" | "pending">): {
  done: number;
  total: number;
} {
  let done = 0;
  let total = 0;
  for (const c of Object.values(view.counts)) {
    done += c.decided;
    total += c.total;
  }
  return { done, total: Math.max(total, done + view.pending.length) };
}

const MONTH_AT = 3; // compare with three months back

/** "+2 since Sep" or "no change since Sep" for a category's six-month history. */
export function sinceText(history: number[], months: string[]): { text: string; good: boolean } {
  if (history.length === 0 || months.length !== history.length) {
    return { text: "no change", good: false };
  }
  const from = Math.max(0, history.length - 1 - MONTH_AT);
  const gain = history[history.length - 1]! - history[from]!;
  const since = monthName(months[from]!).slice(0, 3);
  return gain > 0
    ? { text: `+${gain} since ${since}`, good: true }
    : { text: `no change since ${since}`, good: false };
}

const SPARK_MIN = 4;
const SPARK_MAX = 26;

/** Sparkline bar heights in pixels, scaled to the category's total (never to its own peak). */
export function sparkHeights(history: number[], total: number): number[] {
  return history.map((v) =>
    total <= 0 ? SPARK_MIN : Math.round(SPARK_MIN + ((SPARK_MAX - SPARK_MIN) * v) / total),
  );
}

/** One segment per competency: ready first, then drafts, then the rest. */
export function segments(
  total: number,
  ready: number,
  drafts: number,
): ("ready" | "draft" | "none")[] {
  return Array.from({ length: total }, (_, i) =>
    i < ready ? "ready" : i < ready + drafts ? "draft" : "none",
  );
}

export const percent = (ready: number, total: number): number =>
  total <= 0 ? 0 : Math.round((100 * ready) / total);

/** "Added Nov 2026 · v3"-style chip text from a resume item's detail. */
export function addedChip(item: { added_version: string | null; added_month: string | null }) {
  if (item.added_version === null) return "Not in a version yet";
  return `Added ${item.added_version}`;
}

export function sourceChip(source: "imported" | "log", addedMonth: string | null): string {
  if (source === "imported") return "from your Word file";
  return addedMonth === null ? "from a log" : `from the ${monthName(addedMonth)} log`;
}

/** Bar height in pixels: nothing for zero, a visible stub for anything above it. */
export function barPixels(value: number, max: number, full: number, stub = 6): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(stub, Math.round((full * value) / max));
}
