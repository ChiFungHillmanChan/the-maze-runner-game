import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { SPAWN } from '../../src/core/baseLayout';
import { EDGE_COUNT, MID, N, canPass, cellCenter, cellIdx, cellXY, edgeBetween, neighbor, type Dir } from '../../src/core/grid';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import type { Game } from '../../src/game/Game';
import { HUSK_POOL, NightFlow } from '../../src/game/nightFlow';
import type { PlayerState } from '../../src/game/player';
import { HUSK_COUNT, huskIdsOut } from '../../src/people/husks';
import { newPeople } from '../../src/people/state';
import { HERD_NAME } from '../../src/render/husk/herd';
import { isPhone } from '../../src/render/gfx/settings';
import { exitSites } from '../../src/story/exitStand';
import type { SceneId } from '../../src/story/ids';
import { completeMission, missionStatus } from '../../src/story/missions';
import type { SceneCall } from '../../src/story/scene';
import { sceneFor } from '../../src/story/scenes';
import { partCSite } from '../../src/dev/shots';
import { pageBody, source } from './mainPages';
import {
  BENCH_SEED, FILM_WAIT_MS, JUMP_AMONG_MS, PHASES, PHASE_MS, RUN_JUMP, SETTLE_MS, SPRINT_CELLS, alongPath, asPlayed, benchDevice, benchPreset, benchRequested, callsOf,
  benchLines, corridorYaw, herdMeshOf, huskStand, huskWavePhase, longTasksIn, mazeNightOwnPhase, mazeRunPhase, pathCentres, prepareBench, showResult, splitMark, sprintPath, startSettled, stepLine, storyPhase, summarise, collectCourse,
  tallyFrame, yawToward, type BenchReport, type Course, type Phase, type PhaseCheck, type PhaseReport,
} from '../../src/dev/bench';
import {
  CROWD_GAP, CROWD_SPEED, SUNK_MS, DOWN_FRAMES, GLOW_DAYS, GLOW_IN_MS, HEART_BACK, STAND_CROWD, STAND_LOOK, alongWay, burrowPhase, exitStandPhase, glowNight, goBelow, heartStand, mazeGlowPhase,
} from '../../src/dev/bench';
import { SINK_SECONDS } from '../../src/render/husk';
import { socketSite } from '../../src/story/beats/fire';
import { WATCHERS } from '../../src/story/beats/opening';
import { boxSite } from '../../src/story/box';
import { MEMORY_PEOPLE } from '../../src/story/ids';
import { ACTOR_SPEED } from '../../src/story/scene';
import { GLOW, glowLevel, glowStart } from '../../src/core/glow';
import { ENDINGS_KEY } from '../../src/core/save';
import { followStorage, sessionBook } from '../../src/game/endingsSession';
import { burrowStart, heartSpot, isBelow, mouthAt, sleeperSpots, stirRadius } from '../../src/story/burrow';
import { DOWN_REACH } from '../../src/story/beats/burrow';
import { STAND, standLayout, walkOutRoute } from '../../src/story/exitStand';
import { ALL_HUSKS } from '../../src/people/husks';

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

afterEach(() => void vi.unstubAllGlobals()); // the story tests' stubbed requestAnimationFrame (pageFrames)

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

test('tallyFrame: each frame\'s calls and triangles, as the renderer counts them', () => {
  const info = { render: { calls: 0, triangles: 0 } }, calls: number[] = [], tris: number[] = [];
  for (const [c, t] of [[120, 1_000_000], [125, 1_200_000], [121, 1_100_000]]) {
    info.render.calls = c; info.render.triangles = t;
    tallyFrame(info, calls, tris);
  }
  expect(calls).toEqual([120, 125, 121]);
  expect(callsOf(tris)).toEqual({ avg: 1_100_000, max: 1_200_000 });
});

