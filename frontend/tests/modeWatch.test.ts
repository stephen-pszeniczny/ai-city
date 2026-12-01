// After a mode change, no tab keeps the other mode's career data or key: it hears of the
// switch at once, or learns it from its own mode check. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";

import { MutationObserver, notifyManager, QueryClient, QueryObserver } from "@tanstack/react-query";

import { hasCareerKey, onCareerLocked, unlockCareer, type Mode } from "../src/api.ts";
import { modeChanged, onModeMessage, replaceCached } from "../src/career/gateView.ts";
import { announceMode, MODE_CHANNEL, watchMode } from "../src/modeWatch.ts";

test("a mode change is only between two known, different modes", () => {
  assert.equal(modeChanged(undefined, "sample"), false);
  assert.equal(modeChanged("sample", undefined), false);
  assert.equal(modeChanged("sample", "sample"), false);
  assert.equal(modeChanged("personal", "sample"), true);
  assert.equal(modeChanged("sample", "personal"), true);
});

test("a message counts only when well formed and different from the known mode", () => {
  assert.equal(onModeMessage("personal", { mode: "sample" }), "sample");
  assert.equal(onModeMessage("sample", { mode: "personal" }), "personal");
  assert.equal(onModeMessage("sample", { mode: "sample" }), null);
  assert.equal(onModeMessage(undefined, { mode: "sample" }), null);
  for (const bad of [null, undefined, "sample", 1, {}, { mode: "other" }, { mode: 1 }, []]) {
    assert.equal(onModeMessage("personal", bad), null);
  }
});

/** A second tab's end of the channel, closed when the test ends. */
function otherTab(t: TestContext) {
  const other = new BroadcastChannel(MODE_CHANNEL);
  t.after(() => other.close());
  return other;
}

/** Long enough for a message between channels, and for what it sets off. */
const delivered = () => new Promise((resolve) => setTimeout(resolve, 50));

/** A tab: its mode check, a mounted career screen and belt badge, and cached answers. */
async function tab(t: TestContext, start: Mode) {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ key: "k" }), {
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
  await unlockCareer();
  const client = new QueryClient();
  const engine: { mode: Mode; asked: number; badges: number } = {
    mode: start,
    asked: 0,
    badges: 0,
  };
  const mode = new QueryObserver(client, {
    queryKey: ["mode"],
    queryFn: async () => (engine.asked++, engine.mode),
    retry: false,
  });
  const badge = new QueryObserver(client, {
    queryKey: ["career-badge"],
    queryFn: async () => `${engine.mode} ${++engine.badges}`,
    retry: false,
  });
  const stops = [mode.subscribe(() => {}), badge.subscribe(() => {})];
  await delivered();
  client.setQueryData(["career-web", start], "web text");
  client.setQueryData(["career-example", 1, start], "example text");
  client.setQueryData(["tasks", "open"], "tasks");
  const reply = new MutationObserver(client, { mutationFn: async () => "saved text" });
  await reply.mutate();
  const unwatch = watchMode(client);
  // Even after a failed check: an open channel would keep the test run from ending.
  t.after(() => {
    unwatch();
    stops.forEach((stop) => stop());
    client.clear();
  });
  const careerData = () => [
    client.getQueryData(["career-web", start]),
    client.getQueryData(["career-example", 1, start]),
  ];
  return {
    client,
    engine,
    mode,
    badge,
    careerData,
    unwatch,
  };
}

for (const [from, to] of [
  ["personal", "sample"],
  ["sample", "personal"],
] as const) {
  test(`told of a switch from ${from} to ${to}, a tab drops everything and asks again`, async (t) => {
    const here = await tab(t, from);
    const other = otherTab(t);
    let locks = 0;
    const unlisten = onCareerLocked(() => locks++);
    const seen: (Mode | undefined)[] = [];
    const stop = here.mode.subscribe((result) => seen.push(result.data));
    const asked = here.engine.asked;
    here.engine.mode = to;
    other.postMessage({ mode: to });
    await delivered();
    assert.equal(hasCareerKey(), false);
    assert.equal(locks, 1);
    assert.deepEqual(here.careerData(), [undefined, undefined]);
    assert.equal(here.client.getQueryData(["tasks", "open"]), "tasks");
    assert.equal(here.client.getMutationCache().getAll().length, 0);
    assert.equal(here.engine.asked, asked + 1);
    // The screen goes blank at once ("opening"), then shows what the engine says.
    assert.equal(seen[0], undefined);
    assert.equal(seen.at(-1), to);
    assert.ok(!seen.includes(from));
    // The belt's badge is the same observer afterwards, with the new mode's answer.
    assert.match(String(here.badge.getCurrentResult().data), new RegExp(`^${to} `));
    stop();
    unlisten();
  });
}

