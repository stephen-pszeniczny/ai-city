// The station rooms' control desk: a wide rounded desk with the computer built in (see
// consoleParts.ts for the parts and what each control is for). The built-in screen shows the
// robot's work; the status lamps follow what the robot is doing and the call button lights while
// it is reacting. Clicking the desk or its screen opens the building (the parent handles that).
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";

import type { BuildingId } from "../api";
import { shouldAnimate } from "../belt/hold";
import { useHold } from "../belt/HoldContext";
import { LOOK } from "../belt/look";
import {
  buildConsoleDesk,
  consoleMaterials,
  disposeConsoleMaterials,
  LED_COLOUR,
} from "./consoleParts";
import { stampBuilding } from "./deskParts";
import { useWorkScreen } from "./Monitor";
import type { RobotBrain, RobotAction } from "./robotBrain";

const WORKING: RobotAction[] = ["type", "switchTab"];
const REACTING: RobotAction[] = ["wave", "cheer", "spin"];

export function ConsoleDesk({
  id,
  tint,
  title,
  built,
  brain,
  view,
  atScreen,
}: {
  id: BuildingId;
  tint: string;
  title: string;
  built: boolean;
  brain: RobotBrain;
  /** Where the built-in screen stands (roomView). */
  view: { screen: THREE.Vector3; turn: THREE.Euler };
  /** Zoomed into the screen: the desktop overlay takes the picture's place, so the screen hides. */
  atScreen: boolean;
}) {
  const screenMat = useWorkScreen({ id, title, tint, built, brain });
  const mats = useMemo(() => consoleMaterials(tint, LOOK.quality.level), [tint]);
  useEffect(() => () => disposeConsoleMaterials(mats), [mats]);
  const desk = useMemo(() => {
    const g = buildConsoleDesk(mats, screenMat, view, true);
    stampBuilding(g, id);
    return g;
  }, [mats, screenMat, view, id]);
  useEffect(
    () => () =>
      desk.traverse((o) => {
        (o as THREE.Mesh).geometry?.dispose();
      }),
    [desk],
  );
  useLayoutEffect(() => {
    const screen = desk.getObjectByName("consoleScreenGroup");
    if (screen) screen.visible = !atScreen;
  }, [desk, atScreen]);

  const hold = useHold();
  useFrame(() => {
    if (!shouldAnimate({ hold, inView: true, keepMoving: false })) return;
    const a = brain.last.action;
    const set = (m: THREE.MeshBasicMaterial, hex: number, on: boolean) =>
      m.color.set(hex).multiplyScalar(on ? 1.5 : 0.18);
    set(mats.led.work, LED_COLOUR.work, WORKING.includes(a));
    set(mats.led.read, LED_COLOUR.read, a === "read");
    set(mats.led.idle, LED_COLOUR.idle, !WORKING.includes(a) && a !== "read");
    set(mats.led.call, LED_COLOUR.call, REACTING.includes(a));
  });
  return <primitive object={desk} />;
}
