import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { drillRequested } from '../../src/dev/drill';
import { pageBody, source } from './mainPages';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import { CONFIG } from '../../src/config';
import { DIRS, EDGE_COUNT, MID, WALL_FACE, cellCenter, cellIdx, edgeOfSide, neighbor, type Dir } from '../../src/core/grid';
import { CAST } from '../../src/people/cast';
import { BENCH_SEED, CAMPFIRE, yawToward } from '../../src/dev/bench';
import {
  CAST_AT, PEOPLE_AT, NIGHT_FLOORS, NIGHT_TODAY_VIEWS, RunSpoilt, breakfastEye, cutBySide, facesSeen, posesTrack, project, SHOTS, STEP_FRAMES,
  T8_PREVIEWS, T13_VIEWS, T14_VIEWS, S3_T14_VIEWS, distanceToBox, lineUp, bareRequested, bareView, centreLuma, farFrom, huskCorridor, longestFrame, lumaOf, nearestBy, oneLine,
  openSteps, periodMean, pixelBox, reads, rgbOf, shootEach, discOf, inDisc, shotOrder, shotPreset, shotsRequested, shotsWanted, stepRequested, wallBeside,
  gateView, leafFace, maskOccluders, maskedLuma, pieceMeshes, addedPrograms, landmarkView, longIvyView, type ShotReading,
  S3_T15_VIEWS, GATE_DUSK_SEEN, deepView, nsCorridor, rescueCache, DEEP_LONG, DEEP_CLEAR, doorsOf, clearOfDoors,
} from '../../src/dev/shots';
import { SIDE_UNIT, edgeCells } from '../../src/core/grid';
import { YARD_GATES, placedShare } from '../../src/render/gfx/placedFog';
import { placeShare } from '../../src/render/maze/pure/shade';
import { trapCellOk } from '../../src/story/sites';
import { HUSK_FAR_DEPTHS, HUSK_FAR_VIEWS, huskDepths } from '../../src/dev/shots';
import { newRun } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import * as THREE from 'three';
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

