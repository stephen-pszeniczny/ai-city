// The Side work app's forms: manual exchange rate, log work, record a payment or bonus, and
// the bonus and notes edit. Each opens in place on the page; Log work has Clear and an Undo.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useState, type FormEvent } from "react";

import {
  addEntry,
  archiveEntry,
  editPayment,
  recordPayment,
  removePayment,
  setManualRate,
  type Currency,
  type SideWorkPayment,
  type SideWorkView,
} from "../api";
import { Chip, GlassPanel } from "../ui/Kit";
import { useUndoToast } from "../ui/KitMotion";
import { EMPTY_BONUS_NOTES, IncomeFields, bonusNotesBody, type BonusNotes } from "./IncomeFields";
import { combineTime } from "./sideWork";
import { runUndo } from "./undo";
import { errorText, todayIso } from "./VaultGate";

export const KEY = ["sidework"];

export function ManualRate() {
  const client = useQueryClient();
  const [day, setDay] = useState(todayIso());
  const [rate, setRate] = useState("");
  const save = useMutation({
    mutationFn: () => setManualRate(day, rate.trim()),
    onSuccess: () => {
      setRate("");
      return client.invalidateQueries({ queryKey: KEY });
    },
  });
  return (
    <form
      className="sw-rate"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <span title="The Bank of Canada couldn't be reached, or today's rate isn't out yet. They fill in on their own next time, or type one.">
        <Chip tone="warn">Rates pending</Chip>
      </span>
      <label>
        Day <input type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
      </label>
      <label>
        USD→CAD{" "}
        <input
          inputMode="decimal"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
          placeholder="1.37"
          required
        />
      </label>
      <button type="submit" disabled={save.isPending}>
        Save rate
      </button>
      {save.error && <span className="sw-error">{errorText(save.error)}</span>}
    </form>
  );
}

// --- Logging work ---------------------------------------------------------------------------

const OTHER = "__other__";
// A platform with an active Opportunity Office project, offered by name.
const PLATFORM = "platform:";

export function LogForm({ v }: { v: SideWorkView }) {
  const client = useQueryClient();
  const [day, setDay] = useState(todayIso());
  const [company, setCompany] = useState(v.schedules[0]?.id ?? OTHER);
  const [otherName, setOtherName] = useState("");
  const [hours, setHours] = useState("");
  const [minutes, setMinutes] = useState("");
  const [rate, setRate] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [role, setRole] = useState("");
  const time = combineTime(hours, minutes);
  const hoursError = time.problem;
  const undo = useUndoToast();
  const [undoError, setUndoError] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: () =>
      addEntry({
        worked_on: day,
        company:
          company === OTHER
            ? otherName.trim() || null
            : company.startsWith(PLATFORM)
              ? company.slice(PLATFORM.length)
              : company,
        role: role.trim() || null,
        hours: time.value,
        rate: rate.trim() || null,
        currency,
      }),
    onSuccess: (entry) => {
      setHours("");
      setMinutes("");
      setUndoError(null);
      undo.show("Work logged", () => {
        void runUndo(
          () => archiveEntry(entry.id),
          () => client.invalidateQueries({ queryKey: KEY }),
          setUndoError,
        );
      });
      return client.invalidateQueries({ queryKey: KEY });
    },
  });

  /** Cancel before saving: empty the form (it stays open). */
  function clear() {
    setHours("");
    setMinutes("");
    setRate("");
    setRole("");
    setOtherName("");
    add.reset();
    setUndoError(null);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!hoursError) add.mutate();
  }

  return (
    <GlassPanel className="sidework__log">
      <form className="sidework__form" onSubmit={submit} aria-label="Log work">
        <h3 className="sidework__h">
          Log work{" "}
          <span title="Only the date is needed. Never add project or task details.">
            <Chip>Date only · no project details</Chip>
          </span>
        </h3>
        <div className="sw-fields">
          <label>
            Date
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
          </label>
          <label>
            Company
            <select value={company} onChange={(e) => setCompany(e.target.value)}>
              {v.schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              {v.active_platforms.map((name) => (
                <option key={name} value={`${PLATFORM}${name}`}>
                  {name}
                </option>
              ))}
              <option value={OTHER}>Other or blank</option>
            </select>
          </label>
          {company === OTHER && (
            <label>
              Name (optional)
              <input
                value={otherName}
                maxLength={80}
                onChange={(e) => setOtherName(e.target.value)}
              />
            </label>
          )}
          <div className="sw-time" role="group" aria-labelledby="sw-time-label">
            <span id="sw-time-label">Time</span>
            <span className="sw-time__row">
              <input
                inputMode="numeric"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="0"
                aria-label="Hours"
                aria-invalid={hoursError !== null}
              />
              <span aria-hidden="true">h</span>
              <input
                inputMode="numeric"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                placeholder="45"
                aria-label="Minutes"
                aria-invalid={hoursError !== null}
              />
              <span aria-hidden="true">min</span>
            </span>
          </div>
          <label>
            Rate / hour
            <input
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              placeholder="40"
            />
          </label>
          <label>
            Currency
            <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
              <option value="USD">USD</option>
              <option value="CAD">CAD</option>
            </select>
          </label>
          <label>
            Role (optional)
            <input value={role} maxLength={80} onChange={(e) => setRole(e.target.value)} />
          </label>
        </div>
        <div className="sidework__actions">
          <button type="submit" disabled={add.isPending || hoursError !== null}>
            Add
          </button>
          <button type="button" className="sw-link" onClick={clear}>
            Clear
          </button>
        </div>
        {undoError && (
          <span className="sw-error" role="alert">
            Couldn't undo: {undoError}
          </span>
        )}
        {undo.node}
        {hoursError && <span className="sw-error">{hoursError}</span>}
        {add.error && <span className="sw-error">{errorText(add.error)}</span>}
      </form>
    </GlassPanel>
  );
}

