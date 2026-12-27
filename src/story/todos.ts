import type { NpcId } from '../people/cast';
import { LUNCH_START, absOf, todayEvents, type DevSave } from './devlog';
import { humanityOf } from './humanity';
import { NOTES } from './script/s8';
import { TODO_EXTRA, TODO_LINES } from './script/s18';

// The TODOs (beta spec §5.1, S18): each day's lines on the board's Today tab, the two extra lines the rules add, and
// what the card shows: a line is done once the run logged a `todo` with its id that day (game/todoWatch), and ticked in
// the dev's pen from the next day's lunch. Once the dev knows you are human, the Today tab is their handwritten note
// instead (S8.3) and nothing on it is required. Pure.

/** The days with TODOs: the test's seven. */
export const TODO_DAYS = 7;

/** How long the centre test runs from the 21:00 build, in clock seconds. */
export const CENTRE_HOLD_SECONDS = 8;

export type TodoDay = 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** A line of the seven days (DAY_TODOS), or one of the two extras. */
export type TodoId = `todo.${TodoDay}.${'a' | 'b'}` | 'todo.getup' | 'todo.check';

/** Idles (No Response's restarts) after which "Get up." is on the board, as P7 puts it there. */
export const GETUP_IDLES = 3;

export interface TodoLine {
  id: TodoId;
  text: string;
  done: boolean;
  /** Done, and the dev has ticked it: from the next day's lunch. */
  ticked: boolean;
  /** Live progress is independent of the developer’s next-lunch pen mark. */
  progress?: string;
  hint?: string;
  expired?: boolean;
}

export interface TodoCard {
  day: number;
  lines: TodoLine[];
}

const isTodoDay = (day: number): day is TodoDay => Number.isInteger(day) && day >= 1 && day <= TODO_DAYS;

/**
 * Which TODOs each day has. An id keeps the number it was first written under (its words, its prompts and old saves go by
 * it): since 2026-12-26 the Husk chase is night 2's and the centre test day 3's.
 */
const DAY_TODOS: Readonly<Record<TodoDay, readonly TodoId[]>> = {
  1: ['todo.1.a', 'todo.1.b'],
  2: ['todo.2.a', 'todo.3.a'],
  3: ['todo.2.b'],
  4: ['todo.4.a'],
  5: ['todo.5.a'],
  6: ['todo.6.a'],
  7: ['todo.7.a'],
};

/** Day `day`'s own TODO ids, in order (none past day 7). */
export const dayTodos = (day: number): readonly TodoId[] => (isTodoDay(day) ? DAY_TODOS[day] : []);

/** Whom day 1's list says hello to: the place, the maze, and who hears the walls move. */
export const HELLOS: readonly NpcId[] = ['rook', 'kit', 'dace'];

/** The nights the chase and the centre test are on, and the day of the last walk. */
export const CHASE_NIGHT = 2;
export const CENTRE_NIGHT = 3;
export const DOOR_DAY = 7;

/** What a TODO line says. */
export function todoText(id: TodoId): string {
  if (id === 'todo.getup') return TODO_EXTRA.getup;
  if (id === 'todo.check') return TODO_EXTRA.check;
  const [, day, part] = id.split('.');
  return TODO_LINES[Number(day) as TodoDay][part === 'a' ? 0 : 1];
}

/**
 * Whether this pass played day 2 in the old order (a save from before 2026-12-26): the centre test that night, the chase
 * on night 3.
 */
const oldOrder = (d: DevSave): boolean => todayEvents(d, 2).some((e) => (e.kind === 'todo' || e.kind === 'ignored') && e.subject === 'todo.2.b');

/** Whether `id` was done on `day` (this pass). In the old order's saves the centre test counts on either night, and night 2's chase, never asked for, as done. */
export function doneOn(d: DevSave, id: TodoId, day: number): boolean {
  if (todayEvents(d, day).some((e) => e.kind === 'todo' && e.subject === id)) return true;
  if (!((id === 'todo.2.b' && day === CENTRE_NIGHT) || (id === 'todo.3.a' && day === CHASE_NIGHT)) || !oldOrder(d)) return false;
  return id === 'todo.3.a' || todayEvents(d, 2).some((e) => e.kind === 'todo' && e.subject === id);
}

