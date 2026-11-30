import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { N, SIDE_UNIT, cellCenter, cellIdx, type Dir } from '../../src/core/grid';
import { generateBaseMaze } from '../../src/core/mazeGen';
import { isYard } from '../../src/core/sectors';
import { boxAt } from '../../src/core/wallBoxes';
import {
  BURROW_ORIGIN, burrowBoxes, burrowCells, burrowStart, burrowWalls, heartSpot, isBelow, linked, mouthAt, oilStep,
  sleeperSpots, stirRadius, stirStep, upSpot, woken, type Stirrer,
} from '../../src/story/burrow';

// Task 1's GARDEN_SPOT (story/deep.ts) is not merged yet: the garden's off-grid spot, as the plan gives it.
const GARDEN_SPOT = { x: 1000, z: 0 };

const cells = burrowCells();
const indexOf = (cx: number, cy: number): number => cells.findIndex((c) => c.cx === cx && c.cy === cy);
const near = (a: { x: number; z: number; yaw?: number }, b: { x: number; z: number; yaw?: number }): void => {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.z).toBeCloseTo(b.z, 9);
  if (b.yaw !== undefined) expect(a.yaw).toBeCloseTo(b.yaw, 9);
};
const centreOf = (i: number) => ({
  x: BURROW_ORIGIN.x + cells[i].cx * CONFIG.CELL,
  z: BURROW_ORIGIN.z + cells[i].cy * CONFIG.CELL,
});

describe('the shape', () => {
  test('39 cells, none the same', () => {
    expect(cells.length).toBe(39);
    expect(new Set(cells.map((c) => `${c.cx},${c.cy}`)).size).toBe(39);
  });

  test('path cell 24, the branch end and path cell 31', () => {
    expect(cells[24]).toEqual({ cx: 2, cy: -12 });
    expect(cells[34]).toEqual({ cx: 5, cy: -12 });
    expect(cells[31]).toEqual({ cx: 0, cy: -17 });
  });

  test('a walk from cell 0 reaches all 39', () => {
    const seen = new Set([0]);
    const todo = [0];
    while (todo.length) {
      const a = todo.pop()!;
      for (let b = 0; b < cells.length; b++) if (!seen.has(b) && linked(a, b)) (seen.add(b), todo.push(b));
    }
    expect(seen.size).toBe(39);
  });

  test("cell 0's only link is to cell 1, its north neighbour", () => {
    const links = cells.map((_, b) => b).filter((b) => linked(0, b));
    expect(links).toEqual([1]);
    expect(cells[1]).toEqual({ cx: 0, cy: -1 });
  });
});

describe('closed', () => {
  const walls = burrowWalls();
  const wallAt = (x: number, z: number): number => walls.filter((w) => Math.abs(w.x - x) < 1e-9 && Math.abs(w.z - z) < 1e-9).length;

  test('every side is a link or a wall, never both', () => {
    cells.forEach((c, i) => {
      for (const d of ['N', 'E', 'S', 'W'] as Dir[]) {
        const [dx, dz] = SIDE_UNIT[d];
        const j = indexOf(c.cx + dx, c.cy + dz);
        const link = j >= 0 && linked(i, j);
        const wall = wallAt(c.cx * CONFIG.CELL + (dx * CONFIG.CELL) / 2, c.cy * CONFIG.CELL + (dz * CONFIG.CELL) / 2);
        expect(link || wall > 0).toBe(true);
        expect(link && wall > 0).toBe(false);
      }
    });
  });

  test('no two walls share a centre', () => {
    expect(new Set(walls.map((w) => `${w.x},${w.z}`)).size).toBe(walls.length);
  });
});

describe('the boxes', () => {
  test("the start's south and east sides", () => {
    const got = burrowBoxes(-1000, 0);
    expect(got).toContainEqual(boxAt(-1000, 2, 'x'));
    expect(got).toContainEqual(boxAt(-998, 0, 'z'));
  });

  test('every box lies within 8 m of the point asked', () => {
    const pts = cells.flatMap((_, i) => {
      const c = centreOf(i);
      return [c, { x: c.x + 1.9, z: c.z - 1.9 }, { x: c.x - 1.9, z: c.z + 1.9 }];
    });
    for (const p of pts) {
      const got = burrowBoxes(p.x, p.z);
      expect(got.length).toBeGreaterThan(0);
      for (const b of got)
        for (const [x, z] of [[b.minX, b.minZ], [b.minX, b.maxZ], [b.maxX, b.minZ], [b.maxX, b.maxZ]])
          expect(Math.hypot(x - p.x, z - p.z)).toBeLessThanOrEqual(8);
    }
  });
});

