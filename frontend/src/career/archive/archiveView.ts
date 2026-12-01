// The Archive app's rules: the timeline's column heights, a month's chips, which month
// is open and which bullets show. No React or DOM code here. The counts are the ones
// the engine sends: a finished month's ready count was saved with it.

import type { ArchiveMonthSummary, ArchiveView } from "../../api.ts";
import { minutesText, monthName } from "../web/panelRows.ts";

const READY_PX = 110;
const LEVELS_PX = 30;
const MIN_PX = 4; // anything above zero can still be seen

export interface Column {
  month: string; // "2031-05"
  label: string; // "May"
  readyPx: number;
  levelsPx: number;
}

const barHeight = (value: number, largest: number, full: number) =>
  value > 0 ? Math.max(MIN_PX, Math.round((value / largest) * full)) : 0;

/** Ready and levels gained are each scaled against their own largest month. */
export function columns(months: ArchiveMonthSummary[]): Column[] {
  const ready = Math.max(0, ...months.map((m) => m.ready));
  const levels = Math.max(0, ...months.map((m) => m.levels_up));
  return months.map((m) => ({
    month: m.month,
    label: monthName(m.month).slice(0, 3),
    readyPx: barHeight(m.ready, ready, READY_PX),
    levelsPx: barHeight(m.levels_up, levels, LEVELS_PX),
  }));
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const levelsUp = (n: number) => `${plural(n, "level", "levels")} up`;

/** "2031-05" reads "May 2031": two years' Mays mustn't read alike. */
export const monthTitle = (month: string) => `${monthName(month)} ${month.slice(0, 4)}`;

/** A column's accessible name. */
export const columnLabel = (m: ArchiveMonthSummary) =>
  `${monthTitle(m.month)}: ${m.ready} ready, ${levelsUp(m.levels_up)}`;

/** What the month added; anything at zero is left out. */
export function monthChips(m: ArchiveMonthSummary): string[] {
  return [
    m.new > 0 && `+${m.new} ready`,
    m.levels_up > 0 && levelsUp(m.levels_up),
    m.new_skills > 0 && plural(m.new_skills, "new skill", "new skills"),
    m.bullets > 0 && plural(m.bullets, "bullet", "bullets"),
    m.study_minutes > 0 && `${minutesText(m.study_minutes)} study`,
    m.resume_label !== null && `Resume ${m.resume_label}`,
  ].filter((chip) => typeof chip === "string");
}

export const headerText = (months: number) => `${plural(months, "month", "months")} logged`;

export function bulletPreview(bullets: string[], shown = 3): { shown: string[]; more: number } {
  return { shown: bullets.slice(0, shown), more: Math.max(0, bullets.length - shown) };
}

export function experienceChip({ months, target }: ArchiveView["experience"]): string | null {
  return months === null ? null : `${months} / ${target} months · your estimate`;
}

/** With no finished months. The estimate counts from the start date, so it still shows. */
export function emptyChips(experience: ArchiveView["experience"]): string[] {
  const chip = experienceChip(experience);
  return ["No months logged yet", ...(chip === null ? [] : [chip])];
}

/**
 * The open month: the clicked one while it's in this list, otherwise the one finished
 * last (not always the last column). null with no finished months.
 */
export function pickMonth(view: ArchiveView, selected: string | null): string | null {
  const has = (month: string | null) => view.months.some((m) => m.month === month);
  if (has(selected)) return selected;
  return has(view.latest) ? view.latest : (view.months.at(-1)?.month ?? null);
}
