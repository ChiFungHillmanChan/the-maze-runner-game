import { hashKey, rngFor } from '../core/rng';
import type { NpcId } from './cast';

// The small, seeded parts of a face (stage 4): an eye colour for each person, when they blink, and how a face fades in with
// distance. All of it is a pure function of a person, the people view's own seconds and a distance: no state, no clock,
// no Math.random, so a hard cut lands on the right frame and nothing needs saving.

/** The five natural eye colours of the mockup's crew: two browns, a light brown, a green and a blue-grey. */
export const EYES: readonly number[] = Object.freeze([0x2a1a10, 0x3a2414, 0x5a3a20, 0x5a6a3a, 0x4a6878]);

/** A person's own eye colour, the same in every world (seed 1), on its own stream so no palette changes. */
export function eyeColourFor(id: NpcId): number {
  return rngFor(1, 'eyes', id).pick(EYES);
}

/** Blink timing, in seconds. Blinks start 4 ± 1 s apart (so 2 to 6 s); one lasts close + shut + open = 120 ms. */
export const BLINK = { every: 4, jitter: 1, close: 0.03, shut: 0.06, open: 0.03 } as const;

const TWO_32 = 4294967296;

/** A person's blink seed. Once per person, never per frame: it makes a string. */
export function blinkSeed(id: NpcId): number {
  return hashKey('blink', id);
}

/** A 32-bit integer hash of (seed, k): the jitter of blink k. Unsigned, in [0, 2^32). */
function mix(seed: number, k: number): number {
  let h = (seed ^ Math.imul(k, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** How shut the eyelid of blink k is at this time: the trapezoid of that blink, 0 when it is not in it. */
function trapezoid(seed: number, phase: number, k: number, seconds: number): number {
  const start = BLINK.every * (k + phase) + BLINK.jitter * (2 * (mix(seed, k) / TWO_32) - 1);
  const t = seconds - start;
  if (t <= 0) return 0;
  if (t < BLINK.close) return t / BLINK.close;
  if (t < BLINK.close + BLINK.shut) return 1;
  const end = BLINK.close + BLINK.shut + BLINK.open;
  if (t < end) return (end - t) / BLINK.open;
  return 0;
}

/**
 * How shut the upper lids are at this many seconds: 0 open to 1 shut. Blink k starts at every·(k + phase) + j_k with the
 * phase and jitter from the seed, so two blinks start at least 2 s and at most 6 s apart. Integer hashing and plain
 * arithmetic only: it makes no object, array, string or closure, because it runs per person per frame.
 */
export function blinkAmount(seed: number, seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;
  const phase = seed / TWO_32;
  const k = Math.floor(seconds / BLINK.every - phase);
  // Starts sit within a second of their base, so only these three can be under way; they never overlap (gaps are 2 s or more).
  const a = trapezoid(seed, phase, k - 1, seconds);
  const b = trapezoid(seed, phase, k, seconds);
  const c = trapezoid(seed, phase, k + 1, seconds);
  return a > b ? (a > c ? a : c) : b > c ? b : c;
}

/** Small, paired eye movements with a short fixation and a longer rest. No random calls during a frame. */
export function glanceAt(seed: number, seconds: number): number {
  const interval = 2.7 + 1.2 * (seed / TWO_32);
  const phase = seconds / interval + mix(seed, -3) / TWO_32;
  const k = Math.floor(phase), t = (phase - k) * interval;
  if (t >= 0.67) return 0;
  const choice = mix(seed, k + 37) / TWO_32;
  const f = Math.min(t / 0.085, (0.67 - t) / 0.11, 1);
  return f * f * (3 - 2 * f) * (choice < 0.5 ? -1 : 1) * (0.003 + 0.008 * Math.abs(choice - 0.5));
}

/** Metres inside the face distance over which a face fades in. */
export const FACE_BAND = 1;

/** How much of a face shows at this distance: 1 within `metres - FACE_BAND`, 0 at `metres` and beyond, linear between. NaN is 0. */
export function faceFade(dist: number, metres: number): number {
  if (!(dist < metres)) return 0;
  if (dist <= metres - FACE_BAND) return 1;
  return (metres - dist) / FACE_BAND;
}
