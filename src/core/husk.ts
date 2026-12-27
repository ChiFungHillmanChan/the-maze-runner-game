import { CONFIG } from '../config';
import {
  ANCHOR_OFFSET, MID, N, SIDE_UNIT, V_EDGES, WALL_FACE, canPass, cellCenter, cellIdx, gridIndex, toGrid, worldToCell, type Walls,
} from './grid';
import { segmentClear } from './los';
import { astar, bfsDistances } from './pathfind';
import type { HideSpot } from './placements';
import type { Rng } from './rng';
import { inSealed, type Sealed } from './sealed';
import { isYard } from './sectors';

const H = CONFIG.HUSK;

/**
 * The build's modes, and the beta's two (stage 06): `called`, a Husk called by its right name, which follows the player
 * and never catches; and `raid`, one that came through the 03:00 hole in the base's north wall, which walks to the fence
 * or gate at `lure` and stands at it (its `timer` counting the seconds there) while the night smashes it.
 */
export type HuskMode = 'patrol' | 'investigate' | 'chase' | 'search' | 'sniff' | 'flush' | 'stunned' | 'flee' | 'called' | 'raid' | 'struck' | 'reach';
/** What a step tells the game: the player was caught in the open, or flushed out of a hide spot. */
export type HuskEvent = 'none' | 'caught' | 'flush';

export interface Husk {
  id: number;
  /** World position in metres. */
  x: number;
  z: number;
  /** Facing, measured like player yaw: 0 is north and forward = (sin, −cos). */
  heading: number;
  mode: HuskMode;
  /** Cells still to walk to, in order, ending at the current goal cell. [] once h stands in that cell. */
  path: number[];
  /** Seconds left in the current search, sniff or stun. */
  timer: number;
  /** Seconds until a chase next repaths. */
  repath: number;
  /** Where the player was last seen (or heard, after an investigate). A search runs around it. */
  lastSeen: { x: number; z: number } | null;
  /** Seconds a chase has gone without seeing the player. 0 means it saw them on its last step. */
  unseen: number;
  /** Hide spot ids this search has still to sniff, nearest first. */
  checkSpots: number[];
  /** Hide spot id being sniffed or flushed, -1 for none. */
  spot: number;
  /** A point a lure sent it to (lureHusk): investigate walks there before it searches. null for none. */
  lure: { x: number; z: number } | null;
  /** A flee has picked its goal: it picks one once, then runs there, or waits where it is when it cannot. */
  fled: boolean;
  /**
   * Seconds left of the spot hold: a chase that starts on spotting the player first stands this long to scream
   * (CONFIG.HUSK.spotHold), its mode already 'chase'. 0 when not holding, and always 0 outside a chase.
   */
  hold: number;
  /** A multiplier on every move it makes (beta stage 06: P6's +10% a fix, a wrong name's 1.15). Absent: 1. */
  speed?: number;
}

/** What a Husk can know about the player this step. `hiddenIn` is a hide spot id, -1 when not hidden. */
export interface PlayerView {
  x: number;
  z: number;
  hiddenIn: number;
  lanternOn: boolean;
  /** Making noise (sprinting): patrolling Husks within CONFIG.PLAYER.noiseRadius come to look. */
  noisy: boolean;
  /** The player slipped into `hiddenIn` this step. */
  justHid: boolean;
  /** Crouching (ruling C3): the close sense reaches only CONFIG.CROUCH.huskProximity. */
  crouched: boolean;
}

export interface HuskEnv {
  /** Walls as they block movement now: an edge mid-slide counts as closed. */
  walls: Walls;
  hideSpots: HideSpot[];
  rng: Rng;
  /**
   * The walls a Husk plans its routes on, when they differ from `walls` (which it senses and is shut in by): `walls`
   * with every gate shut (shutGates). With the gates held open this keeps every route out of the Yard, so a chase
   * turns back at the line. Without it, routes follow `walls`.
   */
  plan?: Walls;
  /** Cells a patrol or search never picks to walk to, given `walls` (offLimits). Without it, any cell will do. */
  avoid?: (cell: number, walls: Walls) => boolean;
  /**
   * The walls a called Husk walks (beta §8.6: following you, it may pass the gate): `walls` with the base's gates open.
   * Without it, `walls`.
   */
  open?: Walls;
}

/** Metres a called Husk keeps from the player (beta stage 06). */
export const FOLLOW_GAP = 1.6;
/** Metres past which a called Husk hurries at the chase's speed to catch up; nearer, it walks at the investigate's. */
export const FOLLOW_FAR = 6;

export function newHusk(id: number, cell: number): Husk {
  const c = cellCenter(cell);
  return { id, x: c.x, z: c.z, heading: 0, mode: 'patrol', path: [], timer: 0, repath: 0, lastSeen: null, unseen: 0, checkSpots: [], spot: -1, lure: null, fled: false, hold: 0 };
}

