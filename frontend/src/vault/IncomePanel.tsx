// The Vault's Income app (layout B, months first): this month against the goal with net,
// annual gross and the tax set-aside beside it, the last 6 months by source, side work by
// platform, and main-job pay with its stub details. Main-job pay can be typed in on payday
// ("not yet confirmed"); the month-end statement confirms it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  addMainJob,
  archiveMainJob,
  editMainJob,
  getIncome,
  type IncomeView,
  type MainJobPay,
} from "../api";
import { Chip, GlassPanel, Hero, Skeleton, Tile } from "../ui/Kit";
import { CountNumber, MaskedRow, useUndoToast } from "../ui/KitMotion";
import { formatMonth, heroProgress, payStatus } from "./income";
import { MonthsChart } from "./MonthsChart";
import { runUndo } from "./undo";
import { formatCad, formatDay } from "./sideWork";
import { errorText, todayIso, VaultGate } from "./VaultGate";
import "./incomePage.css";

const KEY = ["income"];
const LATEST_PAYS = 3;

export function IncomePanel() {
  return (
    <VaultGate>
      <Income />
    </VaultGate>
  );
}

function Income() {
  const view = useQuery({ queryKey: KEY, queryFn: getIncome, retry: false });
  if (view.status === "pending") return <Skeleton lines={6} />;
  if (view.status === "error") return <p className="sw-note">{errorText(view.error)}</p>;
  const v = view.data;
  return (
    <div className="vincome sw">
      <TopRow v={v} />
      <GlassPanel className="vincome__chart">
        <h3 className="vincome__h">Last 6 months</h3>
        <MonthsChart months={v.months} goalCents={v.month.goal_cents} />
      </GlassPanel>
      <Platforms v={v} />
      <MainJobPays v={v} />
    </div>
  );
}

function TopRow({ v }: { v: IncomeView }) {
  const m = v.month;
  const progress = heroProgress(m.gross_cents, m.goal_cents);
  return (
    <section className="vincome__top" aria-label="This month">
      <div className="vincome__hero">
        <Hero
          title="Income"
          date={formatMonth(m.month)}
          summary={
            progress ? `${formatCad(m.gross_cents)} of ${formatCad(m.goal_cents)}` : formatCad(m.gross_cents)
          }
          progress={progress ?? undefined}
          days={[]}
        />
        <div className="vincome__chips">
          <Chip>
            {m.main_job_label} {formatCad(m.main_job_gross_cents)}
          </Chip>
          <Chip>Side income {formatCad(m.side_gross_cents)}</Chip>
          {m.gross_missing && <Chip tone="warn">gross missing</Chip>}
        </div>
      </div>
      <Tile label="Monthly Net" value={<CountNumber value={m.net_cents} format={formatCad} />}>
        {m.employer_match_cents > 0 && (
          <Chip>+ {formatCad(m.employer_match_cents)} employer, not in goal</Chip>
        )}
      </Tile>
      <Tile
        label={`Annual Gross ${v.year.year}`}
        value={<CountNumber value={v.year.gross_cents} format={formatCad} />}
      >
        <span className="vincome__sub" title={`${v.year.year}, January 1 to today`}>
          net {formatCad(v.year.net_cents)} · {m.main_job_label} {formatCad(v.year.main_job_gross_cents)}{" "}
          · side {formatCad(v.year.side_gross_cents)}
        </span>
      </Tile>
      <Tile
        label="Tax Set Aside"
        value={<CountNumber value={v.set_aside.cents} format={formatCad} />}
      >
        <span className="vincome__sub">{v.set_aside.percent}% of this year's side income</span>
        {v.set_aside.is_placeholder && <Chip>placeholder</Chip>}
      </Tile>
    </section>
  );
}

function Platforms({ v }: { v: IncomeView }) {
  if (v.platforms.length === 0) return null;
  return (
    <section aria-label="Side work, last 3 months">
      <h3 className="vincome__h">Side work, last 3 months</h3>
      <MaskedRow>
        {v.platforms.map((p) => (
          <GlassPanel key={p.id} className="vincome__card">
            <span className="vincome__sub">{p.name}</span>
            <strong className="num">
              {p.rate_cad_cents !== null ? `${formatCad(p.rate_cad_cents)} / h` : "—"}
            </strong>
            <span className="vincome__sub num">
              {p.hours} h · {formatCad(p.received_cad_cents)} received
            </span>
          </GlassPanel>
        ))}
      </MaskedRow>
    </section>
  );
}

