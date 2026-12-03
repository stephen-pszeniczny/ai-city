// The Vault greeting as plain maths: for any second of it, where the robot is,
// which way it faces, where its hands are, and how far the wheel, bolts and door
// have moved. The 3D door and robot both read from here, so they always agree.
//
// Positions are in the Vault robot's "away" frame: relative to its chair (the
// room's origin, floor level), the same frame RobotAway.position uses. Yaw 0
// faces the desk (+z); -π/2 faces back down the hallway (-x). Hand targets are
// in the robot's own body frame (as the arms are drawn).
import * as THREE from "three";

import { vaultDoor } from "../belt/vaultDoor.ts";
import { HOVER_HANDS, LAP_HANDS } from "./robotPoses.ts";
import {
  FLOOR_Y,
  HALL,
  HALL_SEAT,
  MODULE_X,
  ROBOT_HOVER,
  VAULT_DOOR,
  VAULT_GREETING as G,
} from "./stationLayout.ts";

export type GreetingPoints = {
  /** Sitting on the hallway seat. */
  seat: THREE.Vector3;
  /** Floating in front of the door, facing the wheel. */
  wheel: THREE.Vector3;
  /** Just inside the doorway. */
  doorway: THREE.Vector3;
  /** Sitting in the chair (where the greeting ends). */
  chair: THREE.Vector3;
  /** The wheel's centre (same frame). */
  wheelCentre: THREE.Vector3;
};

export type GreetingFrame = {
  /** How far the wheel has turned, radians. */
  wheel: number;
  /** Locking bolts: 0 out, 1 fully drawn back. */
  bolts: number;
  /** Door: 0 closed, 1 fully open. */
  door: number;
  robot: {
    position: THREE.Vector3;
    yaw: number;
    /** Hand targets in the robot's body frame while gripping the wheel, else null. */
    hands: [THREE.Vector3, THREE.Vector3] | null;
    /** How much of `hands` the robot still shows (1), against what it does itself (0). */
    handWeight: number;
    onChair: boolean;
  };
};

/** Total turn of the wheel while cracking it. */
const WHEEL_TURN = Math.PI * 2.5;
/** Wheel rim radius (matches the 3D wheel in VaultDoor.tsx). */
const WHEEL_RIM = 0.32;
/** Where the robot floats while turning the wheel: back from it, and off to the seat side. */
const STAND_OFF = 0.36;
const STAND_SIDE = -0.42;
/** Extra height of the hop above a straight line into the chair. */
const HOP = 0.35;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (u: number) => u * u * (3 - 2 * u);
const phase = (s: number, from: number, to: number) => clamp01((s - from) / (to - from));
const FACE_HALL = -Math.PI / 2;

export function greetingPoints(): GreetingPoints {
  // Station coordinates → the robot's frame (room origin at the module centre, floor level).
  const origin = new THREE.Vector3(MODULE_X.finance, FLOOR_Y, 0);
  const toFrame = (p: THREE.Vector3) => p.clone().sub(origin);
  const wheelFace = VAULT_DOOR.x - VAULT_DOOR.thickness / 2 - 0.08;
  const wheelCentre = toFrame(new THREE.Vector3(wheelFace, VAULT_DOOR.centreY, HALL.z));
  // It stands to the seat side of the wheel, turned toward it, so the camera
  // (coming down the middle of the hallway) sees the wheel and its hands.
  const wheel = toFrame(new THREE.Vector3(wheelFace - STAND_OFF, FLOOR_Y, HALL.z + STAND_SIDE));
  return {
    seat: toFrame(HALL_SEAT).setY(-ROBOT_HOVER),
    wheel,
    doorway: toFrame(new THREE.Vector3(VAULT_DOOR.x + 0.35, FLOOR_Y, HALL.z)),
    chair: new THREE.Vector3(0, -ROBOT_HOVER, 0),
    wheelCentre,
  };
}

/** The yaw that faces from `from` toward `to` (horizontal). */
const yawTo = (from: THREE.Vector3, to: THREE.Vector3) => Math.atan2(to.x - from.x, to.z - from.z);

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Writes `p` into `out` as seen in the robot's body frame, standing at `at` facing `yaw`. */
function toBody(out: THREE.Vector3, p: THREE.Vector3, at: THREE.Vector3, yaw: number) {
  return out.set(p.x - at.x, p.y - (at.y + ROBOT_HOVER), p.z - at.z).applyAxisAngle(Y_AXIS, -yaw);
}

const glidePath = (pts: GreetingPoints) =>
  new THREE.CatmullRomCurve3(
    [
      pts.wheel,
      pts.wheel.clone().lerp(pts.doorway, 0.5).setY(0.03),
      pts.doorway.clone().setY(0.05),
      new THREE.Vector3(pts.chair.x - 0.7, 0.05, pts.chair.z - 0.45),
      new THREE.Vector3(pts.chair.x, 0.05, pts.chair.z - 0.3),
    ],
    false,
    "centripetal",
  );
let cachedPath: { pts: GreetingPoints; curve: THREE.CatmullRomCurve3 } | null = null;

// Each frame's hand vectors, kept per frame object so a reused frame allocates nothing.
const handStore = new WeakMap<GreetingFrame, [THREE.Vector3, THREE.Vector3]>();

/** A frame to pass to `greetingAt` again and again (it is overwritten on each call). */
export function newGreetingFrame(): GreetingFrame {
  const frame: GreetingFrame = {
    wheel: 0,
    bolts: 0,
    door: 0,
    robot: { position: new THREE.Vector3(), yaw: 0, hands: null, handWeight: 0, onChair: false },
  };
  handStore.set(frame, [new THREE.Vector3(), new THREE.Vector3()]);
  return frame;
}

