// Reviewing a month's proposals one card at a time (keys A, E, R). Nothing can be
// decided without its card on screen, and there's no accept-all.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { BELT_EVENTS_KEY } from "../../belt/traffic/useBeltEvents";
import { ApiError, decideProposal, type LogProposal, type LogView, type Mode } from "../../api";
import { replaceCached } from "../gateView";
import { monthName } from "../web/panelRows";
import { keyAction } from "./keys";
import { afterDecision } from "./logText";
import { ProposalCard } from "./ProposalCard";
import { canEdit, progressRows } from "./proposalView";

type Action = "accept" | "edit" | "reject";

export function ReviewView({ view, mode }: { view: LogView; mode: Mode }) {
  const card = view.pending[0];
  const { accepted, edited, rejected } = view.decided;
  const decided = accepted + edited + rejected;
  const total = progressRows(view.counts).reduce((sum, row) => sum + row.total, 0);

  return (
    <>
      <header className="log__top">
        <h2>{monthName(view.month)}</h2>
        {card && (
          <span className="log__chip">
            {decided + 1} of {total}
          </span>
        )}
        <span className="log__chip is-good">{accepted} accepted</span>
        {edited > 0 && <span className="log__chip">{edited} edited</span>}
      </header>
      <div
        className="log__bar"
        role="progressbar"
        aria-label="Reviewed"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={decided}
      >
        <i style={{ width: `${total ? (decided / total) * 100 : 0}%` }} />
      </div>
      <ul className="log__kinds">
        {progressRows(view.counts)
          .filter((row) => row.total > 0)
          .map((row) => (
            <li
              key={row.label}
              className={`log__chip${row.decided === row.total ? " is-dim" : ""}`}
            >
              {row.label} {row.decided}/{row.total}
            </li>
          ))}
      </ul>
      <div className="log__stack">
        <span className="log__ghost log__ghost--back" aria-hidden="true" />
        <span className="log__ghost" aria-hidden="true" />
        {card && <Deciding key={card.id} proposal={card} view={view} mode={mode} />}
      </div>
    </>
  );
}

/** One card and its decision; rebuilt for each proposal. */
function Deciding({ proposal, view, mode }: { proposal: LogProposal; view: LogView; mode: Mode }) {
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
