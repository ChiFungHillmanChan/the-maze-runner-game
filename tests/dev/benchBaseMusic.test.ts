import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { urgencyAt } from '../../src/audio/musicCue';
import { MusicDirector, type MusicFrame, type MusicOut } from '../../src/audio/musicDirector';
import type { PieceSource, PieceStamps } from '../../src/audio/musicLoader';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import type { Game } from '../../src/game/Game';
import {
  ENDINGS_B_FILMS, NAMED_SCENES, PHASES, PHASE_MS, SETTLE_MS, basePhase, benchHoldsMusicArm, benchLines, benchScenes, runBench, setBenchMusic, splitMark,
  type BenchMusic, type BenchOptions, type BenchReport, type Phase, type PhaseCheck,
} from '../../src/dev/bench';
import { completeMission } from '../../src/story/missions';
import { source } from './mainPages';

// base-music (W-MU, rulings R43 and R44): the scene the graphics session times the base music's arm, fetch and decode with, run only when named.

// runBench's own run of a scene is driven below with a stand-in for the run; its two opening missions need no real people.
vi.mock('../../src/story/missions', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/story/missions')>()), completeMission: vi.fn() }));

/** What base-music reads of the engine: the music setting and the sound's state. */
interface Sound { musicEnabled: boolean; state: string }

/** The hook calls, each with the callback it was made in (-1 before the window: `set`). */
interface Calls { dueNow: number[]; arm: number[] }

/** When the stand-in's piece lands, ms into the window (null: it never does), and which piece. */
interface Loading { piece: number; fetchAt: number | null; decodeAt: number | null; playAt: number | null; stale?: boolean }

const PIECES = 4;
const NOON = CONFIG.DAY / 2;
const WINDOW_AT = 123_456; // performance.now() ms at the window's start, whatever it is
const DECODE_FRAME_MS = 45; // the callback that plays the decoded piece

/** A stand-in for the run base-music is set on: the clock's jumps, the player, and the engine's reads. */
function baseGame(sound: Partial<Sound> = {}) {
  const jumps: TimePoint[] = [];
  const player = { x: 5, z: 5, yaw: 0.5, pitch: 0.3 };
  const audio: Sound = { musicEnabled: true, state: 'running', ...sound };
  const game = { clock: { jumpTo: (tp: TimePoint) => void jumps.push(tp) }, player, audio } as unknown as Game;
  return { game, jumps, player, audio };
}

/**
 * The page's music hooks as main.ts gives them, over a stand-in loader whose stamps `land` writes as the window's time
 * passes; `at` is the callback the window is in (-1 before it).
 */
function hooks(loading: Loading) {
  const calls: Calls = { dueNow: [], arm: [] };
  const state = { at: -1, ms: 0, playing: null as number | null };
  const stamps: { fetchedAt: number | null; decodedAt: number | null }[] = Array.from({ length: PIECES }, () => ({ fetchedAt: null, decodedAt: null }));
  if (loading.stale) Object.assign(stamps[1]!, { fetchedAt: 11, decodedAt: 12 }); // an earlier load of another piece, before the window
  const music: BenchMusic = {
    arm: () => void calls.arm.push(state.at),
    dueNow: () => void calls.dueNow.push(state.at),
    playing: () => state.playing,
    stamps: (i): PieceStamps => stamps[i]!,
    count: PIECES,
  };
  /** The loader's work as of window time `ms`: the stamps are performance.now() times, as the loader's are. */
  const land = (ms: number): { decoded: boolean } => {
    const p = stamps[loading.piece]!;
    if (loading.fetchAt !== null && ms >= loading.fetchAt && p.fetchedAt === null) p.fetchedAt = WINDOW_AT + loading.fetchAt;
    let decoded = false;
    if (loading.decodeAt !== null && ms >= loading.decodeAt && p.decodedAt === null) {
      p.decodedAt = WINDOW_AT + loading.decodeAt;
      decoded = true;
    }
    if (loading.playAt !== null && ms >= loading.playAt) state.playing = loading.piece;
    return { decoded };
  };
  return { music, calls, state, land, stamps };
}

/** A base-music scene set on `game` with `music` as the page's hooks, as runBench sets it before its settle. */
function setBase(game: Game, music: BenchMusic | null): Phase {
  setBenchMusic(music);
  const phase = basePhase();
  void phase.set(game);
  return phase;
}

afterEach(() => {
  setBenchMusic(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * collect's frames, stood in for, as gate-out's test has them: interval k is callback k's cost. In each frame the
 * game's callback runs first: the loader's stamps land (hooks().land), and the callback that plays the decoded piece
 * costs DECODE_FRAME_MS. Then the bench's `each` (never in callback 0, which only starts the clock), told the window time
 * give or take `jitter` ms (the bench's frame clock, `rafSkew` ms off the performance clock, to show the loader's times
 * do not lean on it). performance.now() reads 0 (WINDOW_AT) at the first `each`, the frame that lifts the hold, and the
 * stamps land on that clock: `fetchAt` and the rest are ms after it.
 */
function playWindow(
  phase: Phase, { game }: ReturnType<typeof baseGame>, h: ReturnType<typeof hooks>, frame: (k: number) => number,
  { jitter = 0, rafSkew = 0, during = (_k: number): void => undefined } = {},
) {
  const intervals: number[] = [];
  const now = vi.spyOn(performance, 'now');
  let origin = 0;
  for (let k = 0, t = 0; t < PHASE_MS; k++) {
    during(k);
    h.state.at = k;
    let cost = frame(k);
    if (k === 1) origin = t + jitter;
    if (h.land(k === 0 ? -1 : t - origin).decoded) cost = DECODE_FRAME_MS;
    if (k > 0) {
      const ms = t + (k % 2 ? jitter : -jitter);
      now.mockReturnValue(WINDOW_AT + ms - origin);
      phase.each!(game, (ms + rafSkew) / PHASE_MS);
    }
    intervals.push(cost);
    t += cost;
  }
  return intervals;
}

test('base-music runs only when named (?bench=1&scene=base-music), alone, after gate-out; PHASES and its order are unchanged', () => {
  expect(PHASES.map((p) => p.name)).toEqual(['base-noon', 'maze-nightfall', 'base-dusk', 'maze-run', 'maze-husks', 'maze-night-own', 'maze-glow', 'burrow', 'story', 'exit-stand']);
  expect(NAMED_SCENES.map((p) => p.name)).toEqual(['gate-out', 'base-music', 'grey', 'endings-b']); // beta stage 09: the grey zone's; 12: the endings'
  expect(benchScenes('?bench=1&preset=low')).toBe(PHASES);
  const named = benchScenes('?bench=1&preset=low&scene=base-music');
  expect(named).toHaveLength(1);
  expect(named![0]).toBe(NAMED_SCENES[1]);
  expect(named![0]!.name).toBe('base-music');
  for (const bad of ['?scene=base', '?scene=base-noon', '?scene=BASE-MUSIC', '?scene=base-music,gate-out']) expect(benchScenes(bad), bad).toBeNull();
  // Only base-music holds the run's music arm, and only a page naming it says so.
  expect(NAMED_SCENES.filter((p) => p.holdsMusicArm).map((p) => p.name)).toEqual(['base-music']);
  expect(PHASES.filter((p) => p.holdsMusicArm)).toHaveLength(0);
  expect(benchHoldsMusicArm('?bench=1&preset=low&scene=base-music')).toBe(true);
  expect(benchHoldsMusicArm('?scene=base-music')).toBe(true);
  for (const no of ['', '?bench=1&preset=low', '?bench=1&scene=gate-out', '?scene=', '?scene=nonsense', '?scene=BASE-MUSIC', '?scene=base-noon']) {
    expect(benchHoldsMusicArm(no), no).toBe(false);
  }
});

test('base-music `set`: noon, the Yard at the spawn, urgency 0 through the settle; dueNow with music on only, and no arm', () => {
  for (const musicEnabled of [true, false]) {
    const { game, jumps, player } = baseGame({ musicEnabled });
    const h = hooks({ piece: 2, fetchAt: 300, decodeAt: 1000, playAt: 1000 });
    const phase = setBase(game, h.music);
    expect(phase.name).toBe('base-music');
    expect(phase.timedOnly).toBe(true); // the settle only stands; `each` is the window's alone
    expect(phase.holdsMusicArm).toBe(true);
    expect(jumps).toEqual([{ day: 1, phase: 'day', t: NOON }]);
    expect(urgencyAt(jumps[0]!)).toBe(0);
    expect(urgencyAt({ ...jumps[0]!, t: NOON + (SETTLE_MS + PHASE_MS) / 1000 })).toBe(0);
    expect(player).toEqual({ x: 0, z: 6, yaw: 0, pitch: 0 });
    expect(isYard(worldToCell(player.x, player.z))).toBe(true);
    expect(h.calls.dueNow, `music ${musicEnabled}`).toEqual(musicEnabled ? [-1] : []); // only with music on: off, it would turn the director on
    expect(h.calls.arm).toEqual([]); // never in `set`, nor in the settle (no `each` runs there)
  }
});

test('base-music lifts the hold once, on the timed window\'s first frame, on both arms; the player stays put', () => {
  for (const musicEnabled of [true, false]) {
    const g = baseGame({ musicEnabled });
    const h = hooks({ piece: 2, fetchAt: 300, decodeAt: 1000, playAt: 1000 });
    const phase = setBase(g.game, h.music);
    const at = { ...g.player };
    expect(h.calls.arm).toEqual([]);
    playWindow(phase, g, h, () => 1000 / 60);
    expect(h.calls.arm, `music ${musicEnabled}`).toEqual([1]); // the first `each` is in callback 1 (callback 0 only starts the clock)
    expect(h.calls.dueNow).toEqual(musicEnabled ? [-1] : []); // before the arm, never in the window
    expect(g.player).toEqual(at);
  }
});

test('base-music: the fetch, the decode and the play, in ms into the window; the decode\'s frame is the mark, at any frame rate', () => {
  const rates: [string, (k: number) => number][] = [
    ['60 fps', () => 1000 / 60], ['120 fps', () => 1000 / 120], ['30 fps', () => 1000 / 30], ['uneven', (k) => (k % 3 === 0 ? 21 : 12.5)],
  ];
  for (const [name, frame] of rates) {
    for (const jitter of [0, 1e-6]) {
      const g = baseGame();
      const h = hooks({ piece: 2, fetchAt: 400, decodeAt: 1700, playAt: 1900 });
      const phase = setBase(g.game, h.music);
      expect(phase.note!()).toBe('music=on sound=running piece=none fetched=none decoded=none playing=none');
      const intervals = playWindow(phase, g, h, frame, { jitter });
      expect(intervals.filter((v) => v === DECODE_FRAME_MS), name).toHaveLength(1);
      const k = intervals.indexOf(DECODE_FRAME_MS);
      const others = Math.max(...intervals.filter((_, i) => i !== k));
      expect(splitMark(intervals, phase.markMs!()), `${name}, jitter ${jitter}`).toEqual({ markMs: DECODE_FRAME_MS, worstOtherMs: others });
      // The note and the line carry the stamps' own ms after the first frame; the play is the first frame (a callback with an `each`) at or after 1900.
      let playFrom = 0, t = 0;
      for (let i = 0; i < intervals.length; i++) {
        if (i > 0 && playFrom === 0 && t - intervals[0]! >= 1900) playFrom = t - intervals[0]!;
        t += intervals[i]!;
      }
      const note = phase.note!();
      expect(note).toMatch(/^music=on sound=running piece=2 fetched=400ms decoded=1700ms playing=\d+ms$/);
      const playing = Number(/playing=(\d+)ms/.exec(note)![1]);
      expect(Math.abs(playing - playFrom)).toBeLessThanOrEqual(1);
      expect(phase.verdict!()).toEqual({
        line: `music on, sound running: base piece 2: fetched at 400ms, decoded at 1700ms, playing at ${playing}ms into the window (the jump row above is the decode's frame)`,
        voided: null,
      });
    }
  }
});

test('base-music ignores a stamp from before the window (an earlier load), and the fetch landing before the first frame is not the window\'s', () => {
  const g = baseGame();
  const h = hooks({ piece: 2, fetchAt: 400, decodeAt: 1700, playAt: 1700, stale: true });
  const phase = setBase(g.game, h.music);
  playWindow(phase, g, h, () => 1000 / 60);
  expect(phase.note!()).toMatch(/^music=on sound=running piece=2 fetched=400ms decoded=1700ms playing=\d+ms$/); // piece 2, not piece 1's stamps
  // The piece's bytes came before the window, its decode inside it: the fetch is none, the decode is the window's.
  const early = baseGame();
  const e = hooks({ piece: 3, fetchAt: 0, decodeAt: 1200, playAt: 1200 });
  e.stamps[3]!.fetchedAt = WINDOW_AT - 50;
  const before = setBase(early.game, e.music);
  playWindow(before, early, e, () => 1000 / 60);
  expect(before.note!()).toMatch(/^music=on sound=running piece=3 fetched=none decoded=1200ms playing=\d+ms$/);
  expect(before.verdict!().line).toContain('base piece 3: fetched at none, decoded at 1200ms');
  expect(before.verdict!().voided).toBeNull();
});

test('base-music\'s voids: the sound not running at the start or after, on both arms; music on and nothing decoded; music off is no void', () => {
  const reason = (from: string, to: string): string =>
    `the sound was ${from} at the window's start and ${to} after it, not running throughout: the piece's fetch, decode and play are not on a running audio thread in all these frames, so neither arm compares (a bench Chrome needs --autoplay-policy=no-user-gesture-required)`;
  for (const musicEnabled of [true, false]) {
    const arm = musicEnabled ? 'music on' : 'music off';
    const loads = musicEnabled ? { piece: 0, fetchAt: 400, decodeAt: 1700, playAt: 1700 } : { piece: 0, fetchAt: null, decodeAt: null, playAt: null };
    const run = (sound: Partial<Sound>, during?: (k: number, g: ReturnType<typeof baseGame>) => void) => {
      const g = baseGame({ ...sound, musicEnabled });
      const h = hooks(loads);
      const phase = setBase(g.game, h.music);
      playWindow(phase, g, h, () => 1000 / 60, { during: (k) => during?.(k, g) });
      return { g, phase };
    };
    // Never ran: suspended throughout.
    const held = run({ state: 'suspended' }).phase;
    expect(held.verdict!().voided, arm).toBe(reason('suspended', 'suspended'));
    // Resumed mid-window: running after it, but not at its start.
    const resumed = run({ state: 'suspended' }, (k, g) => void (k === 30 && (g.audio.state = 'running'))).phase;
    expect(resumed.verdict!().voided, arm).toBe(reason('suspended', 'running'));
    // Running at the start, interrupted by the end.
    const { g: later, phase: dropped } = run({});
    later.audio.state = 'interrupted';
    expect(dropped.verdict!().voided, arm).toBe(reason('running', 'interrupted'));
    for (const v of [held, resumed, dropped].map((p) => p.verdict!())) {
      expect(v.voided, arm).not.toContain('"');
      expect(v.line, arm).not.toContain('"');
    }
  }
  // Asked with no window run: void, its start read as none.
  const none = setBase(baseGame().game, hooks({ piece: 0, fetchAt: null, decodeAt: null, playAt: null }).music);
  expect(none.verdict!().voided).toBe(reason('none', 'running'));
  // Music on, the sound running throughout, but nothing decoded in the window (the fetch may have come): void, and no mark.
  const on = baseGame();
  const oh = hooks({ piece: 1, fetchAt: 600, decodeAt: null, playAt: null });
  const slow = setBase(on.game, oh.music);
  const intervals = playWindow(slow, on, oh, () => 1000 / 60);
  expect(splitMark(intervals, slow.markMs!()).markMs).toBeNull();
  expect(slow.note!()).toBe('music=on sound=running piece=1 fetched=600ms decoded=none playing=none');
  expect(slow.verdict!()).toEqual({
    line: 'music on, sound running: no base piece decoded in the window',
    voided: 'music on, but no base piece decoded in the window',
  });
  // Music off: nothing loads, the loader armed and the director wants nothing; the row stands.
  const off = baseGame({ musicEnabled: false });
  const fh = hooks({ piece: 0, fetchAt: null, decodeAt: null, playAt: null });
  const quiet = setBase(off.game, fh.music);
  const offIntervals = playWindow(quiet, off, fh, () => 1000 / 60);
  expect(splitMark(offIntervals, quiet.markMs!()).markMs).toBeNull();
  expect(fh.calls.arm).toEqual([1]);
  expect(fh.calls.dueNow).toEqual([]);
  expect(quiet.note!()).toBe('music=off sound=running piece=none fetched=none decoded=none playing=none');
  expect(quiet.verdict!()).toEqual({ line: 'music off, sound running: no base piece decoded, as music off has it', voided: null });
  // A page that gave the scene no hooks: void, never a throw.
  const bare = baseGame();
  const nothing = setBase(bare.game, null);
  expect(() => playWindow(nothing, bare, hooks({ piece: 0, fetchAt: null, decodeAt: null, playAt: null }), () => 1000 / 60)).not.toThrow();
  expect(nothing.verdict!().voided).toBe('the page gave the scene no music hooks (BenchOptions.music)');
});

test('base-music `set` clears what the last window did, so a second run starts clean and marks its own decode', () => {
  const g = baseGame();
  const h = hooks({ piece: 2, fetchAt: 400, decodeAt: 1700, playAt: 1700 });
  const phase = setBase(g.game, h.music);
  playWindow(phase, g, h, () => 1000 / 60);
  expect(phase.note!()).not.toContain('piece=none');
  expect(splitMark(Array(400).fill(1000 / 60) as number[], phase.markMs!()).markMs).not.toBeNull(); // a mark from the first window
  // The second run: its own hooks over a loader that has stamped nothing yet, set again on the same scene.
  const again = hooks({ piece: 3, fetchAt: 500, decodeAt: 2100, playAt: 2100 });
  setBenchMusic(again.music);
  void phase.set(g.game);
  expect(phase.note!()).toBe('music=on sound=running piece=none fetched=none decoded=none playing=none');
  expect(splitMark([10, 10, 10, 10], phase.markMs!()).markMs).toBeNull();
  expect(again.calls).toEqual({ dueNow: [-1], arm: [] });
  const intervals = playWindow(phase, g, again, () => 1000 / 60);
  expect(phase.note!()).toMatch(/^music=on sound=running piece=3 fetched=500ms decoded=2100ms playing=\d+ms$/);
  const k = intervals.indexOf(DECODE_FRAME_MS);
  expect(splitMark(intervals, phase.markMs!())).toEqual({ markMs: DECODE_FRAME_MS, worstOtherMs: 1000 / 60 });
  expect(k).toBeGreaterThan(0);
  expect(again.calls.arm).toEqual([1]);
});

test('base-music\'s `each` makes no object a frame: no literal array or object, no new, no spread or template, nothing that makes one', () => {
  const run = source('dev/bench.ts');
  const phase = run.slice(run.indexOf('export function basePhase('), run.indexOf('export const NAMED_SCENES'));
  const from = phase.indexOf('    each(game, progress) {');
  expect(from).toBeGreaterThan(-1);
  const each = phase.slice(from, phase.indexOf('\n    },\n', from)).replace(/\/\/.*$/gm, ''); // its body, comments aside
  expect(each).toContain('m.stamps(i)');
  expect(each).toContain('m.arm();');
  expect(each).toContain('performance.now()');
  expect(each).not.toMatch(/\[\]|\{\s*\w+\s*:/); // no literal array or object a frame
  expect(each).not.toMatch(/\bnew\b|\.\.\.|`|=>|function\b|\.(map|filter|slice|concat|flatMap|forEach)\(|\b(cellCenter|cellXY|pathCentres|wallsAt|sprintPath)\(/); // no closure either
});

test('base-music\'s rows, as benchLines prints them: its row, the jump row (the decode\'s frame), then its verdict line', () => {
  const check: PhaseCheck = {
    drawn: 480, megapixels: 2.87, husks: 0, calls: { avg: 141.3, max: 190 }, triangles: { avg: 1_690_000, max: 1_700_000 }, packed: { avg: 0, max: 0 }, shadows: 'low', pixelBudget: 2, fpsLimit: 0, dynamicRes: false, grass: 'short',
  };
  const line = "music on, sound running: base piece 2: fetched at 400ms, decoded at 1700ms, playing at 1712ms into the window (the jump row above is the decode's frame)";
  const report: BenchReport = {
    preset: 'low', start: { settledMs: 5200, afterStartMs: 4100, longTasks: 3, longTaskMs: 410.5 },
    phases: [{ name: 'base-music', frames: 480, avgMs: 16.7, p95Ms: 18.2, worstMs: 45, markMs: 45, worstOtherMs: 21, line }], checks: [check],
  };
  const lines = benchLines(report);
  expect(lines).toHaveLength(5);
  expect(lines[3]).toBe("low     base-music jump 45 ms (the near detail's full refill, by design: never a regression)");
  expect(lines[4]).toBe(`low     base-music ${line}`);
});

// The director the scene drives: the real MusicDirector over stand-ins for the engine and the loader (R23: setEnabled).

/** A loader whose pieces load when the test says; it records what the director asks of it. */
class Loader implements PieceSource {
  readonly count = PIECES;
  readonly loaded = new Map<number, AudioBuffer>();
  readonly asked: string[] = [];
  /** The piece last asked for. */
  wanted = -1;
  buffer(i: number): AudioBuffer | null { return this.loaded.get(i) ?? null; }
  failed(): boolean { return false; }
  want(i: number): void {
    this.wanted = i;
    this.asked.push(`want ${i}`);
  }
  release(i: number): void { this.asked.push(`release ${i}`); }
  arm(): void { this.asked.push('arm'); }
}

/** The engine's calls the director makes, in order. */
class Out implements MusicOut {
  readonly calls: string[] = [];
  basePlay(_b: AudioBuffer, level: number, fade: number): void { this.calls.push(`basePlay ${level} ${fade}`); }
  baseLevel(level: number, fade: number): void { this.calls.push(`baseLevel ${level} ${fade}`); }
  baseStop(fade: number): void { this.calls.push(`baseStop ${fade}`); }
  mazeMusic(): void { this.calls.push('mazeMusic'); }
  mazeStop(fade: number): void { this.calls.push(`mazeStop ${fade}`); }
  mazeResolve(): void { this.calls.push('mazeResolve'); }
  musicDuck(level: number): void { this.calls.push(`musicDuck ${level}`); }
}

const yardFrame = (now: number, t: number): MusicFrame => ({ now, tp: { day: 1, phase: 'day', t }, place: 'base', zone: 0, talking: false, cutscene: false });

test('base-music\'s dueNow (setEnabled off then on) at the noon start: nothing is playing for the off half to stop, and the piece is due at once', () => {
  const out = new Out(), loader = new Loader();
  const director = new MusicDirector(out, loader, () => 0.5);
  // The run's first seconds, the loader held (nothing loaded): the director has wanted a piece, and none plays.
  for (let s = 0; s < 4; s++) director.update(yardFrame(s, NOON + s));
  expect(director.playingPiece).toBeNull();
  expect(out.calls).toEqual([]); // nothing played, nothing faded
  // dueNow, as main.ts has it.
  loader.asked.length = 0;
  director.setEnabled(false);
  director.setEnabled(true);
  // The off half: halt() fades both voices (the engine's baseStop and mazeStop do nothing with no voice sounding) and ends no piece.
  expect(out.calls).toEqual(['baseStop 1', 'mazeStop 1']);
  expect(director.playingPiece).toBeNull();
  // The wanted piece let go and asked for again; nothing was playing, so none was ended and no gap was drawn.
  expect(loader.asked.filter((a) => a.startsWith('release'))).toHaveLength(1);
  expect(loader.asked.filter((a) => a.startsWith('want'))).toHaveLength(1);
  const wanted = loader.wanted;
  // The window's arm lands, the piece loads, and the very next frame plays it, at full level with its fade-in.
  loader.loaded.set(wanted, { duration: 120 } as AudioBuffer);
  director.update(yardFrame(4, NOON + 4));
  expect(out.calls.at(-1)).toBe('basePlay 1 3');
  expect(director.playingPiece).toBe(wanted);
});

test('base-music\'s tail crosses CONFIG.RUNNERS.back (440 s) in the Yard: a base piece playing there is left alone, and the speed-up starts no quiet', () => {
  expect(NOON + (SETTLE_MS + PHASE_MS) / 1000 + 135).toBeGreaterThan(CONFIG.RUNNERS.back); // the scene's tail crosses it, at about 445 s
  const out = new Out(), loader = new Loader();
  const director = new MusicDirector(out, loader, () => 0.5);
  director.update(yardFrame(0, NOON));
  director.setEnabled(false);
  director.setEnabled(true);
  loader.loaded.set(loader.wanted, { duration: 200 } as AudioBuffer); // longer than the gap to 440 s, to see the crossing with a piece playing
  director.update(yardFrame(1, NOON + 1));
  expect(director.playingPiece).not.toBeNull();
  const played = out.calls.length;
  for (let t = NOON + 2; t < CONFIG.RUNNERS.back + 20; t += 0.5) {
    director.update(yardFrame(t - NOON, t));
  }
  expect(urgencyAt({ day: 1, phase: 'day', t: CONFIG.RUNNERS.back + 5 })).toBeGreaterThan(0); // the speed-up is on by the end of the loop
  expect(director.playingPiece).not.toBeNull(); // still playing, across 440 s
  expect(out.calls.slice(played)).toEqual([]); // not stopped, not re-levelled: the base cue is 1 by day, whatever the urgency
});

test('main.ts holds the run\'s music arm only on the dev server, before startRun, and lifts it from the scene; the production fold is in the expression', () => {
  const main = source('main.ts');
  expect(main).toContain('let benchArmHeld = false;');
  // The sound effects (the Husk's roars, then each ground's steps) are armed first, outside the hold, so a bench page that
  // holds the music's arm still loads them.
  expect(main).toContain('armWhenReady(roars, audio);\n  for (const s of steps) armWhenReady(s, audio);\n  return !(import.meta.env.DEV && benchArmHeld) && armWhenReady(pieces, audio);');
  const page = main.slice(main.indexOf('async function runBenchPage('), main.indexOf('\n}\n', main.indexOf('async function runBenchPage(')));
  expect(page.indexOf('benchArmHeld = bench.benchHoldsMusicArm(location.search);')).toBeGreaterThan(-1);
  expect(page.indexOf('benchArmHeld = bench.benchHoldsMusicArm(')).toBeLessThan(page.indexOf('startRun(bench.BENCH_SLOT'));
  expect(page).toContain('arm: () => void (benchArmHeld = false),');
  expect(page).toContain('music.setEnabled(false);\n        music.setEnabled(true);');
  expect(page).toContain('playing: () => music.playingPiece,');
  expect(page).toContain('stamps: (i) => pieces.stamps(i),');
  expect(page).toContain('count: pieces.count,');
  expect(page).toContain('music: hooks');
  // I1: a start that throws or fails to build leaves no run for runBench to lift the hold, so the page lifts it itself.
  expect(page).toContain('startRun(bench.BENCH_SLOT, bench.BENCH_SEED);\n  } finally {\n    if (!game) benchArmHeld = false;');
  expect(main.match(/benchArmHeld/g)).toHaveLength(5); // the declaration, armMusic, the page's set, the hook's lift, and the failed start's release
});

test('NAMED_SCENES\' scene calls are annotated pure, so a production build drops the scenes (no dev code in the bundle)', () => {
  const bench = source('dev/bench.ts');
  expect(bench).toContain('export const NAMED_SCENES: readonly Phase[] = [/* @__PURE__ */ gateOutPhase(), /* @__PURE__ */ basePhase(), /* @__PURE__ */ greyPhase(), /* @__PURE__ */ endingsBPhase()];'); // beta stage 09: grey; 12: endings-b
  // base-music's void has its own reason, not gate-out's place-counting clause; gate-out's text is untouched.
  const base = bench.slice(bench.indexOf('export function basePhase('), bench.indexOf('export const NAMED_SCENES'));
  expect(base).not.toContain('never counts the place');
  expect(base).toContain("the piece's fetch, decode");
  expect(bench.slice(0, bench.indexOf('export function basePhase(')).match(/a stopped clock never counts the place/g)).toHaveLength(1);
});

test('base-music: fetched, decoded and playing are on performance.now() alone, whatever the bench\'s frame clock says', () => {
  const run = (rafSkew: number) => {
    const g = baseGame();
    const h = hooks({ piece: 2, fetchAt: 400, decodeAt: 1700, playAt: 1900 });
    const phase = setBase(g.game, h.music);
    playWindow(phase, g, h, () => 1000 / 60, { rafSkew });
    return phase.note!();
  };
  expect(run(0)).toMatch(/^music=on sound=running piece=2 fetched=400ms decoded=1700ms playing=\d+ms$/);
  // The rAF-based window time off by 750 ms (and by -50): the three times do not move.
  expect(run(750)).toBe(run(0));
  expect(run(-50)).toBe(run(0));
  // The play is read off performance.now() too, not the frame's rAF ms: in the source, `playMs` is set from it.
  expect(source('dev/bench.ts')).toContain('playMs = performance.now() - startAt;');
  expect(source('dev/bench.ts')).toContain('startAt = performance.now();');
});

/**
 * A run for runBench to run a scene on, with the frame loop stood in for as the game's is: each frame the game's callback
 * runs first, and asks main.ts's armMusic once the hold is lifted (Game.armMusicLater: until it says it is armed), then
 * the bench's. `held` is main.ts's benchArmHeld; `loaderArms` counts the loader's own arm, the fetch's start.
 */
function benchRun(search: string, loading: Loading, sound: Partial<Sound> = {}) {
  const h = hooks(loading);
  const rig = { held: true, loaderArms: 0, settled: false };
  h.music.arm = () => {
    h.calls.arm.push(h.state.at);
    rig.held = false; // main.ts's hook: it clears the flag and does nothing else
  };
  let frameMs = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    queueMicrotask(() => {
      frameMs += 1000 / 60;
      if (!rig.held && !rig.settled) {
        rig.loaderArms++; // the game's next frame: armMusic -> armWhenReady -> the loader arms
        rig.settled = true;
      }
      cb(frameMs);
    });
    return 0;
  });
  vi.stubGlobal('location', { search });
  vi.stubGlobal('document', { createElement: () => ({ style: {} }), body: { append: () => undefined } });
  const g = baseGame(sound);
  const game = {
    ...(g.game as unknown as object),
    clock: { jumpTo: () => undefined, timePoint: () => ({ day: 1, phase: 'day', t: NOON }) },
    view: { renderer: { info: { render: { frame: 0, calls: 1, triangles: 1 } }, domElement: { width: 100, height: 100 } }, scene: { getObjectByName: () => undefined } },
    systems: [], cutscene: { filming: () => false }, night: { husks: [] },
    // Beta 15c: the bench begins the test and waits out the opening black after the start's measure (dev/bench pastOpening).
    testStart: { step: () => undefined }, ui: { blackout: { active: false } },
  } as unknown as Game;
  const options = {
    preset: 'low', watch: { t0: 0, tasks: [], observer: null }, music: h.music,
    effective: () => ({ shadows: 'low', pixelBudget: 2, fpsLimit: 0, dynamicRes: false, grass: 'short' }),
  } as unknown as BenchOptions;
  const frames = async (n: number): Promise<void> => {
    for (let i = 0; i < n; i++) await new Promise((done) => requestAnimationFrame(done));
  };
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  return { h, rig, game, options, frames };
}
const NONE: Loading = { piece: 0, fetchAt: null, decodeAt: null, playAt: null };

test('runBench lifts the music hold however the run ends (I1): a throw in prepareBench, in a scene\'s `set`, or none at all', async () => {
  // A throw in prepareBench: no scene ever ran, and the hold is lifted once; the game's next frame arms the loader.
  const a = benchRun('?bench=1&preset=low&scene=base-music', NONE);
  vi.mocked(completeMission).mockImplementationOnce(() => {
    throw new Error('prepare failed');
  });
  await expect(runBench(a.game, a.options)).rejects.toThrow('prepare failed');
  expect(a.h.calls.arm).toHaveLength(1);
  expect(a.rig.held).toBe(false);
  await a.frames(3);
  expect(a.rig.loaderArms).toBe(1);
  // A throw in the scene's `set` (dueNow, with music on), after the start's measure: the same.
  const b = benchRun('?bench=1&preset=low&scene=base-music', NONE);
  b.h.music.dueNow = () => {
    throw new Error('dueNow failed');
  };
  await expect(runBench(b.game, b.options)).rejects.toThrow('dueNow failed');
  expect(b.h.calls.arm).toHaveLength(1); // the finally's: the scene's `each` never ran
  expect(b.rig.held).toBe(false);
  await b.frames(3);
  expect(b.rig.loaderArms).toBe(1);
});

test('runBench\'s finally after a normal run is harmless: the hold is already lifted, and nothing is armed or fetched twice', async () => {
  for (const musicEnabled of [true, false]) {
    const r = benchRun('?bench=1&preset=low&scene=base-music', NONE, { musicEnabled });
    const phases = await runBench(r.game, r.options);
    expect(phases.map((p) => p.name)).toEqual(['base-music']);
    // The scene's `each` lifted the hold in the window's first frame; the finally's arm() lifts it again, a flag already clear.
    expect(r.h.calls.arm).toHaveLength(2);
    expect(r.h.calls.dueNow).toHaveLength(musicEnabled ? 1 : 0);
    expect(r.rig.held).toBe(false);
    const armsInRun = r.rig.loaderArms;
    expect(armsInRun).toBe(1); // armed by the game's own next frame after the window's first, once
    await r.frames(10);
    expect(r.rig.loaderArms).toBe(1); // and not again after the finally: the game has settled, and asks no more
  }
});

test('runBench keeps its checks: it hands the scenes their hooks, then runs them in a function of its own, in a try that always arms', () => {
  const bench = source('dev/bench.ts');
  const wrapper = bench.slice(bench.indexOf('export async function runBench('), bench.indexOf('async function runScenes('));
  expect(wrapper).toContain('setBenchMusic(options.music ?? null);');
  expect(wrapper).toContain('return await runScenes(game, options);');
  expect(wrapper).toMatch(/\} finally \{[\s\S]*benchMusic\?\.arm\(\);[\s\S]*\}/);
});

test("beta stage 12: endings-b runs only when named, and films the heaviest Stay and Dev ending scenes once each at their endings' sites", () => {
  const named = benchScenes('?bench=1&preset=low&scene=endings-b');
  expect(named).toHaveLength(1);
  expect([named![0].name, named![0].films]).toEqual(['endings-b', ENDINGS_B_FILMS]);
  expect(ENDINGS_B_FILMS).toEqual(['end.all', 'end.axed']);
  expect(PHASES.some((p) => p.name === 'endings-b')).toBe(false);
  const bench = source('dev/bench.ts');
  expect(bench.slice(bench.indexOf('export function endingsBPhase('), bench.indexOf('export const NAMED_SCENES'))).toContain('game.lastNights.siteFor(');
});

test('beta stage 09: grey runs only when named, out in the grey zone in the middle of the worlds\' arc, MAZE!! shown, a full turn', () => {
  const named = benchScenes('?bench=1&preset=low&scene=grey');
  expect(named).toHaveLength(1);
  expect(named![0].name).toBe('grey');
  expect(PHASES.some((p) => p.name === 'grey')).toBe(false);
  const bench = source('dev/bench.ts');
  const grey = bench.slice(bench.indexOf('export function greyPhase('), bench.indexOf('export const NAMED_SCENES'));
  expect(grey).toContain('game.grey.enterGrey(');
  expect(grey).toContain('game.story.grey.seen = [...FIVE];');
  expect(readFileSync(new URL('../../scripts/bench.sh', import.meta.url), 'utf8')).toContain('${SCENE:+&scene=$SCENE}');
});
