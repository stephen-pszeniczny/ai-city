// An asteroid's robot at work: a tinted desk on the asteroid's deck with the
// computer, props, the building's gadget and (while unbuilt) the hologram
// projector and the "under construction" sign. Every asteroid has one all
// the time, so the belt, the building view and the screen view always show
// the same world; far from the camera it switches to a lighter version.
// It sits on the asteroid's spinning deck, so the view sweeps slowly as it turns.
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import type { BuildingId } from "../api";
import { DECK_R } from "../belt/asteroids";
import { deskLights } from "../belt/deskLights";
import { detailFor, type Detail } from "../belt/lod";
import { levelUp } from "../belt/levelUpRun";
import { LOOK } from "../belt/look";
import { JOBS } from "../belt/robotJobs";
import { robotJobRuns } from "../belt/robotJobRuns";
import { jobPathFor } from "../belt/robotJobSchedule";
import type { AsteroidId } from "../belt/surfaceLayout";
import { CurvedDesk, DeskPad } from "./CurvedDesk";
import { deskItemMaterials, disposeDeskItemMaterials } from "./deskItemModels";
import { deskMaterials, disposeDeskMaterials } from "./deskParts";
import { DeskItems } from "./DeskItemsView";
import { DeskProps } from "./DeskProps";
import { Gadget } from "./Gadget";
import { Monitor } from "./Monitor";
import { Robot, useRegisteredBrain } from "./Robot";
import { deskPose, newJobAway, prepareJobPath } from "./robotJobMotion";
import { SideMonitor } from "./SideMonitor";
import { deckToWork, MONITOR_AT, MONITOR_TURN, SIGN_AT, WORK_AT, WORK_SCALE } from "./workspace";

export { DESK_SPOT } from "./workspace";

export function AsteroidDesk({
  id,
  title,
  tint,
  built,
  inside,
  atScreen,
  sign,
  growth,
  reducedMotion,
  onDesk,
}: {
  id: BuildingId;
  title: string;
  tint: string;
  built: boolean;
  /** Mission Control's open tasks (empty elsewhere). */
  /** The camera is in this building (always full detail). */
  inside: boolean;
  /** Zoomed into the screen: the desktop overlay takes the monitor's place, so it and the robot hide. */
  atScreen: boolean;
  /** The asteroid's solid "under construction" sign, or null once built. */
  sign: THREE.Group | null;
  /** How much the asteroid has grown (its upgrade scale), so job paths reach the features. */
  growth: () => number;
  reducedMotion: boolean;
  /** Clicking the desk or screen (and the robot, from outside the building). */
  onDesk: () => void;
}) {
  const brain = useRegisteredBrain(id, id + tint);
  const root = useRef<THREE.Group>(null);
  const [detail, setDetail] = useState<Detail>("far");
  const nextCheck = useRef(0);
  const where = useMemo(() => new THREE.Vector3(), []);
  const workMark = useRef<THREE.Object3D>(null);
  const glowMark = useRef<THREE.Object3D>(null);
  const lampMark = useRef<THREE.Object3D>(null);

  useEffect(() => {
    const [work, glow, lamp] = [workMark.current, glowMark.current, lampMark.current];
    if (!work || !glow || !lamp) return;
    deskLights.register(id, { work, glow, lamp });
    return () => deskLights.unregister(id);
  }, [id]);
  useEffect(() => deskLights.setNear(id, detail === "near"), [id, detail]);

  // Now and then the robot leaves the desk for a small job (belt/robotJobSchedule.ts). Its job
  // paths are built here, ahead of time; each frame the pose is written into one reused object.
  // In its own desk view it never sets off: only the way home (a rush, or a sit already under
  // way, both over before arrival) shows there.
  const jobPaths = useMemo(
    () =>
      (JOBS[id as AsteroidId] ?? []).map((_, job) => {
        const path = jobPathFor(id as AsteroidId, job);
        prepareJobPath(path);
        return path;
      }),
    [id],
  );
  const away = useMemo(() => newJobAway(), []);
  const wasAway = useRef(false);
  useFrame((state) => {
    if (jobPaths.length === 0) return;
    const t = state.clock.elapsedTime;
    const run = robotJobRuns.runOf(id, t);
    deskPose(inside, run, t, run ? jobPaths[run.job] : undefined, away, growth());
    // Sitting back down: it carries on typing (its own turns and reaches pick up from there).
    // (Not during this asteroid's level-up: that has its own forced cheer waiting.)
    if (wasAway.current && !away.active && levelUp.running()?.id !== id) brain.force("type");
    wasAway.current = away.active;
  });

  // Pick near or far detail twice a second from the camera's distance.
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (t < nextCheck.current || !root.current) return;
    nextCheck.current = t + 0.5;
    root.current.getWorldPosition(where);
    const d = inside ? "near" : detailFor(where.distanceTo(state.camera.position));
    if (d !== detail) setDetail(d);
  });

  const click = (robot: boolean) => (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 5) return; // a drag, not a click
    e.stopPropagation();
    if (robot && inside) {
      if (!levelUp.swallowsClick()) brain.react();
    } else onDesk();
  };

  const orbit = useMemo(
    () => ({ centre: deckToWork(new THREE.Vector3(0, 0, 0)), radius: (DECK_R + 0.6) / WORK_SCALE }),
    [],
  );
  const near = detail === "near";
  // One material set for the whole desk: curved desk, pad and both side monitors share it.
  const deskMats = useMemo(() => deskMaterials(tint, LOOK.quality.level), [tint]);
  useEffect(() => () => disposeDeskMaterials(deskMats), [deskMats]);
  // ...and one for the building's personal desk items.
  const itemMats = useMemo(() => deskItemMaterials(tint, LOOK.quality.level), [tint]);
  useEffect(() => () => disposeDeskItemMaterials(itemMats), [itemMats]);

  return (
    <group>
      <group ref={root} position={WORK_AT} scale={WORK_SCALE}>
        <group onClick={click(true)} visible={!atScreen}>
          <Robot tint={tint} brain={brain} detail={detail} away={away} />
        </group>
        <group onClick={click(false)}>
          <DeskPad id={id} mats={deskMats} />
          <CurvedDesk id={id} mats={deskMats} detail={detail} />
          <SideMonitor
            id={id}
            side="left"
            mats={deskMats}
            live={near}
            reducedMotion={reducedMotion}
          />
          <SideMonitor
            id={id}
            side="right"
            mats={deskMats}
            live={near}
            reducedMotion={reducedMotion}
          />
          <DeskItems reducedMotion={reducedMotion} id={id} mats={itemMats} detail={detail} />
          <DeskProps tint={tint} detail={detail} projector={!built} lampMark={lampMark} />
          <Gadget id={id} tint={tint} detail={detail} reducedMotion={reducedMotion} orbit={orbit} />
          <group position={MONITOR_AT} rotation={MONITOR_TURN} visible={!atScreen}>
            <Monitor id={id} title={title} tint={tint} built={built} brain={brain} live={near} />
          </group>
        </group>
        {/* Where the shared close-up lights sit at this desk (belt/deskLights.ts):
            a warm work light and the screen's cool glow. */}
        <object3D ref={workMark} position={[0.6, 2.6, -0.9]} />
        <object3D ref={glowMark} position={[0, 1.3, 0.5]} />
      </group>
      {/* dispose={null}: the sign belongs to the asteroid and is reused, never freed here. */}
      {sign && <primitive object={sign} dispose={null} position={SIGN_AT} rotation={[0, 0.3, 0]} />}
    </group>
  );
}
