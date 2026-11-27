import { CONFIG } from '../config';
import { BASE_PROPS, BASE_SOLIDS, doorStep, frontOf, hasFront, type BaseBox } from '../core/baseLayout';
import { DIRS, SIDE_UNIT } from '../core/grid';
import { PLACE_SLOTS, placeSpot, type PlaceId } from './places';

// The walk graph people walk on (spec §6), in world metres from the base centre. Its way nodes lie along the two cross
// paths' centre lines, round the hatch and along every spur; each place spot hangs off the way nodes nearest it. It is
// built once from the layout, so it is the same in every world, and a route is the shortest way along it, pulled taut.

export interface WalkGraph {
  nodes: readonly { x: number; z: number }[];
  adj: readonly number[][];
}

export interface Route {
  points: readonly { x: number; z: number }[];
  length: number;
}

type Pt = { x: number; z: number };

/** Metres between way nodes along a line. */
const STEP = 8;
/** The hatch ring: a way node this far along x and along z from the hatch's centre in each quarter. */
const RING = 3;
/** Way nodes this near each other with a clear line between them are joined: each with the next along its line, and near ones across. */
const REACH = STEP + 0.5;
/** Each place spot is joined to this many way nodes. */
const SPOT_LINKS = 3;

/** Metres from the base centre to the middle of its walls, where the gates are. */
const GATE_LINE = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2;
/** Half a gate's opening: a cell less the walls either side of it. */
const GATE_HALF = (CONFIG.CELL - CONFIG.WALL_T) / 2;
const HATCH = BASE_PROPS.find((p) => p.kind === 'cage')!;

/** Metres from a point to a box, 0 inside it. */
const pointGap = (x: number, z: number, b: BaseBox): number =>
  Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minZ - z, 0, z - b.maxZ));

/** Metres from a point to the segment a–b. */
function pointSegmentGap(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** True when the segment a–b enters the box (Liang–Barsky). */
function crosses(ax: number, az: number, bx: number, bz: number, b: BaseBox): boolean {
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  return clip(-dx, ax - b.minX) && clip(dx, b.maxX - ax) && clip(-dz, az - b.minZ) && clip(dz, b.maxZ - az);
}

/**
 * The nearest the segment a–b comes to a box. Apart, two convex shapes are nearest at a corner of one of them: an end
 * of the segment, or a corner of the box.
 */
function segmentGap(ax: number, az: number, bx: number, bz: number, b: BaseBox): number {
  if (crosses(ax, az, bx, bz, b)) return 0;
  return Math.min(
    pointGap(ax, az, b), pointGap(bx, bz, b),
    pointSegmentGap(b.minX, b.minZ, ax, az, bx, bz), pointSegmentGap(b.maxX, b.minZ, ax, az, bx, bz),
    pointSegmentGap(b.minX, b.maxZ, ax, az, bx, bz), pointSegmentGap(b.maxX, b.maxZ, ax, az, bx, bz),
  );
}

/** True when the segment a–b comes no nearer than `r` to any of the boxes. */
function clearOf(boxes: readonly BaseBox[], ax: number, az: number, bx: number, bz: number, r: number): boolean {
  const minX = Math.min(ax, bx) - r, maxX = Math.max(ax, bx) + r, minZ = Math.min(az, bz) - r, maxZ = Math.max(az, bz) + r;
  for (const b of boxes) {
    if (b.maxX < minX || b.minX > maxX || b.maxZ < minZ || b.minZ > maxZ) continue;
    if (segmentGap(ax, az, bx, bz, b) < r) return false;
  }
  return true;
}

/** True when the segment comes no nearer than `r` to any BASE_SOLID. */
export function segmentClear(ax: number, az: number, bx: number, bz: number, r: number = CONFIG.PEOPLE.radius): boolean {
  return clearOf(BASE_SOLIDS, ax, az, bx, bz, r);
}

/**
 * The base's four walls, each less its gate's opening. They are not BASE_SOLIDS (the maze's walls collide on their
 * own), but a walk may pass them only through a gate.
 */
const BASE_WALLS: readonly BaseBox[] = DIRS.flatMap((d) => {
  const [ux, uz] = SIDE_UNIT[d], t = CONFIG.WALL_T / 2, end = GATE_LINE + t;
  const across = ux !== 0;
  const depth = { lo: (ux + uz) * GATE_LINE - t, hi: (ux + uz) * GATE_LINE + t };
  return [[-end, -GATE_HALF], [GATE_HALF, end]].map(([lo, hi]) =>
    across ? { minX: depth.lo, maxX: depth.hi, minZ: lo, maxZ: hi } : { minX: lo, maxX: hi, minZ: depth.lo, maxZ: depth.hi });
});

/** A line a person may walk: clear of the solids, and through the base's walls only at a gate. */
const walkable = (a: Pt, b: Pt): boolean =>
  segmentClear(a.x, a.z, b.x, b.z) && clearOf(BASE_WALLS, a.x, a.z, b.x, b.z, CONFIG.PEOPLE.radius);

/** Points every STEP m or less from a to b, both ends included. */
function along(a: Pt, b: Pt): Pt[] {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP));
  return Array.from({ length: n + 1 }, (_, i) => (i === n ? b : { x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n }));
}

