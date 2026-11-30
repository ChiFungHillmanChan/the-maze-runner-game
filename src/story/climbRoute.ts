import { CONFIG } from '../config';
import type { Spot } from '../people/places';
import type { Pt } from './beat';
import { climbSite } from './deepSites';
import { gateLines, insideGate } from './sites';

// Kit's route up the north wall (ending 14, spec 10.3: "The climb itself is a short playable route that Kit shows you,
// at one fixed place on a wall."). Eleven chalked marks zigzag up the wall's inner face beside the gate, the wall's rim
// the twelfth reach, with two ledges to rest on. You hang on the route's line by the mark you hold, look at the next
// one and reach for it; a reach lifts you to it. A grip drains while you hang or reach, and a ledge fills it. A reach for a mark that is
// not the next is a slip, back to the last ledge; a grip run out is a fall. Nobody dies on the wall, and nothing of it
// is saved. Pure: the beat (beats/climb) steps it, and the game holds the player on the perch and lifts the eye.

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
  /** A slip's slide takes this long, however far. */
  slide: 0.8,
  /**
   * A full grip lasts this long off a ledge: the four reaches between two rests at five seconds each, which a thumb
   * on a phone has time for; a climber who stops to look about the yard anywhere but on a ledge does not.
   */
  grip: 20,
  /** A ledge fills an empty grip in this long. */
  rest: 3,
  /** A mark is looked at when the look is within this of it: 17 degrees, a thumb's drag on a phone. */
  aim: 0.3,
  /** No mark further than this from the eye is reached for: the next, and the one past it. */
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

let marks: readonly Mark[] | null = null;

/** The eleven marks and the rim, from the ground up: on the north wall's inner face, left and right of Kit's spot. */
export function routeMarks(): readonly Mark[] {
  if (!marks) {
    const site = climbSite(), face = insideGate(gateLines()[0], 0).z + CONFIG.WALL_T / 2;
    marks = Object.freeze(Array.from({ length: ROUTE.marks + 1 }, (_, i): Mark => Object.freeze({
      x: site.x + (i % 2 === 0 ? -ROUTE.zig : ROUTE.zig), y: ROUTE.first + i * RISE, z: face, ledge: ROUTE.ledges.includes(i),
    })));
  }
  return marks;
}

/**
 * Where you hang at mark `at`: on the route's line, straight up from Kit's spot, the eye ROUTE.eyeUnder below the
 * mark's height and the mark an arm's length to one side. FOOT is her spot itself.
 */
export function perchOf(at: number): Perch {
  const site = climbSite();
  return { x: site.x, z: site.z, y: at < 0 ? 0 : routeMarks()[at].y - ROUTE.eyeUnder - EYE };
}

/** Where Kit stands to watch: a step east of the route and behind it, facing the wall. */
export function kitWatch(): Spot {
  const site = climbSite();
  return { x: site.x + 1.6, z: site.z + 1, yaw: 0 };
}

/** What is looked at from mark `at`'s perch as place `to`: its mark, or (FOOT) the ground at the wall under the route. */
function target(to: number, out: { x: number; y: number; z: number }): void {
  const m = routeMarks()[Math.max(0, to)];
  out.x = to < 0 ? climbSite().x : m.x;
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

/**
 * What the look (`yaw`, `pitch`: 0 faces north, up is positive) is on from mark `at`'s perch: the next mark up (a
 * reach), the mark below or from the first the ground (the way down), or a mark two away (a stray: reaching for it is
 * a slip). The nearest to the look of those within ROUTE.aim of it and ROUTE.arm of the eye; null with none.
 */
export function aimAt(at: number, yaw: number, pitch: number): Aim | null {
  const p = perchOf(at), cp = Math.cos(pitch);
  const lx = Math.sin(yaw) * cp, ly = Math.sin(pitch), lz = -Math.cos(yaw) * cp;
  let best: Aim | null = null, bestCos = Math.cos(ROUTE.aim);
  for (let d = -2; d <= 2; d++) {
    const to = at + d;
    if (d === 0 || to > TOP || to < (d === -1 ? FOOT : 0)) continue;
    target(to, T);
    const dx = T.x - p.x, dy = T.y - (p.y + EYE), dz = T.z - p.z, dist = Math.hypot(dx, dy, dz);
    if (dist > ROUTE.arm) continue;
    const cos = (dx * lx + dy * ly + dz * lz) / dist;
    if (cos <= bestCos) continue;
    bestCos = cos;
    best = d === 1 ? 'reach' : d === -1 ? 'down' : 'stray';
  }
  return best;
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
  move: 'up' | 'down' | 'slide' | null;
  grip: number;
  perch: Perch;
}

/** What a step of the climb came to: a ledge gained, the rim, the ground, or the grip gone. */
export type ClimbEvent = 'ledge' | 'top' | 'foot' | 'fell' | null;

function moveTo(c: Climb, at: number, move: 'up' | 'down' | 'slide'): void {
  c.from = { x: c.perch.x, z: c.perch.z, y: c.perch.y };
  c.at = at;
  c.move = move;
  c.left = c.span = move === 'slide' ? ROUTE.slide : ROUTE.reach;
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

/** Down a mark, or from the first to the ground. False, and nothing done, in a move, on the ground or at the rim. */
export function climbDown(c: Climb): boolean {
  if (c.left > 0 || c.at < 0 || c.at >= TOP) return false;
  moveTo(c, c.at - 1, 'down');
  return true;
}

/** The highest ledge at or under mark `at`, or FOOT. */
function lastLedge(at: number): number {
  let best = FOOT;
  for (const l of ROUTE.ledges) if (l <= at && l > best) best = l;
  return best;
}

/**
 * A slip: a slide to the last ledge at or below, or to the ground under the first. False, and nothing moved, on a
 * ledge already (there is nowhere to slip to), in a move, on the ground or at the rim.
 */
export function slip(c: Climb): boolean {
  if (c.left > 0 || c.at < 0 || c.at >= TOP) return false;
  const to = lastLedge(c.at);
  if (to === c.at) return false;
  moveTo(c, to, 'slide');
  return true;
}

/** A grip, or a move's time left, this near nothing is gone: no step is spent on a float's dust. */
const SPENT = 1e-9;

/**
 * `dt` seconds of the climb: the move runs on (eased, the perch written in place), and the grip drains while you hang
 * or reach and fills on a ledge. A slide costs none, and there is none to lose on the ground or over the rim. It says
 * what the step came to: a ledge gained by a reach up, the rim, the ground, or the grip gone ('fell': the beat ends the
 * climb). A ledge gained in the very step the grip would have gone holds you.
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
  else if (c.move !== 'slide') {
    c.grip -= dt / ROUTE.grip;
    if (c.grip <= SPENT) {
      c.grip = 0;
      return 'fell';
    }
  }
  return event;
}
