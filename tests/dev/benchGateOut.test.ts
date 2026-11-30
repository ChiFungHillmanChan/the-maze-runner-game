import { expect, test, vi } from 'vitest';
import { urgencyAt } from '../../src/audio/musicCue';
import { PLACE_HOLD } from '../../src/audio/musicDirector';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { MID, cellCenter, cellIdx, cellXY, edgeBetween, worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import type { Game } from '../../src/game/Game';
import {
  BENCH_SEED, GATE_OUT_MAZE, GATE_OUT_YARD, NAMED_SCENES, PHASES, PHASE_MS, SETTLE_MS, benchLines, benchScenes, gateOutPath, gateOutPhase, splitMark,
  type BenchReport, type Phase, type PhaseCheck,
} from '../../src/dev/bench';
import { source } from './mainPages';

// gate-out (W-MU): the scene the graphics session times the music's gate crossing with, run only when named.

// grid's cellCenter and cellXY, passed through and counted: each makes an object, so gate-out's frames must call neither.
vi.mock('../../src/core/grid', async (importOriginal) => {
  const grid = await importOriginal<typeof import('../../src/core/grid')>();
  return { ...grid, cellCenter: vi.fn(grid.cellCenter), cellXY: vi.fn(grid.cellXY) };
});

/** What gate-out reads of the engine: the maze bank's last build and its nodes, the music setting, the sound's state. */
interface Sound { mazeBuiltAt: number | null; mazeNodes: number; musicEnabled: boolean; state: string }

/** A stand-in for the run gate-out is set on: the bench's world, the clock's jumps, the player, and the engine's reads. */
function gateGame(sound: Partial<Sound> = {}) {
  const jumps: TimePoint[] = [];
  const player = { x: 0, z: 6, yaw: 0.5, pitch: 0.3 };
  const audio: Sound = { mazeBuiltAt: null, mazeNodes: 0, musicEnabled: true, state: 'running', ...sound };
  const game = {
    clock: { jumpTo: (tp: TimePoint) => void jumps.push(tp) }, world: createWorld(BENCH_SEED), run: { coreDoorOpen: false }, player, audio,
  } as unknown as Game;
  return { game, jumps, player, audio };
}

/** The window time (ms) the player first stands outside the Yard at, as the game's place reads it (the cell stood in). */
const CROSS_MS = (((GATE_OUT_YARD - 0.5) * CONFIG.CELL) / CONFIG.PLAYER.walk) * 1000;
const BUILD_MS = 70;

/**
 * collect's frames, stood in for, as maze-run's jump test has them: interval k is callback k's cost. In each frame the
 * game's callback runs first: the director counts the place once it has held PLACE_HOLD s (R18), and its first maze
 * play builds the bank (BUILD_MS, stamped anew as performance.now() would be). Then the bench's `each` (never in
 * callback 0, which only starts the clock), told the window time give or take `jitter` ms, as collect works it out from
 * the frame's own time rather than a sum. `frame(k)` is callback k's cost otherwise. Only if `builds`: music off or a
 * stopped clock builds nothing. `during(k)` runs at the start of callback k (a context resuming mid-window).
 */
function playWindow(
  phase: Phase, { game, player, audio }: ReturnType<typeof gateGame>, frame: (k: number) => number,
  { builds = true, jitter = 0, during = (_k: number): void => undefined } = {},
) {
  const intervals: number[] = [];
  let outSince = -1, built = false;
  for (let k = 0, t = 0; t < PHASE_MS; k++) {
    during(k);
    const inMaze = !isYard(worldToCell(player.x, player.z));
    if (inMaze && outSince < 0) outSince = t;
    let cost = frame(k);
    if (builds && !built && inMaze && t - outSince >= PLACE_HOLD * 1000) {
      built = true;
      audio.mazeBuiltAt = (audio.mazeBuiltAt ?? 0) + 50_000 + t; // later than any build before it
      audio.mazeNodes = 41;
      cost = BUILD_MS;
    }
    if (k > 0) phase.each!(game, (t + (k % 2 ? jitter : -jitter)) / PHASE_MS);
    intervals.push(cost);
    t += cost;
  }
  return intervals;
}
/** A gate-out scene set on `game`, as runBench sets it before its settle. */
function setGateOut(game: Game): Phase {
  const phase = gateOutPhase();
  void phase.set(game);
  return phase;
}

test('gate-out (W-MU), on the bench\'s seed: by day at urgency 0, from a few cells inside the Yard\'s north gate, out at a walk and on into the maze', () => {
  const { game, jumps, player } = gateGame();
  const phase = setGateOut(game);
  expect(phase.name).toBe('gate-out');
  expect(phase.timedOnly).toBe(true); // it settles standing in the Yard; the walk is the timed window's alone
  // Day 1, urgency 0 across the settle and the window: before the runners are back.
  expect(jumps).toHaveLength(1);
  const [tp] = jumps;
  expect([tp!.day, tp!.phase]).toEqual([1, 'day']);
  expect(tp!.t + (SETTLE_MS + PHASE_MS) / 1000).toBeLessThan(CONFIG.RUNNERS.back);
  expect(urgencyAt(tp!)).toBe(0);
  expect(urgencyAt({ ...tp!, t: tp!.t + (SETTLE_MS + PHASE_MS) / 1000 })).toBe(0);
  // Its cells: the Yard's first, up the north-south cross path to the gate, then the gate's outer cell and the maze's.
  const walls = wallsAt(game.world, tp!, game.run);
  const path = gateOutPath(walls);
  expect(path).toHaveLength(GATE_OUT_YARD + 1 + GATE_OUT_MAZE); // a full three maze cells on this seed
  expect(path.map(isYard)).toEqual([...Array<boolean>(GATE_OUT_YARD).fill(true), ...Array<boolean>(GATE_OUT_MAZE + 1).fill(false)]);
  expect(path.slice(0, GATE_OUT_YARD + 1).map((c) => cellXY(c))).toEqual(
    Array.from({ length: GATE_OUT_YARD + 1 }, (_, k) => [MID, CONFIG.YARD_MIN + GATE_OUT_YARD - 1 - k]),
  );
  for (let i = 1; i < path.length; i++) {
    const a = cellCenter(path[i - 1]!), b = cellCenter(path[i]!);
    expect(Math.hypot(b.x - a.x, b.z - a.z), `step ${i}`).toBe(CONFIG.CELL); // neighbours
    // open: the gate's own edge (step GATE_OUT_YARD, from the Yard's edge row to the gate's outer cell) and the maze's after it
    if (i >= GATE_OUT_YARD) expect(walls[edgeBetween(path[i - 1]!, path[i]!)], `${i === GATE_OUT_YARD ? 'the gate' : 'maze step'} ${i}`).toBe(0);
  }
  // It stands on the first cell, facing the gate (north).
  const start = cellCenter(path[0]!);
  expect(player).toEqual({ x: start.x, z: start.z, yaw: 0, pitch: 0 });
  expect(isYard(worldToCell(player.x, player.z))).toBe(true);
  // The window at 60 frames a second, the place read as the game reads it: out of the Yard once, never back in.
  const frame = 1000 / 60, yard: boolean[] = [], at: number[] = [];
  let last = { ...player }, prev = 0;
  for (let ms = frame; ms < PHASE_MS; ms += frame) {
    phase.each!(game, ms / PHASE_MS);
    yard.push(isYard(worldToCell(player.x, player.z)));
    at.push(ms);
    expect(Math.hypot(player.x - last.x, player.z - last.z)).toBeLessThanOrEqual((CONFIG.PLAYER.walk * (ms - prev)) / 1000 + 1e-9); // never above a walk
    expect(player.pitch).toBe(0);
    last = { ...player };
    prev = ms;
  }
  const out = yard.indexOf(false);
  expect(yard.slice(out).every((y) => !y)).toBe(true);
  expect(at[out]).toBeGreaterThanOrEqual(CROSS_MS);
  expect(at[out]).toBeLessThan(CROSS_MS + frame + 1e-9);
  // A second and more of Yard frames before the crossing; the place counts PLACE_HOLD s after it, well inside the window.
  expect(CROSS_MS).toBeGreaterThan(1000);
  expect(CROSS_MS + PLACE_HOLD * 1000).toBeLessThan(PHASE_MS / 2);
  // At a walk: a second in, 4 m up the cross path; the whole walk inside the window, then it stands in the maze's last cell.
  phase.each!(game, 1000 / PHASE_MS);
  expect(player.x).toBe(start.x);
  expect(player.z).toBeCloseTo(start.z - CONFIG.PLAYER.walk, 9);
  const walkMs = (((path.length - 1) * CONFIG.CELL) / CONFIG.PLAYER.walk) * 1000;
  expect(walkMs).toBeLessThan(PHASE_MS * 0.8);
  const end = cellCenter(path.at(-1)!);
  for (const ms of [walkMs + 1, PHASE_MS * 0.9, PHASE_MS]) {
    phase.each!(game, ms / PHASE_MS);
    expect(player.x, `${ms} ms`).toBeCloseTo(end.x, 9);
    expect(player.z, `${ms} ms`).toBeCloseTo(end.z, 9);
  }
  expect(isYard(worldToCell(player.x, player.z))).toBe(false);
});

test('gate-out makes no object a frame: after set(), no frame of the walk calls cellCenter or cellXY', () => {
  const { game } = gateGame();
  const phase = setGateOut(game);
  vi.mocked(cellCenter).mockClear();
  vi.mocked(cellXY).mockClear();
  let frames = 0;
  for (let ms = 1000 / 60; ms <= PHASE_MS; ms += 1000 / 60, frames++) phase.each!(game, ms / PHASE_MS);
  expect(frames).toBeGreaterThan(400);
  expect(vi.mocked(cellCenter)).toHaveBeenCalledTimes(0);
  expect(vi.mocked(cellXY)).toHaveBeenCalledTimes(0);
});

test('gate-out marks the maze music\'s first play: the frame whose game callback built the bank, on its own row (splitMark), at any frame rate', () => {
  const rates: [string, (k: number) => number][] = [
    ['60 fps', () => 1000 / 60], ['120 fps', () => 1000 / 120], ['30 fps', () => 1000 / 30], ['uneven', (k) => (k % 3 === 0 ? 21 : 12.5)],
  ];
  for (const [name, frame] of rates) {
    for (const jitter of [0, 1e-6]) {
      const g = gateGame();
      const phase = setGateOut(g.game);
      const intervals = playWindow(phase, g, frame, { jitter });
      expect(intervals.filter((v) => v === BUILD_MS), name).toHaveLength(1); // built once, inside the window
      const k = intervals.indexOf(BUILD_MS);
      const others = Math.max(...intervals.filter((_, i) => i !== k));
      expect(splitMark(intervals, phase.markMs!()), `${name}, jitter ${jitter}`).toEqual({ markMs: BUILD_MS, worstOtherMs: others });
      // It lands about PLACE_HOLD s after the crossing, a frame or so later.
      const builtAt = intervals.slice(0, k).reduce((a, b) => a + b, 0);
      expect(builtAt - CROSS_MS).toBeGreaterThanOrEqual(PLACE_HOLD * 1000);
      expect(builtAt - CROSS_MS).toBeLessThan(PLACE_HOLD * 1000 + 3 * (1000 / 30)); // the game sees a frame's walk in the next
    }
  }
}, 15_000); // about 2 s here and 6 s on a GitHub runner, past vitest's 5 s default

test('gate-out\'s verdict: the build\'s frame and its nodes on a row of its own; music off builds none and stands; music on with none is void', () => {
  // Music on: the crossing, the build's window time and its nodes; the row stands.
  const on = gateGame();
  const phase = setGateOut(on.game);
  expect(phase.note!()).toBe('music=on sound=running built=pending');
  const intervals = playWindow(phase, on, () => 1000 / 60);
  const k = intervals.indexOf(BUILD_MS), builtAt = intervals.slice(0, k).reduce((a, b) => a + b, 0);
  expect(phase.note!()).toBe(`music=on sound=running built=${Math.round(builtAt)}ms`);
  expect(phase.verdict!()).toEqual({
    line: `music on, sound running: out of the gate at ${Math.round(CROSS_MS)} ms; the maze music's first play built its 41 nodes in the frame at ${Math.round(builtAt)} ms (the jump row above is that frame, not a refill)`,
    voided: null,
  });
  // Music off: no build, so no mark and no jump row; the row stands, the music-off arm of the timing.
  const off = gateGame({ musicEnabled: false });
  const quiet = setGateOut(off.game);
  const offIntervals = playWindow(quiet, off, () => 1000 / 60, { builds: false });
  expect(splitMark(offIntervals, quiet.markMs!()).markMs).toBeNull();
  expect(quiet.note!()).toBe('music=off sound=running built=none');
  expect(quiet.verdict!()).toEqual({ line: `music off, sound running: out of the gate at ${Math.round(CROSS_MS)} ms; no maze bank built, as music off has it`, voided: null });
  // F2: the sound is read at the window's first frame and after it, and the row is void unless both are running, on
  // both arms (the sounds share the context: like for like means both arms run it). The reason has no double quote.
  const reason = (from: string, to: string): string =>
    `the sound was ${from} at the window's start and ${to} after it, not running throughout: its audio thread is not in all these frames, and a stopped clock never counts the place, so neither arm compares (a bench Chrome needs --autoplay-policy=no-user-gesture-required)`;
  for (const musicEnabled of [true, false]) {
    const arm = musicEnabled ? 'music on' : 'music off';
    // Never ran (suspended throughout: its clock stands still, so nothing is built).
    const stuck = gateGame({ state: 'suspended', musicEnabled });
    const held = setGateOut(stuck.game);
    playWindow(held, stuck, () => 1000 / 60, { builds: false });
    expect(held.verdict!().voided, arm).toBe(reason('suspended', 'suspended'));
    // Resumed mid-window: running after it, but not at its start, so part of the window had no audio thread.
    const woke = gateGame({ state: 'suspended', musicEnabled });
    const resumed = setGateOut(woke.game);
    playWindow(resumed, woke, () => 1000 / 60, { builds: musicEnabled, during: (k) => void (k === 30 && (woke.audio.state = 'running')) });
    expect(woke.audio.state).toBe('running');
    expect(resumed.verdict!().voided, arm).toBe(reason('suspended', 'running'));
    // Running at the start, interrupted by the end.
    const later = gateGame({ musicEnabled });
    const dropped = setGateOut(later.game);
    playWindow(dropped, later, () => 1000 / 60, { builds: musicEnabled });
    later.audio.state = 'interrupted';
    expect(dropped.verdict!().voided, arm).toBe(reason('running', 'interrupted'));
    for (const v of [held, resumed, dropped].map((p) => p.verdict!())) {
      expect(v.voided, arm).not.toContain('"');
      expect(v.line, arm).not.toContain('"');
    }
  }
  // Asked with no window run (no first frame read): void, its start read as none.
  expect(setGateOut(gateGame().game).verdict!().voided).toBe(reason('none', 'running'));
  // set() clears what the last window did: no mark until its own window builds, which it marks, from a stale stamp.
  void phase.set(on.game);
  expect(phase.note!()).toBe('music=on sound=running built=pending');
  expect(splitMark([10, 10, 10, 10], phase.markMs!()).markMs).toBeNull();
  const stale = on.audio.mazeBuiltAt;
  const again = playWindow(phase, on, () => 1000 / 60);
  expect(on.audio.mazeBuiltAt).not.toBe(stale); // stamped anew
  expect(splitMark(again, phase.markMs!())).toEqual({ markMs: BUILD_MS, worstOtherMs: 1000 / 60 });
}, 15_000); // about 2 s here and 6 s on a GitHub runner, past vitest's 5 s default

test('gate-out (M3): music on, the sound running throughout, but no maze bank built in the window: void, and it says so', () => {
  const g = gateGame();
  const phase = setGateOut(g.game);
  const intervals = playWindow(phase, g, () => 1000 / 60, { builds: false });
  expect(splitMark(intervals, phase.markMs!()).markMs).toBeNull(); // no mark, so no jump row
  expect(phase.note!()).toBe('music=on sound=running built=none');
  expect(phase.verdict!()).toEqual({
    line: `music on, sound running: out of the gate at ${Math.round(CROSS_MS)} ms; no maze bank built in the window`,
    voided: 'music on, but no maze bank built in the window',
  });
});

test('gate-out (M5): its `each` makes no object a frame: no literal array or object, no new, no spread or template, nothing that makes one', () => {
  const run = source('dev/bench.ts');
  const phase = run.slice(run.indexOf('export function gateOutPhase('), run.indexOf('export const NAMED_SCENES'));
  const from = phase.indexOf('    each(game, progress) {');
  expect(from).toBeGreaterThan(-1);
  const each = phase.slice(from, phase.indexOf('\n    },\n', from)).replace(/\/\/.*$/gm, ''); // its body, comments aside
  expect(each).toContain('alongPath(centres, (ms * CONFIG.PLAYER.walk) / CONFIG.PLAYER.sprint, here);'); // into `here`, made once
  expect(each).toContain('game.audio.mazeBuiltAt');
  expect(each).not.toMatch(/\[\]|\{\s*\w+\s*:/); // no literal array or object a frame
  expect(each).not.toMatch(/\bnew\b|\.\.\.|`|\.(map|filter|slice|concat|flatMap)\(|\b(cellCenter|cellXY|pathCentres|gateOutPath|wallsAt|sprintPath)\(/);
});

test('gate-out\'s rows, as benchLines prints them: its row, the jump row (the build\'s frame), then its verdict line', () => {
  const check: PhaseCheck = {
    drawn: 480, megapixels: 2.87, husks: 0, calls: { avg: 141.3, max: 190 }, triangles: { avg: 1_690_000, max: 1_700_000 }, packed: { avg: 0, max: 0 }, shadows: 'low', pixelBudget: 2, fpsLimit: 0, dynamicRes: false, grass: 'short',
  };
  const line = "music on, sound running: out of the gate at 2500 ms; the maze music's first play built its 41 nodes in the frame at 3017 ms (the jump row above is that frame, not a refill)";
  const report: BenchReport = {
    preset: 'low', start: { settledMs: 5200, afterStartMs: 4100, longTasks: 3, longTaskMs: 410.5 },
    phases: [{ name: 'gate-out', frames: 480, avgMs: 16.7, p95Ms: 18.2, worstMs: 70, markMs: 70, worstOtherMs: 21, line }], checks: [check],
  };
  const lines = benchLines(report);
  expect(lines).toHaveLength(5);
  expect(lines[2]).toMatch(/^low {5}gate-out {12}480 {4}16\.70 {4}18\.20 {4}21\.00 /); // its worst: the others', the build's frame on its own
  expect(lines[3]).toBe("low     gate-out jump 70 ms (the near detail's full refill, by design: never a regression)"); // maze-run's words, unchanged
  expect(lines[4]).toBe(`low     gate-out ${line}`);
});

test('gate-out runs only when named (?bench=1&scene=gate-out), alone; the default run is W1/W2\'s scenes, in their order, and no other', () => {
  expect(PHASES.map((p) => p.name)).toEqual(['base-noon', 'maze-nightfall', 'base-dusk', 'maze-run', 'maze-husks', 'maze-night90', 'story']);
  expect(PHASES.filter((p) => p.markMs !== undefined).map((p) => p.name)).toEqual(['maze-run']);
  expect(NAMED_SCENES.map((p) => p.name)).toEqual(['gate-out', 'base-music']); // base-music follows (benchBaseMusic.test.ts)
  // No ?scene=: PHASES itself, the very list.
  expect(benchScenes('?bench=1&preset=low')).toBe(PHASES);
  expect(benchScenes('')).toBe(PHASES);
  // ?scene=gate-out: it alone.
  const named = benchScenes('?bench=1&preset=low&scene=gate-out');
  expect(named).toHaveLength(1);
  expect(named![0]).toBe(NAMED_SCENES[0]);
  // Anything else is no scene at all: never another one in its place. PHASES' scenes lean on the ones before them, so
  // none of them is run alone.
  for (const bad of ['?scene=', '?scene=gate', '?scene=maze-run', '?scene=story', '?scene=gate-out,maze-run', '?scene=GATE-OUT']) expect(benchScenes(bad), bad).toBeNull();
  // runBench runs what benchScenes says, and says so (and runs none) when ?scene= names none of them.
  const bench = source('dev/bench.ts');
  const body = bench.slice(bench.indexOf('export async function runBench('));
  expect(body).toContain('const scenes = benchScenes(location.search);');
  expect(body).toContain('for (const phase of scenes ?? []) {');
  expect(body.indexOf('benchScenes(location.search)')).toBeGreaterThan(body.indexOf('await measureStart('));
  expect(body.indexOf("console.error(`[shiftwall] bench: ?scene= must be")).toBeGreaterThan(-1);
});
