import { expect, test } from 'vitest';
import { FrameStats, profileRequested, type FrameReading } from '../../src/ui/performance';

test('device profiling is opt-in, independently of debug and benchmark mode', () => {
  expect(profileRequested('?debug=1&bench=1')).toBe(false);
  expect(profileRequested('?profile=0')).toBe(false);
  expect(profileRequested('?profile=1')).toBe(true);
});

const info = { calls: 120, triangles: 500_000 };

test('120 Hz callbacks with a 30 fps cap distinguish submitted frames, main-thread time and stale renderer counters', () => {
  const stats = new FrameStats(5000);
  let result: FrameReading | null = null;
  stats.record(0, 10, 9, info);
  for (let i = 1; i <= 600; i++) {
    const draw = i % 4 === 0;
    result = stats.record(i * 1000 / 120, draw ? 10 : 1, draw ? 9 : null, draw ? info : { calls: 300, triangles: 0 });
  }
  expect(result).toMatchObject({
    seconds: 5, callbacks: 600, draws: 150, callbackHz: 120, fps: 30, p95Ms: 33, p99Ms: 33, slow50: 0,
    busyPercent: 39, drawMs: 9, otherMs: 4, calls: 120, triangles: 500_000,
  });
});

test('held redraws and hidden gaps do not distort frame times or divide by zero on resume', () => {
  const stats = new FrameStats(1000);
  stats.record(0, 2, 1, info);
  for (let i = 1; i <= 25; i++) stats.record(i * 20, 2, 1, info);
  stats.record(510, 1, null, info); // partial draw interval before the pause
  stats.pause();
  stats.record(300_000, 2, null, info);
  stats.record(300_010, 2, 1, info);
  for (let i = 1; i <= 20; i++) stats.record(300_010 + i * 20, 2, 1, info);
  const result = stats.record(300_510, 2, 1, info);
  expect(result).toMatchObject({
    seconds: 1, callbacks: 46, draws: 46, fps: 46, p95Ms: 20, p99Ms: 100, worstMs: 100, slow50: 1,
  });
});

test('the next period starts with clean counters and includes the interval from the last draw', () => {
  const stats = new FrameStats(1000);
  stats.record(0, 2, 1, info);
  expect(stats.record(1000, 40, 10, info)).toMatchObject({ fps: 1, slow50: 1, worstMs: 1000 });
  for (let i = 1; i < 50; i++) stats.record(1000 + i * 20, 2, 1, info);
  expect(stats.record(2000, 2, 1, info)).toMatchObject({ seconds: 1, fps: 50, slow50: 0, worstMs: 20 });
});
