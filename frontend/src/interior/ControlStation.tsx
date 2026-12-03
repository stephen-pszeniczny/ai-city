// Mission Control's and the Vault's control rooms, at the ends of the
// station's hallways. The robot sits at a wide rounded control desk with the
// computer built in; in front of it a band of framed windows looks out at
// the real belt (RoomWalls builds the shell, ConsoleDesk the desk). The hallway door is in the side wall nearest the hub. The
// Vault's room has deposit boxes and gold trim, and on the first visit of the
// session its robot opens the vault door, waves, then glides back to work.
// Room coordinates: origin on the floor under the robot, window toward +z.
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import type { BuildingId } from "../api";
import type { InteriorGrowth } from "../belt/growth/applyGrowth";
import { LOOK } from "../belt/look";
import { levelUp } from "../belt/levelUpRun";
import { ConsoleDesk } from "./ConsoleDesk";
import { Gadget } from "./Gadget";
import { SCREEN } from "./deskSize";
import { Robot, useRegisteredBrain, type RobotAway } from "./Robot";
import { greetingAt, greetingClock, greetingPoints, newGreetingFrame } from "./vaultGreeting";
import { ROOM_BACK_BOXES, ROOM_OFFSET, roomMidX, roomView, ROOM_SIZE } from "./stationLayout";
import { RoomWalls } from "./RoomWalls";
import { openOnClick, robotOnClick } from "./stationClicks";
import { STATION_POSES } from "./robotPoses";

type Module = "planner" | "finance";

const { back: BACK, height: H } = ROOM_SIZE;

export function ControlStation({
  id,
  title,
  tint,
  built,
  atScreen,
  onOpenScreen,
  interior,
  tier,
}: {
  id: Module;
  title: string;
  tint: string;
  built: boolean;
  /** Zoomed into the screen: the desktop overlay takes the screen's place, so the screen and the robot hide. */
  atScreen: boolean;
  onOpenScreen: () => void;
  /** This room's upgrades (the wall screens, map table, gold shelf and so on). */
  interior: InteriorGrowth;
  /** The upgrade tier the room shows. */
  tier: number;
}) {
  const brain = useRegisteredBrain(id, title + tint + id);
  // The room is wider on its far side, so its middle is off the robot's line.
  const mid = roomMidX(id);
  const view = useMemo(() => roomView(id), [id]);
  const vault = id === "finance";
  const reducedMotion = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  // Also behind the open computer screen: a new tier doesn't wait for the hold to end.
  useLayoutEffect(() => interior.setTier(tier), [interior, tier]);

  const mats = useMemo(
    () => ({
      gold: new THREE.MeshStandardMaterial({ color: 0xd19a35, roughness: 0.3, metalness: 1 }),
      box: new THREE.MeshStandardMaterial({ color: 0x7d8594, roughness: 0.35, metalness: 0.9 }),
    }),
    [],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  // Deposit boxes on the vault's back wall: one instanced grid with gold handles.
  const boxes = useRef<THREE.InstancedMesh>(null);
  const handles = useRef<THREE.InstancedMesh>(null);
  const BOX_COLS = ROOM_BACK_BOXES.cols;
  const BOX_ROWS = ROOM_BACK_BOXES.rows;
  useLayoutEffect(() => {
    if (!boxes.current || !handles.current) return;
    const o = new THREE.Object3D();
    let i = 0;
    for (let r = 0; r < BOX_ROWS; r++) {
      for (let c = 0; c < BOX_COLS; c++) {
        o.position.set(
          mid + (c - (BOX_COLS - 1) / 2) * ROOM_BACK_BOXES.pitchX,
          ROOM_BACK_BOXES.y + r * ROOM_BACK_BOXES.pitchY,
          BACK + 0.08,
        );
        o.updateMatrix();
        boxes.current.setMatrixAt(i, o.matrix);
        o.position.z += 0.06;
        o.updateMatrix();
        handles.current.setMatrixAt(i, o.matrix);
        i++;
      }
    }
    boxes.current.instanceMatrix.needsUpdate = true;
    handles.current.instanceMatrix.needsUpdate = true;
  }, [vault, mid]);

  // The Vault's greeting: until the first visit of the app session the robot waits
  // on its hallway seat; then it cracks the door open, glides in and hops into its
  // chair (see vaultGreeting.ts). After that it stays at its desk until a reload.
  const away = useMemo<RobotAway>(
    () => ({ active: false, position: new THREE.Vector3(), yaw: 0, hands: null }),
    [],
  );
  const greetPts = useMemo(() => greetingPoints(), []);
  const greetFrame = useMemo(newGreetingFrame, []);
  useFrame(() => {
    if (!vault) return;
    const f = greetingAt(greetingClock(performance.now()), greetPts, greetFrame);
    away.active = !f.robot.onChair;
    away.position.copy(f.robot.position);
    away.yaw = f.robot.yaw;
    away.hands = f.robot.hands;
    away.handWeight = f.robot.handWeight;
  });

  const click = openOnClick(onOpenScreen);
  const clickRobot = robotOnClick(
    () => brain.react(),
    () => levelUp.swallowsClick(),
  );

  return (
    <group position={ROOM_OFFSET}>
      <RoomWalls id={id} tint={tint} />

      {/* Back wall of the Vault: the deposit boxes with gold handles. */}
      {vault && (
        <>
          <instancedMesh
            ref={boxes}
            args={[undefined, undefined, BOX_COLS * BOX_ROWS]}
            material={mats.box}
          >
            <boxGeometry args={[0.38, 0.32, 0.06]} />
          </instancedMesh>
          <instancedMesh
            ref={handles}
            args={[undefined, undefined, BOX_COLS * BOX_ROWS]}
            material={mats.gold}
          >
            <boxGeometry args={[0.1, 0.02, 0.03]} />
          </instancedMesh>
        </>
      )}

      {/* The upgrades. They take no part in the clicks below. */}
      <primitive object={interior.pieces} />

      {/* The work area. Clicking the desk or its screen opens the screen; the robot reacts. */}
      <group onClick={clickRobot} visible={!atScreen}>
        <Robot tint={tint} brain={brain} away={away} poses={STATION_POSES} />
      </group>
      <group onClick={click}>
        <ConsoleDesk
          id={id as BuildingId}
          tint={tint}
          title={title}
          built={built}
          brain={brain}
          view={view}
          atScreen={atScreen}
        />
        <Gadget
          id={id as BuildingId}
          tint={tint}
          detail="near"
          reducedMotion={reducedMotion}
          at={STATION_POSES.gadget}
        />
      </group>

      {/* Light: warm from the ceiling, cool from the screen. */}
      <pointLight
        position={[0, H - LOOK.interiors.room.keyLightDrop, -0.4]}
        intensity={LOOK.interiors.room.keyLight}
        distance={7}
        color={0xffe2c0}
      />
      <pointLight position={[0, 1.3, 0.7]} intensity={2.2} distance={3} color={0x8aa4ff} />
    </group>
  );
}

export { SCREEN };
export { ROOM_OFFSET, roomView };