/** True while h is within CONFIG.HUSKS.activeRadius cells (Chebyshev) of the player at (px, pz): only then it steps. */
export function isActive(h: Pick<Husk, 'x' | 'z'>, px: number, pz: number): boolean {
  const r = CONFIG.HUSKS.activeRadius;
  return Math.abs(gridIndex(h.x) - gridIndex(px)) <= r && Math.abs(gridIndex(h.z) - gridIndex(pz)) <= r;
}

/**
 * The maze's HuskEnv.avoid: the Yard, which Husks never enter, and the sealed block while `walls` shut its core door.
 * Walking to either would cost a route that cannot be found.
 */
export function offLimits(sealed: Sealed): (cell: number, walls: Walls) => boolean {
  return (cell, walls) => isYard(cell) || (walls[sealed.door] !== 0 && inSealed(sealed, cell));
}

/** True while h is within activeRadius cells of any of `centres`: the player, and whatever else keeps a Husk stepping. */
export function isActiveNear(h: Pick<Husk, 'x' | 'z'>, centres: readonly { x: number; z: number }[]): boolean {
  for (let i = 0; i < centres.length; i++) if (isActive(h, centres[i].x, centres[i].z)) return true; // no closure: every Husk, every step
  return false;
}

/** `walls` with the `gates` edges shut, written into `into` (a fresh copy without it): the walls a Husk plans on. */
export function shutGates(walls: Walls, gates: Iterable<number>, into: Walls = new Uint8Array(walls.length)): Walls {
  if (into !== walls) into.set(walls);
  for (const e of gates) into[e] = 1;
  return into;
}

/** Sends h to investigate the point (x, z): it walks there, then searches where it stands. It still hunts what it sees. */
export function lureHusk(h: Husk, x: number, z: number): void {
  startPatrol(h);
  h.mode = 'investigate';
  h.lure = { x, z };
  h.unseen = 0;
}

/**
 * Drives h away from (fromX, fromZ) at chase speed for `seconds`, blind to the player: it flees along a path to
 * the farthest cell it can reach nearby, and when the time runs out it searches where it ends up.
 */
export function repelHusk(h: Husk, fromX: number, fromZ: number, seconds: number): void {
  startPatrol(h);
  h.mode = 'flee';
  h.fled = false;
  h.timer = seconds;
  h.unseen = 0;
  setLastSeen(h, fromX, fromZ); // the point it flees from
}

/** `walls` with the `gates` edges open, written into `into` (a fresh copy without it): the walls a called Husk walks. */
export function openGates(walls: Walls, gates: Iterable<number>, into: Walls = new Uint8Array(walls.length)): Walls {
  if (into !== walls) into.set(walls);
  for (const e of gates) into[e] = 0;
  return into;
}

/** Called by its right name (beta stage 06): it stops what it was doing and follows the player ('called'). */
export function callHusk(h: Husk): void {
  startPatrol(h);
  h.mode = 'called';
  h.timer = 0;
  h.repath = 0;
  h.lastSeen = null;
  h.unseen = 0;
}

/**
 * The axe on a Husk (beta 15e, §8.2): `knock` m straight back from the swing over `knockTime` s, never out of its own
 * cell; it staggers `stun` s in all (the render's stagger), then chases. NPC_05 reaches out instead, `reach` s.
 */
export const STRIKE = { knock: 1.2, knockTime: 0.25, stun: 1.9, reach: 3 } as const;
/** How near a struck Husk is knocked to its cell's side: never into the wall's face. */
const KNOCK_MARGIN = 0.5;

/**
 * Struck by the axe swung from (fromX, fromZ) (beta 15e): it is knocked back along the line from there, then staggers
 * ('struck', its timer the stagger's seconds) and chases. The point swung from is kept in `lure` as the knock's origin.
 */
export function strikeHusk(h: Husk, fromX: number, fromZ: number): void {
  startPatrol(h);
  h.mode = 'struck';
  h.timer = STRIKE.stun;
  h.lure = { x: fromX, z: fromZ };
  h.heading = Math.atan2(fromX - h.x, -(fromZ - h.z)); // it faces the swing as it reels back
}

/** NPC_05 swung at (beta 15e, §8.2): it stops where it stands and reaches out toward (x, z), STRIKE.reach s; then patrols. */
export function reachHusk(h: Husk, x: number, z: number): void {
  startPatrol(h);
  h.mode = 'reach';
  h.timer = STRIKE.reach;
  if (x !== h.x || z !== h.z) h.heading = Math.atan2(x - h.x, -(z - h.z));
}

