import { hasFlag } from '../people/state';
import type { StoryCtx } from './beat';
import { boxIsSet, boxPassword, knownPassword } from './box';
import { mission } from './ids';
import { missionStatus } from './missions';

// The box's keypad (stage 7, spec 8): what a keyed code means, and when the box can be keyed. The password the base
// knows (your initial, then M, I, C, O) is wrong: Mara keyed her real initial, L, so only the true code opens the box.
// Keying the known one is ending 9; the true one hands you the gun, on a first play too (the game never checks the
// endings book here). Pure.

export const KEY_PROMPT = 'Key a password into the box';
export const KEY_VERB = 'Key';
export const SHUT_TOAST = 'The box stays shut.';
/** What you say to yourself when the known password fails (owner's wording). */
export const SELF_TALK = "Wait, why isn't the password right? It should be.";

export type KeyResult = 'right' | 'known' | 'wrong';

/** A keyed code, trimmed and upper-cased: boxPassword(name) is right, knownPassword(name) is known, anything else wrong. */
export function keyResult(code: string, name: string | null): KeyResult {
  const keyed = code.trim().toUpperCase();
  if (keyed === boxPassword(name)) return 'right';
  if (keyed === knownPassword(name)) return 'known';
  return 'wrong';
}

/**
 * Whether the keypad's use is offered: the box is set, you have a name (an old save past the trial counts its box set
 * and is asked for its name on its first day in the base: until then no letter is yours to key), it is not night, the
 * exit night has not come (`m.final`, or the final run live), the `box` mission is not open (its own Open use stands
 * there then), and you are in no talk.
 */
export function keypadOffered(c: StoryCtx): boolean {
  const flags = c.people.story.flags;
  if (!boxIsSet(flags) || c.story.name === null || c.tp.phase === 'night' || c.talking !== null) return false;
  if (hasFlag(c.people, mission('final')) || c.story.final?.live) return false;
  return missionStatus('box', flags, c.tp.day, c.book ?? {}) !== 'open';
}