const scratch = {
  from: new THREE.Vector3(),
  rim: new THREE.Vector3(),
  grip: [new THREE.Vector3(), new THREE.Vector3()] as const,
};

/**
 * The greeting at `s` seconds after it starts (negative: still waiting on the seat). It is
 * written into `out` and returned (pass one frame each time to allocate nothing, as the room
 * does every frame); without `out` a fresh frame comes back.
 */
export function greetingAt(
  s: number,
  pts: GreetingPoints,
  out: GreetingFrame = newGreetingFrame(),
): GreetingFrame {
  const FACE_DOOR = yawTo(pts.wheel, pts.wheelCentre);
  const crackU = phase(s, G.toWheel, G.crack);
  const wheel = WHEEL_TURN * crackU * crackU; // stiff at first, then turning freer
  const bolts = clamp01((crackU - 0.6) / 0.4);
  const door = smooth(phase(s, G.crack, G.swing));
  const hands = handStore.get(out)!;
  const position = out.robot.position;
  out.wheel = wheel;
  out.bolts = bolts;
  out.door = door;
  out.robot.hands = null;
  out.robot.onChair = false;
  const done = (yaw: number, holding: boolean, onChair = false, weight = 1) => {
    out.robot.yaw = yaw;
    out.robot.hands = holding && weight > 0 ? hands : null;
    out.robot.handWeight = holding && weight > 0 ? weight : 0;
    out.robot.onChair = onChair;
    return out;
  };

  // Waiting beside the wall, the hands rest in the lap (hanging arms would poke into the wall);
  // they open to the hovering pose through the second half of the rise, and stay that way until
  // they take the wheel (so the hand the brain's action takes over from is never a jump away).
  const lap = (open: number) => {
    hands[0].lerpVectors(LAP_HANDS[0], HOVER_HANDS[0], open);
    hands[1].lerpVectors(LAP_HANDS[1], HOVER_HANDS[1], open);
  };
  if (s < 0) {
    position.copy(pts.seat);
    lap(0);
    return done(FACE_HALL, true);
  }
  if (s < G.rise) {
    // Rise off the seat and turn from the hallway toward the desk side.
    const u = smooth(s / G.rise);
    position.copy(pts.seat).setY(THREE.MathUtils.lerp(pts.seat.y, 0, u));
    lap(smooth(phase(s, G.rise * 0.5, G.rise)));
    return done(FACE_HALL * (1 - u), true);
  }
  if (s < G.toWheel) {
    const u = smooth(phase(s, G.rise, G.toWheel));
    position.copy(pts.seat).setY(0).lerp(pts.wheel, u);
    lap(1);
    return done(FACE_DOOR * u, true);
  }
  if (s < G.swing) {
    // At the wheel: grip the rim and turn it, then stand back a touch as the door swings.
    const back = smooth(phase(s, G.crack, G.swing)) * 0.12;
    position.copy(pts.wheel);
    position.x -= back;
    // Hands on opposite sides of the rim, turning with it. The wheel faces -x, so the
    // rim runs round in y and z; "a" is measured from +z toward +y.
    const at = (a: number, into: THREE.Vector3) =>
      toBody(
        into,
        scratch.rim.set(
          pts.wheelCentre.x,
          pts.wheelCentre.y + Math.sin(a) * WHEEL_RIM,
          pts.wheelCentre.z + Math.cos(a) * WHEEL_RIM,
        ),
        position,
        FACE_DOOR,
      );
    // The hands come up from the hovering pose to the rim as it starts to turn.
    // Once the wheel is cracked they let go and go back to hovering.
    const grab =
      smooth(phase(s, G.toWheel, G.toWheel + 0.9)) * (1 - smooth(phase(s, G.crack, G.crack + 0.6)));
    hands[0].lerpVectors(HOVER_HANDS[0], at(Math.PI + wheel, scratch.grip[0]), grab);
    hands[1].lerpVectors(HOVER_HANDS[1], at(wheel, scratch.grip[1]), grab);
    return done(FACE_DOOR, true);
  }
  if (s < G.glide) {
    if (cachedPath?.pts !== pts) cachedPath = { pts, curve: glidePath(pts) };
    const u = smooth(phase(s, G.swing, G.glide));
    cachedPath.curve.getPointAt(u, position);
    if (u < 0.05) {
      // ease off the stand-back spot
      const start = scratch.from.copy(pts.wheel);
      start.x -= 0.12;
      position.lerp(start, 1 - u / 0.05);
    }
    lap(1);
    return done(FACE_DOOR * (1 - u), true);
  }
  if (s < G.seated) {
    // Hop: up and over into the chair.
    const u = phase(s, G.glide, G.seated);
    position.set(pts.chair.x, 0.05, pts.chair.z - 0.3).lerp(pts.chair, smooth(u));
    position.y += 4 * HOP * u * (1 - u);
    lap(1);
    return done(0, true);
  }
  // Seated: the hands hover still, and the robot's own pose takes over from them over 0.6 s.
  position.copy(pts.chair);
  lap(1);
  return done(0, true, true, 1 - smooth(phase(s, G.seated, G.seated + 0.6)));
}

/**
 * Seconds into the greeting at `nowMs` (performance.now()): negative while the
 * robot is still waiting (not opened this session, or opening later), Infinity
 * when the door is open with no opening scheduled.
 */
export function greetingClock(nowMs: number): number {
  if (!vaultDoor.isOpen()) return -1;
  const start = vaultDoor.openingStart();
  return start === null ? Infinity : (nowMs - start) / 1000;
}
