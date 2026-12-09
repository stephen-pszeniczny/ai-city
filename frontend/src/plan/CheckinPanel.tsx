// The Sunday check-in: queries and changes for the week builder (CheckinBoard draws it).
// Which week it plans comes from the server (Sunday from noon: next week; otherwise this
// week until it's checked in). Finishing can be repeated any time: it edits the saved week,
// nothing doubles.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useOpenApp } from "../desktop/DesktopContext";

import {
  finishCheckin,
  getGrocery,
  listTasks,
  openCheckin,
  removePlanBlock,
  setGroceryDay,
} from "../api";
import { CheckinBoard } from "./CheckinBoard";
import { needsAttention } from "./checkin";
import "./plan.css";

export function CheckinPanel() {
  const openApp = useOpenApp();
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // The week this panel plans: whichever the server picks on first open, then kept, so
  // finishing (which makes the server look ahead to next week) doesn't switch weeks.
  const [pinned, setPinned] = useState<string | null>(null);
  // Opening is a POST (it creates the week if needed) but safe to repeat: the same
  // week comes back each time, so it's fine for the query to refetch.
  const week = useQuery({
    queryKey: ["plan", "checkin", pinned],
    queryFn: async () => {
      const w = await openCheckin(pinned ?? undefined);
      if (pinned === null && w.exists) setPinned(w.week_start);
      return w;
    },
    placeholderData: (previous) => previous, // no "Opening…" flash when the week is pinned
  });
  const tasks = useQuery({ queryKey: ["tasks", "open"], queryFn: () => listTasks("open") });
  const groceryList = useQuery({ queryKey: ["grocery"], queryFn: getGrocery });

  const refresh = () => {
    setError(null);
    setSaved(false);
    void client.invalidateQueries({ queryKey: ["plan"] });
    void client.invalidateQueries({ queryKey: ["plan-checkin"] });
  };
  const onError = (err: Error) => setError(err.message);

  const grocery = useMutation({
    mutationFn: ({ start, day }: { start: string; day: string | null }) =>
      setGroceryDay(start, day),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({ mutationFn: removePlanBlock, onSuccess: refresh, onError });
  const finish = useMutation({
    mutationFn: finishCheckin,
    onSuccess: () => {
      refresh();
      void client.invalidateQueries({ queryKey: ["notifications"] });
      setSaved(true);
    },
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
  if (!w.exists) return <p className="plan__note">Week closed</p>;

  const attention = needsAttention(tasks.data ?? [], w.week_start, w.today);
  const banner = error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : null;

  return (
    <CheckinBoard
      w={w}
      attention={attention}
      groceryOpen={groceryList.data?.open}
      groceryPending={grocery.isPending}
      onGroceryDay={(day) => grocery.mutate({ start: w.week_start, day })}
      onChanged={refresh}
      onError={onError}
      onRemove={(id) => remove.mutate(id)}
      removing={remove.isPending}
      onFinish={() => finish.mutate(w.week_start)}
      finishing={finish.isPending}
      saved={saved}
      onOpenTodo={() => openApp("todo")}
      banner={banner}
    />
  );
}
