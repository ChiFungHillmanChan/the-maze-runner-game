import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { DIRS, MID, N, cellIdx, cellXY, type Dir } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { SECTORS } from '../../../src/core/sectors';
import { IVY_LEAF_BOX, ivyLeafUV } from '../../../src/render/gfx/paint/mazeCards';
import { MAZE_SETS } from '../../../src/render/gfx/paint/mazeSets';
import type { TexelSet } from '../../../src/render/gfx/paint/pbr';
import { PAINT_FLAT } from '../../../src/render/gfx/painters';
import { stoneTint } from '../../../src/render/maze/pure/shade';
import {
  BURROW_CLEAR, burrowOn, fixtureLayout, ivyOn, ivyReach, mazeLayout, wallOn, bareOn, zoneOf, type MazeLayout,
} from '../../../src/render/maze/pure/layout';
import {
  IVY_HALF, KIT, KIT_KINDS, LEAF_BOX, LEAF_SCALE, LEAF_TOP, ZONE_TINT, OPEN_CLEAR, PLANT_REACH, PLANT_TOP, PLINTH_H, PLINTH_OUT, ROCK_REACH, ROCK_TOP,
  RUBBLE_MAX, RUBBLE_REACH, STONE_PROUD, TUFT_REACH, fillCell, slotOf, type KitKind,
} from '../../../src/render/maze/pure/kit';

// The near detail's placement (stage 3 Task 8): which cell holds what, written as matrices from a hash of the seed, the
// cell, the side and the index. Pure: tested in Node against the mockup's corridor (the fixture) and a whole world.

const world = createWorld(7);
const { layout } = fixtureLayout(), F = KIT.far;
const FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2, HALF = CONFIG.CELL / 2;
const cellAt = (x: number, z: number) => [Math.round(x / 4) + MID, Math.round(z / 4) + MID] as const;
const centreOf = (cx: number, cz: number) => ({ x: (cx - MID) * CONFIG.CELL, z: (cz - MID) * CONFIG.CELL });
const fillAt = (kind: KitKind, l: MazeLayout, cx: number, cz: number, per = F.per[kind]) => {
  const m = new Float32Array(per * 16);
  fillCell(kind, l, cx, cz, per, m, 0, null);
  return m;
};
const fill = (kind: KitKind, x: number, z: number, per = F.per[kind]) => fillAt(kind, layout, ...cellAt(x, z), per);

interface Placed { i: number; o: number; x: number; y: number; z: number; sx: number; sy: number; sz: number; top: number }
const len3 = (a: number, b: number, c: number) => Math.sqrt(a * a + b * b + c * c);
/** Every instance written (not all zero): its place, its scales (the columns' lengths) and, for a rock, its top. */
function placed(m: Float32Array): Placed[] {
  const out: Placed[] = [];
  for (let i = 0, o = 0; o < m.length; i++, o += 16) {
    let any = false;
    for (let k = 0; k < 16; k++) if (m[o + k] !== 0) any = true;
    if (!any) continue;
    const sx = len3(m[o], m[o + 1], m[o + 2]), sy = len3(m[o + 4], m[o + 5], m[o + 6]), sz = len3(m[o + 8], m[o + 9], m[o + 10]);
    out.push({ i, o, x: m[o + 12], y: m[o + 13], z: m[o + 14], sx, sy, sz, top: m[o + 13] + sy * ROCK_TOP });
  }
  return out;
}

