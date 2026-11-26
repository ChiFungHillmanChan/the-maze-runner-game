import type { NpcId } from '../cast';
import type { Script } from '../talk';
import { ARLO } from './arlo';
import { CASS } from './cass';
import { DACE } from './dace';
import { IVO } from './ivo';
import { LIO } from './lio';
import { OREN } from './oren';
import { ROOK } from './rook';
import { SOL } from './sol';
import { TOVE } from './tove';
import { WREN } from './wren';

// Everyone's written conversations (spec §6.4), one file each: Rook and Sol (Task 6); the runners, the whisperers and
// the arrivals (Task 13b). Task 13a writes the rest of the cast.

export const SCRIPTS: Partial<Record<NpcId, Script>> = {
  rook: ROOK,
  ivo: IVO,
  cass: CASS,
  oren: OREN,
  sol: SOL,
  dace: DACE,
  lio: LIO,
  wren: WREN,
  tove: TOVE,
  arlo: ARLO,
};

/**
 * Someone whose lines are not written yet: a nod and two ways to leave them be. It stands in until Task 13b writes
 * every script and removes it; it has no story, so it is not a sound script and SCRIPTS never holds one.
 */
export function fallbackScript(id: NpcId): Script {
  return {
    npc: id,
    openers: [{ when: {}, node: 'nod', everyday: true }],
    nodes: {
      nod: { lines: [], replies: [{ text: 'Later.', next: 'end' }, { text: 'Sorry, carry on.', next: 'end' }] },
    },
    everyday: [{ text: 'They nod and go back to their work.' }],
    storyTopics: [],
  };
}

/** The script for `id`: their own, or the fallback until it is written. */
export function scriptFor(id: NpcId): Script {
  return SCRIPTS[id] ?? fallbackScript(id);
}
