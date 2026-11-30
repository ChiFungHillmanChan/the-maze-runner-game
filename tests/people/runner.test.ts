import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import {
  becomeRunner, copyRunner, grantForecast, hasMap, mapStage, newRunner, pellForecastDue, readRunner, runnerStatusOn, type RunnerSave,
} from '../../src/people/runner';
import { LAST_DAY, SPECIALS, newPeople, setFlag, trustLevel, type PeopleSave } from '../../src/people/state';

// The player's own running (spec §7 beat 5, §8): the runner test's pass, its best time, and how deep a forecast the
// Chart House map holds. Pure; save v4 carries it.

const { forecast: FORECAST } = CONFIG.MAP;
/** The day withPell's rescue ended. */
const RESCUE_DAY = 15;
/** Pell's first day for her forecast: the morning after the rescue ended without Ivo home. */
const PELL_DAY = RESCUE_DAY + 1;
/** The trust at which Pell's special opens: the first of TRUST.levels at its level. */
const PELL_TRUST = CONFIG.TRUST.levels[SPECIALS.pell!.level - 1];
/** Pell at `trust`, with the rescue settled by `rescue` (a flag the story sets: Ivo left or lost; none for a rescue still to come). */
const withPell = (trust: number, rescue: string | null = 'rescue.left'): PeopleSave => {
  const p = newPeople();
  p.trust.pell = trust;
  if (rescue !== null) setFlag(p, rescue, RESCUE_DAY);
  return p;
};
const passed = (day: number, seconds = 25): RunnerSave => {
  const r = newRunner();
  becomeRunner(r, day, seconds);
  return r;
};

