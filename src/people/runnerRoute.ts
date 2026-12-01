import { CONFIG } from '../config';
import { DIRS, canPass, cellCenter, cellIdx, edgeBetween, neighbor, worldToCell, type Dir, type Walls } from '../core/grid';
import type { Layout } from '../core/layout';
import { bfsDistances } from '../core/pathfind';
import { isYard, type Landmark } from '../core/sectors';
import { npcDef } from './cast';
import { FLYING_END, FLYING_START, strideAt, type Stride } from './gait';
import { placeSpot, type Spot } from './places';
import type { RunnerId } from './runnerTypes';
import { TASK_SECONDS } from './work';

// The NPC runners' days in the maze (C4): from `RUNNERS.leave` to `RUNNERS.back` each runner jogs from their gate's out
// spot past their zone's landmarks, nearest first, and home. A route is made once from a day's walls; mazePoseAt then
// says where the runner is at any second. A landmark is what they are out to check: at each they slow to a stand, look
// round them once or more (people/work's scan) and run on (people/gait). They run as fast as leaves time for that, and
// reach one landmark fewer where flat out would not; only a lone landmark too far to stand at is passed at a run. With
// time in hand at their jog they do not wait it out at a landmark: they go round again, and then part of the way, so
// the day is spent running.

/**
 * A stand on the route: its cell, the seconds after leaving the runner gets there, and how long they stay. The first
 * `landmarks` of a route's stops are its landmarks, in the order reached; the rest are the later rounds' (the out cell
 * as a round ends and the next begins, its landmarks again, and where a last part round turns back).
 */
export interface RouteStop {
  readonly cell: number;
  readonly arrive: number;
  readonly hold: number;
}

/**
 * One runner's day. `length` is the metres run, `speed` the m/s they jog at, `landmarks` how many they reach. `cells`
 * are the maze cells they run through in order, from the out spot's cell and back to it, round after round; `out` is
 * the out spot, where they stand before and after. `points` and `along` (metres from the start to each point) are the
 * path itself.
 */
export interface MazeRoute {
  readonly length: number;
  readonly speed: number;
  readonly landmarks: number;
  readonly cells: readonly number[];
  readonly stops: readonly RouteStop[];
  readonly out: Spot;
  readonly points: readonly { readonly x: number; readonly z: number }[];
  readonly along: readonly number[];
}

/** Where a runner is in the maze, and how fast they are going (m/s; 0 standing): structurally the people sim's `MazePose`. */
export interface RoutePose {
  x: number;
  z: number;
  yaw: number;
  moving: boolean;
  speed: number;
}

const { leave, back, speed: JOG, maxSpeed } = CONFIG.RUNNERS;
/** The seconds a runner is out, and the most metres they can cover in them. */
const OUT_FOR = back - leave;
const BUDGET = maxSpeed * OUT_FOR;

/**
 * The seconds a runner at `jog` m/s loses slowing to a stand, and again getting away from one: half the time the
 * change of speed takes at PEOPLE.ease. A stop's stand is that much shorter at each end, so the run between two stops
 * still takes the time the route gave it.
 */
const lost = (jog: number): number => jog / (2 * CONFIG.PEOPLE.ease);
/** The seconds a runner stands at a landmark to check it: one whole look round them. */
const CHECK = TASK_SECONDS.scan;
/** The seconds one check takes out of a run at `jog` m/s: the stand, the slowing into it and the getting away. */
const checkStop = (jog: number): number => CHECK + 2 * lost(jog);
/**
 * The slowest a runner can go over `length` m with `n` checks on the way and be home in time, never over their fastest:
 * the lesser root of length / jog + n (CHECK + jog / ease) = OUT_FOR.
 */
function checkPace(length: number, n: number): number {
  const a = n / CONFIG.PEOPLE.ease, t = OUT_FOR - n * CHECK, disc = t * t - 4 * a * length;
  return disc < 0 ? maxSpeed : Math.min(maxSpeed, (t - Math.sqrt(disc)) / (2 * a));
}
/** The fewest cells out a last part round goes: under that the time is stood out at the stops instead. */
const PART_ROUND = 3;
/** A route's runner slows to a stand at its stops when each leaves a second or more of standing; else they are passed at a run. */
const stands = (route: MazeRoute): boolean => route.stops.length > 0 && route.stops[0].hold >= 2 * lost(route.speed) + 1;

/** The one Stride the runs here are read through (strideAt writes it), read at once. */
const STRIDE: Stride = { d: 0, speed: 0 };

/** The way someone faces going along (dx, dz): the player's yaw, 0 facing -z. */
const yawAlong = (dx: number, dz: number): number => Math.atan2(dx, -dz);

