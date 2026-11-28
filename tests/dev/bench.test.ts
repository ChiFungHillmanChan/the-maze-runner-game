import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { EDGE_COUNT, MID, N, cellCenter, cellIdx, cellXY, edgeBetween } from '../../src/core/grid';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import type { Game } from '../../src/game/Game';
import { isPhone } from '../../src/render/gfx/settings';
import { completeMission, missionStatus } from '../../src/story/missions';
import { pageBody, source } from './mainPages';
import {
  BENCH_SEED, PHASES, PHASE_MS, RUN_JUMP, SETTLE_MS, SPRINT_CELLS, alongPath, asPlayed, benchDevice, benchPreset, benchRequested, callsOf,
  benchLines, corridorYaw, longTasksIn, mazeRunPhase, pathCentres, prepareBench, splitMark, sprintPath, startSettled, stepLine, summarise,
  yawToward, type BenchReport, type PhaseCheck, type PhaseReport,
} from '../../src/dev/bench';

// grid's cellCenter and cellXY, passed through and counted: each makes an object, so maze-run's frames must call neither.
vi.mock('../../src/core/grid', async (importOriginal) => {
  const grid = await importOriginal<typeof import('../../src/core/grid')>();
  return { ...grid, cellCenter: vi.fn(grid.cellCenter), cellXY: vi.fn(grid.cellXY) };
});

// story/missions' completeMission, passed through and counted: the bench's prepare must mark two missions, in order.
vi.mock('../../src/story/missions', async (importOriginal) => {
  const missions = await importOriginal<typeof import('../../src/story/missions')>();
  return { ...missions, completeMission: vi.fn(missions.completeMission) };
});

/** The end time of each interval, from the first starting at 0. */
const stamps = (intervals: readonly number[]): number[] => {
  let t = 0;
  return intervals.map((i) => (t += i));
};
const steady = (ms: number, count: number): number[] => Array.from({ length: count }, () => ms);

test('summarise: a steady run with one slow frame', () => {
  expect(summarise('x', [10, 10, 10, 10, 10, 10, 10, 10, 10, 50])).toEqual({ name: 'x', frames: 10, avgMs: 14, p95Ms: 50, worstMs: 50 });
});

test('summarise: p95 is the nearest rank, and no frames is zeros', () => {
  const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
  expect(summarise('x', hundred).p95Ms).toBe(95);
  expect(summarise('x', [])).toEqual({ name: 'x', frames: 0, avgMs: 0, p95Ms: 0, worstMs: 0 });
});

test('summarise: leaves the intervals as they were, and rounds to hundredths', () => {
  const given = [20, 10, 10];
  expect(summarise('x', given).avgMs).toBe(13.33);
  expect(given).toEqual([20, 10, 10]);
});

test('callsOf: the draw calls per frame of a scene, their mean to a tenth and the most; none is zeros (R3-2)', () => {
  expect(callsOf([120, 130, 125, 190])).toEqual({ avg: 141.3, max: 190 });
  expect(callsOf([])).toEqual({ avg: 0, max: 0 });
});

test('startSettled: smooth from the first frame is settled at 0', () => {
  const iv = steady(16, 80);
  expect(startSettled(iv, stamps(iv))).toBe(0);
});

test('startSettled: the first full second after the last slow frame', () => {
  const iv = [400, 16, 120, ...steady(16, 80)];
  const ts = stamps(iv);
  // the 120 ms frame ends at 400 + 16 + 120 = 536: the second after it is the first with no slow frame in it
  expect(startSettled(iv, ts)).toBe(536);
});

test('startSettled: a slow frame past the first second does not matter once a full second came before it', () => {
  const iv = [...steady(16, 70), 300, ...steady(16, 80)];
  expect(startSettled(iv, stamps(iv))).toBe(0);
});

