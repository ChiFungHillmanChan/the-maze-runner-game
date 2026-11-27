import { expect, test } from 'vitest';
import { FPS_WINDOW_MS, FpsWindow, fpsText } from '../../src/ui/fpsCounter';

test('a reading at most twice a second (R18g)', () => {
  expect(FPS_WINDOW_MS).toBe(500);
  const w = new FpsWindow();
  expect(w.sample(1000, 100)).toBeNull(); // the first look only starts the window
  expect(w.sample(1200, 112)).toBeNull();
  expect(w.sample(1499, 130)).toBeNull();
  expect(w.sample(1500, 130)).toBe(60); // 30 frames in 500 ms
  expect(w.sample(1700, 140)).toBeNull(); // a new window began at 1500
  expect(w.sample(2000, 145)).toBe(30);
});

test('a long gap is read over its true length', () => {
  const w = new FpsWindow();
  w.sample(0, 0);
  expect(w.sample(2000, 60)).toBe(30);
});

test('nothing drawn reads 0; reset starts a fresh window', () => {
  const w = new FpsWindow();
  w.sample(0, 50);
  expect(w.sample(600, 50)).toBe(0);
  w.reset();
  expect(w.sample(10_000, 900)).toBeNull(); // the hidden time is not counted
  expect(w.sample(10_500, 930)).toBe(60);
});

test('the counter reads like the game', () => {
  expect(fpsText(60)).toBe('60 fps');
  expect(fpsText(0)).toBe('0 fps');
});
