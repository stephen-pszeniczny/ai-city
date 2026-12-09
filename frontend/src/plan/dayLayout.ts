// Lays out one day of the Daily plan as a calendar-style timeline: which hours to
// show, where each block goes (with side-by-side lanes for overlaps), how much of the
// day is done, and the hour labels. Pure, so it is tested on its own.

type Span = { start: string; end: string };
type Win = { from: number; to: number };

const HOUR = 60;
const MIN_SPAN = 6 * HOUR;

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** Whole hours around the blocks; short days get a lead-in hour and at least six hours. */
export function dayWindow(blocks: readonly Span[]): Win {
  if (blocks.length === 0) return { from: 8 * HOUR, to: 18 * HOUR };
  let from = Math.floor(Math.min(...blocks.map((b) => minutes(b.start))) / HOUR) * HOUR;
  let to = Math.ceil(Math.max(...blocks.map((b) => minutes(b.end))) / HOUR) * HOUR;
  to = Math.min(to, 24 * HOUR);
  if (to - from < MIN_SPAN) {
    from = Math.max(0, from - HOUR);
    to = from + MIN_SPAN;
    if (to > 24 * HOUR) {
      to = 24 * HOUR;
      from = to - MIN_SPAN;
    }
  }
  return { from, to };
}

export type Placed = { id: number; top: number; height: number; lane: number; lanes: number };

/** Percent position of each block in the window; overlapping blocks share lanes. */
export function placeBlocks(blocks: readonly (Span & { id: number })[], win: Win): Placed[] {
  const span = win.to - win.from;
  const items = blocks
    .map((b) => ({
      id: b.id,
      from: Math.max(minutes(b.start), win.from),
      to: Math.min(minutes(b.end), win.to),
    }))
    .filter((b) => b.to > b.from);

  // Lanes: sweep by start time; a cluster ends when nothing is still running.
  const order = [...items].sort((a, b) => a.from - b.from || a.to - b.to);
  const lane = new Map<number, number>();
  const lanesOf = new Map<number, number>();
  let cluster: typeof items = [];
  let laneEnds: number[] = [];
  const close = () => {
    for (const c of cluster) lanesOf.set(c.id, laneEnds.length);
    cluster = [];
    laneEnds = [];
  };
  for (const it of order) {
    if (cluster.length > 0 && laneEnds.every((end) => end <= it.from)) close();
    let l = laneEnds.findIndex((end) => end <= it.from);
    if (l === -1) l = laneEnds.length;
    laneEnds[l] = it.to;
    lane.set(it.id, l);
    cluster.push(it);
  }
  close();

  return items.map((b) => ({
    id: b.id,
    top: ((b.from - win.from) / span) * 100,
    height: ((b.to - b.from) / span) * 100,
    lane: lane.get(b.id) ?? 0,
    lanes: lanesOf.get(b.id) ?? 1,
  }));
}

/** Blocks finished so far: all of a past day, none of a future one, today by the clock. */
export function dayProgress(
  blocks: readonly Span[],
  nowMinutes: number,
  when: "past" | "today" | "future",
): { done: number; total: number; value: number } {
  const total = blocks.length;
  const done =
    when === "past"
      ? total
      : when === "future"
        ? 0
        : blocks.filter((b) => minutes(b.end) <= nowMinutes).length;
  return { done, total, value: total > 0 ? done / total : 0 };
}

/** One label per whole hour inside the window ("1" for 13:00), with its percent position. */
export function hourMarks(win: Win): { label: string; top: number }[] {
  const span = win.to - win.from;
  const marks: { label: string; top: number }[] = [];
  for (let m = Math.ceil(win.from / HOUR) * HOUR; m < win.to; m += HOUR) {
    marks.push({ label: String(((m / HOUR + 11) % 12) + 1), top: ((m - win.from) / span) * 100 });
  }
  return marks;
}
