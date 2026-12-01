import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { SPAWN } from '../core/baseLayout';
import { CELL_COUNT, worldToCell } from '../core/grid';
import type { Layout } from '../core/layout';
import type { Stroke } from '../core/mapMarks';
import { newRun, type RunState } from '../core/rules';
import { shouldAutosave, type PlayerBody, type SaveData, type SavedSpot } from '../core/save';
import { inSealed } from '../core/sealed';
import { isYard } from '../core/sectors';
import type { RunWalls } from '../core/shiftWalls';
import { copyRunner, newRunner, type RunnerSave } from '../people/runner';
import type { Ending } from '../story/beat';
import { newPeople, snapshotPeople, type PeopleState } from '../people/state';
import { copyStory, newStory, type StorySave } from '../story/state';
import { overlapsAny, resolveCircle, type BoxSource } from './collision';
import type { PlayerState } from './player';

// A run's turning points: dawns, catches, sleep, the end. runFlow decides what each one does and Game carries the
// actions out in order (rulings R4, R20). Nothing here touches the clock, the scene, the DOM or storage.

/** The caption on the fade after a catch: death, and the run reloads its last save (spec §9). */
export const DEATH_CAPTION = 'The maze took you.';

/** The toast when storage refuses a save (M5): a private window, blocked storage or a full quota. */
export const SAVE_REFUSED = "Couldn't save to this browser. Use Export save in the pause menu to keep your run.";

/**
 * Says so once a run when storage refuses a save (M5): a New Game's start save, a dawn's, or a death's (R18: the
 * reloaded run hears it through its DeathReload and startStored). Quit would otherwise lose the run without a word. A
 * death's reload is the same run, so it carries `given` over.
 */
export class SaveWarning {
  constructor(private warned = false) {}

  /** Whether the run has warned already. */
  get given(): boolean {
    return this.warned;
  }

  /** The toast after a save that storage took (`stored`) or refused: SAVE_REFUSED for the run's first refusal, else null. */
  after(stored: boolean): string | null {
    if (stored || this.warned) return null;
    this.warned = true;
    return SAVE_REFUSED;
  }
}

/** What a death hands the run it reloads (spec §9; R10, M5, R18). */
export interface DeathReload {
  /** The map's marks as drawn: they come through even if storage refused them. */
  marks: Stroke[];
  /** Whether the run has already said storage refused a save (M5): it says so once a run. */
  saveWarned: boolean;
  /** Whether storage refused the death's own save (deathSave's `stored` false, R18). */
  deathRefused: boolean;
}

/** The reload a death hands on (main's onDeath), from whether storage took the death's save (deathSave's `stored`). */
export function deathReload(stored: boolean, marks: Stroke[], saveWarned: boolean): DeathReload {
  return { marks, saveWarned, deathRefused: !stored };
}

/**
 * Whether storage holds the save a run starts from, for its once-a-run toast from the first frame (M5, R18). A New
 * Game (no `save`) writes its start save now (`writeStart`, saveSlot); a Continue read its own from storage; a death's
 * reload (`reload`) wrote its own, which storage may have refused.
 */
export function startStored(save: SaveData | null | undefined, reload: DeathReload | null | undefined, writeStart: () => boolean): boolean {
  if (!save) return writeStart();
  return !reload?.deathRefused;
}

export type FlowEvent =
  /** A dawn came or was crossed: the clock's own, a wake, or a debug jump over one. `cycle` is the night it ends. */
  | { kind: 'dawn'; cycle: number }
  /** A vault door has shut, with the player in `playerCell` (FlowState). God mode is never sealed in. */
  | { kind: 'vaultClosed'; vaultCell: number; god: boolean }
  /** The fade after a catch (in the open, or sealed in a vault) on night `night` is black. */
  | { kind: 'caught'; night: number }
  /** The fade after lying down on the bedroll on night `night` is black. */
  | { kind: 'sleep'; night: number }
  /** The exit door has sunk, or the story's end has played (with its roll call, `ending`, P4-PF8). */
  | { kind: 'win'; ending?: Ending };

export interface FlowState {
  status: RunState['status'];
  /** The player's cell now, -1 off the grid. */
  playerCell: number;
  /** Caught since the last dawn. */
  caughtTonight: boolean;
}