test("the views Phase 4 needed after the new light come as one block after the views before them (R9-3), the later blocks after it", () => {
  const added = ['shaft-night', 'core-prop-night', 'vault-glyph-night', 'exit-day'];
  const i = SHOTS.indexOf('shaft-night');
  expect(i).toBe(SHOTS.indexOf('ending') + 1);
  expect(SHOTS.slice(i, i + added.length)).toEqual(added);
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

test('a night frame reads when it is neither black nor flat', () => {
  expect(reads({ mean: 0.04, p10: 0.01, p90: 0.06 })).toBe(true);
  expect(reads({ mean: 0.02, p10: 0.005, p90: 0.06 })).toBe(false); // too dark
  expect(reads({ mean: 0.04, p10: 0.03, p90: 0.05 })).toBe(false); // muddy
  expect(reads({ mean: 0, p10: 0, p90: 0 })).toBe(false); // black
  expect(reads({ mean: 0.1, p10: 0.1, p90: 0.1 })).toBe(false); // flat
  expect(reads({ mean: 0.3, p10: 0.05, p90: 0.6 })).toBe(false); // not a night
  // R8-6: from today's four night views (73c14cd), 0.85 x the smallest mean (0.0312, hide-night on Low) and the smallest
  // p90 - p10 (0.0499, corridor-night), each rounded down to 0.005; the top of the range stays.
  expect(NIGHT_FLOORS).toEqual({ mean: [0.025, 0.25], spread: 0.04 });
  // The ends of the range and the spread count as reading, at exactly the floors: p10 is 0, so p90 - p10 is the floor
  // itself and no subtraction rounds it over (0.14 - 0.1 is 0.04000000000000001). A hair past any end does not read.
  expect(reads({ mean: 0.025, p10: 0, p90: 0.04 })).toBe(true);
  expect(reads({ mean: 0.25, p10: 0, p90: 0.04 })).toBe(true);
  expect(reads({ mean: 0.0249, p10: 0, p90: 0.04 })).toBe(false);
  expect(reads({ mean: 0.2501, p10: 0, p90: 0.04 })).toBe(false);
  expect(reads({ mean: 0.1, p10: 0, p90: 0.0399 })).toBe(false);
});

test('rgbOf: a crop\'s mean colour over 255, to 4 places; black for no pixels', () => {
  expect(rgbOf(new Uint8ClampedArray([255, 0, 51, 255, 0, 255, 51, 255]))).toEqual([0.5, 0.5, 0.2]);
  expect(rgbOf(new Uint8ClampedArray([1, 2, 3, 255]))).toEqual([0.0039, 0.0078, 0.0118]);
  expect(rgbOf(new Uint8ClampedArray(0))).toEqual([0, 0, 0]);
});

test('periodMean: each crop\'s mean luma and colour over the frames read (F1-3); none without crops', () => {
  const at = (mean: number, g: number): ShotReading => ({
    mean: 0.1, p10: 0, p90: 0.2, centre: 0.1, calls: 9, reads: true,
    crops: { husk: { mean, p10: 0, p90: 0, rgb: [0.1, g, 0.1], box: { x: 0, y: 0, w: 2, h: 2 } } },
  });
  expect(periodMean([at(0.1, 0.2), at(0.2, 0.4), at(0.3, 0.3)])).toEqual({ frames: 3, crops: { husk: { mean: 0.2, rgb: [0.1, 0.3, 0.1] } } });
  expect(periodMean([{ mean: 0.1, p10: 0, p90: 0.2, centre: 0.1, calls: 9, reads: true }])).toBeUndefined();
  expect(periodMean([])).toBeUndefined();
});

test('farFrom: a jump away from the point in the sky\'s light, the far end of the day by day and noon otherwise (M-3)', () => {
  expect(farFrom({ day: 2, phase: 'day', t: 10 })).toEqual({ day: 2, phase: 'day', t: CONFIG.DAY * 0.95 });
  expect(farFrom({ day: 2, phase: 'day', t: CONFIG.DAY * 0.7 })).toEqual({ day: 2, phase: 'day', t: CONFIG.DAY * 0.05 });
  for (const phase of ['dusk', 'night', 'dawn'] as const) expect(farFrom({ day: 3, phase, t: 4 })).toEqual({ day: 3, phase: 'day', t: CONFIG.DAY / 2 });
});

describe('the Husk views\' corridor (M-7): on a maze walled everywhere but where each test opens it', () => {
  // Far from the Yard (rows and columns 60..94) and from the grid's edge.
  const START = cellIdx(10, 10);
  const shut = (): Uint8Array => new Uint8Array(EDGE_COUNT).fill(1);
  /** Opens `steps` steps on from `cell` toward `d`, and returns the cell it ends in. */
  const dig = (walls: Uint8Array, cell: number, d: Dir, steps: number): number => {
    let c = cell;
    for (let i = 0; i < steps; i++) {
      walls[edgeOfSide(c, d)] = 0;
      c = neighbor(c, d);
    }
    return c;
  };

  test('openSteps counts the steps while the way is open: 0 at a shut side and at the grid\'s edge', () => {
    const walls = shut();
    dig(walls, START, 'E', 3);
    expect(openSteps(walls, START, 'E')).toBe(3);
    expect(openSteps(walls, neighbor(START, 'E'), 'E')).toBe(2);
    expect(openSteps(walls, START, 'N')).toBe(0);
    expect(openSteps(shut().fill(0), cellIdx(CONFIG.GRID - 3, 10), 'E')).toBe(2); // two cells to the edge, then none
  });

  test('wallBeside: the shut side of the cell just past the Husk, the left first, its crop clear of that cell\'s corners', () => {
    const walls = shut();
    dig(walls, START, 'E', 6);
    // 10 m east: the cell 3 on (10..14 m), its crop's middle 0.7 m in from its near corner; facing east, the left is north.
    expect(wallBeside(walls, START, 'E', 10)).toEqual({ side: 'N', along: 10.7 });
    // 20 m: the cell 5 on (18..22 m) holds 20 m itself.
    expect(wallBeside(walls, START, 'E', 20)).toEqual({ side: 'N', along: 20 });
    // The left open: the right, south.
    walls[edgeOfSide(cellIdx(13, 10), 'N')] = 0;
    expect(wallBeside(walls, START, 'E', 10)).toEqual({ side: 'S', along: 10.7 });
    // Both open: none.
    walls[edgeOfSide(cellIdx(13, 10), 'S')] = 0;
    expect(wallBeside(walls, START, 'E', 10)).toBeNull();
  });

  test('huskCorridor: the nearest cell by open steps with a straight run past 20 m and a wall level with 10 m and 20 m', () => {
    const walls = shut();
    expect(huskCorridor(walls, START)).toBeNull();
    // Six steps east from the start: 22 m, the Husk's cell at 20 m and one more.
    dig(walls, START, 'E', 6);
    expect(huskCorridor(walls, START)).toEqual({ cell: START, d: 'E' });
    // Five are too few; the corridor two steps south of the start, six long, is the nearest then.
    const short = shut();
    dig(short, START, 'E', 5);
    const south = dig(short, START, 'S', 2);
    dig(short, south, 'W', 6);
    expect(huskCorridor(short, START)).toEqual({ cell: south, d: 'W' });
    // No wall level with 10 m: open both sides of the cell 3 on.
    const bare = shut();
    dig(bare, START, 'E', 6);
    bare[edgeOfSide(cellIdx(13, 10), 'N')] = bare[edgeOfSide(cellIdx(13, 10), 'S')] = 0;
    expect(huskCorridor(bare, START)).toBeNull();
  });

  test('huskCorridor with the far views\' depths: a straight run past 36 m and a wall level with 30, 34 and 36 m', () => {
    const walls = shut();
    // Nine steps east: 36 m, the Husk's cell at 36 m but not the one past it. The near views' corridor all the same.
    const end = dig(walls, START, 'E', 9);
    expect(huskCorridor(walls, START, HUSK_FAR_DEPTHS)).toBeNull();
    expect(huskCorridor(walls, START)).toEqual({ cell: START, d: 'E' });
    // The tenth: 40 m.
    dig(walls, end, 'E', 1);
    expect(huskCorridor(walls, START, HUSK_FAR_DEPTHS)).toEqual({ cell: START, d: 'E' });
    // No wall level with 34 m and 36 m: open both sides of the cell 9 on (34..38 m), where their crops fall; looking back
    // west from the run's far end the same is the cell 9 on that way, so it is opened too.
    for (const col of [19, 11]) walls[edgeOfSide(cellIdx(col, 10), 'N')] = walls[edgeOfSide(cellIdx(col, 10), 'S')] = 0;
    expect(huskCorridor(walls, START, HUSK_FAR_DEPTHS)).toBeNull();
    expect(huskCorridor(walls, START)).toEqual({ cell: START, d: 'E' }); // the near views do not look there
  });

  test('nearestBy: the first cell by open steps that the test takes, not the start, and the way the last step went', () => {
    const walls = shut();
    const end = dig(walls, START, 'E', 2);
    const bend = dig(walls, end, 'S', 1);
    expect(nearestBy(walls, START, (c) => c === bend)).toEqual({ cell: bend, from: 'S' });
    expect(nearestBy(walls, START, (c) => c === end)).toEqual({ cell: end, from: 'E' });
    expect(nearestBy(walls, START, (c) => c === START)).toBeNull(); // the start is never its own answer
    expect(nearestBy(walls, START, () => false)).toBeNull();
    // Never through the Yard: a cell past one is not reached.
    const yard = shut(), gate = cellIdx(MID, CONFIG.YARD_MIN - 1);
    const inside = dig(yard, gate, 'S', 1), beyond = dig(yard, inside, 'E', 1);
    expect(nearestBy(yard, gate, (c) => c === beyond)).toBeNull();
  });
});

test("Task 9's far views: a Husk at 30, 34 and 36 m at night with the lantern out (huskAt), down a corridor the bench's seed has", () => {
  expect(HUSK_FAR_VIEWS).toEqual(['husk-night-30', 'husk-night-34', 'husk-night-36']);
  expect(HUSK_FAR_DEPTHS).toEqual([30, 34, 36]);
  // Among the views, once each. scripts/shots.mjs names each picture from its SHOT line, so the order is not pinned.
  for (const v of HUSK_FAR_VIEWS) expect(SHOTS.filter((n) => n === v)).toEqual([v]);
  expect(shotsWanted('?shots=1&only=husk-night-36,husk-night-30')).toEqual(['husk-night-30', 'husk-night-36']);
  // Each is huskAt(NIGHT, m), the near views' night with the lantern out (huskAt's default), and so stage 1b's crops.
  const src = readFileSync(new URL('../../src/dev/shots.ts', import.meta.url), 'utf8');
  HUSK_FAR_DEPTHS.forEach((m, i) => expect(src).toContain(`'${HUSK_FAR_VIEWS[i]}': huskAt(NIGHT, ${m}),`));
  for (const m of [10, 20]) expect(src).toContain(`'husk-night-${m}': huskAt(NIGHT, ${m}),`);
  // huskAt stands a far view's Husk down a corridor of the far depths, and the near views' down their own as before.
  for (const m of HUSK_FAR_DEPTHS) expect(huskDepths(m)).toBe(HUSK_FAR_DEPTHS);
  for (const m of [10, 20]) expect(huskDepths(m)).toEqual([10, 20]);
  // The bench's seed, at the views' night (day 1, a second after the rise), has one, so no far view is skipped there.
  const world = createWorld(BENCH_SEED), tp = { day: 1, phase: 'night' as const, t: CONFIG.NIGHTS.riseAt + 1 };
  const walls = wallsAt(world, tp, newRun()), far = huskCorridor(walls, cellIdx(MID, CONFIG.YARD_MIN - 1), HUSK_FAR_DEPTHS);
  expect(far).not.toBeNull();
  expect(openSteps(walls, far!.cell, far!.d)).toBeGreaterThanOrEqual(10);
  for (const m of HUSK_FAR_DEPTHS) expect(wallBeside(walls, far!.cell, far!.d, m)).not.toBeNull();
});

test('R8-1: the night views measured against today, appended at the end of the views', () => {
  expect(NIGHT_TODAY_VIEWS).toEqual([
    'page-night-5', 'page-night-15', 'husk-night-10', 'husk-night-20', 'husk-night-10-lantern', 'husk-night-20-lantern',
  ]);
  const after = T8_PREVIEWS.length + T13_VIEWS.length + T14_VIEWS.length + S3_T14_VIEWS.length + S3_T15_VIEWS.length;
  expect(SHOTS.slice(-NIGHT_TODAY_VIEWS.length - after, -after)).toEqual(NIGHT_TODAY_VIEWS);
  expect(shotsWanted('?shots=1&only=husk-night-20-lantern,page-night-5')).toEqual(['page-night-5', 'husk-night-20-lantern']);
});

test("Task 8's previews come next: the story's dark at night, the burn's Husk, and EMBER's gate and burrow", () => {
  expect(T8_PREVIEWS).toEqual(['story-dark-night', 'husk-burns', 'ember-gate', 'ember-burrow']);
  const later = T13_VIEWS.length + T14_VIEWS.length + S3_T14_VIEWS.length + S3_T15_VIEWS.length;
  expect(SHOTS.slice(-T8_PREVIEWS.length - later, -later)).toEqual(T8_PREVIEWS);
});

test("stage 2 Task 13's story views come next: the runner test's intro from its post, on Mara and down the course", () => {
  expect(T13_VIEWS).toEqual(['story-post', 'story-post-course']);
  const later = T14_VIEWS.length + S3_T14_VIEWS.length + S3_T15_VIEWS.length;
  expect(SHOTS.slice(-T13_VIEWS.length - later, -later)).toEqual(T13_VIEWS);
  expect(shotsWanted('?shots=1&only=story-post-course,story-post')).toEqual(['story-post', 'story-post-course']);
});

test("stage 2 Task 14's compile checks come next: the fields sown and ripe, and the cage's first rise", () => {
  expect(T14_VIEWS).toEqual(['fields-sown', 'fields-ripe', 'cage-rise']);
  const later = S3_T14_VIEWS.length + S3_T15_VIEWS.length;
  expect(SHOTS.slice(-T14_VIEWS.length - later, -later)).toEqual(T14_VIEWS);
  expect(shotsWanted('?shots=1&only=cage-rise,fields-sown')).toEqual(['fields-sown', 'cage-rise']);
});

test("stage 3 Task 14's views come next: the maze's first minute (a compile check), a shut gate at 5 m by lantern, a landmark's foot, the longest ivy, a story prop by day", () => {
  expect(S3_T14_VIEWS).toEqual(['maze-programs', 'gate-night-5-lantern', 'landmark-day', 'ivy-long-day', 'core-prop-day']);
  expect(SHOTS.slice(-S3_T14_VIEWS.length - S3_T15_VIEWS.length, -S3_T15_VIEWS.length)).toEqual(S3_T14_VIEWS);
  expect(shotsWanted('?shots=1&only=maze-programs')).toEqual(['maze-programs']);
  expect(shotsWanted('?shots=1&only=gate-night-5-lantern')).toEqual(['gate-night-5-lantern']);
  expect(shotsWanted('?shots=1&only=ivy-long-day,landmark-day')).toEqual(['landmark-day', 'ivy-long-day']);
});

describe('stage 3 Task 14\'s picture checks (fix round 1): on a maze walled everywhere but where opened', () => {
  const shut = (): Uint8Array => new Uint8Array(EDGE_COUNT).fill(1);
  const open = (walls: Uint8Array, cell: number, d: Dir): void => void (walls[edgeOfSide(cell, d)] = 0);
  const from = cellIdx(MID, CONFIG.YARD_MIN - 1);
  const FACE = WALL_FACE;

  test('landmarkView (F-8): the nearest landmark on one wall, corners skipped, straight on at its foot from across its cell', () => {
    const near = cellIdx(MID + 1, CONFIG.YARD_MIN - 2), far = cellIdx(MID + 6, CONFIG.YARD_MIN - 6);
    expect(landmarkView([near], ['NE'], shut(), from)).toBeNull(); // in a corner
    const walls = shut();
    let v = landmarkView([near, far], ['NE', 'N'], walls, from)!;
    expect(v.index).toBe(1);
    // walled behind: the eye backs off to the clearance from the cell's far face, facing north, looking down at the foot
    const c = cellCenter(far);
    expect(v.x).toBeCloseTo(c.x, 9);
    expect(v.z - c.z).toBeCloseTo(FACE - 0.5, 9);
    expect(v.yaw).toBeCloseTo(0, 9);
    expect(v.pitch).toBeLessThan(0);
    expect(v.pitch).toBeCloseTo(Math.atan2(0.9 - CONFIG.PLAYER.eye, FACE + (FACE - 0.5)), 9);
    // open behind it: back up to 4 m from the cell's middle
    open(walls, far, 'S');
    v = landmarkView([near, far], ['NE', 'N'], walls, from)!;
    expect(v.z - c.z).toBeCloseTo(4, 9);
    // an east wall's: facing east, backed off west
    v = landmarkView([far], ['E'], walls, from)!;
    expect(v.yaw).toBeCloseTo(Math.PI / 2, 9);
    expect(c.x - v.x).toBeCloseTo(FACE - 0.5, 9);
  });

  test('longIvyView (ledger 161): the longest hanging curtain on a face along a straight corridor, from two cells down it, looking back', () => {
    const a = cellIdx(MID + 3, CONFIG.YARD_MIN - 10), b = cellIdx(MID - 4, CONFIG.YARD_MIN - 20);
    const faces = [{ cell: a, side: 'N' as Dir, reach: 20 }, { cell: b, side: 'E' as Dir, reach: 28 }];
    expect(longIvyView(faces, shut())).toBeNull(); // no corridor along either face
    const walls = shut();
    open(walls, a, 'W');
    open(walls, neighbor(a, 'W'), 'W'); // two cells west along a's north face
    let v = longIvyView(faces, walls)!;
    expect(v.face).toBe(0);
    const e = cellCenter(neighbor(neighbor(a, 'W'), 'W'));
    expect([v.x, v.z]).toEqual([e.x, e.z]);
    expect(v.yaw).toBeCloseTo(Math.PI / 2, 9); // looking back east, the curtain on the left wall ahead
    // the longer one, once its corridor runs two cells (south along its east face)
    open(walls, b, 'S');
    expect(longIvyView(faces, walls)!.face).toBe(0); // one cell is not enough
    open(walls, neighbor(b, 'S'), 'S');
    v = longIvyView(faces, walls)!;
    expect(v.face).toBe(1);
    const f = cellCenter(neighbor(neighbor(b, 'S'), 'S'));
    expect([v.x, v.z]).toEqual([f.x, f.z]);
    expect(v.yaw).toBeCloseTo(0, 9); // looking back north
  });
});

test('maze-programs counts its before ahead of its first frame: shot alone on a fresh page, right after the run\'s compile', () => {
  const text = source('dev/shots.ts');
  const start = text.indexOf("'maze-programs': async (game) => {");
  expect(start).toBeGreaterThan(-1);
  const view = text.slice(start, text.indexOf('\n    },\n', start));
  const firstAwait = view.indexOf('await ');
  expect(firstAwait).toBeGreaterThan(-1);
  for (const read of ['programsBefore = programCount(game);', 'programsSeen = programsOf(game);']) {
    expect(view.indexOf(read), read).toBeGreaterThan(-1);
    expect(view.indexOf(read), read).toBeLessThan(firstAwait);
  }
});

test('addedPrograms names the programs made since `before` (by identity), each by its shader and its cache key\'s end', () => {
  const p = (name: string, cacheKey: string): { name: string; cacheKey: string } => ({ name, cacheKey });
  const wall = p('MeshStandardMaterial', 'a,b,c,mz:wall'), floor = p('MeshStandardMaterial', 'a,b,c,mz:floor');
  const before = [wall, floor];
  expect(addedPrograms(before, [wall, floor])).toEqual([]);
  expect(addedPrograms(before, [floor])).toEqual([]); // one released: nothing made
  const mist = p('ShaderMaterial', `${'x'.repeat(80)},mz:mist-sheet`);
  expect(addedPrograms(before, [wall, mist, floor])).toEqual([`ShaderMaterial …${mist.cacheKey.slice(-48)}`]);
  expect(addedPrograms(before, [wall, p('MeshStandardMaterial', 'a,b,c,mz:wall')])).toHaveLength(1); // a new program, same key
});

test("stage 3 Task 15's views come last: the dusk deep in a corridor, level and looking up, through a gate, the Yard's wall tops, a north-south corridor at noon and morning, the rescue's dawn at the scene's dark and lighter, and a long corridor's dusk clear of every door", () => {
  expect(S3_T15_VIEWS).toEqual([
    'maze-dusk', 'maze-dusk-up', 'gate-dusk', 'yard-dusk-tops', 'corridor-ns-noon', 'corridor-ns-morning', 'rescue-dawn-30', 'rescue-dawn-70',
    'corridor-dusk-deep',
  ]);
  expect(SHOTS.slice(-S3_T15_VIEWS.length)).toEqual(S3_T15_VIEWS);
  expect(shotsWanted('?shots=1&only=gate-dusk,maze-dusk')).toEqual(['maze-dusk', 'gate-dusk']);
  // the rescue's dawn is dawnSafe as the story plays it: its lights cue 0.3, then 0.7 (story/scenes/act2.ts)
  const src = source('dev/shots.ts');
  expect(src).toContain("'rescue-dawn-30': rescueDawn(0.3),");
  expect(src).toContain("'rescue-dawn-70': rescueDawn(0.7),");
  const act2 = source('story/scenes/act2.ts');
  expect(act2).toContain("{ t: 0, kind: 'lights', level: 0.3, over: 0 },");
  expect(act2).toContain("{ t: 0.4, kind: 'lights', level: 0.7, over: 10 },");
});

describe('stage 3 Task 15\'s views: on a maze walled everywhere but where opened', () => {
  const shut = (): Uint8Array => new Uint8Array(EDGE_COUNT).fill(1);
  const open = (walls: Uint8Array, cell: number, d: Dir): void => void (walls[edgeOfSide(cell, d)] = 0);
  const from = cellIdx(MID, CONFIG.YARD_MIN - 1);
  /** Opens the way from `cell` `n` steps toward `d`; the cell it ends in. */
  const run = (walls: Uint8Array, cell: number, d: Dir, n: number): number => {
    for (let i = 0; i < n; i++, cell = neighbor(cell, d)) open(walls, cell, d);
    return cell;
  };
  const full = (cell: number): boolean => { const c = cellCenter(cell); return placeShare(c.x, c.z) === 1; };

  test('deepView: the nearest cell in the corridor\'s full fog with a straight way on, not back, of `run` steps; looking down the longest', () => {
    expect(deepView(shut(), from, 3)).toBeNull();
    const walls = shut();
    const a = run(walls, from, 'N', 2); // two cells in: placeShare under 1, and nothing longer than 2 on
    expect(full(a)).toBe(false);
    expect(deepView(walls, from, 3)).toBeNull();
    const b = run(walls, a, 'N', 1); // 12 m in: the fog full, and the way on north is shut
    expect(full(b)).toBe(true);
    run(walls, b, 'E', 3);
    run(walls, b, 'W', 4);
    expect(deepView(walls, from, 3)).toEqual({ cell: b, d: 'W' }); // the longer way on; back south never counts
    expect(deepView(walls, from, 5)).toBeNull();
    run(walls, neighbor(b, 'E'), 'N', 6); // a longer way on from the next cell: still the nearer cell
    expect(deepView(walls, from, 3)).toEqual({ cell: b, d: 'W' });
  });

  test('nsCorridor: the nearest cell in the full fog with `ahead` steps open north and `behind` south, so no wall across shades it', () => {
    expect(nsCorridor(shut(), from, 4, 3)).toBeNull();
    const walls = shut();
    const top = run(walls, from, 'N', 10);
    const at = nsCorridor(walls, from, 4, 3)!;
    expect(full(at)).toBe(true);
    let c = at, behind = 0, ahead = 0;
    for (; c !== from; c = neighbor(c, 'S')) behind++;
    for (c = at; c !== top; c = neighbor(c, 'N')) ahead++;
    expect(behind).toBeGreaterThanOrEqual(3);
    expect(ahead).toBeGreaterThanOrEqual(4);
    expect(nsCorridor(walls, from, 11, 0)).toBeNull();
  });

  test('rescueCache: the nearest dead end the story could cache in, in the full fog, its way out straight for `out` steps', () => {
    const walls = shut();
    const end = run(walls, from, 'N', 6); // a dead end 6 cells north of the gate's outside cell
    expect(rescueCache(walls, from, 2, () => true)).toBe(end);
    expect(rescueCache(walls, from, 2, (c) => c !== end)).toBeNull(); // the story's barred cells are kept out
    expect(rescueCache(walls, from, 7, () => true)).toBeNull();
    run(walls, end, 'E', 1); // no longer a dead end: its east neighbour is one, but its way out runs a single step
    expect(rescueCache(walls, from, 2, () => true)).toBeNull();
  });

  test('corridor-dusk-deep is the last view, and no view before it moves, in SHOTS or in the order they are shot (shotOrder)', () => {
    expect(SHOTS.at(-1)).toBe('corridor-dusk-deep');
    expect(SHOTS.filter((n) => n === 'corridor-dusk-deep')).toHaveLength(1);
    const before = SHOTS.slice(0, -1); // SHOTS as it was
    expect(shotOrder(SHOTS).slice(-2)).toEqual(['corridor-dusk-deep', 'ending']); // shot last before the ending
    expect(shotOrder(SHOTS).filter((n) => n !== 'corridor-dusk-deep')).toEqual(shotOrder(before));
  });

  test('deepView takes the cells it may stand in (`ok`); without one, the corridor\'s full fog as before (maze-dusk)', () => {
    const walls = shut();
    const a = run(walls, from, 'N', 3); // 12 m in: the full fog
    run(walls, a, 'W', 3);
    const b = run(walls, a, 'E', 1);
    run(walls, b, 'N', 4);
    expect(deepView(walls, from, 3)).toEqual({ cell: a, d: 'W' });
    expect(deepView(walls, from, 3, (c) => c !== a)).toEqual({ cell: b, d: 'N' }); // a kept out: the next with a way on
    expect(deepView(walls, from, 3, () => false)).toBeNull();
  });

  test('clearOfDoors: in the corridor\'s own placed fog and DEEP_CLEAR m or more from every door; doorsOf: the Yard\'s four gates, the exit and the core door', () => {
    expect(DEEP_CLEAR).toBe(20);
    const world = createWorld(BENCH_SEED), doors = doorsOf(world);
    const { cell, side } = world.exit, e = cellCenter(cell), [ux, uz] = SIDE_UNIT[side];
    const [p, q] = edgeCells(world.base.sealed.door).map(cellCenter);
    expect(doors).toEqual([...YARD_GATES, { x: e.x + ux * (CONFIG.CELL / 2), z: e.z + uz * (CONFIG.CELL / 2) }, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }]);
    const exitIn = cell, coreIn = edgeCells(world.base.sealed.door)[0];
    expect(clearOfDoors(doors, exitIn)).toBe(false); // the exit's own cell, 2 m from its door
    expect(clearOfDoors(doors, coreIn)).toBe(false);
    expect(clearOfDoors(doors, from)).toBe(false); // outside the north gate
    expect(clearOfDoors(doors, cellIdx(MID, CONFIG.YARD_MIN - 6))).toBe(true); // 22 m out: the corridor's own fog, the gate 22 m off
    expect(clearOfDoors(doors, cellIdx(MID, CONFIG.YARD_MIN - 5))).toBe(false); // 18 m out: under 20
  });

  test('on the shots\' seed, at dusk, corridor-dusk-deep stands 20 m or more from every gate, the exit and the core door, in the corridor\'s own fog, looking down DEEP_LONG steps or more', () => {
    expect(DEEP_LONG).toBeGreaterThanOrEqual(8); // a long corridor, as maze-dusk.jpg looks down: 32 m or more
    const world = createWorld(BENCH_SEED), walls = wallsAt(world, { day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 }, newRun());
    const v = deepView(walls, from, DEEP_LONG, (c) => clearOfDoors(doorsOf(world), c))!;
    expect(v).not.toBeNull();
    const at = cellCenter(v.cell);
    // every door, worked out here and not through doorsOf: the Yard's gates, the exit's door on its outer wall, the core door
    const { cell, side } = world.exit, e = cellCenter(cell), [ux, uz] = SIDE_UNIT[side];
    const [p, q] = edgeCells(world.base.sealed.door).map(cellCenter);
    const doors = [...YARD_GATES, { x: e.x + ux * 2, z: e.z + uz * 2 }, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }];
    const nearest = Math.min(...doors.map((g) => Math.hypot(at.x - g.x, at.z - g.z)));
    expect(nearest).toBeGreaterThanOrEqual(20);
    expect(placedShare(at.x, at.z)).toBe(1);
    expect(openSteps(walls, v.cell, v.d)).toBeGreaterThanOrEqual(DEEP_LONG);
  });

  test('on the shots\' seed, at the views\' times, every one finds its place: so none is skipped', () => {
    const world = createWorld(BENCH_SEED), run1 = newRun();
    const at = (phase: 'day' | 'dusk' | 'dawn', t: number) => wallsAt(world, { day: 1, phase, t }, run1);
    const dusk = at('dusk', CONFIG.DUSK / 3);
    const deep = deepView(dusk, from, 3)!;
    expect(deep).not.toBeNull();
    expect(full(deep.cell)).toBe(true);
    expect(gateView(world.base.gateEdges, dusk, GATE_DUSK_SEEN)).not.toBeNull();
    for (const t of [CONFIG.DAY * 0.1, CONFIG.DAY * 0.5]) expect(nsCorridor(at('day', t), from, 4, 3)).not.toBeNull();
    const dawn = at('dawn', 0);
    const cache = rescueCache(dawn, from, 2, (c) => trapCellOk(world, dawn, c));
    expect(cache).not.toBeNull();
    expect(full(cache!)).toBe(true);
  });
});

