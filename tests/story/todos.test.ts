import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { LUNCH_START, absOf, appendEntry, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { recordBuild } from '../../src/story/patches';
import { NOTES } from '../../src/story/script/s8';
import { TODO_EXTRA, TODO_LINES } from '../../src/story/script/s18';
import { GETUP_IDLES, chaseAsked, dayTodos, devNote, doneOn, extraTodos, nextTodo, tickedAt, todayCards, todoText, todosOn } from '../../src/story/todos';

// Beta stage 04 (cast), task 7: the TODO lines, the extras, the ticks and the dev's note (beta spec §5.1, S8.3).

const day = (d: number, t = 100): TimePoint => ({ day: d, phase: 'day', t });
const log = (d: DevSave, tp: TimePoint, k: LogKind, subject?: string): void => void appendEntry(d, entryAt(d, tp, k, subject));

describe("each day's lines", () => {
  test('days 1 and 2 have two, days 3 to 7 one, none after; each says the script\'s words', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((n) => dayTodos(n).length)).toEqual([2, 2, 1, 1, 1, 1, 1, 0]);
    expect(dayTodos(1)).toEqual(['todo.1.a', 'todo.1.b']);
    expect(todoText('todo.1.b')).toBe(TODO_LINES[1][1]);
    expect(todoText('todo.6.a')).toBe('Cut one character on the roster. (testing the remove feature)');
    expect(todoText('todo.getup')).toBe(TODO_EXTRA.getup);
  });

  test('the chase is asked for on its night alone, until it is done', () => {
    const d = newDev();
    log(d, day(2, 50), 'todo', 'todo.2.a');
    const at = (n: number, phase: TimePoint['phase']) => chaseAsked(d, { day: n, phase, t: 100 });
    expect([at(2, 'day'), at(2, 'dusk'), at(2, 'night'), at(3, 'night')]).toEqual([false, false, true, false]);
    log(d, { day: 2, phase: 'night', t: 200 }, 'todo', 'todo.3.a');
    expect(at(2, 'night')).toBe(false);
  });

  test('done: a todo logged with its id that day; ticked from the next lunch', () => {
    const d = newDev();
    log(d, day(1, 50), 'todo', 'todo.1.a');
    expect(doneOn(d, 'todo.1.a', 1)).toBe(true);
    expect(doneOn(d, 'todo.1.a', 2)).toBe(false);
    expect(tickedAt(1, absOf(2, LUNCH_START) - 1)).toBe(false);
    expect(tickedAt(1, absOf(2, LUNCH_START))).toBe(true);
  });

  test("the Today tab: today's card on top, then two before it; ticks only once the next lunch has come", () => {
    const d = newDev();
    log(d, day(2, 50), 'todo', 'todo.3.a');
    log(d, day(3, 50), 'todo', 'todo.2.b');
    const cards = todayCards(d, 4, absOf(4, 0));
    expect(cards.map((c) => c.day)).toEqual([4, 3, 2]);
    expect(cards[1].lines).toEqual([{ id: 'todo.2.b', text: TODO_LINES[2][1], done: true, ticked: false }]); // before day 4's lunch
    expect(cards[2].lines[1]).toMatchObject({ id: 'todo.3.a', done: true, ticked: true });
    expect(todayCards(d, 4, absOf(4, LUNCH_START))[1].lines[0].ticked).toBe(true);
    expect(todayCards(d, 9, absOf(9, 0)).map((c) => c.day)).toEqual([7]); // past the test: only day 7's, still up
    expect(todayCards(d, 10, absOf(10, 0))).toEqual([]);
  });

  test("Rook reads out the first line not done", () => {
    const d = newDev();
    expect(nextTodo(d, 1)).toBe(TODO_LINES[1][0]);
    log(d, day(1), 'todo', 'todo.1.a');
    expect(nextTodo(d, 1)).toBe(TODO_LINES[1][1]);
    log(d, day(1), 'todo', 'todo.1.b');
    expect(nextTodo(d, 1)).toBeNull();
  });
});

describe('the extras', () => {
  test('"Get up." from the day after P7 first printed it, or after the third No Response', () => {
    const d = newDev();
    expect(extraTodos(d, 3)).toEqual([]);
    recordBuild(d, { day: 3, build: 1, lines: [{ id: 'patch.getup', text: 'ADDED    TODO: Get up.', mine: true, rule: 'P7' }] }, []);
    expect(extraTodos(d, 3)).toEqual([]);
    expect(extraTodos(d, 4)).toEqual(['todo.getup']);
    expect(extraTodos(newDev(), 1, GETUP_IDLES)).toEqual(['todo.getup']);
    expect(todosOn(newDev(), 1, GETUP_IDLES)).toEqual(['todo.1.a', 'todo.1.b', 'todo.getup']);
  });

  test('the fault check from the day Humanity first passed 4, until done', () => {
    const d = newDev();
    log(d, day(1, 10), 'callright', 'husk1');
    log(d, day(1, 20), 'callright', 'husk2'); // 4
    log(d, day(2, 10), 'callright', 'husk3'); // 6: Odd bot from day 2
    expect(extraTodos(d, 1)).toEqual([]);
    expect(extraTodos(d, 2)).toEqual(['todo.check']);
    log(d, day(2, 400), 'todo', 'todo.check');
    expect(extraTodos(d, 2)).toEqual(['todo.check']); // done today: still on today's card, ticked tomorrow
    expect(extraTodos(d, 3)).toEqual([]);
  });
});

describe("the dev's note", () => {
  test('none until they know; the first day they know, the first note; then each day\'s; none past day 7', () => {
    const d = newDev();
    for (let i = 0; i < 4; i++) log(d, day(1, 10 + i), 'callright', `husk${i}`); // 8
    expect(devNote(d, 1)).toBeNull();
    for (let i = 4; i < 8; i++) log(d, day(3, 10 + i), 'callright', `husk${i}`); // 16: Knows on day 3
    expect(devNote(d, 3)).toBe(NOTES.first);
    expect(devNote(d, 4)).toBe(NOTES[4]);
    expect(devNote(d, 7)).toBe(NOTES[7]);
    expect(devNote(d, 8)).toBeNull();
  });
});
