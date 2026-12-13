import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { DIRS, MID, N, cellIdx, cellXY, edgeCells, edgeIsVertical, type Dir } from '../../../src/core/grid';
import { isPermanentWall } from '../../../src/core/placements';
import { isYard, sectorOfCell } from '../../../src/core/sectors';
import { createWorld } from '../../../src/core/world';
import {
  BURROW_CLEAR, FACE_SALT, IVY_REACH, IVY_STEPS, WALL_BITS, YARD_IVY_CLIMB, YARD_IVY_DROP, LAYOUT_GLSL, bareOn, burrowOn, faceDraw, fixtureLayout, ivyOn,
  ivyReach, ivyReachInto, mazeLayout, wallDistance, wallOn, zoneOf,
  type IvyFace,
} from '../../../src/render/maze/pure/layout';

const world = createWorld(7);
const none: IvyFace[] = [];
const l = mazeLayout(world, none);

describe('what never moves', () => {
  test('every wall that never moves is on both cells it stands between', () => {
    let bits = 0;
    for (let i = 0; i < l.cells.length; i += 4) for (const b of [1, 2, 4, 8]) if (l.cells[i] & b) bits++;
    const fixed = world.fixed.reduce((s, v) => s + v, 0), rim = 4 * N;
    expect(l.cells).toHaveLength(N * N * 4);
    expect(l.ivy).toHaveLength(N * N * 4);
    // Gates, vault doors and the core door are 0 in `fixed`, so they are not counted either.
    expect(bits).toBe(2 * fixed + rim);
  });

  test('it agrees with isPermanentWall on every side of every cell', () => {
    for (let c = 0; c < N * N; c++) {
      const [x, y] = cellXY(c);
      for (const d of DIRS) expect(wallOn(l, x, y, d), `${c}${d}`).toBe(isPermanentWall(world, c, d));
    }
  });

  test('nothing that moves is a wall: shift walls at either rest, gates, vault doors, the core door, lock passages', () => {
    // An edge's wall bit, read from both of the cells it divides.
    const edgeWall = (e: number) => {
      const [a, b] = edgeCells(e);
      const side: Dir = edgeIsVertical(e) ? 'E' : 'S', back: Dir = edgeIsVertical(e) ? 'W' : 'N';
      const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
      const on = wallOn(l, ax, ay, side);
      expect(wallOn(l, bx, by, back)).toBe(on);
      return on;
    };
    expect(world.shiftWalls.length).toBeGreaterThan(0);
    for (const sw of world.shiftWalls) for (const e of sw.edges) expect(edgeWall(e)).toBe(false);
    for (const e of Object.values(world.base.gateEdges)) expect(edgeWall(e)).toBe(false);
    for (const v of world.vaults) expect(edgeWall(v.door)).toBe(false);
    expect(edgeWall(world.base.sealed.door)).toBe(false);
    expect(world.passages.length).toBeGreaterThan(0);
    for (const p of world.passages) expect(edgeWall(p.edge)).toBe(false);
  });
});

describe('what stays bare', () => {
  test("pages, hide spots, the exit and every landmark's cell are bare (Review Focus 3)", () => {
    for (const f of [...world.pages.filter((p) => p.cell >= 0), ...world.hideSpots, world.exit]) {
      const [x, y] = cellXY(f.cell);
      expect(bareOn(l, x, y, f.side)).toBe(true);
    }
    for (const m of world.landmarks) {
      const [x, y] = cellXY(m.cell);
      for (const d of DIRS) expect(bareOn(l, x, y, d)).toBe(true);
    }
  });

  test('most other faces are not bare', () => {
    let bare = 0;
    for (let i = 0; i < l.cells.length; i += 4) for (const b of [16, 32, 64, 128]) if (l.cells[i] & b) bare++;
    expect(bare).toBeGreaterThan(0);
    expect(bare).toBeLessThan(N * N);
  });
});

describe('lock faces (SR-6b)', () => {
  test('both cells of every border passage are bare on the facing side, and the passage is no wall', () => {
    expect(world.passages.length).toBeGreaterThan(0);
    for (const p of world.passages) {
      const [a, b] = edgeCells(p.edge);
      const side: Dir = edgeIsVertical(p.edge) ? 'E' : 'S', back: Dir = edgeIsVertical(p.edge) ? 'W' : 'N';
      const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
      expect(bareOn(l, ax, ay, side), `${p.edge}`).toBe(true);
      expect(bareOn(l, bx, by, back), `${p.edge}`).toBe(true);
      expect(wallOn(l, ax, ay, side)).toBe(false);
      expect(wallOn(l, bx, by, back)).toBe(false);
    }
  });
});

