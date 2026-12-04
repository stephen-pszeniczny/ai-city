// Tests for the Vault's dock port and the rocket's docking (belt/vaultExterior.ts, traffic/dockPort.ts):
// the rocket arrives at its flight speed, slows smoothly to a stop inside the sleeve with its engine cut and its
// halo faded out, an iris closes the mouth behind it, and only then is it left undrawn. It never vanishes in
// open space and no sight line from the belt reaches it. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import { BELT_HOME } from "../src/belt/beltHome.ts";
import { VAULT_DOCK, VAULT_PORT, intrudes } from "../src/belt/stationKeepOut.ts";
import { dataPath } from "../src/belt/traffic/dataPaths.ts";
import { arrivalSpeed, dockPose, type DockOut } from "../src/belt/traffic/dockPort.ts";
import { commitIris, irisOf, offerIris, setIris } from "../src/belt/traffic/dockState.ts";
import { buildRocket, pulseRocket } from "../src/belt/traffic/rocketKit.ts";
import {
  flightPose,
  poseTmp,
  type PoseEnv,
  type PoseOut,
  type PoseState,
} from "../src/belt/traffic/rocketPose.ts";
import { DATA_STYLE } from "../src/belt/traffic/rocketStyles.ts";
import { createVaultExterior } from "../src/belt/vaultExterior.ts";
import { stubKit } from "./growthStub.ts";

const L = DATA_STYLE.length;
const D = LOOK.traffic.vaultDock;
const V0S = [0.5, 2.2, 4, 6.2];
const out = (): DockOut => ({
  p: new THREE.Vector3(),
  h: new THREE.Vector3(),
  boost: 0,
  fade: 1,
  iris: 0,
  burning: true,
  drawn: true,
});
/** Coordinates of a point along the port's axis (0 at the mouth) and its distance off the axis. */
const inPort = (q: THREE.Vector3) => {
  const rel = q.clone().sub(VAULT_PORT.mouth);
  const along = rel.dot(VAULT_PORT.axis);
  return { along, off: rel.addScaledVector(VAULT_PORT.axis, -along).length() };
};
/** The first undrawn age, and the pose just before it. */
const hideAge = (v0: number): number => {
  const o = out();
  for (let age = 0; age < 20; age += 0.002) if (!dockPose(age, L, v0, o).drawn) return age;
  throw new Error("never hidden");
};

test("the dock phase starts at VAULT_DOCK, nose along the port's axis, drawn, iris open", () => {
  for (const v0 of V0S) {
    const o = dockPose(0, L, v0, out());
    assert.ok(o.p.distanceTo(VAULT_DOCK) < 1e-9);
    assert.ok(o.h.distanceTo(VAULT_PORT.axis) < 1e-9);
    assert.equal(o.drawn, true);
    assert.equal(o.iris, 0);
  }
});

test("the engine is cut as the slide begins", () => {
  for (const v0 of V0S) {
    const o = out();
    assert.equal(dockPose(0, L, v0, o).burning, true, "still burning on arrival");
    for (let age = 0.05; age < 3; age += 0.05) assert.equal(dockPose(age, L, v0, o).burning, false);
  }
});

test("the slide only ever goes in and comes to rest with the whole rocket past the mouth", () => {
  for (const v0 of V0S) {
    const o = out();
    let prev = -Infinity;
    let last = 0;
    for (let age = 0; age < 8; age += 0.005) {
      dockPose(age, L, v0, o);
      const a = inPort(o.p);
      assert.ok(a.off < 1e-9, "stays on the axis");
      assert.ok(a.along >= prev - 1e-9, `v0 ${v0}: only ever goes in (${a.along} < ${prev})`);
      prev = a.along;
      last = a.along - L / 2;
    }
    assert.ok(last >= D.tailMargin - 1e-6, `tail ${last} is well inside the mouth`);
  }
});

test("velocity is continuous where the flight hands over to the slide", () => {
  const ctx = { speed: 0.02, growthOf: () => 1, cameras: [] };
  for (const t0 of [0, 41, 97.5]) {
    const path = dataPath("jobs>finance", 3, ctx, t0);
    const v0 = arrivalSpeed(path);
    const env: PoseEnv = { padLive: (_e, _t, o) => o, padUp: (_e, _t, o) => o };
    const st: PoseState = { flipSet: false, flipAxis: new THREE.Vector3() };
    const tmp = poseTmp();
    const po: PoseOut = {
      p: new THREE.Vector3(),
      h: new THREE.Vector3(),
      heat: 0,
      phase: "flight",
    };
    const eps = 0.01;
    const at = (el: number) =>
      flightPose(path, el, path.t0 + el, L, true, false, env, st, tmp, po).p.clone();
    const flightV =
      at(path.seconds)
        .sub(at(path.seconds - eps))
        .length() / eps;
    const o = out();
    const p0 = dockPose(0, L, v0, o).p.clone();
    const slideV = dockPose(eps, L, v0, o).p.clone().sub(p0).length() / eps;
    assert.ok(v0 > 0.5, `arrives moving (${v0})`);
    assert.ok(
      Math.abs(flightV - slideV) < 0.1 * flightV + 0.05,
      `t0 ${t0}: ${flightV} vs ${slideV}`,
    );
    assert.ok(Math.abs(v0 - flightV) < 0.1 * flightV + 0.05, `arrivalSpeed ${v0} vs ${flightV}`);
  }
});

