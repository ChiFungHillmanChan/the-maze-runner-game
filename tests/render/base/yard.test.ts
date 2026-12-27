import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BASE_PROPS, BEDROLL_ANCHOR, SHELTER, footprint, type BaseKind, type BaseProp } from '../../../src/core/baseLayout';
import { PLACE_SLOTS, placeSpot } from '../../../src/people/places';
import { jitter as baseJitter } from '../../../src/render/base';
import { OAK } from '../../../src/render/base/materials';
import { SLOTS, Solid, frameOf, type Slot } from '../../../src/render/base/solid';
import { YARD_KINDS, addBedroll, addSeats, addYardThing, boardSheet, jitter, penGate } from '../../../src/render/base/yard';
import { SEAT } from '../../../src/render/characters';

// The yard's things (Task 7): the pen, the campfire ring, the board, the woodpile, the herb bed, the field frames, the
// hatch's static parts, the seats and the bedroll, built with the solid kit into the wood, stone and plaster slots.

const mats = Object.fromEntries(SLOTS.map((s) => [s, new THREE.MeshBasicMaterial() as THREE.Material])) as unknown as Record<Slot, THREE.Material>;
const HEAD = 2;
const one = (kind: BaseKind): BaseProp => BASE_PROPS.find((p) => p.kind === kind)!;
const isYard = (p: BaseProp): boolean => (YARD_KINDS as readonly string[]).includes(p.kind);

const thing = (p: BaseProp): Solid => {
  const s = new Solid();
  addYardThing(s, p);
  return s;
};
const meshOf = (s: Solid, slot: Slot): THREE.Mesh | undefined => s.meshes(mats).find((m) => m.name === `base:${slot}`);
const verts = (m: THREE.Mesh | undefined): THREE.Vector3[] => {
  if (!m) return [];
  const p = m.geometry.getAttribute('position');
  return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
};
const allVerts = (s: Solid): THREE.Vector3[] => s.meshes(mats).flatMap((m) => verts(m));
const colours = (m: THREE.Mesh | undefined): THREE.Color[] => {
  if (!m) return [];
  const c = m.geometry.getAttribute('color');
  return Array.from({ length: c.count }, (_, i) => new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)));
};

