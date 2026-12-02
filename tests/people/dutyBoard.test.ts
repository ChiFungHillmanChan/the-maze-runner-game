import { expect, test } from 'vitest';
import { BASE_PROPS, toWorld } from '../../src/core/baseLayout';
import { npcDef } from '../../src/people/cast';
import { DUTY_BOARD_FACE, RUNNER_BOARD, STANDING_NOTICES, dutyBoardWords, noticeLine } from '../../src/people/dutyBoard';
import { BOARD_DUTIES } from '../../src/people/duties';

// The duty board's words, worded once: the board, its toast and the reading panel all read them from here.

test("today's notice: the day, then what the board says", () => {
  expect(dutyBoardWords(7, 'farmer', false).notice).toEqual(['Day 7.', 'Today: Farming with Bram.']);
  expect(dutyBoardWords(3, null, false).notice).toEqual(['Day 3.', 'No duty today.']);
  expect(dutyBoardWords(9, null, true).notice).toEqual(['Day 9.', 'Wayfinders run. Your zone is on the Chart House board.']);
});

test("the duty list names each duty and who leads it, in the board's order", () => {
  const list = ['Farming: Bram', 'Woodcutting: Bram', 'Cooking: Tamsin', 'Healing: Juno', 'Building: Ewan', 'Herding: Fen'];
  for (const day of [1, 2, 30]) {
    for (const duty of [null, ...BOARD_DUTIES]) {
      for (const runner of [false, true]) expect(dutyBoardWords(day, duty, runner).duties).toEqual(list);
    }
  }
});

test('the standing notices: short, signed by people of the cast', () => {
  expect(STANDING_NOTICES.length).toBeGreaterThanOrEqual(2);
  expect(STANDING_NOTICES.length).toBeLessThanOrEqual(3);
  const standing = dutyBoardWords(1, 'farmer', false).standing;
  STANDING_NOTICES.forEach((n, i) => {
    const words = [...n.lines, npcDef(n.by).name].join(' ').match(/[A-Za-z']+/g) ?? [];
    expect(words.length).toBeLessThanOrEqual(12);
    expect(() => npcDef(n.by)).not.toThrow();
    expect(standing[i]).toEqual([...n.lines, '— ' + npcDef(n.by).name]);
  });
});

test('the toast reads as it did', () => {
  expect(noticeLine('farmer', false)).toBe('Today: Farming with Bram.');
  expect(noticeLine('cook', true)).toBe(RUNNER_BOARD);
});

test("E answers at the board's face", () => {
  const board = BASE_PROPS.find((p) => p.id === 'dutyBoard')!;
  expect(DUTY_BOARD_FACE).toEqual(toWorld(board, 0, 0.15));
});
