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
import { Chip, GlassPanel, Skeleton } from "../../ui/Kit";
import "../flightPage.css";
import { visibleText } from "../log/visible";
import {
  bulletPreview,
  columnLabel,
  columns,
  emptyChips,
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
    <div className="sw fs-page arch">
      {mode.data === undefined || archive.data === undefined ? (
        failed ? (
          <Problem message={failed.message} />
        ) : (
          <Skeleton lines={6} />
        )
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

function Ring({ months, target }: { months: number | null; target: number }) {
  const share = months === null || target <= 0 ? 0 : Math.min(1, months / target);
  return (
    <GlassPanel className="arch__ringbox">
      <span className="fs-h">Experience record</span>
      <div className="arch__ring" style={{ ["--p" as string]: Math.round(share * 100) }}>
        <div>
          <b className="num">{months === null ? "–" : months}</b>
          <small>of {target} months</small>
        </div>
      </div>
      <Chip>your estimate</Chip>
    </GlassPanel>
  );
}

function Timeline({ view, mode }: { view: ArchiveView; mode: Mode }) {
  const [selected, setSelected] = useState<string | null>(null);
  const picked = pickMonth(view, selected);
  const month = view.months.find((m) => m.month === picked);

  if (!month) {
    return (
      <>
        <GlassPanel className="fs-hero">
          <h1 className="kit-hero__title">Archive</h1>
          <div className="fs-chips">
            {emptyChips(view.experience).map((chip) => (
              <Chip key={chip}>{chip}</Chip>
            ))}
          </div>
        </GlassPanel>
      </>
    );
  }

  return (
    <>
      <GlassPanel className="fs-hero">
        <h1 className="kit-hero__title">Archive</h1>
        <div className="fs-hero__mid">
          <span className="fs-sub">{headerText(view.months.length)}</span>
        </div>
        <div className="fs-chips">
          <Chip>
            <i className="arch__key is-ready" aria-hidden="true" />
            Competencies ready
          </Chip>
          <Chip>
            <i className="arch__key is-levels" aria-hidden="true" />
            Levels gained
          </Chip>
        </div>
      </GlassPanel>
      <div className="arch__top">
        <GlassPanel className="arch__chart">
          <span className="fs-h">Growth by month</span>
          <div className="arch__track">
            {columns(view.months).map((column, i) => {
              const m = view.months[i]!;
              return (
                <button
                  key={column.month}
                  type="button"
                  className={`arch__col${column.month === view.latest ? " is-latest" : ""}`}
                  aria-label={columnLabel(m)}
                  aria-pressed={column.month === month.month}
                  onClick={() => setSelected(column.month)}
                >
                  <b className="num">{m.ready}</b>
                  <span className="arch__levels" style={{ height: column.levelsPx }} />
                  <span className="arch__ready" style={{ height: column.readyPx }} />
                  <span className="arch__month">{column.label}</span>
                </button>
              );
            })}
          </div>
        </GlassPanel>
        <Ring months={view.experience.months} target={view.experience.target} />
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
    <GlassPanel className="arch__month-box">
      <div className="fs-chips">
        <span className="fs-h" style={{ margin: 0 }}>
          {monthTitle(month.month)}
        </span>
        <span className="fs-spacer" />
        {monthChips(month).map((chip) => (
          <Chip key={chip} tone={chip.endsWith(" ready") ? "good" : "default"}>
            {visibleText(chip)}
          </Chip>
        ))}
      </div>
      {detail.error && <Problem message={detail.error.message} />}
      {detail.data === undefined && !detail.error && <Skeleton lines={3} />}
      {texts.length > 0 && (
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
      )}
      {preview.more > 0 && (
        <button type="button" className="sw-link" onClick={() => setAll(true)}>
          + {preview.more} more ▾
        </button>
      )}
    </GlassPanel>
  );
}
