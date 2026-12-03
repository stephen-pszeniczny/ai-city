// What a click on a station room does, as plain functions so a test can check the rules: a drag
// of more than 5 px is not a click; clicking the desk or its built-in screen opens the building;
// clicking the robot goes to the robot (unless a level-up swallows it).

/** The part of a pointer event the rules need. */
export type ClickEvent = { delta: number; stopPropagation(): void };

/** Longest pointer travel (px) that still counts as a click. */
export const DRAG_PX = 5;

/** The desk's and screen's click: opens the building. */
export function openOnClick(open: () => void) {
  return (e: ClickEvent) => {
    if (e.delta > DRAG_PX) return;
    e.stopPropagation();
    open();
  };
}

/** The robot's click: it reacts, unless a level-up is swallowing clicks. */
export function robotOnClick(react: () => void, swallowsClick: () => boolean) {
  return (e: ClickEvent) => {
    if (e.delta > DRAG_PX) return;
    e.stopPropagation();
    if (!swallowsClick()) react();
  };
}
