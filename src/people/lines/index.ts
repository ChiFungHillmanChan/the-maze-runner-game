import type { NpcId } from '../cast';
import type { Script } from '../talk';
import { BRAM } from './bram';
import { EWAN } from './ewan';
import { FEN } from './fen';
import { JUNO } from './juno';
import { KIT } from './kit';
import { MARA } from './mara';
import { PELL } from './pell';
import { ROOK } from './rook';
import { SOL } from './sol';
import { TAMSIN } from './tamsin';

// Everyone's written conversations (spec §6.4), one file each. Tasks 13a and 13b write the rest of the cast.

export const SCRIPTS: Partial<Record<NpcId, Script>> = {
  rook: ROOK, mara: MARA, pell: PELL, juno: JUNO, bram: BRAM, tamsin: TAMSIN, ewan: EWAN, fen: FEN, kit: KIT, sol: SOL,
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
