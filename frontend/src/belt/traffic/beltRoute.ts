// A data rocket's route: which building it leaves and which it flies to. These are the
// routes the backend records as belt events (src/aicity/belt_events.py).
import type { BuildingId } from "../../api.ts";
import type { AsteroidId } from "../surfaceLayout.ts";

export type BeltRoute = "career>jobs" | "jobs>finance";

/** Where each route's data rocket takes off (an asteroid's visitor bay) and where it goes: an asteroid's bay, or the Vault (finance), whose dock port it slides into. The one table the schedule and the paths both read. */
export type RouteEnds = { from: AsteroidId; to: BuildingId };
export const ROUTE_ENDS: Record<BeltRoute, RouteEnds> = {
  "career>jobs": { from: "career", to: "jobs" },
  "jobs>finance": { from: "jobs", to: "finance" },
};