test("it glows once early in the slide: one peak, zero at the start and by the end", () => {
  for (const v0 of V0S) {
    const o = out();
    const vals: number[] = [];
    const end = hideAge(v0);
    for (let age = 0; age <= end; age += 0.005) vals.push(dockPose(age, L, v0, o).boost);
    assert.equal(vals[0], 0);
    assert.ok(vals[vals.length - 1]! < 1e-6);
    assert.ok(Math.max(...vals) > 0.5, "a real glow");
    let turns = 0;
    for (let i = 2; i < vals.length; i++) {
      const a = vals[i - 1]! - vals[i - 2]!;
      const b = vals[i]! - vals[i - 1]!;
      if (a > 1e-9 && b < -1e-9) turns++;
    }
    assert.equal(turns, 1, "one peak");
  }
});

const build = () => {
  const { kit } = stubKit();
  const vault = createVaultExterior(kit);
  vault.update(0);
  vault.group.updateMatrixWorld(true);
  return vault;
};
const meshesOf = (root: THREE.Object3D): THREE.Mesh[] => {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
  });
  return list;
};

test("the moment it is undrawn: halo and glow at 0, the iris shut, every profile point behind it, no sight line in", () => {
  const { kit } = stubKit();
  const vault = build();
  setIris(1);
  vault.update(0);
  vault.group.updateMatrixWorld(true);
  const rocket = buildRocket(DATA_STYLE, kit);
  const profile = LOOK.traffic.dataRoll.profileLegs;
  // Cameras: the belt's home view and a ring of belt positions all round the station and above and below it.
  const cams: THREE.Vector3[] = [new THREE.Vector3(...BELT_HOME.position)];
  for (const r of [20, 30, 60, 110])
    for (const y of [-40, -8, 0, 8, 40])
      for (let k = 0; k < 16; k++)
        cams.push(new THREE.Vector3(Math.cos(k * 0.3927) * r, y, Math.sin(k * 0.3927) * r));
  const ray = new THREE.Raycaster();
  const hull = vault.group;
  for (const v0 of V0S) {
    const o = out();
    const end = hideAge(v0);
    dockPose(end, L, v0, o);
    assert.equal(o.fade, 0, "the halo and tint have faded to nothing");
    assert.equal(o.iris, 1, "the iris is shut");
    // The halo and the hull glow really are 0 at that moment.
    pulseRocket(rocket, 3, true, o.boost, o.fade);
    const refs = rocket.userData.rocket as {
      glow: { halo: THREE.Mesh; tint: THREE.MeshStandardMaterial };
    };
    assert.equal((refs.glow.halo.material as THREE.ShaderMaterial).opacity, 0);
    assert.equal(refs.glow.tint.emissiveIntensity, 0);
    // The rocket's own points: tail to nose along its axis, each reaching `profile` off it.
    const irisAt = D.irisZ;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < profile.length; i++) {
      const c = o.p.clone().addScaledVector(o.h, (i / (profile.length - 1) - 0.5) * L);
      pts.push(c);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const)
        pts.push(c.clone().add(new THREE.Vector3(dx * profile[i]!, dy * profile[i]!, 0)));
    }
    for (const q of pts) {
      const a = inPort(q);
      assert.ok(a.along > irisAt + 1e-6, `behind the iris (${a.along} vs ${irisAt})`);
      assert.ok(a.along < VAULT_PORT.length, "short of the closed end");
      assert.ok(a.off < VAULT_PORT.bore, "inside the bore");
    }
    for (const cam of cams) {
      for (const q of pts) {
        const dir = q.clone().sub(cam);
        const dist = dir.length();
        ray.set(cam, dir.normalize());
        ray.far = dist - 1e-3;
        assert.ok(
          ray.intersectObject(hull, true).length > 0,
          `a sight line from ${cam.toArray().map((x) => x.toFixed(0))} reaches ${q.toArray().map((x) => x.toFixed(2))}`,
        );
      }
    }
  }
  setIris(1);
});

