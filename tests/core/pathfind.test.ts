import { expect, test } from 'vitest';
import { CELL_COUNT, DIRS, EDGE_COUNT, cellIdx, edgeBetween, edgeOfSide } from '../../src/core/grid';
import { generateBaseMaze } from '../../src/core/mazeGen';
import { astar, bfsDistances } from '../../src/core/pathfind';
import { rngFor } from '../../src/core/rng';

const open = new Uint8Array(EDGE_COUNT);

test('astar', () => { expect(astar(open, cellIdx(0, 0), cellIdx(3, 0))).toHaveLength(4); });

test('astar includes both ends; a cell to itself is a one-cell path', () => {
  const p = astar(open, cellIdx(2, 5), cellIdx(4, 7))!;
  expect(p[0]).toBe(cellIdx(2, 5));
  expect(p[p.length - 1]).toBe(cellIdx(4, 7));
  expect(astar(open, cellIdx(9, 9), cellIdx(9, 9))).toEqual([cellIdx(9, 9)]);
});

test('astar returns null for a walled-off target', () => {
  const w = new Uint8Array(EDGE_COUNT);
  const t = cellIdx(20, 20);
  for (const d of DIRS) w[edgeOfSide(t, d)] = 1;
  expect(astar(w, cellIdx(0, 0), t)).toBeNull();
  expect(astar(w, t, cellIdx(0, 0))).toBeNull();
});

test('astar on a real maze: shortest, and every step crosses an open edge', () => {
  const walls = generateBaseMaze(7).walls;
  const rng = rngFor(7, 'astar-test');
  for (let i = 0; i < 40; i++) {
    const from = rng.int(CELL_COUNT), to = rng.int(CELL_COUNT);
    const dist = bfsDistances(walls, [from])[to];
    const p = astar(walls, from, to);
    if (dist < 0) { expect(p).toBeNull(); continue; }
    expect(p).toHaveLength(dist + 1);
    for (let k = 1; k < p!.length; k++) expect(walls[edgeBetween(p![k - 1], p![k])]).toBe(0);
  }
});
