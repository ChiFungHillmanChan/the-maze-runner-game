import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { ROOM_WAKE } from '../core/baseLayout';
import { CELL_COUNT, worldToCell } from '../core/grid';
import type { Layout } from '../core/layout';
import type { Stroke } from '../core/mapMarks';
import { newRun, type RunState } from '../core/rules';
import { shouldAutosave, type PlayerBody, type SaveData, type SavedSpot } from '../core/save';
import { inSealed } from '../core/sealed';
import { isYard } from '../core/sectors';
import type { RunWalls } from '../core/shiftWalls';
import { copyRunner, newRunner, type RunnerSave } from '../people/runner';
import type { ReachedEnding } from '../story/book';
import { endingDef, endingTitle } from '../story/endings';
import type { BookId } from '../story/ids';
import { CAUGHT_LINES } from '../story/script/s6';
import { newPeople, snapshotPeople, type PeopleState } from '../people/state';
import { copyStory, newStory, type StorySave } from '../story/state';
import { CHASE_NIGHT } from '../story/todos';
import { overlapsAny, resolveCircle, type BoxSource } from './collision';
import type { PlayerState } from './player';
import type { CreditsView } from '../story/credits';

// A run's turning points: dawns, catches, sleep, the end. runFlow decides what each one does and Game carries the
// actions out in order (rulings R4, R20). Nothing here touches the clock, the scene, the DOM or storage.

/**
 * The caption on the fade after a catch: a rollback to this morning (beta spec §7.1). The script's first line of the
 * Humanity-0 pool (S6.3 b); stage 02 picks from the pool by Humanity.
 */
export const DEATH_CAPTION = CAUGHT_LINES.b[0];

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
  /** The ending the reload comes after, and whether it was the first time (its caption on the fade, its card). */
  ending: ReachedEnding | null;
  /** The special credits (beta stage 13, story/runCredits): after a Reinstall ending, rolled before its card. */
  credits?: CreditsView;
}

/**
 * The reload a death hands on (main's onDeath), from whether storage took the death's save (deathSave's `stored`); after
 * a Reinstall ending, its special credits (main's onRestart).
 */
export function deathReload(stored: boolean, marks: Stroke[], saveWarned: boolean, ending: ReachedEnding | null, credits: CreditsView | null = null): DeathReload {
  return { marks, saveWarned, deathRefused: !stored, ending, ...(credits ? { credits } : {}) };
}

/** On the black after a catch on the chase's night: what helps on the next try, a new one each time; after them DEATH_CAPTION. */
export const CHASE_TIPS = [
  'Caught. A Husk screams before it runs. That is your head start.',
  'Caught. The next Husk will stare at you for longer. Turn and run as soon as it stops.',
  'Caught. Stay close to the gate. One Husk seeing you is enough.',
] as const;
/** The tip after the night's `n`th catch. */
export const chaseTip = (n: number): string => CHASE_TIPS[Math.max(1, n) - 1] ?? DEATH_CAPTION;
/** On the black after a sleeper's catch, and after one on a night a name can be called. */
export const NAMES_KEPT = 'You keep the names you learned.';
/** The tip after the `n`th catch of night `day`: the chase's, or that the names are kept (story/lostName). */
export const eveningTip = (day: number, n: number): string => (day === CHASE_NIGHT ? chaseTip(n) : NAMES_KEPT);
/** Seconds more that black holds, so the tip can be read. */
export const TIP_HOLD = 2.4;

