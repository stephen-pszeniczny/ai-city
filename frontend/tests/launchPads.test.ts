// Tests for the launch pads built into the asteroids: a raised platform on the rim, a launch
// hangar cut into the flank (a level half-circle deck with a rectangle running back into the rock),
// each in its asteroid's tint and with its own detail, and the pad's solid shape the paths are
// checked against. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";

import { LOOK } from "../src/belt/look.ts";
import { ASTEROIDS } from "../src/belt/space/orbit.ts";
import { featureLayout, type FeatureSpot } from "../src/belt/surfaceLayout.ts";
import {
  BAY_SIZE,
  buildLaunchPad,
  hangarSeat,
  isPadKind,
  padFootprint,
  padGeometry,
  rocketHitsPad,
  withSupports,
} from "../src/belt/traffic/launchPads.ts";
import { setErector } from "../src/belt/traffic/erectorState.ts";
import { padRock } from "../src/belt/traffic/padPoints.ts";
import { stubKit } from "./growthStub.ts";

type Id = (typeof ASTEROIDS)[number]["id"];
const IDS = ASTEROIDS.map((a) => a.id);
const bays = featureLayout("mail").features.filter((s) => s.kind === "pad");
const H = LOOK.traffic.hangar;
const profileOf = (id: Id | "ambient") => LOOK.traffic.paths.rocketProfile[id];

function points(root: THREE.Object3D): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const pos = o.geometry.attributes.position as THREE.BufferAttribute;
    const n = o instanceof THREE.InstancedMesh ? o.count : 1;
    const m = new THREE.Matrix4();
    for (let k = 0; k < n; k++) {
      if (o instanceof THREE.InstancedMesh) o.getMatrixAt(k, m).premultiply(o.matrixWorld);
      else m.copy(o.matrixWorld);
      for (let i = 0; i < pos.count; i++)
        out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
    }
  });
  return out;
}

const tintOf = (id: Id) => ASTEROIDS.find((a) => a.id === id)!.tint;
const sigOf = (g: THREE.Group) => points(g).length;
const mail = padRock("mail");
const az = (s: FeatureSpot) => (s.angleDeg * Math.PI) / 180;
/** A hangar's seat on the real Post Office rock. */
const seatOf = (s: FeatureSpot) =>
  hangarSeat(mail.ground, az(s), new THREE.Vector3(), new THREE.Quaternion());
const built = (s: FeatureSpot, opts: { lite?: boolean } = {}) =>
  buildLaunchPad(s, stubKit().kit, { tint: tintOf("mail"), seat: seatOf(s), ...opts });

test("a rim pad is a raised platform: legs, a deck, a rim of lights and a gantry tower", () => {
  for (const id of IDS) {
    const spot = featureLayout(id).pad;
    assert.ok(isPadKind(spot.kind), id);
    const { kit } = stubKit();
    const g = buildLaunchPad(spot, kit, { tint: tintOf(id) });
    assert.equal(g.name, "platform", id);
    for (const part of ["legs", "deck", "lights", "gantry"]) {
      assert.ok((g.userData.parts as string[]).includes(part), `${id} lacks ${part}`);
    }
    assert.ok(g.children.length >= 4, `${id}: ${g.children.length} meshes`);
  }
});

test("a flank pad is a launch hangar with a deck, portal, lit inside, crane, cart, worker, crates, beacon, glow, cradle, supports and a gantry", () => {
  assert.equal(bays.length, 2);
  for (const spot of bays) {
    const g = built(spot);
    assert.equal(g.name, "hangar");
    for (const part of [
      "deck",
      "portal",
      "hangar",
      "lit-walls",
      "crates",
      "crane",
      "cart",
      "worker",
      "beacon",
      "glow",
      "cradle",
      "supports",
      "gantry",
      "lights",
    ]) {
      assert.ok((g.userData.parts as string[]).includes(part), `hangar lacks ${part}`);
    }
    assert.equal(padGeometry(spot).kind, "hangar");
  }
});

