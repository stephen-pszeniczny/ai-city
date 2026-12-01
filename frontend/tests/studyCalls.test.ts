// The Study calls and Send: what the engine is sent, with the key and the page's mode.
// Made-up data only. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  getStudy,
  logStudy,
  sendRecommendation,
  setStudyTarget,
  unlockCareer,
} from "../src/api.ts";

test("the study calls and send say what the routes expect, with the key", async () => {
  const sent: unknown[] = [];
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    if (path !== "/api/career/unlock") {
      const body = init?.body === undefined ? undefined : JSON.parse(String(init.body));
      sent.push([init?.method, path, new Headers(init?.headers).get("X-Career-Key"), body]);
    }
    return new Response(JSON.stringify({ key: "k1" }), {
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  await unlockCareer();

  await getStudy();
  await logStudy(15, null, "sample");
  await logStudy(60, "Imaginary rigging", "personal");
  await setStudyTarget(90, "sample");
  await sendRecommendation(4, "personal");

  assert.deepEqual(sent, [
    ["GET", "/api/career/study", "k1", undefined],
    ["POST", "/api/career/study", "k1", { minutes: 15, skill: null, mode: "sample" }],
    [
      "POST",
      "/api/career/study",
      "k1",
      { minutes: 60, skill: "Imaginary rigging", mode: "personal" },
    ],
    ["PUT", "/api/career/study/target", "k1", { minutes_per_week: 90, mode: "sample" }],
    ["POST", "/api/career/recommendations/4/send", "k1", { mode: "personal" }],
  ]);
});
