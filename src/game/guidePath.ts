import { cellCenter, edgeBetween, edgeCenter, worldToCell, type Walls } from '../core/grid';
import { WALKIN_HOUSES, houseWalls } from '../core/baseLayout';
import { astar } from '../core/pathfind';
import { isYard } from '../core/sectors';
import { segmentEntry } from '../core/wallBoxes';
import { nodeNear, wayBetween } from '../people/walkGraph';
import type { GuidePoint } from '../render/guideTrail';

// The guide trail's path (docs/superpowers/specs/2026-11-29-guide-design.md §5): from the player to the guide's target,
// along the walk graph inside the Yard and through the maze's cells by A* over the walls as they stand. The guide only
// ever has a target the player knows (game/guide), and from the maze GameUi asks for a way only to the story's places and
// the way home (guide trailLeads): A* finds the true route, through cells the player may never have seen, so it is never
// asked for one to a Yard target from out there. Pure; ask it at most twice a second.

/** The search through the maze gives up after this many cells (pathfind astar's maxNodes): no path, no trail. */
export const GUIDE_MAX_NODES = 6000;

/** The walk-in houses' walls, each door's gap left. */
const HOUSE_WALLS = WALKIN_HOUSES.flatMap((p) => houseWalls(p, false));
/** A spot with no line to the walk graph looks for one that has, this far out (m), ring by ring, `SPOKES` ways round. */
const STEP_OUT = [0.4, 0.8, 1.2, 1.6, 2, 2.5, 3, 3.5, 4] as const, SPOKES = 12;

/** Whether the flat line from `a` to `b` goes through no house's wall. */
const throughNoWall = (a: GuidePoint, b: GuidePoint): boolean => HOUSE_WALLS.every((w) => segmentEntry(a.x, a.z, b.x, b.z, w, 0) === Infinity);

/** The nearest spot to `p` with a line to the walk graph and no house's wall between: `p` itself where it has one. */
function onGraph(p: GuidePoint): GuidePoint | null {
  if (nodeNear(p.x, p.z) >= 0) return p;
  for (const r of STEP_OUT) {
    for (let k = 0; k < SPOKES; k++) {
      const a = (k / SPOKES) * 2 * Math.PI, q = { x: p.x + r * Math.sin(a), z: p.z - r * Math.cos(a) };
      if (throughNoWall(p, q) && nodeNear(q.x, q.z) >= 0) return q;
    }
  }
  return null;
}

/**
 * The way through the base from `a` to `b`: the walk graph's. In a corner of a room, behind a table or in a doorway there
 * is no walkable line to the graph; from there the way first steps to the nearest spot that has one, so it goes out by
 * the door, never through the wall. A straight line only when there is no such spot either.
 */
function yardWay(a: GuidePoint, b: GuidePoint): readonly GuidePoint[] {
  const known = wayBetween(a, b);
  if (known) return known;
  const from = onGraph(a), to = onGraph(b), way = from && to && wayBetween(from, to);
  if (!way) return [a, b];
  return [...(from === a ? [] : [a]), ...way, ...(to === b ? [] : [b])];
}

/** Appends `pts` to `out`, less a first point that is where `out` already ends. */
function extend(out: GuidePoint[], pts: readonly GuidePoint[]): void {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], last = out[out.length - 1];
    if (i === 0 && last && last.x === p.x && last.z === p.z) continue;
    out.push({ x: p.x, z: p.z });
  }
}

/**
 * The path from `from` to `to` on the ground, or null for none. Both in the Yard: the walk graph's way. Otherwise A*
 * over `walls` from `from`'s cell to `to`'s (null without walls, off the grid, or with no way within GUIDE_MAX_NODES):
 * each run of maze cells is their centres, and each run through the Yard is the walk graph's way from the gate it comes
 * in by to the gate it leaves by (or the ends themselves), so the trail never cuts through a building. It starts at
 * `from` and ends at `to`.
 */
export function guidePath(from: GuidePoint, to: GuidePoint, walls: Walls | null): GuidePoint[] | null {
  const a = worldToCell(from.x, from.z), b = worldToCell(to.x, to.z);
  if (a < 0 || b < 0) return null;
  const out: GuidePoint[] = [{ x: from.x, z: from.z }];
  if (isYard(a) && isYard(b)) {
    extend(out, yardWay(from, to));
    return out;
  }
  if (!walls) return null;
  const cells = astar(walls, a, b, GUIDE_MAX_NODES);
  if (!cells) return null;
  const last = cells.length - 1;
  for (let i = 0; i <= last;) {
    if (isYard(cells[i])) {
      let j = i;
      while (j < last && isYard(cells[j + 1])) j++;
      const enter = i === 0 ? from : edgeCenter(edgeBetween(cells[i - 1], cells[i]));
      const leave = j === last ? to : edgeCenter(edgeBetween(cells[j], cells[j + 1]));
      extend(out, yardWay(enter, leave));
      i = j + 1;
      continue;
    }
    // A maze cell: its centre, but the player's own (they stand in it) and the target's (the target itself).
    if (i === last) extend(out, [to]);
    else if (i > 0) extend(out, [cellCenter(cells[i])]);
    i++;
  }
  return out;
}

/**
 * Writes into `out` the spot `m` metres on along `path` from where it passes nearest to `p`, or its end if that is
 * nearer, and returns it: where the footprints lead next, for an arrow that says the same as they do. From the nearest
 * spot and not from its start, as a path is laid once a cell and the walker goes on past its first corners.
 */
export function pointAhead(path: readonly GuidePoint[], p: GuidePoint, m: number, out: GuidePoint): GuidePoint {
  const end = path[path.length - 1];
  out.x = end.x;
  out.z = end.z;
  let near = Infinity, seg = 1, on = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], dx = path[i].x - a.x, dz = path[i].z - a.z, len = Math.hypot(dx, dz);
    if (len === 0) continue;
    const t = Math.min(len, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len));
    const off = Math.hypot(a.x + (dx * t) / len - p.x, a.z + (dz * t) / len - p.z);
    if (off < near) { near = off; seg = i; on = t; }
  }
  let left = on + m;
  for (let i = seg; i < path.length; i++) {
    const a = path[i - 1], dx = path[i].x - a.x, dz = path[i].z - a.z, len = Math.hypot(dx, dz);
    if (len > 0 && left <= len) {
      out.x = a.x + (dx * left) / len;
      out.z = a.z + (dz * left) / len;
      return out;
    }
    left -= len;
  }
  return out;
}

/** Metres along `path` from its point `from` to its end. */
export function pathLength(path: readonly GuidePoint[], from = 0): number {
  let m = 0;
  for (let i = Math.max(1, from + 1); i < path.length; i++) m += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  return m;
}