/** The plan footprint of instance `p` of `kind` as points, for clearance checks: what of it stands nearest anything. */
function footprint(kind: KitKind, m: Float32Array, p: Placed): [number, number][] {
  const o = p.o, pts: [number, number][] = [];
  const circle = (r: number) => { for (let a = 0; a < 32; a++) pts.push([p.x + r * Math.cos((a / 32) * 2 * Math.PI), p.z + r * Math.sin((a / 32) * 2 * Math.PI)]); };
  const local = (lx: number, ly: number, lz: number): [number, number] => [
    m[o] * lx + m[o + 4] * ly + m[o + 8] * lz + m[o + 12], m[o + 2] * lx + m[o + 6] * ly + m[o + 10] * lz + m[o + 14],
  ];
  if (kind === 'rocks') circle(ROCK_REACH * Math.max(p.sx, p.sz)); // upright: its plan is its widest ring
  else if (kind === 'tufts' || kind === 'plants') {
    // Blades and fronds lie within a cylinder about the root, up the instance's own (tilted) y: its two rims bound the plan.
    const r = kind === 'tufts' ? TUFT_REACH : PLANT_REACH, top = kind === 'tufts' ? 1 : PLANT_TOP;
    for (const y of [0, top]) for (let a = 0; a < 32; a++) pts.push(local(r * Math.cos((a / 32) * 2 * Math.PI), y, r * Math.sin((a / 32) * 2 * Math.PI)));
  } else if (kind === 'mist') circle(p.sx / 2);
  else if (kind === 'stones') {
    for (let k = 0; k <= 10; k++) for (const [a, b] of [[k / 10 - 0.5, -0.5], [k / 10 - 0.5, 0.5], [-0.5, k / 10 - 0.5], [0.5, k / 10 - 0.5]]) pts.push(local(a, 0, b));
  } else {
    const w = LEAF_BOX.w / 2;
    for (const [a, b] of [[-w, 0], [w, 0], [-w, LEAF_BOX.h], [w, LEAF_BOX.h]]) pts.push(local(a, b, 0));
  }
  return pts;
}

/** Every instance of every kind in the cell, written nonzero. */
const countIn = (l: MazeLayout, cx: number, cz: number, kind: KitKind) => placed(fillAt(kind, l, cx, cz)).length;
/** The instances of `kind` in the cell whose footprint reaches within OPEN_CLEAR of `side`'s edge of the cell. */
function onFace(l: MazeLayout, cx: number, cz: number, side: Dir, kind: KitKind): Placed[] {
  const m = fillAt(kind, l, cx, cz), c = centreOf(cx, cz);
  return placed(m).filter((p) => footprint(kind, m, p).some(([x, z]) => {
    const u = x - c.x, v = z - c.z;
    return side === 'N' ? v < -HALF + OPEN_CLEAR : side === 'S' ? v > HALF - OPEN_CLEAR : side === 'W' ? u < -HALF + OPEN_CLEAR : u > HALF - OPEN_CLEAR;
  }));
}

/** Cells of the world in the maze (zone > 0): every eleventh, a spread of all kinds of cell. */
const mazeCells = (l: MazeLayout): [number, number][] => {
  const out: [number, number][] = [];
  for (let c = 0; c < N * N; c += 11) { const [x, y] = cellXY(c); if (zoneOf(l, x, y) > 0) out.push([x, y]); }
  return out;
};
const worldLayout = mazeLayout(world, []);

describe('the levels and the slots', () => {
  test('the levels are the table\'s', () => {
    expect(KIT.far).toEqual({ reach: 3, per: { rocks: 40, stones: 12, tufts: 28, plants: 8, leaves: 200, mist: 2 } });
    expect(KIT.medium).toEqual({ reach: 2, per: { rocks: 26, stones: 8, tufts: 18, plants: 5, leaves: 120, mist: 2 } });
    expect(KIT.near).toEqual({ reach: 1, per: { rocks: 12, stones: 0, tufts: 8, plants: 2, leaves: 0, mist: 2 } });
    expect(KIT.near.per.leaves).toBe(0); expect(KIT.near.reach).toBe(1);
    expect(KIT_KINDS).toEqual(['rocks', 'stones', 'tufts', 'plants', 'leaves', 'mist']);
    expect([RUBBLE_REACH, RUBBLE_MAX, OPEN_CLEAR, LEAF_TOP]).toEqual([0.8, 0.5, 0.6, 9]);
    expect(Object.isFrozen(KIT) && Object.isFrozen(KIT.far) && Object.isFrozen(KIT.far.per)).toBe(true);
  });

  test('a cell keeps its slot while it is in reach; cells in reach never share one', () => {
    const seen = new Set<number>(); for (let x = 10; x < 17; x++) for (let z = 20; z < 27; z++) seen.add(slotOf(x, z, 3));
    expect(seen.size).toBe(49); expect(slotOf(10, 20, 3)).toBe(slotOf(17, 27, 3)); expect(slotOf(-3, -8, 3)).toBeGreaterThanOrEqual(0);
    for (const r of [1, 2, 3]) {
      const w = 2 * r + 1, s = new Set<number>();
      for (let x = -40; x < -40 + w; x++) for (let z = 5; z < 5 + w; z++) { const k = slotOf(x, z, r); expect(k).toBeLessThan(w * w); s.add(k); }
      expect(s.size).toBe(w * w);
    }
  });
});

