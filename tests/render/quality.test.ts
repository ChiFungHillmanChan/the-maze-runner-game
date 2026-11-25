import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { RenderScale, pixelRatioFor, tierFor } from '../../src/render/quality';

/** Plays `seconds` of frames at a steady `fps`; returns the scale after each frame that changed it. */
const play = (s: RenderScale, seconds: number, fps: number): number[] => {
  const changes: number[] = [];
  for (let i = 0; i < Math.round(seconds * fps); i++) if (s.frame(1 / fps)) changes.push(s.scale);
  return changes;
};

test('the tiers and the adaptive scale use the spec numbers', () => {
  expect(CONFIG.QUALITY).toEqual({
    tiers: {
      high: { msaa: true, cap: 2, shadow: 2048 },
      medium: { msaa: false, cap: 1.5, shadow: 1024 },
      low: { msaa: false, cap: 1.25, shadow: 0 },
    },
    minScale: 0.7,
    step: 0.1,
    window: 2,
    lowFps: 45,
    highFps: 55,
    tabletShortSide: 700,
  });
});

test('tiers by device and setting', () => {
  expect(tierFor({ touch: false, shortSide: 900 }, 'auto')).toBe('high');
  expect(tierFor({ touch: true, shortSide: 820 }, 'auto')).toBe('medium');
  expect(tierFor({ touch: true, shortSide: 700 }, 'auto')).toBe('medium');
  expect(tierFor({ touch: true, shortSide: 699 }, 'auto')).toBe('low');
  expect(tierFor({ touch: true, shortSide: 390 }, 'auto')).toBe('low');
  expect(tierFor({ touch: false, shortSide: 390 }, 'auto')).toBe('high'); // a small desktop window is still a desktop
  expect(tierFor({ touch: false, shortSide: 900 }, 'low')).toBe('low');
  expect(tierFor({ touch: true, shortSide: 390 }, 'high')).toBe('high');
  expect(tierFor({ touch: true, shortSide: 820 }, 'low')).toBe('low');
});

test('the pixel ratio is the screen\'s, up to the tier\'s cap, times the render scale', () => {
  expect(pixelRatioFor(1, 'high', 1)).toBe(1); // a desktop at 1x and at 2x, as before: min(dpr, 2)
  expect(pixelRatioFor(2, 'high', 1)).toBe(2);
  expect(pixelRatioFor(3, 'high', 1)).toBe(2);
  expect(pixelRatioFor(3, 'medium', 1)).toBe(1.5);
  expect(pixelRatioFor(3, 'low', 1)).toBe(1.25);
  expect(pixelRatioFor(3, 'low', 0.7)).toBeCloseTo(0.875);
  expect(pixelRatioFor(1, 'low', 0.8)).toBeCloseTo(0.8);
});

test('slow frames lower the scale, fast ones raise it slowly', () => {
  const s = new RenderScale();
  expect(s.scale).toBe(1);
  expect(play(s, 1.9, 30)).toEqual([]); // the window is 2 s
  const t = new RenderScale();
  expect(play(t, 2, 30)).toEqual([0.9]);
  expect(play(t, 2, 60)).toEqual([]); // one fast window keeps it
  expect(t.scale).toBe(0.9);
  expect(play(t, 2, 60)).toEqual([1]); // a second in a row raises it
  expect(play(t, 8, 60)).toEqual([]); // never above 1
  expect(play(t, 20, 20)).toEqual([0.9, 0.8, 0.7]); // one step per slow window, and never below 0.7
  expect(t.scale).toBe(0.7);
});

test('a raise needs two fast windows in a row: a middling or slow one in between starts the count again', () => {
  const s = new RenderScale();
  play(s, 2, 30);
  expect(s.scale).toBe(0.9);
  expect(play(s, 2, 60)).toEqual([]);
  expect(play(s, 2, 50)).toEqual([]); // 45..55 holds the scale and breaks the run of fast windows
  expect(play(s, 2, 60)).toEqual([]);
  expect(play(s, 2, 60)).toEqual([1]);
  play(s, 2, 30);
  expect(play(s, 2, 60)).toEqual([]);
  expect(play(s, 2, 30)).toEqual([0.8]);
  expect(play(s, 2, 60)).toEqual([]);
  expect(play(s, 2, 60)).toEqual([0.9]);
});

test('frames of no time (a paused run feeds none) are not counted', () => {
  const s = new RenderScale();
  for (let i = 0; i < 1000; i++) expect(s.frame(0)).toBe(false);
  expect(play(s, 2, 60)).toEqual([]);
  expect(s.scale).toBe(1);
});

test('steady 30 fps settles at the floor without flapping (Review Focus 4)', () => {
  const s = new RenderScale();
  expect(play(s, 60, 30)).toEqual([0.9, 0.8, 0.7]);
  expect(s.scale).toBe(0.7);
});
