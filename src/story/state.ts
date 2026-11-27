import type { NpcId } from '../people/cast';

// What the story keeps in a save (the types, and the blank one). Reading and writing it is the save's.

export interface RescueState {
  day: number;
  ivo: number;
  cache: number;
  slab: number;
  phase: 'calling' | 'pinned' | 'carried' | 'cached' | 'free' | 'lost';
}

export interface StorySave {
  name: string | null;
  gateBlocks: number;
  rescue: RescueState | null;
  trap: { cell: number; lit: boolean } | null;
  core: { cell: number } | 'carried' | null;
  items: { traps: number; swings: number };
  final: { day: number; live: boolean; column: NpcId[]; taken: NpcId[] } | null;
}

export function newStory(): StorySave {
  return { name: null, gateBlocks: 0, rescue: null, trap: null, core: null, items: { traps: 0, swings: 0 }, final: null };
}