describe('the shut gate at 5 m (stage 3 Task 14\'s Step 8 check, desktop-3a\'s ruling): on a maze walled everywhere but where opened', () => {
  const MIDDLE = (CONFIG.YARD_MIN + CONFIG.YARD_MAX) / 2;
  // the gates as mazeGen places them: each in the middle of a side of the Yard
  const gates: Record<Dir, number> = {
    N: edgeOfSide(cellIdx(MIDDLE, CONFIG.YARD_MIN), 'N'), E: edgeOfSide(cellIdx(CONFIG.YARD_MAX, MIDDLE), 'E'),
    S: edgeOfSide(cellIdx(MIDDLE, CONFIG.YARD_MAX), 'S'), W: edgeOfSide(cellIdx(CONFIG.YARD_MIN, MIDDLE), 'W'),
  };
  const northOut = cellIdx(MIDDLE, CONFIG.YARD_MIN - 1), eastOut = cellIdx(CONFIG.YARD_MAX + 1, MIDDLE);
  const shut = (): Uint8Array => new Uint8Array(EDGE_COUNT).fill(1);
  const open = (walls: Uint8Array, cell: number, d: Dir): void => void (walls[edgeOfSide(cell, d)] = 0);
  const half = CONFIG.CELL / 2;

  test('no gate whose way out runs straight far enough: none', () => {
    expect(gateView(gates, shut(), 5)).toBeNull();
  });

  test('the first gate in DIRS order whose way runs on: 5 m out from its line, facing it, the eye clear of the walls', () => {
    const walls = shut();
    open(walls, eastOut, 'E');
    let v = gateView(gates, walls, 5)!;
    const e = cellCenter(eastOut);
    expect(v.gate).toBe('E');
    expect(v.x - (e.x - half)).toBeCloseTo(5, 9); // the gate's line is the outside cell's west side
    expect(v.z).toBeCloseTo(e.z, 9);
    expect(v.yaw).toBeCloseTo(DIRS.indexOf('W') * (Math.PI / 2), 9);
    open(walls, northOut, 'N');
    v = gateView(gates, walls, 5)!;
    const n = cellCenter(northOut);
    expect(v.gate).toBe('N');
    expect([v.x, n.z + half - v.z]).toEqual([n.x, 5]);
    expect(v.yaw).toBeCloseTo(Math.PI, 9); // facing south
    // 8 m stands the eye 6 m out from the outside cell's middle: past one open step less the clearance, so neither will do
    expect(gateView(gates, walls, 8)).toBeNull();
    open(walls, neighbor(eastOut, 'E'), 'E');
    expect(gateView(gates, walls, 8)?.gate).toBe('E');
  });

  test('the walls beside, one a side across: the outside cell\'s own wall by the gate, past its corner post, where it is shut', () => {
    const walls = shut();
    open(walls, northOut, 'N');
    const n = cellCenter(northOut), v = gateView(gates, walls, 5)!;
    expect(v.walls.map((w) => w.side)).toEqual(['E', 'W']);
    for (const { side, points } of v.walls) {
      for (const p of points) {
        expect(p.x).toBeCloseTo(n.x + (side === 'E' ? WALL_FACE : -WALL_FACE), 9);
        expect(n.z + half - p.z).toBeGreaterThan(CONFIG.WALL_T / 2 + 0.2); // clear of the post at the gate's corner
        expect(n.z + half - p.z).toBeLessThan(2);
        expect([0.8, 2.2]).toContain(p.y);
      }
    }
  });

  test('the walls beside: the Yard\'s wall on the gate\'s own face, past the post, on a side the outside cell is open on', () => {
    const walls = shut();
    open(walls, northOut, 'N');
    open(walls, northOut, 'W');
    const n = cellCenter(northOut), v = gateView(gates, walls, 5)!;
    const west = v.walls.find((w) => w.side === 'W')!.points, east = v.walls.find((w) => w.side === 'E')!.points;
    for (const p of west) {
      expect(p.z).toBeCloseTo(n.z + WALL_FACE, 9); // the Yard wall's outer face, the gate's line less half a wall
      expect(n.x - p.x).toBeGreaterThan(half + CONFIG.WALL_T / 2 + 0.2); // west, past the corner post
      expect(n.x - p.x).toBeLessThan(CONFIG.CELL + half);
    }
    for (const p of east) expect(p.x).toBeCloseTo(n.x + WALL_FACE, 9); // still shut on the east: its own wall
  });

  test('leafFace: the shut leaves\' face toward the gate\'s way out, inset from each end, over the band', () => {
    const box = { min: { x: -2.3, y: 0, z: -0.25 }, max: { x: 2.3, y: 30, z: 0.25 } };
    const north = leafFace(box, 'N', 0.8, 2.2, 0.7);
    expect(new Set(north.map((p) => p.z))).toEqual(new Set([-0.25]));
    expect(north.map((p) => p.x).sort((a, b) => a - b)).toEqual([-1.6, -1.6, 1.6, 1.6].map((x) => expect.closeTo(x, 9)));
    expect(new Set(north.map((p) => p.y))).toEqual(new Set([0.8, 2.2]));
    const east = leafFace({ min: { x: -0.25, y: 0, z: -2.3 }, max: { x: 0.25, y: 30, z: 2.3 } }, 'E', 0.8, 2.2, 0.7);
    expect(new Set(east.map((p) => p.x))).toEqual(new Set([0.25]));
    expect(Math.max(...east.map((p) => p.z))).toBeCloseTo(1.6, 9);
  });
});

