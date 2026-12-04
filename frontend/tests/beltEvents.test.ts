// Tests for the belt events cursor: no replay on load, new events launch in order, and a mode
// change starts over from that mode's newest id and launches nothing. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { QueryClient, QueryObserver } from "@tanstack/react-query";

import type { Mode } from "../src/api.ts";
import type { BeltRoute } from "../src/belt/traffic/beltRoute.ts";
import {
  beltEventsQuery,
  nextCursor,
  peekBeltSession,
  resetBeltSession,
} from "../src/belt/traffic/useBeltEvents.ts";

const ev = (id: number, route: "career>jobs" | "jobs>finance" = "career>jobs") => ({ id, route });

test("first load: the cursor is set to latest and nothing launches (no replay on reload)", () => {
  const r = nextCursor(
    { mode: "sample", cursor: null },
    { events: [ev(1), ev(2), ev(3)], latest: 3, mode: "sample" },
    "sample",
  );
  assert.deepEqual(r, { cursor: 3, launch: [] });
});

test("new events after the cursor launch in id order", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 3 },
    { events: [ev(6, "jobs>finance"), ev(4), ev(5)], latest: 6, mode: "sample" },
    "sample",
  );
  assert.deepEqual(r.launch, ["career>jobs", "career>jobs", "jobs>finance"]);
  assert.equal(r.cursor, 6);
});

test("events at or before the cursor never launch again", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 5 },
    { events: [ev(4), ev(5), ev(6)], latest: 6, mode: "sample" },
    "sample",
  );
  assert.deepEqual(r.launch, ["career>jobs"]);
  assert.equal(r.cursor, 6);
});

test("a reply with more events than it carries moves the cursor only as far as it sent", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 0 },
    { events: [ev(1), ev(2)], latest: 50, mode: "sample" },
    "sample",
  );
  assert.deepEqual(r.launch.length, 2);
  assert.equal(r.cursor, 2, "the rest come on the next poll");
});

test("nothing new: the cursor stays and nothing launches", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 7 },
    { events: [], latest: 7, mode: "sample" },
    "sample",
  );
  assert.deepEqual(r, { cursor: 7, launch: [] });
});

test("a mode change resets the cursor to that mode's latest and launches nothing", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 40 },
    { events: [ev(1), ev(2)], latest: 2, mode: "personal" },
    "personal",
  );
  assert.deepEqual(r, { cursor: 2, launch: [] });
});

test("a newest id below the cursor (a database restored) starts over without launching", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 9 },
    { events: [], latest: 3, mode: "sample" },
    "sample",
  );
  assert.deepEqual(r, { cursor: 3, launch: [] });
});

test("a reply from the other database than the one asked about is dropped whole", () => {
  const r = nextCursor(
    { mode: "sample", cursor: 4 },
    { events: [ev(5), ev(6)], latest: 6, mode: "personal" },
    "sample",
  );
  assert.deepEqual(r, { cursor: 4, launch: [] });
  const first = nextCursor(
    { mode: null, cursor: null },
    { events: [], latest: 9, mode: "personal" },
    "sample",
  );
  assert.deepEqual(first, { cursor: null, launch: [] });
});

// ---------------------------------------------------------------- the hook's query, with a real QueryClient

type Reply = { events: { id: number; route: BeltRoute }[]; latest: number; mode: Mode };
function stubFetch(next: () => Reply | Promise<Reply>) {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify(await next()), { status: 200 });
  }) as typeof fetch;
  return calls;
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test("hook: invalidating the belt-events key refetches and enqueues the new route", async () => {
  resetBeltSession();
  let reply: Reply = { events: [], latest: 5, mode: "sample" };
  const calls = stubFetch(() => reply);
  const routes: BeltRoute[] = [];
  const client = new QueryClient();
  const obs = new QueryObserver(
    client,
    beltEventsQuery(
      "sample",
      () => "sample",
      (r) => routes.push(r),
    ),
  );
  const off = obs.subscribe(() => {});
  await settle();
  assert.deepEqual(routes, [], "the first answer only sets the cursor");
  assert.match(calls[0]!, /after=0&mode=sample/);
  reply = { events: [{ id: 6, route: "career>jobs" }], latest: 6, mode: "sample" };
  await client.invalidateQueries({ queryKey: ["belt-events"] });
  await settle();
  assert.deepEqual(routes, ["career>jobs"]);
  assert.match(calls.at(-1)!, /after=5&mode=sample/, "asks from the kept cursor");
  await client.invalidateQueries({ queryKey: ["belt-events"] });
  await settle();
  assert.deepEqual(routes, ["career>jobs"], "nothing flies twice");
  off();
  client.clear();
});

test("hook: a reply that lands after the mode changed launches nothing and keeps no cursor", async () => {
  resetBeltSession();
  let current: Mode = "sample";
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  stubFetch(async () => {
    await gate;
    return { events: [{ id: 1, route: "career>jobs" }], latest: 1, mode: "sample" };
  });
  const routes: BeltRoute[] = [];
  const client = new QueryClient();
  const off = new QueryObserver(
    client,
    beltEventsQuery(
      "sample",
      () => current,
      (r) => routes.push(r),
    ),
  ).subscribe(() => {});
  await settle();
  current = "personal";
  release();
  await settle();
  assert.deepEqual(routes, []);
  assert.equal(peekBeltSession().cursor, null);
  off();
  client.clear();
});

test("hook: a reply naming the other mode (the cached mode lags the server) launches nothing", async () => {
  resetBeltSession();
  let reply: Reply = { events: [], latest: 5, mode: "sample" };
  stubFetch(() => reply);
  const routes: BeltRoute[] = [];
  const client = new QueryClient();
  const off = new QueryObserver(
    client,
    beltEventsQuery(
      "sample",
      () => "sample",
      (r) => routes.push(r),
    ),
  ).subscribe(() => {});
  await settle();
  reply = { events: [{ id: 6, route: "career>jobs" }], latest: 6, mode: "personal" };
  await client.invalidateQueries({ queryKey: ["belt-events"] });
  await settle();
  assert.deepEqual(routes, []);
  assert.equal(peekBeltSession().cursor, 5, "the cursor is left alone");
  off();
  client.clear();
});
