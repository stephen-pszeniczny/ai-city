// Tests for the skills web's pure logic: scene, seeded layout, hover lighting, camera
// fit and the level-up marker. All data here is invented. Run: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Color } from "three";

import type { WebGraph, WebLink, WebNode } from "../src/api.ts";
import { CATEGORY_SHORT, linkColour, orbColour } from "../src/career/web/colours.ts";
import { buildScene, type Scene } from "../src/career/web/graph.ts";
import { dimTarget, labelOpacity, linkAlpha } from "../src/career/web/hover.ts";
import { fitDistance } from "../src/career/web/fit.ts";
import { layout, random, seedFrom } from "../src/career/web/layout.ts";
import { seenKey, swellDue } from "../src/career/web/seen.ts";

// --- made-up graphs ----------------------------------------------------------------------

const CATEGORY_SIZES = [8, 5, 6, 4, 4, 4, 3]; // 34
const COMPETENCY_IDS = CATEGORY_SIZES.flatMap((n, c) =>
  Array.from({ length: n }, (_, k) => ({ id: `c${c + 1}.${k + 1}`, category: c + 1 })),
);

const overviewNode: WebNode = { id: "o", kind: "overview" };
const hubs: WebNode[] = CATEGORY_SIZES.map((_, c) => ({
  id: `h${c + 1}`,
  kind: "hub",
  category: c + 1,
  name: `Long category name ${c + 1}`,
}));

function competency(
  id: string,
  category: number,
  status: "ready" | "draft" | "none" = "none",
  next = false,
): WebNode {
  return {
    id,
    kind: "competency",
    category,
    name: `Competency ${id}`,
    short: `Short ${id}`,
    status,
    next,
  };
}

function skill(id: number, category: number, level: number): WebNode {
  return {
    id: `s${id}`,
    kind: "skill",
    category,
    name: `Skill ${id}`,
    level,
    grew: false,
    new: false,
    evidence: 0,
    fresh: 0,
    supports: 0,
    top_rec: null,
  };
}

function evidence(
  id: string,
  anchor: string,
  month: string | null,
  fresh = false,
  kind: "bullet" | "example" | "course" | "task" = "bullet",
): WebNode {
  return { id, kind: "evidence", evidence: kind, month, fresh, anchor };
}

const link = (a: string, b: string, strength: number): WebLink => ({ a, b, strength });

function graph(
  skills: WebNode[] = [],
  evidenceNodes: WebNode[] = [],
  extra: WebLink[] = [],
  latest: string | null = null,
  competencies: Record<string, WebNode> = {},
): WebGraph {
  const comps = COMPETENCY_IDS.map((c) => competencies[c.id] ?? competency(c.id, c.category));
  return {
    latest_month: latest,
    nodes: [overviewNode, ...hubs, ...comps, ...skills, ...evidenceNodes],
    links: [
      ...hubs.map((h) => link("o", h.id, 0)),
      ...COMPETENCY_IDS.map((c) => link(c.id, `h${c.category}`, 0.9)),
      ...skills.map((s) => link(s.id, `h${(s as { category: number }).category}`, 0.35)),
      ...extra,
      ...evidenceNodes.map((e) => link(e.id, (e as { anchor: string }).anchor, 0.8)),
    ],
    next: null,
    stats: { ready: 0, total: 34, grew: 0, skills: skills.length },
  };
}

/** About a year of invented use: 27 skills, six pieces of evidence each. */
function busyGraph(): WebGraph {
  const skills = Array.from({ length: 27 }, (_, i) => skill(i + 1, (i % 7) + 1, (i % 5) + 1));
  const months = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
  const ev = skills.flatMap((s, i) =>
    months.map((m, k) => evidence(`b${i * 6 + k}-${i + 1}`, s.id, m, m === "2026-10")),
  );
  const supports = skills.map((s, i) => link(s.id, `c${(i % 7) + 1}.1`, 0.6));
  return graph(skills, ev, supports, "2026-10");
}

const at = (s: Scene, id: string) => {
  const i = s.nodes.findIndex((n) => n.id === id);
  assert.ok(i >= 0, `no node ${id}`);
  return i;
};
const node = (s: Scene, id: string) => s.nodes[at(s, id)]!;
const linkAt = (s: Scene, a: string, b: string) => {
  const i = s.links.findIndex((l) => l.a === at(s, a) && l.b === at(s, b));
  assert.ok(i >= 0, `no link ${a} ${b}`);
  return i;
};
const near = (got: number, want: number) =>
  assert.ok(Math.abs(got - want) < 1e-9, `${got} is not ${want}`);
