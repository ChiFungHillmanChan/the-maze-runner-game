import { npcDef, type NpcId } from '../people/cast';
import { HUSK_OWNERS, deletedFlag, rescuedFlag } from '../people/husks';
import type { RosterSave } from '../people/roster';
import { STRIKE_TRUST } from './castLines';
import { huskName, learnedFlag } from './huskNames';
import { mission } from './ids';
import { S9, type S9Id } from './script/s9';

// S9's question lines (beta 15d): the five a person says when you ask them something (Mara about the box, Pell about
// the exit, Hollis about the old camp, Lio to drive, Sol about the trees). Each is a talk option until you have asked
// it once this run (the flag `asked.<id>`); their line is the answer and the talk ends there. Pure.

/** A question a talk offers: your words, their answer and the flag asking it sets. */
export interface AskOption {
  /** The S9 id of the answer (`mara.lena`). */
  id: S9Id;
  text: string;
  answer: string;
  flag: string;
}

/** The flag set as the player first stands by Kit's chalk to the first name (game/chalkTrail): the day. */
export const CHALK_SEEN = 'chalk.seen';

export const ASK_IDS = ['mara.lena', 'pell.todo', 'hollis.camp', 'lio.drive', 'sol.leaves', 'kit.arrows'] as const;
export type AskId = (typeof ASK_IDS)[number];

/** Who is asked each, with what words, and from what trust (Mara's only at 70+, S9's "Trust ≥ 70, ask about the box"). */
const ASKS: Readonly<Record<AskId, { who: NpcId; ask: S9Id; trust: number; flag?: string }>> = Object.freeze({
  'mara.lena': { who: 'mara', ask: 'mara.lena_ask', trust: STRIKE_TRUST },
  'pell.todo': { who: 'pell', ask: 'pell.todo_ask', trust: 0 },
  'hollis.camp': { who: 'hollis', ask: 'hollis.camp_ask', trust: 0 },
  // Only once she runs: "I'll teach you", and then a truck with nothing to press (blind play, round 7).
  'lio.drive': { who: 'lio', ask: 'lio.drive_ask', trust: 0, flag: mission('truck') },
  'sol.leaves': { who: 'sol', ask: 'sol.leaves_ask', trust: 0 },
  'kit.arrows': { who: 'kit', ask: 'kit.arrows_ask', trust: 0, flag: CHALK_SEEN },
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

/** Cut people and lost names Rook was told of: the day, by who. */
export const saidFlag = (id: string): string => `said.${id}`;
/** Kit was told that somebody is back. */
const BACK_FLAG = 'asked.kit.back';

/**
 * What the player knows of a name and could tell nobody (blind play, round 7: "THE thing I wanted to tell someone").
 * Kit, that the first of them is back; and Rook, who says a missing name aloud, once: each person the rule cut, then each
 * Husk's name learned and not home yet, one a talk. Null with nothing to tell.
 */
export function nameTold(who: NpcId, flags: Readonly<Record<string, number>>, r: Pick<RosterSave, 'cuts'>): AskOption | null {
  const has = (f: string): boolean => Object.hasOwn(flags, f);
  const say = (id: S9Id, ask: S9Id, name: string, flag: string): AskOption => ({ id, text: S9[ask].replace('{who}', name), answer: S9[id].replaceAll('{who}', name), flag });
  const home = who === 'kit' && !has(BACK_FLAG) ? HUSK_OWNERS.find((o) => o !== 'you' && has(rescuedFlag(o))) : undefined;
  if (home) return say('kit.back', 'kit.back_ask', huskName(home), BACK_FLAG);
  if (who !== 'rook') return null;
  const cut = r.cuts.find((c) => !has(saidFlag(c.id)));
  if (cut) return say('rook.missing', 'rook.missing_ask', npcDef(cut.id).name, saidFlag(cut.id));
  const lost = HUSK_OWNERS.find((o) => o !== 'you' && has(learnedFlag(o)) && !has(rescuedFlag(o)) && !has(deletedFlag(o)) && !has(saidFlag(o)));
  return lost ? say('rook.missing', 'rook.missing_ask', huskName(lost), saidFlag(lost)) : null;
}
