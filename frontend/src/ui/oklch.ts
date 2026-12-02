// OKLCH colour and gradient helpers: build CSS strings with range checks.

function check(name: string, v: number, min: number, max: number): void {
  if (!Number.isFinite(v) || v < min || v > max) {
    throw new RangeError(`${name} must be between ${min} and ${max}`);
  }
}

/** An oklch() colour: l 0..1, c 0..0.5, h 0..360, optional alpha 0..1. */
export function oklch(l: number, c: number, h: number, alpha?: number): string {
  check("l", l, 0, 1);
  check("c", c, 0, 0.5);
  check("h", h, 0, 360);
  if (alpha === undefined) return `oklch(${l} ${c} ${h})`;
  check("alpha", alpha, 0, 1);
  return `oklch(${l} ${c} ${h} / ${alpha})`;
}

/** A linear gradient that blends in the oklch colour space. */
export function oklchGradient(angleDeg: number, stops: string[]): string {
  if (stops.length < 2) throw new RangeError("a gradient needs at least 2 stops");
  return `linear-gradient(in oklch ${angleDeg}deg, ${stops.join(", ")})`;
}
