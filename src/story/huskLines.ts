import { rngFor } from '../core/rng';
import type { NpcId } from '../people/cast';
import { ownerOf } from '../people/husks';
import { scriptFor } from '../people/lines/index';
import { REMY_POOL, WHISPER, huskScript } from './script/s10';

// The Husks' old lines at night (beta spec §8.5, script S10): a Husk you come near says its old line under its plate,
// then not again for a while. Pure: the game keeps a HuskLines and asks linesNow each frame with the Husks awake.

/** Metres within which a Husk says its old line. */
export const LINE_RANGE = 10;
/** Game seconds before the same Husk says it again. */
export const LINE_COOLDOWN = 20;
/** Seconds a line stays under its plate. */
export const LINE_SHOW = 4;
/** S1's pools: a pick is never one of the last this many of that slot. */
export const POOL_MEMORY = 3;

export interface HuskLines {
  /** By Husk id: the game second it may speak again. */
  next: Record<number, number>;
  /** NPC_10's last picks from its pool (indexes), newest last. */
  recent: number[];
  /** How many picks NPC_10's pool has had: the seeded draw's key. */
  picks: number;
}

export function newHuskLines(): HuskLines {
  return { next: {}, recent: [], picks: 0 };
}

/** One line a Husk says: `slow` for a person cut this run (their own line, slowed: S10). */
export interface SpokenLine {
  id: number;
  text: string;
  slow: boolean;
  /** The game second it leaves its plate. */
  until: number;
}

/**
 * An index into a pool of `size`, not one of `recent` (POOL_MEMORY of them at most: S1), drawn by the run's `seed` and
 * the pick's number `n`. With every index recent (a pool of POOL_MEMORY or fewer), any but the newest.
 */
export function pickPool(size: number, recent: readonly number[], seed: number, n: number): number {
  const last = recent.slice(-POOL_MEMORY);
  let free = Array.from({ length: size }, (_, i) => i).filter((i) => !last.includes(i));
  if (free.length === 0) free = Array.from({ length: size }, (_, i) => i).filter((i) => i !== last[last.length - 1]);
  if (free.length === 0) return 0;
  return free[rngFor(seed, 'husk-pool', n).int(free.length)];
}

/** A person cut this run: the last of their everyday lines with nothing to fill in, said slowed; or the whisper. */
export function cutLine(id: NpcId): string {
  const lines = scriptFor(id).everyday.filter((l) => !l.text.includes('{'));
  return lines.length > 0 ? lines[lines.length - 1].text : WHISPER;
}

/** Husk `id`'s old line now, and whether it is said slowed. NPC_10's pool advances `lines`. */
export function oldLine(lines: HuskLines, id: number, extra: readonly NpcId[], seed: number): { text: string; slow: boolean } {
  const owner = ownerOf(id, extra);
  if (owner === null) return { text: WHISPER, slow: false };
  const s = huskScript(owner);
  if (s === null) return { text: cutLine(owner as NpcId), slow: true };
  if (owner !== 'you') return { text: s.old[0], slow: false };
  const i = pickPool(REMY_POOL.length, lines.recent, seed, lines.picks++);
  lines.recent.push(i);
  if (lines.recent.length > POOL_MEMORY) lines.recent.shift();
  return { text: REMY_POOL[i], slow: false };
}

/** A Husk as the lines see it: its id and place. */
export interface LineHusk {
  readonly id: number;
  readonly x: number;
  readonly z: number;
}

/**
 * The line said now, if any: the nearest of `husks` (the ones awake and not called) within LINE_RANGE of the player at
 * (px, pz) whose LINE_COOLDOWN is over says its old line. One a call, so two Husks never talk over each other.
 */
export function lineNow(
  lines: HuskLines, husks: readonly LineHusk[], px: number, pz: number, now: number, extra: readonly NpcId[], seed: number,
): SpokenLine | null {
  let best: LineHusk | null = null, bestD = LINE_RANGE;
  for (const h of husks) {
    const d = Math.hypot(h.x - px, h.z - pz);
    if (d > bestD || (lines.next[h.id] ?? -Infinity) > now) continue;
    best = h;
    bestD = d;
  }
  if (best === null) return null;
  lines.next[best.id] = now + LINE_COOLDOWN;
  const { text, slow } = oldLine(lines, best.id, extra, seed);
  return { id: best.id, text, slow, until: now + LINE_SHOW };
}
