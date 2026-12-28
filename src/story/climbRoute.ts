import { CONFIG } from '../config';
import type { Spot } from '../people/places';
import type { Pt } from './beat';
import { climbSite } from './deepSites';
import { gateLines, insideGate } from './sites';

// Kit's route up the north wall (ending 14, spec 10.3: "The climb itself is a short playable route that Kit shows you,
// at one fixed place on a wall."). Eleven chalked marks zigzag up the wall's inner face beside the gate, the wall's rim
// the twelfth reach, with two ledges to rest on. You hang on the route's line by the mark you hold, look at the next
// one and reach for it; a reach lifts you to it. A grip drains while you hang or reach, and a ledge fills it. Only the
// next mark is ever a reach: a reach for any other is a fumble, which moves you nowhere and costs a little grip, and a
// grip run out is the one way to fall. Nobody dies on the wall, and nothing of it is saved. Pure: the beat
// (beats/climb) steps it, and the game holds the player on the perch and lifts the eye.
// A step of it makes nothing (NG-5): the route's places are each made once and kept, and a climb writes into its own.
// Beta stage 05 (spec §9.2): every climbable surface is a Route of the same kind. Kit's route by the ladder (11 marks to
// the 30 m rim, then 13 to the raised 32 m one), a column of holds wherever you face a white-model wall, a root wall or a
// stack (columnRoute), and the shaft's 32 rungs (shaftRoute). A climb carries its route; the old exports below with no
// route are Kit's first one.

/** The route's numbers. Lengths in metres, times in seconds, the aim in radians. */
export const ROUTE = Object.freeze({
  /** The chalked marks; the wall's rim is one reach past the last. */
  marks: 11,
  /** The first mark's height: touched from the ground. The rest are evenly up from it to the rim (CONFIG.WALL_H). */
  first: 2.2,
  /** The marks that are ledges: a third and two thirds of the way up. */
  ledges: Object.freeze([3, 7]) as readonly number[],
  /**
   * The marks stand this far west and east of the route's line, turn about, so the next is never where the last look
   * was: each reach is a turn of the look of some 76 degrees, and the mark past the next stands 22 degrees off it.
   */
  zig: 0.7,
  /** The eye hangs this far under the height of the mark held. */
  eyeUnder: 0.25,
  /** A reach up, or a mark climbed down, takes this long. */
  reach: 0.9,
  /** A fumble (a reach for a mark that is not the next) costs this many seconds of grip, and nothing else. */
  fumble: 2,
  /**
   * A full grip lasts this long off a ledge: the four reaches between two rests at five seconds each, which a thumb
   * on a phone has time for; a climber who stops to look about the yard anywhere but on a ledge does not.
   */
  grip: 20,
  /** A ledge fills an empty grip in this long: two breaths on it are a rest (three seconds were missed, and it read as a trap: blind play, round 5). */
  rest: 1,
  /** A mark is looked at when the look is within this of it: 17 degrees. */
  aim: 0.3,
  /** On a face with no holds drawn on it, any look this far under the level is the way down: 34 degrees. */
  down: -0.6,
  /**
   * The next mark's aim under a thumb (a coarse look, on a touch screen): 23 degrees. Still under the 27 the look
   * rests from it after a reach (NG-1), so the look must turn toward it each time.
   */
  wide: 0.4,
  /** No wrong mark further than this from the eye is fumbled for: those two away, up and down. */
  arm: 6,
});

/** The ground at the route's foot, as a place on it. */
export const FOOT = -1;
/** The wall's rim, the last reach: one past the last mark. */
export const TOP = ROUTE.marks;

/** Where the climber's feet are: (x, z) on the ground plan, and `y` m up. The eye is PLAYER.eye above it. */
export interface Perch {
  x: number;
  z: number;
  y: number;
}

/** A mark on the wall's face (the rim is the last): where it is chalked, and whether a ledge juts under it. */
export interface Mark {
  x: number;
  y: number;
  z: number;
  ledge: boolean;
}

const EYE = CONFIG.PLAYER.eye;

