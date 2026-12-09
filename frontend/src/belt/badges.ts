// Small live badges on building labels. Only real data: a building with nothing
// to report shows no badge (never made-up numbers).
import type { Task } from "../api";
import { localDateString } from "../todo/dates.ts";

type BadgeTask = Pick<Task, "status" | "goal_date" | "stale">;

/** How many open tasks are due before today (a count only). */
export function overdueCount(tasks: readonly BadgeTask[], now: Date = new Date()): number {
  const today = localDateString(now);
  return tasks.filter((t) => t.status === "open" && t.goal_date !== null && t.goal_date < today).length;
}

/** Mission Control: "N overdue" first, then "Check-in due", then "N stale", otherwise nothing. */
export function plannerBadge(
  tasks: readonly BadgeTask[],
  now: Date = new Date(),
  checkinDue = false,
): string | null {
  const open = tasks.filter((t) => t.status === "open");
  const overdue = overdueCount(tasks, now);
  if (overdue > 0) return `${overdue} overdue`;
  if (checkinDue) return "Check-in due";
  const stale = open.filter((t) => t.stale).length;
  if (stale > 0) return `${stale} stale`;
  return null;
}
