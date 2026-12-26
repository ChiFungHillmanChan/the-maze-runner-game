import { CONFIG } from '../config';
import { DIRS, N, cellCenter, cellIdx, cellXY, edgeBetween, neighbor, worldToCell, type Dir } from './grid';
import { rngFor } from './rng';

/**
 * The sealed zone: a block of cells in one corner of the grid that no runner has been inside. Its boundary is walled
 * all round but for one edge, the core door, which wallsForState shuts until the run opens it.
 */
export interface Sealed {
  /** Inclusive cell bounds. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The core door's edge. Open (0) in the base maze, like gates and vault doors; wallsForState owns its state. */
  door: number;
  /** The block's cell on the door's inner side. */
  inside: number;
  /** The maze cell on its outer side. */
  outside: number;
}

type Corner = 'NE' | 'SE' | 'SW' | 'NW';
const CORNERS: readonly Corner[] = ['NE', 'SE', 'SW', 'NW'];

/**
 * A SEALED.size-square block in a seeded corner of the grid. The door is the middle edge of one of the block's two inner
 * sides (the ones facing the rest of the maze), also seeded.
 */
export function placeSealed(seed: number): Sealed {
  const rng = rngFor(seed, 'sealed');
  const size = CONFIG.SEALED.size;
  const corner = rng.pick(CORNERS);
  const east = corner.includes('E'), south = corner.includes('S');
  const x0 = east ? N - size : 0, y0 = south ? N - size : 0;
  const x1 = x0 + size - 1, y1 = y0 + size - 1;
  const mid = Math.floor(size / 2);
  let inside: number, outside: number;
  if (rng.int(2) === 0) {
    // The west or east side, whichever faces the middle of the grid.
    const x = east ? x0 : x1;
    inside = cellIdx(x, y0 + mid);
    outside = cellIdx(east ? x - 1 : x + 1, y0 + mid);
  } else {
    // The north or south side, likewise.
    const y = south ? y0 : y1;
    inside = cellIdx(x0 + mid, y);
    outside = cellIdx(x0 + mid, south ? y - 1 : y + 1);
  }
  return { x0, y0, x1, y1, door: edgeBetween(inside, outside), inside, outside };
}

export function inSealed(s: Sealed, c: number): boolean {
  const [x, y] = cellXY(c);
  return x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1;
}

/** The side of the outside cell the core door is on: the way into the block. */
export function coreDoorSide(s: Sealed): Dir {
  return DIRS.find((d) => neighbor(s.outside, d) === s.inside)!;
}

/** Metres from the core door, on its outer side, that count as at it. */
export const DOOR_R = 4;

/** Whether `p` is at the core door: within DOOR_R m of its outer side, or in the sealed zone. */
export function atSealedDoor(sealed: Sealed, p: { readonly x: number; readonly z: number }): boolean {
  const cell = worldToCell(p.x, p.z), door = cellCenter(sealed.outside);
  return Math.hypot(p.x - door.x, p.z - door.z) <= DOOR_R || (cell >= 0 && inSealed(sealed, cell));
}
