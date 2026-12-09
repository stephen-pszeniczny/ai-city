// Flies the camera between the levels, slowly and deliberately:
//   belt → Mission Control / Vault: a wide arc that lines up with the hatch, a
//     short stop at the dock while the hatch door slides open (it starts 0.7 s
//     before the stop, is half open on arrival, and the stop holds 0.7 s), then in through the hatch, bending down the hallway to the robot
//     (stopping at the vault door the first time, while the robot opens it). Back
//     mirrors it: out through the hatch, the door shutting behind, and away.
//   Mission Control ↔ Vault: through the hallways and the hub, without leaving.
//   belt ↔ asteroid: a curved swing in (about 3 s) that lines up behind the desk
//     and finishes straight along its view, following the moving asteroid; Back
//     plays the same way out.
//   building ↔ screen: a short lean in or out (1.2 s).
// A click or Escape during a flight finishes it. On the belt the person steers
// (OrbitControls); inside a building the camera holds its viewpoint, following
// the asteroid as it orbits. With reduced motion it jumps instead of flying.
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import type { BuildingId } from "../api";
import { DESK_SPOT } from "../interior/AsteroidDesk";
import { ROOM_OFFSET, roomView } from "../interior/stationLayout";
import { greetingClock } from "../interior/vaultGreeting";
import { VAULT_GREETING } from "../interior/stationLayout";
import { asteroidApproach, asteroidArc, type Pose, type Turn } from "./flightPath";
import { blocksScreenOpen, flightState } from "./flightState";
import { applyDoor, doorEnd, doorPlan } from "./hatchDoor";
import type { View } from "./levels";
import { BELT_HOME } from "./beltHome";
import { LOOK } from "./look";
import {
  inside as insideStation,
  routeBetween,
  routeIn,
  routeOut,
  type Route,
} from "./stationRoute";
import { vaultDoor } from "./vaultDoor";

/** Building ↔ screen lean, seconds. */
export const FLIGHT_SECONDS = 1.2;
/** The belt view the app opens on (matches the Canvas camera in BeltCanvas). */
export { BELT_HOME };
/** Lens: narrow on the belt, wider indoors so the room and window fit. */
export const FOV = { belt: 38, inside: 55 } as const;

