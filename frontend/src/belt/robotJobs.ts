// The small jobs an asteroid's robot leaves its desk for, and the path it glides along to
// do them. Pure data, no drawing.
//
// Paths are in deck coordinates (see surfaceLayout.ts): they grow with the rock, so they keep
// reaching the features after a level-up. Each starts and ends at the chair (WORK_AT), leaves
// past the open back of the desk, glides out over the deck's rim to one or two features, stops
// a little short of each one facing it, and comes back the same way.
import * as THREE from "three";

import { DECK_R } from "./growth/deck.ts";
import type { Ground } from "./growth/ground.ts";
import { RING2_OUTER } from "./growth/jobsPieces.ts";
import { LOOK } from "./look.ts";
import { featureLayout, type AsteroidId, type FeatureSpot } from "./surfaceLayout.ts";
import { WORK_AT } from "../interior/workspace.ts";

export type Gesture = "reach" | "wipe" | "tap" | "peer" | "wave" | "lap";
export type JobStop = {
  /** Index into featureLayout(id).features. */
  feature: number;
  gesture: Gesture;
  /** How long the robot stays (random in this range). */
  seconds: [number, number];
};

/** Each asteroid's jobs: each job is one or two stops. */
export const JOBS: Partial<Record<AsteroidId, JobStop[][]>> = {
  jobs: [
    [{ feature: 1 /* scanDish */, gesture: "reach", seconds: [8, 14] }],
    [{ feature: 0 /* observatoryDome */, gesture: "peer", seconds: [8, 14] }],
  ],
};

export type JobPath = {
  /** The glide, sampled about every SAMPLE units, deck coordinates. */
  points: THREE.Vector3[];
  /** Where it stops: fraction of the way along `points` (by length), and the yaw to face the feature. */
  stops: { at: number; facing: number }[];
};

/** Distance between path samples. */
const SAMPLE = 0.05;
/** How far the robot backs out of the chair first, away from the desk (the desk is toward +z). */
const BACK_OUT = 0.8;
/** The rim gate stands this far beyond the deck's edge, on the feature's bearing. */
const GATE_OUT = 0.3;
/** The straight run in to a stop starts this far before it. */
const RUN_IN = 0.6;
/** Extra room kept round a feature the path passes on the way. */
const DETOUR_MARGIN = 0.3;

// The floor the robot glides over. The deck plate and its rings keep their size while the rock
// grows, so this covers them at every growth stage: flat out to the widest deck ring, then
// easing down to the rock. A low hump at the rim lifts the robot over the deck's edge lamps.
const RIM_LAMP_TOP = 0.25;
const RIM_FROM = DECK_R / LOOK.growth.maxAsteroidScale - 0.35;
const RIM_TO = DECK_R + 0.35;
const RIM_EASE = 0.2;
const PLATE_R = RING2_OUTER + 0.1;
const PLATE_EASE = 0.5;

/** The height the robot glides above at (x, z): the rock, or the deck plate and its rings. */
export function walkTop(ground: Ground, x: number, z: number): number {
  const r = Math.hypot(x, z);
  const rise = Math.min(r - RIM_FROM, RIM_TO - r) / RIM_EASE;
  const plate =
    r <= PLATE_R ? RIM_LAMP_TOP * THREE.MathUtils.clamp(rise, 0, 1) : -(r - PLATE_R) * PLATE_EASE;
  return Math.max(ground.top(x, z), plate);
}

type Circle = { x: number; z: number; r: number };

const polar = (s: FeatureSpot, r: number) => {
  const a = THREE.MathUtils.degToRad(s.angleDeg);
  return new THREE.Vector2(r * Math.cos(a), r * Math.sin(a));
};

/**
 * Routes a waypoint line round circles it would cut: where a segment comes nearer a circle than
 * its radius, a waypoint goes in at the circle's tangent on the side the segment passes.
 */
