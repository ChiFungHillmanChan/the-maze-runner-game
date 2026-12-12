import { CONFIG } from '../config';
import { ROOM_WAKE, SPAWN } from '../core/baseLayout';
import { DIRS, MID, canPass, cellCenter, cellIdx, cellXY, neighbor, type Dir, type Walls } from '../core/grid';
import { glowStart } from '../core/glow';
import { wallsAt } from '../core/timeline';
import type { TimePoint } from '../core/clock';
import type { PieceStamps } from '../audio/musicLoader';
import type { Game } from '../game/Game';
import { continueTime } from '../game/runFlow';
import { HUSK_COUNT, MAX_HUSKS } from '../people/husks';
import type { Spot } from '../people/places';
import { SINK_SECONDS } from '../render/husk';
import { HERD_NAME } from '../render/husk/herd';
import type { Device, GraphicsValues, Preset } from '../render/gfx/settings';
import type { ExitProp } from '../render/props';
import { heartSpot } from '../story/burrow';
import { BOTTOM } from '../story/cutBeds';
import { FIVE, GREY_ORIGIN } from '../story/grey';
import type { Ending } from '../story/beat';
import { socketSite } from '../story/beats/fire';
import { WATCHERS } from '../story/beats/opening';
import { boxSite } from '../story/box';
import type { StagePose } from '../story/director';
import { STAND, STAND_HUSKS, exitSites, standLayout, standLook, walkOutRoute, type StandLayout } from '../story/exitStand';
import { MEMORY_PEOPLE, type BookId, type SceneId } from '../story/ids';
import { movieSite } from '../story/oldMovies';
import { completeMission } from '../story/missions';
import { ACTOR_SPEED, type SceneCall } from '../story/scene';
import { sceneFor } from '../story/scenes';

// The benchmark (dev server only: main.ts runs it for ?bench=1&preset=<p>, scripts/bench.sh drives it): one New Game on
// a fixed seed, how long its start takes to settle, then its scenes timed frame by frame. Each scene is a spot, a time
// of day and a view (maze-run, a path: a sprint and a jump; maze-husks, a wave with six Husks; maze-night-own, the
// night's own Husks; maze-glow, that night with the roots' glow coming on; burrow, below the roots; story, five of the
// story's scenes filmed through the cutscene player, timed over their own length; exit-stand, the twenty Husks stood
// beyond the open door and everyone walking out), so a later stage's cost shows as a change from this baseline. It reads only what Game exposes
// (clock, player, night, world, run) and ends by logging one `BENCH {json}` line for the script to find, and by showing
// the same rows on the page (a `<pre>`), for a device run read without DevTools. The maths is
// pure and tested (tests/dev/bench.test.ts); the rest needs a browser. Run it only on a throwaway browser profile
// (scripts/bench.sh makes one): it overwrites the graphics settings and save slot 3 of the profile it runs in.

/** The seed every benchmark run plays, so each preset draws the same maze, people and trees. */
export const BENCH_SEED = 20261126;
/** The save slot a benchmark run plays in: 3, so the player's own saves (slots 1 and 2) are never touched. */
export const BENCH_SLOT = 3;

/** Seconds a scene settles before it is timed, and is timed for. */
export const SETTLE_MS = 2000;
export const PHASE_MS = 8000;
/** The start settles at the first stretch this long in which no frame took LONG_FRAME_MS or more. */
export const QUIET_MS = 1000;
export const LONG_FRAME_MS = 50;
/** How long the start may take to settle before it is reported as never. */
export const START_CAP_MS = 60_000;

/** The presets a dev page (?bench=1, or dev/shots' ?shots=1) can be asked for. */
export const PRESETS: readonly Preset[] = ['low', 'medium', 'high', 'ultra'];

/** Whether the page asked for the benchmark (?bench=1): the one reading of it, which main.ts shares with benchPreset. */
export function benchRequested(search: string): boolean {
  return new URLSearchParams(search).get('bench') === '1';
}

/** What the page asked for: the preset of ?bench=1&preset=<p> (high when none is named), or null for no benchmark or a bad preset. */
export function benchPreset(search: string): Preset | null {
  if (!benchRequested(search)) return null;
  const p = new URLSearchParams(search).get('preset') ?? 'high';
  return PRESETS.find((x) => x === p) ?? null;
}

export interface PhaseReport {
  name: string;
  frames: number;
  avgMs: number;
  p95Ms: number;
  p99Ms?: number;
  /** The longest frame of all, the by-design one a scene's mark names included. */
  worstMs: number;
  /** Only for a scene with a `markMs`: the time (ms) of the frame its by-design event landed in. */
  markMs?: number;
  /** Only for a scene with a `markMs`: the longest frame without that one. */
  worstOtherMs?: number;
  /** Only for a scene with a verdict: its own row under its numbers (story: each film's end, frames and worst, and what it leaves out). */
  line?: string;
  /** Only for a void scene: why its numbers are not to be read, said on its row (story: a film that did not run to its end). */
  voided?: string;
}

const round2 = (x: number): number => Math.round(x * 100) / 100;

/** The frame intervals (ms) of one scene: mean, nearest-rank p95 and p99, and the longest. */
export function summarise(name: string, intervalsMs: readonly number[]): PhaseReport {
  const n = intervalsMs.length;
  if (n === 0) return { name, frames: 0, avgMs: 0, p95Ms: 0, p99Ms: 0, worstMs: 0 };
  const sorted = [...intervalsMs].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  return { name, frames: n, avgMs: round2(sum / n), p95Ms: round2(sorted[Math.ceil((n * 95) / 100) - 1]), p99Ms: round2(sorted[Math.ceil(n * 0.99) - 1]), worstMs: round2(sorted[n - 1]) };
}

/**
 * A scene's one by-design event (maze-run's jump) on its own: `markMs` is how far into the timed window it falls. The
 * scene's `each` makes it in the first callback whose start is at or after it (callback i starts interval i, at the sum
 * of those before it; never callback 0, which only starts the clock), but the game draws it one callback later: in
 * every frame the game's rAF callback runs before the bench's (Game.start requests the game's callback before runBench
 * requests the bench's, and each of the two callbacks requests its next frame from inside itself), so the update and
 * draw that meet the event, the near detail's refill and its uploads with them, are callback i + 1's, and interval i +
 * 1 is the event's frame. The result is that frame's time and the longest of all the others. A mark the game draws in
 * no frame of the window (no callback starts at or after it, or the first that does is the window's last) has none:
 * `markMs` is null (no mark, never a free one of 0), and all of them are the others.
 */
export function splitMark(intervalsMs: readonly number[], markMs: number): { markMs: number | null; worstOtherMs: number } {
  let start = 0, at = -1;
  for (let i = 0; i < intervalsMs.length; i++) {
    if (start >= markMs) {
      at = Math.max(i, 1) + 1; // the callback that made it, then the game's draw of it in the next
      break;
    }
    start += intervalsMs[i];
  }
  if (at >= intervalsMs.length) at = -1;
  let worstOtherMs = 0;
  intervalsMs.forEach((v, i) => {
    if (i !== at) worstOtherMs = Math.max(worstOtherMs, v);
  });
  return { markMs: at < 0 ? null : intervalsMs[at], worstOtherMs };
}

/** The draw calls of each frame of a scene (R3-2): their mean, to a tenth, and the most. Zeros for none. */
export function callsOf(perFrame: readonly number[]): { avg: number; max: number } {
  if (perFrame.length === 0) return { avg: 0, max: 0 };
  let sum = 0, max = 0;
  for (const c of perFrame) {
    sum += c;
    max = Math.max(max, c);
  }
  return { avg: Math.round((sum / perFrame.length) * 10) / 10, max };
}

/**
 * One frame's draw calls and triangles, read as the renderer counted them (it counts a whole frame, every pass in it:
 * gfx/finish), pushed on the two arrays a scene made before its timed window. Pure, and it makes nothing a frame.
 */
export function tallyFrame(info: { render: { calls: number; triangles: number } }, calls: number[], tris: number[]): void {
  calls.push(info.render.calls);
  tris.push(info.render.triangles);
}

/**
 * The herd's stone mesh in `scene`, or null where there is no herd: its `count` is what the herd packed for the last
 * render (the figures left after its cull). Found once a scene, then read each frame, so the lookup is not the frame's.
 */
export function herdMeshOf(scene: { getObjectByName(name: string): unknown }): { readonly count: number } | null {
  return (scene.getObjectByName(`${HERD_NAME}:stone`) as { readonly count: number } | undefined) ?? null;
}

/**
 * Milliseconds from the start until the first full second (QUIET_MS) in which every frame took under LONG_FRAME_MS, or
 * null if no such second has been seen. `timestamps[i]` is when interval `i` ended, in ms from the start; the interval
 * ran from there back by its own length. A frame that overlaps the second spoils it, and the next try begins where
 * that frame ended.
 */
export function startSettled(intervalsMs: readonly number[], timestamps: readonly number[]): number | null {
  const n = Math.min(intervalsMs.length, timestamps.length);
  let from = 0;
  for (let i = 0; i < n; i++) {
    if (intervalsMs[i] < LONG_FRAME_MS) continue;
    const end = timestamps[i];
    if (end <= from) continue;
    if (end - intervalsMs[i] >= from + QUIET_MS) break; // the second before this frame was a quiet one
    from = end;
  }
  return n > 0 && from + QUIET_MS <= timestamps[n - 1] ? from : null;
}

export interface LongTask {
  startTime: number;
  duration: number;
}

/** The long tasks that ran at any time from `from` up to `to` (ms): how many, and their total length. */
export function longTasksIn(tasks: readonly LongTask[], from: number, to: number): { count: number; totalMs: number } {
  let count = 0, totalMs = 0;
  for (const t of tasks) {
    if (t.startTime + t.duration <= from || t.startTime >= to) continue;
    count++;
    totalMs += t.duration;
  }
  return { count, totalMs: round2(totalMs) };
}

/** The player's yaw looking from (x, z) toward (tx, tz): 0 faces north (-z) and it grows clockwise seen from above. */
export const yawToward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, -(tz - z));

const DIR_YAW: Record<Dir, number> = { N: 0, E: Math.PI / 2, S: Math.PI, W: -Math.PI / 2 };

/**
 * The yaw that looks down the longest straight run of open cells from `cell`, never toward `except` (dev/shots: not back
 * through the gate into the Yard); north where it is walled in all round.
 */
export function corridorYaw(walls: Walls, cell: number, except?: Dir): number {
  let best = 0, yaw = 0;
  for (const d of DIRS) {
    if (d === except) continue;
    let run = 0;
    for (let c = cell; canPass(walls, c, d); c = neighbor(c, d)) run++;
    if (run > best) [best, yaw] = [run, DIR_YAW[d]];
  }
  return yaw;
}

/**
 * The bench and shots pages measure what a player gets (R3-16): no shader-error check, which a production build never
 * makes and which, in dev, reads each new program's log at its first use (a stall of its own). Set before the run is
 * built; normal dev play keeps the check (render/scene).
 */
export function asPlayed(renderer: { debug: { checkShaderErrors: boolean } }): void {
  renderer.debug.checkShaderErrors = false;
}

