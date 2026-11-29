// Where the guide trail's prints go (docs/superpowers/specs/2026-11-29-guide-design.md §5): pure, no three. A print every
// PRINT_SPACING m along the path, counted back from its end (the target): the last PRINT_END_GAP m short of it, and one
// every spacing behind that, back to the path's start. Each sits PRINT_OFFSET left or right of the line, the foot set by
// its count from the end, and is turned along the segment it lies on; no more than PRINT_MAX of them, the ones nearest
// the start (the player). The path is laid afresh from wherever the player stands (game/guidePath), so a print measured
// from the end keeps its place and its foot while the way ahead is the same: only the start is cut anew. And where the
// player is along the path (arcNearest), for the fade behind them. Nothing here allocates but printBuffer, which the
// trail calls once, at its build.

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
/** A print exactly at the path's start is kept, whatever the float sum makes of spacing × k. */
const SLACK = 1e-6;

/**
 * One print: its centre on the ground (x, z), its turn about the vertical (yaw: atan2 of the segment's x and z, so a
 * three rotation.y of yaw points local +z along the path), which foot (side: -1 left of the line, 1 right), how far
 * along the path it is (s, metres from the start) and how far short of the path's end (end: the end gap and a whole
 * number of spacings, which is what fixes the print while the path is cut afresh from a new start).
 */
export interface Print {
  x: number;
  z: number;
  yaw: number;
  side: -1 | 1;
  s: number;
  end: number;
}

/** `max` prints to write into (placePrints): made once, at a build. */
export function printBuffer(max: number): Print[] {
  const out: Print[] = [];
  for (let i = 0; i < max; i++) out.push({ x: 0, z: 0, yaw: 0, side: -1, s: 0, end: 0 });
  return out;
}

/** Which foot the k-th print back from the path's end is: the left for an even k (the last print, k 0, among them). */
export const footOf = (k: number): -1 | 1 => (k % 2 === 0 ? -1 : 1);

/**
 * Places the prints along `path` into `out` and returns how many. The k-th back from the path's end (from 0) is `endGap`
 * + spacing × k m short of it, on the left of the line for an even k and the right for an odd one (footOf), `offset` m
 * out, turned along its segment; one exactly at a segment's start is turned along that segment (the one nearer the end).
 * None before the path's start, and of those that fit, the `max` furthest from the end (nearest the start, where the
 * player stands), nor more than `out` holds. They are written from the start on: out[0] is the nearest the start, and
 * each next one a spacing nearer the end. A path of fewer than two points, or shorter than the end gap, has none; a
 * segment of no length is passed over. Only the first count entries of `out` are written.
 */
export function placePrints(
  path: readonly GroundPoint[], spacing: number, max: number, endGap: number, out: Print[], offset: number = PRINT_OFFSET,
): number {
  const n = path.length;
  const most = Math.min(max, out.length);
  if (n < 2 || !(spacing > 0) || most <= 0) return 0;
  let total = 0, first = -1; // first: the earliest segment with a length (its end point's index)
  for (let i = 1; i < n; i++) {
    const dx = path[i].x - path[i - 1].x, dz = path[i].z - path[i - 1].z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len <= EPS) continue;
    total += len;
    if (first < 0) first = i;
  }
  if (first < 0) return 0;
  // The print furthest from the end that is not before the start (k = far), and the nearest the end of those kept.
  const far = Math.floor((total - endGap + SLACK) / spacing);
  if (far < 0) return 0;
  const near = Math.max(0, far - most + 1), count = far - near + 1;
  // Back from the end, segment by segment: `back` is how far the segment's end point is from the path's end.
  let k = near, back = 0;
  for (let i = n - 1; i >= first && k <= far; i--) {
    const bx = path[i].x, bz = path[i].z, dx = bx - path[i - 1].x, dz = bz - path[i - 1].z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len <= EPS) continue;
    const ux = dx / len, uz = dz / len, yaw = Math.atan2(ux, uz);
    while (k <= far) {
      const end = endGap + spacing * k;
      // Past this segment's start: an earlier one's (the first takes the rest, up to the slack's micrometre past its start).
      if (i > first && end > back + len) break;
      const t = end - back, side = footOf(k);
      // The line's right, facing along (ux, uz) with y up, is (-uz, ux): a print on side 1 is out that way.
      const p = out[far - k];
      p.x = bx - ux * t - side * offset * uz;
      p.z = bz - uz * t + side * offset * ux;
      p.yaw = yaw;
      p.side = side;
      p.s = Math.max(0, total - end);
      p.end = end;
      k++;
    }
    back += len;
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
