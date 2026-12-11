// Flight School's Study: this month's total, five weeks as bars, a quick log, the weekly
// target, and the open recommendations to send to to-dos. Logged minutes can't be
// deleted and earn XP, so a write goes once. Behind Flight School's lock.
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import {
  ApiError,
  getMode,
  getStudy,
  logStudy,
  sendRecommendation,
  setStudyTarget,
  type Mode,
  type StudyView,
} from "../../api";
import { CareerGate } from "../CareerGate";
import { Chip, GlassPanel, Skeleton } from "../../ui/Kit";
import "../flightPage.css";
import { replaceCached } from "../gateView";
import { visibleText } from "../log/visible";
import { CATEGORY_COLOURS, type Category } from "../web/colours";
import { isAlreadySent, minutesText, recChip, refreshAfterSendError } from "../web/panelRows";
import {
  afterStudyLog,
  afterStudySend,
  loggedChip,
  logFailure,
  mayLog,
  monthHeader,
  recRows,
  refreshAfterLogError,
  skillOptions,
  targetChip,
  TARGET_CHOICES,
  targetChoice,
  weekBars,
  type StudyRec,
} from "./studyView";
import "./study.css";

export function StudyApp() {
  return (
    <CareerGate>
      <Study />
    </CareerGate>
  );
}

function Study() {
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false });
  const study = useQuery({
    queryKey: ["career-study", mode.data],
    queryFn: getStudy,
    enabled: mode.data !== undefined,
    retry: false,
    // A finished month brings new skills and recommendations.
    refetchOnMount: "always",
  });

  const failed = mode.error ?? study.error;
  return (
    <div className="sw fs-page study">
      {mode.data === undefined || study.data === undefined ? (
        failed ? (
          <Problem message={failed.message} />
        ) : (
          <Skeleton lines={6} />
        )
      ) : (
        <>
          {study.error && <Problem message={study.error.message} />}
          <Sheet key={mode.data} view={study.data} mode={mode.data} />
        </>
      )}
    </div>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <span className="study__chip is-warn" role="alert">
      {message}
    </span>
  );
}

const failureText = (err: unknown) => (err instanceof ApiError ? err.message : "That didn't work.");

const MINUTES = [15, 30, 60] as const;
const CONFIRM_MS = 4000;

type Write =
  | { kind: "log"; minutes: (typeof MINUTES)[number]; skill: string | null }
  | { kind: "target"; minutes: number };

