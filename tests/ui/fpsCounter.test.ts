import { expect, test } from 'vitest';
import { FPS_WINDOW_MS, FpsWindow, fpsText } from '../../src/ui/fpsCounter';

// The counter counts frames of play (R22q): GraphicsController.framesPlayed, which a pause does not move. FpsWindow is
// looked at on every animation frame of its own, at the display's rate, and sees that count.

/** Looks at `w` every `tick` ms from `from` to `to`, with the count `frames(t)` at each look; the readings it gave. */
function looks(w: FpsWindow, from: number, to: number, tick: number, frames: (t: number) => number): number[] {
  const out: number[] = [];
  for (let t = from; t <= to + 1e-9; t += tick) {
    const r = w.sample(t, frames(t));
    if (r !== null) out.push(r);
  }
  return out;
}

test('a reading at most twice a second (R18g), of the frames of play', () => {
  expect(FPS_WINDOW_MS).toBe(500);
  const w = new FpsWindow();
  const tick = 1000 / 60;
  // 60 frames of play a second: one at each look.
  const r = looks(w, 0, 2000, tick, (t) => Math.round(t / tick));
  expect(r.length).toBeGreaterThanOrEqual(3);
  expect(r.length).toBeLessThanOrEqual(4);
  for (const x of r) expect(x).toBe(60);
});

test('a 30 limit on a 60 Hz display reads 30: a look with no new frame is no pause', () => {
  const w = new FpsWindow();
  const tick = 1000 / 60;
  const r = looks(w, 0, 3000, tick, (t) => Math.floor(Math.round(t / tick) / 2));
  expect(r.length).toBeGreaterThan(0);
  for (const x of r) expect(x).toBe(30);
});

test('a pause keeps the last play reading, and the resume does not average the pause in', () => {
  const w = new FpsWindow();
  const tick = 1000 / 60;
  let count = 0;
  // 2 s of play at 60.
  const play = looks(w, 0, 2000, tick, () => count++);
  expect(play.at(-1)).toBe(60);
  // A 5 s pause: no frame of play, so no reading (the 4 fps of the held redraws is never shown), and the 60 stays.
  expect(looks(w, 2000 + tick, 7000, tick, () => count)).toEqual([]);
  // Play again at 60: the first reading is 60, not a mix of the pause and the play.
  const again = looks(w, 7000 + tick, 9000, tick, () => count++);
  expect(again.length).toBeGreaterThan(0);
  for (const x of again) expect(x).toBe(60);
});

test('a pause that starts in the middle of a window does not pull that window down', () => {
  const w = new FpsWindow();
  const tick = 1000 / 60;
  let count = 0;
  looks(w, 0, 1000, tick, () => count++);
  // 300 ms more of play, then the pause: that window's 300 ms are not shown as a lower rate.
  const r = [...looks(w, 1000 + tick, 1300, tick, () => count++), ...looks(w, 1300 + tick, 4000, tick, () => count)];
  for (const x of r) expect(x).toBe(60);
});

test('a slow game still reads: 4 frames of play a second', () => {
  const w = new FpsWindow();
  const r = looks(w, 0, 5000, 1000 / 60, (t) => Math.floor(t / 250));
  expect(r.length).toBeGreaterThan(0);
  for (const x of r) expect(x).toBe(4);
});

test('before any play there is no reading; reset starts afresh, so hidden time is not counted', () => {
  const w = new FpsWindow();
  expect(looks(w, 0, 3000, 1000 / 60, () => 0)).toEqual([]);
  w.reset();
  let count = 900;
  const r = looks(w, 10_000, 11_000, 1000 / 60, () => count++);
  expect(r.length).toBeGreaterThan(0);
  for (const x of r) expect(x).toBe(60);
});

test('the counter reads like the game', () => {
  expect(fpsText(60)).toBe('60 fps');
  expect(fpsText(0)).toBe('0 fps');
});
