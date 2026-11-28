import { expect, test } from 'vitest';
import { drillRequested } from '../../src/dev/drill';
import { pageBody } from './mainPages';
import {
  RunSpoilt, SHOTS, STEP_FRAMES, bareRequested, bareView, centreLuma, longestFrame, lumaOf, oneLine, shootEach, shotOrder, shotPreset, shotsRequested, shotsWanted,
  stepRequested,
} from '../../src/dev/shots';
import type { GraphicsView } from '../../src/render/gfx/controller';
import { finishPlan } from '../../src/render/gfx/finishPlan';
import { presetValues, type GraphicsValues } from '../../src/render/gfx/settings';

const desk = { touch: false, shortSide: 1080 };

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

test('centreLuma: the mean luma of the middle half of the frame each way, to 4 places (R3-4)', () => {
  // 4 x 4: white in the middle 2 x 2, black round it; the frame's mean is a quarter, its centre's all of it.
  const px = (on: boolean) => (on ? [255, 255, 255, 255] : [0, 0, 0, 255]);
  const frame = new Uint8ClampedArray(
    Array.from({ length: 16 }, (_, i) => px([5, 6, 9, 10].includes(i))).flat(),
  );
  expect(lumaOf(frame).mean).toBeCloseTo(0.25, 4);
  expect(centreLuma(frame, 4, 4)).toBe(1);
  // 8 x 4: the centre is columns 2..5 of rows 1..2; one grey pixel there of eight.
  const wide = new Uint8ClampedArray(32 * 4);
  const at = (x: number, y: number, v: number) => wide.set([v, v, v, 255], (y * 8 + x) * 4);
  at(3, 1, 102); // 0.4
  at(0, 0, 255); // outside the centre: not counted
  expect(centreLuma(wide, 8, 4)).toBeCloseTo(0.05, 4);
  expect(centreLuma(new Uint8ClampedArray(0), 0, 0)).toBe(0);
});

test('breakfast is shot first: day 1 at the cookhouse, the busiest frame the README promises (R3-2)', () => {
  expect(SHOTS[0]).toBe('base-breakfast');
});

test('every base and corridor view comes at afternoon, dusk and night', () => {
  for (const place of ['base', 'corridor']) for (const t of ['afternoon', 'dusk', 'night']) expect(SHOTS).toContain(`${place}-${t}`);
});

test("Phase 4's three views are shot too", () => {
  for (const name of ['ending', 'shaft', 'story-dark']) expect(SHOTS).toContain(name);
});

test("the views Phase 4 needed after the new light come as one block at the end of SHOTS (R9-3)", () => {
  const added = ['shaft-night', 'core-prop-night', 'vault-glyph-night', 'exit-day'];
  expect(SHOTS.slice(-added.length)).toEqual(added);
  expect(new Set(SHOTS).size).toBe(SHOTS.length);
  expect(shotsWanted('?shots=1&only=exit-day,shaft-night')).toEqual(['shaft-night', 'exit-day']);
});

test('shotOrder: the names as they come, the ending last (its morning light stays to the run\'s end)', () => {
  expect(shotOrder(SHOTS).at(-1)).toBe('ending');
  expect(shotOrder(SHOTS).slice(0, 11)).toEqual(SHOTS.slice(0, 11)); // nothing before the ending moves
  expect(shotOrder(SHOTS)).toEqual([...SHOTS.filter((n) => n !== 'ending'), 'ending']);
  expect([...shotOrder(SHOTS)].sort()).toEqual([...SHOTS].sort()); // none lost or added
  expect(shotOrder(['ending', 'base-dusk'])).toEqual(['base-dusk', 'ending']);
  expect(shotOrder(['base-dusk', 'exit-day'])).toEqual(['base-dusk', 'exit-day']);
  expect(shotOrder([])).toEqual([]);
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

test('R3-11: bare=1 draws with AO and Glow & colour off, the chosen values and so the route as chosen', () => {
  expect(bareRequested('?shots=1&preset=high&bare=1')).toBe(true);
  expect(bareRequested('?shots=1&preset=high')).toBe(false);
  const seen: [GraphicsValues, number, GraphicsValues][] = [];
  const inner: GraphicsView = { applyGraphics: (v, scale, chosen) => (seen.push([v, scale, chosen]), true) };
  const view = bareView(inner);
  const high = presetValues('high', desk), medium = presetValues('medium', desk);
  expect(view.applyGraphics(high, 0.9, high)).toBe(true); // what the scene answers comes back
  const [drawn, scale, chosen] = seen[0];
  expect(drawn).toEqual({ ...high, ao: false, glow: false });
  expect(scale).toBe(0.9);
  expect(chosen).toBe(high);
  expect(finishPlan(drawn, chosen, true)).toEqual({ route: 'passes', samples: 4, ao: false, glow: false, float: true });
  view.applyGraphics(medium, 1, medium); // Medium: the passes route, with no finishing pass
  expect(finishPlan(seen[1][0], seen[1][2], true)).toEqual({ route: 'passes', samples: 0, ao: false, glow: false, float: true });
  expect(high.ao && high.glow).toBe(true); // the values handed in are left as they were
});

test('R3-8: the step drill is step=1, apart from drill.ts\'s ?drill=', () => {
  expect(stepRequested('?shots=1&preset=high&step=1')).toBe(true);
  expect(stepRequested('?shots=1&preset=high')).toBe(false);
  expect(stepRequested('?shots=1&drill=1')).toBe(false);
  expect(drillRequested('?shots=1&preset=high&step=1')).toBeNull();
});

test('longestFrame: the longest frame of those after a change, the first counted from the change itself', () => {
  expect(STEP_FRAMES).toBe(30);
  expect(longestFrame(100, [105, 121, 138, 154])).toBe(17);
  expect(longestFrame(100, [190, 206])).toBe(90); // the change's own stall, before the first frame after it
  expect(longestFrame(100, [])).toBe(0);
});

test('R3-16: the shots page turns the shader-error check off before the run is built, as the bench does', () => {
  const body = pageBody('runShotsPage');
  expect(body.indexOf('bench.asPlayed(renderer)')).toBeGreaterThan(-1);
  expect(body.indexOf('bench.asPlayed(renderer)')).toBeLessThan(body.indexOf('startRun('));
});
