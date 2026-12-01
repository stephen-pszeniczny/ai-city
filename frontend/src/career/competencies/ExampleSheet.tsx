// The editor for one example, a glass sheet over the app and the only place its text
// shows. Saving never changes its status. Unsaved typing is asked about on every way out.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { getExample, saveExample, type ExampleView, type Mode } from "../../api";
import { confirmLeave, setDirty } from "../../leaveGuard";
import { charCount } from "../log/proposalView";
import { visibleText } from "../log/visible";
import { CATEGORY_COLOURS, type Category } from "../web/colours";
import {
  afterExampleChange,
  canSave,
  fillLevel,
  isChanged,
  keepSheet,
  openSheet,
  PART_NAMES,
  PARTS,
  typeInto,
  type Sheet,
} from "./competencyView";

interface Props {
  id: number;
  /** The mode the sheet was opened in; its save says so. */
  mode: Mode;
  currentMode: Mode | undefined;
  onClose: () => void;
}

export function ExampleSheet({ id, mode, currentMode, onClose }: Props) {
  // Fetched fresh on each opening, and never again while open: a later answer would
  // replace typed text, or swap in the revision that guards against a stale save.
  const example = useQuery({
    queryKey: ["career-example", id, mode],
    queryFn: () => getExample(id),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const [opened, setOpened] = useState<ExampleView | null>(null);
  if (opened === null && example.isFetchedAfterMount && example.isSuccess) {
    setOpened(example.data);
  }

  if (opened) {
    return <Editor example={opened} mode={mode} currentMode={currentMode} onClose={onClose} />;
  }
  return (
    <Loading error={example.error} keep={keepSheet(mode, currentMode, false)} onClose={onClose} />
  );
}

function Loading({
  error,
  keep,
  onClose,
}: {
  error: Error | null;
  keep: boolean;
  onClose: () => void;
}) {
  useEscape(onClose);
  useEffect(() => {
    if (!keep) onClose();
  }, [keep, onClose]);
  return (
    <div className="comps-sheet" role="dialog" aria-label="Example">
      <p className="comps__note" role="status">
        {error ? error.message : "Loading…"}
      </p>
      <footer className="comps-sheet__foot">
        <button type="button" className="comps__btn" autoFocus onClick={onClose}>
          Close
        </button>
      </footer>
    </div>
  );
}

function Editor({
  example,
  mode,
  currentMode,
  onClose,
}: {
  example: ExampleView;
  mode: Mode;
  currentMode: Mode | undefined;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [sheet, setSheet] = useState<Sheet>(() => openSheet(example));
  const [saved, setSaved] = useState(false);
  const changed = isChanged(sheet);

  // Set at the click itself: "pending" reaches the screen a moment later.
  const sending = useRef(false);
  const save = useMutation({
    // The engine is on this Mac: a browser that thinks it's offline mustn't hold a save.
    networkMode: "always",
    mutationFn: () => saveExample(example.id, { ...sheet.fields, revision: sheet.revision, mode }),
    onSuccess: (reply) => {
      // The text and its revision move on together, so the next save matches.
      setSheet(openSheet(reply));
      setSaved(true);
      for (const queryKey of afterExampleChange(mode)) {
        void client.invalidateQueries({ queryKey });
      }
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  const saving = save.isPending;
  const savable = !saving && canSave(sheet, example.limits);

  function submit() {
    if (sending.current || !savable) return;
    sending.current = true;
    save.mutate();
  }

  // Every way out of the screen asks first (leaveGuard.ts).
  useEffect(() => setDirty(changed), [changed]);
  useEffect(() => () => setDirty(false), []);

  function close() {
    if (saving) return;
    if (changed && !confirmLeave()) return;
    setDirty(false);
    onClose();
  }
  useEscape(close);

  const keep = keepSheet(mode, currentMode, changed || saving);
  useEffect(() => {
    if (!keep) onClose();
  }, [keep, onClose]);

  const first = useRef<HTMLTextAreaElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);

  const title = `${example.competency_id} ${example.short}`;
  const category = Number(example.competency_id.split(".")[0]) as Category;
  return (
    <div
      className="comps-sheet"
      role="dialog"
      aria-label={title}
      style={{ "--c": CATEGORY_COLOURS[category] } as CSSProperties}
    >
      <header>
        <h3>{title}</h3>
        <p className="comps-sheet__official">{example.official}</p>
      </header>
      <div className="comps-sheet__body">
        {PARTS.map((part, i) => {
          const length = charCount(sheet.fields[part]);
          const { fraction, tone } = fillLevel(length, example.limits[part]);
          return (
            <div key={part} className="comps-sheet__field">
              <label>
                <span>
                  {PART_NAMES[part]}
                  <em className={`comps__count is-${tone}`}>
                    {length} / {example.limits[part]}
                  </em>
                </span>
                <textarea
                  ref={i === 0 ? first : undefined}
                  className={`is-${part}`}
                  value={sheet.fields[part]}
                  readOnly={saving}
                  onChange={(e) => {
                    setSaved(false);
                    setSheet((s) => typeInto(s, part, e.target.value));
                  }}
                />
              </label>
              <span className={`comps__bar is-${tone}`} aria-hidden="true">
                <i style={{ width: `${fraction * 100}%` }} />
              </span>
              {visibleText(sheet.loaded[part]) !== sheet.loaded[part] && (
                <span className="comps__chip is-warn">Has hidden characters</span>
              )}
            </div>
          );
        })}
      </div>
      <footer className="comps-sheet__foot">
        {save.isError && (
          <span className="comps__chip is-warn" role="alert">
            {save.error.message}
          </span>
        )}
        {changed && currentMode !== undefined && currentMode !== mode && (
          <span className="comps__chip is-warn">Mode changed · copy what you need</span>
        )}
        <span className="comps__chip is-good" role="status" hidden={!saved}>
          Saved
        </span>
        <span className="comps-sheet__spacer" />
        <button type="button" className="comps__btn" disabled={saving} onClick={close}>
          Close
        </button>
        <button
          type="button"
          className="comps__btn is-primary"
          aria-disabled={!savable}
          onClick={submit}
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </footer>
    </div>
  );
}

/** Escape closes the sheet. Capture phase, so the app's Back sees it handled. */
function useEscape(close: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault();
      if (!e.repeat) close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
}
