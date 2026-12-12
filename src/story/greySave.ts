import type { GreyGameId, GreyWorldId } from './grey';

// What the grey zone keeps in a run's save (beta stage 09): which of the five worlds you have walked into, and whether
// you ever sat with a protagonist. A rollback carries it (game/carry DAY1_CARRY): what you saw out there stays seen, as
// the dev's log does, so the five may be seen over more than one trip. A lenient reader: a damaged field takes its blank.

export interface GreySave {
  /** The five's ids you walked into, in the order you did (MAZE!! is never one of them). */
  seen: GreyWorldId[];
  /** You sat with a protagonist (Keep Them Company): the sixth never shows after that. */
  sat: boolean;
  /** Optional developer memories. No effect on MAZE!! or any ending. */
  memories?: GreyGameId[];
}

/** The five's ids, as a save may hold them (story/grey FIVE, kept here so the reader needs nothing else). */
const SEEN_IDS: readonly GreyGameId[] = ['jump', 'rally', 'pal', 'signal', 'untitled'];

export const newGrey = (): GreySave => ({ seen: [], sat: false });

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export function readGrey(raw: unknown): GreySave {
  const out = newGrey();
  if (!isObject(raw)) return out;
  if (Array.isArray(raw.seen)) {
    for (const id of raw.seen) if ((SEEN_IDS as readonly unknown[]).includes(id) && !out.seen.includes(id as GreyWorldId)) out.seen.push(id as GreyWorldId);
  }
  if (Array.isArray(raw.memories)) {
    const memories = [...new Set(raw.memories.filter((id): id is GreyGameId => SEEN_IDS.includes(id)))];
    if (memories.length) out.memories = memories;
  }
  out.sat = raw.sat === true;
  return out;
}

export function copyGrey(g: GreySave): GreySave {
  return { seen: [...g.seen], sat: g.sat, ...(g.memories && { memories: [...g.memories] }) };
}