test("the message is only a hint: the engine's answer is what's shown", async (t) => {
  const here = await tab(t, "personal");
  const other = otherTab(t);
  other.postMessage({ mode: "sample" }); // but the engine still says Personal
  await delivered();
  assert.equal(here.client.getQueryData(["mode"]), "personal");
  assert.equal(hasCareerKey(), false); // locked, never more open than before
});

test("its own mode and malformed messages change nothing", async (t) => {
  const here = await tab(t, "personal");
  const other = otherTab(t);
  const asked = here.engine.asked;
  for (const message of [{ mode: "personal" }, "sample", { mode: "x" }, null]) {
    other.postMessage(message);
  }
  await delivered();
  assert.equal(hasCareerKey(), true);
  assert.deepEqual(here.careerData(), ["web text", "example text"]);
  assert.equal(here.engine.asked, asked);
});

test("a mode learned from its own check drops the data before any screen hears of it", async (t) => {
  const here = await tab(t, "personal");
  let atNewMode: unknown[] | null = null;
  // As useQuery subscribes (useBaseQuery.ts): a screen hears of an answer in a later turn.
  const stop = here.mode.subscribe(
    notifyManager.batchCalls((result) => {
      if (result.data === "sample") atNewMode ??= [hasCareerKey(), ...here.careerData()];
    }),
  );
  here.engine.mode = "sample";
  await here.mode.refetch(); // the 30 s poll, or focus
  await delivered();
  assert.deepEqual(atNewMode, [false, undefined, undefined]);
  stop();
});

test("a switch in this tab resets every answer, and the new mode still drops the key", async (t) => {
  const here = await tab(t, "sample");
  here.engine.mode = "personal";
  await here.client.resetQueries(); // as the switch does: the mode passes through unknown
  await delivered();
  assert.equal(hasCareerKey(), false);
  assert.deepEqual(here.careerData(), [undefined, undefined]);
});

test("the same mode again drops nothing", async (t) => {
  const here = await tab(t, "personal");
  await here.mode.refetch();
  await here.client.resetQueries({ queryKey: ["mode"] });
  await delivered();
  assert.equal(hasCareerKey(), true);
  assert.deepEqual(here.careerData(), ["web text", "example text"]);
});

test("a switch is announced to other tabs, not back to this one", async (t) => {
  const here = await tab(t, "personal");
  const other = otherTab(t);
  const heard: unknown[] = [];
  other.onmessage = (e) => heard.push(e.data);
  announceMode("sample");
  await delivered();
  assert.deepEqual(heard, [{ mode: "sample" }]);
  assert.equal(hasCareerKey(), true); // its own post isn't delivered to its listener
  here.unwatch();
  announceMode("personal"); // after stopping: nothing is sent, and nothing throws
  await delivered();
  assert.equal(heard.length, 1);
});

test("without BroadcastChannel, the tab's own mode check still drops the data", async (t) => {
  const real = globalThis.BroadcastChannel;
  Reflect.deleteProperty(globalThis, "BroadcastChannel");
  try {
    const here = await tab(t, "personal");
    announceMode("sample");
    here.engine.mode = "sample";
    await here.mode.refetch();
    await delivered();
    assert.equal(hasCareerKey(), false);
    assert.deepEqual(here.careerData(), [undefined, undefined]);
  } finally {
    globalThis.BroadcastChannel = real;
  }
});

test("a late reply updates only an answer still cached, never bringing one back", () => {
  const client = new QueryClient();
  replaceCached(client, ["career-log", "personal"], "late");
  assert.equal(client.getQueryCache().getAll().length, 0);
  client.setQueryData(["career-log", "personal"], "old");
  replaceCached(client, ["career-log", "personal"], "new");
  assert.equal(client.getQueryData(["career-log", "personal"]), "new");
  client.clear();
});

// The screens aren't drawn in these tests, so the lines that join the pieces up are
// checked as written: without any one of them, the other mode's text could stay up.
test("the pieces are joined up: watching, announcing, redrawing, abandoning", () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  assert.match(source("main.tsx"), /^watchMode\(queryClient\);/m);
  assert.match(source("belt/ModeSwitch.tsx"), /onSuccess: \(now\) => \{\s+announceMode\(now\);/);
  assert.match(source("career/CareerGate.tsx"), /<Fragment key=\{mode\.data\}>\{children\}</);
  assert.match(
    source("career/log/MonthlyLogApp.tsx"),
    /if \(flushOnLeave\(mode, client\.getQueryData<Mode>\(\["mode"\]\)\)\) \{[^}]+\} else \{\s+q\.stop\(\);/,
  );
});
