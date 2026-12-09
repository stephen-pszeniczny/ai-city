// The shape of the snow on one panel's top edge, drawn from a fixed seed so it never changes
// between rebuilds (pure and tested). Coordinates are local to the panel's SVG: x runs from
// `margin` (the panel's left edge) to `margin + width`; y = `top` is the panel's top edge.
import { LOOK } from "../../belt/look.ts";

export type SnowInput = {
  width: number;
  radius: number;
  maxH: number;
  seed: number;
  /** Always one smooth mound (the rail: its width changes, so its shape must not jump). */
  mound?: boolean;
};
export type SnowShape = {
  /** Drift height at each sample (px above the panel's top edge). */
  h: number[];
  /** x of each sample. */
  xs: number[];
  /** How far the snow spills over the front edge at each sample (px). */
  lip: number[];
  /** Length (px) of the roll down the left and right side. */
  cornerLen: [number, number];
  tiny: boolean;
  margin: number;
  top: number;
  /** The drift's top, as a closed path down to the panel's top edge. */
  topPath: string;
  /** The overhang over the front edge, as a closed path. */
  lipPath: string;
  /** The rounded corner rolls (left, right). */
  cornerPaths: [string, string];
};

const MARGIN = 14;

function makeRng(seed: number): () => number {
  let s = Math.max(1, Math.floor(seed) % 2147483647);
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const f2 = (n: number) => n.toFixed(2);
/** An array read that is always a number (the arrays here are sized before they are read). */
const at = (a: readonly number[], i: number): number => a[i] ?? 0;

export function snowShape({ width, radius, maxH, seed, mound }: SnowInput): SnowShape {
  const rnd = makeRng(seed);
  const W = Math.max(0, Number.isFinite(width) ? width : 0);
  const r = Math.max(1, Math.min(radius, W / 2 || 1));
  const m = MARGIN;
  const top = maxH + 10;
  const flat = W - 2 * r;
  const tiny = mound === true || flat < LOOK.snow.narrowFlat;
  const N = tiny ? 9 : Math.max(12, Math.round(W / 9));
  const fx0 = m + r;
  const fx1 = Math.max(fx0, m + W - r);
  const span = fx1 - fx0;
  const xs = Array.from({ length: N }, (_, i) => fx0 + (i * span) / (N - 1));

  const ph = [rnd() * 6, rnd() * 6, rnd() * 6];
  let lumps: [number, number, number | undefined][] = [
    [0.15 + rnd() * 0.7, 0.05 + rnd() * 0.05, undefined],
    [0.15 + rnd() * 0.7, 0.04 + rnd() * 0.04, undefined],
  ];
  const big = W > 360;
  if (big) {
    lumps = [];
    const n = 5 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      lumps.push([
        0.04 + rnd() * 0.92,
        0.025 + rnd() * 0.09,
        (k === 0 ? 0.75 : 0.2 + rnd() * 0.55) * (rnd() < 0.25 ? -0.6 : 1),
      ]);
    }
  }
  const floor = big ? 2.5 : 4;
  const h: number[] = [];
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    if (tiny) {
      h.push(
        Math.min(
          maxH,
          Math.max(
            floor,
            maxH * (0.5 + 0.32 * Math.sin(Math.PI * u) + 0.08 * Math.sin(u * 4 + at(ph, 0))),
          ),
        ),
      );
      continue;
    }
    let v = big
      ? maxH * 0.26 +
        maxH * 0.06 * Math.sin(u * 31 + at(ph, 1)) +
        maxH * 0.04 * Math.sin(u * 67 + at(ph, 2))
      : maxH * 0.42 +
        maxH * 0.14 * Math.sin(u * 8 + at(ph, 0)) +
        maxH * 0.08 * Math.sin(u * 21 + at(ph, 1)) +
        maxH * 0.05 * Math.sin(u * 44 + at(ph, 2));
    for (const [c, w, a] of lumps) v += maxH * (a ?? 0.42) * Math.exp(-Math.pow((u - c) / w, 2));
    const e = Math.min(1, u / 0.08, (1 - u) / 0.08);
    v = v * (0.55 + 0.45 * e);
    h.push(Math.min(maxH, Math.max(floor, v)));
  }

  // The drift's top edge, as smooth quadratic segments.
  let topPath = `M${f2(fx0)} ${f2(top)} L${f2(fx0)} ${f2(top - at(h, 0))}`;
  for (let i = 1; i < N; i++) {
    const x0 = at(xs, i - 1),
      y0 = top - at(h, i - 1),
      x1 = at(xs, i),
      y1 = top - at(h, i);
    topPath += ` Q${f2(x0)} ${f2(y0)} ${f2((x0 + x1) / 2)} ${f2((y0 + y1) / 2)}`;
  }
  topPath += ` L${f2(fx1)} ${f2(top - at(h, N - 1))} L${f2(fx1)} ${f2(top)} Z`;

  // The overhang: smoothed drift height decides how far it spills over the front edge.
  const hAt = (u: number) => {
    const t = Math.max(0, Math.min(1, u)) * (N - 1);
    const i = Math.floor(t),
      f = t - i;
    return at(h, i) + (at(h, Math.min(N - 1, i + 1)) - at(h, i)) * f;
  };
  const M = 64;
  const lipPts: [number, number][] = [];
  const lip: number[] = new Array(N).fill(0);
  for (let i = 0; i <= M; i++) {
    const x = fx1 - (i * span) / M;
    const u = span > 0 ? (x - fx0) / span : 0;
    let acc = 0,
      wsum = 0;
    for (let k = -3; k <= 3; k++) {
      const wk = Math.exp((-k * k) / 4);
      acc += hAt(u + k * 0.012) * wk;
      wsum += wk;
    }
    const hv = acc / wsum;
    const o =
      1.3 +
      Math.max(0, hv - maxH * 0.38) * 0.62 +
      0.9 * (Math.sin(u * 11 + at(ph, 0)) * 0.5 + 0.5) * (hv / maxH);
    lipPts.push([x, top + o]);
  }
  for (let i = 0; i < N; i++) {
    // offset at each drift sample, read from the lip curve
    const idx = Math.round(((fx1 - (xs[i] ?? fx1)) / (span || 1)) * M);
    lip[i] = (lipPts[Math.max(0, Math.min(M, idx))]?.[1] ?? top) - top;
  }
  const first = lipPts[0] ?? [fx1, top];
  let lipPath = `M${f2(fx1)} ${f2(top)} L${f2(first[0])} ${f2(first[1])}`;
  for (let i = 1; i < lipPts.length; i++) {
    const [pa, pb] = lipPts[i - 1] ?? first,
      [a, b] = lipPts[i] ?? first;
    lipPath += ` Q${f2(pa)} ${f2(pb)} ${f2((pa + a) / 2)} ${f2((pb + b) / 2)}`;
  }
  lipPath += ` L${f2(fx0)} ${f2(top)} Z`;

  // Short thick rolls at the rounded corners.
  const { cornerRollMin, cornerRollMax } = LOOK.snow;
  const cornerLen: [number, number] = [0, 0];
  const corner = (side: -1 | 1): string => {
    const cx = side < 0 ? m + r : m + W - r,
      cy = top + r;
    const t0 = (side < 0 ? h[0] : h[N - 1]) ?? 0;
    const ts = Math.max(4.5, t0 * 0.85);
    const Ld = cornerRollMin + rnd() * (cornerRollMax - cornerRollMin);
    cornerLen[side < 0 ? 0 : 1] = Ld;
    const steps = 14;
    let p = "";
    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      const ang = side < 0 ? -Math.PI / 2 - (f * Math.PI) / 2 : -Math.PI / 2 + (f * Math.PI) / 2;
      const Rr = r + t0 + (ts - t0) * f;
      p += `${k ? " L" : "M"}${f2(cx + Rr * Math.cos(ang))} ${f2(cy + Rr * Math.sin(ang))}`;
    }
    const ex = side < 0 ? m : m + W;
    for (let k = 1; k <= 12; k++) {
      const s = k / 12;
      const t = ts * Math.pow(1 - s * s, 0.9) + 1.2;
      p += ` L${f2(ex + side * t)} ${f2(cy + s * Ld)}`;
    }
    p += ` Q${f2(ex + side * 1.6)} ${f2(cy + Ld + 4.5)} ${f2(ex - side * 0.8)} ${f2(cy + Ld + 1)} L${f2(ex - side * 0.8)} ${f2(cy)}`;
    for (let k = 0; k <= steps; k++) {
      const f = 1 - k / steps;
      const ang = side < 0 ? -Math.PI / 2 - (f * Math.PI) / 2 : -Math.PI / 2 + (f * Math.PI) / 2;
      const Rr = r - 0.8;
      p += ` L${f2(cx + Rr * Math.cos(ang))} ${f2(cy + Rr * Math.sin(ang))}`;
    }
    return p + " Z";
  };
  const cornerPaths: [string, string] = [corner(-1), corner(1)];

  return { h, xs, lip, cornerLen, tiny, margin: m, top, topPath, lipPath, cornerPaths };
}

/** Drift height at a panel-local x (the SVG's coordinates), clamped to the panel. */
export function surfaceAt(shape: SnowShape, x: number): number {
  const { xs, h } = shape;
  const x0 = xs[0] ?? 0,
    x1 = xs[xs.length - 1] ?? 0;
  if (x <= x0) return h[0] ?? 0;
  if (x >= x1) return h[h.length - 1] ?? 0;
  const step = (x1 - x0) / (xs.length - 1) || 1;
  const t = (x - x0) / step;
  const i = Math.floor(t),
    f = t - i;
  const a = h[i] ?? 0,
    b = h[Math.min(h.length - 1, i + 1)] ?? a;
  return a + (b - a) * f;
}
