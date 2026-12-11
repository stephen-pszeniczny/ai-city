// The Vault's Statements app: upload a chequing statement CSV, review what the
// app proposes, confirm once. Nothing is stored until "Confirm import"; the file
// itself is never kept, and spending rows are only counted.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ChangeEvent } from "react";

import {
  getMode,
  getSampleStatement,
  listStatements,
  previewStatement,
  undoStatement,
  type StatementPreview,
} from "../api";
import { Chip, GlassPanel, Hero, Skeleton } from "../ui/Kit";
import { useUndoToast } from "../ui/KitMotion";
import { formatDay } from "./sideWork";
import { Review } from "./StatementsReview";
import { runUndo } from "./undo";
import { errorText, VaultGate } from "./VaultGate";
import "./statementsPage.css";

export function StatementsPanel() {
  return (
    <VaultGate>
      <Statements />
    </VaultGate>
  );
}

function Statements() {
  const client = useQueryClient();
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false });
  const history = useQuery({ queryKey: ["statements"], queryFn: listStatements, retry: false });
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const undo = useUndoToast();
  const [undoError, setUndoError] = useState<string | null>(null);

  /** Take back an import whole (its pay goes; typed-in pay goes back to what was typed). */
  function undoImport(importId: number) {
    void runUndo(
      () => undoStatement(importId),
      async () => {
        setDone(null);
        await client.invalidateQueries();
      },
      setUndoError,
    );
  }

  const read = useMutation({
    mutationFn: (csv: Blob | string) => previewStatement(csv),
    onSuccess: (p) => {
      setDone(null);
      setPreview(p);
    },
  });

  function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // the same file can be chosen again
    if (file) read.mutate(file);
  }

  async function trySample() {
    read.mutate(await getSampleStatement());
  }

  if (preview) {
    return (
      <Review
        preview={preview}
        onCancel={() => setPreview(null)}
        onDone={async (summary, importId) => {
          setPreview(null);
          setDone(summary);
          setUndoError(null);
          undo.show("Statement imported", () => undoImport(importId));
          await client.invalidateQueries();
        }}
      />
    );
  }

  return (
    <div className="sw statements">
      {undo.node}
      {undoError && (
        <p className="sw-error" role="alert">
          Couldn't undo: {undoError}
        </p>
      )}
      <div className="statements__hero">
        <Hero title="Statements" days={[]} />
        <span title="Download your chequing statement as CSV, then choose it here. Only income from your main job and side work is kept; spending is never stored, and the file isn't kept.">
          <Chip>Income only · file not kept</Chip>
        </span>
      </div>
      <section aria-labelledby="st-upload">
        <GlassPanel className="statements__card">
          <h3 id="st-upload" className="statements__h">
            Import a statement
          </h3>
          <div className="statements__actions">
            <label className="statements__file">
              Choose statement (CSV)
              <input type="file" accept=".csv,text/csv" onChange={pick} />
            </label>
            {mode.data === "sample" && (
              <button type="button" onClick={trySample} disabled={read.isPending}>
                Try a sample statement
              </button>
            )}
            {read.isPending && <Chip>Reading…</Chip>}
          </div>
          {read.error && (
            <p className="sw-error" role="alert">
              {errorText(read.error)}
            </p>
          )}
          {done && (
            <div role="status">
              <Chip tone="good">{done}</Chip>
            </div>
          )}
        </GlassPanel>
      </section>
      <section aria-labelledby="st-history">
        <GlassPanel className="statements__card">
          <h3 id="st-history" className="statements__h">
            Past imports
          </h3>
          {history.isPending ? (
            <Skeleton lines={2} />
          ) : history.data && history.data.length > 0 ? (
            <ul className="statements__rows">
              {history.data.map((i) => (
                <li key={i.id} className="statements__import">
                  <span>
                    {formatDay(i.first_day)} – {formatDay(i.last_day)}
                  </span>
                  <Chip tone="good">{i.kept} kept</Chip>
                  <span className="sw-dim">
                    {i.duplicates} already imported · {i.skipped} skipped · {i.spending} spending
                    ignored
                  </span>
                  {i.can_undo && (
                    <button
                      type="button"
                      className="sw-link"
                      onClick={() => {
                        if (
                          window.confirm(
                            "Undo this import? Its pay is removed and the file can be uploaded again.",
                          )
                        ) {
                          undoImport(i.id);
                        }
                      }}
                    >
                      Undo import
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Chip>None imported yet</Chip>
          )}
        </GlassPanel>
      </section>
    </div>
  );
}
