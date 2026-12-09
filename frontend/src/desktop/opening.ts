// Pure timing for opening and closing a computer page. Times are seconds since the phase began.
import { LOOK } from "../belt/look.ts";

export type ScreenPhase = "opening" | "open" | "closing";
export type OpeningFrame = { glow: number; page: number; sceneVisible: boolean };
type Timing = typeof LOOK.screens.opening;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const ramp = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));

export function openingFrame(
  phase: ScreenPhase,
  t: number,
  reducedMotion: boolean,
  timing: Timing = LOOK.screens.opening,
): OpeningFrame {
  if (phase === "open") return { glow: 0, page: 1, sceneVisible: false };
  if (reducedMotion) {
    const k = ramp(t, 0, timing.reducedFade);
    const page = phase === "opening" ? k : 1 - k;
    return { glow: 0, page, sceneVisible: phase === "closing" || page < 1 };
  }
  if (phase === "opening") {
    const glow =
      t < timing.glowPeak
        ? ramp(t, timing.glowStart, timing.glowPeak)
        : 1 - ramp(t, timing.glowPeak, timing.glowEnd);
    const page = ramp(t, timing.pageStart, timing.pageEnd);
    return { glow, page, sceneVisible: page < 1 };
  }
  const half = timing.closeFade / 2;
  const glow = t < half ? 0.6 * ramp(t, 0, half) : 0.6 * (1 - ramp(t, half, timing.closeFade * 2));
  return { glow, page: 1 - ramp(t, 0, timing.closeFade), sceneVisible: true };
}

export function phaseDone(
  phase: ScreenPhase,
  t: number,
  reducedMotion: boolean,
  timing: Timing = LOOK.screens.opening,
): boolean {
  if (phase === "open") return false;
  if (reducedMotion) return t >= timing.reducedFade;
  return t >= (phase === "opening" ? timing.glowEnd : timing.closeFade * 2);
}

/** The 3D scene draws unless the window is hidden or the page fully covers it. A camera flight
 *  still under way keeps it drawing: the flight only ends from a drawn frame. */
export function canvasFrameloop(
  pageHidden: boolean,
  pageCovers: boolean,
  flying = false,
): "always" | "never" {
  return pageHidden || (pageCovers && !flying) ? "never" : "always";
}

/** The page takes clicks and keys only once it is fully open, never while fading in or out. */
export function pageInteractive(phase: ScreenPhase): boolean {
  return phase === "open";
}
