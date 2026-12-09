// After a mode change, no tab keeps any building's data or key from the other mode: it
// hears of the switch at once, or learns it from its own mode check. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";

import {
  MutationObserver,
  notifyManager,
  onlineManager,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";

import {
  hasCareerKey,
  hasJobsKey,
  hasVaultKey,
  onCareerLocked,
  onJobsLocked,
  onVaultLocked,
  unlockCareer,
  unlockJobs,
  unlockVault,
  type Mode,
} from "../src/api.ts";
import { modeChanged, onModeMessage, replaceCached } from "../src/career/gateView.ts";
import { announceMode, MODE_CHANNEL, watchMode } from "../src/modeWatch.ts";

test("a mode change is only between two known, different modes", () => {
  assert.equal(modeChanged(undefined, "sample"), false);
  assert.equal(modeChanged("sample", undefined), false);
  assert.equal(modeChanged("sample", "sample"), false);
  assert.equal(modeChanged("personal", "sample"), true);
  assert.equal(modeChanged("sample", "personal"), true);
});

test("a message counts only when well formed and not the mode already known", () => {
  assert.equal(onModeMessage("personal", { mode: "sample" }), "sample");
  assert.equal(onModeMessage("sample", { mode: "personal" }), "personal");
  assert.equal(onModeMessage("sample", { mode: "sample" }), null);
  for (const bad of [null, undefined, "sample", 1, {}, { mode: "other" }, { mode: 1 }, []]) {
    assert.equal(onModeMessage("personal", bad), null);
    assert.equal(onModeMessage(undefined, bad), null);
  }
});

test("with the mode not yet known here, any well-formed message counts", () => {
  assert.equal(onModeMessage(undefined, { mode: "sample" }), "sample");
  assert.equal(onModeMessage(undefined, { mode: "personal" }), "personal");
});

const unlockEverything = () => Promise.all([unlockCareer(), unlockVault(), unlockJobs()]);
const keysHeld = () => [hasCareerKey(), hasVaultKey(), hasJobsKey()];
const NO_KEYS = [false, false, false];
const ALL_KEYS = [true, true, true];

/** Other buildings' cached answers, with no screen watching them. */
const OTHERS = [
  ["tasks", "open"],
  ["history", 1],
  ["notifications"],
  ["grocery"],
  ["plan", "week"],
  ["checkin", null],
  ["jobs-projects", "personal"],
  ["side-work"],
  ["income"],
  ["statements"],
];
const OLD = OTHERS.map(() => "old text");
const GONE = OTHERS.map(() => undefined);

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
  await unlockEverything();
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
  for (const key of OTHERS) client.setQueryData(key, "old text");
  const otherData = () => OTHERS.map((key) => client.getQueryData(key));
  // A screen of another building, watching its own query.
  const tasks = new QueryObserver(client, {
    queryKey: ["tasks", "watched"],
    queryFn: async () => `${engine.mode} tasks`,
    retry: false,
  });
  stops.push(tasks.subscribe(() => {}));
  await delivered();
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
    otherData,
    tasks,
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
    const locks = [0, 0, 0];
    const unlisten = [onCareerLocked, onVaultLocked, onJobsLocked].map((on, i) =>
      on(() => locks[i]!++),
    );
    assert.deepEqual(keysHeld(), ALL_KEYS);
    const seen: (Mode | undefined)[] = [];
    const stop = here.mode.subscribe((result) => seen.push(result.data));
    const asked = here.engine.asked;
    here.engine.mode = to;
    other.postMessage({ mode: to });
    await delivered();
    // Every key goes, and every gate is told to lock.
    assert.deepEqual(keysHeld(), NO_KEYS);
    assert.deepEqual(locks, [1, 1, 1]);
    assert.deepEqual(here.careerData(), [undefined, undefined]);
    // Career answers aren't only emptied: their entries are gone.
    assert.equal(here.client.getQueryCache().findAll({ queryKey: ["career-web"] }).length, 0);
    assert.equal(here.client.getQueryCache().findAll({ queryKey: ["career-example"] }).length, 0);
    assert.deepEqual(here.otherData(), GONE);
    assert.equal(here.tasks.getCurrentResult().data, `${to} tasks`);
    assert.equal(here.client.getMutationCache().getAll().length, 0);
    assert.equal(here.engine.asked, asked + 1);
    // The screen goes blank at once ("opening"), then shows what the engine says.
    assert.equal(seen[0], undefined);
    assert.equal(seen.at(-1), to);
    assert.ok(!seen.includes(from));
    // The belt's badge is the same observer afterwards, with the new mode's answer.
    assert.match(String(here.badge.getCurrentResult().data), new RegExp(`^${to} `));
    stop();
    unlisten.forEach((off) => off());
  });
}

