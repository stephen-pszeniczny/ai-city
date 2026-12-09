// The To-do page's day heading with the week bar, and its slim stats column (counts only).
import { useQuery } from "@tanstack/react-query";

import { listTasks } from "../api";
import { CountNumber } from "../ui/KitMotion";
import { GlassPanel, Hero } from "../ui/Kit";
import { weekProgress } from "./weekProgress";

function useWeek() {
  const open = useQuery({ queryKey: ["tasks", "open"], queryFn: () => listTasks("open") });
  const done = useQuery({ queryKey: ["tasks", "done"], queryFn: () => listTasks("done") });
  const tasks = [...(open.data ?? []), ...(done.data ?? [])];
  const ready = open.data !== undefined && done.data !== undefined;
  return { week: weekProgress(tasks, new Date()), ready, failed: open.isError || done.isError };
}

export function TodoHero() {
  const { week, ready, failed } = useWeek();
  const now = new Date();
  const summary = failed
    ? "Couldn't load the counts"
    : ready
      ? `${week.open} open · ${week.overdue} overdue`
      : undefined;
  return (
    <Hero
      title={now.toLocaleDateString("en-US", { weekday: "long" })}
      date={now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
      summary={summary}
      progress={
        ready
          ? { value: week.value, label: `This week · ${week.done} of ${week.total} done` }
          : undefined
      }
    />
  );
}

export function TodoStats() {
  const { week, ready } = useWeek();
  if (!ready) return null;
  return (
    <>
      <GlassPanel className="todo-stat">
        <div className="todo-stat__k">Open to-dos</div>
        <div className="todo-stat__v">
          <CountNumber value={week.open} />
        </div>
      </GlassPanel>
      <GlassPanel className="todo-stat">
        <div className="todo-stat__k">Overdue</div>
        <div className={`todo-stat__v${week.overdue > 0 ? " is-late" : ""}`}>
          <CountNumber value={week.overdue} />
        </div>
      </GlassPanel>
      <GlassPanel className="todo-stat">
        <div className="todo-stat__k">Done this week</div>
        <div className="todo-stat__v">
          <CountNumber value={week.done} />
        </div>
      </GlassPanel>
    </>
  );
}
