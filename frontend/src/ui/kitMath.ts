import { LOOK } from "../belt/look.ts";

// Small helpers shared by the design kit's components (pure, so they're tested alone).

/** A number squeezed into 0..1; anything that isn't a number counts as 0. */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return value === Infinity ? 1 : 0;
  return Math.min(1, Math.max(0, value));
}

/** "43%": a 0..1 value as a whole percent, for widths and labels. */
export function progressPercent(value: number): string {
  return `${Math.round(clamp01(value) * 100)}%`;
}

/** The number shown while counting from `from` to `to`: ease-out cubic over t in 0..1, whole numbers. */
export function countFrame(from: number, to: number, t: number): number {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const eased = 1 - Math.pow(1 - t, 3);
  return Math.round(from + (to - from) * eased);
}

/** How far an edge stretches when pulled `distance` px past its limit: a stiff band that never passes `max`. */
export function rubberBand(distance: number, max: number = LOOK.screens.rubberBandMax): number {
  return max * Math.tanh((distance * 0.1) / max);
}

export type WeekDay = { label: string; day: number; state: "done" | "today" | "ahead" };

/** Monday to Sunday of the week containing `today`. */
export function weekStrip(today: Date): WeekDay[] {
  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const index = (today.getDay() + 6) % 7; // Monday = 0
  return labels.map((label, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - index + i);
    return { label, day: d.getDate(), state: i < index ? "done" : i === index ? "today" : "ahead" };
  });
}
