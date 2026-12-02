// Quality levels for the 3D scene. The level is chosen in look.ts (LOOK.quality.level).

export type QualityLevel = "high" | "balanced";

export type QualityPreset = {
  /** Highest pixel ratio the canvas renders at. */
  dprMax: number;
  /** Multiplier for glow and other post effects (1 = full). */
  effectScale: number;
  /** Multiplier for particle counts (1 = full). */
  particleScale: number;
};

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  high: { dprMax: 2, effectScale: 1, particleScale: 1 },
  balanced: { dprMax: 1.5, effectScale: 0.6, particleScale: 0.5 },
};

/** Any unknown value falls back to "high". */
export function resolveQuality(value: unknown): QualityLevel {
  return value === "balanced" ? "balanced" : "high";
}

export function qualityPreset(level: unknown): QualityPreset {
  return QUALITY_PRESETS[resolveQuality(level)];
}
