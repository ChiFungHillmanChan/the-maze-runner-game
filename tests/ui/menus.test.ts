import { expect, test } from 'vitest';
import { endStats, endTitle } from '../../src/ui/menus';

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
