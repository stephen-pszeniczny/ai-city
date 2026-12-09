// Mission Control's Daily plan: the saved week (Monday to Sunday) with today
// highlighted, the chosen day's blocks, and a "Today" list of due to-dos below.
//
// The fixed blocks come from the settings file; the week is saved by the server
// and edited here. The server decides what can change (past days are read-only,
// gym can be marked for the last 7 days, far weeks aren't created); this screen
// only hides buttons that would be refused anyway.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useOpenApp } from "../desktop/DesktopContext";

import {
  completeTask,
  getGrocery,
  getPlanWeek,
  listTasks,
  openPlanWeek,
  rebuildPlanWeek,
  type PlanWeek,
} from "../api";
import { PlanPageView } from "./PlanPageView";
import { dayLabel, isPast, shiftWeek, todosFor } from "./week";
import "./plan.css";

/** Read the week; if it isn't saved yet, ask the server to open (create) it. */
async function loadWeek(start: string | null): Promise<PlanWeek> {
  const week = await getPlanWeek(start ?? undefined);
  if (!week.configured || week.exists) return week;
  // The server only creates this week or next; anything else comes back unsaved.
  return openPlanWeek(week.week_start);
}

export function PlanPanel() {
  const openApp = useOpenApp();
  const client = useQueryClient();
  const [weekStart, setWeekStart] = useState<string | null>(null); // null: this week
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRebuild, setConfirmRebuild] = useState(false);

  const week = useQuery({ queryKey: ["plan", weekStart], queryFn: () => loadWeek(weekStart) });
  const tasks = useQuery({ queryKey: ["tasks", "open"], queryFn: () => listTasks("open") });
  const grocery = useQuery({ queryKey: ["grocery"], queryFn: getGrocery });

  const refresh = () => {
    setError(null);
    void client.invalidateQueries({ queryKey: ["plan"] });
  };
  const onError = (err: Error) => setError(err.message);
  const rebuild = useMutation({
    mutationFn: (start: string) => rebuildPlanWeek(start),
    onSuccess: () => {
      setConfirmRebuild(false);
      refresh();
    },
    onError,
  });
  const complete = useMutation({
    mutationFn: completeTask,
    onSuccess: () => void client.invalidateQueries({ queryKey: ["tasks"] }),
    onError,
  });

  if (week.isPending) return <p className="plan__note">Loading…</p>;
  if (week.isError)
    return (
      <p className="form-error" role="alert">
        {week.error.message}
      </p>
    );
  const w = week.data;
  if (!w.configured)
    return (
      <p
        className="plan__note"
        title="Add a [plan] section to your settings file (see settings.example.toml)"
      >
        Plan not set up
      </p>
    );

  const today = w.today;
  const day =
    chosenDay && w.days.some((d) => d.day === chosenDay)
      ? chosenDay
      : w.days.some((d) => d.day === today)
        ? today
        : w.week_start;
  const changeable = w.exists && w.days.some((d) => !isPast(d.day, today));
  const todos = todosFor(tasks.data ?? [], day, today);

  const goWeek = (by: number) => {
    setWeekStart(shiftWeek(w.week_start, by));
    setChosenDay(null);
    setConfirmRebuild(false);
    setError(null);
  };

  const bar = (
    <div className="plan-page__bar">
      <button type="button" className="btn btn--quiet" onClick={() => goWeek(-1)}>
        ‹ <span className="sr-only">Previous week</span>
      </button>
      <button type="button" className="btn btn--quiet" onClick={() => goWeek(1)}>
        <span className="sr-only">Next week</span> ›
      </button>
      {changeable &&
        (confirmRebuild ? (
          <span className="plan__confirm">
            Refresh untouched blocks from your settings? Your changes stay.
            <button
              type="button"
              className="btn"
              disabled={rebuild.isPending}
              onClick={() => rebuild.mutate(w.week_start)}
            >
              Rebuild
            </button>
            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => setConfirmRebuild(false)}
            >
              Cancel
            </button>
          </span>
        ) : (
          <button type="button" className="btn btn--quiet" onClick={() => setConfirmRebuild(true)}>
            Rebuild this week
          </button>
        ))}
      {w.exists && !w.checked_in && w.days.some((d) => !isPast(d.day, today)) && (
        <>
          <span className="plan__tag plan__tag--warn">Not checked in</span>
          <button type="button" className="btn btn--quiet" onClick={() => openApp("checkin")}>
            Open check-in
          </button>
        </>
      )}
    </div>
  );
  const banner = error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : null;

  if (!w.exists)
    return (
      <div className="plan-page">
        {bar}
        {banner}
        <h2 className="plan-page__title">Week of {dayLabel(w.week_start)}</h2>
        <p className="plan__note">
          {w.days.length === 0 && w.week_start < today ? "No plan saved" : "Not planned yet"}
        </p>
      </div>
    );

  return (
    <PlanPageView
      key={w.week_start}
      w={w}
      day={day}
      onDay={setChosenDay}
      todos={todos}
      groceryOpen={grocery.data?.open}
      bar={bar}
      banner={banner}
      onChanged={refresh}
      onError={onError}
      onComplete={(id) => complete.mutate(id)}
      completing={complete.isPending}
    />
  );
}