/**
 * A way up one surface: its holds from the ground up (the last is the rim), where you hang at each (perches[at + 1];
 * perches[0] is the foot), the holds that are ledges, the spot at its foot (facing the surface) and the point on the
 * face under the line at the ground (the way down's target from the first hold). `rim` is the height of the top you
 * climb out onto. Each is made once and never written to.
 */
export interface Route {
  readonly id: string;
  readonly marks: readonly Mark[];
  readonly perches: readonly Readonly<Perch>[];
  readonly ledges: readonly number[];
  readonly foot: Readonly<Spot>;
  readonly base: Readonly<{ x: number; y: number; z: number }>;
  readonly rim: number;
  /** Its holds are drawn on the face (Kit's chalk, the shaft's rungs): on a bare one there is nothing to aim at. */
  readonly drawn: boolean;
}

/** The rim of `r`: the last reach, one past its last mark. */
export const topOf = (r: Route): number => r.marks.length - 1;

/** The ledges a third and two thirds of the way up `marks` holds (none under six). */
const ledgesFor = (marks: number): number[] => (marks < 6 ? [] : [Math.round(marks / 3), Math.round((2 * marks) / 3)]);

/**
 * A route of `n` holds and the rim, from `first` m up to `rim`, zigzagging ROUTE.zig either side of the line along the
 * face's tangent (`tx`, `tz`), on the face at (`fx`, `fz`); you hang at `foot`, `ground` m being its floor.
 */
function buildRoute(id: string, foot: Readonly<Spot>, fx: number, fz: number, tx: number, tz: number, ground: number, first: number, rim: number, n: number, ledges: readonly number[], drawn: boolean): Route {
  const rise = (rim - first) / n;
  const marks = Object.freeze(Array.from({ length: n + 1 }, (_, i): Mark => {
    const side = i % 2 === 0 ? -ROUTE.zig : ROUTE.zig;
    return Object.freeze({ x: fx + tx * side, y: first + i * rise, z: fz + tz * side, ledge: ledges.includes(i) });
  }));
  const perches = Object.freeze(Array.from({ length: n + 2 }, (_, i): Readonly<Perch> => Object.freeze({
    x: foot.x, z: foot.z, y: i === 0 ? ground : marks[i - 1].y - ROUTE.eyeUnder - EYE,
  })));
  return Object.freeze({ id, marks, perches, ledges: Object.freeze([...ledges]), foot, base: Object.freeze({ x: fx, y: ground, z: fz }), rim, drawn });
}

/** Kit's route by the walls' height: 11 marks to the 30 m rim, then (the ladder's first fix, raised) 13 to 32 m. */
const kitRoutes: (Route | undefined)[] = [];
/** The 2 m every finished wall is raised by the ladder's first fix (§9.3). */
export const RAISE = 2;
/** The marks Kit chalks once the walls are raised: she adds two. */
export const RAISED_MARKS = 13;

export function kitRoute(raised = false): Route {
  const k = raised ? 1 : 0;
  const known = kitRoutes[k];
  if (known) return known;
  const site = routeFoot(), face = insideGate(gateLines()[0], 0).z + CONFIG.WALL_T / 2;
  const n = raised ? RAISED_MARKS : ROUTE.marks;
  const r = buildRoute(raised ? 'kit.raised' : 'kit', site, site.x, face, 1, 0, 0, ROUTE.first, CONFIG.WALL_H + (raised ? RAISE : 0), n, raised ? ledgesFor(n) : ROUTE.ledges, true);
  kitRoutes[k] = r;
  return r;
}

/** Metres between the holds of a column, about. */
const COLUMN_RISE = 2.5;
/** How far from the face you hang on a column: as far as Kit's spot is from her wall. */
export const HANG_OFF = 0.6;

/**
 * A column of holds up the face in front of `at` (spec §9.2: a white-model wall "in a column of holds at any spot you
 * face", a root wall, a stack): the face's outward normal (`nx`, `nz`), its plane `face` m along it from `at`, up to
 * `rim`. You hang HANG_OFF off the face; the first hold is touched from the ground, the rest about COLUMN_RISE apart.
 */