describe('the spots', () => {
  test('start, up, heart and the first sleeper', () => {
    near(burrowStart(), { x: -1000, z: 0, yaw: 0 });
    near(upSpot(), { x: -980, z: -48 });
    near(heartSpot(), { x: -998, z: -74, yaw: 0 });
    near(sleeperSpots()[0], { x: -992, z: -17.1, yaw: Math.PI });
    expect(sleeperSpots().length).toBe(5);
  });
});

describe('isBelow', () => {
  test('true at every cell centre and the way up', () => {
    cells.forEach((_, i) => {
      const c = centreOf(i);
      expect(isBelow(c.x, c.z)).toBe(true);
    });
    expect(isBelow(upSpot().x, upSpot().z)).toBe(true);
  });

  test('false at the origin, the garden and the maze', () => {
    expect(isBelow(0, 0)).toBe(false);
    expect(isBelow(GARDEN_SPOT.x, GARDEN_SPOT.z)).toBe(false);
    const mid = (N - 1) / 2;
    for (const [x, y] of [[0, 0], [N - 1, 0], [0, N - 1], [N - 1, N - 1], [mid, mid], [0, mid], [mid, 0]]) {
      const c = cellCenter(cellIdx(x, y));
      expect(isBelow(c.x, c.z)).toBe(false);
    }
  });
});

describe('mouthAt', () => {
  for (const seed of [1, 2, 3])
    test(`seed ${seed}: the sealed block's outer cell, facing away from its door`, () => {
      const base = generateBaseMaze(seed);
      const m = mouthAt({ base });
      const out = cellCenter(base.sealed.outside), inn = cellCenter(base.sealed.inside);
      near(m, out);
      const fx = Math.sin(m.yaw), fz = -Math.cos(m.yaw);
      const dx = (out.x - inn.x) / CONFIG.CELL, dz = (out.z - inn.z) / CONFIG.CELL;
      expect(fx).toBeCloseTo(dx, 9);
      expect(fz).toBeCloseTo(dz, 9);
      expect(isYard(base.sealed.outside)).toBe(false);
    });
});

describe('the stir', () => {
  const at = (x: number, z: number, crouched: boolean, sprinting = false, lantern = false): Stirrer => ({ x, z, crouched, sprinting, lantern });

  test('the reach', () => {
    expect(stirRadius(at(0, 0, true))).toBe(1.5);
    expect(stirRadius(at(0, 0, false))).toBe(3.5);
    expect(stirRadius(at(0, 0, false, true))).toBe(9);
    expect(stirRadius(at(0, 0, true, false, true))).toBe(4.5);
    expect(stirRadius(at(0, 0, false, false, true))).toBe(6.5);
  });

  test('rises within reach, and wakes at 1.5', () => {
    const s = sleeperSpots()[0];
    const p = at(s.x + 1, s.z, true);
    const a = stirStep([0], p, 1.4);
    expect(a[0]).toBeCloseTo(1.4, 9);
    expect(woken(a)).toBe(-1);
    const b = stirStep(a, p, 0.2);
    expect(b[0]).toBeCloseTo(1.6, 9);
    expect(woken(b)).toBe(0);
  });

  test('falls out of reach, never below 0', () => {
    const p = at(0, 0, false);
    expect(stirStep([1], p, 2)).toEqual([0]);
    expect(stirStep([0.2], p, 2)).toEqual([0]);
  });

  describe('getting past the first sleeper', () => {
    const pass = (z: number, crouched: boolean, speed: number): number[] => {
      const dt = 0.05;
      let levels = [0];
      const peaks: number[] = [];
      for (let x = -996; x <= -988; x += speed * dt) {
        levels = stirStep(levels, at(x, z, crouched), dt);
        peaks.push(levels[0]);
      }
      return peaks;
    };

    test('crouched along the far wall: nothing', () => {
      expect(Math.max(...pass(-16 + 1.35, true, 1.8))).toBe(0);
    });

    test('crouched along the centre line: rises, never wakes', () => {
      const peaks = pass(-16, true, 1.8);
      expect(Math.max(...peaks)).toBeLessThanOrEqual(1.2);
      expect(peaks.every((v) => woken([v]) === -1)).toBe(true);
    });

    test('walking along the far wall: rises, never wakes', () => {
      const peaks = pass(-16 + 1.35, false, 4);
      expect(Math.max(...peaks)).toBeLessThanOrEqual(1.35);
      expect(peaks.every((v) => woken([v]) === -1)).toBe(true);
    });

    test('walking along the centre line: wakes', () => {
      const peaks = pass(-16, false, 4);
      expect(peaks.some((v) => woken([v]) === 0)).toBe(true);
    });
  });
});

describe('the oil', () => {
  test('burns only while lit, never below 0', () => {
    expect(oilStep(90, true, 1)).toBe(89);
    expect(oilStep(90, false, 1)).toBe(90);
    expect(oilStep(0.5, true, 1)).toBe(0);
  });
});
