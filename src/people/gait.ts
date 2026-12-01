import { CONFIG } from '../config';
import { CAST, type NpcDef } from './cast';

// How the people cover ground. A walk is not a slide at one speed: it speeds up from a stand, holds a pace and slows to a
// stand where it ends. The pace is the walker's own, the same every day, unless the time they have before their next
// stop needs more; then they go as much faster as it takes, up to their top. All of it is a pure function of the walk's
// length, its pace and the seconds since it began, so the routine (people/routine poseAt) stays one of seed and time.

const { pace: PACE, hurry: HURRY, sprint: SPRINT, ease: EASE } = CONFIG.PEOPLE;

/**
 * The pace from which a walk is a run (m/s): a pose over it says `jog`. It is about where the figures change from the
 * Walk clip to the Run (render/playerFigure GAIT_SWITCH, 1.61; tests/render/people pins the two together), over every
 * own pace and under PEOPLE.hurry, so someone late first walks faster and then trots.
 */
export const RUN_FROM = 1.6;

/** A moment of a walk: the metres walked so far and the speed then (m/s). */
export interface Stride {
  d: number;
  speed: number;
}

/**
 * How a walk begins and ends. Most begin at a stand and end at one (0). A run that carries on past its end is still at
 * its pace there (FLYING_END: a runner out through their gate, who runs on into the maze), and one that carries on from
 * a run before is at its pace from its first step (FLYING_START: the same runner coming back in). Either or both.
 */
export const FLYING_START = 1;
export const FLYING_END = 2;

/** How many of a walk's two ends are at a stand: each takes a stretch to speed up over or slow down over. */
const stands = (ends: number): number => (ends & FLYING_START ? 0 : 1) + (ends & FLYING_END ? 0 : 1);

/**
 * The speed a walk of `length` m at pace `cruise` reaches: the pace, or less when the walk is too short to reach it,
 * its stretches of speeding up and slowing down (speed² ÷ 2·ease each) taking all of it.
 */
function peakOf(length: number, cruise: number, ends: number): number {
  const n = stands(ends);
  return n === 0 ? cruise : Math.min(cruise, Math.sqrt((2 * length * EASE) / n));
}

/**
 * Seconds a walk of `length` m takes at pace `cruise`: PEOPLE.ease m/s² up to the pace from a stand and down from it to
 * one, at whichever of its `ends` stand.
 */
export function walkSeconds(length: number, cruise: number, ends = 0): number {
  if (!(length > 0)) return 0;
  const peak = peakOf(length, cruise, ends);
  return length / peak + (stands(ends) * peak) / (2 * EASE);
}

/**
 * The pace at which a walk of `length` m takes `seconds`: 0 for nothing to walk or all the time there is, Infinity when
 * no pace is fast enough (speeding up and slowing down alone take longer).
 */
export function cruiseFor(length: number, seconds: number, ends = 0): number {
  if (!(length > 0)) return 0;
  if (!(seconds > 0)) return Infinity;
  // length = cruise · seconds − stands · cruise² ÷ (2 · ease), solved for the slower root, in the form that loses nothing to rounding.
  const under = seconds * seconds - (2 * stands(ends) * length) / EASE;
  return under < 0 ? Infinity : (2 * length) / (seconds + Math.sqrt(under));
}

/**
 * The pace of a walk of `length` m with `seconds` to make it in: the walker's `own`, or as much faster as it takes,
 * `top` at most.
 */
export function paceFor(length: number, seconds: number, own: number, top: number, ends = 0): number {
  return Math.min(top, Math.max(own, cruiseFor(length, seconds, ends)));
}

/**
 * `t` s into a walk of `length` m at pace `cruise`: the metres walked and the speed then, written into `out` and
 * returned. Before the walk both are 0; once it is walked the metres are `length`, exactly, and the speed 0, or the
 * speed it ends at when its end is flying. It makes nothing: the routine asks every frame.
 */
export function strideAt(length: number, cruise: number, t: number, out: Stride, ends = 0): Stride {
  out.d = 0;
  out.speed = 0;
  if (!(length > 0)) return out;
  const peak = peakOf(length, cruise, ends), ramp = peak / EASE;
  const up = ends & FLYING_START ? 0 : ramp, down = ends & FLYING_END ? 0 : ramp;
  const total = length / peak + (up + down) / 2;
  if (!(t > 0)) out.speed = up > 0 ? 0 : peak;
  else if (t >= total) {
    out.d = length;
    out.speed = down > 0 ? 0 : peak;
  } else if (t < up) {
    out.d = (EASE * t * t) / 2;
    out.speed = EASE * t;
  } else if (t > total - down) {
    const left = total - t;
    out.d = length - (EASE * left * left) / 2;
    out.speed = EASE * left;
  } else {
    out.d = (peak * up) / 2 + peak * (t - up);
    out.speed = peak;
  }
  return out;
}

/** The golden ratio's fraction: steps of it spread the cast evenly over a range, in no order one can see. */
const SPREAD = 0.6180339887498949;
const OWN = new WeakMap<NpcDef, number>();

/**
 * A person's own walking pace (m/s), the same in every world and on every day: the runners walk at the brisk end of
 * PEOPLE.pace, and everyone else's is spread over it by their place in the cast, no two alike.
 */
export function ownPace(def: NpcDef): number {
  let pace = OWN.get(def);
  if (pace === undefined) {
    pace = def.gate !== undefined ? PACE[1] : PACE[0] + (PACE[1] - PACE[0]) * (((CAST.indexOf(def) + 1) * SPREAD) % 1);
    OWN.set(def, pace);
  }
  return pace;
}

/** The fastest a person goes when late (m/s): a trot for most, a sprint for a runner. */
export function topPace(def: NpcDef): number {
  return def.gate !== undefined ? SPRINT : HURRY;
}
