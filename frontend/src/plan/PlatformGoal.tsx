// Mission Control's strip for Opportunity Office's weekly goal: "N of M platforms checked".
// Two counts only, no platform names, so it needs no Touch ID. Hidden when Opportunity
// Office isn't set up or has nothing that counts.
import { useQuery } from "@tanstack/react-query";

import { getWeekCounts } from "../api";
import { goalText } from "../jobs/jobs";
import { CapsuleBar, GlassPanel } from "../ui/Kit";

export function PlatformGoal() {
  const week = useQuery({ queryKey: ["jobs-week"], queryFn: getWeekCounts, retry: false });
  const { checked, counted } = week.data ?? { checked: null, counted: null };
  if (checked === null || counted === null || counted === 0) return null;
  return (
    <GlassPanel className="plan-page__goal">
      <span>
        Platform checks · <strong className="num">{goalText(checked, counted)}</strong> this week
      </span>
      <CapsuleBar value={checked / counted} label="Platforms checked this week" />
    </GlassPanel>
  );
}
