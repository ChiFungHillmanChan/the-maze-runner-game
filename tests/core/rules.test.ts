import { expect, test } from 'vitest';
import { caughtEndsRun, codeMatches, exitUnlocked, newRun, wakeCycleAfterCaught } from '../../src/core/rules';

test('caught loses a day', () => {
  expect(wakeCycleAfterCaught(3)).toBe(4);
  expect(caughtEndsRun(5)).toBe(false);
  expect(caughtEndsRun(6)).toBe(true);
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
  expect(a).toEqual({ pages: [false, false, false, false, false, false], caught: 0, nightsOutside: 0, status: 'playing' });
  a.pages[0] = true;
  expect(newRun().pages[0]).toBe(false);
});
