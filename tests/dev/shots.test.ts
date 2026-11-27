import { expect, test } from 'vitest';
import { RunSpoilt, SHOTS, lumaOf, oneLine, shootEach, shotPreset, shotsRequested, shotsWanted } from '../../src/dev/shots';

test('shotPreset reads ?shots=1&preset=, High by default, null for a bad preset or no shots', () => {
  expect(shotPreset('?shots=1&preset=low')).toBe('low');
  expect(shotPreset('?shots=1')).toBe('high');
  expect(shotPreset('?shots=1&preset=turbo')).toBeNull();
  expect(shotPreset('?bench=1')).toBeNull();
});

test('shotsRequested: ?shots=1 only, and never the benchmark', () => {
  expect(shotsRequested('?shots=1')).toBe(true);
  expect(shotsRequested('?shots=1&preset=low&only=base-dusk')).toBe(true);
  expect(shotsRequested('?shots=0')).toBe(false);
  expect(shotsRequested('?bench=1')).toBe(false);
  expect(shotsRequested('')).toBe(false);
});

test('lumaOf: black, white and a half-and-half frame', () => {
  expect(lumaOf(new Uint8ClampedArray([0, 0, 0, 255]))).toEqual({ mean: 0, p10: 0, p90: 0 });
  expect(lumaOf(new Uint8ClampedArray([255, 255, 255, 255])).mean).toBeCloseTo(1, 5);
  const half = lumaOf(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]));
  expect(half.mean).toBeCloseTo(0.5, 5); expect(half.p10).toBe(0); expect(half.p90).toBeCloseTo(1, 5);
});

test('lumaOf weighs green over red over blue, and ignores alpha', () => {
  const [r, g, b] = [[255, 0, 0, 255], [0, 255, 0, 0], [0, 0, 255, 255]].map((px) => lumaOf(new Uint8ClampedArray(px)).mean);
  expect(g).toBeGreaterThan(r);
  expect(r).toBeGreaterThan(b);
  expect(r + g + b).toBeCloseTo(1, 3);
});

test('every base and corridor view comes at afternoon, dusk and night', () => {
  for (const place of ['base', 'corridor']) for (const t of ['afternoon', 'dusk', 'night']) expect(SHOTS).toContain(`${place}-${t}`);
});

test("Phase 4's three views are shot too", () => {
  for (const name of ['ending', 'shaft', 'story-dark']) expect(SHOTS).toContain(name);
  expect(SHOTS.at(-1)).toBe('ending'); // its morning light stays to the run's end, so nothing is shot after it
});

test('shotsWanted: every view with no ?only=, the named ones in SHOTS order, null for a name it does not know', () => {
  expect(shotsWanted('?shots=1')).toEqual(SHOTS);
  expect(shotsWanted('?shots=1&only=ending,base-dusk')).toEqual(['base-dusk', 'ending']);
  expect(shotsWanted('?shots=1&only=base-dusk,base-dusk')).toEqual(['base-dusk']);
  expect(shotsWanted('?shots=1&only=base-noon')).toBeNull();
  expect(shotsWanted('?shots=1&only=')).toBeNull();
});

test('shootEach skips a view that throws, says why on one line, and shoots the next all the same', async () => {
  const shot: string[] = [], skipped: [string, string][] = [];
  const left = await shootEach(
    ['shaft', 'story-dark', 'ending', 'base-dusk'],
    async (name) => {
      if (name === 'story-dark') throw new Error('the scene "arrival"\ndid not reach 8 s');
      if (name === 'ending') throw 'no exit'; // not even an Error
      shot.push(name);
    },
    (name, why) => skipped.push([name, why]),
  );
  expect(shot).toEqual(['shaft', 'base-dusk']);
  expect(skipped).toEqual([['story-dark', 'the scene "arrival" did not reach 8 s'], ['ending', 'no exit']]);
  expect(left).toEqual(['story-dark', 'ending']);
});

test('shootEach skips nothing when every view is shot', async () => {
  const skipped: string[] = [];
  expect(await shootEach(['a', 'b'], async () => {}, (name) => skipped.push(name))).toEqual([]);
  expect(skipped).toEqual([]);
});

test('shootEach stops at a RunSpoilt: the views after it are not shot', async () => {
  const shot: string[] = [];
  const run = shootEach(
    ['a', 'b', 'c'],
    async (name) => {
      if (name === 'b') throw new RunSpoilt('the view b could not be undone');
      shot.push(name);
    },
    () => {},
  );
  await expect(run).rejects.toBeInstanceOf(RunSpoilt);
  expect(shot).toEqual(['a']);
});

test('oneLine: a message on one line, whatever was thrown', () => {
  expect(oneLine(new Error('a\n  b\tc '))).toBe('a b c');
  expect(oneLine(42)).toBe('42');
  expect(oneLine(new Error(''))).toBe('no reason given');
});