describe('door faces (the stone ruling on stage 3 Task 14\'s stop)', () => {
  test('both cells of every vault door and of the core door are bare on the facing side, and the door is no wall', () => {
    const doors = [...world.vaults.map((v) => v.door), world.base.sealed.door];
    expect(doors.length).toBeGreaterThan(1);
    for (const e of doors) {
      const [a, b] = edgeCells(e);
      const side: Dir = edgeIsVertical(e) ? 'E' : 'S', back: Dir = edgeIsVertical(e) ? 'W' : 'N';
      const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
      // A shut door stands across the passage: nothing of the kit's, a plinth stone's end included, is in its way.
      expect(bareOn(l, ax, ay, side), `${e}`).toBe(true);
      expect(bareOn(l, bx, by, back), `${e}`).toBe(true);
      expect(wallOn(l, ax, ay, side)).toBe(false);
      expect(wallOn(l, bx, by, back)).toBe(false);
    }
  });
});

describe('zones, burrows and bytes', () => {
  test('the Yard is zone 0; every other cell its zone + 1', () => {
    let yard = 0;
    for (let c = 0; c < N * N; c++) {
      const [x, y] = cellXY(c);
      if (isYard(c)) { yard++; expect(zoneOf(l, x, y)).toBe(0); } else expect(zoneOf(l, x, y)).toBe(sectorOfCell(c) + 1);
    }
    expect(yard).toBe((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) ** 2);
  });

  test('each corner byte records the two neighbouring ends right up to the outer boundary', () => {
    const mismatches: number[] = [];
    for (let c = 0; c < N * N; c++) {
      const [x, z] = cellXY(c);
      let want = 0;
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
        if (wallOn(l, x + dx, z, dz < 0 ? 'N' : 'S') || wallOn(l, x, z + dz, dx < 0 ? 'W' : 'E')) {
          want |= 1 << ((dx > 0 ? 1 : 0) + (dz > 0 ? 2 : 0));
        }
      }
      if (l.cells[c * 4 + 3] !== want) mismatches.push(c);
    }
    expect(mismatches).toEqual([]);
  });

  test('burrow cells are marked, and nothing else (F-16)', () => {
    expect(world.burrows.length).toBeGreaterThan(0);
    const set = new Set(world.burrows);
    for (let c = 0; c < N * N; c++) { const [x, y] = cellXY(c); expect(burrowOn(l, x, y), `${c}`).toBe(set.has(c)); }
    expect(burrowOn(l, -1, 0)).toBe(false);
    expect(burrowOn(l, 0, N)).toBe(false);
    expect(BURROW_CLEAR).toBe(1.9);
  });

  test('the same world gives the same bytes; another seed gives others', () => {
    const again = mazeLayout(world, none);
    expect(Buffer.from(again.cells).equals(Buffer.from(l.cells))).toBe(true);
    const other = mazeLayout({ ...world, seed: world.seed + 1 }, none);
    expect(Buffer.from(other.cells).equals(Buffer.from(l.cells))).toBe(false);
    // Only the hashed byte differs: walls, bare faces and zones come from the world.
    for (let i = 0; i < l.cells.length; i += 4) { expect(other.cells[i]).toBe(l.cells[i]); expect(other.cells[i + 1]).toBe(l.cells[i + 1]); }
    let differ = 0;
    for (let i = 2; i < l.cells.length; i += 4) if (other.cells[i] !== l.cells[i]) differ++;
    expect(differ).toBeGreaterThan(N * N * 0.9);
  });

  test("the cell's own byte spreads over 0..255", () => {
    const seen = new Set<number>();
    for (let i = 2; i < l.cells.length; i += 4) seen.add(l.cells[i]);
    expect(seen.size).toBeGreaterThan(250);
  });
});

