// Tests for the day/night rules: the sky override, refresh timing and the fade. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  blend,
  fadeSecondsFor,
  isNight,
  isPastChange,
  loadChoice,
  loadShown,
  msUntilRefresh,
  openingSky,
  saveChoice,
  saveShown,
  SKY_CHOICES,
  skyStep,
  storedIfKnown,
} from "../src/belt/dayNight.ts";
import { LOOK } from "../src/belt/look.ts";

const daylight = (is_night: boolean) => ({
  is_night,
  sunrise: null,
  sunset: null,
  next_change: "2026-06-21T21:20:00+01:00",
  moon_phase: 0.5,
});

test("the switch has three segments, in order: day, night, auto", () => {
  assert.deepEqual(SKY_CHOICES, ["day", "night", "auto"]);
});

test("auto follows the daylight answer; day and night ignore it", () => {
  assert.equal(isNight("auto", daylight(true)), true);
  assert.equal(isNight("auto", daylight(false)), false);
  assert.equal(isNight("day", daylight(true)), false);
  assert.equal(isNight("night", daylight(false)), true);
});

test("auto with no answer (engine down) is day; night override still works", () => {
  assert.equal(isNight("auto", undefined), false);
  assert.equal(isNight("night", undefined), true);
});

test("storage that throws, is null, or holds junk loads as auto", () => {
  const throwing = {
    getItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(loadChoice(throwing), "auto");
  assert.equal(loadChoice(null), "auto");
  assert.equal(loadChoice({ getItem: () => "purple" }), "auto");
  assert.equal(loadChoice({ getItem: () => null }), "auto");
});

test("a saved choice loads back", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  saveChoice(storage, "night");
  assert.equal(loadChoice(storage), "night");
});

test("every segment's choice is remembered", () => {
  for (const choice of SKY_CHOICES) {
    let saved = "";
    saveChoice({ setItem: (_k: string, v: string) => void (saved = v) }, choice);
    assert.equal(loadChoice({ getItem: () => saved }), choice);
  }
});

test("saving to storage that throws, or no storage, doesn't throw", () => {
  const throwing = {
    setItem: () => {
      throw new Error("full");
    },
  };
  assert.doesNotThrow(() => saveChoice(throwing, "day"));
  assert.doesNotThrow(() => saveChoice(null, "day"));
});

test("a next change already in the past refreshes in one minute", () => {
  const now = Date.parse("2026-06-21T22:00:00+01:00");
  assert.equal(msUntilRefresh("2026-06-21T21:20:00+01:00", now), 60_000);
});

test("a next change a few hours away refreshes right then", () => {
  const now = Date.parse("2026-06-21T18:00:00+01:00");
  assert.equal(msUntilRefresh("2026-06-21T21:00:00+01:00", now), 3 * 3_600_000);
});

test("a far next change refreshes within six hours", () => {
  const now = Date.parse("2026-12-21T00:00:00Z");
  assert.equal(msUntilRefresh("2026-12-23T00:00:00Z", now), 21_600_000);
});

test("an unreadable next change refreshes in one minute", () => {
  assert.equal(msUntilRefresh("not a time", Date.now()), 60_000);
});

test("blend: start, middle, end, and zero fade", () => {
  assert.equal(blend(0, 1, 0, 20), 0);
  assert.equal(blend(0, 1, 10, 20), 0.5);
  assert.equal(blend(0, 1, 25, 20), 1);
  assert.equal(blend(0, 1, 5, 0), 1);
  assert.equal(blend(1, 0, 25, 20), 0);
});

test("a change from the sky switch fades quickly", () => {
  assert.equal(fadeSecondsFor("auto", "day", { fadeSeconds: 20, buttonFadeSeconds: 3 }), 3);
});

test("sunset in Auto fades slowly, even after earlier button presses", () => {
  // The choice is unchanged since last time (Auto), so the change came from the backend.
  assert.equal(fadeSecondsFor("auto", "auto", { fadeSeconds: 20, buttonFadeSeconds: 3 }), 20);
});

