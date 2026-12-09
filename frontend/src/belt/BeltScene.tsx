// Level 1, the belt: space, the station and the seven asteroid buildings.
// Clicking a building calls onOpen(id). Each frame it also moves the glass
// labels (plain page elements, see Labels.tsx) to follow their buildings.
import { cullingOff } from "./warmUpCull";
import { useQuery } from "@tanstack/react-query";
import { createPortal, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";

import { useHold } from "./HoldContext";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import * as THREE from "three";

import { getBuildings, getMode, listTasks, type BuildingId } from "../api";
import { Shuttle } from "../notifications/Shuttle";
import { BUILT } from "./built";
import { flightState } from "./flightState";
import { hatchDoor } from "./hatchDoor";
import { createDoorwayView, DOOR, hatchRingFade } from "./hatchDoorMesh";
import { createInteriorGrowth, createModuleGrowth } from "./growth/applyGrowth";
import { sceneTier } from "./growth/tiers";
import { previewTier } from "./growth/preview";
import { levelUp } from "./levelUpRun";
import { useLevelUpScene } from "./useLevelUpScene";
import { AsteroidDesk } from "../interior/AsteroidDesk";
import { StationInterior } from "../interior/StationInterior";
import { hallwayStatus } from "./hallwayStatus";
import { createAsteroids, DECK_Y } from "./asteroids";
import type { SceneApi } from "./CameraRig";
import type { View } from "./levels";
import { tintOf } from "./tints";
import type { LabelElements } from "./Labels";
import { loadShown, openingSky, saveShown, skyStep, storedIfKnown } from "./dayNight";
import { DESK_LIGHT_COUNT, deskLights } from "./deskLights";
import { detailFor } from "./lod";
import { LOOK, motionScale } from "./look";
import { createKit } from "./materials";
import { createFrameMeter } from "./perf";
import { createSpace, type Space } from "./space";
import { createStation, type StationModule } from "./station";
import { browserStorage, type DayNight } from "./useDayNight";
import { useXp } from "./useXp";
import { HATCH, insideStation, MODULE_X } from "../interior/stationLayout";
import { Traffic } from "./traffic/Traffic";
import { robotJobRuns } from "./robotJobRuns";
import { RobotJobSchedule, type JobCtx } from "./robotJobSchedule";
import { takeLaunches } from "./traffic/launchedFrom";

/** Pointer movement (px) below which a press counts as a click, not a drag. */
const CLICK_SLOP = 5;
const STATION_MODULES: readonly StationModule[] = ["planner", "finance"];
/** Each module's centre (the station doesn't move). */
const MODULE_SPOTS: Record<StationModule, THREE.Vector3> = {
  planner: new THREE.Vector3(MODULE_X.planner, 0, 0),
  finance: new THREE.Vector3(MODULE_X.finance, 0, 0),
};
const frameMeter = createFrameMeter();
if (import.meta.env.DEV) window.__aicityPerf = () => frameMeter.stats();

/** Development only (npm run dev): /?growthPreview=<0 to 10> shows the upgrades. Read
 * once, as moving between buildings drops it from the address. */
const GROWTH_PREVIEW = import.meta.env.DEV ? previewTier(window.location.search) : null;

export function BeltScene({
  view,
  onOpen,
  labels,
  api,
  sky,
  shuttle,
  trafficLabel,
}: {
  view: View;
  onOpen: (id: BuildingId) => void;
  labels: RefObject<LabelElements>;
  /** Filled in for the camera rig: where each building is, this frame. */
  api: RefObject<SceneApi | null>;
  /** Day or night, and tonight's moon (from useDayNight). */
  sky: Pick<DayNight, "night" | "moonPhase" | "ready" | "known" | "choice">;
  /** A notification shuttle to fly now (belt level only), with the banner it carries. */
  shuttle: { key: string; banner: RefObject<HTMLDivElement | null>; onDone: () => void } | null;
  /** The rocket hover label's element (TrafficHoverLabel). */
  trafficLabel: RefObject<HTMLDivElement | null>;
}) {
  const { scene, gl, camera } = useThree();
  const reducedMotion = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);

  // Plain objects only (nothing is added to the scene here), so it's safe for
  // React to run this more than once in development.
  const world = useMemo(() => {
    const kit = createKit();
    const station = createStation(kit);
    const room = (id: StationModule) => createInteriorGrowth(id, tintOf(id), kit);
    return {
      kit,
      station,
      asteroids: createAsteroids(kit, { reducedMotion }),
      /** Upgrades outside the station's two modules, and in their control rooms. */
      modules: {
        planner: createModuleGrowth("planner", station, kit),
        finance: createModuleGrowth("finance", station, kit),
      },
      rooms: { planner: room("planner"), finance: room("finance") },
      /** Lets the inside draw only through the open hatch door, while the camera is outside. */
      doorway: createDoorwayView(),
    };
  }, [reducedMotion]);
  useEffect(
    () => () => {
      for (const g of [world.station.group, ...world.asteroids.map((a) => a.group)]) disposeTree(g);
      world.kit.dispose();
    },
    [world],
  );

  // Each building shows its last celebrated upgrade (tier 0 until XP is known). A mode
  // switch resets the XP query, so Sample and Personal each show their own. While a
  // level-up moment plays, and afterwards, the runner says which tier shows.
  const xp = useXp();
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false }).data;
  useSyncExternalStore(levelUp.subscribe, levelUp.snapshot);
  const tierOf = (id: BuildingId) =>
    GROWTH_PREVIEW ?? levelUp.shownTier(mode, id, sceneTier(xp, null, id));
  const plannerTier = tierOf("planner");
  const financeTier = tierOf("finance");
  // As one string, so the effect runs only when a tier really changes.
  const asteroidTiers = world.asteroids.map((a) => tierOf(a.id)).join();
  // The control rooms get theirs from ControlStation.
  useEffect(() => {
    world.modules.planner.setTier(plannerTier);
    world.modules.finance.setTier(financeTier);
  }, [world, plannerTier, financeTier]);
  useEffect(() => {
    const tiers = asteroidTiers.split(",").map(Number);
    world.asteroids.forEach((a, i) => a.growth.setTier(tiers[i]!));
  }, [world, asteroidTiers]);

  // Created in an effect (not useMemo): it adds itself to the scene, and React
  // may run memo code twice in development, which would leave a stray copy.
  const [space, setSpace] = useState<Space | null>(null);
  useEffect(() => {
    const s = createSpace(scene, gl, { reducedMotion });
    setSpace(s);
    return () => s.dispose();
  }, [scene, gl, reducedMotion]);

  // Day or night: the first known answer for each new space starts at the mode last
  // shown, then plays the change if the sky moved on since; later changes fade (quicker
  // after the sky switch), or jump with reduced motion.
  const shownFor = useRef<Space | null>(null);
  const lastChoice = useRef(sky.choice);
  useEffect(() => {
    if (!space || !sky.ready) return;
    const first = shownFor.current !== space;
    shownFor.current = space;
    const storage = browserStorage();
    const opening = first
      ? openingSky({
          stored: storedIfKnown(loadShown(storage), sky.known),
          night: sky.night,
          choice: sky.choice,
          reducedMotion,
        })
      : null;
    for (const step of skyStep({
      first,
      opening,
      night: sky.night,
      lastChoice: lastChoice.current,
      choice: sky.choice,
      reducedMotion,
    }))
      space.setNight(step.night, { instant: step.instant, seconds: step.seconds });
    if (sky.known) saveShown(storage, sky.night);
    lastChoice.current = sky.choice;
  }, [space, sky.ready, sky.known, sky.night, sky.choice, reducedMotion]);
  useEffect(() => {
    space?.setMoonPhase(sky.moonPhase);
  }, [space, sky.moonPhase]);

  const anchors = useMemo(
    () => [
      {
        id: "planner" as BuildingId,
        obj: world.station.group,
        local: world.station.anchors.planner,
      },
      {
        id: "finance" as BuildingId,
        obj: world.station.group,
        local: world.station.anchors.finance,
      },
      ...world.asteroids.map((a) => ({
        id: a.id,
        obj: a.group as THREE.Object3D,
        local: a.anchor,
      })),
    ],
    [world],
  );
  const v = useMemo(() => new THREE.Vector3(), []);

  // Get the station's inside ready in the background soon after the app opens.
  // The first time it's shown, the browser must build its materials and upload
  // every shape and texture, which froze the first flight in at the hatch (in
  // the dark, with the outside already hidden). Here, while the belt just sits
  // there: compile its materials in the background, then draw it once to a tiny
  // hidden target with nothing culled, so nothing is left to do at the hatch.
  useEffect(() => {
    let cancelled = false;
    // Same lights as "inside the station", with the outside shown too (as while
    // the inside shows through the open hatch door), so both are prepared. The
    // real state is put back just before the next frame is drawn.
    const asInside = (on: boolean) => {
      const inside = interior.current;
      if (!inside) return false;
      world.station.group.visible = true;
      world.station.door.doorway.visible = on;
      inside.visible = on;
      return true;
    };
    const id = window.setTimeout(async () => {
      const inside = interior.current;
      if (cancelled || !inside || inside.visible || !asInside(true)) return;
      const compiled = gl.compileAsync(scene, camera);
      asInside(false);
      try {
        await compiled;
      } catch {
        return; // a warm-up only: the first flight still works without it
      }
      if (cancelled || interior.current?.visible) return;
      // The whole scene (space, planets, clouds, both station models), not just the inside.
      const restoreCulling = cullingOff(scene);
      const target = new THREE.WebGLRenderTarget(1, 1);
      const before = gl.getRenderTarget();
      asInside(true);
      gl.setRenderTarget(target);
      gl.render(scene, camera);
      gl.setRenderTarget(before);
      asInside(false);
      restoreCulling();
      target.dispose();
    }, LOOK.warmUp.interiorAfterMs);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
    // Again after a control room gains something (XP arrives after the first draw), so
    // that's prepared too and the next flight in doesn't stall on it.
  }, [gl, scene, camera, world, plannerTier, financeTier]);

  // Mission Control or the Vault: the station's inside (hub, hallways, rooms)
  // shows while the camera is inside the station; its outside shows otherwise.
  const insideModule =
    view.level !== "belt" && (view.id === "planner" || view.id === "finance") ? view.id : null;
  const interior = useRef<THREE.Group>(null);
  // Which asteroid the camera is in (if any). Every asteroid keeps its desk and
  // hologram all the time, so all three views show the same world.
  const insideId = view.level !== "belt" && !insideModule ? view.id : null;
  const buildings = useQuery({
    queryKey: ["buildings"],
    queryFn: getBuildings,
    staleTime: Infinity,
  });
  const titleOf = (id: BuildingId) => buildings.data?.find((b) => b.id === id)?.name ?? "";
  // The same display names the labels show, for the rocket hover text.
  const names = useMemo(
    () =>
      Object.fromEntries((buildings.data ?? []).map((b) => [b.id, b.name])) as Record<
        BuildingId,
        string
      >,
    [buildings.data],
  );

  // Mission Control's screen shows the live open tasks; other screens show the
  // robot's (generic) work.
  const openTasks = useQuery({ queryKey: ["tasks", "open"], queryFn: () => listTasks("open") });
  const hallRows = useMemo(() => hallwayStatus(buildings.data ?? [], BUILT), [buildings.data]);
  // The computer page dives into the real monitor, so the monitor and robot stay put at the
  // screen level (they used to hide to make room for the old on-screen desktop).
  const atScreen = false;

  useEffect(() => {
    api.current = {
      locate(id, out) {
        if (id === "planner" || id === "finance") return out.copy(MODULE_SPOTS[id]);
        const a = world.asteroids.find((x) => x.id === id);
        return a ? out.copy(a.group.position) : out.set(0, 0, 0);
      },
      deckToWorld(id, local, out) {
        const a = world.asteroids.find((x) => x.id === id);
        if (!a) return out.set(0, 0, 0);
        a.spin.updateWorldMatrix(true, false);
        return a.spin.localToWorld(out.copy(local).setY(local.y + DECK_Y));
      },
    };
    return () => {
      api.current = null;
    };
  }, [api, world]);

  const hold = useHold();
  // The robots' small jobs: one belt-wide schedule (every path is built here, up front), shared
  // with the desks through robotJobRuns. What's going on is kept current for each tick.
  const jobs = useMemo(() => new RobotJobSchedule(20261207), []);
  const jobCtx = useMemo<JobCtx>(
    () => ({
      visiting: null,
      hold: false,
      levelUp: null,
      reducedMotion: false,
      skip: false,
      flying: false,
      launchedFrom: [],
    }),
    [],
  );
  useLayoutEffect(() => {
    jobCtx.visiting = insideId;
    jobCtx.hold = hold;
    jobCtx.reducedMotion = reducedMotion;
  });
  useEffect(() => {
    robotJobRuns.attach(jobs, jobCtx, (c) => {
      c.levelUp = levelUp.running()?.id ?? null;
      c.skip = flightState.skipRequested();
      c.flying = flightState.flying();
      takeLaunches(c.launchedFrom as string[]);
    });
    return () => robotJobRuns.detach(jobs);
  }, [jobs, jobCtx]);
  const levelUpScene = useLevelUpScene({
    world,
    view,
    reducedMotion,
    xp,
    mode,
    off: GROWTH_PREVIEW !== null,
  });
  /** One object, updated each frame, for the station's growth (no per-frame allocations). */
  const timing = useMemo(
    () => ({ hold: false, motion: motionScale(reducedMotion) }),
    [reducedMotion],
  );
  /** The camera's usual near plane (it's brought closer while lining up with the hatch). */
  const baseNear = useRef(camera.near);
  // Which model of the station shows (outside, inside, or the inside through the open
  // hatch door), decided just before each draw, once the camera rig has moved the
  // camera this frame: right at the hatch a frame's lag would show a gap.
  useEffect(() => {
    const before = scene.onBeforeRender;
    scene.onBeforeRender = function (...args) {
      before.apply(this, args);
      // A Scene is passed (renderer, scene, camera, render target): only the screen counts.
      const [, , cam, target] = args as unknown as [unknown, unknown, THREE.Camera, unknown];
      if (!target) showStation(cam as THREE.PerspectiveCamera);
    };
    const showStation = (cam: THREE.PerspectiveCamera) => {
      // The hatch door slides as the camera rig scheduled it (hatchDoor.ts).
      const doorOpen = hatchDoor.amount(performance.now());
      world.station.door.update(doorOpen);
      // The glow ring fades out before the camera reaches its plane (and back in on the way out).
      const ringFade = hatchRingFade(
        cam.position.z,
        Math.hypot(cam.position.x, cam.position.y - HATCH.centreY),
      );
      const ring = world.station.hatchRing;
      (ring.material as THREE.MeshBasicMaterial).opacity = ringFade;
      ring.visible = ringFade > 0;
      const showsThrough = doorOpen > LOOK.flights.hatchDoor.viewFrom;
      // Inside the station's box (hatch, hub, hallways, rooms): show the inside.
      const c = cam.position;
      const inBox = insideStation(c);
      // Lining up with the open hatch: a close near plane, so it doesn't cut through the
      // door's rim or the doorway mask (the inside would vanish) before the camera is in.
      const onAxis = showsThrough && c.z > 0 && Math.hypot(c.x, c.y) < DOOR.radius;
      const near =
        onAxis && c.z < LOOK.flights.hatchDoor.nearPlaneFrom
          ? LOOK.flights.hatchDoor.nearPlane
          : baseNear.current;
      if (cam.near !== near) {
        cam.near = near;
        cam.updateProjectionMatrix();
      }
      // In the hatch's mouth the doorway fills the whole view: show the inside from
      // here in, just before the near plane would cut the doorway mask.
      const inDoorway = onAxis && c.z < DOOR.maskZ + near + 0.02;
      const inStation = inBox || inDoorway;
      // Outside with the door open: the inside shows through the doorway only.
      const throughDoor = showsThrough && !inStation;
      world.station.group.visible = !inStation;
      world.station.door.doorway.visible = throughDoor;
      if (interior.current) {
        interior.current.visible = inStation || throughDoor;
        world.doorway.set(interior.current, throughDoor);
      }
    };
    return () => {
      scene.onBeforeRender = before;
      if (interior.current) world.doorway.set(interior.current, false);
    };
  }, [scene, world]);
  useFrame((state, delta) => {
    if (import.meta.env.DEV) frameMeter.push(delta * 1000);
    const t = state.clock.elapsedTime;
    levelUpScene.beforeUpdates();
    if (space) {
      // Behind the open computer screen the scene holds still, except the asteroid orbit.
      if (!hold) {
        space.update(t, state.camera);
        world.station.update(t);
        world.kit.updateBlinkers(t);
      }
      for (const a of world.asteroids) a.update(t, space.orbitSpeed, state.camera, hold);
      world.kit.setStationLights(space.nightAmount());
    }
    robotJobRuns.at(t); // ticks the job schedule, if no desk has this frame
    timing.hold = hold;
    for (const id of STATION_MODULES) {
      const outside = world.modules[id];
      outside.update(t, timing);
      outside.setDetail(detailFor(state.camera.position.distanceTo(MODULE_SPOTS[id])));
      world.station.anchors[id].y = outside.labelHeight(); // the labels read this below
      world.rooms[id].update(t, timing);
    }
    levelUpScene.afterUpdates(state, delta);
    // Labels follow their buildings; hidden when behind the camera or far off screen.
    const { width, height } = state.size;
    for (const { id, obj, local } of anchors) {
      const el = labels.current.get(id);
      if (!el) continue;
      obj.updateMatrixWorld();
      v.copy(local).applyMatrix4(obj.matrixWorld).project(state.camera);
      const visible = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2;
      el.style.visibility = visible ? "visible" : "hidden";
      if (!visible) continue;
      const x = ((v.x + 1) / 2) * width;
      const y = ((1 - v.y) / 2) * height;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.zIndex = String(Math.round((1 - v.z) * 10000)); // nearer labels on top
    }
  });

  const click = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > CLICK_SLOP) return; // that was a drag to rotate the view
    if (flightState.flying()) return; // a click during a flight only finishes it
    const id = e.object.userData.buildingId as BuildingId | undefined;
    if (!id) return;
    e.stopPropagation();
    onOpen(id);
  };
  const hover = (on: boolean) => (e: ThreeEvent<PointerEvent>) => {
    if (e.object.userData.buildingId) gl.domElement.style.cursor = on ? "pointer" : "";
  };
  const events = { onClick: click, onPointerOver: hover(true), onPointerOut: hover(false) };

  return (
    <>
      {shuttle && (
        <Shuttle
          key={shuttle.key}
          kit={world.kit}
          banner={shuttle.banner}
          night={sky.night}
          onDone={shuttle.onDone}
        />
      )}
      <primitive object={world.station.group} {...events} />
      {space && (
        <Traffic
          kit={world.kit}
          asteroids={world.asteroids}
          orbitSpeed={space.orbitSpeed}
          reducedMotion={reducedMotion}
          names={names}
          label={trafficLabel}
          hoverOn={view.level === "belt"}
          night={sky.night}
        />
      )}
      <DeskLightPool />
      <group ref={interior} visible={false}>
        <StationInterior
          titleOf={titleOf}
          tintOf={tintOf}
          built={BUILT}
          rows={hallRows}
          summary={hallwayStatus.missionSummary(openTasks.data ?? [])}
          screenOf={atScreen ? insideModule : null}
          onOpenScreen={(id) => onOpen(id)}
          rooms={world.rooms}
          tiers={{ planner: plannerTier, finance: financeTier }}
        />
      </group>
      {world.asteroids.map((a) => (
        <Fragment key={a.id}>
          {createPortal(
            <group position={[0, DECK_Y, 0]}>
              <AsteroidDesk
                id={a.id}
                title={titleOf(a.id)}
                tint={tintOf(a.id)}
                built={BUILT.has(a.id)}
                inside={insideId === a.id}
                atScreen={atScreen && insideId === a.id}
                sign={a.deskSign}
                growth={a.scale}
                reducedMotion={reducedMotion}
                onDesk={() => onOpen(a.id)}
              />
            </group>,
            a.spin,
          )}
        </Fragment>
      ))}
      {world.asteroids.map((a) => (
        <primitive key={a.id} object={a.group} {...events} />
      ))}
    </>
  );
}