describe('off the grid (Review Focus 2)', () => {
  test('there is no wall, every face is bare, and the zone is 0', () => {
    for (const [x, y] of [[-1, 0], [0, -1], [N, 3], [3, N], [1e9, -1e9], [NaN, 2], [0.5, 1], [Infinity, 0]]) {
      for (const d of DIRS) {
        expect(wallOn(l, x, y, d)).toBe(false);
        expect(bareOn(l, x, y, d)).toBe(true);
        expect(ivyOn(l, x, y, d)).toBeNull();
      }
      expect(zoneOf(l, x, y)).toBe(0);
    }
  });

  test('wallDistance stands anywhere without throwing or NaN: the Yard, the outer wall, beyond the exit', () => {
    expect(Number.isFinite(wallDistance(l, 1e9, NaN))).toBe(true);
    expect(wallDistance(l, 1e9, NaN)).toBe(2);
    expect(wallDistance(l, Infinity, -Infinity)).toBe(2);
    expect(wallDistance(l, 0, 0)).toBe(2); // the Yard's middle: no walls
    const edge = (N - 1 - MID) * CONFIG.CELL;
    for (const [x, z] of [[edge + 50, 0], [0, -edge - 50], [edge + 2, edge + 2], [-edge - 0.3, 5]]) {
      const d = wallDistance(l, x, z);
      expect(Number.isFinite(d)).toBe(true);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(2);
    }
    // Beyond the exit: the exit's cell on the rim, a few metres past its wall.
    const [ex, ey] = cellXY(world.exit.cell);
    const ox = (ex - MID) * CONFIG.CELL, oz = (ey - MID) * CONFIG.CELL;
    const out = { N: [0, -8], E: [8, 0], S: [0, 8], W: [-8, 0] }[world.exit.side as Dir];
    expect(Number.isFinite(wallDistance(l, ox + out[0], oz + out[1]))).toBe(true);
  });

  test('wallDistance is 0..2 over a sweep of the whole grid', () => {
    const half = (N / 2) * CONFIG.CELL + 6;
    for (let x = -half; x <= half; x += 13.7) for (let z = -half; z <= half; z += 11.3) {
      const d = wallDistance(l, x, z);
      expect(d >= 0 && d <= 2).toBe(true);
    }
  });
});

describe('ivy', () => {
  test('ivy is written a byte a side, its slide within a 64th of the reach', () => {
    const [x, y] = [10, 12], cell = cellIdx(x, y);
    const il = mazeLayout(world, [{ cell, side: 'E', hanging: true, slide: 0.7, scale: 1 }]);
    expect(ivyOn(il, x, y, 'E')!.hanging).toBe(true);
    expect(ivyOn(il, x, y, 'E')!.slide).toBeCloseTo(0.7, 1);
    expect(ivyOn(il, x, y, 'N')).toBeNull();
    expect(il.ivy[cell * 4 + 1] & 128).toBe(128);
    expect(il.ivy[cell * 4 + 1] & 64).toBe(64);
  });

  test('every slide and both kinds round-trip within a 64th of the reach, and never leave 0..63', () => {
    for (const hanging of [true, false]) for (let s = -IVY_REACH; s <= IVY_REACH + 1e-9; s += 0.1) {
      const il = mazeLayout(world, [{ cell: cellIdx(3, 3), side: 'W', hanging, slide: s, scale: 1 }]);
      const o = ivyOn(il, 3, 3, 'W')!;
      expect(o.hanging).toBe(hanging);
      expect(Math.abs(o.slide - s)).toBeLessThanOrEqual((2 * IVY_REACH) / 63 / 2 + 1e-9);
    }
    // Out-of-range slides clamp to the ends.
    const wide = mazeLayout(world, [{ cell: cellIdx(3, 3), side: 'N', hanging: false, slide: 9, scale: 1 }]);
    expect(ivyOn(wide, 3, 3, 'N')!.slide).toBeCloseTo(IVY_REACH, 5);
  });

  test('an ivy face with no cell on the grid is ignored', () => {
    const il = mazeLayout(world, [{ cell: -1, side: 'N', hanging: true, slide: 0, scale: 1 }, { cell: N * N, side: 'N', hanging: true, slide: 0, scale: 1 }]);
    expect(il.ivy.every((v) => v === 0)).toBe(true);
  });

  test('ivyReach: a hash of the face and the seed, in the mockup\'s ranges (F-5, M10)', () => {
    const hang = new Set<number>();
    for (let f = 0; f < 500; f++) {
      const cell = f >> 2, side = DIRS[f & 3];
      const d = ivyReach(7, cell, side, true), c = ivyReach(7, cell, side, false);
      expect(d).toBeGreaterThanOrEqual(14); expect(d).toBeLessThanOrEqual(29);
      expect(c).toBeGreaterThanOrEqual(3); expect(c).toBeLessThanOrEqual(9);
      expect(ivyReach(7, cell, side, true)).toBe(d);
      hang.add(Math.round(d));
    }
    expect(hang.size).toBeGreaterThan(8);
    // The seed and the face both matter; the cell and side are two parts of one face index.
    expect(ivyReach(8, 100, 'N', true)).not.toBe(ivyReach(7, 100, 'N', true));
    expect(ivyReach(7, 100, 'E', true)).not.toBe(ivyReach(7, 100, 'N', true));
    expect(ivyReach(7, 101, 'N', true)).not.toBe(ivyReach(7, 100, 'N', true));
  });

  test('a face looking into the Yard reaches further, by the same draw', () => {
    expect(YARD_IVY_DROP).toEqual([22, 29]); expect(YARD_IVY_CLIMB).toEqual([6, 12]);
    const out = new Float64Array(2);
    for (let f = 0; f < 500; f++) {
      const cell = f >> 2, side = DIRS[f & 3];
      const d = ivyReach(7, cell, side, true, true), c = ivyReach(7, cell, side, false, true);
      expect(d).toBeGreaterThanOrEqual(22); expect(d).toBeLessThanOrEqual(29);
      expect(c).toBeGreaterThanOrEqual(6); expect(c).toBeLessThanOrEqual(12);
      expect((d - 22) / 7).toBeCloseTo((ivyReach(7, cell, side, true) - 14) / 15, 12);
      expect((c - 6) / 6).toBeCloseTo((ivyReach(7, cell, side, false) - 3) / 6, 12);
      ivyReachInto(out, 0, 7, cell, side, true, true); ivyReachInto(out, 1, 7, cell, side, false, true);
      expect(out[0]).toBe(d); expect(out[1]).toBe(c);
      ivyReachInto(out, 0, 7, cell, side, true);
      expect(out[0]).toBe(ivyReach(7, cell, side, true)); // no yard: today's
    }
  });

  test("faceDraw is the face's own draw", () => {
    for (let f = 0; f < 200; f++) {
      const cell = f >> 2, side = DIRS[f & 3], u = faceDraw(7, cell, side, FACE_SALT.hang);
      expect(u).toBeGreaterThanOrEqual(0); expect(u).toBeLessThan(1);
      expect(faceDraw(7, cell, side, FACE_SALT.hang)).toBe(u);
      expect((ivyReach(7, cell, side, true) - 14) / 15).toBeCloseTo(u, 12);
      expect((ivyReach(7, cell, side, false) - 3) / 6).toBeCloseTo(faceDraw(7, cell, side, FACE_SALT.climb), 12);
    }
    const u = faceDraw(7, 100, 'N', FACE_SALT.yardPick);
    expect(faceDraw(8, 100, 'N', FACE_SALT.yardPick)).not.toBe(u);
    expect(faceDraw(7, 101, 'N', FACE_SALT.yardPick)).not.toBe(u);
    expect(faceDraw(7, 100, 'E', FACE_SALT.yardPick)).not.toBe(u);
    expect(faceDraw(7, 100, 'N', FACE_SALT.yardScale)).not.toBe(u);
    expect(new Set(Object.values(FACE_SALT)).size).toBe(6);
  });
});