/** `walls` with every edge between the Yard and the maze shut, which seals the Yard: the four gates are the only ones open. */
function sealYard(walls: Walls): Walls {
  const sealed = walls.slice();
  for (let y = CONFIG.YARD_MIN; y <= CONFIG.YARD_MAX; y++) {
    for (let x = CONFIG.YARD_MIN; x <= CONFIG.YARD_MAX; x++) {
      const c = cellIdx(x, y);
      for (const d of DIRS) {
        const n = neighbor(c, d);
        if (n >= 0 && !isYard(n)) sealed[edgeBetween(c, n)] = 1;
      }
    }
  }
  return sealed;
}

/** Steps to `target` from every cell: over the sealed maze, and (made only if a cell needs it) with the Yard let in. */
interface Field {
  readonly target: number;
  readonly sealed: Int32Array;
  open?: Int32Array;
}

/**
 * The route of `id` through `zone` on a day's `walls` (spec C4). It starts and ends at the runner's out spot and visits
 * the zone's landmarks nearest-first by BFS distance, each up to its cell. The BFS keeps out of the Yard, and lets it
 * in only for a cell no other way reaches. Landmarks are dropped from the end while the route is longer than the runner
 * can cover flat out in their time out, and then (down to one) while flat out would leave no time to stand and check
 * each. `speed` is as slow as gets them home with a check at every stop (never under RUNNERS.speed, never over
 * maxSpeed), and the time not run is split into equal stops. If not even the nearest landmark's round trip fits, they
 * head for it and turn back at half the budget, reaching none.
 *
 * A round that leaves time in hand at RUNNERS.speed is run again, whole, as often as fits with a check at every stop
 * (the out cell is one, where a round ends and the next begins: they turn there from a stand); then a last part round
 * goes out along it as far as fits, stands, and comes back the way it went. So no stop is much longer than a look.
 */
export function runnerRoute(walls: Walls, world: Pick<Layout, 'landmarks'>, id: RunnerId, zone: number): MazeRoute {
  const def = npcDef(id);
  if (def.gate === undefined) throw new RangeError(`${id} has no gate to run from`);
  const out = placeSpot(`out${def.gate}`, def.workSlot);
  const home = worldToCell(out.x, out.z);
  const sealed = sealYard(walls);

  const fieldTo = (target: number): Field => ({ target, sealed: bfsDistances(sealed, [target]) });
  /** The distances and walls to walk to `f.target` from `from` by: the sealed maze if it reaches, else the whole one. */
  const via = (f: Field, from: number): { dist: Int32Array; walls: Walls } => {
    if (f.sealed[from] >= 0) return { dist: f.sealed, walls: sealed };
    f.open ??= bfsDistances(walls, [f.target]);
    return { dist: f.open, walls };
  };
  const stepsTo = (f: Field, from: number): number => via(f, from).dist[from];
  /** The cells from `from` to `f.target`, both included, always taking the first open way a step closer. */
  const walk = (f: Field, from: number): number[] => {
    const { dist, walls: w } = via(f, from);
    const cells = [from];
    for (let c = from; dist[c] > 0;) {
      const next = DIRS.find((d) => canPass(w, c, d) && dist[neighbor(c, d)] === dist[c] - 1);
      c = neighbor(c, next as Dir);
      cells.push(c);
    }
    return cells;
  };

  const toHome = fieldTo(home);
  const landmarks: Landmark[] = world.landmarks
    .filter((l) => l.zone === zone && stepsTo(toHome, l.cell) >= 0)
    .sort((a, b) => stepsTo(toHome, a.cell) - stepsTo(toHome, b.cell));
  const centre = cellCenter(home);
  const endM = Math.hypot(out.x - centre.x, out.z - centre.z);

  let cells: number[] = [home];
  let stopAt: number[] = [];
  let reached = 0;
  if (landmarks.length > 0) {
    // legSteps[j]: steps into landmark j from the one before it (the out spot's cell for the first); homeSteps[j]: back.
    const into = landmarks.map((l) => fieldTo(l.cell));
    const legSteps = landmarks.map((l, j) => stepsTo(into[j], j === 0 ? home : landmarks[j - 1].cell));
    const homeSteps = landmarks.map((l) => stepsTo(toHome, l.cell));
    const lengthFor = (k: number): number =>
      2 * endM + CONFIG.CELL * (legSteps.slice(0, k).reduce((a, b) => a + b, 0) + homeSteps[k - 1]);
    let k = landmarks.length;
    while (k > 0 && lengthFor(k) > BUDGET) k--;
    while (k > 1 && lengthFor(k) / maxSpeed + k * checkStop(maxSpeed) > OUT_FOR) k--;
    if (k > 0) {
      for (let j = 0; j < k; j++) {
        cells = cells.concat(walk(into[j], cells[cells.length - 1]).slice(1));
        stopAt.push(cells.length - 1);
      }
      cells = cells.concat(walk(toHome, cells[cells.length - 1]).slice(1));
      reached = k;
    } else {
      // Not even the nearest landmark's round trip fits: out as far as half the budget allows, and back the same way.
      const there = walk(into[0], home);
      const farthest = Math.max(0, Math.min(there.length - 1, Math.floor((BUDGET / 2 - endM) / CONFIG.CELL)));
      const half = there.slice(0, farthest + 1);
      cells = half.concat(half.slice(0, -1).reverse());
    }
  }

  // With time in hand: the round again, whole, and then part of it. `fits`: at their jog, a check at each of n stops.
  const steps = cells.length - 1;
  if (reached > 0 && steps > 0) {
    const round = cells, marks = stopAt, stride = CONFIG.CELL * steps;
    const fits = (metres: number, n: number): boolean => metres / JOG + n * checkStop(JOG) <= OUT_FOR;
    let metres = 2 * endM + stride;
    stopAt = marks.slice();
    while (fits(metres + stride, stopAt.length + 1 + marks.length)) {
      const from = cells.length - 1;
      stopAt.push(from, ...marks.map((i) => from + i));
      cells = cells.concat(round.slice(1));
      metres += stride;
    }
    // The last part round: out to the farthest cell that fits (never the whole round, which did not), and back.
    let far = 0;
    for (let j = PART_ROUND; j < steps; j++) {
      if (!fits(metres + 2 * CONFIG.CELL * j, stopAt.length + 2 + marks.filter((i) => i < j).length)) break;
      far = j;
    }
    if (far > 0) {
      const from = cells.length - 1;
      stopAt.push(from, ...marks.filter((i) => i < far).map((i) => from + i), from + far);
      cells = cells.concat(round.slice(1, far + 1), round.slice(0, far).reverse());
    }
  }

  // The path in metres: the out spot, each cell's centre, the out spot.
  const points: { x: number; z: number }[] = [];
  const along: number[] = [];
  if (cells.length > 1) {
    for (const p of [out, ...cells.map(cellCenter), out]) {
      const last = points[points.length - 1];
      along.push(last ? along[along.length - 1] + Math.hypot(p.x - last.x, p.z - last.z) : 0);
      points.push({ x: p.x, z: p.z });
    }
  } else {
    points.push({ x: out.x, z: out.z });
    along.push(0);
  }
  const length = along[along.length - 1];
  const n = stopAt.length;
  let jog = Math.min(maxSpeed, Math.max(JOG, length / OUT_FOR));
  if (n > 0 && length / jog + n * checkStop(jog) > OUT_FOR) jog = checkPace(length, n);
  const hold = n > 0 ? Math.max(0, OUT_FOR - length / jog) / n : 0;
  const stops = stopAt.map((i, j): RouteStop => ({ cell: cells[i], arrive: along[i + 1] / jog + j * hold, hold }));
  return { length, speed: jog, landmarks: reached, cells, stops, out, points, along };
}

