// Moving wall panels for the station: flush, framed status displays (labelled level bars and
// dials, a slow telemetry trace and a grid of subsystem lamps) under faint scan lines. Two shared
// textures are redrawn about twelve times a second (slowly, scaled by LOOK.station.wallPanelMotion)
// and used by every panel, so many panels cost the same as two. The canvases are half size on
// Balanced.
import { useFrame, type ThreeElements } from "@react-three/fiber";
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";

import { shouldAnimate } from "../belt/hold";
import { useHold } from "../belt/HoldContext";

import { LOOK, motionScale } from "../belt/look";
import { panelCanvasSize } from "./roomParts";

type PanelTextures = { bars: THREE.CanvasTexture; wave: THREE.CanvasTexture };
const Ctx = createContext<PanelTextures | null>(null);

/** The panel canvases' drawing size (the drawers draw in these units). */
export const W = 256;
export const H = 384;

function canvas() {
  const { width, height } = panelCanvasSize(LOOK.quality.level);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const g = c.getContext("2d");
  if (!g) throw new Error("This browser can't draw 2D canvases.");
  // Draw in the full-size units (W by H) whatever the canvas size.
  g.setTransform(width / W, 0, 0, height / H, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { g, t };
}

const font = (size: number, weight = 600) =>
  `${weight} ${size}px -apple-system, 'Helvetica Neue', Arial, sans-serif`;

/** A flush display's frame: dark glass, a header with a label and a status dot, a thin edge. */
function frame(g: CanvasRenderingContext2D, label: string, t: number) {
  g.fillStyle = "#060a14";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "rgba(138, 164, 255, 0.10)";
  g.fillRect(0, 0, W, 34);
  g.fillStyle = "rgba(245, 245, 247, 0.8)";
  g.font = font(15, 700);
  g.textAlign = "left";
  g.fillText(label, 14, 23);
  g.fillStyle = Math.sin(t * 1.2) > -0.4 ? "#30d158" : "rgba(48, 209, 88, 0.35)";
  g.beginPath();
  g.arc(W - 20, 17, 5, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(138, 164, 255, 0.35)";
  g.lineWidth = 2;
  g.strokeRect(3, 3, W - 6, H - 6);
}

/** Faint horizontal scan lines and a soft darkening towards the edges, over a finished picture. */
function scanLines(g: CanvasRenderingContext2D) {
  g.fillStyle = "rgba(0, 0, 0, 0.2)";
  for (let y = 36; y < H; y += 4) g.fillRect(0, y, W, 1.5);
  const v = g.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, "rgba(0, 0, 0, 0.18)");
  v.addColorStop(0.2, "rgba(0, 0, 0, 0)");
  v.addColorStop(0.85, "rgba(0, 0, 0, 0)");
  v.addColorStop(1, "rgba(0, 0, 0, 0.3)");
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
}

/** A slow, smooth value in 0..1 that stays mostly high (a healthy system): never jumpy. */
const level = (t: number, i: number) =>
  0.78 + 0.16 * Math.sin(t * (0.11 + i * 0.037) + i * 1.9) + 0.05 * Math.sin(t * 0.5 + i);

const BAR_LABELS = ["PWR", "OXY", "H2O", "TMP", "NAV", "COM"];

export function drawBars(g: CanvasRenderingContext2D, t: number) {
  frame(g, "LIFE SUPPORT", t);
  // Six labelled level bars.
  for (let i = 0; i < 6; i++) {
    const v = level(t, i);
    const x = 18 + i * 38;
    g.fillStyle = "rgba(255, 255, 255, 0.07)";
    g.fillRect(x, 52, 24, 150);
    g.fillStyle = v > 0.96 ? "#ffb340" : i % 3 === 0 ? "#64d2ff" : "#30d158";
    g.fillRect(x, 52 + 150 * (1 - v), 24, 150 * v);
    g.fillStyle = "rgba(245, 245, 247, 0.65)";
    g.font = font(11, 600);
    g.textAlign = "center";
    g.fillText(BAR_LABELS[i] ?? "", x + 12, 218);
  }
  // Two dials: pressure and temperature, with slow needles.
  [
    ["PRESS", 0.08],
    ["TEMP", 0.12],
  ].forEach(([label, speed], k) => {
    const cx = 70 + k * 116;
    const cy = 300;
    g.strokeStyle = "rgba(245, 245, 247, 0.3)";
    g.lineWidth = 5;
    g.beginPath();
    g.arc(cx, cy, 42, Math.PI, 0);
    g.stroke();
    const a = Math.PI + (0.5 + 0.18 * Math.sin(t * Number(speed) * 6 + k)) * Math.PI;
    g.strokeStyle = k ? "#ffb340" : "#8aa4ff";
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * 38, cy + Math.sin(a) * 38);
    g.stroke();
    g.fillStyle = "rgba(245, 245, 247, 0.65)";
    g.font = font(11, 600);
    g.textAlign = "center";
    g.fillText(String(label), cx, cy + 22);
  });
  // Systems row: all nominal, one lamp breathing.
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i === 5 && Math.sin(t * 0.8) > 0.2 ? "#ffb340" : "#30d158";
    g.globalAlpha = i === 5 ? 1 : 0.85;
    g.beginPath();
    g.arc(28 + i * 28, 358, 6, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  scanLines(g);
}

export function drawWave(g: CanvasRenderingContext2D, t: number) {
  frame(g, "TELEMETRY", t);
  // Slowly scrolling signal trace over a grid.
  g.strokeStyle = "rgba(100, 210, 255, 0.18)";
  g.lineWidth = 1;
  for (let y = 56; y < 190; y += 26) {
    g.beginPath();
    g.moveTo(14, y);
    g.lineTo(W - 14, y);
    g.stroke();
  }
  g.strokeStyle = "#64d2ff";
  g.lineWidth = 2.5;
  g.beginPath();
  for (let x = 14; x < W - 14; x += 3) {
    const y = 122 + Math.sin(x * 0.05 + t * 1.2) * 26 * Math.sin(x * 0.011 + t * 0.2);
    if (x === 14) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  // A grid of subsystems: mostly nominal, a few on standby.
  const names = ["GNC", "ECS", "EPS", "COM", "DAT", "THM"];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 6; c++) {
      const i = r * 6 + c;
      const standby = (i * 7 + 3) % 9 === 0;
      g.fillStyle = standby ? "rgba(255, 179, 64, 0.8)" : "rgba(48, 209, 88, 0.75)";
      g.fillRect(16 + c * 38, 210 + r * 36, 30, 26);
      g.fillStyle = "rgba(6, 10, 20, 0.85)";
      g.font = font(10, 700);
      g.textAlign = "center";
      g.fillText(names[c] ?? "", 31 + c * 38, 227 + r * 36);
    }
  }
  scanLines(g);
}

