// The data rocket's paths. A data rocket leaves one asteroid's visitor bay and lands in another's,
// like a visitor does (same pose maths, same engine-lit hold, same eased flight and landing),
// then, after its stay, leaves the belt from the bay it landed in. A route names both ends:
//   career>jobs   Flight School's visitor bay to the Opportunity Office's visitor bay.
//   jobs>finance  the Opportunity Office's visitor bay to the Vault's dock port: the rocket arrives along the
//                 port's axis at VAULT_DOCK, in front of the mouth, and slides in (dockPort.ts).
// Flight School's bay is the start, not its pad: the asteroid's own rocket usually stands on the
// pad, and a second rocket cannot take off from where one stands. (Whether the bay is free is the
// schedule's business: a route waits in the queue until it is.) Pure (three.js maths only).
import { LOOK } from "../look.ts";
import type { AsteroidId } from "../surfaceLayout.ts";
import type { BeltRoute } from "./beltRoute.ts";
import { bayPadOf } from "./padPoints.ts";
import {
  finishDrawing,
  measure,
  outboundDrawing,
  tripDrawing,
  type Drawing,
  type PathContext,
  type TrafficPath,
} from "./trafficPaths.ts";

type Ends = { from: AsteroidId; to: AsteroidId | "vault" };

/** The routes that have a live path now, each with the asteroids at its two ends. */
export const LIVE_ROUTES: Partial<Record<BeltRoute, Ends>> = {
  "career>jobs": { from: "career", to: "jobs" },
  "jobs>finance": { from: "jobs", to: "vault" },
};

/** Does this route fly yet? */
export const isLiveRoute = (route: BeltRoute): boolean => LIVE_ROUTES[route] !== undefined;

const bay = (id: AsteroidId): { id: AsteroidId; pad: number } => {
  const pad = bayPadOf(id);
  if (pad === null) throw new Error(`${id} has no visitor bay`);
  return { id, pad };
};

/**
 * The flight to the Vault's dock port, one try per `step()`. A start whose bay faces away from the station needs a tight
 * turn that one seed may not find a clear way round; the draw is made again with another seed (at most
 * LOOK.traffic.paths.dockSeeds in all) until one comes out clear, else the safest is kept.
 */
function dockDrawing(from: AsteroidId, seed: number, t0: number, ctx: PathContext): Drawing {
  const seeds = LOOK.traffic.paths.dockSeeds;
  let k = 0;
  let cur = tripDrawing("data", bay(from), "vault", seed, t0, ctx);
  let best: { path: TrafficPath; v: number } | null = null;
  return {
    step() {
      const path = cur.step();
      if (!path) return null;
      const v = measure(path, ctx).violation;
      if (!best || v < best.v) best = { path, v };
      if (v === 0 || ++k >= seeds) return best.path;
      cur = tripDrawing("data", bay(from), "vault", seed + k * 7919, t0, ctx);
      return null;
    },
  };
}

/** The route's flight, one try per `step()`. Throws for a route that does not fly yet. */
export function dataDrawing(route: BeltRoute, seed: number, t0: number, ctx: PathContext): Drawing {
  const ends = LIVE_ROUTES[route];
  if (!ends) throw new Error(`no data path for route ${route}`);
  if (ends.to === "vault") return dockDrawing(ends.from, seed, t0, ctx);
  return tripDrawing("data", bay(ends.from), bay(ends.to), seed, t0, ctx);
}

/** `dataDrawing` run to its end. For `career>jobs` it runs from Flight School's bay to the Opportunity Office's bay, both ends live, at u = 1 on the bay; `jobs>finance` ends at VAULT_DOCK. */
export function dataPath(route: BeltRoute, seed: number, ctx: PathContext, t0 = 0): TrafficPath {
  return finishDrawing(dataDrawing(route, seed, t0, ctx));
}

/** The way out: from `host`'s visitor bay to far out of the belt, one try per `step()`. */
export function dataOutDrawing(
  host: AsteroidId,
  seed: number,
  t0: number,
  ctx: PathContext,
): Drawing {
  return outboundDrawing(bay(host), seed, t0, ctx);
}

export function dataOutPath(
  host: AsteroidId,
  seed: number,
  t0: number,
  ctx: PathContext,
): TrafficPath {
  return finishDrawing(dataOutDrawing(host, seed, t0, ctx));
}