/**
 * The way nodes: out along each arm of the cross paths from the hatch, every STEP m to the gate (the node at the hatch
 * itself is inside the cage, so the four ring nodes stand in for it); the hatch ring; and each spur's centre line, from
 * its door step to where it meets the centre line of the cross path it faces. It stops twice on the way (WAY_SLICES).
 */
function* wayPoints(): Generator<void, Pt[]> {
  const out: Pt[] = [];
  for (const d of DIRS) {
    const [ux, uz] = SIDE_UNIT[d];
    for (let k = STEP; k < GATE_LINE; k += STEP) out.push({ x: HATCH.x + ux * k, z: HATCH.z + uz * k });
    out.push({ x: HATCH.x + ux * GATE_LINE, z: HATCH.z + uz * GATE_LINE });
  }
  for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) out.push({ x: HATCH.x + sx * RING, z: HATCH.z + sz * RING });
  yield;
  const spurred = BASE_PROPS.filter((p) => hasFront(p.kind));
  const half = Math.ceil(spurred.length / 2);
  for (const [n, p] of spurred.entries()) {
    if (n === half) yield;
    const from = doorStep(p), f = frontOf(p);
    out.push(...along(from, f === 'N' || f === 'S' ? { x: from.x, z: HATCH.z } : { x: HATCH.x, z: from.z }));
  }
  return out;
}

interface Built {
  graph: WalkGraph;
  /** How many of the nodes, from the first, are way nodes; the rest are place spots. */
  ways: number;
  /** The node each place's slots stand on, by place. */
  spots: Readonly<Record<PlaceId, readonly number[]>>;
}

/**
 * Up to `k` of the first `ways` nodes with a walkable line to p, nearest first (a tie to the lower index); none of them at
 * p itself (`clear` says whether a line is walkable). Picks the nearest unpicked node `k` or so times, rather than sorting every node by distance for the few it takes.
 */
export function nearestWays(nodes: readonly Pt[], ways: number, p: Pt, k: number, clear: (a: Pt, b: Pt) => boolean = walkable): number[] {
  const d = new Float64Array(ways);
  for (let i = 0; i < ways; i++) d[i] = Math.hypot(nodes[i].x - p.x, nodes[i].z - p.z);
  const out: number[] = [];
  while (out.length < k) {
    let best = -1;
    for (let i = 0; i < ways; i++) if (d[i] !== Infinity && (best < 0 || d[i] < d[best])) best = i;
    if (best < 0) break;
    const gap = d[best];
    d[best] = Infinity;
    if (gap > 0 && clear(p, nodes[best])) out.push(best);
  }
  return out;
}

/**
 * The build's slices, each a run of work with a stop after it (WARM_STEPS takes a turn at each): a first one that only
 * starts the build (its own code is compiled there); the way nodes (WAY_SLICES of them: the arms and ring, then the spurs
 * in two halves); the pairs of way nodes near enough to join, NEAR_SLICES runs of rows; the joins, a first row alone and
 * then JOIN_SLICES runs of rows cut to hold about the same number of line tests; the place spots, the table of slots made
 * (one slice), a first slot alone and then SPOT_SLICES runs of slots; and last, the adjacency lists sorted. A first row
 * or slot is alone because the first line test and the first spot run code that is still cold, which costs about as much
 * as a run of the rest. The stops are the same on every layout, so the number of slices is a constant.
 */
const WAY_SLICES = 3;
const NEAR_SLICES = 3;
const JOIN_SLICES = 12;
const SPOT_SLICES = 24;
export const WALK_GRAPH_SLICES = 1 + WAY_SLICES + NEAR_SLICES + (1 + JOIN_SLICES) + (2 + SPOT_SLICES) + 1;

