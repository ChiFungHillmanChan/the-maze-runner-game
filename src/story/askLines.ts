import type { NpcId } from '../people/cast';
import { STRIKE_TRUST } from './castLines';
import { mission } from './ids';
import { S9, type S9Id } from './script/s9';

// S9's question lines (beta 15d): the five a person says when you ask them something (Mara about the box, Pell about
// the exit, Hollis about the old camp, Lio to drive, Sol about the trees). Each is a talk option until you have asked
// it once this run (the flag `asked.<id>`); their line is the answer and the talk ends there. Pure.

/** A question a talk offers: your words, their answer and the flag asking it sets. */
export interface AskOption {
  /** The S9 id of the answer (`mara.lena`). */
  id: AskId;
  text: string;
  answer: string;
  flag: string;
}

export const ASK_IDS = ['mara.lena', 'pell.todo', 'hollis.camp', 'lio.drive', 'sol.leaves'] as const;
export type AskId = (typeof ASK_IDS)[number];

/** Who is asked each, with what words, and from what trust (Mara's only at 70+, S9's "Trust ≥ 70, ask about the box"). */
const ASKS: Readonly<Record<AskId, { who: NpcId; ask: S9Id; trust: number; flag?: string }>> = Object.freeze({
  'mara.lena': { who: 'mara', ask: 'mara.lena_ask', trust: STRIKE_TRUST },
  'pell.todo': { who: 'pell', ask: 'pell.todo_ask', trust: 0 },
  'hollis.camp': { who: 'hollis', ask: 'hollis.camp_ask', trust: 0 },
  // Only once she runs: "I'll teach you", and then a truck with nothing to press (blind play, round 7).
  'lio.drive': { who: 'lio', ask: 'lio.drive_ask', trust: 0, flag: mission('truck') },
  'sol.leaves': { who: 'sol', ask: 'sol.leaves_ask', trust: 0 },
});

/** The flag asking `id` sets: `asked.<person>`, the day. */
export const askedFlag = (id: AskId): string => `asked.${ASKS[id].who}`;

/** The question `who`'s talk offers now, or null: theirs, not asked yet this run, at the trust it needs. */
export function askOption(who: NpcId, trust: number, flags: Readonly<Record<string, number>>): AskOption | null {
  const id = ASK_IDS.find((a) => ASKS[a].who === who);
  if (id === undefined || trust < ASKS[id].trust || Object.hasOwn(flags, askedFlag(id))) return null;
  const needs = ASKS[id].flag;
  if (needs !== undefined && !Object.hasOwn(flags, needs)) return null;
  return { id, text: S9[ASKS[id].ask], answer: S9[id], flag: askedFlag(id) };
}
