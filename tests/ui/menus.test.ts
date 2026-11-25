import { expect, test } from 'vitest';
import { ConfirmGate, NEW_GAME_CONFIRM, QUIT_CONFIRM, endStats, endTitle } from '../../src/ui/menus';

const summary = { won: true, day: 4, pages: 6, nightsOutside: 2, caught: 1, seed: 7 };

test('the end screen: "Escaped on day N" or "The maze kept you.", then the run in three lines', () => {
  expect(endTitle(summary)).toBe('Escaped on day 4');
  expect(endTitle({ ...summary, won: false })).toBe('The maze kept you.');
  expect(endStats({ ...summary, won: false, pages: 3 })).toEqual([
    ['Pages found', '3 / 6'],
    ['Nights survived outside', '2'],
    ['Times caught', '1'],
  ]);
});

test('M8: the wording of the two in-page confirms', () => {
  expect(QUIT_CONFIRM).toBe('Quit to title? Progress since dawn is lost.');
  expect(NEW_GAME_CONFIRM).toBe('Start over? Your saved run will be replaced.');
});

test('M8: a confirm holds the action until Yes, drops it on Cancel, and lets it straight through when not needed', () => {
  const shown: boolean[] = [];
  const gate = new ConfirmGate((asking) => shown.push(asking));
  let ran = 0;
  gate.ask(() => ran++);
  expect([ran, gate.asking, shown]).toEqual([0, true, [true]]);
  gate.yes();
  expect([ran, gate.asking, shown]).toEqual([1, false, [true, false]]);
  gate.yes(); // nothing pending any more
  expect(ran).toBe(1);
  gate.ask(() => ran++);
  gate.no();
  expect([ran, gate.asking]).toEqual([1, false]);
  gate.ask(() => ran++, false); // e.g. New Game with no save to lose
  expect([ran, gate.asking]).toEqual([2, false]);
  gate.ask(() => ran++);
  gate.no(); // a layer hidden mid-question forgets it
  gate.no();
  expect(shown.at(-1)).toBe(false);
  expect(ran).toBe(2);
});
