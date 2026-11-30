// Flight School's Monthly log: write up last month (saved as you type), review the
// model's proposals one at a time, then the month's summary. Behind Flight School's lock.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import {
  analyseLog,
  getCareerLog,
  getCareerOverview,
  getMode,
  saveCareerDraft,
  type LogView,
} from "../../api";
import { CareerGate } from "../CareerGate";
import { dueText, monthName } from "../web/panelRows";
import { summaryChips } from "./logText";
import { ReviewView } from "./ReviewView";
import { createSaveQueue, type SaveQueue, type SaveState } from "./saveQueue";
import "./log.css";

const SAVE_AFTER_MS = 800;
const RULES = [
  "General level only",
  "No names",
  "No documents or IDs",
  "No meeting details",
  "Side work: no project names",
];

export function MonthlyLogApp() {
  return (
    <CareerGate>
      <MonthlyLog />
    </CareerGate>
  );
}

function MonthlyLog() {
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false });
  const log = useQuery({
    queryKey: ["career-log", mode.data],
    queryFn: getCareerLog,
    enabled: mode.data !== undefined,
    retry: false,
  });
  // Unsaved typing holds the write-up on screen, even if proposals have arrived
  // meanwhile, so nothing typed disappears.
  const [holding, setHolding] = useState(false);

  if (mode.data === undefined || log.data === undefined) {
    const failed = mode.error ?? log.error;
    return (
      <p className="log__note" role="status">
        {failed ? (failed instanceof Error ? failed.message : "Error.") : "Loading…"}
      </p>
    );
  }
  const view = log.data;
  const writing = view.status === null || view.status === "draft" || holding;

  return (
    <div className="log">
      {writing ? (
        <WriteUp
          key={`${mode.data}-${view.month}`}
          view={view}
          mode={mode.data}
          onHold={setHolding}
        />
      ) : view.status === "proposed" ? (
        <ReviewView key={`${mode.data}-${view.month}`} view={view} mode={mode.data} />
      ) : (
        <Done view={view} mode={mode.data} />
      )}
    </div>
  );
}

