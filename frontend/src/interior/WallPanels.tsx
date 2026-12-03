// Moving wall panels for the station: flush, framed status displays (labelled level bars and
// dials, a slow telemetry trace and a grid of subsystem lamps, a route map, lock states and so on)
// under faint scan lines. One shared texture per kind, made when the first panel of that kind
// mounts, is redrawn about twelve times a second (slowly, scaled by LOOK.station.wallPanelMotion)
// and used by every panel of that kind, so a kind costs one canvas however many panels show it. The
// redraw stops while the interior is hidden (the camera is outside the station). The canvases are
// half size on Balanced.
import { useFrame, type ThreeElements } from "@react-three/fiber";
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";

import { shouldAnimate, visibleUp } from "../belt/hold";
import { useHold } from "../belt/HoldContext";

import { LOOK, motionScale } from "../belt/look";
import { isClassic, PANEL_DESIGN, type PanelKind } from "./panelKinds";
import { panelCanvasSize } from "./roomParts";

type Drawer = (g: CanvasRenderingContext2D, t: number) => void;
type PanelTextures = { get: (kind: PanelKind) => THREE.CanvasTexture };
const Ctx = createContext<PanelTextures | null>(null);

/** The panel canvases' drawing size (the drawers draw in these units). */
export const W = 256;
export const H = 384;

function canvas(kind: PanelKind) {
  const design = isClassic(kind) ? PANEL_DESIGN.classic : PANEL_DESIGN.room;
  const { width, height } = panelCanvasSize(LOOK.quality.level);
  // The room panels' canvas matches their 1.0 x 1.35 shape (same width, 346/384 of the height).
  const h = Math.round((height * design.h) / H);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) throw new Error("This browser can't draw 2D canvases.");
  // Draw in the design units whatever the canvas size.
  g.setTransform(width / design.w, 0, 0, h / design.h, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { g, t };
}

const font = (size: number, weight = 600) =>
  `${weight} ${size}px -apple-system, 'Helvetica Neue', Arial, sans-serif`;

/** A flush display's frame: dark glass, a header with a label and a status dot, a thin edge. */
function frame(g: CanvasRenderingContext2D, label: string, t: number, h = H) {
  g.fillStyle = "#060a14";
  g.fillRect(0, 0, W, h);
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
  g.strokeRect(3, 3, W - 6, h - 6);
}

/** Faint horizontal scan lines and a soft darkening towards the edges, over a finished picture. */
function scanLines(g: CanvasRenderingContext2D, h = H) {
  g.fillStyle = "rgba(0, 0, 0, 0.2)";
  for (let y = 36; y < h; y += 4) g.fillRect(0, y, W, 1.5);
  const v = g.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, "rgba(0, 0, 0, 0.18)");
  v.addColorStop(0.2, "rgba(0, 0, 0, 0)");
  v.addColorStop(0.85, "rgba(0, 0, 0, 0)");
  v.addColorStop(1, "rgba(0, 0, 0, 0.3)");
  g.fillStyle = v;
  g.fillRect(0, 0, W, h);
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

const RH = PANEL_DESIGN.room.h;
const label = (
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size = 12,
  align: CanvasTextAlign = "left",
  color = "rgba(245, 245, 247, 0.7)",
) => {
  g.fillStyle = color;
  g.font = font(size, 600);
  g.textAlign = align;
  g.fillText(text, x, y);
};

function drawNav(g: CanvasRenderingContext2D, t: number) {
  frame(g, "NAVIGATION", t, RH);
  const cx = 128;
  const cy = 150;
  g.strokeStyle = "rgba(100, 210, 255, 0.25)";
  g.lineWidth = 1;
  for (const r of [30, 60, 90]) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(cx - 100, cy);
  g.lineTo(cx + 100, cy);
  g.moveTo(cx, cy - 100);
  g.lineTo(cx, cy + 100);
  g.stroke();
  // belt rocks drifting round the station, slowly
  for (let i = 0; i < 14; i++) {
    const a = t * 0.05 + i * 0.45;
    const r = 62 + (i % 4) * 9;
    g.fillStyle = i % 5 === 0 ? "#ffb340" : "rgba(138, 164, 255, 0.85)";
    g.beginPath();
    g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, i % 3 ? 2.5 : 3.5, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#64d2ff";
  g.beginPath();
  g.arc(cx, cy, 5, 0, Math.PI * 2);
  g.fill();
  // sweep line
  const sw = t * 0.3;
  g.strokeStyle = "rgba(48, 209, 88, 0.6)";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + Math.cos(sw) * 95, cy + Math.sin(sw) * 95);
  g.stroke();
  label(g, "HDG 042", 18, 290, 13);
  label(g, "ORBIT STABLE", 18, 312, 13, "left", "#30d158");
  label(g, "TRK 14", 238, 290, 13, "right");
  scanLines(g, RH);
}

