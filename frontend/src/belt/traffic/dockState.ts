// How far the Vault dock port's iris is closed (0 open, 1 shut). Traffic.tsx writes it while a data rocket docks;
// the port built into the Vault (vaultExterior.ts) reads it each frame. Shut when nothing is docking.
//
// Every docking rocket placed in a frame offers the value it wants; the frame commits the least once, so the iris
// stays open for a rocket still sliding in whatever the order the rockets are placed in.
let iris = 1;
let wanted = 1;
export const setIris = (k: number): void => {
  iris = k;
};
/** A docking rocket's wanted iris value this frame. */
export const offerIris = (k: number): void => {
  if (k < wanted) wanted = k;
};
/** Write the least offer (1, shut, when there was none) and start the next frame's offers. */
export const commitIris = (): void => {
  iris = wanted;
  wanted = 1;
};
/** Back to shut with no offers (when Traffic unmounts). */
export const resetDock = (): void => {
  iris = 1;
  wanted = 1;
};
export const irisOf = (): number => iris;