test('startSettled: a frame of exactly 50 ms is slow; 49.9 is not', () => {
  const slow = [50, ...steady(16, 80)];
  expect(startSettled(slow, stamps(slow))).toBe(50);
  const ok = [49.9, ...steady(16, 80)];
  expect(startSettled(ok, stamps(ok))).toBe(0);
});

test('startSettled: null while a full second has not been seen yet', () => {
  const iv = [300, ...steady(16, 30)]; // 780 ms in all
  expect(startSettled(iv, stamps(iv))).toBeNull();
  expect(startSettled([], [])).toBeNull();
});

test('startSettled: null when slow frames never stop', () => {
  const iv = Array.from({ length: 60 }, (_, i) => (i % 2 ? 16 : 90));
  expect(startSettled(iv, stamps(iv))).toBeNull();
});

test('longTasksIn counts the tasks that ran inside the window, one straddling its start too', () => {
  const entries = [
    { startTime: 100, duration: 80 },
    { startTime: 450, duration: 100 }, // began before the window, ran into it
    { startTime: 1000, duration: 60 },
    { startTime: 1500, duration: 250 },
    { startTime: 3000, duration: 70 },
  ];
  expect(longTasksIn(entries, 500, 2000)).toEqual({ count: 3, totalMs: 410 });
  expect(longTasksIn(entries, 5000, 6000)).toEqual({ count: 0, totalMs: 0 });
  expect(longTasksIn(entries, 0, 0)).toEqual({ count: 0, totalMs: 0 });
  expect(longTasksIn(entries, 180, 450)).toEqual({ count: 0, totalMs: 0 }); // ended at 180; the next began at 450
});

test('benchDevice: a desktop, whatever a headless browser says of its screen', () => {
  expect(benchDevice(1117, 945)).toEqual({ touch: false, shortSide: 1117 });
  const headless = benchDevice(300, 945); // the screen is tiny, the window is not
  expect(headless.touch).toBe(false);
  expect(headless.shortSide).toBe(945);
  const small = benchDevice(300, 400); // even a small window is never a phone
  expect(small.shortSide).toBeGreaterThanOrEqual(CONFIG.QUALITY.tabletShortSide);
  expect(isPhone(small)).toBe(false);
});

test('yawToward: 0 faces north (-z) and it grows clockwise from above', () => {
  expect(yawToward(0, 0, 0, -5)).toBeCloseTo(0);
  expect(yawToward(0, 0, 5, 0)).toBeCloseTo(Math.PI / 2);
  expect(yawToward(0, 0, 0, 5)).toBeCloseTo(Math.PI);
  expect(yawToward(0, 0, -5, 0)).toBeCloseTo(-Math.PI / 2);
});

test('corridorYaw looks down the longest open run of the cell', () => {
  const walls = new Uint8Array(EDGE_COUNT).fill(1);
  const open = (a: number, b: number): void => {
    walls[edgeBetween(a, b)] = 0;
  };
  const cell = cellIdx(MID, CONFIG.YARD_MIN - 1);
  // east: three cells; west: one; north: two
  for (let i = 0; i < 3; i++) open(cell + i, cell + i + 1);
  open(cell, cell - 1);
  open(cell, cell - N);
  open(cell - N, cell - 2 * N);
  expect(corridorYaw(walls, cell)).toBeCloseTo(Math.PI / 2);
  // now north runs four cells, longer than east
  open(cell - 2 * N, cell - 3 * N);
  open(cell - 3 * N, cell - 4 * N);
  expect(corridorYaw(walls, cell)).toBeCloseTo(0);
});

test('corridorYaw never looks the way it is told not to (dev/shots: back through the gate into the Yard)', () => {
  const walls = new Uint8Array(EDGE_COUNT).fill(1);
  const cell = cellIdx(MID, CONFIG.YARD_MIN - 1);
  // south: five cells; east: two
  for (let i = 0; i < 5; i++) walls[edgeBetween(cell + i * N, cell + (i + 1) * N)] = 0;
  for (let i = 0; i < 2; i++) walls[edgeBetween(cell + i, cell + i + 1)] = 0;
  expect(corridorYaw(walls, cell)).toBeCloseTo(Math.PI);
  expect(corridorYaw(walls, cell, 'S')).toBeCloseTo(Math.PI / 2);
});

