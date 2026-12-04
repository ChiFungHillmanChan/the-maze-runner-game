import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import * as rules from '../../src/core/rules';
import { codeMatches, exitUnlocked, newRun, vaultOpensOn } from '../../src/core/rules';

test('a catch no longer loses a day: it reloads the last dawn save (runFlow), so the day rule is gone', () => {
  expect('wakeCycleAfterCaught' in rules).toBe(false);
});

test('no week and no overtime: the rules that ended it are gone', () => {
  expect('isOvertime' in rules).toBe(false);
  expect('caughtEndsRun' in rules).toBe(false);
  expect('DAYS' in CONFIG).toBe(false);
});

test('no Husk count per night: every burrow has its Husk out every night', () => {
  expect('husksOnNight' in rules).toBe(false);
  expect('HUSKS_PER_NIGHT' in CONFIG).toBe(false);
});

test('vault rota', () => {
  expect(CONFIG.VAULT_PERIODS).toEqual([2, 2]); // both on nights 2, 4 and 6 (beta spec §3.2)
  const second = { period: 2 }, third = { period: 3 };
  expect([2, 4, 40].map((n) => vaultOpensOn(second, n))).toEqual([true, true, true]);
  expect([1, 3].map((n) => vaultOpensOn(second, n))).toEqual([false, false]);
  expect([3, 6, 39].map((n) => vaultOpensOn(third, n))).toEqual([true, true, true]);
  expect([1, 2, 4, 40].map((n) => vaultOpensOn(third, n))).toEqual([false, false, false, false]);
});

test('exit needs all six pages', () => {
  expect(exitUnlocked([true, true, true, true, true, false])).toBe(false);
  expect(exitUnlocked(Array(6).fill(true))).toBe(true);
  expect(exitUnlocked([])).toBe(false);
});

test('code match is exact and ordered', () => {
  expect(codeMatches([1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6])).toBe(true);
  expect(codeMatches([1, 2, 3, 4, 5, 6], [2, 1, 3, 4, 5, 6])).toBe(false);
  expect(codeMatches([1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5])).toBe(false);
  expect(codeMatches([1, 2, 3], [1, 2, 3, 4])).toBe(false);
});

test('newRun starts fresh each time', () => {
  const a = newRun();
  expect(a).toEqual({ pages: [false, false, false, false, false, false], caught: 0, nightsOutside: 0, status: 'playing', coreDoorOpen: false });
  a.pages[0] = true;
  expect(newRun().pages[0]).toBe(false);
});
