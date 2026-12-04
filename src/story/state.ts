import { CELL_COUNT } from '../core/grid';
import { CAST, type NpcId } from '../people/cast';
import { hasFlag, isWhole, LAST_DAY, setFlag, type PeopleSave } from '../people/state';
import type { RunnerSave } from '../people/runner';
import { MAX_TEST } from './book';
import { BOOK_IDS, F, mission, outcomeFlag, readPinId, type BookId, type PinId } from './ids';
import { copyClimb, copyClimbKept, newClimb, newClimbKept, readClimb, readClimbKept, type ClimbKept, type ClimbSave } from './climbSave';
import { copyGrey, newGrey, readGrey, type GreySave } from './greySave';
import { copyHuskRun, newHuskRun, readHuskRun, type HuskRun } from './huskRun';
import { copyTool, newTool, readTool, type ToolSave } from './deleteTool';
import { copyLift, newLift, readLift, type LiftSave } from './lift';
import { cleanName } from './names';
import { copyWorldSave, newWorldSave, readWorldSave, type WorldSave } from './worldSave';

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
  /** The mission or the person's card (SP-6) the player pinned on the board (spec 9.8), or null for the main card. */
  pin: PinId | null;
  /** The nights in a row the player greeted the dawn outside the base (Rest), 0..MAX_OUT_ROW. */
  outRow: number;
  /** Ivo's map tube (beats/maptube): the cell it lies in, and whether the player carries it; null when there is none. */
  tube: { cell: number; carried: boolean } | null;
  /**
   * The run's test number (beta spec §16: `Test #{n} started.`; core/keep's test record gives it at a New Game or a
   * Reinstall), 0 in a save from before it. A rollback and Back to day 1 keep it: the same test.
   */
  test: number;
  /** How many times this test reached No Response (`idle`): its next waking says open.idle2, then open.idle3 (S2). */
  idles: number;
  /**
   * The ending the run's next waking answers with the dev's first line (S6.1; game/carry sets it on the save a rollback,
   * Back to day 1 or a Reinstall hands on), null for none. The waking's beat says it and clears it.
   */
  opener: BookId | null;
  /** The climb's (beta stage 05, story/climbSave): up on a top, the stacks, the log carried, Mara's gloves. */
  climb: ClimbSave;
  /** The climb's that outlive a rollback and Back to day 1 (game/carry): the stack cap, No Walls' pass, the bench. */
  climbKept: ClimbKept;
  /** The run's Husks (beta stage 06, story/huskRun): the people cut this run (NPC_11+) and each Husk's catches. */
  husks: HuskRun;
  /** The world's (beta stage 08, story/worldSave): sealed shortcuts, door-tool doors, the door tool, the base raided. */
  world: WorldSave;
  /** The delete tool (beta stage 10, story/deleteTool): taken, its shots, the names deleted, the box's lock. */
  tool: ToolSave;
  /** The grey zone's (beta stage 09, story/greySave): the worlds you walked into out there, and whether you sat with one. */
  grey: GreySave;
  /** The lift's (beta stage 07, story/lift): the chain, the glass, the axes taken, the terminal's line, Write Yourself's door. */
  lift: LiftSave;
}

export function newStory(): StorySave {
  return {
    name: null, gateBlocks: 0, rescue: null, trap: null, core: null, items: { traps: 0, swings: 0 }, final: null, pin: null,
    outRow: 0, tube: null, test: 0, idles: 0, opener: null, climb: newClimb(), climbKept: newClimbKept(), husks: newHuskRun(),
    world: newWorldSave(), tool: newTool(),
    grey: newGrey(),
    lift: newLift(),
  };
}

/** The most No Response endings a run may count. */
const MAX_IDLES = 99;

/** The most nights out in a row a save may count. */
export const MAX_OUT_ROW = 99;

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