/** The part of the controller the benchmark sets before the run: it plays one fixed preset the whole way. */
export interface BenchGraphics {
  choose(c: Preset): void;
  set(k: 'fpsLimit', v: 0): void;
  set(k: 'dynamicRes' | 'autoSmooth', v: false): void;
}

/**
 * The preset as chosen, but with nothing that would hide its cost: no frame-rate limit (skipped frames would read as
 * quick ones), no dynamic resolution, and no keep-smooth stepping the preset down mid-scene.
 */
export function fixPreset(graphics: BenchGraphics, preset: Preset): void {
  graphics.choose(preset);
  graphics.set('fpsLimit', 0);
  graphics.set('dynamicRes', false);
  graphics.set('autoSmooth', false);
}

/**
 * The device the benchmark's presets are computed for: always a desktop one, never touch (the run only borrows touch
 * mode's engagement, for want of a pointer lock) and never a phone's short side. A headless browser reports a tiny
 * `screen`, so the window's own short side counts too, and the result is at least a tablet's.
 */
export function benchDevice(screenShortSide: number, windowShortSide: number): Device {
  return { touch: false, shortSide: Math.max(screenShortSide, windowShortSide, CONFIG.QUALITY.tabletShortSide) };
}

const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));

/** What a scene's timed frames are counted into: the renderer whose counts tallyFrame reads, the arrays made once a scene before its window, and the herd's mesh. */
export interface FrameStats {
  renderer: Game['view']['renderer'];
  calls: number[];
  tris: number[];
  packed: number[];
  herd: { readonly count: number } | null;
}

/**
 * The frame intervals (ms) of the next `ms`, each frame running `each(progress 0..1)` after the game's own callback in
 * it (splitMark); the first frame only starts the clock, so what came before the window is not in it. `stats`, if
 * given, hears each frame's draw calls and triangles (tallyFrame) and the herd's packed count: its arrays are made once
 * a scene, before the window.
 */
async function collect(ms: number, each?: (progress: number) => void, stats?: FrameStats): Promise<number[]> {
  const out: number[] = [];
  const first = await nextFrame();
  let prev = first;
  for (;;) {
    const now = await nextFrame();
    out.push(now - prev);
    if (stats) {
      tallyFrame(stats.renderer.info, stats.calls, stats.tris);
      if (stats.herd) stats.packed.push(stats.herd.count);
    }
    prev = now;
    if (now - first >= ms) return out;
    each?.((now - first) / ms);
  }
}

export interface StartReport {
  /** From before the run was built (`startRun`) to the first quiet second; null if none within START_CAP_MS. */
  settledMs: number | null;
  /** The same from the game's `start()`: what is left once the build is done. */
  afterStartMs: number | null;
  /** The long tasks over the whole window up to settling (up to the last frame, if it never did). */
  longTasks: number;
  longTaskMs: number;
}

/** A start being timed: taken before the run is built, so the build and compile are in it. */
export interface StartWatch {
  /** `performance.now()` before `startRun`. */
  readonly t0: number;
  readonly tasks: LongTask[];
  readonly observer: PerformanceObserver | null;
}

/** Begins timing a start: the clock and the long-task observer. Call right before building the run. */
export function beginStart(): StartWatch {
  const tasks: LongTask[] = [];
  let observer: PerformanceObserver | null = null;
  const t0 = performance.now();
  try {
    observer = new PerformanceObserver((list) => tasks.push(...list.getEntries()));
    observer.observe({ entryTypes: ['longtask'] });
  } catch {
    observer = null; // a browser without long tasks: the counts stay zero
  }
  return { t0, tasks, observer };
}

/** Times the start from `watch.t0`: frame by frame until a quiet second, or START_CAP_MS. `startedAt` is when `game.start()` returned. */
async function measureStart(watch: StartWatch, startedAt: number): Promise<StartReport> {
  const { t0, tasks, observer } = watch;
  const intervals: number[] = [], stamps: number[] = [];
  let prev = t0, settledMs: number | null = null;
  for (;;) {
    const now = await nextFrame();
    intervals.push(Math.max(0, now - prev));
    stamps.push(Math.max(0, now - t0));
    prev = now;
    const over = now - t0 >= START_CAP_MS;
    if (over || stamps.length % 15 === 0) {
      settledMs = startSettled(intervals, stamps);
      if (settledMs !== null || over) break;
    }
  }
  if (observer) {
    tasks.push(...observer.takeRecords());
    observer.disconnect();
  }
  const upTo = t0 + (settledMs ?? stamps[stamps.length - 1]);
  const { count, totalMs } = longTasksIn(tasks, t0, upTo);
  return {
    settledMs: settledMs === null ? null : Math.round(settledMs),
    afterStartMs: settledMs === null ? null : Math.round(Math.max(0, settledMs - (startedAt - t0))),
    longTasks: count,
    longTaskMs: totalMs,
  };
}

/** The graphics values a scene was drawn with: a wrong device (a phone's) shows here. */
type Effective = Pick<GraphicsValues, 'shadows' | 'pixelBudget' | 'fpsLimit' | 'dynamicRes' | 'grass'>;

/**
 * What a scene was drawn with, to show the numbers mean what they say: frames the renderer drew (about the frames
 * timed), the buffer's size, the Husks out, the draw calls per frame (callsOf), and the values in force.
 */
export interface PhaseCheck extends Effective {
  drawn: number;
  megapixels: number;
  husks: number;
  calls: { avg: number; max: number };
  /** The triangles per frame (tallyFrame), every pass in it. */
  triangles: { avg: number; max: number };
  /** The herd's packed count per frame: the figures it kept after its cull, and so the instances it drew. Zeros with no herd. */
  packed: { avg: number; max: number };
}

/**
 * One `BENCH-STEP <scene> filming=<b> talking=<b> t=<s>` line (dev only): whether a story scene films (pause's 'scene'),
 * whether a talk holds time (its 'talk'), and the clock's seconds into its phase. Logged at each scene's timed start and
 * end, a `t` that did not move between the two shows the scene's run held still, and `filming` or `talking` says by what.
 * A scene's own `note` (Phase.note) rides on the end of the line.
 */
export function stepLine(scene: string, game: Game, note?: string): string {
  const talking = game.systems.some((s) => s.holding?.() ?? false);
  const line = `BENCH-STEP ${scene} filming=${game.cutscene.filming()} talking=${talking} t=${game.clock.timePoint().t.toFixed(2)}`;
  return note ? `${line} ${note}` : line;
}

export interface Phase {
  name: string;
  /** Puts the run in the scene; may wait for frames first. */
  set(game: Game): Promise<void> | void;
  /**
   * Runs each timed frame, after the game's own callback in it (the game draws what it writes in the next), `progress`
   * going 0 to 1 across the scene.
   */
  each?(game: Game, progress: number): void;
  /**
   * The scene settles standing where `set` put it, and `each` runs in the timed window only: a path walked once, at its
   * own pace (maze-run), not once in the settle and again in the window.
   */
  timedOnly?: boolean;
  /**
   * How far into the timed window (ms) the scene's one by-design event falls: maze-run's jump. Read after the window,
   * so `set` may work it out. The frame whose game callback drew it, the interval after the callback whose `each` made
   * it, is reported on its own (splitMark): never a regression.
   */
  markMs?(): number;
  /** What the scene says of itself on its BENCH-STEP lines (maze-husks: how many Husks came out, where it stands, whether it jumped). */
  note?(): string;
  /** The story's scenes the scene films, in order (story): what its course plays. */
  films?: readonly SceneId[];
  /**
   * The scene is timed over a course of its own instead of PHASE_MS (story): the timed window lasts while the course
   * runs, and times only the frames it says are its own (a film on screen), not its set-ups between them; `each` is not run.
   */
  course?(game: Game): Course;
  /**
   * What the scene's row says of it beside its numbers, once it is timed (story): a row of its own under them, and why
   * the numbers are void, or null when they stand. benchLines prints both, so the page's rows carry them too.
   */
  verdict?(): { line: string; voided: string | null };
  /**
   * The scene needs the run's own music arm held back until it lifts it itself (BenchMusic.arm): base-music times the
   * base music's arm, fetch and decode inside its window. benchHoldsMusicArm reads it, for main.ts, before the run starts.
   */
  holdsMusicArm?: true;
}

/** A scene's own course (Phase.course): run through once, its set-ups between its takes included. */
export interface Course {
  /** Plays the course through, a frame at a time; resolves at its end. */
  run(): Promise<void>;
  /** Whether the frame just drawn is one of the course's takes (a film on screen): only those are timed. */
  timing(): boolean;
  /** A frame it timed, `ms` long: the course's own account of its takes (the story's films), on exactly the row's frames. */
  timed(ms: number): void;
}

const at = (game: Game, x: number, z: number, yaw: number, pitch: number): void => {
  Object.assign(game.player, { x, z, yaw, pitch });
};
const frames = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) await nextFrame();
};

/** Where the campfire stands in the base, and the spot four metres off it that the dusk scene (and dev/shots' base views) look from. */
export const CAMPFIRE = { x: 12, z: 12 };
export const FIRESIDE = { x: 8, z: 8 };
/** First night, a little after wave 1 opens and the Husks have risen (NIGHTS.riseAt). */
const NIGHTFALL: TimePoint = { day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 };
const HUSKS = 6;

/** maze-run (F-14): the cells the sprint runs, and how far the jump after it goes in metres: well past the near detail's reach, so it all refills. */
export const SPRINT_CELLS = 3;
export const RUN_JUMP = 120;
/** Day 1's afternoon (dev/shots' corridor-afternoon): the walls stand still all day, so the sprint's path holds across the scene. */
const RUN_AT: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 };
const BACK: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };

/**
 * The cells a sprint of `cells` steps runs from `cell`, `cell` first: it sets off the way corridorYaw looks (never toward
 * `except`), keeps on straight where it can, and turns where it must, the first open way in DIRS order that is not back.
 * Shorter if it meets a dead end.
 */
export function sprintPath(walls: Walls, cell: number, cells: number, except?: Dir): number[] {
  const yaw = corridorYaw(walls, cell, except);
  let d = DIRS.find((x) => DIR_YAW[x] === yaw) ?? 'N';
  const path = [cell];
  for (let c = cell; path.length <= cells; path.push(c)) {
    if (!canPass(walls, c, d)) {
      const turn = DIRS.find((x) => x !== BACK[d] && canPass(walls, c, x));
      if (turn === undefined) break;
      d = turn;
    }
    c = neighbor(c, d);
  }
  return path;
}

/** The centres of `path`'s cells (sprintPath), x then z for each in turn: made once, so a sprint down it reads numbers only. */
export function pathCentres(path: readonly number[]): Float64Array {
  const out = new Float64Array(path.length * 2);
  path.forEach((cell, i) => {
    const c = cellCenter(cell);
    out[2 * i] = c.x;
    out[2 * i + 1] = c.z;
  });
  return out;
}

