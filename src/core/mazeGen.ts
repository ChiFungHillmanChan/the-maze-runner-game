import { CONFIG } from '../config';
import {
  CELL_COUNT, DIRS, EDGE_COUNT, cellIdx, edgeBetween, edgeCells, edgeOfSide, neighbor,
  type Dir, type Walls,
} from './grid';
import { rngFor } from './rng';
import { isYard } from './sectors';

export type Rect = { x0: number; y0: number; x1: number; y1: number };

export interface BaseMaze {
  walls: Walls;
  /** Edge joining the Yard to the maze on each side. Open (0) here; the timeline owns gate state. */
  gateEdges: Record<Dir, number>;
  /** Non-Yard cells with exactly one open side, after braiding. */
  deadEnds: number;
}

export { isYard };

function gateEdges(): Record<Dir, number> {
  const mid = (CONFIG.YARD_MIN + CONFIG.YARD_MAX) / 2;
  return {
    N: edgeBetween(cellIdx(mid, CONFIG.YARD_MIN), cellIdx(mid, CONFIG.YARD_MIN - 1)),
    E: edgeBetween(cellIdx(CONFIG.YARD_MAX, mid), cellIdx(CONFIG.YARD_MAX + 1, mid)),
    S: edgeBetween(cellIdx(mid, CONFIG.YARD_MAX), cellIdx(mid, CONFIG.YARD_MAX + 1)),
    W: edgeBetween(cellIdx(CONFIG.YARD_MIN, mid), cellIdx(CONFIG.YARD_MIN - 1, mid)),
  };
}

function openSides(walls: Walls, c: number): number {
  let n = 0;
  for (const d of DIRS) {
    const e = edgeOfSide(c, d);
    if (e >= 0 && walls[e] === 0) n++;
  }
  return n;
}

export function generateBaseMaze(seed: number, braid: number = CONFIG.BRAID): BaseMaze {
  const walls: Walls = new Uint8Array(EDGE_COUNT).fill(1);
  const gates = gateEdges();

  // Yard interior open; boundary stays walled except the four gates.
  for (let e = 0; e < EDGE_COUNT; e++) {
    const [a, b] = edgeCells(e);
    if (isYard(a) && isYard(b)) walls[e] = 0;
  }
  for (const d of DIRS) walls[gates[d]] = 0;

  // Iterative DFS over non-Yard cells (the ring around the Yard is connected, so this spans them all).
  const dfs = rngFor(seed, 'maze');
  const visited = new Uint8Array(CELL_COUNT);
  const start = cellIdx(0, 0);
  visited[start] = 1;
  const stack = [start];
  while (stack.length > 0) {
    const c = stack[stack.length - 1];
    const options: number[] = [];
    for (const d of DIRS) {
      const n = neighbor(c, d);
      if (n >= 0 && !visited[n] && !isYard(n)) options.push(n);
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const n = dfs.pick(options);
    walls[edgeBetween(c, n)] = 0;
    visited[n] = 1;
    stack.push(n);
  }

  // Braid: each dead end, with probability `braid`, opens one random wall to a non-Yard neighbour.
  const br = rngFor(seed, 'braid');
  for (let c = 0; c < CELL_COUNT; c++) {
    if (isYard(c) || openSides(walls, c) !== 1) continue;
    if (br.next() >= braid) continue;
    const options: number[] = [];
    for (const d of DIRS) {
      const n = neighbor(c, d);
      if (n >= 0 && !isYard(n) && walls[edgeBetween(c, n)] === 1) options.push(n);
    }
    if (options.length > 0) walls[edgeBetween(c, br.pick(options))] = 0;
  }

  let deadEnds = 0;
  for (let c = 0; c < CELL_COUNT; c++) if (!isYard(c) && openSides(walls, c) === 1) deadEnds++;

  return { walls, gateEdges: gates, deadEnds };
}
