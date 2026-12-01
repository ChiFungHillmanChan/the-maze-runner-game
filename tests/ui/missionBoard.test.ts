import { expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { boardHeading } from '../../src/ui/missionBoard';

// The board's heading from the clock (spec 9.8). The plain mission board's panel gave way to the duty board (beta
// stage 04): its tests are tests/ui/dutyBoard.test.ts.

test('boardHeading: the day the HUD shows, and how long until the gates close', () => {
  const at = (phase: TimePoint['phase'], t: number): string => boardHeading({ day: 12, phase, t });
  expect(at('day', 205)).toBe('Day 12 · gates close in 7:20');
  expect(at('dusk', 20)).toBe('Day 12 · gates close in 0:25');
  expect(at('dusk', 50)).toBe('Day 12 · gates closing');
  expect(at('night', 10)).toBe('Day 12 · gates shut');
  // Dawn already reads as the coming day (hudDay).
  expect(at('dawn', 3)).toBe('Day 13 · gates opening');
});
