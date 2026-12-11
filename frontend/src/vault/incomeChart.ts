// Layout and colours for the Vault's month chart (pure, tested in tests/incomeChart.test.ts).

import { formatMonth, stackSegments } from "./income.ts";

const FIXED: Record<string, string> = { main_job: "#e8c46a", extra: "#7fd8a4" };
const PLATFORM_COLOURS = ["#5b8bff", "#c58aff", "#ff9f7a", "#4fd1c5"];

/** A source's colour: fixed for the main job and extras; platforms take the palette in
 * the order they appear in `allKeys`, so a platform keeps its colour in every month. */
export function sourceColour(key: string, allKeys: readonly string[]): string {
  const fixed = FIXED[key];
  if (fixed) return fixed;
  const platforms = allKeys.filter((k) => !FIXED[k]);
  const at = Math.max(0, platforms.indexOf(key));
  return PLATFORM_COLOURS[at % PLATFORM_COLOURS.length] ?? "#5b8bff";
}

type MonthIn = {
  month: string;
  by_source: { key: string; cents: number }[];
  total_cents: number;
};

/** Bars in plot units (y grows downwards, `height` is the plot height). Scale is the
 * tallest of the goal and the biggest month, plus 8% headroom. */
export function chartLayout(
  months: readonly MonthIn[],
  goalCents: number,
  height: number,
): {
  goalFromTop: number | null;
  bars: {
    month: string;
    label: string;
    totalCents: number;
    segments: { key: string; y: number; h: number }[];
  }[];
} {
  const scale = Math.max(goalCents, ...months.map((m) => m.total_cents), 1) * 1.08;
  return {
    goalFromTop: goalCents > 0 ? height - (goalCents / scale) * height : null,
    bars: months.map((m) => ({
      month: m.month,
      label: formatMonth(m.month),
      totalCents: m.total_cents,
      segments: stackSegments(m.by_source, scale, height),
    })),
  };
}
