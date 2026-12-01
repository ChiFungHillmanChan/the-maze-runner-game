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
  /** A ledge fills an empty grip in this long. */
  rest: 3,
  /** A mark is looked at when the look is within this of it: 17 degrees. */
  aim: 0.3,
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
const RISE = (CONFIG.WALL_H - ROUTE.first) / ROUTE.marks;

let foot: Readonly<Spot> | null = null;
/** Kit's spot at the route's foot (deepSites' climbSite, which makes a new one each call): one, kept. */
export function routeFoot(): Readonly<Spot> {
  return (foot ??= Object.freeze(climbSite()));
}

let marks: readonly Mark[] | null = null;

/** The eleven marks and the rim, from the ground up: on the north wall's inner face, left and right of Kit's spot. */
export function routeMarks(): readonly Mark[] {
  if (!marks) {
    const site = routeFoot(), face = insideGate(gateLines()[0], 0).z + CONFIG.WALL_T / 2;
    marks = Object.freeze(Array.from({ length: ROUTE.marks + 1 }, (_, i): Mark => Object.freeze({
      x: site.x + (i % 2 === 0 ? -ROUTE.zig : ROUTE.zig), y: ROUTE.first + i * RISE, z: face, ledge: ROUTE.ledges.includes(i),
    })));
  }
  return marks;
}

let perches: readonly Readonly<Perch>[] | null = null;

/**
 * Where you hang at mark `at`: on the route's line, straight up from Kit's spot, the eye ROUTE.eyeUnder below the
 * mark's height and the mark an arm's length to one side. FOOT is her spot itself. Thirteen in all, each made once
 * and never written to: a climb's own perch is its own (Climb.perch).
 */
export function perchOf(at: number): Readonly<Perch> {
  if (!perches) {
    const site = routeFoot(), all = routeMarks();
    perches = Object.freeze(Array.from({ length: all.length + 1 }, (_, i): Readonly<Perch> => Object.freeze({
      x: site.x, z: site.z, y: i === 0 ? 0 : all[i - 1].y - ROUTE.eyeUnder - EYE,
    })));
  }
  return perches[Math.max(FOOT, at) + 1];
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
function target(to: number, out: { x: number; y: number; z: number }): void {
  const m = routeMarks()[Math.max(0, to)];
  out.x = to < 0 ? routeFoot().x : m.x;
  out.y = to < 0 ? 0 : m.y;
  out.z = m.z;
}

const T = { x: 0, y: 0, z: 0 };

/** The look (the player's yaw and pitch) from mark `from`'s perch that is right on place `to`. */
export function lookAt(from: number, to: number): { yaw: number; pitch: number } {
  const p = perchOf(from);
  target(to, T);
  const dx = T.x - p.x, dy = T.y - (p.y + EYE), dz = T.z - p.z;
  return { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** What a look can pick: the next mark up, the way down, or a mark that is neither. */
export type Aim = 'reach' | 'down' | 'stray';

const COS_AIM = Math.cos(ROUTE.aim), COS_WIDE = Math.cos(ROUTE.wide);
/** The look aimAt weighs, as a unit vector, and the eye it is from: set by each call, so `on` closes over nothing. */
const LOOK = { x: 0, y: 0, z: 0, ex: 0, ey: 0, ez: 0 };

/** The cosine of the angle from LOOK to place `to`, or -1 when it is further than `arm` from the eye. */
function on(to: number, arm: number): number {
  target(to, T);
  const dx = T.x - LOOK.ex, dy = T.y - LOOK.ey, dz = T.z - LOOK.ez, dist = Math.hypot(dx, dy, dz);
  return dist > arm ? -1 : (dx * LOOK.x + dy * LOOK.y + dz * LOOK.z) / dist;
}

/**
 * What the look (`yaw`, `pitch`: 0 faces north, up is positive) is on from mark `at`'s perch. The next mark up comes
 * first (NG-1): a look within its aim is a reach, however near a wrong mark it is too; `coarse` (a thumb's look, on a
 * touch screen) widens that aim alone, from ROUTE.aim to ROUTE.wide. Then the mark below, or from the first mark the
 * ground: the way down. Then a mark two away, within ROUTE.arm of the eye: a stray, which is never offered, and a
 * reach for it a fumble. Null with none, and on the ground. At the rim there is no mark above, only the way down (beta
 * stage 01: the rim is no ending now, so you climb down from it as from any mark).
 */
export function aimAt(at: number, yaw: number, pitch: number, coarse = false): Aim | null {
  if (at < 0 || at > TOP) return null;
  const p = perchOf(at), cp = Math.cos(pitch);
  LOOK.x = Math.sin(yaw) * cp;
  LOOK.y = Math.sin(pitch);
  LOOK.z = -Math.cos(yaw) * cp;
  LOOK.ex = p.x;
  LOOK.ey = p.y + EYE;
  LOOK.ez = p.z;
  if (at < TOP && on(at + 1, Infinity) > (coarse ? COS_WIDE : COS_AIM)) return 'reach';
  if (on(at - 1, Infinity) > COS_AIM) return 'down';
  if (at + 2 <= TOP && on(at + 2, ROUTE.arm) > COS_AIM) return 'stray';
  if (at - 2 >= 0 && on(at - 2, ROUTE.arm) > COS_AIM) return 'stray';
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
export function startClimb(from: Pt): Climb {
  const c: Climb = { at: FOOT, from: { x: from.x, z: from.z, y: 0 }, left: 0, span: 0, move: null, grip: 1, perch: { x: from.x, z: from.z, y: 0 } };
  moveTo(c, 0, 'up');
  return c;
}

/** The reach for the next mark up. False, and nothing done, in a move, on the ground or at the rim. */
export function reachUp(c: Climb): boolean {
  if (c.left > 0 || c.at < 0 || c.at >= TOP) return false;
  moveTo(c, c.at + 1, 'up');
  return true;
}

/** Down a mark (the rim's too), or from the first to the ground. False, and nothing done, in a move or on the ground. */
export function climbDown(c: Climb): boolean {
  if (c.left > 0 || c.at < 0 || c.at > TOP) return false;
  moveTo(c, c.at - 1, 'down');
  return true;
}

/**
 * A fumble: a reach for a mark that is not the next (NG-1). It moves you nowhere: ROUTE.fumble seconds of grip go, and
 * a grip that this empties is a fall at the next step off a ledge, as any empty grip is. False, and nothing lost, in a
 * move, on the ground or at the rim.
 */
export function fumble(c: Climb): boolean {
  if (c.left > 0 || c.at < 0 || c.at >= TOP) return false;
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
  if (c.left > 0) {
    c.left = c.left - dt <= SPENT ? 0 : c.left - dt;
    if (c.left === 0) {
      if (c.at === FOOT) event = 'foot';
      else if (c.at === TOP) event = 'top';
      else if (c.move === 'up' && ROUTE.ledges.includes(c.at)) event = 'ledge';
      c.move = null;
    }
  }
  const to = perchOf(c.at), p = c.perch;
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
  if (c.at === FOOT || (c.at === TOP && c.left === 0)) return event;
  if (c.left === 0 && ROUTE.ledges.includes(c.at)) c.grip = Math.min(1, c.grip + dt / ROUTE.rest);
  else {
    c.grip -= dt / ROUTE.grip;
    if (c.grip <= SPENT) {
      c.grip = 0;
      return 'fell';
    }
  }
  return event;
}