test('tallyFrame is how collect counts a frame, and collect makes no array or object in its loop (m4)', () => {
  const run = source('dev/bench.ts');
  const body = run.slice(run.indexOf('async function collect('), run.indexOf('export interface StartReport'));
  expect(body).toContain('tallyFrame(stats.renderer.info, stats.calls, stats.tris);');
  expect(body).toContain('stats.packed.push(stats.herd.count)');
  const loop = body.slice(body.indexOf('for (;;)'));
  expect(loop).not.toMatch(/\[\]|\{\s*\w+\s*:/); // no literal array or object a frame
  // runBench makes each array once a scene, ahead of the timed window
  const bench = run.slice(run.indexOf('export async function runBench('));
  const made = bench.indexOf('const calls: number[] = [], tris: number[] = [], packed: number[] = [];');
  expect(made).toBeGreaterThan(-1);
  expect(made).toBeLessThan(bench.indexOf('await collect(PHASE_MS'));
});

test('herdMeshOf: the herd\'s stone mesh in the scene, whose count is what the herd packed; none without a herd', () => {
  const scene = new THREE.Scene();
  expect(herdMeshOf(scene)).toBeNull();
  const root = new THREE.Group();
  root.name = HERD_NAME;
  const stone = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 92);
  stone.name = `${HERD_NAME}:stone`;
  root.add(stone);
  scene.add(root);
  stone.count = 0;
  const found = herdMeshOf(scene)!;
  expect(found).toBe(stone);
  stone.count = 41; // the herd's sync sets it each render: the same object reads the new count, no lookup a frame
  expect(found.count).toBe(41);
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

test('the bench\'s scenes: maze-husks appended after F-14\'s four, timed only like maze-run; maze-night-own after them, and not timed only; then the glow and the burrow, the story, and the exit\'s stand', () => {
  expect(PHASES.map((p) => p.name)).toEqual(['base-noon', 'maze-nightfall', 'base-dusk', 'maze-run', 'maze-husks', 'maze-night-own', 'maze-glow', 'burrow', 'story', 'exit-stand']);
  expect(PHASES.map((p) => p.timedOnly === true)).toEqual([false, false, false, true, true, false, false, false, false, false]);
  // their path and their wave are walked once, in the timed window: the settle before them runs no `each`
  expect(source('dev/bench.ts')).toContain('await collect(SETTLE_MS, phase.timedOnly ? undefined : each);');
});

test('the story phase is last but for the exit\'s stand: the found, the gun taken, the socket, the ending, then ending 8\'s movie, each to its end (the ending\'s light stays to the run\'s end, and the stand is in it)', () => {
  expect(PHASES.at(-2)!.name).toBe('story');
  expect(PHASES.at(-2)!.films).toEqual(['found', 'gunTaken', 'coreDoor', 'ending', 'end8']);
  // every film is a scene a beat still cues (the trap's burn, huskBurns, is none: the trap went from play)
  const beats = ['opening', 'gunBox', 'roots', 'exit'].map((b) => source(`story/beats/${b}.ts`)).join('\n');
  for (const id of ['found', 'gunTaken', 'coreDoor', 'ending']) expect(beats, id).toContain(`kind: 'scene', id: '${id}'`);
  expect(source('story/beats/fire.ts')).not.toContain("id: 'huskBurns'");
  expect(PHASES.at(-1)!.name).toBe('exit-stand'); // the one scene after it: it needs the door down and the slope shown
  expect(PHASES.filter((p) => p.course !== undefined).map((p) => p.name)).toEqual(['story']); // the one scene timed over its own course
});

const FILMS = ['found', 'gunTaken', 'coreDoor', 'ending', 'end8'] as const;
const NIGHTFALL_AT: TimePoint = { day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 };
const FRAME_MS = 1000 / 60;

/**
 * The page's frames, stubbed: requestAnimationFrame queues a callback, and each frame, 1/60 s on, runs the game's own
 * part first (`step`, as Game's callback runs before the bench's), then the callbacks asked for before it, in order, each
 * with its microtasks run out before the next, as a browser runs them. `until` runs frames until `p` settles.
 */
function pageFrames(step: (frame: number) => void): { until<T>(p: Promise<T>): Promise<T> } {
  let now = 0, frame = 0, asked: ((t: number) => void)[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => asked.push(cb));
  const drain = (): Promise<void> => new Promise((r) => setImmediate(r));
  return {
    async until<T>(p: Promise<T>): Promise<T> {
      let settled = false;
      p.then(() => void (settled = true), () => void (settled = true));
      await drain();
      while (!settled) {
        if (++frame > 100_000) throw new Error('the frames never stopped');
        now += FRAME_MS;
        step(frame);
        const due = asked;
        asked = [];
        for (const cb of due) {
          cb(now);
          await drain();
        }
        if (due.length === 0) await drain();
      }
      return p;
    },
  };
}

/**
 * A stand-in run for the story phase on BENCH_SEED's world, the clock where maze-night-own leaves it, on pageFrames. Its
 * cutscene player plays as the game's does: each frame's step starts the first scene asked for (none until frame
 * `blockedTo`: a talk holding the gate), and its draw advances the one playing by the frame's real seconds through
 * `advance` (which a stale film's run-out wraps), ending it at its length, drawing nothing, and telling onDone (the
 * story's, behind it); `unplaced` ends as skipped at its first advance. With `noExit` the scene has no exit door. The
 * renderer counts one frame a step, its calls and triangles that frame's number (and ten times it), and the herd packs
 * the number mod 7: `drawn` is every frame a film was drawn in, with what was counted in it. Its night keeps the Husks
 * it was last told to stand (standAll): `started` says who stood as each film began.
 */
function aStoryRun({ unplaced, blockedTo = 0, noExit = false }: { unplaced?: SceneId; blockedTo?: number; noExit?: boolean } = {}) {
  const world = createWorld(BENCH_SEED);
  let tp: TimePoint = { day: 2, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 };
  const player = { x: 0, z: 6, yaw: 0, pitch: 0 };
  const exit = { setOpen: vi.fn() };
  type Stood = readonly { id: number; x: number; z: number; yaw: number }[];
  let stood: Stood = [];
  /** The page frame each standAll was asked in, with how many it stood. */
  const stands: { frame: number; n: number }[] = [];
  let frameNow = 0;
  const night = {
    god: false, husks: [] as { id: number }[], clear: vi.fn(),
    standAll: vi.fn((list: Stood) => {
      stood = list;
      stands.push({ frame: frameNow, n: list.length });
    }),
    get standingCount(): number {
      return stood.length;
    },
  };
  const heard: SceneId[] = [];
  const story = (id: SceneId): void => void heard.push(id);
  const cutscene = {
    onDone: story as ((id: SceneId, skipped: boolean, ended: []) => void) | null,
    queue: [] as SceneCall[],
    playing: null as { id: SceneId; t: number } | null,
    play(c: SceneCall): void {
      if (!this.queue.some((w) => w.id === c.id)) this.queue.push(c);
    },
    get playingId(): SceneId | null {
      return this.playing?.id ?? null;
    },
    sceneTime(): number | null {
      return this.playing?.t ?? null;
    },
    advance(realDt: number): object | null {
      const p = this.playing;
      if (!p) return null;
      const t = p.t + realDt;
      if (p.id === unplaced || t >= sceneFor(p.id).length) {
        this.playing = null;
        this.onDone?.(p.id, p.id === unplaced, []);
        return null;
      }
      p.t = t;
      return {};
    },
  };
  const own = cutscene.advance;
  const info = { render: { frame: 0, calls: 0, triangles: 0 } };
  const herd = { count: 0 };
  const scene = { getObjectByName: (name: string) => (name === 'exit' && !noExit ? exit : undefined), traverse: (): void => undefined };
  const game = {
    world, seed: BENCH_SEED, run: { coreDoorOpen: false }, player, night, cutscene, view: { scene },
    clock: { jumpTo: (to: TimePoint) => void (tp = to), timePoint: () => tp },
  } as unknown as Game;
  type Started = { id: SceneId; site: SceneCall['site']; tp: TimePoint; player: typeof player; stood: Stood; opened: number; frame: number };
  const started: Started[] = [];
  const drawn: { frame: number; id: SceneId; t: number }[] = [];
  const frames = pageFrames((frame) => {
    frameNow = frame;
    if (frame >= blockedTo && !cutscene.playing && cutscene.queue.length > 0) {
      const call = cutscene.queue.shift()!;
      started.push({ id: call.id, site: call.site, tp, player: { ...player }, stood, opened: exit.setOpen.mock.calls.length, frame });
      cutscene.playing = { id: call.id, t: 0 };
    }
    Object.assign(info.render, { calls: frame, triangles: frame * 10 });
    herd.count = frame % 7;
    if (cutscene.advance(1 / 60)) drawn.push({ frame, id: cutscene.playingId!, t: cutscene.sceneTime()! });
    info.render.frame++;
  });
  const stats = { renderer: { info } as unknown as Game['view']['renderer'], calls: [] as number[], tris: [] as number[], packed: [] as number[], herd, drawn: 0 };
  return { game, frames, stats, story, heard, started, drawn, exit, night, own, stands };
}

/** Sets the story phase up and times its course through collectCourse, as runBench does: the timed intervals. */
async function timeStory(r: ReturnType<typeof aStoryRun>, phase = storyPhase()): Promise<{ phase: Phase; intervals: number[] }> {
  await r.frames.until(Promise.resolve(phase.set(r.game)));
  expect(phase.note!()).toBe('found=pending gunTaken=pending coreDoor=pending ending=pending end8=pending');
  return { phase, intervals: await r.frames.until(collectCourse(phase.course!(r.game), r.stats)) };
}

test('collectCourse times every frame a film is drawn in and none between: the story\'s five, each from 0 to its end on real seconds', async () => {
  const r = aStoryRun();
  const { phase, intervals } = await timeStory(r);
  expect(r.started.map((s) => s.id)).toEqual(FILMS);
  // Timed: exactly the frames a film was drawn in, each its own frame's interval, with what the renderer and the herd
  // counted in it; never a set-up's, a clear frame's, a settle's or a hand-back's.
  expect(intervals).toHaveLength(r.drawn.length);
  for (const ms of intervals) expect(ms).toBeCloseTo(FRAME_MS, 9);
  expect(r.stats.calls).toEqual(r.drawn.map((d) => d.frame));
  expect(r.stats.tris).toEqual(r.drawn.map((d) => d.frame * 10));
  expect(r.stats.packed).toEqual(r.drawn.map((d) => d.frame % 7));
  expect(r.stats.drawn).toBe(r.drawn.length);
  for (const [i, s] of r.started.entries()) {
    const its = r.drawn.filter((d) => d.id === s.id);
    // from 0 to its end, a frame's real seconds a frame: never held
    its.forEach((d, k) => expect(d.t, s.id).toBeCloseTo((k + 1) / 60, 6));
    expect(Math.abs(its.length - sceneFor(s.id).length * 60), s.id).toBeLessThanOrEqual(1);
    if (i > 0) expect(s.frame - r.drawn.filter((d) => d.id === FILMS[i - 1]).at(-1)!.frame).toBeGreaterThan(SETTLE_MS / FRAME_MS); // untimed between
  }
  // The films' own account is the row's frames, exactly: the one count, collectCourse's.
  expect(phase.note!()).toBe(FILMS.map((id) => `${id}=end,${r.drawn.filter((d) => d.id === id).length}f,16.67ms`).join(' '));
  expect(phase.verdict!()).toEqual({ line: `films ${phase.note!()}`, voided: null });
  expect(r.heard).toEqual([]); // the story never hears them end, so it plays nothing after them (filmScene's rule)
  expect(r.game.cutscene.onDone).toBe(r.story); // its hook put back
  expect(r.game.cutscene.advance).toBe(r.own); // and the player's advance never wrapped: no film went stale
});

test("the story phase stages each film where its beat plays it: Found with its watchers, the gun at the box, the socket's spot, the ending on the twenty stood beyond the open door, ending 8's movie with them down", async () => {
  const r = aStoryRun();
  await timeStory(r);
  const { world, run } = r.game, walls = wallsAt(world, NIGHTFALL_AT, run);
  const [found, gun, door, ending, maker] = r.started;
  const morning: TimePoint = { day: 1, phase: 'day', t: CONFIG.FIRST_DAY_START }; // a New Game's start
  expect(found.tp).toEqual(morning);
  expect(found.site).toEqual({ crowd: WATCHERS }); // opening.ts's cue: the watchers across the base
  expect(found.player).toEqual({ x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw, pitch: 0 }); // by the hatch
  expect(gun.tp).toEqual(morning);
  expect(gun.site).toEqual({ box: boxSite().spot }); // gunBox.ts's cue: where the box is used
  expect(gun.player).toEqual({ ...boxSite().spot, pitch: 0 });
  for (const s of [door, ending, maker]) expect(s.tp, s.id).toEqual(NIGHTFALL_AT);
  expect(door.site).toEqual({ socket: socketSite(world).spot }); // roots.ts's cue
  expect(door.site).toEqual(partCSite('story-socket', world, walls, { ivo: 0, cache: 0 })); // which is story-socket's site
  expect(door.player).toEqual({ ...socketSite(world).spot, pitch: 0 });
  const layout = standLayout(world.exit, BENCH_SEED, ALL_HUSKS, []);
  expect(ending.site).toEqual(exitSites(world.exit)); // exit.ts's cue
  expect(ending.player).toEqual({ ...cellCenter(world.exit.cell), yaw: exitSites(world.exit).exit!.yaw, pitch: 0 });
  expect(ending.stood).toEqual(layout.husks); // the twenty, as the beat's `husks` cue stands them with the scene
  expect(ending.stood).toHaveLength(20);
  expect(maker.site).toEqual({ ...exitSites(world.exit), crowd: [...MEMORY_PEOPLE] }); // story/movies: everyone out walks
  expect(maker.player).toEqual({ ...layout.you, pitch: 0 }); // in the doorway, where the stand leaves you
  expect([found.stood, gun.stood, door.stood, maker.stood]).toEqual([[], [], [], []]); // none stand for any other film: the twenty are down by ending 8
  expect([found.opened, gun.opened, door.opened, ending.opened, maker.opened]).toEqual([0, 0, 0, 1, 2]); // the door is down as the ending begins, and said again for the movie
  expect(r.exit.setOpen).toHaveBeenCalledWith(1);
  expect(r.night.clear).toHaveBeenCalledTimes(3); // each night film's set-up
  expect(r.game.night.god).toBe(true);
  // the twenty are let go as ending 8's movie is set up, and it waits for them to be under before it plays: a figure
  // sinks on the game's clock, which the film holds, so one let go as it starts would stand part-way down all through it
  expect(r.stands.map((s) => s.n)).toEqual([0, 0, 0, 20, 0]);
  const letGo = r.stands[4].frame;
  expect(SUNK_MS).toBeGreaterThan(SINK_SECONDS * 1000);
  expect(maker.frame - letGo).toBeGreaterThanOrEqual(Math.ceil((SUNK_MS + SETTLE_MS) / FRAME_MS)); // the sink, then the settle every film has
  expect(ending.frame - r.stands[3].frame).toBeLessThan(Math.ceil(SUNK_MS / FRAME_MS)); // nothing to wait for when none is let go: the settle alone
});

test('I2: a film that throws voids the row with the reason, and the course goes on to its end: it never throws, so the earlier rows still print', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    const r = aStoryRun({ noExit: true });
    const { phase, intervals } = await timeStory(r); // resolves: collectCourse never hears a throw
    expect(r.started.map((s) => s.id)).toEqual(['found', 'gunTaken', 'coreDoor']);
    expect(intervals).toHaveLength(r.drawn.length);
    expect(phase.note!()).toMatch(/^found=end,\d+f,16\.67ms gunTaken=end,\d+f,16\.67ms coreDoor=end,\d+f,16\.67ms ending=threw\(the exit door is not in the scene\),0f,0\.00ms end8=threw\(the exit door is not in the scene\),0f,0\.00ms$/);
    expect(phase.verdict!().voided).toBe('ending threw: the exit door is not in the scene; end8 threw: the exit door is not in the scene'); // the two that need the door down
    expect(warn).toHaveBeenCalledTimes(2);
    expect(r.game.cutscene.onDone).toBe(r.story); // never asked for, so nothing is left to play: the hooks come back
    expect(r.game.cutscene.advance).toBe(r.own);
  } finally {
    warn.mockRestore();
  }
});