/** Called by a wrong name (beta stage 06): it lunges, chasing the player at (x, z) at once, with no scream first. */
export function lungeHusk(h: Husk, x: number, z: number): void {
  startPatrol(h);
  startChase(h);
  setLastSeen(h, x, z);
}

/** Sent to smash the fence or gate at `at` (beta stage 06's raid, stage 08's 03:00 hole): it walks there and stands. */
export function raidHusk(h: Husk, at: { x: number; z: number }): void {
  startPatrol(h);
  h.mode = 'raid';
  h.lure = { x: at.x, z: at.z };
  h.timer = 0;
  h.lastSeen = null;
  h.unseen = 0;
}

/**
 * A Husk back within range of the player after standing frozen (isActive): it patrols on from where it stands, with
 * no path, and whatever it was chasing, searching or flushing is forgotten.
 */
export function wakeHusk(h: Husk): void {
  startPatrol(h);
  h.timer = 0;
  h.repath = 0;
  h.lastSeen = null;
  h.unseen = 0;
}

// ---- senses ----

const COS_HALF_FOV = Math.cos(((H.fovDeg / 2) * Math.PI) / 180);
/** Within this many metres of a grid line counts as on it. */
const LINE_TOL = 1e-6;
/** How far to either side of a grid line the two side checks look. */
const LINE_NUDGE = 1e-3;

/** The world coordinate of the grid line through m, or NaN when m is not on one. */
function gridLineAt(m: number): number {
  const line = (Math.round(toGrid(m)) - MID - 0.5) * CONFIG.CELL;
  return Math.abs(m - line) < LINE_TOL ? line : NaN;
}

/**
 * Line of sight along the grid line x = `line` (vertical) or z = `line`, from a to b along it. segmentClear would file
 * such a segment under the cells on one side only, so here the cells on both sides must be clear, and no wall may
 * lie on the line itself.
 */
function lineClear(walls: Walls, vertical: boolean, line: number, a: number, b: number): boolean {
  for (const off of [-LINE_NUDGE, LINE_NUDGE]) {
    const clear = vertical
      ? segmentClear(walls, line + off, a, line + off, b)
      : segmentClear(walls, a, line + off, b, line + off);
    if (!clear) return false;
  }
  // Both side checks passed, so both ends are on the grid and the line is not its outer boundary.
  const k = Math.round(toGrid(line)) - 1; // the line runs between cells k and k + 1 across it
  const lo = Math.floor(toGrid(Math.min(a, b))), hi = Math.floor(toGrid(Math.max(a, b)));
  for (let i = lo; i <= hi; i++) if (walls[vertical ? i * (N - 1) + k : V_EDGES + k * N + i]) return false;
  return true;
}

/** segmentClear, made conservative for a segment lying on a grid line (see lineClear). */
function sightClear(walls: Walls, ax: number, az: number, bx: number, bz: number): boolean {
  const lx = gridLineAt(ax);
  if (lx === gridLineAt(bx)) return lineClear(walls, true, lx, az, bz); // NaN never equals NaN
  const lz = gridLineAt(az);
  if (lz === gridLineAt(bz)) return lineClear(walls, false, lz, ax, bx);
  return segmentClear(walls, ax, az, bx, bz);
}

/**
 * Never while hidden. Within CONFIG.HUSK.proximity in any direction (CONFIG.CROUCH.huskProximity for a crouched player,
 * its "hearing"); otherwise within sight range (longer when the lantern is on) and inside the field of view around
 * `heading`. Always needs a clear line through the walls.
 */
export function canSee(h: Husk, p: PlayerView, walls: Walls): boolean {
  if (p.hiddenIn >= 0) return false;
  const dx = p.x - h.x, dz = p.z - h.z;
  const d = Math.hypot(dx, dz);
  if (d > (p.crouched ? CONFIG.CROUCH.huskProximity : H.proximity)) {
    if (d > (p.lanternOn ? H.sightLantern : H.sightDark)) return false;
    if ((dx * Math.sin(h.heading) - dz * Math.cos(h.heading)) / d < COS_HALF_FOV) return false;
  }
  return sightClear(walls, h.x, h.z, p.x, p.z);
}

// ---- movement ----

const centreX = (c: number): number => ((c % N) - MID) * CONFIG.CELL;
const centreZ = (c: number): number => (Math.floor(c / N) - MID) * CONFIG.CELL;
/** A hide spot's anchor (as anchorOf in grid.ts), without allocating. */
const spotX = (s: HideSpot): number => centreX(s.cell) + SIDE_UNIT[s.side][0] * ANCHOR_OFFSET;
const spotZ = (s: HideSpot): number => centreZ(s.cell) + SIDE_UNIT[s.side][1] * ANCHOR_OFFSET;
/** Farther than this from its cell centre toward a side, a husk stands inside the wall on that side. */
const IN_WALL = WALL_FACE;
/** How far toward a closed side a husk may steer: just short of IN_WALL, so float error never puts it inside. */
const STEER_MAX = IN_WALL - 1e-6;

