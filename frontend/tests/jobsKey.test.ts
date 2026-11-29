// A mode switch drops the Opportunity Office key held by the page, like the Vault's. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { hasJobsKey, setMode, unlockJobs } from "../src/api.ts";

function answer(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("a mode switch forgets the key; a refused switch keeps it", async () => {
  let refuse = true;
  globalThis.fetch = (async (path: string) => {
    if (path === "/api/jobs/unlock") return answer(200, { key: "k1" });
    return refuse
      ? answer(403, { detail: "Touch ID didn't confirm." })
      : answer(200, { mode: "sample" });
  }) as typeof fetch;
  await unlockJobs();
  await assert.rejects(setMode("personal"));
  assert.equal(hasJobsKey(), true);
  refuse = false;
  await setMode("sample");
  assert.equal(hasJobsKey(), false);
});