export function columnRoute(id: string, at: { x: number; z: number }, nx: number, nz: number, face: number, rim: number, ground = 0): Route {
  const fx = at.x + nx * face, fz = at.z + nz * face;
  const foot: Spot = Object.freeze({ x: fx + nx * HANG_OFF, z: fz + nz * HANG_OFF, yaw: Math.atan2(-nx, nz) });
  const height = rim - ground, first = Math.min(ROUTE.first, height / 2) + ground;
  const n = Math.max(1, Math.round((rim - first) / COLUMN_RISE));
  return buildRoute(id, foot, fx, fz, -nz, nx, ground, first, rim, n, ledgesFor(n), false);
}

/** The shaft's rungs, and the two lamps' ledges (stage 07's lift shaft, spec §9.2). */
export const SHAFT = Object.freeze({ rungs: 32, lamps: Object.freeze([11, 22]) as readonly number[] });

/**
 * The shaft's 32 rungs from its floor, `depth` m down, to the top (the ground, 0): you hang at `foot` (facing the
 * rungs, on a face with outward normal (`nx`, `nz`) HANG_OFF away), with ledges at the two lamps. Stage 07 places it.
 */
export function shaftRoute(foot: Readonly<Spot>, nx: number, nz: number, depth: number): Route {
  const fx = foot.x - nx * HANG_OFF, fz = foot.z - nz * HANG_OFF, n = SHAFT.rungs - 1;
  return buildRoute('shaft', foot, fx, fz, -nz, nx, -depth, -depth + ROUTE.first, 0, n, SHAFT.lamps, true);
}

let foot: Readonly<Spot> | null = null;
/** Kit's spot at the route's foot (deepSites' climbSite, which makes a new one each call): one, kept. */
export function routeFoot(): Readonly<Spot> {
  return (foot ??= Object.freeze(climbSite()));
}

/** The marks and the rim, from the ground up: on the north wall's inner face, left and right of Kit's spot (11, or 13 raised). */
export function routeMarks(raised = false): readonly Mark[] {
  return kitRoute(raised).marks;
}

/**
 * Where you hang at mark `at`: on the route's line, straight up from Kit's spot, the eye ROUTE.eyeUnder below the
 * mark's height and the mark an arm's length to one side. FOOT is her spot itself. Thirteen in all, each made once
 * and never written to: a climb's own perch is its own (Climb.perch).
 */
export function perchOf(at: number, route: Route = kitRoute()): Readonly<Perch> {
  return route.perches[Math.max(FOOT, at) + 1];
}

let watch: Readonly<Spot> | null = null;

/** Where Kit stands to watch: a step east of the route and behind it, facing the wall. One spot, kept. */
export function kitWatch(): Readonly<Spot> {
  if (!watch) {
    const site = routeFoot();
    watch = Object.freeze({ x: site.x + 1.6, z: site.z + 1, yaw: 0 });
  }
  return watch;
}

/** What is looked at from mark `at`'s perch as place `to`: its mark, or (FOOT) the ground at the wall under the route. */
function target(r: Route, to: number, out: { x: number; y: number; z: number }): void {
  const m = r.marks[Math.max(0, to)], b = r.base;
  out.x = to < 0 ? b.x : m.x;
  out.y = to < 0 ? b.y : m.y;
  out.z = to < 0 ? b.z : m.z;
}

const T = { x: 0, y: 0, z: 0 };