describe('pixelBox: the canvas pixels a box of world points covers (R8-1\'s crops)', () => {
  // A camera at the origin looking down -z, 90 degrees each way on a square 200 x 200 canvas: a point at depth 1 is
  // 100 px from the centre for each metre to the side.
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  camera.updateMatrixWorld();
  const vp = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
  const square = (x0: number, y0: number, x1: number, y1: number, z: number) => [
    { x: x0, y: y0, z }, { x: x1, y: y0, z }, { x: x0, y: y1, z }, { x: x1, y: y1, z },
  ];

  test('a square in front of the camera: the box round it, y down the canvas, whole pixels', () => {
    expect(pixelBox(square(-0.5, -0.5, 0.5, 0.5, -1), vp, 200, 200)).toEqual({ x: 50, y: 50, w: 100, h: 100 });
    expect(pixelBox(square(0.2, 0.1, 0.4, 0.3, -2), vp, 200, 200)).toEqual({ x: 110, y: 85, w: 10, h: 10 });
    // Off-centre, not on whole pixels: the box takes every pixel it touches.
    expect(pixelBox(square(0.001, 0.001, 0.104, 0.104, -1), vp, 200, 200)).toEqual({ x: 100, y: 89, w: 11, h: 11 });
  });

  test('clipped to the canvas, and null off it or behind the camera', () => {
    expect(pixelBox(square(0.5, -0.5, 2, 0.5, -1), vp, 200, 200)).toEqual({ x: 150, y: 50, w: 50, h: 100 });
    expect(pixelBox(square(2, -0.5, 3, 0.5, -1), vp, 200, 200)).toBeNull();
    expect(pixelBox(square(-0.5, -0.5, 0.5, 0.5, 1), vp, 200, 200)).toBeNull(); // behind
    expect(pixelBox([], vp, 200, 200)).toBeNull();
  });

  test('discOf: the disc inscribed where the points fall, unrounded; null as pixelBox', () => {
    const at = (d: { cx: number; cy: number; rx: number; ry: number } | null) => [d!.cx, d!.cy, d!.rx, d!.ry].map((v) => Number(v.toFixed(4)));
    expect(at(discOf(square(-0.5, -0.5, 0.5, 0.5, -1), vp, 200, 200))).toEqual([100, 100, 50, 50]);
    expect(at(discOf(square(0.001, 0.001, 0.104, 0.104, -1), vp, 200, 200))).toEqual([105.25, 94.75, 5.15, 5.15]);
    expect(discOf(square(-0.5, -0.5, 0.5, 0.5, 1), vp, 200, 200)).toBeNull();
    expect(discOf([], vp, 200, 200)).toBeNull();
  });
});

