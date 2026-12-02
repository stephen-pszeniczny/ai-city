// Re-renders a component when a camera flight starts or ends.
import { useSyncExternalStore } from "react";

import { flightState } from "./flightState";

export const useFlying = (): boolean =>
  useSyncExternalStore(flightState.subscribe, flightState.flying);
