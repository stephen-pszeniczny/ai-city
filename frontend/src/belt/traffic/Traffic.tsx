// The belt's rocket traffic: the schedule's flights drawn as pooled rockets with fire and
// smoke trails. Every rocket mesh is built once (a few per style) and shown or hidden; the
// trails are one instanced mesh. Nothing here takes a click (every mesh has raycast off) and
// nothing is allocated per frame. Hover: from the last pointer position, every third frame,
// the rocket the pointer is on gets a small label saying where it is going (never the cursor).
//
// A rocket leaves a pad nose up, flies its path, and comes down tail first onto its pad
// (a retro landing: it turns over in the last LOOK.traffic.flipSec seconds) and settles there
// upright. Each asteroid's own rocket then stays where it came down, on its own pad or in the
// visited asteroid's bay, until it flies again (the schedule's fleet); only the grey ambient
// rockets hide after settling. A far end has no pad: the rocket grows in or shrinks away there.
// Traffic shows from inside the station too, so rockets pass the control rooms' windows.
import { useQuery } from "@tanstack/react-query";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import { getMode, type BuildingId } from "../../api";
import type { AsteroidBuilding } from "../asteroids";
import { BELT_HOME } from "../beltHome";
import type { BeltRoute } from "./beltRoute";
import { useHold } from "../HoldContext";
import { LOOK, motionScale } from "../look";
import type { Kit } from "../materials";
import { qualityPreset } from "../quality";
import { STATION_TOP_PAD } from "../stationKeepOut";
import type { AsteroidId } from "../surfaceLayout";
import { padGeometryOf, padInto, padNormalInto, rockCentreWorld, type Vec3 } from "./padPoints";
import { buildRocket, legDeploy, pulseRocket, setRocketPhase } from "./rocketKit";
import { ASTEROIDS } from "../space/orbit";
import { AMBIENT_STYLES, DATA_STYLE, ROCKET_STYLES, type RocketStyle } from "./rocketStyles";
import {
  flightPose,
  liftTime,
  padEndsOf,
  poseTmp,
  smooth01,
  type PoseEnv,
  type PoseOut,
} from "./rocketPose";
import { createTrails } from "./trails";
import { findLeaver } from "./dataLeaver";
import { PRE_SEC, erectorRaise, rollPose, type RollGeom, type RollPoseOut } from "./dataRoll";
import { resetErectors, setErector } from "./erectorState";
import { dataDrawing, dataOutDrawing, isLiveRoute } from "./dataPaths";
import { arrivalSpeed, dockPose, irisApproach, type DockOut } from "./dockPort";
import { commitIris, offerIris, resetDock } from "./dockState";
import { hoverText, pickRocket } from "./trafficHover";
import {
  ambientPath,
  endPadOf,
  leavePath,
  returnPath,
  shiftStart,
  visitPath,
  type PathContext,
  type TrafficPath,
} from "./trafficPaths";
import { trafficPreviewOn } from "./trafficPreview";
import { publishLaunches } from "./launchedFrom";
import { createSchedule, DATA_MESHES, type Destination, type Flight } from "./trafficSchedule";
import { useBeltEvents } from "./useBeltEvents";

const T = LOOK.traffic;
const OWN_IDS = ASTEROIDS.map((a) => a.id as AsteroidId);
/** Most rockets shown at once: the seven asteroid rockets (always shown), the other flights, plus any still settling, plus a few forced by a preview. */
/** Own rockets, the three parked ambient ones, the parked data rockets, the ones in the air, and a few spare. */
const MAX_ACTIVE = OWN_IDS.length + 3 + DATA_MESHES + T.maxInAir + 2;

const rollGeom: RollGeom = {
  depth: 0,
  mouthH: 0,
  restY: 0,
  restZ: 0,
  plateTop: 0,
  lean: 0,
  length: 0,
};
const rollOut: RollPoseOut = { tailY: 0, tailZ: 0, headY: 0, headZ: 0, deploy: 0, scale: 1 };
/** Seconds into the flight proper over which the erector arm may still be moving (it lowers in the hold). */
const ERECTOR_WINDOW = T.dataRoll.liftHoldSec + T.dataRoll.lowerSec + 0.5;

const dockOut: DockOut = {
  p: new THREE.Vector3(),
  h: new THREE.Vector3(),
  boost: 0,
  fade: 1,
  iris: 0,
  burning: true,
  drawn: true,
};
const poseTmpV = poseTmp();
const poseOut: PoseOut = {
  p: new THREE.Vector3(),
  h: new THREE.Vector3(),
  heat: 0,
  phase: "flight",
};
/** A pad a rocket leaves or lands on: an asteroid's pad, or the station's top pad when `id` is null. */
type PadRef = { id: AsteroidId | null; pad: number };

type Active = {
  on: boolean;
  /** The flight id from the schedule (or a negative one for a preview). */
  fid: number;
  group: THREE.Group;
  style: RocketStyle;
  path: TrafficPath | null;
  startedAt: number;
  dest: Destination;
  hasStart: boolean;
  hasEnd: boolean;
  /** The flight ends at the Vault's dock port: no pad, it slides into the port after its flight and is hidden only inside the sleeve. */
  docks: boolean;
  /** Its speed on reaching the dock (NaN until known): the slide starts from it. */
  dockV0: number;
  start: PadRef;
  end: PadRef;
  flipSet: boolean;
  /** An asteroid's own rocket (always shown): which asteroid's. Null for the grey and data rockets. */
  rocket: AsteroidId | null;
  /** Parked on a pad or in a bay (`rest`) rather than flying; every own rocket is one or the other. */
  resting: boolean;
  rest: PadRef;
  /** A grey rocket that parks where it lands (an ambient arrival, a data rocket in a bay) instead of hiding. */
  stays: boolean;
  /** Ambient: which ambient spot (0, 1, 2) this rocket leaves or parks on; -1 for none. */
  spot: number;
  /** Preview only: hold the flight at this share of its length (1 = settled on the pad). */
  frozenU: number | null;
  /** Preview only: stand still here, nose along `parkDir`. */
  parked: boolean;
  /** Preview only: a parked rocket drifts at this velocity (units a second). */
  vel: THREE.Vector3;
  emitAcc: number;
  /** Where the centre is, and which way the nose points, this frame. */
  pos: THREE.Vector3;
  nose: THREE.Vector3;
  /** Stays across the flight so the roll never jumps (carried along the path). */
  ref: THREE.Vector3;
  flipAxis: THREE.Vector3;
  /** Phase this frame, for the dev state(). */
  phase: string;
  u: number;
};