/** three's own colour maths, which is what the approved mockup drew with. */
const mockupColour = (hex: string, toWhite: number, times = 1) => {
  const c = new Color(hex).lerp(new Color("#ffffff"), toWhite).multiplyScalar(times);
  return [c.r, c.g, c.b];
};
const sameColour = (got: readonly number[], want: number[]) =>
  want.forEach((v, k) => near(got[k]!, v));

// --- scene -------------------------------------------------------------------------------

test("an empty graph still builds 42 frame nodes and no evidence", () => {
  const s = buildScene(graph());
  assert.equal(s.nodes.length, 42);
  assert.equal(s.nodes.filter((n) => n.kind === "evidence").length, 0);
  assert.equal(s.links.length, 41);
  assert.equal(node(s, "o").category, -1);
  assert.equal(node(s, "o").size, 22);
  assert.equal(node(s, "o").shade, 0);
  assert.equal(node(s, "h3").size, 26);
  assert.equal(node(s, "h3").shade, 0);
});

test("skill size grows strongly with level", () => {
  const s = buildScene(graph([skill(1, 1, 1), skill(2, 1, 5)]));
  assert.equal(node(s, "s1").size, 10);
  assert.equal(node(s, "s2").size, 34);
  assert.equal(node(s, "s2").shade, 2);
});

test("only a ready competency is lit: a draft draws like one still to do", () => {
  const s = buildScene(
    graph([], [], [], null, {
      "c1.1": competency("c1.1", 1, "ready"),
      "c1.2": competency("c1.2", 1, "draft"),
      "c1.4": competency("c1.4", 1, "draft", true),
    }),
  );
  assert.deepEqual([node(s, "c1.1").size, node(s, "c1.1").shade], [7, 1]);
  sameColour(node(s, "c1.1").colour, mockupColour("#2fa8ff", 0.22));
  for (const id of ["c1.2", "c1.3"]) {
    assert.deepEqual([node(s, id).size, node(s, id).shade], [5.5, 1.5]);
    sameColour(node(s, id).colour, mockupColour("#5a6376", 0));
  }
  const draft = node(s, "c1.2").src;
  assert.equal(draft.kind === "competency" && draft.status, "draft");
  assert.deepEqual([node(s, "c1.4").size, node(s, "c1.4").shade], [16, 1.8]);
  sameColour(node(s, "c1.4").colour, [1, 1, 1]);
});

test("colours are the mockup's, in three's linear space", () => {
  sameColour(orbColour(1), mockupColour("#2fa8ff", 0.22));
  sameColour(linkColour(7), mockupColour("#e23cf2", 0.25));
  sameColour(orbColour(-1), [1, 1, 1]);
  sameColour(linkColour(-1), [1, 1, 1]);
  near(Number(orbColour(1)[0].toFixed(6)), 0.242172);
});

test("evidence takes its anchor's category, even from a grey competency", () => {
  const s = buildScene(
    graph(
      [skill(1, 3, 2)],
      [
        evidence("b1-1", "s1", "2026-10", true),
        evidence("e1", "c5.2", "2026-09", false, "example"),
      ],
      [],
      "2026-10",
    ),
  );
  assert.deepEqual(
    [node(s, "b1-1").category, node(s, "b1-1").size, node(s, "b1-1").shade],
    [3, 2.6, 3],
  );
  assert.deepEqual([node(s, "e1").category, node(s, "e1").size], [5, 3.6]);
  sameColour(node(s, "b1-1").colour, mockupColour("#ffc21a", 0.45, 1.15));
  sameColour(node(s, "e1").colour, mockupColour("#ff5a3c", 0.45, 0.75));
});

test("only the Overview, hubs, skills and Next carry a label", () => {
  const s = buildScene(
    graph([skill(1, 1, 2)], [evidence("b1-1", "s1", "2026-10")], [], "2026-10", {
      "c3.2": competency("c3.2", 3, "none", true),
    }),
  );
  assert.equal(node(s, "o").label, "Overview");
  assert.equal(node(s, "h3").label, CATEGORY_SHORT[3]);
  assert.equal(node(s, "h3").label, "Project & financial mgmt");
  assert.equal(node(s, "s1").label, "Skill 1");
  assert.equal(node(s, "c3.2").label, "Next · Short c3.2");
  assert.equal(node(s, "c3.1").label, null);
  assert.equal(node(s, "b1-1").label, null);
});

