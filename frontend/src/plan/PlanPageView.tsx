// The Daily plan page: week hero, day strip, a calendar-style day timeline with a
// "now" line, and a side column (gym, routines, grocery day, to-dos due, add block).
// Data and changes come from PlanPanel; the server decides what is editable.
import { useEffect, useState, type ReactNode } from "react";

import type { PlanWeek, Task } from "../api";
import { CheckRow, GlassPanel, Hero } from "../ui/Kit";
import { PlatformGoal } from "./PlatformGoal";
import { categoryLabel } from "../todo/categories";
import { dayProgress, dayWindow, hourMarks, placeBlocks } from "./dayLayout";
import { itemCountLabel } from "./grocery";
import { AddBlock, BlockRow } from "./PlanBlocks";
import { TodayRoutines } from "./RoutineCard";
import { dayLabel, dayTile, isPast, overlapping } from "./week";
import "./planPage.css";

/** The local clock in minutes, refreshed every minute. */
function useNowMinutes(): number {
  const read = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = window.setInterval(() => setNow(read()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

const longDay = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const monthDay = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

export function PlanPageView({
  w,
  day,
  onDay,
  todos,
  groceryOpen,
  bar,
  banner,
  onChanged,
  onError,
  onComplete,
  completing,
}: {
  w: PlanWeek;
  day: string;
  onDay: (day: string) => void;
  todos: Task[];
  groceryOpen: number | undefined;
  /** Week navigation, rebuild and the not-checked-in prompt (built by PlanPanel). */
  bar: ReactNode;
  banner: ReactNode;
  onChanged: () => void;
  onError: (err: Error) => void;
  onComplete: (id: number) => void;
  completing: boolean;
}) {
  const today = w.today;
  const nowMin = useNowMinutes();
  const [picked, setPicked] = useState<number | null>(null);
  const blocks = w.days.find((d) => d.day === day)?.blocks ?? [];
  const overlaps = overlapping(blocks);
  const win = dayWindow(blocks);
  const placed = placeBlocks(blocks, win);
  const when = day === today ? "today" : isPast(day, today) ? "past" : "future";
  const progress = dayProgress(blocks, nowMin, when);
  const gym = blocks.find((b) => b.kind === "gym");
  const picked_ = blocks.find((b) => b.id === picked && b.kind !== "gym");
  const nowTop = ((nowMin - win.from) / (win.to - win.from)) * 100;

  return (
    <div className="plan-page">
      {bar}
      {banner}
      <Hero
        title={`Week of ${monthDay(w.week_start)}`}
        summary={`${day === today ? "Today" : longDay(day)} · ${progress.done} of ${progress.total} blocks done`}
        progress={{
          value: progress.value,
          label: `${day === today ? "Today" : dayLabel(day)} · ${progress.done} of ${progress.total} blocks`,
        }}
        days={[]}
      />
      <PlatformGoal />

      <div className="plan-page__days" role="tablist" aria-label="Days of the week">
        {w.days.map((d) => {
          const tile = dayTile(d.day, d.blocks.length);
          return (
            <button
              key={d.day}
              type="button"
              role="tab"
              aria-selected={d.day === day}
              className={`plan-page__day${d.day === today ? " is-today" : ""}${d.day === day ? " is-sel" : ""}${isPast(d.day, today) ? " is-past" : ""}`}
              onClick={() => {
                setPicked(null);
                onDay(d.day);
              }}
            >
              {d.day === today ? "Today" : tile.weekday} {tile.date}
            </button>
          );
        })}
      </div>

      <div className="plan-page__row">
        <GlassPanel className="plan-page__timeline">
          {blocks.length === 0 ? (
            <div className="plan-page__free">Free time</div>
          ) : (
            <div className="tl" aria-label={`Plan for ${dayLabel(day)}`}>
              {hourMarks(win).map((m) => (
                <span key={m.label + m.top} className="tl__hour num" style={{ top: `${m.top}%` }}>
                  {m.label}
                </span>
              ))}
              {placed.map((p) => {
                const b = blocks.find((x) => x.id === p.id);
                if (!b) return null;
                return (
                  <button
                    key={b.id}
                    type="button"
                    className={`tl__block tl__block--${b.kind}${b.status === "done" ? " is-done" : ""}${b.status === "skipped" ? " is-skipped" : ""}${picked === b.id ? " is-picked" : ""}${overlaps.has(b.id) ? " is-overlap" : ""}`}
                    style={{
                      top: `${p.top}%`,
                      height: `${p.height}%`,
                      left: `calc(10px + (100% - 20px) * ${p.lane / p.lanes})`,
                      width: `calc((100% - 20px) / ${p.lanes} - 4px)`,
                    }}
                    onClick={() =>
                      setPicked(b.kind === "gym" ? null : picked === b.id ? null : b.id)
                    }
                    aria-label={`${b.title}, ${b.start} to ${b.end}${overlaps.has(b.id) ? ", overlaps another block" : ""}`}
                    aria-pressed={b.kind === "gym" ? undefined : picked === b.id}
                  >
                    <b>{b.title}</b>
                    <span className="num">
                      {b.start}–{b.end}
                    </span>
                  </button>
                );
              })}
              {day === today && nowTop >= 0 && nowTop <= 100 && (
                <div className="tl__now" style={{ top: `${nowTop}%` }} aria-hidden="true" />
              )}
            </div>
          )}
        </GlassPanel>

        <aside className="plan-page__side" aria-label="Day details">
          {gym && (
            <GlassPanel className="plan-page__card">
              <div className="plan-page__k">Gym</div>
              <ul className="plan-page__blocks">
                <BlockRow
                  block={gym}
                  today={today}
                  overlaps={overlaps.has(gym.id)}
                  onDone={onChanged}
                  onError={onError}
                />
              </ul>
            </GlassPanel>
          )}
          {picked_ && (
            <GlassPanel className="plan-page__card">
              <div className="plan-page__k">Selected block</div>
              <ul className="plan-page__blocks">
                <BlockRow
                  key={picked_.id}
                  block={picked_}
                  today={today}
                  overlaps={overlaps.has(picked_.id)}
                  onDone={() => {
                    setPicked(null);
                    onChanged();
                  }}
                  onError={onError}
                />
              </ul>
            </GlassPanel>
          )}
          {day === today && <TodayRoutines day={day} />}
          {w.grocery_day && (
            <GlassPanel className="plan-page__card">
              <div className="plan-page__k">Grocery day</div>
              <div className="plan-page__v">{dayLabel(w.grocery_day).split(" ")[0]}</div>
              {groceryOpen !== undefined && (
                <span className="plan-page__chip">{itemCountLabel(groceryOpen)}</span>
              )}
            </GlassPanel>
          )}
          <GlassPanel className="plan-page__card">
            <div className="plan-page__k">
              {day === today ? "Due today" : `Due ${dayLabel(day)}`}
            </div>
            {todos.length === 0 ? (
              <span className="plan-page__chip">Nothing due</span>
            ) : (
              todos.map((t) => (
                <CheckRow
                  key={t.id}
                  icon="check"
                  name={t.title}
                  kind={
                    t.goal_date !== null && t.goal_date < today
                      ? "Overdue"
                      : categoryLabel(t.category)
                  }
                  late={t.goal_date !== null && t.goal_date < today}
                  done={false}
                  busy={completing}
                  onToggle={() => onComplete(t.id)}
                />
              ))
            )}
          </GlassPanel>
          {!isPast(day, today) && (
            <AddBlock weekStart={w.week_start} day={day} onDone={onChanged} onError={onError} />
          )}
        </aside>
      </div>
    </div>
  );
}