function drawStation(g: CanvasRenderingContext2D, t: number) {
  frame(g, "STATION STATUS", t, RH);
  const rows = ["HULL", "HATCH", "DOCK", "HUB", "RING", "ARRAYS", "HALLS"];
  rows.forEach((name, i) => {
    const y = 58 + i * 38;
    label(g, name, 18, y + 14, 13);
    g.fillStyle = "rgba(255, 255, 255, 0.08)";
    g.fillRect(96, y + 2, 100, 12);
    g.fillStyle = "#30d158";
    g.fillRect(96, y + 2, 100 * (0.9 + 0.08 * Math.sin(t * 0.1 + i)), 12);
    g.fillStyle = i === 2 && Math.sin(t * 0.4) > 0.5 ? "#ffb340" : "#30d158";
    g.beginPath();
    g.arc(226, y + 8, 6, 0, Math.PI * 2);
    g.fill();
  });
  scanLines(g, RH);
}

function drawComms(g: CanvasRenderingContext2D, t: number) {
  frame(g, "COMMS", t, RH);
  for (let i = 0; i < 5; i++) {
    const on = i < 4;
    g.fillStyle = on ? "#64d2ff" : "rgba(255, 255, 255, 0.15)";
    g.fillRect(24 + i * 14, 110 - i * 14, 9, 14 + i * 14);
  }
  label(g, "SIGNAL", 110, 100, 13);
  label(g, "STRONG", 110, 120, 13, "left", "#30d158");
  ["BELT", "EARTH", "DOCK", "RELAY"].forEach((name, i) => {
    const y = 160 + i * 36;
    label(g, name, 24, y + 14, 13);
    g.strokeStyle = "rgba(100, 210, 255, 0.5)";
    g.lineWidth = 2;
    g.beginPath();
    for (let x = 100; x < 232; x += 3) {
      const yy = y + 8 + Math.sin(x * 0.12 + t * 0.9 + i * 2) * 6 * Math.sin(x * 0.02 + i);
      if (x === 100) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.stroke();
  });
  scanLines(g, RH);
}

function drawPower(g: CanvasRenderingContext2D, t: number) {
  frame(g, "POWER", t, RH);
  label(g, "SOLAR OUTPUT", 18, 58, 12);
  g.strokeStyle = "#ffb340";
  g.lineWidth = 2.5;
  g.beginPath();
  for (let x = 18; x < 238; x += 3) {
    const y = 130 - Math.max(0, Math.sin((x / 220) * Math.PI + t * 0.05)) * 50 - 4;
    if (x === 18) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  label(g, "BATTERY", 18, 190, 12);
  const v = 0.82 + 0.05 * Math.sin(t * 0.07);
  g.fillStyle = "rgba(255, 255, 255, 0.08)";
  g.fillRect(18, 200, 220, 22);
  g.fillStyle = "#30d158";
  g.fillRect(18, 200, 220 * v, 22);
  label(g, `${Math.round(v * 100)}%`, 238, 240, 13, "right");
  for (let i = 0; i < 6; i++) {
    g.fillStyle = "rgba(48, 209, 88, 0.8)";
    g.fillRect(18 + i * 38, 270, 30, 40);
    label(g, `A${i + 1}`, 33 + i * 38, 294, 11, "center", "rgba(6, 10, 20, 0.9)");
  }
  scanLines(g, RH);
}

function drawOrbit(g: CanvasRenderingContext2D, t: number) {
  frame(g, "BELT WATCH", t, RH);
  [
    "ASTEROID 1",
    "ASTEROID 2",
    "ASTEROID 3",
    "ASTEROID 4",
    "ASTEROID 5",
    "ASTEROID 6",
    "ASTEROID 7",
  ].forEach((name, i) => {
    const y = 56 + i * 38;
    label(g, name, 18, y + 14, 12);
    g.fillStyle = "rgba(255, 255, 255, 0.08)";
    g.fillRect(118, y + 4, 90, 8);
    const p = (t * 0.01 * (1 + i * 0.3) + i * 0.17) % 1;
    g.fillStyle = "#64d2ff";
    g.beginPath();
    g.arc(118 + 90 * p, y + 8, 5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#30d158";
    g.beginPath();
    g.arc(226, y + 8, 5, 0, Math.PI * 2);
    g.fill();
  });
  scanLines(g, RH);
}

function drawSecurity(g: CanvasRenderingContext2D, t: number) {
  frame(g, "VAULT SECURITY", t, RH);
  // a padlock
  g.strokeStyle = "#d19a35";
  g.lineWidth = 12;
  g.beginPath();
  g.arc(128, 128, 36, Math.PI, 0);
  g.stroke();
  g.fillStyle = "#d19a35";
  g.fillRect(80, 128, 96, 76);
  g.fillStyle = "#060a14";
  g.beginPath();
  g.arc(128, 160, 10, 0, Math.PI * 2);
  g.fill();
  g.fillRect(124, 160, 8, 26);
  label(g, "LOCKED", 128, 250, 20, "center", "#30d158");
  label(g, "SEAL INTACT", 128, 280, 13, "center");
  g.fillStyle = Math.sin(t * 0.8) > 0 ? "#30d158" : "rgba(48, 209, 88, 0.35)";
  g.beginPath();
  g.arc(128, 310, 6, 0, Math.PI * 2);
  g.fill();
  scanLines(g, RH);
}

function drawLocks(g: CanvasRenderingContext2D, t: number) {
  frame(g, "LOCK STATES", t, RH);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      const i = r * 3 + c;
      const x = 52 + c * 76;
      const y = 84 + r * 62;
      g.strokeStyle = "rgba(209, 154, 53, 0.9)";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(x, y, 22, 0, Math.PI * 2);
      g.stroke();
      const a = (i % 2 ? 0.3 : 0) + Math.sin(t * 0.05 + i) * 0.04;
      g.fillStyle = "#d19a35";
      g.fillRect(x - 3 + Math.cos(a) * 0, y - 16, 6, 32);
      label(g, `B${i + 1}`, x, y + 40, 10, "center");
    }
  }
  scanLines(g, RH);
}

function drawAccess(g: CanvasRenderingContext2D, t: number) {
  frame(g, "ACCESS LOG", t, RH);
  const times = ["09:02", "09:14", "10:31", "11:05", "12:48", "13:20", "14:09"];
  times.forEach((time, i) => {
    const y = 58 + i * 38;
    label(g, time, 18, y + 14, 14);
    label(g, "OPEN", 90, y + 14, 12);
    label(g, "CLOSED", 136, y + 14, 12, "left", "rgba(245, 245, 247, 0.5)");
    g.fillStyle = i === times.length - 1 && Math.sin(t * 0.6) > 0 ? "#64d2ff" : "#30d158";
    g.beginPath();
    g.arc(226, y + 8, 6, 0, Math.PI * 2);
    g.fill();
  });
  scanLines(g, RH);
}

const DRAWERS: Record<PanelKind, Drawer> = {
  bars: drawBars,
  wave: drawWave,
  nav: drawNav,
  station: drawStation,
  comms: drawComms,
  power: drawPower,
  orbit: drawOrbit,
  security: drawSecurity,
  locks: drawLocks,
  access: drawAccess,
};

/** Provides the shared, moving panel textures (one per kind) to every <WallPanel> inside. */
export function PanelTexturesProvider({ children }: { children: ReactNode }) {
  const reducedMotion = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  // One texture per kind, made when the first panel of that kind mounts and drawn only then.
  const parts = useMemo(() => new Map<PanelKind, ReturnType<typeof canvas>>(), []);
  useEffect(
    () => () => {
      parts.forEach((p) => p.t.dispose());
      parts.clear();
    },
    [parts],
  );
  const next = useRef(0);
  const hold = useHold();
  const root = useRef<THREE.Group>(null);
  useFrame((state) => {
    // The interior is always mounted: a hidden parent (camera outside the station) stops the redraw.
    if (!shouldAnimate({ hold, inView: visibleUp(root.current), keepMoving: false })) return;
    const now = state.clock.elapsedTime;
    if (now < next.current) return;
    next.current = now + 0.08;
    const t = now * LOOK.station.wallPanelMotion * motionScale(reducedMotion);
    parts.forEach((p, kind) => {
      DRAWERS[kind](p.g, t);
      p.t.needsUpdate = true;
    });
  });
  const value = useMemo<PanelTextures>(
    () => ({
      get: (kind) => {
        let p = parts.get(kind);
        if (!p) {
          p = canvas(kind);
          DRAWERS[kind](p.g, 0);
          p.t.needsUpdate = true;
          parts.set(kind, p);
        }
        return p.t;
      },
    }),
    [parts],
  );
  return (
    <Ctx.Provider value={value}>
      <group ref={root}>{children}</group>
    </Ctx.Provider>
  );
}

/** One flush display showing one of the shared panel textures: a slim dark bezel, a thin light edge. Faces +z. */
export function WallPanel({
  kind,
  width = 0.6,
  height = 0.9,
  ...rest
}: {
  kind: PanelKind;
  width?: number;
  height?: number;
} & ThreeElements["group"]) {
  const tex = useContext(Ctx);
  const mats = useMemo(() => {
    const screen = new THREE.MeshBasicMaterial({ map: tex?.get(kind) ?? null, toneMapped: false });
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