/** The fade's caption for a reload: the ending's title when it came after one, else DEATH_CAPTION, or the tip when the catch, the night's `dusk`th, went back to the evening of `day`. */
export function reloadCaption(reload: DeathReload | null | undefined, dusk = 0, day: number = CHASE_NIGHT): string {
  return reload?.ending ? endingTitle(reload.ending.id) : dusk ? eveningTip(day, dusk) : DEATH_CAPTION;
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
  /** The fade after the story reached ending `id` (its `ending` cue, Game.reachEnding) is black. */
  | { kind: 'story'; id: BookId };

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
  /** Ending `id` is reached: the book records it and the card shows it (spec 10.1). */
  | { kind: 'ending'; id: BookId }
  /**
   * Back to day 1 (beta spec §12): the session starts the run again on day 1 at 12:00, same seed, with what day 1
   * carries (game/carry DAY1_CARRY). Nothing follows it.
   */
  | { kind: 'day1' }
  /**
   * Reinstall (beta spec §12): the session starts a new test on a new seed, with nothing of the run (game/carry
   * reinstallSave); only what the browser keeps stays (the endings book, core/keep). Nothing follows it.
   */
  | { kind: 'reinstall' };

/** What `e` does to the run, in the order Game carries it out. Nothing follows a `reload`, a `day1` or a `reinstall`. */
export function runFlow(e: FlowEvent, s: FlowState): FlowAction[] {
  switch (e.kind) {
    case 'dawn':
      return dawn(e.cycle, s.status, s.playerCell >= 0 && !isYard(s.playerCell) && !s.caughtTonight);
    case 'vaultClosed':
      return s.playerCell === e.vaultCell && !e.god ? [{ kind: 'catch' }] : [];
    case 'caught':
      return [{ kind: 'countCaught' }, { kind: 'reload' }]; // no ending: a rollback to this morning (beta spec §7.1), or the chase's evening
    case 'sleep':
      return [{ kind: 'wake', cycle: e.night }, ...dawn(e.night, s.status, false)];
    case 'story':
      return endingActions(e.id); // no countCaught: only a catch counts one
  }
}

/**
 * Whether the death a reload comes after counts a catch (deathSave's `counted`): a reload with no ending is a catch; an
 * ending the story reached is no death, and counts none.
 */
export function countsCatch(ending: ReachedEnding | null): boolean {
  return ending === null;
}

/** Every dawn the same way: a night outside counts and the fields grow, then the autosave (the run has no last dawn). */
function dawn(cycle: number, status: RunState['status'], nightOutside: boolean): FlowAction[] {
  return [{ kind: 'dawn', cycle, nightOutside }, shouldAutosave(cycle, status) ? { kind: 'save', cycle } : { kind: 'clearSave' }];
}

/**
 * What reaching ending `id` does to the run (beta spec §12, "After"): the book records it, then under its card the run
 * goes on as the ending says: a Rollback reloads this morning's dawn save (the 'ordinary' reload, as a catch does), Back
 * to day 1 restarts the run on day 1, a Reinstall starts a new test.
 */
export function endingActions(id: BookId): FlowAction[] {
  const after = endingDef(id).after;
  return [{ kind: 'ending', id }, after === 'rollback' ? { kind: 'reload' } : { kind: after }];
}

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

/** Seconds of dusk left when the chase's evening is played a third time: enough to walk to the north gate. */
export const DUSK_AGAIN = 20;

/**
 * Continue resumes at the dawn of the saved cycle; cycle 0, the New Game's save, at the afternoon of day 1
 * (CONFIG.FIRST_DAY_START). A save with `resume` 'dusk' (the chase's evening: game/carry eveningSave; an old final run's)
 * resumes at the dusk of day `cycle`; with two `catches` or more on that night (game/carry catchesOn) at its last
 * DUSK_AGAIN seconds. (Blind round 6: "the third time the same evening" was the messer's lowest point.)
 */
export function continueTime(cycle: number, resume?: 'dusk', catches = 0): TimePoint {
  if (resume === 'dusk') return { day: cycle, phase: 'dusk', t: catches < 2 ? 0 : CONFIG.DUSK - DUSK_AGAIN };
  return cycle === 0 ? { day: 1, phase: 'day', t: CONFIG.FIRST_DAY_START } : { day: cycle, phase: 'dawn', t: 0 };
}

/** Script pages 1 and 2 (your v0.1 and v0.2 backgrounds) are in your pocket from the start (beta spec §10.5, S14). */
export const POCKET_PAGES = 2;

/**
 * The save a New Game writes to its slot before its first frame (cycle 0): so a death before the first dawn reloads
 * the morning of day 1 on the same seed (Review Focus 2). No spot: it starts in your room (ROOM_WAKE). Its people and its runner block
 * are a new run's; `test` is its test number (core/keep beginTest; beta spec §16), on its story block. Pages 1 and 2 are
 * held (POCKET_PAGES; beta 15a): the terminal needs them, and page 2 names Remy.
 */
export function startSave(seed: number, body?: PlayerBody, test = 0): SaveData {
  const { pages, caught, nightsOutside, coreDoorOpen } = newRun();
  pages.fill(true, 0, POCKET_PAGES);
  const seen = new Array<number>(CELL_COUNT).fill(-1);
  const story = { ...newStory(), test };
  const save: SaveData = { v: 4, seed, cycle: 0, pages, caught, nightsOutside, seen, coreDoorOpen, people: newPeople(), runner: newRunner(), story };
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
 * Whether a player resumed at a dawn in `cell` would be trapped there (M6): inside a vault, whose door is shut at every
 * dawn until its own night, or inside the sealed block while the run (`run`) has its core door shut, as that door
 * answers only from outside. Off the grid is not trapped: continueSpot sends that to the room on its own.
 */
export function trappedAt(world: Pick<Layout, 'vaults' | 'base'>, run: Readonly<RunWalls>, cell: number): boolean {
  if (cell < 0) return false;
  return world.vaults.some((v) => v.cell === cell) || (!run.coreDoorOpen && inSealed(world.base.sealed, cell));
}

/**
 * Where Continue puts the player (M9): wherever they were at that dawn, pushed clear of its walls (`boxes`) once,
 * facing as they were. A save with no spot, a spot still inside something after the push, or one in a cell where they
 * would be trapped (`trapped`, trappedAt: a hand-edited import can name one) starts in your room (ROOM_WAKE, by the
 * bedroll, facing out) as a new run does.
 */
export function continueSpot(pos: SavedSpot | undefined, boxes: BoxSource, trapped: (cell: number) => boolean): SavedSpot {
  const spawn: SavedSpot = { ...ROOM_WAKE };
  if (!pos) return spawn;
  const r = CONFIG.PLAYER.radius;
  const out = resolveCircle(pos.x, pos.z, r, boxes(pos.x, pos.z));
  const cell = worldToCell(out.x, out.z);
  // The push leaves the player touching what it pushed them off, so the check allows a rounding error's overlap.
  if (cell < 0 || trapped(cell) || overlapsAny(out.x, out.z, r - TOUCH, boxes(out.x, out.z))) return spawn;
  return { x: out.x, z: out.z, yaw: pos.yaw };
}
