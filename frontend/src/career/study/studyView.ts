// The Study app's rules: its chips, the five week bars, the skill picker, the
// recommended rows and what each write refreshes. No React or DOM code here.

import type { Mode, StudyView } from "../../api.ts";
import { visibleText } from "../log/visible.ts";
import { minutesText } from "../web/panelRows.ts";

const SHORT_MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "2026-11-02" reads "Nov 2". Read as text: a Date would shift it by the time zone. */
const weekName = (start: string) =>
  `${SHORT_MONTHS[Number(start.slice(5, 7)) - 1] ?? ""} ${Number(start.slice(8, 10))}`;

export interface WeekBar {
  start: string;
  label: string;
  title: string; // "Nov 2: 1 h"
  height: number; // % of the largest week
  current: boolean;
}

/** The weeks come oldest first, with the current one last. */
export function weekBars(weeks: StudyView["weeks"]): WeekBar[] {
  const largest = Math.max(0, ...weeks.map((w) => w.minutes));
  return weeks.map(({ start, minutes }, i) => {
    const current = i === weeks.length - 1;
    const label = current ? "This week" : weekName(start);
    return {
      start,
      label,
      title: `${label}: ${minutesText(minutes)}`,
      height: largest > 0 ? (minutes / largest) * 100 : 0,
      current,
    };
  });
}

export const monthHeader = (minutes: number) => `${minutesText(minutes)} this month`;

/** Minutes a week; 0 means no target. */
export const TARGET_CHOICES = [0, 60, 120, 180, 300] as const;

export const targetChoice = (minutes: number) => (minutes === 0 ? "None" : minutesText(minutes));

export const targetChip = (minutes: number) =>
  `Weekly target: ${minutes === 0 ? "none" : minutesText(minutes)}`;

export const loggedChip = (minutes: number, skill: string | null) =>
  `+${minutesText(minutes)} logged${skill === null ? "" : ` · ${visibleText(skill)}`}`;

/** The engine matches a skill by its stored name, so only the label is made safe. */
export const skillOptions = (skills: StudyView["skills"]) =>
  skills.map(({ name }) => ({ value: name, label: visibleText(name) }));

export type StudyRec = StudyView["recommendations"][number];

/** The open recommendations, plus those sent from this screen (the engine stops listing
 * them), oldest first. */
export function recRows(open: StudyRec[], sent: StudyRec[]): { rec: StudyRec; sent: boolean }[] {
  const gone = new Set(sent.map((r) => r.id));
  return [
    ...open.filter((r) => !gone.has(r.id)).map((rec) => ({ rec, sent: false })),
    ...sent.map((rec) => ({ rec, sent: true })),
  ].sort((a, b) => a.rec.id - b.rec.id);
}

/** What else a logged session changes. */
export const afterStudyLog = (mode: Mode): string[][] => [
  ["career-web", mode],
  ["career-overview", mode], // this month's study time
  ["xp"], // study earns Flight School XP
];

/** What else a sent recommendation changes. */
export const afterStudySend = (mode: Mode): string[][] => [
  ...afterStudyLog(mode),
  ["tasks", "open"],
];

/** Whether to fetch the totals again after a failed log. With no clear answer the
 * minutes may have been saved. Not after "locked" or "the mode changed": a fetch could
 * save the other mode's answer under this mode's key. */
export const refreshAfterLogError = (status: number) => status !== 403 && status !== 409;

/** How long after a log another is ignored. */
export const LOG_COOLDOWN_MS = 600;

/** Whether a click on a log button logs. The engine can answer before a double click's
 * second click lands, so being idle isn't enough, and a logged row can't be deleted.
 * `detail` counts the clicks in a row (0 from the keyboard); the cooldown covers
 * browsers that count differently. */
export const mayLog = ({
  detail,
  now,
  lastAcceptedAt,
  busy,
}: {
  detail: number;
  now: number; // ms, on the same clock as lastAcceptedAt
  lastAcceptedAt: number | null;
  busy: boolean;
}) => !busy && detail <= 1 && (lastAcceptedAt === null || now - lastAcceptedAt >= LOG_COOLDOWN_MS);

const UNCLEAR = "No clear answer. Check the total before logging again.";

/** What a failed log says. With no status (the reply couldn't be read), nothing back, or
 * a crash, the minutes may have been saved: don't invite a second try. */
export const logFailure = (status: number | null, message: string) =>
  status === null || status === 0 || status === 500 ? UNCLEAR : message;
