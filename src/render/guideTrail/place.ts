// Where the guide trail's prints go (docs/superpowers/specs/2026-11-29-guide-design.md §5): pure, no three. A print every
// PRINT_SPACING m along the path's arc length, the first one spacing in from the start, alternating left and right of the
// line by PRINT_OFFSET, each turned along the segment it lies on; no more than PRINT_MAX of them, and none within
// PRINT_END_GAP m of the path's end. And where the player is along the path (arcNearest), for the fade behind them.
// Nothing here allocates but printBuffer, which the trail calls once, at its build.

/** A point on the ground, in world metres (as GuidePoint). */
export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

/** Metres between prints, along the path. */
export const PRINT_SPACING = 0.7;
/** The most prints shown: about 42 m of path. */
export const PRINT_MAX = 60;
/** The trail ends this far short of the path's end (the target). */
export const PRINT_END_GAP = 2;
/** How far left or right of the path's line a print's centre sits. */
export const PRINT_OFFSET = 0.12;

/** A segment shorter than this is no segment: it has no direction (a point repeated). */
const EPS = 1e-9;
/** A print exactly at the end gap's limit is kept, whatever the float sum makes of spacing × n. */
const SLACK = 1e-6;

/**
 * One print: its centre on the ground (x, z), its turn about the vertical (yaw: atan2 of the segment's x and z, so a
 * three rotation.y of yaw points local +z along the path), which foot (side: -1 left of the line, 1 right) and how far
 * along the path it is (s, metres from the start).
 */
export interface Print {
  x: number;
  z: number;
  yaw: number;
  side: -1 | 1;
  s: number;
}

/** `max` prints to write into (placePrints): made once, at a build. */
export function printBuffer(max: number): Print[] {
  const out: Print[] = [];
  for (let i = 0; i < max; i++) out.push({ x: 0, z: 0, yaw: 0, side: -1, s: 0 });
  return out;
}

/**
 * Places the prints along `path` into `out`, from its start, and returns how many: the i-th (from 0) at arc length
 * spacing × (i + 1), on the left of the line for an even i and the right for an odd one, `offset` m out, turned along its
 * segment. None past the path's length less `endGap`, and no more than `max` (nor than `out` holds). A path of fewer
 * than two points, or no longer than the end gap and a spacing, has none; a segment of no length is passed over. Only the
 * first count entries of `out` are written.
 */
export function placePrints(
  path: readonly GroundPoint[], spacing: number, max: number, endGap: number, out: Print[], offset: number = PRINT_OFFSET,
): number {
  const n = path.length;
  const most = Math.min(max, out.length);
  if (n < 2 || !(spacing > 0) || most <= 0) return 0;
  let total = 0;
  for (let i = 1; i < n; i++) {
    const dx = path[i].x - path[i - 1].x, dz = path[i].z - path[i - 1].z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len > EPS) total += len;
  }
  const limit = total - endGap + SLACK;
  let count = 0, at = 0; // at: the arc length at the segment's start
  for (let i = 1; i < n && count < most; i++) {
    const ax = path[i - 1].x, az = path[i - 1].z, dx = path[i].x - ax, dz = path[i].z - az;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len <= EPS) continue;
    const ux = dx / len, uz = dz / len, yaw = Math.atan2(ux, uz);
    while (count < most) {
      const s = spacing * (count + 1);
      if (s > limit || s > at + len) break;
      const t = s - at, side = count % 2 === 0 ? -1 : 1;
      // The line's right, facing along (ux, uz) with y up, is (-uz, ux): a print on side 1 is out that way.
      const p = out[count];
      p.x = ax + ux * t - side * offset * uz;
      p.z = az + uz * t + side * offset * ux;
      p.yaw = yaw;
      p.side = side;
      p.s = s;
      count++;
    }
    if (spacing * (count + 1) > limit) break;
    at += len;
  }
  return count;
}

/**
 * How far along a path the point nearest (x, z) on it is, in metres from its start. The path is `xz`'s first `n` points
 * as x, z pairs. Only the segments that start within `reach` m of the start are looked at, so a path that comes back
 * near the player further on never takes the place it came back to. Of two points as near, the earlier. 0 for a path of
 * fewer than two points. Called every frame (the trail's update): it makes nothing.
 */
export function arcNearest(xz: ArrayLike<number>, n: number, reach: number, x: number, z: number): number {
  let best = Infinity, bestS = 0, at = 0;
  for (let i = 1; i < n; i++) {
    const ax = xz[2 * i - 2], az = xz[2 * i - 1], dx = xz[2 * i] - ax, dz = xz[2 * i + 1] - az;
    const len2 = dx * dx + dz * dz, len = Math.sqrt(len2);
    let t = len2 > 0 ? ((x - ax) * dx + (z - az) * dz) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - x, ez = az + dz * t - z, d2 = ex * ex + ez * ez;
    if (d2 < best) {
      best = d2;
      bestS = at + len * t;
    }
    at += len;
    if (at > reach) break;
  }
  return bestS;
}
