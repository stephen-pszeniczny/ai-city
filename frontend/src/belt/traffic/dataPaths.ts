// The data rocket's paths. A data rocket leaves one asteroid's visitor bay and lands in another's,
// like a visitor does (same pose maths, same engine-lit hold, same eased flight and landing),
// then, after its stay, leaves the belt from the bay it landed in. A route names both ends:
//   career>jobs   Flight School's visitor bay to the Opportunity Office's visitor bay.
// Flight School's bay is the start, not its pad: the asteroid's own rocket usually stands on the
// pad, and a second rocket cannot take off from where one stands. (Whether the bay is free is the
// schedule's business: a route waits in the queue until it is.) Pure (three.js maths only).
import type { AsteroidId } from "../surfaceLayout.ts";
import type { BeltRoute } from "./beltRoute.ts";
import { bayPadOf } from "./padPoints.ts";
import {
  finishDrawing,
  outboundDrawing,
  tripDrawing,
  type Drawing,
  type PathContext,
  type TrafficPath,
} from "./trafficPaths.ts";

type Ends = { from: AsteroidId; to: AsteroidId };

/** The routes that have a live path now, each with the asteroids at its two ends. */
export const LIVE_ROUTES: Partial<Record<BeltRoute, Ends>> = {
  "career>jobs": { from: "career", to: "jobs" },
};

/** Does this route fly yet? */
export const isLiveRoute = (route: BeltRoute): boolean => LIVE_ROUTES[route] !== undefined;

const bay = (id: AsteroidId): { id: AsteroidId; pad: number } => {
  const pad = bayPadOf(id);
  if (pad === null) throw new Error(`${id} has no visitor bay`);
  return { id, pad };
};

/** The route's flight, one try per `step()`. Throws for a route that does not fly yet. */
export function dataDrawing(route: BeltRoute, seed: number, t0: number, ctx: PathContext): Drawing {
  const ends = LIVE_ROUTES[route];
  if (!ends) throw new Error(`no data path for route ${route}`);
  return tripDrawing("data", bay(ends.from), bay(ends.to), seed, t0, ctx);
}

/** `dataDrawing` run to its end. For `career>jobs` it runs from Flight School's bay to the Opportunity Office's bay, both ends live, at u = 1 on the bay. */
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
