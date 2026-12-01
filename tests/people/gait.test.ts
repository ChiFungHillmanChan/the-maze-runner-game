import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CAST } from '../../src/people/cast';
import {
  FLYING_END, FLYING_START, RUN_FROM, cruiseFor, ownPace, paceFor, strideAt, topPace, walkSeconds, type Stride,
} from '../../src/people/gait';

// How the people cover ground: a walk speeds up from a stand, holds its pace and slows to a stand, and its pace is the
// walker's own unless the time they have needs more.

const { pace: PACE, hurry: HURRY, run: RUN, sprint: SPRINT, ease: EASE } = CONFIG.PEOPLE;
const LENGTHS = [0.4, 1, 3.7, 12, 44, 117];
const CRUISES = [0.6, PACE[0], PACE[1], HURRY, RUN];
const at = (length: number, cruise: number, t: number): Stride => strideAt(length, cruise, t, { d: 0, speed: 0 });

describe('a walk', () => {
  test('starts and ends at a stand, on its ends', () => {
    for (const length of LENGTHS) for (const cruise of CRUISES) {
      const total = walkSeconds(length, cruise);
      expect(at(length, cruise, 0)).toEqual({ d: 0, speed: 0 });
      expect(at(length, cruise, -5)).toEqual({ d: 0, speed: 0 });
      expect(at(length, cruise, total)).toEqual({ d: length, speed: 0 });
      expect(at(length, cruise, total + 40)).toEqual({ d: length, speed: 0 });
      const nearly = at(length, cruise, total - 1e-3);
      expect(nearly.d).toBeLessThan(length);
      expect(nearly.d).toBeGreaterThan(length - 1e-3);
    }
  });

  test('never goes back, never passes its pace, and gains or loses speed no faster than the ease', () => {
    const STEP = 0.01;
    for (const length of LENGTHS) for (const cruise of CRUISES) {
      const total = walkSeconds(length, cruise);
      let last = at(length, cruise, 0), sum = 0;
      for (let t = STEP; t <= total + STEP; t += STEP) {
        const now = at(length, cruise, t);
        expect(now.d).toBeGreaterThanOrEqual(last.d);
        expect(now.speed).toBeLessThanOrEqual(cruise + 1e-9);
        expect(Math.abs(now.speed - last.speed)).toBeLessThanOrEqual(EASE * STEP + 1e-9);
        // The metres are the speed summed (the trapezium rule is exact on straight pieces, and close at the two bends).
        sum += ((now.speed + last.speed) / 2) * STEP;
        expect(Math.abs(sum - now.d)).toBeLessThan(0.01);
        last = now;
      }
      expect(last.d).toBe(length);
    }
  });

  test('a long walk holds its pace in the middle; a short one never reaches it', () => {
    expect(at(44, PACE[0], walkSeconds(44, PACE[0]) / 2).speed).toBe(PACE[0]);
    const short = 0.4, peak = at(short, RUN, walkSeconds(short, RUN) / 2).speed;
    expect(peak).toBeCloseTo(Math.sqrt(short * EASE), 9);
    expect(peak).toBeLessThan(RUN);
  });

  test('nothing to walk takes no time', () => {
    expect(walkSeconds(0, PACE[0])).toBe(0);
    expect(at(0, PACE[0], 3)).toEqual({ d: 0, speed: 0 });
  });
});