export function detour(line: THREE.Vector2[], blockers: Circle[]): THREE.Vector2[] {
  const out = line.map((p) => p.clone());
  const closest = new THREE.Vector2();
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (let i = 0; i < out.length - 1 && !moved; i++) {
      const [a, b] = [out[i]!, out[i + 1]!];
      for (const c of blockers) {
        const centre = new THREE.Vector2(c.x, c.z);
        const ab = b.clone().sub(a);
        const t = THREE.MathUtils.clamp(centre.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
        closest.copy(a).addScaledVector(ab, t);
        if (closest.distanceTo(centre) >= c.r) continue;
        // A segment that starts or ends inside can't go round it (the layout tests rule that out).
        if (a.distanceTo(centre) < c.r || b.distanceTo(centre) < c.r) continue;
        const away = closest.clone().sub(centre);
        if (away.lengthSq() < 1e-9) away.set(-ab.y, ab.x);
        out.splice(i + 1, 0, centre.addScaledVector(away.normalize(), c.r + 0.1));
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }
  return out;
}

/** A smooth curve through the waypoints, sampled flat (y = 0) about every SAMPLE units. */
function sampleLeg(line: THREE.Vector2[]): THREE.Vector3[] {
  const curve = new THREE.CatmullRomCurve3(
    line.map((p) => new THREE.Vector3(p.x, 0, p.y)),
    false,
    "centripetal",
  );
  const n = Math.max(2, Math.ceil(curve.getLength() / SAMPLE));
  return curve.getSpacedPoints(n);
}

/** Heights: `hover` above the floor, eased so the robot rises before a bump and never dips into it. */
function lift(points: THREE.Vector3[], ground: Ground): void {
  const { hover } = LOOK.robotJobs;
  const want = points.map((p) => walkTop(ground, p.x, p.z) + hover);
  const W = 3;
  const peak = want.map((_, i) => Math.max(...want.slice(Math.max(0, i - W), i + W + 1)));
  points.forEach((p, i) => {
    const near = peak.slice(Math.max(0, i - W), i + W + 1);
    const eased = near.reduce((s, v) => s + v, 0) / near.length;
    p.y = Math.min(Math.max(eased, want[i]!), want[i]! + 0.3);
  });
}

/** The path for one of this asteroid's jobs (an index into JOBS[id]). */
export function jobPath(id: AsteroidId, job: number, ground: Ground): JobPath {
  const stopsOf = JOBS[id]?.[job];
  if (!stopsOf) throw new Error(`"${id}" has no job ${job}.`);
  const layout = featureLayout(id);
  const { bodyRadius, standOff } = LOOK.robotJobs;
  const chair = new THREE.Vector2(WORK_AT.x, WORK_AT.z);
  const back = chair.clone().add(new THREE.Vector2(0, -BACK_OUT));
  const targets = stopsOf.map((s) => layout.features[s.feature]!);
  // What the path must go round: every feature it isn't visiting, the pad and the visitor bay.
  const blockers: Circle[] = [...layout.features, layout.pad, ...(layout.bay ? [layout.bay] : [])]
    .filter((s) => !targets.includes(s))
    .map((s) => {
      const c = polar(s, s.radialOffset);
      return { x: c.x, z: c.y, r: s.size + bodyRadius + DETOUR_MARGIN };
    });
  const stand = (s: FeatureSpot) => polar(s, s.radialOffset - s.size - standOff);
  const runIn = (s: FeatureSpot) => polar(s, s.radialOffset - s.size - standOff - RUN_IN);
  const gate = (s: FeatureSpot) => polar(s, DECK_R + GATE_OUT);

  // Legs: out to the first stop, on between stops, and home from the last.
  const first = targets[0]!;
  const last = targets[targets.length - 1]!;
  const legs: THREE.Vector2[][] = [[chair, back, gate(first), runIn(first), stand(first)]];
  for (let k = 1; k < targets.length; k++) {
    const [from, to] = [targets[k - 1]!, targets[k]!];
    legs.push([stand(from), runIn(from), runIn(to), stand(to)]);
  }
  legs.push([stand(last), runIn(last), gate(last), back, chair]);

  const points: THREE.Vector3[] = [];
  const ends: number[] = [];
  for (const leg of legs) {
    const sampled = sampleLeg(detour(leg, blockers));
    points.push(...(points.length ? sampled.slice(1) : sampled));
    ends.push(points.length - 1);
  }
  lift(points, ground);

  // Fractions by length along the sampled path.
  const run = [0];
  for (let i = 1; i < points.length; i++)
    run.push(run[i - 1]! + points[i]!.distanceTo(points[i - 1]!));
  const total = run[run.length - 1]!;
  const stops = targets.map((s, k) => {
    const at = points[ends[k]!]!;
    const c = polar(s, s.radialOffset);
    return { at: run[ends[k]!]! / total, facing: Math.atan2(c.x - at.x, c.y - at.z) };
  });
  return { points, stops };
}