describe('what a cell holds', () => {
  test('a cell fills the same whenever it is filled', () => {
    expect(fill('rocks', 0, -8)).toEqual(fill('rocks', 0, -8)); expect(fill('rocks', 0, -8)).not.toEqual(fill('rocks', 0, -16));
    for (const k of KIT_KINDS) expect(fill(k, 0, -20), k).toEqual(fill(k, 0, -20));
    // Written from `at` into a bigger buffer, the same block: the place in the buffer changes nothing.
    const big = new Float32Array(3 * F.per.rocks * 16), tints = new Float32Array(3 * F.per.rocks * 3);
    fillCell('rocks', layout, ...cellAt(0, -8), F.per.rocks, big, 2 * F.per.rocks, tints);
    expect(big.slice(2 * F.per.rocks * 16)).toEqual(fill('rocks', 0, -8));
    expect(big.slice(0, 2 * F.per.rocks * 16).every((v) => v === 0)).toBe(true);
  });

  test('rubble lies at a wall\'s foot: within 0.8 m of a face, under 0.5 m, never in the wall, never out of its cell', () => {
    const m = fill('rocks', 0, -8), ps = placed(m);
    expect(ps.length).toBeGreaterThan(F.per.rocks / 2);
    for (const p of ps) {
      expect(Math.abs(p.x)).toBeGreaterThan(1.7 - 0.8 - 0.01); expect(Math.abs(p.x)).toBeLessThan(1.7 + 0.01);
      expect(p.top).toBeLessThanOrEqual(0.5); expect(Math.abs(p.z + 8)).toBeLessThanOrEqual(2);
      expect(Math.abs(p.x) + ROCK_REACH * Math.max(p.sx, p.sz)).toBeLessThanOrEqual(FACE - PLINTH_OUT + 1e-5); // off the plinth
      // Upright, its bed down: turned about y alone.
      for (const k of [1, 4, 6, 9]) expect(Math.abs(m[p.o + k]), `${k}`).toBeLessThan(1e-6);
      expect(p.y).toBeGreaterThan(0);
    }
  });

  test('nothing stands within 0.6 m of a side with no wall (Review Focus 3)', () => {
    for (const k of ['rocks', 'stones', 'tufts', 'plants'] as const) for (const p of placed(fill(k, 0, -12))) expect(p.x, k).toBeGreaterThan(-2 + 0.6);   // the west is open there
    // Every kind, every side with no wall or a bare face, in the corridor and across a whole world: the footprint keeps clear.
    let least = Infinity, where = '', seen = 0;
    const check = (l: MazeLayout, cx: number, cz: number) => {
      const c = centreOf(cx, cz);
      for (const k of KIT_KINDS) {
        if (k === 'mist') continue; // a sheet hangs in the cell's middle and faces the eye: it is no obstacle
        const m = fillAt(k, l, cx, cz);
        for (const p of placed(m)) for (const [x, z] of footprint(k, m, p)) for (const side of DIRS) {
          if (wallOn(l, cx, cz, side) && !bareOn(l, cx, cz, side)) continue;
          const u = x - c.x, v = z - c.z;
          const d = side === 'N' ? v + HALF : side === 'S' ? HALF - v : side === 'W' ? u + HALF : HALF - u;
          seen++;
          if (d < least) { least = d; where = `${k} ${cx},${cz} ${side}`; }
        }
      }
    };
    for (let z = -28; z <= 8; z += 4) check(layout, ...cellAt(0, z));
    for (const [x, y] of mazeCells(worldLayout).slice(0, 250)) check(worldLayout, x, y);
    expect(seen).toBeGreaterThan(1000);
    expect(least, where).toBeGreaterThanOrEqual(OPEN_CLEAR - 1e-4);
  });

  test('nothing stands in a wall: a footprint keeps to the plinth\'s face', () => {
    for (const [cx, cz] of mazeCells(worldLayout).slice(0, 300)) {
      const c = centreOf(cx, cz);
      for (const k of ['rocks', 'tufts', 'plants'] as const) {
        const m = fillAt(k, worldLayout, cx, cz);
        for (const p of placed(m)) for (const side of DIRS) {
          if (!wallOn(worldLayout, cx, cz, side)) continue;
          const u = p.x - c.x, v = p.z - c.z;
          const d = side === 'N' ? v + FACE : side === 'S' ? FACE - v : side === 'W' ? u + FACE : FACE - u;
          const r = k === 'rocks' ? ROCK_REACH * Math.max(p.sx, p.sz) : 0; // a blade or a frond may lean on the plinth; a rock never
          expect(d - r, `${k} ${side}`).toBeGreaterThanOrEqual(PLINTH_OUT - 1e-5);
        }
      }
    }
  });

  test('a bare face, a Yard cell and a cell off the grid get nothing (Review Focus 2 and 3)', () => {
    // The first pages are held by people (cell −1): the first page on a wall is the one with a face.
    const page = world.pages.find((p) => p.cell >= 0)!, bare = mazeLayout(world, []), [px, py] = cellXY(page.cell);
    for (const k of KIT_KINDS) { const m = new Float32Array(F.per[k] * 16).fill(7); fillCell(k, bare, -5, 1e6, F.per[k], m, 0, null); expect(m.every((v) => v === 0), k).toBe(true); }
    for (const k of KIT_KINDS) for (const [x, z] of [[NaN, 3], [3, Infinity], [N, 4], [-1, -1], [2.5, 3]]) {
      const m = new Float32Array(F.per[k] * 16).fill(7), t = new Float32Array(F.per[k] * 3).fill(7);
      fillCell(k, bare, x, z, F.per[k], m, 0, t); expect(m.every((v) => v === 0), `${k} ${x} ${z}`).toBe(true);
    }
    expect(zoneOf(bare, px, py)).toBeGreaterThan(0); expect(wallOn(bare, px, py, page.side)).toBe(true);
    expect(onFace(bare, px, py, page.side, 'rocks')).toHaveLength(0);
    // Every kind that stands, lies or grows keeps off a bare face; a mist sheet hangs in the cell's middle and veils what is
    // behind it, a page or a hide spot as anything else (M5), so it is not one of them.
    const solid = KIT_KINDS.filter((k) => k !== 'mist');
    for (const k of solid) expect(onFace(bare, px, py, page.side, k), k).toHaveLength(0);
    for (const h of world.hideSpots.slice(0, 20)) { const [hx, hy] = cellXY(h.cell); for (const k of solid) expect(onFace(bare, hx, hy, h.side, k), k).toHaveLength(0); }
    const [ex, ey] = cellXY(world.exit.cell); for (const k of solid) expect(onFace(bare, ex, ey, world.exit.side, k), k).toHaveLength(0);
    // A plain wall's face does get rubble at its foot, so the bare face's nothing means something.
    expect(onFace(layout, ...cellAt(0, -8), 'W', 'rocks').length).toBeGreaterThan(0);
    expect(countIn(bare, MID, MID, 'rocks')).toBe(0);                // the Yard's middle
    for (const k of KIT_KINDS) expect(countIn(bare, MID, MID, k), k).toBe(0);
  });

  test('in a burrow cell nothing stands within 1.9 m of its centre (F-16)', () => {
    let near = 0, kept = 0;
    for (const b of world.burrows) {
      const [cx, cz] = cellXY(b), c = centreOf(cx, cz);
      if (zoneOf(worldLayout, cx, cz) === 0) continue;
      expect(burrowOn(worldLayout, cx, cz)).toBe(true);
      for (const k of KIT_KINDS) {
        const m = fillAt(k, worldLayout, cx, cz);
        for (const p of placed(m)) {
          kept++;
          for (const [x, z] of footprint(k, m, p)) { const d = Math.hypot(x - c.x, z - c.z); if (d < BURROW_CLEAR) near++; }
        }
      }
    }
    expect(near).toBe(0);
    expect(kept).toBeGreaterThan(0); // the corners still hold rubble: the rule is a clearing, not an empty cell
  });

  test('plinth stones sit on the plinth line', () => {
    const m = fill('stones', 0, -8), ps = placed(m);
    expect(ps.length).toBeGreaterThanOrEqual(4);
    for (const p of ps) {
      const out = FACE - Math.abs(p.x);                 // the stone's centre, out from its face (the corridor's walls are west and east)
      expect(out + p.sz / 2).toBeGreaterThanOrEqual(PLINTH_OUT + STONE_PROUD - 0.003); // its front stands proud of the plinth's
      expect(out + p.sz / 2).toBeLessThanOrEqual(PLINTH_OUT + STONE_PROUD + 0.003);
      expect(p.y - p.sy / 2).toBeGreaterThan(-0.01); expect(p.y - p.sy / 2).toBeLessThan(0.001);
      expect(p.y + p.sy / 2).toBeGreaterThanOrEqual(PLINTH_H); expect(p.y + p.sy / 2).toBeLessThan(PLINTH_H + 0.05);
      expect(Math.abs(p.z + 8) + p.sx / 2).toBeLessThanOrEqual(HALF - OPEN_CLEAR + 0.01);
    }
    // In order along each face, end to end, none overlapping its neighbour.
    for (const side of [-1, 1]) {
      const row = ps.filter((p) => Math.sign(p.x) === side).sort((a, b) => a.z - b.z);
      for (let i = 1; i < row.length; i++) expect(row[i].z - row[i].sx / 2).toBeGreaterThanOrEqual(row[i - 1].z + row[i - 1].sx / 2 - 1e-4);
    }
    expect(placed(fillAt('stones', mazeLayout(world, []), MID, MID))).toHaveLength(0);
  });

  test('leaves stay on their ivy and under 9 m', () => {
    const { ivy } = fixtureLayout();
    let climbing = 0;
    for (const f of ivy) {
      const [cx, cz] = cellXY(f.cell), c = centreOf(cx, cz), on = ivyOn(layout, cx, cz, f.side)!;
      const reach = ivyReach(layout.seed, f.cell, f.side, on.hanging), m = fillAt('leaves', layout, cx, cz);
      const alongX = f.side === 'N' || f.side === 'S';
      for (const p of placed(m)) {
        const front = FACE - (alongX ? Math.abs(p.z - c.z) : Math.abs(p.x - c.x)); // the leaf's origin, out from the face
        expect(front).toBeGreaterThan(0.02); expect(front).toBeLessThan(0.2);
        for (const [a, b] of [[-LEAF_BOX.w / 2, 0], [LEAF_BOX.w / 2, 0], [-LEAF_BOX.w / 2, LEAF_BOX.h], [LEAF_BOX.w / 2, LEAF_BOX.h]]) {
          const o = p.o, x = m[o] * a + m[o + 4] * b + m[o + 12], y = m[o + 1] * a + m[o + 5] * b + m[o + 13], z = m[o + 2] * a + m[o + 6] * b + m[o + 14];
          const along = alongX ? x - c.x : z - c.z, off = alongX ? Math.abs(z - c.z) : Math.abs(x - c.x);
          expect(Math.abs(along - on.slide)).toBeLessThanOrEqual(IVY_HALF + 1e-4);
          expect(y).toBeLessThanOrEqual(LEAF_TOP + 1e-4); expect(y).toBeGreaterThan(0);
          if (on.hanging) expect(y).toBeGreaterThanOrEqual(CONFIG.WALL_H - reach - 1e-4); else expect(y).toBeLessThanOrEqual(reach + 1e-4);
          expect(off).toBeLessThanOrEqual(FACE + 0.4); expect(off).toBeGreaterThan(FACE - 0.4); // on the face (a corner may tuck behind it)
        }
      }
      if (!on.hanging) { climbing++; expect(placed(m).length).toBeGreaterThan(F.per.leaves / 2); }
    }
    expect(climbing).toBe(2);
    expect(placed(fill('leaves', 0, -8))).toHaveLength(0);  // no ivy in that cell
  });

  test('mist hangs in the cell\'s middle under 1.2 m', () => {
    for (let z = -28; z <= 8; z += 4) {
      const ps = placed(fill('mist', 0, z));
      expect(ps).toHaveLength(2);
      for (const p of ps) { expect(Math.abs(p.x)).toBeLessThan(1.3); expect(Math.abs(p.z - z)).toBeLessThan(1.3); expect(p.y).toBeLessThan(1.2); expect(p.y).toBeGreaterThan(0.5); }
      // Two sheets a cell, one ahead and one behind along the corridor.
      expect(Math.sign(ps[0].z - z)).not.toBe(Math.sign(ps[1].z - z));
    }
  });

  test('every matrix is finite, and an unused one is all zero', () => {
    const fixture = Array.from({ length: 10 }, (_, k) => [layout, ...cellAt(0, 8 - 4 * k)] as const);
    const cells = [...mazeCells(worldLayout).slice(0, 250).map(([x, y]) => [worldLayout, x, y] as const), ...fixture];
    for (const k of KIT_KINDS) for (const [lay, cx, cz] of cells) {
      {
        const m = new Float32Array(F.per[k] * 16).fill(9), t = new Float32Array(F.per[k] * 3).fill(9);
        fillCell(k, lay, cx, cz, F.per[k], m, 0, t);
        for (let o = 0; o < m.length; o += 16) {
          const block = m.subarray(o, o + 16);
          expect(block.every(Number.isFinite), k).toBe(true);
          if (block.every((v) => v === 0)) continue;
          expect([block[3], block[7], block[11], block[15]], k).toEqual([0, 0, 0, 1]);
          const c = t.subarray((o / 16) * 3, (o / 16) * 3 + 3);
          expect(Math.min(...c), k).toBeGreaterThanOrEqual(0); expect(Math.max(...c), k).toBeGreaterThan(0.01); expect(Math.max(...c), k).toBeLessThan(1.6);
        }
      }
    }
  });

  test('each instance\'s draws come from the seed: another seed lays the same cell otherwise', () => {
    const other = { ...worldLayout, seed: worldLayout.seed + 1 };
    const [cx, cz] = mazeCells(worldLayout).find(([x, y]) => DIRS.filter((d) => wallOn(worldLayout, x, y, d) && !bareOn(worldLayout, x, y, d)).length >= 2)!;
    expect(fillAt('rocks', other, cx, cz)).not.toEqual(fillAt('rocks', worldLayout, cx, cz));
  });
});

