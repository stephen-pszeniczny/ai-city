// The Flight School key: kept in memory only, sent with every keyed call, and dropped
// when the engine says "locked" or the mode is switched. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ApiError,
  career,
  getCareerBadge,
  hasCareerKey,
  onCareerLocked,
  setMode,
  unlockCareer,
} from "../src/api.ts";

function answer(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("the key is sent, and a 'locked' answer forgets it and shows the lock again", async () => {
  const sent: [string, string | null][] = [];
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    if (path === "/api/career/unlock") return answer(200, { key: "k1" });
    sent.push([path, new Headers(init?.headers).get("X-Career-Key")]);
    return answer(403, { detail: "Flight School is locked." });
  }) as typeof fetch;
  let told = 0;
  const stop = onCareerLocked(() => told++);

  await unlockCareer();
  assert.equal(hasCareerKey(), true);
  await assert.rejects(
    career("GET", "/anything"),
    (e: unknown) => e instanceof ApiError && e.status === 403,
  );
  assert.deepEqual(sent, [["/api/career/anything", "k1"]]);
  assert.equal(hasCareerKey(), false);
  assert.equal(told, 1);
  stop();
});

test("a mode switch forgets the key; a refused switch keeps it", async () => {
  let refuse = true;
  globalThis.fetch = (async (path: string) => {
    if (path === "/api/career/unlock") return answer(200, { key: "k2" });
    return refuse
      ? answer(403, { detail: "Touch ID didn't confirm." })
      : answer(200, { mode: "sample" });
  }) as typeof fetch;
  await unlockCareer();
  await assert.rejects(setMode("personal"));
  assert.equal(hasCareerKey(), true);
  refuse = false;
  await setMode("sample");
  assert.equal(hasCareerKey(), false);
});

test("the badge sends no key, and its errors never touch the key", async () => {
  const sent: (string | null)[] = [];
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    if (path === "/api/career/unlock") return answer(200, { key: "k3" });
    assert.equal(path, "/api/career/badge");
    sent.push(new Headers(init?.headers).get("X-Career-Key"));
    return answer(403, { detail: "no" });
  }) as typeof fetch;
  await unlockCareer();
  await assert.rejects(getCareerBadge());
  assert.deepEqual(sent, [null]);
  assert.equal(hasCareerKey(), true);
});