test("the hangar's deck is level: its flat top faces within 3 degrees of the asteroid's up, and the frame turns only about the vertical", () => {
  for (const spot of bays) {
    const g = built(spot);
    const deck = g.getObjectByName("deck") as THREE.Mesh;
    assert.ok(deck, "no deck mesh");
    // Area-weighted normal of the deck's up-facing triangles.
    const pos = deck.geometry.attributes.position as THREE.BufferAttribute;
    const idx = deck.geometry.index;
    const n = new THREE.Vector3();
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const tri = idx ? idx.count / 3 : pos.count / 3;
    let top = 0;
    for (let t = 0; t < tri; t++) {
      const [i, j, k] = idx
        ? [idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2)]
        : [t * 3, t * 3 + 1, t * 3 + 2];
      a.fromBufferAttribute(pos, i!);
      b.fromBufferAttribute(pos, j!);
      c.fromBufferAttribute(pos, k!);
      const face = b.clone().sub(a).cross(c.clone().sub(a));
      if (face.y > 0) {
        n.add(face);
        top += face.length() / 2;
      }
    }
    n.normalize();
    assert.ok(top > H.deckR * H.deckR * 1.5, `deck top area ${top}`);
    const angle = (Math.acos(n.dot(new THREE.Vector3(0, 1, 0))) * 180) / Math.PI;
    assert.ok(angle <= 3, `the deck's top leans ${angle.toFixed(1)} degrees`);
    // A half circle with a rectangle on its flat side: z from -depth to deckR, x within deckR, thin.
    deck.geometry.computeBoundingBox();
    const box = deck.geometry.boundingBox!;
    assert.ok(
      Math.abs(box.max.z - H.deckR) < 0.02 && Math.abs(box.min.z + seatOf(spot).depth) < 0.02,
    );
    assert.ok(Math.abs(box.max.x - H.deckR) < 0.02 && Math.abs(box.min.x + H.deckR) < 0.02);
    assert.ok(box.max.y - box.min.y <= 0.2 && Math.abs(box.max.y) < 0.01);
    // Its frame (what placeSpot gives) is upright: the spot's own turn is about the vertical.
    const quat = new THREE.Quaternion();
    hangarSeat(mail.ground, az(spot), new THREE.Vector3(), quat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    assert.ok(up.angleTo(new THREE.Vector3(0, 1, 0)) < 1e-6, "the frame is tilted");
  }
});

/** Rock reach (radius at a height) at the bearing of a point in deck coordinates, with the bin nudge placement uses. */
const gapTo = (p: THREE.Vector3): number =>
  Math.hypot(p.x, p.z) - mail.ground.radius(Math.atan2(p.z, p.x) + (0.5 * Math.PI) / 180, p.y);
/** A point in a hangar's frame as deck coordinates. */
const toDeck = (i: number, x: number, y: number, z: number) => {
  const pad = mail.pads[i + 1]!;
  return new THREE.Vector3(x, y, z).applyQuaternion(pad.quat).add(pad.base);
};

test("the hangar's mouth is on the rock's surface and the rectangle's back end is inside the rock", () => {
  bays.forEach((spot, i) => {
    // The mouth: the middle of the deck's straight edge is on the surface, within the rock's own ruggedness.
    const mouth = toDeck(i, 0, 0.5, 0);
    assert.ok(Math.abs(gapTo(mouth)) <= 0.9, `mouth ${gapTo(mouth).toFixed(2)} from the surface`);
    // The back end of the rectangle (floor and ceiling corners) is in the rock.
    for (const x of [-H.deckR + H.frame, 0, H.deckR - H.frame])
      for (const y of [0.05, H.mouthH - 0.05]) {
        const back = toDeck(i, x, y, -H.depth);
        assert.ok(gapTo(back) < -0.15, `back end ${x},${y}: ${gapTo(back).toFixed(2)}`);
      }
    // The portal's depth (its box runs back until it clears the skin) is inside the rock too.
    const seat = seatOf(spot);
    assert.ok(gapTo(toDeck(i, 0, H.mouthH / 2, -seat.back)) < -0.1, "portal end in the air");
  });
});

