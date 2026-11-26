import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { N } from '../../src/core/grid';
import { eraseAt, extendStroke, startStroke, type Stroke } from '../../src/core/mapMarks';
import { loadSlotMarks, saveSlotMarks, slotMarksKey, type KV } from '../../src/core/save';

const mem = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };

test('a stroke grows only by real steps', () => {
  const strokes: Stroke[] = [];
  const s = startStroke(strokes, 5, 5)!;
  expect(strokes).toEqual([s]);
  expect(s).toEqual([5, 5]);
  expect(extendStroke(s, 5.05, 5)).toBe(false);
  expect(s).toHaveLength(2);
  expect(extendStroke(s, 5.2, 5)).toBe(true);
  expect(s).toHaveLength(4);
});

test('limits hold', () => {
  const strokes: Stroke[] = [];
  for (let i = 0; i < CONFIG.MARKS.maxStrokes; i++) expect(startStroke(strokes, 1, 1)).not.toBeNull();
  expect(startStroke(strokes, 1, 1)).toBeNull();
  expect(strokes).toHaveLength(CONFIG.MARKS.maxStrokes);
  const s: Stroke = [0, 0];
  for (let i = 1; i < CONFIG.MARKS.maxPoints + 50; i++) extendStroke(s, (i % 2) * 5, i * 0.01 + (i % 2) * 0.5);
  expect(s).toHaveLength(CONFIG.MARKS.maxPoints * 2);
  expect(extendStroke(s, 1, 1)).toBe(false);
});

test('points clamp to the map and round to 0.01', () => {
  const s = startStroke([], -3, N + 3)!;
  expect(s).toEqual([0, N]);
  expect(startStroke([], 1.23456, 2.0049)).toEqual([1.23, 2]);
  expect(extendStroke(s, 3.14159, -4)).toBe(true);
  expect(s.slice(2)).toEqual([3.14, 0]);
});

test('the eraser takes whole strokes it touches', () => {
  const a: Stroke = [2, 2, 6, 2];
  const b: Stroke = [2, 10, 6, 10];
  const strokes = [a, b];
  expect(eraseAt(strokes, 4, 2.5)).toEqual([b]);
  expect(eraseAt(strokes, 4, 2.7)).toEqual([a, b]); // beyond eraseRadius
  expect(eraseAt(strokes, 30, 30)).toEqual([a, b]);
  expect(strokes).toEqual([a, b]); // the input is not mutated
  expect(eraseAt([[5, 5]], 5.3, 5)).toEqual([]); // a one-point stroke is a point
  expect(eraseAt([[5, 5]], 6, 5)).toEqual([[5, 5]]);
});

test('marks round-trip by slot and seed', () => {
  const kv = mem();
  const s: Stroke[] = [[1, 2, 3, 4], [5, 5]];
  expect(saveSlotMarks(kv, 2, 7, s)).toBe(true);
  expect(loadSlotMarks(kv, 2, 7)).toEqual(s);
  expect(loadSlotMarks(kv, 1, 7)).toEqual([]); // another slot's
  expect(saveSlotMarks(null, 2, 7, s)).toBe(false);
  expect(loadSlotMarks(null, 2, 7)).toEqual([]);
});

test('wrong seed or bad data loads as none', () => {
  const kv = mem();
  saveSlotMarks(kv, 1, 7, [[1, 2, 3, 4]]);
  expect(loadSlotMarks(kv, 1, 8)).toEqual([]);
  const bad: unknown[] = [
    '{',
    { seed: 7, strokes: 'x' },
    { seed: 7, strokes: [[1]] },
    { seed: 7, strokes: [[NaN, 1]] },
    { seed: 7, strokes: [[1, N + 1]] },
    { seed: 7, strokes: [[-1, 1]] },
    { seed: 7, strokes: [[]] },
    { seed: 7, strokes: [['a', 1]] },
    { seed: 7, strokes: [new Array<number>(CONFIG.MARKS.maxPoints * 2 + 2).fill(1)] },
    { seed: 7, strokes: Array.from({ length: CONFIG.MARKS.maxStrokes + 1 }, () => [1, 1]) },
  ];
  for (const v of bad) {
    kv.setItem(slotMarksKey(1), typeof v === 'string' ? v : JSON.stringify(v));
    expect(loadSlotMarks(kv, 1, 7)).toEqual([]);
  }
  const boom: KV = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
  expect(loadSlotMarks(boom, 1, 7)).toEqual([]);
  expect(saveSlotMarks(boom, 1, 7, [[1, 1]])).toBe(false);
});
