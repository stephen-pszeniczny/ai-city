// The To-do page's week numbers (counts only), worked out in local time.
import type { Task } from "../api";
import { localDateString } from "./dates.ts";

type Input = Pick<Task, "status" | "goal_date" | "completed_at">;

export type WeekProgress = {
  done: number;
  total: number;
  value: number;
  overdue: number;
  open: number;
};

export function weekProgress(tasks: readonly Input[], now: Date): WeekProgress {
  const sinceMonday = (now.getDay() + 6) % 7;
  const monday = localDateString(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday),
  );
  const sunday = localDateString(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday + 6),
  );
  const today = localDateString(now);

  let done = 0,
    due = 0,
    overdue = 0,
    open = 0;
  for (const t of tasks) {
    if (t.status === "done" && t.completed_at) {
      const day = localDateString(new Date(t.completed_at));
      if (day >= monday && day <= sunday) done++;
    } else if (t.status === "open") {
      open++;
      if (t.goal_date !== null && t.goal_date <= sunday) due++;
      if (t.goal_date !== null && t.goal_date < today) overdue++;
    }
  }
  const total = done + due;
  return { done, total, value: total > 0 ? done / total : 0, overdue, open };
}
