// The Statements review: what the app proposes for each deposit in an uploaded statement.
// Nothing is stored until "Confirm import"; spending rows are only counted.
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { confirmStatement, type ConfirmBody, type StatementPreview } from "../api";
import { Chip, GlassPanel, Hero } from "../ui/Kit";
import { EMPTY_BONUS_NOTES, IncomeFields, bonusNotesBody, type BonusNotes } from "./IncomeFields";
import { importedSummary, linkNote, matchChip, reviewCounts } from "./income";
import { formatCad, formatDay, formatMoney, formatWindow } from "./sideWork";
import { errorText } from "./VaultGate";
import "./statementsPage.css";

type PlatformChoice = { action: string; extra: BonusNotes }; // action: week:<start> | bonus | link | skip
/** action: "new", "skip", or "link:<pay id>" (confirms pay typed in by hand). */
type MainChoice = { action: string; gross: string; rrsp: string; match: string; notes: string };
type OtherChoice = { add: boolean; company: string; notes: string };

export function Review({
  preview,
  onCancel,
  onDone,
}: {
  preview: StatementPreview;
  onCancel: () => void;
  onDone: (summary: string, importId: number) => void;
}) {
  const [platform, setPlatform] = useState<Record<string, PlatformChoice>>(() =>
    Object.fromEntries(
      preview.platform.map((r) => {
        const p = r.proposal;
        const action =
          p.kind === "week"
            ? `week:${p.week_start}`
            : p.kind === "link"
              ? `link:${p.payment_id}`
              : p.kind === "unmatched"
                ? "skip"
                : p.kind;
        return [r.ref, { action, extra: EMPTY_BONUS_NOTES }];
      }),
    ),
  );
  const [main, setMain] = useState<Record<string, MainChoice>>(() =>
    Object.fromEntries(
      preview.main_job.map((r) => [
        r.ref,
        {
          action: r.proposal.kind === "link" ? `link:${r.proposal.pay_id}` : "new",
          gross: "",
          rrsp: "",
          match: "",
          notes: "",
        },
      ]),
    ),
  );
  const [other, setOther] = useState<Record<string, OtherChoice>>(() =>
    Object.fromEntries(
      preview.other_income.map((r) => [r.ref, { add: false, company: "", notes: "" }]),
    ),
  );

  const nothingNew =
    preview.main_job.length + preview.platform.length + preview.other_income.length === 0;

  const save = useMutation({
    mutationFn: () => {
      const body: ConfirmBody = {
        token: preview.token,
        main_job: preview.main_job.map((r) => {
          const c = main[r.ref]!;
          if (c.action.startsWith("link:")) {
            return { ref: r.ref, action: "link" as const, pay_id: Number(c.action.slice(5)) };
          }
          if (c.action === "skip") return { ref: r.ref, action: "skip" as const };
          return {
            ref: r.ref,
            action: "new" as const,
            gross: c.gross.trim() || null,
            rrsp: c.rrsp.trim() || null,
            match: c.match.trim() || null,
            notes: c.notes.trim() || null,
          };
        }),
        platform: preview.platform.map((r) => {
          const c = platform[r.ref]!;
          const [action, value] = c.action.split(":") as [string, string | undefined];
          return {
            ref: r.ref,
            action: action as "week" | "bonus" | "link" | "skip",
            week_start: action === "week" ? (value ?? null) : null,
            payment_id: action === "link" ? Number(value) : null,
            ...(action === "week"
              ? bonusNotesBody(c.extra)
              : { notes: c.extra.notes.trim() || null }),
          };
        }),
        other_income: preview.other_income.map((r) => {
          const c = other[r.ref]!;
          return {
            ref: r.ref,
            action: c.add ? ("add" as const) : ("skip" as const),
            company: c.company.trim() || null,
            notes: c.notes.trim() || null,
          };
        }),
      };
      return confirmStatement(body);
    },
    onSuccess: (r) => onDone(importedSummary(r), r.import_id),
  });

  return (
    <div className="sw statements">
      <Hero
        title="Review"
        date={`${formatDay(preview.first_day)} – ${formatDay(preview.last_day)}`}
        summary={reviewCounts(preview)}
        days={[]}
      />
      {nothingNew && <Chip>All already imported</Chip>}

      {preview.main_job.length > 0 && (
        <section aria-labelledby="rv-main">
          <h3 id="rv-main" className="statements__h">
            Main-job pay
          </h3>
          <span title="Link a deposit to the pay you typed in, or add it as new. Stub details are optional; add them now or later.">
            <Chip>Link or add · stub optional</Chip>
          </span>
          <ul className="statements__rows">
            {preview.main_job.map((r) => {
              const c = main[r.ref]!;
              const set = (patch: Partial<MainChoice>) =>
                setMain({ ...main, [r.ref]: { ...c, ...patch } });
              const linked = c.action.startsWith("link:")
                ? preview.typed_pay.find((t) => `link:${t.id}` === c.action)
                : undefined;
              const note = linked ? linkNote(r.amount_cents, linked.net_cents) : null;
              return (
                <li key={r.ref}>
                  <GlassPanel className="statements__row">
                    <header className="statements__head">
                      <strong>{formatDay(r.day)}</strong>
                      <span>Net {formatCad(r.amount_cents)}</span>
                      {matchChip(r.proposal) && <Chip>{matchChip(r.proposal)}</Chip>}
                    </header>
                    <div className="sw-pay">
                      <label>
                        This is
                        <select value={c.action} onChange={(e) => set({ action: e.target.value })}>
                          {preview.typed_pay.map((t) => (
                            <option key={t.id} value={`link:${t.id}`}>
                              The pay I typed in ({formatDay(t.paid_on)}, {formatCad(t.net_cents)})
                            </option>
                          ))}
                          <option value="new">New pay (not typed in)</option>
                          <option value="skip">Skip (don't store)</option>
                        </select>
                      </label>
                      {linked && note && <span className="sw-hint">{note}</span>}
                    </div>
                    {c.action === "new" && (
                      <div className="sw-pay">
                        <label>
                          Gross
                          <input
                            inputMode="decimal"
                            value={c.gross}
                            onChange={(e) => set({ gross: e.target.value })}
                          />
                        </label>
                        <label>
                          Your RRSP
                          <input
                            inputMode="decimal"
                            value={c.rrsp}
                            onChange={(e) => set({ rrsp: e.target.value })}
                          />
                        </label>
                        <label>
                          Employer contributions (match + flex)
                          <input
                            inputMode="decimal"
                            value={c.match}
                            onChange={(e) => set({ match: e.target.value })}
                          />
                        </label>
                        <label className="sw-notes">
                          Notes (optional)
                          <input
                            value={c.notes}
                            maxLength={500}
                            onChange={(e) => set({ notes: e.target.value })}
                            placeholder="Never day-job details"
                          />
                        </label>
                      </div>
                    )}
                  </GlassPanel>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {preview.platform.length > 0 && (
        <section aria-labelledby="rv-side">
          <h3 id="rv-side" className="statements__h">
            Side-work deposits
          </h3>
          <ul className="statements__rows">
            {preview.platform.map((r) => {
              const c = platform[r.ref]!;
              const weeks = preview.weeks.filter((w) => w.schedule_id === r.schedule_id);
              const set = (patch: Partial<PlatformChoice>) =>
                setPlatform({ ...platform, [r.ref]: { ...c, ...patch } });
              return (
                <li key={r.ref}>
                  <GlassPanel className="statements__row">
                    <header className="statements__head">
                      <strong>{formatDay(r.day)}</strong>
                      <span>{formatCad(r.amount_cents)}</span>
                      {r.proposal.kind === "unmatched" && <Chip tone="warn">No match: choose</Chip>}
                      {r.proposal.check_amount && <Chip tone="warn">check the amount</Chip>}
                    </header>
                    <div className="sw-pay">
                      <label>
                        This is
                        <select value={c.action} onChange={(e) => set({ action: e.target.value })}>
                          {weeks.map((w) => (
                            <option key={w.start} value={`week:${w.start}`}>
                              Pay for the week of {formatDay(w.start)} ({formatWindow(w.window)})
                            </option>
                          ))}
                          <option value="bonus">A bonus</option>
                          {preview.hand_payments
                            .filter((h) => h.schedule_id === r.schedule_id)
                            .map((h) => (
                              <option key={h.id} value={`link:${h.id}`}>
                                The payment I typed in ({formatDay(h.received_on)},{" "}
                                {formatMoney(h.amount_cents, h.currency)})
                              </option>
                            ))}
                          <option value="skip">Skip (don't store)</option>
                        </select>
                      </label>
                      {c.action !== "skip" && (
                        <IncomeFields
                          value={c.extra}
                          onChange={(extra) => set({ extra })}
                          bonus={c.action.startsWith("week:")}
                        />
                      )}
                    </div>
                  </GlassPanel>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {preview.other_income.length > 0 && (
        <section aria-labelledby="rv-other">
          <h3 id="rv-other" className="statements__h">
            Other money in
          </h3>
          <span title="Refunds, transfers and the like. Skipped rows are never stored; add one only if it's side income.">
            <Chip>Skipped unless side income</Chip>
          </span>
          <ul className="statements__rows">
            {preview.other_income.map((r) => {
              const c = other[r.ref]!;
              const set = (patch: Partial<OtherChoice>) =>
                setOther({ ...other, [r.ref]: { ...c, ...patch } });
              return (
                <li key={r.ref}>
                  <GlassPanel className="statements__row">
                    <header className="statements__head">
                      <strong>{formatDay(r.day)}</strong>
                      <span>{formatCad(r.amount_cents)}</span>
                    </header>
                    <div className="sw-pay">
                      <label className="sw-check">
                        <input
                          type="checkbox"
                          checked={c.add}
                          onChange={(e) => set({ add: e.target.checked })}
                        />
                        Add as side income
                      </label>
                      {c.add && (
                        <>
                          <label>
                            Company
                            <input
                              value={c.company}
                              maxLength={80}
                              onChange={(e) => set({ company: e.target.value })}
                            />
                          </label>
                          <label className="sw-notes">
                            Notes (optional)
                            <input
                              value={c.notes}
                              maxLength={500}
                              onChange={(e) => set({ notes: e.target.value })}
                              placeholder="Never project or client details"
                            />
                          </label>
                        </>
                      )}
                    </div>
                  </GlassPanel>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="statements__actions">
        {!nothingNew && (
          <button
            type="button"
            className="statements__go"
            onClick={() => save.mutate()}
            disabled={save.isPending}
          >
            Confirm import
          </button>
        )}
        <button type="button" className="sw-link" onClick={onCancel}>
          {nothingNew ? "Back" : "Cancel"}
        </button>
        {save.error && (
          <span className="sw-error" role="alert">
            {errorText(save.error)}
          </span>
        )}
      </div>
    </div>
  );
}
