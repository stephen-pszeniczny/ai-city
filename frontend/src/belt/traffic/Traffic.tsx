// The belt's rocket traffic: the schedule's flights drawn as pooled rockets with fire and
// smoke trails. Every rocket mesh is built once (a few per style) and shown or hidden; the
// trails are one instanced mesh. Nothing here takes a click (every mesh has raycast off) and
// nothing is allocated per frame. Hover: from the last pointer position, every third frame,
// the rocket the pointer is on gets a small label saying where it is going (never the cursor).
//
// A rocket leaves a pad nose up, flies its path, and comes down tail first onto its pad
// (a retro landing: it turns over in the last LOOK.traffic.flipSec seconds), settles there
// upright, then hides. A far end has no pad: the rocket grows in or shrinks away there.
// Traffic shows from inside the station too, so rockets pass the control rooms' windows.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import type { BuildingId } from "../../api";
import type { AsteroidBuilding } from "../asteroids";
import { BELT_HOME } from "../beltHome";
import { useHold } from "../HoldContext";
import { LOOK, motionScale } from "../look";
import type { Kit } from "../materials";
import { qualityPreset } from "../quality";
import { STATION_TOP_PAD } from "../stationKeepOut";
import type { AsteroidId } from "../surfaceLayout";
import { padInto, padNormalInto, type Vec3 } from "./padPoints";
import { buildRocket, legDeploy, setRocketPhase } from "./rocketKit";
import { AMBIENT_STYLES, DATA_STYLE, ROCKET_STYLES, type RocketStyle } from "./rocketStyles";
import { ease } from "./flightEase";
import { createTrails } from "./trails";
import { hoverText, pickRocket } from "./trafficHover";
import {
  ambientPath,
  headingAt,
  pointAt,
  returnPath,
  shiftStart,
  type PathContext,
  type TrafficPath,
} from "./trafficPaths";
import { trafficPreviewOn } from "./trafficPreview";
import { createSchedule, type Destination, type Flight } from "./trafficSchedule";

const T = LOOK.traffic;
/** Most rockets shown at once: the flights, plus any still settling, plus a few forced by a preview. */
const MAX_ACTIVE = T.maxInAir + 5;

const smooth01 = (x: number): number => {
  const k = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return k * k * (3 - 2 * k);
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
  start: PadRef;
  end: PadRef;
  flipSet: boolean;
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
};

