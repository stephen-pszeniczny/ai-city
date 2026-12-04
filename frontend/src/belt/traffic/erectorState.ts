// How far each asteroid's bay erector arm is raised (0 down, 1 up). Traffic.tsx writes it while a data
// rocket is raised onto its launch spot; the arm built into the bay (launchPads.ts) reads it each frame.
const raise: Record<string, number> = {};

export const setErector = (id: string, k: number): void => {
  raise[id] = k;
};
export const erectorOf = (id: string): number => raise[id] ?? 0;
