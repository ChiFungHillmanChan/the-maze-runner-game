import { CONFIG } from '../config';
import { BASE_PROPS, BASE_SOLIDS, WALKIN_HOUSES, doorStep, frontOf, hasFront, toWorld, type BaseBox } from '../core/baseLayout';
import { ROOM_WAYS } from '../core/houseRooms';
import { DIRS, SIDE_UNIT } from '../core/grid';
import baked from './baked/walkGraph.json';
import { PLACE_IDS, buildSpotTable, placeSpot, type PlaceId, type Spot } from './places';

// The walk graph people walk on (spec §6), in world metres from the base centre. Its way nodes lie along the two cross
// paths' centre lines, round the hatch and along every spur; each place spot hangs off the way nodes nearest it. It is
// built once from the layout, so it is the same in every world, and a route is the shortest way along it, pulled taut.
// It is baked (scripts/bakeTables.ts writes baked/walkGraph.json, npm run bake:people), and the game reads that;
// buildWalkGraph builds it from the layout again, for the bake and for the test that says the data is up to date.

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
 * itself is inside the cage, so the four ring nodes stand in for it); the hatch ring; each spur's centre line, from
 * its door step to where it meets the centre line of the cross path it faces; and inside each walk-in house (part 6b),
 * one just inside its door, whose pair outside is the door step, and a few on its room's floor (core/houseRooms
 * ROOM_WAYS), so people go in and out by the door.
 */
function wayPoints(): Pt[] {
  const out: Pt[] = [];
  for (const d of DIRS) {
    const [ux, uz] = SIDE_UNIT[d];
    for (let k = STEP; k < GATE_LINE; k += STEP) out.push({ x: HATCH.x + ux * k, z: HATCH.z + uz * k });
    out.push({ x: HATCH.x + ux * GATE_LINE, z: HATCH.z + uz * GATE_LINE });
  }
  for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) out.push({ x: HATCH.x + sx * RING, z: HATCH.z + sz * RING });
  for (const p of BASE_PROPS.filter((q) => hasFront(q.kind))) {
    const from = doorStep(p), f = frontOf(p);
    out.push(...along(from, f === 'N' || f === 'S' ? { x: from.x, z: HATCH.z } : { x: HATCH.x, z: from.z }));
  }
  for (const h of WALKIN_HOUSES) for (const [x, z] of ROOM_WAYS[h.kind]) out.push(toWorld(h, x, z));
  return out;
}

/** What the build makes: the graph, and which node each place's slots stand on. */
export interface Built {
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

/** The place spots the build joins to the paths, a list of slots for each place. */
type SpotTable = Readonly<Record<PlaceId, readonly Spot[]>>;

/**
 * Builds the walk graph from the layout, at once: its nodes, its adjacency lists and the node of each place's slots.
 * `spotTable` is the place spots (built from the layout when left out). Every build of one layout is the same graph.
 */
export function buildWalkGraphData(spotTable: SpotTable = buildSpotTable()): Built {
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

  for (const p of wayPoints()) nodeAt(p);
  const ways = nodes.length;

  // The way nodes within REACH of each, later in the list: the only pairs worth a line test.
  const near: number[][] = [];
  for (let i = 0; i < ways; i++) {
    near.push([]);
    for (let j = i + 1; j < ways; j++) if (Math.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z) <= REACH) near[i].push(j);
  }
  for (let i = 0; i < ways; i++) for (const j of near[i]) if (walkable(nodes[i], nodes[j])) join(i, j);

  const spots = {} as Record<PlaceId, number[]>;
  for (const place of PLACE_IDS) {
    spots[place] = [];
    for (const spot of spotTable[place]) {
      const i = nodeAt(spot), links = nearestWays(nodes, ways, spot, SPOT_LINKS);
      if (links.length === 0 && i >= ways) throw new Error(`${place} slot ${spots[place].length} has no clear line to the walk graph`);
      for (const j of links) join(i, j);
      spots[place].push(i);
    }
  }
  return { graph: { nodes, adj: nodes.map((_, i) => [...(adj[i] ?? [])].sort((a, b) => a - b)) }, ways, spots };
}

