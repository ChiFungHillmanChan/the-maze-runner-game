import { expect, test } from 'vitest';
import { caughtEndsRun, codeMatches, exitUnlocked, husksOnNight, isOvertime, newRun, vaultOpensOn, wakeCycleAfterCaught } from '../../src/core/rules';

test('caught loses a day', () => {
  expect(wakeCycleAfterCaught(3)).toBe(4);
  expect([6, 7, 8, 40].map(caughtEndsRun)).toEqual([false, false, true, true]);
});

test('overtime starts after the last day', () => {
  expect([1, 7, 8, 40].map(isOvertime)).toEqual([false, false, true, true]);
});

test('in overtime every night has the most Husks, and every vault opens', () => {
  expect([1, 7, 8, 50].map(husksOnNight)).toEqual([2, 6, 6, 6]);
  expect(vaultOpensOn([2, 4, 6], 6)).toBe(true);
  expect(vaultOpensOn([2, 4, 6], 7)).toBe(false);
  expect(vaultOpensOn([2, 4, 6], 8)).toBe(true);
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
