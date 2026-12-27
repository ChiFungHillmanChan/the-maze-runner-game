import { readFileSync } from 'node:fs';
import { newStory } from '../../src/story/state';
import { describe, expect, test, vi } from 'vitest';
import { drillRequested } from '../../src/dev/drill';
import { pageBody, source } from './mainPages';
import { BASE_PROPS, BASE_SOLIDS, WALKIN_HOUSES, footprint, roomAt, toWorld } from '../../src/core/baseLayout';
import { BOARDS, POT } from '../../src/core/houseRooms';
import { CONFIG } from '../../src/config';
import { DIRS, EDGE_COUNT, MID, WALL_FACE, cellCenter, cellIdx, cellXY, edgeOfSide, neighbor, type Dir } from '../../src/core/grid';
import { CAST } from '../../src/people/cast';
import { BENCH_SEED, CAMPFIRE, SETTLE_MS, yawToward } from '../../src/dev/bench';
import {
  CAST_AT, PEOPLE_AT, NIGHT_FLOORS, NIGHT_TODAY_VIEWS, RunSpoilt, breakfastEye, cutBySide, facesSeen, posesTrack, project, SHOTS, STEP_FRAMES, socketPreview,
  T8_PREVIEWS, T13_VIEWS, T14_VIEWS, S3_T14_VIEWS, distanceToBox, lineUp, bareRequested, bareView, centreLuma, farFrom, huskCorridor, longestFrame, lumaOf, nearestBy, oneLine,
  openSteps, periodMean, pixelBox, reads, rgbOf, shootEach, discOf, inDisc, shotOrder, shotPreset, shotsRequested, shotsWanted, stepRequested, wallBeside,
  endingSite, ENDING_VIEWS, PART_C_AT, PART_C_VIEWS, rescueCells, foundStand, slabStand, closeUpStand, closeUpClock, CLOSE_UP_SCENE, partCSite, gateView, leafFace, maskOccluders, maskedLuma, pieceMeshes, addedPrograms, atFirstDraw, landmarkView, longIvyView, type ShotReading,
  S3_T15_VIEWS, GATE_DUSK_SEEN, deepView, nsCorridor, rescueCache, DEEP_LONG, DEEP_CLEAR, doorsOf, clearOfDoors,
} from '../../src/dev/shots';
import { SIDE_UNIT, edgeCells } from '../../src/core/grid';
import { exitSites } from '../../src/story/exitStand';
import { cacheSpot } from '../../src/story/beats/rescue';
import { socketSite, trapSpot } from '../../src/story/beats/fire';
import { ACT2_SCENES } from '../../src/story/scenes/act2';
import { ACT34_SCENES } from '../../src/story/scenes/act34';
import type { Scene } from '../../src/story/scene';
import { anchorOf, canPass, worldToCell } from '../../src/core/grid';
import { coreDoorSide } from '../../src/core/sealed';
import { insideGate, nearestGate, rescueSite } from '../../src/story/sites';
import { YARD_GATES, placedShare } from '../../src/render/gfx/placedFog';
import { placeShare } from '../../src/render/maze/pure/shade';
import { trapCellOk } from '../../src/story/sites';
import { sceneFrame } from '../../src/story/scene';
import { sceneFor } from '../../src/story/scenes';
import { HUSK_FAR_DEPTHS, HUSK_FAR_VIEWS, huskDepths } from '../../src/dev/shots';
import { FOLLOWS, NIGHT_TWIN_VIEWS, greenRule, twinFault, washOf, type ShotName, type TwinReading } from '../../src/dev/shots';
import { DAWN_INFO, DUSK_TRACK, TRACK_SLACK, TRACK_VIEWS, clockOff, trackFaults, trackName } from '../../src/dev/shots';
import { envLine, heldAt, hideHerd, jump, leaderFault, twinReading, viewTurn } from '../../src/dev/shots';
import { allRisen } from '../../src/dev/shots';
import { BURN_AT, burnStill, burnStillFaces, clearOfHusk } from '../../src/dev/shots';
import { KEEPS, Handover, TALK_GRASS, TALK_STILL, WIND_GAP_MS, WIND_VIEWS, boxesMeet, talkCrops, wholeIn, windMoved, type Kept, type Rgb } from '../../src/dev/shots';
import { GUIDE_AT, GUIDE_GATE_OUT, GUIDE_LOOK, GUIDE_VIEWS, alongPath, woodAtCarry, woodEye } from '../../src/dev/shots';
import { HELD_AT, HELD_VIEWS, heldEye, workMoment, STATION_TIMES, YARD_VIEWS, showCotRound } from '../../src/dev/shots';
import { CARRY_AT, CROPS_AT, DUST_AT, FARM_VIEWS, FOOD_AT, GOATS_AT, GOAT_STEP, GO_BEFORE_MS, HOUSE_VIEWS, LIFE_VIEWS, MOVE_VIEWS, goatMoment, holdMove } from '../../src/dev/shots';
import { goatMood, goatSpeed } from '../../src/render/animals';
import { PeopleSim } from '../../src/people/sim';
import { TASK_BEATS, TASK_SECONDS, workMotion } from '../../src/people/work';
import { BELL_ROPE } from '../../src/render/held';
import {
  BEYOND_VIEWS, GREY_VIEWS, PART_BACK, PART_SIDE, ROOT_BACK, ROOT_BACK_OPEN, ROOT_PITCH, SAP_BACK, SIGHT_FILMS, SIGHT_VIEWS, SLEEPER_BACK, SLEEPER_SHOWN, STAND_NEAR, belowEyes, boxEye,
  partEye, rootEye, sapEye, sightFilm, truckEye, type SightFilm,
} from '../../src/dev/shots';
import { LANDING_POINTS, landingEye } from '../../src/dev/shots';
import { LADDER_HELD, REACH_FRAMES, ROUTE_HELD, START_FRAMES, STACK_SHOWN, TOP_PITCH, climbOff, climbOver, climbTo, stageLadder, type RouteGame } from '../../src/dev/shots';
import { newDev } from '../../src/story/devlog';
import { ladderStep } from '../../src/story/ladder';
import { STACK } from '../../src/story/stacks';
import { createWorld as routeWorldOf } from '../../src/core/world';

/** The world the climb's rig steps in (beta stage 05: the tops are read off its walls). */
const ROUTE_WORLD = routeWorldOf(4242);
import { WINDED, climbBeat } from '../../src/story/beats/climb';
import { ROUTE, TOP, aimAt, kitRoute, lookAt, perchOf, routeFoot, topOf } from '../../src/story/climbRoute';
import type { StoryCtx, StoryCue, StoryInput, StoryRules } from '../../src/story/beat';
import { F, mission } from '../../src/story/ids';
import { setFlag } from '../../src/people/state';
import { storesAt } from '../../src/game/baseLife';
import { CageView } from '../../src/render/base';
import { heartStand, roomStand } from '../../src/dev/bench';
import { PROGRAM_CLOSE_UPS, PROGRAM_FOLLOWS, PROGRAM_OWN, PROGRAM_SIGHTS, PROGRAM_STEPS, breakEye, type ProgramStep } from '../../src/dev/shots';
import { breakable } from '../../src/people/breakables';
import { ramHits } from '../../src/people/breakRules';
import { HALF_L, HALF_W, TRUCK_HOME } from '../../src/core/truck';
import { placeSpot } from '../../src/people/places';
import { BOX_STAND, boxSite } from '../../src/story/box';
import { BURROW_ORIGIN, burrowBoxes, burrowCells, burrowStart, heartSpot, isBelow, linked, stirRadius } from '../../src/story/burrow';
import { BED_OFF, BOTTOM, CONSOLE_SPOT, TERMINAL_SPOT, bedStirRadius, bedsOf } from '../../src/story/cutBeds';
import { GARDEN_SPOT } from '../../src/story/deep';
import { climbSite, sapSite } from '../../src/story/deepSites';
import { standLayout } from '../../src/story/exitStand';
import { MEMORY_PEOPLE } from '../../src/story/ids';
import { rootWalls } from '../../src/story/rootWalls';
import { partCell } from '../../src/story/truck';
import { STAND_HUSKS as ALL_HUSKS } from '../../src/story/exitStand';
import { BOARD_VIEWS, THIRD_NOT_ASKED, TP_ORBIT_YAW, TP_VIEWS, TP_WALL_BACK, holdOrbit, skip, thirdOnly, viewRequested, wallStand } from '../../src/dev/shots';
import { ARM, ChaseRig } from '../../src/game/chase';
import { VIEW_FOV } from '../../src/render/scene';
import { edgeBox } from '../../src/core/wallBoxes';
import { dutyLabel } from '../../src/game/duties';
import { guideFor } from '../../src/game/guide';
import { guidePath } from '../../src/game/guidePath';
import { isYard } from '../../src/core/sectors';
import { stationSpot } from '../../src/people/duties';
import { livePeople, newPeople } from '../../src/people/state';
import { DutyRunner, type StepAt } from '../../src/people/tasks';
import { GATE_NAMES } from '../../src/story/targets';
import { grassShare } from '../../src/render/gfx/paint/baseMask';
import type { Game } from '../../src/game/Game';
import type { TimePoint } from '../../src/core/clock';
import { HERD_NAME } from '../../src/render/husk/herd';
import { CORE_COLOR } from '../../src/render/husk/pure/frame';
import { newRun } from '../../src/core/rules';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import * as THREE from 'three';
import type { GraphicsView } from '../../src/render/gfx/controller';
import { finishPlan } from '../../src/render/gfx/finishPlan';
import { presetValues, type GraphicsValues } from '../../src/render/gfx/settings';
import { carriedByPlayer, heldByPerson } from '../../src/people/held';
import { newPlayer, stepPlayer } from '../../src/game/player';
import type { InputFrame } from '../../src/game/input';
import { surfaceAt } from '../../src/render/base/pure/surface';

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