describe('a run that carries on', () => {
  const ENDS = [FLYING_START, FLYING_END, FLYING_START | FLYING_END];

  test('is at its pace at its flying ends, and at a stand at the other', () => {
    for (const ends of ENDS) {
      const length = 40, total = walkSeconds(length, RUN, ends);
      const first = strideAt(length, RUN, 0, { d: 0, speed: 0 }, ends), last = strideAt(length, RUN, total, { d: 0, speed: 0 }, ends);
      expect(first).toEqual({ d: 0, speed: ends & FLYING_START ? RUN : 0 });
      expect(last).toEqual({ d: length, speed: ends & FLYING_END ? RUN : 0 });
    }
    // Nothing to slow down for at either end: the length at the pace, no more.
    expect(walkSeconds(40, RUN, FLYING_START | FLYING_END)).toBeCloseTo(40 / RUN, 12);
    expect(walkSeconds(40, RUN, FLYING_END)).toBeCloseTo(40 / RUN + RUN / (2 * EASE), 12);
    expect(walkSeconds(40, RUN, FLYING_END)).toBe(walkSeconds(40, RUN, FLYING_START));
    expect(walkSeconds(40, RUN)).toBeCloseTo(40 / RUN + RUN / EASE, 12);
  });

  test('its metres are its speed summed, whatever its ends and however short', () => {
    const STEP = 0.005;
    for (const ends of ENDS) for (const length of [0.4, 4, 40]) for (const cruise of [PACE[1], RUN]) {
      const total = walkSeconds(length, cruise, ends);
      let last = strideAt(length, cruise, 0, { d: 0, speed: 0 }, ends), sum = 0;
      for (let t = STEP; t < total; t += STEP) {
        const now = strideAt(length, cruise, t, { d: 0, speed: 0 }, ends);
        sum += ((now.speed + last.speed) / 2) * STEP;
        expect(now.d).toBeGreaterThanOrEqual(last.d);
        expect(now.speed).toBeLessThanOrEqual(cruise + 1e-9);
        expect(Math.abs(sum - now.d)).toBeLessThan(0.01);
        last = now;
      }
      expect(length - last.d).toBeLessThan(cruise * STEP + 1e-9);
    }
  });

  test('cruiseFor counts only the ends that stand', () => {
    for (const ends of ENDS) expect(walkSeconds(40, cruiseFor(40, 20, ends), ends)).toBeCloseTo(20, 9);
    expect(cruiseFor(40, 20, FLYING_START | FLYING_END)).toBeCloseTo(2, 12);
  });
});

describe('the pace a walk needs', () => {
  test('cruiseFor is the pace that takes exactly the time given', () => {
    for (const length of LENGTHS) for (const seconds of [2, 9, 30, 120, 400]) {
      const cruise = cruiseFor(length, seconds);
      if (seconds < 2 * Math.sqrt(length / EASE)) expect(cruise).toBe(Infinity);
      else expect(walkSeconds(length, cruise)).toBeCloseTo(seconds, 6);
    }
    expect(cruiseFor(0, 10)).toBe(0);
    expect(cruiseFor(10, 0)).toBe(Infinity);
    expect(cruiseFor(10, -3)).toBe(Infinity);
    expect(cruiseFor(10, Infinity)).toBe(0);
  });

  test('with time in hand a walker keeps their own pace; late, they go as fast as it takes and no faster than their top', () => {
    const own = 1.2, top = 2.2;
    expect(paceFor(40, 400, own, top)).toBe(own);
    expect(paceFor(40, Infinity, own, top)).toBe(own);
    const late = paceFor(40, 25, own, top);
    expect(late).toBeGreaterThan(own);
    expect(late).toBeLessThan(top);
    expect(walkSeconds(40, late)).toBeCloseTo(25, 6);
    expect(paceFor(40, 5, own, top)).toBe(top);
    expect(paceFor(40, -5, own, top)).toBe(top);
  });
});

describe("each person's own pace", () => {
  test('lies within PEOPLE.pace, is the same every time, and differs from person to person', () => {
    const paces = CAST.map(ownPace);
    for (const p of paces) {
      expect(p).toBeGreaterThanOrEqual(PACE[0]);
      expect(p).toBeLessThanOrEqual(PACE[1]);
    }
    expect(CAST.map(ownPace)).toEqual(paces);
    const walkers = CAST.filter((d) => d.gate === undefined).map(ownPace);
    expect(new Set(walkers.map((p) => p.toFixed(3))).size).toBe(walkers.length);
    expect(Math.max(...walkers) - Math.min(...walkers)).toBeGreaterThan(0.15);
  });

  test('the runners walk at the brisk end, and alone can sprint', () => {
    for (const def of CAST) {
      if (def.gate !== undefined) {
        expect(ownPace(def)).toBe(PACE[1]);
        expect(topPace(def)).toBe(SPRINT);
      } else expect(topPace(def)).toBe(HURRY);
    }
  });

  test('the line between a walk and a run lies over every own pace and under the run', () => {
    expect(RUN_FROM).toBeGreaterThan(PACE[1]);
    expect(RUN_FROM).toBeLessThan(HURRY);
    expect(RUN_FROM).toBeLessThan(RUN);
    expect(SPRINT).toBeGreaterThan(RUN);
  });
});