describe('inDisc: a crop read as its disc (the Husk core\'s, fix round 1)', () => {
  /** A w x h RGBA crop, each pixel's red its x, green its y, blue 9 and alpha 255. */
  const crop = (w: number, h: number) => Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => [i / 4 % w, Math.floor(i / 4 / w), 9, 255][i % 4]);
  const pixels = (rgba: Uint8ClampedArray) => Array.from({ length: rgba.length / 4 }, (_, i) => [rgba[4 * i], rgba[4 * i + 1]].join(','));

  test('a pixel is in when its centre is: a 4 x 4 crop\'s disc leaves out its four corners only', () => {
    const got = pixels(inDisc(crop(4, 4), 4, 4, { cx: 2, cy: 2, rx: 2, ry: 2 }));
    expect(got).toHaveLength(12);
    for (const corner of ['0,0', '3,0', '0,3', '3,3']) expect(got).not.toContain(corner);
    expect(got.slice(0, 2)).toEqual(['1,0', '2,0']); // in order, row by row
  });

  test('the disc may sit anywhere and be an ellipse; a pixel just outside it is left out, and none in gives none', () => {
    expect(pixels(inDisc(crop(6, 4), 6, 4, { cx: 4.5, cy: 1.5, rx: 0.9, ry: 0.5 }))).toEqual(['4,1']);
    // (5.5, 1.5) is 1.0 across from the centre at rx 1: on the edge, so in; at rx 0.99, out.
    expect(pixels(inDisc(crop(6, 4), 6, 4, { cx: 4.5, cy: 1.5, rx: 1, ry: 0.1 }))).toEqual(['3,1', '4,1', '5,1']);
    expect(pixels(inDisc(crop(6, 4), 6, 4, { cx: 4.5, cy: 1.5, rx: 0.99, ry: 0.1 }))).toEqual(['4,1']);
    expect(inDisc(crop(4, 4), 4, 4, { cx: 2, cy: 2, rx: 0.1, ry: 0.1 })).toHaveLength(0);
  });
});

