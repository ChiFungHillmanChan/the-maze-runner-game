import { expect, test } from 'vitest';
import { ENDING_NOS, ENDINGS, endingDef, endingTitle, isEndingNo, KIND_LABELS, opensFrom, type EndingNo } from '../../src/story/endings';

const ONE_TO = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
const numbersWhere = (pick: (e: (typeof ENDINGS)[number]) => boolean): number[] => ENDINGS.filter(pick).map((e) => e.n);

test('numbers 1 to 20 in order', () => {
  expect(ENDINGS.map((e) => e.n)).toEqual(ONE_TO(20));
  expect(ENDING_NOS).toEqual(ONE_TO(20));
});

test('kinds by number', () => {
  expect(numbersWhere((e) => e.kind === 'hard')).toEqual([1, 8, 13, 14, 18]);
  expect(numbersWhere((e) => e.kind === 'standard')).toEqual([2, 4, 12, 16, 17]);
  expect(numbersWhere((e) => e.kind === 'bad')).toEqual([5, 6, 9, 10, 15]);
  expect(numbersWhere((e) => e.kind === 'hidden')).toEqual([3, 7, 11, 19]);
  expect(numbersWhere((e) => e.kind === 'true')).toEqual([20]);
});

test('after by number', () => {
  expect(numbersWhere((e) => e.after === 'exit')).toEqual([1, 2, 3, 4, 8]);
  expect(numbersWhere((e) => e.after === 'final')).toEqual([5, 6, 7, 20]);
  expect(numbersWhere((e) => e.after === 'ordinary')).toEqual(ONE_TO(19).slice(8));
});

test('needs follow the unlock chains', () => {
  const chains: Partial<Record<EndingNo, number[]>> = { 5: [9], 6: [9], 7: [9, 13], 8: [7, 12], 19: [11], 20: ONE_TO(19) };
  for (const e of ENDINGS) expect([...e.needs], `ending ${e.n}`).toEqual(chains[e.n] ?? []);
});

test('needs notes', () => {
  expect(endingDef(5).needsNote).toBe('finding the false name');
  expect(endingDef(6).needsNote).toBe('finding the false name');
  expect(endingDef(8).needsNote).toBe('someone stays at the exit');
  expect(numbersWhere((e) => e.needsNote !== undefined)).toEqual([5, 6, 8]);
});

test('names', () => {
  expect(ENDINGS.map((e) => e.name)).toEqual([
    'All Together', 'Someone Missing', 'Not One Shot', 'Staying Behind', 'Alone', 'The Last Bullet', 'The Heart', 'The Maker',
    'Nobody Remembers You', 'Died in the Maze', 'Your Own Husk', 'Where the Gun Came From', 'Following a Husk Home',
    'The Top of the Wall', 'The Wrong Wall', 'Forgetting', 'The Newcomer', "The Maze's Own", 'The Twenty-First', 'Giving It Back',
  ]);
});

test('opensFrom', () => {
  expect(opensFrom(9)).toEqual([5, 6, 7, 20]);
  expect(opensFrom(11)).toEqual([19, 20]);
  expect(opensFrom(20)).toEqual([]);
});

test('isEndingNo', () => {
  expect(isEndingNo(1)).toBe(true);
  expect(isEndingNo(20)).toBe(true);
  for (const x of [0, 21, 2.5, '3', null]) expect(isEndingNo(x), String(x)).toBe(false);
});

test('endingTitle', () => {
  expect(endingTitle(10)).toBe('Ending 10 · Died in the Maze');
});

test('KIND_LABELS', () => {
  expect(KIND_LABELS).toEqual({ standard: 'Standard', hard: 'Hard', bad: 'Bad', hidden: 'Hidden', true: 'True ending' });
});