/** Builds the walk graph from the layout, at once. */
export function buildWalkGraph(): WalkGraph {
  return buildWalkGraphData().graph;
}

/**
 * The built layout, made from the baked data on first use: nothing at module load pays for it, and what it costs is
 * a few hundred small objects. The baked rows are copied, so the data a reader holds is its own.
 */
let built: Built | undefined;
let builds = 0;
const BUILT = (): Built => {
  if (built) return built;
  builds++;
  built = {
    graph: { nodes: baked.nodes.map(([x, z]) => ({ x, z })), adj: baked.adj.map((row) => [...row]) },
    ways: baked.ways,
    spots: Object.fromEntries(PLACE_IDS.map((id) => [id, [...baked.spots[id]]])) as Record<PlaceId, number[]>,
  };
  return built;
};

/** Makes the walk graph from the baked data now, if it is not made yet. */
export function warmWalkGraph(): void {
  BUILT();
}

/** True once the walk graph is made. */
export const walkGraphReady = (): boolean => built !== undefined;

/** How many times the walk graph has been made from the baked data: 1 once anything has read it or warmed it, 0 before. */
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

/**
 * The way from point `from` to point `to` in the base, as people walk it: from `from` to its nearest way node, along the
 * walk graph to the way node nearest `to`, then to `to`, pulled taut. Each end is in the base or in a maze cell just
 * outside a gate (nodeNear). Null when either end has no walkable line to the graph, or the graph does not join them.
 * Not memoised, but the search from `to`'s node is (shortestFrom), so asking again on the way to one place is cheap.
 */
export function wayBetween(from: Pt, to: Pt): readonly Pt[] | null {
  const a = nodeNear(from.x, from.z), b = nodeNear(to.x, to.z);
  if (a < 0 || b < 0) return null;
  const { dist, prev } = shortestFrom(b);
  if (dist[a] === Infinity) return null;
  const path: Pt[] = [{ x: from.x, z: from.z }];
  for (let i = a; i >= 0; i = i === b ? -1 : prev[i]) path.push(WALK_GRAPH.nodes[i]);
  path.push({ x: to.x, z: to.z });
  return taut(path);
}

/** The routes from each slot (by its key, `place:slot`) to each other: two lookups, nothing built, on every frame's call. */
const ROUTES = new Map<string, Map<string, Route>>();
/** Each place's slot keys, made once: a frame asks for the same few routes again and again. */
const SLOT_KEYS = new Map<PlaceId, string[]>();

/** `place:slot`, the same string each time for a whole-number slot (one past the place's last is still kept: placeSpot throws for it). */
function slotKey(place: PlaceId, slot: number): string {
  if (!Number.isInteger(slot) || slot < 0) return `${place}:${slot}`; // no such slot: placeSpot throws for it below
  let keys = SLOT_KEYS.get(place);
  if (!keys) SLOT_KEYS.set(place, (keys = []));
  return (keys[slot] ??= `${place}:${slot}`);
}
/**
 * The way from slot a's spot to slot b's: the shortest along the walk graph, pulled taut. The way back is the same
 * line reversed (the taut pull runs from whichever end's key sorts first). Memoised; throws for a slot a place does
 * not have.
 */
export function routeBetween(a: { place: PlaceId; slot: number }, b: { place: PlaceId; slot: number }): Route {
  const ka = slotKey(a.place, a.slot), kb = slotKey(b.place, b.slot);
  const known = ROUTES.get(ka)?.get(kb);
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
  let row = ROUTES.get(ka);
  if (!row) ROUTES.set(ka, (row = new Map()));
  row.set(kb, route);
  return route;
}