test("links are indexes; anything pointing at a missing node is left out", () => {
  const s = buildScene(
    graph([skill(1, 1, 2)], [evidence("b9-9", "s9", "2026-10")], [link("s1", "c9.9", 0.5)]),
  );
  assert.equal(s.nodes.length, 43);
  assert.equal(s.links.length, 42);
  assert.ok(s.links.every((l) => s.nodes[l.a] && s.nodes[l.b]));
  assert.ok(s.adj[at(s, "s1")]!.includes(at(s, "h1")));
  assert.ok(s.adj[at(s, "h1")]!.includes(at(s, "s1")));
});

// --- build-in ----------------------------------------------------------------------------

const between = (v: number, low: number, high: number) =>
  assert.ok(v >= low && v <= high, `${v} is outside ${low} to ${high}`);

test("the frame builds first, then skills", () => {
  const s = buildScene(busyGraph());
  for (const n of s.nodes) {
    if (n.kind === "skill") between(n.born, 0.3, 0.6);
    else if (n.kind !== "evidence") between(n.born, 0, 0.25);
  }
});

test("older evidence builds in before the latest month's", () => {
  // 2026-09 was logged late, so it is the latest although 2026-10 sorts after it.
  const s = buildScene(
    graph(
      [skill(1, 1, 2)],
      [
        evidence("b1-1", "s1", "2026-08"),
        evidence("b2-1", "s1", "2026-09", true),
        evidence("b3-1", "s1", "2026-10"),
        evidence("r1", "s1", null, true, "course"),
        evidence("r2", "s1", null, false, "task"),
      ],
      [],
      "2026-09",
    ),
  );
  const rank = (id: string, r: number) => between(node(s, id).born, 0.6 + r * 0.22, 0.8 + r * 0.22);
  rank("b1-1", 0);
  rank("b3-1", 1);
  rank("b2-1", 2);
  rank("r1", 2);
  rank("r2", 0);
});

test("with no finished month, evidence still builds in", () => {
  const s = buildScene(graph([skill(1, 1, 2)], [evidence("r1", "s1", null, false, "task")]));
  between(node(s, "r1").born, 0.6, 0.8);
});

test("years of logs still finish building in about 3 s, older first", () => {
  const months = Array.from(
    { length: 30 },
    (_, i) => `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`,
  );
  const s = buildScene(
    graph(
      [skill(1, 1, 2)],
      months.map((m, i) => evidence(`b${i}-1`, "s1", m)),
      [],
      months[29]!,
    ),
  );
  const born = months.map((_, i) => node(s, `b${i}-1`).born);
  born.forEach((b, i) => {
    between(b, 0.6, 2.12);
    if (i > 0) assert.ok(b > born[i - 1]!, `month ${i} builds before the one before it`);
  });
});

test("the build-in timing is the same on every open", () => {
  assert.deepEqual(
    buildScene(busyGraph()).nodes.map((n) => n.born),
    buildScene(busyGraph()).nodes.map((n) => n.born),
  );
});

// --- layout ------------------------------------------------------------------------------

test("the random numbers are the mockup's Park-Miller generator", () => {
  const rnd = random(7);
  near(rnd(), (7 * 16807) / 2147483647);
  near(rnd(), ((7 * 16807 * 16807) % 2147483647) / 2147483647);
  const zero = random(0); // 0 would stay 0 forever
  assert.ok(zero() > 0 && zero() > 0);
});

test("the seed comes from the node ids, whatever their order", () => {
  const g = busyGraph();
  const seed = seedFrom(g);
  assert.ok(Number.isInteger(seed) && seed >= 1 && seed <= 2147483646);
  assert.equal(seedFrom({ ...g, nodes: [...g.nodes].reverse() }), seed);
  assert.notEqual(seedFrom(graph()), seed);
});

test("layout is the same for the same data", () => {
  const g = busyGraph();
  assert.deepEqual(
    layout(buildScene(g), seedFrom(g)),
    layout(buildScene(busyGraph()), seedFrom(g)),
  );
});

test("layout keeps Overview at the origin and never explodes", () => {
  for (const g of [graph(), busyGraph()]) {
    const s = buildScene(g);
    const p = layout(s, 7);
    assert.equal(p.length, s.nodes.length * 3);
    assert.deepEqual([p[0], p[1], p[2]], [0, 0, 0]);
    assert.ok(p.every((v) => Number.isFinite(v) && Math.abs(v) < 2000));
  }
});

const distance = (p: Float32Array, i: number, x: number, y: number, z: number) =>
  Math.hypot(p[i * 3]! - x, p[i * 3 + 1]! - y, p[i * 3 + 2]! - z);

