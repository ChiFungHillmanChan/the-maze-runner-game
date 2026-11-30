import { expect, test } from 'vitest';
import { CHAPTERS, chapterLabel, chapterPickOpen } from '../../src/story/chapters';

// The four chapters New Game can start in, and when the pick opens: after a first final ending.

test('CHAPTERS: four, each with its name, start day and line', () => {
  expect(CHAPTERS.map(({ n, name, startDay, line }) => [n, name, startDay, line])).toEqual([
    [1, 'Waking', 1, 'From the first day in the maze.'],
    [2, 'Remembering', 8, 'You have passed the trial and carry a map.'],
    [3, 'The exit', 20, "Ivo is home, and the walls' moves are known."],
    [4, 'The bullets', 40, 'The way out is found. Now leave.'],
  ]);
  expect(chapterLabel(3)).toBe('Chapter 3 · The exit');
});

test('chapterPickOpen: only once the book holds an exit or final ending', () => {
  const at = { firstDay: 30, times: 1 };
  expect(chapterPickOpen({})).toBe(false);
  expect(chapterPickOpen({ 10: at })).toBe(false);
  expect(chapterPickOpen({ 1: at })).toBe(true); // exit
  expect(chapterPickOpen({ 5: at })).toBe(true); // final
  expect(chapterPickOpen({ 10: at, 20: at })).toBe(true);
});
