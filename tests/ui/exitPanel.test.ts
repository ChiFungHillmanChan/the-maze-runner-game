import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { ExitPanelModel, codeStrip, exitPanelPauses, exitPrompt } from '../../src/ui/exitPanel';

test('exit panel', () => {
  let now = 0;
  const m = new ExitPanelModel([1, 2, 3, 4, 5, 6], () => now);
  [1, 2, 3].forEach(g => m.press(g)); expect(m.submit()).toBe('incomplete');
  [4, 5, 7].forEach(g => m.press(g)); expect(m.submit()).toBe('wrong'); expect(m.entered).toEqual([]);
  now += CONFIG.FINAL.wrongLock; // the retry once the lock has let go
  [1, 2, 3, 4, 5, 6, 9].forEach(g => m.press(g)); expect(m.entered).toHaveLength(6); expect(m.submit()).toBe('win');
});

test('incomplete keeps the entry; clear empties it', () => {
  const m = new ExitPanelModel([0, 11, 4, 7, 2, 9]);
  m.press(0);
  m.press(11);
  expect(m.submit()).toBe('incomplete');
  expect(m.entered).toEqual([0, 11]);
  m.clear();
  expect(m.entered).toEqual([]);
  [0, 11, 4, 7, 2, 9].forEach((g) => m.press(g));
  expect(m.submit()).toBe('win');
});

test('the model runs in Node without touching the DOM', () => {
  expect(typeof document).toBe('undefined');
  expect(() => new ExitPanelModel([1, 2, 3, 4, 5, 6]).press(1)).not.toThrow();
});

test('the code strip on the panel: each held page\'s glyph in page order, a gap for any not held (M7)', () => {
  const code = [3, 0, 11, 7, 5, 9];
  expect(codeStrip(code, [true, true, true, true, true, true])).toEqual(code);
  expect(codeStrip(code, [true, false, true, false, false, true])).toEqual([3, null, 11, null, null, 9]);
  expect(codeStrip(code, [false, false, false, false, false, false])).toEqual([null, null, null, null, null, null]);
});

test('the panel does not pause the final run and locks 3 s after a wrong code', () => {
  expect(exitPanelPauses(true)).toBe(false); // live in the final run: the night goes on round it
  expect(exitPanelPauses(false)).toBe(true);
  expect(CONFIG.FINAL.wrongLock).toBe(3);
  let now = 100;
  const m = new ExitPanelModel([1, 2, 3, 4, 5, 6], () => now);
  expect(m.locked).toBe(false);
  [1, 2, 3, 4, 5, 7].forEach((g) => m.press(g));
  expect(m.submit()).toBe('wrong');
  expect(m.locked).toBe(true);
  expect(m.lockLeft()).toBeCloseTo(3);
  // Locked, the dial takes no glyph, and a full right code cannot go in.
  now += 2.9;
  [1, 2, 3, 4, 5, 6].forEach((g) => m.press(g));
  expect(m.entered).toEqual([]);
  expect(m.submit()).toBe('incomplete');
  now += 0.1;
  expect(m.locked).toBe(false);
  expect(m.lockLeft()).toBe(0);
  [1, 2, 3, 4, 5, 6].forEach((g) => m.press(g));
  expect(m.submit()).toBe('win');
  // lockFor is the lock itself: any length, from now.
  m.clear();
  m.lockFor(1.5);
  expect(m.lockLeft()).toBeCloseTo(1.5);
  m.press(1);
  expect(m.entered).toEqual([]);
});

test('by day the dial is cold; at night before the run, not without the others', () => {
  const at = (phase: TimePoint['phase']): TimePoint => ({ day: 41, phase, t: 30 });
  for (const phase of ['day', 'dawn'] as const) expect(exitPrompt(at(phase), false), phase).toBe('The dial is cold. It wakes only after dark.');
  for (const phase of ['dusk', 'night'] as const) expect(exitPrompt(at(phase), false), phase).toBe('Not without the others.');
  // In the final run it answers: no line of its own, the panel is there to use.
  for (const phase of ['dusk', 'night'] as const) expect(exitPrompt(at(phase), true), phase).toBeNull();
});