export type FlowAction =
  /** Start the death fade (DEATH_CAPTION). */
  | { kind: 'catch' }
  /** One more catch, and every Husk gone. */
  | { kind: 'countCaught' }
  /**
   * Death: the session starts the run again from its slot's last save (the last dawn's, or the New Game's), with one
   * more catch on it. So a death never costs more than a day (spec §9). Nothing follows it.
   */
  | { kind: 'reload' }
  /** The clock to the dawn of `cycle`; the player gets up where they lie, standing (wakeUp, ruling P2-R21). */
  | { kind: 'wake'; cycle: number }
  /**
   * The Husks sink away, the lantern goes out and every run system does its dawn work (RunSystem.onDawn: the fields
   * grow); `nightOutside` adds a night survived outside the Yard. `cycle` is the cycle the dawn ends, which after a
   * debug jump over a dawn is no longer the clock's day. It comes before the dawn's save, so the save holds what the
   * dawn did.
   */
  | { kind: 'dawn'; cycle: number; nightOutside: boolean }
  /** Autosave, resuming at the dawn of `cycle`. */
  | { kind: 'save'; cycle: number }
  | { kind: 'clearSave' }
  /** The end screen; `ending` is the story's roll call, when the story ended the run. */
  | { kind: 'end'; won: boolean; ending?: Ending };

/** What `e` does to the run, in the order Game carries it out. Nothing follows an `end`. */
export function runFlow(e: FlowEvent, s: FlowState): FlowAction[] {
  switch (e.kind) {
    case 'dawn':
      return dawn(e.cycle, s.status, s.playerCell >= 0 && !isYard(s.playerCell) && !s.caughtTonight);
    case 'vaultClosed':
      return s.playerCell === e.vaultCell && !e.god ? [{ kind: 'catch' }] : [];
    case 'caught':
      return [{ kind: 'countCaught' }, { kind: 'reload' }]; // on every night, wherever it happened
    case 'sleep':
      return [{ kind: 'wake', cycle: e.night }, ...dawn(e.night, s.status, false)];
    case 'win':
      return end(true, e.ending);
  }
}

/** Every dawn the same way: a night outside counts and the fields grow, then the autosave (the run has no last dawn). */
function dawn(cycle: number, status: RunState['status'], nightOutside: boolean): FlowAction[] {
  return [{ kind: 'dawn', cycle, nightOutside }, shouldAutosave(cycle, status) ? { kind: 'save', cycle } : { kind: 'clearSave' }];
}

const end = (won: boolean, ending?: Ending): FlowAction[] => [{ kind: 'clearSave' }, ending ? { kind: 'end', won, ending } : { kind: 'end', won }];

/**
 * The game seconds a step of `dt` advances the clock by at `tp`: all of them, except in a night the story holds
 * (`holdAt`, StoryRules.holdNight's CONFIG.FINAL.holdAt), which runs up to `holdAt` and stands there (C24): the dawn
 * never comes while the final run is on. `holdAt` null holds nothing.
 */
export function holdClock(tp: TimePoint, dt: number, holdAt: number | null): number {
  if (holdAt === null || tp.phase !== 'night') return dt;
  return Math.max(0, Math.min(dt, holdAt - tp.t));
}

/**
 * The cycle of the last dawn a clock jump from `from` to `to` went over, or null when it crossed none. A dawn the
 * clock already stood in at `from` came through when it began, so it does not count again.
 */
export function dawnCrossed(from: TimePoint, to: TimePoint): number | null {
  const first = from.phase === 'dawn' ? from.day + 1 : from.day;
  const last = to.phase === 'dawn' ? to.day : to.day - 1;
  return last >= first ? last : null;
}

/** Metres of overlap that still count as only touching. */
const TOUCH = 1e-6;

/**
 * Continue resumes at the dawn of the saved cycle; cycle 0, the New Game's save, at the afternoon of day 1
 * (CONFIG.FIRST_DAY_START). The final run's save (`resume` 'dusk', finalSave) resumes at the dusk of day `cycle`.
 */
export function continueTime(cycle: number, resume?: 'dusk'): TimePoint {
  if (resume === 'dusk') return { day: cycle, phase: 'dusk', t: 0 };
  return cycle === 0 ? { day: 1, phase: 'day', t: CONFIG.FIRST_DAY_START } : { day: cycle, phase: 'dawn', t: 0 };
}

