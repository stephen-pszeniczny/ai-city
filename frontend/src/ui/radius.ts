// Nested corner rule: outer radius = inner radius + the padding between them.

function checkPadding(padding: number): void {
  if (!(padding >= 0)) throw new RangeError("padding must not be negative");
}

export function outerRadius(inner: number, padding: number): number {
  checkPadding(padding);
  return inner + padding;
}

export function innerRadius(outer: number, padding: number): number {
  checkPadding(padding);
  return Math.max(0, outer - padding);
}
