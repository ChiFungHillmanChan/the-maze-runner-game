import { CONFIG } from '../config';
import { bfsDistances } from '../core/pathfind';
import { DIRS, canPass, cellCenter, neighbor, type Walls } from '../core/grid';
import type { Pt } from './beat';

// The pure part of an escort (Phase 4): where a follower stands on the player's own path, and how a guide walks a
// route and waits for the player. The game side moves the people; nothing here knows about them.

const { ESCORT, PLAYER } = CONFIG;

const hypot = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The player's recent path: a point every `trailStep` m along it, oldest first, the newest `max` kept. A follower
 * stands on this path some distance back, so it walks round corners the way the player did instead of cutting them.
 */
export class Trail {
  private pts: Pt[] = [];
  /** The player's last pushed position, between the newest stored point and the next one. */
  private tip: Pt | null = null;

  constructor(private readonly max: number = ESCORT.trail) {}

  get length(): number {
    return this.pts.length;
  }

  /** Adds the player's position. A jump longer than a step is filled in along the straight line it took. */
  push(x: number, z: number): void {
    const to = { x, z };
    this.tip = to;
    const last = this.pts[this.pts.length - 1];
    if (!last) {
      this.pts.push(to);
      return;
    }
    const d = hypot(last, to);
    const n = Math.floor(d / ESCORT.trailStep);
    for (let k = 1; k <= n; k++) {
      const f = (k * ESCORT.trailStep) / d;
      this.pts.push({ x: last.x + (x - last.x) * f, z: last.z + (z - last.z) * f });
    }
    if (this.pts.length > this.max) this.pts.splice(0, this.pts.length - this.max);
  }

  /** The point `dist` m back along the path from the player, or null when the trail is shorter than that. */
  pointBehind(dist: number): Pt | null {
    if (!this.tip) return null;
    let from: Pt = this.tip;
    let left = dist;
    for (let i = this.pts.length - 1; i >= 0; i--) {
      const seg = hypot(from, this.pts[i]);
      if (seg >= left) {
        const f = seg === 0 ? 0 : left / seg;
        return { x: from.x + (this.pts[i].x - from.x) * f, z: from.z + (this.pts[i].z - from.z) * f };
      }
      left -= seg;
      from = this.pts[i];
    }
    return null;
  }

  clear(): void {
    this.pts = [];
    this.tip = null;
  }
}

/** Where follower `index` stands: index 0 is one `spacing` back, index 1 two, and so on. Null while the trail is too short. */
export function followAt(trail: Trail, index: number, spacing: number): Pt | null {
  return trail.pointBehind((index + 1) * spacing);
}

/** A guide walking `route`: at (x, z), heading for route[i]. */
export interface Guide {
  route: readonly Pt[];
  i: number;
  x: number;
  z: number;
  /** Standing still because the player is too far behind. */
  waiting: boolean;
  /** Has reached the last point of the route. */
  done: boolean;
}

export function newGuide(route: readonly Pt[], from: Pt): Guide {
  return { route, i: 0, x: from.x, z: from.z, waiting: false, done: route.length === 0 };
}

/** Walks the guide `speed * dt` m along its route, unless the player is `guideWait` m or more away (straight line). */
export function stepGuide(g: Guide, player: Pt, dt: number, speed: number = PLAYER.walk): void {
  if (g.done) return;
  g.waiting = Math.hypot(player.x - g.x, player.z - g.z) >= ESCORT.guideWait;
  if (g.waiting) return;
  let left = speed * dt;
  while (left > 0 && g.i < g.route.length) {
    const to = g.route[g.i];
    const d = Math.hypot(to.x - g.x, to.z - g.z);
    if (d <= left) {
      g.x = to.x;
      g.z = to.z;
      left -= d;
      g.i++;
    } else {
      g.x += ((to.x - g.x) / d) * left;
      g.z += ((to.z - g.z) / d) * left;
      left = 0;
    }
  }
  if (g.i >= g.route.length) g.done = true;
}

/** A shortest path of cells from `from` to `to`, both included, or null when no open way joins them. */
export function routeCells(walls: Walls, from: number, to: number): number[] | null {
  const dist = bfsDistances(walls, [to]);
  if (dist[from] < 0) return null;
  const cells = [from];
  let c = from;
  while (c !== to) {
    let next = -1;
    for (const d of DIRS) {
      const n = canPass(walls, c, d) ? neighbor(c, d) : -1;
      if (n >= 0 && dist[n] === dist[c] - 1) { next = n; break; }
    }
    c = next;
    cells.push(c);
  }
  return cells;
}

/** The centres of `cells`, in order: a route a guide can walk. */
export function routePoints(cells: readonly number[]): Pt[] {
  return cells.map(cellCenter);
}