/** Provides the two shared, moving panel textures to every <WallPanel> inside. */
export function PanelTexturesProvider({ children }: { children: ReactNode }) {
  const reducedMotion = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const parts = useMemo(() => ({ bars: canvas(), wave: canvas() }), []);
  useEffect(
    () => () => {
      parts.bars.t.dispose();
      parts.wave.t.dispose();
    },
    [parts],
  );
  const next = useRef(0);
  const hold = useHold();
  useFrame((state) => {
    if (!shouldAnimate({ hold, inView: true, keepMoving: false })) return;
    const now = state.clock.elapsedTime;
    if (now < next.current) return;
    next.current = now + 0.08;
    const t = now * LOOK.station.wallPanelMotion * motionScale(reducedMotion);
    drawBars(parts.bars.g, t);
    drawWave(parts.wave.g, t);
    parts.bars.t.needsUpdate = true;
    parts.wave.t.needsUpdate = true;
  });
  const value = useMemo(() => ({ bars: parts.bars.t, wave: parts.wave.t }), [parts]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** One flush display showing the bars or wave texture: a slim dark bezel, a thin light edge. Faces +z. */
export function WallPanel({
  kind,
  width = 0.6,
  height = 0.9,
  ...rest
}: {
  kind: "bars" | "wave";
  width?: number;
  height?: number;
} & ThreeElements["group"]) {
  const tex = useContext(Ctx);
  const mats = useMemo(() => {
    const screen = new THREE.MeshBasicMaterial({ map: tex?.[kind] ?? null, toneMapped: false });
    screen.color.setScalar(LOOK.interiors.room.panelBrightness);
    return {
      screen,
      frame: new THREE.MeshStandardMaterial({ color: 0x151922, roughness: 0.35, metalness: 0.8 }),
      edge: new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x8aa4ff).multiplyScalar(1.2 * LOOK.interiors.room.stripLight),
        toneMapped: false,
      }),
    };
  }, [tex, kind]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  return (
    <group {...rest}>
      <mesh position={[0, 0, -0.012]} material={mats.frame}>
        <boxGeometry args={[width + 0.06, height + 0.06, 0.03]} />
      </mesh>
      <mesh position={[0, -height / 2 - 0.024, 0.004]} material={mats.edge}>
        <boxGeometry args={[width * 0.6, 0.006, 0.01]} />
      </mesh>
      <mesh position={[0, 0, 0.004]} material={mats.screen}>
        <planeGeometry args={[width, height]} />
      </mesh>
    </group>
  );
}