function readTube(raw: unknown): StorySave['tube'] {
  return isObject(raw) && isCell(raw.cell) && typeof raw.carried === 'boolean' ? { cell: raw.cell, carried: raw.carried } : null;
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

/**
 * A saved night is never live: nothing of the exit night is saved (beats/exit), so one that reads live is an old final
 * run's dusk save, its column picked by trust. It reads as chosen for its day and not begun, nobody picked: the exit
 * beat begins it again at that dusk by today's rules, with everyone alive and come.
 */
function readFinal(raw: unknown): StorySave['final'] {
  if (!isObject(raw) || !isWhole(raw.day, 1, LAST_DAY)) return null;
  if (raw.live === true) return { day: raw.day, live: false, column: [], taken: [] };
  return { day: raw.day, live: false, column: readPeopleIds(raw.column), taken: readPeopleIds(raw.taken) };
}

/**
 * A saved story block, never null and never a reason to refuse a save: a field that is damaged takes its blank value on
 * its own. A bad name is null; a block with a cell off the grid, a bad day or an unknown phase is dropped (null);
 * `gateBlocks` is clamped to 0..1000 and each item to 0..99; people the cast does not know are left out of the column
 * and the taken. A pin that is neither a mission id nor a person's card's is null, and `outRow` is clamped to
 * 0..MAX_OUT_ROW (missing is 0). A tube without a cell on the grid and a boolean `carried` is null.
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
  out.pin = readPinId(raw.pin);
  out.outRow = count(raw.outRow, MAX_OUT_ROW);
  out.tube = readTube(raw.tube);
  out.test = count(raw.test, MAX_TEST);
  out.idles = count(raw.idles, MAX_IDLES);
  out.opener = (BOOK_IDS as readonly unknown[]).includes(raw.opener) ? (raw.opener as BookId) : null;
  out.climb = readClimb(raw.climb);
  out.climbKept = readClimbKept(raw.climbKept);
  out.husks = readHuskRun(raw.husks);
  out.world = readWorldSave(raw.world);
  out.tool = readTool(raw.tool);
  out.grey = readGrey(raw.grey);
  out.lift = readLift(raw.lift);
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
    pin: s.pin,
    outRow: s.outRow,
    tube: s.tube && { ...s.tube },
    test: s.test,
    idles: s.idles,
    opener: s.opener,
    climb: copyClimb(s.climb),
    climbKept: copyClimbKept(s.climbKept),
    husks: copyHuskRun(s.husks),
    world: copyWorldSave(s.world),
    tool: copyTool(s.tool),
    grey: copyGrey(s.grey),
    lift: copyLift(s.lift),
  };
}

/** Old saves' flags: Ivo's death in a rescue, and the forecast mission the graph no longer has. */
const DEAD_IVO = 'dead.ivo';
const FORECAST_DONE = 'm.forecast';
/** Ivo made his own way back (beats/rescue ownWay): set with `rescue.home`, then and now. */
const ALONE = 'rescue.alone';

/**
 * What a save from before the mission graph and the new world lacks (spec 9.3, 15). Every save read gets it (core/save
 * readSave), and nothing in it refuses a save:
 * - a done rescue with no outcome gets one on `m.rescue`'s day: `home` when you brought Ivo home (`rescue.home` without
 *   `rescue.alone`), else `hurt` (lost, left or alone: the old game set `rescue.home` when he came back on his own too);
 * - Ivo never dies (spec 7.1): a `dead.ivo` from a rescue lost or left goes, and `ivo.hurt` takes its day;
 * - `m.forecast` gives `m.maptube` on its day after a hurt rescue (Pell had read his marks), and goes in every case;
 * - a done whisper with no outcome gets one on `m.whisper`'s day: `confront` when either page was confronted out of
 *   whoever held it (`confront.dace` or `confront.wren`), else `trust` (stage 6, spec 15);
 * - a passed trial with no `box.set` gets it on `m.test`'s day: the box was set the day you passed;
 * - a done council with no `m.box` gets it on `m.council`'s day: the box was opened before it.
 * A flag already set keeps its day.
 */
export function migrateOutcomes(people: PeopleSave): void {
  const flags = people.story.flags;
  const done = flags[mission('rescue')];
  const hasOutcome = hasFlag(people, outcomeFlag('rescue', 'home')) || hasFlag(people, outcomeFlag('rescue', 'hurt'));
  const broughtHome = hasFlag(people, F.home) && !hasFlag(people, ALONE);
  if (done !== undefined && !hasOutcome) setFlag(people, outcomeFlag('rescue', broughtHome ? 'home' : 'hurt'), done);
  if (hasFlag(people, DEAD_IVO) && (hasFlag(people, F.lost) || hasFlag(people, F.left))) {
    const died = flags[DEAD_IVO];
    delete flags[DEAD_IVO];
    if (!hasFlag(people, F.hurt)) setFlag(people, F.hurt, died);
  }
  if (hasFlag(people, FORECAST_DONE)) {
    const read = flags[FORECAST_DONE];
    delete flags[FORECAST_DONE];
    if (hasFlag(people, outcomeFlag('rescue', 'hurt')) && !hasFlag(people, mission('maptube'))) setFlag(people, mission('maptube'), read);
  }
  const whispered = flags[mission('whisper')];
  const trust = outcomeFlag('whisper', 'trust'), confront = outcomeFlag('whisper', 'confront');
  if (whispered !== undefined && !hasFlag(people, trust) && !hasFlag(people, confront)) {
    setFlag(people, hasFlag(people, F.confrontDace) || hasFlag(people, F.confrontWren) ? confront : trust, whispered);
  }
  const passed = flags[mission('test')];
  if (passed !== undefined && !hasFlag(people, F.boxSet)) setFlag(people, F.boxSet, passed);
  const council = flags[mission('council')];
  if (council !== undefined && !hasFlag(people, mission('box'))) setFlag(people, mission('box'), council);
}

/**
 * The story of a save that has no story block (a Phase 3 save): the opening is marked done for a save past cycle 0,
 * place and test for a runner who has passed, and ready and kill for a core door already open (Phase 1 could open it).
 * The marks go into `people`'s flags on the day the save stands at, and a flag already set keeps its day. A pass it
 * marks sets the box that day too, as `migrateOutcomes` would have: that ran when the save was read, before this mark.
 * It returns a new story; that, and the marks, are all an older save gets.
 */
export function migrateStory(people: PeopleSave, cycle: number, coreDoorOpen: boolean, runner: RunnerSave): StorySave {
  const mark = (id: Parameters<typeof mission>[0], day: number): void => {
    if (!hasFlag(people, mission(id))) setFlag(people, mission(id), day);
  };
  if (cycle > 0) for (const id of ['trailer', 'arrival', 'night1'] as const) mark(id, cycle);
  if (runner.passedOn !== null) {
    for (const id of ['place', 'test'] as const) mark(id, runner.passedOn);
    if (!hasFlag(people, F.boxSet)) setFlag(people, F.boxSet, people.story.flags[mission('test')]);
  }
  if (coreDoorOpen) for (const id of ['ready', 'kill'] as const) mark(id, Math.max(1, cycle));
  return newStory();
}