test('the people views are one block after every view before them, and the ending is still shot last', () => {
  const PEOPLE = [
    'people-breakfast', 'people-day', 'people-talk', 'people-low', 'people-cast', 'people-dusk', 'people-sit', 'people-night', 'people-scream',
    'people-crown',
  ] as const;
  const i = SHOTS.indexOf('people-breakfast');
  expect(SHOTS.slice(i, i + PEOPLE.length)).toEqual(PEOPLE);
  expect(i).toBeGreaterThan(SHOTS.indexOf('exit-day'));   // stage 1b Task 9's block stays before it, unchanged
  expect(SHOTS[0]).toBe('base-breakfast'); expect(shotOrder(SHOTS).at(-1)).toBe('ending');
});

test('lineUp puts people in rows facing the eye, centred, gap apart', () => {
  const p = lineUp({ x: 0, z: 0 }, 0, ['rook', 'mara', 'kit'], 2, 1);
  expect(p.map((q) => q.id)).toEqual(['rook', 'mara', 'kit']);
  // yaw 0 faces north (-z): all three 2 m north, 1 m apart, each turned back to the eye
  expect(p.map((q) => [q.x, q.z])).toEqual([[-1, -2], [0, -2], [1, -2]].map(([x, z]) => [expect.closeTo(x, 9), expect.closeTo(z, 9)]));
  for (const q of p) expect(yawToward(q.x, q.z, 0, 0)).toBeCloseTo(q.yaw, 9);
  expect(lineUp({ x: 0, z: 0 }, 0, CAST.map((c) => c.id), 5, 1, 9, 2).filter((q) => Math.abs(q.z + 7) < 1e-9)).toHaveLength(9);
});

