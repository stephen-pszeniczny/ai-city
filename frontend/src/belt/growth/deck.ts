// The sizes of an asteroid's rock and deck, shared by the asteroid and its growth.
// "Deck coordinates" used by the growth pieces: the deck's centre, y = 0 on its top.

export const ROCK_SCALE = 5.28;
export const DECK_R = 3.0;
/** The deck's centre height above the asteroid's centre. */
export const DECK_CENTRE_Y = 1.92;
/** The deck's top: the robot's desk stands here. */
export const DECK_Y = DECK_CENTRE_Y + 0.16;
/** The deck's underside (the deck is 0.32 thick, centred on DECK_CENTRE_Y): the rock's flat circle meets it. */
export const DECK_BOTTOM_Y = DECK_CENTRE_Y - 0.16;
