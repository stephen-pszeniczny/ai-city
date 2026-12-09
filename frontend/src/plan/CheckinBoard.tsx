// The Sunday check-in as a week builder: usual-event chips on the left (drag one onto a
// day, or tap it and then tap a day), the week as seven day cards in the middle, the
// grocery day, and a slim to-do review on the right. Data and changes come from
// CheckinPanel; the server decides what can change.
import { useMutation } from "@tanstack/react-query";
import { useState, type CSSProperties, type DragEvent } from "react";

import { addPlanBlock, type CheckinWeek, type PlanBlock, type UsualEvent } from "../api";
import { CATEGORY_COLOURS } from "../career/web/colours";
import { CheckRound } from "../jobs/CheckRound";
import { GlassPanel, Hero } from "../ui/Kit";
import { CountNumber } from "../ui/KitMotion";
import { BlockForm, EVENT_KINDS } from "./BlockForm";
import { addedEvents, blockForDrop, chipState, studyChipForm, type Attention } from "./checkin";
import { itemCountLabel } from "./grocery";
import { dayLabel, dayTile, isPast } from "./week";
import "./checkinBoard.css";

type Chip = Pick<UsualEvent, "title" | "kind" | "start" | "end"> & { day: string | null };

export function CheckinBoard({
  w,
  attention,
  groceryOpen,
  groceryPending,
  onGroceryDay,
  onChanged,
  onError,
  onRemove,
  removing,
  onFinish,
  finishing,
  saved,
  onOpenTodo,
  banner,
}: {
  w: CheckinWeek;
  attention: Attention;
  groceryOpen: number | undefined;
  groceryPending: boolean;
  onGroceryDay: (day: string | null) => void;
  onChanged: () => void;
  onError: (err: Error) => void;
  onRemove: (id: number) => void;
  removing: boolean;
  onFinish: () => void;
  finishing: boolean;
  saved: boolean;
  onOpenTodo: () => void;
  banner: React.ReactNode;
}) {
  const openDays = w.days.map((d) => d.day).filter((d) => !isPast(d, w.today));
  const events = addedEvents(w);
  const study = studyChipForm(openDays);
  // The chip being dragged or tapped, waiting for a day.
  const [armed, setArmed] = useState<Chip | null>(null);
  const [adding, setAdding] = useState<null | "other" | "study">(null);

  const add = useMutation({
    mutationFn: (v: { chip: Chip; day: string }) =>
      addPlanBlock(blockForDrop(v.chip, v.day, w.week_start)),
    onSuccess: () => {
      setArmed(null);
      onChanged();
    },
    onError,
  });

  const drop = (day: string) => {
    if (armed && !isPast(day, w.today)) add.mutate({ chip: armed, day });
  };
  const total = attention.overdue.length + attention.dueThisWeek.length + attention.stale.length;
  const weekEnd = w.days[w.days.length - 1]?.day ?? w.week_start;

  const chips: { chip: Chip; key: string }[] = w.usual_events.map((e) => ({
    chip: e,
    key: `${e.title}|${e.day}|${e.start}`,
  }));
  if (study) chips.push({ chip: { ...study, day: null }, key: "study" });

  return (
    <div className="ci">
      <Hero
        title="Plan the week"
        date={`${dayLabel(w.week_start)} to ${dayLabel(weekEnd)}`}
        summary={w.checked_in ? "Already checked in" : undefined}
        days={[]}
      />
      {banner}

      <div className="ci__row">
        <aside className="ci__left" aria-label="Events and grocery day">
          <GlassPanel className="ci__card">
            <h3 className="ci__h">Add to a day</h3>
            <div className="ci__chips">
              {chips.map(({ chip, key }) => {
                const state = chip.day === null ? "pick-day" : chipState(chip as UsualEvent, w);
                const label = `${chip.title} ${chip.start}`;
                if (state === "added")
                  return (
                    <span key={key} className="ci__chip is-on" aria-label={`${label}: added`}>
                      ✓ {label}
                    </span>
                  );
                if (state === "past")
                  return (
                    <button
                      key={key}
                      type="button"
                      className="ci__chip"
                      disabled
                      title="That day has passed"
                    >
                      {label} · {dayLabel(chip.day!)}
                    </button>
                  );
                // Only chips without their own day (and not Study, which needs its form) wait
                // for a day: tap one then a day, or drag it. The rest add or open at once.
                const waits = chip.day === null && key !== "study";
                const isArmed =
                  armed?.title === chip.title &&
                  armed.start === chip.start &&
                  armed.day === chip.day;
                return (
                  <button
                    key={key}
                    type="button"
                    draggable={waits}
                    className={`ci__chip${isArmed ? " is-armed" : ""}`}
                    style={
                      key === "study"
                        ? ({ "--tint": CATEGORY_COLOURS[7] } as CSSProperties)
                        : undefined
                    }
                    aria-pressed={waits ? isArmed : undefined}
                    disabled={add.isPending || (waits && openDays.length === 0)}
                    onDragEnd={() => setArmed(null)}
                    onDragStart={(e: DragEvent) => {
                      e.dataTransfer.setData("text/plain", key);
                      setArmed(chip);
                    }}
                    onClick={() => {
                      // A chip with its own day adds there at once; others wait for a day.
                      if (chip.day !== null) add.mutate({ chip, day: chip.day });
                      else if (key === "study") setAdding("study");
                      else setArmed(isArmed ? null : chip);
                    }}
                  >
                    + {label}
                    {chip.day ? ` · ${dayLabel(chip.day)}` : ""}
                  </button>
                );
              })}
              {openDays.length > 0 && (
                <button type="button" className="ci__chip" onClick={() => setAdding("other")}>
                  + Other event
                </button>
              )}
            </div>
            {armed && armed.day === null && (
              <span className="ci__hint">Tap a day to add “{armed.title}”</span>
            )}
            {adding && openDays.length > 0 && (
              <BlockForm
                key={adding}
                initial={
                  adding === "study" && study
                    ? study
                    : {
                        title: "",
                        kind: "event",
                        start: "19:00",
                        end: "20:00",
                        day: openDays[0] ?? w.week_start,
                      }
                }
                days={openDays}
                kinds={EVENT_KINDS}
                submitLabel="Add"
                onCancel={() => setAdding(null)}
                onSubmit={({ day, ...fields }) =>
                  addPlanBlock({
                    week_start: w.week_start,
                    day: day ?? openDays[0] ?? w.week_start,
                    ...fields,
                  })
                }
                onDone={() => {
                  setAdding(null);
                  onChanged();
                }}
                onError={onError}
              />
            )}
          </GlassPanel>

          <GlassPanel className="ci__card">
            <h3 className="ci__h" id="ci-grocery">
              Grocery day
            </h3>
            <select
              className="field"
              aria-labelledby="ci-grocery"
              value={w.grocery_day ?? ""}
              disabled={groceryPending}
              onChange={(e) => onGroceryDay(e.target.value === "" ? null : e.target.value)}
            >
              <option value="">None this week</option>
              {openDays.map((d) => (
                <option key={d} value={d}>
                  {dayLabel(d)}
                </option>
              ))}
            </select>
            {groceryOpen !== undefined && (
              <span className="ci__pill">{itemCountLabel(groceryOpen)}</span>
            )}
          </GlassPanel>
        </aside>

        <div className="ci__board" role="list" aria-label="The week">
          {w.days.map((d) => {
            const tile = dayTile(d.day, d.blocks.length);
            const open = !isPast(d.day, w.today);
            const mine = events.filter((b) => b.day === d.day);
            const fixed = d.blocks.filter((b) => b.source !== "added");
            return (
              <div key={d.day} role="listitem" className="ci__dayitem">
                <GlassPanel className={`ci__day${d.day === w.today ? " is-today" : ""}`}>
                  <div>
                    <h4 className="ci__dayh">
                      {tile.weekday} {tile.date}
                      {w.grocery_day === d.day && <span title="Grocery day"> 🛒</span>}
                    </h4>
                    {fixed.map((b) => (
                      <Capsule key={b.id} block={b} />
                    ))}
                    {mine.map((b) => (
                      <Capsule
                        key={b.id}
                        block={b}
                        onRemove={open ? () => onRemove(b.id) : undefined}
                        removing={removing}
                      />
                    ))}
                    {open && (
                      <button
                        type="button"
                        className={`ci__drop${armed ? " is-ready" : ""}`}
                        disabled={add.isPending}
                        aria-label={
                          armed
                            ? `Add ${armed.title} on ${dayLabel(d.day)}`
                            : `Drop an event on ${dayLabel(d.day)}`
                        }
                        onClick={() => drop(d.day)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          drop(d.day);
                        }}
                      >
                        {armed ? `Add ${armed.title}` : "drop here"}
                      </button>
                    )}
                  </div>
                </GlassPanel>
              </div>
            );
          })}
        </div>

        <aside className="ci__right" aria-label="To-dos needing attention">
          <GlassPanel className="ci__card">
            <h3 className="ci__h">To-dos</h3>
            <div className="ci__counts">
              <div className={attention.overdue.length > 0 ? "is-late" : undefined}>
                <b>
                  <CountNumber value={attention.overdue.length} />
                </b>
                Overdue
              </div>
              <div>
                <b>
                  <CountNumber value={attention.dueThisWeek.length} />
                </b>
                Due this week
              </div>
              <div>
                <b>
                  <CountNumber value={attention.stale.length} />
                </b>
                Stale
              </div>
            </div>
            <ul className="ci__tasks">
              {[...attention.overdue, ...attention.dueThisWeek, ...attention.stale]
                .slice(0, 5)
                .map((t) => (
                  <li key={t.id} className={attention.overdue.includes(t) ? "is-late" : undefined}>
                    {t.title}
                  </li>
                ))}
            </ul>
            {total === 0 ? (
              <span className="ci__pill">All clear</span>
            ) : (
              <button type="button" className="btn btn--quiet" onClick={onOpenTodo}>
                Open To-do
              </button>
            )}
          </GlassPanel>
        </aside>
      </div>

      <CheckRound />

      <div className="ci__finish">
        {saved && (
          <span className="ci__pill" role="status">
            Week saved
          </span>
        )}
        <button type="button" className="ci__cta" disabled={finishing} onClick={onFinish}>
          {w.checked_in ? "Save the week" : "Finish check-in"}
        </button>
      </div>
    </div>
  );
}

function Capsule({
  block,
  onRemove,
  removing = false,
}: {
  block: PlanBlock;
  onRemove?: () => void;
  removing?: boolean;
}) {
  return (
    <div className={`ci__cap ci__cap--${block.kind}`}>
      <span>
        {block.title}
        <small className="num">
          {" "}
          {block.start}
          {block.source === "added" ? `–${block.end}` : ""}
        </small>
      </span>
      {onRemove && (
        <button
          type="button"
          className="ci__x"
          aria-label={`Remove ${block.title} on ${dayLabel(block.day)}`}
          disabled={removing}
          onClick={onRemove}
        >
          ×
        </button>
      )}
    </div>
  );
}