test('corridorYaw faces north in a cell walled in on every side', () => {
  expect(corridorYaw(new Uint8Array(EDGE_COUNT).fill(1), cellIdx(MID, CONFIG.YARD_MIN - 1))).toBe(0);
});

test('benchPreset: bench=1 with a preset, high without one, null otherwise', () => {
  expect(benchPreset('?bench=1&preset=low')).toBe('low');
  expect(benchPreset('?preset=ultra&bench=1')).toBe('ultra');
  expect(benchPreset('?bench=1')).toBe('high');
  expect(benchPreset('?bench=1&preset=auto')).toBeNull();
  expect(benchPreset('?preset=low')).toBeNull();
  expect(benchPreset('')).toBeNull();
});

test('one ?bench= parser', () => {
  expect(benchRequested('?bench=1&preset=low')).toBe(true);
  expect(benchRequested('?bench=%31')).toBe(true);
  expect(benchRequested('?bench=10')).toBe(false);
  expect(benchRequested('?drill=lose-context')).toBe(false);
  expect(benchPreset('?bench=%31&preset=low')).toBe('low'); // benchPreset reads it the same way
});

test('R3-16: asPlayed turns the shader-error check off, and the bench page does it before the run is built; dev play keeps it', () => {
  const renderer = { debug: { checkShaderErrors: true } };
  asPlayed(renderer);
  expect(renderer.debug.checkShaderErrors).toBe(false);
  const body = pageBody('runBenchPage');
  expect(body.indexOf('bench.asPlayed(renderer)')).toBeGreaterThan(-1);
  expect(body.indexOf('bench.asPlayed(renderer)')).toBeLessThan(body.indexOf('startRun('));
  expect(source('main.ts').match(/asPlayed\(/g)).toHaveLength(2); // the bench and shots pages only
  expect(source('render/scene.ts')).toContain('renderer.debug.checkShaderErrors = import.meta.env.DEV;');
});

const opened = (walls: Uint8Array, a: number, b: number): void => void (walls[edgeBetween(a, b)] = 0);

test('sprintPath (F-14): down the longest open way, on straight where it can, round a corner where it must', () => {
  const walls = new Uint8Array(EDGE_COUNT).fill(1);
  const cell = cellIdx(MID, CONFIG.YARD_MIN - 1);
  // east two cells, where the corridor turns north for two more; west one
  opened(walls, cell, cell + 1);
  opened(walls, cell + 1, cell + 2);
  opened(walls, cell + 2, cell + 2 - N);
  opened(walls, cell + 2 - N, cell + 2 - 2 * N);
  opened(walls, cell, cell - 1);
  expect(sprintPath(walls, cell, 3)).toEqual([cell, cell + 1, cell + 2, cell + 2 - N]);
  expect(sprintPath(walls, cell, 4)).toEqual([cell, cell + 1, cell + 2, cell + 2 - N, cell + 2 - 2 * N]);
});

test('sprintPath never sets off toward `except` (back through the gate), and stops short at a dead end', () => {
  const walls = new Uint8Array(EDGE_COUNT).fill(1);
  const cell = cellIdx(MID, CONFIG.YARD_MIN - 1);
  for (let i = 0; i < 5; i++) opened(walls, cell + i * N, cell + (i + 1) * N); // south: five cells
  opened(walls, cell, cell + 1); // east: one, and then nowhere on but back
  expect(sprintPath(walls, cell, 3)).toEqual([cell, cell + N, cell + 2 * N, cell + 3 * N]);
  expect(sprintPath(walls, cell, 3, 'S')).toEqual([cell, cell + 1]);
});

test('alongPath: at the player\'s sprint speed from cell centre to cell centre, facing the way it runs, held at the end', () => {
  const cell = cellIdx(MID, CONFIG.YARD_MIN - 1);
  const path = pathCentres([cell, cell + 1, cell + 1 - N]); // east, then north
  const [a, b, c] = [cell, cell + 1, cell + 1 - N].map(cellCenter);
  expect([...path]).toEqual([a.x, a.z, b.x, b.z, c.x, c.z]);
  const perCell = (CONFIG.CELL / CONFIG.PLAYER.sprint) * 1000;
  const out = { x: 0, z: 0, yaw: 0 };
  expect(alongPath(path, 0, out)).toBe(out);
  expect(out).toEqual({ x: a.x, z: a.z, yaw: yawToward(a.x, a.z, b.x, b.z) });
  alongPath(path, perCell / 2, out);
  expect([out.x, out.z, out.yaw]).toEqual([(a.x + b.x) / 2, a.z, Math.PI / 2]);
  alongPath(path, perCell * 1.5, out);
  expect(out.x).toBeCloseTo(b.x, 9);
  expect(out.z).toBeCloseTo((b.z + c.z) / 2, 9);
  expect(out.yaw).toBeCloseTo(0, 9);
  alongPath(path, perCell * 9, out);
  expect(out.x).toBeCloseTo(c.x, 9);
  expect(out.z).toBeCloseTo(c.z, 9);
  // a path of one cell: its centre, facing north
  expect(alongPath(pathCentres([cell]), perCell, out)).toEqual({ x: a.x, z: a.z, yaw: 0 });
});

test('maze-run (F-14), on the bench\'s seed: three cells at a sprint down a corridor from the north gate, then a jump of over 100 m', () => {
  const world = createWorld(BENCH_SEED);
  const run = { coreDoorOpen: false };
  const jumps: TimePoint[] = [];
  const player = { x: 0, z: 0, yaw: 0, pitch: 0.3 };
  const game = { clock: { jumpTo: (tp: TimePoint) => void jumps.push(tp) }, world, run, player } as unknown as Game;
  const phase = mazeRunPhase();
  expect(phase.name).toBe('maze-run');
  void phase.set(game);
  // the afternoon: the walls stand still all day, so the path holds across the scene
  expect(jumps).toEqual([{ day: 1, phase: 'day', t: CONFIG.DAY * 0.7 }]);
  const walls = wallsAt(world, jumps[0], run);
  const gate = cellIdx(MID, CONFIG.YARD_MIN - 1);
  const path = sprintPath(walls, gate, SPRINT_CELLS, 'S');
  expect(path).toHaveLength(SPRINT_CELLS + 1); // a full three cells on this seed
  for (let i = 1; i < path.length; i++) expect(walls[edgeBetween(path[i - 1], path[i])], `step ${i}`).toBe(0);
  const start = alongPath(pathCentres(path), 0, { x: 0, z: 0, yaw: 0 });
  expect(player).toEqual({ x: start.x, z: start.z, yaw: start.yaw, pitch: 0 });
  // the sprint, frame by frame across the timed window, then the jump with most of the window left after it
  const sprintMs = ((SPRINT_CELLS * CONFIG.CELL) / CONFIG.PLAYER.sprint) * 1000;
  expect(sprintMs).toBeLessThan(PHASE_MS / 4);
  const want = { x: 0, z: 0, yaw: 0 };
  for (const ms of [1, sprintMs / 3, sprintMs / 2, sprintMs - 1]) {
    phase.each?.(game, ms / PHASE_MS);
    alongPath(pathCentres(path), ms, want);
    expect([player.x, player.z, player.yaw, player.pitch], `${ms} ms`).toEqual([want.x, want.z, want.yaw, 0]);
  }
  const end = cellCenter(path[path.length - 1]);
  phase.each?.(game, sprintMs / PHASE_MS + 1e-6);
  const landed = { ...player };
  expect(Math.hypot(landed.x - end.x, landed.z - end.z)).toBeGreaterThan(100);
  expect(Math.hypot(landed.x - end.x, landed.z - end.z)).toBeCloseTo(RUN_JUMP, 9);
  const [col, row] = cellXY(path[path.length - 1] + RUN_JUMP / CONFIG.CELL);
  const inYard = (v: number): boolean => v >= CONFIG.YARD_MIN && v <= CONFIG.YARD_MAX;
  expect(inYard(col) && inYard(row)).toBe(false); // in the maze, not the Yard
  expect([landed.x, landed.z]).toEqual([cellCenter(cellIdx(col, row)).x, cellCenter(cellIdx(col, row)).z]);
  expect(landed.yaw).toBe(corridorYaw(walls, cellIdx(col, row)));
  for (const p of [0.5, 0.9, 1]) {
    phase.each?.(game, p);
    expect(player, `${p}`).toEqual(landed); // it stays where it landed to the end
  }
});

test('maze-run makes no object a frame: after set(), no frame of the sprint or after the jump calls cellCenter or cellXY', () => {
  const player = { x: 0, z: 0, yaw: 0, pitch: 0 };
  const game = { clock: { jumpTo: () => undefined }, world: createWorld(BENCH_SEED), run: { coreDoorOpen: false }, player } as unknown as Game;
  const phase = mazeRunPhase();
  void phase.set(game);
  vi.mocked(cellCenter).mockClear();
  vi.mocked(cellXY).mockClear();
  const sprintMs = ((SPRINT_CELLS * CONFIG.CELL) / CONFIG.PLAYER.sprint) * 1000;
  let frames = 0;
  for (let ms = 1000 / 60; ms <= PHASE_MS; ms += 1000 / 60, frames++) phase.each?.(game, ms / PHASE_MS);
  expect(frames).toBeGreaterThan(Math.floor(sprintMs / (1000 / 60))); // the whole sprint, the jump and the stand after it
  expect(vi.mocked(cellCenter)).toHaveBeenCalledTimes(0);
  expect(vi.mocked(cellXY)).toHaveBeenCalledTimes(0);
});

test('the bench\'s scenes: maze-run appended after stage 1b\'s three (F-14), the only one that settles standing still', () => {
  expect(PHASES.map((p) => p.name)).toEqual(['base-noon', 'maze-nightfall', 'base-dusk', 'maze-run']);
  expect(PHASES.map((p) => p.timedOnly === true)).toEqual([false, false, false, true]);
  // its path is walked once, in the timed window: the settle before it runs no `each`
  expect(source('dev/bench.ts')).toContain('await collect(SETTLE_MS, phase.timedOnly ? undefined : each);');
});

/** A stand-in game for `stepLine`: whether a scene films, whether a talk holds, and the clock's time in the phase. */
const steppingGame = (filming: boolean, talking: boolean, t: number): Game =>
  ({
    cutscene: { filming: () => filming },
    systems: [{}, { holding: () => talking }],
    clock: { timePoint: () => ({ day: 1, phase: 'night', t }) },
  }) as unknown as Game;

test('stepLine: the BENCH-STEP line says whether a scene films, whether a talk holds, and where the clock is', () => {
  expect(stepLine('base-noon', steppingGame(false, false, 84.5))).toBe('BENCH-STEP base-noon filming=false talking=false t=84.50');
  expect(stepLine('maze-run', steppingGame(true, false, 0))).toBe('BENCH-STEP maze-run filming=true talking=false t=0.00');
  expect(stepLine('maze-nightfall', steppingGame(false, true, 12.25))).toBe('BENCH-STEP maze-nightfall filming=false talking=true t=12.25');
});

test('the bench logs a BENCH-STEP line at each scene\'s timed start and end, apart from the BENCH line the script finds', () => {
  const run = source('dev/bench.ts');
  const body = run.slice(run.indexOf('export async function runBench('));
  const first = body.indexOf('console.log(stepLine(phase.name, game));');
  expect(first).toBeGreaterThan(-1);
  expect(body.indexOf('console.log(stepLine(phase.name, game));', first + 1)).toBeGreaterThan(first); // a second one, after the timed window
  expect(body.indexOf('await collect(PHASE_MS')).toBeGreaterThan(first);
});

test('the bench marks trailer and night1 seen before its first scene, as the shots page does', () => {
  const people = { story: { flags: {} as Record<string, number> } };
  prepareBench({ people } as unknown as Game);
  expect(vi.mocked(completeMission).mock.calls).toEqual([[people, 'trailer', 1], [people, 'night1', 1]]); // night1 is locked until trailer is done
  expect(missionStatus('trailer', people.story.flags, 1)).toBe('done');
  expect(missionStatus('night1', people.story.flags, 1)).toBe('done');
});

test('the bench marks them before any frame: runBench\'s first act, ahead of the start\'s first frame, when the trailer is cued', () => {
  const run = source('dev/bench.ts');
  const body = run.slice(run.indexOf('export async function runBench('));
  expect(body.indexOf('prepareBench(game);')).toBeGreaterThan(-1);
  expect(body.indexOf('prepareBench(game);')).toBeLessThan(body.indexOf('await measureStart('));
});

/** A stand-in for the game maze-husks and maze-run set up on: debugSpawn brings a Husk out of the burrow nearest the player, as nightFlow's does. */
function aGame(): Game & { night: { husks: { x: number; z: number; heading: number }[] } } {
  const world = createWorld(BENCH_SEED);
  const husks: { x: number; z: number; heading: number }[] = [];
  const player = { x: 0, z: 6, yaw: 0.5, pitch: 0.3 };
  const dist = (c: number): number => Math.hypot(cellCenter(c).x - player.x, cellCenter(c).z - player.z);
  return {
    clock: { jumpTo: vi.fn(), timePoint: () => ({ day: 1, phase: 'night', t: CONFIG.WAVE_TIMES[1] - (SETTLE_MS + 1000) / 1000 }) },
    world, run: { coreDoorOpen: false }, player,
    night: {
      god: false, husks,
      debugSpawn: vi.fn(() => {
        const burrow = world.burrows.reduce((a, b) => (dist(b) < dist(a) ? b : a));
        husks.push({ ...cellCenter(burrow), heading: 0 });
        return '';
      }),
    },
  } as unknown as Game & { night: { husks: { x: number; z: number; heading: number }[] } };
}
const standIn = aGame();
test('splitMark: the frame after the mark on its own, the worst of the rest beside it', () => {
  expect(splitMark([17, 17, 17, 61, 17], 51)).toEqual({ markMs: 61, worstOtherMs: 17 });
});

test('splitMark: a frame starting exactly at the mark is the mark\'s; the worst of the rest may come after it; none after is none', () => {
  expect(splitMark([10, 10, 80, 10, 30], 20)).toEqual({ markMs: 80, worstOtherMs: 30 }); // starts: 0, 10, 20, ...
  expect(splitMark([10, 10, 80, 10, 30], 20.5)).toEqual({ markMs: 10, worstOtherMs: 80 }); // the 4th starts at 100
  expect(splitMark([10, 10], 500)).toEqual({ markMs: null, worstOtherMs: 10 }); // no frame after the mark: no mark, not a free one of 0
  expect(splitMark([], 5)).toEqual({ markMs: null, worstOtherMs: 0 });
});

test('maze-run marks its jump: markMs is the sprint\'s length in the window', () => {
  const run = PHASES.find((p) => p.name === 'maze-run')!;
  run.set(standIn);
  expect(run.markMs?.()).toBeCloseTo((SPRINT_CELLS * CONFIG.CELL) / CONFIG.PLAYER.sprint * 1000, 6); // a full three-cell sprint on BENCH_SEED
  expect(PHASES.filter((p) => p.markMs !== undefined).map((p) => p.name)).toEqual(['maze-run']); // its one by-design event
});

const aPhase = (name: string): PhaseReport => ({ name, frames: 480, avgMs: 16.7, p95Ms: 18.2, worstMs: 24.9 });
const aCheck: PhaseCheck = {
  drawn: 480, megapixels: 2.87, husks: 0, calls: { avg: 141.3, max: 190 }, shadows: 'low', pixelBudget: 2, fpsLimit: 0, dynamicRes: false, grass: 'short',
};
const aReport: BenchReport = {
  preset: 'low', start: { settledMs: 5200, afterStartMs: 4100, longTasks: 3, longTaskMs: 410.5 }, phases: [], checks: [],
};

test('benchLines: bench.sh\'s rows as they print today, and maze-run\'s jump on its own row', () => {
  const lines = benchLines({ ...aReport, phases: [aPhase('base-noon'), { ...aPhase('maze-run'), worstMs: 61, markMs: 61, worstOtherMs: 21 }], checks: [aCheck, aCheck] });
  expect(lines[1]).toBe(`${'low'.padEnd(7)} scene            frames   avg_ms   p95_ms worst_ms     fps`);
  expect(lines.filter((l) => l.includes('maze-run'))).toHaveLength(2);
  expect(lines.find((l) => l.includes('maze-run') && !l.includes('jump'))).toContain('21.00');
  expect(lines.at(-1)).toContain('maze-run jump 61 ms');
});

test('benchLines: the start row, a scene\'s row and the jump row, character for character', () => {
  const lines = benchLines({ ...aReport, phases: [aPhase('base-noon'), { ...aPhase('maze-run'), worstMs: 61, markMs: 61, worstOtherMs: 21 }], checks: [aCheck, aCheck] });
  expect(lines).toEqual([
    'low     start            settled 5200 ms from before the build, 4100 ms from start(); long tasks 3 (410.5 ms)',
    'low     scene            frames   avg_ms   p95_ms worst_ms     fps',
    'low     base-noon           480    16.70    18.20    24.90    59.9   drawn 480, 2.87 MP, 0 husks, calls 141.3 avg 190 max | budget 2 MP, shadows low, grass short, limit 0, dynres false',
    'low     maze-run            480    16.70    18.20    21.00    59.9   drawn 480, 2.87 MP, 0 husks, calls 141.3 avg 190 max | budget 2 MP, shadows low, grass short, limit 0, dynres false',
    'low     maze-run jump 61 ms (the near detail\'s full refill, by design: never a regression)',
  ]);
});

test('benchLines: a scene with no mark, or one past its last frame, gets one row and no jump row', () => {
  const lines = benchLines({ ...aReport, phases: [{ ...aPhase('maze-run'), worstMs: 61 }], checks: [aCheck] });
  expect(lines).toHaveLength(3);
  expect(lines[2]).toContain('   61.00 ');
  expect(lines.some((l) => l.includes('jump'))).toBe(false);
});

test('benchLines: a start that never settled says so, and a scene without frames prints "-" for its fps', () => {
  const lines = benchLines({ ...aReport, start: { settledMs: null, afterStartMs: null, longTasks: 0, longTaskMs: 0 }, phases: [{ ...aPhase('x'), avgMs: 0 }], checks: [aCheck] });
  expect(lines[0]).toContain('settled never (60 s cap) from before the build, never (60 s cap) from start()');
  expect(lines[2]).toContain('       -   drawn');
});

test('the BENCH line carries the rows (`lines`) for bench.sh to print, which formats none itself', () => {
  const run = source('dev/bench.ts');
  expect(run).toContain('lines: benchLines(report)');
  const sh = readFileSync(new URL('../../scripts/bench.sh', import.meta.url), 'utf8');
  expect(sh).toContain('r.lines');
  expect(sh).not.toContain('padStart');
});