function MainJobPays({ v }: { v: IncomeView }) {
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  const rows = all ? v.main_job_pay : v.main_job_pay.slice(0, LATEST_PAYS);
  const client = useQueryClient();
  const undo = useUndoToast();
  const [undoError, setUndoError] = useState<string | null>(null);
  return (
    <GlassPanel className="vincome__pay">
      <div className="vincome__h">
        <h3>Main-job pay</h3>
        {!adding && (
          <button type="button" className="vincome__add" onClick={() => setAdding(true)}>
            Add pay
          </button>
        )}
      </div>
      {adding && (
        <AddPay
          onDone={() => setAdding(false)}
          onAdded={(pay) =>
            undo.show("Pay added", () => {
              setUndoError(null);
              void runUndo(
                () => archiveMainJob(pay.id),
                () => client.invalidateQueries({ queryKey: KEY }),
                setUndoError,
              );
            })
          }
        />
      )}
      {undoError && <span className="sw-error" role="alert">Couldn't undo: {undoError}</span>}
      {undo.node}
      {v.main_job_pay.length === 0 ? (
        <Chip>No main-job pay yet</Chip>
      ) : (
        <ul className="sw-entries sw-entries--stacked">
          {rows.map((row) => (
            <PayRow key={row.id} row={row} />
          ))}
        </ul>
      )}
      {v.main_job_pay.length > LATEST_PAYS && (
        <button type="button" className="sw-link" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all (${v.main_job_pay.length})`}
        </button>
      )}
    </GlassPanel>
  );
}

const dollars = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));
const blankIsNull = (text: string) => text.trim() || null;

type PayValues = {
  day: string;
  net: string;
  gross: string;
  rrsp: string;
  match: string;
  notes: string;
};

function valuesOf(row: MainJobPay | null): PayValues {
  return {
    day: row ? row.day : todayIso(),
    net: row ? dollars(row.net_cents) : "",
    gross: dollars(row?.gross_cents ?? null),
    rrsp: dollars(row?.rrsp_cents ?? null),
    match: dollars(row?.match_cents ?? null),
    notes: row?.notes ?? "",
  };
}

/** The pay form: payday and net (when they can still change), then the stub details. */
function PayForm({
  initial,
  dayAndNet,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: PayValues;
  dayAndNet: boolean;
  submitLabel: string;
  pending: boolean;
  error: unknown;
  onSubmit: (v: PayValues) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState(initial);
  const field = (key: keyof PayValues) => ({
    value: v[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [key]: e.target.value }),
  });
  return (
    <form
      className="sw-pay"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(v);
      }}
    >
      {dayAndNet && (
        <>
          <label>
            Payday
            <input type="date" required {...field("day")} />
          </label>
          <label>
            Net (deposit)
            <input inputMode="decimal" required {...field("net")} />
          </label>
        </>
      )}
      <label>
        Gross
        <input inputMode="decimal" {...field("gross")} />
      </label>
      <label>
        Your RRSP
        <input inputMode="decimal" {...field("rrsp")} />
      </label>
      <label>
        Employer contributions (match + flex)
        <input inputMode="decimal" {...field("match")} />
      </label>
      <label className="sw-notes">
        Notes (optional)
        <input maxLength={500} placeholder="Never day-job details" {...field("notes")} />
      </label>
      <button type="submit" disabled={pending}>
        {submitLabel}
      </button>
      <button type="button" className="sw-link" onClick={onCancel}>
        Cancel
      </button>
      {error ? <span className="sw-error">{errorText(error)}</span> : null}
    </form>
  );
}

function AddPay({
  onDone,
  onAdded,
}: {
  onDone: () => void;
  onAdded: (pay: MainJobPay) => void;
}) {
  const client = useQueryClient();
  const add = useMutation({
    mutationFn: (v: PayValues) =>
      addMainJob({
        paid_on: v.day,
        net: v.net.trim(),
        gross: blankIsNull(v.gross),
        rrsp: blankIsNull(v.rrsp),
        match: blankIsNull(v.match),
        notes: blankIsNull(v.notes),
      }),
    onSuccess: async (pay) => {
      await client.invalidateQueries({ queryKey: KEY });
      onAdded(pay);
      onDone();
    },
  });
  return (
    <PayForm
      initial={valuesOf(null)}
      dayAndNet
      submitLabel="Add pay"
      pending={add.isPending}
      error={add.error}
      onSubmit={(v) => add.mutate(v)}
      onCancel={onDone}
    />
  );
}

function PayRow({ row }: { row: MainJobPay }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const save = useMutation({
    mutationFn: (v: PayValues) =>
      editMainJob(row.id, {
        ...(row.confirmed ? {} : { paid_on: v.day, net: v.net.trim() }),
        gross: blankIsNull(v.gross),
        rrsp: blankIsNull(v.rrsp),
        match: blankIsNull(v.match),
        notes: blankIsNull(v.notes),
      }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: KEY });
      setEditing(false);
    },
  });
  const remove = useMutation({
    mutationFn: () => archiveMainJob(row.id),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
  return (
    <li>
      <span>{formatDay(row.day)}</span>
      <span>
        Net {formatCad(row.net_cents)}
        {row.gross_cents !== null
          ? ` · gross ${formatCad(row.gross_cents)}`
          : " · gross not entered"}
      </span>
      <span className={row.confirmed ? "sw-dim" : "sw-dim in-unconfirmed"}>
        {payStatus(row.confirmed, row.checked_by_hand)}
      </span>
      {row.rrsp_cents ? <span className="sw-dim">RRSP {formatCad(row.rrsp_cents)}</span> : null}
      {row.match_cents ? (
        <span className="sw-dim">+ employer {formatCad(row.match_cents)}</span>
      ) : null}
      {row.deductions_cents !== null && (
        <span className="sw-dim">tax and deductions {formatCad(row.deductions_cents)}</span>
      )}
      {row.notes && !editing && <span className="sw-dim">“{row.notes}”</span>}
      {editing ? (
        <PayForm
          initial={valuesOf(row)}
          dayAndNet={!row.confirmed}
          submitLabel="Save"
          pending={save.isPending}
          error={save.error}
          onSubmit={(v) => save.mutate(v)}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <button type="button" className="sw-link" onClick={() => setEditing(true)}>
            {row.gross_cents === null ? "Add stub details" : "Edit"}
          </button>
          {!row.confirmed && (
            <button
              type="button"
              className="sw-link"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm(`Remove the pay typed in for ${formatDay(row.day)}?`)) {
                  remove.mutate();
                }
              }}
              aria-label={`Remove the pay typed in for ${formatDay(row.day)}`}
            >
              Remove
            </button>
          )}
          {remove.error ? <span className="sw-error">{errorText(remove.error)}</span> : null}
        </>
      )}
    </li>
  );
}