test("the message is only a hint: the engine's answer is what's shown", async (t) => {
  const here = await tab(t, "personal");
  const other = otherTab(t);
  other.postMessage({ mode: "sample" }); // but the engine still says Personal
  await delivered();
  assert.equal(here.client.getQueryData(["mode"]), "personal");
  assert.deepEqual(keysHeld(), NO_KEYS); // locked, never more open than before
});

test("its own mode and malformed messages change nothing", async (t) => {
  const here = await tab(t, "personal");
  const other = otherTab(t);
  const asked = here.engine.asked;
  for (const message of [{ mode: "personal" }, "sample", { mode: "x" }, null]) {
    other.postMessage(message);
  }
  await delivered();
  assert.deepEqual(keysHeld(), ALL_KEYS);
  assert.deepEqual(here.careerData(), ["web text", "example text"]);
  assert.deepEqual(here.otherData(), OLD);
  assert.equal(here.engine.asked, asked);
});

test("a mode learned from its own check drops the data before any screen hears of it", async (t) => {
  const here = await tab(t, "personal");
  let atNewMode: unknown[] | null = null;
  // As useQuery subscribes (useBaseQuery.ts): a screen hears of an answer in a later turn.
  const stop = here.mode.subscribe(
    notifyManager.batchCalls((result) => {
      if (result.data !== "sample") return;
      atNewMode ??= [
        ...keysHeld(),
        ...here.careerData(),
        ...here.otherData().filter((data) => data !== undefined),
        here.tasks.getCurrentResult().data === "personal tasks",
      ];
    }),
  );
  here.engine.mode = "sample";
  const asked = here.engine.asked;
  await here.mode.refetch(); // the 30 s poll, or focus
  await delivered();
  assert.equal(here.engine.asked, asked + 1); // the mode itself isn't reset and asked again
  assert.deepEqual(atNewMode, [...NO_KEYS, undefined, undefined, false]);
  assert.equal(here.tasks.getCurrentResult().data, "sample tasks");
  stop();
});

test("a switch in this tab resets every answer, and the new mode still drops the key", async (t) => {
  const here = await tab(t, "sample");
  here.engine.mode = "personal";
  await here.client.resetQueries(); // as the switch does: the mode passes through unknown
  await delivered();
  assert.deepEqual(keysHeld(), NO_KEYS);
  assert.deepEqual(here.careerData(), [undefined, undefined]);
});

