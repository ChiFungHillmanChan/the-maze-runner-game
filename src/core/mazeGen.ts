import { CONFIG } from '../config';
import {
  CELL_COUNT, DIRS, EDGE_COUNT, cellIdx, edgeBetween, edgeCells, edgeOfSide, neighbor,
  type Dir, type Walls,
} from './grid';
import { rngFor, type Rng } from './rng';
import { inSealed, placeSealed, type Sealed } from './sealed';
import { isYard } from './sectors';

export type Rect = { x0: number; y0: number; x1: number; y1: number };

export interface BaseMaze {
  walls: Walls;
  /** Edge joining the Yard to the maze on each side. Open (0) here; the timeline owns gate state. */
  gateEdges: Record<Dir, number>;
  /** The sealed corner block. Its door is open (0) here; wallsForState shuts it until the run opens it. */
  sealed: Sealed;
  /** Non-Yard cells with exactly one open side, after braiding. */
  deadEnds: number;
  /**
   * The north gate as the wheel beside it has turned it by day (beta 15d, TODO 2a; story/northGate): 0 open, 1 shut.
   * The run's own, set by the loop's beat; absent (0) on a new world. The timeline's gatePoseOf takes the further shut
   * of it and the clock's pose.
   */
  northHand?: number;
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

/** Iterative DFS from `start` over the cells `inRegion` accepts, opening the wall to each cell it first reaches. */
function carve(walls: Walls, rng: Rng, start: number, inRegion: (c: number) => boolean): void {
  const visited = new Uint8Array(CELL_COUNT);
  visited[start] = 1;
  const stack = [start];
  while (stack.length > 0) {
    const c = stack[stack.length - 1];
    const options: number[] = [];
    for (const d of DIRS) {
      const n = neighbor(c, d);
      if (n >= 0 && !visited[n] && inRegion(n)) options.push(n);
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const n = rng.pick(options);
    walls[edgeBetween(c, n)] = 0;
    visited[n] = 1;
    stack.push(n);
  }
}

export function generateBaseMaze(seed: number, braid: number = CONFIG.BRAID): BaseMaze {
  const walls: Walls = new Uint8Array(EDGE_COUNT).fill(1);
  const gates = gateEdges();
  const sealed = placeSealed(seed);
  const isSealed = (c: number) => inSealed(sealed, c);

  // Yard interior open; boundary stays walled except the four gates.
  for (let e = 0; e < EDGE_COUNT; e++) {
    const [a, b] = edgeCells(e);
    if (isYard(a) && isYard(b)) walls[e] = 0;
  }
  for (const d of DIRS) walls[gates[d]] = 0;

  // The sealed block is a maze of its own, walled all round but for the core door, left open like the gates.
  carve(walls, rngFor(seed, 'sealed-maze'), sealed.inside, isSealed);
  walls[sealed.door] = 0;

  // The main DFS spans every other non-Yard cell: the ring round the Yard less one corner block is connected. It starts
  // at the cell north of the Yard's north gate, which no corner block can reach.
  const start = cellIdx((CONFIG.YARD_MIN + CONFIG.YARD_MAX) / 2, CONFIG.YARD_MIN - 1);
  carve(walls, rngFor(seed, 'maze'), start, (c) => !isYard(c) && !isSealed(c));

  // Braid: each dead end, with probability `braid`, opens one random wall to a non-Yard neighbour on its own side of the
  // sealed block's boundary, so the core door stays the only way in.
  const br = rngFor(seed, 'braid');
  for (let c = 0; c < CELL_COUNT; c++) {
    if (isYard(c) || openSides(walls, c) !== 1) continue;
    if (br.next() >= braid) continue;
    const options: number[] = [];
    for (const d of DIRS) {
      const n = neighbor(c, d);
      if (n >= 0 && !isYard(n) && isSealed(n) === isSealed(c) && walls[edgeBetween(c, n)] === 1) options.push(n);
    }
    if (options.length > 0) walls[edgeBetween(c, br.pick(options))] = 0;
  }

  let deadEnds = 0;
  for (let c = 0; c < CELL_COUNT; c++) if (!isYard(c) && openSides(walls, c) === 1) deadEnds++;

  return { walls, gateEdges: gates, sealed, deadEnds };
}