describe('the rubble and the plinth stones take the wall\'s colour (M11)', () => {
  test('a rock\'s and a stone\'s tint is a grey times stoneTint of its cell\'s zone, for the rock set they wear', () => {
    const rock = (MAZE_SETS.mazerock as TexelSet).flat;
    expect(ZONE_TINT[0]).toEqual([1, 1, 1]); // the Yard and off the grid: no zone
    SECTORS.forEach((z, i) => expect(ZONE_TINT[i + 1]).toEqual(stoneTint(z.wallColor, PAINT_FLAT.stone, rock, [0, 0, 0])));
    let seen = 0;
    const zones = new Set<number>();
    for (const [lay, cx, cz] of [...mazeCells(worldLayout).slice(0, 120).map(([x, y]) => [worldLayout, x, y] as const), [layout, ...cellAt(0, -16)] as const]) {
      const zone = zoneOf(lay, cx, cz), want = ZONE_TINT[zone];
      for (const [k, lo, hi] of [['rocks', 0.78, 1.05], ['stones', 0.9, 1.08]] as const) {
        const m = new Float32Array(F.per[k] * 16), t = new Float32Array(F.per[k] * 3);
        fillCell(k, lay, cx, cz, F.per[k], m, 0, t);
        for (const p of placed(m)) {
          const g = t[p.i * 3] / want[0];
          expect(g, k).toBeGreaterThanOrEqual(lo - 1e-5); expect(g, k).toBeLessThanOrEqual(hi + 1e-5);
          for (let c = 1; c < 3; c++) expect(t[p.i * 3 + c] / want[c], k).toBeCloseTo(g, 5);
          seen++; zones.add(zone);
        }
      }
    }
    expect(seen).toBeGreaterThan(1000); expect(zones.size).toBeGreaterThanOrEqual(3);
  });
});

