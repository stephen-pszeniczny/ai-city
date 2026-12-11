// Undo for a just-added Vault record (pure, tested in tests/undo.test.ts): remove it, then
// refresh the screen; if the engine refuses (the record was settled meanwhile, or the
// Vault locked) the reason is reported instead of being swallowed.
export async function runUndo(
  remove: () => Promise<unknown>,
  refresh: () => unknown,
  report: (message: string) => void,
): Promise<void> {
  try {
    await remove();
    await refresh();
  } catch (err) {
    report(err instanceof Error ? err.message : "Something went wrong.");
  }
}
