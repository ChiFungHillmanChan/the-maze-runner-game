import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT, DIRS, EDGE_COUNT, MID, YARD_CENTRE, cellIdx, edgeBetween, edgeOfSide } from '../../src/core/grid';
import { generateBaseMaze } from '../../src/core/mazeGen';
import { astar, bfsDistances } from '../../src/core/pathfind';
import { rngFor } from '../../src/core/rng';
import { inSealed } from '../../src/core/sealed';
import { isYard, ringDist } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';

/** The run's own walls (RunState) with the core door never opened. */
const SHUT = { coreDoorOpen: false };

const open = new Uint8Array(EDGE_COUNT);
/** The cell `dx` east and `dy` south of the grid's middle cell. */
const at = (dx: number, dy: number) => cellIdx(MID + dx, MID + dy);
const CORNER = cellIdx(0, 0);

test('astar', () => { expect(astar(open, at(0, 0), at(3, 0))).toHaveLength(4); });

test('astar includes both ends; a cell to itself is a one-cell path', () => {
  const p = astar(open, at(-3, 0), at(-1, 2))!;
  expect(p[0]).toBe(at(-3, 0));
  expect(p[p.length - 1]).toBe(at(-1, 2));
  expect(astar(open, at(4, 4), at(4, 4))).toEqual([at(4, 4)]);
});

test('astar returns null for a walled-off target', () => {
  const w = new Uint8Array(EDGE_COUNT);
  const t = at(5, 5);
  for (const d of DIRS) w[edgeOfSide(t, d)] = 1;
  expect(astar(w, CORNER, t)).toBeNull();
  expect(astar(w, t, CORNER)).toBeNull();
});

test('astar on a real maze: shortest, and every step crosses an open edge', () => {
  const walls = generateBaseMaze(7).walls;
  const rng = rngFor(7, 'astar-test');
  for (let i = 0; i < 40; i++) {
    const from = rng.int(CELL_COUNT), to = rng.int(CELL_COUNT);
    const dist = bfsDistances(walls, [from])[to];
    const p = astar(walls, from, to, Infinity); // across the whole maze, beyond any Husk's budget
    if (dist < 0) { expect(p).toBeNull(); continue; }
    expect(p).toHaveLength(dist + 1);
    for (let k = 1; k < p!.length; k++) expect(walls[edgeBetween(p![k - 1], p![k])]).toBe(0);
  }
});

test('bfsDistances with maxDist: cells within it as a full BFS has them, every cell beyond it -1', () => {
  const walls = generateBaseMaze(7).walls;
  /** A full BFS's distances cut off at maxDist. */
  const cutOff = (full: Int32Array, maxDist: number) => Array.from(full, (d) => (d >= 0 && d <= maxDist ? d : -1));
  const rng = rngFor(7, 'bfs-maxdist-test');
  for (let i = 0; i < 5; i++) {
    const from = rng.int(CELL_COUNT);
    const full = bfsDistances(walls, [from]);
    for (const maxDist of [0, 1, 7, CONFIG.LOCKS.minDetour]) {
      const want = cutOff(full, maxDist);
      expect(Array.from(bfsDistances(walls, [from], maxDist))).toEqual(want);
      expect(want.filter((d) => d >= 0).length).toBeGreaterThan(maxDist); // a real walk out, not an empty answer
    }
  }
  // Several starts: steps from the nearest, cut off alike.
  const starts = [YARD_CENTRE, at(30, -30)];
  expect(Array.from(bfsDistances(walls, starts, 5))).toEqual(cutOff(bfsDistances(walls, starts), 5));
});

test('astar gives up after maxNodes and returns null', () => {
  expect(CONFIG.HUSKS.maxNodes).toBe(4000);
  const w = createWorld(7);
  const walls = wallsAt(w, { day: 1, phase: 'night', t: 20 }, SHUT); // the gates are shut
  const vaults = new Set(w.vaults.map((v) => v.cell));
  const from = [...Array(CELL_COUNT).keys()].find((c) => ringDist(c) === 30 && !inSealed(w.base.sealed, c) && !vaults.has(c))!;
  expect(isYard(from)).toBe(false);
  expect(bfsDistances(walls, [from])[YARD_CENTRE]).toBe(-1);
  expect(astar(walls, from, YARD_CENTRE, 4000)).toBeNull();
  expect(astar(walls, from, YARD_CENTRE)).toBeNull();
  const near = bfsDistances(walls, [from]).indexOf(6);
  expect(astar(walls, from, near, 4000)).toHaveLength(7);
  // The budget, not the walls: on an open grid a target 20 cells off needs more than 5 expansions.
  expect(astar(open, at(0, 0), at(20, 0), 5)).toBeNull();
  expect(astar(open, at(0, 0), at(20, 0), 4000)).toHaveLength(21);
});
