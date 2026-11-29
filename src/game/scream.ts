import type { SoundPos } from '../audio/audio';
import { CONFIG } from '../config';

// When and how each Husk screams, at nightfall and on spotting the player: Game plays the cues through AudioEngine.scream.

/** One Husk's scream: from `pos`, starting `delay` s from now, at `pitch` times the plain pitch, `length` s long. */
export interface ScreamCue {
  pos: SoundPos;
  delay: number;
  pitch: number;
  length: number;
}

/**
 * One cue for each of the CONFIG.SCREAM.maxVoices spots nearest the listener, in the spots' own order, so a ragged
 * chorus rather than one blast: a random start within stagger, a pitch within ±pitchSpread and a length between
 * minLength and maxLength. Draws one rand() per field, in that order.
 */
export function screamPlan(
  spots: readonly { x: number; z: number }[], rand: () => number, listener: { x: number; z: number },
): ScreamCue[] {
  const { stagger, pitchSpread, minLength, maxLength, maxVoices } = CONFIG.SCREAM;
  return nearest(spots, listener, maxVoices).map(({ x, z }) => {
    const delay = rand() * stagger;
    const pitch = 1 - pitchSpread + 2 * pitchSpread * rand();
    const length = minLength + (maxLength - minLength) * rand();
    return { pos: { x, z }, delay, pitch, length };
  });
}

/**
 * A Husk that spots the player screams where it stands, in its 1.2 s spot hold (CONFIG.HUSK.spotHold): nightfall's
 * scream, one voice, a little higher and shorter. It starts `delay` s in, as the figure rears (motionDriver.ts
 * SPOT_REMAP's rear, 0.35 s into the spot), climbs as it throws its head back, and dies away into the chase. Its pitch
 * is within ±pitchSpread of `pitch`.
 */
export const SPOT_SCREAM = { delay: 0.35, pitch: 1.12, pitchSpread: 0.06, length: 1.3 } as const;

/**
 * One SPOT_SCREAM cue for each of the CONFIG.SCREAM.maxVoices spots nearest the listener (the Husks that began a spot
 * hold: NightFlow.takeSpotted), in the spots' own order. One rand() each, for its pitch.
 */
export function spotScreams(
  spots: readonly { x: number; z: number }[], rand: () => number, listener: { x: number; z: number },
): ScreamCue[] {
  const { delay, pitch, pitchSpread, length } = SPOT_SCREAM;
  return nearest(spots, listener, CONFIG.SCREAM.maxVoices).map(({ x, z }) => {
    return { pos: { x, z }, delay, pitch: pitch - pitchSpread + 2 * pitchSpread * rand(), length };
  });
}

/** The `n` spots nearest `to` (the earlier one on a tie), in their order in `spots`. */
function nearest<T extends { x: number; z: number }>(spots: readonly T[], to: { x: number; z: number }, n: number): readonly T[] {
  if (spots.length <= n) return spots;
  const d = (s: T): number => Math.hypot(s.x - to.x, s.z - to.z);
  const keep = new Set([...spots.keys()].sort((a, b) => d(spots[a]) - d(spots[b]) || a - b).slice(0, n));
  return spots.filter((_, i) => keep.has(i));
}

/** Debug K: one scream at once, at plain pitch and 1.6 s long, 6 m in front of `p` (forward = (sin yaw, −cos yaw)). */
export function debugScream(p: { x: number; z: number; yaw: number }): ScreamCue {
  return { pos: { x: p.x + 6 * Math.sin(p.yaw), z: p.z - 6 * Math.cos(p.yaw) }, delay: 0, pitch: 1, length: 1.6 };
}
