import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { N, cellIdx } from '../../src/core/grid';
import { dawnCrossed, runFlow, type FlowState } from '../../src/game/runFlow';

const YARD_CENTRE = cellIdx((N - 1) / 2, (N - 1) / 2);
const OUTSIDE = cellIdx(2, 2);
const state = (o: Partial<FlowState> = {}): FlowState => ({ status: 'playing', playerCell: OUTSIDE, caughtTonight: false, ...o });
const night = (day: number, t = 140): TimePoint => ({ day, phase: 'night', t });

describe('dawn', () => {
  test('after a night outside the Yard: it counts, and the run saves at this cycle', () => {
    expect(runFlow({ kind: 'dawn', cycle: 3 }, state())).toEqual([{ kind: 'dawn', nightOutside: true }, { kind: 'save', cycle: 3 }]);
  });

  test('after a night in the Yard, off the grid, or caught tonight: it does not count', () => {
    for (const s of [state({ playerCell: YARD_CENTRE }), state({ playerCell: -1 }), state({ caughtTonight: true })]) {
      expect(runFlow({ kind: 'dawn', cycle: 2 }, s)).toEqual([{ kind: 'dawn', nightOutside: false }, { kind: 'save', cycle: 2 }]);
    }
  });

  test('the last dawn clears the save instead: it always ends in the loss', () => {
    expect(runFlow({ kind: 'dawn', cycle: CONFIG.DAYS }, state())).toEqual([{ kind: 'dawn', nightOutside: true }, { kind: 'clearSave' }]);
  });

  test('a dawn after the run is over never saves', () => {
    expect(runFlow({ kind: 'dawn', cycle: 2 }, state({ status: 'won' })).at(-1)).toEqual({ kind: 'clearSave' });
  });
});

describe('caught', () => {
  test('on night 3: a day lost, waking at the dawn of cycle 4 in the Yard, saved there, and the night never counts', () => {
    expect(runFlow({ kind: 'caught', night: 3 }, state())).toEqual([
      { kind: 'countCaught' },
      { kind: 'wake', cycle: 4, toYard: true },
      { kind: 'dawn', nightOutside: false },
      { kind: 'save', cycle: 4 },
    ]);
  });

  test('on night 6: losing the day runs past the last one, so the run ends lost and the save goes', () => {
    expect(runFlow({ kind: 'caught', night: 6 }, state())).toEqual([{ kind: 'countCaught' }, { kind: 'clearSave' }, { kind: 'end', won: false }]);
    expect(runFlow({ kind: 'caught', night: 7 }, state()).at(-1)).toEqual({ kind: 'end', won: false });
  });
});

describe('sealed', () => {
  test('a vault shutting with the player inside starts a catch; outside it, or in god mode, nothing happens', () => {
    const vaultCell = cellIdx(1, 1);
    expect(runFlow({ kind: 'vaultClosed', vaultCell, god: false }, state({ playerCell: vaultCell }))).toEqual([{ kind: 'catch' }]);
    expect(runFlow({ kind: 'vaultClosed', vaultCell, god: false }, state({ playerCell: cellIdx(1, 2) }))).toEqual([]);
    expect(runFlow({ kind: 'vaultClosed', vaultCell, god: true }, state({ playerCell: vaultCell }))).toEqual([]);
  });
});

describe('sleep', () => {
  test('on night 6: wake at this cycle\'s dawn where the bedroll is, and save at it', () => {
    expect(runFlow({ kind: 'sleep', night: 6 }, state({ playerCell: YARD_CENTRE }))).toEqual([
      { kind: 'wake', cycle: 6, toYard: false },
      { kind: 'dawn', nightOutside: false },
      { kind: 'save', cycle: 6 },
    ]);
  });

  test('on night 7: the last dawn, so no save (the clock ends the run next)', () => {
    expect(runFlow({ kind: 'sleep', night: 7 }, state({ playerCell: YARD_CENTRE })).at(-1)).toEqual({ kind: 'clearSave' });
  });
});

test('time up and a win both clear the save and end the run', () => {
  expect(runFlow({ kind: 'timeUp' }, state())).toEqual([{ kind: 'clearSave' }, { kind: 'end', won: false }]);
  expect(runFlow({ kind: 'win' }, state())).toEqual([{ kind: 'clearSave' }, { kind: 'end', won: true }]);
});

describe('debug N across a dawn (M4)', () => {
  test('a jump from one night to the next crosses the earlier night\'s dawn', () => {
    expect(dawnCrossed(night(3), night(4, 2))).toBe(3);
    expect(dawnCrossed(night(6), night(7, 2))).toBe(6);
  });

  test('jumps that cross no dawn', () => {
    expect(dawnCrossed({ day: 3, phase: 'day', t: 10 }, night(3, 2))).toBeNull();
    expect(dawnCrossed({ day: 3, phase: 'dusk', t: 10 }, night(3, 2))).toBeNull();
    expect(dawnCrossed(night(3, 10), night(3, 70))).toBeNull();
    expect(dawnCrossed({ day: 3, phase: 'dawn', t: 5 }, night(4, 2))).toBeNull(); // that dawn already came through
  });

  test('the crossed dawn saves its own cycle: night 6 to night 7 saves cycle 6, not 7 (which would clear the save)', () => {
    const cycle = dawnCrossed(night(6), night(7, 2))!;
    expect(runFlow({ kind: 'dawn', cycle }, state()).at(-1)).toEqual({ kind: 'save', cycle: 6 });
  });
});
