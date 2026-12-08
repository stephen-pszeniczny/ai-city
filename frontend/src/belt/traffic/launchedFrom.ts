// The Post Office hangars' launches, handed from the traffic to the robot jobs. One way only: the
// traffic schedule never waits for, hears from or is changed by the robots.
import type { Flight } from "./trafficSchedule.ts";

/** Spot names ("mail:0", "mail:1"): the Post Office hangar each rocket in `launched` left from. */
export function hangarLaunches(launched: readonly Flight[], out: string[]): string[] {
  for (const f of launched) {
    // Ambient spots 0 and 1 are the hangars; a rocket that leaves a spot doesn't stay there.
    if ((f.spot === 0 || f.spot === 1) && !f.stays) out.push(`mail:${f.spot}`);
  }
  return out;
}

const pending: string[] = [];

/** The traffic: records this tick's hangar launches. */
export function publishLaunches(launched: readonly Flight[]): void {
  hangarLaunches(launched, pending);
}

/** The robot jobs: the hangar launches since the last call, into `out` (cleared first). */
export function takeLaunches(out: string[]): string[] {
  out.length = 0;
  out.push(...pending);
  pending.length = 0;
  return out;
}
