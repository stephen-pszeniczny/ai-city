// The day/night lighting rule as plain numbers (no three.js), so tests can load it.
// Light moves in a straight line from the day values to the night values.
import type { LOOK } from "../look";

export type Lighting = {
  sunIntensity: number;
  sunColour: number;
  fillIntensity: number;
  earthshineIntensity: number;
};

/** What the scene looks like in full daylight. */
export const DAY_LIGHTING: Lighting = {
  sunIntensity: 3.4,
  sunColour: 0xfff1dc,
  fillIntensity: 0.55,
  earthshineIntensity: 0.75,
};

export const NIGHT_SUN_COLOUR = 0x9fb6ff;

/** Mix two 0xRRGGBB colours channel by channel (t 0 = a, 1 = b). */
export function mixHex(a: number, b: number, t: number): number {
  const ch = (shift: number) => {
    const x = (a >> shift) & 0xff;
    const y = (b >> shift) & 0xff;
    return Math.round(x + (y - x) * t);
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Total light: the three intensities added up (used to check night stays readable). */
export function totalLight(l: Lighting): number {
  return l.sunIntensity + l.fillIntensity + l.earthshineIntensity;
}

/** Lighting for a night amount 0 (day) to 1 (night); outside that range or NaN is clamped. */
export function lightingAt(night: number, look: typeof LOOK.dayNight): Lighting {
  const a = Number.isFinite(night) ? Math.min(1, Math.max(0, night)) : night > 0 ? 1 : 0;
  const mix = (day: number, nightValue: number) => Math.max(0, day * (1 - a) + nightValue * a);
  return {
    sunIntensity: mix(DAY_LIGHTING.sunIntensity, look.nightSunStrength),
    sunColour: mixHex(DAY_LIGHTING.sunColour, NIGHT_SUN_COLOUR, a),
    fillIntensity: mix(DAY_LIGHTING.fillIntensity, look.nightFillStrength),
    earthshineIntensity: mix(DAY_LIGHTING.earthshineIntensity, look.earthshineNightStrength),
  };
}