/**
 * Where each of `n` runs of rows begins (and, last, `rows.length`): the runs hold about the same total weight, a row's
 * weight being what its work costs. A run may be empty.
 */
export function splitByWeight(weights: readonly number[], n: number): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  const bounds = [0];
  let row = 0, sum = 0;
  for (let k = 1; k < n; k++) {
    while (row < weights.length && sum < (total * k) / n) sum += weights[row++];
    bounds.push(row);
  }
  bounds.push(weights.length);
  return bounds;
}

/** As splitByWeight, in n + 1 runs: the first row is a run of its own, and the rest are cut by weight into n. */
export function coldFirstRuns(weights: readonly number[], n: number): number[] {
  if (weights.length === 0) return splitByWeight(weights, n + 1);
  return [0, ...splitByWeight(weights.slice(1), n).map((b) => b + 1)];
}

/** The build, in WALK_GRAPH_SLICES slices: the generator stops after each but the last, and returns the graph. */
function* buildSteps(): Generator<void, Built> {
  yield;
  const nodes: Pt[] = [];
  const index = new Map<string, number>();
  /** The node standing at p, made if there is none yet. */
  const nodeAt = (p: Pt): number => {
    const key = `${p.x},${p.z}`;
    let i = index.get(key);
    if (i === undefined) {
      i = nodes.push({ x: p.x, z: p.z }) - 1;
      index.set(key, i);
    }
    return i;
  };
  const adj: Set<number>[] = [];
  const join = (i: number, j: number) => {
    (adj[i] ??= new Set()).add(j);
    (adj[j] ??= new Set()).add(i);
  };

  for (const p of yield* wayPoints()) nodeAt(p);
  const ways = nodes.length;
  yield;

  // The way nodes within REACH of each, later in the list: the only pairs worth a line test. Row i compares ways - 1 - i nodes.
  const near: number[][] = [];
  const bands = splitByWeight(Array.from({ length: ways }, (_, i) => ways - i), NEAR_SLICES);
  for (let k = 0; k < NEAR_SLICES; k++) {
    for (let i = bands[k]; i < bands[k + 1]; i++) {
      near.push([]);
      for (let j = i + 1; j < ways; j++) if (Math.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z) <= REACH) near[i].push(j);
    }
    yield;
  }
  const rows = coldFirstRuns(near.map((row) => 1 + row.length), JOIN_SLICES);
  for (let k = 0; k <= JOIN_SLICES; k++) {
    for (let i = rows[k]; i < rows[k + 1]; i++) for (const j of near[i]) if (walkable(nodes[i], nodes[j])) join(i, j);
    yield;
  }

  const spots = {} as Record<PlaceId, number[]>;
  const slots: { place: PlaceId; slot: number }[] = [];
  for (const place of Object.keys(PLACE_SLOTS) as PlaceId[]) {
    spots[place] = [];
    for (let slot = 0; slot < PLACE_SLOTS[place]; slot++) slots.push({ place, slot });
  }
  yield;
  const runs = coldFirstRuns(slots.map(() => 1), SPOT_SLICES);
  for (let k = 0; k <= SPOT_SLICES; k++) {
    for (const { place, slot } of slots.slice(runs[k], runs[k + 1])) {
      const s = placeSpot(place, slot), i = nodeAt(s);
      const links = nearestWays(nodes, ways, s, SPOT_LINKS);
      if (links.length === 0 && i >= ways) throw new Error(`${place} slot ${slot} has no clear line to the walk graph`);
      for (const j of links) join(i, j);
      spots[place].push(i);
    }
    yield;
  }
  return { graph: { nodes, adj: nodes.map((_, i) => [...(adj[i] ?? [])].sort((a, b) => a - b)) }, ways, spots };
}

/** Builds the walk graph from the layout, at once. WALK_GRAPH is built once, on first use; another build is the same graph. */
export function buildWalkGraph(): WalkGraph {
  const steps = buildSteps();
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value.graph;
}

/**
 * The built layout, made on first use: nothing at module load pays for it, so the title's first second is free of it.
 * It can be made a slice at a time (advanceWalkGraph, which the title's idle turns call); a read in the middle of that
 * finishes the build from where it stopped, so the result is the same however it was reached.
 */
let built: Built | undefined;
let building: Generator<void, Built> | undefined;
let builds = 0;