test('lineUp: facing east the left of the line is north, every one idle, and a short last row is centred', () => {
  // yaw PI/2 faces east (+x): left to right as the eye sees them runs north (-z) to south (+z)
  const e = lineUp({ x: 10, z: 10 }, Math.PI / 2, ['rook', 'mara'], 3, 2);
  expect(e.map((q) => [q.x, q.z])).toEqual([[13, 9], [13, 11]].map(([x, z]) => [expect.closeTo(x, 9), expect.closeTo(z, 9)]));
  const rows = lineUp({ x: 0, z: 0 }, 0, ['rook', 'mara', 'kit'], 2, 1, 2, 3);
  expect(rows.map((q) => [q.x, q.z])).toEqual([[-0.5, -2], [0.5, -2], [0, -5]].map(([x, z]) => [expect.closeTo(x, 9), expect.closeTo(z, 9)]));
  expect(rows.every((q) => q.motion === 'idle')).toBe(true);
});

test('nobody is staged inside a building, a pen or the fire', () => {
  const spots = [...lineUp(PEOPLE_AT, PEOPLE_AT.yaw, ['rook', 'tamsin', 'mara'], 2.4, 0.9), ...lineUp(CAST_AT, CAST_AT.yaw, CAST.map((c) => c.id), 5, 1, 9, 2)];
  for (const s of spots) {
    for (const prop of BASE_PROPS) expect(distanceToBox(s, footprint(prop)), `${s.id} by ${prop.kind}`).toBeGreaterThan(0.6);
    expect(Math.hypot(s.x - CAMPFIRE.x, s.z - CAMPFIRE.z)).toBeGreaterThan(2);
  }
});

test('the low view\'s pair, 1.5 m ahead of the fireside spot, is open ground too', () => {
  for (const s of lineUp(PEOPLE_AT, PEOPLE_AT.yaw, ['bram', 'juno'], 1.5, 0.8)) {
    for (const prop of BASE_PROPS) expect(distanceToBox(s, footprint(prop)), `${s.id} by ${prop.kind}`).toBeGreaterThan(0.6);
    expect(Math.hypot(s.x - CAMPFIRE.x, s.z - CAMPFIRE.z)).toBeGreaterThan(2);
  }
});

test('the breakfast view stands where the player could, with nobody close, no body cut at the sides and faces toward the lens, at every second it may be shot', () => {
  const tp = { day: 1, phase: 'day', t: 30 } as const;
  for (const aspect of [1512 / 945, 16 / 9]) {
    const eye = breakfastEye(BENCH_SEED, tp, aspect);
    expect(breakfastEye(BENCH_SEED, tp, aspect)).toEqual(eye); // the same every time
    const track = posesTrack(BENCH_SEED, tp, 8, eye); // with the player standing there: walkers yield to them
    expect(track).toHaveLength(9);
    for (const prop of BASE_PROPS) expect(distanceToBox(eye, footprint(prop)), `by ${prop.kind}`).toBeGreaterThan(0.6);
    track.forEach((poses, k) => {
      const here = poses.filter((p) => p.onStage);
      expect(Math.min(...here.map((p) => Math.hypot(p.x - eye.x, p.z - eye.z))), `nearest at +${k} s`).toBeGreaterThanOrEqual(1.0);
      // at least three eaters turned to the lens (forward . way to the lens >= 0.5), their heads in the frame
      const facing = here.filter((p) => {
        if (p.activity !== 'eat' || p.gait !== 'still') return false;
        const to = Math.hypot(eye.x - p.x, eye.z - p.z);
        const dot = (Math.sin(p.yaw) * (eye.x - p.x) - Math.cos(p.yaw) * (eye.z - p.z)) / to;
        const head = project(eye, aspect, p.x, p.z, 1.49);
        return dot >= 0.5 && head !== null && Math.abs(head.nx) < 1 && Math.abs(head.ny) < 1;
      });
      expect(facing.length, `faces at +${k} s`).toBeGreaterThanOrEqual(3);
      expect(facesSeen(eye, aspect, poses).length).toBe(facing.length);
      // no body (0.5 m round: arms and hair) has one side in the frame and the other out: everyone standing still, and any mover within 10 m
      for (const p of here.filter((q) => q.gait === 'still' || Math.hypot(q.x - eye.x, q.z - eye.z) < 10)) {
        expect(cutBySide(eye, aspect, p), `${p.id} is cut at a side at +${k} s`).toBe(false);
      }
    });
    // aimed at the standing eaters' middle: the centre ray is within 0.1 m of a standing face's height (1.49) there
    const eaters = track[0].filter((p) => p.onStage && p.activity === 'eat' && p.gait === 'still');
    const mx = eaters.reduce((n, p) => n + p.x, 0) / eaters.length, mz = eaters.reduce((n, p) => n + p.z, 0) / eaters.length;
    const along = (mx - eye.x) * Math.sin(eye.yaw) - (mz - eye.z) * Math.cos(eye.yaw);
    expect(Math.abs(CONFIG.PLAYER.eye + along * Math.tan(eye.pitch) - 1.49)).toBeLessThan(0.1);
    expect(project(eye, aspect, mx, mz, 1.49)!.ny).toBeGreaterThan(-0.5);
    expect(project(eye, aspect, mx, mz, 1.49)!.ny).toBeLessThan(0.05);
    expect(Math.abs(project(eye, aspect, mx, mz, 1.49)!.nx)).toBeLessThan(0.05);
  }
});