test("every corner and edge of the hangar's room is inside the real rock (the mouth apart), so no inner wall or strip is ever seen from outside", () => {
  bays.forEach((spot, i) => {
    const wi = H.deckR - H.frame;
    const miss: string[] = [];
    const seat = seatOf(spot);
    assert.ok(seat.depth - seat.back >= H.roomMin - 1e-9, "the room is too short to be a room");
    // Corners too: the room's front, the back end, and every step between.
    for (let z = -seat.back; z >= -seat.depth - 1e-9; z -= 0.1)
      for (const x of [-wi, -wi / 2, 0, wi / 2, wi])
        for (const y of [0.02, H.mouthH / 2, H.mouthH - 0.02]) {
          // Only the room's walls, floor and ceiling matter, not its empty middle.
          if (Math.abs(x) < wi && y > 0.02 && y < H.mouthH - 0.02) continue;
          const gap = gapTo(toDeck(i, x, y, z));
          if (gap > -0.02)
            miss.push(`${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}: ${gap.toFixed(2)}`);
        }
    assert.equal(
      miss.length,
      0,
      `hangar ${i}: room outside the rock at ${miss.slice(0, 6).join(" | ")}`,
    );
  });
});

test("the supports touch both the deck and the rock: struts below, chains above", () => {
  bays.forEach((spot, i) => {
    const g = mail.pads[i + 1]!.geom;
    assert.equal(g.kind, "hangar");
    const struts = g.supports.filter((s) => s.kind === "strut");
    const chains = g.supports.filter((s) => s.kind === "chain");
    assert.ok(
      struts.length >= 4 && chains.length >= 2,
      `${struts.length} struts, ${chains.length} chains`,
    );
    for (const s of g.supports) {
      // One end on the deck: inside its outline and on its top or underside.
      const [x, y, z] = s.a;
      const onOutline =
        z >= 0 ? Math.hypot(x, z) <= H.deckR + 0.02 : Math.abs(x) <= H.deckR && z >= -H.depth;
      assert.ok(onOutline, `${s.kind} starts off the deck (${s.a})`);
      assert.ok(y <= 0.06 && y >= -H.deckThick - 0.02, `${s.kind} starts ${y} off the deck`);
      // The other end in the rock.
      const end = toDeck(i, s.b[0], s.b[1], s.b[2]);
      assert.ok(gapTo(end) <= 0.05, `${s.kind} ends ${gapTo(end).toFixed(2)} off the rock`);
      // Struts hold the deck from below, chains from above.
      assert.ok(s.kind === "strut" ? s.b[1] < -0.5 : s.b[1] > 0.5, `${s.kind} goes the wrong way`);
    }
    // They are drawn: the built hangar carries the same ones.
    assert.ok(built(spot).userData.parts.includes("supports"));
  });
});

test("the cradle leans the rocket outward by LOOK.traffic.hangar.lean: that axis is the take-off heading", () => {
  for (const spot of bays) {
    const g = padGeometry(spot);
    const axis = new THREE.Vector3(...g.axis);
    assert.ok(Math.abs(axis.length() - 1) < 1e-9);
    assert.ok(Math.abs(axis.angleTo(new THREE.Vector3(0, 1, 0)) - H.lean) < 1e-9);
    assert.ok(axis.z > 0.1, "the lean is not outward");
    assert.ok(axis.x === 0, "the lean is sideways");
    // The rocket rests on the cradle, which stands above the deck.
    assert.ok(g.rest[1] > 0.2 && g.rest[2] > 0.5);
  }
});

