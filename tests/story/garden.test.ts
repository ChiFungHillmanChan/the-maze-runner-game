import { describe, expect, test } from 'vitest';
import { gardenPlan, type Rect } from '../../src/story/garden';

// The garden's plan (stage 10 Task 5): what ending 14's top view is drawn from. A square of hedges with one gate, rings
// inside it that make the path wind, six beds and the tree.

const g = gardenPlan();
const half = g.size / 2;
const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const hedged = (x: number, z: number): boolean => g.hedges.some((h) => inRect(h, x, z));
const overlap = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
/** Whether the segment from (x, z0) to (x, z1), straight north or south, passes through `r`. */
const crossed = (r: Rect, x: number, z0: number, z1: number): boolean => x > r.x0 && x < r.x1 && Math.max(z0, z1) > r.z0 && Math.min(z0, z1) < r.z1;

describe('the garden plan', () => {
  test('it is 36 m square, every rectangle the right way round and inside it, and the same plan every call', () => {
    expect(g.size).toBe(36);
    expect(gardenPlan()).toBe(g);
    for (const r of [...g.hedges, ...g.beds, g.gate]) {
      expect(r.x1).toBeGreaterThan(r.x0);
      expect(r.z1).toBeGreaterThan(r.z0);
      expect(Math.max(Math.abs(r.x0), Math.abs(r.x1), Math.abs(r.z0), Math.abs(r.z1))).toBeLessThanOrEqual(half);
    }
    // No two hedges overlap: their tops would lie in one plane.
    g.hedges.forEach((a, i) => g.hedges.slice(i + 1).forEach((b) => expect(overlap(a, b), `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(false)));
  });

  test('the outer hedge rings the square, but for a 3 m gate in the middle of its south side', () => {
    expect(g.gate).toEqual({ x0: -1.5, z0: half - 1, x1: 1.5, z1: half });
    for (let a = -half + 0.5; a < half; a += 0.5) {
      expect(hedged(a, -half + 0.5), `north ${a}`).toBe(true);
      expect(hedged(-half + 0.5, a), `west ${a}`).toBe(true);
      expect(hedged(half - 0.5, a), `east ${a}`).toBe(true);
      expect(hedged(a, half - 0.5), `south ${a}`).toBe(Math.abs(a) >= 1.5);
    }
    expect(g.hedges.some((h) => overlap(h, g.gate))).toBe(false);
  });

  test('six beds, each inside the square and clear of every hedge; the tree is at the centre, 2 m in radius', () => {
    expect(g.beds).toHaveLength(6);
    for (const b of g.beds) {
      expect(Math.max(Math.abs(b.x0), Math.abs(b.x1), Math.abs(b.z0), Math.abs(b.z1))).toBeLessThan(half);
      expect(g.hedges.some((h) => overlap(h, b)), JSON.stringify(b)).toBe(false);
      expect(overlap(b, g.gate)).toBe(false);
    }
    g.beds.forEach((a, i) => g.beds.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
    expect(g.tree).toEqual({ x: 0, z: 0, r: 2 });
  });

  test('the path winds: a walk from the gate reaches the tree round the hedges, and the straight line there crosses two of them', () => {
    const from = { x: (g.gate.x0 + g.gate.x1) / 2, z: (g.gate.z0 + g.gate.z1) / 2 };
    // A walk on a 0.5 m raster, a step north, east, south or west at a time, never onto a hedge or out of the square.
    const step = 0.5, n = g.size / step + 1;
    const at = (i: number): number => -half + i * step;
    const idx = (x: number): number => Math.round((x + half) / step);
    const seen = new Uint8Array(n * n);
    const queue: [number, number][] = [[idx(from.x), idx(from.z)]];
    seen[queue[0][1] * n + queue[0][0]] = 1;
    let reached = false, steps = 0;
    const dist = new Map<number, number>([[queue[0][1] * n + queue[0][0], 0]]);
    for (let q = 0; q < queue.length && !reached; q++) {
      const [i, j] = queue[q];
      const d = dist.get(j * n + i)!;
      if (Math.hypot(at(i) - g.tree.x, at(j) - g.tree.z) <= 2.5) {
        reached = true;
        steps = d;
        break;
      }
      for (const [di, dj] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= n || b >= n || seen[b * n + a] || hedged(at(a), at(b))) continue;
        seen[b * n + a] = 1;
        dist.set(b * n + a, d + 1);
        queue.push([a, b]);
      }
    }
    expect(reached).toBe(true);
    // Round two rings: far longer than the 17.5 m straight there.
    expect(steps * step).toBeGreaterThan(60);
    expect(g.hedges.filter((h) => crossed(h, from.x, from.z, g.tree.z)).length).toBeGreaterThanOrEqual(2);
  });
});
