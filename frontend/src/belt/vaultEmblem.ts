// The Vault's emblem: pure vector shapes in a unit square (the plate is -1 to 1, y up),
// plus the canvas drawing of them. All three designs from the owner's choice sheet are
// laid out; VAULT_LOGO picks the one drawn. Colours are tones, resolved when drawn.
import * as THREE from "three";

export type Tone = "dark" | "gold" | "goldLight" | "core";
type Style = {
  fill?: Tone;
  stroke?: Tone;
  width?: number;
  dash?: [number, number];
  opacity?: number;
  /** Names a part so tests and the drawing can find it. */
  tag?: string;
};
export type EmblemShape =
  | ({ kind: "circle"; cx: number; cy: number; r: number } & Style)
  | ({ kind: "rect"; x: number; y: number; w: number; h: number } & Style)
  | ({
      kind: "ellipse";
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      rotate: number;
    } & Style)
  | ({ kind: "polygon"; points: [number, number][] } & Style)
  | ({ kind: "polyline"; points: [number, number][] } & Style);

/** The owner's choice (2026-12-02): 3, a ring with rising bars and an orbiting satellite. */
export const VAULT_LOGO: 1 | 2 | 3 = 3;

/** Design 3, from the SVG sheet (units there: disc radius 30, orbit half width 42). */
function orbit(): EmblemShape[] {
  const k = 1 / 42;
  // SVG centre (320,160), y down: flip y so up is up.
  const X = (x: number) => (x - 320) * k;
  const Y = (y: number) => -(y - 160) * k;
  const bar = (x: number, top: number): EmblemShape => ({
    kind: "rect",
    x: X(x),
    y: Y(176),
    w: 6 * k,
    h: (176 - top) * k,
    fill: "gold",
    tag: "bar",
  });
  return [
    { kind: "circle", cx: 0, cy: 0, r: 30 * k, fill: "dark", stroke: "gold", width: 3 * k },
    {
      kind: "circle",
      cx: 0,
      cy: 0,
      r: 22 * k,
      stroke: "goldLight",
      width: 1.2 * k,
      dash: [3 * k, 4 * k],
      opacity: 0.7,
    },
    bar(307, 164),
    bar(317, 156),
    bar(327, 146),
    {
      kind: "ellipse",
      cx: 0,
      cy: 0,
      rx: 42 * k,
      ry: 14 * k,
      rotate: (24 * Math.PI) / 180,
      stroke: "goldLight",
      width: 1.8 * k,
      opacity: 0.85,
    },
    { kind: "circle", cx: X(344), cy: Y(140), r: 4.5 * k, fill: "core", tag: "satellite" },
  ];
}

/** Design 1: a hexagon (a bolt head) holding a V and a coin. */
function hexV(): EmblemShape[] {
  const hex = (r: number): [number, number][] =>
    Array.from({ length: 6 }, (_, i) => {
      const a = Math.PI / 6 + (i * Math.PI) / 3;
      return [Math.cos(a) * r, Math.sin(a) * r];
    });
  return [
    { kind: "circle", cx: 0, cy: 0, r: 0.98, fill: "dark" },
    { kind: "polygon", points: hex(0.9), fill: "dark", stroke: "gold", width: 0.09 },
    { kind: "polygon", points: hex(0.68), stroke: "goldLight", width: 0.03, opacity: 0.7 },
    {
      kind: "polyline",
      points: [
        [-0.34, 0.3],
        [0, -0.4],
        [0.34, 0.3],
      ],
      stroke: "gold",
      width: 0.17,
    },
    { kind: "circle", cx: 0, cy: 0.38, r: 0.17, fill: "core", tag: "coin" },
  ];
}

