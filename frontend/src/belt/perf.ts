// Frame meter and frame-rate budget for the 3D scene.
import type { QualityLevel } from "./quality.ts";

export type FrameStats = {
  frames: number;
  avgFps: number;
  p95Ms: number;
  worstMs: number;
};

export const FPS_BUDGET: Record<QualityLevel, { minAvgFps: number }> = {
  high: { minAvgFps: 55 },
  balanced: { minAvgFps: 30 },
};

/** Keeps the last `windowSize` valid frame times (ms). Invalid values are ignored. */
export function createFrameMeter(windowSize = 120) {
  const size = Math.max(1, Math.floor(windowSize));
  const buf: number[] = [];
  let next = 0;
  return {
    push(dtMs: number): void {
      if (!Number.isFinite(dtMs) || dtMs <= 0) return;
      if (buf.length < size) buf.push(dtMs);
      else buf[next] = dtMs;
      next = (next + 1) % size;
    },
    stats(): FrameStats | null {
      if (buf.length === 0) return null;
      const sorted = [...buf].sort((a, b) => a - b);
      const total = buf.reduce((a, b) => a + b, 0);
      const last = sorted.length - 1;
      const p95 = sorted[Math.min(last, Math.ceil(sorted.length * 0.95) - 1)] as number;
      return {
        frames: buf.length,
        avgFps: (buf.length / total) * 1000,
        p95Ms: p95,
        worstMs: sorted[last] as number,
      };
    },
    reset(): void {
      buf.length = 0;
      next = 0;
    },
  };
}

export function withinBudget(stats: FrameStats | null, level: QualityLevel): boolean {
  return stats !== null && stats.avgFps >= FPS_BUDGET[level].minAvgFps;
}