test("the same mode again drops nothing", async (t) => {
  const here = await tab(t, "personal");
  await here.mode.refetch();
  await here.client.resetQueries({ queryKey: ["mode"] });
  await delivered();
  assert.deepEqual(keysHeld(), ALL_KEYS);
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
  // Every desk app is rebuilt: forms, an uploaded statement, a week kept on screen.
  assert.match(source("desktop/ScreenPage.tsx"), /key=\{`\$\{openApp\}-\$\{mode\}`\}/);
  assert.match(source("notifications/useNotifications.ts"), /trip: visibleTrip\(/);
  assert.match(source("belt/ModeSwitch.tsx"), /onSuccess: \(now\) => \{\s+announceMode\(now\);/);
  assert.match(source("career/CareerGate.tsx"), /<Fragment key=\{mode\.data\}>\{children\}</);
  assert.match(
    source("career/log/MonthlyLogApp.tsx"),
    /if \(flushOnLeave\(mode, client\.getQueryData<Mode>\(\["mode"\]\)\)\) \{[^}]+\} else \{\s+q\.stop\(\);/,
  );
});

for (const path of ["message", "mode check"] as const) {
  test(`old data can't come back, and it settles (heard by ${path})`, async (t) => {
    const here = await tab(t, "personal");
    // Mounted as the app's provider does it: held writes go out when "online" returns.
    here.client.mount();
    t.after(() => here.client.unmount());
    // A fetch and a write still under way at the change.
    let answerFetch = (_: string) => {};
    let asked = 0;
    const slow = new QueryObserver(here.client, {
      queryKey: ["statements", "slow"],
      queryFn: () =>
        ++asked === 1
          ? new Promise<string>((resolve) => (answerFetch = resolve))
          : Promise.resolve("new answer"),
      retry: false,
    });
    t.after(slow.subscribe(() => {}));
    let finishWrite = () => {};
    const running = new MutationObserver(here.client, {
      mutationFn: () => new Promise<void>((resolve) => (finishWrite = resolve)),
    });
    const ran = running.mutate();
    await delivered();
    // And one held back while "offline": it must never be sent after the change.
    let sentLater = 0;
    onlineManager.setOnline(false);
    t.after(() => onlineManager.setOnline(true));
    void new MutationObserver(here.client, { mutationFn: async () => sentLater++ }).mutate();
    await delivered();
    let fetches = 0;
    t.after(
      here.client.getQueryCache().subscribe((event) => {
        if (event.type === "updated" && event.action.type === "fetch") fetches++;
      }),
    );
    // The change is heard while still "offline", so the held write is still held.
    here.engine.mode = "sample";
    if (path === "message") {
      otherTab(t).postMessage({ mode: "sample" });
      await delivered();
      onlineManager.setOnline(true);
    } else {
      here.client.setQueryData(["mode"], "sample");
      onlineManager.setOnline(true);
    }
    await delivered();
    answerFetch("old answer");
    finishWrite();
    await ran;
    await here.client.resumePausedMutations();
    await delivered();

    assert.equal(slow.getCurrentResult().data, "new answer");
    assert.deepEqual(here.otherData(), GONE);
    assert.equal(sentLater, 0);
    const settled = fetches;
    assert.ok(settled <= 4, `${settled} fetches`); // each watched query once, at most
    await delivered();
    assert.equal(fetches, settled);
  });
}

test("a message before the mode is known still drops everything and asks", async (t) => {
  await unlockEverything();
  const client = new QueryClient();
  let asked = 0;
  const mode = new QueryObserver<Mode>(client, {
    queryKey: ["mode"],
    // The first answer never comes: it was asked before the switch.
    queryFn: () => (++asked === 1 ? new Promise<Mode>(() => {}) : Promise.resolve("sample")),
    retry: false,
  });
  const stop = mode.subscribe(() => {});
  client.setQueryData(["grocery"], "old text");
  const unwatch = watchMode(client);
  t.after(() => {
    unwatch();
    stop();
    client.clear();
  });
  otherTab(t).postMessage({ mode: "sample" });
  await delivered();
  assert.deepEqual(keysHeld(), NO_KEYS);
  assert.equal(client.getQueryData(["grocery"]), undefined);
  assert.equal(asked, 2);
  assert.equal(mode.getCurrentResult().data, "sample");
});

test("watching again closes the first watcher, as after a hot reload", async (t) => {
  const clients = [new QueryClient(), new QueryClient()];
  for (const client of clients) {
    client.setQueryData(["mode"], "personal");
    client.setQueryData(["grocery"], "old text");
  }
  const stops = clients.map((client) => watchMode(client));
  t.after(() => {
    stops.forEach((stop) => stop());
    clients.forEach((client) => client.clear());
  });
  const other = otherTab(t);
  const heard: unknown[] = [];
  other.onmessage = (e) => heard.push(e.data);
  // The first one has already stopped: it follows neither its own cache nor the channel.
  clients[0]!.setQueryData(["mode"], "sample");
  await delivered();
  assert.equal(clients[0]!.getQueryData(["grocery"]), "old text");
  stops[0]!(); // its own stop, run late, leaves the new one alone
  other.postMessage({ mode: "sample" });
  await delivered();
  assert.equal(clients[0]!.getQueryData(["grocery"]), "old text");
  assert.equal(clients[1]!.getQueryData(["grocery"]), undefined);
  announceMode("personal");
  await delivered();
  assert.deepEqual(heard, [{ mode: "personal" }]);
});
