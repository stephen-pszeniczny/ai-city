// The day/night fade as plain numbers (no three.js), so tests can run it under node.
import { blend } from "../dayNight.ts";

export type SkyFade = {
  /** The amount (0 day, 1 night) at time t; starts a waiting fade at t. */
  update(t: number): number;
  /** Ask for day or night. A repeat of the running fade is ignored; a different length restarts from here. */
  request(night: boolean, o: { instant?: boolean; seconds?: number }, lastT: number): void;
  amount(): number;
};

export function createSkyFade(defaultSeconds: number): SkyFade {
  let from = 0;
  let to = 0;
  let amount = 0;
  let start: number | null = null;
  let seconds = 0;
  return {
    update(t) {
      if (start === null) start = t;
      amount = blend(from, to, t - start, seconds);
      return amount;
    },
    request(night, { instant, seconds: s }, lastT) {
      const target = night ? 1 : 0;
      const length = instant ? 0 : (s ?? defaultSeconds);
      if (!instant && target === to && (amount === target || length === seconds)) return;
      from = instant ? target : amount;
      to = target;
      seconds = length;
      start = instant ? lastT : null;
      if (instant) amount = target;
    },
    amount: () => amount,
  };
}
