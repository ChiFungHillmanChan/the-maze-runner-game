import type { SaveData } from '../core/save';
import { day1Dev } from '../story/devlog';
import { reinstallDev } from '../story/humanity';
import type { BookId } from '../story/ids';
import type { StorySave } from '../story/state';
import { copyStory } from '../story/state';
import { keepCut } from '../story/huskRun';
import { ROOM_WAKE } from '../core/baseLayout';
import { startSave } from './runFlow';

// What an ending hands on to the run that comes after it (beta spec §12 "After", §7.2; beta stage 01): the save the
// session (main.ts) starts the next run from. Three kinds:
//  - Rollback: this morning's dawn save, the 'ordinary' reload a catch makes, with what the dev remembers carried in.
//    On the chase's night, and one the first name can be called on, a catch goes back to that evening instead (eveningSave).
//  - Back to day 1: the same seed on day 1 at 12:00, with what the dev remembers carried in (DAY1_CARRY).
//  - Reinstall: a new seed and a new test, with nothing of the run (REINSTALL_START may start it otherwise).
// Each sets the next waking's opener (S6.1): the ending its first line answers. What survives every kind (the endings
// book, the names book, the room, the test record, the settings) is the browser's, never a save's: core/keep.

/**
 * The one list of the run's fields that Back to day 1 carries into its new day 1, and a rollback into the dawn it goes
 * back to (§7.2: "a rollback resets the maze, never the dev's log"): the dev's memory of the run. Keys of the save's
 * story block. The test number (the same test), the No Response count (open.idle2/idle3), the climb's kept block
 * (beta stage 05, story/climbSave) and the run's Husks (who was cut this run, and each Husk's catches toward Stand-In:
 * beta stage 06, story/huskRun), the delete tool (beta stage 10, story/deleteTool: a deletion is for good) and the grey
 * zone's worlds seen (beta stage 09, story/greySave). The dev's log and Humanity (derived from the log) ride on the save's
 * own `dev` block, carried beside this list (rollbackSave, day1Save).
 */
export const DAY1_CARRY = ['test', 'idles', 'climbKept', 'husks', 'tool', 'grey'] as const satisfies readonly (keyof StorySave)[];

/**
 * How a Reinstall after ending `id` starts its new run otherwise than a New Game does, by ending: a change made to the
 * new start save before it is handed on. Too Soon (`scare`) starts the next run at Humanity 5 (§12, "Next run starts at
 * Humanity 5"); every other Reinstall starts the dev's memory empty (no `dev` block reads as newDev()).
 */
export const REINSTALL_START: Readonly<Partial<Record<BookId, (save: SaveData) => void>>> = {
  scare: (save) => {
    save.dev = reinstallDev(true); // Too Soon: the next test starts at Humanity 5 (§12)
  },
};

/**
 * `to`'s story with DAY1_CARRY's fields as `from`'s story has them. A save with no story block carries nothing. The
 * people cut this run go on only while `people`, the people block of the save gone to, still has them cut (keepCut:
 * a rollback to before a cut undoes its Husk; beta 15d).
 */
function carried(to: StorySave, from: SaveData, people: SaveData['people']): StorySave {
  const out = copyStory(to);
  if (!from.story) return out;
  const src = copyStory(from.story);
  for (const k of DAY1_CARRY) Object.assign(out, { [k]: src[k] });
  out.husks = keepCut(out.husks, people);
  return out;
}

/**
 * The evening of the chase (story/todos CHASE_NIGHT) or of a night to call the first name (story/lostName), as `live`,
 * the run as it stands at that dusk: what a catch that night goes back to in place of the morning's save, so a chase a
 * player loses costs them the walk out and not the day's work again. You are in your room, at the dusk's first second.
 */
export function eveningSave(live: SaveData): SaveData {
  return { ...live, pos: { ...ROOM_WAKE }, resume: 'dusk' };
}

/** How many times the player was caught on the night `save` resumes before, in this pass. */
export function catchesOn(save: Pick<SaveData, 'cycle' | 'dev'>): number {
  const d = save.dev;
  return d ? d.log.reduce((n, e) => (e.kind === 'caught' && e.p === d.pass && e.day === save.cycle ? n + e.n : n), 0) : 0;
}

/**
 * A rollback after ending `ending` (null: a catch): `last`, the run's own latest dawn save (what the ordinary reload
 * resumes), with DAY1_CARRY carried from `live`, the run as it stood when the ending came, and the opener set.
 */
export function rollbackSave(last: SaveData, live: SaveData, ending: BookId | null): SaveData {
  const story = carried(last.story ?? startSave(last.seed).story!, live, last.people);
  const dev = live.dev ?? last.dev; // §7.2: a rollback resets the maze, never the dev's log (beta stage 02)
  return { ...last, story: { ...story, opener: ending }, ...(dev ? { dev } : {}) };
}

/**
 * Back to day 1 after ending `ending`: the run's seed and body on day 1 at 12:00 (startSave, cycle 0), DAY1_CARRY
 * carried from `live`, the opener set. No Response counts itself here (`idles`): its next waking says open.idle2 or
 * open.idle3.
 */
export function day1Save(live: SaveData, ending: BookId): SaveData {
  const next = startSave(live.seed, live.body);
  const story = carried(next.story!, live, next.people);
  delete story.husks.called; // beta 15e: a new day 1 has nobody following you
  if (ending === 'idle') story.idles = Math.min(99, story.idles + 1);
  // The dev's log goes on into a new pass of the same test: what it saw stays, tonight's notes do not (story/devlog).
  return { ...next, story: { ...story, opener: ending }, ...(live.dev ? { dev: day1Dev(live.dev) } : {}) };
}

/**
 * A Reinstall after ending `ending`: a new run on `seed` (a new one, main.ts's), the player's `body` kept (a setting
 * of theirs, not the run's), as test `test` (core/keep beginTest), with nothing of the old run but the opener, and
 * REINSTALL_START's change for the ending, if any. `start` is REINSTALL_START unless a test gives its own.
 */
export function reinstallSave(
  seed: number, body: SaveData['body'], test: number, ending: BookId, start: Readonly<Partial<Record<BookId, (save: SaveData) => void>>> = REINSTALL_START,
): SaveData {
  const next = startSave(seed, body, test);
  next.story = { ...next.story!, opener: ending };
  start[ending]?.(next);
  return next;
}