type Pools = Map<string, { group: THREE.Group; busy: boolean }[]>;
const keyOf = (s: RocketStyle) => JSON.stringify(s);

export type TrafficProps = {
  kit: Kit;
  asteroids: readonly AsteroidBuilding[];
  /** Orbit speed of the current space (it does not change while the space lives). */
  orbitSpeed: number;
  reducedMotion: boolean;
  /** Display names, from the same query the labels use. */
  names: Record<BuildingId, string>;
  /** The hover label's element (TrafficHoverLabel). */
  label: RefObject<HTMLDivElement | null>;
  /** Hover shows on the belt only. */
  hoverOn: boolean;
  /** Night: the data rocket's halo is brighter. */
  night: boolean;
};

export function Traffic({
  kit,
  asteroids,
  orbitSpeed,
  reducedMotion,
  names,
  label,
  hoverOn,
  night,
}: TrafficProps) {
  const { camera, gl, clock, controls, scene } = useThree();
  const hold = useHold();
  // Fewer puffs on Balanced and with reduced motion.
  const emitScale = qualityPreset(LOOK.quality.level).particleScale * motionScale(reducedMotion);
  /** Development only: pause the schedule, and how long the warm-up took. */
  const preview = useMemo(() => ({ paused: false, off: false, warmMs: 0 }), []);
  /** Development only: a held turn of the camera's aim toward a rocket. */
  const aim = useRef<{ fid: number; f: number } | null>(null);
  const live = useRef({ names, hoverOn, hold, night });
  live.current = { names, hoverOn, hold, night };
  const liveState = live;

  const world = useMemo(() => {
    const ctx: PathContext = {
      speed: orbitSpeed,
      growthOf: (id) => asteroids.find((a) => a.id === id)?.scale() ?? 1,
      // The moving camera spots (desk views, rooms, belt start) come from trafficCameras
      // inside each path's own check; nothing fixed is left to add.
      cameras: [],
    };
    // Note: the schedule is built once per mount (and per quality switch), so a remount puts the whole fleet back on its home pads.
    const schedule = createSchedule({
      quality: LOOK.quality.level,
      seed: 20261203,
      ctx,
    });
    // The data rocket's paths: Flight School's bay to the Opportunity Office's, and the way out of a bay afterwards.
    schedule.attachDataPath(dataDrawing, dataOutDrawing);
    const root = new THREE.Group();
    root.name = "traffic";
    root.raycast = () => {};
    // A few of each style, built once.
    const pools: Pools = new Map();
    const add = (style: RocketStyle, copies: number) => {
      const key = keyOf(style);
      let list = pools.get(key);
      if (!list) pools.set(key, (list = []));
      for (let i = 0; i < copies; i++) {
        const group = buildRocket(style, kit);
        group.visible = false;
        root.add(group);
        list.push({ group, busy: false });
      }
    };
    for (const s of Object.values(ROCKET_STYLES)) add(s, 1);
    // Ambient rockets park: up to three on their spots and one in the air, of any style.
    for (const s of AMBIENT_STYLES) add(s, 4);
    add(DATA_STYLE, DATA_MESHES);
    const trails = createTrails(T.trailCapacity, kit);
    root.add(trails.mesh);
    const actives: Active[] = [];
    for (let i = 0; i < MAX_ACTIVE; i++) {
      actives.push({
        on: false,
        fid: 0,
        group: null as unknown as THREE.Group,
        style: DATA_STYLE,
        path: null,
        startedAt: 0,
        dest: { kind: "outbound" },
        hasStart: false,
        hasEnd: false,
        docks: false,
        dockV0: NaN,
        rocket: null,
        resting: false,
        rest: { id: null, pad: 0 },
        stays: false,
        spot: -1,
        start: { id: null, pad: 0 },
        end: { id: null, pad: 0 },
        flipSet: false,
        frozenU: null,
        parked: false,
        vel: new THREE.Vector3(),
        emitAcc: 0,
        pos: new THREE.Vector3(),
        nose: new THREE.Vector3(0, 1, 0),
        ref: new THREE.Vector3(0, 0, 1),
        flipAxis: new THREE.Vector3(),
        phase: "",
        u: 0,
      });
    }
    // The seven asteroid rockets: each takes its own mesh for good and stands where the fleet has it.
    const fleet = schedule.fleet();
    OWN_IDS.forEach((id, i) => {
      const a = actives[i]!;
      const mesh = pools.get(keyOf(ROCKET_STYLES[id]))![0]!;
      mesh.busy = true;
      a.on = true;
      a.rocket = id;
      a.group = mesh.group;
      a.style = ROCKET_STYLES[id];
      a.group.visible = true;
      a.resting = true;
      const spot = fleet.find((r) => r.id === id)!.at!;
      a.rest.id = spot.asteroid;
      a.rest.pad = spot.pad;
      a.fid = -1000 - i;
      a.dest = { kind: "building", id, home: true };
      a.phase = "parked";
    });
    // The ambient rockets the seed parked on the Post Office's hangars and the station's top pad.
    schedule.ambientSpots().forEach((spot, k) => {
      if (!spot.style) return;
      const list = pools.get(keyOf(spot.style))!;
      const mesh = list.find((m) => !m.busy)!;
      const a = actives.find((x) => !x.on)!;
      mesh.busy = true;
      a.on = true;
      a.rocket = null;
      a.group = mesh.group;
      a.style = spot.style;
      a.group.visible = true;
      a.resting = true;
      a.stays = true;
      a.spot = k;
      a.rest.id = spot.asteroid;
      a.rest.pad = spot.pad;
      a.fid = -2000 - k;
      a.dest = { kind: "outbound" };
      a.phase = "parked";
    });
    return { ctx, schedule, root, pools, trails, actives };
  }, [kit, asteroids, orbitSpeed]);

  useEffect(
    () => () => {
      world.trails.dispose();
      resetDock();
      resetErectors();
    },
    [world],
  );

  // Warm-up, in the mount effect while the app is still loading: the first real path draw
  // costs about 600 ms (it builds the pads' and rocks' models), so one tick runs here: it makes
  // the first path try (a path is drawn one try a tick), which builds those models while the
  // app is still loading, so no frame has to. The rockets' and trails' shaders are
  // compiled here too (with the scene's lights: compile is given the scene as its third
  // argument), so nothing stalls at the first launch.
  useEffect(() => {
    const began = performance.now();
    // A flight launched by this tick (a second warm-up, after a remount) is shown like any other.
    const res = world.schedule.tick(clock.elapsedTime, false, () => false);
    for (const f of res.launched) show(f);
    const hidden: THREE.Object3D[] = [];
    world.root.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    try {
      gl.compile(world.root, camera, scene);
    } catch {
      // a warm-up only: the first launch still works without it
    }
    for (const o of hidden) o.visible = false;
    preview.warmMs = performance.now() - began;
  }, [world, clock, gl, camera, preview, scene]);

  // Pointer, for the hover check.
  const pointer = useRef({ x: 0, y: 0, in: false });
  useEffect(() => {
    const el = gl.domElement;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      pointer.current.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      pointer.current.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
      pointer.current.in = true;
    };
    const leave = () => {
      pointer.current.in = false;
    };
    el.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerleave", leave, { passive: true });
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [gl]);

  // Scratch objects, made once.
  const tmp = useMemo(() => {
    const v = () => new THREE.Vector3();
    return {
      p: v(),
      h: v(),
      n: v(),
      live: v(),
      d: v(),
      x: v(),
      y: v(),
      back: v(),
      nozzle: v(),
      rayDir: v(),
      m: new THREE.Matrix4(),
      pv: new THREE.Matrix4(),
      frustum: new THREE.Frustum(),
      ray: { origin: new THREE.Vector3(), dir: new THREE.Vector3() },
      picks: Array.from({ length: MAX_ACTIVE }, () => ({
        id: 0,
        at: new THREE.Vector3(),
        radius: 1,
      })),
      pickList: [] as { id: number; at: THREE.Vector3; radius: number }[],
      hover: {
        id: 0,
        until: -1,
        text: "",
        textFid: 0,
        names: null as unknown,
        px: Number.NaN,
        py: Number.NaN,
      },
      frame: 0,
      lastT: -1,
      launchedSeen: 0,
    };
  }, []);

  const inView = useMemo(() => (p: Vec3) => tmp.frustum.containsPoint(p), [tmp]);

  // The data rockets: each new belt event for a route that flies joins the schedule's queue.
  const mode = useQuery({ queryKey: ["mode"], queryFn: getMode, retry: false }).data;
  useBeltEvents(mode, (route) => {
    if (isLiveRoute(route)) world.schedule.enqueueData(route);
  });

  // ---------------------------------------------------------------- rockets

  const padLive = (ref: PadRef, t: number, out: THREE.Vector3): THREE.Vector3 =>
    ref.id
      ? padInto(ref.id, ref.pad, t, orbitSpeed, world.ctx.growthOf(ref.id), out)
      : out.copy(STATION_TOP_PAD);
  const padUp = (ref: PadRef, t: number, out: THREE.Vector3): THREE.Vector3 =>
    ref.id ? padNormalInto(ref.id, ref.pad, t, out) : out.set(0, 1, 0);
  /** The pad the rocket being placed leaves and lands on, for the shared pose maths (no allocation). */
  let posing: Active | null = null;
  const poseEnvShared: PoseEnv = {
    padLive: (end, t, out) => padLive(end === "start" ? posing!.start : posing!.end, t, out),
    padUp: (end, t, out) => padUp(end === "start" ? posing!.start : posing!.end, t, out),
  };
  const poseEnv = (a: Active): PoseEnv => ((posing = a), poseEnvShared);

  /** Start showing a rocket for a path; null when every rocket of the style is already out. */
  const begin = (
    fid: number,
    style: RocketStyle,
    path: TrafficPath | null,
    startedAt: number,
    dest: Destination,
  ): Active | null => {
    const slot = world.actives.find((a) => !a.on);
    const list = world.pools.get(keyOf(style));
    const mesh = list?.find((m) => !m.busy);
    if (!slot || !mesh) {
      if (import.meta.env.DEV) console.warn("traffic: no rocket free", fid, !!slot, !!mesh);
      return null;
    }
    mesh.busy = true;
    slot.on = true;
    slot.fid = fid;
    slot.group = mesh.group;
    slot.style = style;
    slot.path = path;
    slot.startedAt = startedAt;
    slot.dest = dest;
    slot.flipSet = false;
    slot.frozenU = null;
    slot.parked = false;
    slot.rocket = null;
    slot.resting = false;
    slot.stays = false;
    slot.spot = -1;
    slot.vel.set(0, 0, 0);
    slot.emitAcc = 0;
    slot.phase = "";
    slot.hasStart = slot.hasEnd = false;
    slot.docks = !!path?.docks;
    slot.dockV0 = NaN;
    if (path) {
      const ends = padEndsOf(path);
      if (ends.start) {
        slot.hasStart = true;
        slot.start.id = path.home ?? null;
        slot.start.pad = path.homePad;
      }
      if (ends.end) {
        const stop = path.home ? endPadOf(path) : null;
        slot.hasEnd = true;
        slot.end.id = stop ? stop.id : null;
        slot.end.pad = stop ? stop.pad : path.homePad;
      }
    }
    slot.group.visible = true;
    // Start the roll from the horizontal, so a rocket on the pad is not twisted.
    slot.ref.set(0, 0, 1);
    return slot;
  };

  /** Send an asteroid's own rocket (already shown, resting) on a flight: its mesh, roll and place carry on, so there is no pop. */
  const fly = (
    fid: number,
    a: Active | undefined,
    path: TrafficPath,
    startedAt: number,
    dest: Destination,
  ): Active | null => {
    if (!a) return null;
    a.fid = fid;
    if (!a.rocket) {
      // A parked ambient rocket leaving: it hides after its flight like any other.
      a.stays = false;
      a.spot = -1;
    }
    a.path = path;
    a.startedAt = startedAt;
    a.dest = dest;
    a.resting = false;
    a.parked = false;
    a.flipSet = false;
    a.frozenU = null;
    a.emitAcc = 0;
    a.phase = "";
    const ends = padEndsOf(path);
    a.hasStart = ends.start;
    a.hasEnd = ends.end;
    a.docks = !!path.docks;
    a.dockV0 = NaN;
    a.start.id = path.home ?? null;
    a.start.pad = path.homePad;
    const stop = path.home || a.rocket ? endPadOf(path) : null;
    a.end.id = stop ? stop.id : null;
    a.end.pad = stop ? stop.pad : path.homePad;
    return a;
  };
  const ownOf = (rocket: AsteroidId): Active | undefined =>
    world.actives.find((x) => x.rocket === rocket);
  /** Show a flight the schedule launched: an own rocket flies from where it stands; the others take a free rocket. */
  const show = (f: Flight): void => {
    if (f.rocket) fly(f.id, ownOf(f.rocket), f.path, f.startedAt, f.dest);
    else if (f.leavesBay) {
      // A data rocket leaving the bay it was parked in: that very mesh flies out of the belt.
      const a = findLeaver(world.actives, f.leavesBay);
      if (a) fly(f.id, a, f.path, f.startedAt, f.dest);
      else begin(f.id, f.style, f.path, f.startedAt, f.dest);
    } else if (f.spot !== undefined && !f.stays) {
      // An ambient rocket leaving: the very mesh parked on that spot flies.
      const a = world.actives.find((x) => x.on && x.resting && x.spot === f.spot);
      if (a) fly(f.id, a, f.path, f.startedAt, f.dest);
      else begin(f.id, f.style, f.path, f.startedAt, f.dest);
    } else {
      const a = begin(f.id, f.style, f.path, f.startedAt, f.dest);
      if (a && f.stays) {
        a.stays = true;
        a.spot = f.spot ?? -1;
      }
    }
  };

  const release = (a: Active): void => {
    a.on = false;
    a.group.visible = false;
    for (const list of world.pools.values()) {
      const m = list.find((x) => x.group === a.group);
      if (m) m.busy = false;
    }
  };

  /** Where the rocket is and which way it points at time t; false when it is gone. */
  const place = (a: Active, t: number, dt: number): boolean => {
    const { p, h, n, live, back, nozzle } = tmp;
    const L = a.style.length;
    let scale = 1;
    let heat: number = T.cruiseHeat;
    let burning = false;
    let deploy = 0;
    let boost = 0;
    let fade = 1;
    if (a.resting) {
      // Standing on its pad or in its bay (the same pose a landing settles into).
      a.phase = "parked";
      a.u = 1;
      deploy = 1;
      padLive(a.rest, t, live);
      padUp(a.rest, t, n);
      p.copy(live).addScaledVector(n, L / 2);
      h.copy(n);
    } else if (a.parked) {
      a.phase = "parked";
      p.copy(a.pos).addScaledVector(a.vel, dt);
      h.copy(a.nose);
      burning = a.vel.lengthSq() > 0;
    } else {
      const path = a.path!;
      const secs = path.seconds;
      if (a.frozenU !== null) {
        a.startedAt = t - Math.min(a.frozenU, 1) * secs;
        shiftStart(path, a.startedAt);
      }
      const elapsed = t - a.startedAt;
      if (elapsed >= secs) {
        // On the pad (or gone, where there is none).
        const age = elapsed - secs;
        if (a.docks && a.frozenU === null) {
          // At the Vault: it slides nose first into the dock port at its flight speed, glows once, its engine cut and halo fading, and is hidden only once the iris has closed behind it.
          if (Number.isNaN(a.dockV0)) a.dockV0 = arrivalSpeed(path);
          dockPose(age, L, a.dockV0, dockOut);
          offerIris(dockOut.iris);
          if (!dockOut.drawn) return false;
          a.phase = "docking";
          a.u = 1;
          p.copy(dockOut.p);
          h.copy(dockOut.h);
          boost = dockOut.boost;
          fade = dockOut.fade;
          burning = dockOut.burning;
        } else if ((a.rocket || a.stays) && a.hasEnd && a.frozenU === null) {
          // An own rocket, an ambient arrival or a data rocket stays where it came down: from now on it rests there.
          a.resting = true;
          a.rest.id = a.end.id;
          a.rest.pad = a.end.pad;
          a.path = null;
          return place(a, t, dt);
        } else {
          if (!a.hasEnd || (a.frozenU === null && age >= T.settleSec)) return false;
          a.phase = "landed";
          a.u = 1;
          deploy = 1;
          padLive(a.end, t, live);
          padUp(a.end, t, n);
          p.copy(live).addScaledVector(n, L / 2);
          h.copy(n);
        }
      } else if (
        elapsed < 0 &&
        path.kind === "data" &&
        a.frozenU === null &&
        a.hasStart &&
        a.start.id
      ) {
        // Before the flight proper: the data rocket rolls out of the hangar lying down, and the erector raises it onto the spot.
        const tau = elapsed + PRE_SEC;
        const pg = padGeometryOf(a.start.id, a.start.pad);
        const g = Math.max(0.5, world.ctx.growthOf(a.start.id));
        rollGeom.depth = pg.hangar!.depth;
        rollGeom.mouthH = pg.hangar!.mouthH;
        rollGeom.restY = pg.rest[1];
        rollGeom.restZ = pg.rest[2];
        rollGeom.plateTop = pg.top;
        rollGeom.lean = Math.atan2(pg.axis[2], pg.axis[1]);
        // The bay is drawn grown by `g`, the rocket is not: work in deck units, with the rocket that much shorter.
        rollGeom.length = L / g;
        rollPose(tau, rollGeom, rollOut);
        padLive(a.start, t, live);
        padUp(a.start, t, n);
        tmp.d.set(n.x, 0, n.z).normalize(); // out through the mouth
        const half = rollGeom.length / 2;
        const dz = rollOut.tailZ - rollGeom.restZ + rollOut.headZ * half;
        const dy = rollOut.tailY - rollGeom.restY + rollOut.headY * half;
        p.copy(live).addScaledVector(tmp.d, dz * g);
        p.y += dy * g;
        h.copy(tmp.d).multiplyScalar(rollOut.headZ);
        h.y = rollOut.headY;
        a.phase = "rollout";
        a.u = 0;
        deploy = rollOut.deploy;
        scale = rollOut.scale;
        setErector(a.start.id, erectorRaise(tau));
      } else {
        const u = elapsed / secs;
        a.u = u;
        deploy = legDeploy(liftTime(elapsed, a.hasStart), secs - elapsed, a.hasStart, a.hasEnd);
        poseOut.p = p;
        poseOut.h = h;
        flightPose(path, elapsed, t, L, a.hasStart, a.hasEnd, poseEnv(a), a, poseTmpV, poseOut);
        a.phase = poseOut.phase;
        heat = poseOut.heat;
        burning = true;
        // A far end has no pad: grow in there, or shrink away.
        if (!a.hasStart) scale = Math.min(scale, smooth01(elapsed / T.fadeSec));
        if (!a.hasEnd && !a.docks) scale = Math.min(scale, smooth01((secs - elapsed) / T.fadeSec));
        // The Vault's iris opens as the rocket nears the dock.
        if (a.docks) offerIris(irisApproach(secs - elapsed));
        // The bay's erector arm lowers again while the rocket sits through the hold.
        if (path.kind === "data" && a.hasStart && a.start.id && elapsed < ERECTOR_WINDOW)
          setErector(a.start.id, erectorRaise(elapsed + PRE_SEC));
      }
    }
    // Orientation: nose along h, roll carried along (so it never jumps).
    const ref = a.ref;
    ref.addScaledVector(h, -ref.dot(h));
    if (ref.lengthSq() < 1e-6) ref.set(Math.abs(h.y) > 0.9 ? 1 : 0, Math.abs(h.y) > 0.9 ? 0 : 1, 0);
    ref.normalize();
    const x = tmp.x.copy(ref).cross(h).normalize();
    const y = tmp.y.copy(h).cross(x);
    tmp.m.makeBasis(x, y, h);
    a.group.quaternion.setFromRotationMatrix(tmp.m);
    a.group.position.copy(p);
    setRocketPhase(a.group, deploy, t);
    if (a.style.glow) pulseRocket(a.group, t, liveState.current.night, boost, fade);
    a.group.scale.setScalar(Math.max(scale, 0.001));
    a.group.visible = scale > 0.02;
    a.pos.copy(p);
    a.nose.copy(h);
    if (burning && scale > 0.5) {
      a.emitAcc += dt * T.emitPerSec * emitScale;
      back.copy(h).multiplyScalar(-1);
      nozzle.copy(p).addScaledVector(h, -L / 2);
      for (let i = 0; a.emitAcc >= 1 && i < 4; i++, a.emitAcc -= 1) {
        world.trails.emit(nozzle, back, heat, a.style.glow ? T.dataTrailMix : 0);
      }
      if (a.emitAcc > 4) a.emitAcc = 0;
    }
    return true;
  };

  // ---------------------------------------------------------------- per frame

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const dt = tmp.lastT < 0 ? 0 : Math.min(0.1, t - tmp.lastT);
    tmp.lastT = t;
    const cam = state.camera;
    // Traffic shows from inside the station too: it flies past the control rooms' windows.
    world.root.visible = !(import.meta.env.DEV && preview.off);

    // Which points the camera sees, for the schedule's choice of where a spare rocket flies.
    cam.updateMatrixWorld();
    tmp.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    tmp.frustum.setFromProjectionMatrix(tmp.pv);

    if (!(import.meta.env.DEV && preview.paused)) {
      const res = world.schedule.tick(t, live.current.hold, inView);
      for (let i = 0; i < res.launched.length; i++) {
        show(res.launched[i]!);
      }
      // The Post Office robot may wave a hangar rocket off (it only reads this).
      if (res.launched.length) publishLaunches(res.launched);
    }
    for (const a of world.actives) {
      if (!a.on) continue;
      if (!place(a, t, dt)) release(a);
    }
    commitIris();
    world.trails.update(dt);

    // Hover: from the last pointer position, every third frame.
    const hv = tmp.hover;
    if (++tmp.frame % T.hoverEveryFrames === 0 && pointer.current.in && live.current.hoverOn) {
      const list = tmp.pickList;
      list.length = 0;
      let k = 0;
      for (const a of world.actives) {
        if (!a.on || a.resting || !a.group.visible) continue;
        const pk = tmp.picks[k++]!;
        pk.id = a.fid;
        pk.at.copy(a.pos);
        pk.radius = Math.max(
          a.style.length * T.hoverRadiusLengths,
          cam.position.distanceTo(a.pos) * T.hoverScreenShare,
        );
        list.push(pk);
      }
      if (list.length > 0) {
        tmp.ray.origin.copy(cam.position);
        tmp.ray.dir
          .set(pointer.current.x, pointer.current.y, 0.5)
          .unproject(cam)
          .sub(cam.position)
          .normalize();
        const hit = pickRocket(tmp.ray, list);
        if (hit !== null) {
          hv.id = hit;
          hv.until = t + T.hoverSeconds;
        }
      }
    }
    const el = label.current;
    if (el) {
      const a = hv.until > t && live.current.hoverOn ? findByFid(hv.id) : undefined;
      if (a && a.group.visible) {
        // The text is built when the hovered rocket (or the names) change, not every frame.
        if (hv.names !== live.current.names || hv.textFid !== a.fid || hv.text === "") {
          hv.names = live.current.names;
          hv.textFid = a.fid;
          const built = hoverText(a.dest, live.current.names);
          if (built !== hv.text) {
            hv.text = built;
            el.textContent = built;
          }
        }
        const text = hv.text;
        tmp.d.copy(a.pos).project(cam);
        const visible =
          text !== "" && tmp.d.z < 1 && Math.abs(tmp.d.x) < 1.2 && Math.abs(tmp.d.y) < 1.2;
        el.style.visibility = visible ? "visible" : "hidden";
        if (visible) {
          const x = ((tmp.d.x + 1) / 2) * state.size.width;
          const y = ((1 - tmp.d.y) / 2) * state.size.height - T.hoverLabelLift;
          // Rewritten only when the position, to a tenth of a pixel, has moved.
          const rx = Math.round(x * 10);
          const ry = Math.round(y * 10);
          if (rx !== hv.px || ry !== hv.py) {
            hv.px = rx;
            hv.py = ry;
            el.style.transform = `translate3d(${(rx / 10).toFixed(1)}px, ${(ry / 10).toFixed(1)}px, 0) translate(-50%, -100%)`;
          }
        }
      } else if (el.style.visibility !== "hidden") {
        el.style.visibility = "hidden";
        hv.text = "";
        hv.px = Number.NaN;
      }
    }
  });

  const findByFid = (fid: number): Active | undefined => {
    for (const a of world.actives) if (a.on && a.fid === fid) return a;
    return undefined;
  };

  // ---------------------------------------------------------------- development hook

  // Held in a ref so the frame loop above reads one object; filled only in development.
  useEffect(() => {
    if (!import.meta.env.DEV || !trafficPreviewOn(window.location.search)) return;
    let nextFid = -1;
    const now = () => clock.elapsedTime;
    const start = (
      style: RocketStyle,
      path: TrafficPath,
      dest: Destination,
      u: number | null,
    ): number | null => {
      const a = begin(nextFid, style, path, now(), dest);
      if (!a) return null;
      nextFid--;
      a.frozenU = u;
      return a.fid;
    };
    const screen = (a: Active) => {
      const v = new THREE.Vector3().copy(a.pos).project(camera);
      const size = gl.domElement.getBoundingClientRect();
      return {
        x: ((v.x + 1) / 2) * size.width + size.left,
        y: ((1 - v.y) / 2) * size.height + size.top,
        onscreen: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1,
      };
    };
    const hook = {
      /** Stop launching new flights (those in the air go on). */
      warmMs: () => preview.warmMs,
      debugHover: () => ({
        ptr: { ...pointer.current },
        hover: { ...tmp.hover },
        frame: tmp.frame,
        t: clock.elapsedTime,
      }),
      /** Hide or show all traffic (to compare frame times). */
      off(on: boolean) {
        preview.off = on;
        world.root.visible = !on;
      },
      pause(on: boolean) {
        preview.paused = on;
      },
      /** Hide every rocket, scheduled or forced. */
      clear() {
        for (const a of world.actives) if (a.on && !a.rocket && !a.resting) release(a);
      },
      /** The rockets showing now. */
      state() {
        return world.actives
          .filter((a) => a.on)
          .map((a) => ({
            fid: a.fid,
            kind: a.resting ? "resting" : a.parked ? "parked" : a.path!.kind,
            rocket: a.rocket,
            rest: a.resting ? { ...a.rest } : null,
            phase: a.phase,
            u: a.u,
            /** Seconds since the flight proper began (negative while the data rocket rolls out and is raised). */
            since: clock.elapsedTime - a.startedAt,
            secs: a.path?.seconds ?? 0,
            frozen: a.frozenU !== null,
            visible: a.group.visible,
            text: hoverText(a.dest, live.current.names),
            pos: a.pos.toArray(),
            pad: a.hasEnd ? padLive(a.end, clock.elapsedTime, new THREE.Vector3()).toArray() : null,
            ...screen(a),
          }));
      },
      /** Queue a data route as the belt events would (stop plain traffic with pause(true) to watch it alone). */
      enqueue: (route: BeltRoute) => world.schedule.enqueueData(route),
      /** Send a parked data rocket on its way out now (as if its stay were over). */
      releaseBay: (id: AsteroidId) => world.schedule.releaseBay(id),
      /** Rockets in the air by the schedule alone (not forced ones). */
      inAir: () => world.schedule.inAir().length,
      /** The seven asteroid rockets: where each stands, or null while flying. */
      fleet: () => world.schedule.fleet().map((r) => ({ id: r.id, at: r.at && { ...r.at } })),
      /** Put an asteroid's own rocket in a bay or on a pad at once (stop the schedule first with pause(true)). */
      park(id: AsteroidId, host: AsteroidId, pad = 1) {
        const a = ownOf(id);
        if (!a) return null;
        a.resting = true;
        a.path = null;
        a.rest.id = host;
        a.rest.pad = pad;
        return a.fid;
      },
      /** A visit flight for an asteroid's own rocket (from its pad to `to`'s bay), optionally held at u. */
      visit(from: AsteroidId, to: AsteroidId, u: number | null = null, seed = 1) {
        const path = visitPath(from, to, seed, now(), world.ctx);
        const a = fly(nextFid--, ownOf(from), path, now(), {
          kind: "building",
          id: to,
          home: false,
        });
        if (a) a.frozenU = u;
        return a ? a.fid : null;
      },
      /** The way home from `host`'s bay to the rocket's own pad. */
      leave(host: AsteroidId, own: AsteroidId, u: number | null = null, seed = 1) {
        const path = leavePath(host, own, seed, now(), world.ctx);
        const a = fly(nextFid--, ownOf(own), path, now(), {
          kind: "building",
          id: own,
          home: true,
        });
        if (a) a.frozenU = u;
        return a ? a.fid : null;
      },
      /** The three ambient spots now: the parked rocket's style index, or null when empty. */
      spots: () =>
        world.schedule
          .ambientSpots()
          .map((x) => ({ asteroid: x.asteroid, pad: x.pad, parked: x.style !== null })),
      /** Preview only: stand an ambient rocket on a spot at once (stop the schedule first with pause(true)). */
      parkAmbient(k: number, style = 0) {
        const sp = world.schedule.ambientSpots()[k]!;
        const a = begin(nextFid--, AMBIENT_STYLES[style]!, null, now(), { kind: "outbound" });
        if (!a) return null;
        a.resting = true;
        a.stays = true;
        a.spot = -1;
        a.rest.id = sp.asteroid;
        a.rest.pad = sp.pad;
        return a.fid;
      },
      /** Put the camera near an ambient spot (0, 1: the Post Office's hangars; 2: the station's top pad). */
      frameSpot(k: number, dist = 6, yawDeg = 0, rise = 0.4) {
        const t = now();
        const sp = world.schedule.ambientSpots()[k]!;
        const pad = padLive({ id: sp.asteroid, pad: sp.pad }, t, new THREE.Vector3());
        const out = new THREE.Vector3(0, 0, 1);
        if (sp.asteroid) {
          const g = world.ctx.growthOf(sp.asteroid);
          out
            .copy(pad)
            .sub(rockCentreWorld(sp.asteroid, t, orbitSpeed, g))
            .setY(0)
            .normalize();
        }
        out.applyAxisAngle(new THREE.Vector3(0, 1, 0), (yawDeg * Math.PI) / 180);
        out.y += rise;
        camera.position.copy(pad).addScaledVector(out.normalize(), dist);
        const aimAt = pad.clone().add(new THREE.Vector3(0, 1.2, 0));
        const ctl = controls as unknown as { target: THREE.Vector3; update(): void } | null;
        (ctl as unknown as { minDistance: number } | null) &&
          ((ctl as unknown as { minDistance: number }).minDistance = 1);
        ctl?.target.copy(aimAt);
        ctl?.update();
        camera.lookAt(aimAt);
        return pad.toArray();
      },
      /** Put the camera near an asteroid's visitor bay, on the side the bay faces, looking at the cradle. */
      frameBay(host: AsteroidId, dist = 6, yawDeg = 0, rise = 0.3) {
        const t = now();
        const g = world.ctx.growthOf(host);
        const bay = padInto(host, 1, t, orbitSpeed, g, new THREE.Vector3());
        const out = bay
          .clone()
          .sub(rockCentreWorld(host, t, orbitSpeed, g))
          .setY(0)
          .normalize();
        out.applyAxisAngle(new THREE.Vector3(0, 1, 0), (yawDeg * Math.PI) / 180);
        out.y += rise;
        camera.position.copy(bay).addScaledVector(out.normalize(), dist);
        const ctl = controls as unknown as { target: THREE.Vector3; update(): void } | null;
        if (ctl) (ctl as unknown as { minDistance: number }).minDistance = 1;
        const aimAt = bay.clone().add(new THREE.Vector3(0, 1.0, 0));
        ctl?.target.copy(aimAt);
        ctl?.update();
        camera.lookAt(aimAt);
        return bay.toArray();
      },
      /** Put the camera at `target` plus `offset` (world units), looking at `target`; call it every frame to follow a moving point. */
      frameAt(target: [number, number, number], offset: [number, number, number]) {
        const aimAt = new THREE.Vector3(...target);
        camera.position.copy(aimAt).add(new THREE.Vector3(...offset));
        const ctl = controls as unknown as { target: THREE.Vector3; update(): void } | null;
        if (ctl) (ctl as unknown as { minDistance: number }).minDistance = 0.5;
        ctl?.target.copy(aimAt);
        ctl?.update();
        camera.lookAt(aimAt);
      },
      /** An asteroid's own return flight, optionally held at u (0 on the pad, 1 settled). */
      ret(id: AsteroidId, u: number | null = null, seed = 1) {
        const path = returnPath(id, seed, now(), world.ctx);
        const dest: Destination = { kind: "building", id, home: true };
        const a = fly(nextFid--, ownOf(id), path, now(), dest);
        if (a) a.frozenU = u;
        return a ? a.fid : null;
      },
      /** An ambient flight from or to the station's top pad or the Post Office's pads. */
      ambient(o: { pad: "top" | "office"; dir: "out" | "in" }, u: number | null = null, style = 0) {
        for (let seed = 1; seed < 400; seed++) {
          const path = ambientPath(seed, now(), world.ctx);
          if (path.kind !== (o.dir === "out" ? "outbound" : "inbound")) continue;
          if ((o.pad === "office") !== (path.home === "mail")) continue;
          const dest: Destination =
            path.kind === "outbound"
              ? { kind: "outbound" }
              : path.home
                ? { kind: "building", id: path.home as BuildingId, home: false }
                : { kind: "station" };
          return start(AMBIENT_STYLES[style % AMBIENT_STYLES.length]!, path, dest, u);
        }
        return null;
      },
      /** A rocket standing between the camera and an asteroid, on the line to its middle. */
      parkInFront(id: AsteroidId, share = 0.5) {
        const a = world.actives.find((x) => !x.on);
        const target = asteroids.find((x) => x.id === id);
        if (!a || !target) return null;
        const style = AMBIENT_STYLES[0]!;
        const s = begin(nextFid--, style, null, now(), { kind: "outbound" });
        if (!s) return null;
        s.parked = true;
        s.pos.copy(camera.position).lerp(target.group.position, share);
        s.nose.copy(target.group.position).sub(camera.position).normalize();
        s.nose.cross(new THREE.Vector3(0, 1, 0)).normalize(); // broadside, so it covers the most
        return s.fid;
      },
      /**
       * A rocket that crosses the picture: `dist` ahead of the camera, moving broadside to its
       * view at `speed` units a second, in the middle of the picture after `secs` seconds.
       */
      flyBy(dist = 18, speed = 3, secs = 3, lift = 0.17) {
        const s = begin(nextFid--, AMBIENT_STYLES[2 % AMBIENT_STYLES.length]!, null, now(), {
          kind: "outbound",
        });
        if (!s) return null;
        s.parked = true;
        const ahead = camera.getWorldDirection(new THREE.Vector3());
        const side = new THREE.Vector3()
          .copy(ahead)
          .cross(new THREE.Vector3(0, 1, 0))
          .normalize();
        s.nose.copy(side);
        s.vel.copy(side).multiplyScalar(speed);
        s.pos
          .copy(camera.position)
          .addScaledVector(ahead, dist)
          .addScaledVector(side, -speed * secs);
        s.pos.y += dist * lift; // above the console, in the window
        return s.fid;
      },
      setU(fid: number, u: number) {
        const a = findByFid(fid);
        if (a) a.frozenU = u;
      },
      /** Where an asteroid is on the page, in pixels. */
      asteroidAt(id: AsteroidId) {
        const target = asteroids.find((x) => x.id === id);
        if (!target) return null;
        const v = new THREE.Vector3().copy(target.group.position).project(camera);
        const size = gl.domElement.getBoundingClientRect();
        return {
          x: ((v.x + 1) / 2) * size.width + size.left,
          y: ((1 - v.y) / 2) * size.height + size.top,
        };
      },
      /**
       * From a desk view: how far (0 to 1) the camera's aim must turn toward the rocket for it
       * to show inside the middle of the picture (1 or more: it cannot). `apply` holds that
       * turn from now on (the camera rig re-aims every frame; this re-aims it just before each
       * draw). `nudge(fid, false, 0.78, true)` with no rocket found, or `release`, lets go.
       */
      nudge(fid: number, apply = false, margin = 0.78) {
        const a = findByFid(fid);
        const ctl = controls as unknown as { target: THREE.Vector3 } | null;
        if (!a || !ctl) return null;
        const probe = camera.clone();
        const v = new THREE.Vector3();
        const at = (f: number) => {
          probe.position.copy(camera.position);
          probe.lookAt(v.copy(ctl.target).lerp(a.pos, f));
          probe.updateMatrixWorld(true);
          const p = new THREE.Vector3().copy(a.pos).project(probe);
          return p.z < 1 && Math.abs(p.x) < margin && Math.abs(p.y) < margin;
        };
        let found = -1;
        for (let k = 0; k <= 20; k++) {
          if (at(k / 20)) {
            found = k / 20;
            break;
          }
        }
        if (found >= 0 && apply) aim.current = { fid, f: found };
        return found;
      },
      release() {
        aim.current = null;
      },
      /** The belt's start view. */
      home() {
        aim.current = null;
        const ctl = controls as unknown as { target: THREE.Vector3; update(): void } | null;
        camera.position.set(...BELT_HOME.position);
        ctl?.target.set(...BELT_HOME.target);
        ctl?.update();
        camera.lookAt(...BELT_HOME.target);
      },
      /** Put the camera `dist` from a rocket, looking at it, from the side and a little above. */
      frame(fid: number, dist: number, side = 1, rise = 0.25, yawDeg = 0) {
        const a = findByFid(fid);
        if (!a) return false;
        const dir = new THREE.Vector3().copy(a.nose).cross(new THREE.Vector3(0, 1, 0));
        if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
        dir.normalize().multiplyScalar(side);
        dir.y += rise;
        dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), (yawDeg * Math.PI) / 180);
        camera.position.copy(a.pos).addScaledVector(dir.normalize(), dist);
        const ctl = controls as unknown as { target: THREE.Vector3; update(): void } | null;
        if (ctl) (ctl as unknown as { minDistance: number }).minDistance = 1;
        ctl?.target.copy(a.pos);
        ctl?.update();
        camera.lookAt(a.pos);
        return true;
      },
    };
    (window as unknown as { __aicityTraffic?: typeof hook }).__aicityTraffic = hook;
    const before = scene.onBeforeRender;
    scene.onBeforeRender = function (...args) {
      before.apply(this, args);
      const held = aim.current;
      const [, , cam, target] = args as unknown as [unknown, unknown, THREE.Camera, unknown];
      const a = held && !target ? findByFid(held.fid) : undefined;
      const ctl = controls as unknown as { target: THREE.Vector3 } | null;
      if (a && ctl) {
        cam.lookAt(new THREE.Vector3().copy(ctl.target).lerp(a.pos, held!.f));
        cam.updateMatrixWorld(true);
      }
    };
    return () => {
      scene.onBeforeRender = before;
      delete (window as unknown as { __aicityTraffic?: typeof hook }).__aicityTraffic;
    };
  }, [world, asteroids, camera, gl, clock, controls, preview, scene]);

  return <primitive object={world.root} />;
}
