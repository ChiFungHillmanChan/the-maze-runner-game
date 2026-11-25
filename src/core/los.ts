import { CONFIG } from '../config';
import { N, cellIdx, edgeBetween, inBounds, type Walls } from './grid';

const MID = (N - 1) / 2;
/** Two boundary crossings closer than this (in segment parameter) count as one crossing through a grid corner. */
const CORNER_EPS = 1e-9;

/** World metres to grid units, where cell i spans [i, i + 1). */
const toGrid = (m: number): number => m / CONFIG.CELL + MID + 0.5;

/**
 * Grid line of sight from (ax, az) to (bx, bz) in world metres. Walks the cells the segment passes through
 * (Amanatides–Woo DDA) and is false if any edge it crosses is a wall, or if either end lies outside the grid.
 * A segment through a grid corner is blocked by a wall on any of the four edges meeting there, since walls
 * have thickness and overlap at their ends. Otherwise walls are zero-thickness lines: a segment lying exactly on a
 * grid line is filed under the cells on its +x / +z side by `floor`, so a wall touching the line from the other side,
 * or lying along it, is missed. Callers that can produce such segments must check both sides (see canSee in husk.ts).
 */
export function segmentClear(walls: Walls, ax: number, az: number, bx: number, bz: number): boolean {
  const gax = toGrid(ax), gaz = toGrid(az), gbx = toGrid(bx), gbz = toGrid(bz);
  let x = Math.floor(gax), y = Math.floor(gaz);
  const ex = Math.floor(gbx), ey = Math.floor(gbz);
  if (!inBounds(x, y) || !inBounds(ex, ey)) return false;

  const dx = gbx - gax, dy = gbz - gaz;
  const sx = Math.sign(dx), sy = Math.sign(dy);
  const tDeltaX = Math.abs(1 / dx), tDeltaY = Math.abs(1 / dy);
  let tMaxX = sx > 0 ? (x + 1 - gax) / dx : sx < 0 ? (x - gax) / dx : Infinity;
  let tMaxY = sy > 0 ? (y + 1 - gaz) / dy : sy < 0 ? (y - gaz) / dy : Infinity;

  // The segment crosses exactly |ex - x| column lines and |ey - y| row lines; counting them keeps float error
  // near the far end from adding or dropping a step.
  while (x !== ex || y !== ey) {
    const c = cellIdx(x, y);
    const stepX = y === ey || (x !== ex && tMaxX < tMaxY - CORNER_EPS);
    const stepY = x === ex || (y !== ey && tMaxY < tMaxX - CORNER_EPS);
    if (stepX) {
      if (walls[edgeBetween(c, cellIdx(x + sx, y))]) return false;
      x += sx;
      tMaxX += tDeltaX;
    } else if (stepY) {
      if (walls[edgeBetween(c, cellIdx(x, y + sy))]) return false;
      y += sy;
      tMaxY += tDeltaY;
    } else {
      const cx = cellIdx(x + sx, y), cy = cellIdx(x, y + sy), cd = cellIdx(x + sx, y + sy);
      if (walls[edgeBetween(c, cx)] || walls[edgeBetween(c, cy)] || walls[edgeBetween(cx, cd)] || walls[edgeBetween(cy, cd)]) return false;
      x += sx;
      y += sy;
      tMaxX += tDeltaX;
      tMaxY += tDeltaY;
    }
  }
  return true;
}
