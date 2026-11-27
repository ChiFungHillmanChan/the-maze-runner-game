import { describe, expect, test } from 'vitest';
import { FramePace } from '../../../src/render/gfx/pace';

// R22p: the frame limit paces evenly. The display's frame period is learnt from the rAF timestamps, and a limit lets
// through every n-th frame, n the fewest frames a draw may take at or above the limit, so every gap between two draws
// is the same: the lowest even rate at or above the limit.

/** A seeded generator in [0, 1), so a jittered run is the same each time. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

interface Run {
  /** The timestamps of the frames drawn. */
  drawn: number[];
  /** Every timestamp shown to it. */
  shown: number;
}

/** `seconds` of rAF timestamps at `hz` (each moved by up to ±`jitter` ms), from `from` ms, through one FramePace at `limit`. */
function run(hz: number, limit: number, seconds: number, jitter = 0, from = 4_000): Run {
  const pace = new FramePace();
  const rand = seeded(hz * 1000 + limit);
  const drawn: number[] = [];
  const frames = Math.round(hz * seconds);
  for (let i = 0; i < frames; i++) {
    const now = from + (i * 1000) / hz + (jitter ? (rand() * 2 - 1) * jitter : 0);
    if (pace.due(now, limit)) drawn.push(now);
  }
  return { drawn, shown: frames };
}

/** The gaps between draws, after the first `settle` ms (the period is learnt over the first frames). */
function gaps(r: Run, settle = 1_000): number[] {
  const from = r.drawn[0] + settle;
  const out: number[] = [];
  for (let i = 1; i < r.drawn.length; i++) if (r.drawn[i - 1] >= from) out.push(r.drawn[i] - r.drawn[i - 1]);
  return out;
}

describe('a 60 limit (and 30 on 60 Hz): the lowest even rate at or above it, every gap the same', () => {
  const cases: [hz: number, limit: number, rate: number][] = [
    [60, 60, 60],
    [59.94, 60, 59.94],
    [60.06, 60, 60.06],
    [75, 60, 75],
    [90, 60, 90],
    [100, 60, 100],
    [120, 60, 60],
    [144, 60, 72],
    [165, 60, 82.5],
    [240, 60, 60],
    [60, 30, 30],
  ];
  for (const [hz, limit, rate] of cases) {
    test(`${hz} Hz under ${limit}: ${rate} fps, evenly`, () => {
      const r = run(hz, limit, 10);
      const g = gaps(r);
      expect(g.length).toBeGreaterThan(0);
      const want = 1000 / rate;
      for (const gap of g) expect(gap).toBeCloseTo(want, 6);
      // Over the 10 s, the rate listed: within what the first frames, before the period is learnt, can add.
      expect(Math.abs(r.drawn.length - rate * 10)).toBeLessThanOrEqual(rate * 0.5);
    });
  }
});

test('±0.3 ms of jitter on 120 Hz under 60: every other frame for 60 s, none doubled, none missing', () => {
  const r = run(120, 60, 60, 0.3);
  const g = gaps(r);
  expect(g.length).toBeGreaterThan(3500);
  const frame = 1000 / 120;
  // Each gap is two frames, within the timestamps' own jitter (two of them).
  for (const gap of g) expect(Math.abs(gap - 2 * frame)).toBeLessThanOrEqual(0.6 + 1e-9);
  // Once the period is learnt (30 intervals, a quarter second here; before it the 60 Hz default can let a jittered
  // frame through early), every other frame shown is drawn: over the rest of the minute, half of them.
  const settled = r.drawn.filter((t) => t >= r.drawn[0] + 1000).length;
  expect(Math.abs(settled - (r.shown - 120) / 2)).toBeLessThanOrEqual(1);
});

