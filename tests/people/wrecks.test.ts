import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CAGE_FLAG, livePeople, newPeople } from '../../src/people/state';
import { WRECK_AT, wreckArrive, wreckDay, wreckDays } from '../../src/people/wrecks';

// The wrecks (spec 5.2): every seventh day a wreck's stores come in at the old rise time, once a day.

const at = (day: number, phase: TimePoint['phase'], t: number): TimePoint => ({ day, phase, t });

describe('the wrecks', () => {
  test('WRECK_AT is the old rise time', () => {
    expect(WRECK_AT).toBe(CONFIG.CAGE.riseAt);
  });

  test('wreckDay: an integer ≥ 1 that is a multiple of CAGE.every', () => {
    for (const d of [7, 14]) expect(wreckDay(d)).toBe(true);
    for (const d of [0, 1, 6, 8, -7, 7.5]) expect(wreckDay(d)).toBe(false);
  });

  test('wreckDays: the wreck days whose WRECK_AT lies in (from, to]', () => {
    expect(wreckDays(at(6, 'night', 0), at(8, 'day', 100))).toEqual([7]);
    expect(wreckDays(at(7, 'day', 0), at(7, 'day', 0))).toEqual([]);
    expect(wreckDays(at(8, 'day', 100), at(6, 'night', 0))).toEqual([]);
    expect(wreckDays(at(7, 'day', WRECK_AT - 0.05), at(7, 'day', WRECK_AT))).toEqual([7]);
    expect(wreckDays(at(7, 'day', WRECK_AT), at(7, 'day', WRECK_AT + 0.1))).toEqual([]);
    expect(wreckDays(at(6, 'night', 0), at(14, 'day', 100))).toEqual([7, 14]);
  });

  test('wreckArrive: the stores once on a wreck day, kept by the one flag', () => {
    const st = livePeople(newPeople());
    const before = { ...st.stores };
    expect(wreckArrive(st, 7)).toBe(true);
    expect(st.stores).toEqual({ ...before, seeds: before.seeds + 6, cloth: before.cloth + 2, herbs: before.herbs + 1 });
    expect(st.story.flags[CAGE_FLAG]).toBe(7);
    const got = { ...st.stores };
    expect(wreckArrive(st, 7)).toBe(false);
    expect(wreckArrive(st, 8)).toBe(false);
    expect(st.stores).toEqual(got);
    expect(st.story.flags[CAGE_FLAG]).toBe(7);
    // The stores are capped.
    const full = livePeople(newPeople());
    full.stores.seeds = 9999;
    expect(wreckArrive(full, 14)).toBe(true);
    expect(full.stores.seeds).toBe(9999);
  });
});
