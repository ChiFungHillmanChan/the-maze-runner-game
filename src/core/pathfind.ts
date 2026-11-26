import { CONFIG } from '../config';
import { N, CELL_COUNT, V_EDGES, type Walls } from './grid';

const queue = new Int32Array(CELL_COUNT);

/**
 * Multi-source BFS over open edges. Returns steps from the nearest start per cell,
 * or -1 where unreachable or, when `maxDist` is given, more than `maxDist` steps away: the search stops there.
 * Hot path (called thousands of times in tests), so it uses typed arrays and a shared
 * flat queue instead of allocating per call.
 */
export function bfsDistances(walls: Walls, starts: number[], maxDist = Infinity): Int32Array {
  const dist = new Int32Array(CELL_COUNT).fill(-1);
  let head = 0, tail = 0;
  for (const s of starts) {
    if (dist[s] === -1) {
      dist[s] = 0;
      queue[tail++] = s;
    }
  }
  while (head < tail) {
    const c = queue[head++];
    if (dist[c] >= maxDist) break; // cells leave the queue nearest first, so every cell still in it is as far
    const x = c % N, y = (c - x) / N;
    const d = dist[c] + 1;
    // N, E, S, W; edge indices follow grid.ts (vertical edges first, then horizontal).
    if (y > 0 && walls[V_EDGES + (y - 1) * N + x] === 0 && dist[c - N] === -1) { dist[c - N] = d; queue[tail++] = c - N; }
    if (x < N - 1 && walls[y * (N - 1) + x] === 0 && dist[c + 1] === -1) { dist[c + 1] = d; queue[tail++] = c + 1; }
    if (y < N - 1 && walls[V_EDGES + y * N + x] === 0 && dist[c + N] === -1) { dist[c + N] = d; queue[tail++] = c + N; }
    if (x > 0 && walls[y * (N - 1) + x - 1] === 0 && dist[c - 1] === -1) { dist[c - 1] = d; queue[tail++] = c - 1; }
  }
  return dist;
}

// A* scratch, shared across calls like `queue` above. A cell's g and parent are valid only when its `seen` stamp
// is the current search's; `closed` uses the same stamps, so nothing is cleared between searches.
const gCost = new Int32Array(CELL_COUNT);
const parent = new Int32Array(CELL_COUNT);
const seen = new Uint32Array(CELL_COUNT);
const closed = new Uint32Array(CELL_COUNT);
let stamp = 0;
// Binary min-heap with lazy deletion. Each push follows an improved g, at most once per open edge direction.
const HEAP_CAP = 4 * CELL_COUNT + 1;
const heapKey = new Int32Array(HEAP_CAP);
const heapCell = new Int32Array(HEAP_CAP);
let heapSize = 0;
/** Keys sort by f = g + h, then by h, so ties go to the cell nearer the goal. h never exceeds 2(N-1) < 64. */
const H_SCALE = 64;

function heapPush(key: number, cell: number): void {
  let i = heapSize++;
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (heapKey[up] <= key) break;
    heapKey[i] = heapKey[up];
    heapCell[i] = heapCell[up];
    i = up;
  }
  heapKey[i] = key;
  heapCell[i] = cell;
}

function heapPop(): number {
  const top = heapCell[0];
  const key = heapKey[--heapSize], cell = heapCell[heapSize];
  let i = 0;
  for (;;) {
    let c = 2 * i + 1;
    if (c >= heapSize) break;
    if (c + 1 < heapSize && heapKey[c + 1] < heapKey[c]) c++;
    if (heapKey[c] >= key) break;
    heapKey[i] = heapKey[c];
    heapCell[i] = heapCell[c];
    i = c;
  }
  heapKey[i] = key;
  heapCell[i] = cell;
  return top;
}

/**
 * Shortest cell path from `from` to `to` over open edges, including both ends, or null when `to` is unreachable.
 * Manhattan distance is the heuristic, so the path is as short as a BFS one. Deterministic for given walls. It gives
 * up, null too, after expanding `maxNodes` cells: a target walled off from `from` then costs a bounded search, not
 * the whole maze.
 */
export function astar(walls: Walls, from: number, to: number, maxNodes: number = CONFIG.HUSKS.maxNodes): number[] | null {
  if (++stamp === 0xffffffff) { seen.fill(0); closed.fill(0); stamp = 1; }
  const tx = to % N, ty = (to - tx) / N;
  const h = (c: number): number => { const x = c % N; return Math.abs(x - tx) + Math.abs((c - x) / N - ty); };
  heapSize = 0;
  seen[from] = stamp;
  gCost[from] = 0;
  parent[from] = -1;
  heapPush(h(from), from);

  const relax = (c: number, n: number, g: number): void => {
    if (closed[n] === stamp || (seen[n] === stamp && gCost[n] <= g)) return;
    seen[n] = stamp;
    gCost[n] = g;
    parent[n] = c;
    const hn = h(n);
    heapPush((g + hn) * H_SCALE + hn, n);
  };

  let expanded = 0;
  while (heapSize > 0) {
    const c = heapPop();
    if (closed[c] === stamp) continue;
    if (c === to) {
      const path: number[] = [];
      for (let k = to; k !== -1; k = parent[k]) path.push(k);
      return path.reverse();
    }
    if (expanded++ === maxNodes) return null;
    closed[c] = stamp;
    const x = c % N, y = (c - x) / N;
    const g = gCost[c] + 1;
    // N, E, S, W, with the same edge indexing as bfsDistances.
    if (y > 0 && walls[V_EDGES + (y - 1) * N + x] === 0) relax(c, c - N, g);
    if (x < N - 1 && walls[y * (N - 1) + x] === 0) relax(c, c + 1, g);
    if (y < N - 1 && walls[V_EDGES + y * N + x] === 0) relax(c, c + N, g);
    if (x > 0 && walls[y * (N - 1) + x - 1] === 0) relax(c, c - 1, g);
  }
  return null;
}
