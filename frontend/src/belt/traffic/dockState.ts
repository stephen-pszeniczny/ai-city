// How far the Vault dock port's iris is closed (0 open, 1 shut). Traffic.tsx writes it while a data rocket docks;
// the port built into the Vault (vaultExterior.ts) reads it each frame. Shut when nothing is docking.
let iris = 1;
export const setIris = (k: number): void => {
  iris = k;
};
export const irisOf = (): number => iris;
