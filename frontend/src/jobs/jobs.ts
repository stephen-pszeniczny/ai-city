// Opportunity Office's small display rules (pure, so they're tested on their own).

const FORWARD = ["found", "applied", "assessment", "accepted", "active", "ended"];
const CAN_REJECT = ["found", "applied", "assessment", "accepted"];

/** Where a logged project can move next: any later step, or rejected before it's active. */
export function nextProjectStatuses(status: string): string[] {
  if (status === "rejected" || status === "ended") return [];
  const at = FORWARD.indexOf(status);
  const later = at < 0 ? [] : FORWARD.slice(at + 1);
  return CAN_REJECT.includes(status) ? [...later, "rejected"] : later;
}

/** "Due today", "Due tomorrow", "Due in 3 days", or "—" for a platform never checked. */
export function checkLabel(card: { next_check_on: string | null }, today: string): string {
  if (card.next_check_on === null) return "—";
  const days = Math.round(
    (Date.parse(`${card.next_check_on}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000,
  );
  if (days <= 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due in ${days} days`;
}

type Pay = {
  pay_cents: number | null;
  currency: string | null;
  pay_usd_cents: number | null;
  pay_cad_cents: number | null;
};

function dollars(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** "$45 USD/hr · $61.20 CAD": the logged pay, then the other currency when the rate is known. */
export function payText(p: Pay): string {
  if (p.pay_cents === null || p.currency === null) return "Pay not set";
  const main = `${dollars(p.pay_cents)} ${p.currency}/hr`;
  const other = p.currency === "USD" ? p.pay_cad_cents : p.pay_usd_cents;
  const otherCurrency = p.currency === "USD" ? "CAD" : "USD";
  return other === null ? main : `${main} · ${dollars(other)} ${otherCurrency}`;
}

// --- The weekly check ---------------------------------------------------------------------

export const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Weekly = { counts: boolean; due: boolean };

/** To check (counts and not yet checked this week), checked, and not counted. */
export function groupPlatforms<T extends Weekly>(cards: T[]) {
  return {
    toCheck: cards.filter((c) => c.counts && c.due),
    checked: cards.filter((c) => c.counts && !c.due),
    notCounted: cards.filter((c) => !c.counts),
  };
}

/** The platform "Open next" goes to: the first one still to check. */
export function nextToOpen<T extends Weekly>(cards: T[]): T | null {
  return groupPlatforms(cards).toCheck[0] ?? null;
}

/** Bar heights (percent) for the last weeks: checked out of counted, 0 when none counted. */
export function weekBarHeights(history: { counted: number; checked: number }[]): number[] {
  return history.map((w) => (w.counted === 0 ? 0 : Math.round((100 * w.checked) / w.counted)));
}

/** "found 3 in 12 checks", "no finds yet" or "not checked yet". */
export function hitRateText(c: { checks_total: number; finds_total: number }): string {
  if (c.checks_total === 0) return "not checked yet";
  if (c.finds_total === 0) return "no finds yet";
  return `found ${c.finds_total} in ${c.checks_total} check${c.checks_total === 1 ? "" : "s"}`;
}

export function goalText(checked: number, counted: number): string {
  return `${checked} of ${counted}`;
}

/** "Checked today" or "Checked Tue" from the Monday-first strip, or null when not checked. */
export function checkedLabel(weekDays: boolean[], today: number): string | null {
  const last = weekDays.lastIndexOf(true);
  if (last < 0) return null;
  return last === today ? "Checked today" : `Checked ${WEEKDAY_NAMES[last]}`;
}

/** Position of a date in the Monday-first week: Monday 0 to Sunday 6. */
export function todayIndex(now: Date = new Date()): number {
  return (now.getDay() + 6) % 7;
}
