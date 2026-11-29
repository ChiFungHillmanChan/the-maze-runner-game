import { describe, expect, test } from 'vitest';
import { CAST } from '../../src/people/cast';
import { BLINK, EYES, FACE_BAND, blinkAmount, blinkSeed, eyeColourFor, faceFade } from '../../src/people/faces';

// Eyes, blinks and the face's fade band (stage 4, Task 4): seeded per person, pure functions of time and distance.

/** The first `n` blink starts (in whole milliseconds, the first one where a lid is not open) within `untilMs`. */
function firstStarts(seed: number, n: number, untilMs: number): number[] {
  const starts: number[] = [];
  let was = 0;
  for (let ms = 0; ms < untilMs && starts.length < n; ms++) {
    const b = blinkAmount(seed, ms / 1000);
    if (b > 0 && was === 0) starts.push(ms);
    was = b;
  }
  return starts;
}

describe('eyes, blinks and the face band', () => {
  test('every person has a natural eye colour of their own, the same every time', () => {
    for (const { id } of CAST) {
      expect(EYES).toContain(eyeColourFor(id));
      expect(eyeColourFor(id)).toBe(eyeColourFor(id));
    }
    expect(new Set(CAST.map((c) => eyeColourFor(c.id))).size).toBeGreaterThanOrEqual(3);
  });

  test('blinks start 2 to 6 s apart, last 120 ms and are shut for 60 ms of it', () => {
    for (const { id } of CAST) {
      const seed = blinkSeed(id);
      const starts: number[] = [];
      let was = 0;
      let shut = 0;
      for (let ms = 0; ms < 600_000; ms++) {
        const b = blinkAmount(seed, ms / 1000);
        if (b > 0 && was === 0) starts.push(ms);
        if (b === 1) shut++;
        was = b;
      }
      const gaps = starts.slice(1).map((s, i) => s - starts[i]);
      expect(Math.min(...gaps), id).toBeGreaterThanOrEqual(2000);
      expect(Math.max(...gaps), id).toBeLessThanOrEqual(6000);
      expect(shut / starts.length, id).toBeCloseTo(60, -1); // about 60 ms shut a blink
    }
  });

  test('no two people blink in step', () => {
    const starts = CAST.map((c) => firstStarts(blinkSeed(c.id), 5, 60_000));
    for (const s of starts) expect(s).toHaveLength(5);
    let blinks = 0;
    let apart = 0;
    let worst = 5;
    for (let i = 0; i < starts.length; i++) {
      for (let j = i + 1; j < starts.length; j++) {
        // Two people blink in step when all of their first five blinks start within 100 ms of each other.
        const inStep = starts[i].every((s, k) => Math.abs(s - starts[j][k]) <= 100);
        expect(inStep, `${CAST[i].id} and ${CAST[j].id}`).toBe(false);
        // Nearly every one of their first five blinks starts over 100 ms from the other's.
        const far = starts[i].filter((s, k) => Math.abs(s - starts[j][k]) > 100).length;
        blinks += 5;
        apart += far;
        worst = Math.min(worst, far);
      }
    }
    expect(apart / blinks).toBeGreaterThanOrEqual(0.9);
    expect(worst).toBeGreaterThanOrEqual(2);
  });

  test('a blink is a trapezoid: 30 ms closing, 60 shut, 30 opening, and 0 between', () => {
    expect(BLINK.close + BLINK.shut + BLINK.open).toBeCloseTo(0.12, 12);
    for (const id of ['rook', 'wren', 'arlo'] as const) {
      const seed = blinkSeed(id);
      const [ms0] = firstStarts(seed, 1, 20_000);
      // On the closing ramp the amount is (ms - start) / 30, so the first lit millisecond gives the start itself.
      const s = ms0 - 30 * blinkAmount(seed, ms0 / 1000);
      const at = (dt: number) => blinkAmount(seed, (s + dt) / 1000);
      expect(at(-5), id).toBe(0);
      expect(at(15), id).toBeCloseTo(0.5, 9);
      expect(at(30), id).toBeCloseTo(1, 9);
      expect(at(60), id).toBe(1);
      expect(at(89), id).toBe(1);
      expect(at(105), id).toBeCloseTo(0.5, 9);
      expect(at(119), id).toBeCloseTo(1 / 30, 9);
      expect(at(125), id).toBe(0);
      expect(at(500), id).toBe(0);
    }
  });

  test('blinkAmount is finite for any time', () => {
    for (const t of [-5, 0, 1e6, 3.6e5, 1e12]) {
      const b = blinkAmount(blinkSeed('rook'), t);
      expect(Number.isFinite(b)).toBe(true);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(1);
    }
    for (const t of [NaN, Infinity, -Infinity]) expect(blinkAmount(blinkSeed('rook'), t)).toBe(0);
  });

  test('a face is fully in to a metre short of the face distance, out beyond it, and linear between', () => {
    expect(FACE_BAND).toBe(1);
    expect(faceFade(0, 25)).toBe(1);
    expect(faceFade(24, 25)).toBe(1);
    expect(faceFade(24.5, 25)).toBeCloseTo(0.5, 9);
    expect(faceFade(25, 25)).toBe(0);
    expect(faceFade(60, 8)).toBe(0);
    expect(faceFade(7.25, 8)).toBeCloseTo(0.75, 9);
    expect(faceFade(NaN, 25)).toBe(0);
  });
});