/** True when a and b are orthogonal neighbours with an open edge between them. */
function openBetween(walls: Walls, a: number, b: number): boolean {
  const ax = a % N, ay = (a - ax) / N, bx = b % N, by = (b - bx) / N;
  if (ay === by && Math.abs(ax - bx) === 1) return walls[ay * (N - 1) + Math.min(ax, bx)] === 0;
  if (ax === bx && Math.abs(ay - by) === 1) return walls[V_EDGES + Math.min(ay, by) * N + ax] === 0;
  return false;
}

/** The cells to walk from `here` to `goal`, without `here`, or null when there is no way. */
function route(walls: Walls, here: number, goal: number): number[] | null {
  const r = astar(walls, here, goal);
  r?.shift();
  return r;
}

/** The walls a Husk walks and plans on. */
const plan = (env: HuskEnv): Walls => env.plan ?? env.walls;

/**
 * route() on the planning walls. A goal the Husks never enter (the Yard) with its gate held open has no such route;
 * then it is the route the real walls give, cut at the first cell they never enter: the Husk walks up to the line.
 */
function routeFor(env: HuskEnv, here: number, goal: number): number[] | null {
  const r = route(plan(env), here, goal);
  if (r || !env.plan || !env.avoid?.(goal, env.walls)) return r;
  const through = route(env.walls, here, goal);
  if (!through) return null;
  const k = through.findIndex((c) => env.avoid!(c, env.walls));
  return k < 0 ? through : through.slice(0, k);
}

/** Puts h on its cell centre and repaths to the same goal cell: path [] when that can no longer be reached. */
function backToCentre(h: Husk, walls: Walls, here: number): void {
  h.x = centreX(here);
  h.z = centreZ(here);
  if (h.path.length === 0) return;
  const r = route(walls, here, h.path[h.path.length - 1]);
  if (r) h.path = r;
  else h.path.length = 0;
}

/** If a wall closed over h since its last step, sends it back to its cell centre. True when it did. */
function leaveClosedWall(h: Husk, walls: Walls): boolean {
  const c = worldToCell(h.x, h.z);
  const ox = h.x - centreX(c), oz = h.z - centreZ(c);
  const inWall = (ox > IN_WALL && !canPass(walls, c, 'E')) || (ox < -IN_WALL && !canPass(walls, c, 'W'))
    || (oz > IN_WALL && !canPass(walls, c, 'S')) || (oz < -IN_WALL && !canPass(walls, c, 'N'));
  if (inWall) backToCentre(h, walls, c);
  return inWall;
}

/** Moves h up to `budget` metres straight toward (tx, tz), facing the way it goes. Returns the metres left over. */
function stepToward(h: Husk, tx: number, tz: number, budget: number): number {
  const dx = tx - h.x, dz = tz - h.z;
  const d = Math.hypot(dx, dz);
  if (d === 0) return budget;
  h.heading = Math.atan2(dx, -dz);
  if (d <= budget) {
    h.x = tx;
    h.z = tz;
    return budget - d;
  }
  h.x += (dx / d) * budget;
  h.z += (dz / d) * budget;
  return 0;
}

/**
 * Walks h up to `budget` metres: through the cell centres on h.path, then straight toward (tx, tz) once in that
 * point's cell. Before each crossing it checks the edge is still open; if not, h goes back to its cell centre and
 * repaths instead. The point is first pulled back out of any closed wall of its cell (a stale lastSeen can sit in a
 * doorway that has since shut). True once h is within CONFIG.HUSK.arrive of that reachable point.
 */
function travel(h: Husk, walls: Walls, budget: number, tx: number, tz: number): boolean {
  while (h.path.length > 0 && budget > 0) {
    const here = worldToCell(h.x, h.z), next = h.path[0];
    if (next !== here && !openBetween(walls, here, next)) {
      backToCentre(h, walls, here);
      return false;
    }
    const wx = centreX(next), wz = centreZ(next);
    if (next !== here) {
      // Standing past a wall face (in the gap of an open side), it first comes back in line with the way to `next`:
      // the straight walk to that centre would otherwise enter `next` inside a closed wall on that side. It compares
      // against the limit coordinate itself, which stepToward lands on exactly, so this never fires twice in a row.
      const sameRow = wz === centreZ(here);
      const across = sameRow ? h.z : h.x, centre = sameRow ? wz : wx;
      const side = Math.sign(across - centre), limit = centre + side * STEER_MAX;
      if (side * (across - limit) > 0) {
        budget = sameRow ? stepToward(h, h.x, limit, budget) : stepToward(h, limit, h.z, budget);
        continue;
      }
    }
    budget = stepToward(h, wx, wz, budget);
    if (h.x === wx && h.z === wz) h.path.shift();
  }
  const c = worldToCell(tx, tz);
  if (h.path.length > 0 || worldToCell(h.x, h.z) !== c) return false;
  const cx = centreX(c), cz = centreZ(c), x = c % N, y = (c - x) / N;
  if (x === N - 1 || !openBetween(walls, c, c + 1)) tx = Math.min(tx, cx + STEER_MAX);
  if (x === 0 || !openBetween(walls, c, c - 1)) tx = Math.max(tx, cx - STEER_MAX);
  if (y === N - 1 || !openBetween(walls, c, c + N)) tz = Math.min(tz, cz + STEER_MAX);
  if (y === 0 || !openBetween(walls, c, c - N)) tz = Math.max(tz, cz - STEER_MAX);
  if (budget > 0) stepToward(h, tx, tz, budget);
  return Math.hypot(tx - h.x, tz - h.z) <= H.arrive;
}

