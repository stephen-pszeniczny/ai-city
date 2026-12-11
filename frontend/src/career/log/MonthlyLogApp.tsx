// Flight School's Monthly log: write up last month (saved as you type), review the
// model's proposals one at a time, then the month's summary. Behind Flight School's lock.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import {
  analyseLog,
  getCareerLog,
  getArchiveMonth,
  getCareerOverview,
  getMode,
  saveCareerDraft,
  type LogView,
  type Mode,
} from "../../api";
import { setDirty as setLeaveDirty } from "../../leaveGuard";
import { CareerGate } from "../CareerGate";
import { replaceCached } from "../gateView";
import { dueText, minutesText, monthName } from "../web/panelRows";
import { bulletPreview } from "../archive/archiveView";
import { useOpenApp } from "../../desktop/DesktopContext";
import { Chip, GlassPanel, Skeleton, Tile } from "../../ui/Kit";
import { CountNumber } from "../../ui/KitMotion";
import { visibleText } from "./visible";
import { Stepper } from "../Stepper";
import "../flightPage.css";
import { ReviewView } from "./ReviewView";
import {
  createSaveQueue,
  flushOnLeave,
  isMonthChanged,
  type SaveQueue,
  type SaveState,
  type Shown,
  shownView,
  warnOnLeave,
} from "./saveQueue";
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
  // meanwhile, so nothing typed disappears (except on a mode change, which drops it).
  const [holding, setHolding] = useState(false);
  const held = useRef<Shown<LogView> | undefined>(undefined);

  if (mode.data === undefined || log.data === undefined) {
    const failed = mode.error ?? log.error;
    return failed ? (
      <p className="log__error" role="alert">
        {failed instanceof Error ? failed.message : "Error."}
      </p>
    ) : (
      <Skeleton lines={6} />
    );
  }
  // Held typing also keeps its own month on screen if the log moves to another.
  held.current = shownView(held.current, { mode: mode.data, view: log.data }, holding);
  const { view } = held.current;
  const writing = view.status === null || view.status === "draft" || holding;

  return (
    <div className="sw fs-page log">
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
  mode: Mode;
  onHold: (holding: boolean) => void;
}) {
  const client = useQueryClient();
  const key = ["career-log", mode];
  const [text, setText] = useState(view.draft);
  const [save, setSave] = useState<SaveState>({ kind: "saved" });
  const [ready, setReady] = useState(false);
  const [paste, setPaste] = useState<string | null>(null);
  const monthChanged = isMonthChanged(save);
  const locked = (save.kind === "error" && save.locked) || view.status === "proposed";
  const done = view.status === "done";

  const queue = useRef<SaveQueue | null>(null);
  queue.current ??= createSaveQueue({
    delayMs: SAVE_AFTER_MS,
    onState: setSave,
    save: async (value) => {
      // A refetch already under way would bring back older text.
      await client.cancelQueries({ queryKey: key });
      await saveCareerDraft(view.month, value, mode);
      client.setQueryData<LogView>(key, (v) =>
        v?.month === view.month ? { ...v, draft: value, status: v.status ?? "draft" } : v,
      );
    },
  });

  // Hold the screen only while something typed isn't saved.
  useEffect(() => {
    onHold(queue.current!.dirty());
  }, [text, save, onHold]);

  // A failed save's text is unsaved: every way out asks first (leaveGuard.ts), except a
  // mode change.
  const warn = useRef(false);
  useEffect(() => {
    warn.current = warnOnLeave(save, queue.current!.dirty(), warn.current);
    setLeaveDirty(warn.current);
  }, [text, save]);
  useEffect(() => () => setLeaveDirty(false), []);

  // Another writer (the helper in Claude Code) changed the draft: show it, unless there's
  // unsaved typing here.
  useEffect(() => {
    if (!queue.current!.dirty()) setText(view.draft);
  }, [view.draft]);

  // Leaving the app saves anything still waiting. Leaving because the mode changed drops
  // it instead.
  useEffect(() => {
    const q = queue.current!;
    return () => {
      if (flushOnLeave(mode, client.getQueryData<Mode>(["mode"]))) {
        void q.flush().finally(() => q.dispose());
      } else {
        q.stop();
      }
      onHold(false);
    };
  }, [client, mode, onHold]);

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
    // Never held to send later: it names no mode, so it must go now or fail.
    networkMode: "always",
    mutationFn: analyseLog,
    onSuccess: (next) => {
      replaceCached(client, key, next);
      void client.invalidateQueries({ queryKey: ["career-badge"] });
    },
    onError: () => void client.invalidateQueries({ queryKey: key }),
  });

  /** Give up on text that can't be saved, and show what the engine has now. */
  function moveOn() {
    queue.current!.abandon();
    warn.current = false;
    setLeaveDirty(false);
    onHold(false);
    void client.invalidateQueries({ queryKey: key });
  }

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
        ? `Not saved — ${save.locked ? "locked" : monthChanged ? "the month changed" : save.message}`
        : "Draft · saved";

  return (
    <>
      <GlassPanel className="fs-hero">
        <h1 className="kit-hero__title">{monthName(view.month)} log</h1>
        <div className="fs-hero__mid">
          <span className="fs-sub">Dump the month: your own notes, rough is fine.</span>
        </div>
        <Stepper status={view.status} />
      </GlassPanel>
      <div className="log__cols">
        <GlassPanel className="log__paper">
          <div className="log__tools">
            {!locked &&
              !monthChanged &&
              !analyse.isPending &&
              typeof navigator.clipboard?.readText === "function" && (
                <button type="button" className="log__btn" onClick={() => void pasteNotes()}>
                  ⎘ Paste iPad notes
                </button>
              )}
            <span className={`log__chip${save.kind === "error" ? " is-warn" : " is-good"}`} role="status">
              {chip}
            </span>
            <span className="log__spacer" />
            <span className={`log__chip${length > view.draft_max ? " is-warn" : ""}`}>
              {length.toLocaleString("en-US")} / {view.draft_max.toLocaleString("en-US")}
            </span>
          </div>
          <textarea
            className="log__text"
            aria-label={`What you did in ${monthName(view.month)}`}
            placeholder="Rough notes are fine."
            value={text}
            readOnly={locked || done || monthChanged || analyse.isPending}
            onChange={(e) => type(e.target.value)}
            onBlur={() => void queue.current!.flush()}
          />
        </GlassPanel>
        <div className="log__side">
          <Tile label="Keep it general">
            <ul className="log__rules" aria-label="Rules for the write-up">
              {RULES.map((rule) => (
                <li key={rule} className="log__rule">
                  <b>✓</b>
                  {rule}
                </li>
              ))}
            </ul>
          </Tile>
        </div>
      </div>
      <footer className="log__foot">
        {paste && <span className="log__chip is-warn">{paste}</span>}
        {((save.kind === "error" && save.locked) || monthChanged) && (
          <span className="log__chip is-warn">Copy anything you need first</span>
        )}
        <span className="log__spacer" />
        {monthChanged ? (
          <button type="button" className="log__btn is-primary" onClick={moveOn}>
            Show the new month
          </button>
        ) : locked ? (
          <button type="button" className="log__btn is-primary" onClick={moveOn}>
            Review proposals
          </button>
        ) : (
          <>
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
  const openApp = useOpenApp();
  const overview = useQuery({
    queryKey: ["career-overview", mode],
    queryFn: getCareerOverview,
    retry: false,
  });
  const month = useQuery({
    queryKey: ["career-archive-month", mode, view.month],
    queryFn: () => getArchiveMonth(view.month),
    retry: false,
  });
  const due = overview.data?.next_log_due;
  const next = due ? dueText(due, new Date()) : null;
  const s = view.summary;
  const lines = month.data ? bulletPreview(month.data.bullet_texts) : null;
  return (
    <div className="log__done">
      <GlassPanel className="fs-hero">
        <h1 className="kit-hero__title">{monthName(view.month)} log</h1>
        <div className="fs-hero__mid">
          <span className="fs-sub">Finished · saved to the Archive</span>
        </div>
        <Stepper status="done" />
      </GlassPanel>
      {s && (
        <div className="log__stats" aria-label="This month">
          <Tile label="Competencies ready" value={<CountNumber value={s.competencies_new} format={(n) => `+${Math.round(n)}`} />} />
          <Tile label="Skill levels up" value={<CountNumber value={s.level_changes.length} />} />
          <Tile label="Bullets" value={<CountNumber value={s.bullets} />} />
          <Tile label="Study" value={minutesText(s.study_minutes)} />
        </div>
      )}
      {lines && lines.shown.length > 0 && (
        <GlassPanel className="log__lines">
          <span className="fs-h">Highlights</span>
          {lines.shown.map((text, i) => (
            <div key={i} className="log__line">
              {visibleText(text)}
            </div>
          ))}
          {lines.more > 0 && (
            <button type="button" className="sw-link" onClick={() => openApp("archive")}>
              + {lines.more} more in the Archive →
            </button>
          )}
        </GlassPanel>
      )}
      <div className="fs-chips">
        {next && (
          <Chip>{next === "Due now" ? "Next log is due now" : `Next log opens ${next}`}</Chip>
        )}
        {s?.resume_label && <Chip>Resume {s.resume_label}</Chip>}
      </div>
    </div>
  );
}
