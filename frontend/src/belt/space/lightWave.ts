// When each city light switches on as night arrives. The shader (earth.ts) repeats this rule.

export type LightWaveLook = { spread: number; megacityLead: number; edge: number; floor: number };

/**
 * The night amount (0..1) at which a light switches on. `jitter` (0..1) is the light's own
 * random offset, `brightness` (0..1) its light-map luminance: big cities lead the wave.
 * Always above zero (none lit in full day) and early enough to finish its switch by full night.
 */
export function lightOnAt(jitter: number, brightness: number, look: LightWaveLook): number {
  const on = look.floor + jitter * look.spread - brightness * look.megacityLead;
  return Math.min(Math.max(on, look.floor), 1 - look.edge);
}
