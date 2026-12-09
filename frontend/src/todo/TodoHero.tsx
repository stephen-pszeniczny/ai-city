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
  return { week: weekProgress(tasks, new Date()), ready: open.data !== undefined };
}

export function TodoHero() {
  const { week, ready } = useWeek();
  const now = new Date();
  const summary = ready ? `${week.open} open · ${week.overdue} overdue` : undefined;
  return (
    <Hero
      title={now.toLocaleDateString("en-US", { weekday: "long" })}
      date={now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
      summary={summary}
      progress={{ value: week.value, label: `This week · ${week.done} of ${week.total} done` }}
    />
  );
}

export function TodoStats() {
  const { week } = useWeek();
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
