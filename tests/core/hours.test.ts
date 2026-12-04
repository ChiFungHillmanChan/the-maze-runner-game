import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { buildUnderWay, clockLabel, hourOf, nextBuild, parseClock, RUN_DAYS, tpAt } from '../../src/core/hours';

// The dev's day on the maze's clock (beta spec §2): 06:00 at the day's start, 50 s an hour by day, 20 s by dusk, the
// night through its three builds at 21:00, 00:00 and 03:00, and dawn 05:00–06:00.

describe('the builds sit at 21:00, 00:00 and 03:00', () => {
  test('the night waves are at 0, 56 and 113 s', () => {
    expect(CONFIG.WAVE_TIMES).toEqual([0, 56, 113]);
  });

  test('each wave reads its build time exactly', () => {
    const at = (t: number): string => clockLabel({ day: 2, phase: 'night', t });
    expect(CONFIG.WAVE_TIMES.map(at)).toEqual(['21:00', '00:00', '03:00']);
  });

  test('both vaults open on nights 2, 4 and 6 (spec §3.2)', () => {
    expect(CONFIG.VAULT_PERIODS).toEqual([2, 2]);
  });
});

describe('hourOf and clockLabel', () => {
  test("the phases' anchors", () => {
    expect(clockLabel({ day: 1, phase: 'day', t: 0 })).toBe('06:00');
    expect(clockLabel({ day: 1, phase: 'day', t: CONFIG.FIRST_DAY_START })).toBe('12:00');
    expect(clockLabel({ day: 1, phase: 'day', t: 325 })).toBe('12:30');
    expect(clockLabel({ day: 1, phase: 'day', t: 375 })).toBe('13:30');
    expect(clockLabel({ day: 1, phase: 'dusk', t: 0 })).toBe('18:00');
    expect(clockLabel({ day: 1, phase: 'dusk', t: 20 })).toBe('19:00');
    expect(clockLabel({ day: 1, phase: 'night', t: 0 })).toBe('21:00');
    expect(clockLabel({ day: 1, phase: 'night', t: 150 })).toBe('05:00');
    expect(clockLabel({ day: 1, phase: 'dawn', t: 0 })).toBe('05:00');
    expect(clockLabel({ day: 1, phase: 'dawn', t: 7.5 })).toBe('05:30');
  });

  test('a day runs 50 s an hour, a dusk 20 s', () => {
    expect(hourOf({ day: 1, phase: 'day', t: 50 }) - hourOf({ day: 1, phase: 'day', t: 0 })).toBeCloseTo(60);
    expect(hourOf({ day: 1, phase: 'dusk', t: 40 }) - hourOf({ day: 1, phase: 'dusk', t: 20 })).toBeCloseTo(60);
  });

  test('the clock only goes forward through a night, past midnight', () => {
    let last = -1;
    for (let t = 0; t <= 150; t += 0.5) {
      const m = (hourOf({ day: 1, phase: 'night', t }) - 21 * 60 + 1440) % 1440;
      expect(m).toBeGreaterThanOrEqual(last);
      last = m;
    }
  });
});

describe('tpAt', () => {
  test('a clock time in a cycle', () => {
    expect(tpAt(3, '12:00')).toEqual({ day: 3, phase: 'day', t: 300 });
    expect(tpAt(3, '18:00')).toEqual({ day: 3, phase: 'dusk', t: 0 });
    expect(tpAt(3, '21:00')).toEqual({ day: 3, phase: 'night', t: 0 });
    expect(tpAt(3, '00:00')).toEqual({ day: 3, phase: 'night', t: 56 });
    expect(tpAt(3, '03:00')).toEqual({ day: 3, phase: 'night', t: 113 });
    expect(tpAt(3, '05:00')).toEqual({ day: 3, phase: 'dawn', t: 0 });
  });

  test('round trips every quarter hour', () => {
    for (let m = 0; m < 1440; m += 15) {
      const hh = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      expect(hourOf(tpAt(2, hh))).toBeCloseTo(m, 6);
    }
  });

  test('refuses what is not a time of day', () => {
    expect(() => tpAt(1, '24:00')).toThrow(RangeError);
    expect(() => tpAt(1, 'noon')).toThrow(RangeError);
    expect(parseClock('7:05')).toBe(7 * 60 + 5);
  });
});

describe('nextBuild', () => {
  test("from day 1's 12:00, the 21:00 build in 360 s", () => {
    expect(nextBuild({ day: 1, phase: 'day', t: 300 })).toEqual({ day: 1, wave: 1, label: '21:00', inSeconds: 360 });
  });

  test('within a night, the next of its three; after 03:00, the next night', () => {
    expect(nextBuild({ day: 2, phase: 'night', t: 0 })).toMatchObject({ day: 2, wave: 2, label: '00:00', inSeconds: 56 });
    expect(nextBuild({ day: 2, phase: 'night', t: 60 })).toMatchObject({ day: 2, wave: 3, label: '03:00', inSeconds: 53 });
    expect(nextBuild({ day: 2, phase: 'night', t: 120 })).toMatchObject({ day: 3, wave: 1, label: '21:00', inSeconds: 30 + 15 + 600 + 60 });
  });

  test('from a dawn or a dusk', () => {
    expect(nextBuild({ day: 2, phase: 'dawn', t: 5 })).toMatchObject({ day: 3, wave: 1, inSeconds: 10 + 600 + 60 });
    expect(nextBuild({ day: 2, phase: 'dusk', t: 45 })).toMatchObject({ day: 2, wave: 1, inSeconds: 15 });
  });

  test('a build is under way for its slide', () => {
    expect(buildUnderWay({ day: 1, phase: 'night', t: 3 })).toBe(1);
    expect(buildUnderWay({ day: 1, phase: 'night', t: 60 })).toBe(2);
    expect(buildUnderWay({ day: 1, phase: 'night', t: 130 })).toBeNull();
    expect(buildUnderWay({ day: 1, phase: 'day', t: 3 })).toBeNull();
  });

  test('a run is seven days', () => {
    expect(RUN_DAYS).toBe(7);
  });
});