test("the Vault's hull carries the dock port: one armour sleeve with a closed far end, a gold collar and an iris", () => {
  const vault = build();
  const port = vault.group.getObjectByName("vault-dock-port")!;
  assert.ok(port, "a dock port on the hull");
  const sleeve = port.getObjectByName("vault-dock-sleeve") as THREE.Mesh;
  const iris = port.getObjectByName("vault-dock-iris") as THREE.Mesh;
  assert.ok(sleeve && iris && port.getObjectByName("vault-dock-collar"), "sleeve, iris, collar");
  assert.equal((sleeve.material as THREE.Material).transparent, false, "opaque");
  // A ray along the axis from inside the mouth strikes the closed end where VAULT_PORT says.
  const ray = new THREE.Raycaster(
    VAULT_PORT.mouth.clone().addScaledVector(VAULT_PORT.axis, 0.2),
    VAULT_PORT.axis.clone(),
  );
  const hit = ray.intersectObject(sleeve, false);
  assert.ok(hit.length > 0, "the far end is closed");
  assert.ok(Math.abs(hit[0]!.distance + 0.2 - VAULT_PORT.length) < 0.05);
  const reach = Math.max(...LOOK.traffic.dataRoll.profileLegs);
  assert.ok(VAULT_PORT.bore > reach, "room for the rocket");
});

test("the sleeve is in the station's style: pale plates like the hull's, with gold edging", () => {
  const vault = build();
  const port = vault.group.getObjectByName("vault-dock-port")!;
  const sleeve = port.getObjectByName("vault-dock-sleeve") as THREE.Mesh;
  const plate = vault.group.getObjectByName("vault-plate") as THREE.Mesh;
  const col = (m: THREE.Mesh) => (m.material as THREE.MeshStandardMaterial).color;
  const hullColor = col(plate);
  const c = col(sleeve);
  assert.ok(c.r > 0.3 && c.g > 0.3 && c.b > 0.3, "pale, not dark");
  assert.ok(Math.abs(c.b - c.r) < 0.12, "neutral grey like the plates, not glossy blue");
  assert.ok(Math.abs(c.r - hullColor.r) < 0.2);
  const collar = port.getObjectByName("vault-dock-collar") as THREE.Mesh;
  assert.ok(collar, "gold edging");
});

test("nothing else of the Vault comes within the sleeve's outer radius, and the saddles stay out of the bore", () => {
  const vault = build();
  const port = vault.group.getObjectByName("vault-dock-port")!;
  const own = new Set(meshesOf(port));
  const outer = D.bore + D.wall;
  const v = new THREE.Vector3();
  const axisDist = (q: THREE.Vector3) => {
    const a = inPort(q);
    return a.along > -0.001 && a.along < VAULT_PORT.length + 0.001 ? a.off : Infinity;
  };
  const sample = (m: THREE.Mesh, f: (q: THREE.Vector3) => void) => {
    const pos = m.geometry.attributes.position as THREE.BufferAttribute;
    const idx = m.geometry.index;
    for (let i = 0; i < pos.count; i++)
      f(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
    if (idx) {
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      const c = new THREE.Vector3();
      for (let i = 0; i < idx.count; i += 3) {
        a.fromBufferAttribute(pos, idx.getX(i)).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(pos, idx.getX(i + 1)).applyMatrix4(m.matrixWorld);
        c.fromBufferAttribute(pos, idx.getX(i + 2)).applyMatrix4(m.matrixWorld);
        f(
          v
            .copy(a)
            .add(b)
            .add(c)
            .multiplyScalar(1 / 3),
        );
      }
    }
  };
  for (const m of meshesOf(vault.group)) {
    if (own.has(m) || m.name.startsWith("vault-hologram")) continue;
    let nearest = Infinity;
    sample(m, (q) => (nearest = Math.min(nearest, axisDist(q))));
    assert.ok(nearest >= outer - 1e-6, `${m.name} comes within ${nearest.toFixed(3)} of the axis`);
  }
  // The saddles (part of the sleeve's mesh) never reach into the bore below the axis.
  const sleeve = port.getObjectByName("vault-dock-sleeve") as THREE.Mesh;
  sample(sleeve, (q) => {
    const a = inPort(q);
    if (
      a.along > 0.02 &&
      a.along < VAULT_PORT.length - 0.02 &&
      a.off < D.bore - 1e-3 &&
      q.y < D.y - 0.05
    )
      assert.fail(`sleeve geometry inside the bore at ${q.toArray().map((x) => x.toFixed(2))}`);
  });
});

test("the dock port stays outside every keep-out box and inside the Vault's footprint limits", () => {
  const vault = build();
  const port = vault.group.getObjectByName("vault-dock-port")!;
  const box = new THREE.Box3().setFromObject(port);
  assert.equal(intrudes(box), null);
  assert.ok(box.min.x > 6.5 && box.max.x < 15, "over the Vault module");
  assert.ok(box.max.y <= 3.5964 * 1.15, "no taller than the Vault's own limit");
  void VAULT_DOCK;
});

test("two docking rockets in one frame: the iris obeys the one still sliding in, not the last one placed", () => {
  // The second rocket (about 5 s behind the first) has not reached the port, so it wants the iris shut.
  commitIris();
  offerIris(0);
  offerIris(1);
  commitIris();
  assert.equal(irisOf(), 0);
  offerIris(1);
  offerIris(0);
  commitIris();
  assert.equal(irisOf(), 0, "the order the rockets are placed in does not matter");
  commitIris();
  assert.equal(irisOf(), 1, "shut when nothing offers");
});
