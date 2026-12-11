// One proposal: what kind it is, everything accepting it would save, the words it came
// from, and Accept / Edit / Reject. Model-written text shows hidden characters as codes.
import { useState } from "react";

import type { LogProposal, LogView } from "../../api";
import { CATEGORY_COLOURS, type Category } from "../web/colours";
import { isShortNote } from "../flightKit";
import {
  canEdit,
  charCount,
  editedPayload,
  editFields,
  proposalView,
  type EditField,
} from "./proposalView";
import { visibleText } from "./visible";

interface Props {
  proposal: LogProposal;
  limits: LogView["limits"];
  editing: boolean;
  busy: boolean;
  error: string | null;
  onAct: (action: "accept" | "edit" | "reject") => void;
  onCancel: () => void;
  onSaveEdit: (payload: Record<string, unknown>) => void;
}

export function ProposalCard(props: Props) {
  const { proposal, editing, busy, error, onAct } = props;
  const words = proposalView(proposal);
  const colour =
    proposal.category === null ? null : CATEGORY_COLOURS[proposal.category as Category];

  return (
    <article className="log__card" aria-label={`${words.kind} proposal`}>
      <p className="log__kind">
        <span className="log__chip">
          <i style={colour ? { background: colour, color: colour } : undefined} />
          {words.kind}
        </span>
        {proposal.own && <span className="log__chip is-good">Added by you</span>}
        {!editing && isShortNote(proposal) && (
          <span className="log__chip is-warn">Your note is short: check this one</span>
        )}
      </p>
      {editing ? (
        <EditForm {...props} />
      ) : (
        <>
          <div className="log__body">
            <p className="log__headline">{visibleText(words.headline)}</p>
            {words.chips.length > 0 && (
              <ul className="log__chips">
                {words.chips.map((chip, i) => (
                  <li key={`${i}-${chip}`} className="log__chip">
                    {visibleText(chip)}
                  </li>
                ))}
              </ul>
            )}
            {words.details.map((d) => (
              <div key={d.label} className="log__detail">
                <b>{d.label}</b>
                <p>{visibleText(d.text)}</p>
              </div>
            ))}
          </div>
          <Quote proposal={proposal} />
          <div className={`log__acts${canEdit(proposal) ? "" : " is-two"}`}>
            <button
              type="button"
              className="log__btn"
              disabled={busy}
              onClick={() => onAct("reject")}
            >
              Reject<kbd>R</kbd>
            </button>
            {canEdit(proposal) && (
              <button
                type="button"
                className="log__btn"
                disabled={busy}
                onClick={() => onAct("edit")}
              >
                Edit<kbd>E</kbd>
              </button>
            )}
            <button
              type="button"
              className="log__btn is-accept"
              disabled={busy}
              onClick={() => onAct("accept")}
            >
              Accept<kbd>A</kbd>
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="log__error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

function Quote({ proposal }: { proposal: LogProposal }) {
  if (proposal.own) return null;
  if (!proposal.source) {
    return (
      <p className="log__quote">
        <span className="log__chip is-dim">No quote given</span>
      </p>
    );
  }
  return (
    <div className="log__quote">
      <p>
        <b>From your notes:</b> “{visibleText(proposal.source)}”
      </p>
      {proposal.quote_found === false && (
        <span className="log__chip is-warn">Not found in your write-up</span>
      )}
    </div>
  );
}

function EditForm({ proposal, limits, busy, onCancel, onSaveEdit }: Props) {
  const fields = editFields(proposal);
  const payload = proposal.payload as unknown as Record<string, unknown>;
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, String(payload[f.name] ?? "")])),
  );
  const set = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }));

  return (
    <form
      className="log__form"
      onSubmit={(e) => {
        e.preventDefault();
        onSaveEdit(editedPayload(proposal, values));
      }}
    >
      {fields.map((field, i) => (
        <Field
          key={field.name}
          field={field}
          limits={limits}
          value={values[field.name] ?? ""}
          onChange={(v) => set(field.name, v)}
          autoFocus={i === 0}
        />
      ))}
      <div className="log__acts is-two">
        <button type="button" className="log__btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="log__btn is-accept" disabled={busy}>
          Save edit
        </button>
      </div>
    </form>
  );
}

function Field({
  field,
  limits,
  value,
  onChange,
  autoFocus,
}: {
  field: EditField;
  limits: LogView["limits"];
  value: string;
  onChange: (value: string) => void;
  autoFocus: boolean;
}) {
  if (field.type === "choice") {
    return (
      <label className="log__field">
        <span>{field.label}</span>
        <select value={value} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)}>
          {field.options.map((o) => (
            <option key={o.value} value={String(o.value)}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const max = field.max?.(limits);
  const count = charCount(value);
  const near = max !== undefined && count > max * 0.9;
  return (
    <label className="log__field">
      <span>
        {field.label}
        {max !== undefined && (
          <em className={count > max ? "is-over" : near ? "is-near" : ""}>
            {count} / {max}
          </em>
        )}
      </span>
      {field.multiline ? (
        <textarea
          value={value}
          rows={field.name === "action" ? 7 : 3}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input value={value} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}