test('collectCourse: a course that throws stops the frames and throws on, never holding the page', async () => {
  const r = aStoryRun();
  const course: Course = {
    timing: () => true,
    timed: vi.fn(),
    run: async () => {
      for (let i = 0; i < 5; i++) await new Promise((res) => requestAnimationFrame(res));
      throw new Error('broken');
    },
  };
  await expect(r.frames.until(collectCourse(course, r.stats))).rejects.toThrow('broken');
  expect(vi.mocked(course.timed).mock.calls.length).toBeLessThanOrEqual(6);
});

test('a film that never starts goes stale: run out untimed in the frame it comes to play, the next plays clean behind it, and the hooks come back', async () => {
  const r = aStoryRun({ blockedTo: Math.ceil(FILM_WAIT_MS / FRAME_MS) + 40 }); // the gate opens during the gun film's settle
  const { phase, intervals } = await timeStory(r);
  expect(phase.note!()).toMatch(/^found=unstarted,0f,0\.00ms gunTaken=end,\d+f,16\.67ms coreDoor=end,\d+f,16\.67ms ending=end,\d+f,16\.67ms end8=end,\d+f,16\.67ms$/);
  expect(r.started.map((s) => s.id)).toEqual(FILMS); // the found at last, ahead of the gun's film (the queue's order)...
  expect(r.drawn.filter((d) => d.id === 'found')).toEqual([]); // ...run to its end in one advance: never drawn, never timed
  expect(r.started[1].frame).toBeGreaterThan(r.started[0].frame); // and the gun's film after it, from its own start
  expect(intervals).toHaveLength(r.drawn.length);
  expect(phase.verdict!().voided).toBe('found unstarted');
  expect(r.heard).toEqual([]);
  expect(r.game.cutscene.onDone).toBe(r.story);
  expect(r.game.cutscene.advance).toBe(r.own); // unwrapped once no stale film is left
});

test('a film that cannot be placed is noted skipped; with the gate never open all five go unstarted, still queued, and the hooks stay on them', async () => {
  const r = aStoryRun({ unplaced: 'gunTaken' });
  const { phase } = await timeStory(r);
  expect(r.started.map((s) => s.id)).toEqual(FILMS);
  expect(phase.note!().split(' ')[1]).toBe('gunTaken=skipped,0f,0.00ms');
  expect(phase.verdict!().voided).toBe('gunTaken skipped');
  expect(r.game.cutscene.advance).toBe(r.own); // over at once, so never stale
  expect(r.heard).toEqual([]);

  const stuck = aStoryRun({ blockedTo: Infinity });
  const held = await timeStory(stuck);
  expect(held.phase.note!()).toBe(FILMS.map((id) => `${id}=unstarted,0f,0.00ms`).join(' '));
  expect(held.phase.verdict!().voided).toBe('found unstarted; gunTaken unstarted; coreDoor unstarted; ending unstarted; end8 unstarted; still queued or playing: found, gunTaken, coreDoor, ending, end8');
  // still queued, so the story must not hear them end, nor the ending end the run: the hooks stay, on these five only
  expect(stuck.game.cutscene.onDone).not.toBe(stuck.story);
  stuck.game.cutscene.onDone!('welcome', false, []);
  expect(stuck.heard).toEqual(['welcome']);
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
  // a scene's own note rides on the end of the line
  expect(stepLine('maze-husks', steppingGame(false, false, 80), 'six=2/6 jump=pending')).toBe('BENCH-STEP maze-husks filming=false talking=false t=80.00 six=2/6 jump=pending');
});

