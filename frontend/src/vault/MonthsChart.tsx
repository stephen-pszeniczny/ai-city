// The Vault's six-month chart: one stacked bar per month in the source colours, the
// amounts under each month, a dashed gold goal line and a legend. Plain HTML, no library.
import type { IncomeView } from "../api";
import { monthLines, wholeDollars } from "./income";
import { chartLayout, sourceColour } from "./incomeChart";
import { formatCad } from "./sideWork";

const PLOT_HEIGHT = 260;

export function MonthsChart({
  months,
  goalCents,
}: {
  months: IncomeView["months"];
  goalCents: number;
}) {
  const { bars, goalFromTop } = chartLayout(months, goalCents, PLOT_HEIGHT);
  const keys = [...new Set(months.flatMap((m) => m.by_source.map((s) => s.key)))];
  const names = new Map(months.flatMap((m) => m.by_source.map((s) => [s.key, s.name] as const)));
  return (
    <figure className="vchart" aria-label={`Income for the last ${months.length} months against the goal`}>
      <div className="vchart__plot" style={{ height: PLOT_HEIGHT }}>
        {goalFromTop !== null && (
          <div className="vchart__goal" style={{ top: goalFromTop }}>
            <span>goal {formatCad(goalCents)}</span>
          </div>
        )}
        {bars.map((bar, i) => (
          <div key={bar.month} className="vchart__bar">
            <span className="vchart__total num">{wholeDollars(bar.totalCents)}</span>
            <div className="vchart__stack">
              {bar.segments.map((seg) => (
                <i
                  key={seg.key}
                  title={`${names.get(seg.key) ?? seg.key}: ${formatCad(
                    months[i]?.by_source.find((s) => s.key === seg.key)?.cents ?? 0,
                  )}`}
                  style={{
                    height: seg.h,
                    background: `linear-gradient(180deg, color-mix(in oklch, ${sourceColour(seg.key, keys)} 70%, white), ${sourceColour(seg.key, keys)})`,
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="vchart__labels">
        {bars.map((bar, i) => (
          <div key={bar.month} className={`vchart__label${i === bars.length - 1 ? " is-current" : ""}`}>
            <b>{bar.label}</b>
            {monthLines(months[i]?.by_source ?? []).map((line) => (
              <span
                key={line.key}
                className={`num${line.total ? " vchart__sum" : ""}`}
                style={line.total ? undefined : { color: sourceColour(line.key, keys) }}
              >
                {line.text}
              </span>
            ))}
          </div>
        ))}
      </div>
      <figcaption className="vchart__legend">
        {keys.map((k) => (
          <span key={k}>
            <i style={{ background: sourceColour(k, keys) }} aria-hidden="true" />
            {names.get(k)}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