test("every pad fits its footprint and height cap (a hangar's anchors may go down to -1.6)", () => {
  const all: [string, FeatureSpot][] = [
    ...IDS.map((id): [string, FeatureSpot] => [id, featureLayout(id).pad]),
    ...bays.map((s): [string, FeatureSpot] => ["hangar", s]),
  ];
  for (const [label, spot] of all) {
    const g = spot.kind === "pad" ? built(spot) : buildLaunchPad(spot, stubKit().kit);
    const ps = points(g);
    const floor = spot.kind === "pad" ? -1.6 : -0.4;
    assert.ok(
      Math.max(...ps.map((p) => Math.hypot(p.x, p.z))) <= spot.size + 0.02,
      `${label} radius`,
    );
    assert.ok(Math.max(...ps.map((p) => p.y)) <= spot.height + 0.02, `${label} height`);
    assert.ok(Math.min(...ps.map((p) => p.y)) >= floor - 1e-6, `${label} sinks`);
    assert.ok(spot.size >= padFootprint(spot.kind, spot.onSide) - 1e-6, `${label} footprint`);
  }
});

test("the standing surface is drawn at the geometry's top", () => {
  for (const id of IDS) {
    const spot = featureLayout(id).pad;
    const { kit } = stubKit();
    const geo = padGeometry(spot);
    const ps = points(buildLaunchPad(spot, kit));
    // The deck's flat steel plate (a vertex ring at its edge) lies at the top, to within its 0.012 thickness.
    const plate = ps.filter(
      (p) => Math.abs(p.y - geo.top) < 0.015 && Math.hypot(p.x, p.z) > geo.radius * 0.9,
    );
    assert.ok(plate.length >= 8, `${id}: no deck plate at ${geo.top}`);
  }
});

test("each asteroid's pad carries its tint and has its own look", () => {
  const { kit, kept } = stubKit();
  const sigs = new Set<number>();
  for (const id of IDS) {
    sigs.add(sigOf(buildLaunchPad(featureLayout(id).pad, kit, { tint: tintOf(id) })));
  }
  assert.equal(sigs.size, 7, "two pads share a silhouette");
  // One kit, many tints: each tint makes its own paint, so jobs' teal never reaches gym.
  const paints = new Set<number>();
  for (const m of kept) {
    if (m instanceof THREE.MeshStandardMaterial && m.emissiveIntensity === 0.22)
      paints.add(m.emissive.getHex());
  }
  for (const id of IDS) assert.ok(paints.has(new THREE.Color(tintOf(id)).getHex()), `${id} tint`);
});

test("every pad geometry and material is handed to the kit, and a lite build is lighter", () => {
  for (const spot of [featureLayout("library").pad, bays[0]!]) {
    const { kit, kept } = stubKit();
    const seat = spot.kind === "pad" ? seatOf(spot) : undefined;
    const g = buildLaunchPad(spot, kit, { seat });
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      assert.ok(kept.has(o.geometry), "geometry not kept");
      for (const m of [o.material].flat()) assert.ok(kept.has(m), "material not kept");
    });
    const full = sigOf(g);
    const lite = sigOf(buildLaunchPad(spot, stubKit().kit, { lite: true, seat }));
    assert.ok(lite < full, `lite ${lite} !< ${full}`);
  }
});

