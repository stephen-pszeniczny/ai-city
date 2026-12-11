// Flight School's Resume: the version, a card per section that opens to its lines (when and
// where each came from), what changed in this version, the platforms still on another
// version, and the Word export. Only the
// lines in an open section and the changed lines show resume text; the name and contact
// details never come here. Behind Flight School's lock.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import {
  ApiError,
  exportResume,
  getMode,
  getResume,
  hasCareerKey,
  type Mode,
  type ResumeView,
} from "../../api";
import { CareerGate } from "../CareerGate";
import { Chip, GlassPanel, Skeleton } from "../../ui/Kit";
import { addedChip, sourceChip } from "../flightKit";
import { visibleText } from "../log/visible";
import "../flightPage.css";
import {
  changedTitle,
  changeLine,
  headerText,
  mayStillSave,
  platformChips,
  sectionChips,
  sectionTitle,
  versionsChip,
} from "./resumeView";
import "./resume.css";

export function ResumeApp() {
  return (
    <CareerGate>
      <Resume />
    </CareerGate>
  );
}

function Resume() {
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false });
  const resume = useQuery({
    queryKey: ["career-resume", mode.data],
    queryFn: getResume,
    enabled: mode.data !== undefined,
    retry: false,
    // A finished month or a platform's new resume label changes this.
    refetchOnMount: "always",
  });

  const failed = mode.error ?? resume.error;
  return (
    <div className="sw fs-page resume">
      {mode.data === undefined || resume.data === undefined ? (
        failed ? (
          <Problem message={failed.message} />
        ) : (
          <Skeleton lines={6} />
        )
      ) : (
        <>
          {resume.error && <Problem message={resume.error.message} />}
          <Sheet key={mode.data} view={resume.data} mode={mode.data} />
        </>
      )}
    </div>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <span className="resume__chip is-warn" role="alert">
      {message}
    </span>
  );
}

function Sheet({ view, mode }: { view: ResumeView; mode: Mode }) {
  const versions = versionsChip(view.versions);
  const changed = changedTitle(view);
  const platforms = platformChips(view.platforms_to_update);
  const download = useExport(mode);
  const [open, setOpen] = useState<number | null>(null);

  return (
    <>
      <GlassPanel className="fs-hero">
        <h1 className="kit-hero__title">Resume</h1>
        <div className="fs-hero__mid">
          <span className="fs-sub">{headerText(view)}</span>
        </div>
        <div className="fs-chips">
          {versions && <Chip>{versions}</Chip>}
          {!view.imported && <Chip tone="warn">Import your resume first</Chip>}
          <button
            type="button"
            className="fs-primary"
            disabled={!view.imported || download.busy}
            onClick={() => void download.start()}
          >
            {download.busy ? "Exporting…" : "Export Word file"}
          </button>
        </div>
      </GlassPanel>
      {download.problem && <Problem message={download.problem} />}
      {view.sections.length > 0 && (
        <ul className="resume__sections" aria-label="Sections">
          {view.sections.map((section, i) => {
            const isOpen = open === i;
            const chips = sectionChips(section);
            return (
              <li key={i}>
                <GlassPanel className={`resume__section${isOpen ? " is-open" : ""}`}>
                  <button
                    type="button"
                    className="resume__head"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : i)}
                  >
                    <b>{sectionTitle(section)}</b>
                    <span className="fs-spacer" />
                    {chips.map((chip, j) => (
                      <Chip key={chip} tone={j > 0 ? "good" : "default"}>
                        {chip}
                      </Chip>
                    ))}
                    <span aria-hidden="true">{isOpen ? "▾" : "▸"}</span>
                  </button>
                  {isOpen && (
                    <SectionBody
                      section={section}
                      label={view.label}
                      versions={view.versions}
                      last={view.last_changed}
                    />
                  )}
                </GlassPanel>
              </li>
            );
          })}
        </ul>
      )}
      {changed && (
        <GlassPanel className="resume__changed">
          <span className="fs-h">{changed}</span>
          <ul className="resume__changes" aria-label={changed}>
            {view.changed.map((line, i) => (
              <li key={i}>{changeLine(line)}</li>
            ))}
          </ul>
        </GlassPanel>
      )}
      {platforms.length > 0 && (
        <GlassPanel className="fs-row">
          {platforms.map((chip, i) => (
            <Chip key={i} tone={i === 0 ? "warn" : "default"}>
              {chip}
            </Chip>
          ))}
        </GlassPanel>
      )}
    </>
  );
}

/** One open section: its lines with when and where each came from, then a facts row. */
function SectionBody({
  section,
  label,
  versions,
  last,
}: {
  section: ResumeView["sections"][number];
  label: string | null;
  versions: number;
  last: string | null;
}) {
  if (section.header) {
    return <p className="resume__note">Your name and contact details stay private.</p>;
  }
  return (
    <>
      <ul className="resume__items">
        {section.items_detail.map((item, i) => {
          const fresh = versions > 1 && label !== null && item.added_version === label;
          return (
            <li key={i} className={`resume__item${fresh ? " is-new" : ""}`}>
              <span className="resume__text">{visibleText(item.text)}</span>
              <Chip tone={fresh ? "good" : "default"}>{addedChip(item)}</Chip>
              <Chip>{sourceChip(item.source, item.added_month)}</Chip>
            </li>
          );
        })}
      </ul>
      <div className="resume__facts">
        <div>
          <span>Lines</span>
          <b className="num">{section.items}</b>
        </div>
        <div>
          <span>Added in this version</span>
          <b className="num">{section.added}</b>
        </div>
        <div>
          <span>Resume last changed</span>
          <b>{last ?? "–"}</b>
        </div>
      </div>
    </>
  );
}

/**
 * The Word download. The file holds the name and contact details, so it is never put in
 * a query, a mutation or state: it is saved at once and let go.
 */
function useExport(mode: Mode) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false); // set at once: a second click can beat the redraw
  // Leaving the screen (a relock or mode change redraws it too) calls the export off.
  const alive = useRef(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    alive.current = true; // here, not in useRef: StrictMode runs this twice
    return () => {
      alive.current = false;
      request.current?.abort();
    };
  }, []);

  async function start() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem(null);
    const started = { mounted: true, mode, hasKey: hasCareerKey() };
    request.current = new AbortController();
    try {
      const { blob, filename } = await exportResume(request.current.signal);
      const now = {
        mounted: alive.current,
        mode: client.getQueryData<Mode>(["mode"]),
        hasKey: hasCareerKey(),
      };
      if (mayStillSave(started, now)) saveFile(blob, filename);
    } catch (err) {
      // "Locked" (403) has already brought Flight School's lock screen back.
      setProblem(err instanceof ApiError ? err.message : "The export didn't work.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return { busy, problem, start };
}

/**
 * Saves through a temporary link. The address is kept for a minute: Safari may ask
 * before reading the file, and revoking it early cancels the download.
 */
function saveFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