describe('the yard things', () => {
  test('the yard kinds: the six of the brief, and the hatch the rulings add (P2)', () => {
    expect([...YARD_KINDS].sort()).toEqual(['board', 'cage', 'campfire', 'field', 'herbBed', 'pen', 'woodpile']);
    for (const k of YARD_KINDS) expect(BASE_PROPS.some((p) => p.kind === k), k).toBe(true);
  });

  test('a kind that is not the yard\'s is refused, so a house is never half drawn', () => {
    expect(() => addYardThing(new Solid(), one('hut'))).toThrow(/hut/);
  });

  test('below head height every solid yard prop is drawn on its footprint: nothing pokes out unsolid, and each side is reached', () => {
    for (const p of BASE_PROPS.filter((q) => isYard(q) && q.solid)) {
      const b = footprint(p), low = allVerts(thing(p)).filter((v) => v.y < HEAD);
      expect(low.length, p.id).toBeGreaterThan(0);
      const xs = low.map((v) => v.x), zs = low.map((v) => v.z);
      expect(Math.min(...xs), p.id).toBeGreaterThanOrEqual(b.minX - 0.12);
      expect(Math.max(...xs), p.id).toBeLessThanOrEqual(b.maxX + 0.12);
      expect(Math.min(...zs), p.id).toBeGreaterThanOrEqual(b.minZ - 0.12);
      expect(Math.max(...zs), p.id).toBeLessThanOrEqual(b.maxZ + 0.12);
      expect(Math.min(...xs), p.id).toBeLessThanOrEqual(b.minX + 0.3);
      expect(Math.max(...xs), p.id).toBeGreaterThanOrEqual(b.maxX - 0.3);
      expect(Math.min(...zs), p.id).toBeLessThanOrEqual(b.minZ + 0.3);
      expect(Math.max(...zs), p.id).toBeGreaterThanOrEqual(b.maxZ - 0.3);
    }
  });

  test('the walkable ones (fields, the herb bed) stay inside their plot, and nothing of the yard sinks below the ground', () => {
    for (const p of BASE_PROPS.filter((q) => isYard(q) && !q.solid)) {
      const b = footprint(p);
      for (const v of allVerts(thing(p))) {
        expect(v.x >= b.minX - 0.01 && v.x <= b.maxX + 0.01 && v.z >= b.minZ - 0.01 && v.z <= b.maxZ + 0.01, p.id).toBe(true);
      }
    }
    for (const p of BASE_PROPS.filter(isYard)) for (const v of allVerts(thing(p))) expect(v.y, p.id).toBeGreaterThanOrEqual(-0.011);
  });

  test("the pen's gate, in the middle of its front, is braced corner to corner", () => {
    // The gate is a breakable piece's (render/breakables): penGate, on a Solid of its own in the pen's frame.
    const pen = one('pen'), inv = frameOf(pen).invert(), gate = new Solid();
    gate.at(frameOf(pen));
    penGate(gate, pen);
    const wood = meshOf(gate, 'wood')!;
    const pos = wood.geometry.getAttribute('position'), nor = wood.geometry.getAttribute('normal');
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    // In the pen's frame (x along its front, +z out of it): a face that slopes is the brace's, as every post, rail and slat is square.
    const sloped: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(inv);
      n.fromBufferAttribute(nor, i).transformDirection(inv);
      if (Math.abs(n.x) > 0.1 && Math.abs(n.y) > 0.1 && Math.abs(p.z - (pen.d / 2 - 0.07)) < 0.2) sloped.push(p.clone());
    }
    expect(sloped.length).toBeGreaterThan(0);
    const xs = sloped.map((v) => v.x), ys = sloped.map((v) => v.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(2.2); // across the gate
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.6); // from the bottom rail to the top one
    expect(Math.abs((Math.max(...xs) + Math.min(...xs)) / 2)).toBeLessThan(0.2); // in the middle of the front
  });

  test('the pen has no post in the middle of its gate, and posts stand every 2 m or less along the rest', () => {
    const pen = one('pen'), inv = frameOf(pen).invert(), wood = meshOf(thing(pen), 'wood')!;
    // A post: a vertex 1.2 m up (its top) in the front row, or 1.3 m for the gate's two; read the tops' x in the pen's frame.
    // (The gate leaf is a breakable piece's, render/breakables, so the composed pen has only the gate's posts.)
    const tops = new Set<number>(), p = new THREE.Vector3();
    for (const v of verts(wood)) {
      p.copy(v).applyMatrix4(inv);
      if ((Math.abs(p.y - 1.2) < 1e-6 || Math.abs(p.y - 1.3) < 1e-6) && Math.abs(p.z - (pen.d / 2 - 0.07)) < 0.08) tops.add(Math.round(p.x * 10) / 10);
    }
    const xs = [...tops].sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThan(4);
    for (const x of xs) expect(Math.abs(x), `post at ${x}`).toBeGreaterThanOrEqual(1.1); // the gate is 2.4 m, its posts at ±1.2 (a post's face reaches 1.13)
    expect(xs.some((x) => Math.abs(x + 1.2) < 0.15) && xs.some((x) => Math.abs(x - 1.2) < 0.15)).toBe(true);
    for (let i = 1; i < xs.length; i++) if (xs[i - 1] < -1.3 || xs[i] > 1.3) expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(2.3);
  });

  test('a seat under every campfire slot, its flat top SEAT.height up and SEAT.behind back, across their back', () => {
    const s = new Solid();
    addSeats(s);
    const v = allVerts(s), n = PLACE_SLOTS.campfire;
    expect(n).toBeGreaterThan(0);
    const centres = Array.from({ length: n }, (_, i) => {
      const sp = placeSpot('campfire', i);
      return { sp, fx: Math.sin(sp.yaw), fz: -Math.cos(sp.yaw), x: sp.x - Math.sin(sp.yaw) * SEAT.behind, z: sp.z + Math.cos(sp.yaw) * SEAT.behind };
    });
    const by = centres.map(() => [] as THREE.Vector3[]);
    for (const p of v) {
      let best = 0, d = Infinity;
      centres.forEach((c, i) => { const e = Math.hypot(p.x - c.x, p.z - c.z); if (e < d) { d = e; best = i; } });
      by[best].push(p);
    }
    centres.forEach((c, i) => {
      const mine = by[i];
      expect(mine.length, `slot ${i}`).toBeGreaterThan(0);
      // Its top is at SEAT.height there, flat, and not above it.
      expect(Math.max(...mine.map((q) => q.y)), `slot ${i}`).toBeCloseTo(SEAT.height, 6);
      const top = mine.filter((q) => q.y > SEAT.height - 1e-6);
      expect(top.length, `slot ${i}`).toBeGreaterThanOrEqual(4); // a face, not an edge or a point
      // Across their back: its length lies across their facing, covers 0.2 m either side of the middle of their back.
      const across = mine.map((q) => (q.x - c.x) * c.fz * -1 + (q.z - c.z) * c.fx), along = mine.map((q) => (q.x - c.x) * c.fx + (q.z - c.z) * c.fz);
      expect(Math.min(...across), `slot ${i}`).toBeLessThan(-0.3);
      expect(Math.max(...across), `slot ${i}`).toBeGreaterThan(0.3);
      expect(Math.max(...along.map(Math.abs)), `slot ${i}`).toBeLessThan(0.2);
    });
  });

  test('the seat logs\' top equals SEAT.height as the import has it, and the logs follow it when it moves', async () => {
    const top = (s: Solid): number => Math.max(...allVerts(s).map((p) => p.y));
    const s = new Solid();
    addSeats(s);
    expect(top(s)).toBeCloseTo(SEAT.height, 6);
    // The story session's re-bake moves SEAT; stand it at each value and rebuild, as a merge would.
    for (const [height, behind] of [[0.22, 0.22], [0.251, 0.255]] as const) {
      vi.resetModules();
      vi.doMock('../../../src/render/characters', () => ({ SEAT: { height, behind } }));
      const moved = await import('../../../src/render/base/yard');
      const m = new Solid();
      moved.addSeats(m);
      expect(top(m), `height ${height}`).toBeCloseTo(height, 6);
      // Grounded at any SEAT: the logs' bottoms sink a centimetre, never float.
      const low = Math.min(...allVerts(m).map((p) => p.y));
      expect(low, `height ${height}`).toBeGreaterThanOrEqual(-0.03);
      expect(low, `height ${height}`).toBeLessThanOrEqual(0.001); // the controller's bound is 0.02; a 1 cm float (the old 0.13 m log at 0.251) must fail too
      // Every log's middle is SEAT.behind back from its sitter's feet: the mean of a log's vertices is its middle.
      const spots = Array.from({ length: PLACE_SLOTS.campfire }, (_, i) => placeSpot('campfire', i));
      const want = spots.map((sp) => new THREE.Vector2(sp.x - Math.sin(sp.yaw) * behind, sp.z + Math.cos(sp.yaw) * behind));
      const sum = want.map(() => new THREE.Vector3());
      for (const p of allVerts(m)) {
        let best = 0, d = Infinity;
        want.forEach((c, i) => { const e = Math.hypot(p.x - c.x, p.z - c.y); if (e < d) { d = e; best = i; } });
        sum[best].add(new THREE.Vector3(p.x, 0, p.z)).setY(sum[best].y + 1);
      }
      want.forEach((c, i) => expect(Math.hypot(sum[i].x / sum[i].y - c.x, sum[i].z / sum[i].y - c.y), `slot ${i}`).toBeLessThan(0.02));
      vi.doUnmock('../../../src/render/characters');
    }
    vi.resetModules();
  });

  afterEach(() => { vi.doUnmock('../../../src/render/characters'); });

  test('the bedroll lies by its anchor inside the shelter, ankle high, in the plaster slot', () => {
    const s = new Solid();
    addBedroll(s);
    expect(s.meshes(mats).map((m) => m.name)).toEqual(['base:plaster']);
    const v = allVerts(s), b = footprint(SHELTER), box = new THREE.Box3().setFromPoints(v);
    expect(box.distanceToPoint(new THREE.Vector3(BEDROLL_ANCHOR.x, box.min.y, BEDROLL_ANCHOR.z))).toBeLessThan(0.3);
    expect(box.min.x).toBeGreaterThan(b.minX);
    expect(box.max.x).toBeLessThan(b.maxX);
    expect(box.min.z).toBeGreaterThan(b.minZ);
    expect(box.max.z).toBeLessThan(b.maxZ);
    expect(box.max.y).toBeLessThan(0.4);
    expect(box.min.y).toBeGreaterThanOrEqual(-1e-9);
  });

  test('the board: oak posts under a shingled pent roof, a plank backing and a header board, a lantern hook; its papers are painted, not built', () => {
    const p = one('board'), board = thing(p), inv = frameOf(p).invert();
    const inFrame = (m: THREE.Mesh | undefined): THREE.Vector3[] => verts(m).map((v) => v.applyMatrix4(inv));
    expect(meshOf(board, 'plaster')).toBeUndefined();
    const wood = inFrame(meshOf(board, 'wood')), stone = meshOf(board, 'stone');
    // Two posts, both reaching above the roof's underside.
    for (const sx of [-1, 1]) expect(wood.some((v) => v.y > 2.6 && Math.abs(v.x - sx * 1.1) < 0.1), `post ${sx}`).toBe(true);
    // The roof: wide, out over the front, and falling to it: its top is at the back (z < 0).
    const roof = wood.filter((v) => v.y > 2.5);
    expect(Math.max(...roof.map((v) => v.z))).toBeGreaterThanOrEqual(0.35);
    expect(Math.max(...roof.map((v) => Math.abs(v.x)))).toBeGreaterThanOrEqual(1.3);
    const top = wood.reduce((a, v) => (v.y > a.y ? v : a), wood[0]);
    expect(top.z).toBeLessThan(0);
    // The backing's face, 5 cm out, runs between the posts from the ledge to the header's top.
    const face = wood.filter((v) => Math.abs(v.z - 0.05) < 1e-6);
    expect(Math.min(...face.map((v) => v.x))).toBeCloseTo(-1.02, 6);
    expect(Math.max(...face.map((v) => v.x))).toBeCloseTo(1.02, 6);
    expect(Math.min(...face.map((v) => v.y))).toBeCloseTo(0.95, 6);
    expect(Math.max(...face.map((v) => v.y))).toBeCloseTo(2.3, 6);
    // The hook is iron in the stone slot, high and out in front: no lantern, no glass.
    const iron = new THREE.Color(0x3a3c3e), sv = inFrame(stone), sc = colours(stone);
    const hook = sv.filter((v, i) => v.y > 2.2 && Math.abs(sc[i].r - iron.r) < 1e-6 && Math.abs(sc[i].g - iron.g) < 1e-6 && Math.abs(sc[i].b - iron.b) < 1e-6);
    expect(hook.length).toBeGreaterThan(0);
    expect(Math.max(...hook.map((v) => v.z))).toBeGreaterThanOrEqual(0.25);
    expect(meshOf(board, 'glass')).toBeUndefined();
  });

  test("the board's cap moulding stands at least 4 mm in front of both posts' faces, so none of them z-fight", () => {
    const p = one('board'), inv = frameOf(p).invert();
    const wood = verts(meshOf(thing(p), 'wood')).map((v) => v.applyMatrix4(inv));
    const eps = 1e-6;
    // The posts' feet (y = 0, outside the backing's width) and the moulding's end corners (x = 1.08, y 2.30-2.36) give each front.
    const postFront = Math.max(...wood.filter((v) => Math.abs(v.y) < eps && Math.abs(v.x) > 1.0).map((v) => v.z));
    const capFront = Math.max(...wood.filter((v) => v.y > 2.29 && v.y < 2.37 + eps && Math.abs(Math.abs(v.x) - 1.08) < eps).map((v) => v.z));
    expect(postFront).toBeCloseTo(0.08, 6);
    expect(capFront - postFront).toBeGreaterThanOrEqual(0.004);
  });

  test('the board has four timber tacks clear of the painted text, and a worn ledge beneath it', () => {
    const p = one('board'), inv = frameOf(p).invert(), board = thing(p);
    const stone = verts(meshOf(board, 'stone')).map(v => v.applyMatrix4(inv));
    for (const side of [-1, 1]) for (const y of [1.06, 2.22]) {
      expect(stone.some(v => Math.abs(v.y - y) < 0.025 && Math.abs(v.x - side * 1.1) < 0.025 && v.z > 0.08)).toBe(true);
    }
    expect(verts(meshOf(board, 'wood')).map(v => v.applyMatrix4(inv))
      .some(v => v.y < 1.025 && v.z > 0.15 && v.x < -0.5)).toBe(true);
  });

  test("the board's sheet lies 6 mm before its backing, inside the posts, header at the top", () => {
    const inv = frameOf(one('board')).invert(), q = boardSheet().map((c) => new THREE.Vector3(c.x, c.y, c.z).applyMatrix4(inv));
    const want: readonly (readonly [number, number, number])[] = [[-1.02, 1.025, 0.056], [1.02, 1.025, 0.056], [1.02, 2.3, 0.056], [-1.02, 2.3, 0.056]];
    q.forEach((v, i) => { expect([v.x, v.y, v.z].map((n) => Math.round(n * 1e6) / 1e6), `corner ${i}`).toEqual([...want[i]]); });
    // Counter-clockwise from the front: its normal points out of the board.
    const n = new THREE.Vector3().subVectors(q[1], q[0]).cross(new THREE.Vector3().subVectors(q[3], q[0]));
    expect(n.z).toBeGreaterThan(0);
    expect(Math.abs(n.x) + Math.abs(n.y)).toBeLessThan(1e-9);
  });

  test('the woodpile stacks logs between two stakes, ends lighter', () => {
    const pile = thing(one('woodpile')), pv = allVerts(pile);
    expect(Math.max(...pv.map((v) => v.y))).toBeGreaterThan(0.6);
    expect(Math.max(...pv.map((v) => v.y))).toBeLessThan(1.6);
    const end = new THREE.Color(0xe8d2b0), lighter = colours(meshOf(pile, 'wood')).filter((c) => Math.abs(c.r - end.r) < 1e-6 && Math.abs(c.g - end.g) < 1e-6 && Math.abs(c.b - end.b) < 1e-6);
    expect(lighter.length).toBeGreaterThan(0);
    // 14 logs, a lighter end at each of them.
    expect(lighter.length).toBeGreaterThanOrEqual(28 * 3);
    // Two stakes a side: four in all, taller than any log (1.15 m).
    const stakes = new Set(pv.filter((v) => Math.abs(v.y - 1.15) < 1e-6).map((v) => `${Math.round(v.x * 4)},${Math.round(v.z * 4)}`));
    expect(stakes.size).toBeGreaterThanOrEqual(4);
  });

  test('the kindling is tied above the stack and the scattering of chips stops at the footprint', () => {
    const pile = one('woodpile'), toPile = frameOf(pile).invert();
    const mesh = meshOf(thing(pile), 'wood');
    const xyz = verts(mesh).map(v => v.applyMatrix4(toPile)), paint = colours(mesh);
    const withTint = (tint: number): THREE.Vector3[] => xyz.filter((_, i) => paint[i].getHex() === tint);
    const twine = withTint(0xe8c081);
    expect(twine.length).toBeGreaterThan(0);
    expect(Math.min(...twine.map(v => v.y))).toBeGreaterThan(1);
    const chips = withTint(0xf5ce90);
    expect(chips.length).toBeGreaterThanOrEqual(16);
    for (const q of chips) {
      expect(q.y).toBeLessThan(0.03);
      expect(Math.abs(q.x)).toBeLessThan(pile.w / 2);
      expect(Math.abs(q.z)).toBeLessThan(pile.d / 2);
    }
  });

  test('the herb bed: a wood frame 0.25 m high, soil and ridges and herbs in the plaster slot, nothing above the knee', () => {
    const p = one('herbBed'), s = thing(p), wood = verts(meshOf(s, 'wood'));
    expect(Math.max(...wood.map((v) => v.y))).toBeCloseTo(0.25, 6);
    const plaster = meshOf(s, 'plaster')!;
    expect(plaster).toBeDefined();
    expect(Math.max(...allVerts(s).map((v) => v.y))).toBeLessThanOrEqual(0.9);
    expect(verts(plaster).length).toBeGreaterThan(300);
    expect(s.meshes(mats).map((m) => m.name).sort()).toEqual(['base:plaster', 'base:wood']);
    expect(s.triangles).toBeLessThan(3200); // four rows of plants, within Low's budget
  });

  test('a field is only its edging: nothing over 0.15 m, nothing inside the boards', () => {
    for (const p of BASE_PROPS.filter((q) => q.kind === 'field')) {
      const s = thing(p), b = footprint(p), v = allVerts(s);
      expect(s.meshes(mats).map((m) => m.name), p.id).toEqual(['base:wood']);
      expect(Math.max(...v.map((q) => q.y)), p.id).toBeLessThanOrEqual(0.15);
      expect(Math.max(...v.map((q) => q.y)), p.id).toBeCloseTo(0.12, 6);
      // Every vertex is within a board's width (0.12 m) of the outline.
      for (const q of v) {
        const edge = Math.min(q.x - b.minX, b.maxX - q.x, q.z - b.minZ, b.maxZ - q.z);
        expect(edge, p.id).toBeLessThanOrEqual(0.12 + 1e-6);
        expect(edge, p.id).toBeGreaterThanOrEqual(-1e-6);
      }
    }
  });

  // SP-4 (spec 5.2: "There is no cage."): the old hatch is the stores' landing, a stone-edged deck a wreck's crates are set
  // down by. No headframe, no pulley, no dark mouth of a shaft. Its curb is main's dressed one (base detail part 3): blocks
  // and an iron lip round the deck; main's headframe, winch, rope, bell and lamp are not drawn here.
  test('the stores\' landing is a low dressed stone curb round a deck of planks: nothing above the curb, no dark mouth (SP-4)', () => {
    const p = one('cage'), s = thing(p), stone = meshOf(s, 'stone')!, wood = meshOf(s, 'wood')!;
    expect(s.meshes(mats).map((m) => m.name).sort()).toEqual(['base:stone', 'base:wood']);
    const o = new THREE.Vector3(p.x, 0, p.z), sv = verts(stone).map((v) => v.sub(o)), wv = verts(wood).map((v) => v.sub(o));
    // Nothing stands above the curb's 0.45 m: no post, no beam, no wheel. (A wreck's crates beside it stand 0.8 m.)
    expect(Math.max(...sv.map((v) => v.y))).toBeCloseTo(0.45, 6);
    expect(Math.max(...wv.map((v) => v.y))).toBeLessThan(0.45);
    // The stone is the curb alone, 0.35 m wide round the footprint's edge: no dark mouth (main's mouth was near black).
    const half = p.w / 2;
    for (const v of sv) expect(Math.max(Math.abs(v.x), Math.abs(v.z))).toBeGreaterThanOrEqual(half - 0.35 - 1e-6);
    expect(colours(stone).filter((c) => c.r + c.g + c.b < 0.05)).toHaveLength(0);
    // Main's dressed curb (part 3): its masonry in the light tints, and an iron lip flush with its top, none of it over the deck.
    const iron = new THREE.Color(0x3a3c3e);
    const lip = colours(stone).map((c, i) => [c, sv[i]] as const).filter(([c]) => Math.abs(c.r - iron.r) < 1e-6 && Math.abs(c.g - iron.g) < 1e-6);
    expect(lip.length).toBeGreaterThan(0);
    for (const [, v] of lip) {
      expect(v.y).toBeGreaterThanOrEqual(0.42 - 1e-6);
      expect(Math.max(Math.abs(v.x), Math.abs(v.z)), 'nothing overhangs the deck').toBeGreaterThanOrEqual(half - 0.35 - 1e-6);
    }
    // The timber is the deck: planks from curb to curb, 2.3 m across each way, their top just under the stone's.
    const xs = wv.map((v) => v.x), zs = wv.map((v) => v.z), top = Math.max(...wv.map((v) => v.y));
    for (const [lo, hi] of [[Math.min(...xs), Math.max(...xs)], [Math.min(...zs), Math.max(...zs)]]) {
      expect(lo).toBeCloseTo(-(half - 0.35), 6);
      expect(hi).toBeCloseTo(half - 0.35, 6);
    }
    expect(top).toBeGreaterThan(0.35);
    // Its UVs are in metres, as a plank floor's are (the timber set's own planks then show at their size): along every
    // edge of the deck's top, the distance in uv is the distance in space.
    const pos = wood.geometry.getAttribute('position'), uv = wood.geometry.getAttribute('uv'), idx = wood.geometry.index!;
    let tops = 0;
    for (let i = 0; i + 2 < idx.count; i += 3) {
      const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      if (![a, b, c].every((k) => Math.abs(pos.getY(k) - top) < 1e-6)) continue;
      tops++;
      for (const [u, v] of [[a, b], [b, c], [a, c]]) {
        const edge = Math.hypot(pos.getX(u) - pos.getX(v), pos.getY(u) - pos.getY(v), pos.getZ(u) - pos.getZ(v));
        expect(Math.hypot(uv.getX(u) - uv.getX(v), uv.getY(u) - uv.getY(v))).toBeCloseTo(edge, 3);
      }
    }
    expect(tops).toBeGreaterThanOrEqual(2);
  });

  test('each prop stands on the ground: its lowest vertex within 2 cm of it, so nothing floats or sinks (seats and bedroll too)', () => {
    const lowest = (s: Solid): number => Math.min(...allVerts(s).map((v) => v.y));
    for (const p of BASE_PROPS.filter(isYard)) expect(Math.abs(lowest(thing(p))), p.id).toBeLessThanOrEqual(0.02);
    const seats = new Solid(), bed = new Solid();
    addSeats(seats);
    addBedroll(bed);
    expect(lowest(seats)).toBeGreaterThanOrEqual(-0.03);
    expect(lowest(seats)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(lowest(bed))).toBeLessThanOrEqual(0.02);
  });

  test('each prop wears its own slots, so no prop leans on another for a material', () => {
    const slots = (s: Solid): string[] => s.meshes(mats).map((m) => m.name.replace('base:', '')).sort();
    const want: Record<string, string[]> = {
      pen: ['plaster', 'stone', 'wood'], campfire: ['stone', 'wood'], board: ['stone', 'wood'], woodpile: ['wood'],
      herbBed: ['plaster', 'wood'], field: ['wood'], cage: ['stone', 'wood'],
    };
    for (const p of BASE_PROPS.filter(isYard)) expect(slots(thing(p)), p.id).toEqual(want[p.kind]);
    const seats = new Solid(), bed = new Solid();
    addSeats(seats);
    addBedroll(bed);
    expect(slots(seats)).toEqual(['wood']);
    expect(slots(bed)).toEqual(['plaster']);
  });

  test('the pen keeps its shed, trough and bales (P2): delete any one and this fails', () => {
    const pen = one('pen'), s = thing(pen), inv = frameOf(pen).invert(), hx = pen.w / 2 - 0.07, hz = pen.d / 2 - 0.07;
    const inFrame = (m: THREE.Mesh | undefined): THREE.Vector3[] => verts(m).map((v) => v.applyMatrix4(inv));
    const wood = inFrame(meshOf(s, 'wood')), stone = inFrame(meshOf(s, 'stone'));
    // The shed: a wood box 4 x 1.9 x 2.4 at the back left, under its roof.
    const shedWalls = wood.filter((v) => Math.abs(v.y - 1.9) < 1e-6 && v.x > -hx && v.x < -hx + 4.4 && v.z < -hz + 2.7);
    expect(shedWalls.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...shedWalls.map((v) => v.x)) - Math.min(...shedWalls.map((v) => v.x))).toBeCloseTo(4, 6);
    expect(Math.max(...wood.filter((v) => v.x < -hx + 4.4).map((v) => v.y))).toBeGreaterThan(2.0); // and its roof over it
    // The trough: wood sides 0.45 m high about x = 2.5, with its water in the stone slot.
    const sides = wood.filter((v) => Math.abs(v.y - 0.45) < 1e-6 && Math.abs(v.x - 2.5) < 1.1 && Math.abs(v.z - (-hz + 1)) < 0.4);
    expect(sides.length).toBeGreaterThanOrEqual(8);
    expect(stone.length).toBe(24); // the water, one box
    expect(Math.abs((Math.max(...stone.map((v) => v.x)) + Math.min(...stone.map((v) => v.x))) / 2 - 2.5)).toBeLessThan(1e-6);
    // Two bales in the plaster slot: two boxes of 24 vertices.
    expect(verts(meshOf(s, 'plaster')).length).toBe(48);
  });

  test('the campfire has twelve grounded fieldstones, a bed of ash and four crossed logs', () => {
    const s = thing(one('campfire')), fire = one('campfire'), ash = new THREE.Color(0x1a1410);
    const stone = meshOf(s, 'stone')!, sc = colours(stone), sv = verts(stone);
    const blocks = sv.filter((v, i) => sc[i].getHex() !== ash.getHex() && (v.y > 0.06 || Math.hypot(v.x - fire.x, v.z - fire.z) > 0.58));
    // Six buried sides, six bevels and two faces over the top of each stone. None hovers above the dirt.
    const perStone = (6 + 6 + 2) * 4;
    expect(blocks.length).toBe(12 * perStone);
    for (let i = 0; i < 12; i++) {
      const rock = blocks.slice(i * perStone, (i + 1) * perStone);
      const base = rock.filter(v => v.y < 0);
      expect(new Set(base.map(p => [p.x, p.z].join())).size).toBe(6);
      const a = i * Math.PI / 6;
      const c = new THREE.Vector3(Math.cos(a) * 0.79, 0, Math.sin(a) * 0.79).applyMatrix4(frameOf(fire));
      expect(base.every(p => p.distanceTo(c) < 0.27)).toBe(true);
      const crown = rock.slice(-8);
      expect(Math.min(...crown.map(v => v.y))).toBeGreaterThan(0.17);
      expect(new Set(crown.map(v => v.y)).size).toBeGreaterThan(3);
      for (const start of [0, 4]) {
        const [u, v, w] = crown.slice(start);
        expect(v.clone().sub(u).cross(w.clone().sub(u)).y).toBeGreaterThan(0);
      }
    }
    const embers = sc.filter((_, i) => sv[i].y <= 0.06 && Math.hypot(sv[i].x - fire.x, sv[i].z - fire.z) <= 0.58);
    expect(new Set(embers.map(c => c.getHex())).size).toBeGreaterThanOrEqual(3);
    for (const v of blocks) expect(Math.hypot(v.x - fire.x, v.z - fire.z)).toBeLessThan(1.05);
    // Four logs in the wood slot (7 sides: 30 vertices each), each through the middle and raised at one end, and not all in line.
    const wv = verts(meshOf(s, 'wood'));
    expect(wv.length).toBe(4 * 30);
    const angles: number[] = [];
    for (let k = 0; k < 4; k++) {
      const log = wv.slice(k * 30, (k + 1) * 30), box = new THREE.Box3().setFromPoints(log), c = box.getCenter(new THREE.Vector3());
      expect(Math.hypot(c.x - fire.x, c.z - fire.z), `log ${k}`).toBeLessThan(0.05);
      expect(box.max.y - box.min.y, `log ${k}`).toBeGreaterThan(0.2); // tipped up at one end
      expect(box.min.y, `log ${k} meets the ash`).toBeLessThanOrEqual(0.041);
      let far = [log[0], log[0]], best = -1;
      for (const a of log) for (const b of log) if (a.distanceTo(b) > best) { best = a.distanceTo(b); far = [a, b]; }
      angles.push(((Math.atan2(far[1].z - far[0].z, far[1].x - far[0].x) % Math.PI) + Math.PI) % Math.PI);
    }
    const spread = (a: number, b: number): number => { const d = Math.abs(a - b); return Math.min(d, Math.PI - d); };
    expect(angles.some((a) => angles.some((b) => spread(a, b) > 0.5))).toBe(true); // crossed
  });

  test('the yard things: no slot beyond wood, stone and plaster; under 30,000 triangles', () => {
    const s = new Solid();
    for (const p of BASE_PROPS) if ((YARD_KINDS as readonly string[]).includes(p.kind)) addYardThing(s, p);
    addSeats(s);
    addBedroll(s);
    // No glass: main's hatch lamp (part 3) is not drawn by the beta's landing.
    expect(s.meshes(mats).map((m) => m.name).sort()).toEqual(['base:plaster', 'base:stone', 'base:wood']);
    expect(s.triangles).toBeLessThan(30_000);
  });

  test('every colour is a tint, never black or beyond white; wood posts wear the oak tint of the building sets', () => {
    const s = new Solid();
    for (const p of BASE_PROPS) if (isYard(p)) addYardThing(s, p);
    const oak = new THREE.Color(OAK);
    expect(colours(meshOf(s, 'wood')).some((c) => Math.abs(c.r - oak.r) < 1e-6 && Math.abs(c.g - oak.g) < 1e-6 && Math.abs(c.b - oak.b) < 1e-6)).toBe(true);
    for (const m of s.meshes(mats)) for (const c of colours(m)) expect(Math.max(c.r, c.g, c.b)).toBeLessThanOrEqual(1 + 1e-9);
  });

  test('the constants copied from base.ts (P15) and the hash are pinned to the source', () => {
    const src = readFileSync(new URL('../../../src/render/base.ts', import.meta.url), 'utf8');
    const num = (name: string): number => Number(new RegExp(`const ${name} = ([0-9.]+);`).exec(src)![1]);
    const yard = readFileSync(new URL('../../../src/render/base/yard.ts', import.meta.url), 'utf8');
    const mine = (name: string): number => Number(new RegExp(`const ${name} = ([0-9.]+);`).exec(yard)![1]);
    // The landing's curb and deck are still base.ts's (its cage parts, propParts); the yard holds no pulley now (SP-4).
    for (const name of ['CURB', 'CURB_H', 'DECK_Y']) expect(mine(name), name).toBe(num(name));
    expect(yard).not.toMatch(/PULLEY/);
    // The seat's log is the yard's own now (Task 13 took the old fire seats out of base.ts): as long as the old one was.
    expect(src).not.toMatch(/const LOG_LENGTH = /);
    expect(mine('LOG_LENGTH')).toBe(0.85);
    // The jitter hash: the same numbers as the old base's, so the herb bed's rows and the seats' turns are as they were.
    for (const [a, b] of [[0, 17], [3, 4], [9, 26], [1.5, 0]]) expect(jitter(a, b)).toBe(baseJitter(a, b));
  });
});
