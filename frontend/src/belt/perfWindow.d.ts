/// <reference types="vite/client" />
import type { FrameStats } from "./perf.ts";

declare global {
  interface Window {
    /** Dev builds only: frame statistics for the last frames. */
    __aicityPerf?: () => FrameStats | null;
  }
}
