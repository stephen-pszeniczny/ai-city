// Tests for the design tokens file. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../src/ui/tokens.css", import.meta.url), "utf8");

const NAMES = [
  "ink", "ink-muted", "surface-0", "surface-1", "surface-2", "accent",
  "accent-soft", "good", "warn", "bad", "line", "radius-s", "radius-m",
  "radius-l", "pad-s", "pad-m", "pad-l", "text", "muted", "ok", "bg",
];
const COLOUR = [
  "ink", "ink-muted", "surface-0", "surface-1", "surface-2", "accent",
  "accent-soft", "good", "warn", "bad", "line",
];

function value(name: string): string {
  const m = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  assert.ok(m, `--${name} is declared`);
  return m[1].trim();
}

test("every named variable is declared", () => {
  for (const n of NAMES) value(n);
});

test("every colour token is oklch", () => {
  for (const n of COLOUR) assert.ok(value(n).startsWith("oklch("), `--${n}`);
});

test("legacy names alias the new tokens", () => {
  for (const n of ["text", "muted", "ok", "bg"]) {
    assert.ok(/^var\(--/.test(value(n)), `--${n}`);
  }
});

test("surfaces rise lighter as they stack", () => {
  const l = (n: string) => Number(value(n).match(/oklch\(([\d.]+)/)![1]);
  assert.ok(l("surface-0") < l("surface-1") && l("surface-1") < l("surface-2"));
});

test("no hsl or hex colour literals", () => {
  assert.ok(!/hsl\(/.test(css));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css));
});