/** Walks along h.path to its last cell's centre. True on arrival; also once there is no path. */
function travelPath(h: Husk, walls: Walls, budget: number): boolean {
  if (h.path.length === 0) return true;
  const goal = h.path[h.path.length - 1];
  return travel(h, walls, budget, centreX(goal), centreZ(goal));
}

/** Heads for the point (tx, tz), repathing only when h.path does not already lead to its cell, and walks toward it. */
function goTo(h: Husk, walls: Walls, budget: number, tx: number, tz: number): 'moving' | 'arrived' | 'unreachable' {
  const goal = worldToCell(tx, tz), here = worldToCell(h.x, h.z);
  if ((h.path.length > 0 ? h.path[h.path.length - 1] : here) !== goal) {
    const r = route(walls, here, goal);
    if (!r) {
      h.path.length = 0;
      return 'unreachable';
    }
    h.path = r;
  }
  return travel(h, walls, budget, tx, tz) ? 'arrived' : 'moving';
}

/**
 * Sets h.path to a reachable random cell within `radius` cells of `around`, trying a few cells at most. A cell
 * env.avoid rules out counts as a try.
 */
function pickTarget(h: Husk, env: HuskEnv, around: number, radius: number): void {
  const here = worldToCell(h.x, h.z);
  const ax = around % N, ay = (around - ax) / N;
  const x0 = Math.max(0, ax - radius), x1 = Math.min(N - 1, ax + radius);
  const y0 = Math.max(0, ay - radius), y1 = Math.min(N - 1, ay + radius);
  for (let i = 0; i < H.targetTries; i++) {
    const goal = cellIdx(x0 + env.rng.int(x1 - x0 + 1), y0 + env.rng.int(y1 - y0 + 1));
    if (goal === here || env.avoid?.(goal, env.walls)) continue;
    const r = routeFor(env, here, goal);
    if (r) {
      h.path = r;
      return;
    }
  }
}

function spotById(env: HuskEnv, id: number): HideSpot | undefined {
  for (const s of env.hideSpots) if (s.id === id) return s;
  return undefined;
}

// ---- mode changes ----

function setLastSeen(h: Husk, x: number, z: number): void {
  if (h.lastSeen) {
    h.lastSeen.x = x;
    h.lastSeen.z = z;
  } else h.lastSeen = { x, z };
}

function startPatrol(h: Husk): void {
  h.mode = 'patrol';
  h.lure = null;
  h.path.length = 0;
  h.checkSpots.length = 0;
  h.spot = -1;
  h.hold = 0;
}

/** Starts a chase that repaths at once, after standing `hold` s (the spot hold). lastSeen is left for the caller. */
function startChase(h: Husk, hold = 0): void {
  h.mode = 'chase';
  h.lure = null;
  h.unseen = 0;
  h.repath = 0;
  h.path.length = 0;
  h.hold = hold;
}

/** Sees the player: a chase, first standing `hold` s to scream (none for a pursuit that never stopped). */
function spotted(h: Husk, p: PlayerView, hold: number = H.spotHold): HuskEvent {
  setLastSeen(h, p.x, p.z);
  startChase(h, hold);
  return 'none';
}

/** A 12 s search around (x, z), with the hide spots within CONFIG.HUSK.searchRadius cells queued nearest first. */
function startSearch(h: Husk, env: HuskEnv, x: number, z: number): void {
  h.mode = 'search';
  h.timer = H.searchTime;
  h.path.length = 0;
  setLastSeen(h, x, z);
  const c = worldToCell(x, z);
  const cx = c % N, cy = (c - cx) / N;
  h.checkSpots = env.hideSpots
    .filter((s) => Math.max(Math.abs((s.cell % N) - cx), Math.abs(Math.floor(s.cell / N) - cy)) <= H.searchRadius)
    .map((s) => ({ id: s.id, d: Math.hypot(spotX(s) - x, spotZ(s) - z) }))
    .sort((a, b) => a.d - b.d || a.id - b.id)
    .map((s) => s.id);
}