test("evidence sits close to its anchor", () => {
  const g = busyGraph();
  const s = buildScene(g);
  const p = layout(s, seedFrom(g));
  const gaps = s.nodes.flatMap((n, i) => {
    if (n.src.kind !== "evidence") return [];
    const a = at(s, n.src.anchor);
    return [distance(p, i, p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!)];
  });
  assert.ok(gaps.reduce((x, y) => x + y, 0) / gaps.length < 40);
});

test("each hub settles near its own place on the tilted ring", () => {
  const s = buildScene(graph());
  const p = layout(s, 7);
  const ring = Array.from({ length: 7 }, (_, k) => {
    const a = (k / 7) * Math.PI * 2;
    return [Math.cos(a) * 190, Math.sin(a * 2) * 26, Math.sin(a) * 190] as const;
  });
  ring.forEach((_, k) => {
    const gaps = ring.map(([x, y, z]) => distance(p, at(s, `h${k + 1}`), x, y, z));
    assert.equal(gaps.indexOf(Math.min(...gaps)), k, `h${k + 1}`);
  });
});

// --- hover -------------------------------------------------------------------------------

/** s1 (category 1) also supports c2.1; s2 is in 1, s3 in 2 and linked to s1, s4 in 6. */
function hoverScene() {
  return buildScene(
    graph(
      [skill(1, 1, 3), skill(2, 1, 2), skill(3, 2, 2), skill(4, 6, 2)],
      [
        evidence("b1-1", "s1", "2026-10"),
        evidence("b2-2", "s2", "2026-10"),
        evidence("b3-3", "s3", "2026-10"),
      ],
      [link("s1", "c2.1", 0.4), link("s1", "s3", 0.5), link("s2", "c2.2", 0.6)],
      "2026-10",
    ),
  );
}

test("crossOf holds what each category reaches in other categories", () => {
  const s = hoverScene();
  assert.deepEqual([...s.crossOf[1]!].sort(), [at(s, "c2.1"), at(s, "c2.2"), at(s, "s3")].sort());
  assert.deepEqual([...s.crossOf[2]!].sort(), [at(s, "s1"), at(s, "s2")].sort());
  assert.equal(s.crossOf[6]!.size, 0);
});

test("nothing lit: every orb at 40 %", () => {
  const s = hoverScene();
  s.nodes.forEach((_, i) => assert.equal(dimTarget(s, i, -1), 0.4));
});

test("hovering a skill: neighbours full, own category half, cross-category 0.38, rest 0.03", () => {
  const s = hoverScene();
  const lit = at(s, "s1");
  const dim = (id: string) => dimTarget(s, at(s, id), lit);
  for (const id of ["s1", "h1", "c2.1", "s3", "b1-1"]) assert.equal(dim(id), 0.95, id);
  for (const id of ["s2", "c1.1"]) assert.equal(dim(id), 0.55, id);
  assert.equal(dim("b2-2"), 0.22);
  assert.equal(dim("c2.2"), 0.38);
  for (const id of ["b3-3", "s4", "h2", "h6", "o"]) assert.equal(dim(id), 0.03, id);
});

test("hovering the Overview lights its hubs and fades the rest", () => {
  const s = hoverScene();
  const lit = at(s, "o");
  assert.equal(dimTarget(s, at(s, "h4"), lit), 0.95);
  assert.equal(dimTarget(s, at(s, "s4"), lit), 0.03);
  assert.equal(linkAlpha(s, linkAt(s, "s4", "h6"), lit), 0.008);
});

test("link brightness: by strength when idle, by relation when lit", () => {
  const s = hoverScene();
  near(linkAlpha(s, linkAt(s, "s2", "c2.2"), -1), 0.16);
  near(linkAlpha(s, linkAt(s, "b1-1", "s1"), -1), 0.15);
  near(linkAlpha(s, linkAt(s, "o", "h1"), -1), 0.1);
  const lit = at(s, "s1");
  const alpha = (a: string, b: string) => linkAlpha(s, linkAt(s, a, b), lit);
  assert.equal(alpha("s1", "s3"), 0.6);
  assert.equal(alpha("b1-1", "s1"), 0.6);
  assert.equal(alpha("s2", "c2.2"), 0.32);
  assert.equal(alpha("s2", "h1"), 0.16);
  assert.equal(alpha("b2-2", "s2"), 0.05);
  assert.equal(alpha("b3-3", "s3"), 0.008);
  assert.equal(alpha("s4", "h6"), 0.008);
  assert.equal(alpha("o", "h1"), 0.008);
});

