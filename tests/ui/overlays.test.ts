import { expect, test } from 'vitest';
import { Blackout } from '../../src/ui/overlays';

const veil = () => {
  const v = { level: 0, text: null as string | null, set(l: number) { v.level = l; }, caption(t: string | null) { v.text = t; } };
  return v;
};

test('a blackout fades out, runs its work once under the black, holds with its caption, then fades back in', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  let woke = 0;
  expect(b.start(1.5, () => woke++, 'Taken in the night.')).toBe(true);
  expect(b.active).toBe(true);
  expect(v.text).toBe('Taken in the night.');
  b.step(0.75);
  expect(v.level).toBeCloseTo(0.5);
  expect(v.text).toBe('Taken in the night.');
  expect(b.start(1, () => woke++)).toBe(false); // no re-entry while one runs
  b.step(0.75);
  expect(woke).toBe(1);
  expect(v.level).toBe(1);
  expect(v.text).toBe('Taken in the night.'); // the caption holds through the black (T12 carry)
  b.step(0.5); // still inside the 0.6 s hold
  expect(v.level).toBeCloseTo(1);
  expect(v.text).toBe('Taken in the night.');
  b.step(0.7);
  expect(v.level).toBeCloseTo(0.5);
  expect(v.text).toBeNull(); // and goes once the fade back in has begun
  b.step(0.61);
  expect(v.level).toBe(0);
  expect(b.active).toBe(false);
  expect(woke).toBe(1);
});

test('one long step still runs the work once and lands on the right level', () => {
  const v = veil();
  const b = new Blackout(v, 0.6, 1.2);
  let woke = 0;
  b.start(1.2, () => woke++);
  b.step(2.4);
  expect(woke).toBe(1);
  expect(v.level).toBeCloseTo(0.5);
});
