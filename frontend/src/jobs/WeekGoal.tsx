// The Platforms page's header: how many of the platforms that count were checked this
// week, the last six weeks as small bars, and Open next.
import type { PlatformCard, WeekSummary } from "../api";
import { CapsuleBar, Chip, GlassPanel } from "../ui/Kit";
import { goalText, weekBarHeights } from "./jobs";

export function WeekGoal({
  week,
  next,
  toCheck,
  refresh,
  resume,
  onOpenNext,
}: {
  week: WeekSummary;
  next: PlatformCard | null;
  toCheck: number;
  refresh: number;
  resume: string | null;
  onOpenNext: (card: PlatformCard) => void;
}) {
  const heights = weekBarHeights(week.history);
  const share = week.counted === 0 ? 0 : week.checked / week.counted;
  return (
    <GlassPanel className="pf-hero">
      <h1 className="kit-hero__title">Platforms</h1>
      <div className="pf-goal">
        <span>
          <strong className="num pf-goal__n">{goalText(week.checked, week.counted)}</strong>{" "}
          checked this week · Mon–Sun
        </span>
        <CapsuleBar value={share} label="Platforms checked this week" />
      </div>
      <div className="pf-weeks" role="img" aria-label="Last 6 weeks">
        <span className="pf-weeks__label">last 6 weeks</span>
        <div className="pf-weeks__bars">
          {heights.map((h, i) => (
            <i
              key={week.history[i]!.week_start}
              className={i === heights.length - 1 ? "is-now" : ""}
              style={{ height: `${Math.max(h, 6)}%` }}
            />
          ))}
        </div>
      </div>
      <div className="pf-hero__side">
        {next && (
          <button type="button" className="pf-primary pf-primary--big" onClick={() => onOpenNext(next)}>
            Open next · {next.name} ↗
          </button>
        )}
        <div className="pf-hero__chips">
          {toCheck > 0 && <Chip tone="warn">{toCheck} to check</Chip>}
          {refresh > 0 && (
            <Chip>
              {refresh} profile{refresh === 1 ? "" : "s"} to refresh
            </Chip>
          )}
          {resume && <Chip>Resume {resume}</Chip>}
        </div>
      </div>
    </GlassPanel>
  );
}