test('after a long slow spell, a limit at or above the display rate lets every frame through', () => {
  const pace = new FramePace();
  const rand = seeded(3060);
  // 3 s at 30 Hz: the period learnt is 30 Hz's, so the first 60 Hz frames come at half of it.
  let now = 4_000;
  for (let i = 0; i < 90; i++) pace.due((now += 1000 / 30), 60);
  expect(pace.period).toBeCloseTo(1000 / 30, 6);
  // Then 1 s at 60 Hz, each timestamp moved by up to ±1.5 ms: under 60 every frame is due, whatever is learnt meanwhile.
  const from = now;
  const shownAfterSwitch = 60;
  let drawnAfterSwitch = 0;
  for (let i = 1; i <= shownAfterSwitch; i++) if (pace.due(from + (i * 1000) / 60 + (rand() * 2 - 1) * 1.5, 60)) drawnAfterSwitch++;
  expect(drawnAfterSwitch).toBe(shownAfterSwitch);
});

test('slow frames (25 ms on a 144 Hz display) all draw', () => {
  const pace = new FramePace();
  // A second at the display's own rate, so the period is learnt as 144 Hz's.
  let now = 1_000;
  for (let i = 0; i < 144; i++) pace.due((now += 1000 / 144), 60);
  expect(pace.period).toBeCloseTo(1000 / 144, 6);
  // Then the game falls behind: every frame takes 25 ms, and every one of them draws.
  let drawn = 0;
  for (let i = 0; i < 200; i++) if (pace.due((now += 25), 60)) drawn++;
  expect(drawn).toBe(200);
});

test('no limit never gates', () => {
  const pace = new FramePace();
  let drawn = 0;
  for (let i = 0; i < 500; i++) if (pace.due(2_000 + i * 3, 0)) drawn++;
  expect(drawn).toBe(500);
});

test('the period is 60 Hz until 30 intervals have been seen, then a low percentile of the last 60', () => {
  const pace = new FramePace();
  expect(pace.period).toBeCloseTo(1000 / 60, 9);
  let now = 0;
  for (let i = 0; i <= 29; i++) pace.due((now += 1000 / 144), 0); // 29 intervals: the first timestamp has none
  expect(pace.period).toBeCloseTo(1000 / 60, 9);
  pace.due((now += 1000 / 144), 0); // the 30th
  expect(pace.period).toBeCloseTo(1000 / 144, 9);
  // A few long frames among the 60 do not move it: it is the 10th percentile, not the mean.
  for (let i = 0; i < 60; i++) pace.due((now += i % 10 === 0 ? 30 : 1000 / 144), 0);
  expect(pace.period).toBeCloseTo(1000 / 144, 9);
  // A display that changes (moved to a 60 Hz screen) is learnt within 60 frames.
  for (let i = 0; i < 60; i++) pace.due((now += 1000 / 60), 0);
  expect(pace.period).toBeCloseTo(1000 / 60, 9);
});

test('gaps longer than a frame could be (a pause, a held redraw, a hidden tab) are not intervals', () => {
  const pace = new FramePace();
  let now = 0;
  for (let i = 0; i <= 40; i++) pace.due((now += 1000 / 120), 60);
  expect(pace.period).toBeCloseTo(1000 / 120, 9);
  for (let i = 0; i < 100; i++) pace.due((now += 250), 60); // a paused run: a held redraw every 250 ms
  expect(pace.period).toBeCloseTo(1000 / 120, 9);
});

test('the first frame draws, a frame skipped is not made up, and restart() lets the next one draw', () => {
  const pace = new FramePace();
  const p = 1000 / 60;
  expect(pace.due(5_000, 30)).toBe(true);
  expect(pace.due(5_000 + p, 30)).toBe(false);
  expect(pace.due(5_000 + 2 * p, 30)).toBe(true);
  // A long stall draws once, and the next frame waits its turn: no catch-up.
  expect(pace.due(9_000, 30)).toBe(true);
  expect(pace.due(9_000 + p, 30)).toBe(false);
  pace.restart();
  expect(pace.due(9_000 + 2 * p - 1, 30)).toBe(true);
});