/** Back to the search after a sniff found nothing: the queue carries on and the 12 s start again. */
function resumeSearch(h: Husk): void {
  h.mode = 'search';
  h.timer = H.searchTime;
  h.path.length = 0;
  h.spot = -1;
}

function startFlush(h: Husk, spot: number): void {
  h.mode = 'flush';
  h.spot = spot;
  h.path.length = 0;
  h.hold = 0;
}

/** The player is forced out at the spot: h stands stunned there, then chases from it. */
function flushOut(h: Husk, s: HideSpot): HuskEvent {
  h.mode = 'stunned';
  h.timer = H.flushStun;
  h.path.length = 0;
  setLastSeen(h, spotX(s), spotZ(s));
  return 'flush';
}

// ---- modes ----

function patrol(h: Husk, p: PlayerView, env: HuskEnv, move: number): HuskEvent {
  if (canSee(h, p, env.walls)) return spotted(h, p);
  if (p.noisy && Math.hypot(p.x - h.x, p.z - h.z) <= CONFIG.PLAYER.noiseRadius) {
    const r = routeFor(env, worldToCell(h.x, h.z), worldToCell(p.x, p.z));
    if (r) {
      h.mode = 'investigate';
      h.path = r;
      return 'none';
    }
  }
  // A husk sent back to its cell centre this step stands still, so it picks its next target on a later step.
  if (h.path.length === 0 && move > 0) pickTarget(h, env, worldToCell(h.x, h.z), H.patrolRadius);
  travelPath(h, plan(env), H.patrol * move);
  return 'none';
}

/** Walks to the noise cell (the end of h.path), then searches there. A path lost to the walls searches where it is. */
function investigate(h: Husk, p: PlayerView, env: HuskEnv, move: number): HuskEvent {
  if (canSee(h, p, env.walls)) return spotted(h, p);
  if (h.lure) {
    // Walks to the lure's point itself; one it cannot reach, or has reached, is searched round where the Husk stands.
    if (goTo(h, plan(env), H.investigate * move, h.lure.x, h.lure.z) === 'moving') return 'none';
    h.lure = null;
    startSearch(h, env, h.x, h.z);
  } else if (travelPath(h, plan(env), H.investigate * move)) startSearch(h, env, h.x, h.z);
  return 'none';
}

/**
 * The spot hold (h.hold): it stands to scream, watching for the player and turned on where it last saw them, and still
 * catches one who walks into it. Its loseSight clock waits for the chase proper: unseen only says whether it saw them
 * on this step, so a justHid on the next counts as seen slipping in only when it did.
 */
function scream(h: Husk, p: PlayerView, env: HuskEnv, dt: number): HuskEvent {
  h.hold = Math.max(0, h.hold - dt);
  if (canSee(h, p, env.walls)) {
    setLastSeen(h, p.x, p.z);
    h.unseen = 0;
  } else h.unseen = Math.max(dt, 1e-9);
  const last = h.lastSeen;
  if (last && (last.x !== h.x || last.z !== h.z)) h.heading = Math.atan2(last.x - h.x, -(last.z - h.z));
  return p.hiddenIn < 0 && Math.hypot(p.x - h.x, p.z - h.z) <= H.catchDist ? 'caught' : 'none';
}

function chase(h: Husk, p: PlayerView, env: HuskEnv, dt: number, move: number): HuskEvent {
  // unseen === 0 here means it saw the player on its previous step, so it saw them slip in.
  if (p.justHid && p.hiddenIn >= 0 && h.unseen === 0) {
    startFlush(h, p.hiddenIn);
    return 'none';
  }
  if (h.hold > 0) return scream(h, p, env, dt);
  if (canSee(h, p, env.walls)) {
    setLastSeen(h, p.x, p.z);
    h.unseen = 0;
  } else h.unseen += dt;
  const last = h.lastSeen;
  if (!last || h.unseen > H.loseSight) {
    const at = last ?? h;
    startSearch(h, env, at.x, at.z);
    return 'none';
  }
  const tx = last.x, tz = last.z;
  const target = worldToCell(tx, tz);
  h.repath -= dt;
  if (worldToCell(h.x, h.z) === target) {
    // Steer straight at it, and repath the moment it leaves this cell.
    h.path.length = 0;
    h.repath = 0;
  } else if (h.repath <= 0) {
    h.repath = H.repath;
    const r = routeFor(env, worldToCell(h.x, h.z), target);
    if (r) h.path = r;
    else h.path.length = 0;
  }
  const walking = h.path.length > 0;
  travel(h, plan(env), H.chase * move, tx, tz);
  // A path planned toward an older sighting ran out short of the target: plan again next step.
  if (walking && h.path.length === 0 && worldToCell(h.x, h.z) !== target) h.repath = 0;
  if (p.hiddenIn < 0 && Math.hypot(p.x - h.x, p.z - h.z) <= H.catchDist) return 'caught';
  return 'none';
}