/** Lets a payment form tell the page that it saved, so the page can offer Undo. */
export const SavedPaymentContext = createContext<(id: number, message: string) => void>(
  () => undefined,
);

export function PaymentForm(props: {
  kind: "pay" | "bonus" | "extra";
  company: string | null;
  entryIds: number[];
  currency: Currency;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const saved = useContext(SavedPaymentContext);
  const [day, setDay] = useState(todayIso());
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>(props.currency);
  const [extra, setExtra] = useState<BonusNotes>(EMPTY_BONUS_NOTES);
  const save = useMutation({
    mutationFn: () =>
      recordPayment({
        kind: props.kind,
        company: props.company,
        received_on: day,
        amount: amount.trim(),
        currency,
        entry_ids: props.entryIds,
        ...bonusNotesBody(extra),
      }),
    onSuccess: async (payment) => {
      saved(payment.id, props.kind === "pay" ? "Payment recorded" : "Bonus recorded");
      await client.invalidateQueries({ queryKey: KEY });
      props.onDone();
    },
  });
  return (
    <form
      className="sw-pay"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <label>
        Arrived on
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
      </label>
      <label>
        Amount
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          required
        />
      </label>
      <label>
        Currency
        <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
          <option value="USD">USD</option>
          <option value="CAD">CAD</option>
        </select>
      </label>
      <IncomeFields value={extra} onChange={setExtra} bonus={props.kind === "pay"} />
      <button type="submit" disabled={save.isPending}>
        Save
      </button>
      <button type="button" className="sw-link" onClick={props.onDone}>
        Cancel
      </button>
      {save.error && <span className="sw-error">{errorText(save.error)}</span>}
    </form>
  );
}

/** Change a recorded payment's bonus box and notes (never its amount). */
function EditPaymentForm({ payment, onDone }: { payment: SideWorkPayment; onDone: () => void }) {
  const client = useQueryClient();
  const [value, setValue] = useState<BonusNotes>({
    includesBonus: payment.includes_bonus,
    bonus: payment.bonus_cents !== null ? (payment.bonus_cents / 100).toFixed(2) : "",
    notes: payment.notes ?? "",
  });
  const save = useMutation({
    mutationFn: () => editPayment(payment.id, bonusNotesBody(value)),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: KEY });
      onDone();
    },
  });
  return (
    <form
      className="sw-pay"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <IncomeFields value={value} onChange={setValue} bonus={payment.kind === "pay"} />
      <button type="submit" disabled={save.isPending}>
        Save
      </button>
      <button type="button" className="sw-link" onClick={onDone}>
        Cancel
      </button>
      {save.error && <span className="sw-error">{errorText(save.error)}</span>}
    </form>
  );
}

/** Take back a recorded payment or bonus. Hidden once a statement has proved it. */
export function RemovePayment({ payment }: { payment: SideWorkPayment }) {
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: () => removePayment(payment.id),
    onSuccess: () => client.invalidateQueries(),
  });
  if (payment.deposit_id !== null) return null;
  return (
    <>
      <button
        type="button"
        className="sw-link"
        disabled={remove.isPending}
        onClick={() => {
          if (window.confirm("Remove this payment? Its entries become unpaid again.")) {
            remove.mutate();
          }
        }}
      >
        Remove
      </button>
      {remove.error && (
        <span className="sw-error" role="alert">
          {errorText(remove.error)}
        </span>
      )}
    </>
  );
}

export function PaymentNote({ payment }: { payment: SideWorkPayment }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <EditPaymentForm payment={payment} onDone={() => setEditing(false)} />;
  return (
    <p className="sw-note-line">
      {payment.notes && <span className="sw-dim">“{payment.notes}” </span>}
      <button type="button" className="sw-link" onClick={() => setEditing(true)}>
        {payment.notes || payment.includes_bonus ? "Edit bonus or notes" : "Add bonus or notes"}
      </button>
    </p>
  );
}
