import type { NpcId } from '../cast';
import type { Script } from '../talk';
import { ROOK } from './rook';
import { SOL } from './sol';

// Everyone's written conversations (spec §6.4), one file each. Tasks 13a and 13b write the rest of the cast.

export const SCRIPTS: Partial<Record<NpcId, Script>> = { rook: ROOK, sol: SOL };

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