/** The look (the player's yaw and pitch) from mark `from`'s perch that is right on place `to`. */
export function lookAt(from: number, to: number, route: Route = kitRoute()): { yaw: number; pitch: number } {
  const p = perchOf(from, route);
  target(route, to, T);
  const dx = T.x - p.x, dy = T.y - (p.y + EYE), dz = T.z - p.z;
  return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** What a look can pick: the next mark up, the way down, or a mark that is neither. */
export type Aim = 'reach' | 'down' | 'stray';

const COS_AIM = Math.cos(ROUTE.aim), COS_WIDE = Math.cos(ROUTE.wide);
/** The look aimAt weighs, as a unit vector, and the eye it is from: set by each call, so `on` closes over nothing. */
const LOOK = { x: 0, y: 0, z: 0, ex: 0, ey: 0, ez: 0 };

/** The cosine of the angle from LOOK to place `to`, or -1 when it is further than `arm` from the eye. */
function on(r: Route, to: number, arm: number): number {
  target(r, to, T);
  const dx = T.x - LOOK.ex, dy = T.y - LOOK.ey, dz = T.z - LOOK.ez, dist = Math.hypot(dx, dy, dz);
  return dist > arm ? -1 : (dx * LOOK.x + dy * LOOK.y + dz * LOOK.z) / dist;
}

/** Whether LOOK is on the shelf under ledge `to` (false for a mark with none): the shelf is the ledge as much as its chalk. */
function onShelf(r: Route, to: number): boolean {
  if (!r.marks[to].ledge) return false;
  const dx = r.base.x - LOOK.ex, dy = perchOf(to, r).y - LOOK.ey, dz = r.base.z - LOOK.ez;
  return (dx * LOOK.x + dy * LOOK.y + dz * LOOK.z) / Math.hypot(dx, dy, dz) > COS_AIM;
}

/**
 * What the look (`yaw`, `pitch`: 0 faces north, up is positive) is on from mark `at`'s perch. The next mark up comes
 * first (NG-1), or the shelf under it when it is a ledge: a look within its aim is a reach, however near a wrong mark it is too; `coarse` (a thumb's look, on a
 * touch screen) widens that aim alone, from ROUTE.aim to ROUTE.wide. Then the mark below, or from the first mark the
 * ground: the way down. Then a mark two away, within ROUTE.arm of the eye: a stray, which is never offered, and a
 * reach for it a fumble. Null with none, and on the ground. At the rim there is no mark above, only the way down (beta
 * stage 01: the rim is no ending now, so you climb down from it as from any mark). On a face with no holds drawn, any
 * look well down is the way down: straight down was 19 degrees off a hold nobody could see (blind play, round 7).
 */
export function aimAt(at: number, yaw: number, pitch: number, coarse = false, route: Route = kitRoute()): Aim | null {
  const top = topOf(route);
  if (at < 0 || at > top) return null;
  const p = perchOf(at, route), cp = Math.cos(pitch);
  LOOK.x = Math.sin(yaw) * cp;
  LOOK.y = Math.sin(pitch);
  LOOK.z = -Math.cos(yaw) * cp;
  LOOK.ex = p.x;
  LOOK.ey = p.y + EYE;
  LOOK.ez = p.z;
  if (at < top && (on(route, at + 1, Infinity) > (coarse ? COS_WIDE : COS_AIM) || onShelf(route, at + 1))) return 'reach';
  if (on(route, at - 1, Infinity) > COS_AIM || (!route.drawn && pitch <= ROUTE.down)) return 'down';
  if (at + 2 <= top && on(route, at + 2, ROUTE.arm) > COS_AIM) return 'stray';
  if (at - 2 >= 0 && on(route, at - 2, ROUTE.arm) > COS_AIM) return 'stray';
  return null;
}

/**
 * A climb under way: the place held or moved to (`at`: a mark, TOP or FOOT), the move there (`left` of `span` seconds
 * still to run from `from`; `move` null once there), the grip (0..1) and the perch now (`perch`, written in place).
 */
export interface Climb {
  at: number;
  from: Perch;
  left: number;
  span: number;
  move: 'up' | 'down' | null;
  grip: number;
  perch: Perch;
  /** The route climbed (Kit's first when started without one). */
  route: Route;
}

/** What a step of the climb came to: a ledge gained, the rim, the ground, or the grip gone. */
export type ClimbEvent = 'ledge' | 'top' | 'foot' | 'fell' | null;

function moveTo(c: Climb, at: number, move: 'up' | 'down'): void {
  c.from.x = c.perch.x;
  c.from.z = c.perch.z;
  c.from.y = c.perch.y;
  c.at = at;
  c.move = move;
  c.left = c.span = ROUTE.reach;
}

/** The climb's start, from where you stand at the foot (`from`): the first reach, to the first mark, with a full grip. */
export function startClimb(from: Pt, route: Route = kitRoute()): Climb {
  const y = route.base.y;
  const c: Climb = { at: FOOT, from: { x: from.x, z: from.z, y }, left: 0, span: 0, move: null, grip: 1, perch: { x: from.x, z: from.z, y }, route };
  moveTo(c, 0, 'up');
  return c;
}

/**
 * A climb begun at the rim of `route` (the way down from a top): held at the rim, grip full, nothing moving. The
 * first Use on the hold below starts down.
 */
export function startAtRim(route: Route): Climb {
  const top = topOf(route), p = perchOf(top, route);
  return { at: top, from: { ...p }, left: 0, span: 0, move: null, grip: 1, perch: { ...p }, route };
}

/**
 * The wall changed height under a climber: the same climb on `route`, held by its highest mark no higher than where you
 * hang, the move there a reach long, the grip full again. On the ground only the route changes.
 */
export function regrip(c: Climb, route: Route): void {
  c.route = route;
  if (c.at === FOOT) return;
  let at = 0;
  while (at + 1 < topOf(route) && perchOf(at + 1, route).y <= c.perch.y) at++;
  moveTo(c, at, 'down');
  c.grip = 1;
}

/** The reach for the next mark up. False, and nothing done, in a move, on the ground or at the rim. */
export function reachUp(c: Climb): boolean {
  if (c.left > 0 || c.at < 0 || c.at >= topOf(c.route)) return false;
  moveTo(c, c.at + 1, 'up');
  return true;
}

/** Down a mark (the rim's too), or from the first to the ground. False, and nothing done, in a move or on the ground. */
export function climbDown(c: Climb): boolean {
  if (c.left > 0 || c.at < 0 || c.at > topOf(c.route)) return false;
  moveTo(c, c.at - 1, 'down');
  return true;
}

/**
 * A fumble: a reach for a mark that is not the next (NG-1). It moves you nowhere: ROUTE.fumble seconds of grip go, and
 * a grip that this empties is a fall at the next step off a ledge, as any empty grip is. False, and nothing lost, in a
 * move, on the ground or at the rim.
 */
export function fumble(c: Climb): boolean {
  if (c.left > 0 || c.at < 0 || c.at >= topOf(c.route)) return false;
  c.grip = Math.max(0, c.grip - ROUTE.fumble / ROUTE.grip);
  return true;
}

/** A grip, or a move's time left, this near nothing is gone: no step is spent on a float's dust. */
const SPENT = 1e-9;

/**
 * `dt` seconds of the climb: the move runs on (eased, the perch written in place), and the grip drains while you hang
 * or reach and fills on a ledge. There is none to lose on the ground or over the rim. It says what the step came to: a
 * ledge gained by a reach up, the rim, the ground, or the grip gone ('fell': the beat ends the climb). A ledge gained
 * in the very step the grip would have gone holds you.
 */
export function stepClimb(c: Climb, dt: number): ClimbEvent {
  let event: ClimbEvent = null;
  const r = c.route, top = topOf(r);
  if (c.left > 0) {
    c.left = c.left - dt <= SPENT ? 0 : c.left - dt;
    if (c.left === 0) {
      if (c.at === FOOT) event = 'foot';
      else if (c.at === top) event = 'top';
      else if (c.move === 'up' && r.ledges.includes(c.at)) event = 'ledge';
      c.move = null;
    }
  }
  const to = perchOf(c.at, r), p = c.perch;
  if (c.left === 0) {
    p.x = to.x;
    p.z = to.z;
    p.y = to.y;
  } else {
    const k = 1 - c.left / c.span, e = k * k * (3 - 2 * k);
    p.x = c.from.x + (to.x - c.from.x) * e;
    p.z = c.from.z + (to.z - c.from.z) * e;
    p.y = c.from.y + (to.y - c.from.y) * e;
  }
  if (c.at === FOOT || (c.at === top && c.left === 0)) return event;
  if (c.left === 0 && r.ledges.includes(c.at)) c.grip = Math.min(1, c.grip + dt / ROUTE.rest);
  else {
    c.grip -= dt / ROUTE.grip;
    if (c.grip <= SPENT) {
      c.grip = 0;
      return 'fell';
    }
  }
  return event;
}