test('shotOrder: the names as they come, a follower straight after its leader, the ending last but for the sights beyond its door (its morning light stays to the run\'s end)', () => {
  expect(shotOrder(SHOTS).at(-lastViews.length)).toBe('ending');
  expect(shotOrder(SHOTS).slice(0, 11)).toEqual(SHOTS.slice(0, 11)); // nothing before the ending moves
  const led = (n: ShotName): boolean => FOLLOWS[n] !== undefined;
  expect(shotOrder(SHOTS).filter((n) => !led(n))).toEqual([...SHOTS.filter((n) => !lastViews.includes(n) && !led(n)), ...lastViews]);
  expect(shotOrder(['husk-night-10-twin'])).toEqual(['husk-night-10-twin']); // a follower without its leader stays (and skips itself)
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

/** The views stage 5 Part B appends after S3_T15_VIEWS, block by block: every block before them counts its place from the end past these. */
const partB = (): number => NIGHT_TWIN_VIEWS.length + TRACK_VIEWS.length + WIND_VIEWS.length;
/** The views stage 5 Part C appends after Part B's blocks (PART_C_VIEWS). */
const partC = (): number => PART_C_VIEWS.length;
/** The guide's views, appended after Part C's (GUIDE_VIEWS). */
const guide = (): number => GUIDE_VIEWS.length;
/** The third-person views, appended after the guide's (TP_VIEWS). */
const tp = (): number => TP_VIEWS.length;
/** The redesign's sights, appended after the third-person views: those shot before the ending (SIGHT_VIEWS), then those beyond the door (BEYOND_VIEWS). */
const sights = (): number => SIGHT_VIEWS.length + BEYOND_VIEWS.length;
/** The duty board's and the Chart House map's views (main's base detail part 2), after the third-person views and before the sights (BOARD_VIEWS). */
const board = (): number => BOARD_VIEWS.length;
/** The tools-in-hand views, after the board's and before the sights, which stay last (HELD_VIEWS). */
const held = (): number => HELD_VIEWS.length;
/** Part 4's movement views, after the held views, before the sights (MOVE_VIEWS). */
const move = (): number => MOVE_VIEWS.length;
/** Part 5's farm views, after the movement views, before the sights (FARM_VIEWS). */
const farm = (): number => FARM_VIEWS.length;
/** Part 6a's houses, after the farm views, before the sights (HOUSE_VIEWS). */
const house = (): number => HOUSE_VIEWS.length;
/** Part 6b's people in the houses, after the houses, before the sights (LIFE_VIEWS). */
const life = (): number => LIFE_VIEWS.length;

test('the cookhouse can be compared from the door, counter and pot', () => {
  expect(YARD_VIEWS).toEqual(expect.arrayContaining(['cook-door', 'cook-prep', 'cook-hearth']));
  expect(shotsWanted('?only=' + YARD_VIEWS.join(','))).toEqual([...YARD_VIEWS]);
  for (const name of YARD_VIEWS) expect(SHOTS).not.toContain(name);
});
test('the Yard review has day and dusk approaches and room details', () => {
  expect(YARD_VIEWS).toEqual(expect.arrayContaining(['yard-huts', 'yard-kitchen', 'yard-clinic', 'yard-workshop', 'yard-tower', 'yard-map', 'yard-dusk', 'room-map-detail']));
});
test('the display and block have separate views in every story state', () => {
  expect(YARD_VIEWS).toEqual(expect.arrayContaining(['yard-block', 'yard-block-empty', 'yard-case', 'yard-case-empty', 'yard-case-broken', 'yard-case-broken-empty']));
});
test('the bench seed puts each person at the photographed station, without posing them', () => {
  for (const [action, who] of Object.entries({ stir: 'tamsin', serve: 'tamsin', saw: 'hollis', wheel: 'hollis', checkCot: 'mara', listen: 'dace', inspect: 'lio' })) {
    const sim = new PeopleSim(BENCH_SEED);
    sim.step(STATION_TIMES[action as keyof typeof STATION_TIMES], 0, { x: 1e6, z: 1e6 });
    expect(sim.poses.find(p => p.id === who)).toMatchObject({ action, gait: 'still', onStage: true });
    if (action === 'checkCot') expect(sim.poses.find(p => p.id === 'rook')?.activity).toBe('hurt');
  }
});
test('the bedside review feeds both renderers the real round without changing the live cast or duplicating a person', () => {
  const figures = vi.fn(), rooms = vi.fn();
  const game = { seed: BENCH_SEED, player: { x: 0, z: 0 }, peopleSystem: { view: { update: figures } }, houses: { update: rooms } } as unknown as Game;
  const day = new PeopleSim(BENCH_SEED);
  day.step({ day: 1, phase: 'day', t: 195.14 }, 0, { x: 1e6, z: 1e6 });
  const live = day.poses, saved = structuredClone(live);
  const undo = showCotRound(game);
  try {
    const camera = new THREE.PerspectiveCamera();
    game.peopleSystem.view.update(live, camera, 0, 'high');
    game.houses.update({ camera, cycle: 195.14, seconds: 0, dt: 0, comers: [], n: 0, people: live });
    const shown = figures.mock.calls[0][0] as typeof live;
    expect(rooms.mock.calls[0][0].people).toEqual(shown);
    expect(shown).toHaveLength(live.length);
    expect(shown.find(p => p.id === 'mara')).toMatchObject({ action: 'checkCot', place: 'healer' });
    expect(shown.find(p => p.id === 'rook')).toMatchObject({ activity: 'hurt', place: 'healerCots' });
    expect(live).toEqual(saved);
  } finally { undo(); }
  expect(game.houses.update).toBe(rooms);
  expect(game.peopleSystem.view.update).toBe(figures);
});
/** The movement views of you, in third person (behind thirdOnly). */
const MOVE_THIRD = ['carry-you', 'dust-run'] as const;
/** What Part B's blocks count their places from the end past: Part C's views, then the guide's, the third-person views, the board's, the sights, the held views and the movement views. */
const afterB = (): number => partC() + guide() + tp() + sights() + board() + held() + move() + farm() + house() + life();
/** What every block before Part B's counts its place from the end past. */
const tail = (): number => partB() + afterB();
const endingViews = ENDING_VIEWS as readonly ShotName[];
/** The views shotOrder puts last: the ending's, then the sights beyond the door. */
const lastViews: readonly ShotName[] = [...ENDING_VIEWS, ...BEYOND_VIEWS];

test('R8-1: the night views measured against today, appended at the end of the views', () => {
  expect(NIGHT_TODAY_VIEWS).toEqual([
    'page-night-5', 'page-night-15', 'husk-night-10', 'husk-night-20', 'husk-night-10-lantern', 'husk-night-20-lantern',
  ]);
  const after = T8_PREVIEWS.length + T13_VIEWS.length + T14_VIEWS.length + S3_T14_VIEWS.length + S3_T15_VIEWS.length + tail();
  expect(SHOTS.slice(-NIGHT_TODAY_VIEWS.length - after, -after)).toEqual(NIGHT_TODAY_VIEWS);
  expect(shotsWanted('?shots=1&only=husk-night-20-lantern,page-night-5')).toEqual(['page-night-5', 'husk-night-20-lantern']);
});

test("Task 8's previews come next: the story's dark at night, the burn's Husk, and EMBER's gate and burrow", () => {
  expect(T8_PREVIEWS).toEqual(['story-dark-night', 'husk-burns', 'ember-gate', 'ember-burrow']);
  const later = T13_VIEWS.length + T14_VIEWS.length + S3_T14_VIEWS.length + S3_T15_VIEWS.length + tail();
  expect(SHOTS.slice(-T8_PREVIEWS.length - later, -later)).toEqual(T8_PREVIEWS);
});

test("stage 2 Task 13's story views come next: the runner test's intro from its post, on Mara and down the course", () => {
  expect(T13_VIEWS).toEqual(['story-post', 'story-post-course']);
  const later = T14_VIEWS.length + S3_T14_VIEWS.length + S3_T15_VIEWS.length + tail();
  expect(SHOTS.slice(-T13_VIEWS.length - later, -later)).toEqual(T13_VIEWS);
  expect(shotsWanted('?shots=1&only=story-post-course,story-post')).toEqual(['story-post', 'story-post-course']);
});

test("stage 2 Task 14's compile checks come next: the fields sown and ripe, and the cage's first rise", () => {
  expect(T14_VIEWS).toEqual(['fields-sown', 'fields-ripe', 'cage-rise']);
  const later = S3_T14_VIEWS.length + S3_T15_VIEWS.length + tail();
  expect(SHOTS.slice(-T14_VIEWS.length - later, -later)).toEqual(T14_VIEWS);
  expect(shotsWanted('?shots=1&only=cage-rise,fields-sown')).toEqual(['fields-sown', 'cage-rise']);
});

test("stage 3 Task 14's views come next: the maze's first minute (a compile check), a shut gate at 5 m by lantern, a landmark's foot, the longest ivy, a story prop by day", () => {
  expect(S3_T14_VIEWS).toEqual(['maze-programs', 'gate-night-5-lantern', 'landmark-day', 'ivy-long-day', 'core-prop-day']);
  expect(SHOTS.slice(-S3_T14_VIEWS.length - S3_T15_VIEWS.length - tail(), -S3_T15_VIEWS.length - tail())).toEqual(S3_T14_VIEWS);
  expect(shotsWanted('?shots=1&only=maze-programs')).toEqual(['maze-programs']);
  expect(shotsWanted('?shots=1&only=gate-night-5-lantern')).toEqual(['gate-night-5-lantern']);
  expect(shotsWanted('?shots=1&only=ivy-long-day,landmark-day')).toEqual(['landmark-day', 'ivy-long-day']);
});

test("stage 5 Part B's no-Husk twin comes next: husk-night-10 with the herd hidden, shot straight after it", () => {
  expect(NIGHT_TWIN_VIEWS).toEqual(['husk-night-10-twin']);
  expect(SHOTS.slice(-tail(), -tail() + NIGHT_TWIN_VIEWS.length)).toEqual(NIGHT_TWIN_VIEWS);
  expect(FOLLOWS['husk-night-10-twin']).toBe('husk-night-10');
  // the same view, huskAt's at the same night, depth and lantern, with no Husk
  const src = source('dev/shots.ts');
  expect(src).toContain("'husk-night-10': huskAt(NIGHT, 10),");
  expect(src).toContain('huskAt(NIGHT, 10, false, false)(game)');
});

test('washOf: the Husk\'s own share of a crop, channel by channel', () => {
  expect(washOf([0.05, 0.09, 0.14], [0.03, 0.06, 0.13])).toEqual([0.02, 0.03, 0.01]);
});
test('greenRule: G ≥ 1.10 R and G ≥ 1.20 B, never dividing by a dark channel', () => {
  expect(greenRule([0.02, 0.03, 0.01])).toEqual({ gr: 1.5, gb: 3, pass: true });
  expect(greenRule([0.049, 0.095, 0.142]).pass).toBe(false);          // G/B 0.669
  expect(greenRule([0.02, 0.0221, 0.0184]).pass).toBe(true);          // just over 1.10 and 1.20
  expect(greenRule([-0.002, 0.02, 0])).toEqual({ gr: null, gb: null, pass: true });
  expect(greenRule([0.01, 0, 0.01]).pass).toBe(false);                // no green at all
});
test('a twin and its pair share one page: asking for the twin shoots both, back to back', () => {
  expect(shotOrder(shotsWanted('?only=husk-night-10-twin')!)).toEqual(['husk-night-10', 'husk-night-10-twin']);
  const all = shotOrder([...SHOTS]);
  expect(all.indexOf('husk-night-10-twin')).toBe(all.indexOf('husk-night-10') + 1);
  expect(shotsWanted('?only=husk-night-10')).toEqual(['husk-night-10']); // the pair alone is as before
});

describe('twinFault: the twin\'s guard on each frame it reads, the first reading taken just after the night\'s clear()', () => {
  const at = { day: 1, phase: 'night', t: 12 } as const;
  const clean: TwinReading = { husks: 0, shown: 0, packed: 0, lit: 0, clock: at, bakes: 0 };

  test('none on a clean twin: no Husk, no figure shown or packed, no light lit, the clock where the clear left it', () => {
    expect(twinFault([clean, { ...clean, clock: { ...at } }, clean])).toBeNull();
  });
  test.each([
    ['the night has a Husk', { husks: 1 }, 'a Husk is in the twin: the night has 1'],
    ['a figure is shown', { shown: 1 }, 'a Husk is in the twin: 1 figure shown'],
    ['a figure is packed', { packed: 2 }, 'a Husk is in the twin: the herd packs 2'],
    ['a light is lit', { lit: 1 }, 'a Husk is in the twin: 1 of its lights lit'],
    ['the clock moved since the clear', { clock: { ...at, t: 12.02 } }, 'the clock moved in the twin: day 1 night 12 to day 1 night 12.02'],
    ['the light baked since the pair\'s jump (review 1, Important 1)', { bakes: 1 }, 'the light baked in the twin: 1 bake since its pair\'s jump'],
  ] as const)('a fault when %s, on any frame read', (_, fault, why) => {
    expect(twinFault([clean, clean])).toBeNull();
    expect(twinFault([clean, { ...clean, ...fault }, clean])).toBe(why);
  });
  test('the first fault: by the frames in order, then the checks in order', () => {
    expect(twinFault([clean, { ...clean, clock: { ...at, t: 13 } }, { ...clean, lit: 1 }])).toBe('the clock moved in the twin: day 1 night 12 to day 1 night 13');
    expect(twinFault([clean, { ...clean, lit: 1, husks: 1 }])).toBe('a Husk is in the twin: the night has 1');
    expect(twinFault([clean, { ...clean, bakes: 2, clock: { ...at, t: 13 } }])).toBe('the clock moved in the twin: day 1 night 12 to day 1 night 13');
    expect(twinFault([{ ...clean, bakes: 2 }])).toBe('the light baked in the twin: 2 bakes since its pair\'s jump'); // the first reading too
  });
  test('the capture moment: the clock held, then the night cleared, then its first reading; every frame read after it checked', () => {
    const text = source('dev/shots.ts');
    const start = text.indexOf('function hideHerd(');
    expect(start).toBeGreaterThan(-1);
    const body = text.slice(start, text.indexOf('\n}\n', start));
    const steps = ['game.timeScale = 0;', 'game.night.clear();', 'const seen = [twinReading(game, bakes())];', 'const guard = '].map((s) => body.indexOf(s));
    for (const i of steps) expect(i).toBeGreaterThan(-1);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    const reader = text.slice(text.indexOf('function frameReader('), text.indexOf('\n}\n', text.indexOf('function frameReader(')));
    expect(reader).toContain('viewGuard?.();');
    expect(text).toContain('const { guard, after } = hideHerd(game);\n    viewGuard = guard;');
  });
});

describe('the light\'s bakes, counted from the page\'s ENV lines (review 1, Important 1)', () => {
  test('envLine: a bake\'s line counts, the build\'s does not, any other line is not one', () => {
    expect(envLine('ENV {"mode":"live","ms":16.7}')).toEqual({ mode: 'live', bake: true });
    expect(envLine('ENV {"build":41.2,"timed":3.1,"mode":"held"}')).toEqual({ mode: 'held', bake: false });
    expect(envLine('ENV {"build":0,"timed":null}')).toEqual({ mode: null, bake: false });
    expect(envLine('SHOT husk-night-10 {}')).toBeNull();
    expect(envLine(42)).toBeNull();
  });
  test('the twin counts from its pair\'s jump: jump marks the count as it ends, after a night\'s frames and clear', () => {
    const text = source('dev/shots.ts');
    const watch = text.slice(text.indexOf('function watchEnv('), text.indexOf('\n}\n', text.indexOf('function watchEnv(')));
    expect(watch).toContain('envLine(args[0])');
    expect(watch).toContain('envBakes++');
    const start = text.indexOf('async function jump(');
    const body = text.slice(start, text.indexOf('\n}\n', start));
    const steps = ['game.clock.jumpTo(tp);', 'game.night.clear();', 'jumpBakes = envBakes;'].map((s) => body.indexOf(s));
    for (const i of steps) expect(i).toBeGreaterThan(-1);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    expect(body).not.toMatch(/\breturn\b/); // no way out of jump that skips the mark
  });
});

/** A game with what hideHerd reads: the night (its Husks, clear), the scene (the herd, a pool light), the clock and its scale. */
function twinGame(herd = true): { game: Game; husks: unknown[]; light: THREE.PointLight } {
  const scene = new THREE.Scene(), husks: unknown[] = [];
  if (herd) {
    const root = new THREE.Group();
    root.name = HERD_NAME;
    const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 4);
    mesh.count = 0;
    root.add(mesh);
    scene.add(root);
  }
  const light = new THREE.PointLight(CORE_COLOR, 0, 6, 2);
  scene.add(light);
  const game = {
    timeScale: 1,
    night: { husks, clear: () => { husks.length = 0; } },
    view: { scene },
    clock: { timePoint: () => ({ day: 1, phase: 'night', t: 12 }) },
  };
  return { game: game as unknown as Game, husks, light };
}
const spoilt = (e: unknown): Error => new Error(`spoilt: ${String(e)}`);

describe('the held clock is put back on every path (review 1, Minor 3): hideHerd through viewTurn, shoot\'s own turn', () => {
  test('(i) a throw inside hideHerd: no herd in the scene, or a clear that throws; the scale is back and the throw goes on', () => {
    const none = twinGame(false);
    expect(() => hideHerd(none.game)).toThrow('the herd is not in the scene');
    expect(none.game.timeScale).toBe(1);
    const bad = twinGame();
    bad.game.night.clear = () => { throw new Error('clear failed'); };
    expect(() => hideHerd(bad.game)).toThrow('clear failed');
    expect(bad.game.timeScale).toBe(1);
  });
  test('(ii) a guard skip: a Husk back, a light lit or a bake on a frame read; the shot throws its reason and the scale is back', async () => {
    const cases: [string, (t: ReturnType<typeof twinGame>, bake: { n: number }) => void, string][] = [
      ['a Husk', (t) => t.husks.push({}), 'a Husk is in the twin: the night has 1'],
      ['a light', (t) => { t.light.intensity = 2; }, 'a Husk is in the twin: 1 of its lights lit'],
      ['a bake', (_, bake) => { bake.n = 1; }, 'the light baked in the twin: 1 bake since its pair\'s jump'],
    ];
    for (const [, fault, why] of cases) {
      const t = twinGame(), bake = { n: 0 };
      const { guard, after } = hideHerd(t.game, () => bake.n);
      await expect(viewTurn('husk-night-10-twin', 'husk-night-10', async () => after, async () => {
        expect(t.game.timeScale).toBe(0);
        guard(); // a clean frame
        fault(t, bake);
        guard();
      }, spoilt)).rejects.toThrow(why);
      expect(t.game.timeScale).toBe(1);
    }
  });
  test('(iii) a taken failure: the picture never taken; the scale is back', async () => {
    const t = twinGame();
    const { after } = hideHerd(t.game);
    await expect(viewTurn('husk-night-10-twin', 'husk-night-10', async () => after, async () => {
      throw new Error('the picture was not taken');
    }, spoilt)).rejects.toThrow('the picture was not taken');
    expect(t.game.timeScale).toBe(1);
  });
  test('(iv) the normal path: held at 0 through the shot, the guard quiet on every frame, back after', async () => {
    const t = twinGame();
    t.game.timeScale = 0.5;
    const { guard, after } = hideHerd(t.game);
    let frames = 0;
    await viewTurn('husk-night-10-twin', 'husk-night-10', async () => after, async () => {
      for (; frames < 3; frames++) {
        expect(t.game.timeScale).toBe(0);
        guard();
      }
    }, spoilt);
    expect(frames).toBe(3);
    expect(t.game.timeScale).toBe(0.5);
  });
  test('the track\'s hold (heldAt) too: back after a throw in its view, and after its undo, even one that throws', async () => {
    const game = { timeScale: 1 } as unknown as Game, tp = { day: 1, phase: 'dusk', t: 6 } as const;
    await expect(heldAt(tp, () => async () => { throw new Error('no corridor'); })(game)).rejects.toThrow('no corridor');
    expect(game.timeScale).toBe(1);
    const after = await heldAt(tp, () => async () => async () => { throw new Error('undo failed'); })(game);
    expect(game.timeScale).toBe(0);
    await expect(after!()).rejects.toThrow('undo failed');
    expect(game.timeScale).toBe(1);
  });
  test('shoot takes each view\'s turn through viewTurn, with the view shot just before', () => {
    const text = source('dev/shots.ts');
    const start = text.indexOf('export async function runShots(');
    const body = text.slice(start, text.indexOf('\n}\n', start));
    expect(body).toContain('await viewTurn(name, before, () => all[name](game),');
  });
});

describe('the leader check (review 1, Minor 3): a follower is skipped unless its leader\'s SHOT came just before it', () => {
  test('leaderFault: none for a view that follows nothing, or a follower straight after its leader', () => {
    expect(leaderFault('husk-night-10', null)).toBeNull();
    expect(leaderFault('husk-night-20', 'husk-night-10-twin')).toBeNull();
    expect(leaderFault('husk-night-10-twin', 'husk-night-10')).toBeNull();
  });
  test('leaderFault: a follower first on the page, after a skip, or after another view', () => {
    const why = 'husk-night-10-twin must follow husk-night-10';
    expect(leaderFault('husk-night-10-twin', null)).toBe(why);
    expect(leaderFault('husk-night-10-twin', 'husk-night-20')).toBe(why);
  });
  test('viewTurn skips the twin with its reason when the view before is not its pair, and sets nothing up', async () => {
    let set = 0, shot = 0;
    const turn = (before: ShotName | null) => viewTurn('husk-night-10-twin', before, async () => { set++; }, async () => { shot++; }, spoilt);
    await expect(turn('husk-night-20')).rejects.toThrow('husk-night-10-twin must follow husk-night-10');
    await expect(turn(null)).rejects.toThrow('husk-night-10-twin must follow husk-night-10');
    expect([set, shot]).toEqual([0, 0]);
    await turn('husk-night-10');
    expect([set, shot]).toEqual([1, 1]);
  });
});

test('DUSK_TRACK is stage 1b R8-7 track, in order', () => {
  expect(DUSK_TRACK.map((p) => `${p.phase} ${p.t}`)).toEqual([
    'dusk 0', 'dusk 6', 'dusk 12', 'dusk 20', 'dusk 28', 'dusk 36', 'dusk 45', 'dusk 50',
    'dusk 55.2', 'dusk 56.8', 'dusk 58.4', 'dusk 60', 'night 3', 'night 6', 'night 12',
  ]);
});
test('trackName and TRACK_VIEWS: the literal names are the computed ones, in order', () => {
  expect(trackName('corridor', { day: 1, phase: 'dusk', t: 55.2 })).toBe('track-corridor-dusk-55.2');
  expect(trackName('base', { day: 1, phase: 'night', t: 3 })).toBe('track-base-night-3');
  const points = [...DUSK_TRACK, DAWN_INFO];
  expect([...TRACK_VIEWS]).toEqual([...points.map((p) => trackName('corridor', p)), ...points.map((p) => trackName('base', p))]);
  for (const v of TRACK_VIEWS) expect(SHOTS).toContain(v);
});
test('trackFaults: a rise over 3 % and over 1/255 fails, against the previous and the darkest', () => {
  expect(trackFaults([0.1, 0.1, 0.104], 0.05)).toEqual([{ at: 2, against: 'previous', by: 0.004 }, { at: 2, against: 'darkest', by: 0.004 }]);
  expect(trackFaults([0.1, 0.1, 0.1038], 0.05)).toEqual([]); // 3.8 % but under 1/255
  expect(trackFaults([0.01, 0.0103], 0.005)).toEqual([]);    // 3 % exactly, and under 1/255
});
test('trackFaults: darker than the settled night by over 3 % and over 1/255 fails', () => {
  expect(trackFaults([0.1, 0.05], 0.06)).toEqual([{ at: 1, against: 'settled', by: -0.01 }]);
});

test("the dusk track comes next: every point on day 1, the corridor's then the base's, each at its point on a held clock", () => {
  expect(SHOTS.slice(-TRACK_VIEWS.length - WIND_VIEWS.length - afterB(), -WIND_VIEWS.length - afterB())).toEqual(TRACK_VIEWS);
  expect(TRACK_VIEWS).toHaveLength(32);
  expect([...DUSK_TRACK, DAWN_INFO].every((p) => p.day === 1)).toBe(true);
  expect(DAWN_INFO).toEqual({ day: 1, phase: 'dawn', t: 3 });
  expect(shotsWanted('?only=track-corridor-night-12,track-corridor-dusk-0')).toEqual(['track-corridor-dusk-0', 'track-corridor-night-12']);
});
test('clockOff: a track view\'s clock at its point within TRACK_SLACK s is none; off it, or another phase or day, says why', () => {
  const tp = { day: 1, phase: 'dusk', t: 55.2 } as const;
  expect(TRACK_SLACK).toBe(0.05);
  expect(clockOff(tp, tp)).toBeNull();
  expect(clockOff(tp, { ...tp, t: 55.25 })).toBeNull();
  expect(clockOff(tp, { ...tp, t: 55.26 })).toBe('the clock read day 1 dusk 55.26 at the shot, not day 1 dusk 55.2');
  expect(clockOff(tp, { ...tp, phase: 'night' })).toBe('the clock read day 1 night 55.2 at the shot, not day 1 dusk 55.2');
  expect(clockOff(tp, { ...tp, day: 2 })).toBe('the clock read day 2 dusk 55.2 at the shot, not day 1 dusk 55.2');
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

test("maze-programs counts its before at the run's first frame, its first wait: all the build made, the warms at the end of its task too (jtidy)", () => {
  const text = source('dev/shots.ts');
  const start = text.indexOf("'maze-programs': async (game) => {");
  expect(start).toBeGreaterThan(-1);
  const view = text.slice(start, text.indexOf('\n    },\n', start));
  const firstAwait = view.indexOf('await ');
  expect(view.slice(firstAwait)).toMatch(/^await atFirstDraw\(game\.view, \(\) => \{/); // nothing of the view's before it
  const counted = view.slice(firstAwait, view.indexOf('});', firstAwait));
  for (const read of ['programsBefore = programCount(game);', 'programsSeen = programsOf(game);']) {
    expect(counted, read).toContain(read);
    expect(view.indexOf(read), read).toBe(view.lastIndexOf(read)); // read there alone
  }
});

test('atFirstDraw: `fn` once, just before the kit\'s next frame is drawn, which is drawn as ever; resolved once it is; the draws after are the kit\'s own', async () => {
  const log: string[] = [];
  const own = (): void => void log.push('draw');
  const kit = { draw: own };
  let done = false;
  const counted = atFirstDraw(kit, () => log.push('fn')).then(() => (done = true));
  expect(log).toEqual([]); // nothing until the frame: the build's task, and its warms, are not over yet
  await Promise.resolve();
  expect(done).toBe(false);
  kit.draw(); // the run's first frame
  expect(log).toEqual(['fn', 'draw']);
  expect(kit.draw).toBe(own); // put back as it was
  await counted;
  expect(done).toBe(true);
  kit.draw();
  expect(log).toEqual(['fn', 'draw', 'draw']);
  // A first frame that throws is still the frame: it is resolved, its error the frame's own.
  const failing = { draw: (): void => { throw new Error('the frame failed'); } };
  const after = atFirstDraw(failing, () => {});
  expect(() => failing.draw()).toThrow('the frame failed');
  await expect(after).resolves.toBeUndefined();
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

test("stage 3 Task 15's views come next: the dusk deep in a corridor, level and looking up, through a gate, the Yard's wall tops, a north-south corridor at noon and morning, the rescue's dawn at the scene's dark and lighter, and a long corridor's dusk clear of every door", () => {
  expect(S3_T15_VIEWS).toEqual([
    'maze-dusk', 'maze-dusk-up', 'gate-dusk', 'yard-dusk-tops', 'corridor-ns-noon', 'corridor-ns-morning', 'rescue-dawn-30', 'rescue-dawn-70',
    'gate-day', 'corridor-dusk-deep',
  ]);
  expect(SHOTS.slice(-S3_T15_VIEWS.length - tail(), -tail())).toEqual(S3_T15_VIEWS); // stage 5 Part B's and Part C's blocks follow
  expect(shotsWanted('?shots=1&only=gate-dusk,maze-dusk')).toEqual(['maze-dusk', 'gate-dusk']);
  expect(shotsWanted('?shots=1&only=gate-day')).toEqual(['gate-day']);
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

  test('corridor-dusk-deep is Task 15\'s last view, and no view before it moves, in SHOTS or in the order they are shot (shotOrder)', () => {
    // Stage 5 Part B's and Part C's blocks follow Task 15's (merged after it): corridor-dusk-deep is the last before them.
    expect(SHOTS.at(-1 - tail())).toBe('corridor-dusk-deep');
    expect(SHOTS.filter((n) => n === 'corridor-dusk-deep')).toHaveLength(1);
    const before = SHOTS.filter((n) => n !== 'corridor-dusk-deep'); // SHOTS as it was
    const order = shotOrder(SHOTS);
    // shot last of the views before Part B's, whose twin goes with its pair: then the track, the wind pairs, Part C's close-ups, the guide's, the third-person views, the sights, the ending's views, the sights beyond the door
    expect(order.slice(order.indexOf('corridor-dusk-deep') + 1)).toEqual([
      ...TRACK_VIEWS, ...WIND_VIEWS, ...PART_C_VIEWS.filter((n) => !endingViews.includes(n)), ...GUIDE_VIEWS, ...TP_VIEWS, ...BOARD_VIEWS, ...HELD_VIEWS, ...MOVE_VIEWS, ...FARM_VIEWS, ...HOUSE_VIEWS, ...LIFE_VIEWS, ...SIGHT_VIEWS, ...ENDING_VIEWS, ...BEYOND_VIEWS,
    ]);
    expect(order.filter((n) => n !== 'corridor-dusk-deep')).toEqual(shotOrder(before));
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
    expect(gateView(world.base.gateEdges, at('day', CONFIG.DAY * 0.7), GATE_DUSK_SEEN)).not.toBeNull();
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
    'people-crown', 'portrait-front', 'portrait-turn',
  ] as const;
  const i = SHOTS.indexOf('people-breakfast');
  expect(SHOTS.slice(i, i + PEOPLE.length)).toEqual(PEOPLE);
  expect(i).toBeGreaterThan(SHOTS.indexOf('exit-day'));   // stage 1b Task 9's block stays before it, unchanged
  expect(SHOTS[0]).toBe('base-breakfast'); expect(shotOrder(SHOTS).at(-lastViews.length)).toBe('ending');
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
  const tp = { day: 1, phase: 'day', t: 68 } as const;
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

  test('hide-night is read without the pieces too, as the corridors are: its p10 traced as corridor-night\'s was (B7)', () => {
    const src = source('dev/shots.ts');
    for (const v of ["'corridor-night': withoutPieces(corridor(NIGHT)),", "'hide-night': withoutPieces(hide(NIGHT)),"]) expect(src).toContain(v);
    expect(src).not.toContain("'hide-night': hide(NIGHT),"); // the frame as seen is still read: masked is beside it, never instead
  });
});

// --- Stage 5 Part B, commit 3: the wind pairs -------------------------------------------------------------------------

test('windMoved: a frozen crop is the same to the last bit; any change is a move', () => {
  const c: Rgb = [0.1, 0.2, 0.3];
  expect(windMoved(c, [...c])).toBe(false);
  expect(windMoved(c, [0.1, 0.2001, 0.3])).toBe(true);
});
test('a wind pair shares one page: asking for -b shoots -a straight before it', () => {
  expect(shotOrder(shotsWanted('?only=wind-talk-b,wind-burn-b')!)).toEqual(['wind-talk-a', 'wind-talk-b', 'wind-burn-a', 'wind-burn-b']);
});
test('the wind pairs come last, each -b following its -a, and only the -a views are kept up for their -b', () => {
  expect(WIND_VIEWS).toEqual(['wind-talk-a', 'wind-talk-b', 'wind-burn-a', 'wind-burn-b']);
  expect(SHOTS.slice(-WIND_VIEWS.length - afterB(), -afterB())).toEqual(WIND_VIEWS);
  expect(FOLLOWS).toEqual({ 'husk-night-10-twin': 'husk-night-10', 'wind-talk-b': 'wind-talk-a', 'wind-burn-b': 'wind-burn-a' });
  expect([...KEEPS]).toEqual(['wind-talk-a', 'wind-burn-a']); // the twin's pair is undone as before: its Husk let go
  expect(WIND_GAP_MS).toBe(1000);
  const src = source('dev/shots.ts');
  expect(src).toContain("'wind-talk-b': followOn('wind-talk-b'),");
  expect(src).toContain("'wind-burn-a': huskBurns(NIGHT, true),");
  expect(src).toContain("'wind-burn-b': followOn('wind-burn-b'),");
  expect(src).toContain("'husk-burns': huskBurns(NIGHT),"); // husk-burns as it was
});

describe("wind-talk-a's crops, from FIRESIDE facing CAMPFIRE (the base's own layout)", () => {
  const crops = (): ReturnType<typeof talkCrops> => talkCrops();
  const fireRange = Number(/const FIRE_RANGE = ([\d.]+);/.exec(source('render/base.ts'))![1]);
  test('the fire: a face across the view over the campfire, from its logs to above its flames', () => {
    const xs = crops().fire.map((p) => p.x), zs = crops().fire.map((p) => p.z), ys = crops().fire.map((p) => p.y);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(CAMPFIRE.x, 6);
    expect((Math.min(...zs) + Math.max(...zs)) / 2).toBeCloseTo(CAMPFIRE.z, 6);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([0.15, 1]);
  });
  test('the grass: where blades grow (grassShare), clear of the fire\'s bare ring, right of the fire in the view', () => {
    for (const p of crops().grass) expect(grassShare(p.x, p.z)).toBeGreaterThan(0.5);
    expect(grassShare(TALK_GRASS.x, TALK_GRASS.z)).toBeGreaterThan(0.5);
    expect(Math.hypot(TALK_GRASS.x - CAMPFIRE.x, TALK_GRASS.z - CAMPFIRE.z)).toBeGreaterThan(5);
    const view = yawToward(8, 8, CAMPFIRE.x, CAMPFIRE.z), at = yawToward(8, 8, TALK_GRASS.x, TALK_GRASS.z);
    const off = Math.abs(Math.atan2(Math.sin(at - view), Math.cos(at - view))) * (180 / Math.PI);
    expect(off).toBeGreaterThan(15); // off the fire's flames and smoke
    expect(off).toBeLessThan(35); // well inside the view's half-width (about 48 degrees on 16:10)
  });
  test('still: hut1\'s front wall, every corner beyond the campfire light\'s reach, under its eave', () => {
    const hut1 = footprint(BASE_PROPS.find((p) => p.id === 'hut1')!);
    for (const p of crops().still) {
      expect(Math.hypot(p.x - CAMPFIRE.x, p.y - 0.9, p.z - CAMPFIRE.z)).toBeGreaterThan(fireRange);
      expect(Math.abs(p.x - hut1.minX)).toBeLessThan(0.15);
      expect(p.z).toBeGreaterThan(hut1.minZ + 0.3); // clear of the corner post
      expect(p.y).toBeLessThan(0.55 + 2.2); // the hut's plinth and wall
    }
    expect(TALK_STILL.y0).toBeGreaterThan(0.6); // above the grass
  });
});

describe("wind-burn-a's `still`, from the burn scene's real camera at BURN_AT", () => {
  // The default shot: 1512 x 945 CSS px (scripts/shots.mjs; dpr 2 doubles both, and the projection is the same).
  const W = 1512, H = 945, BURN_EYE_BACK = 1.3, BURN_HUSK_OUT = 1.2;
  /** The mist sheets' top: a sheet's centre is at most 0.55 + 0.5 m up, it is 1.3 + 0.6 m tall, and it drifts 0.08 m (render/maze/pure/kit's mist, render/maze/mist). */
  const MIST_TOP = 0.55 + 0.5 + (1.3 + 0.6) / 2 + 0.08;
  const sides = [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]] as const;
  /** The camera the cutscene player places for the trap at (x, z) facing out along (ux, uz), `at` s into the scene (render/scene's placeCamera). */
  const burnView = (x: number, z: number, ux: number, uz: number, at = BURN_AT) => {
    const trap = { x, z, yaw: Math.atan2(ux, -uz) }, spot = { x: 0, z: 0, yaw: 0 };
    const f = sceneFrame(sceneFor('huskBurns'), at, { player: spot, npc: () => spot, place: () => spot, site: { trap } });
    const camera = new THREE.PerspectiveCamera(f.cam.fov, W / H, 0.1, 1000);
    camera.position.set(f.cam.x, f.cam.y, f.cam.z);
    camera.lookAt(f.cam.lookX, f.cam.lookY, f.cam.lookZ);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
  };
  const traps = [[0, 0], [-72.5, 31.3]] as const;

  test.each(sides.flatMap(([name, ux, uz]) => traps.map(([x, z]) => [name, x, z, ux, uz] as const)))(
    'the dead end opening %s, its trap at (%d, %d): the picked face is wholly in the frame, above the mist, on a side wall inside the dead end\'s cell',
    (_name, x, z, ux, uz) => {
      const hx = x + ux * BURN_HUSK_OUT, hz = z + uz * BURN_HUSK_OUT;
      for (const at of [BURN_AT, BURN_AT + 0.1]) {
        const vp = burnView(x, z, ux, uz, at);
        const still = burnStill({ x, z, ux, uz }, clearOfHusk({ ux, uz, hx, hz }, vp, W, H));
        expect(still, `no face of the side walls is in the frame ${at} s in`).not.toBeNull();
        expect(wholeIn(still!, vp, W, H)).toBe(true);
        for (const p of still!) {
          expect(p.y).toBeGreaterThan(MIST_TOP);
          const along = (p.x - x) * ux + (p.z - z) * uz, across = Math.abs((p.x - x) * -uz + (p.z - z) * ux);
          expect(across).toBeCloseTo(WALL_FACE, 6); // on a side wall's face
          expect(Math.abs(along)).toBeLessThanOrEqual(WALL_FACE + 1e-9); // within the dead end's own cell (its walls are certain there)
        }
      }
    },
  );
  test('every candidate face stays above the mist and inside the dead end\'s cell, both sides', () => {
    const faces = burnStillFaces({ x: 0, z: 0, ux: 0, uz: -1 });
    expect(new Set(faces.map((f) => Math.sign(f[0].x))).size).toBe(2);
    for (const p of faces.flat()) {
      expect(p.y).toBeGreaterThan(MIST_TOP);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(WALL_FACE + 1e-9);
    }
  });
});

describe('a leader kept up for its follower (KEEPS): viewTurn hands its undo on, and the Handover lets it go', () => {
  const kept = (leader: ShotName, after: () => Promise<void>): Kept => ({ leader, after, crops: [], discs: [], at: 0 });
  test('viewTurn: after a kept leader\'s SHOT its undo is handed on, not run; after a failed shot it is run, and the throw goes on', async () => {
    let undone = 0, handed: unknown = null;
    const after = async (): Promise<void> => { undone++; };
    await viewTurn('wind-talk-a', null, async () => after, async () => {}, spoilt, (a) => { handed = a; });
    expect([undone, handed === after]).toEqual([0, true]);
    handed = null;
    await expect(viewTurn('wind-talk-a', null, async () => after, async () => { throw new Error('no picture'); }, spoilt, (a) => { handed = a; }))
      .rejects.toThrow('no picture');
    expect([undone, handed]).toEqual([1, null]);
  });
  test('Handover: its follower takes the kept view, undo and all; nothing is let go before it', async () => {
    const handover = new Handover();
    let undone = 0;
    const k = kept('wind-talk-a', async () => { undone++; });
    handover.keep(k);
    await handover.letGo('wind-talk-b', spoilt);
    expect(undone).toBe(0);
    expect(handover.take('wind-burn-b')).toBeNull(); // another's follower takes nothing
    expect(handover.take('wind-talk-b')).toBe(k);
    expect(handover.take('wind-talk-b')).toBeNull(); // taken once
    await handover.letGo(null, spoilt);
    expect(undone).toBe(0);
  });
  test('Handover: let go (its undo run, once) before any view but its follower, and at the run\'s end', async () => {
    const handover = new Handover();
    let undone = 0;
    handover.keep(kept('wind-talk-a', async () => { undone++; }));
    await handover.letGo('wind-burn-a', spoilt);
    expect(undone).toBe(1);
    await handover.letGo('wind-burn-a', spoilt);
    expect(undone).toBe(1);
    handover.keep(kept('wind-burn-a', async () => { undone++; }));
    await handover.letGo(null, spoilt);
    expect(undone).toBe(2);
    expect(handover.take('wind-burn-b')).toBeNull();
  });
  test('Handover: an undo that throws spoils the run, and the view is let go all the same', async () => {
    const handover = new Handover();
    handover.keep(kept('wind-talk-a', async () => { throw new Error('the talk would not end'); }));
    await expect(handover.letGo(null, spoilt)).rejects.toThrow('spoilt: Error: the talk would not end');
    expect(handover.take('wind-talk-b')).toBeNull();
  });
  test('shoot lets a kept view go before each view and at the end, keeps a KEEPS leader, and a -b reads from its leader\'s SHOT reading', () => {
    const text = source('dev/shots.ts');
    const start = text.indexOf('export async function runShots(');
    const body = text.slice(start, text.indexOf('\n}\n', start));
    expect(body).toContain('await handover.letGo(name, spoilt);');
    expect(body).toContain('KEEPS.has(name)');
    expect(body).toContain('await handover.letGo(null, spoilt);');
    expect(body).toContain('settle(read, viewFrom)');
  });
});

describe('wholeIn and boxesMeet: a crop wholly on the canvas, and two boxes of it that overlap', () => {
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 100);
  camera.updateMatrixWorld();
  const vp = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
  const square = (x0: number, x1: number, z: number) => [{ x: x0, y: -0.2, z }, { x: x1, y: -0.2, z }, { x: x0, y: 0.2, z }, { x: x1, y: 0.2, z }];
  test('wholeIn: every corner inside the canvas, none behind the eye', () => {
    expect(wholeIn(square(-0.5, 0.5, -1), vp, 200, 200)).toBe(true);
    expect(wholeIn(square(0.5, 1.2, -1), vp, 200, 200)).toBe(false); // runs off the right
    expect(wholeIn(square(-0.5, 0.5, 1), vp, 200, 200)).toBe(false); // behind
    expect(wholeIn([], vp, 200, 200)).toBe(false);
  });
  test('boxesMeet: an overlap of any pixel, not a shared edge', () => {
    const a = { x: 10, y: 10, w: 20, h: 20 };
    expect(boxesMeet(a, { x: 25, y: 25, w: 10, h: 10 })).toBe(true);
    expect(boxesMeet(a, { x: 30, y: 10, w: 10, h: 10 })).toBe(false);
    expect(boxesMeet(a, { x: 0, y: 0, w: 5, h: 5 })).toBe(false);
  });
});

// --- Stage 5 Part B, commit 4: the risen wait ---------------------------------------------------------------------

test('untilRisen\'s check: risen when every shown HuskMesh has bodyY 0, a hidden one not counted', () => {
  expect(allRisen([])).toBe(true);
  expect(allRisen([{ shown: true, bodyY: 0 }, { shown: true, bodyY: -0 }])).toBe(true);
  expect(allRisen([{ shown: true, bodyY: 0 }, { shown: true, bodyY: -0.0001 }])).toBe(false); // still coming out
  expect(allRisen([{ shown: true, bodyY: -1.9 }])).toBe(false);
  expect(allRisen([{ shown: true, bodyY: 0 }, { shown: false, bodyY: -1.9 }])).toBe(true); // an idle figure, hidden
});
test('every view that shows a Husk waits for it to stand (untilRisen), not a fixed time; a Husk still rising skips it', () => {
  const text = source('dev/shots.ts');
  expect(text).not.toContain('function risen(');
  expect(text).not.toContain('RISE_SPARE_MS');
  expect(text).toContain('const RISE_LIMIT_MS = 10_000;');
  expect(text).toContain("throw new Error('the Husk did not finish rising')");
  const bodyOf = (head: string): string => {
    const start = text.indexOf(head);
    expect(start, head).toBeGreaterThan(-1);
    return text.slice(start, text.indexOf('\n};\n', start));
  };
  // huskAt: the four NIGHT_TODAY_VIEWS with a Husk and HUSK_FAR_VIEWS; huskBurns: husk-burns and wind-burn-a; EMBER's two.
  for (const head of ['const huskAt = ', 'const huskBurns = ', 'const emberGate = ', 'const emberBurrow = ']) {
    expect(bodyOf(head), head).toContain('await untilRisen(game, RISE_LIMIT_MS);');
  }
  expect(NIGHT_TODAY_VIEWS.filter((n) => n.startsWith('husk-'))).toHaveLength(4);
  for (const n of [...NIGHT_TODAY_VIEWS.filter((v) => v.startsWith('husk-')), ...HUSK_FAR_VIEWS]) {
    expect(text).toMatch(new RegExp(`'${n}': huskAt\\(`));
  }
  expect(text).toContain("'ember-gate': emberGate(EMBER),");
  expect(text).toContain("'ember-burrow': emberBurrow(EMBER),");
});

// --- Stage 5 Part B, fix round 2 --------------------------------------------------------------------------------

describe('a dawn track point is clear of the night before it, on a held light (review 2, Important 1)', () => {
  /**
   * A game as the track's corridor leaves it on a held light (no far jump): the clock at the time point jumped to, and
   * a night whose debugSpawn puts a Husk out with its figure packed and its light lit, and whose clear() takes them all
   * back, as HuskPool.release does (the twin's run read 0 shown, packed and lit just after a clear).
   */
  function trackGame(): Game {
    const t = twinGame();
    const mesh = t.game.view.scene.getObjectByName(HERD_NAME)!.children[0] as THREE.InstancedMesh;
    let at: { day: number; phase: string; t: number } = { day: 1, phase: 'day', t: 0 };
    Object.assign(t.game, {
      clock: { jumpTo: (tp: typeof at) => { at = { ...tp }; }, timePoint: () => ({ ...at }) },
      night: {
        husks: t.husks,
        lanternOn: false,
        debugSpawn: () => { t.husks.push({}); mesh.count = t.husks.length; t.light.intensity = 2; },
        clear: () => { t.husks.length = 0; mesh.count = 0; t.light.intensity = 0; },
      },
    });
    return t.game;
  }
  /** corridor()'s way at a point: the jump, then at night its two Husks, never taken back. */
  const corridorLike = (tp: TimePoint) => async (game: Game): Promise<void> => {
    await jump(game, tp);
    if (tp.phase === 'night') for (let i = 0; i < 2; i++) game.night.debugSpawn(game.player, game.clock.timePoint());
  };
  const night: TimePoint = { day: 1, phase: 'night', t: 12 };
  const read = (game: Game) => {
    const { husks, shown, packed, lit } = twinReading(game, 0);
    return { husks, shown, packed, lit };
  };
  const shoot = async (game: Game, tp: TimePoint): Promise<void> => {
    const after = await heldAt(tp, corridorLike)(game);
    await after?.();
  };

  test('night 12, then dawn 3: no Husk shown, packed or lit at dawn, the same as dawn shot first', async () => {
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => setTimeout(() => f(performance.now()), 0));
    try {
      const after = trackGame();
      await shoot(after, night);
      expect(read(after)).toEqual({ husks: 2, shown: 0, packed: 2, lit: 1 }); // the night point's two, left behind
      await shoot(after, DAWN_INFO);
      const first = trackGame();
      await shoot(first, DAWN_INFO);
      expect(read(after)).toEqual({ husks: 0, shown: 0, packed: 0, lit: 0 });
      expect(read(after)).toEqual(read(first));
      expect(after.clock.timePoint()).toEqual(DAWN_INFO);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('a preset\'s time scales with the views the page plans (review 2, minor 5)', () => {
  const script = readFileSync(new URL('../../scripts/shots.mjs', import.meta.url), 'utf8');
  test('the page says how many views it will shoot, in the order it will shoot them, before the first', () => {
    const text = source('dev/shots.ts');
    const start = text.indexOf('export async function runShots(');
    const body = text.slice(start, text.indexOf('\n}\n', start));
    const plan = body.indexOf('console.log(`SHOTS planned ${order.length}`);'), shootAt = body.indexOf('await shootEach(order, shoot, skip)');
    expect(plan).toBeGreaterThan(-1);
    expect(shootAt).toBeGreaterThan(plan);
    expect(body).toContain('const order = shotOrder(wanted);');
  });
  test('the script: START_S and VIEW_S a planned view (the measured ones), the old 240 s until a plan comes; --timeout fixes it', () => {
    expect(script).toContain('const START_S = 30;');
    expect(script).toContain('const VIEW_S = 10;');
    expect(script).toContain('const UNPLANNED_S = 240;');
    expect(script).toMatch(/\/\^SHOTS planned \(\\d\+\)\$\/\.exec\(text\)/);
    expect(script).toContain('if (plan && opts.timeout === null) arm(START_S + VIEW_S * Number(plan[1]));');
    expect(script).toContain('arm(opts.timeout ?? UNPLANNED_S);');
    expect(script).toContain('timeout: null,');
  });
});

test("the ending views' site is the story's own exitSites (Part C step 0): the shots page keeps no copy of the placer to drift from it", () => {
  const w = createWorld(BENCH_SEED);
  expect(endingSite(w.exit)).toEqual(exitSites(w.exit));
  const src = source('dev/shots.ts');
  expect(src).toContain('return exitSites(exit);');
  expect(src).not.toContain('BEYOND_METRES');
});

describe("stage 5 Part C's views (C1): the story pieces in close-up, the ending at four moments, the story's programs", () => {
  const NIGHT_TP: TimePoint = { day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 };
  const freshRun = newRun;
  const sceneOf = (view: string): Scene => {
    const scene = {
      'story-stone': ACT2_SCENES.rescueFound, 'story-slab': ACT2_SCENES.cacheSettle, 'story-trap-burnt': ACT34_SCENES.huskBurns,
      'story-socket': ACT34_SCENES.coreDoor, 'story-socket-filled': ACT34_SCENES.coreDoor, 'story-timber': ACT34_SCENES.finalStart,
      'ending-out': ACT34_SCENES.ending, 'ending-back': ACT34_SCENES.ending, 'ending-sky': ACT34_SCENES.ending,
    }[view];
    if (!scene) throw new Error(`no scene for ${view}`);
    return scene;
  };

  test("Part C: the story pieces' views come after Part B's blocks, the guide's and the third-person views after them", () => {
    expect(PART_C_VIEWS).toEqual([
      'story-stone', 'story-slab', 'story-trap-burnt', 'story-socket', 'story-socket-filled', 'story-timber',
      'ending-out', 'ending-back', 'ending-sky', 'story-programs',
    ]);
    expect(SHOTS.slice(-afterB(), -guide() - tp() - sights() - board() - held() - move() - farm() - house() - life())).toEqual(PART_C_VIEWS);
    expect(SHOTS.slice(-afterB() - WIND_VIEWS.length, -afterB())).toEqual(WIND_VIEWS); // Part B's last block just before
  });

  test("shotOrder: every ending view is shot last but for the sights beyond the door, the ending first among them (the morning light stays to the run's end)", () => {
    expect(shotOrder(SHOTS).slice(-lastViews.length, -BEYOND_VIEWS.length)).toEqual(ENDING_VIEWS);
    expect(shotOrder(['ending-sky', 'corridor-night', 'ending', 'story-stone'])).toEqual(['corridor-night', 'story-stone', 'ending', 'ending-sky']);
    expect(ENDING_VIEWS).toEqual(['ending', 'ending-out', 'ending-back', 'ending-sky', 'story-programs']);
  });

  test("Part C's moments are the scenes' own: each ending moment is a camera key, or 2 s past the cut; each lies inside its scene", () => {
    const keys = ACT34_SCENES.ending!.camera.map((k) => k.t);
    expect(keys).toContain(PART_C_AT['ending-out']);
    expect(keys).toContain(PART_C_AT['ending-back']);
    expect(PART_C_AT['ending-sky']).toBe(ACT34_SCENES.ending!.camera.find((k) => k.cut)!.t + 2);
    for (const [view, t] of Object.entries(PART_C_AT)) {
      expect(t, view).toBeGreaterThan(0);
      expect(t, view).toBeLessThan(sceneOf(view).length);
    }
  });

  test("the close-ups' moments read each scene's cues and keys: the kneel, the slab's drag, the burnt trap, the empty and the filled socket, the first beam", () => {
    const { rescueFound, cacheSettle } = ACT2_SCENES, { huskBurns, coreDoor, finalStart } = ACT34_SCENES;
    expect(PART_C_AT['story-stone']).toBe(rescueFound!.camera[1].t + 2);
    expect(PART_C_AT['story-slab']).toBe(cacheSettle!.cues.find((c) => c.kind === 'sound' && c.id === 'slab')!.t + 0.4);
    expect(PART_C_AT['story-trap-burnt']).toBe(huskBurns!.cues.find((c) => c.kind === 'prop' && c.id === 'trap' && c.state === 'burnt')!.t + 0.6);
    expect(PART_C_AT['story-socket']).toBe(coreDoor!.cues.find((c) => c.kind === 'prop' && c.id === 'socket')!.t + 2);
    expect(PART_C_AT['story-socket-filled']).toBe(coreDoor!.cues.find((c) => c.kind === 'prop' && c.id === 'socket' && c.state === 'filled')!.t + 1);
    expect(PART_C_AT['story-timber']).toBe(finalStart!.cues.find((c) => c.kind === 'prop' && c.id === 'timber')!.t + 1);
    // the socket is set empty at 0 and filled later: the two views are different moments of the one scene
    expect(PART_C_AT['story-socket']).toBeLessThan(PART_C_AT['story-socket-filled']);
  });

  test("each close-up stands where its beat puts its scene (review S12): the beats' own formulas, which the story tests pin to the cues", () => {
    const w = createWorld(7), walls = wallsAt(w, NIGHT_TP, freshRun()), rescue = { ivo: 1234, cache: 1240 }; // any two maze cells
    const { sealed } = w.base, [ux, uz] = SIDE_UNIT[coreDoorSide(sealed)], at = anchorOf(sealed.outside, coreDoorSide(sealed));
    const anchors = { site: { ...cellCenter(rescue.ivo), yaw: 0 }, cache: cacheSpot(walls, rescue.cache) }; // rescue.ts:80, :85-86
    expect(partCSite('story-stone', w, walls, rescue), 'rescue.ts:150').toEqual(anchors); // pinned to the cue by rescue.test.ts:251-254
    expect(partCSite('story-slab', w, walls, rescue), 'rescue.ts:266').toEqual(anchors);
    const socket = { socket: { x: at.x, z: at.z, yaw: Math.atan2(ux, -uz) } }; // fire.ts:37-45
    expect(partCSite('story-socket', w, walls, rescue), 'fire.ts:202').toEqual(socket); // pinned to the cue by fire.test.ts:423
    expect(partCSite('story-socket-filled', w, walls, rescue)).toEqual(socket);
    expect(socket.socket, "the story's own socketSite").toEqual(socketSite(w).spot);
    const gate = { gate: insideGate(nearestGate(sealed.outside), CONFIG.FINAL.gateIn) }; // final.ts:72-74
    expect(partCSite('story-timber', w, walls, rescue), 'final.ts:127').toEqual(gate); // final.ts:126-127 cue the finalSave's spot, pinned by final.test.ts:197-199
    for (const v of ['ending-out', 'ending-back', 'ending-sky'] as const) expect(partCSite(v, w, walls, rescue)).toEqual(exitSites(w.exit)); // final.ts:47, :141
  });

  test("the burnt trap stands where husk-burns puts it: a dead end's centre near the north gate, facing out through its one open side", () => {
    const w = createWorld(BENCH_SEED), walls = wallsAt(w, NIGHT_TP, freshRun());
    const site = partCSite('story-trap-burnt', w, walls, { ivo: 0, cache: 0 });
    expect(Object.keys(site)).toEqual(['trap']);
    const { x, z, yaw } = site.trap!, cell = worldToCell(x, z), open = DIRS.filter((d) => canPass(walls, cell, d));
    expect(open).toHaveLength(1);
    expect(cellCenter(cell)).toEqual({ x, z });
    const [ux, uz] = SIDE_UNIT[open[0]];
    expect(yaw).toBe(Math.atan2(ux, -uz));
    expect(site.trap, "the story's own trapSpot").toEqual(trapSpot(walls, cell));
  });

  test("rescueCells: the rescue the game would place from the north gate's zone (rescueSite), the first day that has one; the bench seed's choice is pinned", () => {
    const w = createWorld(BENCH_SEED), walls = wallsAt(w, NIGHT_TP, freshRun()), from = cellIdx(MID, CONFIG.YARD_MIN - 1);
    const r = rescueCells(w, walls, BENCH_SEED)!;
    const site = rescueSite(w, walls, from, r.zone, BENCH_SEED, r.day)!;
    expect({ ivo: r.ivo, cache: r.cache }).toEqual({ ivo: site.ivo, cache: site.cache });
    for (let day = 1; day < r.day; day++) expect(rescueSite(w, walls, from, r.zone, BENCH_SEED, day)).toBeNull(); // the first day
    expect(r).toEqual({ day: 1, zone: 0, ivo: 8759, cache: 9222 }); // pinned: a story change that moves it fails here, not silently in the picture
  });

  test('the socket camera clears only the correct root for the duration of the scene', async () => {
    const people = livePeople(newPeople()), flags = people.story.flags;
    flags['burnt.root.2'] = 7;
    const saved = { ...flags };
    const release = await socketPreview(people, async () => {
      expect(flags).toEqual({ ...saved, 'burnt.root.0': 1 });
      return async () => { expect(flags['burnt.root.0']).toBe(1); };
    });
    expect(flags['burnt.root.0']).toBe(1);
    await release();
    expect(flags).toEqual(saved);
    await expect(socketPreview(people, async () => { throw Error('start'); })).rejects.toThrow('start');
    expect(flags).toEqual(saved);
    const fail = await socketPreview(people, async () => async () => { throw Error('end'); });
    await expect(fail()).rejects.toThrow('end');
    expect(flags).toEqual(saved);
    flags['burnt.root.0'] = 9;
    const again = await socketPreview(people, async () => async () => {});
    await again();
    expect(flags['burnt.root.0']).toBe(9);
  });

  test("closeUp is wired to the story's own pieces: the rescue's cells from rescueSite's search, each view's scene its beat's, the timber at dusk and the rest at night, one set of walls for site and stand", () => {
    const text = source('dev/shots.ts');
    const body = text.slice(text.indexOf('async function closeUp('), text.indexOf('async function endingAt('));
    expect(body).toContain('rescueCells(game.world, walls, game.seed)');
    expect(body).toContain('partCSite(view, game.world, walls, rescue)');
    expect(body).toContain('closeUpStand(view, walls, rescue, site)');
    expect(body).toContain('await jump(game, closeUpClock(view));');
    expect(body).toContain('{ id: CLOSE_UP_SCENE[view], site }');
    expect(body).toContain('site.socket ? socketPreview(game.people, film) : film()');
    expect(CLOSE_UP_SCENE).toEqual({
      'story-stone': 'rescueFound', 'story-slab': 'cacheSettle', 'story-trap-burnt': 'huskBurns',
      'story-socket': 'coreDoor', 'story-socket-filled': 'coreDoor', 'story-timber': 'finalStart',
    });
    expect(closeUpClock('story-timber')).toEqual({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 }); // finalStart: "Dusk."
    for (const v of ['story-stone', 'story-slab', 'story-trap-burnt', 'story-socket', 'story-socket-filled'] as const) expect(closeUpClock(v)).toEqual(NIGHT_TP);
  });

  test("partCSite names every view's site has no catch-all that returns a site: a view added later fails to compile, not into the ending's site", () => {
    const text = source('dev/shots.ts');
    const body = text.slice(text.indexOf('export function partCSite('), text.indexOf('const RESCUE_DAYS'));
    expect(body).toContain("case 'ending-out':");
    expect(body).toContain("case 'ending-back':");
    expect(body).toContain("case 'ending-sky':");
    expect(body).toContain('const unreachable: never = view;');
    expect(body).not.toMatch(/default:\s*(\/\/[^\n]*)?\s*return /); // the one default only throws, after the never check
  });

  test("the close-ups stand the player where their scene's camera needs the maze: story-stone in Ivo's cell, story-slab at the cache where the beat leaves them, the rest at their site", () => {
    const w = createWorld(BENCH_SEED), walls = wallsAt(w, NIGHT_TP, freshRun()), r = rescueCells(w, walls, BENCH_SEED)!;
    const cellsApart = (a: number, b: number): number => Math.max(Math.abs(cellXY(a)[0] - cellXY(b)[0]), Math.abs(cellXY(a)[1] - cellXY(b)[1]));
    const stone = closeUpStand('story-stone', walls, r, partCSite('story-stone', w, walls, r));
    expect(worldToCell(stone.x, stone.z)).toBe(r.ivo);
    const slab = closeUpStand('story-slab', walls, r, partCSite('story-slab', w, walls, r));
    expect(cellsApart(worldToCell(slab.x, slab.z), r.cache)).toBeLessThanOrEqual(1);
    expect(cellsApart(r.ivo, r.cache)).toBeGreaterThan(1); // the two views really stand in different places
    // the beat's own handback: cacheSettle's endAt, PLAYER_OUT out along the mouth from the cache's spot, turned to the slab
    expect(slab).toEqual(slabStand(walls, r.cache));
    const spot = cacheSpot(walls, r.cache), out = Math.hypot(slab.x - spot.x, slab.z - spot.z);
    expect(out).toBeGreaterThan(CONFIG.CELL / 2 - 1);
    expect(out).toBeLessThan(CONFIG.CELL + 1);
    for (const v of ['story-trap-burnt', 'story-socket', 'story-socket-filled', 'story-timber'] as const) {
      const site = partCSite(v, w, walls, r), at = site.trap ?? site.socket ?? site.gate!;
      expect(closeUpStand(v, walls, r, site), v).toEqual({ x: at.x, z: at.z, yaw: at.yaw });
    }
  });

  test("foundStand: the player in Ivo's cell, within reach, facing him", () => {
    const w = createWorld(BENCH_SEED), walls = wallsAt(w, NIGHT_TP, freshRun()), r = rescueCells(w, walls, BENCH_SEED)!;
    const p = foundStand(walls, r.ivo), ivo = cellCenter(r.ivo), side = DIRS.find((d) => canPass(walls, r.ivo, d))!, [ux, uz] = SIDE_UNIT[side];
    expect(worldToCell(p.x, p.z)).toBe(r.ivo);
    expect(Math.hypot(p.x - ivo.x, p.z - ivo.z)).toBeLessThan(CONFIG.RESCUE.reach);
    expect(p.yaw).toBeCloseTo(Math.atan2(-ux, uz));
  });

  test("story-programs: shot alone, the count read at the first frame, then every step in PROGRAM_STEPS' order, each let go before the next and its programs noted under its name", () => {
    const text = source('dev/shots.ts');
    const from = text.indexOf("'story-programs': async (game) => {");
    const body = text.slice(from, text.indexOf("    // The guide's (GUIDE_VIEWS)", from));
    expect(body).toContain('await atFirstDraw(game.view, () => {');
    expect(body).toContain('programsBefore = programCount(game);');
    expect(body).toContain('for (const step of PROGRAM_STEPS) {');
    // a step is marked after its frames are drawn, with what was made since the last mark
    const mark = body.slice(body.indexOf('const mark = '), body.indexOf('const failed = '));
    expect(mark.indexOf('await frames(PROGRAM_FRAMES);')).toBeLessThan(mark.indexOf('steps.push({ step, added: addedPrograms(seen, now) });'));
    expect(mark).toContain('seen = now;');
    // the step before is let go before a view is shown, but kept up under a step that follows on it; a step that throws is noted, and the rest still play
    const loop = body.slice(body.indexOf('for (const step of PROGRAM_STEPS) {'));
    expect(loop.indexOf('await letGo();')).toBeLessThan(loop.indexOf('const undo = await viewOf(step)(game);'));
    expect(loop.indexOf('await follows[step as (typeof PROGRAM_FOLLOWS)[number]]();')).toBeLessThan(loop.indexOf('await letGo();'));
    expect(loop).toContain('failed(step, e);');
    expect(body).toContain("found: async () => {\n          await jump(game, AFTERNOON);\n          return filmScene(game, { id: 'found' }, WAKE_AT);");
    expect(body).toContain("ending: () => endingAt(game, PART_C_AT['ending-sky']),");
    // the root wall burns as its beat's cue burns it, and the reading carries the steps
    expect(body).toContain("if (!game.breaks.ignite(wall.id)) throw new Error('the root wall would not light');");
    expect(body).toContain("'roots-burnt': () => until(() => Object.hasOwn(flags, burntFlag(wall.id)), BURN_WAIT_MS, 'the root wall did not burn out'),");
    expect(text).toContain('if (reading.programs && programSteps) reading.programs.steps = programSteps;');
    expect(text).toContain('programSteps = null;'); // each view starts it afresh
    expect(shotsWanted('?shots=1&only=story-programs')).toEqual(['story-programs']);
  });

  test("story-programs' steps: every first show the story has, each step shown by one thing, the pieces a beat still shows kept and the trap's burn gone", () => {
    const steps: readonly ProgramStep[] = PROGRAM_STEPS;
    expect(new Set(steps).size).toBe(steps.length);
    // each step is a sight's view, a Part C close-up, one of the view's own, or follows on the step before it: exactly one of them
    const kinds = (step: ProgramStep): number =>
      [step in PROGRAM_SIGHTS, step in PROGRAM_CLOSE_UPS, (PROGRAM_OWN as readonly string[]).includes(step), (PROGRAM_FOLLOWS as readonly string[]).includes(step)].filter(Boolean).length;
    for (const step of steps) expect(kinds(step), step).toBe(1);
    for (const step of [...Object.keys(PROGRAM_SIGHTS), ...Object.keys(PROGRAM_CLOSE_UPS), ...PROGRAM_OWN, ...PROGRAM_FOLLOWS]) expect(steps, step).toContain(step);
    for (const view of Object.values(PROGRAM_SIGHTS)) expect([...SIGHT_VIEWS, ...BEYOND_VIEWS] as readonly string[], view).toContain(view);
    // what the render review asked for (RN-2): a root wall and its burnt state, the box, a break, the truck, the glow, the gun's shot, each deep prop, an ending movie
    for (const step of ['roots-grown', 'roots-burning', 'roots-burnt', 'break', 'box-shut', 'box-open', 'truck-broken', 'truck-fixed', 'glow', 'shot', 'burrow', 'sleeper', 'heart', 'house', 'garden', 'sap', 'movie-out'] as const) {
      expect(steps, step).toContain(step);
    }
    // every state a deep prop has in a scene or a beat is shown by a step
    const world = createWorld(BENCH_SEED);
    const frames = Object.values(PROGRAM_SIGHTS).filter((view) => view in SIGHT_FILMS).map((view) => {
      const film = sightFilm(view as SightFilm, world, BENCH_SEED);
      return sceneFrame(sceneFor(film.call.id), film.at, { player: film.stand, npc: () => film.stand, place: () => film.stand, site: film.call.site ?? {} });
    });
    const shown = (prop: string): Set<string> => new Set(frames.flatMap((f) => f.props.filter((q) => q.id === prop).map((q) => q.state)));
    expect(shown('house')).toEqual(new Set(['lit', 'door']));
    expect(shown('heart')).toEqual(new Set(['dead', 'given'])); // alive is the burrow beat's own, shown by `heart` (burrow-heart)
    expect(shown('garden')).toEqual(new Set(['on']));
    expect(shown('box')).toEqual(new Set(['open'])); // shut is the box beat's own, shown by `box-shut`
    // a step that follows comes straight after the step it is done to
    expect(steps.indexOf('roots-burning')).toBe(steps.indexOf('roots-grown') + 1);
    expect(steps.indexOf('roots-burnt')).toBe(steps.indexOf('roots-burning') + 1);
    expect(steps.indexOf('shot')).toBe(steps.indexOf('exit-stand') + 1);
    // the night's own light is drawn before the first story piece shown in it, and the lantern's before the first shown under it
    expect(steps.slice(0, 2)).toEqual(['night', 'lantern']);
    // the ending's light stays to the page's end: nothing shown in the day's or the night's light comes after it
    const beyond = steps.slice(steps.indexOf('ending') + 1);
    for (const step of beyond) {
      if (step === 'shot') continue;
      expect(BEYOND_VIEWS as readonly string[], step).toContain(PROGRAM_SIGHTS[step as keyof typeof PROGRAM_SIGHTS]);
    }
    for (const step of steps.slice(0, steps.indexOf('ending'))) {
      if (step in PROGRAM_SIGHTS) expect(SIGHT_VIEWS as readonly string[], step).toContain(PROGRAM_SIGHTS[step as keyof typeof PROGRAM_SIGHTS]);
    }
    // the steps that go below come after every other before the ending: the page's book keeps ending 13 from the first of them on
    const below = ['burrow', 'sleeper', 'heart', 'heart-dead'] as const;
    expect(steps.slice(steps.indexOf('ending') - below.length, steps.indexOf('ending'))).toEqual(below);
    // the pieces from before the redesign that a beat still shows are kept; the trap's burn, which none cues, is not played
    expect(PROGRAM_CLOSE_UPS).toEqual({ stone: 'story-stone', slab: 'story-slab', socket: 'story-socket', 'socket-filled': 'story-socket-filled', timber: 'story-timber' });
    // (the exit night's beat and the twenty-first's are retired, beta stage 01: their files are gone)
    const beats = ['rescue', 'roots'].map((b) => source(`story/beats/${b}.ts`)).join('\n');
    // The timber's scene (finalStart) was the exit night's: it stays a close-up, with no beat to cue it now.
    for (const view of Object.values(PROGRAM_CLOSE_UPS)) if (view !== 'story-timber') expect(beats, view).toContain(`kind: 'scene', id: '${CLOSE_UP_SCENE[view]}'`);
    expect(CLOSE_UP_SCENE['story-trap-burnt']).toBe('huskBurns');
    for (const b of ['fire', 'rescue', 'roots']) expect(source(`story/beats/${b}.ts`), b).not.toContain("id: 'huskBurns'");
  });

  test("the break's step stands out in front of the pen's gate looking at it, and rams the gate alone; the shot's is a Husk down and its person walking out", () => {
    const gate = breakable('pen.gate'), { eye, at } = breakEye();
    expect(at).toEqual(gate.at);
    expect(Math.hypot(eye.x - gate.at.x, eye.z - gate.at.z)).toBeGreaterThan(Math.hypot(gate.spot.x - gate.at.x, gate.spot.z - gate.at.z) + 2); // back from where it is broken from
    expect(eye.yaw).toBeCloseTo(yawToward(eye.x, eye.z, gate.at.x, gate.at.z), 9);
    expect(eye.pitch).toBeLessThan(0);
    // the ram's circle meets the gate's box and neither fence's
    const text = source('dev/shots.ts');
    const r = Number(/const RAM_RADIUS = ([\d.]+);/.exec(text)![1]);
    expect(ramHits(at.x, at.z, r, {}).map((b) => b.id)).toEqual(['pen.gate']);
    const view = text.slice(text.indexOf('const breakView: View = '), text.indexOf('function standShot('));
    expect(view).toContain("if (game.breaks.ram(at.x, at.z, RAM_RADIUS).length === 0) throw new Error(");
    expect(view.indexOf('Object.assign(flags, before);')).toBeLessThan(view.indexOf('game.breaks.onDawn(game.clock.timePoint().day);')); // the flags back first: nothing is left for Ewan to mend
    const shot = text.slice(text.indexOf('function standShot('), text.indexOf('function views('));
    expect(shot).toContain('game.night.stand(standHuskOf(who.id), null);'); // Game's huskDown
    expect(shot).toContain('walkOutRoute(game.world.exit, who)');
    expect(shot).toContain("motion: 'walk'");
  });
});

describe("the guide's views: the Today card and its footprint trail by day in the Yard, at dusk out in the maze, and by night", () => {
  /** The angle between two yaws, 0 to pi. */
  const apart = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  test("they come after Part C's in SHOTS (the third-person views and the sights after them), are shot before the ending's views, and --only names the three alone", () => {
    expect(GUIDE_VIEWS).toEqual(['guide-day', 'guide-dusk', 'guide-night']);
    expect(SHOTS.slice(-guide() - tp() - sights() - board() - held() - move() - farm() - house() - life(), -tp() - sights() - board() - held() - move() - farm() - house() - life())).toEqual(GUIDE_VIEWS);
    for (const v of GUIDE_VIEWS) expect(SHOTS.filter((n) => n === v)).toEqual([v]);
    // scripts/shots.mjs --only guide-day,guide-dusk,guide-night: three planned (no leader, no ending view), in this order
    expect(shotOrder(shotsWanted('?shots=1&only=guide-day,guide-dusk,guide-night')!)).toEqual(GUIDE_VIEWS);
    expect(shotOrder(shotsWanted('?shots=1&only=guide-night,guide-day')!)).toEqual(['guide-day', 'guide-night']);
    const order = shotOrder(SHOTS), next = order.indexOf(TP_VIEWS[0]);
    expect(order.slice(next - guide(), next)).toEqual(GUIDE_VIEWS); // the third-person views, the sights, then the ending's light, come after
    expect(next).toBeLessThan(order.indexOf('ending'));
  });

  test("their clocks: noon on day 1; a third into day 2's dusk, before the gates begin to close; the views' night", () => {
    expect(GUIDE_AT).toEqual({
      'guide-day': { day: 1, phase: 'day', t: CONFIG.DAY / 2 },
      'guide-dusk': { day: 2, phase: 'dusk', t: CONFIG.DUSK / 3 },
      'guide-night': { day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 },
    });
    expect(GUIDE_AT['guide-dusk'].t).toBeLessThan(CONFIG.DUSK - CONFIG.GATE_CLOSE);
    expect(GUIDE_GATE_OUT).toBe(3 * CONFIG.CELL);
  });

  test('alongPath: the point so many metres along a path, its end past it', () => {
    const path = [{ x: 0, z: 0 }, { x: 0, z: 4 }, { x: 3, z: 4 }];
    expect(alongPath(path, 0)).toEqual({ x: 0, z: 0 });
    expect(alongPath(path, 2)).toEqual({ x: 0, z: 2 });
    expect(alongPath(path, 4)).toEqual({ x: 0, z: 4 });
    expect(alongPath(path, 5)).toEqual({ x: 1, z: 4 });
    expect(alongPath(path, 9)).toEqual({ x: 3, z: 4 });
    expect(alongPath([{ x: 1, z: 1 }], 3)).toEqual({ x: 1, z: 1 });
    expect(() => alongPath([], 1)).toThrow(RangeError);
  });

  test('woodAtCarry: the woodcutting through its chop and its first load, the second in hand, on the runner; nothing leaves or reaches the stores', () => {
    const people = livePeople(newPeople()), stores = { ...people.stores }, runner = new DutyRunner();
    const run = woodAtCarry(runner, people, 1);
    expect(runner.run).toBe(run);
    expect(run.def.id).toBe('wood.fell');
    expect({ step: run.stepIndex, progress: run.progress, target: run.target, carrying: run.carrying, done: run.done })
      .toEqual({ step: 1, progress: 1, target: 2, carrying: true, done: false });
    expect(people.stores).toEqual(stores);
    expect(people.felled).toBe(0);
    expect(people.story.flags['task.wood.fell']).toBeUndefined();
  });

  test("guide-day's card is the task's: Woodcutting (nobody's work since Bram was cut), the chop done, the carry now at 1 / 2, the split to do, the woodpile its place", () => {
    const people = livePeople(newPeople()), run = woodAtCarry(new DutyRunner(), people, 1), tp = GUIDE_AT['guide-day'];
    const spot = (at: StepAt) => stationSpot(at === 'bed' ? 'bed1' : at, tp.day, BENCH_SEED, people.felled);
    const { eye } = woodEye(tp.day, BENCH_SEED, people.felled);
    const g = guideFor({
      tp, player: eye, story: null, held: false, runLine: null, flags: {}, touch: false, pin: null,
      duties: {
        duty: null, label: null, known: false, done: false, runDay: false, start: null, board: spot('board'),
        task: {
          def: run.def, title: dutyLabel(run.def.duty), stepIndex: run.stepIndex, progress: run.progress, target: run.target, carrying: run.carrying,
          spot, repair: 'the pen gate',
        },
      },
    });
    expect(g.source).toBe('task');
    expect(g.title).toBe('Woodcutting');
    expect(g.steps.map((s) => [s.state, s.count ?? null])).toEqual([['done', null], ['now', '1 / 2'], ['todo', null]]);
    expect(g.target).toEqual({ ...stationSpot('woodpile', tp.day, BENCH_SEED, 0), label: 'woodpile', reach: CONFIG.DUTIES.reach });
  });

  test("guide-day's eye: by the next tree to fell in the NW forest, in the Yard, looking down the trail's walk-graph way to the woodpile, roughly toward it, at the ground", () => {
    const tp = GUIDE_AT['guide-day'], { eye, target, path } = woodEye(tp.day, BENCH_SEED, 0);
    const tree = stationSpot('fellTree', tp.day, BENCH_SEED, 0), pile = stationSpot('woodpile', tp.day, BENCH_SEED, 0);
    expect({ x: eye.x, z: eye.z }).toEqual(tree);
    expect(eye.x < 0 && eye.z < 0).toBe(true); // the forest's quadrant
    expect(isYard(worldToCell(eye.x, eye.z))).toBe(true);
    expect(target).toEqual(pile);
    expect(path).toEqual(guidePath(tree, pile, null)); // the path GameUi lays from there
    expect(path.length).toBeGreaterThan(2); // the walk graph's way, not the straight fallback
    const look = alongPath(path, GUIDE_LOOK);
    expect(eye.yaw).toBeCloseTo(yawToward(eye.x, eye.z, look.x, look.z), 9);
    expect(apart(eye.yaw, yawToward(eye.x, eye.z, pile.x, pile.z))).toBeLessThan(Math.PI / 4);
    expect(eye.pitch).toBeCloseTo(Math.atan2(-CONFIG.PLAYER.eye, Math.hypot(look.x - eye.x, look.z - eye.z)), 9);
  });

  test("guide-dusk on the bench's seed: a gate's way out runs three cells straight at day 2's dusk; the eye stands in the maze facing the gate, and the guide's way home is that gate, its trail back through it", () => {
    const world = createWorld(BENCH_SEED), tp = GUIDE_AT['guide-dusk'], walls = wallsAt(world, tp, newRun());
    const v = gateView(world.base.gateEdges, walls, GUIDE_GATE_OUT);
    expect(v).not.toBeNull();
    const cell = worldToCell(v!.x, v!.z);
    expect(cell).toBeGreaterThanOrEqual(0);
    expect(isYard(cell)).toBe(false);
    const g = guideFor({ tp, player: v!, story: null, held: false, duties: null, runLine: null, flags: {}, touch: false, pin: null });
    expect({ source: g.source, title: g.title, label: g.target?.label }).toEqual({ source: 'home', title: 'Get back inside', label: GATE_NAMES[v!.gate] });
    expect(apart(v!.yaw, yawToward(v!.x, v!.z, g.target!.x, g.target!.z))).toBeLessThan(Math.PI / 8);
    const path = guidePath(v!, g.target!, walls);
    expect(path).not.toBeNull();
    expect(path!.at(-1)).toEqual({ x: g.target!.x, z: g.target!.z });
    const inYard = path!.map((p) => isYard(worldToCell(p.x, p.z)));
    expect(inYard[0]).toBe(false);
    expect(inYard.at(-1)).toBe(true); // out in the maze, then through the gate into the Yard
  });

  test("the views are wired to them: guide-day and -night are guideWood at their clocks, guide-dusk guideHome; the task begun after the jump's step, each card and trail waited for from its own source", () => {
    const text = source('dev/shots.ts');
    expect(text).toContain("'guide-day': guideWood(GUIDE_AT['guide-day']),");
    expect(text).toContain("'guide-dusk': guideHome(GUIDE_AT['guide-dusk']),");
    expect(text).toContain("'guide-night': guideWood(GUIDE_AT['guide-night']),");
    const wood = text.slice(text.indexOf('const guideWood = '), text.indexOf('const guideHome = '));
    const order = ['await jump(game, tp);', 'stand(game, eye.x, eye.z, eye.yaw, eye.pitch);', 'await frames(GUIDE_FRAMES);', 'woodAtCarry(game.duties.runner, game.people, tp.day);', "await guideShown(game, watch, 'task');"];
    for (let i = 1; i < order.length; i++) expect(wood.indexOf(order[i]), order[i]).toBeGreaterThan(wood.indexOf(order[i - 1]));
    expect(wood.indexOf(order[0])).toBeGreaterThan(-1);
    expect(wood).toContain('game.duties.runner.abandon();');
    const home = text.slice(text.indexOf('const guideHome = '), text.indexOf('function views('));
    expect(home).toContain('gateView(game.world.base.gateEdges, wallsAt(game.world, tp, game.run), GUIDE_GATE_OUT)');
    expect(home).toContain("await guideShown(game, watch, 'home');");
    expect(home).toContain('GATE_NAMES[v.gate]');
  });
});

describe("the redesign's sights: the new things in the world, each from its own beat's place, and the movies' frames that show them", () => {
  const world = createWorld(BENCH_SEED);
  const spot = { x: 0, z: 0, yaw: 0 };
  const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
  /** The angle between two yaws, 0 to pi. */
  const apart = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  /** A film view's frame at its moment, on the site its view films it at. */
  const frameOf = (view: SightFilm) => {
    const film = sightFilm(view, world, BENCH_SEED);
    return sceneFrame(sceneFor(film.call.id), film.at, { player: film.stand, npc: () => spot, place: () => spot, site: film.call.site ?? {} });
  };
  const propOf = (view: SightFilm, id: string): string | undefined => frameOf(view).props.find((p) => p.id === id)?.state;

  test("the stores' landing, at rest and on a wreck day: one eye for both, the landing and the corner its crates are set down in before it", () => {
    // The two views, among the sights shot before the ending, with the things in the yard and not below.
    expect(SIGHT_VIEWS).toContain('landing-rest');
    expect(SIGHT_VIEWS).toContain('landing-wreck');
    expect(SIGHT_VIEWS.indexOf('landing-wreck')).toBe(SIGHT_VIEWS.indexOf('landing-rest') + 1);
    expect(SIGHT_VIEWS.indexOf('landing-wreck')).toBeLessThan(SIGHT_VIEWS.indexOf('burrow-start'));
    // The same hour of the afternoon on two days: one no wreck comes on, one a wreck's stores were set down on that morning.
    expect(LANDING_POINTS.rest.phase).toBe('day');
    expect(LANDING_POINTS.wreck).toEqual({ ...LANDING_POINTS.rest, day: LANDING_POINTS.wreck.day });
    expect(storesAt(LANDING_POINTS.rest)).toBe(false);
    expect(storesAt(LANDING_POINTS.wreck)).toBe(true);
    // The eye: in the open yard, 7 to 12 m from the landing, and both the landing and its crates within 35 degrees of where it looks.
    const eye = landingEye(), hatch = BASE_PROPS.find((p) => p.kind === 'cage')!;
    for (const prop of BASE_PROPS) expect(distanceToBox(eye, footprint(prop)), `by ${prop.kind}`).toBeGreaterThan(0.6);
    expect(dist(eye, hatch)).toBeGreaterThan(7);
    expect(dist(eye, hatch)).toBeLessThan(12);
    const view = new CageView();
    view.pose(null, true);
    view.updateMatrixWorld(true);
    const crates = new THREE.Box3().setFromObject(view.getObjectByName('cageCrates')!).getCenter(new THREE.Vector3());
    expect(dist(crates, hatch)).toBeGreaterThan(3); // set down beside it, not on it
    expect(apart(eye.yaw, yawToward(eye.x, eye.z, hatch.x, hatch.z))).toBeLessThan((35 * Math.PI) / 180);
    expect(apart(eye.yaw, yawToward(eye.x, eye.z, crates.x, crates.z))).toBeLessThan((35 * Math.PI) / 180);
    expect(dist(eye, crates)).toBeGreaterThan(3);
    expect(eye.pitch).toBeLessThan(0); // down on a curb 0.45 m high
    expect(eye.pitch).toBeGreaterThan(-0.4);
  });

  test("Kit's route, at the wall's foot and a few marks up: climbed as the beat takes you, the look on the next mark and that mark the lit one, then down again", async () => {
    // The two views, among the sights shot before the ending and above ground.
    expect(SIGHT_VIEWS.indexOf('route-up')).toBe(SIGHT_VIEWS.indexOf('route-foot') + 1);
    expect(SIGHT_VIEWS.indexOf('route-foot')).toBeGreaterThan(0);
    expect(SIGHT_VIEWS.indexOf('route-up')).toBeLessThan(SIGHT_VIEWS.indexOf('burrow-start'));
    expect(ROUTE_HELD['route-foot']).toBe(0); // the first mark: touched from the ground
    expect(ROUTE_HELD['route-up']).toBeGreaterThanOrEqual(3); // a few marks up
    expect(ROUTE_HELD['route-up']).toBeLessThan(TOP - 2); // with marks still over it
    expect(REACH_FRAMES / 60).toBeGreaterThan(ROUTE.reach * 3); // a reach's time at 60 frames a second, three times over
    // The beat itself, stepped as the game steps it: the player held on the perch its rules gave at the last step.
    const rig = (talking: StoryCtx['talking'] | (() => StoryCtx['talking']) = null, dev = newDev()) => {
      const people = livePeople(newPeople()), story = newStory();
      setFlag(people, mission('memkit'), 1);
      setFlag(people, F.kitChalk, 1);
      const beat = climbBeat();
      const player = { x: 0, z: 0, yaw: 0, pitch: 0 };
      let queued: StoryInput[] = [], rules: Partial<StoryRules> = {}, steps = 0;
      const said: StoryCue[] = [];
      const ctx = (): StoryCtx => ({
        tp: { day: 2, phase: 'day', t: 300 }, dt: 1 / 30, people, talking: typeof talking === 'function' ? talking() : talking, story, dev, world: ROUTE_WORLD,
        player: { ...player, coarse: false, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
      }) as unknown as StoryCtx;
      const game: RouteGame = {
        player,
        storySystem: { use: (i) => (queued.push({ kind: 'use', use: (i as { use: string }).use } as StoryInput), true), rules: () => rules },
      };
      const step = async (): Promise<number> => {
        if (rules.perch) Object.assign(player, { x: rules.perch.x, z: rules.perch.z });
        const c = ctx(), from = said.length;
        beat.step(c, queued, said);
        queued = [];
        rules = { ...beat.rules!(c) };
        // As Game does: a place cue puts you there (onto a top, at a foot).
        for (const cue of said.slice(from)) if (cue.kind === 'place') Object.assign(player, { x: cue.spot.x, z: cue.spot.z, yaw: cue.spot.yaw });
        return ++steps;
      };
      return { game, step, player, story, dev, state: () => beat.props!(ctx())[0].state, uses: () => beat.uses!(ctx()).map((u) => u.use), perch: () => rules.perch ?? null, top: () => rules.top ?? null, steps: () => steps };
    };
    for (const held of Object.values(ROUTE_HELD)) {
      const r = rig();
      expect(r.state()).toBe('chalked'); // on the ground no mark is lit
      await climbTo(r.game, held, r.step);
      expect(r.perch()!.y).toBeCloseTo(perchOf(held).y, 9);
      expect(r.state(), `held ${held}`).toBe(`next${held + 1}`); // the next mark is the lit one
      // The look is right on it, so the reach is what play offers there.
      expect({ yaw: r.player.yaw, pitch: r.player.pitch }).toEqual(lookAt(held, held + 1));
      expect(aimAt(held, r.player.yaw, r.player.pitch)).toBe('reach');
      expect(r.uses()).toEqual(['wallReach']);
      await climbOff(r.game, r.step);
      expect(r.perch()).toBeNull();
      expect(r.state()).toBe('chalked');
      expect(Math.hypot(r.player.x - routeFoot().x, r.player.z - routeFoot().z)).toBeLessThan(1e-9);
      await climbOff(r.game, r.step); // on the ground already: nothing to do
      expect(r.perch()).toBeNull();
    }
    // A route that does not open (in a talk: beta stage 05 opens it at every hour) throws, and is not waited on for ever.
    const shut = rig('kit');
    await expect(climbTo(shut.game, 0, shut.step)).rejects.toThrow("Kit's route was not started");
    expect(shut.steps()).toBeLessThanOrEqual(START_FRAMES + 2);
    // Beta 15c: Kit's line at the foot ('kit.air' the longest) or a fall's winded spell holds the start past REACH_FRAMES:
    // it is asked again each frame until heard, for longer than the spell (ladder-air was skipped after ladder-spikes).
    expect(START_FRAMES / 60).toBeGreaterThan(WINDED);
    const talked = rig(() => (talked.steps() < REACH_FRAMES * 2 ? 'kit' : null));
    await climbTo(talked.game, 0, talked.step);
    expect(talked.perch()).not.toBeNull();
    expect(talked.steps()).toBeGreaterThan(REACH_FRAMES * 2);
    // Beta stage 05: over the rim onto the top, and off it again by the save (offTop's way).
    const over = rig();
    await climbOver(over.game, over.step);
    expect(over.top()).toMatchObject({ y: CONFIG.WALL_H, sit: false });
    expect(over.perch()).toBeNull();
    await over.step();
    expect(over.story.climb.up).not.toBeNull();
    over.story.climb.up = null;
    await over.step();
    expect(over.top()).toBeNull();
    // The ladder's fixes staged as P1 lines: the raised route, climbed to each ladder view's mark and down; the staging undone.
    for (const [view, held] of Object.entries(LADDER_HELD)) {
      const r = rig();
      const unstage = stageLadder(r.dev.notes, view === 'ladder-raised' ? 1 : view === 'ladder-spikes' ? 2 : 3);
      expect(ladderStep(r.dev)).toBe(view === 'ladder-raised' ? 1 : view === 'ladder-spikes' ? 2 : 3);
      await climbTo(r.game, held, r.step, kitRoute(true));
      expect(r.perch()!.y, view).toBeCloseTo(perchOf(held, kitRoute(true)).y, 9);
      expect(held).toBeLessThan(topOf(kitRoute(true))); // under the rim: the spikes and the air wall seen, not met
      await climbOff(r.game, r.step, kitRoute(true));
      expect(r.perch()).toBeNull();
      unstage();
      expect(r.dev.notes).toEqual([]);
    }
  });

  test('beta stage 05: the climb views come straight after the route\'s, and the stack shown is a climbable one', () => {
    const at = SIGHT_VIEWS.indexOf('route-up');
    expect(SIGHT_VIEWS.slice(at + 1, at + 6)).toEqual(['climb-top', 'ladder-raised', 'ladder-spikes', 'ladder-air', 'stack-tall']);
    expect(STACK_SHOWN).toBeGreaterThanOrEqual(STACK.climbable);
    expect(STACK_SHOWN).toBeLessThan(STACK.crash);
    expect(TOP_PITCH).toBeLessThan(0);
  });

  test("they come last in SHOTS, those beyond the door after the rest: the first block is shot before the ending's views and the second after them", () => {
    expect(SHOTS.slice(-sights())).toEqual([...SIGHT_VIEWS, ...BEYOND_VIEWS]);
    expect(new Set(SHOTS).size).toBe(SHOTS.length);
    const order = shotOrder(SHOTS);
    expect(order.slice(-BEYOND_VIEWS.length)).toEqual(BEYOND_VIEWS);
    expect(order.indexOf(SIGHT_VIEWS.at(-1)!)).toBeLessThan(order.indexOf('ending'));
    // --only: whatever order they are asked in, a sight before the ending and one beyond the door after it
    expect(shotOrder(shotsWanted('?shots=1&only=end8-door,ending,husk-rag')!)).toEqual(['husk-rag', 'ending', 'end8-door']);
    expect(shotOrder(shotsWanted('?shots=1&only=exit-stand,glow-night')!)).toEqual(['glow-night', 'exit-stand']);
    // the views that go below are the last before the ending: the page's book keeps ending 13 from the first of them on
    expect(SIGHT_VIEWS.slice(-7)).toEqual(['burrow-start', 'burrow-start-day', 'burrow-sleeper', 'burrow-heart', 'end7-alive', 'end7-dead', 'end7-fire']);
    const goesBelow = (view: string): boolean => {
      if (!(view in SIGHT_FILMS)) return view.startsWith('burrow-');
      const { stand } = sightFilm(view as SightFilm, world, BENCH_SEED);
      return isBelow(stand.x, stand.z);
    };
    expect(SIGHT_VIEWS.map(goesBelow)).toEqual(SIGHT_VIEWS.map((_, i) => i >= SIGHT_VIEWS.length - 7));
    // a movie that shows the slope is beyond the door; one that does not is not
    for (const [view, { id }] of Object.entries(SIGHT_FILMS)) {
      const beyond = sceneFor(id).cues.some((c) => c.kind === 'prop' && c.id === 'beyond');
      expect((BEYOND_VIEWS as readonly string[]).includes(view), view).toBe(beyond);
      expect((SIGHT_VIEWS as readonly string[]).includes(view), view).toBe(!beyond);
    }
  });

  test('every film view holds its scene inside its length, clear of any fade, on the prop and the line it is named for', () => {
    for (const view of Object.keys(SIGHT_FILMS) as SightFilm[]) {
      const { id, at } = SIGHT_FILMS[view];
      expect(at, view).toBeGreaterThan(0);
      expect(at, view).toBeLessThan(sceneFor(id).length);
      expect(frameOf(view).fade, view).toBe(0);
      expect(frameOf(view).flash, view).toBe(0);
    }
    // the box: open, still on gunTaken's first shot, before Ivo sets off
    const gun = sceneFor('gunTaken');
    expect(propOf('box-open', 'box')).toBe('open');
    expect(SIGHT_FILMS['box-open'].at).toBeLessThan(Math.min(gun.camera[1].t, ...gun.marks.map((m) => m.t)));
    // the garden: the wall's top before the black, then the garden with the black gone
    const climb = sceneFor('end14');
    expect(SIGHT_FILMS['garden-climb'].at).toBeGreaterThanOrEqual(climb.camera[1].t);
    expect(propOf('garden-climb', 'garden')).toBeUndefined();
    expect(propOf('garden-top', 'garden')).toBe('on');
    // ending 7: the heart alive, dead with the lights still up, then the base's fire with them down
    expect(propOf('end7-alive', 'heart')).toBe('alive');
    expect(propOf('end7-dead', 'heart')).toBe('dead');
    expect(frameOf('end7-dead').lights).toBe(1);
    expect(frameOf('end7-fire').lights).toBeLessThan(1);
    // Rook and Pell: Mara stood in your way with the gun, so she is not at this fire (the stolen-gun line's second blocker).
    expect(frameOf('end7-fire').actors.map((a) => a.who).sort()).toEqual(['pell', 'rook']);
    expect(isBelow(frameOf('end7-dead').cam.x, frameOf('end7-dead').cam.z)).toBe(true);
    expect(isBelow(frameOf('end7-fire').cam.x, frameOf('end7-fire').cam.z)).toBe(false);
    // ending 8: the house lit through your walk and at her shut door, then her door open, then her line
    for (const v of ['end8-walk', 'end8-window', 'end8-house'] as const) expect(propOf(v, 'house'), v).toBe('lit');
    for (const v of ['end8-door', 'end8-line'] as const) expect(propOf(v, 'house'), v).toBe('door');
    const maker = sceneFor('end8'), cut = maker.camera.find((k) => k.cut)!.t;
    expect(SIGHT_FILMS['end8-window'].at).toBeLessThan(cut);
    expect(SIGHT_FILMS['end8-house'].at).toBeGreaterThanOrEqual(cut);
    expect(frameOf('end8-door').line).toBeNull();
    expect(frameOf('end8-line').line?.text).toBe('Have you seen them?');
    expect(frameOf('end8-walk').actors).toHaveLength(MEMORY_PEOPLE.length); // those who walked out, along your way
    // ending 20: the heart alive, then given, below; then her open door with Hollis before it, her line, and everyone out
    expect(propOf('end20-heart', 'heart')).toBe('alive');
    expect(propOf('end20-given', 'heart')).toBe('given');
    for (const v of ['end20-heart', 'end20-given'] as const) {
      expect(isBelow(frameOf(v).cam.x, frameOf(v).cam.z), v).toBe(true);
      expect(propOf(v, 'beyond'), v).toBeUndefined();
    }
    for (const v of ['end20-house', 'end20-line', 'end20-out'] as const) {
      expect(propOf(v, 'house'), v).toBe('door');
      expect(propOf(v, 'beyond'), v).toBe('on');
      expect(isBelow(frameOf(v).cam.x, frameOf(v).cam.z), v).toBe(false);
    }
    expect(frameOf('end20-line').line?.text).toBe('…There you are.');
    const back = sceneFor('end20').camera.filter((k) => k.cut).at(-1)!.t;
    expect(SIGHT_FILMS['end20-line'].at).toBeLessThan(back);
    expect(SIGHT_FILMS['end20-out'].at).toBeGreaterThan(back);
  });

  test("each film is set on its own beat's site, the player where the run has them when it plays (the near detail follows the player)", () => {
    const you = standLayout(world.exit, BENCH_SEED, ALL_HUSKS, []).you;
    const deep = { heart: heartSpot(), burrow: burrowStart() };
    const box = sightFilm('box-open', world, BENCH_SEED);
    expect(box.call).toEqual({ id: 'gunTaken', site: { box: boxSite().spot } });
    expect(box.stand).toEqual(boxSite().spot);
    const garden = sightFilm('garden-top', world, BENCH_SEED);
    expect(garden.call).toEqual({ id: 'end14', site: { site: climbSite(), garden: GARDEN_SPOT } }); // climb.ts:33
    expect(garden.stand).toEqual(climbSite());
    const heart = sightFilm('end7-dead', world, BENCH_SEED);
    expect(heart.call).toEqual({ id: 'end7', site: deep }); // burrow.ts's shootHeart
    expect(heart.stand).toEqual(heartStand());
    expect(heart.tp.phase).toBe('night');
    const maker = sightFilm('end8-door', world, BENCH_SEED);
    expect(maker.call).toEqual({ id: 'end8', site: { ...exitSites(world.exit), crowd: [...MEMORY_PEOPLE] } }); // everyone out
    expect(maker.stand).toEqual(you);
    const back = sightFilm('end20-out', world, BENCH_SEED);
    expect(back.call).toEqual({ id: 'end20', site: { ...exitSites(world.exit), crowd: MEMORY_PEOPLE.filter((id) => id !== 'hollis'), ...deep } });
    expect(back.stand).toEqual(heartStand()); // below, at the heart, where touching it leaves you
    expect(isBelow(back.stand.x, back.stand.z)).toBe(true);
    // the exit door is down for the two filmed at it, and for no other
    for (const view of Object.keys(SIGHT_FILMS) as SightFilm[]) expect(sightFilm(view, world, BENCH_SEED).door, view).toBe(['end8', 'end20'].includes(SIGHT_FILMS[view].id));
    expect(STAND_NEAR).toBeGreaterThan(0);
    expect(STAND_NEAR).toBeLessThan(10); // short of the front arc
  });

  test("`_cut/`'s eyes: where the lift leaves you, Juno's bed from along its passage at a crouch, the heart room's machines from its far end; none within a bed's reach with the lantern lit", () => {
    const eyes = belowEyes(), beds = bedsOf([]);
    const cellOf = (p: { x: number; z: number }): number =>
      burrowCells().findIndex((c) => c.cx === Math.round((p.x - BURROW_ORIGIN.x) / CONFIG.CELL) && c.cy === Math.round((p.z - BURROW_ORIGIN.z) / CONFIG.CELL));
    for (const [name, eye] of Object.entries(eyes)) {
      expect(isBelow(eye.x, eye.z), name).toBe(true);
      expect(cellOf(eye), name).toBeGreaterThanOrEqual(0); // in a cell of the cave
      for (const b of burrowBoxes(eye.x, eye.z)) expect(eye.x > b.minX && eye.x < b.maxX && eye.z > b.minZ && eye.z < b.maxZ, name).toBe(false); // and in none of its walls
      const reach = bedStirRadius({ x: eye.x, z: eye.z, crouched: eye.crouched, sprinting: false, lantern: true, still: true });
      for (const b of beds) expect(dist(eye, b.spot), name).toBeGreaterThan(reach); // no view wakes a sleeper (a catch)
      // and not even as the view lands (a step that moved you: not yet still), but at the bed the view is of, which a crouch stirs no faster than it settles
      const landing = bedStirRadius({ x: eye.x, z: eye.z, crouched: eye.crouched, sprinting: false, lantern: true, still: false });
      for (const b of beds) if (!(name === 'sleeper' && b.owner === SLEEPER_SHOWN)) expect(dist(eye, b.spot), `${name} ${b.owner}`).toBeGreaterThan(landing);
    }
    expect(eyes.start).toEqual({ ...BOTTOM, yaw: 0, pitch: 0, crouched: false }); // the lift's ride down: { ...BOTTOM, yaw: 0 }
    // Juno's: in the cell joined to her bed's, along the passage, turned to it and looking down at it from a crouch
    const s = beds.find((b) => b.owner === SLEEPER_SHOWN)!;
    expect(s.cell).toBe(12);
    expect(eyes.sleeper.crouched).toBe(true);
    expect(linked(cellOf(eyes.sleeper), cellOf(s.spot))).toBe(true);
    expect(dist(eyes.sleeper, s.spot)).toBeCloseTo(Math.hypot(SLEEPER_BACK, BED_OFF), 9);
    expect(eyes.sleeper.yaw).toBeCloseTo(yawToward(eyes.sleeper.x, eyes.sleeper.z, s.spot.x, s.spot.z), 9);
    expect(eyes.sleeper.pitch).toBeLessThan(0);
    // the heart room's: roomStand, facing the door (south), past the two machines, whose screens face it
    expect({ x: eyes.heart.x, z: eyes.heart.z }).toEqual({ x: roomStand().x, z: roomStand().z });
    expect(apart(eyes.heart.yaw, roomStand().yaw)).toBeCloseTo(0, 9);
    expect(eyes.heart.crouched).toBe(false);
    for (const m of [TERMINAL_SPOT, CONSOLE_SPOT]) expect(m.z).toBeGreaterThan(eyes.heart.z); // in front, between you and the door
    expect(dist(eyes.heart, beds.find((b) => b.owner === 'you')!.spot)).toBeGreaterThan(stirRadius({ x: 0, z: 0, crouched: false, sprinting: false, lantern: true })); // NPC_10's bed by the door: out of reach by day
  });

  test('the root wall, the box, the truck, her parts and the sap root: each eye faces its own thing from clear ground', () => {
    const afternoon: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 }, next: TimePoint = { ...afternoon, day: 2 };
    // the root wall over the sealed door: square on, out from its face, in its own cell or (when that is open behind) the next
    const w = rootWalls(world)[0], walls = wallsAt(world, afternoon, newRun()), root = rootEye(world, walls);
    expect(w.right).toBe(true);
    expect(root.yaw).toBe(w.spot.yaw);
    expect(root.pitch).toBe(ROOT_PITCH.grown); // up its 5 m
    expect(rootEye(world, walls, true)).toEqual({ ...root, pitch: 0 }); // burnt: level, on the stumps and the soot
    expect(ROOT_PITCH.grown).toBeGreaterThan(0);
    const out = dist(root, w.wall), behind = ({ N: 'S', E: 'W', S: 'N', W: 'E' } as const)[w.side];
    expect(out).toBeCloseTo(canPass(walls, w.cell, behind) ? ROOT_BACK_OPEN : ROOT_BACK, 9);
    expect(apart(root.yaw, yawToward(root.x, root.z, w.wall.x, w.wall.z))).toBeCloseTo(0, 9);
    expect(ROOT_BACK).toBeLessThan(CONFIG.CELL - 2 * (CONFIG.CELL / 2 - WALL_FACE) - 0.4); // short of the cell's far wall, with room for the eye
    expect(worldToCell(root.x, root.z)).toBe(canPass(walls, w.cell, behind) ? neighbor(w.cell, behind) : w.cell);
    // the box: gunTaken's own first shot, eye and look, so shut and open are one frame; wide, from further back
    const { at, spot: use } = boxSite(), close = boxEye(), wide = boxEye(true);
    const first = sceneFrame(sceneFor('gunTaken'), 0, { player: use, npc: () => spot, place: () => spot, site: { box: use } }).cam;
    expect(close.x).toBeCloseTo(first.x, 9);
    expect(close.z).toBeCloseTo(first.z, 9);
    expect(first.y).toBe(CONFIG.PLAYER.eye);
    expect(close.yaw).toBeCloseTo(yawToward(first.x, first.z, first.lookX, first.lookZ), 9);
    expect(close.pitch).toBeCloseTo(Math.atan2(first.lookY - first.y, Math.hypot(first.lookX - first.x, first.lookZ - first.z)), 9);
    expect(dist(use, at)).toBeCloseTo(BOX_STAND, 9);
    expect(dist(wide, at)).toBeGreaterThan(dist(close, at) + 1);
    expect(apart(wide.yaw, yawToward(wide.x, wide.z, at.x, at.z))).toBeCloseTo(0, 9);
    // the truck: off her front left, her whole length in front of the eye
    const truck = truckEye();
    expect(dist(truck, TRUCK_HOME)).toBeGreaterThan(HALF_L + HALF_W + 3);
    expect(truck.x).toBeLessThan(TRUCK_HOME.x - HALF_W); // her left (she faces north: -x)
    expect(truck.z).toBeLessThan(TRUCK_HOME.z - HALF_L); // ahead of her nose
    for (const b of BASE_PROPS.map(footprint)) expect(truck.x > b.minX && truck.x < b.maxX && truck.z > b.minZ && truck.z < b.maxZ).toBe(false);
    // her parts: PART_BACK out through an open side of the part's cell, Lio PART_SIDE to the side, square to the eye's line
    const maze = wallsAt(world, next, newRun());
    for (const part of ['wheel', 'battery'] as const) {
      const p = partEye(world, maze, part), centre = cellCenter(partCell(world, part));
      expect(p, part).not.toBeNull();
      expect(dist(p!.eye, centre), part).toBeCloseTo(PART_BACK, 9);
      expect(dist(p!.beside, centre), part).toBeCloseTo(PART_SIDE, 9);
      expect((p!.eye.x - centre.x) * (p!.beside.x - centre.x) + (p!.eye.z - centre.z) * (p!.beside.z - centre.z), part).toBeCloseTo(0, 9);
      const side = DIRS.find((d) => neighbor(partCell(world, part), d) === worldToCell(p!.eye.x, p!.eye.z))!;
      expect(canPass(maze, partCell(world, part), side), part).toBe(true); // the eye's cell is open to the part's
      expect(apart(p!.eye.yaw, yawToward(p!.eye.x, p!.eye.z, centre.x, centre.z)), part).toBeCloseTo(0, 9);
      expect(p!.eye.pitch, part).toBeLessThan(0);
    }
    expect(partEye(world, new Uint8Array(EDGE_COUNT).fill(1), 'wheel')).toBeNull(); // shut on every side: no view, never a guess
    // the sap root: from the 3 m you come to it from, out of the trees it faces, looking down on it, Sol to its side (BG-1)
    const sap = sapEye(), rootAt = sapSite();
    expect(SAP_BACK).toBe(3);
    expect(dist(sap.eye, rootAt)).toBeCloseTo(SAP_BACK, 9);
    expect({ x: sap.eye.x, z: sap.eye.z }).toEqual({ x: rootAt.x - Math.sin(rootAt.yaw) * SAP_BACK, z: rootAt.z + Math.cos(rootAt.yaw) * SAP_BACK });
    expect(sap.eye.pitch).toBeLessThan(-0.3);
    expect(apart(sap.eye.yaw, yawToward(sap.eye.x, sap.eye.z, rootAt.x, rootAt.z))).toBeCloseTo(0, 9);
    expect(dist(sap.beside, rootAt)).toBeGreaterThan(1);
    expect(dist(sap.beside, rootAt)).toBeLessThan(dist(sap.eye, rootAt));
  });

  test("the views are wired to them: each flag a view sets is the one its beat reads, and every sight's undo puts the story's flags back", () => {
    const text = source('dev/shots.ts');
    const sightSrc = text.slice(text.indexOf('const sight = '), text.indexOf('const filmed = '));
    expect(sightSrc).toContain('const flags = game.people.story.flags, before = { ...flags };');
    expect(sightSrc).toContain('for (const k of Object.keys(flags)) if (!Object.hasOwn(before, k)) delete flags[k];');
    expect(sightSrc).toContain("game.peopleSystem.stage('scene', null);");
    expect(text).toContain('if (burnt) setFlag(game.people, burntFlag(rootWalls(game.world)[0].id), DAY);'); // beats/roots' `burnt`
    expect(text).toContain("if (fixed) setFlag(game.people, mission('truck'), DAY);"); // story/truck's truckFixed, the day after
    expect(text).toContain("setFlag(game.people, mission('memlio'), DAY);"); // the fix mission's need, the day before
    expect(text).toContain("setFlag(game.people, mission('memsol'), DAY);"); // beats/sap's `noted`
    expect(text).toContain("'burrow-start-day': belowView(AFTERNOON, 'start'),"); // the same eye as burrow-start, by day above
    const below = text.slice(text.indexOf('const belowView = '), text.indexOf('const exitStandView = '));
    expect(below.indexOf('await goBelow(game);')).toBeGreaterThan(-1);
    expect(below.indexOf('game.night.lanternOn = true;')).toBeGreaterThan(below.indexOf('await goBelow(game);')); // lit once below: above, by day, it may not burn
    const stand = text.slice(text.indexOf('const exitStandView = '), text.indexOf('function views('));
    expect(stand.indexOf('await release();')).toBeLessThan(stand.indexOf('game.night.standAll(layout.husks, standLook);')); // the ending's light and door first
    expect(stand).toContain('if (game.night.standingCount !== layout.husks.length) throw new Error('); // fewer than twenty is no picture of the stand
    // a movie the run plays with the player below is gone down for first: the cave is the burrow beat's, not the movie's
    const film = text.slice(text.indexOf('const filmed = '), text.indexOf('const rootsView = '));
    expect(film).toContain('below = isBelow(film.stand.x, film.stand.z);');
    expect(film.indexOf('if (below) await goBelow(game);')).toBeGreaterThan(-1);
    expect(film.indexOf('if (below) await goBelow(game);')).toBeLessThan(film.indexOf('release = await filmScene(game, film.call, film.at);'));
    expect(film).toContain('await upAgain(game);');
    expect(stand).toContain('standLayout(game.world.exit, game.seed, STAND_HUSKS, [])');
    // the glow keeps the night's own Husks out (jump's `own`) and holds the clock in the glow
    const glow = text.slice(text.indexOf('const glowView = '), text.indexOf('const belowView = '));
    expect(glow).toContain('game.timeScale = 0;');
    expect(glow).toContain('}, true)(game);');
    expect(text).toContain('if (!own) game.night.clear();');
  });
});

describe('the third-person views (?view=third): your body on screen, shot only when the page asks for third person', () => {
  /** The angle `a` wrapped to (−π, π]. */
  const off = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  /** How far ahead of you (the way `yaw` faces, 0 facing −z) a point (dx, dz) from you stands: negative is behind. */
  const ahead = (dx: number, dz: number, yaw: number): number => dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const AFTERNOON_TP: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 };

  test('viewRequested: third only for view=third, first otherwise', () => {
    expect(viewRequested('?shots=1&preset=low&view=third')).toBe('third');
    expect(viewRequested('?view=third&shots=1')).toBe('third');
    expect(viewRequested('?shots=1&preset=low')).toBe('first');
    expect(viewRequested('?shots=1&view=first')).toBe('first');
    expect(viewRequested('?shots=1&view=THIRD')).toBe('first');
    expect(viewRequested('?shots=1&view=third2')).toBe('first');
    expect(viewRequested('?shots=1&view=')).toBe('first');
    expect(viewRequested('')).toBe('first');
  });

  test('the shots page draws the view the page asked for (first person unless ?view=third), the bench first person; each set before the run is built, neither saved', () => {
    const shotsPage = pageBody('runShotsPage'), benchPage = pageBody('runBenchPage');
    const asked = 'settings.view = shots.viewRequested(location.search);', first = "settings.view = 'first';";
    expect(shotsPage).toContain(asked);
    expect(shotsPage.indexOf(asked)).toBeLessThan(shotsPage.indexOf('startRun('));
    expect(shotsPage).not.toContain(first);
    expect(benchPage).toContain(first);
    expect(benchPage.indexOf(first)).toBeLessThan(benchPage.indexOf('startRun('));
    for (const page of [shotsPage, benchPage]) expect(page).not.toMatch(/saveSettings|keepSettings/);
  });

  test("the third-person views come after the guide's, before the sights, and each skips unless the page asked for view=third", async () => {
    // The cage arrival's three (tp-arrival, tp-trailer, tp-climb) went with it: Found has no third track (R29).
    const names = ['tp-wall', 'tp-orbit'];
    expect(TP_VIEWS).toEqual(names);
    expect(SHOTS.slice(-tp() - sights() - board() - held() - move() - farm() - house() - life(), -sights() - board() - held() - move() - farm() - house() - life())).toEqual(names);
    for (const v of TP_VIEWS) expect(SHOTS.filter((n) => n === v)).toEqual([v]);
    const order = shotOrder(SHOTS), at = order.indexOf(TP_VIEWS[0]);
    expect(order.slice(at, at + tp())).toEqual(TP_VIEWS);
    expect(at + tp()).toBeLessThan(order.indexOf('ending')); // before the ending's light
    expect(shotsWanted('?shots=1&only=tp-orbit,tp-wall')).toEqual(['tp-wall', 'tp-orbit']);
    // Not asked: each throws its reason before it touches the run (here a game with nothing on it), and is skipped with it.
    expect(THIRD_NOT_ASKED).toBe('third person not asked for');
    const inner = vi.fn(async () => {});
    const lines: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((s: unknown) => void lines.push(String(s)));
    try {
      const skipped = await shootEach(TP_VIEWS, async () => void (await thirdOnly('first', inner)({} as Game)), skip);
      expect(skipped).toEqual(TP_VIEWS);
    } finally {
      log.mockRestore();
    }
    expect(lines).toEqual(TP_VIEWS.map((v) => `SHOT-SKIPPED ${v} third person not asked for`));
    expect(inner).not.toHaveBeenCalled();
    // Asked: the view is set up once your figure and the people's are in (third person draws only then: Game's
    // chaseWanted), and what it hands back is its undo.
    const undo = async (): Promise<void> => {};
    const view = vi.fn(async () => undo);
    let frame = 0;
    const late = { you: { get ready() { return frame >= 3; } }, peopleSystem: { figuresReady: true } } as unknown as Game;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(++frame), 0));
    try {
      await expect(thirdOnly('third', view)(late)).resolves.toBe(undo);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(frame).toBe(3);
    expect(view).toHaveBeenCalledTimes(1);
    expect(view).toHaveBeenCalledWith(late);
    // Each of them is wired so, on the page's own ask, and no view before them is.
    const text = source('dev/shots.ts');
    const body = text.slice(text.indexOf('function views('), text.indexOf('function frameReader('));
    expect(body).toContain('const asked = viewRequested(location.search);');
    for (const v of TP_VIEWS) expect(body).toMatch(new RegExp(`'${v}': thirdOnly\\(asked, `));
    // and part 4's two of you moving (MOVE_VIEWS: carry-you, dust-run), and part 6a's door-third, wired the same way
    expect(body).toMatch(/'door-third': thirdOnly\(asked, /);
    expect(body.match(/thirdOnly\(/g)).toHaveLength(TP_VIEWS.length + MOVE_THIRD.length + 1);
  });

  test('wallStand: you TP_WALL_BACK m from a wall\'s face, facing away from it down the open way across, in the nearest cell by open steps that has one', () => {
    const START = cellIdx(10, 10), walls = new Uint8Array(EDGE_COUNT).fill(1);
    expect(wallStand(walls, START, TP_WALL_BACK)).toBeNull(); // no cell reached (the start is never its own answer)
    // One step east: that cell is a dead end, shut east with the west open across from it.
    walls[edgeOfSide(START, 'E')] = 0;
    const mid = neighbor(START, 'E');
    expect(wallStand(walls, START, TP_WALL_BACK)).toEqual({ x: expect.closeTo(cellCenter(mid).x + WALL_FACE - TP_WALL_BACK, 9), z: expect.closeTo(cellCenter(mid).z, 9), yaw: expect.any(Number) });
    // Two steps: the first is a straight corridor now (each shut side has a shut side across), so the stand is in the second.
    walls[edgeOfSide(mid, 'E')] = 0;
    const end = neighbor(mid, 'E'), c = cellCenter(end);
    const at = wallStand(walls, START, TP_WALL_BACK)!;
    expect(at.x).toBeCloseTo(c.x + WALL_FACE - TP_WALL_BACK, 9);
    expect(at.z).toBeCloseTo(c.z, 9);
    expect(off(at.yaw + Math.PI / 2)).toBeCloseTo(0, 9); // facing west, back out of the dead end
    // A corner (open south and west): the first shut side in DIRS' order with its side across open, north; you face south.
    const corner = new Uint8Array(EDGE_COUNT).fill(1), bend = neighbor(START, 'E');
    corner[edgeOfSide(START, 'E')] = 0;
    corner[edgeOfSide(bend, 'S')] = 0;
    const turn = wallStand(corner, START, TP_WALL_BACK)!, b = cellCenter(bend);
    expect(turn.x).toBeCloseTo(b.x, 9);
    expect(turn.z).toBeCloseTo(b.z - (WALL_FACE - TP_WALL_BACK), 9);
    expect(off(turn.yaw - Math.PI)).toBeCloseTo(0, 9);
  });

  test('tp-wall: the chase\'s arm is cut CHASE.clear off the wall behind you, and your body is still shown, there and on the bench\'s seed by afternoon', () => {
    expect(TP_WALL_BACK).toBe(1.2);
    expect(TP_WALL_BACK).toBeLessThan(CONFIG.CHASE.back); // inside the arm: it is cut
    const boxesOf = (walls: Uint8Array) => Array.from(walls).flatMap((w, e) => (w ? [edgeBox(e)] : []));
    const cutAt = (walls: Uint8Array, from: number): void => {
      const at = wallStand(walls, from, TP_WALL_BACK);
      expect(at).not.toBeNull();
      const rig = new ChaseRig(VIEW_FOV);
      rig.reset(at!.yaw);
      expect(rig.follow({ ...at!, pitch: 0 }, CONFIG.PLAYER.eye, boxesOf(walls), 1 / 60)).toBe(true);
      const dx = rig.cam.x - at!.x, dz = rig.cam.z - at!.z;
      expect(Math.hypot(dx, dz)).toBeCloseTo(TP_WALL_BACK - CONFIG.CHASE.clear, 6); // 0.3 m clear of the wall's face
      expect(ahead(dx, dz, at!.yaw)).toBeLessThan(0); // behind you
      expect(rig.arm).toBeLessThan(ARM);
      expect(rig.bodyShown).toBe(true);
    };
    const START = cellIdx(10, 10), walls = new Uint8Array(EDGE_COUNT).fill(1);
    walls[edgeOfSide(START, 'E')] = 0;
    walls[edgeOfSide(neighbor(START, 'E'), 'E')] = 0;
    cutAt(walls, START);
    // The view's own: from the north gate's outside cell, by afternoon, on the bench's seed.
    cutAt(wallsAt(createWorld(BENCH_SEED), AFTERNOON_TP, newRun()), cellIdx(MID, CONFIG.YARD_MIN - 1));
    const text = source('dev/shots.ts');
    expect(text).toContain('wallStand(wallsAt(game.world, AFTERNOON_POINT, game.run), cellIdx(MID, CONFIG.YARD_MIN - 1), TP_WALL_BACK)');
  });

  test('holdOrbit: the orbit turned TP_ORBIT_YAW round to your face and held there whatever the run\'s own look says, until let go; then it eases back behind you', async () => {
    const rig = new ChaseRig(VIEW_FOV), p = { x: 3, z: -2, yaw: 0.4, pitch: 0 }, eye = CONFIG.PLAYER.eye;
    /** The yaw the camera stands behind you at: your own yaw when it is straight behind. */
    const bearing = (): number => Math.atan2(-(rig.cam.x - p.x), rig.cam.z - p.z);
    expect(TP_ORBIT_YAW).toBe(2.6);
    rig.reset(p.yaw);
    const undo = holdOrbit(rig, TP_ORBIT_YAW);
    // The run's own look each frame (Game.update): let go, or held and turning; neither moves the orbit.
    for (let i = 0; i < 120; i++) {
      rig.look(i % 3 === 1, 0.3, -0.2, p.pitch);
      expect(rig.follow(p, eye, [], 1 / 60)).toBe(true);
      expect(off(bearing() - p.yaw - TP_ORBIT_YAW), `frame ${i}`).toBeCloseTo(0, 9);
    }
    // You see your face: the camera stands in front of you, the way your body faces (standing, your own yaw).
    expect(ahead(rig.cam.x - p.x, rig.cam.z - p.z, p.yaw)).toBeGreaterThan(0);
    // Let go: the run's own look is the rig's own again, and the orbit eases back behind you over CHASE.orbitBack.
    await undo();
    for (let t = 0; t <= CONFIG.CHASE.orbitBack + 0.1; t += 1 / 60) {
      rig.look(false, 0, 0, p.pitch);
      rig.follow(p, eye, [], 1 / 60);
    }
    expect(off(bearing() - p.yaw)).toBeCloseTo(0, 9);
    const text = source('dev/shots.ts');
    const orbit = text.slice(text.indexOf('const tpOrbit: View'), text.indexOf('\n};\n', text.indexOf('const tpOrbit: View')));
    const order = ['await jump(game, AFTERNOON_POINT);', 'stand(game, CAST_AT.x, CAST_AT.z, CAST_AT.yaw, 0);', 'await frames(', 'return holdOrbit(game.rig, TP_ORBIT_YAW);'];
    expect(orbit.indexOf(order[0])).toBeGreaterThan(-1);
    for (let i = 1; i < order.length; i++) expect(orbit.indexOf(order[i]), order[i]).toBeGreaterThan(orbit.indexOf(order[i - 1]));
  });
});

describe("the world's views (beta stage 08: dev/worldShots)", () => {
  test('shot only when named: never in the default run, after the named SHOTS views', async () => {
    const { WORLD_VIEWS } = await import('../../src/dev/worldShots');
    expect(SHOTS.some((s) => (WORLD_VIEWS as readonly string[]).includes(s))).toBe(false);
    expect(shotsWanted('?shots=1&only=world-todo,exit-day,world-hole')).toEqual(['exit-day', 'world-hole', 'world-todo']);
    expect(shotsWanted('?shots=1&only=world-nope')).toBeNull();
  });

  // Beta 15c: past the opening black the jump's builds run, and build 1 starts tonight's set afresh (story/patches), so
  // a hole put in tonight's set before the jump was gone by 03:00: the first person faced a whole wall.
  test("world-hole puts its wall in tonight's set after the jump's builds, not before", () => {
    const text = readFileSync('src/dev/worldShots.ts', 'utf8');
    const hole = text.slice(text.indexOf("'world-hole': async"), text.indexOf("'world-pink': async"));
    const jumped = hole.indexOf('await jump(game, THREE_AM);'), set = hole.indexOf('dev.tonight = {');
    expect(jumped).toBeGreaterThan(-1);
    expect(set).toBeGreaterThan(jumped);
  });
});

describe("the Up, Down and Out endings' key frames (beta stage 11: dev/endShots)", () => {
  test('shot only when named: never in the default run, after the named SHOTS views', async () => {
    const { END_VIEWS } = await import('../../src/dev/endShots');
    expect(SHOTS.some((s) => (END_VIEWS as readonly string[]).includes(s))).toBe(false);
    expect(shotsWanted('?shots=1&only=end-white,exit-day,end-crash')).toEqual(['exit-day', 'end-crash', 'end-white']);
    expect(shotsWanted('?shots=1&only=end-nope')).toBeNull();
  });
});

test('beta stage 09: the grey zone\'s views are sights, shot before the glow\'s and those below the roots; --only names them', () => {
  expect(GREY_VIEWS).toHaveLength(10);
  const at = SIGHT_VIEWS.indexOf('grey-out');
  expect(SIGHT_VIEWS.slice(at, at + GREY_VIEWS.length)).toEqual([...GREY_VIEWS]);
  expect(at).toBeGreaterThan(SIGHT_VIEWS.indexOf('garden-top'));
  expect(at + GREY_VIEWS.length).toBe(SIGHT_VIEWS.indexOf('glow-night'));
  expect(shotsWanted('?shots=1&only=grey-maze,grey-out')).toEqual(['grey-out', 'grey-maze']);
});

// Main's base detail part 2 (BOARD_VIEWS). Main's lift close-ups (LIFT_VIEWS) are not in the beta: no headframe, winch or rising car.
test("the board's views come after the third-person views and before the beta's sights, once each, shot before the ending's light (BOARD_VIEWS)", () => {
  expect(BOARD_VIEWS).toEqual(['board-near', 'board-far', 'chart-map']);
  expect(SHOTS.slice(-board() - sights() - held() - move() - farm() - house() - life(), -sights() - held() - move() - farm() - house() - life())).toEqual([...BOARD_VIEWS]);
  expect(new Set(SHOTS).size).toBe(SHOTS.length);
  const order = shotOrder(SHOTS), at = order.indexOf(BOARD_VIEWS[0]);
  expect(order.slice(at - tp(), at)).toEqual(TP_VIEWS);
  expect(order.slice(at, at + board())).toEqual([...BOARD_VIEWS]);
  expect(at + board()).toBeLessThan(order.indexOf('ending'));
  expect(shotsWanted('?shots=1&only=chart-map,board-near')).toEqual(['board-near', 'chart-map']);
});

describe('the tools in hand in pictures (R12): a farmer tending with the hoe, and the bell ringer with the rope', () => {
  const ASPECT = 1512 / 945; // scripts/shots.mjs's size

  test('the held views: after the board\'s and before the sights, once each, shot in first person on any page, before the ending\'s light', () => {
    expect(HELD_VIEWS).toEqual(['held-farmer', 'held-ringer']);
    expect(SHOTS.slice(-held() - move() - farm() - house() - life() - sights(), -move() - farm() - house() - life() - sights())).toEqual(HELD_VIEWS);
    for (const v of HELD_VIEWS) expect(SHOTS.filter((n) => n === v)).toEqual([v]);
    const order = shotOrder(SHOTS), at = order.indexOf(HELD_VIEWS[0]);
    expect(order.slice(at, at + held())).toEqual([...HELD_VIEWS]);
    expect(at + held()).toBeLessThanOrEqual(order.indexOf('ending'));
    expect(shotsWanted('?shots=1&only=held-ringer,held-farmer')).toEqual(['held-farmer', 'held-ringer']);
    const text = source('dev/shots.ts');
    const body = text.slice(text.indexOf('function views('), text.indexOf('function frameReader('));
    for (const v of HELD_VIEWS) expect(body).not.toMatch(new RegExp(`'${v}': thirdOnly`));
  });

  /** Where `who` stands at `tp` on a new sim of the benchmark's seed, as the view's jump places them. */
  const poseAt = (who: string, tp: Parameters<PeopleSim['step']>[0]) => {
    const sim = new PeopleSim(BENCH_SEED);
    sim.step(tp, 0, { x: 1e6, z: 1e6 });
    return sim.poses.find((p) => p.id === who)!;
  };

  test("each view's moment: its person standing at the task at the place, by day for the farmer, at the dusk bell for the ringer, at the beat it names", () => {
    for (const name of HELD_VIEWS) {
      const at = HELD_AT[name];
      const tp = workMoment(BENCH_SEED, at.who, at.task, at.place, at.from, at.span, at.beat);
      expect(tp, name).not.toBeNull();
      expect(tp!.day).toBe(at.from.day);
      expect(tp!.phase).toBe(at.from.phase);
      expect(tp!.t).toBeGreaterThanOrEqual(at.from.t);
      expect(tp!.t).toBeLessThanOrEqual(at.from.t + at.span);
      const p = poseAt(at.who, tp!);
      expect(p, name).toMatchObject({ onStage: true, gait: 'still', task: at.task, place: at.place });
      const loop = TASK_SECONDS[workMotion(at.task, at.place)]; // the farmer's hoe is swung as pound is (R14)
      const into = ((p.since! % loop) + loop) % loop;
      expect(Math.abs(into - at.beat), `${name}: ${into} s into the loop`).toBeLessThanOrEqual(0.125);
    }
    expect(HELD_AT['held-farmer']).toMatchObject({ who: 'sol', task: 'tend', place: 'fields', from: { day: 1, phase: 'day' } });
    expect(HELD_AT['held-ringer']).toMatchObject({ who: 'kit', task: 'ring', place: 'bellTower', from: { day: 1, phase: 'dusk', t: 0 } });
    // None: a person who is never at that task in the span.
    expect(workMoment(BENCH_SEED, 'bram', 'ring', 'fields', HELD_AT['held-farmer'].from, 20, 0)).toBeNull();
  });

  test('held-farmer: the eye 1.5 to 2.5 m from the farmer, at chest height (crouched), on open ground, his hands in the middle of the frame', () => {
    const at = HELD_AT['held-farmer'];
    const p = poseAt(at.who, workMoment(BENCH_SEED, at.who, at.task, at.place, at.from, at.span, at.beat)!);
    const eye = heldEye('held-farmer', p);
    const dist = Math.hypot(eye.x - p.x, eye.z - p.z);
    expect(dist).toBeGreaterThanOrEqual(1.5);
    expect(dist).toBeLessThanOrEqual(2.5);
    expect(at.crouch).toBe(true);
    expect(CONFIG.CROUCH.eye).toBeGreaterThan(0.9);
    expect(CONFIG.CROUCH.eye).toBeLessThan(1.4);
    const hands = { x: p.x + Math.sin(p.yaw) * at.reach, z: p.z - Math.cos(p.yaw) * at.reach };
    const seen = project(eye, ASPECT, hands.x, hands.z, at.hands, CONFIG.CROUCH.eye)!;
    expect(seen).not.toBeNull();
    expect(Math.abs(seen.nx)).toBeLessThan(0.1);
    expect(Math.abs(seen.ny)).toBeLessThan(0.1);
  });

  test("held-ringer: her hands and the rope above them both in the frame, from beside her in the tower's ground room (part 6b)", () => {
    const at = HELD_AT['held-ringer'];
    const p = poseAt(at.who, workMoment(BENCH_SEED, at.who, at.task, at.place, at.from, at.span, at.beat)!);
    const eye = heldEye('held-ringer', p);
    expect(at.crouch).toBe(false);
    const dist = Math.hypot(eye.x - p.x, eye.z - p.z);
    expect(dist).toBeCloseTo(1.3, 6);
    const tower = WALKIN_HOUSES.findIndex((h) => h.kind === 'bellTower');
    expect(roomAt(p.x, p.z)).toBe(tower);
    expect(roomAt(eye.x, eye.z)).toBe(tower);
    const hands = { x: p.x + Math.sin(p.yaw) * at.reach, y: at.hands, z: p.z - Math.cos(p.yaw) * at.reach };
    const inFrame = (x: number, y: number, z: number): boolean => {
      const q = project(eye, ASPECT, x, z, y);
      return q !== null && Math.abs(q.nx) < 0.9 && Math.abs(q.ny) < 0.9;
    };
    expect(inFrame(hands.x, hands.y, hands.z)).toBe(true);
    // The rope from her hands up to its point on the tower: its lowest 2.5 m in the frame.
    for (const k of [0.1, 0.2, 0.3]) {
      expect(inFrame(hands.x + (BELL_ROPE.x - hands.x) * k, hands.y + (BELL_ROPE.y - hands.y) * k, hands.z + (BELL_ROPE.z - hands.z) * k), `${k} up the rope`).toBe(true);
    }
  });

  test('both eyes stand clear of every solid: on open ground outside, or inside the room their person works in', () => {
    for (const name of HELD_VIEWS) {
      const at = HELD_AT[name];
      const p = poseAt(at.who, workMoment(BENCH_SEED, at.who, at.task, at.place, at.from, at.span, at.beat)!);
      const eye = heldEye(name, p);
      for (const b of BASE_SOLIDS) expect(eye.x >= b.minX && eye.x <= b.maxX && eye.z >= b.minZ && eye.z <= b.maxZ, `${name} in a solid`).toBe(false);
      const room = roomAt(p.x, p.z);
      expect(roomAt(eye.x, eye.z), name).toBe(room);
      if (room >= 0) continue;
      for (const prop of BASE_PROPS) {
        const f = footprint(prop);
        expect(eye.x >= f.minX && eye.x <= f.maxX && eye.z >= f.minZ && eye.z <= f.maxZ, `${name} in ${prop.id}`).toBe(false);
      }
    }
  });
});

describe("part 4's movement in pictures (MOVE_VIEWS): the cook at her pot inside, you carrying a bowl, and the dust of your run", () => {
  /** scripts/shots.mjs's picture, by default 1512 x 945. */
  const ASPECT = 1512 / 945;
  /** The angle `a` wrapped to (−π, π]. */
  const off = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  /** How far ahead of you (the way `yaw` faces, 0 facing −z) a point (dx, dz) from you stands, and how far to your right. */
  const ahead = (dx: number, dz: number, yaw: number): number => dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const rightOf = (dx: number, dz: number, yaw: number): number => dx * Math.cos(yaw) + dz * Math.sin(yaw);
  /** Where `who` stands at `tp` on a new sim of the benchmark's seed, as the view's jump places them. */
  const poseAt = (who: string, tp: TimePoint) => {
    const sim = new PeopleSim(BENCH_SEED);
    sim.step(tp, 0, { x: 1e6, z: 1e6 });
    return sim.poses.find((p) => p.id === who)!;
  };
  const inSolid = (x: number, z: number, room = 0): boolean =>
    BASE_SOLIDS.some((b) => x >= b.minX - room && x <= b.maxX + room && z >= b.minZ - room && z <= b.maxZ + room);
  const cookhouse = footprint(BASE_PROPS.find((q) => q.id === 'cookhouse')!);
  /** A page's input with nothing pressed. */
  const still = (): InputFrame => ({
    forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false,
    interact: false, useHeld: false, lantern: false, journal: false, pause: false, pen: false,
  });

  test('the movement views: after the held views and before the sights, once each, before the ending\'s light; the cook\'s on any page, yours only on a page that asked for third person', () => {
    expect(MOVE_VIEWS).toEqual(['held-cook', 'carry-you', 'dust-run']);
    expect(SHOTS.slice(-move() - farm() - house() - life() - sights(), -farm() - house() - life() - sights())).toEqual(MOVE_VIEWS);
    expect(SHOTS.slice(-house() - life() - sights(), -life() - sights())).toEqual(HOUSE_VIEWS);
    expect(SHOTS.slice(-life() - sights(), -sights())).toEqual([...LIFE_VIEWS]);
    // life-cook's moment (dev/shots lifeCook): Tamsin at her board inside, chopping, in the morning.
    const tp = workMoment(BENCH_SEED, 'tamsin', 'pound', 'cookhouse', { day: 1, phase: 'day', t: 200 }, 240, TASK_BEATS.pound[0]);
    expect(tp).not.toBeNull();
    const sim = new PeopleSim(BENCH_SEED);
    sim.step(tp!, 0, { x: 1e6, z: 1e6 });
    const tamsin = sim.poses.find((q) => q.id === 'tamsin')!, cook = BASE_PROPS.find((q) => q.id === 'cookhouse')!;
    const board = toWorld(cook, BOARDS[1].x, BOARDS[1].z);
    expect(roomAt(tamsin.x, tamsin.z)).toBe(WALKIN_HOUSES.findIndex((h) => h.id === 'cookhouse'));
    expect(Math.hypot(tamsin.x - board.x, tamsin.z - board.z)).toBeLessThan(1.2);
    for (const v of MOVE_VIEWS) expect(SHOTS.filter((n) => n === v)).toEqual([v]);
    const order = shotOrder(SHOTS), at = order.indexOf(MOVE_VIEWS[0]);
    expect(order.slice(at, at + move())).toEqual([...MOVE_VIEWS]);
    expect(at + move()).toBeLessThanOrEqual(order.indexOf('ending'));
    expect(shotsWanted('?shots=1&only=dust-run,held-cook')).toEqual(['held-cook', 'dust-run']);
    const text = source('dev/shots.ts');
    const body = text.slice(text.indexOf('function views('), text.indexOf('function frameReader('));
    expect(body).toContain("'held-cook': heldView('held-cook'),");
    expect(body).not.toMatch(/'held-cook': thirdOnly/);
    for (const v of MOVE_THIRD) expect(body).toMatch(new RegExp(`'${v}': thirdOnly\\(asked, `));
  });

  test('the farm views (base detail part 5): after the movement views and before the sights, once each, before the ending\'s light; each eye out in the yard, the beds and stores put back', () => {
    // goat-walk, goat-graze, goat-idle: the model goat close (batch 2), its clock held at a moment of each
    expect(FARM_VIEWS).toEqual(['crops-ripe', 'crops-sown', 'crops-cut', 'goats', 'goat-walk', 'goat-graze', 'goat-idle', 'store-food']);
    expect(SHOTS.slice(-farm() - house() - life() - sights(), -house() - life() - sights())).toEqual(FARM_VIEWS);
    for (const v of FARM_VIEWS) expect(SHOTS.filter((n) => n === v)).toEqual([v]);
    const order = shotOrder(SHOTS), at = order.indexOf(FARM_VIEWS[0]);
    expect(order.slice(at, at + farm())).toEqual([...FARM_VIEWS]);
    expect(at + farm()).toBeLessThanOrEqual(order.indexOf('ending'));
    expect(shotsWanted('?shots=1&only=goats,crops-cut')).toEqual(['crops-cut', 'goats']);
    for (const eye of [CROPS_AT, GOATS_AT, FOOD_AT]) {
      expect(Math.hypot(eye.toX - eye.x, eye.toZ - eye.z)).toBeGreaterThan(3);
      expect(eye.pitch).toBeLessThan(0);
    }
    const text = source('dev/shots.ts');
    const body = text.slice(text.indexOf('function views('), text.indexOf('function frameReader('));
    for (const look of ['ripe', 'sown', 'cut']) expect(body).toContain(`'crops-${look}': cropsAs('${look}'),`);
    expect(body).toContain('goats: goatsView,');
    for (const what of ['walk', 'graze', 'idle']) expect(body).toContain(`'goat-${what}': goatClose('${what}'),`);
    expect(body).toContain("'store-food': storeFood,");
    // Each view that changes the game puts it back.
    const crops = text.slice(text.indexOf('const cropsAs ='), text.indexOf('const goatsView'));
    expect(crops).toContain('Object.assign(b, was[i])');
    const food = text.slice(text.indexOf('const storeFood:'), text.indexOf('/** At the fire'));
    expect(food).toContain('Object.assign(stores, was)');
  });

  test("held-cook's moment: Tamsin, the cook, at her pot on the hearth inside the cookhouse, a stroke of the ladle landing (part 6b)", () => {
    const at = HELD_AT['held-cook'];
    expect(CAST.find((c) => c.id === at.who)!.duty).toBe('cook');
    expect(at).toMatchObject({ who: 'tamsin', task: 'bench', place: 'cookhouse', from: { day: 1, phase: 'day' }, crouch: false });
    const tp = workMoment(BENCH_SEED, at.who, at.task, at.place, at.from, at.span, at.beat);
    expect(tp).not.toBeNull();
    expect(tp).toMatchObject({ day: 1, phase: 'day' });
    expect(tp!.t).toBeGreaterThanOrEqual(at.from.t);
    expect(tp!.t).toBeLessThanOrEqual(at.from.t + at.span);
    const p = poseAt(at.who, tp!);
    expect(p).toMatchObject({ onStage: true, gait: 'still', activity: 'work', task: 'bench', place: 'cookhouse' });
    const loop = TASK_SECONDS[workMotion(at.task, at.place)], into = ((p.since! % loop) + loop) % loop;
    expect(Math.abs(into - at.beat), `${into} s into the loop`).toBeLessThanOrEqual(0.125);
    // Inside the cookhouse, by the pot, facing it (people/work kitchen).
    const cook = BASE_PROPS.find((q) => q.id === 'cookhouse')!, pot = toWorld(cook, POT.x, POT.z);
    expect(roomAt(p.x, p.z)).toBe(WALKIN_HOUSES.findIndex((h) => h.id === 'cookhouse'));
    expect(Math.hypot(p.x - pot.x, p.z - pot.z)).toBeLessThan(1.6);
    expect(off(p.yaw - Math.atan2(pot.x - p.x, -(pot.z - p.z)))).toBeCloseTo(0, 6);
    // The ladle at the bench (people/held): no model of it in the props file yet, so the view does not wait for it.
    expect(heldByPerson(p)).toBe('ladle');
    const text = source('dev/shots.ts');
    const held = text.slice(text.indexOf('const heldView = '), text.indexOf('const facing = '));
    expect(held).toContain('if (rope || (tool !== null && held.has(tool))) {');
    // Asked only once the arrival's compile has let the tools go (R39: has() is false while it holds them).
    expect(held).toContain('await until(() => held.mesh !== null && !held.holding, HELD_WAIT_MS,');
    expect(held.indexOf('!held.holding')).toBeLessThan(held.indexOf('held.has(tool)'));
  });

  test("held-cook's eye: inside the cookhouse beside her and a little behind, at a standing eye, her hands in the middle of the frame", () => {
    const at = HELD_AT['held-cook'];
    const p = poseAt(at.who, workMoment(BENCH_SEED, at.who, at.task, at.place, at.from, at.span, at.beat)!);
    const eye = heldEye('held-cook', p);
    const dx = eye.x - p.x, dz = eye.z - p.z;
    expect(Math.hypot(dx, dz)).toBeCloseTo(2.2, 6);
    expect(ahead(dx, dz, p.yaw)).toBeLessThan(0); // behind her: her front is the pot
    expect(inSolid(eye.x, eye.z)).toBe(false);
    expect(roomAt(eye.x, eye.z)).toBe(WALKIN_HOUSES.findIndex((h) => h.id === 'cookhouse'));
    const hands = { x: p.x + Math.sin(p.yaw) * at.reach, z: p.z - Math.cos(p.yaw) * at.reach };
    const seen = project(eye, ASPECT, hands.x, hands.z, at.hands)!;
    expect(Math.abs(seen.nx)).toBeLessThan(0.1);
    expect(Math.abs(seen.ny)).toBeLessThan(0.1);
  });

  test('holdMove: each frame the page\'s own input with the walk laid over it (W, and Shift for a sprint); let go, the run\'s own poll again', async () => {
    const page: InputFrame = { ...still(), strafe: 0.5, lookDX: 3, lookDY: -2, interact: true };
    const own = vi.fn(() => ({ ...page }));
    const input = { poll: own as () => InputFrame };
    const undo = holdMove(input, { forward: 1, sprint: true });
    expect(input.poll()).toEqual({ ...page, forward: 1, sprint: true });
    expect(own).toHaveBeenCalledTimes(1); // the page's own poll still runs each frame: its presses and its look are taken as ever
    await undo();
    expect(input.poll).toBe(own);
    expect(input.poll()).toEqual(page);
  });

  /** You going from `at` for `seconds` at 60 frames a second, by the game's own step with holdMove's input: each frame's place, and whether it was a sprint. */
  const go = (at: typeof DUST_AT, seconds: number): { x: number; z: number; noisy: boolean }[] => {
    const p = Object.assign(newPlayer(0), { x: at.x, z: at.z, yaw: at.yaw, pitch: at.pitch });
    const input = { poll: still };
    void holdMove(input, { forward: 1, sprint: at.sprint });
    const out: { x: number; z: number; noisy: boolean }[] = [];
    for (let i = 0; i < seconds * 60; i++) {
      stepPlayer(p, input.poll(), () => [], 1 / 60);
      out.push({ x: p.x, z: p.z, noisy: p.noisy });
    }
    return out;
  };

  test('dust-run: from DUST_AT the game\'s own step makes it a sprint (p.noisy) for a full bar, well past the settle, all of it down the middle of the cross path\'s dirt, in the Yard, clear of every solid', () => {
    expect(DUST_AT).toMatchObject({ x: 0, yaw: Math.PI, sprint: true });
    const run = go(DUST_AT, CONFIG.PLAYER.sprintSeconds + 2);
    const sprinting = run.findIndex((s) => !s.noisy);
    expect(sprinting / 60).toBeGreaterThan(CONFIG.PLAYER.sprintSeconds - 0.1); // a full bar
    // The picture is read SETTLE_MS after you set off (GO_BEFORE_MS at least): seconds of the bar are left for it to be taken in.
    expect(GO_BEFORE_MS).toBeLessThanOrEqual(SETTLE_MS);
    expect(CONFIG.PLAYER.sprintSeconds * 1000 - SETTLE_MS).toBeGreaterThan(3000);
    const at2 = run[Math.round((SETTLE_MS / 1000) * 60)];
    expect(at2.z - DUST_AT.z).toBeCloseTo(CONFIG.PLAYER.sprint * (SETTLE_MS / 1000), 0); // south, at the sprint's speed
    for (const s of run) {
      expect(surfaceAt(s.x, s.z), `${s.x}, ${s.z}`).toBe('dirt');
      expect(isYard(worldToCell(s.x, s.z))).toBe(true);
      expect(inSolid(s.x, s.z, CONFIG.PLAYER.radius)).toBe(false);
      expect(Math.abs(s.x)).toBeLessThan(0.01);
    }
  });

  /** The chase's camera for `at` with you at (x, z) going its way, its orbit held (holdOrbit), as the view's frames place it; and an Eye that sees through it (project). */
  const chaseFor = (at: typeof DUST_AT, x: number, z: number) => {
    const rig = new ChaseRig(VIEW_FOV), p = { x, z, yaw: at.yaw, pitch: at.pitch };
    rig.reset(p.yaw);
    void holdOrbit(rig, at.orbit);
    for (let i = 0; i < 60; i++) {
      rig.look(false, 0, 0, p.pitch);
      expect(rig.follow(p, CONFIG.PLAYER.eye, [], 1 / 60)).toBe(true);
    }
    const c = rig.cam;
    const eye = { x: c.x, z: c.z, yaw: yawToward(c.x, c.z, c.lookX, c.lookZ), pitch: Math.atan2(c.lookY - c.y, Math.hypot(c.lookX - c.x, c.lookZ - c.z)) };
    const sees = (px: number, pz: number, up: number): boolean => {
      const q = project(eye, ASPECT, px, pz, up, c.y);
      return q !== null && Math.abs(q.nx) < 0.95 && Math.abs(q.ny) < 0.95;
    };
    return { rig, cam: c, sees };
  };

  test("dust-run's camera: ahead of you on your right (the afternoon sun's side), level with the chase's pivot, low; you head to feet and the 5 m of path your dust is laid on behind you all in the frame", () => {
    const x = DUST_AT.x, z = DUST_AT.z + CONFIG.PLAYER.sprint * (SETTLE_MS / 1000);
    const { rig, cam, sees } = chaseFor(DUST_AT, x, z);
    expect(ahead(cam.x - x, cam.z - z, DUST_AT.yaw)).toBeGreaterThan(1);
    expect(rightOf(cam.x - x, cam.z - z, DUST_AT.yaw)).toBeGreaterThan(1);
    expect(cam.x).toBeLessThan(x); // west of you
    expect(cam.y).toBeCloseTo(cam.lookY, 6); // level with the pivot: the chase's down-angle at 0
    expect(cam.y).toBeLessThan(2.1);
    expect(cam.y).toBeGreaterThan(1.5);
    expect(rig.bodyShown).toBe(true);
    expect(sees(x, z, 1.75)).toBe(true);
    for (let d = 0; d <= 5; d++) expect(sees(x - d * Math.sin(DUST_AT.yaw), z + d * Math.cos(DUST_AT.yaw), 0.1), `${d} m behind you`).toBe(true);
  });

  test('carry-you: from the serving spot, walking west (never a sprint) for longer than any picture takes, on the grass and the paths in front of the cookhouse and the healer\'s, clear of every solid, in the Yard', () => {
    expect(CARRY_AT).toMatchObject(stationSpot('serve', 1, BENCH_SEED, 0));
    expect(CARRY_AT).toMatchObject({ yaw: -Math.PI / 2, sprint: false });
    for (const day of [1, 2, 7]) expect(stationSpot('serve', day, BENCH_SEED, 3)).toEqual(stationSpot('serve', 1, BENCH_SEED, 0)); // a fixed station
    // A meal in hand carries the bowl, whatever the task: the one carried thing the props file has a model of today.
    expect(carriedByPlayer(null, 0, false, 'meal')).toBe('bowl');
    expect(carriedByPlayer('wood.fell', 1, true, 'meal')).toBe('bowl');
    const walk = go(CARRY_AT, 8);
    for (const s of walk) {
      expect(s.noisy).toBe(false);
      expect(['grass', 'dirt'], `${s.x}, ${s.z}`).toContain(surfaceAt(s.x, s.z));
      expect(isYard(worldToCell(s.x, s.z))).toBe(true);
      expect(inSolid(s.x, s.z, CONFIG.PLAYER.radius)).toBe(false);
      expect(s.z).toBeCloseTo(CARRY_AT.z, 6);
    }
    expect(walk.at(-1)!.x).toBeCloseTo(CARRY_AT.x - CONFIG.PLAYER.walk * 8, 1);
  });

  test("carry-you's camera: ahead of you on your right, the side the bowl hangs at; you head to feet and your right hand in the frame, and the serving spot behind you", () => {
    const x = CARRY_AT.x - CONFIG.PLAYER.walk * (SETTLE_MS / 1000), z = CARRY_AT.z;
    const { rig, cam, sees } = chaseFor(CARRY_AT, x, z);
    expect(ahead(cam.x - x, cam.z - z, CARRY_AT.yaw)).toBeGreaterThan(1);
    expect(rightOf(cam.x - x, cam.z - z, CARRY_AT.yaw)).toBeGreaterThan(1);
    expect(rig.bodyShown).toBe(true);
    expect(inSolid(cam.x, cam.z)).toBe(false);
    expect(sees(x, z, 1.75)).toBe(true);
    expect(sees(x, z, 0)).toBe(true);
    // Your right hand, about 0.3 m to your right at the hip's height: the bowl hangs from it.
    const r = { x: x + Math.cos(CARRY_AT.yaw) * 0.3, z: z + Math.sin(CARRY_AT.yaw) * 0.3 };
    expect(sees(r.x, r.z, 0.8)).toBe(true);
    expect(Math.hypot(r.x - cam.x, r.z - cam.z)).toBeLessThan(Math.hypot(x - cam.x, z - cam.z)); // nearer the lens than your middle: not behind your body
    expect(sees(CARRY_AT.x, CARRY_AT.z, 1)).toBe(true);
  });

  test('both are set up in the order the picture needs: your place, what must show, the guide\'s prints off, the chase started and turned, the textures in, and only then your legs; each frame read checked', () => {
    const text = source('dev/shots.ts');
    const body = text.slice(text.indexOf('async function goView('), text.indexOf('/** The common checks of a movement view'));
    const order = [
      'await jump(game, AFTERNOON_POINT);', 'stand(game, at.x, at.z, at.yaw, at.pitch);', 'game.player.stamina = 1;', 'await ready();',
      'trail.setEnabled(false);', 'undos.push(() => trail.setEnabled(shown));',
      'await frames(ORBIT_FRAMES);', 'holdOrbit(game.rig, at.orbit)', 'await sessionSurfaces().settled();',
      'holdMove(game.input, { forward: 1, sprint: at.sprint })', 'viewGuard = ', 'return undo;',
    ];
    expect(body.indexOf(order[0])).toBeGreaterThan(-1);
    for (let i = 1; i < order.length; i++) expect(body.indexOf(order[i]), order[i]).toBeGreaterThan(body.indexOf(order[i - 1]));
    expect(body).toContain('shown = trail.root.visible'); // put back as it was, not forced on
    const dust = text.slice(text.indexOf('const dustRun: View'), text.indexOf('\n});\n', text.indexOf('const dustRun: View')));
    expect(dust).toContain('if (!p.noisy) throw');
    expect(dust).toContain("surfaceAt(p.x, p.z) !== 'dirt'");
    const carry = text.slice(text.indexOf('const carryYou: View'), text.indexOf('\n});\n', text.indexOf('const carryYou: View')));
    expect(carry).toContain("people.hands = 'meal';");
    expect(carry).toContain('people.hands = was');
    // Whether the file holds the thing is asked only once the arrival's compile has let the tools go (R39).
    expect(carry).toContain('await until(() => held.mesh !== null && !held.holding, HELD_WAIT_MS,');
    expect(carry.indexOf('!held.holding')).toBeLessThan(carry.indexOf('held.has(thing)'));
  });
});

test('goatMoment finds each mood of the watched goat by the pure clock: walking, a graze starting, idling', () => {
  const PEN = footprint(BASE_PROPS.find((p) => p.kind === 'pen')!), mood = { walk: 0, graze: 0, idle: 0 };
  const at = (t: number) => goatMood(0, t, goatSpeed(0, t, PEN), mood);
  expect(at(goatMoment(0, 'walk')).walk).toBeGreaterThan(0.95);
  expect(at(goatMoment(0, 'idle')).idle).toBeGreaterThan(0.9);
  const g = goatMoment(0, 'graze');
  expect(at(g).graze).toBeGreaterThan(0.5);
  expect(at(g - 0.05).graze).toBeLessThanOrEqual(0.5);
  expect(GOAT_STEP).toBeGreaterThan(0);
});
