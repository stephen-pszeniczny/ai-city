// Flight School's Resume: the version, a card per section with counts, what changed in
// this version, the platforms still on another version, and the Word export. Only the
// changed lines show resume text. Behind Flight School's lock.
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
    <div className="resume">
      {mode.data === undefined || resume.data === undefined ? (
        <p className="resume__note" role="status">
          {failed ? failed.message : "Loading…"}
        </p>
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

  return (
    <>
      <header className="resume__top">
        <h2>{headerText(view)}</h2>
        {versions && <span className="resume__chip">{versions}</span>}
        {!view.imported && <span className="resume__chip">Import your resume first</span>}
        <button
          type="button"
          className="btn"
          disabled={!view.imported || download.busy}
          onClick={() => void download.start()}
        >
          {download.busy ? "Exporting…" : "Export Word file"}
        </button>
      </header>
      {download.problem && <Problem message={download.problem} />}
      {view.sections.length > 0 && (
        <ul className="resume__sections" aria-label="Sections">
          {view.sections.map((section, i) => (
            <li key={i} className="resume__section">
              <b>{sectionTitle(section)}</b>
              {sectionChips(section).map((chip, j) => (
                <span key={chip} className={`resume__chip${j > 0 ? " is-good" : ""}`}>
                  {chip}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
      {changed && (
        <>
          <h3 className="resume__heading">{changed}</h3>
          <ul className="resume__changes" aria-label={changed}>
            {view.changed.map((line, i) => (
              <li key={i}>{changeLine(line)}</li>
            ))}
          </ul>
        </>
      )}
      {platforms.length > 0 && (
        <p className="resume__platforms">
          {platforms.map((chip, i) => (
            <span key={i} className="resume__chip">
              {chip}
            </span>
          ))}
        </p>
      )}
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
