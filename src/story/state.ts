import { CELL_COUNT } from '../core/grid';
import { CAST, type NpcId } from '../people/cast';
import { hasFlag, isWhole, LAST_DAY, setFlag, type PeopleSave } from '../people/state';
import type { RunnerSave } from '../people/runner';
import { mission } from './ids';
import { cleanName } from './names';

// What the story keeps in a save: the types, the blank one, a lenient read, a copy, and the marks an older save is given.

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

/** The most of one carried item a save may hold. */
const MAX_ITEMS = 99;
/** The most gate blocks a save may count. */
const MAX_GATE_BLOCKS = 1000;
const RESCUE_PHASES: readonly RescueState['phase'][] = ['calling', 'pinned', 'carried', 'cached', 'free', 'lost'];
const NPC_IDS: ReadonlySet<string> = new Set(CAST.map((d) => d.id));

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isCell = (x: unknown): x is number => isWhole(x, 0, CELL_COUNT - 1);
/** A count clamped to 0..max; anything that is not a finite number is 0. */
const count = (x: unknown, max: number): number => (typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(0, Math.round(x))) : 0);

function readRescue(raw: unknown): RescueState | null {
  if (!isObject(raw)) return null;
  const { day, ivo, cache, slab, phase } = raw;
  if (!isWhole(day, 1, LAST_DAY) || !isCell(ivo) || !isCell(cache) || !isCell(slab)) return null;
  const known = RESCUE_PHASES.find((p) => p === phase);
  return known ? { day, ivo, cache, slab, phase: known } : null;
}

function readTrap(raw: unknown): StorySave['trap'] {
  return isObject(raw) && isCell(raw.cell) ? { cell: raw.cell, lit: raw.lit === true } : null;
}

function readCore(raw: unknown): StorySave['core'] {
  if (raw === 'carried') return 'carried';
  return isObject(raw) && isCell(raw.cell) ? { cell: raw.cell } : null;
}

/** The people in `raw` the cast knows, once each, in order; anything else is left out. */
function readPeopleIds(raw: unknown): NpcId[] {
  if (!Array.isArray(raw)) return [];
  const out: NpcId[] = [];
  for (const id of raw) if (typeof id === 'string' && NPC_IDS.has(id) && !out.includes(id as NpcId)) out.push(id as NpcId);
  return out;
}

function readFinal(raw: unknown): StorySave['final'] {
  if (!isObject(raw) || !isWhole(raw.day, 1, LAST_DAY)) return null;
  return { day: raw.day, live: raw.live === true, column: readPeopleIds(raw.column), taken: readPeopleIds(raw.taken) };
}

/**
 * A saved story block, never null and never a reason to refuse a save: a field that is damaged takes its blank value on
 * its own. A bad name is null; a block with a cell off the grid, a bad day or an unknown phase is dropped (null);
 * `gateBlocks` is clamped to 0..1000 and each item to 0..99; people the cast does not know are left out of the column
 * and the taken.
 */
export function readStory(raw: unknown): StorySave {
  const out = newStory();
  if (!isObject(raw)) return out;
  out.name = typeof raw.name === 'string' ? cleanName(raw.name) : null;
  out.gateBlocks = count(raw.gateBlocks, MAX_GATE_BLOCKS);
  out.rescue = readRescue(raw.rescue);
  out.trap = readTrap(raw.trap);
  out.core = readCore(raw.core);
  if (isObject(raw.items)) out.items = { traps: count(raw.items.traps, MAX_ITEMS), swings: count(raw.items.swings, MAX_ITEMS) };
  out.final = readFinal(raw.final);
  return out;
}

/** A deep copy: a save never shares a block with the run's live story. */
export function copyStory(s: StorySave): StorySave {
  return {
    name: s.name,
    gateBlocks: s.gateBlocks,
    rescue: s.rescue && { ...s.rescue },
    trap: s.trap && { ...s.trap },
    core: s.core !== null && typeof s.core === 'object' ? { ...s.core } : s.core,
    items: { ...s.items },
    final: s.final && { ...s.final, column: [...s.final.column], taken: [...s.final.taken] },
  };
}

/**
 * The story of a save that has no story block (a Phase 3 save): the opening is marked done for a save past cycle 0,
 * place and test for a runner who has passed, and ready and kill for a core door already open (Phase 1 could open it).
 * The marks go into `people`'s flags on the day the save stands at, and a flag already set keeps its day. It returns a
 * new story; that, and the marks, are all an older save gets.
 */
export function migrateStory(people: PeopleSave, cycle: number, coreDoorOpen: boolean, runner: RunnerSave): StorySave {
  const mark = (id: Parameters<typeof mission>[0], day: number): void => {
    if (!hasFlag(people, mission(id))) setFlag(people, mission(id), day);
  };
  if (cycle > 0) for (const id of ['trailer', 'arrival', 'night1'] as const) mark(id, cycle);
  if (runner.passedOn !== null) for (const id of ['place', 'test'] as const) mark(id, runner.passedOn);
  if (coreDoorOpen) for (const id of ['ready', 'kill'] as const) mark(id, Math.max(1, cycle));
  return newStory();
}
