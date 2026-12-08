// The robot jobs out right now, shared by the belt scene (which owns the one schedule and says
// what is going on: which asteroid is visited, a screen open, a level-up, a skipped flight) and
// the asteroid desks (which pose their robots from it), like deskLights.ts.
//
// The schedule ticks once a frame, on the first read of that frame, so a desk whose frame runs
// before the scene's still sees this frame's runs (no one-frame flicker on a click).
import type { JobCtx, JobRun, RobotJobSchedule } from "./robotJobSchedule.ts";

const NONE: readonly JobRun[] = [];

export class RobotJobRuns {
  private schedule: RobotJobSchedule | null = null;
  private ctx: JobCtx | null = null;
  private refresh: ((ctx: JobCtx) => void) | null = null;
  private lastT = NaN;
  private runs: readonly JobRun[] = NONE;

  /** Use this schedule; `refresh` updates `ctx` just before each tick. */
  attach(schedule: RobotJobSchedule, ctx: JobCtx, refresh: (ctx: JobCtx) => void): void {
    this.schedule = schedule;
    this.ctx = ctx;
    this.refresh = refresh;
    this.lastT = NaN;
    this.runs = NONE;
  }

  detach(schedule: RobotJobSchedule): void {
    if (this.schedule !== schedule) return;
    this.schedule = null;
    this.ctx = null;
    this.refresh = null;
    this.runs = NONE;
  }

  /** The runs out at `t` (the frame's clock time). Reused: read before the next frame. */
  at(t: number): readonly JobRun[] {
    if (!this.schedule || !this.ctx) return NONE;
    if (t !== this.lastT) {
      this.lastT = t;
      this.refresh?.(this.ctx);
      this.runs = this.schedule.tick(t, this.ctx);
    }
    return this.runs;
  }

  /** This asteroid's run at `t`, or null. */
  runOf(id: string, t: number): JobRun | null {
    for (const r of this.at(t)) if (r.id === id) return r;
    return null;
  }
}

/** The one store the belt scene and its desks share. */
export const robotJobRuns = new RobotJobRuns();