test("a past next change means it's time to ask again (Mac woke from sleep)", () => {
  const next = "2026-06-21T21:20:00+01:00";
  assert.equal(isPastChange(next, Date.parse("2026-06-21T23:00:00+01:00")), true);
  assert.equal(isPastChange(next, Date.parse("2026-06-21T20:00:00+01:00")), false);
  assert.equal(isPastChange("not a time", Date.now()), false);
});

test("how dark night gets lives in the look settings", () => {
  assert.equal(typeof LOOK.dayNight.nightSunStrength, "number");
  assert.equal(typeof LOOK.dayNight.nightFillStrength, "number");
});

test("opening with no stored mode shows now", () => {
  assert.deepEqual(openingSky({ stored: null, night: true, choice: "auto", reducedMotion: false }), { startNight: true, play: false });
});
test("opening after sunset on Auto starts at day and plays", () => {
  assert.deepEqual(openingSky({ stored: false, night: true, choice: "auto", reducedMotion: false }), { startNight: false, play: true });
});
test("same mode as last time plays nothing", () => {
  assert.deepEqual(openingSky({ stored: true, night: true, choice: "auto", reducedMotion: false }), { startNight: true, play: false });
});
test("a pinned Day or Night never plays", () => {
  for (const choice of ["day", "night"] as const) {
    const r = openingSky({ stored: !(choice === "night"), night: choice === "night", choice, reducedMotion: false });
    assert.equal(r.play, false);
    assert.equal(r.startNight, choice === "night");
  }
});
test("reduced motion never plays", () => {
  assert.equal(openingSky({ stored: false, night: true, choice: "auto", reducedMotion: true }).play, false);
});
test("shown mode round-trips and survives broken storage", () => {
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  saveShown(s, true); assert.equal(loadShown(s), true);
  saveShown(s, false); assert.equal(loadShown(s), false);
  m.set("aicity.skyShown", "noon"); assert.equal(loadShown(s), null);
  const bad = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
  assert.equal(loadShown(bad), null); assert.doesNotThrow(() => saveShown(bad, true));
});

test("first frame with a pending change: instant old mode, then the slow change", () => {
  assert.deepEqual(
    skyStep({ first: true, opening: { startNight: false, play: true }, night: true, lastChoice: "auto", choice: "auto", reducedMotion: false }),
    [{ night: false, instant: true }, { night: true, instant: false, seconds: LOOK.dayNight.fadeSeconds }],
  );
});
test("first frame without a change: one instant call", () => {
  assert.deepEqual(
    skyStep({ first: true, opening: { startNight: true, play: false }, night: true, lastChoice: "auto", choice: "auto", reducedMotion: false }),
    [{ night: true, instant: true }],
  );
});
test("a choice change mid-cinematic uses the button fade", () => {
  assert.deepEqual(
    skyStep({ first: false, opening: null, night: false, lastChoice: "auto", choice: "day", reducedMotion: false }),
    [{ night: false, instant: false, seconds: LOOK.dayNight.buttonFadeSeconds }],
  );
});
test("sunset while open uses the slow change", () => {
  assert.deepEqual(
    skyStep({ first: false, opening: null, night: true, lastChoice: "auto", choice: "auto", reducedMotion: false }),
    [{ night: true, instant: false, seconds: LOOK.dayNight.fadeSeconds }],
  );
});
test("reduced motion is always instant, first frame or not", () => {
  for (const first of [true, false])
    assert.deepEqual(
      skyStep({ first, opening: null, night: true, lastChoice: "auto", choice: "auto", reducedMotion: true }),
      [{ night: true, instant: true }],
    );
});

test("storedIfKnown drops the remembered mode while the current mode is a guess", () => {
  assert.equal(storedIfKnown(true, false), null);
  assert.equal(storedIfKnown(true, true), true);
  assert.equal(storedIfKnown(null, true), null);
  // A failed request (guessing day) with a stored night must not play night-to-day.
  const o = openingSky({ stored: storedIfKnown(true, false), night: false, choice: "auto", reducedMotion: false });
  assert.equal(o.play, false);
});