/**
 * The save a New Game writes to its slot before its first frame (cycle 0): so a death before the first dawn reloads
 * the morning of day 1 on the same seed (Review Focus 2). No spot: it starts at SPAWN. Its people and its runner block
 * are a new run's.
 */
export function startSave(seed: number, body?: PlayerBody): SaveData {
  const { pages, caught, nightsOutside, coreDoorOpen } = newRun();
  const seen = new Array<number>(CELL_COUNT).fill(-1);
  const save: SaveData = { v: 4, seed, cycle: 0, pages, caught, nightsOutside, seen, coreDoorOpen, people: newPeople(), runner: newRunner(), story: newStory() };
  if (body) save.body = body;
  return save;
}

/**
 * The dawn autosave (FlowAction 'save'): the run's pages (copied), counts and core door, the map as seen (`seen`,
 * MapMemory.toJSON()), where the player stands and faces, a snapshot of the run's people (snapshotPeople) and a copy of
 * its runner block (copyRunner) and, when the run has one, a copy of its story (copyStory), so the live state is never
 * held by a save, resuming at the dawn of `cycle`.
 */
export function dawnSave(
  seed: number, cycle: number, run: RunState, player: Pick<PlayerState, 'x' | 'z' | 'yaw'>, seen: number[], people: PeopleState,
  runner: RunnerSave, story?: StorySave, body?: PlayerBody,
): SaveData {
  const { pages, caught, nightsOutside, coreDoorOpen } = run;
  const { x, z, yaw } = player;
  const save: SaveData = {
    v: 4, seed, cycle, pages: [...pages], caught, nightsOutside, seen: [...seen], pos: { x, z, yaw }, coreDoorOpen, people: snapshotPeople(people),
    runner: copyRunner(runner),
  };
  if (story) save.story = copyStory(story);
  if (body) save.body = body;
  return save;
}

/**
 * The final run's save, taken at its start: the run as it stands, where the player stands (`spot`), and a copy of the
 * story, resuming at the dusk of day `day` (`cycle` is `day`, `resume` 'dusk': continueTime). A death in the final run
 * reloads it, so the column is whole again.
 */
export function finalSave(
  seed: number, day: number, run: RunState, spot: SavedSpot, memory: number[], people: PeopleState, runner: RunnerSave, story: StorySave, body?: PlayerBody,
): SaveData {
  return { ...dawnSave(seed, day, run, spot, memory, people, runner, story, body), resume: 'dusk' };
}

/**
 * Whether a player resumed at a dawn in `cell` would be trapped there (M6): inside a vault, whose door is shut at every
 * dawn until its own night, or inside the sealed block while the run (`run`) has its core door shut, as that door
 * answers only from outside. Off the grid is not trapped: continueSpot sends that to SPAWN on its own.
 */
export function trappedAt(world: Pick<Layout, 'vaults' | 'base'>, run: Readonly<RunWalls>, cell: number): boolean {
  if (cell < 0) return false;
  return world.vaults.some((v) => v.cell === cell) || (!run.coreDoorOpen && inSealed(world.base.sealed, cell));
}

/**
 * Where Continue puts the player (M9): wherever they were at that dawn, pushed clear of its walls (`boxes`) once,
 * facing as they were. A save with no spot, a spot still inside something after the push, or one in a cell where they
 * would be trapped (`trapped`, trappedAt: a hand-edited import can name one) starts at SPAWN (south of the hatch,
 * facing it) as a new run does.
 */
export function continueSpot(pos: SavedSpot | undefined, boxes: BoxSource, trapped: (cell: number) => boolean): SavedSpot {
  const spawn: SavedSpot = { ...SPAWN };
  if (!pos) return spawn;
  const r = CONFIG.PLAYER.radius;
  const out = resolveCircle(pos.x, pos.z, r, boxes(pos.x, pos.z));
  const cell = worldToCell(out.x, out.z);
  // The push leaves the player touching what it pushed them off, so the check allows a rounding error's overlap.
  if (cell < 0 || trapped(cell) || overlapsAny(out.x, out.z, r - TOUCH, boxes(out.x, out.z))) return spawn;
  return { x: out.x, z: out.z, yaw: pos.yaw };
}