test('the bench logs a BENCH-STEP line at each scene\'s timed start and end, apart from the BENCH line the script finds', () => {
  const run = source('dev/bench.ts');
  const body = run.slice(run.indexOf('export async function runBench('));
  const first = body.indexOf('console.log(stepLine(phase.name, game, phase.note?.()));');
  expect(first).toBeGreaterThan(-1);
  expect(body.indexOf('console.log(stepLine(phase.name, game, phase.note?.()));', first + 1)).toBeGreaterThan(first); // a second one, after the timed window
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

type FakeHusk = { id: number; x: number; z: number; heading: number };
/**
 * A stand-in for the game maze-husks and maze-run set up on. `natural` Husks are out already (the night's own, far off: x 5000),
 * and the pool holds `pool` at most: debugSpawn brings a Husk out of the burrow nearest the player, as nightFlow's does, and
 * says the pool is full, adding none, once it is (nightFlow.ts debugSpawn, HUSK_POOL).
 */
function aGame({ natural = 0, pool = Infinity }: { natural?: number; pool?: number } = {}): Game & { night: { husks: FakeHusk[] } } {
  const world = createWorld(BENCH_SEED);
  const husks: FakeHusk[] = Array.from({ length: natural }, (_, id) => ({ id, x: 5000 + id, z: 5000, heading: 0 }));
  let nextId = natural;
  const player = { x: 0, z: 6, yaw: 0.5, pitch: 0.3 };
  const dist = (c: number): number => Math.hypot(cellCenter(c).x - player.x, cellCenter(c).z - player.z);
  return {
    clock: { jumpTo: vi.fn(), timePoint: () => ({ day: 1, phase: 'night', t: CONFIG.WAVE_TIMES[1] - (SETTLE_MS + 1000) / 1000 }) },
    world, run: { coreDoorOpen: false }, player,
    night: {
      god: false, husks,
      debugSpawn: vi.fn(() => {
        if (husks.length >= pool) return `The Husk pool is full (${pool})`;
        const burrow = world.burrows.reduce((a, b) => (dist(b) < dist(a) ? b : a));
        husks.push({ id: nextId++, ...cellCenter(burrow), heading: 0 });
        return '';
      }),
    },
  } as unknown as Game & { night: { husks: FakeHusk[] } };
}
const standIn = aGame();
const huskPhase = () => huskWavePhase();
const WAVE_2_MINUS_SETTLE = CONFIG.WAVE_TIMES[1] - (SETTLE_MS + 1000) / 1000;
const JUMP_AT = JUMP_AMONG_MS / PHASE_MS;
/** A Husk gone as NightFlow.kill and remove take it: spliced out of the list, the ones after it shifting down. */
const kill = (game: { night: { husks: FakeHusk[] } }, id: number): void => void game.night.husks.splice(game.night.husks.findIndex((h) => h.id === id), 1);

test('maze-husks: set at wave 2 less the settle and a second; the six spawn on the window\'s first frame, once', async () => {
  const husks = PHASES.find((p) => p.name === 'maze-husks')!;
  await husks.set(standIn);
  expect(standIn.clock.jumpTo).toHaveBeenLastCalledWith({ day: 1, phase: 'night', t: CONFIG.WAVE_TIMES[1] - (SETTLE_MS + 1000) / 1000 });
  expect(WAVE_2_MINUS_SETTLE).toBe(72);
  expect(standIn.night.god).toBe(true);
  husks.each!(standIn, 0);
  husks.each!(standIn, 0.01);
  expect(standIn.night.debugSpawn).toHaveBeenCalledTimes(6);
});

test('maze-husks: the player stands beside the burrow nearest the north gate, facing it, so the six rise in view', async () => {
  const game = aGame();
  const husks = huskPhase();
  await husks.set(game);
  const walls = (t: number): ReturnType<typeof wallsAt> => wallsAt(game.world, { day: 1, phase: 'night', t }, game.run);
  const gate = cellCenter(cellIdx(MID, CONFIG.YARD_MIN - 1));
  const dist = (c: number): number => Math.hypot(cellCenter(c).x - gate.x, cellCenter(c).z - gate.z);
  const burrow = game.world.burrows.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  expect(cellXY(burrow)).toEqual([74, 49]); // BENCH_SEED's
  // on its north neighbour, an edge open at 72 s and still open once wave 2 has moved the walls at 75 s, looking at it
  const north = cellCenter(neighbor(burrow, 'N'));
  expect(canPass(walls(WAVE_2_MINUS_SETTLE), burrow, 'N')).toBe(true);
  expect(canPass(walls(CONFIG.WAVE_TIMES[1]), burrow, 'N')).toBe(true);
  expect(game.player).toEqual({ x: north.x, z: north.z, yaw: yawToward(north.x, north.z, cellCenter(burrow).x, cellCenter(burrow).z), pitch: 0 });
  expect(husks.note?.()).toBe('six=pending stand=through-wave-2 jump=pending');
  // debugSpawn brings each Husk out of the burrow nearest the player: that burrow, all six
  husks.each!(game, 0);
  expect(game.night.husks).toHaveLength(6);
  for (const h of game.night.husks) expect([h.x, h.z]).toEqual([cellCenter(burrow).x, cellCenter(burrow).z]);
});

test('huskStand: a neighbour open at 72 s and after wave 2; else one open at 72 s only, and says so; else the burrow\'s own cell', () => {
  const cell = cellIdx(MID, 20);
  const world = { burrows: [cell] } as unknown as Game['world'];
  const closed = (): Uint8Array => new Uint8Array(EDGE_COUNT).fill(1);
  const open = (w: Uint8Array, ...dirs: Dir[]): Uint8Array => {
    for (const d of dirs) w[edgeBetween(cell, neighbor(cell, d))] = 0;
    return w;
  };
  const here = cellCenter(cell);
  // N and E open at 72 s, only E once the wave has come: E, through the wave
  const both = huskStand(world, open(closed(), 'N', 'E'), open(closed(), 'E'));
  expect(both).toMatchObject({ how: 'through-wave-2', x: cellCenter(neighbor(cell, 'E')).x, z: cellCenter(neighbor(cell, 'E')).z });
  expect(both.yaw).toBe(yawToward(both.x, both.z, here.x, here.z));
  // open at 72 s, shut at 75 s: still stood beside it, and the line says the rise may be walled off
  const early = huskStand(world, open(closed(), 'W'), closed());
  expect(early).toMatchObject({ how: 'open-at-72s-only', x: cellCenter(neighbor(cell, 'W')).x, z: cellCenter(neighbor(cell, 'W')).z });
  // walled in at 72 s: its own cell, looking down its longest run (walled in on every side: north)
  expect(huskStand(world, closed(), open(closed(), 'N'))).toEqual({ how: 'burrow-cell', x: here.x, z: here.z, yaw: 0 });
});

test('maze-husks: a debug jump among the six, once, after the rise: onto the first of them, facing back the way it came', async () => {
  const game = aGame();
  const husks = huskPhase();
  await husks.set(game);
  game.night.husks.push({ id: 900, x: 1, z: 2, heading: 0 }); // one of the night's own, out before the six
  husks.each!(game, 0);
  const from = { x: game.player.x, z: game.player.z };
  expect(JUMP_AMONG_MS).toBe(5000);
  expect(JUMP_AT).toBeLessThan(1);
  const first = game.night.husks[1];
  first.x += 4; // the Husks move on, chasing
  husks.each!(game, (JUMP_AMONG_MS - 1) / PHASE_MS);
  expect([game.player.x, game.player.z]).toEqual([from.x, from.z]); // not yet
  husks.each!(game, JUMP_AT);
  expect([game.player.x, game.player.z]).toEqual([first.x, first.z]);
  expect(game.player.yaw).toBe(yawToward(first.x, first.z, from.x, from.z));
  expect(game.player.pitch).toBe(0);
  expect(husks.note?.()).toBe('six=6/6 stand=through-wave-2 jump=landed');
  const landed = { ...game.player };
  first.z += 3; // it moves on, the player does not jump again
  husks.each!(game, 0.9);
  expect(game.player).toEqual(landed);
  expect(game.night.debugSpawn).toHaveBeenCalledTimes(6);
});

test('maze-husks, run on its own after a full night: only 4 of the six fit the pool, and the jump goes to one of them, never a natural Husk', async () => {
  const game = aGame({ natural: 18, pool: 22 }); // a new game's night: 18 of the twenty out, a pool of 22 (HUSK_POOL)
  const husks = huskPhase();
  await husks.set(game);
  husks.each!(game, 0);
  expect(game.night.husks).toHaveLength(22);
  expect(husks.note?.()).toBe('six=4/6 stand=through-wave-2 jump=pending'); // a short spawn is reported, not hidden
  const burrow = cellCenter(game.world.burrows.find((b) => cellXY(b)[0] === 74 && cellXY(b)[1] === 49)!);
  game.night.husks[18].x += 4;
  game.night.husks[19].x += 7;
  husks.each!(game, JUMP_AT);
  expect([game.player.x, game.player.z]).toEqual([game.night.husks[18].x, burrow.z]); // the first of its own, not one of the natural at x 5000+
  expect(game.player.x).toBeLessThan(1000);
  expect(husks.note?.()).toBe('six=4/6 stand=through-wave-2 jump=landed');
});

test('maze-husks: a pool already full of the night\'s own, no Husk of its own, no jump at all', async () => {
  const game = aGame({ natural: 22, pool: 22 });
  const husks = huskPhase();
  await husks.set(game);
  husks.each!(game, 0);
  const stood = { ...game.player };
  husks.each!(game, JUMP_AT);
  expect(game.player).toEqual(stood); // never a far teleport to a natural Husk
  expect(husks.note?.()).toBe('six=0/6 stand=through-wave-2 jump=none');
});

test('maze-husks: Husks killed before the jump shift nothing: the six are kept by id, the jump goes to the first still out', async () => {
  const game = aGame({ natural: 3 });
  const husks = huskPhase();
  await husks.set(game);
  husks.each!(game, 0);
  const six = game.night.husks.slice(3);
  kill(game, 1); // one of the night's own, before them in the list: every index of the six shifts down by one
  husks.each!(game, 0.3);
  six[1].x += 2;
  kill(game, six[0].id); // and the first of the six itself falls
  husks.each!(game, JUMP_AT);
  expect([game.player.x, game.player.z]).toEqual([six[1].x, six[1].z]); // the next of the six alive, not whatever the old index now names
  expect(husks.note?.()).toContain('six=6/6');
  expect(husks.note?.()).toContain('jump=landed');
});

test('maze-husks: set clears what the last window did: the six spawn again, and the jump with them', async () => {
  const game = aGame();
  const husks = huskPhase();
  await husks.set(game);
  husks.each!(game, 0);
  husks.each!(game, 0.9);
  await husks.set(game);
  expect(husks.note?.()).toBe('six=pending stand=through-wave-2 jump=pending');
  husks.each!(game, 0);
  expect(game.night.debugSpawn).toHaveBeenCalledTimes(12);
  const before = { x: game.player.x, z: game.player.z };
  husks.each!(game, JUMP_AT);
  expect([game.player.x, game.player.z]).not.toEqual([before.x, before.z]);
});

/**
 * A game with a real NightFlow on BENCH_SEED's world (the pool and the spawn as the game has them) and a clock that holds
 * the time point `jumpTo` was given, with the bench's earlier scenes run behind it in PHASES' order, each as the game's
 * update would sync it: maze-nightfall (day 1's night spawns by its own rule, the 18 of a new game's people, and four of
 * the six debug spawns fit the pool of 22), then base-dusk and maze-run (dusk and day clear the herd: 0), then maze-husks
 * (day 1's night again, at 72 s: already spawned for, so only its six come out: 6). `upTo: 'nightfall'` stops after the
 * first, at 22. The flow is told who has come as Game tells it (huskIdsOut on a new game's people).
 */
function aNightGame(upTo: 'nightfall' | 'husks' = 'husks'): Game & { night: NightFlow; player: { x: number; z: number; yaw: number; pitch: number } } {
  const world = createWorld(BENCH_SEED);
  const run = { coreDoorOpen: false };
  const people = newPeople();
  const night = new NightFlow(world, new THREE.Group(), new THREE.Group(), run, CONFIG.HUSKS.lights, (d) => huskIdsOut(people, d));
  let tp: TimePoint = { day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 };
  const player = { x: 0, z: 6, yaw: 0, pitch: 0 };
  const game = { clock: { jumpTo: vi.fn((to: TimePoint) => void (tp = to)), timePoint: () => tp }, world, run, player, night } as unknown as Game & { night: NightFlow; player: typeof player };
  const scene = (to: TimePoint, spawns: number): void => {
    tp = to;
    night.sync(tp);
    for (let i = 0; i < spawns; i++) night.debugSpawn(player as PlayerState, tp);
  };
  scene({ day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 }, 6); // maze-nightfall
  if (upTo === 'nightfall') return game;
  scene({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 }, 0); // base-dusk
  scene({ day: 1, phase: 'day', t: CONFIG.DAY * 0.7 }, 0); // maze-run
  scene({ day: 1, phase: 'night', t: CONFIG.WAVE_TIMES[1] - (SETTLE_MS + 1000) / 1000 }, 6); // maze-husks
  return game;
}
/**
 * A frame source for a scene's waits: each call is one frame 16 ms on, and the game's update (night.sync) runs on it from
 * frame `updateFrom` (1: every frame), as Game does. `spawnedAt` is the time of the frame the night's own Husks (ids under
 * HUSK_COUNT) were first out (null until then) and `seen` the Husks out when the first frame was asked for.
 */
const framesOf = (game: Game, updateFrom = 1): { next: () => Promise<number>; elapsed: () => number; spawnedAt: () => number | null; seen: () => number | null } => {
  let now = 0, frame = 0, spawnedAt: number | null = null, seen: number | null = null;
  return {
    next: async () => {
      seen ??= game.night.husks.length;
      now += 16;
      if (++frame >= updateFrom) game.night.sync(game.clock.timePoint());
      if (spawnedAt === null && game.night.husks.some((h) => h.id < HUSK_COUNT)) spawnedAt = now;
      return now;
    },
    elapsed: () => now,
    spawnedAt: () => spawnedAt,
    seen: () => seen,
  };
};

test('the night\'s own spawn is once a day: day 1 is spawned by maze-nightfall, so a day-1 jump brings none, and a day-2 night brings all of them, spread', () => {
  const game = aNightGame('nightfall');
  expect(game.world.burrows).toHaveLength(90); // the world keeps its burrows; the Husks rise from their homes among them
  expect(HUSK_POOL).toBe(22);
  expect(game.night.husks).toHaveLength(22); // maze-nightfall's state: the 18 of day 1's night and four of the six debug spawns, in a pool of 22
  game.night.sync({ day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 });
  expect(game.night.husks).toHaveLength(22); // day 1 has spawned: a jump back to it brings nothing
  game.night.sync({ day: 2, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 });
  expect(game.night.husks).toHaveLength(18); // spawnNight clears the figures out and stands each on its home
  expect(new Set(game.night.husks.map((h) => `${h.x},${h.z}`)).size).toBe(18); // each on its own burrow, not at one
});

test('the bench reaches maze-night-own with six Husks out: maze-nightfall\'s 22, then dusk and day clear them, then maze-husks\'s six', () => {
  const game = aNightGame();
  expect(game.night.husks).toHaveLength(6);
  expect(new Set(game.night.husks.map((h) => `${h.x},${h.z}`)).size).toBe(1); // all six out of the one burrow nearest the player
});

test('maze-night-own: the night\'s own spawn of a day not yet spawned (day 2), 18 Husks spread across their homes, then the rise and a half second', async () => {
  const game = aNightGame();
  const phase = PHASES.find((p) => p.name === 'maze-night-own')!;
  expect(phase.timedOnly).not.toBe(true);
  expect(phase.markMs).toBeUndefined();
  const spy = vi.spyOn(game.night, 'debugSpawn');
  const frames = framesOf(game, 5); // the game's update reaches the sync on the 5th frame
  await mazeNightOwnPhase(frames.next).set(game);
  expect(game.clock.jumpTo).toHaveBeenLastCalledWith({ day: 2, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 });
  expect(game.night.god).toBe(true);
  expect(spy).not.toHaveBeenCalled(); // never debug spawns at one burrow: the night's own spawn did it
  expect(game.night.husks).toHaveLength(18);
  expect(new Set(game.night.husks.map((h) => `${h.x},${h.z}`)).size).toBe(18);
  expect(frames.seen()).toBe(6); // it began with maze-husks's six out, and waited for the spawn
  expect(frames.spawnedAt()).toBe(5 * 16); // which came on the 5th frame
  // the rise and the half second are timed from after the spawn, not from the scene's first frame
  expect(frames.elapsed() - frames.spawnedAt()!).toBeGreaterThanOrEqual(CONFIG.HUSK.emerge * 1000 + 500);
  expect(frames.elapsed() - frames.spawnedAt()!).toBeLessThan(CONFIG.HUSK.emerge * 1000 + 500 + 200); // and no more than a few frames beyond it
});

test('maze-night-own: stands where maze-husks does, beside the burrow nearest the north gate, and says how many came out', async () => {
  const game = aNightGame();
  const night90 = mazeNightOwnPhase(framesOf(game).next);
  expect(night90.note?.()).toBe('husks=pending');
  await night90.set(game);
  const gate = cellCenter(cellIdx(MID, CONFIG.YARD_MIN - 1));
  const dist = (c: number): number => Math.hypot(cellCenter(c).x - gate.x, cellCenter(c).z - gate.z);
  const burrow = game.world.burrows.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  const here = Math.hypot(game.player.x - cellCenter(burrow).x, game.player.z - cellCenter(burrow).z);
  expect(here).toBeLessThanOrEqual(CONFIG.CELL); // on the burrow's cell or its neighbour
  expect(game.player.pitch).toBe(0);
  expect(night90.note?.()).toBe('husks=18/20');
});

test('maze-night-own: a night whose spawn did not come reports what it has, and never makes up the count with debug spawns', async () => {
  const game = aNightGame();
  let now = 0;
  const spy = vi.spyOn(game.night, 'debugSpawn');
  const phase = mazeNightOwnPhase(async () => (now += 16)); // frames pass, but the game's update (night.sync) does not run
  await phase.set(game);
  expect(spy).not.toHaveBeenCalled();
  expect(game.night.husks).toHaveLength(6); // maze-husks's six, still out: the count is what it is
  expect(phase.note?.()).toBe('husks=6/20'); // and the line says so, for a reader to see it is not the night's own
});

test('splitMark: the frame the game draws the mark in on its own, the worst of the rest beside it', () => {
  // starts 0, 17, 34, 51, 68: `each` jumps in callback 3 (51), the game draws it in callback 4
  expect(splitMark([17, 17, 17, 17, 61], 51)).toEqual({ markMs: 61, worstOtherMs: 17 });
});

test('splitMark: a mark on a callback\'s start is that callback\'s, drawn in the next; the first callback makes none; none drawn in the window is none', () => {
  expect(splitMark([10, 10, 10, 80, 30], 20)).toEqual({ markMs: 80, worstOtherMs: 30 }); // starts: 0, 10, 20, 30: made in 2, drawn in 3
  expect(splitMark([10, 10, 10, 80, 30], 20.5)).toEqual({ markMs: 30, worstOtherMs: 80 }); // made in 3 (30), drawn in 4
  expect(splitMark([10, 10, 80, 10], 0)).toEqual({ markMs: 80, worstOtherMs: 10 }); // callback 0 only starts the clock: made in 1, drawn in 2
  expect(splitMark([10, 10, 80, 10], -5)).toEqual({ markMs: 80, worstOtherMs: 10 });
  expect(splitMark([10, 10, 10], 20)).toEqual({ markMs: null, worstOtherMs: 10 }); // made in the last, drawn after the window
  expect(splitMark([10], 0)).toEqual({ markMs: null, worstOtherMs: 10 });
  expect(splitMark([10, 10], 500)).toEqual({ markMs: null, worstOtherMs: 10 }); // no frame after the mark: no mark, not a free one of 0
  expect(splitMark([], 5)).toEqual({ markMs: null, worstOtherMs: 0 });
});

test('splitMark: maze-run\'s jump frame is the one the game first draws the landing in, the callback after the one whose `each` jumped', () => {
  // In every animation frame the game's callback runs before the bench's (next test), so what `each` writes in callback k
  // is updated and drawn, the near detail's refill and its uploads with it, in callback k + 1: interval k + 1 carries it.
  // collect's frames, stood in for: interval k is callback k's cost, and the game's draw costs `refill` once it sees the landing.
  const player = { x: 0, z: 0, yaw: 0, pitch: 0 };
  const game = { clock: { jumpTo: () => undefined }, world: createWorld(BENCH_SEED), run: { coreDoorOpen: false }, player } as unknown as Game;
  const phase = mazeRunPhase();
  void phase.set(game);
  const frame = 10, refill = 80, intervals: number[] = [];
  let drawnX = player.x, drawnZ = player.z;
  for (let k = 0, t = 0; t < PHASE_MS; k++) {
    const landed = Math.hypot(player.x - drawnX, player.z - drawnZ) > RUN_JUMP / 2; // the game's callback k, first
    drawnX = player.x;
    drawnZ = player.z;
    if (k > 0) phase.each?.(game, t / PHASE_MS); // then the bench's (collect's first callback only starts the clock)
    const cost = landed ? refill : frame;
    intervals.push(cost);
    t += cost;
  }
  expect(intervals.filter((v) => v === refill)).toHaveLength(1); // the landing is drawn once, inside the window
  expect(splitMark(intervals, phase.markMs!())).toEqual({ markMs: refill, worstOtherMs: frame });
});

test('the order splitMark leans on: the run\'s frame is asked for before the bench\'s first, and asks again inside its own callback', () => {
  const page = pageBody('runBenchPage');
  expect(page.indexOf('startRun(bench.BENCH_SLOT')).toBeGreaterThan(-1);
  expect(page.indexOf('startRun(bench.BENCH_SLOT')).toBeLessThan(page.indexOf('bench.runBench('));
  const main = source('main.ts');
  expect(main.slice(main.indexOf('function startRun('), main.indexOf('function buildRun('))).toContain('run.start();');
  const game = source('game/Game.ts');
  const frame = game.slice(game.indexOf('private readonly frame = (now: number): void => {'), game.indexOf('this.update(dt, paused);'));
  expect(frame).toContain('this.raf = requestAnimationFrame(this.frame);'); // before its update and draw, inside its callback
});

test('maze-run marks its jump: markMs is the sprint\'s length in the window', () => {
  const run = PHASES.find((p) => p.name === 'maze-run')!;
  run.set(standIn);
  expect(run.markMs?.()).toBeCloseTo((SPRINT_CELLS * CONFIG.CELL) / CONFIG.PLAYER.sprint * 1000, 6); // a full three-cell sprint on BENCH_SEED
  expect(PHASES.filter((p) => p.markMs !== undefined).map((p) => p.name)).toEqual(['maze-run']); // its one by-design event
});

const aPhase = (name: string): PhaseReport => ({ name, frames: 480, avgMs: 16.7, p95Ms: 18.2, worstMs: 24.9 });
const aCheck: PhaseCheck = {
  drawn: 480, megapixels: 2.87, husks: 0, calls: { avg: 141.3, max: 190 }, triangles: { avg: 1_690_000, max: 1_700_000 }, packed: { avg: 41.5, max: 44 }, shadows: 'low', pixelBudget: 2, fpsLimit: 0, dynamicRes: false, grass: 'short',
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
    'low     base-noon           480    16.70    18.20    24.90    59.9   drawn 480, 2.87 MP, 0 husks, calls 141.3 avg 190 max, tris 1690000 avg 1700000 max, packed 41.5 avg 44 max | budget 2 MP, shadows low, grass short, limit 0, dynres false',
    'low     maze-run            480    16.70    18.20    21.00    59.9   drawn 480, 2.87 MP, 0 husks, calls 141.3 avg 190 max, tris 1690000 avg 1700000 max, packed 41.5 avg 44 max | budget 2 MP, shadows low, grass short, limit 0, dynres false',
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

test('benchLines: each scene\'s row carries its triangles and its packed figures', () => {
  const lines = benchLines({ ...aReport, phases: [aPhase('maze-night-own')], checks: [{ ...aCheck, husks: 90, calls: { avg: 121, max: 125 }, triangles: { avg: 1_690_000, max: 1_700_000 }, packed: { avg: 41.5, max: 44 } }] });
  expect(lines.at(-1)).toContain('90 husks');
  expect(lines.at(-1)).toContain('tris 1690000 avg 1700000 max');
  expect(lines.at(-1)).toContain('packed 41.5 avg 44 max');
});

/** A page's document as showResult uses it: the elements it made, and what was appended to the body. */
function aPage(): { doc: Pick<Document, 'createElement' | 'body'>; made: { tagName: string; id: string; textContent: string; style: { cssText: string } }[]; appended: unknown[] } {
  const made: { tagName: string; id: string; textContent: string; style: { cssText: string } }[] = [], appended: unknown[] = [];
  const doc = {
    createElement: (tagName: string) => {
      const el = { tagName: tagName.toUpperCase(), id: '', textContent: '', style: { cssText: '' } };
      made.push(el);
      return el;
    },
    body: { append: (...nodes: unknown[]) => appended.push(...nodes) },
  } as unknown as Pick<Document, 'createElement' | 'body'>;
  return { doc, made, appended };
}

test('showResult: the rows go into one <pre> on the page, as text, for a device run read without DevTools', () => {
  const { doc, made, appended } = aPage();
  const lines = benchLines({ ...aReport, phases: [aPhase('base-noon'), aPhase('maze-night-own')], checks: [aCheck, { ...aCheck, husks: 90 }] });
  showResult(doc, lines);
  expect(made).toHaveLength(1);
  expect(made[0].tagName).toBe('PRE');
  expect(made[0].id).toBe('bench-result');
  expect(made[0].textContent).toBe(lines.join('\n')); // exactly the rows: the start row, the header, a row a scene, and nothing of the run's own
  expect(made[0].style.cssText).toContain('position:fixed'); // over the canvas, to be read and photographed
  expect(appended).toEqual([made[0]]);
});

test('benchLines (I1): a void scene says VOID and why on its own row, after its fps, and a verdict line goes on a row under it, page and all', () => {
  const story = { ...aPhase('story'), line: 'films trailer=end,575f,21.30ms coreDoor=unstarted,0f,0.00ms', voided: 'coreDoor unstarted' };
  const lines = benchLines({ ...aReport, phases: [aPhase('maze-night-own'), story], checks: [aCheck, aCheck] });
  expect(lines).toHaveLength(5);
  expect(lines[2]).not.toContain('VOID');
  expect(lines[3]).toMatch(/^low {5}story {12}/);
  expect(lines[3]).toContain('    59.9   VOID (coreDoor unstarted)   drawn 480, ');
  expect(lines[4]).toBe('low     story films trailer=end,575f,21.30ms coreDoor=unstarted,0f,0.00ms');
  const { doc, made } = aPage();
  showResult(doc, lines);
  expect(made[0].textContent).toContain('VOID (coreDoor unstarted)'); // on the device's screen too
  // runBench puts the scene's verdict on its report, before the rows are made
  const bench = source('dev/bench.ts').slice(source('dev/bench.ts').indexOf('export async function runBench('));
  expect(bench.indexOf('const verdict = phase.verdict?.();')).toBeGreaterThan(-1);
  expect(bench.indexOf('const verdict = phase.verdict?.();')).toBeLessThan(bench.indexOf('const lines = benchLines(report);'));
});

test('the page writes its result once, at the run\'s end after the BENCH line, never per frame, and reads no save', () => {
  const run = source('dev/bench.ts');
  const body = run.slice(run.indexOf('export async function runBench('));
  expect(body.match(/showResult\(/g)).toHaveLength(1);
  expect(body.indexOf('showResult(document, lines)')).toBeGreaterThan(body.indexOf('console.log(`BENCH ${'));
  expect(body.indexOf('showResult(document, lines)')).toBeGreaterThan(body.lastIndexOf('await collect(')); // after the last scene's window
  const shown = run.slice(run.indexOf('export function showResult('), run.indexOf('export interface BenchOptions'));
  expect(shown).toContain('.textContent ='); // text, never markup
  expect(shown).not.toMatch(/innerHTML|localStorage|kv\b|slot|save/i); // nothing of the player's: the rows are the run's numbers only
});

test('the BENCH line carries the rows (`lines`) for bench.sh to print, which formats none itself', () => {
  const run = source('dev/bench.ts');
  expect(run).toContain('const lines = benchLines(report);'); // built once, for the log and the page
  expect(run).toContain('JSON.stringify({ ...report, lines })');
  const sh = readFileSync(new URL('../../scripts/bench.sh', import.meta.url), 'utf8');
  expect(sh).toContain('r.lines');
  expect(sh).not.toContain('padStart');
});

// --- The redesign's sights: maze-glow, burrow, exit-stand ---------------------------------------------------------------

test("glowNight: the first night the seed's roots glow, as core/glow has it; the bench's seed glows first on day 5, from 18 s", () => {
  const glow = glowNight(BENCH_SEED);
  expect(glow).toEqual({ day: 5, start: 18 });
  for (let day = 1; day < glow!.day; day++) expect(glowStart(BENCH_SEED, day), `day ${day}`).toBeNull();
  expect(glowStart(BENCH_SEED, glow!.day)).toBe(glow!.start);
  expect(glowLevel(BENCH_SEED, { day: glow!.day, phase: 'night', t: glow!.start + GLOW.fadeIn })).toBe(1);
  expect(glowNight(BENCH_SEED, glow!.day - 1)).toBeNull(); // none in the days it was given: never a made-up one
  expect(GLOW_DAYS).toBeGreaterThanOrEqual(glow!.day);
});

/** aNightGame with a clock that runs: each frame is 16 ms of the night, and the game's update (night.sync) runs on it. */
const runningFrames = (game: Game): { next: () => Promise<number>; elapsed: () => number } => {
  let now = 0;
  return {
    next: async () => {
      now += 16;
      const tp = game.clock.timePoint();
      game.clock.jumpTo({ ...tp, t: tp.t + 0.016 });
      game.night.sync(game.clock.timePoint());
      return now;
    },
    elapsed: () => now,
  };
};

test("maze-glow: maze-night-own's night on the glow's day, the night's own Husks out, the clock left so the glow starts GLOW_IN_MS into the timed window", async () => {
  const game = Object.assign(aNightGame(), { seed: BENCH_SEED });
  const jumps = vi.mocked(game.clock.jumpTo);
  jumps.mockClear();
  const spy = vi.spyOn(game.night, 'debugSpawn');
  const frames = runningFrames(game);
  const phase = mazeGlowPhase(frames.next);
  expect(phase.name).toBe('maze-glow');
  expect(phase.timedOnly).not.toBe(true);
  expect(phase.markMs).toBeUndefined(); // the glow's first frame is never a by-design one
  expect(phase.note?.()).toBe('husks=pending glow=none');
  await phase.set(game);
  const lead = (SETTLE_MS + GLOW_IN_MS) / 1000;
  // it jumps to the glow's day, the rise's two seconds before the settle
  expect(jumps.mock.calls[0][0]).toEqual({ day: 5, phase: 'night', t: 18 - lead - CONFIG.HUSK.emerge });
  expect(jumps.mock.calls[0][0].t).toBeGreaterThanOrEqual(CONFIG.NIGHTS.riseAt); // late enough for the night's own to rise
  expect(game.night.god).toBe(true);
  expect(spy).not.toHaveBeenCalled();
  expect(game.night.husks).toHaveLength(18); // the night's own, on their homes
  expect(new Set(game.night.husks.map((h) => `${h.x},${h.z}`)).size).toBe(18);
  // the clock is left `lead` s short of the glow, to a frame: the settle ends GLOW_IN_MS before it starts
  const left = 18 - game.clock.timePoint().t;
  expect(left).toBeLessThanOrEqual(lead);
  expect(left).toBeGreaterThan(lead - 0.05);
  expect(glowLevel(BENCH_SEED, { ...game.clock.timePoint(), t: game.clock.timePoint().t + SETTLE_MS / 1000 })).toBe(0); // dark as the window opens
  expect(glowLevel(BENCH_SEED, { ...game.clock.timePoint(), t: game.clock.timePoint().t + (SETTLE_MS + PHASE_MS) / 1000 })).toBe(1); // full at its end
  expect(frames.elapsed()).toBeGreaterThanOrEqual(CONFIG.HUSK.emerge * 1000 - 50); // they have stood by then
  // from maze-husks' stand, as maze-night-own
  const gate = cellCenter(cellIdx(MID, CONFIG.YARD_MIN - 1));
  const far = (c: number): number => Math.hypot(cellCenter(c).x - gate.x, cellCenter(c).z - gate.z);
  const burrow = game.world.burrows.reduce((a, b) => (far(b) < far(a) ? b : a));
  expect(Math.hypot(game.player.x - cellCenter(burrow).x, game.player.z - cellCenter(burrow).z)).toBeLessThanOrEqual(CONFIG.CELL);
  expect(phase.note?.()).toBe('husks=18/20 glow=day5@18s');
  expect(phase.verdict?.()).toEqual({ line: "the glow of day 5's night, from 1000 ms into the window; Husks out 18/20", voided: null });
});

test('maze-glow: a clock that does not run is not waited on for ever, and the row says what it has', async () => {
  const game = Object.assign(aNightGame(), { seed: BENCH_SEED });
  let now = 0, calls = 0;
  const phase = mazeGlowPhase(async () => (calls++, (now += 16))); // frames pass, but neither the clock nor the game's update runs
  await phase.set(game);
  expect(calls).toBeLessThan(400); // no longer than the clock would have taken
  expect(phase.note?.()).toBe('husks=0/20 glow=day5@18s'); // maze-husks' six debug Husks are not the night's own
});

/**
 * A stand-in run for the way down: the story's flags, a player, and a step that hears the `goDown` use as the burrow's
 * beat does (at the mouth, with Pell's memory, the way down places the player at burrowStart). `seen` is what the step saw.
 */
function aBurrowGame(takes = true): { game: Game; next: () => Promise<number>; flags: Record<string, number>; seen: { flags?: Record<string, number>; at?: { x: number; z: number }; book?: string | null; uses: unknown[] }; frames: () => number } {
  const world = createWorld(BENCH_SEED);
  const flags: Record<string, number> = { 'm.trailer': 1, 'm.night1': 1 };
  const player = { x: 0, z: 6, yaw: 0, pitch: 0 };
  const seen: { flags?: Record<string, number>; at?: { x: number; z: number }; book?: string | null; uses: unknown[] } = { uses: [] };
  let pending = false, now = 0, frames = 0;
  let tp: TimePoint = { day: 3, phase: 'day', t: 10 };
  const game = {
    world, player, people: { story: { flags } }, night: { lanternOn: false },
    clock: { jumpTo: vi.fn((to: TimePoint) => void (tp = to)), timePoint: () => tp },
    storySystem: { use: (t: unknown) => (seen.uses.push(t), (pending = true)) },
  } as unknown as Game;
  const next = async (): Promise<number> => {
    frames++;
    if (pending) {
      pending = false;
      seen.flags = { ...flags };
      seen.at = { x: player.x, z: player.z };
      seen.book = (globalThis as { localStorage?: { getItem(k: string): string | null } }).localStorage?.getItem(ENDINGS_KEY) ?? null;
      const mouth = mouthAt(world);
      if (takes && Object.hasOwn(flags, 'm.mempell') && Math.hypot(player.x - mouth.x, player.z - mouth.z) <= DOWN_REACH) Object.assign(player, burrowStart());
    }
    return (now += 16);
  };
  return { game, next, flags, seen, frames: () => frames };
}
/** A storage of one map, for the book the way down writes and puts back. */
const aStore = (from: Record<string, string> = {}): { kv: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>; all: Map<string, string> } => {
  const all = new Map(Object.entries(from));
  return { kv: { getItem: (k) => all.get(k) ?? null, setItem: (k, v) => void all.set(k, v), removeItem: (k) => void all.delete(k) }, all };
};

test("goBelow: stood at the mouth with what opens it, the beat's own use, and once below the flags and the stored book are as they were", async () => {
  const store = aStore();
  vi.stubGlobal('localStorage', store.kv);
  const { game, next, flags, seen } = aBurrowGame();
  await goBelow(game, next);
  expect(seen.uses).toEqual([{ kind: 'story', use: 'goDown', prompt: '', verb: '' }]);
  expect(seen.at).toEqual({ x: mouthAt(game.world).x, z: mouthAt(game.world).z }); // the use is made at the mouth
  expect(seen.flags).toEqual({ 'm.trailer': 1, 'm.night1': 1, 'm.mempell': 3, 'pell.way': 3 }); // Pell remembers, her way already told (no toast)
  expect(JSON.parse(seen.book!)).toEqual({ 13: { firstDay: 1, times: 1 } }); // ending 13 in the browser's book as the step reads it
  expect(isBelow(game.player.x, game.player.z)).toBe(true);
  expect({ x: game.player.x, z: game.player.z }).toEqual({ x: burrowStart().x, z: burrowStart().z });
  expect(flags).toEqual({ 'm.trailer': 1, 'm.night1': 1 }); // put back
  expect(store.all.has(ENDINGS_KEY)).toBe(false); // and the stored book with them: there was none
});

test('goBelow: a book and flags already there are left as they were; with no storage it still makes the use', async () => {
  const had = JSON.stringify({ 2: { firstDay: 4, times: 2 } });
  const store = aStore({ [ENDINGS_KEY]: had });
  vi.stubGlobal('localStorage', store.kv);
  const a = aBurrowGame();
  Object.assign(a.flags, { 'm.mempell': 2 });
  await goBelow(a.game, a.next);
  expect(JSON.parse(a.seen.book!)).toEqual({ 2: { firstDay: 4, times: 2 }, 13: { firstDay: 1, times: 1 } }); // merged, never wiped
  expect(store.all.get(ENDINGS_KEY)).toBe(had);
  expect(a.flags).toEqual({ 'm.trailer': 1, 'm.night1': 1, 'm.mempell': 2 }); // her memory's own day kept, the way's flag gone again
  expect(a.seen.flags!['m.mempell']).toBe(2);
  vi.stubGlobal('localStorage', undefined);
  const b = aBurrowGame();
  await goBelow(b.game, b.next);
  expect(b.seen.uses).toHaveLength(1);
  expect(isBelow(b.game.player.x, b.game.player.z)).toBe(true);
});

test("goBelow: the page is told its stored book changed, as another tab's write would tell it, before the use is made (GM-4)", async () => {
  // A run reads the endings book from the session's memory, never from storage in a step (GM-4, game/endingsSession):
  // what is written to storage reaches it only by the window's `storage` event. Without it ending 13 is never in the
  // step's book, and the way down is not taken.
  const store = aStore();
  vi.stubGlobal('localStorage', store.kv);
  const heard: { type: string; key: string | null; book: string | null; uses: number }[] = [];
  const { game, next, seen } = aBurrowGame();
  class FakeStorageEvent { constructor(readonly type: string, readonly init: { key: string | null }) {} }
  vi.stubGlobal('StorageEvent', FakeStorageEvent);
  vi.stubGlobal('dispatchEvent', (e: FakeStorageEvent) => (heard.push({ type: e.type, key: e.init.key, book: store.all.get(ENDINGS_KEY) ?? null, uses: seen.uses.length }), true));
  try {
    await goBelow(game, next);
  } finally {
    vi.stubGlobal('StorageEvent', undefined);
    vi.stubGlobal('dispatchEvent', undefined);
  }
  expect(heard).toHaveLength(1);
  expect(heard[0]).toMatchObject({ type: 'storage', key: ENDINGS_KEY, uses: 0 });
  expect(JSON.parse(heard[0].book!)).toEqual({ 13: { firstDay: 1, times: 1 } }); // the book is in storage when the page reads it
});

test('goBelow: a way down not taken throws after DOWN_FRAMES frames, the flags and the stored book put back all the same', async () => {
  const store = aStore();
  vi.stubGlobal('localStorage', store.kv);
  const { game, next, flags, frames } = aBurrowGame(false);
  await expect(goBelow(game, next)).rejects.toThrow('the way down into the roots was not taken');
  expect(frames()).toBe(1 + DOWN_FRAMES);
  expect(flags).toEqual({ 'm.trailer': 1, 'm.night1': 1 });
  expect(store.all.has(ENDINGS_KEY)).toBe(false);
  expect(isBelow(game.player.x, game.player.z)).toBe(false);
});

test("goBelow tells the running session of the book it writes: a session that reads its book from memory (GM-4) takes the way down", async () => {
  // The page as main.ts sets it up: the session's book loaded once from storage, answering from memory in play, and
  // refreshed when the window hears a `storage` event (game/endingsSession followStorage). A write this page makes
  // itself raises none, so the dev page has to say so, or the beat never sees ending 13 and the way down is not taken:
  // every below-roots view of dev/shots was skipped, and the bench's burrow scene with them.
  const store = aStore();
  vi.stubGlobal('localStorage', store.kv);
  const page = new EventTarget();
  vi.stubGlobal('dispatchEvent', (e: Event) => page.dispatchEvent(e));
  const book = sessionBook(store.kv);
  let heard = 0;
  followStorage(book, { addEventListener: (type, fn) => page.addEventListener(type, (e) => (heard++, fn(e as unknown as { key: string | null }))) });
  expect(book.get()).toEqual({});
  const { game, next, flags, seen } = aBurrowGame();
  // The step takes the way down only on the session's own book, as the story's context reads it (main.ts `book.get()`).
  const step = async (): Promise<number> => {
    const before = { x: game.player.x, z: game.player.z };
    const t = await next();
    if (isBelow(game.player.x, game.player.z) && !(13 in book.get())) Object.assign(game.player, before);
    return t;
  };
  await goBelow(game, step);
  expect(heard).toBe(1);
  expect(book.get()).toEqual({ 13: { firstDay: 1, times: 1 } });
  expect(isBelow(game.player.x, game.player.z)).toBe(true);
  expect(seen.uses).toHaveLength(1);
  // Storage and the flags are put back as before; the session keeps what it heard (it forgets nothing).
  expect(flags).toEqual({ 'm.trailer': 1, 'm.night1': 1 });
  expect(store.all.has(ENDINGS_KEY)).toBe(false);
  expect(13 in book.get()).toBe(true);
  // Where the page has no events (Node, with no window), the way down is made all the same.
  vi.stubGlobal('dispatchEvent', undefined);
  const plain = aBurrowGame();
  await goBelow(plain.game, plain.next);
  expect(isBelow(plain.game.player.x, plain.game.player.z)).toBe(true);
});

test("burrow: below at noon, the lantern lit, at the heart's stand out of every sleeper's reach, a full turn; a way down not taken is VOID", async () => {
  const stand = heartStand(), heart = heartSpot();
  expect(stand).toEqual({ x: heart.x, z: heart.z + HEART_BACK, yaw: 0 }); // before it on the way in: the heart faces north
  expect(isBelow(stand.x, stand.z)).toBe(true);
  const reach = stirRadius({ x: stand.x, z: stand.z, crouched: false, sprinting: false, lantern: true });
  for (const s of sleeperSpots()) expect(Math.hypot(s.x - stand.x, s.z - stand.z)).toBeGreaterThan(reach); // no sleeper wakes under the scene (ending 10)
  const { game, next } = aBurrowGame();
  const phase = burrowPhase(next);
  expect(phase.name).toBe('burrow');
  expect(phase.note?.()).toBe('below=pending');
  await phase.set(game);
  expect(game.clock.jumpTo).toHaveBeenCalledWith({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
  expect(game.player).toMatchObject({ ...stand, pitch: 0 });
  expect(game.night.lanternOn).toBe(true);
  expect(phase.note?.()).toBe('below=yes');
  expect(phase.verdict?.()).toEqual({ line: 'below the roots at noon, the lantern lit, 3 m before the heart: a full turn', voided: null });
  phase.each!(game, 0.5);
  expect(game.player.yaw).toBeCloseTo(Math.PI, 9);
  phase.each!(game, 1);
  expect(game.player.yaw).toBeCloseTo(2 * Math.PI, 9);
  // not taken: the row is void, and says why
  const not = aBurrowGame(false), failed = burrowPhase(not.next);
  await failed.set(not.game);
  expect(not.game.night.lanternOn).toBe(false);
  expect(failed.verdict?.().voided).toBe('not below the roots: the way down into the roots was not taken');
});

test("exit-stand: the night's Husks cleared, the twenty stood on their arcs beyond the door, the player in the doorway, the look swinging across them", async () => {
  const door = { setOpen: vi.fn() };
  const stage = vi.fn();
  const game = Object.assign(aNightGame(), { seed: BENCH_SEED, peopleSystem: { stage }, view: { scene: { getObjectByName: (name: string) => (name === 'exit' ? door : undefined) } } }) as unknown as ReturnType<typeof aNightGame>;
  expect(game.night.husks).toHaveLength(6); // maze-husks' six, as a film that failed might leave Husks out
  const phase = exitStandPhase(framesOf(game).next);
  expect(phase.name).toBe('exit-stand');
  expect(phase.note?.()).toBe('standing=pending walking=0');
  await phase.set(game);
  const layout = standLayout(game.world.exit, BENCH_SEED, ALL_HUSKS, MEMORY_PEOPLE);
  expect(layout.husks).toEqual(standLayout(game.world.exit, BENCH_SEED, ALL_HUSKS, []).husks); // the same twenty places, whoever stands behind you
  expect(game.clock.jumpTo).toHaveBeenLastCalledWith({ day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 });
  expect(door.setOpen).toHaveBeenCalledWith(1);
  expect(game.night.husks).toHaveLength(0);
  expect(game.night.standingCount).toBe(20);
  expect(game.player).toMatchObject({ x: layout.you.x, z: layout.you.z, yaw: layout.you.yaw, pitch: 0 });
  expect(phase.note?.()).toBe('standing=20/20 walking=19');
  expect(phase.verdict?.()).toEqual({ line: `the twenty stood beyond the open door, in the ending's light; ${STAND_CROWD}`, voided: null });
  // the look: out along the door's axis, to STAND_LOOK either side and back, which takes in both arcs' ends
  phase.each!(game, 0);
  expect(game.player.yaw).toBeCloseTo(layout.you.yaw, 9);
  phase.each!(game, 0.25);
  expect(game.player.yaw).toBeCloseTo(layout.you.yaw + STAND_LOOK, 9);
  phase.each!(game, 0.75);
  expect(game.player.yaw).toBeCloseTo(layout.you.yaw - STAND_LOOK, 9);
  expect(STAND_LOOK).toBeGreaterThanOrEqual(STAND.step * 5); // the back arc's last Husk, 5 steps off the axis
  // every one of the twenty is out past the door's line, on the landing
  const exit = exitSites(game.world.exit).exit!, out = { x: Math.sin(exit.yaw), z: -Math.cos(exit.yaw) };
  for (const h of layout.husks) {
    const along = (h.x - exit.x) * out.x + (h.z - exit.z) * out.z;
    expect(along).toBeGreaterThan(0);
    expect(along).toBeLessThan(STAND.landing);
  }
});

test('exit-stand: everyone with a memory walks out on their own way, staged once as a scene stages its actors, their poses written each frame and never remade', async () => {
  const stage = vi.fn();
  const game = Object.assign(aNightGame(), { seed: BENCH_SEED, peopleSystem: { stage }, view: { scene: { getObjectByName: () => undefined } } }) as unknown as ReturnType<typeof aNightGame>;
  const phase = exitStandPhase(framesOf(game).next);
  await phase.set(game);
  expect(stage).toHaveBeenCalledTimes(1);
  const [layer, poses] = stage.mock.calls[0] as [string, { id: string; x: number; z: number; yaw: number; motion: string }[]];
  expect(layer).toBe('scene');
  expect(poses.map((q) => q.id)).toEqual([...MEMORY_PEOPLE]); // the nineteen, in the block's order
  expect(poses.every((q) => q.motion === 'walk')).toBe(true);
  expect(CROWD_SPEED).toBe(ACTOR_SPEED);
  const layout = standLayout(game.world.exit, BENCH_SEED, ALL_HUSKS, MEMORY_PEOPLE);
  const wayOf = (k: number): number[] => walkOutRoute(game.world.exit, layout.people[k]).flatMap((q) => [q.x, q.z]);
  const at = (k: number, d: number): { x: number; z: number; yaw: number } => alongWay(wayOf(k), d, { x: 0, z: 0, yaw: 0 });
  // as the window opens: the last of the block still in their place, each one before them CROWD_GAP m further on their own way
  const last = poses.length - 1;
  expect({ x: poses[last].x, z: poses[last].z }).toEqual({ x: layout.people[last].x, z: layout.people[last].z });
  for (const [k, q] of poses.entries()) expect({ x: q.x, z: q.z, yaw: q.yaw }, q.id).toEqual(at(k, (last - k) * CROWD_GAP));
  // nobody inside anybody: every two of them are at least half a metre apart
  const apart = (): number => Math.min(...poses.flatMap((a, i) => poses.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z))));
  expect(apart()).toBeGreaterThan(0.5);
  // each frame the same poses are written in place: PHASE_MS of walking across the window, at a walk
  const before = [...poses], moved = poses.map((q) => ({ x: q.x, z: q.z }));
  phase.each!(game, 1);
  expect(stage).toHaveBeenCalledTimes(1); // never staged again
  for (const [k, q] of poses.entries()) {
    expect(q).toBe(before[k]);
    expect({ x: q.x, z: q.z, yaw: q.yaw }, q.id).toEqual(at(k, (last - k) * CROWD_GAP + (PHASE_MS * CROWD_SPEED) / 1000));
  }
  expect(poses.filter((q, k) => Math.hypot(q.x - moved[k].x, q.z - moved[k].z) > 1).length).toBe(poses.length); // all of them walked
  expect(apart()).toBeGreaterThan(0.5);
  // and they are out past the door by then, on the grass: at least half of them beyond its line
  const exit = exitSites(game.world.exit).exit!, out = { x: Math.sin(exit.yaw), z: -Math.cos(exit.yaw) };
  expect(poses.filter((q) => (q.x - exit.x) * out.x + (q.z - exit.z) * out.z > 0).length).toBeGreaterThan(poses.length / 2);
});

test('exit-stand: figures the pool has not back yet (a film let them go, and they are still sinking) stand as soon as it has, asked again each frame', async () => {
  const game = Object.assign(aNightGame(), { seed: BENCH_SEED, peopleSystem: { stage: vi.fn() }, view: { scene: { getObjectByName: () => undefined } } }) as unknown as ReturnType<typeof aNightGame>;
  const real = game.night.standAll.bind(game.night);
  let asked = 0;
  const all = vi.spyOn(game.night, 'standAll').mockImplementation((list) => real(++asked < 5 ? list.slice(0, 2) : list)); // two figures free until the fifth ask
  const frames = framesOf(game), phase = exitStandPhase(frames.next);
  await phase.set(game);
  expect(all).toHaveBeenCalledTimes(5);
  expect(game.night.standingCount).toBe(20);
  expect(phase.note?.()).toBe('standing=20/20 walking=19');
  expect(phase.verdict?.().voided).toBeNull();
  expect(frames.elapsed()).toBeLessThan(SUNK_MS); // it stops asking as soon as they stand
});

test('alongWay: metres along a polyline, facing along the leg it is on, held at the end; it writes the object it is given', () => {
  const way = [0, 0, 0, -4, 3, -4]; // 4 m north, then 3 m east
  const out = { x: 9, z: 9, yaw: 9 };
  expect(alongWay(way, 0, out)).toBe(out);
  expect(out).toEqual({ x: 0, z: 0, yaw: 0 }); // north is yaw 0
  expect(alongWay(way, 1, out)).toEqual({ x: 0, z: -1, yaw: 0 });
  expect(alongWay(way, 4, out)).toEqual({ x: 0, z: -4, yaw: 0 }); // the corner belongs to the leg that reaches it
  const east = alongWay(way, 5.5, out);
  expect(east.x).toBeCloseTo(1.5, 9);
  expect(east.z).toBe(-4);
  expect(east.yaw).toBeCloseTo(Math.PI / 2, 9);
  expect(alongWay(way, 99, out)).toMatchObject({ x: 3, z: -4 }); // held at the end
  expect(alongWay(way, -2, out)).toEqual({ x: 0, z: 0, yaw: 0 }); // never before the start
  expect(alongWay([2, 5], 3, out)).toMatchObject({ x: 2, z: 5 }); // one point: there
});

test('exit-stand: fewer than twenty stood is VOID, never read as the stand', async () => {
  const game = Object.assign(aNightGame(), { seed: BENCH_SEED, peopleSystem: { stage: vi.fn() }, view: { scene: { getObjectByName: () => undefined } } }) as unknown as ReturnType<typeof aNightGame>;
  vi.spyOn(game.night, 'standAll').mockImplementation(() => undefined); // nothing stands
  const phase = exitStandPhase(framesOf(game).next);
  await phase.set(game); // no door in the scene: said nowhere, the ending's film put it down or its own row says it failed
  expect(phase.note?.()).toBe('standing=0/20 walking=19');
  expect(phase.verdict?.().voided).toBe('standing 0/20');
  expect(vi.mocked(game.night.standAll).mock.calls.length).toBeGreaterThan(SUNK_MS / 16 - 2); // asked each frame for as long as a sink takes, then given up
});
