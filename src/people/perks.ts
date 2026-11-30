import { remembers, type MemoryNpc } from '../story/ids';
import type { Stores } from './state';
import type { TaskId } from './tasks';

// The live perks of spec 6.2, each acting once its person remembers (story/ids remembers): Tamsin's extra meal, Bram's
// extra logs, Arlo's cloth, and Juno's lighter healing. Tove's straight way is the story's (beats/memories). Pure.

/** What a task's end gives beyond its own gives, and whose memory it waits on. */
export const PERK_GIVES: Readonly<Partial<Record<TaskId, { npc: MemoryNpc; gives: Partial<Stores> }>>> = Object.freeze({
  'cook.meal': { npc: 'tamsin', gives: { meals: 1 } },
  'wood.fell': { npc: 'bram', gives: { logs: 2 } },
  'herd.feed': { npc: 'arlo', gives: { cloth: 1 } },
});

/** Juno's: the healer's tasks take this much of their counts. */
export const HEAL_SCALE = 0.75;

const HEAL_TASKS: ReadonlySet<TaskId> = new Set(['heal.herbs', 'heal.bandage']);

/** What task `id`'s end adds to the stores for the perks remembered in `flags`: {} for none. */
export function perkGives(id: TaskId, flags: Readonly<Record<string, number>>): Partial<Stores> {
  const p = PERK_GIVES[id];
  return p && remembers(flags, p.npc) ? { ...p.gives } : {};
}

/** HEAL_SCALE for 'heal.herbs' and 'heal.bandage' once Juno remembers, else 1. */
export function perkScale(id: TaskId, flags: Readonly<Record<string, number>>): number {
  return HEAL_TASKS.has(id) && remembers(flags, 'juno') ? HEAL_SCALE : 1;
}