// The one shared set of close-up desk lights (see deskLights.ts): always in the
// scene so the light count never changes; dark when no desk is close up.
const DESK_LIGHTS = [
  { mark: "work", intensity: 3, distance: 5, color: 0xffe2c0 },
  { mark: "glow", intensity: 1.4, distance: 2.5, color: 0x8aa4ff },
  { mark: "lamp", intensity: 1.2, distance: 1.6, color: 0xffd9a8 },
] as const;

function DeskLightPool() {
  const lights = useRef<(THREE.PointLight | null)[]>([]);
  useFrame((state) => {
    const desk = deskLights.closestNear(state.camera.position);
    DESK_LIGHTS.forEach((spec, i) => {
      const light = lights.current[i];
      if (!light) return;
      if (desk) {
        desk[spec.mark].getWorldPosition(light.position);
        light.intensity = spec.intensity;
      } else {
        light.intensity = 0;
      }
    });
  });
  return (
    <>
      {DESK_LIGHTS.map((spec, i) => (
        <pointLight
          key={spec.mark}
          ref={(l) => {
            lights.current[i] = l;
          }}
          intensity={0}
          distance={spec.distance}
          color={spec.color}
        />
      ))}
    </>
  );
}
if (DESK_LIGHTS.length !== DESK_LIGHT_COUNT) throw new Error("Desk light count mismatch.");

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m?.dispose();
  });
}
