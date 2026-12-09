// Tests for the font system. Run: npm test.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const here = dirname(fileURLToPath(import.meta.url));
const fonts = readFileSync(new URL("../src/ui/fonts.css", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

test("the local fonts folder is gitignored", () => {
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: here, encoding: "utf8" });
  assert.equal(top.status, 0);
  const r = spawnSync("git", ["check-ignore", "-q", "frontend/public/fonts/anything.woff2"], {
    cwd: top.stdout.trim(),
  });
  assert.equal(r.status, 0);
});

test("every @font-face uses font-display: swap", () => {
  const faces = fonts.match(/@font-face\s*{[^}]*}/g) ?? [];
  assert.ok(faces.length >= 1);
  for (const f of faces) assert.match(f, /font-display:\s*swap/);
});

test("font variables end in the system fallback stack", () => {
  for (const name of ["font-ui", "font-display", "font-num"]) {
    const m = fonts.match(new RegExp(`--${name}:\\s*([^;]+);`));
    assert.ok(m, `--${name} is declared`);
    assert.match(m[1].trim(), /system-ui, sans-serif$/);
  }
});

test("Tanker is the display face and numbers use the Mac's own font", () => {
  assert.match(fonts, /font-family:\s*"Tanker"/);
  assert.match(fonts, /--font-display:\s*"Tanker"/);
  assert.match(fonts, /--font-num:\s*-apple-system,\s*system-ui/);
});

test("styles.css sets tabular numbers and balanced headings", () => {
  assert.match(styles, /tabular-nums/);
  assert.match(styles, /text-wrap:\s*balance/);
  assert.match(styles, /var\(--font-ui\)/);
});

test("home-screen stylesheets use the font variable, not -apple-system", () => {
  for (const f of ["belt/belt.css", "notifications/notifications.css", "career/web/web.css"]) {
    const css = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    assert.ok(!css.includes("-apple-system"), `${f} still names -apple-system`);
  }
});