export function Traffic({
  kit,
  asteroids,
  orbitSpeed,
  reducedMotion,
  names,
  label,
  hoverOn,
}: TrafficProps) {
  const { camera, gl, clock, controls, scene } = useThree();
  const hold = useHold();
  // Fewer puffs on Balanced and with reduced motion.
  const emitScale = qualityPreset(LOOK.quality.level).particleScale * motionScale(reducedMotion);
  /** Development only: pause the schedule, and how long the warm-up took. */
  const preview = useMemo(() => ({ paused: false, off: false, warmMs: 0 }), []);
  /** Development only: a held turn of the camera's aim toward a rocket. */
  const aim = useRef<{ fid: number; f: number } | null>(null);
  const live = useRef({ names, hoverOn, hold });
  live.current = { names, hoverOn, hold };

  const world = useMemo(() => {
    const ctx: PathContext = {
      speed: orbitSpeed,
      growthOf: (id) => asteroids.find((a) => a.id === id)?.scale() ?? 1,
      // The moving camera spots (desk views, rooms, belt start) come from trafficCameras
      // inside each path's own check; nothing fixed is left to add.
      cameras: [],
    };
    const schedule = createSchedule({
      quality: LOOK.quality.level,
      seed: 20261203,
      ctx,
    });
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
    for (const s of AMBIENT_STYLES) add(s, 2);
    add(DATA_STYLE, 2);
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
    return { ctx, schedule, root, pools, trails, actives };
  }, [kit, asteroids, orbitSpeed]);

  useEffect(
    () => () => {
      world.trails.dispose();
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
    for (const f of res.launched) begin(f.id, f.style, f.path, f.startedAt, f.dest);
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
      hover: { id: 0, until: -1, text: "" },
      frame: 0,
      lastT: -1,
      launchedSeen: 0,
    };
  }, []);

  const inView = useMemo(() => (p: Vec3) => tmp.frustum.containsPoint(p), [tmp]);

  // ---------------------------------------------------------------- rockets

  const padLive = (ref: PadRef, t: number, out: THREE.Vector3): THREE.Vector3 =>
    ref.id
      ? padInto(ref.id, ref.pad, t, orbitSpeed, world.ctx.growthOf(ref.id), out)
      : out.copy(STATION_TOP_PAD);
  const padUp = (ref: PadRef, t: number, out: THREE.Vector3): THREE.Vector3 =>
    ref.id ? padNormalInto(ref.id, ref.pad, t, out) : out.set(0, 1, 0);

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
    slot.vel.set(0, 0, 0);
    slot.emitAcc = 0;
    slot.phase = "";
    slot.hasStart = slot.hasEnd = false;
    if (path) {
      const home: PadRef = { id: path.home ?? null, pad: path.homePad };
      if (path.kind === "outbound" || path.kind === "return") {
        slot.hasStart = true;
        slot.start.id = home.id;
        slot.start.pad = home.pad;
      }
      if (path.kind === "inbound" || path.kind === "return") {
        slot.hasEnd = true;
        slot.end.id = home.id;
        slot.end.pad = home.pad;
      }
    }
    slot.group.visible = true;
    // Start the roll from the horizontal, so a rocket on the pad is not twisted.
    slot.ref.set(0, 0, 1);
    return slot;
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
    const { p, h, n, live, d, back, nozzle } = tmp;
    const L = a.style.length;
    let scale = 1;
    let heat: number = T.cruiseHeat;
    let burning = false;
    let deploy = 0;
    if (a.parked) {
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
        if (!a.hasEnd || (a.frozenU === null && age >= T.settleSec)) return false;
        a.phase = "landed";
        a.u = 1;
        deploy = 1;
        padLive(a.end, t, live);
        padUp(a.end, t, n);
        p.copy(live).addScaledVector(n, L / 2);
        h.copy(n);
      } else {
        const u = elapsed / secs;
        a.u = u;
        deploy = legDeploy(elapsed, secs - elapsed, a.hasStart, a.hasEnd);
        const e = ease(u);
        pointAt(path, e, p);
        headingAt(path, e, h);
        a.phase = "flight";
        burning = true;
        if (a.hasStart) {
          // Lifting off: stand on the pad, follow it as it turns, leave along its up.
          const w = 1 - smooth01(elapsed / T.padLiftSec);
          if (w > 0) {
            padLive(a.start, t, live);
            padUp(a.start, t, n);
            p.addScaledVector(d.copy(live).sub(path.from()), w);
            p.addScaledVector(n, (L / 2) * w);
            h.lerp(n, w).normalize();
            heat = T.cruiseHeat + (1 - T.cruiseHeat) * w;
            if (elapsed < 0.4) a.phase = "liftoff";
          }
        }
        if (a.hasEnd) {
          const left = secs - elapsed;
          const w = 1 - smooth01(left / T.padLiftSec);
          padUp(a.end, t, n);
          if (w > 0) {
            p.addScaledVector(n, (L / 2) * w);
            heat = Math.max(heat, T.cruiseHeat + (1 - T.cruiseHeat) * w);
          }
          // Turn over, tail first, for the landing.
          const s = smooth01(1 - left / T.flipSec);
          if (s > 0) {
            if (!a.flipSet) {
              a.flipSet = true;
              a.flipAxis.copy(h).cross(n);
              if (a.flipAxis.lengthSq() < 1e-4) a.flipAxis.set(-h.z, 0, h.x);
              if (a.flipAxis.lengthSq() < 1e-6) a.flipAxis.set(1, 0, 0);
              a.flipAxis.normalize();
            }
            // Axis made square to the heading, then the heading turned by up to half a turn.
            d.copy(a.flipAxis).addScaledVector(h, -a.flipAxis.dot(h));
            if (d.lengthSq() < 1e-8) d.set(-h.z, 0, h.x);
            d.normalize();
            const ang = Math.PI * s;
            const along = Math.cos(ang);
            const across = Math.sin(ang);
            back.copy(d).cross(h).multiplyScalar(across);
            h.multiplyScalar(along).add(back);
            // Down onto the pad: ease the nose to the pad's up for the last part.
            h.lerp(n, smooth01((s - 0.6) / 0.4)).normalize();
            a.phase = "landing";
          }
        }
        // A far end has no pad: grow in there, or shrink away.
        if (!a.hasStart) scale = Math.min(scale, smooth01(elapsed / T.fadeSec));
        if (!a.hasEnd) scale = Math.min(scale, smooth01((secs - elapsed) / T.fadeSec));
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
    a.group.scale.setScalar(Math.max(scale, 0.001));
    a.group.visible = scale > 0.02;
    a.pos.copy(p);
    a.nose.copy(h);
    if (burning && scale > 0.5) {
      a.emitAcc += dt * T.emitPerSec * emitScale;
      back.copy(h).multiplyScalar(-1);
      nozzle.copy(p).addScaledVector(h, -L / 2);
      for (let i = 0; a.emitAcc >= 1 && i < 4; i++, a.emitAcc -= 1) {
        world.trails.emit(nozzle, back, heat);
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
        const f: Flight = res.launched[i]!;
        begin(f.id, f.style, f.path, f.startedAt, f.dest);
      }
    }
    for (const a of world.actives) {
      if (!a.on) continue;
      if (!place(a, t, dt)) release(a);
    }
    world.trails.update(dt);

    // Hover: from the last pointer position, every third frame.
    const hv = tmp.hover;
    if (++tmp.frame % T.hoverEveryFrames === 0 && pointer.current.in && live.current.hoverOn) {
      const list = tmp.pickList;
      list.length = 0;
      let k = 0;
      for (const a of world.actives) {
        if (!a.on || !a.group.visible) continue;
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
        const text = hoverText(a.dest, live.current.names);
        if (text !== hv.text) {
          hv.text = text;
          el.textContent = text;
        }
        tmp.d.copy(a.pos).project(cam);
        const visible =
          text !== "" && tmp.d.z < 1 && Math.abs(tmp.d.x) < 1.2 && Math.abs(tmp.d.y) < 1.2;
        el.style.visibility = visible ? "visible" : "hidden";
        if (visible) {
          const x = ((tmp.d.x + 1) / 2) * state.size.width;
          const y = ((1 - tmp.d.y) / 2) * state.size.height - T.hoverLabelLift;
          el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
      } else if (el.style.visibility !== "hidden") {
        el.style.visibility = "hidden";
        hv.text = "";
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
        for (const a of world.actives) if (a.on) release(a);
      },
      /** The rockets showing now. */
      state() {
        return world.actives
          .filter((a) => a.on)
          .map((a) => ({
            fid: a.fid,
            kind: a.parked ? "parked" : a.path!.kind,
            phase: a.phase,
            u: a.u,
            secs: a.path?.seconds ?? 0,
            frozen: a.frozenU !== null,
            visible: a.group.visible,
            text: hoverText(a.dest, live.current.names),
            pos: a.pos.toArray(),
            pad: a.hasEnd ? padLive(a.end, clock.elapsedTime, new THREE.Vector3()).toArray() : null,
            ...screen(a),
          }));
      },
      /** Rockets in the air by the schedule alone (not forced ones). */
      inAir: () => world.schedule.inAir().length,
      /** An asteroid's own return flight, optionally held at u (0 on the pad, 1 settled). */
      ret(id: AsteroidId, u: number | null = null, seed = 1) {
        const path = returnPath(id, seed, now(), world.ctx);
        const dest: Destination = { kind: "building", id, home: true };
        return start(ROCKET_STYLES[id], path, dest, u);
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