describe('the fixture', () => {
  test("the fixture is the mockup's corridor", () => {
    const f = fixtureLayout();
    expect(f.walls).toHaveLength(32);
    expect(f.ivy).toHaveLength(5);
    expect(wallDistance(f.layout, 0, 0)).toBeCloseTo(1.7, 5);
    expect(wallDistance(f.layout, 1.7, 0)).toBeCloseTo(0, 5);
    expect(wallDistance(f.layout, -4, -12)).toBeCloseTo(1.7, 5); // in the side opening, its own walls
    expect(wallDistance(f.layout, 0, -12)).toBeCloseTo(1.7, 5); // the east wall; the west is open
  });

  test('its walls, zone and ivy', () => {
    const f = fixtureLayout();
    // Every wall stands on the grid's cell edges: x and z are multiples of 2 m, one of them odd.
    for (const w of f.walls) {
      const a = Math.round(w.x / 2), b = Math.round(w.z / 2);
      expect(a * 2).toBeCloseTo(w.x, 9); expect(b * 2).toBeCloseTo(w.z, 9);
      expect(Math.abs(a % 2)).toBe(w.alongX ? 0 : 1);
      expect(Math.abs(b % 2)).toBe(w.alongX ? 1 : 0);
    }
    const [cx, cy] = [MID, MID];
    expect(zoneOf(f.layout, cx, cy)).toBe(2); // zone 1, stored + 1
    for (const i of f.ivy) expect(ivyOn(f.layout, ...cellXY(i.cell), i.side)).not.toBeNull();
    expect(f.ivy.filter((i) => i.hanging)).toHaveLength(3);
    const at = (z: number, side: Dir) => f.ivy.find((i) => i.cell === cellIdx(MID, MID + z / CONFIG.CELL) && i.side === side);
    expect(at(-4, 'E')?.hanging).toBe(true);
    expect(at(-20, 'W')?.hanging).toBe(true);
    expect(at(-28, 'N')?.hanging).toBe(true);
    expect(at(4, 'W')?.hanging).toBe(false);
    expect(at(-16, 'E')?.hanging).toBe(false);
    // Each ivy face is on a wall.
    for (const i of f.ivy) expect(wallOn(f.layout, ...cellXY(i.cell), i.side)).toBe(true);
    // The corridor's west opening at z = -12 and the east opening at z = -28 are open.
    expect(wallOn(f.layout, MID, MID - 3, 'W')).toBe(false);
    expect(wallOn(f.layout, MID, MID - 7, 'E')).toBe(false);
    expect(wallOn(f.layout, MID, MID - 7, 'N')).toBe(true);
    expect(wallOn(f.layout, MID, MID + 2, 'S')).toBe(true);
    expect(wallOn(f.layout, MID - 2, MID - 3, 'W')).toBe(true);
    expect(wallOn(f.layout, MID + 3, MID - 7, 'E')).toBe(true);
    expect(burrowOn(f.layout, MID, MID)).toBe(false);
  });

  test('a corner square counts where a neighbour\'s wall ends', () => {
    const f = fixtureLayout();
    // Standing in the corridor at the west opening (z = -12), beside the dead end's wall ends.
    const d = wallDistance(f.layout, -1.7, -12 - 1.7);
    expect(d).toBeCloseTo(0, 5);
    expect(wallDistance(f.layout, -1.0, -12 - 1.0)).toBeCloseTo(Math.hypot(0.7, 0.7), 5);
  });
});