describe('the kit\'s copies are the shapes\' and the maze\'s numbers', () => {
  test('the leaf\'s crop is Task 6\'s box of the blade, 162 × 148 of the 256 card; each leaf covers what the mockup\'s did', () => {
    expect(LEAF_BOX).toMatchObject({ ...IVY_LEAF_BOX, side: 256 });
    expect(LEAF_BOX).toMatchObject({ x0: 47, y0: 13, x1: 209, y1: 161 });
    expect(LEAF_BOX.w).toBeCloseTo(162 / 256, 10); expect(LEAF_BOX.h).toBeCloseTo(148 / 256, 10);
    const uv = ivyLeafUV();
    expect(LEAF_BOX.w).toBeCloseTo(uv.u1 - uv.u0, 10); expect(LEAF_BOX.h).toBeCloseTo(uv.v1 - uv.v0, 10);
    // The mockup's drawn leaf covered 0.37 of its card, the five-lobed one 0.15 (tests/render/gfx/mazeCards.test.ts).
    expect(LEAF_SCALE ** 2 * 0.15).toBeCloseTo(0.37, 10);
  });
  test('the narrowest curtain is 0.7 of today\'s IVY_W (maze.ts): the leaves keep inside it', () => {
    const src = readFileSync('src/render/maze.ts', 'utf8');
    const w = Number(/const IVY_W = ([\d.]+);/.exec(src)![1]);
    expect(src).toContain('const s = 0.7 + rng.next() * 0.6;');
    expect(IVY_HALF).toBeCloseTo((0.7 * w) / 2, 10);
  });
});

describe('nothing is allocated on the update path', () => {
  const src = readFileSync('src/render/maze/pure/kit.ts', 'utf8');
  const at = src.indexOf('// ---- the update path');
  test('fillCell and everything it calls make no array, object, closure or string', () => {
    expect(at).toBeGreaterThan(0);
    const code = src.slice(at).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).toMatch(/export function fillCell\(/);
    expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|\bivyOn\(|Math\.hypot\(/);
    expect(code).not.toMatch(/\breturn\s*[[{]/);
    // No array or object literal: a `[` that is not an index, a `{` that is not a block.
    expect(code).not.toMatch(/[=(,:?]\s*\[/);
    expect(code).not.toMatch(/[=(,:?]\s*\{/);
  });
});