test("the hangar's activity is pooled and moves: the crane, cart, worker, work lights and beacon change with time, with no allocation", () => {
  const anim: ((t: number) => void)[] = [];
  const spot = bays[0]!;
  const g = buildLaunchPad(spot, stubKit().kit, { seat: seatOf(spot), anim });
  assert.ok(anim.length >= 5, `${anim.length} animations`);
  const snap = () => {
    const out: number[] = [];
    g.traverse((o) => out.push(o.position.x, o.position.y, o.position.z, o.rotation.y, o.scale.x));
    return out;
  };
  for (const f of anim) f(0);
  const a = snap();
  for (const f of anim) f(H.craneSec * 0.31);
  const b = snap();
  assert.ok(
    a.some((v, i) => Math.abs(v - b[i]!) > 0.05),
    "nothing moved",
  );
  // Inside the room, never beyond it: moving things stay between the walls and the mouth.
  for (const name of ["crane", "cart", "worker"]) {
    for (let t = 0; t < 40; t += 0.37) {
      for (const f of anim) f(t);
      const box = new THREE.Box3().setFromObject(g.getObjectByName(name)!);
      assert.ok(
        box.min.x >= -H.deckR && box.max.x <= H.deckR,
        `${name} x ${box.min.x}..${box.max.x}`,
      );
      assert.ok(
        box.max.z <= 0.15 && box.min.z >= -seatOf(spot).depth - 0.1,
        `${name} z ${box.min.z}..${box.max.z}`,
      );
      assert.ok(box.max.y <= H.mouthH + 0.05, `${name} y ${box.max.y}`);
    }
  }
});

test("the hangar is drawn before the rock's skin, with a depth-only mask over the mouth", () => {
  const g = built(bays[0]!);
  const deck = g.getObjectByName("deck") as THREE.Mesh;
  const mask = g.getObjectByName("mouth-mask") as THREE.Mesh;
  assert.ok(deck.renderOrder < 0 && mask.renderOrder < 0, "drawn after the rock");
  assert.equal((mask.material as THREE.MeshBasicMaterial).colorWrite, false);
  assert.ok(deck.renderOrder < mask.renderOrder, "the mask must follow the inside");
  g.getObjectByName("hangar-inside")!.traverse((o) =>
    assert.ok(o.renderOrder < 0 || o === o.parent, "inside part"),
  );
});

const axisAt = (x: number, z: number, y0: number, len: number, n = 7) =>
  Array.from({ length: n }, (_, k) => ({ x, z, y: y0 + (k / (n - 1)) * len }));
/** A rocket standing on the hangar's cradle: tail at the rest point, along the lean axis. */
const onCradle = (g: ReturnType<typeof padGeometry>, len: number, n = 7, push = 0) =>
  Array.from({ length: n }, (_, k) => {
    const s = (k / (n - 1)) * len + push;
    return {
      x: g.rest[0] + g.axis[0] * s,
      y: g.rest[1] + g.axis[1] * s,
      z: g.rest[2] + g.axis[2] * s,
    };
  });

test("a rocket standing on its pad is clear; sunk into the deck or a tower it is not", () => {
  for (const id of IDS) {
    const g = padGeometry(featureLayout(id).pad);
    const prof = profileOf(id);
    assert.equal(rocketHitsPad(g, axisAt(0, 0, g.top, 2.5), prof), null, `${id} standing`);
    assert.equal(rocketHitsPad(g, axisAt(0, 0, g.top - 0.3, 2.5), prof), "deck", `${id} sunk`);
    const t = g.towers[0]!;
    assert.equal(
      rocketHitsPad(g, axisAt(t.x, t.z, g.top + 0.2, 2.5), prof),
      "tower",
      `${id} tower`,
    );
  }
});

test("a rocket on the hangar's cradle is clear; sunk into the cradle, deck, mouth, tower, a chain or a strut it is not", () => {
  const spot = bays[0]!;
  const g = withSupports(padGeometry(spot), mail.pads[1]!.geom.supports);
  const prof = profileOf("ambient");
  assert.equal(rocketHitsPad(g, onCradle(g, 2.6), prof), null, "standing on the cradle");
  assert.equal(rocketHitsPad(g, onCradle(g, 2.6, 7, -0.3), prof), "cradle", "through the cradle");
  // Dragged back through the mouth.
  const back = onCradle(g, 2.6).map((p) => ({ ...p, z: p.z - 1.0 }));
  assert.ok(rocketHitsPad(g, back, prof) !== null, "back through the mouth");
  // Through the gantry tower, and a chain (a thin rocket, so only that part is hit).
  const thin = [0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15];
  const tower = g.towers[0]!;
  assert.equal(rocketHitsPad(g, axisAt(tower.x, tower.z, 0.5, 1.0), thin), "tower");
  const chain = g.supports.find((x) => x.kind === "chain")!;
  const mid = chain.a.map((v, k) => (v + chain.b[k]!) / 2) as [number, number, number];
  assert.equal(rocketHitsPad(g, axisAt(mid[0], mid[2], mid[1] - 0.5, 1.0), thin), "chain");
  // A strut hangs under the deck, so a rocket there is through the deck first.
  const strut = g.supports.find((x) => x.kind === "strut")!;
  const sm = strut.a.map((v, k) => (v + strut.b[k]!) / 2) as [number, number, number];
  assert.ok(rocketHitsPad(g, axisAt(sm[0], sm[2], sm[1] - 0.5, 1.0), thin) !== null);
});