/**
 * Where the runner of `route` is at cycle second `cs`: on the out spot, facing out, before RUNNERS.leave and from
 * RUNNERS.back (or from when they get home); still at each stop, facing the way they came; and running along the path
 * between, facing the way they go. They come out through the gate at a run and go back in at one; into a stop where
 * they stand (stands) they slow down over their last metres, and they pick up speed out of it, never over the route's.
 */
export function mazePoseAt(route: MazeRoute, cs: number): RoutePose {
  const { out, speed: jog, along, stops } = route;
  const standing = (): RoutePose => ({ x: out.x, z: out.z, yaw: out.yaw, moving: false, speed: 0 });
  const t = cs - leave;
  if (t <= 0 || t >= OUT_FOR || route.length === 0) return standing();

  // The run they are on: the one into stop j (and the stand there), or after the last stop the one home.
  const soft = stands(route), early = soft ? lost(jog) : 0;
  let j = 0;
  while (j < stops.length && t >= stops[j].arrive + stops[j].hold - early) j++;
  /** The metres along the path stop k is at: it was reached at the route's speed, less the time stood at the stops before. */
  const at = (k: number): number => (stops[k].arrive - k * stops[k].hold) * jog;
  const from = j === 0 ? 0 : stops[j - 1].arrive + stops[j - 1].hold - early;
  const d0 = j === 0 ? 0 : at(j - 1), run = (j < stops.length ? at(j) : route.length) - d0;
  strideAt(run, jog, t - from, STRIDE, (j === 0 || !soft ? FLYING_START : 0) | (j === stops.length || !soft ? FLYING_END : 0));
  const still = j < stops.length && STRIDE.d >= run;
  const d = d0 + STRIDE.d;
  if (d >= route.length) return standing();

  // The segment d lies in: the last one that starts short of it.
  let i = 0;
  for (let lo = 0, hi = along.length - 2; lo <= hi;) {
    const mid = (lo + hi) >> 1;
    if (along[mid] < d) { i = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const a = route.points[i], b = route.points[i + 1];
  const f = (d - along[i]) / (along[i + 1] - along[i]);
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, yaw: yawAlong(b.x - a.x, b.z - a.z), moving: !still, speed: still ? 0 : STRIDE.speed };
}