test('project: straight ahead is the middle of the frame, a point behind the lens is none', () => {
  const eye = { x: 0, z: 0, yaw: 0, pitch: 0 };
  const mid = project(eye, 1.6, 0, -5, CONFIG.PLAYER.eye)!;
  expect(mid.nx).toBeCloseTo(0, 9); expect(mid.ny).toBeCloseTo(0, 9); expect(mid.depth).toBeCloseTo(5, 9);
  expect(project(eye, 1.6, 0, 5, 1.7)).toBeNull();
  expect(project(eye, 1.6, 3, -5, 1.7)!.nx).toBeGreaterThan(0); // east of a north-facing eye is the right
});

describe('the piece mask (stage 3 Task 14: corridor-night p10 read without the pieces, the controller\'s ruling)', () => {
  /** A w x h RGBA frame, each pixel grey `v(x, y)` (0..255). */
  const grey = (w: number, h: number, v: (x: number, y: number) => number): Uint8ClampedArray => {
    const out = new Uint8ClampedArray(4 * w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set([v(x, y), v(x, y), v(x, y), 255], 4 * (y * w + x));
    return out;
  };

  test('maskedLuma: a frame with no mask in reads as lumaOf does, every cell kept', () => {
    const frame = grey(4, 2, (x) => x * 60);
    expect(maskedLuma(frame, 4, 2, new Uint8Array(8 * 4), 8, 4)).toEqual({ ...lumaOf(frame), kept: 1 });
  });

  test('maskedLuma: the frame\'s cells a mask pixel falls in are left out, at the mask\'s own scale', () => {
    // a 4 x 2 frame, its right column black (the dark piece); the mask is 8 x 4, one pixel in at the right column's top cell
    // and one at its bottom cell: both cells go, and the p10 is the rest's
    const frame = grey(4, 2, (x) => (x === 3 ? 0 : 100 + x * 50));
    const mask = new Uint8Array(8 * 4);
    mask[0 * 8 + 7] = 1; // top-right cell (x 6..7, y 0..1)
    mask[3 * 8 + 6] = 1; // bottom-right cell (x 6..7, y 2..3)
    const kept = grey(3, 2, (x) => 100 + x * 50);
    expect(maskedLuma(frame, 4, 2, mask, 8, 4)).toEqual({ ...lumaOf(kept), kept: 0.75 });
    expect(lumaOf(frame).p10).toBe(0);
    expect(maskedLuma(frame, 4, 2, mask, 8, 4).p10).toBeGreaterThan(0.39);
  });

  test('maskedLuma: a mask over the whole frame keeps nothing', () => {
    expect(maskedLuma(grey(2, 2, () => 9), 2, 2, new Uint8Array(4).fill(1), 2, 2)).toEqual({ mean: 0, p10: 0, p90: 0, kept: 0 });
  });

  test('pieceMeshes: the gate leaves, the vault doors, the core door, the lock slabs and the plaques (F-7\'s pieces), not the marks', () => {
    const box = new THREE.BoxGeometry(), mat = new THREE.MeshBasicMaterial();
    const mesh = (name: string): THREE.Mesh => Object.assign(new THREE.Mesh(box, mat), { name });
    const glyph = (n: string) => {
      const group = new THREE.Group(), inner = new THREE.Group();
      const marks = [mesh(`${n} mark`), mesh(`${n} inner mark`)];
      group.add(mesh(`${n} plaque`), marks[0]);
      inner.add(mesh(`${n} inner plaque`), marks[1]);
      return { group, inner, marks, material: new THREE.MeshStandardMaterial(), pulsing: false };
    };
    const lock = Object.assign(new THREE.InstancedMesh(box, mat, 2), { name: 'lockSlabs' });
    const maze = {
      gateLeaves: [mesh('leaf 0'), mesh('leaf 1')], vaultDoors: [mesh('door 0')], coreDoor: mesh('core door'),
      locks: { mesh: lock }, vaultGlyphs: [glyph('vault 0')], coreGlyph: glyph('core'),
    };
    expect(pieceMeshes(maze).map((m) => m.name).sort()).toEqual([
      'core door', 'core inner plaque', 'core plaque', 'door 0', 'leaf 0', 'leaf 1', 'lockSlabs', 'vault 0 inner plaque', 'vault 0 plaque',
    ]);
  });

  test('maskOccluders: what stands in front of a piece in the frame, so the mask is the pieces as seen, not through walls', () => {
    const box = new THREE.BoxGeometry();
    const mesh = (name: string, mat: Partial<THREE.MeshBasicMaterial> = {}): THREE.Mesh =>
      Object.assign(new THREE.Mesh(box, Object.assign(new THREE.MeshBasicMaterial(), mat)), { name });
    const root = new THREE.Group(), hidden = new THREE.Group();
    const piece = mesh('piece');
    const otherLayer = mesh('other layer');
    otherLayer.layers.set(5);
    hidden.visible = false;
    hidden.add(mesh('in a hidden group'));
    const walls = Object.assign(new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), 3), { name: 'walls' });
    const husk = new THREE.SkinnedMesh(box, new THREE.MeshBasicMaterial());
    husk.name = 'husk';
    root.add(
      walls, husk, piece, hidden, otherLayer,
      mesh('mist sheet', { transparent: true }), mesh('ivy', { alphaTest: 0.5 }), mesh('sky', { depthWrite: false }),
      mesh('no colour', { colorWrite: false }), Object.assign(mesh('off'), { visible: false }),
      new THREE.Points(box, new THREE.PointsMaterial()),
    );
    expect(maskOccluders(root, [piece], new THREE.Layers()).map((m) => m.name).sort()).toEqual(['husk', 'walls']);
  });
});