test("the real outline matters: a rocket wide all along is stopped where a stepped one is not", () => {
  const g = padGeometry(featureLayout("jobs").pad);
  const t = g.towers[0]!;
  // A rocket standing just beyond the narrow body's reach from the tower, but within its wide tail.
  const d = t.r + profileOf("jobs")[0]! - 0.05;
  const stand = axisAt(t.x + d, t.z, g.top, 2.5);
  const wide = [0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7];
  assert.equal(rocketHitsPad(g, stand, wide), "tower");
  assert.equal(rocketHitsPad(g, stand, [0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05]), null);
});

test("a platform's deck counts the rocket's reach: fins over its edge below the deck top are hit, a slim rocket there is not", () => {
  const g = padGeometry(featureLayout("jobs").pad);
  // The axis is 0.3 beyond the deck's edge and the tail is just under the deck top.
  const edge = axisAt(g.radius + 0.3, 0, g.top - 0.1, 2.0);
  assert.equal(rocketHitsPad(g, edge, [0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7]), "deck");
  assert.equal(rocketHitsPad(g, edge, [0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05]), null);
  // The hangar's deck too: a wide rocket low over its rim, off the half circle.
  const h = padGeometry(bays[0]!);
  const rim = axisAt(H.deckR + 0.1, 0.3, -0.1, 2.0);
  assert.equal(rocketHitsPad(h, rim, [0.35, 0.35, 0.35, 0.35, 0.35, 0.35, 0.35]), "deck");
});

test("the tower stands clear of the rocket's reach and the deck holds the legs", () => {
  for (const id of IDS) {
    const g = padGeometry(featureLayout(id).pad);
    const reach = LOOK.traffic.paths.rocketRadius[id];
    for (const t of g.towers)
      assert.ok(Math.hypot(t.x, t.z) - t.r >= reach + 0.05, `${id} tower too near`);
    assert.ok(g.radius >= reach * 0.9 - 0.2, `${id} deck narrower than the rocket's legs`);
    assert.ok(g.top > 0.1, `${id} is not raised`);
  }
  // The hangar's cradle is high enough for the widest rocket's legs to clear the deck at the lean.
  const g = padGeometry(bays[0]!);
  const widest = LOOK.traffic.paths.rocketRadius.ambient;
  assert.ok(g.top >= widest * Math.sin(H.lean) + 0.05, "the leaning legs would touch the deck");
  assert.ok(Math.abs(g.towers[0]!.x) > widest + 0.2, "the hangar's tower is too near the rocket");
});

// ---------------------------------------------------------------- the visitor bays

const BAYED = IDS.filter((id) => id !== "mail");
const bayOf = (id: Id): FeatureSpot => (featureLayout(id) as { bay?: FeatureSpot }).bay!;
const BAY_KIT = ["deck", "portal", "hangar", "lit-walls", "glow", "cradle", "supports", "lights"];
const PO_ONLY = ["crane", "cart", "worker", "crates"];
const builtBay = (id: Id, opts: { lite?: boolean; anim?: ((t: number) => void)[] } = {}) => {
  const rock = padRock(id);
  const spot = bayOf(id);
  const seat = hangarSeat(
    rock.ground,
    az(spot),
    new THREE.Vector3(),
    new THREE.Quaternion(),
    BAY_SIZE,
  );
  return {
    seat,
    g: buildLaunchPad(spot, stubKit().kit, { tint: tintOf(id), seat, style: id, ...opts }),
  };
};