/**
 * Where a sprint down a path is `ms` after it set off, at the player's sprint speed (CONFIG.PLAYER.sprint), on the line
 * from cell centre to cell centre and facing along it; held at the last cell once it is there. `centres` are the path's
 * cell centres as pathCentres made them, once. It reads those numbers and writes `out`, which it returns: no object a frame.
 */
export function alongPath<T extends { x: number; z: number; yaw: number }>(centres: ArrayLike<number>, ms: number, out: T): T {
  const last = centres.length / 2 - 1;
  if (last < 1) {
    out.x = centres[0];
    out.z = centres[1];
    out.yaw = 0;
    return out;
  }
  const cells = Math.min((CONFIG.PLAYER.sprint * ms) / 1000 / CONFIG.CELL, last);
  const k = Math.min(Math.floor(cells), last - 1), f = cells - k;
  const ax = centres[2 * k], az = centres[2 * k + 1], bx = centres[2 * k + 2], bz = centres[2 * k + 3];
  out.x = ax + (bx - ax) * f;
  out.z = az + (bz - az) * f;
  out.yaw = yawToward(ax, az, bx, bz);
  return out;
}

/**
 * maze-run (F-14): the afternoon, from just outside the north gate. The player sprints SPRINT_CELLS cells down the
 * corridor at the game's sprint speed, then a debug jump puts them RUN_JUMP m on across the maze, where they stand
 * looking down its longest run for the rest of the scene: a cell crossing at a sprint, and the jump's full refill of
 * the near detail, both in the timed window (timedOnly). `set` makes the path's centres and the landing; `each` reads
 * them and writes the player's fields, making no object a frame.
 */
export function mazeRunPhase(): Phase {
  let centres: Float64Array = new Float64Array(0);
  let sprintMs = 0;
  const landing = { x: 0, z: 0, yaw: 0 };
  const here = { x: 0, z: 0, yaw: 0 };
  return {
    name: 'maze-run',
    timedOnly: true,
    markMs: () => sprintMs,
    set(game) {
      game.clock.jumpTo(RUN_AT);
      const walls = wallsAt(game.world, RUN_AT, game.run);
      const path = sprintPath(walls, cellIdx(MID, CONFIG.YARD_MIN - 1), SPRINT_CELLS, 'S');
      centres = pathCentres(path);
      sprintMs = (((path.length - 1) * CONFIG.CELL) / CONFIG.PLAYER.sprint) * 1000;
      const [col, row] = cellXY(path[path.length - 1]);
      const far = cellIdx(col + RUN_JUMP / CONFIG.CELL, row);
      Object.assign(landing, cellCenter(far), { yaw: corridorYaw(walls, far) });
      alongPath(centres, 0, here);
      at(game, here.x, here.z, here.yaw, 0);
    },
    each(game, progress) {
      const p = progress * PHASE_MS < sprintMs ? alongPath(centres, progress * PHASE_MS, here) : landing;
      game.player.x = p.x;
      game.player.z = p.z;
      game.player.yaw = p.yaw;
      game.player.pitch = 0;
    },
  };
}

/** maze-husks: where, in ms into the timed window, the debug jump among the six lands: well after their rise (CONFIG.HUSK.emerge) and with most of the window left. */
export const JUMP_AMONG_MS = 5000;

/** How huskStand placed the player: beside the burrow on an edge open through wave 2, open at 72 s only (the wave may wall it off), or on the burrow's cell. */
export type StandHow = 'through-wave-2' | 'open-at-72s-only' | 'burrow-cell';

/**
 * Where maze-husks stands the player, so the six rise in view: debugSpawn brings each Husk out of the burrow nearest the
 * player, so it takes the burrow nearest the north gate's cell and stands on the neighbour of that burrow's cell (the
 * first, in DIRS order, whose nearest burrow it still is) with no wall between them at 72 s (`walls`) and still none once
 * wave 2 has moved the walls (`wallsAfter`), looking at the burrow. Failing that, one open at 72 s only (`how` says so: the
 * wave may wall the rise off in its last second); with no neighbour open, the burrow's own cell, looking down its longest run.
 */
export function huskStand(world: Pick<Game['world'], 'burrows'>, walls: Walls, wallsAfter: Walls): { x: number; z: number; yaw: number; how: StandHow } {
  const nearest = (x: number, z: number): number => {
    const d = (c: number): number => Math.hypot(cellCenter(c).x - x, cellCenter(c).z - z); // debugSpawn's own reckoning
    return world.burrows.reduce((a, b) => (d(b) < d(a) ? b : a));
  };
  const gate = cellCenter(cellIdx(MID, CONFIG.YARD_MIN - 1));
  const burrow = nearest(gate.x, gate.z);
  const b = cellCenter(burrow);
  let early: { x: number; z: number; yaw: number; how: StandHow } | null = null;
  for (const d of DIRS) {
    if (!canPass(walls, burrow, d)) continue;
    const c = cellCenter(neighbor(burrow, d));
    if (nearest(c.x, c.z) !== burrow) continue;
    const stand = { x: c.x, z: c.z, yaw: yawToward(c.x, c.z, b.x, b.z) };
    if (canPass(wallsAfter, burrow, d)) return { ...stand, how: 'through-wave-2' };
    early ??= { ...stand, how: 'open-at-72s-only' };
  }
  return early ?? { x: b.x, z: b.z, yaw: corridorYaw(walls, burrow), how: 'burrow-cell' };
}

/**
 * maze-husks (§7, §11): the wall wave with six Husks. The clock is set to the night's wave 2 less the settle and a
 * second, so the timed window opens a second before the walls move, and God mode is on. The player stands beside a
 * burrow (huskStand); on the window's first frame the six come out of it (once: `set` clears that), and their rise
 * (CONFIG.HUSK.emerge) is timed, then they chase. JUMP_AMONG_MS in, a debug jump puts the player where the first of the
 * six still out now is, facing back the way it came, once: not a by-design refill, so it counts in the scene's worst frame.
 *
 * The six are the Husks that appeared across the spawn, kept by `id` (NightFlow.kill and remove splice the list, so an
 * index would slip). It stands on nothing else: the night's own Husks are out or not by the scenes before it (nightFlow's
 * `spawnedFor` is set once: after maze-nightfall, at 72 s the night does not spawn again, so the scene holds just its six;
 * alone, the night would spawn its own (18 on a new game's first nights) into a pool of 22, and only 4 of the six would fit). With fewer than
 * six out the note says so, and the jump goes to one of those, or none; never to a Husk that is not its own.
 */
export function huskWavePhase(): Phase {
  const tp: TimePoint = { day: 1, phase: 'night', t: CONFIG.WAVE_TIMES[1] - (SETTLE_MS + 1000) / 1000 };
  const after: TimePoint = { day: 1, phase: 'night', t: CONFIG.WAVE_TIMES[1] };
  const stand = { x: 0, z: 0, yaw: 0, how: 'burrow-cell' as StandHow };
  let spawned = false, jump: 'pending' | 'landed' | 'none' = 'pending';
  let six: number[] = [];
  return {
    name: 'maze-husks',
    timedOnly: true,
    note: () => `six=${spawned ? `${six.length}/${HUSKS}` : 'pending'} stand=${stand.how} jump=${jump}`,
    set(game) {
      spawned = false;
      jump = 'pending';
      six = [];
      game.clock.jumpTo(tp);
      game.night.god = true;
      Object.assign(stand, huskStand(game.world, wallsAt(game.world, tp, game.run), wallsAt(game.world, after, game.run)));
      at(game, stand.x, stand.z, stand.yaw, 0);
    },
    each(game, progress) {
      if (!spawned) {
        spawned = true;
        const before = new Set(game.night.husks.map((h) => h.id));
        for (let i = 0; i < HUSKS; i++) game.night.debugSpawn(game.player, game.clock.timePoint());
        six = game.night.husks.filter((h) => !before.has(h.id)).map((h) => h.id);
      }
      if (jump !== 'pending' || progress * PHASE_MS < JUMP_AMONG_MS) return;
      let husk: (typeof game.night.husks)[number] | undefined;
      for (const id of six) if ((husk = game.night.husks.find((h) => h.id === id))) break;
      if (!husk) {
        jump = 'none';
        return;
      }
      jump = 'landed';
      const { player } = game;
      if (husk.x !== player.x || husk.z !== player.z) player.yaw = yawToward(husk.x, husk.z, player.x, player.z);
      player.x = husk.x;
      player.z = husk.z;
      player.pitch = 0;
    },
  };
}

/** The most frames maze-night-own waits for the night's own spawn to come before it times what it has. */
const SPAWN_FRAMES = 60;
/** One of the night's own Husks, not a debug Husk (whose ids start at MAX_HUSKS). */
const owned = (h: { id: number }): boolean => h.id < MAX_HUSKS;

/**
 * maze-night-own (Task 9's night-90, named maze-night90 until the night came to hold the twenty people's Husks and not
 * ninety; its history before that is under the old name): the night as a player meets it,
 * the people's Husks who have come (18 of the twenty on day 2 of a new game) standing on their home burrows spread across
 * the maze, with the herd's view cull in. It uses the night's own spawn, not debugSpawn (which brings each Husk out of
 * the burrow nearest the player, a draw worst case that no night is).
 * nightFlow spawns a night once a day (`spawnedFor`), and the scenes before this one have used day 1's, so it jumps to the
 * same hour of day 2: the same world and the same homes, and the game's next update clears the figures that are out and
 * stands tonight's Husks on their homes. `set` waits for that spawn (up to SPAWN_FRAMES frames: until one of the people's
 * Husks is out, since maze-husks leaves its six debug Husks out before it), then
 * CONFIG.HUSK.emerge s and 500 ms more, so the timed window has the herd standing, and the player stands where maze-husks
 * does. It waits on `next`, one frame a call and its time in ms (the page's own frames); never invents a count: the
 * note says how many came out, whatever it is.
 */
export function mazeNightOwnPhase(next: () => Promise<number> = nextFrame): Phase {
  const tp: TimePoint = { day: 2, phase: 'night', t: NIGHTFALL.t };
  const wave2: TimePoint = { day: 2, phase: 'night', t: CONFIG.WAVE_TIMES[1] };
  let out: string | null = null;
  return {
    name: 'maze-night-own',
    note: () => `husks=${out ?? 'pending'}`,
    async set(game) {
      out = null;
      game.clock.jumpTo(tp);
      game.night.god = true;
      const stand = huskStand(game.world, wallsAt(game.world, tp, game.run), wallsAt(game.world, wave2, game.run));
      at(game, stand.x, stand.z, stand.yaw, 0);
      for (let i = 0; i < SPAWN_FRAMES && !game.night.husks.some(owned); i++) await next();
      const from = await next();
      for (let now = from; now - from < CONFIG.HUSK.emerge * 1000 + 500; ) now = await next(); // they rise (emerge), then stand a moment
      out = `${game.night.husks.length}/${HUSK_COUNT}`;
    },
  };
}

// --- The redesign's sights (the forgotten names): the glow, the burrow, the exit's stand --------------------------------

/** The days glowNight looks through: about one night in four glows (core/glow), so a seed is not looked through further. */
export const GLOW_DAYS = 40;