function search(h: Husk, p: PlayerView, env: HuskEnv, dt: number, move: number): HuskEvent {
  if (canSee(h, p, env.walls)) return spotted(h, p);
  h.timer -= dt;
  if (h.timer <= 0) {
    startPatrol(h);
    return 'none';
  }
  while (h.checkSpots.length > 0) {
    const s = spotById(env, h.checkSpots[0]);
    const res = s ? goTo(h, plan(env), H.investigate * move, spotX(s), spotZ(s)) : 'unreachable';
    if (!s || res === 'unreachable') {
      h.checkSpots.shift();
      continue;
    }
    if (res === 'arrived') {
      h.checkSpots.shift();
      h.mode = 'sniff';
      h.spot = s.id;
      h.timer = H.sniffTime;
      h.path.length = 0;
    }
    return 'none';
  }
  // Every spot sniffed: wander the cells around the search centre.
  if (h.path.length === 0 && move > 0) {
    const at = h.lastSeen ?? h;
    pickTarget(h, env, worldToCell(at.x, at.z), H.searchRadius);
  }
  travelPath(h, plan(env), H.investigate * move);
  return 'none';
}

/** The reachable cell near h that lies farthest from (fx, fz), or h's own cell when none is farther than it. */
function farthestFrom(h: Husk, env: HuskEnv, fx: number, fz: number): number {
  const here = worldToCell(h.x, h.z);
  const dist = bfsDistances(plan(env), [here], H.patrolRadius);
  let best = here, bestD = Math.hypot(h.x - fx, h.z - fz);
  for (let c = 0; c < dist.length; c++) {
    if (dist[c] < 0 || env.avoid?.(c, env.walls)) continue;
    const d = Math.hypot(centreX(c) - fx, centreZ(c) - fz);
    if (d > bestD) { best = c; bestD = d; }
  }
  return best;
}

/** Driven back from the point in lastSeen: runs to the farthest cell near it, blind to the player, then searches. One goal pick per flee. */
function flee(h: Husk, env: HuskEnv, dt: number, move: number): HuskEvent {
  h.timer -= dt;
  if (h.timer <= 0) {
    startSearch(h, env, h.x, h.z);
    return 'none';
  }
  if (!h.fled && move > 0 && h.lastSeen) {
    // The goal is picked once, on the first step it can walk: at the end of its path, or cornered, it waits.
    h.fled = true;
    const here = worldToCell(h.x, h.z), goal = farthestFrom(h, env, h.lastSeen.x, h.lastSeen.z);
    if (goal !== here) h.path = route(plan(env), here, goal) ?? [];
  }
  travelPath(h, plan(env), H.chase * move);
  return 'none';
}

/** Stands at the spot for the sniff. It never finds a player hidden there, only one out of it in sight. */
function sniff(h: Husk, p: PlayerView, env: HuskEnv, dt: number): HuskEvent {
  if (canSee(h, p, env.walls)) return spotted(h, p);
  h.timer -= dt;
  if (h.timer <= 0) resumeSearch(h);
  return 'none';
}

/** Saw the player hide: goes straight to the spot at chase speed and tears it open. */
function flush(h: Husk, p: PlayerView, env: HuskEnv, move: number): HuskEvent {
  if (canSee(h, p, env.walls)) return spotted(h, p, 0); // they slipped back out in sight: the pursuit goes on, no hold
  const s = spotById(env, h.spot);
  if (!s) {
    startSearch(h, env, h.x, h.z);
    return 'none';
  }
  const res = goTo(h, plan(env), H.chase * move, spotX(s), spotZ(s));
  if (res === 'arrived' && p.hiddenIn === s.id) return flushOut(h, s);
  if (res !== 'moving') startSearch(h, env, spotX(s), spotZ(s)); // empty, or walled off: search around it
  return 'none';
}

function stunned(h: Husk, p: PlayerView, env: HuskEnv, dt: number): HuskEvent {
  h.timer -= dt;
  if (h.timer > 0) return 'none';
  startChase(h);
  // Unless it sees the player right now, it has not seen them: a justHid on the next step must not count as seen
  // slipping in, so unseen starts above 0.
  if (canSee(h, p, env.walls)) setLastSeen(h, p.x, p.z);
  else h.unseen = Math.max(dt, 1e-9);
  return 'none';
}

/**
 * Struck (beta 15e): for its first STRIKE.knockTime s it slides back from the swing (`lure`) at STRIKE.knock over that
 * time, kept KNOCK_MARGIN inside its own cell; then it stands, staggering, and once its timer is out it chases.
 */