test("every asteroid but the Post Office has a visitor bay at pad 1, built to the shared kit with parts of its own", () => {
  const unique = new Set<string>();
  const sigs = new Set<number>();
  for (const id of BAYED) {
    assert.equal(padRock(id).pads.length, 2, `${id}: own pad and one bay`);
    assert.equal(padRock(id).pads[1]!.geom.kind, "hangar");
    assert.ok(isPadKind("visitorBay"));
    const { g } = builtBay(id);
    assert.equal(g.name, "visitor-bay");
    const parts = g.userData.parts as string[];
    for (const p of BAY_KIT) assert.ok(parts.includes(p), `${id} lacks ${p}`);
    for (const p of PO_ONLY) assert.ok(!parts.includes(p), `${id} copies the hangar's ${p}`);
    const own = parts.filter((p) => p.startsWith("bay-"));
    assert.ok(own.length >= 1, `${id} has no part of its own`);
    for (const p of own) {
      assert.ok(!unique.has(p), `${id}: ${p} is shared`);
      unique.add(p);
    }
    sigs.add(sigOf(g));
  }
  assert.equal(sigs.size, BAYED.length, "two bays share a silhouette");
  assert.equal(padRock("mail").pads.length, 3, "the Post Office keeps its pad and two hangars");
});

test("a bay is smaller than the Post Office hangar and stays empty (no rocket in it)", () => {
  const po = new THREE.Box3().setFromObject(built(bays[0]!));
  for (const id of BAYED) {
    const { g } = builtBay(id);
    const box = new THREE.Box3().setFromObject(g);
    assert.ok(box.max.x - box.min.x < po.max.x - po.min.x, `${id} width`);
    assert.ok(BAY_SIZE.mouthH < H.mouthH && BAY_SIZE.depth < H.depth, `${id} opening`);
    assert.equal(g.getObjectByName("rocket"), undefined);
  }
});

test("a bay's room is inside the real rock, its supports touch deck and rock", () => {
  for (const id of BAYED) {
    const rock = padRock(id);
    const pad = rock.pads[1]!;
    const { seat } = builtBay(id);
    const B = BAY_SIZE;
    const gapAt = (x: number, y: number, z: number) => {
      const p = new THREE.Vector3(x, y, z).applyQuaternion(pad.quat).add(pad.base);
      return (
        Math.hypot(p.x, p.z) - rock.ground.radius(Math.atan2(p.z, p.x) + (0.5 * Math.PI) / 180, p.y)
      );
    };
    const wi = B.deckR - B.frame;
    assert.ok(seat.depth - seat.back >= B.roomMin - 1e-9, `${id} room too short`);
    const miss: string[] = [];
    for (let z = -seat.back; z >= -seat.depth - 1e-9; z -= 0.1)
      for (const x of [-wi, 0, wi])
        for (const y of [0.02, B.mouthH - 0.02]) {
          if (gapAt(x, y, z) > -0.02) miss.push(`${x.toFixed(1)},${y.toFixed(2)},${z.toFixed(1)}`);
        }
    assert.equal(miss.length, 0, `${id}: ${miss.slice(0, 5).join(" | ")}`);
    for (const s of pad.geom.supports) {
      assert.ok(gapAt(...s.b) <= 0.05, `${id} ${s.kind} ends off the rock`);
    }
    assert.ok(pad.geom.supports.length >= 6, id);
  }
});

