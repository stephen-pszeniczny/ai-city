// The robot's desk's size, apart from the component so plain code can use it.
export const DESK = { width: 1.7, depth: 0.66, topY: 0.75 } as const;
/** The monitor's screen, workspace units (before the workspace scale). */
export const SCREEN = { width: 1.28, height: 0.8 } as const;
/** The robot's body radius, workspace units (the swivel room is measured against it). */
export const BODY_R = 0.26;
/** One side monitor (vertical), workspace units. */
export const SIDE_MONITOR_SIZE = { width: 0.5, height: 0.8 } as const;
