import { describe, expect, test } from 'vitest';
import { DIRS, N, cellXY, edgeOfSide, neighbor, type Dir } from '../../src/core/grid';
import { bfsDistances } from '../../src/core/pathfind';
import { NOTE_APART, isPermanentWall } from '../../src/core/placements';
import { rngFor } from '../../src/core/rng';
import { inSealed } from '../../src/core/sealed';
import { isYard } from '../../src/core/sectors';
import { wallsForState } from '../../src/core/shiftWalls';
import { createWorld, type World } from '../../src/core/world';

// Where the maze's notes hang (docs/superpowers/specs/2026-12-27-maze-by-day-design.md): what the walk meets, and what a
// note never hangs on.

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const worlds = new Map<number, World>();
const worldOf = (seed: number): World => {
  let w = worlds.get(seed);
  if (!w) worlds.set(seed, (w = createWorld(seed)));
  return w;
};
const day1 = (w: World) => wallsForState(w, w.states[0], { gatesClosed: false, openVaults: [], coreDoorOpen: false, locks: [] });
const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };

describe('the places', () => {
  test('hang on walls that never move, read from two open cells back, off everything that is taken', () => {
    for (const seed of SEEDS.slice(0, 12)) {
      const w = worldOf(seed), taken = new Set([...w.pages, ...w.hideSpots, w.exit].map((f) => `${f.cell}${f.side}`));
      const cells = new Set([...w.vaults.map((v) => v.cell), ...w.landmarks.map((l) => l.cell), ...w.burrows]);
      for (const s of w.notes) {
        const at = `seed ${seed} cell ${cellXY(s.cell)} ${s.side}`;
        expect(isYard(s.cell) || inSealed(w.base.sealed, s.cell) || cells.has(s.cell), at).toBe(false);
        expect(edgeOfSide(s.cell, s.side) >= 0 && isPermanentWall(w, s.cell, s.side), at).toBe(true);
        expect(isYard(neighbor(s.cell, s.side)), at).toBe(false);
        expect(taken.has(`${s.cell}${s.side}`), at).toBe(false);
        let c = s.cell;
        for (let i = 0; i < 2; i++) {
          expect(w.fixed[edgeOfSide(c, OPPOSITE[s.side])], at).toBe(0);
          c = neighbor(c, OPPOSITE[s.side]);
        }
      }
    }
  });

  test('are NOTE_APART steps or more from each other whatever moves, and the same for a seed', () => {
    const w = worldOf(3);
    expect(new Set(w.notes.map((s) => s.cell)).size).toBe(w.notes.length);
    for (const s of w.notes.slice(0, 200)) {
      const d = bfsDistances(w.fixed, [s.cell], NOTE_APART - 1);
      expect(w.notes.filter((o) => o.cell !== s.cell && d[o.cell] >= 0)).toEqual([]);
    }
    expect(createWorld(3).notes).toEqual(w.notes);
  });

  test('every gate has one within 60 m of walking', () => {
    for (const seed of SEEDS) {
      const w = worldOf(seed), walls = day1(w);
      for (const [name, e] of Object.entries(w.base.gateEdges)) {
        const d = bfsDistances(walls, [gateOut(w, e)], 15);
        expect(w.notes.some((s) => d[s.cell] >= 0), `seed ${seed} gate ${name}`).toBe(true);
      }
    }
  });
});

const gateOut = (w: World, edge: number): number => {
  for (let c = 0; c < N * N; c++) if (!isYard(c)) for (const d of DIRS) if (edgeOfSide(c, d) === edge) return c;
  throw new Error(`no maze cell at edge ${edge} of seed ${w.seed}`);
};

/** Someone who does not know the way: on at each step, turning at random, back only at a dead end. */
function wander(w: World, from: number, seconds: number, seed: number): { met: number; longest: number } {
  const walls = day1(w), rng = rngFor(seed, 'wanderer'), spots = new Map(w.notes.map((s) => [s.cell, s])), met = new Set<number>();
  let c = from, came = -1, since = 0, longest = 0;
  const step = 1.1; // a cell, 4 m, at a walk with looks round it
  for (let t = 0; t < seconds; t += step) {
    const ways = DIRS.map((d) => ({ n: neighbor(c, d), e: edgeOfSide(c, d) })).filter((x) => x.e >= 0 && walls[x.e] === 0 && !isYard(x.n));
    const on = ways.filter((x) => x.n !== came);
    const to = rng.pick(on.length > 0 ? on : ways);
    came = c;
    c = to.n;
    since += step;
    if (spots.has(c) && !met.has(c)) {
      met.add(c);
      since = 0;
    }
    longest = Math.max(longest, since);
  }
  return { met: met.size, longest };
}

test('a wanderer meets something new: five notes or more in three minutes, and about a minute at most without one', () => {
  const runs = SEEDS.map((seed) => wander(worldOf(seed), gateOut(worldOf(seed), worldOf(seed).base.gateEdges.N), 180, seed));
  const mid = (a: number[]): number => a.slice().sort((x, y) => x - y)[a.length >> 1]!;
  expect(mid(runs.map((r) => r.met))).toBeGreaterThanOrEqual(5);
  expect(mid(runs.map((r) => r.longest))).toBeLessThanOrEqual(62);
});