function WriteUp({
  view,
  mode,
  onHold,
}: {
  view: LogView;
  mode: string;
  onHold: (holding: boolean) => void;
}) {
  const client = useQueryClient();
  const key = ["career-log", mode];
  const [text, setText] = useState(view.draft);
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [ready, setReady] = useState(false);
  const [paste, setPaste] = useState<string | null>(null);
  const locked = (save.kind === "error" && save.locked) || view.status === "proposed";
  const done = view.status === "done";

  const queue = useRef<SaveQueue | null>(null);
  queue.current ??= createSaveQueue({
    delayMs: SAVE_AFTER_MS,
    onState: setSave,
    save: async (value) => {
      // A refetch already under way would bring back older text.
      await client.cancelQueries({ queryKey: key });
      await saveCareerDraft(view.month, value);
      client.setQueryData<LogView>(key, (v) =>
        v ? { ...v, draft: value, status: v.status ?? "draft" } : v,
      );
    },
  });

  // Hold the screen only while something typed isn't saved.
  useEffect(() => {
    onHold(queue.current!.dirty());
  }, [text, save, onHold]);

  // Another writer (the helper in Claude Code) changed the draft: show it, unless there's
  // unsaved typing here.
  useEffect(() => {
    if (!queue.current!.dirty()) setText(view.draft);
  }, [view.draft]);

  // Leaving the app saves anything still waiting.
  useEffect(() => {
    const q = queue.current!;
    return () => {
      void q.flush().finally(() => q.dispose());
      onHold(false);
    };
  }, [onHold]);

  function type(value: string) {
    setText(value);
    setReady(false);
    queue.current!.change(value);
  }

  async function pasteNotes() {
    try {
      const notes = await navigator.clipboard.readText();
      if (!notes.trim()) return;
      type(text.trim() ? `${text.trimEnd()}\n\n${notes}` : notes);
      setPaste(null);
    } catch {
      setPaste("Paste with ⌘V instead");
    }
  }

  const analyse = useMutation({
    mutationFn: analyseLog,
    onSuccess: (next) => {
      client.setQueryData(key, next);
      void client.invalidateQueries({ queryKey: ["career-badge"] });
    },
    onError: () => void client.invalidateQueries({ queryKey: key }),
  });

  async function finish() {
    if (!(await queue.current!.flush())) return;
    if (view.ai === "local") analyse.mutate();
    else setReady(true);
  }

  const length = [...text].length; // as the engine counts it
  const chip =
    save.kind === "saving"
      ? "Saving…"
      : save.kind === "error"
        ? `Not saved — ${save.locked ? "locked" : save.message}`
        : "Draft · saved";

  return (
    <>
      <header className="log__top">
        <h2>{monthName(view.month)} log</h2>
        <span className={`log__chip${save.kind === "error" ? " is-warn" : ""}`} role="status">
          {chip}
        </span>
      </header>
      <ul className="log__rules" aria-label="Rules for the write-up">
        {RULES.map((rule) => (
          <li key={rule} className="log__chip">
            {rule}
          </li>
        ))}
      </ul>
      <textarea
        className="log__text"
        aria-label={`What you did in ${monthName(view.month)}`}
        placeholder="Rough notes are fine."
        value={text}
        readOnly={locked || done}
        onChange={(e) => type(e.target.value)}
        onBlur={() => void queue.current!.flush()}
      />
      <footer className="log__foot">
        <span className={`log__count${length > view.draft_max ? " is-over" : ""}`}>
          {length.toLocaleString("en-US")} / {view.draft_max.toLocaleString("en-US")}
        </span>
        {paste && <span className="log__chip is-warn">{paste}</span>}
        {save.kind === "error" && save.locked && (
          <span className="log__chip is-warn">Copy anything you need first</span>
        )}
        <span className="log__spacer" />
        {locked ? (
          <button
            type="button"
            className="log__btn is-primary"
            onClick={() => {
              queue.current!.abandon();
              onHold(false);
              void client.invalidateQueries({ queryKey: key });
            }}
          >
            Review proposals
          </button>
        ) : (
          <>
            {typeof navigator.clipboard?.readText === "function" && (
              <button type="button" className="log__btn" onClick={() => void pasteNotes()}>
                Paste iPad notes
              </button>
            )}
            {ready ? (
              <span className="log__chip is-good">Run /flight-log in Claude Code</span>
            ) : (
              <button
                type="button"
                className="log__btn is-primary"
                disabled={!text.trim() || analyse.isPending}
                onClick={() => void finish()}
              >
                {view.ai === "local"
                  ? analyse.isPending
                    ? "Analysing…"
                    : "Analyse"
                  : "Ready for analysis"}
              </button>
            )}
          </>
        )}
      </footer>
      {analyse.isError && (
        <p className="log__error" role="alert">
          {analyse.error.message}
        </p>
      )}
    </>
  );
}

function Done({ view, mode }: { view: LogView; mode: string }) {
  const overview = useQuery({
    queryKey: ["career-overview", mode],
    queryFn: getCareerOverview,
    retry: false,
  });
  const due = overview.data?.next_log_due;
  const next = due ? dueText(due, new Date()) : null;
  return (
    <div className="log__done">
      <h2>{monthName(view.month)} log · done</h2>
      {view.summary && (
        <ul className="log__summary" aria-label="This month">
          {summaryChips(view.summary).map((chip) => (
            <li key={chip} className="log__chip">
              {chip}
            </li>
          ))}
        </ul>
      )}
      {next && (
        <span className="log__chip">
          {next === "Due now" ? "Next log is due now" : `Next log opens ${next}`}
        </span>
      )}
    </div>
  );
}
