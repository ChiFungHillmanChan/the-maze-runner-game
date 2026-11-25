import { expect, test } from 'vitest';
import { ExitPanelModel, codeStrip } from '../../src/ui/exitPanel';

test('exit panel', () => {
  const m = new ExitPanelModel([1, 2, 3, 4, 5, 6]);
  [1, 2, 3].forEach(g => m.press(g)); expect(m.submit()).toBe('incomplete');
  [4, 5, 7].forEach(g => m.press(g)); expect(m.submit()).toBe('wrong'); expect(m.entered).toEqual([]);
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
