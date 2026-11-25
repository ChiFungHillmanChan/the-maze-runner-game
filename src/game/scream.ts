import type { SoundPos } from '../audio/audio';
import { CONFIG } from '../config';

// When and how each Husk screams at nightfall: Game plays the cues through AudioEngine.scream.

/** One Husk's scream: from `pos`, starting `delay` s from now, at `pitch` times the plain pitch, `length` s long. */
export interface ScreamCue {
  pos: SoundPos;
  delay: number;
  pitch: number;
  length: number;
}

/**
 * One cue per spot, so a ragged chorus rather than one blast: a random start within CONFIG.SCREAM.stagger, a pitch
 * within ±pitchSpread and a length between minLength and maxLength. Draws one rand() per field, in that order.
 */
export function screamPlan(spots: readonly { x: number; z: number }[], rand: () => number): ScreamCue[] {
  const { stagger, pitchSpread, minLength, maxLength } = CONFIG.SCREAM;
  return spots.map(({ x, z }) => {
    const delay = rand() * stagger;
    const pitch = 1 - pitchSpread + 2 * pitchSpread * rand();
    const length = minLength + (maxLength - minLength) * rand();
    return { pos: { x, z }, delay, pitch, length };
  });
}

/** Debug K: one scream at once, at plain pitch and 1.6 s long, 6 m in front of `p` (forward = (sin yaw, −cos yaw)). */
export function debugScream(p: { x: number; z: number; yaw: number }): ScreamCue {
  return { pos: { x: p.x + 6 * Math.sin(p.yaw), z: p.z - 6 * Math.cos(p.yaw) }, delay: 0, pitch: 1, length: 1.6 };
}