/** Runs the build's next slice; true once the graph is built. */
function stepBuild(): boolean {
  if (built) return true;
  building ??= (builds++, buildSteps());
  let r: IteratorResult<void, Built>;
  try {
    r = building.next();
  } catch (e) {
    building = undefined; // a failed build starts over on the next read
    throw e;
  }
  if (!r.done) return false;
  built = r.value;
  building = undefined;
  return true;
}
const BUILT = (): Built => {
  while (!stepBuild());
  return built!;
};

/** Builds the next slice of the walk graph, if it is not all built yet: WALK_GRAPH_SLICES of these build it. */
export function advanceWalkGraph(): void {
  stepBuild();
}

/** True once the walk graph is all built. */
export const walkGraphReady = (): boolean => built !== undefined;

/** How many times the walk graph has been started for WALK_GRAPH and the routes: 1 once anything has read it or advanced it, 0 before. */
export const walkGraphBuilds = (): number => builds;

/** The walk graph, built on first read of `nodes` or `adj`. */
export const WALK_GRAPH: WalkGraph = {
  get nodes() { return BUILT().graph.nodes; },
  get adj() { return BUILT().graph.adj; },
};

/**
 * The nearest way node (on a cross path, round the hatch or on a spur; never a place spot) with a walkable line to the
 * point, or -1 if there is none. The point is in the base or in a maze cell just outside a gate.
 */
export function nodeNear(x: number, z: number): number {
  const p = { x, z };
  const at = WALK_GRAPH.nodes.findIndex((n, i) => i < BUILT().ways && n.x === x && n.z === z);
  return at >= 0 ? at : (nearestWays(WALK_GRAPH.nodes, BUILT().ways, p, 1)[0] ?? -1);
}

/** shortestFrom's answers, by start node. */
const FROM = new Map<number, { dist: Float64Array; prev: Int32Array }>();
/** Shortest distances from one node along WALK_GRAPH, and the node before each on its way there (Dijkstra). */
function shortestFrom(start: number): { dist: Float64Array; prev: Int32Array } {
  const known = FROM.get(start);
  if (known) return known;
  const { nodes, adj } = WALK_GRAPH, n = nodes.length;
  const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  dist[start] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0) break;
    done[u] = 1;
    for (const v of adj[u]) {
      const d = dist[u] + Math.hypot(nodes[v].x - nodes[u].x, nodes[v].z - nodes[u].z);
      if (d < dist[v]) { dist[v] = d; prev[v] = u; }
    }
  }
  const out = { dist, prev };
  FROM.set(start, out);
  return out;
}

/** The path pulled taut: from each point on, straight to the farthest later one it has a walkable line to. */
function taut(path: readonly Pt[]): Pt[] {
  const out = [path[0]];
  for (let i = 0; i < path.length - 1;) {
    let j = path.length - 1;
    while (j > i + 1 && !walkable(path[i], path[j])) j--;
    out.push(path[j]);
    i = j;
  }
  return out;
}

/** A route along `points`, frozen: routes are shared from the memo. */
function routeOf(points: readonly Pt[]): Route {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return Object.freeze({ points: Object.freeze(points.map((p) => Object.freeze({ x: p.x, z: p.z }))), length });
}

const ROUTES = new Map<string, Route>();
/**
 * The way from slot a's spot to slot b's: the shortest along the walk graph, pulled taut. The way back is the same
 * line reversed (the taut pull runs from whichever end's key sorts first). Memoised; throws for a slot a place does
 * not have.
 */
export function routeBetween(a: { place: PlaceId; slot: number }, b: { place: PlaceId; slot: number }): Route {
  const ka = `${a.place}:${a.slot}`, kb = `${b.place}:${b.slot}`, key = `${ka}>${kb}`;
  const known = ROUTES.get(key);
  if (known) return known;
  placeSpot(a.place, a.slot);
  placeSpot(b.place, b.slot);
  let route: Route;
  if (kb < ka) {
    route = routeOf([...routeBetween(b, a).points].reverse());
  } else {
    const from = BUILT().spots[a.place][a.slot], to = BUILT().spots[b.place][b.slot];
    const { dist, prev } = shortestFrom(from);
    if (dist[to] === Infinity) throw new Error(`no way from ${a.place} ${a.slot} to ${b.place} ${b.slot}`);
    const path: Pt[] = [];
    for (let i = to; i >= 0; i = i === from ? -1 : prev[i]) path.push(WALK_GRAPH.nodes[i]);
    route = routeOf(taut(path.reverse()));
  }
  ROUTES.set(key, route);
  return route;
}
