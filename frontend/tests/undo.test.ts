// Tests for the Vault's Undo helper. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { runUndo } from "../src/vault/undo.ts";

test("undo: removes the record, then refreshes the screen", async () => {
  const calls: string[] = [];
  await runUndo(
    async () => void calls.push("archive"),
    () => void calls.push("refresh"),
    () => calls.push("error"),
  );
  assert.deepEqual(calls, ["archive", "refresh"]);
});

test("undo: a refused or failed undo reports the reason and does not throw", async () => {
  const messages: string[] = [];
  await runUndo(
    async () => {
      throw new Error("This pay is confirmed");
    },
    () => messages.push("refreshed"),
    (m) => messages.push(m),
  );
  assert.deepEqual(messages, ["This pay is confirmed"]);
});

test("undo: a non-Error failure still gives a readable message", async () => {
  const messages: string[] = [];
  await runUndo(
    async () => Promise.reject("nope"),
    () => {},
    (m) => messages.push(m),
  );
  assert.deepEqual(messages, ["Something went wrong."]);
});