/** Whether every one of `day`'s own TODOs was done that day. */
export const dayDone = (d: DevSave, day: number): boolean => dayTodos(day).every((id) => doneOn(d, id, day));

/** Whether `id` was ever done this pass, on a day before `before`. */
function doneBefore(d: DevSave, id: TodoId, before: number): boolean {
  return d.log.some((e) => e.p === d.pass && e.kind === 'todo' && e.subject === id && e.day < before);
}

/** The first day of this pass whose build printed P7's "Get up." (0: never). */
function getupNoted(d: DevSave): number {
  const n = d.notes.find((note) => note.lines.some((l) => l.rule === 'P7'));
  return n ? n.day : 0;
}

/**
 * The extra lines on day `day`: "Get up." every day after P7 first added it, or once No Response has restarted the day
 * GETUP_IDLES times; the fault check from the day Humanity first passed 4 until it is done.
 */
export function extraTodos(d: DevSave, day: number, idles = 0): TodoId[] {
  const out: TodoId[] = [];
  const getup = getupNoted(d);
  if ((getup > 0 && day > getup) || idles >= GETUP_IDLES) out.push('todo.getup');
  const o = humanityOf(d).reached.o;
  if (o > 0 && day >= o && !doneBefore(d, 'todo.check', day)) out.push('todo.check');
  return out;
}

/** Every line on day `day`'s card: its own, then the extras. */
export function todosOn(d: DevSave, day: number, idles = 0): TodoId[] {
  return [...dayTodos(day), ...extraTodos(d, day, idles)];
}

/** Whether a line done on `day` is ticked at `now` (absOf seconds): from the next day's lunch. */
export function tickedAt(day: number, now: number): boolean {
  return now >= absOf(day + 1, LUNCH_START);
}

/** A single day's card, before the live counters are added. */
export function todoCard(d: DevSave, day: number, now: number, idles = 0): TodoCard {
  const lines = todosOn(d, day, idles).map((id): TodoLine => {
    const done = doneOn(d, id, day);
    return { id, text: todoText(id), done, ticked: done && tickedAt(day, now) };
  });
  return { day, lines };
}

/** The cards the Today tab pins up at `now` on `today`: today's on top, then up to two days before it. */
export function todayCards(d: DevSave, today: number, now: number, idles = 0): TodoCard[] {
  const cards: TodoCard[] = [];
  for (let day = today; day >= Math.max(1, today - 2); day--) {
    const card = todoCard(d, day, now, day === today ? idles : 0);
    if (card.lines.length > 0) cards.push(card);
  }
  return cards;
}

/** The dev's handwritten note on the Today tab once they know (S8.3): the first day's, then each day's; null before. */
export function devNote(d: DevSave, today: number): string | null {
  const h = humanityOf(d);
  if (!h.knows) return null;
  if (h.knowsDay === today) return NOTES.first;
  return isTodoDay(today) && today >= 2 ? NOTES[today as Exclude<TodoDay, 1>] : null;
}

/** The first line of today's card that is not done: what Rook reads out (S9 rook.todo); null with none. */
export function nextTodo(d: DevSave, today: number, idles = 0): string | null {
  const id = todosOn(d, today, idles).find((t) => !doneOn(d, t, today));
  return id === undefined ? null : todoText(id);
}

/**
 * The chase night with its test not done: the card says be seen and run, so nothing else asks the player to stay near a
 * Husk (the hint to call its name: `two orders at once`, blind play, 2026-12-27).
 */
export const chaseAsked = (d: DevSave, tp: { readonly day: number; readonly phase: string }): boolean =>
  tp.day === CHASE_NIGHT && tp.phase === 'night' && !doneOn(d, 'todo.3.a', tp.day);
