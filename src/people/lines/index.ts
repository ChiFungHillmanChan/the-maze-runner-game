import type { NpcId } from '../cast';
import type { Script } from '../talk';
import { ARLO } from './arlo';
import { BRAM } from './bram';
import { CASS } from './cass';
import { DACE } from './dace';
import { EWAN } from './ewan';
import { FEN } from './fen';
import { IVO } from './ivo';
import { JUNO } from './juno';
import { KIT } from './kit';
import { LIO } from './lio';
import { MARA } from './mara';
import { OREN } from './oren';
import { PELL } from './pell';
import { ROOK } from './rook';
import { SOL } from './sol';
import { TAMSIN } from './tamsin';
import { TOVE } from './tove';
import { WREN } from './wren';

// Everyone's written conversations (spec §6.4), one file each: Rook and Sol (Task 6); the duties and the watch (Task
// 13a); the runners, the whisperers and the arrivals (Task 13b). In CAST order.

export const SCRIPTS: Partial<Record<NpcId, Script>> = {
  rook: ROOK, mara: MARA, ivo: IVO, cass: CASS, oren: OREN, pell: PELL, juno: JUNO, bram: BRAM, tamsin: TAMSIN,
  ewan: EWAN, fen: FEN, kit: KIT, sol: SOL, dace: DACE, lio: LIO, wren: WREN, tove: TOVE, arlo: ARLO,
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
