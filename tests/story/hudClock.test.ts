import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { tpAt } from '../../src/core/hours';
import { hudClock, hudTicks, mss } from '../../src/story/hudClock';

// The HUD clock (§17.2): `DAY n · HH:MM`, the line to the next build, the bar and its ticks.

test('by day: the day and the clock, and the real seconds to 21:00', () => {
  const v = hudClock(tpAt(3, '12:00'));
  expect(v.head).toBe('DAY 3 · 12:00');
  // 12:00 to 18:00 is 300 s of day, then the 60 s dusk: 6:00.
  expect(v.line).toBe('next build 21:00 · 6:00');
  expect([v.building, v.warn]).toEqual([false, false]);
  expect(v.fill).toBeCloseTo(0.25);
  expect(hudClock(tpAt(3, '18:00'))).toMatchObject({ line: 'next build 21:00 · 1:00', warn: true });
});

test('by night: the next of the three builds; a build under way reads building… and runs its 10 s', () => {
  const night = (t: number) => hudClock({ day: 2, phase: 'night', t });
  expect(night(0)).toMatchObject({ head: 'DAY 2 · 21:00', line: 'building…', building: true, fill: 0, warn: true });
  expect(night(CONFIG.SHIFT_DURATION / 2).fill).toBeCloseTo(0.5);
  const after = night(CONFIG.SHIFT_DURATION + 1);
  expect([after.line, after.building]).toEqual([`next build 00:00 · ${mss(CONFIG.WAVE_TIMES[1]! - CONFIG.SHIFT_DURATION - 1)}`, false]);
  expect(night(CONFIG.WAVE_TIMES[2]! + CONFIG.SHIFT_DURATION).line).toMatch(/^next build 21:00 · /);
});

test('a dawn reads as the coming day; the held night hides the line', () => {
  expect(hudClock(tpAt(3, '05:30')).head).toBe('DAY 4 · 05:30');
  expect(hudClock(tpAt(7, '23:00'), true)).toMatchObject({ line: null, building: false });
});

test('three ticks on the night part, 03:00 pink, night 7 21:00 reads release', () => {
  const t = hudTicks(2);
  expect(t.map((k) => k.at)).toEqual([15 / 24, 18 / 24, 21 / 24]);
  expect(t.map((k) => k.pink)).toEqual([false, false, true]);
  expect(t.map((k) => k.label)).toEqual([null, null, null]);
  expect(hudTicks(7).map((k) => k.label)).toEqual(['release', null, null]);
  expect(hudClock(tpAt(7, '19:00')).ticks).toBe(hudTicks(7));
});