describe('the shader', () => {
  test('reads the texture the layout is written into, nearest, n wide and 2n high', () => {
    expect(LAYOUT_GLSL).toContain('uniform sampler2D tLayout');
    expect(LAYOUT_GLSL).toContain('uniform float uLayoutN');
    expect(LAYOUT_GLSL).toContain('vec4 mazeCell(vec2 xz)');
    expect(LAYOUT_GLSL).toContain('vec4 mazeIvy(vec2 xz)');
    expect(LAYOUT_GLSL).toContain('float wallDist(vec2 xz)');
    expect(LAYOUT_GLSL).toContain(String(MID));
    expect(LAYOUT_GLSL).toContain('1.7');
    expect(LAYOUT_GLSL).not.toContain('NaN');
    expect(LAYOUT_GLSL.match(/uniform /g)).toHaveLength(2); // exactly the two the caller must not declare again
  });

  test('the bit masks are the TypeScript ones, in N 1, E 2, S 4, W 8 order, and wallDist uses only the names', () => {
    const consts = [...LAYOUT_GLSL.matchAll(/const float LAYOUT_WALL_([NESW]) = ([0-9.]+);/g)].map((m) => [m[1], Number(m[2])]);
    expect(consts).toEqual([['N', WALL_BITS.N], ['E', WALL_BITS.E], ['S', WALL_BITS.S], ['W', WALL_BITS.W]]);
    expect(consts.map(([, v]) => v)).toEqual([1, 2, 4, 8]);
    const body = LAYOUT_GLSL.slice(LAYOUT_GLSL.indexOf('float wallDist('));
    expect(body).not.toMatch(/layoutHas\([^)]*, [0-9]/);
    // Each side is read with its own mask. The fourth byte supplies the corners.
    for (const s of ['N', 'S', 'W', 'E']) expect(body).toContain(`layoutHas(own, LAYOUT_WALL_${s})`);
    expect(body).toContain('int ends = int(cell.a * 255.0 + 0.5);');
  });

  test('wallDist never reads the neighbours and can reuse an existing cell sample', () => {
    const body = LAYOUT_GLSL.slice(LAYOUT_GLSL.indexOf('float wallDist('));
    expect(body).not.toContain('layoutRed(');
    expect(body).not.toContain('texture2D');
    expect(body.match(/mazeCell\(/g)).toHaveLength(1);
    expect(body).toContain('return wallDist(xz, mazeCell(xz));');
  });

  test('the ivy constants are written from the TypeScript ones', () => {
    expect(LAYOUT_GLSL).toContain(`const float LAYOUT_IVY_REACH = ${IVY_REACH};`);
    expect(LAYOUT_GLSL).toContain(`const float LAYOUT_IVY_STEPS = ${IVY_STEPS}.0;`);
    expect(IVY_STEPS).toBe(63);
  });
});
