// A decorative vertical monitor beside the main screen. Its picture is the same moving bar meters
// (left) or waveform (right) the station's wall panels draw: never real data. It redraws about
// ten times a second while the desk is near and in view, and the canvas is half size on Balanced.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import type { BuildingId } from "../api";
import { shouldAnimate } from "../belt/hold";
import { useHold } from "../belt/HoldContext";
import { LOOK, motionScale } from "../belt/look";
import { buildSideMonitor, deskMaterials, sideCanvasSize, stampBuilding } from "./deskParts";
import { drawBars, drawWave, H, W } from "./WallPanels";

export function SideMonitor({
  id,
  side,
  tint,
  live,
  reducedMotion,
}: {
  id: BuildingId;
  side: "left" | "right";
  tint: string;
  /** Redraw (near desks only); far away it keeps its last picture. */
  live: boolean;
  reducedMotion: boolean;
}) {
  const parts = useMemo(() => {
    const { width, height } = sideCanvasSize(LOOK.quality.level);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d");
    if (!g) throw new Error("This browser can't draw 2D canvases.");
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.MeshBasicMaterial({ map, toneMapped: false });
    screen.color.setScalar(LOOK.interiors.desk.sideMonitorBrightness);
    const mats = deskMaterials(tint, LOOK.quality.level);
    const group = buildSideMonitor(side, mats, screen);
    stampBuilding(group, id);
    return { g, map, screen, mats, group, width, height };
  }, [id, side, tint]);
  useEffect(
    () => () => {
      parts.map.dispose();
      parts.screen.dispose();
      Object.values(parts.mats).forEach((m) => m.dispose());
      parts.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    },
    [parts],
  );
  const draw = (t: number) => {
    parts.g.setTransform(parts.width / W, 0, 0, parts.height / H, 0, 0);
    (side === "left" ? drawBars : drawWave)(parts.g, t);
    parts.map.needsUpdate = true;
  };
  useEffect(() => draw(0), [parts]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = useRef(0);
  const hold = useHold();
  useFrame((state) => {
    if (!live || !shouldAnimate({ hold, inView: true, keepMoving: false })) return;
    const now = state.clock.elapsedTime;
    if (now < next.current) return;
    next.current = now + 0.1;
    draw(now * LOOK.station.wallPanelMotion * motionScale(reducedMotion));
  });
  return <primitive object={parts.group} />;
}