/** Design 2: a shield holding a glowing keyhole. */
function shieldKey(): EmblemShape[] {
  return [
    { kind: "circle", cx: 0, cy: 0, r: 0.98, fill: "dark" },
    {
      kind: "polygon",
      points: [
        [0, 0.85],
        [0.6, 0.62],
        [0.6, 0.0],
        [0.5, -0.35],
        [0, -0.85],
        [-0.5, -0.35],
        [-0.6, 0.0],
        [-0.6, 0.62],
      ],
      fill: "dark",
      stroke: "gold",
      width: 0.08,
    },
    { kind: "circle", cx: 0, cy: 0.18, r: 0.17, fill: "core", tag: "keyhole" },
    {
      kind: "polygon",
      points: [
        [-0.09, 0.12],
        [0.09, 0.12],
        [0.15, -0.4],
        [-0.15, -0.4],
      ],
      fill: "core",
    },
    {
      kind: "polyline",
      points: [
        [0, 0.78],
        [0, 0.55],
      ],
      stroke: "goldLight",
      width: 0.03,
      opacity: 0.6,
    },
  ];
}

export function emblemLayout(logo: 1 | 2 | 3): EmblemShape[] {
  return logo === 1 ? hexV() : logo === 2 ? shieldKey() : orbit();
}

const TEXTURE_SIZE = 512;

/**
 * The emblem on a dark round plate: gold on dark, so the same picture serves as the
 * colour map and the glow map. Built once; a power-of-two canvas with mipmaps.
 * Without a browser (Node tests) it is a one-pixel stand-in.
 */
export function emblemTexture(logo: 1 | 2 | 3 = VAULT_LOGO): THREE.Texture {
  if (typeof document === "undefined") {
    const t = new THREE.DataTexture(new Uint8Array([255, 200, 90, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const s = TEXTURE_SIZE;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const g = c.getContext("2d");
  if (!g) throw new Error("This browser can't draw 2D canvases.");
  const half = s / 2;
  const sc = half * 0.96; // leave a dark rim round the picture
  g.fillStyle = "#05070d";
  g.fillRect(0, 0, s, s);
  const gradient = (a: string, b: string, k: string) => {
    const gr = g.createLinearGradient(half - sc, half - sc, half + sc, half + sc);
    gr.addColorStop(0, a);
    gr.addColorStop(0.45, b);
    gr.addColorStop(1, k);
    return gr;
  };
  const gold = gradient("#fff0b8", "#f0b84a", "#a8741c");
  const tone = (t: Tone): string | CanvasGradient =>
    t === "dark" ? "#0b0f18" : t === "gold" ? gold : t === "goldLight" ? "#ffd98a" : "#fff3c8";
  const P = (x: number, y: number): [number, number] => [half + x * sc, half - y * sc];
  for (const sh of emblemLayout(logo)) {
    g.save();
    g.globalAlpha = sh.opacity ?? 1;
    g.lineCap = g.lineJoin = "round";
    g.beginPath();
    if (sh.kind === "circle") g.arc(...P(sh.cx, sh.cy), sh.r * sc, 0, Math.PI * 2);
    else if (sh.kind === "rect") g.rect(...P(sh.x, sh.y + sh.h), sh.w * sc, sh.h * sc);
    else if (sh.kind === "ellipse")
      g.ellipse(...P(sh.cx, sh.cy), sh.rx * sc, sh.ry * sc, -sh.rotate, 0, Math.PI * 2);
    else {
      sh.points.forEach(([x, y], i) => (i ? g.lineTo(...P(x, y)) : g.moveTo(...P(x, y))));
      if (sh.kind === "polygon") g.closePath();
    }
    if (sh.kind === "circle" && sh.fill === "core") {
      const [cx, cy] = P(sh.cx, sh.cy);
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, sh.r * sc * 2.4);
      gr.addColorStop(0, "#fff7d8");
      gr.addColorStop(0.35, "#ffcf6a");
      gr.addColorStop(1, "rgba(255,207,106,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.arc(cx, cy, sh.r * sc * 2.4, 0, Math.PI * 2);
      g.fill();
    } else if (sh.fill) {
      g.fillStyle = tone(sh.fill);
      g.fill();
    }
    if (sh.stroke) {
      g.strokeStyle = tone(sh.stroke);
      g.lineWidth = (sh.width ?? 0.03) * sc;
      g.setLineDash(sh.dash ? sh.dash.map((d) => d * sc) : []);
      g.stroke();
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 8;
  return t;
}
