// Tests for the Vault's dock port and the rocket's docking (belt/vaultExterior.ts, traffic/dockPort.ts):
// the rocket slides nose first into a sleeve on the Vault's hull, glows once, and is only left undrawn
// when it is wholly inside the sleeve, which has a closed far end. It never vanishes in open space. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import { VAULT_DOCK, VAULT_PORT, intrudes } from "../src/belt/stationKeepOut.ts";
import { DATA_STYLE } from "../src/belt/traffic/rocketStyles.ts";
import { dockPose, type DockOut } from "../src/belt/traffic/dockPort.ts";
import { createVaultExterior } from "../src/belt/vaultExterior.ts";
import { stubKit } from "./growthStub.ts";

const L = DATA_STYLE.length;
const D = LOOK.traffic.vaultDock;
const out = (): DockOut => ({
  p: new THREE.Vector3(),
  h: new THREE.Vector3(),
  boost: 0,
  drawn: true,
});
/** Coordinates of a point along the port's axis (0 at the mouth, `length` at the closed end) and its distance off the axis. */
const inPort = (q: THREE.Vector3) => {
  const rel = q.clone().sub(VAULT_PORT.mouth);
  const along = rel.dot(VAULT_PORT.axis);
  return { along, off: rel.addScaledVector(VAULT_PORT.axis, -along).length() };
};

test("the rocket starts the dock phase at VAULT_DOCK, nose along the port's axis, drawn", () => {
  const o = dockPose(0, L, out());
  assert.ok(o.p.distanceTo(VAULT_DOCK) < 1e-9);
  assert.ok(o.h.distanceTo(VAULT_PORT.axis) < 1e-9);
  assert.equal(o.drawn, true);
  assert.ok(o.boost >= 0);
});

test("the moment it stops being drawn, the whole rocket is inside the port's sleeve", () => {
  const o = out();
  let hideAt = -1;
  for (let age = 0; age <= D.slideSec + 1; age += 0.005) {
    dockPose(age, L, o);
    if (!o.drawn) {
      hideAt = age;
      break;
    }
  }
  assert.ok(hideAt > 0, "it is hidden at the end");
  // Just before the end it was drawn: the last drawn frame and the first hidden one both have it inside.
  for (const age of [hideAt - 0.005, hideAt, hideAt + 1]) {
    dockPose(Math.max(0, age), L, o);
    const tail = o.p.clone().addScaledVector(o.h, -L / 2);
    const nose = o.p.clone().addScaledVector(o.h, L / 2);
    for (const [name, q] of [
      ["tail", tail],
      ["nose", nose],
    ] as const) {
      const r = inPort(q);
      assert.ok(r.along > 0, `${name} is past the mouth (${r.along.toFixed(3)})`);
      assert.ok(r.along < VAULT_PORT.length, `${name} short of the closed end`);
      assert.ok(r.off < VAULT_PORT.bore, `${name} inside the bore`);
    }
  }
  assert.ok(Math.abs(hideAt - D.slideSec) < 0.02, "hidden when the slide is done, not before");
});

test("while it is drawn, the rocket is either clear of the hull's mouth or at least partly inside, never off the axis", () => {
  const o = out();
  let prev = -Infinity;
  for (let age = 0; age < D.slideSec; age += 0.01) {
    dockPose(age, L, o);
    const r = inPort(o.p);
    assert.ok(r.off < 1e-9, "stays on the axis");
    assert.ok(r.along >= prev - 1e-9, "only ever goes in");
    prev = r.along;
  }
});

test("it glows once: the boost rises to one peak and falls back, and is zero when it starts and ends", () => {
  const o = out();
  const vals: number[] = [];
  for (let age = 0; age <= D.slideSec; age += 0.01) vals.push(dockPose(age, L, o).boost);
  assert.equal(vals[0], 0);
  assert.ok(vals[vals.length - 1]! < 1e-6);
  const peak = Math.max(...vals);
  assert.ok(peak > 0.5, "a real glow");
  let turns = 0;
  for (let i = 2; i < vals.length; i++) {
    const a = vals[i - 1]! - vals[i - 2]!;
    const b = vals[i]! - vals[i - 1]!;
    if (a > 1e-9 && b < -1e-9) turns++;
  }
  assert.equal(turns, 1, "one peak");
});

const build = () => {
  const { kit } = stubKit();
  const vault = createVaultExterior(kit);
  vault.update(0);
  vault.group.updateMatrixWorld(true);
  return vault;
};

test("the Vault's hull carries the dock port: an open sleeve with a closed far end, where VAULT_PORT says", () => {
  const vault = build();
  const port = vault.group.getObjectByName("vault-dock-port")!;
  assert.ok(port, "a dock port on the hull");
  const sleeve = port.getObjectByName("vault-dock-sleeve") as THREE.Mesh;
  const cap = port.getObjectByName("vault-dock-cap") as THREE.Mesh;
  assert.ok(sleeve && cap, "sleeve and closed end");
  const mat = sleeve.material as THREE.Material;
  assert.equal(mat.transparent, false, "the sleeve is opaque, so it hides what is inside");
  const capAt = cap.getWorldPosition(new THREE.Vector3());
  const r = inPort(capAt);
  assert.ok(
    Math.abs(r.along - VAULT_PORT.length) < 0.15,
    "the closed end is at the port's far end",
  );
  assert.ok(r.off < 1e-6);
  const mid = sleeve.getWorldPosition(new THREE.Vector3());
  const m = inPort(mid);
  assert.ok(
    m.along > 0 && m.along < VAULT_PORT.length && m.off < 1e-6,
    "the sleeve is on the axis",
  );
  // A sleeve wide enough for the rocket's widest reach.
  const reach = Math.max(...LOOK.traffic.dataRoll.profileLegs);
  assert.ok(VAULT_PORT.bore > reach, "room for the rocket");
});

test("the dock port stays outside every keep-out box and inside the Vault's footprint limits", () => {
  const vault = build();
  const port = vault.group.getObjectByName("vault-dock-port")!;
  const box = new THREE.Box3().setFromObject(port);
  assert.equal(intrudes(box), null);
  assert.ok(box.min.x > 6.5 && box.max.x < 15, "over the Vault module");
  assert.ok(box.max.y <= 3.5964 * 1.15, "no taller than the Vault's own limit");
});
