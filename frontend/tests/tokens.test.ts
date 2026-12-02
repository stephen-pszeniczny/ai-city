// Tests for the design tokens file. Run: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../src/ui/tokens.css", import.meta.url), "utf8");

const NAMES = [
  "ink",
  "ink-muted",
  "surface-0",
  "surface-1",
  "surface-2",
  "accent",
  "accent-soft",
  "good",
  "warn",
  "bad",
  "line",
  "radius-s",
  "radius-m",
  "radius-l",
  "pad-s",
  "pad-m",
  "pad-l",
  "text",
  "muted",
  "ok",
  "bg",
];
const COLOUR = [
  "ink",
  "ink-muted",
  "surface-0",
  "surface-1",
  "surface-2",
  "accent",
  "accent-soft",
  "good",
  "warn",
  "bad",
  "line",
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

const kit = readFileSync(new URL("../src/ui/kit.css", import.meta.url), "utf8");

test("kit has no hex or hsl colours", () => {
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(kit));
  assert.ok(!/hsl\(/.test(kit));
});

test("kit borders use the line token", () => {
  const borders = kit.match(/border(?:-color)?:[^;]+;/g) ?? [];
  assert.ok(borders.length > 0);
  for (const b of borders) {
    if (/\bnone\b/.test(b)) continue;
    assert.ok(/var\(--line\)|var\(--kit-line\)|oklch\(/.test(b), b);
  }
  assert.ok(/--kit-line:\s*var\(--line\)/.test(kit));
});

test("kit font is the ui font", () => {
  assert.ok(/font-family:\s*var\(--font-ui\)/.test(kit));
  assert.ok(!/-apple-system/.test(kit));
});

test("nested radii use calc with a radius and a pad token", () => {
  for (const n of ["s", "m"]) {
    const m = kit.match(new RegExp(`--kit-radius-${n}:\\s*([^;]+);`));
    assert.ok(m, `--kit-radius-${n}`);
    assert.ok(/calc\(/.test(m[1]) && /--radius-/.test(m[1]) && /--pad-/.test(m[1]), m[1]);
  }
});

test("kit uses tabular numbers and squircle corners", () => {
  assert.ok(/font-variant-numeric:\s*tabular-nums/.test(kit));
  assert.ok(/@supports \(corner-shape: squircle\)/.test(kit));
});
