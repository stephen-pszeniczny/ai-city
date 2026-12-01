// When the engine comes back, Flight School asks it again, so a restart (which drops
// the lock key) brings the lock back. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import { QueryClient, QueryObserver } from "@tanstack/react-query";

import { handledAtMount, recheckCareer, recoveredAt } from "../src/career/gateView.ts";

const at = (status: "pending" | "error" | "success", errorUpdatedAt: number) => ({
  status,
  errorUpdatedAt,
});

test("a success after a failure not yet handled is a recovery, once", () => {
  assert.equal(recoveredAt(0, at("success", 5)), 5);
  assert.equal(recoveredAt(5, at("success", 5)), null);
  assert.equal(recoveredAt(5, at("success", 9)), 9);
});

test("no recovery without a failure, while still failing or asking, or after a reset", () => {
  assert.equal(recoveredAt(0, at("success", 0)), null);
  assert.equal(recoveredAt(0, at("error", 5)), null);
  assert.equal(recoveredAt(0, at("pending", 5)), null);
  assert.equal(recoveredAt(5, at("success", 0)), null);
});

test("a gate mounting after a recovery skips it; one mounting mid-failure doesn't", () => {
  assert.equal(handledAtMount(at("success", 5)), 5);
  assert.equal(handledAtMount(at("error", 5)), 0);
  assert.equal(handledAtMount(at("pending", 5)), 0);
});

// The real library: what a gate would see of ["mode"], with and without a known mode.
for (const known of [true, false]) {
  const name = known ? "a known mode" : "a mode never learned";
  test(`TanStack Query shows the recovery, with ${name}`, async () => {
    const client = new QueryClient();
    let down = !known;
    const mode = new QueryObserver(client, {
      queryKey: ["mode"],
      queryFn: async () => {
        if (down) throw new Error("unreachable");
        return "personal";
      },
      retry: false,
    });
    let handled = handledAtMount(mode.getCurrentResult());
    const seen: string[] = [];
    let recoveries = 0;
    const stop = mode.subscribe((result) => {
      seen.push(result.status);
      const stamp = recoveredAt(handled, result);
      if (stamp !== null) {
        handled = stamp;
        recoveries++;
      }
    });
    await mode.refetch();
    down = true;
    await mode.refetch();
    assert.equal(recoveries, 0);
    down = false;
    seen.length = 0;
    await mode.refetch();
    await mode.refetch();
    assert.equal(recoveries, 1);
    // With no data the retry goes through "pending", so the last status isn't enough.
    assert.equal(mode.getCurrentResult().status, "success");
    assert.ok(client.getQueryState(["mode"])!.errorUpdatedAt > 0);
    stop();
    client.clear();
  });
}

test("the recheck refetches every open career query and nothing else", async () => {
  const client = new QueryClient();
  const calls: Record<string, number> = {};
  const keys = [["career-web", "personal"], ["career-example", 1, "personal"], ["xp"], ["mode"]];
  const stops = await Promise.all(
    keys.map(async (queryKey) => {
      const name = String(queryKey[0]);
      const observer = new QueryObserver(client, {
        queryKey,
        queryFn: async () => (calls[name] = (calls[name] ?? 0) + 1),
        staleTime: Infinity, // as the editor sheet's query has
      });
      const stop = observer.subscribe(() => {});
      await observer.refetch({ cancelRefetch: false });
      return stop;
    }),
  );
  await recheckCareer(client);
  assert.deepEqual(calls, { "career-web": 2, "career-example": 2, xp: 1, mode: 1 });
  stops.forEach((stop) => stop());
  client.clear();
});
