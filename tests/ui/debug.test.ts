import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { nextDawnCycle, nextWaveJump } from '../../src/ui/debug';

// N lands 0.1 s before the next wave, so the clock's own advance fires the wave event a moment later.
test('N: day or dusk jumps to night t = 4.9 of the same cycle', () => {
  expect(nextWaveJump({ day: 1, phase: 'day', t: 10 })).toEqual({ day: 1, phase: 'night', t: 4.9 });
  expect(nextWaveJump({ day: 3, phase: 'dusk', t: 59 })).toEqual({ day: 3, phase: 'night', t: 4.9 });
});

test('N: at night it jumps to just before the next wave of the same night', () => {
  expect(nextWaveJump({ day: 2, phase: 'night', t: 0 })).toEqual({ day: 2, phase: 'night', t: 4.9 });
  expect(nextWaveJump({ day: 2, phase: 'night', t: 5 })).toEqual({ day: 2, phase: 'night', t: 74.9 });
  expect(nextWaveJump({ day: 2, phase: 'night', t: 80 })).toEqual({ day: 2, phase: 'night', t: 134.9 });
  // Already inside the lead: stay put rather than step back in time.
  expect(nextWaveJump({ day: 2, phase: 'night', t: 74.95 })).toEqual({ day: 2, phase: 'night', t: 74.95 });
});

test('N: after the last wave, or at dawn, it goes on to the next night, with no last night', () => {
  expect(nextWaveJump({ day: 2, phase: 'night', t: 140 })).toEqual({ day: 3, phase: 'night', t: 4.9 });
  expect(nextWaveJump({ day: 2, phase: 'dawn', t: 3 })).toEqual({ day: 3, phase: 'night', t: 4.9 });
  expect(nextWaveJump({ day: CONFIG.DAYS, phase: 'night', t: 140 })).toEqual({ day: 8, phase: 'night', t: CONFIG.WAVE_TIMES[0] - 0.1 });
  expect(nextWaveJump({ day: 7, phase: 'dawn', t: 1 })).toEqual({ day: 8, phase: 'night', t: CONFIG.WAVE_TIMES[0] - 0.1 });
  expect(nextWaveJump({ day: 12, phase: 'day', t: 0 })).toEqual({ day: 12, phase: 'night', t: CONFIG.WAVE_TIMES[0] - 0.1 });
});

test('D: the next dawn is this cycle\'s, or the next cycle\'s when already in dawn', () => {
  expect(nextDawnCycle({ day: 1, phase: 'day', t: 0 })).toBe(1);
  expect(nextDawnCycle({ day: 4, phase: 'night', t: 100 })).toBe(4);
  expect(nextDawnCycle({ day: 4, phase: 'dawn', t: 2 })).toBe(5);
  expect(nextDawnCycle({ day: CONFIG.DAYS, phase: 'dawn', t: 0 })).toBe(8);
  expect(nextDawnCycle({ day: 9, phase: 'day', t: 0 })).toBe(9);
});
