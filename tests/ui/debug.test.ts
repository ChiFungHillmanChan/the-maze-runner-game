import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { GameClock } from '../../src/core/clock';
import { nextDawnCycle, nextWaveJump } from '../../src/ui/debug';

// N lands 0.1 s before the next wave, so the clock's own advance fires the wave event a moment later. Wave 1 opens the
// night at t 0, so the jump to it lands 0.1 s before the end of dusk.
const BEFORE_NIGHTFALL = CONFIG.DUSK - 0.1;

test('N: day or dusk jumps to the end of dusk of the same cycle, just before the big wave', () => {
  expect(CONFIG.WAVE_TIMES[0]).toBe(0);
  expect(nextWaveJump({ day: 1, phase: 'day', t: 10 })).toEqual({ day: 1, phase: 'dusk', t: BEFORE_NIGHTFALL });
  expect(nextWaveJump({ day: 3, phase: 'dusk', t: 59 })).toEqual({ day: 3, phase: 'dusk', t: BEFORE_NIGHTFALL });
  // Already inside the lead: stay put rather than step back in time.
  expect(nextWaveJump({ day: 3, phase: 'dusk', t: 59.95 })).toEqual({ day: 3, phase: 'dusk', t: 59.95 });
});

test('N: at night it jumps to just before the next wave of the same night', () => {
  expect(nextWaveJump({ day: 2, phase: 'night', t: 0 })).toEqual({ day: 2, phase: 'night', t: 74.9 });
  expect(nextWaveJump({ day: 2, phase: 'night', t: 5 })).toEqual({ day: 2, phase: 'night', t: 74.9 });
  expect(nextWaveJump({ day: 2, phase: 'night', t: 80 })).toEqual({ day: 2, phase: 'night', t: 134.9 });
  // Already inside the lead: stay put rather than step back in time.
  expect(nextWaveJump({ day: 2, phase: 'night', t: 74.95 })).toEqual({ day: 2, phase: 'night', t: 74.95 });
});

test('N: after the last wave, or at dawn, it goes on to the next night, with no last night', () => {
  expect(nextWaveJump({ day: 2, phase: 'night', t: 140 })).toEqual({ day: 3, phase: 'dusk', t: BEFORE_NIGHTFALL });
  expect(nextWaveJump({ day: 2, phase: 'dawn', t: 3 })).toEqual({ day: 3, phase: 'dusk', t: BEFORE_NIGHTFALL });
  expect(nextWaveJump({ day: 7, phase: 'night', t: 140 })).toEqual({ day: 8, phase: 'dusk', t: BEFORE_NIGHTFALL });
  expect(nextWaveJump({ day: 7, phase: 'dawn', t: 1 })).toEqual({ day: 8, phase: 'dusk', t: BEFORE_NIGHTFALL });
  expect(nextWaveJump({ day: 12, phase: 'day', t: 0 })).toEqual({ day: 12, phase: 'dusk', t: BEFORE_NIGHTFALL });
});

test('N then a moment of play fires each wave in turn: 1 with nightfall, then 2, then 3', () => {
  const c = new GameClock([{ period: 2 }, { period: 3 }], { day: 1, phase: 'day', t: 0 });
  const waves: number[] = [];
  for (let i = 0; i < 3; i++) {
    c.jumpTo(nextWaveJump(c.timePoint())!);
    for (const e of c.advance(0.2)) if (e.type === 'wave') waves.push(e.wave);
  }
  expect(waves).toEqual([1, 2, 3]);
});

test('D: the next dawn is this cycle\'s, or the next cycle\'s when already in dawn', () => {
  expect(nextDawnCycle({ day: 1, phase: 'day', t: 0 })).toBe(1);
  expect(nextDawnCycle({ day: 4, phase: 'night', t: 100 })).toBe(4);
  expect(nextDawnCycle({ day: 4, phase: 'dawn', t: 2 })).toBe(5);
  expect(nextDawnCycle({ day: 7, phase: 'dawn', t: 0 })).toBe(8);
  expect(nextDawnCycle({ day: 9, phase: 'day', t: 0 })).toBe(9);
});
