// The notification shuttle: a small white and royal-blue shuttle that flies once
// across the belt, towing its banner on a glowing line.
//
// The shuttle (shuttleModel.ts) is built from the rocket kit's own parts (white plated
// hull, blue tint, swept fins, engine bells, lights) with a framed glass cockpit and a
// small robot at the window. Fire and
// smoke come from its nozzles through the shared trail system (trimmed on Balanced, like
// the rockets').
//
// The banner is page text (sharp at any size), moved each frame so it flies behind
// and a little above the rocket, joined to a hitch on the rocket's back by the tow
// line (drawn by the banner itself, see notifications.css). The trail streams straight
// behind the nozzles, below the line, so nothing overlaps.
//
// The path is worked out from the camera when the flight starts, so it always
// crosses the screen, and the rocket looks about a sixth of the station's length
// however far the belt is zoomed.
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import { LOOK } from "../belt/look";
import type { Kit } from "../belt/materials";
import { animateShuttle, createShuttleRig, SHUTTLE_LENGTH } from "./shuttleModel";
import { pointOnPath, shuttlePath } from "./shuttlePath";

const STATION_LENGTH = 44; // scene units, solar panel tip to tip (what you see as its length)
const DEPTH_SHARE = 0.4; // matches shuttlePath: the rocket flies at 40 % of the camera's distance
const MODEL_LENGTH = SHUTTLE_LENGTH; // the shuttle as built in shuttleModel.ts, nozzle to nose
/** It flies 0.4 of the way to what the camera looks at, so this keeps it a sixth of the station on screen. */
const SCALE = ((STATION_LENGTH / 6) * DEPTH_SHARE) / MODEL_LENGTH;
/** Where the tow line is fixed: on the rocket's back, just in front of the fins. */
const HITCH = new THREE.Vector3(0, 0.5, -0.35);
/** Banner position relative to the hitch on screen: this far behind, this far above. */
export const TOW_GAP_PX = 96;
export const TOW_LIFT_PX = 28;
/** The tow line runs from the banner's leading edge down to the hitch. */
const TOW_LENGTH_PX = Math.hypot(TOW_GAP_PX, TOW_LIFT_PX);
const TOW_ANGLE_DEG = (Math.atan2(TOW_LIFT_PX, TOW_GAP_PX) * 180) / Math.PI;

/** Dev-only follow camera settings (see devFollow). */
type ShuttleFollow = { dist: number; side: number; rise: number; ahead?: number };

type Props = {
  /** The belt's shared materials (the shuttle's hull, steel and lights come from it). */
  kit: Kit;
  banner: RefObject<HTMLDivElement | null>;
  onDone: () => void;
};