test("hub labels always show; other labels only when lit", () => {
  const s = hoverScene();
  const label = (id: string, lit: number) => labelOpacity(s, at(s, id), lit);
  for (const id of ["o", "h1", "h6"]) assert.equal(label(id, -1), 0.9, id);
  assert.equal(label("s1", -1), 0);
  const lit = at(s, "s1");
  assert.equal(label("h1", lit), 1);
  assert.equal(label("h2", lit), 0.45);
  assert.equal(label("o", lit), 0.45);
  assert.equal(label("s1", lit), 1);
  assert.equal(label("s3", lit), 1);
  assert.equal(label("s2", lit), 0.75);
  assert.equal(label("s4", lit), 0);
  assert.equal(label("c1.1", lit), 0, "no label of its own to show");
});

// --- camera and swell ---------------------------------------------------------------------

/** `count` points, each this far from the centre, along the x axis. */
const spread = (count: number, r: number) => Array.from({ length: count }, () => [r, 0, 0]).flat();

// The mockup's camera is about 591 from the centre. Its web is a flat disc, so fitting a
// sphere round every orb would open it much smaller: the fit goes by where 90 % of the
// orbs reach, and lets that sphere overfill the view's height a little.
test("fitDistance frames 90 % of the orbs, as close as the mockup", () => {
  const p = new Float32Array(spread(10, 200));
  const half = (21 * Math.PI) / 180;
  const want = (tanHalf: number) => 200 / Math.sin(Math.atan(1.14 * tanHalf));
  near(fitDistance(p, 42, 1.6), want(Math.tan(half))); // wide: height is smaller
  near(fitDistance(p, 42, 0.8), want(Math.tan(half) * 0.8)); // tall: width is smaller
});

test("a few far-flung orbs don't push the camera back", () => {
  const tight = fitDistance(new Float32Array(spread(90, 200)), 42, 1.6);
  const p = new Float32Array([...spread(10, 900), ...spread(90, 200)]);
  assert.equal(fitDistance(p, 42, 1.6), tight);
  const more = new Float32Array([...spread(11, 300), ...spread(89, 200)]);
  assert.ok(fitDistance(more, 42, 1.6) > tight, "past a tenth, they count");
});

test("the empty frame opens near the mockup's distance", () => {
  const g = graph();
  between(fitDistance(layout(buildScene(g), seedFrom(g)), 42, 1.6), 550, 650);
});

test("fitDistance stays within the zoom limits", () => {
  const point = (r: number) => new Float32Array([r, 0, 0]);
  assert.equal(fitDistance(new Float32Array(0), 42, 1.5), 120);
  assert.equal(fitDistance(point(1), 42, 1.5), 120);
  assert.equal(fitDistance(point(5000), 42, 1.5), 1100);
  for (const aspect of [0, NaN, Infinity]) {
    between(fitDistance(point(200), 42, aspect), 120, 1100);
  }
});

test("swell plays once per log month", () => {
  assert.equal(swellDue("2026-10", null), true);
  assert.equal(swellDue("2026-10", "2026-09"), true);
  assert.equal(swellDue("2026-10", "2026-10"), false);
  assert.equal(swellDue(null, null), false);
  assert.equal(swellDue(null, "2026-10"), false);
});

test("each mode remembers its own swell", () => {
  assert.equal(seenKey("personal"), "aicity.flight.webSeen.personal");
  assert.equal(seenKey("sample"), "aicity.flight.webSeen.sample");
});

const meanAndSd = (values: number[]) => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
  return { mean, sd };
};

test("the web looks grown, not drawn: evidence spikes vary in length", () => {
  const g = busyGraph();
  const s = buildScene(g);
  const p = layout(s, seedFrom(g));
  const gaps = s.nodes.flatMap((n, i) => {
    if (n.src.kind !== "evidence") return [];
    const a = at(s, n.src.anchor);
    return [distance(p, i, p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!)];
  });
  const { mean, sd } = meanAndSd(gaps);
  assert.ok(sd / mean > 0.3, `spike lengths too even: ${(sd / mean).toFixed(2)}`);
});

test("the web looks grown, not drawn: hubs sit at uneven distances and heights", () => {
  const g = busyGraph();
  const s = buildScene(g);
  const p = layout(s, seedFrom(g));
  const hubs = s.nodes.flatMap((n, i) => (n.kind === "hub" ? [i] : []));
  const radii = hubs.map((i) => Math.hypot(p[i * 3]!, p[i * 3 + 2]!));
  const heights = hubs.map((i) => p[i * 3 + 1]!);
  assert.ok(meanAndSd(radii).sd > 12, `hub distances too even: ${meanAndSd(radii).sd.toFixed(1)}`);
  assert.ok(
    meanAndSd(heights).sd > 25,
    `hub heights too even: ${meanAndSd(heights).sd.toFixed(1)}`,
  );
});
