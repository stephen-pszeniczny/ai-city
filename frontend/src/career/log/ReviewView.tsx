// Reviewing a month's proposals one card at a time (keys A, E, R). Nothing can be
// decided without its card on screen, and there's no accept-all.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { BELT_EVENTS_KEY } from "../../belt/traffic/useBeltEvents";
import { addOwnPoint, ApiError, decideProposal, type LogProposal, type LogView, type Mode } from "../../api";
import { replaceCached } from "../gateView";
import { Stepper } from "../Stepper";
import { pointsChecked } from "../flightKit";
import { CapsuleBar, GlassPanel } from "../../ui/Kit";
import { CountNumber, useUndoToast } from "../../ui/KitMotion";
import { visibleText } from "./visible";
import { monthName } from "../web/panelRows";
import { keyAction } from "./keys";
import { afterDecision } from "./logText";
import { ProposalCard } from "./ProposalCard";
import { canEdit, progressRows, proposalView } from "./proposalView";

type Action = "accept" | "edit" | "reject";

export function ReviewView({ view, mode }: { view: LogView; mode: Mode }) {
  const client = useQueryClient();
  const undo = useUndoToast();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const card = view.pending[0];
  const { done, total } = pointsChecked(view);

  const add = useMutation({
    networkMode: "always",
    mutationFn: () => addOwnPoint(view.month, text.trim(), mode),
    onSuccess: (next) => {
      replaceCached(client, ["career-log", mode], next);
      setText("");
      setAdding(false);
      setAddError(null);
      // Undo takes the point back by rejecting it (a decided point stays on record).
      const mine = next.pending.filter((p) => p.own).sort((a, b) => b.id - a.id)[0];
      if (mine) {
        undo.show("Your point was added", () => {
          decideProposal(mine.id, "reject", mode)
            .then((after) => replaceCached(client, ["career-log", mode], after))
            .catch((err: Error) => setAddError(err.message));
        });
      }
    },
    onError: (err: Error) => setAddError(err.message),
  });

  return (
    <>
      {undo.node}
      <GlassPanel className="fs-hero">
        <h1 className="kit-hero__title">Review</h1>
        <div className="fs-hero__mid">
          <span className="fs-sub">
            <b className="fs-big num">
              <CountNumber value={done} /> of {total}
            </b>{" "}
            points checked · {monthName(view.month)}
          </span>
          <CapsuleBar value={total ? done / total : 0} label="Points checked" />
        </div>
        <Stepper status="proposed" />
      </GlassPanel>
      <div className="log__rev">
        <GlassPanel className="log__pts">
          <span className="fs-h">Still to check</span>
          {view.pending.map((p, i) => {
            const words = proposalView(p);
            return (
              <div
                key={p.id}
                className={`log__pt${i === 0 ? " is-open" : ""}${p.own ? " is-own" : ""}`}
              >
                <span aria-hidden="true">{i === 0 ? "●" : "○"}</span>
                <div>
                  <small>{p.own ? `${words.kind} · yours` : words.kind}</small>
                  {visibleText(words.headline)}
                </div>
              </div>
            );
          })}
          <ul className="log__kinds" aria-label="Decided so far">
            {progressRows(view.counts)
              .filter((row) => row.total > 0)
              .map((row) => (
                <li
                  key={row.label}
                  className={`log__chip${row.decided === row.total ? " is-good" : ""}`}
                >
                  {row.label} {row.decided}/{row.total}
                </li>
              ))}
          </ul>
        </GlassPanel>
        <div className="log__stack">
          {card && (
            <Deciding
              key={card.id}
              proposal={card}
              view={view}
              mode={mode}
            />
          )}
          <div className="log__addown">
            {adding ? (
              <form
                className="log__form"
                style={{ flex: 1 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (text.trim()) add.mutate();
                }}
              >
                <input
                  aria-label="Your own point"
                  placeholder="What you did, in your own words"
                  maxLength={300}
                  value={text}
                  autoFocus
                  onChange={(e) => setText(e.target.value)}
                />
                <div className="log__acts">
                  <button type="submit" className="log__btn is-primary" disabled={!text.trim() || add.isPending}>
                    Add point
                  </button>
                  <button type="button" className="log__btn" onClick={() => setAdding(false)}>
                    Cancel
                  </button>
                </div>
                {addError && (
                  <p className="log__error" role="alert">
                    {addError}
                  </p>
                )}
              </form>
            ) : (
              <>
                <span className="log__chip">Notes don't say it all?</span>
                <button type="button" className="log__btn" onClick={() => setAdding(true)}>
                  + Add my own point
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/** One card and its decision; rebuilt for each proposal. */
function Deciding({
  proposal,
  view,
  mode,
}: {
  proposal: LogProposal;
  view: LogView;
  mode: Mode;
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);

  const decide = useMutation({
    // The engine is on this Mac: never held to send later.
    networkMode: "always",
    mutationFn: ({ action, payload }: { action: Action; payload?: Record<string, unknown> }) =>
      decideProposal(proposal.id, action, mode, payload),
    onSuccess: (next) => {
      replaceCached(client, ["career-log", mode], next);
      // A finished month ticks its to-do, changes the web and the badge.
      for (const queryKey of [
        ["career-web", mode],
        ["career-overview", mode],
        ["career-badge"],
        ["tasks", "open"],
        ["notifications"],
        // An approved resume change flies a data rocket: look for it now, not in half a minute.
        [BELT_EVENTS_KEY],
      ]) {
        void client.invalidateQueries({ queryKey });
      }
    },
    onError: (err) => {
      if (err instanceof ApiError && afterDecision(err.status, err.message) === "refresh") {
        void client.invalidateQueries({ queryKey: ["career-log", mode] });
      }
    },
  });
  const busy = decide.isPending || decide.isSuccess;

  function act(action: Action) {
    if (busy) return;
    if (action === "edit") {
      if (canEdit(proposal)) setEditing(true);
      return;
    }
    decide.mutate({ action });
  }

  // Keys work only on a card that's showing, not while editing or saving.
  useEffect(() => {
    if (editing || busy) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const action = keyAction({
        key: e.key,
        target: {
          tagName: target?.tagName ?? "",
          isContentEditable: target?.isContentEditable ?? false,
        },
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        repeat: e.repeat,
      });
      if (!action) return;
      e.preventDefault();
      act(action);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // While editing, Escape cancels the edit rather than going Back.
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat) return;
      e.preventDefault();
      setEditing(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [editing]);

  return (
    <ProposalCard
      proposal={proposal}
      limits={view.limits}
      editing={editing}
      busy={busy}
      error={decide.isError ? decide.error.message : null}
      onAct={act}
      onCancel={() => setEditing(false)}
      onSaveEdit={(payload) => decide.mutate({ action: "edit", payload })}
    />
  );
}