/** The first of `days` days whose night `seed`'s roots glow on, and the night's second its glow starts (glowStart); null with none. */
export function glowNight(seed: number, days: number = GLOW_DAYS): { day: number; start: number } | null {
  for (let day = 1; day <= days; day++) {
    const start = glowStart(seed, day);
    if (start !== null) return { day, start };
  }
  return null;
}

/** How far into maze-glow's timed window (ms) the glow starts: its first green frame and its fade in are timed, never settled away. */
export const GLOW_IN_MS = 1000;

/**
 * maze-glow (spec 7.2): maze-night-own's night, from its stand, on the first night the seed's roots glow (glowNight: day 5
 * on the bench's seed), the night's own Husks out on their homes. `set` waits on the clock until the glow is SETTLE_MS
 * and GLOW_IN_MS off, so it starts GLOW_IN_MS into the timed window: the frame its green bodies first draw in, its two
 * seconds of fade in and then its full level are all timed. That first frame is not a by-design one (no markMs): a long
 * one there is a program the warm-up did not compile. Read it beside maze-night-own, the same night without the glow.
 * A seed with no glow night in GLOW_DAYS has nothing to time, and the row says VOID.
 */
export function mazeGlowPhase(next: () => Promise<number> = nextFrame): Phase {
  let glow: { day: number; start: number } | null = null;
  let out: string | null = null;
  return {
    name: 'maze-glow',
    note: () => `husks=${out ?? 'pending'} glow=${glow ? `day${glow.day}@${glow.start}s` : 'none'}`,
    verdict: () => ({
      line: glow ? `the glow of day ${glow.day}'s night, from ${GLOW_IN_MS} ms into the window; Husks out ${out ?? 'pending'}` : 'no glow',
      voided: glow ? null : `no night of the first ${GLOW_DAYS} glows on this seed`,
    }),
    async set(game) {
      out = null;
      glow = glowNight(game.seed);
      if (!glow) return;
      const lead = (SETTLE_MS + GLOW_IN_MS) / 1000;
      // The Husks rise at NIGHTS.riseAt whatever the glow's hour, and the glow never starts before they stand (core/glow).
      const tp: TimePoint = { day: glow.day, phase: 'night', t: Math.max(CONFIG.NIGHTS.riseAt, glow.start - lead - CONFIG.HUSK.emerge) };
      const wave2: TimePoint = { day: glow.day, phase: 'night', t: CONFIG.WAVE_TIMES[1] };
      game.clock.jumpTo(tp);
      game.night.god = true;
      const stand = huskStand(game.world, wallsAt(game.world, tp, game.run), wallsAt(game.world, wave2, game.run));
      at(game, stand.x, stand.z, stand.yaw, 0);
      const from = await next();
      // Frames until the glow is `lead` s off by the game's clock; never longer than that takes with the clock running.
      for (let now = from; game.clock.timePoint().t < glow.start - lead && now - from < (glow.start - tp.t) * 1000; ) now = await next();
      out = `${game.night.husks.filter(owned).length}/${HUSK_COUNT}`;
    },
  };
}

/** Frames the way down may take: the burrow's beat sees you below on the game's next step, and its props are drawn from then. */
export const DOWN_FRAMES = 30;

/** Whether `_cut/` is drawn: the burrow's beat shows its cave (the `burrow` prop) only once it has seen you below. */
const caveShown = (game: Game): boolean => game.storySystem.props().some((p) => p.id === 'burrow');

/**
 * Takes the player down into `_cut/` as the lift's ride down leaves them (beta stage 07, story/beats/lift's `ride`: its
 * `place` cue): stood in the car at the bottom (story/cutBeds BOTTOM, the landing by the sign), facing north, the
 * ride's shaft scene not played (no row or shot here is of the shaft). The way down before the lift (Pell's mouth and
 * its `goDown` use) is gone since stage 07, and no beat hears that use now. On the game's next step the burrow's beat
 * sees you below, as it does after a ride: the cave, its beds and sleepers, the sign and the two machines are its own
 * props, and its rules hold (the lantern at any hour while its oil lasts, no sleep). Throws when the cave is not drawn
 * within DOWN_FRAMES frames. dev/shots' `_cut/` views go down by it too.
 */
export async function goBelow(game: Game, next: () => Promise<number> = nextFrame): Promise<void> {
  at(game, BOTTOM.x, BOTTOM.z, 0, 0);
  for (let i = 0; i < DOWN_FRAMES && !caveShown(game); i++) await next();
  if (!caveShown(game)) throw new Error('the way down into _cut/ was not taken');
}

/** How far before the heart, on the way in, the burrow scene stands: the movies' own eye on it (scenes/endingsOut's heart(-3)). */
export const HEART_BACK = 3;
/** Where the old movies on the heart (dev/shots' end7 and end20 sights) stand: HEART_BACK m before the heart, facing it. The heart faces north, so the way in is south of it. */
export function heartStand(): Spot {
  const heart = heartSpot();
  return { x: heart.x - Math.sin(heart.yaw) * HEART_BACK, z: heart.z + Math.cos(heart.yaw) * HEART_BACK, yaw: heart.yaw };
}

/** How far behind the heart room's middle (story/burrow heartSpot, where its two machines stand either side) the `_cut/` row stands. */
export const ROOM_BACK = 2.5;
/**
 * Where the `_cut/` row (and dev/shots' burrow-heart) stands: the heart room's far end, ROOM_BACK m north of its middle,
 * facing its door (south): the terminal and the console in front (their screens face north), the door and the passage
 * beyond. Out of every bed's reach as you stand there by day with the lantern lit (story/cutBeds bedStirRadius): NPC_10's
 * bed lies just outside the door, nearer heartStand than that reach.
 */
export function roomStand(): Spot {
  const heart = heartSpot();
  return { x: heart.x, z: heart.z - ROOM_BACK, yaw: Math.PI };
}

/**
 * burrow (beta spec §8.4): down in `_cut/` at noon, taken down as the lift's ride leaves you (goBelow), the lantern lit
 * (it burns at any hour below, on 90 s of oil: the scene is over in 10), stood at roomStand: a full turn there, across
 * the two machines, the heart room's roots, its door and the passage back past NPC_10's bed, the ten sleeping in their
 * beds by day. Below, the frame is lit as the held night whatever the hour (game/below), so its far plane is the
 * night's; above, the day goes on (the people at their work in the base), as it does for a player who goes down by
 * day. A way down not taken times nothing of `_cut/`, and the row says VOID.
 */
