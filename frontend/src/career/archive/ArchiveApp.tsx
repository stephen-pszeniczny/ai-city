// Flight School's Archive: the growth timeline, a column per finished month (blue is
// competencies ready, green on top is levels gained). Clicking one shows its chips and
// log bullets. Read only. Behind Flight School's lock.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import {
  getArchive,
  getArchiveMonth,
  getMode,
  type ArchiveMonthSummary,
  type ArchiveView,
  type Mode,
} from "../../api";
import { CareerGate } from "../CareerGate";
import { visibleText } from "../log/visible";
import {
  bulletPreview,
  columnLabel,
  columns,
  emptyChips,
  experienceChip,
  headerText,
  monthChips,
  monthTitle,
  pickMonth,
} from "./archiveView";
import "./archive.css";

export function ArchiveApp() {
  return (
    <CareerGate>
      <Archive />
    </CareerGate>
  );
}

function Archive() {
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false });
  const archive = useQuery({
    queryKey: ["career-archive", mode.data],
    queryFn: getArchive,
    enabled: mode.data !== undefined,
    retry: false,
    // A month finished or a competency marked ready elsewhere changes this.
    refetchOnMount: "always",
  });

  const failed = mode.error ?? archive.error;
  return (
    <div className="arch">
      {mode.data === undefined || archive.data === undefined ? (
        <p className="arch__note" role="status">
          {failed ? failed.message : "Loading…"}
        </p>
      ) : (
        <>
          {archive.error && <Problem message={archive.error.message} />}
          <Timeline key={mode.data} view={archive.data} mode={mode.data} />
        </>
      )}
    </div>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <span className="arch__chip is-warn" role="alert">
      {message}
    </span>
  );
}

function Timeline({ view, mode }: { view: ArchiveView; mode: Mode }) {
  const [selected, setSelected] = useState<string | null>(null);
  const picked = pickMonth(view, selected);
  const month = view.months.find((m) => m.month === picked);
  const experience = experienceChip(view.experience);

  // With many months the timeline scrolls sideways: open with the picked one in view.
  const track = useRef<HTMLDivElement>(null);
  // Only the timeline is scrolled (scrollIntoView could also move the boxes around it).
  useEffect(() => {
    const box = track.current;
    const column = box?.querySelector('[aria-pressed="true"]');
    if (!box || !column) return;
    const past = column.getBoundingClientRect().right - box.getBoundingClientRect().right;
    if (past > 0) box.scrollLeft += past + 8; // and its outline
  }, [view.latest]);

  if (!month) {
    return (
      <p className="arch__chips">
        {emptyChips(view.experience).map((chip) => (
          <span key={chip} className="arch__chip">
            {chip}
          </span>
        ))}
      </p>
    );
  }

  return (
    <>
      <header className="arch__top">
        <h2>{headerText(view.months.length)}</h2>
        <span className="arch__chip">
          <i className="arch__key is-ready" aria-hidden="true" />
          Competencies ready
        </span>
        <span className="arch__chip">
          <i className="arch__key is-levels" aria-hidden="true" />
          Levels gained
        </span>
        {experience && <span className="arch__chip">{experience}</span>}
      </header>
      <div className="arch__card">
        <div className="arch__track" ref={track}>
          {columns(view.months).map((column, i) => (
            <button
              key={column.month}
              type="button"
              className={`arch__col${column.month === view.latest ? " is-latest" : ""}`}
              aria-label={columnLabel(view.months[i]!)}
              aria-pressed={column.month === month.month}
              onClick={() => setSelected(column.month)}
            >
              <span className="arch__levels" style={{ height: column.levelsPx }} />
              <span className="arch__ready" style={{ height: column.readyPx }} />
              <span className="arch__month">{column.label}</span>
            </button>
          ))}
        </div>
      </div>
      <Month key={month.month} month={month} mode={mode} />
    </>
  );
}

/** The open month. Its chips come with the list; only its bullets are fetched. */
function Month({ month, mode }: { month: ArchiveMonthSummary; mode: Mode }) {
  const detail = useQuery({
    queryKey: ["career-archive-month", month.month, mode],
    queryFn: () => getArchiveMonth(month.month),
    retry: false,
    refetchOnMount: "always",
  });
  const [all, setAll] = useState(false);
  // "+ N more" goes away once clicked: keyboard focus moves to the list.
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (all) list.current?.focus({ preventScroll: true });
  }, [all]);
  const texts = detail.data?.bullet_texts ?? [];
  const preview = bulletPreview(texts, all ? texts.length : undefined);

  return (
    <>
      <p className="arch__chips">
        <span className="arch__chip">{monthTitle(month.month)}</span>
        {monthChips(month).map((chip) => (
          <span key={chip} className={`arch__chip${chip.endsWith(" ready") ? " is-good" : ""}`}>
            {visibleText(chip)}
          </span>
        ))}
      </p>
      {detail.error && <Problem message={detail.error.message} />}
      {detail.data === undefined && !detail.error && (
        <p className="arch__note" role="status">
          Loading…
        </p>
      )}
      {texts.length > 0 && (
        <div className="arch__card">
          <ul
            className="arch__bullets"
            aria-label={`${monthTitle(month.month)} log bullets`}
            ref={list}
            tabIndex={-1}
          >
            {preview.shown.map((text, i) => (
              <li key={i}>{visibleText(text)}</li>
            ))}
          </ul>
          {preview.more > 0 && (
            <button type="button" className="arch__more" onClick={() => setAll(true)}>
              + {preview.more} more
            </button>
          )}
        </div>
      )}
    </>
  );
}