export type SceneApi = {
  /** World position of a building's centre, this frame. */
  locate(id: BuildingId, out: THREE.Vector3): THREE.Vector3;
  /** An asteroid's deck point (deck coordinates, turning with the asteroid) in world space. */
  deckToWorld(id: BuildingId, local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;
};

/** The two things the rig needs from the orbit controls. */
type Controls = { target: THREE.Vector3; enabled: boolean };

type Flight =
  | { kind: "route"; route: Route; start: number; fovFrom: number; fovTo: number }
  | {
      kind: "arc";
      from: Pose;
      to: "goal" | Pose;
      turn: Turn;
      start: number;
      seconds: number;
      fovFrom: number;
    }
  | {
      kind: "leave";
      home: Pose;
      desk: View;
      turn: Turn;
      start: number;
      seconds: number;
      fovFrom: number;
    }
  | { kind: "lean"; from: Pose; start: number; fovFrom: number };

const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const isStation = (id: BuildingId): id is "planner" | "finance" =>
  id === "planner" || id === "finance";

/** Where the camera should be for a building or screen view, right now. */
function poseFor(view: View, api: SceneApi, out: Pose): boolean {
  if (view.level === "belt") return false;
  const c = api.locate(view.id, out.target);
  const close = view.level === "screen";
  if (isStation(view.id)) {
    // Inside the control room: third person behind the robot, or at the screen.
    const room = new THREE.Vector3().copy(c).add(ROOM_OFFSET);
    const rv = roomView(view.id);
    out.position.copy(room).add(close ? rv.screenCamera : rv.camera);
    out.target.copy(room).add(rv.screen);
  } else {
    // On the asteroid: third person behind the robot at its desk, turning with the deck.
    api.deckToWorld(view.id, close ? DESK_SPOT.screenCamera : DESK_SPOT.camera, out.position);
    api.deckToWorld(view.id, DESK_SPOT.screen, out.target);
  }
  // The page opens with a dive: the camera goes most of the way into the screen.
  if (close) out.position.lerp(out.target, LOOK.screens.diveDepth);
  return true;
}

/** The Vault's first visit of the session: claim the door opening and say when it plays. */
function claimVault(atMs: number): boolean {
  if (!vaultDoor.claimFirstOpening()) return false;
  vaultDoor.scheduleOpening(atMs);
  return true;
}

/** If the Vault greeting is waiting or playing, jump to its end (door open, robot seated). */
function finishGreeting(nowMs: number) {
  const s = greetingClock(nowMs);
  if (vaultDoor.isOpen() && s < VAULT_GREETING.seated) vaultDoor.finishNow(nowMs);
}

export function CameraRig({
  view,
  api,
  reducedMotion,
}: {
  view: View;
  api: RefObject<SceneApi | null>;
  reducedMotion: boolean;
}) {
  const { camera, controls } = useThree() as {
    camera: THREE.PerspectiveCamera;
    controls: Controls | null;
  };
  const goal = useMemo<Pose>(
    () => ({ position: new THREE.Vector3(), target: new THREE.Vector3() }),
    [],
  );
  const leaving = useMemo<Pose>(
    () => ({ position: new THREE.Vector3(), target: new THREE.Vector3() }),
    [],
  );
  const flight = useRef<Flight | null>(null);
  // Where the person had steered to on the belt, so flying back returns there.
  // Starts at the default belt view, so leaving a building you opened directly
  // (a reload or deep link) still flies back to the belt.
  const beltPose = useRef<Pose>({
    position: new THREE.Vector3(...BELT_HOME.position),
    target: new THREE.Vector3(...BELT_HOME.target),
  });
  const viewKey = view.level === "belt" ? "belt" : `${view.level}:${view.id}`;
  const last = useRef<{ key: string; view: View }>({ key: viewKey, view });

  // Opened straight into the Vault (a reload or link): the greeting plays in place.
  useLayoutEffect(() => {
    if (view.level !== "belt" && view.id === "finance")
      claimVault(vaultDoor.openingTimeFor(performance.now(), reducedMotion));
    // Opened straight into a control room: the camera is inside, so the hatch is open.
    if (view.level !== "belt" && isStation(view.id)) applyDoor(doorEnd(true));
    // Only on first mount.
  }, []);

  // useLayoutEffect, not useEffect: it runs before the next frame is drawn.
  // With useEffect a frame could move the camera to the new view first, and the
  // "belt view" saved here would then be the inside view.
  useLayoutEffect(() => {
    if (last.current.key === viewKey) return;
    const prev = last.current.view;
    // The computer screen opened mid-flight through the station: ignore it (a straight
    // line would cut through the hull). The page doesn't let this happen; this is the backstop.
    if (blocksScreenOpen({ flying: flight.current?.kind === "route", to: view })) return;
    last.current = { key: viewKey, view };
    const now = performance.now();
    const current: Pose = {
      position: camera.position.clone(),
      target: controls ? controls.target.clone() : new THREE.Vector3(),
    };
    if (prev.level === "belt")
      beltPose.current = { position: current.position.clone(), target: current.target.clone() };
    // Leaving mid-greeting (or before the camera reached the door): don't leave it half done.
    finishGreeting(now);

    const toRoom = view.level === "building" && isStation(view.id) ? view.id : null;
    const fromRoom = prev.level === "building" && isStation(prev.id) ? prev.id : null;
    const toRoomView = view.level !== "belt" && isStation(view.id);
    const prevInStation = prev.level !== "belt" && isStation(prev.id);

    if (reducedMotion) {
      flight.current = null;
      flightState.end();
      if (fromRoom || toRoomView) applyDoor(doorEnd(view.level !== "belt"));
      if (view.level !== "belt" && view.id === "finance")
        claimVault(vaultDoor.openingTimeFor(now, true)); // already open: no swinging door
      if (view.level === "belt") {
        // No flight to carry the camera home: jump back to where the person had it.
        camera.position.copy(beltPose.current.position);
        controls?.target.copy(beltPose.current.target);
        camera.lookAt(beltPose.current.target);
        camera.fov = FOV.belt;
        camera.updateProjectionMatrix();
      }
      return;
    }

    const fovFrom = camera.fov;
    if (toRoom && (prev.level === "belt" || fromRoom)) {
      const stopAtDoor = toRoom === "finance" && !vaultDoor.isOpen();
      const route = fromRoom
        ? routeBetween(fromRoom, toRoom, current, { stopAtDoor })
        : routeIn(toRoom, current, { stopAtDoor });
      for (const stop of route.stops) if (stop.kind === "vault") claimVault(now + stop.at * 1000);
      applyDoor(
        doorPlan(route, now, {
          direction: fromRoom ? "between" : "in",
          startsInside: insideStation(current.position),
        }),
      );
      flight.current = { kind: "route", route, start: now, fovFrom, fovTo: FOV.inside };
    } else if (prev.level === "building" && isStation(prev.id) && view.level === "belt") {
      const route = routeOut(prev.id, current, beltPose.current);
      applyDoor(
        doorPlan(route, now, { direction: "out", startsInside: insideStation(current.position) }),
      );
      flight.current = { kind: "route", route, start: now, fovFrom, fovTo: FOV.belt };
    } else if (prev.level === "belt" && view.level === "building") {
      flight.current = {
        kind: "arc",
        from: current,
        to: "goal",
        turn: {},
        start: now,
        seconds: LOOK.flights.toAsteroidSeconds,
        fovFrom,
      };
    } else if (view.level === "belt") {
      const home = {
        position: beltPose.current.position.clone(),
        target: beltPose.current.target.clone(),
      };
      const seconds = LOOK.flights.toAsteroidSeconds;
      // From a desk, with the camera settled there: the way in, played backwards,
      // so it backs out clear of what's built on the asteroid. Interrupted flights
      // and other views just curve home from wherever the camera is.
      flight.current =
        prev.level === "building" && !isStation(prev.id) && !flight.current
          ? { kind: "leave", home, desk: prev, turn: {}, start: now, seconds, fovFrom }
          : { kind: "arc", from: current, to: home, turn: {}, start: now, seconds, fovFrom };
    } else {
      flight.current = { kind: "lean", from: current, start: now, fovFrom };
    }
    // A station room was involved but no station flight played (a jump through browser
    // history, or a screen lean): leave the door as the view ends up.
    if ((fromRoom || toRoomView || prevInStation) && flight.current?.kind !== "route")
      applyDoor(doorEnd(toRoomView));
    flightState.start();
  }, [viewKey, view, camera, controls, reducedMotion]);

  useFrame(() => {
    const sceneApi = api.current;
    if (!sceneApi) return;
    const hasGoal = poseFor(view, sceneApi, goal);
    const f = flight.current;
    if (controls) controls.enabled = view.level === "belt" && !f;
    if (!f) {
      if (!hasGoal) return; // on the belt, the person is steering
      setFov(view.level === "belt" ? FOV.belt : FOV.inside);
      place(goal);
      return;
    }

    const elapsed = (performance.now() - f.start) / 1000;
    const skip = flightState.skipRequested();
    let pose: Pose;
    let k: number;
    let fovTo: number = view.level === "belt" ? FOV.belt : FOV.inside;
    if (f.kind === "route") {
      const total = f.route.duration;
      if (skip) finishGreeting(performance.now());
      const t = skip ? total : Math.min(elapsed, total);
      k = total > 0 ? t / total : 1;
      pose = f.route.sample(t);
      // The live goal can drift (it shouldn't for the station, but be exact at the end).
      if (k >= 1 && hasGoal) pose = goal;
      fovTo = f.fovTo;
    } else if (f.kind === "arc") {
      k = skip ? 1 : Math.min(1, elapsed / f.seconds);
      pose =
        f.to === "goal" ? asteroidApproach(f.from, goal, k, f.turn) : asteroidArc(f.from, f.to, k);
    } else if (f.kind === "leave") {
      k = skip ? 1 : Math.min(1, elapsed / f.seconds);
      poseFor(f.desk, sceneApi, leaving); // the asteroid keeps moving as we back away
      pose = asteroidApproach(f.home, leaving, 1 - k, f.turn);
    } else {
      k = skip ? 1 : Math.min(1, elapsed / FLIGHT_SECONDS);
      const e = easeInOut(k);
      pose = {
        position: f.from.position.clone().lerp(goal.position, e),
        target: f.from.target.clone().lerp(goal.target, e),
      };
    }
    setFov(THREE.MathUtils.lerp(f.fovFrom, fovTo, easeInOut(Math.min(1, k * 1.6))));
    place(pose);
    if (k >= 1) {
      // A skipped or finished flight through the station leaves the door where the flight ends.
      if (f.kind === "route") applyDoor(doorEnd(view.level !== "belt"));
      flight.current = null;
      flightState.end();
    }
  });

  function setFov(fov: number) {
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
  function place(p: Pose) {
    camera.position.copy(p.position);
    controls?.target.copy(p.target);
    camera.lookAt(p.target);
  }

  return null;
}
