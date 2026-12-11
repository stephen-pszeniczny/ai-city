// A platform's profile, edited in place: status, typical pay, resume version, when the
// profile was last updated, and domains and assessments as chips. Nothing is fetched.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import {
  setPlatformProfile,
  setPlatformStatus,
  type PlatformCard,
  type PlatformStatus,
  type ProfileEdit,
} from "../api";
import { PLATFORM_STATUS } from "./labels";

export function ProfileEditor({ card, onDone }: { card: PlatformCard; onDone: () => void }) {
  const client = useQueryClient();
  const cents = (v: number | null) => (v === null ? "" : String(v / 100));
  const [low, setLow] = useState(cents(card.pay_low_cents));
  const [high, setHigh] = useState(cents(card.pay_high_cents));
  const [currency, setCurrency] = useState<"USD" | "CAD">(card.pay_currency ?? "USD");
  const [label, setLabel] = useState(card.resume_label ?? "");
  const [updated, setUpdated] = useState(card.profile_updated_on ?? "");
  const [domains, setDomains] = useState(card.domains);
  const [assessments, setAssessments] = useState(card.assessments);
  const [status, setStatus] = useState<PlatformStatus>(card.status);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    for (const key of ["jobs-platforms", "jobs-week", "jobs-badge"]) {
      void client.invalidateQueries({ queryKey: [key] });
    }
  };
  const save = useMutation({
    mutationFn: async (edit: ProfileEdit) => {
      if (status !== card.status) await setPlatformStatus(card.id, status);
      return setPlatformProfile(card.id, edit);
    },
    onSuccess: () => {
      refresh();
      onDone();
    },
    onError: (err: Error) => {
      refresh();
      setError(err.message);
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const toCents = (v: string) => (v.trim() ? Math.round(Number(v) * 100) : null);
    const lowCents = toCents(low);
    const highCents = toCents(high);
    if ([lowCents, highCents].some((c) => c !== null && !Number.isFinite(c))) {
      setError("Pay must be a number, like 30 or 45.50.");
      return;
    }
    save.mutate({
      pay_low_cents: lowCents,
      pay_high_cents: highCents,
      pay_currency: lowCents === null && highCents === null ? null : currency,
      resume_label: label.trim() || null,
      profile_updated_on: updated || null,
      domains,
      assessments,
    });
  }

  return (
    <form className="pf-edit" onSubmit={submit} aria-label={`${card.name} profile`}>
      <label>
        Status
        <select value={status} onChange={(e) => setStatus(e.target.value as PlatformStatus)}>
          {Object.entries(PLATFORM_STATUS).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <label>
        Pay from
        <input
          aria-label="Pay from"
          placeholder="$ from"
          inputMode="decimal"
          value={low}
          onChange={(e) => setLow(e.target.value)}
        />
      </label>
      <label>
        Pay to
        <input
          aria-label="Pay to"
          placeholder="$ to"
          inputMode="decimal"
          value={high}
          onChange={(e) => setHigh(e.target.value)}
        />
      </label>
      <label>
        Currency
        <select
          aria-label="Currency"
          value={currency}
          onChange={(e) => setCurrency(e.target.value as "USD" | "CAD")}
        >
          <option value="USD">USD</option>
          <option value="CAD">CAD</option>
        </select>
      </label>
      <label>
        Resume version
        <input
          aria-label="Resume version"
          maxLength={40}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      <label>
        Profile last updated
        <input
          type="date"
          aria-label="Profile last updated"
          value={updated}
          onChange={(e) => setUpdated(e.target.value)}
        />
      </label>
      <TagInput label="Domains" tags={domains} onChange={setDomains} />
      <TagInput label="Assessments passed" tags={assessments} onChange={setAssessments} />
      <div className="pf-edit__actions">
        <button type="submit" className="pf-primary" disabled={save.isPending}>
          Save profile
        </button>
        <button type="button" className="sw-link" onClick={onDone}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="sw-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function TagInput({
  label,
  tags,
  onChange,
}: {
  label: string;
  tags: string[];
  onChange: (tags: string[]) => void;
}) {
  const [text, setText] = useState("");
  function add() {
    const t = text.trim();
    if (t && !tags.includes(t) && tags.length < 20) onChange([...tags, t]);
    setText("");
  }
  return (
    <div className="pf-tags" role="group" aria-label={label}>
      <span className="pf-tags__label">{label}</span>
      <div className="pf-tags__list">
        {tags.map((t) => (
          <span key={t} className="kit-chip kit-chip--default">
            {t}
            <button
              type="button"
              className="sw-link"
              aria-label={`Remove ${t}`}
              onClick={() => onChange(tags.filter((x) => x !== t))}
            >
              ×
            </button>
          </span>
        ))}
        <input
          aria-label={`Add to ${label}`}
          placeholder="Add…"
          maxLength={40}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          onBlur={add}
        />
      </div>
    </div>
  );
}