function struck(h: Husk, p: PlayerView, env: HuskEnv, dt: number): HuskEvent {
  const before = h.timer;
  h.timer -= dt;
  const knocked = Math.max(0, Math.min(before, STRIKE.stun) - Math.max(h.timer, STRIKE.stun - STRIKE.knockTime));
  if (knocked > 0 && h.lure) {
    const dx = h.x - h.lure.x, dz = h.z - h.lure.z, d = Math.hypot(dx, dz);
    if (d > 1e-9) {
      const step = (STRIKE.knock * knocked) / STRIKE.knockTime, c = cellCenter(worldToCell(h.x, h.z)), lim = CONFIG.CELL / 2 - KNOCK_MARGIN;
      h.x = Math.min(c.x + lim, Math.max(c.x - lim, h.x + (dx / d) * step));
      h.z = Math.min(c.z + lim, Math.max(c.z - lim, h.z + (dz / d) * step));
    }
  }
  if (h.timer > 0) return 'none';
  h.lure = null;
  return stunned(h, p, env, 0);
}

/** Reaching out (NPC_05, beta 15e): it stands where it is until its timer is out, then patrols on. */
function reach(h: Husk, dt: number): HuskEvent {
  h.timer -= dt;
  if (h.timer <= 0) startPatrol(h);
  return 'none';
}

/**
 * Called by its right name (beta §7.6, §8.6): it follows the player on the real walls with the gates open (env.open),
 * into the base too, keeping FOLLOW_GAP; it hurries past FOLLOW_FAR. It never catches, and never plans round the Yard.
 * Led somewhere this step (`lure`: the open lift, story/beats/lift), it walks there instead, and has to be led again.
 */
function follow(h: Husk, p: PlayerView, env: HuskEnv, dt: number, move: number): HuskEvent {
  if (h.lure) {
    goTo(h, env.open ?? env.walls, H.investigate * move, h.lure.x, h.lure.z);
    h.lure = null;
    return 'none';
  }
  const walls = env.open ?? env.walls;
  const d = Math.hypot(p.x - h.x, p.z - h.z);
  if (d <= FOLLOW_GAP) {
    h.path.length = 0;
    if (d > 0) h.heading = Math.atan2(p.x - h.x, -(p.z - h.z));
    return 'none';
  }
  const here = worldToCell(h.x, h.z), target = worldToCell(p.x, p.z);
  h.repath -= dt;
  if (here === target) {
    h.path.length = 0;
    h.repath = 0;
  } else if (h.repath <= 0 || h.path.length === 0 || h.path[h.path.length - 1] !== target) {
    h.repath = H.repath;
    const r = route(walls, here, target);
    if (r) h.path = r;
    else h.path.length = 0;
  }
  const pace = d > FOLLOW_FAR ? H.chase : H.investigate;
  travel(h, walls, Math.min(pace * move, d - FOLLOW_GAP), p.x, p.z);
  return 'none';
}

/**
 * Through the 03:00 hole (beta §7.1, stage 06's mode for stage 08): it walks the real walls to `lure`, the fence or
 * gate it is after, ignoring the player and the people, and stands at it counting `timer` up while the night smashes
 * it. With no `lure` it stands.
 */
function raid(h: Husk, env: HuskEnv, dt: number, move: number): HuskEvent {
  if (!h.lure) return 'none';
  if (goTo(h, env.walls, H.investigate * move, h.lure.x, h.lure.z) === 'arrived') h.timer += dt;
  return 'none';
}

/**
 * Advances one Husk by dt seconds and mutates it. Movement follows A* paths through `env.walls`, never through a
 * closed edge: a wall that closes over a husk sends it to its cell centre, where it stands for the rest of the step.
 */
export function stepHusk(h: Husk, p: PlayerView, env: HuskEnv, dt: number): HuskEvent {
  const move = (leaveClosedWall(h, h.mode === 'called' ? env.open ?? env.walls : env.walls) ? 0 : dt) * (h.speed ?? 1);
  switch (h.mode) {
    case 'patrol': return patrol(h, p, env, move);
    case 'investigate': return investigate(h, p, env, move);
    case 'chase': return chase(h, p, env, dt, move);
    case 'search': return search(h, p, env, dt, move);
    case 'sniff': return sniff(h, p, env, dt);
    case 'flush': return flush(h, p, env, move);
    case 'stunned': return stunned(h, p, env, dt);
    case 'flee': return flee(h, env, dt, move);
    case 'called': return follow(h, p, env, dt, move);
    case 'raid': return raid(h, env, dt, move);
    case 'struck': return struck(h, p, env, dt);
    case 'reach': return reach(h, dt);
  }
}