export function Shuttle({ kit, banner, onDone }: Props) {
  const { camera, controls, size, scene, gl } = useThree() as unknown as {
    camera: THREE.PerspectiveCamera;
    controls: { target: THREE.Vector3 } | null;
    size: { width: number; height: number };
    scene: THREE.Scene;
    gl: THREE.WebGLRenderer;
  };
  const group = useRef<THREE.Group>(null);
  const started = useRef<number | null>(null);
  const done = useRef(false);
  const tmp = useMemo(
    () => ({
      p: new THREE.Vector3(),
      ahead: new THREE.Vector3(),
      aheadOnScreen: new THREE.Vector3(),
      s: new THREE.Vector3(),
      last: -1,
      follow: new THREE.Vector3(),
    }),
    [],
  );

  // Worked out once, when this flight starts.
  const flight = useMemo(() => {
    const target = controls ? controls.target.clone() : new THREE.Vector3();
    const path = shuttlePath(camera.position.clone(), target, camera.fov);
    return { path, scale: SCALE * LOOK.notifications.rocketSize };
  }, []);

  // Built once per flight from the kit's shared materials; the shuttle's own geometry,
  // materials and trail are freed when it leaves. The trail is world-space, so it lives in
  // the scene, not in the scaled group; it goes with the shuttle when the flight ends.
  const parts = useMemo(() => createShuttleRig(kit), []);
  useLayoutEffect(() => {
    scene.add(parts.trails.mesh);
    // Compile its shaders now (with the scene's lights) so the first draw does not hitch.
    const hidden: THREE.Object3D[] = [];
    parts.model.group.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    try {
      gl.compile(parts.model.group, camera, scene);
      gl.compile(parts.trails.mesh, camera, scene);
    } catch {
      // a warm-up only
    }
    for (const o of hidden) o.visible = false;
    return () => {
      scene.remove(parts.trails.mesh);
      parts.dispose();
    };
  }, [parts, scene, gl, camera]);

  /** Dev builds only: a live-check script sets window.__aicityShuttleFollow to ride beside the shuttle, aimed at it every frame. */
  const devFollow = (g: THREE.Group) => {
    const f = (window as unknown as { __aicityShuttleFollow?: ShuttleFollow })
      .__aicityShuttleFollow;
    if (!f) return;
    g.updateMatrixWorld(true);
    // Beside it on its left or right (its local x), a little above, at `dist` scene units.
    tmp.follow
      .set(f.side, f.rise, f.ahead ?? 0)
      .normalize()
      .transformDirection(g.matrixWorld);
    camera.position.copy(g.position).addScaledVector(tmp.follow, f.dist);
    controls?.target.copy(g.position);
    camera.lookAt(g.position);
    camera.updateMatrixWorld(true);
  };

  useFrame((state) => {
    const g = group.current;
    const el = banner.current;
    if (!g) return;
    const now = state.clock.elapsedTime;
    const dt = tmp.last < 0 ? 0 : Math.min(0.1, now - tmp.last);
    tmp.last = now;
    parts.trails.update(dt);
    if (done.current) return;
    if (started.current === null) started.current = now;
    const k = (now - started.current) / LOOK.notifications.flightSeconds;
    if (k >= 1) {
      done.current = true;
      if (el) el.style.opacity = "0";
      onDone();
      return;
    }
    pointOnPath(flight.path, k, tmp.p);
    pointOnPath(flight.path, Math.min(1, k + 0.01), tmp.ahead);
    g.position.copy(tmp.p);
    g.lookAt(tmp.ahead);
    g.rotateZ(Math.sin(k * Math.PI) * 0.18); // a gentle bank through the turn
    animateShuttle(parts.model, now);
    parts.emit(g, dt);
    if (import.meta.env.DEV) devFollow(g);

    if (!el) return;
    g.localToWorld(tmp.s.copy(HITCH));
    tmp.s.project(camera);
    if (tmp.s.z >= 1) {
      el.style.opacity = "0";
      return;
    }
    const x = (tmp.s.x * 0.5 + 0.5) * size.width;
    const y = (-tmp.s.y * 0.5 + 0.5) * size.height;
    // Which way it's moving on screen decides which side the banner trails on.
    const goingRight = tmp.aheadOnScreen.copy(tmp.ahead).project(camera).x >= tmp.s.x;
    el.dataset.dir = goingRight ? "right" : "left";
    el.style.setProperty("--tow-length", `${TOW_LENGTH_PX}px`);
    el.style.setProperty("--tow-angle", `${goingRight ? TOW_ANGLE_DEG : -TOW_ANGLE_DEG}deg`);
    const bx = goingRight ? x - TOW_GAP_PX : x + TOW_GAP_PX;
    const pull = goingRight ? "-100%" : "0%"; // the banner's leading edge sits at bx
    el.style.transform = `translate(${bx}px, ${y - TOW_LIFT_PX}px) translate(${pull}, -50%)`;
    el.style.opacity = "1";
  });

  return (
    <group ref={group} scale={flight.scale}>
      <primitive object={parts.model.group} />
    </group>
  );
}
