// The sizes of an asteroid's rock and deck, shared by the asteroid and its growth.
// "Deck coordinates" used by the growth pieces: the deck's centre, y = 0 on its top.

export const ROCK_SCALE = 5.28;
export const DECK_R = 2.7;
/**
 * An unbuilt asteroid's worksite (rig and scaffold): its bearing on the deck as an (x, z) direction,
 * how far in from the deck's edge its centre sits, and the radius it reaches at its 0.7 scale.
 */
export const WORKSITE_DIR = [-1.3, -2.4] as const;
export const WORKSITE_IN = 0.27;
export const WORKSITE_R = 1.25;
/** The deck's centre height above the asteroid's centre. */
export const DECK_CENTRE_Y = 1.92;
/** The deck's top: the robot's desk stands here. */
export const DECK_Y = DECK_CENTRE_Y + 0.16;
/** The deck's underside (the deck is 0.32 thick, centred on DECK_CENTRE_Y): the rock's flat circle meets it. */
export const DECK_BOTTOM_Y = DECK_CENTRE_Y - 0.16;

/** The seed of the i-th asteroid's rock shape (asteroids.ts builds the rock from it; the traffic paths read the same rock). */
export const rockSeed = (i: number): number => i * 3.7 + 1.3;
/** How fast the i-th asteroid turns on its own axis, radians per second (alternating direction). */
export const spinRate = (i: number): number => (i % 2 ? -1 : 1) * (0.03 + i * 0.006);