describe('runner state', () => {
  test('a new runner has no map, no best time and no forecast', () => {
    const r = newRunner();
    expect(r).toEqual({ passedOn: null, best: null, forecast: 0 });
    expect(hasMap(r)).toBe(false);
    expect(mapStage(r, false)).toBe(0);
    expect(mapStage(r, true)).toBe(0); // the core door open gives no map
    expect(runnerStatusOn(r, 6)).toBe('none');
    expect(runnerStatusOn(r, LAST_DAY)).toBe('none');
    expect(newRunner()).not.toBe(newRunner());
  });

  test("passing on day 6: the map at once, 'none' on day 6, 'first' on day 7, 'runs' from day 8", () => {
    const r = newRunner();
    becomeRunner(r, 6, 25.1);
    expect(r).toEqual({ passedOn: 6, best: 25.1, forecast: 0 });
    expect(hasMap(r)).toBe(true);
    expect(mapStage(r, false)).toBe(1);
    expect([5, 6, 7, 8, 9, 40].map((day) => runnerStatusOn(r, day))).toEqual(['none', 'none', 'first', 'runs', 'runs', 'runs']);
  });

  test('a rerun keeps the first pass day and the best time', () => {
    const r = newRunner();
    becomeRunner(r, 6, 25.1);
    becomeRunner(r, 9, 24.2);
    becomeRunner(r, 10, 26);
    expect(r.passedOn).toBe(6);
    expect(r.best).toBe(24.2);
    expect(runnerStatusOn(r, 7)).toBe('first');
  });

  test("Pell's forecast is due from the morning after the rescue at Pell's level 2 with a map, once", () => {
    expect(trustLevel(PELL_TRUST - 1)).toBeLessThan(SPECIALS.pell!.level);
    const r = passed(6);
    expect(pellForecastDue(r, withPell(PELL_TRUST), PELL_DAY - 1)).toBe(false);
    expect(pellForecastDue(r, withPell(PELL_TRUST - 1), PELL_DAY)).toBe(false);
    expect(pellForecastDue(newRunner(), withPell(PELL_TRUST), PELL_DAY)).toBe(false);
    expect(pellForecastDue(r, withPell(PELL_TRUST), PELL_DAY)).toBe(true);
    expect(pellForecastDue(r, withPell(CONFIG.TRUST.max), PELL_DAY + 20)).toBe(true); // any later day, any trust above
    grantForecast(r, 'pell');
    expect(r.forecast).toBe(FORECAST.pell);
    expect(pellForecastDue(r, withPell(PELL_TRUST), PELL_DAY)).toBe(false);
    expect(pellForecastDue(r, withPell(PELL_TRUST), PELL_DAY + 1)).toBe(false);
    expect(FORECAST.pell).toBe(3); // tomorrow and the two nights after
  });

  test("Pell's forecast waits for the rescue: never after home, and from the next morning at level 2 after leave or lost", () => {
    const r = passed(6);
    // The rescue still to come, or not yet settled: nothing, on any day, at any trust.
    for (const day of [PELL_DAY, PELL_DAY + 20]) expect(pellForecastDue(r, withPell(CONFIG.TRUST.max, null), day), `none ${day}`).toBe(false);
    expect(pellForecastDue(r, withPell(CONFIG.TRUST.max, 'rescue.found'), PELL_DAY)).toBe(false);
    // Ivo brought home: the rescue's own forecast came, and Pell's never does.
    const home = withPell(CONFIG.TRUST.max, 'rescue.home');
    setFlag(home, 'rescue', 15);
    for (const day of [PELL_DAY, PELL_DAY + 20]) expect(pellForecastDue(r, home, day), `home ${day}`).toBe(false);
    // Left or lost: from the morning after, at the trust Phase 3 set, no earlier.
    // `rescue.alone`: a freed Ivo nobody fetched made his own way back, so Pell's comes too.
    for (const rescue of ['rescue.left', 'rescue.lost', 'rescue.alone']) {
      expect(pellForecastDue(r, withPell(PELL_TRUST, rescue), PELL_DAY - 1), `${rescue} early`).toBe(false);
      expect(pellForecastDue(r, withPell(PELL_TRUST - 1, rescue), PELL_DAY), `${rescue} wary`).toBe(false);
      expect(pellForecastDue(r, withPell(PELL_TRUST, rescue), PELL_DAY), rescue).toBe(true);
    }
  });

  test("Pell's forecast is paced by the rescue, not by the calendar: from the morning after it ended", () => {
    const r: RunnerSave = { passedOn: 3, best: 24, forecast: 0 };
    const p = newPeople();
    p.trust.pell = 80;
    expect(trustLevel(80)).toBeGreaterThanOrEqual(SPECIALS.pell!.level);
    setFlag(p, 'rescue.lost', 9);
    expect(pellForecastDue(r, p, 9)).toBe(false);
    expect(pellForecastDue(r, p, 10)).toBe(true);
    // No rescue-ended flag: never, however late.
    const none = newPeople();
    none.trust.pell = 80;
    expect(pellForecastDue(r, none, 400)).toBe(false);
    // A forecast as deep as hers already held: no more.
    expect(pellForecastDue({ ...r, forecast: 3 }, p, 10)).toBe(false);
  });

  test('grantForecast never lowers the depth', () => {
    const deepest = Math.max(FORECAST.pell, FORECAST.rescue);
    const rescueFirst = passed(6);
    grantForecast(rescueFirst, 'rescue');
    expect(rescueFirst.forecast).toBe(FORECAST.rescue);
    grantForecast(rescueFirst, 'pell');
    expect(rescueFirst.forecast).toBe(deepest);
    const pellFirst = passed(6);
    grantForecast(pellFirst, 'pell');
    expect(pellFirst.forecast).toBe(FORECAST.pell);
    grantForecast(pellFirst, 'rescue');
    expect(pellFirst.forecast).toBe(deepest);
    // A grant after the deepest changes nothing, and Pell's is due no more.
    grantForecast(pellFirst, 'pell');
    expect(pellFirst.forecast).toBe(deepest);
    expect(pellForecastDue(rescueFirst, withPell(PELL_TRUST), PELL_DAY)).toBe(false);
  });

  test('map stages: 0, then 1 at the pass, 2 with a forecast, 3 once the core door is open', () => {
    const r = newRunner();
    expect(mapStage(r, false)).toBe(0);
    becomeRunner(r, 6, 25);
    expect(mapStage(r, false)).toBe(1);
    expect(mapStage(r, true)).toBe(3); // the core door open with a map is stage 3, forecast or not
    grantForecast(r, 'pell');
    expect(mapStage(r, false)).toBe(2);
    expect(mapStage(r, true)).toBe(3);
  });

  test('a damaged runner block reads as safe values', () => {
    expect(readRunner({ passedOn: -4, best: 'x', forecast: 99 })).toEqual(newRunner());
    for (const raw of [null, undefined, 'runner', 7, [], true, {}]) expect(readRunner(raw), JSON.stringify(raw)).toEqual(newRunner());
    // Field by field: a sound field is kept beside a damaged one.
    expect(readRunner({ passedOn: 6, best: 0, forecast: 1.5 })).toEqual({ passedOn: 6, best: null, forecast: 0 });
    expect(readRunner({ passedOn: '6', best: 24.2, forecast: FORECAST.rescue })).toEqual({ passedOn: null, best: 24.2, forecast: FORECAST.rescue });
    // The edges: a pass day 1..LAST_DAY, a best time in (0, 600] s, a forecast 0..the rescue's depth.
    for (const passedOn of [0, 6.5, LAST_DAY + 1, Infinity, NaN]) expect(readRunner({ passedOn }).passedOn, String(passedOn)).toBeNull();
    for (const passedOn of [1, 6, LAST_DAY]) expect(readRunner({ passedOn }).passedOn).toBe(passedOn);
    for (const best of [0, -1, 600.01, Infinity, NaN, '24']) expect(readRunner({ best }).best, String(best)).toBeNull();
    for (const best of [0.01, 24.2, 600]) expect(readRunner({ best }).best).toBe(best);
    for (const forecast of [-1, FORECAST.rescue + 1, 2.5, '3']) expect(readRunner({ forecast }).forecast, String(forecast)).toBe(0);
    for (let forecast = 0; forecast <= FORECAST.rescue; forecast++) expect(readRunner({ forecast }).forecast).toBe(forecast);
    // A sound block reads back as it was, and stray fields are dropped.
    const r = passed(6, 24.2);
    grantForecast(r, 'rescue');
    expect(readRunner(JSON.parse(JSON.stringify({ ...r, extra: 1 })))).toEqual(r);
  });

  test('copyRunner is a copy: changing it leaves the source alone', () => {
    const r = passed(6, 25);
    const c = copyRunner(r);
    expect(c).toEqual(r);
    expect(c).not.toBe(r);
    becomeRunner(c, 9, 20);
    grantForecast(c, 'rescue');
    expect(r).toEqual({ passedOn: 6, best: 25, forecast: 0 });
  });
});
