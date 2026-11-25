import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { RenderScale, pixelRatioFor, settingTier, tierFor } from '../../src/render/quality';

/** Plays `seconds` of frames at a steady `fps`; returns the scale after each frame that changed it. */
const play = (s: RenderScale, seconds: number, fps: number): number[] => {
  const changes: number[] = [];
  for (let i = 0; i < Math.round(seconds * fps); i++) if (s.frame(1 / fps)) changes.push(s.scale);
  return changes;
};

/**
 * Plays `count` 2 s windows on a device whose frame rate depends on the render scale (`fpsAt`), each window at the rate
 * for the scale it starts at; returns the scale after each window.
 */
const windows = (s: RenderScale, count: number, fpsAt: (scale: number) => number): number[] => {
  const scales: number[] = [];
  for (let w = 0; w < count; w++) {
    const fps = fpsAt(s.scale);
    const frames = Math.ceil(CONFIG.QUALITY.window * fps - 1e-9); // just enough frames to close one window
    for (let i = 0; i < frames; i++) s.frame(1 / fps);
    scales.push(s.scale);
  }
  return scales;
};

/** A device whose frame rate at each scale is listed (scales 1, 0.9, 0.8, 0.7). */
const rates = (byScale: Record<string, number>) => (scale: number): number => byScale[String(scale)];
/** A GPU bound by its fill rate: the frame rate goes as 1 / pixels, so as 1 / scale squared. */
const fillBound = (fpsAtFull: number) => (scale: number): number => fpsAtFull / (scale * scale);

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
    minGain: 0.1,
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

test('Auto keeps the tier the device got at load; High and Low override it', () => {
  // The run draws at settingTier(the tier tierFor gave Auto at load, the setting now): touch mode coming on later is
  // not an input, so a touchscreen laptop tapped mid-run keeps its high tier.
  for (const auto of ['high', 'medium', 'low'] as const) {
    expect(settingTier(auto, 'auto')).toBe(auto);
    expect(settingTier(auto, 'high')).toBe('high');
    expect(settingTier(auto, 'low')).toBe('low');
  }
  const laptop = tierFor({ touch: false, shortSide: 1080 }, 'auto');
  expect(settingTier(laptop, 'auto')).toBe('high');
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
  // A GPU that gains from each step (20 fps at full scale, as 1/scale²): one step per slow window, never below 0.7.
  const u = new RenderScale();
  expect(windows(u, 6, fillBound(20))).toEqual([0.9, 0.8, 0.7, 0.7, 0.7, 0.7]);
});

test('a raise needs two fast windows in a row: a middling or slow one in between starts the count again', () => {
  const s = new RenderScale();
  play(s, 2, 30);
  expect(s.scale).toBe(0.9);
  expect(play(s, 2, 60)).toEqual([]);
  expect(play(s, 2, 50)).toEqual([]); // 45..55 holds the scale and breaks the run of fast windows
  expect(play(s, 2, 60)).toEqual([]);
  expect(play(s, 2, 60)).toEqual([1]);
  expect(play(s, 2, 30)).toEqual([0.9]); // the raise ran slow: back down, and 1 is now the ceiling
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

test('a raise that runs slow is never tried again: no flapping at a vsync cliff', () => {
  // Slow at 0.8 and above, fast at 0.7, with each step down gaining enough to count.
  const s = new RenderScale();
  const scales = windows(s, 30, rates({ 1: 30, 0.9: 36, 0.8: 40, 0.7: 60 }));
  // Down to 0.7; two fast windows raise to 0.8, which runs slow, so it drops back and 0.8 is the ceiling from then on.
  expect(scales.slice(0, 6)).toEqual([0.9, 0.8, 0.7, 0.7, 0.8, 0.7]);
  expect(scales.slice(6)).toEqual(new Array(24).fill(0.7));
});

test('steady 30 fps probes once and returns to 1.0, then never changes (Review Focus 4: a frame-rate cap)', () => {
  const s = new RenderScale();
  expect(windows(s, 30, () => 30)).toEqual([0.9, ...new Array(29).fill(1)]);
});

test('a step down that gains under 10% is undone and the scale holds; one that gains more stays', () => {
  const gains = new RenderScale(); // each step 12% faster: it keeps lowering to the floor
  expect(windows(gains, 5, rates({ 1: 30, 0.9: 33.6, 0.8: 37.7, 0.7: 42.3 }))).toEqual([0.9, 0.8, 0.7, 0.7, 0.7]);
  const flat = new RenderScale(); // the second step gains 5%: back to 0.9, and nothing moves it after
  expect(windows(flat, 6, rates({ 1: 30, 0.9: 40, 0.8: 42 }))).toEqual([0.9, 0.8, 0.9, 0.9, 0.9, 0.9]);
  expect(windows(flat, 6, () => 60)).toEqual(new Array(6).fill(0.9)); // not even fast windows
  const small = new RenderScale(); // the first step gains 8%
  expect(windows(small, 3, rates({ 1: 30, 0.9: 32.4 }))).toEqual([0.9, 1, 1]);
});
