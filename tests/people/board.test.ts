import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { buildLayout } from '../../src/core/layout';
import { nightView, nextNight, vaultNights } from '../../src/core/schedule';
import { locksOfNight } from '../../src/core/timeline';
import { boardView } from '../../src/people/board';
import { movedLastNight, rotaFor } from '../../src/people/rota';

const W = buildLayout(2);
const tp = (day: number, phase: TimePoint['phase'] = 'day'): TimePoint => ({ day, phase, t: 1 });
const rotaOn = (day: number) => rotaFor(W.seed, day, movedLastNight(W, day), 'none', () => true);

test("with no forecast the board shows only the coming night and what's locked now", () => {
  const day = 6;
  const board = boardView(W, tp(day), rotaOn(day), 0, null);
  expect(board.forecast).toEqual([]);
  expect(board.next).toEqual(nightView(W, day));
  expect(board.lockedNow).toEqual(locksOfNight(W, day - 1));
  expect(board.vaults).toEqual(vaultNights(W, day, 2));
  // Nothing of the nights beyond the coming one is on the board but these six fields.
  expect(Object.keys(board).sort()).toEqual(['charted', 'forecast', 'lockedNow', 'next', 'rota', 'vaults']);
  // At night the coming night is the next one, and what stands is this night's locks.
  const late = boardView(W, tp(day, 'night'), rotaOn(day), 0, null);
  expect(late.next.night).toBe(day + 1);
  expect(late.lockedNow).toEqual(locksOfNight(W, day));
});

test('a forecast of 3 adds the three nights after the coming one, in order', () => {
  const forecastNights = CONFIG.MAP.forecast.pell;
  expect(forecastNights).toBe(3);
  for (const phase of ['day', 'night'] as const) {
    const board = boardView(W, tp(8, phase), rotaOn(8), forecastNights, null);
    const first = nextNight(tp(8, phase));
    expect(board.next.night).toBe(first);
    expect(board.forecast.map((v) => v.night)).toEqual([first + 1, first + 2, first + 3]);
    expect(board.forecast).toEqual([1, 2, 3].map((i) => nightView(W, first + i)));
  }
});

test("the board's runners are the day's rota, with its unrun zones", () => {
  const day = 9;
  const rota = rotaFor(W.seed, day, movedLastNight(W, day), 'runs', (id) => id !== 'ivo');
  const board = boardView(W, tp(day), rota, 0, null);
  expect(board.rota).toBe(rota);
  expect(board.rota.unrun).toEqual(rota.unrun);
  expect(rota.unrun.length).toBeGreaterThan(0);
  // The charted zones go through as given.
  const charted = { day: day - 1, zones: [0, 2, 3] };
  expect(boardView(W, tp(day), rota, 0, charted).charted).toBe(charted);
});

test("day 1's board has nothing locked now", () => {
  const board = boardView(W, tp(1), rotaOn(1), 3, null);
  expect(board.lockedNow).toEqual([]);
  expect(board.next.night).toBe(1);
  expect(board.next.unlocks).toEqual([]);
});