export function burrowPhase(next: () => Promise<number> = nextFrame): Phase {
  let below = 'pending';
  return {
    name: 'burrow',
    note: () => `below=${below}`,
    verdict: () => ({
      line: `down in _cut/ at noon, the lantern lit, at the heart room's far end ${ROOM_BACK} m behind its machines: a full turn`,
      voided: below === 'yes' ? null : `not below the roots: ${below}`,
    }),
    async set(game) {
      below = 'pending';
      game.clock.jumpTo({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
      try {
        await goBelow(game, next);
        const stand = roomStand();
        at(game, stand.x, stand.z, stand.yaw, 0);
        game.night.lanternOn = true;
        below = 'yes';
      } catch (e) {
        below = e instanceof Error ? e.message : String(e);
      }
    },
    each: (game, progress) => void (game.player.yaw = roomStand().yaw + progress * 2 * Math.PI), // a full turn
  };
}

/** How far to either side of the door's axis exit-stand's look swings, in radians: out to the back arc's last Husk (38°), so both arcs' ends cross the middle of the view. */
export const STAND_LOOK = STAND.step * 5;
/** The crowd's pace on its way out, in m/s (a walk: story/scene's ACTOR_SPEED), and how far behind the one before each of them sets off, in metres along their way. */
export const CROWD_SPEED = ACTOR_SPEED;
export const CROWD_GAP = 1.6;
/** What exit-stand says of its crowd on its row: in play a walker's own Husk is down, so the twenty and the whole crowd are never out together. */
export const STAND_CROWD = "everyone walking out past you at once, each on their own way (more than play has: there a walker's Husk is down)";

/**
 * `d` m along `way` (a polyline's x, z pairs), facing along the leg it is on; held at the way's end once it is there.
 * It reads those numbers and writes `out`, which it returns: no object a frame.
 */
export function alongWay<T extends { x: number; z: number; yaw: number }>(way: ArrayLike<number>, d: number, out: T): T {
  const legs = way.length / 2 - 1;
  let left = Math.max(0, d);
  for (let k = 0; k < legs; k++) {
    const ax = way[2 * k], az = way[2 * k + 1], bx = way[2 * k + 2], bz = way[2 * k + 3];
    const len = Math.hypot(bx - ax, bz - az);
    if (left > len && k < legs - 1) {
      left -= len;
      continue;
    }
    const f = len > 0 ? Math.min(1, left / len) : 1;
    out.x = ax + (bx - ax) * f;
    out.z = az + (bz - az) * f;
    out.yaw = yawToward(ax, az, bx, bz);
    return out;
  }
  out.x = way[0];
  out.z = way[1];
  return out;
}

/**
 * exit-stand (spec 8.1): the stand at the exit door, after the story's films, whose fourth is the ending: the door is
 * down and the slope beyond it shown, and the run is drawn in the morning's light to its end (Game's beyondShown), as
 * the stand finds it. All twenty Husks stand on their two arcs on the landing (story/exitStand's standLayout, stood by
 * NightFlow.standAll as the exit's beat cues them), and the player stands in the doorway where the beat puts them, the
 * look swinging across the arcs and back, as an aim does (the stand lets the player do nothing else). The night's own
 * Husks are cleared first, as the beat's `husks` cue clears them. Fewer than twenty stood, and the row says VOID.
 * The crowd walks out with them: everyone with a memory (MEMORY_PEOPLE, the nineteen), from their place in the block
 * behind the player, each on the way a freed person takes (walkOutRoute: through the door beside you, along the wall,
 * then out across the grass), CROWD_GAP m apart along it and at a walk, the front of the block furthest on. They are
 * staged as a scene stages its actors (the people's `scene` layer), their poses written each frame and never remade.
 * That is more than the stand ever has at once (STAND_CROWD), so the row is its upper bound.
 */
export function exitStandPhase(next: () => Promise<number> = nextFrame): Phase {
  let stood = 'pending', yaw = 0;
  /** The crowd: each one's way out (x, z pairs) and the pose staged for them. */
  let crowd: { way: Float64Array; pose: StagePose }[] = [];
  const walk = (progress: number): void => {
    const walked = (progress * PHASE_MS * CROWD_SPEED) / 1000;
    for (let k = 0; k < crowd.length; k++) alongWay(crowd[k].way, walked + (crowd.length - 1 - k) * CROWD_GAP, crowd[k].pose);
  };
  return {
    name: 'exit-stand',
    note: () => `standing=${stood} walking=${crowd.length}`,
    verdict: () => ({
      line: `the twenty stood beyond the open door, in the ending's light; ${STAND_CROWD}`,
      voided: stood === `${STAND_HUSKS.length}/${STAND_HUSKS.length}` ? null : `standing ${stood}`,
    }),
    async set(game) {
      stood = 'pending';
      game.clock.jumpTo(NIGHTFALL);
      game.night.god = true;
      const exit = game.view.scene.getObjectByName('exit') as ExitProp | undefined;
      if (typeof exit?.setOpen === 'function') exit.setOpen(1); // down already, by the ending's film: said again for a film that failed
      const layout = standLayout(game.world.exit, game.seed, STAND_HUSKS, MEMORY_PEOPLE);
      yaw = layout.you.yaw;
      at(game, layout.you.x, layout.you.z, yaw, 0);
      for (let i = 0; i < CLEAR_FRAMES; i++) await next(); // the night's own rise at the first step after the jump, if they have not this day
      game.night.clear();
      game.night.standAll(layout.husks, standLook);
      // A figure the pool has not back yet stands as soon as it has: one a film let go that is still sinking (a film
      // that failed part-way may leave some). Asked again each frame, for no longer than a sink takes.
      if (game.night.standingCount < STAND_HUSKS.length) {
        for (let now = await next(), until = now + SUNK_MS; now < until && game.night.standingCount < STAND_HUSKS.length; now = await next()) game.night.standAll(layout.husks, standLook);
      }
      stood = `${game.night.standingCount}/${STAND_HUSKS.length}`;
      crowd = layout.people.map((p) => ({
        way: Float64Array.from(walkOutRoute(game.world.exit, p).flatMap((q) => [q.x, q.z])),
        pose: { id: p.id, x: p.x, z: p.z, yaw: p.yaw, motion: 'walk' },
      }));
      walk(0);
      game.peopleSystem.stage('scene', crowd.map((c) => c.pose));
    },
    each(game, progress) {
      game.player.yaw = yaw + Math.sin(progress * 2 * Math.PI) * STAND_LOOK;
      walk(progress);
    },
  };
}

/**
 * The story's scenes the story phase films (C9), in order, each one a scene the story still plays: Found (the opening),
 * the gun taken from the box (the stolen-gun line's start), the sealed door's scene (played when the root wall over it
 * has burnt), the exit door opening on the twenty Husks, then ending 8's movie (the maker's house, everyone walking out).
 * The trap's burn (huskBurns) was the second until the trap went from play: no beat cues it now.
 */
const STORY_FILMS = ['found', 'gunTaken', 'coreDoor', 'ending', 'end8'] as const satisfies readonly SceneId[];
type StoryFilm = (typeof STORY_FILMS)[number];
/** How long a film may take to start, and to run on past its own length, before the story phase notes it and goes on. */
export const FILM_WAIT_MS = 10_000;
/** Frames a night film's set-up runs after its clock jump before it clears the Husks: the night's own spawn comes at the first step after it (nightFlow.sync), as in dev/shots' jump. */
const CLEAR_FRAMES = 3;
/**
 * How a film went, for the story phase's note and its row: to come (or playing), watched to its end, skipped (an anchor
 * it could not place), never started, not ended in time, or thrown (its set-up or its play failed; `why` says how).
 */
type FilmEnd = 'pending' | 'end' | 'skipped' | 'unstarted' | 'unended' | 'threw';
/** Everyone out: the roll ending 8's movie is filmed with (story/movies: its crowd is whoever walked out). */
const ALL_OUT: Ending = { out: MEMORY_PEOPLE, stayed: [], lost: [] };

/** Where and when the story phase films a scene (filmSet). */
interface FilmSet {
  tp: TimePoint;
  call: SceneCall;
  /** Where the player stands for it: the maze's near detail follows them. */
  stand: Spot;
  /** The exit door is down before it plays (the ending, as the run's panel win leaves it, and ending 8's movie after it). */
  door?: true;
  /** The Husks stood for it (the ending: the twenty beyond the door, which its beat's `husks` cue stands with the scene). */
  husks?: StandLayout['husks'];
}

/**
 * Where and when the story phase films `id`, as its beat plays it: the clock, the scene's call with the beat's own site,
 * and where the player stands.
 * - Found at a New Game's start (continueTime: day 1's morning), the player at SPAWN by the hatch, the watchers across
 *   the base as the opening's cue names them (WATCHERS).
 * - The gun taken at the same hour, on the box by the Chart House door, the player where the box is used (gunBox.ts's cue).
 * - The rest at nightfall. The sealed door's scene on the socket's spot (roots.ts's cue: fire.ts's socketSite).
 * - The ending on the exit's own sites (exit.ts's cue: exitSites), the player in the exit cell facing out, the door down
 *   and the twenty Husks stood beyond it, in the final run's held night (Game draws it in the morning's light from the
 *   frame after the slope first shows).
 * - Ending 8's movie on its own site (story/movies' movieSite, everyone out), the player in the doorway where the
 *   stand leaves them, the door down and no Husk standing: they are all down by then.
 */
function filmSet(world: Game['world'], seed: number, id: StoryFilm): FilmSet {
  switch (id) {
    case 'found':
      return { tp: continueTime(0), call: { id, site: { crowd: WATCHERS } }, stand: { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw } };
    case 'gunTaken': {
      const { spot } = boxSite();
      return { tp: continueTime(0), call: { id, site: { box: spot } }, stand: spot };
    }
    case 'coreDoor': {
      const { spot } = socketSite(world);
      return { tp: NIGHTFALL, call: { id, site: { socket: spot } }, stand: spot };
    }
    case 'ending': {
      const site = exitSites(world.exit), centre = cellCenter(world.exit.cell);
      const { husks } = standLayout(world.exit, seed, STAND_HUSKS, []);
      return { tp: NIGHTFALL, call: { id, site }, stand: { x: centre.x, z: centre.z, yaw: site.exit!.yaw }, door: true, husks };
    }
    case 'end8':
      return { tp: NIGHTFALL, call: { id, site: movieSite(8, world, undefined, ALL_OUT) }, stand: standLayout(world.exit, seed, STAND_HUSKS, []).you, door: true };
  }
}

/**
 * Real ms the figures a set-up lets go are given to sink: render/husk's SINK_SECONDS and a little. A stood figure sinks
 * on the game's clock, and the pool has it back only once it is under; a film holds that clock, so one let go as a film
 * starts stays part-way down all through it (the first run of these films drew ending 8's movie with the twenty a third
 * up, and the stand after it found two figures free: standing 2/20).
 */
export const SUNK_MS = SINK_SECONDS * 1000 + 400;

/**
 * Puts the run where `set` films: the player stood at its spot and the clock jumped to its time; after a night jump,
 * CLEAR_FRAMES frames and the night's Husks cleared, so the films time the story's pieces and not a herd's rise
 * (maze-night-own times that). The exit door is down first for a film that needs it, and the film's own Husks stood:
 * the ending's twenty, and none for any other. The twenty are let go as the film after the ending is set up, and it
 * waits SUNK_MS for them to be under: in play they are all down before any ending's movie.
 */
async function setUp(game: Game, set: FilmSet): Promise<void> {
  at(game, set.stand.x, set.stand.z, set.stand.yaw, 0);
  game.clock.jumpTo(set.tp);
  if (set.tp.phase === 'night') {
    await frames(CLEAR_FRAMES);
    game.night.clear();
  }
  if (set.door) {
    const exit = game.view.scene.getObjectByName('exit') as ExitProp | undefined;
    if (typeof exit?.setOpen !== 'function') throw new Error('the exit door is not in the scene');
    exit.setOpen(1);
  }
  const up = game.night.standingCount;
  game.night.standAll(set.husks ?? [], standLook);
  if (game.night.standingCount < up) for (let now = await nextFrame(), until = now + SUNK_MS; now < until; ) now = await nextFrame();
}

/** One film's account: how it went (and why, if it threw), and its timed frames and worst one, as collectCourse timed them. */
interface FilmAccount {
  id: SceneId;
  end: FilmEnd;
  why: string;
  frames: number;
  worstMs: number;
}

const filmNote = (f: FilmAccount): string => `${f.id}=${f.end}${f.why ? `(${f.why})` : ''},${f.frames}f,${f.worstMs.toFixed(2)}ms`;

/**
 * story (C9): five of the story's scenes, filmed in turn through the run's own cutscene player as a player sees them,
 * each from 0 to its end on the frames' real seconds (dev/shots' filmScene, but never held): Found (the opening), the
 * gun taken from the box, the sealed door's scene, the ending (the exit door opening on the twenty) and ending 8's
 * movie (STORY_FILMS).
 * - `set` puts the run where Found films, and the bench's settle follows. The course then plays the films, each
 *   one after the first set up (setUp) and settled for SETTLE_MS, untimed, first.
 * - collectCourse times only the frames a film is on screen in (`timing`), and hands each to the film's account
 *   (`timed`): the row's frames are the films' frames, exactly.
 * - While the course runs the story never hears one of these films end (filmScene's rule: it would follow Found
 *   with Rook's talk, and the ending's end ends the run).
 * - A film that throws, never starts or never ends is noted, and the course goes on to the next: it never throws
 *   itself, so the bench's earlier rows still print. A film that will not end of itself (stale) is run to its end in the
 *   frame it plays, as filmScene releases its held one: the player's advance is wrapped for that, and only once one has
 *   gone stale. Its hooks are put back after, unless a stale film is still queued or playing (its row says so).
 * - `verdict` puts each film's note on a row of its own under the story's row, and VOID on the row itself (benchLines)
 *   for any film that did not run to its end.
 * Last in PHASES but for exit-stand, as once the ending's slope has shown the run is drawn in the morning's light to its end.
 */
export function storyPhase(
  name = 'story', ids: readonly SceneId[] = STORY_FILMS, setOf: (game: Game, id: SceneId) => FilmSet = (game, id) => filmSet(game.world, game.seed, id as StoryFilm),
): Phase {
  const films: FilmAccount[] = ids.map((id) => ({ id, end: 'pending', why: '', frames: 0, worstMs: 0 }));
  /** The film the course is on, from just before it is asked for until it is seen over: its frames on screen are its takes. */
  let filming: FilmAccount | null = null;
  /** The films asked for that will not end of themselves (unstarted, unended, or thrown on after asking), until they end. */
  const stale = new Set<SceneId>();
  const threw = (f: FilmAccount, e: unknown): void => {
    f.end = 'threw';
    f.why = e instanceof Error ? e.message : String(e);
    console.warn(`[shiftwall] the bench's story phase: ${f.id} threw`, e);
  };
  return {
    name,
    films: ids,
    note: () => films.map((f) => (f.end === 'pending' ? `${f.id}=pending` : filmNote(f))).join(' '),
    verdict() {
      const off = films.filter((f) => f.end !== 'end').map((f) => `${f.id} ${f.end}${f.why ? `: ${f.why}` : ''}`);
      if (stale.size > 0) off.push(`still queued or playing: ${[...stale].join(', ')}`);
      return { line: `films ${films.map(filmNote).join(' ')}`, voided: off.length > 0 ? off.join('; ') : null };
    },
    async set(game) {
      for (const f of films) Object.assign(f, { end: 'pending' satisfies FilmEnd, why: '', frames: 0, worstMs: 0 });
      filming = null;
      stale.clear();
      game.night.god = true;
      try {
        await setUp(game, setOf(game, ids[0]!));
      } catch (e) {
        threw(films[0], e);
      }
    },
    course: (game) => ({
      timing: () => filming !== null && game.cutscene.playingId === filming.id,
      timed(ms) {
        if (!filming) return;
        filming.frames++;
        filming.worstMs = Math.max(filming.worstMs, ms);
      },
      async run() {
        const cut = game.cutscene, { onDone } = cut;
        let own: Game['cutscene']['advance'] | null = null; // the player's advance, once a stale film is to be run out
        let now = 0;
        const tick = async (): Promise<number> => (now = await nextFrame());
        const settle = async (ms: number): Promise<void> => {
          for (const from = await tick(); now - from < ms; ) await tick();
        };
        const goneStale = (f: FilmAccount): void => {
          stale.add(f.id);
          if (own) return;
          const advance = (own = cut.advance);
          cut.advance = (realDt) => advance.call(cut, cut.playingId !== null && stale.has(cut.playingId) ? Number.MAX_SAFE_INTEGER : realDt);
        };
        cut.onDone = (id, skipped, ended) => {
          const f = films.find((x) => x.id === id);
          if (!f) return onDone?.(id, skipped, ended);
          if (f.end === 'pending') f.end = skipped ? 'skipped' : 'end';
          stale.delete(id);
        };
        const film = async (f: FilmAccount, first: boolean): Promise<void> => {
          let asked = false;
          try {
            const set = setOf(game, f.id);
            if (!first) {
              await setUp(game, set);
              await settle(SETTLE_MS);
            }
            const lengthMs = sceneFor(f.id).length * 1000;
            filming = f;
            cut.play(set.call);
            asked = true;
            for (let from = now, shown = false; f.end === 'pending'; ) {
              await tick();
              if (cut.playingId === f.id) shown = true;
              else if (shown || f.end !== 'pending') break; // it ended, watched or skipped: onDone said how
              if (!shown && now - from > FILM_WAIT_MS) f.end = 'unstarted';
              else if (now - from > lengthMs + FILM_WAIT_MS) f.end = 'unended';
            }
          } catch (e) {
            threw(f, e);
          } finally {
            filming = null;
            if (asked && (f.end === 'unstarted' || f.end === 'unended' || f.end === 'threw')) goneStale(f);
          }
        };
        try {
          await tick();
          for (const [i, f] of films.entries()) if (f.end === 'pending') await film(f, i === 0);
        } catch (e) {
          threw(films.find((f) => f.end === 'pending') ?? films[films.length - 1], e); // never thrown on: the earlier rows still print
        } finally {
          filming = null;
          if (stale.size === 0) {
            cut.onDone = onDone;
            if (own) cut.advance = own;
          }
        }
      },
    }),
  };
}

export const PHASES: readonly Phase[] = [
  {
    name: 'base-noon',
    set(game) {
      game.clock.jumpTo({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
      at(game, 0, 6, 0, 0); // the spawn
    },
    each: (game, progress) => void (game.player.yaw = progress * 2 * Math.PI), // a full turn
  },
  {
    name: 'maze-nightfall',
    async set(game) {
      game.clock.jumpTo(NIGHTFALL);
      game.night.god = true;
      const cell = cellIdx(MID, CONFIG.YARD_MIN - 1); // just outside the north gate
      const { x, z } = cellCenter(cell);
      at(game, x, z, corridorYaw(wallsAt(game.world, NIGHTFALL, game.run), cell), 0);
      await frames(3); // the night's Husks rise at the first step; the extra ones would be cleared by it
      for (let i = 0; i < HUSKS; i++) game.night.debugSpawn(game.player, game.clock.timePoint());
    },
  },
  {
    name: 'base-dusk',
    set(game) {
      game.clock.jumpTo({ day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 });
      at(game, FIRESIDE.x, FIRESIDE.z, yawToward(FIRESIDE.x, FIRESIDE.z, CAMPFIRE.x, CAMPFIRE.z), -0.12);
    },
  },
  mazeRunPhase(),
  huskWavePhase(),
  mazeNightOwnPhase(),
  mazeGlowPhase(),
  burrowPhase(),
  storyPhase(), // after every scene with a light of its own: once the ending's slope has shown, the run keeps its morning light to the run's end (Game's beyondShown)
  exitStandPhase(), // after the story: the stand is in that light, at the door the ending left down
];

/** gate-out (W-MU): the Yard cells it walks before the gate, the first a few cells inside it, and the maze cells it walks on past the gate's outer cell. */
export const GATE_OUT_YARD = 3;
export const GATE_OUT_MAZE = 3;
/** Day 1's noon, base-noon's own hour, well before the runners are back (CONFIG.RUNNERS.back): urgency 0 through the settle and the window. */
const GATE_OUT_AT: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY / 2 };

/**
 * gate-out's walk: GATE_OUT_YARD cells of the Yard straight up the north-south cross path to the north gate, the last
 * of them the Yard's edge row, then the gate's outer cell and GATE_OUT_MAZE more into the maze, the way maze-run's
 * sprint sets off from there (sprintPath, never back through the gate). Shorter in the maze if it meets a dead end.
 */
export function gateOutPath(walls: Walls): number[] {
  const yard = Array.from({ length: GATE_OUT_YARD }, (_, k) => cellIdx(MID, CONFIG.YARD_MIN + GATE_OUT_YARD - 1 - k));
  return [...yard, ...sprintPath(walls, cellIdx(MID, CONFIG.YARD_MIN - 1), GATE_OUT_MAZE, 'S')];
}

/**
 * gate-out (W-MU; rulings R35, R38): the music at a gate crossing, for the graphics session's timing of the music on
 * weak machines, music on against music off. By day at urgency 0 the player settles in the Yard a few cells inside the
 * north gate (gateOutPath's first cell, facing it); in the timed window they walk out through the gate at the game's
 * walking speed (CONFIG.PLAYER.walk) and on into the maze, then stand (timedOnly). The music director counts the new
 * place PLACE_HOLD s after the crossing (R18), and the maze music's first play builds its bank then, inside the window.
 * - The mark (markMs) is the build's frame. The bank is built in the game's callback, before the bench's (splitMark), so
 *   the first `each` to read a new AudioEngine.mazeBuiltAt (the dev hook's mazeBuiltAt) is in the build's own frame k,
 *   whose interval k carries its cost. splitMark gives interval i + 1 for a mark made in callback i, so the mark is put
 *   between the starts of callbacks k - 2 and k - 1, on neither, whatever the rounding of their sums.
 * - Music off builds nothing: no mark, and the row stands (the off arm). The sound is read at the window's first frame
 *   and again after it: either arm is void unless both reads are running (the sounds share the context, so like for
 *   like means both arms run it; a suspended context renders nothing, and its clock stands still), and music on with
 *   no build is void too. The verdict says why, with no double quote in it (the BENCH line's JSON travels in a log).
 * - Run only when named (?bench=1&scene=gate-out: benchScenes), never in PHASES' run, whose scenes and numbers stay as
 *   they were. `set` makes the path's centres; `each` reads them, the engine's two numbers and, on the window's first
 *   frame, the sound's state, making no object a frame.
 */
export function gateOutPhase(): Phase {
  let centres: Float64Array = new Float64Array(0);
  let audio: Game['audio'] | null = null;
  const here = { x: 0, z: 0, yaw: 0 };
  /** Where the walk crosses the gate line, ms into the window: the Yard's cells less half of one, at a walk. */
  const crossMs = (((GATE_OUT_YARD - 0.5) * CONFIG.CELL) / CONFIG.PLAYER.walk) * 1000;
  /** The timed frames seen, the window times (ms) of the last two, and the build stamp at the window's first. */
  let seen = 0, prev = 0, prev2 = 0, before: number | null = null;
  /** The sound's state at the window's first frame (null before it): with the one after the window, both must be running. */
  let startState: string | null = null;
  /** The mark for splitMark (Infinity: none), and the build's frame (its window time, ms) and nodes, once seen. */
  let markAt = Infinity, builtMs: number | null = null, nodes = 0;
  const music = (): 'on' | 'off' => (audio?.musicEnabled ? 'on' : 'off');
  const sound = (): string => audio?.state ?? 'none';
  return {
    name: 'gate-out',
    timedOnly: true,
    markMs: () => markAt,
    note: () => `music=${music()} sound=${sound()} built=${seen === 0 ? 'pending' : builtMs === null ? 'none' : `${Math.round(builtMs)}ms`}`,
    verdict() {
      const on = music() === 'on', state = sound();
      const head = `music ${music()}, sound ${state}: out of the gate at ${Math.round(crossMs)} ms; `;
      const line =
        builtMs === null
          ? `${head}no maze bank built${on ? ' in the window' : ', as music off has it'}`
          : `${head}the maze music's first play built its ${nodes} nodes in the frame at ${Math.round(builtMs)} ms (the jump row above is that frame, not a refill)`;
      const from = startState ?? 'none';
      let voided: string | null = null;
      if (from !== 'running' || state !== 'running') {
        voided =
          `the sound was ${from} at the window's start and ${state} after it, not running throughout: its audio thread is not in` +
          ' all these frames, and a stopped clock never counts the place, so neither arm compares (a bench Chrome needs' +
          ' --autoplay-policy=no-user-gesture-required)';
      } else if (on && builtMs === null) voided = 'music on, but no maze bank built in the window';
      return { line, voided };
    },
    set(game) {
      audio = game.audio;
      seen = prev = prev2 = nodes = 0;
      before = builtMs = startState = null;
      markAt = Infinity;
      game.clock.jumpTo(GATE_OUT_AT);
      centres = pathCentres(gateOutPath(wallsAt(game.world, GATE_OUT_AT, game.run)));
      alongPath(centres, 0, here);
      at(game, here.x, here.z, here.yaw, 0);
    },
    each(game, progress) {
      const ms = progress * PHASE_MS, built = game.audio.mazeBuiltAt;
      if (seen++ === 0) {
        before = built; // the window's first frame: a build before it is not the window's
        startState = game.audio.state;
      } else if (builtMs === null && built !== before) {
        markAt = (prev2 + prev) / 2;
        builtMs = ms;
        nodes = game.audio.mazeNodes;
      }
      prev2 = prev;
      prev = ms;
      // alongPath runs at a sprint: where it is at this share of `ms` is where a walk is at `ms`.
      alongPath(centres, (ms * CONFIG.PLAYER.walk) / CONFIG.PLAYER.sprint, here);
      game.player.x = here.x;
      game.player.z = here.z;
      game.player.yaw = here.yaw;
      game.player.pitch = 0;
    },
  };
}

/**
 * What the base-music scene reads of the page's music and does to it: main.ts hands it to runBench on the dev server only
 * (BenchOptions.music), as the loader and the director live in main.ts, not on Game (ruling R43). Never a production build's.
 */
export interface BenchMusic {
  /** Lifts the hold on the run's own arm (benchHoldsMusicArm): the game's next frame arms the loader through its own path. */
  arm(): void;
  /**
   * The base piece wanted and due at once: the director's live "music on" path (setEnabled off, then on: R23). Only with
   * music on, as with it off this would turn the director on.
   */
  dueNow(): void;
  /** The base piece playing (its index), or null (MusicDirector.playingPiece). */
  playing(): number | null;
  /** When piece `i`'s last load got its bytes and its decode (PieceLoader.stamps), performance.now() ms. */
  stamps(i: number): PieceStamps;
  /** How many pieces there are (PieceLoader.count). */
  count: number;
}

/** What runBench was given to hand the scenes, for the run: null on a page that gave none. */
let benchMusic: BenchMusic | null = null;

/** Sets the music hooks the scenes use (runBench does, from its options); null for none. */
export function setBenchMusic(music: BenchMusic | null): void {
  benchMusic = music;
}

/** Day 1's noon, base-noon's own hour: a base piece is wanted by day in the Yard, urgency 0 across the window and the 135 s after it (see basePhase). */
const BASE_MUSIC_AT: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY / 2 };

/**
 * base-music (W-MU; rulings R43, R44): the base music's own cost, for the graphics session's timing on weak machines,
 * music on against music off. The player settles at the spawn in the Yard at noon and stands there. With music on, `set`
 * makes a piece due at once (BenchMusic.dueNow) while the loader is still held (the page holds the run's own arm for a
 * scene flagged holdsMusicArm, benchHoldsMusicArm), so it starts as soon as it has loaded. On the timed window's first
 * frame `each` reads the start state and lifts the hold (BenchMusic.arm), which the game's next frame answers by arming
 * the loader: the arm, the fetch and the decode of one piece fall inside the window, then its steady play.
 * - Each piece's stamps (PieceLoader.stamps) are read every frame: a fetchedAt or decodedAt that was null at the window's
 *   first frame and is set now is kept as ms into the window, and so is the frame the director's playingPiece goes from
 *   null to a piece. All three are on one clock, performance.now() (the stamps' own), counted from the window's first
 *   frame, the one that lifts the hold: about one frame after the bench's own window start, and the play is read at the
 *   frame that saw it, not at the director's call.
 * - The mark (markMs) is the frame that saw the decode, at gate-out's midpoint (splitMark: see gateOutPhase), on the
 *   bench's frame clock (rAF), not on performance.now(). The decode's own continuation task runs between frames, and
 *   lengthens interval k - 1 (the frame before the one that saw it), so what it costs the main thread can land in
 *   worstOtherMs, not in the jump row, which is frame k: the director's play and the voice it builds.
 * - The off arm runs the same window and lifts the hold too (the loader arms; music off wants nothing), and never calls
 *   dueNow. The sound is read at the window's first frame and after it: either arm is void unless both are running, and
 *   music on with nothing decoded in the window is void too. No double quote in the verdict (the BENCH line's JSON travels in a log).
 * - The noon start puts the 135 s the graphics session stays on after the window across CONFIG.RUNNERS.back (about 445 s):
 *   the speed-up begins there, but a player in the Yard has the base cue throughout, and the director's `quiet` is set
 *   only on coming home from the maze, so a base piece in the Yard plays on (pinned in benchBaseMusic.test.ts).
 * - Run only when named (?bench=1&scene=base-music: benchScenes). `each` makes no object a frame: the stamps are read
 *   from the loader's own, and the start flags are kept in arrays made once, in `set`.
 */
export function basePhase(): Phase {
  let audio: Game['audio'] | null = null;
  let hook: BenchMusic | null = null;
  /** Per piece: whether its bytes (fetchedAt) and its decode (decodedAt) were stamped at the window's first frame (1) or not (0). */
  let wasFetched = new Uint8Array(0), wasDecoded = new Uint8Array(0);
  /** The timed frames seen, the window times (ms) of the last two, and the window's start (performance.now() ms). */
  let seen = 0, prev = 0, prev2 = 0, startAt = 0;
  /** The sound's state at the window's first frame (null before it): with the one after the window, both must be running. */
  let startState: string | null = null;
  /** Whether a piece was already playing at the window's first frame (then none starts in it). */
  let wasPlaying = false;
  /** The mark for splitMark (Infinity: none), the piece that loaded (-1: none) and its times (ms into the window, -1: none). */
  let markAt = Infinity, piece = -1, fetchedMs = -1, decodedMs = -1, playMs = -1;
  const music = (): 'on' | 'off' => (audio?.musicEnabled ? 'on' : 'off');
  const sound = (): string => audio?.state ?? 'none';
  const ms = (v: number): string => (v < 0 ? 'none' : `${Math.round(v)}ms`);
  return {
    name: 'base-music',
    timedOnly: true,
    holdsMusicArm: true,
    markMs: () => markAt,
    note: () => `music=${music()} sound=${sound()} piece=${piece < 0 ? 'none' : piece} fetched=${ms(fetchedMs)} decoded=${ms(decodedMs)} playing=${ms(playMs)}`,
    verdict() {
      const on = music() === 'on', state = sound();
      const head = `music ${music()}, sound ${state}: `;
      const line =
        decodedMs < 0
          ? `${head}no base piece decoded${on ? ' in the window' : ', as music off has it'}`
          : `${head}base piece ${piece}: fetched at ${ms(fetchedMs)}, decoded at ${ms(decodedMs)}, playing at ${ms(playMs)} into the window (the jump row above is the decode's frame)`;
      const from = startState ?? 'none';
      let voided: string | null = null;
      if (hook === null) voided = 'the page gave the scene no music hooks (BenchOptions.music)';
      else if (from !== 'running' || state !== 'running') {
        voided =
          `the sound was ${from} at the window's start and ${state} after it, not running throughout: the piece's fetch, decode` +
          ' and play are not on a running audio thread in all these frames, so neither arm compares (a bench Chrome needs' +
          ' --autoplay-policy=no-user-gesture-required)';
      } else if (on && decodedMs < 0) voided = 'music on, but no base piece decoded in the window';
      return { line, voided };
    },
    set(game) {
      audio = game.audio;
      hook = benchMusic;
      seen = prev = prev2 = startAt = 0;
      startState = null;
      wasPlaying = false;
      markAt = Infinity;
      piece = fetchedMs = decodedMs = playMs = -1;
      wasFetched = new Uint8Array(hook?.count ?? 0);
      wasDecoded = new Uint8Array(hook?.count ?? 0);
      game.clock.jumpTo(BASE_MUSIC_AT);
      at(game, 0, 6, 0, 0); // the spawn, in the Yard, as base-noon has it
      if (hook && game.audio.musicEnabled) hook.dueNow(); // the piece is wanted and due while the loader is still held
    },
    each(game, progress) {
      const m = hook;
      if (m === null) return;
      const now = progress * PHASE_MS;
      if (seen++ === 0) {
        startAt = performance.now();
        startState = game.audio.state;
        wasPlaying = m.playing() !== null;
        for (let i = 0; i < m.count; i++) {
          wasFetched[i] = m.stamps(i).fetchedAt === null ? 0 : 1; // a stamp from before the window is not the window's
          wasDecoded[i] = m.stamps(i).decodedAt === null ? 0 : 1;
        }
        m.arm(); // last: the game's next frame arms the loader
      } else {
        for (let i = 0; i < m.count; i++) {
          if (piece >= 0 && i !== piece) continue; // one piece loads at a time (R37)
          const stamped = m.stamps(i);
          if (fetchedMs < 0 && wasFetched[i] === 0 && stamped.fetchedAt !== null) {
            piece = i;
            fetchedMs = Math.max(0, stamped.fetchedAt - startAt);
          }
          if (decodedMs < 0 && wasDecoded[i] === 0 && stamped.decodedAt !== null) {
            piece = i;
            decodedMs = Math.max(0, stamped.decodedAt - startAt);
            markAt = (prev2 + prev) / 2; // as gate-out's build: on neither of the callbacks either side, whatever the rounding
          }
        }
        if (playMs < 0 && !wasPlaying && m.playing() !== null) playMs = performance.now() - startAt;
      }
      prev2 = prev;
      prev = now;
    },
  };
}

/**
 * grey (beta stage 09): out in the grey zone (game/grey, through a hole as stage 08's ways out put you there), stood in
 * the middle of the five worlds' arc with MAZE!! there too (all five seen), the look a full turn: every world near enough
 * for its diorama to be drawn, the wall far behind, the most the zone ever draws at once. Run only when named
 * (?bench=1&scene=grey: benchScenes; SCENE=grey scripts/bench.sh low).
 */
export function greyPhase(): Phase {
  return {
    name: 'grey',
    set(game) {
      game.clock.jumpTo({ day: 1, phase: 'day', t: CONFIG.DAY / 2 });
      at(game, 0, 6, 0, 0); // the spawn: where the trip home would put you
      game.grey.enterGrey({ x: 0, z: 6, yaw: 0, way: 'hole' });
      game.story.grey.seen = [...FIVE];
      at(game, GREY_ORIGIN.x, GREY_ORIGIN.z - 560, 0, 0);
    },
    each: (game, progress) => void (game.player.yaw = progress * 2 * Math.PI), // a full turn
  };
}

/** Beta stage 12's heaviest ending scene of each kind: Everyone's walk out (Stay) and Shelved's supper (Dev). */
export const ENDINGS_B_FILMS = ['end.all', 'end.axed'] as const satisfies readonly SceneId[];

/**
 * endings-b (beta stage 12): ENDINGS_B_FILMS filmed once each as the story phase films its own, at their endings' sites
 * (Game.lastNights.siteFor: the exit's places, your room, the hatch, the crowd), the player in your room. Both at
 * nightfall on day 1 (Everyone's comes at night 7's dawn in play; a jump to it would run the week and its deadline).
 * Run only when named (?bench=1&scene=endings-b; SCENE=endings-b scripts/bench.sh low).
 */
export function endingsBPhase(): Phase {
  return storyPhase('endings-b', ENDINGS_B_FILMS, (game, id) => ({
    tp: NIGHTFALL,
    call: { id, site: game.lastNights.siteFor(id.slice('end.'.length) as BookId) },
    stand: { x: ROOM_WAKE.x, z: ROOM_WAKE.z, yaw: ROOM_WAKE.yaw },
  }));
}

/**
 * The scenes run only when named, never in PHASES' run, whose scenes, order and numbers W1 and W2 compare: gate-out and
 * base-music. A page names one with ?bench=1&scene=<name> (benchScenes), and it runs alone.
 */
export const NAMED_SCENES: readonly Phase[] = [/* @__PURE__ */ gateOutPhase(), /* @__PURE__ */ basePhase(), /* @__PURE__ */ greyPhase(), /* @__PURE__ */ endingsBPhase()]; // pure: a build that never reads NAMED_SCENES drops the scenes

/**
 * Whether the page names a scene that holds the run's own music arm back (Phase.holdsMusicArm): main.ts holds it before
 * it starts the run, so the scene can lift it inside its timed window (BenchMusic.arm). False for no scene or any other.
 */
export function benchHoldsMusicArm(search: string): boolean {
  const name = new URLSearchParams(search).get('scene');
  return NAMED_SCENES.some((p) => p.name === name && p.holdsMusicArm === true);
}

/**
 * The scenes a bench page runs: PHASES itself when it names none (no ?scene=), or the one of NAMED_SCENES that ?scene=
 * names, alone; null for any other name (PHASES' scenes lean on the ones before them, so none of them runs alone).
 */
export function benchScenes(search: string): readonly Phase[] | null {
  const name = new URLSearchParams(search).get('scene');
  if (name === null) return PHASES;
  const scene = NAMED_SCENES.find((p) => p.name === name);
  return scene ? [scene] : null;
}

/** What the page logs after `BENCH `: the start, each scene and what each was drawn with, in the order of PHASES. */
export interface BenchReport {
  preset: string;
  start: StartReport;
  phases: PhaseReport[];
  checks: PhaseCheck[];
}

/**
 * The rows scripts/bench.sh prints, one place for them: the start row, the header, and a row a scene. A scene with a
 * mark gets two: its own, whose worst_ms is the worst of the other frames, then its by-design frame on a row of its own.
 * A void scene says VOID and why on its own row, after its fps; a scene with a verdict line gets it on a row under its own.
 */
export function benchLines(report: BenchReport): string[] {
  const { start: s } = report;
  const name = report.preset.padEnd(7);
  const ms = (v: number | null): string => (v === null ? 'never (60 s cap)' : `${v} ms`);
  const lines = [
    `${name} start            settled ${ms(s.settledMs)} from before the build, ${ms(s.afterStartMs)} from start(); long tasks ${s.longTasks} (${s.longTaskMs} ms)`,
    `${name} scene            frames   avg_ms   p95_ms worst_ms     fps`,
  ];
  report.phases.forEach((p, i) => {
    const c = report.checks[i];
    const fps = p.avgMs > 0 ? (1000 / p.avgMs).toFixed(1) : '-';
    const worst = p.worstOtherMs ?? p.worstMs;
    const voided = p.voided === undefined ? '' : `   VOID (${p.voided})`;
    lines.push(
      `${name} ${p.name.padEnd(16)} ${String(p.frames).padStart(6)} ${p.avgMs.toFixed(2).padStart(8)} ${p.p95Ms.toFixed(2).padStart(8)} ${worst.toFixed(2).padStart(8)} ${fps.padStart(7)}${voided}` +
        `   drawn ${c.drawn}, ${c.megapixels} MP, ${c.husks} husks, calls ${c.calls ? `${c.calls.avg} avg ${c.calls.max} max` : '-'}, tris ${c.triangles.avg} avg ${c.triangles.max} max, packed ${c.packed.avg} avg ${c.packed.max} max | budget ${c.pixelBudget} MP, shadows ${c.shadows}, grass ${c.grass}, limit ${c.fpsLimit}, dynres ${c.dynamicRes}`,
    );
    if (p.p99Ms !== undefined) lines[lines.length - 1] += `, p99 ${p.p99Ms.toFixed(2)} ms`;
    if (p.markMs !== undefined) lines.push(`${name} ${p.name} jump ${p.markMs} ms (the near detail's full refill, by design: never a regression)`);
    if (p.line !== undefined) lines.push(`${name} ${p.name} ${p.line}`);
  });
  return lines;
}

/**
 * Puts the result's rows on the page itself, in one `<pre>` over the canvas, so a device run (an iPad, a laptop with no
 * DevTools open) is read, or photographed, from the screen. The rows are the run's own numbers (benchLines): text only.
 */
export function showResult(doc: Pick<Document, 'createElement' | 'body'>, lines: readonly string[]): void {
  const pre = doc.createElement('pre');
  pre.id = 'bench-result';
  pre.textContent = lines.join('\n');
  pre.style.cssText =
    'position:fixed;top:0;left:0;max-width:100vw;max-height:100vh;overflow:auto;margin:0;padding:8px;box-sizing:border-box;' +
    'z-index:2147483647;background:rgba(0,0,0,0.88);color:#fff;font:11px/1.4 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;';
  doc.body.append(pre);
}

export interface BenchOptions {
  /** The preset's name, for the log. */
  preset: string;
  /** Begun (beginStart) before the run was built. */
  watch: StartWatch;
  /** The graphics values in force now (GraphicsController.effective). */
  effective(): Readonly<Effective>;
  /** The page's music, for a scene that times it (base-music): given on the dev server only (main.ts). */
  music?: BenchMusic;
}

/**
 * Readies a run that has just been started, before its first frame: the opening and the first night's scene are marked
 * seen, as dev/shots' prepare does, so no story scene films (and no talk holds) over a scene the bench times. The story
 * cues Found on the run's first frame, then Rook's talk after it, and the first night's scene at
 * its first night; a mission marked here is never cued. The run is the bench's alone, so there is no undoing it.
 */
/**
 * How long (ms, on the frames' own clock) a New Game's opening black may take to lift: at most ui/overlays' WAIT_MAX and
 * WAIT_SHOWN, then its hold and fade back (about 11 s). A time, not a count of frames: the black runs on real seconds,
 * and the bench's frames are uncapped, where the 720 frames this once was (twelve seconds at 60 a second) went by in
 * about 2 s on Low with the black still up, and the bench threw before its first scene.
 */
export const OPENING_MS = 12_000;

/**
 * Readies a fresh run's beta opening for a dev page (beta stage 01, §2, §16): the test begun, as the player's first
 * input begins it (game/testStart), so day 1's clock runs and two still minutes never reach No Response (an ending,
 * whose black stops every step after it) under the rows or the pictures; then the New Game's opening black (S2
 * open.black, `Test #n started.`) waited out, since no step of play runs under a blackout (Game's step returns). Before
 * it, a view or row that needs the story's step (the way down, a climb) found none. Throws when the black has not
 * lifted within OPENING_MS.
 */
export async function pastOpening(game: Pick<Game, 'testStart' | 'ui'>, next: () => Promise<number> = nextFrame): Promise<void> {
  game.testStart.step(1, 0, true);
  if (!game.ui.blackout.active) return;
  const from = await next();
  for (let now = from; game.ui.blackout.active && now - from < OPENING_MS; ) now = await next();
  if (game.ui.blackout.active) throw new Error('the opening black did not lift');
}

export function prepareBench(game: Game): void {
  for (const id of ['trailer', 'night1'] as const) completeMission(game.people, id, 1); // trailer first: night1 waits on it
}

/**
 * The frame intervals (ms) of a scene's own course (Phase.course), from now until it has run: only the frames it times
 * (Course.timing, asked as each frame ends), each told to the course (Course.timed), `stats` hearing those same frames,
 * and `drawn` counting the renderer's frames in them. The first frame only starts the clock, as collect's does, and the
 * course starts in it. A course that throws stops the frames, and its throw is thrown on (the story's never throws).
 */
export async function collectCourse(course: Course, stats: FrameStats & { drawn: number }): Promise<number[]> {
  const out: number[] = [];
  const { info } = stats.renderer;
  let prev = await nextFrame(), frame = info.render.frame, over = false;
  const done = course.run().finally(() => void (over = true));
  done.catch(() => undefined); // a course that throws stops the frames, then throws below
  while (!over) {
    const now = await nextFrame(), drawn = info.render.frame;
    if (course.timing()) {
      const ms = now - prev;
      out.push(ms);
      course.timed(ms);
      stats.drawn += drawn - frame;
      tallyFrame(info, stats.calls, stats.tris);
      if (stats.herd) stats.packed.push(stats.herd.count);
    }
    prev = now;
    frame = drawn;
  }
  await done;
  return out;
}

/**
 * Runs the benchmark on a run that has just been started (call it straight after `startRun`, whose `game.start()` is
 * the moment `afterStartMs` counts from): the start's report, then each scene after SETTLE_MS of settling, for
 * PHASE_MS (story: over its own course, collectCourse). Logs `BENCH {preset, start, phases, checks, lines}`, shows the
 * same rows on the page (showResult), and returns the scenes.
 */
export async function runBench(game: Game, options: BenchOptions): Promise<PhaseReport[]> {
  setBenchMusic(options.music ?? null); // for the scenes that read it
  try {
    return await runScenes(game, options);
  } finally {
    // However the run ended (a throw in prepareBench, measureStart, a scene's `set`, or a scene that never reached its
    // window's first frame), the page's music hold is lifted: the page's music is never left dead. After a run that did
    // lift it, the hook only clears a flag that is already clear: it arms nothing itself (main.ts's hook).
    benchMusic?.arm();
  }
}

/** runBench's run of the scenes, apart so that runBench lifts the music hold whatever this does. */
async function runScenes(game: Game, { preset, watch, effective }: BenchOptions): Promise<PhaseReport[]> {
  prepareBench(game); // before the first frame, which is when the story cues Found
  const start = await measureStart(watch, performance.now());
  await pastOpening(game); // the start measured first: the opening black is part of it, as a player's
  const phases: PhaseReport[] = [];
  const checks: PhaseCheck[] = [];
  const { renderer } = game.view;
  const scenes = benchScenes(location.search); // PHASES, unless the page names a scene run only when named (gate-out)
  if (!scenes) console.error(`[shiftwall] bench: ?scene= must be ${NAMED_SCENES.map((p) => p.name).join(' or ')}, or left out for every scene`);
  for (const phase of scenes ?? []) {
    await phase.set(game);
    const each = phase.each && ((p: number): void => phase.each?.(game, p));
    await collect(SETTLE_MS, phase.timedOnly ? undefined : each);
    const drawnBefore = renderer.info.render.frame;
    const calls: number[] = [], tris: number[] = [], packed: number[] = []; // once a scene, ahead of the timed window
    const herd = herdMeshOf(game.view.scene);
    const stats = { renderer, calls, tris, packed, herd, drawn: 0 };
    console.log(stepLine(phase.name, game, phase.note?.()));
    const intervals = phase.course ? await collectCourse(phase.course(game), stats) : await collect(PHASE_MS, each, stats);
    console.log(stepLine(phase.name, game, phase.note?.()));
    const report = summarise(phase.name, intervals);
    const mark = phase.markMs?.();
    if (mark !== undefined) {
      const { markMs, worstOtherMs } = splitMark(intervals, mark);
      // markMs is null when the game drew the jump in no frame of the window: then there is no jump row.
      if (markMs !== null) Object.assign(report, { markMs: round2(markMs), worstOtherMs: round2(worstOtherMs) });
    }
    const verdict = phase.verdict?.();
    if (verdict) Object.assign(report, { line: verdict.line }, verdict.voided === null ? {} : { voided: verdict.voided });
    phases.push(report);
    const { width, height } = renderer.domElement;
    const { shadows, pixelBudget, fpsLimit, dynamicRes, grass } = effective();
    checks.push({
      drawn: phase.course ? stats.drawn : renderer.info.render.frame - drawnBefore,
      megapixels: round2((width * height) / 1e6),
      husks: game.night.husks.length,
      calls: callsOf(calls),
      triangles: callsOf(tris),
      packed: callsOf(packed),
      shadows, pixelBudget, fpsLimit, dynamicRes, grass,
    });
  }
  const report: BenchReport = { preset, start, phases, checks };
  const lines = benchLines(report);
  console.log(`BENCH ${JSON.stringify({ ...report, lines })}`);
  showResult(document, lines); // once, at the run's end: the same rows, for a device run read without DevTools
  return phases;
}