function Sheet({ view, mode }: { view: StudyView; mode: Mode }) {
  const client = useQueryClient();
  const key = ["career-study", mode];
  const writeKey = ["career-study-write", mode];

  const [skill, setSkill] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [logged, setLogged] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<StudyRec[]>([]);

  // The confirmation goes after a few seconds. An effect, so leaving the screen clears
  // the timer too, even when the reply arrives after leaving.
  useEffect(() => {
    if (logged === null) return;
    const timer = window.setTimeout(() => setLogged(null), CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [logged]);

  // One write at a time: each answer is the whole screen, so a late one could undo
  // another's. The ref is set at the click itself ("pending" reaches the screen a moment
  // later); the count also covers a write still going after leaving and coming back.
  const writing = useRef(false);
  const busy = useIsMutating({ mutationKey: writeKey }) > 0;

  const write = useMutation({
    mutationKey: writeKey,
    // Never sent again by itself, and never held to send later: the engine is on this
    // Mac, and a log that went out twice couldn't be taken back.
    networkMode: "always",
    retry: false,
    mutationFn: (w: Write) =>
      w.kind === "log" ? logStudy(w.minutes, w.skill, mode) : setStudyTarget(w.minutes, mode),
    onSuccess: async (reply, w) => {
      // A fetch already under way would bring back the old totals.
      await client.cancelQueries({ queryKey: key });
      replaceCached<StudyView>(client, key, reply);
      if (w.kind === "target") {
        setChoosing(false);
        return;
      }
      for (const queryKey of afterStudyLog(mode)) {
        void client.invalidateQueries({ queryKey });
      }
      setLogged(loggedChip(w.minutes, w.skill));
    },
    onError: (err, w) => {
      if (w.kind === "target") {
        setProblem(failureText(err));
        return;
      }
      // No status: a reply came back that couldn't be read.
      const status = err instanceof ApiError ? err.status : null;
      setProblem(logFailure(status, failureText(err)));
      if (status === null || refreshAfterLogError(status)) {
        void client.invalidateQueries({ queryKey: key });
      }
    },
    onSettled: () => {
      writing.current = false;
    },
  });

  const inFlight = () => writing.current || client.isMutating({ mutationKey: writeKey }) > 0;

  const lastLog = useRef<number | null>(null);
  function log(detail: number, minutes: (typeof MINUTES)[number]) {
    const now = performance.now();
    if (!mayLog({ detail, now, lastAcceptedAt: lastLog.current, busy: inFlight() })) return;
    lastLog.current = now;
    send({ kind: "log", minutes, skill: chosen === "" ? null : chosen });
  }

  function send(w: Write) {
    if (inFlight()) return;
    writing.current = true;
    setLogged(null);
    setProblem(null);
    write.mutate(w);
  }

  const options = skillOptions(view.skills);
  const chosen = options.some((o) => o.value === skill) ? skill : "";
  const rows = recRows(view.recommendations, sent);

  return (
    <>
      <GlassPanel className="fs-hero">
        <h1 className="kit-hero__title">Study</h1>
        <div className="fs-hero__mid">
          <b className="fs-big num">{monthHeader(view.month_minutes)}</b>
        </div>
        <div className="fs-chips">
          <Chip>{targetChip(view.target_minutes)}</Chip>
          <button
            type="button"
            className="study__chip study__tap"
            aria-expanded={choosing}
            onClick={() => setChoosing((on) => !on)}
          >
            Change
          </button>
        </div>
      </GlassPanel>
      {choosing && (
        <div className="study__line study__line--end" role="group" aria-label="Weekly target">
          {TARGET_CHOICES.map((minutes) => (
            <button
              key={minutes}
              type="button"
              className="study__chip study__tap"
              aria-pressed={view.target_minutes === minutes}
              disabled={busy}
              onClick={() => send({ kind: "target", minutes })}
            >
              {targetChoice(minutes)}
            </button>
          ))}
        </div>
      )}
      <GlassPanel className="study__chart">
      <ul className="study__weeks" aria-label="Minutes studied each week">
        {weekBars(view.weeks).map((bar) => (
          <li
            key={bar.start}
            className={bar.current ? "is-current" : ""}
            title={bar.title}
            aria-label={bar.title}
          >
            <span className="study__track" aria-hidden="true">
              <i style={{ height: `${bar.height}%` }} />
            </span>
            <span className="study__week" aria-hidden="true">
              {bar.label}
            </span>
          </li>
        ))}
      </ul>
      </GlassPanel>
      <GlassPanel className="study__line study__logrow">
        {MINUTES.map((minutes) => (
          <button
            key={minutes}
            type="button"
            className="study__chip study__tap"
            disabled={busy}
            onClick={(e) => log(e.detail, minutes)}
            // A held-down Enter would otherwise click again and again.
            onKeyDown={(e) => {
              if (e.repeat) e.preventDefault();
            }}
          >
            + {minutesText(minutes)}
          </button>
        ))}
        <label className="study__chip study__skill">
          Skill:
          <select value={chosen} onChange={(e) => setSkill(e.target.value)}>
            <option value="">No skill</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <span role="status">{logged && <span className="study__chip is-good">{logged}</span>}</span>
      </GlassPanel>
      {problem && <Problem message={problem} />}
      <span className="fs-h">Recommended</span>
      {rows.length === 0 ? (
        <p>
          <span className="study__chip">None open</span>
        </p>
      ) : (
        <ul className="study__recs" aria-label="Recommended">
          {rows.map((row) => (
            <RecRow
              key={row.rec.id}
              rec={row.rec}
              sent={row.sent}
              mode={mode}
              onSent={() =>
                setSent((list) => [...list.filter((r) => r.id !== row.rec.id), row.rec])
              }
              onProblem={setProblem}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function RecRow({
  rec,
  sent,
  mode,
  onSent,
  onProblem,
}: {
  rec: StudyRec;
  sent: boolean;
  mode: Mode;
  onSent: () => void;
  onProblem: (message: string | null) => void;
}) {
  const client = useQueryClient();
  // The row stays as "Sent", so the study list itself isn't fetched again here.
  const gone = () => {
    onSent();
    for (const queryKey of afterStudySend(mode)) {
      void client.invalidateQueries({ queryKey });
    }
  };
  const sending = useRef(false); // set at once: a second click can beat the redraw
  const send = useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: () => sendRecommendation(rec.id, mode),
    onSuccess: gone,
    onError: (err) => {
      if (!(err instanceof ApiError)) return onProblem(failureText(err));
      if (isAlreadySent(err.status, err.message)) return gone();
      onProblem(err.message);
      if (refreshAfterSendError(err.status, err.message)) {
        void client.invalidateQueries({ queryKey: ["career-study", mode] });
      }
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  const colour = CATEGORY_COLOURS[rec.category as Category];

  return (
    <li className="study__rec">
      <span className="study__chip">
        <i style={{ "--c": colour } as CSSProperties} aria-hidden="true" />
        {visibleText(rec.skill)}
      </span>
      <b>{visibleText(rec.title)}</b>
      <span className="study__chip">{visibleText(recChip(rec))}</span>
      <button
        type="button"
        className="study__send"
        disabled={sent || send.isPending}
        aria-label={sent ? undefined : `Send to to-dos: ${visibleText(rec.title)}`}
        onClick={() => {
          if (sending.current) return;
          sending.current = true;
          onProblem(null);
          send.mutate();
        }}
      >
        {sent ? "Sent" : "→ To-dos"}
      </button>
    </li>
  );
}
