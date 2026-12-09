// The Daily plan's block pieces: one block row (time, name, gym Done/Skipped, Edit, Remove)
// and the "+ Add block" form. Shared by the day page's side column.
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import {
  addPlanBlock,
  editPlanBlock,
  removePlanBlock,
  setGym,
  type GymStatus,
  type PlanBlock,
} from "../api";
import { BlockForm } from "./BlockForm";
import { canMarkGym, isPast } from "./week";

export function BlockRow({
  block,
  today,
  overlaps,
  onDone,
  onError,
}: {
  block: PlanBlock;
  today: string;
  overlaps: boolean;
  onDone: () => void;
  onError: (err: Error) => void;
}) {
  const [editing, setEditing] = useState(false);
  const gym = useMutation({
    mutationFn: (status: GymStatus) => setGym(block.id, status),
    onSuccess: onDone,
    onError,
  });
  const remove = useMutation({
    mutationFn: () => removePlanBlock(block.id),
    onSuccess: onDone,
    onError,
  });

  if (editing)
    return (
      <li className="plan__block">
        <BlockForm
          initial={block}
          submitLabel="Save"
          onCancel={() => setEditing(false)}
          onSubmit={(fields) => editPlanBlock(block.id, fields)}
          onDone={() => {
            setEditing(false);
            onDone();
          }}
          onError={onError}
        />
      </li>
    );

  const past = isPast(block.day, today);
  const mark = (status: GymStatus) => gym.mutate(block.status === status ? "planned" : status);
  return (
    <li className={`plan__block plan__block--${block.kind}`}>
      <span className="plan__time">
        {block.start}–{block.end}
      </span>
      <span className="plan__name">{block.title}</span>
      {block.source === "added" && <span className="plan__tag">added</span>}
      {overlaps && <span className="plan__tag plan__tag--warn">overlaps</span>}
      <span className="plan__actions">
        {block.kind === "gym" && canMarkGym(block.day, today) && (
          <>
            <button
              type="button"
              className={`btn btn--quiet${block.status === "done" ? " is-on" : ""}`}
              aria-pressed={block.status === "done"}
              disabled={gym.isPending}
              onClick={() => mark("done")}
            >
              Done
            </button>
            <button
              type="button"
              className={`btn btn--quiet${block.status === "skipped" ? " is-on" : ""}`}
              aria-pressed={block.status === "skipped"}
              disabled={gym.isPending}
              onClick={() => mark("skipped")}
            >
              Skipped
            </button>
          </>
        )}
        {block.kind === "gym" && !canMarkGym(block.day, today) && block.status !== "planned" && (
          <span className="plan__tag">{block.status}</span>
        )}
        {!past && (
          <>
            <button type="button" className="btn btn--quiet" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button
              type="button"
              className="btn btn--quiet btn--danger"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Remove
            </button>
          </>
        )}
      </span>
    </li>
  );
}

export function AddBlock({
  weekStart,
  day,
  onDone,
  onError,
}: {
  weekStart: string;
  day: string;
  onDone: () => void;
  onError: (err: Error) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className="btn btn--quiet plan__add" onClick={() => setOpen(true)}>
        + Add block
      </button>
    );
  return (
    <BlockForm
      key={day}
      initial={{ title: "", kind: "event", start: "19:00", end: "20:00" }}
      submitLabel="Add"
      onCancel={() => setOpen(false)}
      onSubmit={(fields) => addPlanBlock({ week_start: weekStart, day, ...fields })}
      onDone={() => {
        setOpen(false);
        onDone();
      }}
      onError={onError}
    />
  );
}
