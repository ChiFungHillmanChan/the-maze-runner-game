import { expect, test } from 'vitest';
import { CELL_COUNT, DIRS, EDGE_COUNT, MID, cellIdx, edgeBetween, edgeOfSide } from '../../src/core/grid';
import { generateBaseMaze } from '../../src/core/mazeGen';
import { astar, bfsDistances } from '../../src/core/pathfind';
import { rngFor } from '../../src/core/rng';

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
    const p = astar(walls, from, to);
    if (dist < 0) { expect(p).toBeNull(); continue; }
    expect(p).toHaveLength(dist + 1);
    for (let k = 1; k < p!.length; k++) expect(walls[edgeBetween(p![k - 1], p![k])]).toBe(0);
  }
});