test("every bay holds every rocket (own styles and the ambient and data outline) on its cradle, and catches one sunk in it", () => {
  for (const id of BAYED) {
    const g = padRock(id).pads[1]!.geom;
    for (const who of [...IDS, "ambient"] as (Id | "ambient")[]) {
      assert.equal(rocketHitsPad(g, onCradle(g, 3.25), profileOf(who)), null, `${id} / ${who}`);
    }
    assert.equal(rocketHitsPad(g, onCradle(g, 3.25, 7, -0.3), profileOf("ambient")), "cradle");
    assert.ok(g.top >= LOOK.traffic.paths.rocketRadius.ambient * Math.sin(BAY_SIZE.lean) + 0.05);
    assert.ok(Math.abs(Math.atan2(g.axis[2], g.axis[1]) - BAY_SIZE.lean) < 1e-9);
  }
});

test("a bay fits its footprint and height cap, and carries its asteroid's tint, lighter when lite, animation pooled", () => {
  for (const id of BAYED) {
    const spot = bayOf(id);
    const anim: ((t: number) => void)[] = [];
    const { g } = builtBay(id, { anim });
    const ps = points(g);
    assert.ok(Math.max(...ps.map((p) => Math.hypot(p.x, p.z))) <= spot.size + 0.02, `${id} radius`);
    assert.ok(Math.max(...ps.map((p) => p.y)) <= spot.height + 0.02, `${id} height`);
    assert.ok(Math.min(...ps.map((p) => p.y)) >= -1.6 - 1e-6, `${id} sinks`);
    assert.ok(anim.length >= 1, `${id}: nothing animates`);
    assert.ok(sigOf(builtBay(id, { lite: true }).g) <= sigOf(g), `${id} lite`);
    const { kit, kept } = stubKit();
    const seat = builtBay(id).seat;
    const g2 = buildLaunchPad(spot, kit, { tint: tintOf(id), seat, style: id });
    g2.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      assert.ok(kept.has(o.geometry), "geometry not kept");
      for (const m of [o.material].flat()) assert.ok(kept.has(m), "material not kept");
    });
  }
});

test("every visitor bay has its own erector, built to the shared kit, raised only by its own asteroid's setting", () => {
  const styles = new Set<string>();
  for (const id of BAYED) {
    const anim: ((t: number) => void)[] = [];
    const { g } = builtBay(id, { anim });
    assert.ok((g.userData.parts as string[]).includes(`bay-erector-${id}`), `${id} has no erector`);
    const hinge = g.getObjectByName("bay-erector-hinge")!;
    assert.ok(hinge, `${id}: no boom hinge`);
    // The boom lies back along the deck (no turn) until its asteroid's erector is raised.
    const reach = (): number => {
      for (const f of anim) f(0);
      return hinge.rotation.x;
    };
    assert.equal(reach(), 0, `${id} starts down`);
    setErector(id, 1);
    assert.ok(reach() > 1.2, `${id} raised`);
    for (const other of BAYED) {
      if (other === id) continue;
      const a: ((t: number) => void)[] = [];
      const o = builtBay(other, { anim: a }).g.getObjectByName("bay-erector-hinge")!;
      for (const f of a) f(0);
      assert.equal(o.rotation.x, 0, `${other} moved with ${id}`);
    }
    setErector(id, 0);
    styles.add(JSON.stringify(LOOK.traffic.visitorBay.erector[id]));
  }
  assert.equal(styles.size, BAYED.length, "each asteroid styles its erector its own way");
});

test("a bay built with no asteroid style has no erector (it is never assumed to be an asteroid's)", () => {
  const rock = padRock("jobs");
  const spot = bayOf("jobs");
  const seat = hangarSeat(
    rock.ground,
    az(spot),
    new THREE.Vector3(),
    new THREE.Quaternion(),
    BAY_SIZE,
  );
  const g = buildLaunchPad(spot, stubKit().kit, { tint: tintOf("jobs"), seat });
  assert.ok(!(g.userData.parts as string[]).some((p) => p.startsWith("bay-erector")));
});
