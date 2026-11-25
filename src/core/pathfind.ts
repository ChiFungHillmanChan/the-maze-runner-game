import { N, CELL_COUNT, V_EDGES, type Walls } from './grid';

const queue = new Int32Array(CELL_COUNT);

/**
 * Multi-source BFS over open edges. Returns steps from the nearest start per cell,
 * or -1 where unreachable. Hot path (called thousands of times in tests), so it uses
 * typed arrays and a shared flat queue instead of allocating per call.
 */
export function bfsDistances(walls: Walls, starts: number[]): Int32Array {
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
