// One platform as a glass row: status, whether it needs a check this week, what it has
// found, a Monday-to-Sunday strip of the days checked, and the actions. Used by the
// Platforms page and the Sunday check-in.
import { useState, type ReactNode } from "react";

import type { PlatformCard } from "../api";
import { Chip, GlassPanel } from "../ui/Kit";
import { checkedLabel, hitRateText, todayIndex, WEEKDAYS } from "./jobs";
import { PLATFORM_STATUS } from "./labels";
import { ProfileEditor } from "./ProfileEditor";

const STATUS_COLOUR: Record<string, string> = {
  active: "#3fd0a0",
  applied: "#5b8bff",
  assessment: "#c58aff",
  onboarding: "#f0b35a",
};

function payChip(card: PlatformCard): string | null {
  if (card.pay_low_cents === null) return null;
  const low = Math.round(card.pay_low_cents / 100);
  const high = card.pay_high_cents === null ? low : Math.round(card.pay_high_cents / 100);
  return `$${low}${high !== low ? `–${high}` : ""} ${card.pay_currency}/hr`;
}

export function PlatformRow({
  card,
  onOpen,
  onFound,
  onMarkApplied,
  showStrip = true,
  children,
}: {
  card: PlatformCard;
  onOpen: (card: PlatformCard) => void;
  /** "Found something": the page opens its own log-a-project form. */
  onFound?: (card: PlatformCard) => void;
  onMarkApplied?: (card: PlatformCard) => void;
  showStrip?: boolean;
  /** Extra content under the row (the log form, for example). */
  children?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const today = todayIndex();
  const checked = checkedLabel(card.week_days, today);
  const pay = payChip(card);
  const dim = !card.counts;
  const done = card.counts && !card.due;

  return (
    <li>
      <GlassPanel className={`pf-row${done ? " is-done" : ""}${dim ? " is-skip" : ""}`}>
        <div className="pf-row__line">
          <button
            type="button"
            className="sw-link pf-name"
            aria-expanded={editing}
            aria-label={`${card.name} profile`}
            onClick={() => setEditing(!editing)}
          >
            {card.name}
          </button>
          <div className="pf-mid">
            <span
              className="pf-status"
              style={{ ["--s" as string]: STATUS_COLOUR[card.status] ?? "#8a91a6" }}
            >
              <i className="pf-dot" aria-hidden="true" />
              {PLATFORM_STATUS[card.status]}
            </span>
            {card.counts && card.due && <Chip tone="warn">to check this week</Chip>}
            {done && <Chip tone="good">✓ {checked ?? "Checked"}</Chip>}
            {card.status === "paused" && <Chip>monthly check</Chip>}
            {card.counts && <Chip>{hitRateText(card)}</Chip>}
            {card.active_projects > 0 && (
              <Chip>
                {card.active_projects} active project{card.active_projects === 1 ? "" : "s"}
              </Chip>
            )}
            {pay && <Chip>{pay}</Chip>}
            {card.resume_label && <Chip>📄 {card.resume_label}</Chip>}
            {card.assessments.length > 0 && (
              <Chip tone="good">✓ {card.assessments.length} assessments</Chip>
            )}
            {card.refresh_due && <Chip tone="warn">Refresh profile</Chip>}
            {dim && card.status !== "paused" && <Chip>not counted</Chip>}
          </div>
          {showStrip && card.counts && (
            <div className="pf-strip" role="img" aria-label="Days checked this week">
              {WEEKDAYS.map((d, i) => (
                <i
                  key={i}
                  className={`${card.week_days[i] ? "is-y" : ""}${i === today ? " is-today" : ""}`}
                >
                  {d}
                </i>
              ))}
            </div>
          )}
          <div className="pf-act">
            {card.status === "not_applied" ? (
              onMarkApplied && (
                <button type="button" onClick={() => onMarkApplied(card)}>
                  Mark applied
                </button>
              )
            ) : card.counts && card.due ? (
              <button
                type="button"
                className="pf-primary"
                aria-label={`Open ${card.name} (new tab)`}
                onClick={() => onOpen(card)}
              >
                Open ↗
              </button>
            ) : (
              <>
                {done && onFound && (
                  <button type="button" onClick={() => onFound(card)}>
                    Found something
                  </button>
                )}
                {card.status !== "rejected" && (
                  <button
                    type="button"
                    aria-label={`Open ${card.name} (new tab)`}
                    onClick={() => onOpen(card)}
                  >
                    {done ? "Open again" : "Open"}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        {editing && <ProfileEditor card={card} onDone={() => setEditing(false)} />}
        {children}
      </GlassPanel>
    </li>
  );
}
