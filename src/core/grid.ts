import { CONFIG } from '../config';

export const N = CONFIG.GRID;
export const CELL_COUNT = N * N;
/** Vertical walls between (x,y) and (x+1,y), index y*(N-1) + x. */
export const V_EDGES = (N - 1) * N;
/** Horizontal walls between (x,y) and (x,y+1) live at V_EDGES + y*N + x. */
export const EDGE_COUNT = V_EDGES + N * (N - 1);

export type Dir = 'N' | 'E' | 'S' | 'W';
export const DIRS: Dir[] = ['N', 'E', 'S', 'W'];
/** One byte per edge, 1 = wall. */
export type Walls = Uint8Array;

const DX: Record<Dir, number> = { N: 0, E: 1, S: 0, W: -1 };
const DY: Record<Dir, number> = { N: -1, E: 0, S: 1, W: 0 };
/** Unit step toward each side in world metres (x, z): north is −z. */
export const SIDE_UNIT: Record<Dir, readonly [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

export const cellIdx = (x: number, y: number): number => y * N + x;
export const cellXY = (c: number): [number, number] => [c % N, Math.floor(c / N)];
export const inBounds = (x: number, y: number): boolean => x >= 0 && x < N && y >= 0 && y < N;

export function neighbor(c: number, d: Dir): number {
  const [x, y] = cellXY(c);
  const nx = x + DX[d], ny = y + DY[d];
  return inBounds(nx, ny) ? cellIdx(nx, ny) : -1;
}

export function edgeBetween(a: number, b: number): number {
  const [ax, ay] = cellXY(a);
  const [bx, by] = cellXY(b);
  if (ay === by && Math.abs(ax - bx) === 1) return ay * (N - 1) + Math.min(ax, bx);
  if (ax === bx && Math.abs(ay - by) === 1) return V_EDGES + Math.min(ay, by) * N + ax;
  throw new Error(`cells ${a} and ${b} are not adjacent`);
}

export function edgeCells(e: number): [number, number] {
  if (e < V_EDGES) {
    const x = e % (N - 1), y = Math.floor(e / (N - 1));
    return [cellIdx(x, y), cellIdx(x + 1, y)];
  }
  const k = e - V_EDGES;
  const x = k % N, y = Math.floor(k / N);
  return [cellIdx(x, y), cellIdx(x, y + 1)];
}

/** Edge on side `d` of cell `c`, or -1 on the outer boundary. */
export function edgeOfSide(c: number, d: Dir): number {
  const n = neighbor(c, d);
  return n < 0 ? -1 : edgeBetween(c, n);
}

export function canPass(walls: Walls, c: number, d: Dir): boolean {
  const e = edgeOfSide(c, d);
  return e >= 0 && walls[e] === 0;
}

/** The middle row and column of the grid. */
export const MID = (N - 1) / 2;
/** The centre cell of the Yard: where a run starts and a caught player wakes. */
export const YARD_CENTRE = MID * N + MID;
/** Distance from a cell centre to the face of the wall on any of its sides. */
export const WALL_FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;

/** World metres to grid units along one axis, where cell i spans [i, i + 1). */
export const toGrid = (m: number): number => m / CONFIG.CELL + MID + 0.5;
/** The grid column (from x) or row (from z) a world coordinate lies in; outside 0..N-1 off the grid. */
export const gridIndex = (m: number): number => Math.floor(m / CONFIG.CELL + 0.5) + MID;

/** World centre of a cell in metres: cell (MID, MID) is the origin, north is -z. */
export function cellCenter(c: number): { x: number; z: number } {
  const [cx, cy] = cellXY(c);
  return { x: (cx - MID) * CONFIG.CELL, z: (cy - MID) * CONFIG.CELL };
}

/** Cell containing a world point, or -1 outside the grid. */
export function worldToCell(x: number, z: number): number {
  const cx = gridIndex(x);
  const cy = gridIndex(z);
  return inBounds(cx, cy) ? cellIdx(cx, cy) : -1;
}

/** A wall-mounted target's anchor sits this far from its cell centre: the wall face minus a margin. */
export const ANCHOR_OFFSET = 1.5;

/** The cell centre moved ANCHOR_OFFSET toward `side`: where a page, hide spot or exit on that wall is used from. */
export function anchorOf(cell: number, side: Dir): { x: number; z: number } {
  const c = cellCenter(cell);
  const [nx, nz] = SIDE_UNIT[side];
  return { x: c.x + nx * ANCHOR_OFFSET, z: c.z + nz * ANCHOR_OFFSET };
}

export const edgeIsVertical = (e: number): boolean => e < V_EDGES;

/** World midpoint of an edge (where the wall segment is centred). A new object each call: per frame, edgeCenterInto. */
export function edgeCenter(e: number): { x: number; z: number } {
  return edgeCenterInto(e, { x: 0, z: 0 });
}

/**
 * edgeCenter written into `out`, which it returns, with nothing allocated: the midpoint of the centres of the edge's two
 * cells (edgeCells), worked out as cellCenter works each out.
 */
export function edgeCenterInto(e: number, out: { x: number; z: number }): { x: number; z: number } {
  let ax: number, ay: number, bx: number, by: number;
  if (e < V_EDGES) {
    ax = e % (N - 1);
    ay = Math.floor(e / (N - 1));
    bx = ax + 1;
    by = ay;
  } else {
    const k = e - V_EDGES;
    ax = k % N;
    ay = Math.floor(k / N);
    bx = ax;
    by = ay + 1;
  }
  out.x = ((ax - MID) * CONFIG.CELL + (bx - MID) * CONFIG.CELL) / 2;
  out.z = ((ay - MID) * CONFIG.CELL + (by - MID) * CONFIG.CELL) / 2;
  return out;
}
