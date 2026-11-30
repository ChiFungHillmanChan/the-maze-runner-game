import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { baseDuskLevel, MUSIC, urgencyAt } from '../../src/audio/musicCue';
import { LEVEL_STEP, MusicDirector, PLACE_HOLD, STEP_FADE, type MusicFrame, type MusicOut } from '../../src/audio/musicDirector';
import type { PieceSource } from '../../src/audio/musicLoader';
import { PHASE_LENGTH, type Phase, type TimePoint } from '../../src/core/clock';

/** Each stub piece's length (s), and the frames' spacing (s) unless a test says otherwise. */
const LENGTH = 120;
const FRAME = 0.5;
const PHASES: readonly Phase[] = ['day', 'dusk', 'night', 'dawn'];

const day = (t: number, d = 1): TimePoint => ({ day: d, phase: 'day', t });
const dusk = (t: number, d = 1): TimePoint => ({ day: d, phase: 'dusk', t });
const night = (t: number, d = 1): TimePoint => ({ day: d, phase: 'night', t });
const dawn = (t: number, d = 1): TimePoint => ({ day: d, phase: 'dawn', t });

/** `tp` run on by `dt` s through the phases, as the clock does: dawn rolls into the next day. */
function later(tp: TimePoint, dt: number): TimePoint {
  let { day: d, phase, t } = tp;
  t += dt;
  while (t >= PHASE_LENGTH[phase]) {
    t -= PHASE_LENGTH[phase];
    phase = PHASES[(PHASES.indexOf(phase) + 1) % PHASES.length]!;
    if (phase === 'day') d += 1;
  }
  return { day: d, phase, t };
}

/** A seeded stand-in for Math.random (mulberry32), so a run's draws repeat. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The frame times from `a` up to (not including) `b`, `dt` apart. */
const frames = (a: number, b: number, dt = FRAME): number[] => Array.from({ length: Math.round((b - a) / dt) }, (_, i) => a + i * dt);

/** Four stub pieces of LENGTH s; a recorded basePlay names its piece by the index here. */
const BUFFERS = [0, 1, 2, 3].map((i) => ({ duration: LENGTH, piece: i }) as unknown as AudioBuffer);

interface Call { t: number; tp: TimePoint; name: string; args: unknown[] }

/** Records every call the director makes on the engine, stamped with the last frame's audio time and clock. */
class Recorder implements MusicOut {
  now = 0;
  tp: TimePoint = day(0);
  readonly calls: Call[] = [];
  basePlay(buffer: AudioBuffer, level: number, fadeIn: number) { this.log('basePlay', BUFFERS.indexOf(buffer), level, fadeIn); }
  baseLevel(level: number, fade: number) { this.log('baseLevel', level, fade); }
  baseStop(fade: number) { this.log('baseStop', fade); }
  mazeMusic(zone: number, urgency: number) { this.log('mazeMusic', zone, urgency); }
  mazeStop(fade: number) { this.log('mazeStop', fade); }
  mazeResolve() { this.log('mazeResolve'); }
  musicDuck(level: number) { this.log('musicDuck', level); }
  /** The calls named `name` at audio times from `from` and before `to`. */
  of(name: string, from = -Infinity, to = Infinity) { return this.calls.filter((c) => c.name === name && c.t >= from && c.t < to); }
  /** Every call at audio times from `from` and before `to`. */
  between(from: number, to = Infinity) { return this.calls.filter((c) => c.t >= from && c.t < to); }
  /** Where the log stands now, for after(): calls made between frames carry the last frame's time. */
  mark() { return this.calls.length; }
  /** The calls since mark() as [name, ...args]. */
  after(mark: number) { return this.calls.slice(mark).map((c) => [c.name, ...c.args]); }
  private log(name: string, ...args: unknown[]) { this.calls.push({ t: this.now, tp: this.tp, name, args }); }
}

/**
 * The loader's stand-in: a wanted piece is ready at once (or once land() says, with `instant` off), a piece in
 * `failing` fails as it is asked for, and every want and release is logged on the recorder's clock.
 */
class Pieces implements PieceSource {
  readonly failing = new Set<number>();
  instant = true;
  readonly wants: { t: number; i: number }[] = [];
  readonly releases: { t: number; i: number }[] = [];
  /** The most pieces wanted and not let go at any one time: one (ruling R37). */
  mostHeld = 0;
  private readonly asked = new Set<number>();
  private readonly ready = new Set<number>();
  private readonly bad = new Set<number>();
  constructor(private readonly clock: { now: number }, readonly count = BUFFERS.length) {}
  buffer(i: number) { return this.ready.has(i) ? BUFFERS[i]! : null; }
  failed(i: number) { return this.bad.has(i); }
  want(i: number) {
    this.wants.push({ t: this.clock.now, i });
    if (this.failing.has(i)) {
      this.bad.add(i);
      return;
    }
    this.asked.add(i);
    this.mostHeld = Math.max(this.mostHeld, this.asked.size);
    if (this.instant) this.land(i);
  }
  land(i: number) { if (this.asked.has(i)) this.ready.add(i); }
  /** A failed piece's cooling-down is over (the loader's failure window ending): it is asked for again as new. */
  recover(i: number) {
    this.failing.delete(i);
    this.bad.delete(i);
  }
  release(i: number) {
    this.releases.push({ t: this.clock.now, i });
    this.asked.delete(i);
    this.ready.delete(i);
  }
  arm() {}
}

function setup(random: () => number = seeded(1), start: TimePoint = day(0), count = BUFFERS.length) {
  const out = new Recorder();
  const pieces = new Pieces(out, count);
  const director = new MusicDirector(out, pieces, random);
  const f: MusicFrame = { now: 0, tp: start, place: 'base', zone: 0, talking: false, cutscene: false };
  /** One frame as it stands. */
  const frame = () => {
    out.now = f.now;
    out.tp = f.tp;
    director.update({ ...f });
  };
  /** `seconds` of frames `dt` apart, with `over` set first: the audio clock and the game's clock run on together. */
  const run = (seconds: number, over: Partial<MusicFrame> = {}, dt = FRAME) => {
    Object.assign(f, over);
    for (let i = Math.round(seconds / dt); i > 0; i--) {
      frame();
      f.now += dt;
      f.tp = later(f.tp, dt);
    }
  };
  /** The title's once-a-second tick, for `seconds`. */
  const title = (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      out.now = f.now;
      director.updateTitle(f.now);
      f.now += 1;
    }
  };
  return { out, pieces, director, f, frame, run, title };
}

/** The base level a frame at `tp` aims for: the dusk's, one STEP_FADE ahead, so each step has landed by then. */
const ahead = (tp: TimePoint): number => baseDuskLevel({ ...tp, t: tp.t + STEP_FADE });

/** The piece each basePlay played, in order. */
const played = (calls: Call[]): number[] => calls.map((c) => c.args[0] as number);

test('a day in the base: the first piece 5–20 s in, gaps of 60–180 s, never the same piece twice running', () => {
  const randoms = [() => 0, () => 0.999999, ...Array.from({ length: 24 }, (_, s) => seeded(s + 1))];
  for (const random of randoms) {
    const { out, pieces, run } = setup(random);
    run(CONFIG.DAY); // day 0 to 600 in the yard
    const plays = out.of('basePlay');
    expect(plays.length).toBeGreaterThanOrEqual(2);
    expect(plays[0]!.t).toBeGreaterThanOrEqual(MUSIC.firstMin);
    expect(plays[0]!.t).toBeLessThanOrEqual(MUSIC.firstMax + FRAME);
    for (let k = 1; k < plays.length; k++) {
      const gap = plays[k]!.t - (plays[k - 1]!.t + LENGTH);
      expect(gap).toBeGreaterThanOrEqual(MUSIC.gapMin);
      expect(gap).toBeLessThanOrEqual(MUSIC.gapMax + FRAME);
      expect(plays[k]!.args[0]).not.toBe(plays[k - 1]!.args[0]);
    }
    for (const p of plays) {
      expect(p.args[0]).toBeGreaterThanOrEqual(0);
      expect(p.args.slice(1)).toEqual([1, MUSIC.crossfade]); // played once, at the day's level, fading in
    }
    expect(out.of('baseStop')).toEqual([]);
    // Each piece is let go the frame it ends, and no more than two are ever held.
    const ended = plays.filter((p) => p.t + LENGTH < CONFIG.DAY);
    expect(pieces.releases).toEqual(ended.map((p) => ({ t: p.t + LENGTH, i: p.args[0] })));
    expect(pieces.mostHeld).toBe(1);
  }
  // The draws' ends are the ranges' ends.
  const low = setup(() => 0);
  low.run(CONFIG.DAY);
  expect(low.out.of('basePlay').map((c) => c.t).slice(0, 2)).toEqual([MUSIC.firstMin, MUSIC.firstMin + LENGTH + MUSIC.gapMin]);
  const high = setup(() => 0.999999);
  high.run(CONFIG.DAY);
  expect(high.out.of('basePlay').map((c) => c.t).slice(0, 2)).toEqual([MUSIC.firstMax, MUSIC.firstMax + LENGTH + MUSIC.gapMax]);
});

test('walking out of a gate crossfades to the maze version of the zone stood in', () => {
  const { out, f, run } = setup(() => 0);
  run(10); // piece 0 from 5 s
  const out_ = f.now;
  run(20, { place: 'maze', zone: 4 });
  const counted = out_ + PLACE_HOLD;
  expect(out.of('baseLevel')).toEqual([expect.objectContaining({ t: counted, args: [0, MUSIC.crossfade] })]);
  const maze = out.of('mazeMusic');
  expect(maze.map((c) => c.t)).toEqual(frames(counted, f.now));
  for (const c of maze) expect(c.args).toEqual([4, 0]);
  // The piece runs on under the maze music; nothing is stopped or started.
  expect(out.of('basePlay')).toHaveLength(1);
  expect(out.of('baseStop')).toEqual([]);
  expect(out.of('mazeStop')).toEqual([]);
  expect(MUSIC.crossfade).toBeGreaterThanOrEqual(2);
  expect(MUSIC.crossfade).toBeLessThanOrEqual(4);
});

test('a change of place counts once it has held 0.5 s (ruling R18)', () => {
  expect(PLACE_HOLD).toBe(0.5);
  const dt = 0.125;
  const { out, f, run } = setup(() => 0, day(100));
  run(10, {}, dt); // piece 0 from 5 s
  run(PLACE_HOLD - dt, { place: 'maze', zone: 1 }, dt); // a step out, back within 0.5 s
  run(5, { place: 'base' }, dt);
  expect(out.of('mazeMusic')).toEqual([]);
  expect(out.of('baseLevel')).toEqual([]);
  const at = f.now;
  run(2, { place: 'maze' }, dt);
  expect(out.of('mazeMusic').map((c) => c.t)).toEqual(frames(at + PLACE_HOLD, f.now, dt));
  expect(out.of('baseLevel').map((c) => c.t)).toEqual([at + PLACE_HOLD]);
});

test('coming home at urgency 0 starts a piece if none played for over 60 s; otherwise the gap runs on', () => {
  // Out all morning: home, a piece starts at once, fading in, and the maze music crossfades out.
  {
    const { out, f, run } = setup(() => 0);
    run(100, { place: 'maze', zone: 2 });
    const home = f.now;
    run(10, { place: 'base' });
    expect(out.of('basePlay')).toEqual([expect.objectContaining({ t: home + PLACE_HOLD, args: [0, 1, MUSIC.crossfade] })]);
    expect(out.of('mazeStop')).toEqual([expect.objectContaining({ t: home + PLACE_HOLD, args: [MUSIC.crossfade] })]);
    expect(out.of('mazeMusic', home + PLACE_HOLD)).toEqual([]);
    expect(out.of('mazeResolve')).toEqual([]);
  }
  // A piece heard 28 s ago: the gap runs on. random 0.5: piece 2 at 12.5 s, ending at 132.5 s; a 120 s gap.
  {
    const { out, f, run } = setup(() => 0.5);
    run(140);
    run(20, { place: 'maze', zone: 2 });
    const home = f.now;
    run(120, { place: 'base' });
    expect(home + PLACE_HOLD - (12.5 + LENGTH)).toBeLessThan(MUSIC.homeAfter);
    expect(out.of('basePlay').map((c) => c.t)).toEqual([12.5, 12.5 + LENGTH + 120]);
    expect(out.of('mazeStop')).toEqual([expect.objectContaining({ t: home + PLACE_HOLD, args: [MUSIC.crossfade] })]);
  }
  // A piece that ran on unheard in the maze does not count: last heard leaving at 20.5 s, home at 150.5 s.
  {
    const { out, f, run } = setup(() => 0.5);
    run(20);
    run(130, { place: 'maze', zone: 2 });
    const home = f.now;
    run(10, { place: 'base' });
    expect(out.of('basePlay').map((c) => c.t)).toEqual([12.5, home + PLACE_HOLD]);
    expect(played(out.of('basePlay'))).toEqual([2, 1]);
  }
});

test('coming home during the speed-up resolves the maze music and starts no base piece', () => {
  // Day 480 in the maze, home at day 500: one resolve, and no base piece until the next day.
  {
    const { out, f, run } = setup(seeded(3), day(480));
    run(20, { place: 'maze', zone: 1 });
    const home = f.now;
    expect(urgencyAt(f.tp)).toBeGreaterThan(0);
    const nextDay = home + (CONFIG.DAY - 500) + CONFIG.DUSK + CONFIG.NIGHT + CONFIG.DAWN;
    run(nextDay - home + 30, { place: 'base' });
    expect(out.of('mazeResolve').map((c) => c.t)).toEqual([home + PLACE_HOLD]);
    // No stop at the homecoming; only the gates' close, which a resolve long done ignores (R25).
    expect(out.of('mazeStop').map((c) => [c.tp, ...c.args])).toEqual([[night(0), MUSIC.closeFade]]);
    expect(out.of('mazeMusic', home + PLACE_HOLD)).toEqual([]);
    expect(out.of('basePlay', 0, nextDay)).toEqual([]);
    // The next day is a day like any other.
    const next = out.of('basePlay');
    expect(next).toHaveLength(1);
    expect(next[0]!.tp.day).toBe(2);
    expect(next[0]!.t - nextDay).toBeGreaterThanOrEqual(MUSIC.firstMin);
    expect(next[0]!.t - nextDay).toBeLessThanOrEqual(MUSIC.firstMax + FRAME);
  }
  // A piece still running under the maze music stays down and is stopped.
  {
    const { out, f, run } = setup(() => 0, day(430));
    run(10); // piece 0 from day 435
    const out_ = f.now;
    run(10, { place: 'maze', zone: 1 });
    const home = f.now;
    run(100, { place: 'base' });
    expect(out.of('mazeResolve').map((c) => c.t)).toEqual([home + PLACE_HOLD]);
    expect(out.of('baseStop')).toEqual([expect.objectContaining({ t: home + PLACE_HOLD, args: [MUSIC.crossfade] })]);
    expect(out.of('baseLevel').map((c) => c.args)).toEqual([[0, MUSIC.crossfade]]);
    expect(out.of('baseLevel')[0]!.t).toBe(out_ + PLACE_HOLD);
    expect(out.of('basePlay')).toHaveLength(1);
  }
});

test('dusk takes the base piece to 0 by the gates’ last 15 s', () => {
  const { out, run } = setup(() => 0, day(580));
  run(20 + CONFIG.DUSK + 10); // piece 0 from day 585, playing through dusk into the night
  expect(out.of('basePlay')).toHaveLength(1);
  const levels = out.of('baseLevel');
  expect(levels.every((c) => c.tp.phase === 'dusk')).toBe(true);
  for (const c of levels) {
    expect(c.args[0]).toBe(ahead(c.tp)); // each target is the dusk level a step's fade ahead of its frame
    expect(c.args[1]).toBe(STEP_FADE);
  }
  expect(STEP_FADE).toBeLessThanOrEqual(1);
  // Ruling R25: the step to 0 is sent a whole fade early, so it is silent by the gates' last 15 s, not a second after.
  const last = levels.at(-1)!;
  expect(last.args[0]).toBe(0);
  expect(last.tp.t).toBeLessThanOrEqual(CONFIG.DUSK - CONFIG.GATE_CLOSE - STEP_FADE);
  // The night stops it; nothing more is sent.
  const nightCalls = out.calls.filter((c) => c.tp.phase === 'night');
  expect(nightCalls.map((c) => [c.name, c.tp.t])).toEqual([['baseStop', 0]]);
});

test('no new piece starts once dusk has begun its fade', () => {
  // random 0: piece 0 from day 425 to 545; the next is due 60 s on, at dusk 5, and waits for the next day.
  const { out, run } = setup(() => 0, day(420));
  const nextDay = CONFIG.DAY - 420 + CONFIG.DUSK + CONFIG.NIGHT + CONFIG.DAWN;
  run(nextDay + 30);
  const plays = out.of('basePlay');
  expect(plays.map((c) => c.tp)).toEqual([day(425), day(MUSIC.firstMin, 2)]);
  expect(plays[1]!.t).toBe(nextDay + MUSIC.firstMin);
});

test('the dusk fade sends a new level only every 0.02 (ruling R13)', () => {
  expect(LEVEL_STEP).toBe(0.02);
  const { out, run } = setup(() => 0, day(580));
  run(20 + CONFIG.DUSK, {}, 1 / 60); // every frame at 60 fps
  const levels = out.of('baseLevel').map((c) => c.args[0] as number);
  expect(levels.length).toBeGreaterThanOrEqual(40);
  expect(levels.length).toBeLessThanOrEqual(Math.ceil(1 / LEVEL_STEP) + 1); // about 50, not one per frame (3600)
  for (let k = 1; k < levels.length - 1; k++) expect(levels[k - 1]! - levels[k]!).toBeGreaterThanOrEqual(LEVEL_STEP);
  expect(levels.at(-1)).toBe(0); // the last step lands on silence, however small
});

test('the gates’ close stops the maze music within a second, and the night is silent', () => {
  const { out, f, run } = setup(seeded(4), dusk(50));
  run(10 + CONFIG.NIGHT, { place: 'maze', zone: 3 });
  const close = 10; // dusk 50 + 10 s: the gates are shut, night 0
  const maze = out.of('mazeMusic');
  expect(maze.map((c) => c.t)).toEqual(frames(0, close));
  for (const c of maze) expect(c.args).toEqual([3, urgencyAt(c.tp)]);
  expect(MUSIC.closeFade).toBeLessThanOrEqual(1);
  expect(out.between(close).map((c) => [c.name, ...c.args, c.t])).toEqual([['mazeStop', MUSIC.closeFade, close]]);
  expect(out.of('basePlay')).toEqual([]);
  expect(f.tp.phase).toBe('dawn');
});

test('a resolve begun in dusk’s last second is cut by the gates’ close (ruling R25)', () => {
  const dt = 0.125;
  const { out, f, run } = setup(seeded(4), dusk(50));
  run(59.375 - 50, { place: 'maze', zone: 3 }, dt); // a sprint home at dusk 59.375
  run(2, { place: 'base' }, dt);
  const resolve = out.of('mazeResolve');
  expect(resolve.map((c) => c.tp)).toEqual([dusk(59.375 + PLACE_HOLD)]);
  // Its held chord would ring on past night 1; the gates' close stops it within MUSIC.closeFade.
  expect(out.of('mazeStop').map((c) => [c.tp, ...c.args])).toEqual([[night(0), MUSIC.closeFade]]);
  expect(f.tp.phase).toBe('night');
});

test('dawn into day brings the base music back', () => {
  // In the base: silent through the dawn, then the first piece of the new day 5–20 s after it begins.
  {
    const { out, run } = setup(seeded(5), night(140));
    const morning = 10 + CONFIG.DAWN;
    run(morning + 30);
    expect(out.between(0, morning)).toEqual([]);
    const plays = out.of('basePlay');
    expect(plays).toHaveLength(1);
    expect(plays[0]!.tp).toMatchObject({ day: 2, phase: 'day' });
    expect(plays[0]!.t - morning).toBeGreaterThanOrEqual(MUSIC.firstMin);
    expect(plays[0]!.t - morning).toBeLessThanOrEqual(MUSIC.firstMax + FRAME);
  }
  // Still out at dawn: the maze music starts with the day.
  {
    const { out, run } = setup(seeded(5), dawn(5));
    const morning = CONFIG.DAWN - 5;
    run(morning + 20, { place: 'maze', zone: 2 });
    expect(out.between(0, morning)).toEqual([]);
    const maze = out.of('mazeMusic');
    expect(maze.map((c) => c.t)).toEqual(frames(morning, morning + 20));
    for (const c of maze) expect(c.args).toEqual([2, 0]);
  }
});

test('a talk ducks the music to half, a cutscene to 0, and both give it back', () => {
  expect([MUSIC.talkDuck, MUSIC.cutsceneDuck]).toEqual([0.5, 0]);
  const { out, run } = setup(() => 0);
  run(10); // piece 0 from 5 s
  run(5, { talking: true });
  run(5, { talking: false });
  run(5, { cutscene: true });
  run(5, { talking: true }); // a cutscene over a talk: still out
  run(5, { cutscene: false, talking: false });
  run(5);
  expect(out.of('musicDuck').map((c) => [c.t, c.args[0]])).toEqual([[10, 0.5], [15, 1], [20, 0], [30, 1]]);
  // The piece plays on under the duck.
  expect(out.of('basePlay')).toHaveLength(1);
  expect(out.of('baseLevel')).toEqual([]);
  expect(out.of('baseStop')).toEqual([]);
});

// ---- Review Focus ----

test('a time jump lands on the cue for the new time', () => {
  // In the maze at day 100, a jump to dusk 50: the speed-up at once; a jump to the night: stopped, then silence.
  {
    const { out, f, run } = setup(seeded(6), day(100));
    run(5, { place: 'maze', zone: 5 });
    const jump = f.now;
    run(FRAME, { tp: dusk(50) });
    expect(out.of('mazeMusic', jump)).toEqual([expect.objectContaining({ t: jump, args: [5, urgencyAt(dusk(50))] })]);
    const dark = f.now;
    run(30, { tp: night(10) });
    expect(out.between(dark).map((c) => [c.name, ...c.args, c.t])).toEqual([['mazeStop', MUSIC.closeFade, dark]]);
  }
  // A jump within the day into the speed-up.
  {
    const { out, f, run } = setup(seeded(6), day(100));
    run(5, { place: 'maze', zone: 5 });
    const jump = f.now;
    run(FRAME, { tp: day(590) });
    expect(out.of('mazeMusic', jump).map((c) => c.args)).toEqual([[5, urgencyAt(day(590))]]);
  }
  // In the base with a piece playing: a jump into dusk takes it to that dusk level at once; the night stops it.
  {
    const { out, f, run } = setup(() => 0, day(100));
    run(10); // piece 0 from 5 s
    const jump = f.now;
    run(FRAME, { tp: dusk(30) });
    expect(out.between(jump).map((c) => c.name)).toEqual(['baseLevel']);
    const [level, fade] = out.of('baseLevel', jump)[0]!.args as number[];
    expect(level).toBe(ahead(dusk(30)));
    expect(fade).toBeLessThanOrEqual(1);
    const dark = f.now;
    run(30, { tp: night(20) });
    expect(out.between(dark).map((c) => [c.name, c.t])).toEqual([['baseStop', dark]]);
    expect(out.of('baseStop')[0]!.args[0]).toBeLessThanOrEqual(1);
  }
  // Home in the speed-up, then a jump by day into the next day: a new day, whose first piece comes 5–20 s in.
  {
    const { out, f, run } = setup(() => 0, day(480));
    run(10, { place: 'maze', zone: 1 });
    run(10, { place: 'base' }); // home at day 490: resolved, no piece
    expect(out.of('mazeResolve')).toHaveLength(1);
    const jump = f.now;
    run(30, { tp: day(100, 2) });
    expect(out.of('basePlay').map((c) => [c.t, c.tp])).toEqual([[jump + MUSIC.firstMin, day(100 + MUSIC.firstMin, 2)]]);
  }
  // A death reload at dawn: the run's end stops both voices, and the new run's dawn is silent until the day.
  {
    const { out, director, f, run } = setup(() => 0, day(100));
    run(10, { place: 'maze', zone: 2 });
    const m = out.mark();
    director.stop();
    expect(out.after(m)).toEqual([['baseStop', MUSIC.offFade], ['mazeStop', MUSIC.offFade]]);
    const reload = f.now;
    run(CONFIG.DAWN + 10, { tp: dawn(0, 3), place: 'maze', zone: 2 });
    const morning = reload + CONFIG.DAWN;
    expect(out.between(reload, morning)).toEqual([]);
    expect(out.of('mazeMusic', reload).map((c) => c.t)).toEqual(frames(morning, morning + 10));
  }
});

test('a jump back within the same day lifts a homecoming’s quiet (ruling R25)', () => {
  // random 0, from day 300: piece 0 from 5 s to 125 s, the next due at 185 s. Out at day 430, home at day 460.
  const { out, f, run } = setup(() => 0, day(300));
  run(130);
  run(30, { place: 'maze', zone: 1 });
  run(10, { place: 'base' });
  expect(out.of('mazeResolve')).toHaveLength(1);
  run(300, { tp: day(100) }); // a debug jump back to the morning of the same day
  expect(f.tp.day).toBe(1);
  const plays = out.of('basePlay').slice(0, 2);
  expect(plays.map((c) => c.t)).toEqual([MUSIC.firstMin, MUSIC.firstMin + LENGTH + MUSIC.gapMin]); // the gap as ever
  expect(plays[1]!.tp).toEqual(day(115));
});

test('a jump back across phases lands on the cue for the new time', () => {
  // In the maze at dusk, back to the morning: the maze music at urgency 0 at once.
  {
    const { out, f, run } = setup(seeded(11), dusk(30));
    run(5, { place: 'maze', zone: 4 });
    const jump = f.now;
    run(FRAME, { tp: day(100) });
    expect(out.between(jump).map((c) => [c.name, ...c.args])).toEqual([['mazeMusic', 4, 0]]);
  }
  // In the yard with a piece fading in dusk, back to the morning: the piece back up to the day's level at once.
  {
    const { out, f, run } = setup(() => 0, day(580));
    run(50); // piece 0 from day 585; now dusk 30
    const jump = f.now;
    run(5, { tp: day(100) });
    expect(out.between(jump).map((c) => [c.name, ...c.args, c.t])).toEqual([['baseLevel', 1, STEP_FADE, jump]]);
    expect(out.of('basePlay')).toHaveLength(1);
    expect(out.of('baseStop')).toEqual([]);
  }
});

test('flickering across the gate starts one base piece at most', () => {
  const { out, f, run } = setup(() => 0, day(100));
  run(30, { place: 'maze', zone: 2 }); // out all along: no piece yet
  // In and out every frame for 10 s: nothing changes, and the maze music plays on.
  const a = f.now;
  for (let i = 0; i < 10 / FRAME; i++) run(FRAME, { place: i % 2 === 0 ? 'base' : 'maze' });
  expect(out.between(a).map((c) => c.name).every((n) => n === 'mazeMusic')).toBe(true);
  expect(out.of('mazeMusic', a).map((c) => c.t)).toEqual(frames(a, f.now));
  // Home for good: one piece starts, the maze music stops once.
  const b = f.now;
  run(10, { place: 'base' });
  expect(out.of('basePlay').map((c) => c.t)).toEqual([b + PLACE_HOLD]);
  expect(out.of('mazeStop').map((c) => c.t)).toEqual([b + PLACE_HOLD]);
  // Out and in every frame again: no maze music, no new piece.
  const c = f.now;
  for (let i = 0; i < 10 / FRAME; i++) run(FRAME, { place: i % 2 === 0 ? 'maze' : 'base' });
  expect(out.between(c)).toEqual([]);
  // Out and in every second: the place changes count, but the piece carries on, and the maze voice is never doubled.
  for (let i = 0; i < 10; i++) run(1, { place: i % 2 === 0 ? 'maze' : 'base' });
  expect(out.of('basePlay')).toHaveLength(1);
  expect(out.of('baseStop')).toEqual([]);
  const voice = out.calls
    .filter((x) => x.name === 'mazeMusic' || x.name === 'mazeStop')
    .map((x) => (x.name === 'mazeMusic' ? 'M' : 'S'))
    .join('')
    .replace(/M+/g, 'M');
  expect(voice).toBe('MS'.repeat(6));
  expect(out.of('mazeResolve')).toEqual([]);
});

test('off fades out and stops asking for pieces; on resumes the cue', () => {
  // Mid-piece in the base: the piece cut off is let go, and nothing is wanted while off (R21).
  {
    const { out, pieces, director, f, run } = setup(() => 0);
    run(30); // piece 0 from 5 s; the next is not asked for until it ends (R37)
    expect(pieces.wants.map((w) => w.i)).toEqual([0]);
    const m = out.mark();
    director.setEnabled(false);
    expect(out.after(m)).toEqual([['baseStop', MUSIC.offFade], ['mazeStop', MUSIC.offFade]]);
    expect(MUSIC.offFade).toBeLessThanOrEqual(1);
    expect(pieces.releases.map((r) => r.i)).toEqual([0]);
    director.setEnabled(false); // again: nothing more
    run(300);
    expect(out.after(m)).toHaveLength(2);
    expect(pieces.wants).toHaveLength(1);
    // On: the next piece (never the one cut off) is asked for and plays at once; the one after waits for its end.
    director.setEnabled(true);
    const on = f.now;
    run(5);
    expect(pieces.wants.slice(1).map((w) => w.i)).toEqual([1]);
    expect(out.of('basePlay', on).map((c) => [c.t, c.args[0]])).toEqual([[on, 1]]);
  }
  // Mid-speed-up in the maze. Ruling R19: one mazeStop, and no mazeMusic while off. R21: the piece wanted next is let go.
  {
    const { out, pieces, director, f, run } = setup(seeded(8), day(500));
    run(5, { place: 'maze', zone: 3 });
    const queued = pieces.wants.map((w) => w.i);
    const m = out.mark();
    director.setEnabled(false);
    expect(out.after(m)).toEqual([['baseStop', MUSIC.offFade], ['mazeStop', MUSIC.offFade]]);
    expect(pieces.releases.map((r) => r.i)).toEqual(queued);
    run(10);
    expect(out.after(m)).toHaveLength(2);
    director.setEnabled(true);
    const on = f.now;
    run(FRAME);
    expect(out.of('mazeMusic', on).map((c) => c.args)).toEqual([[3, urgencyAt(day(515))]]);
    expect(out.of('basePlay')).toEqual([]); // in the maze, on brings back the maze music only
  }
  // Off over a night and a new day: nothing asked for until on.
  {
    const { out, pieces, director, f, run } = setup(seeded(9), night(100));
    run(1);
    director.setEnabled(false);
    const wants = pieces.wants.length;
    run(200); // into day 2, past its first piece's time
    expect(f.tp).toMatchObject({ day: 2, phase: 'day' });
    expect(pieces.wants).toHaveLength(wants);
    expect(out.of('basePlay')).toEqual([]);
    director.setEnabled(true);
    run(FRAME);
    expect(pieces.wants.length).toBeGreaterThan(wants);
    expect(out.of('basePlay')).toHaveLength(1);
  }
});

test('on in the yard by day starts a piece within a frame of it being ready, not after a gap (ruling R23)', () => {
  // random 0: piece 0 from 5 s; off at 29.5 s would leave the next due at 89.5 s.
  const { out, pieces, director, f, run } = setup(() => 0);
  run(30);
  director.setEnabled(false);
  run(10);
  pieces.instant = false;
  const wants = pieces.wants.length;
  director.setEnabled(true);
  expect(pieces.wants.slice(wants).map((w) => w.i)).toEqual([1]); // asked for at once, never the piece just played
  run(5);
  expect(out.of('basePlay')).toHaveLength(1); // not loaded yet
  pieces.land(1);
  const landed = f.now;
  run(5);
  expect(out.of('basePlay', landed)).toEqual([expect.objectContaining({ t: landed, args: [1, 1, MUSIC.crossfade] })]);
  expect(landed).toBeLessThan(29.5 + MUSIC.gapMin);
});

test('on during dusk after its fade has begun starts no piece (ruling R23)', () => {
  const { out, director, f, run } = setup(() => 0, day(580));
  run(30); // piece 0 from day 585; now dusk 10
  director.setEnabled(false);
  run(5);
  const on = f.now;
  director.setEnabled(true);
  run(CONFIG.DUSK - 15 + CONFIG.NIGHT + CONFIG.DAWN); // to the next morning
  expect(out.of('basePlay', on)).toEqual([]);
  run(30); // the next day is a day like any other
  expect(out.of('basePlay', on).map((c) => c.tp)).toEqual([day(MUSIC.firstMin, 2)]);
});

test('on, on the title, starts a piece at the title’s level (ruling R23)', () => {
  const { out, director, f, title } = setup(() => 0);
  title(30); // piece 0 from 5 s
  director.setEnabled(false);
  title(10);
  director.setEnabled(true);
  const on = f.now;
  title(2);
  expect(out.of('basePlay', on).map((c) => [c.t, ...c.args])).toEqual([[on, 1, MUSIC.titleLevel, MUSIC.crossfade]]);
});

test('a frozen clock (pause) does not run the gap down', () => {
  const { out, frame, run } = setup(() => 0);
  run(130); // piece 0 from 5 s to 125 s; the next due at 185 s
  for (let i = 0; i < 300; i++) frame(); // paused: the audio clock and the game's clock stand still
  expect(out.of('basePlay')).toHaveLength(1);
  run(100);
  expect(out.of('basePlay').map((c) => c.t)).toEqual([MUSIC.firstMin, MUSIC.firstMin + LENGTH + MUSIC.gapMin]);
});

test('one piece: it plays, rests a gap of gapMin to gapMax, and plays again, on and on (ruling R53)', () => {
  // Deterministic draws: the gaps are exactly gapMin, exactly the middle, and exactly gapMax.
  for (const [random, gap] of [[() => 0, MUSIC.gapMin], [() => 0.5, (MUSIC.gapMin + MUSIC.gapMax) / 2], [() => 0.999999, MUSIC.gapMax]] as const) {
    const { out, pieces, run } = setup(random, day(0), 1);
    run(2000); // through dusk, night and dawn into later days
    const plays = out.of('basePlay');
    expect(plays.length).toBeGreaterThanOrEqual(3);
    expect(played(plays)).toEqual(plays.map(() => 0));
    // Within one day the gap is the draw's: the piece ended at start + LENGTH, and the next is due gap s later.
    expect(plays[1]!.t - (plays[0]!.t + LENGTH)).toBeGreaterThanOrEqual(gap);
    expect(plays[1]!.t - (plays[0]!.t + LENGTH)).toBeLessThanOrEqual(gap + FRAME);
    // Released at each end and asked for again in the gap: still one decoded piece at a time.
    expect(pieces.mostHeld).toBe(1);
    expect(pieces.wants.length).toBeGreaterThanOrEqual(plays.length);
    for (const p of plays) expect(p.args.slice(1)).toEqual([1, MUSIC.crossfade]);
  }
  // Seeded draws: every gap inside a day lies in the range.
  for (let s = 1; s <= 12; s++) {
    const { out, run } = setup(seeded(s), day(0), 1);
    run(CONFIG.DAY);
    const plays = out.of('basePlay');
    expect(plays.length).toBeGreaterThanOrEqual(2);
    for (let k = 1; k < plays.length; k++) {
      const gap = plays[k]!.t - (plays[k - 1]!.t + LENGTH);
      expect(gap).toBeGreaterThanOrEqual(MUSIC.gapMin);
      expect(gap).toBeLessThanOrEqual(MUSIC.gapMax + FRAME);
    }
  }
});

test('one piece on the title: it plays, rests a gap, and plays again (ruling R53)', () => {
  const { out, pieces, title } = setup(seeded(10), day(0), 1);
  title(1500);
  const plays = out.of('basePlay');
  expect(plays.length).toBeGreaterThanOrEqual(3);
  expect(played(plays)).toEqual(plays.map(() => 0));
  expect(plays[0]!.t).toBeGreaterThanOrEqual(MUSIC.firstMin);
  expect(plays[0]!.t).toBeLessThanOrEqual(MUSIC.firstMax + 1);
  for (let k = 1; k < plays.length; k++) {
    const gap = plays[k]!.t - (plays[k - 1]!.t + LENGTH);
    expect(gap).toBeGreaterThanOrEqual(MUSIC.gapMin);
    expect(gap).toBeLessThanOrEqual(MUSIC.gapMax + 1);
  }
  for (const p of plays) expect(p.args.slice(1)).toEqual([MUSIC.titleLevel, MUSIC.crossfade]);
  expect(pieces.mostHeld).toBe(1);
});

test('four pieces, none failed: never the same piece twice running over many draws (ruling R53)', () => {
  for (let s = 1; s <= 8; s++) {
    const { out, run } = setup(seeded(s * 7));
    for (let d = 0; d < 6; d++) run(CONFIG.DAY + CONFIG.DUSK + CONFIG.NIGHT + CONFIG.DAWN);
    const order = played(out.of('basePlay'));
    expect(order.length).toBeGreaterThanOrEqual(12);
    for (let k = 1; k < order.length; k++) expect(order[k]).not.toBe(order[k - 1]);
  }
});

test('four pieces with three failed: the survivor repeats (ruling R53)', () => {
  const { out, pieces, run } = setup(seeded(3));
  for (const i of [0, 1, 3]) pieces.failing.add(i);
  run(2000);
  const order = played(out.of('basePlay'));
  expect(order.length).toBeGreaterThanOrEqual(3);
  expect(order).toEqual(order.map(() => 2));
  for (const i of [0, 1, 3]) expect(pieces.wants.filter((w) => w.i === i).length).toBeLessThanOrEqual(1); // no storm
  expect(pieces.mostHeld).toBe(1);
});

test('the one piece failed: nothing is wanted while it is failed, and it is wanted and played once eligible again (ruling R53)', () => {
  const { out, pieces, run } = setup(seeded(4), day(0), 1);
  pieces.failing.add(0);
  run(300);
  expect(pieces.wants).toHaveLength(1); // asked for once, failed; no spin
  expect(out.of('basePlay')).toEqual([]);
  // A mid-run moment's call count: the failed frames ask for nothing more.
  const asked = pieces.wants.length;
  run(120);
  expect(pieces.wants).toHaveLength(asked);
  // The failure's window ends (the loader's 300 s): it is wanted again, and plays.
  pieces.recover(0);
  const back = out.mark();
  run(30);
  expect(pieces.wants).toHaveLength(asked + 1);
  expect(out.after(back).filter((c) => c[0] === 'basePlay')).toHaveLength(1);
});

test('a failed piece is skipped', () => {
  // random 0 picks piece 1 to follow 0; it fails as it is asked for, and 2 is picked instead.
  const { out, pieces, run } = setup(() => 0);
  pieces.failing.add(1);
  run(CONFIG.DAY);
  const plays = out.of('basePlay');
  expect(played(plays)).toEqual([0, 2, 0, 2]);
  expect(plays.map((c) => c.t)).toEqual([5, 185, 365, 545]); // the gaps as ever
  expect(pieces.wants.filter((w) => w.i === 1)).toHaveLength(1); // never asked for again
});

test('every piece failing: each asked for once, the base silent and the maze playing', () => {
  const { out, pieces, f, run } = setup(seeded(12));
  for (let i = 0; i < pieces.count; i++) pieces.failing.add(i);
  run(1000); // the yard through a whole day, dusk, night and dawn, into the next day
  expect(pieces.wants.map((w) => w.i).sort()).toEqual([0, 1, 2, 3]); // no want() storm
  expect(out.of('basePlay')).toEqual([]);
  const out_ = f.now;
  run(10, { place: 'maze', zone: 2 });
  expect(f.tp.phase).toBe('day');
  expect(out.of('mazeMusic').map((c) => c.t)).toEqual(frames(out_ + PLACE_HOLD, f.now));
  expect(pieces.wants).toHaveLength(4);
});

test('one decoded piece is held at a time over a day: the title, the yard, the maze, home, dusk (ruling R37)', () => {
  const { out, pieces, run, title } = setup(seeded(13));
  title(200); // a title piece, its gap, maybe another
  run(150); // a run: the yard in the morning
  run(100, { place: 'maze', zone: 2 }); // out, a piece running on unheard
  run(150, { place: 'base' }); // home at urgency 0
  run(100, { place: 'maze', zone: 5 }); // out into the speed-up
  run(CONFIG.DAY - 500 + CONFIG.DUSK + CONFIG.NIGHT + CONFIG.DAWN + 60, { place: 'base' }); // home, dusk, night, a new day
  expect(out.of('basePlay').length).toBeGreaterThanOrEqual(3);
  expect(out.of('mazeResolve')).toHaveLength(1);
  expect(pieces.mostHeld).toBe(1); // never the next asked for while one plays, nor before the last is let go
});

test('home at urgency 0 a minute after the last piece: the next is asked for at once, and plays as it lands (ruling R55)', () => {
  // random 0.5: piece 2 from 12.5 s; out at 20 s, so it ends unheard at 132.5 s. Nothing is asked for in the maze (R55).
  const { out, pieces, f, run } = setup(() => 0.5);
  pieces.instant = false;
  run(1);
  pieces.land(2);
  run(19);
  run(130, { place: 'maze', zone: 2 });
  expect(pieces.wants.map((w) => [w.t, w.i])).toEqual([[0, 2]]); // not while 2 played, nor in the silence after it
  expect(pieces.releases.map((r) => [r.t, r.i])).toEqual([[12.5 + LENGTH, 2]]);
  const home = f.now;
  run(5, { place: 'base' });
  expect(home + PLACE_HOLD - 20.5).toBeGreaterThan(MUSIC.homeAfter);
  expect(pieces.wants.map((w) => [w.t, w.i])).toEqual([[0, 2], [home + PLACE_HOLD, 1]]); // the homecoming asks at once
  expect(out.of('basePlay').map((c) => [c.t, c.args[0]])).toEqual([[12.5, 2]]); // not loaded yet
  pieces.land(1);
  const landed = f.now;
  run(2);
  expect(out.of('basePlay').map((c) => [c.t, c.args[0]])).toEqual([[12.5, 2], [landed, 1]]);
  expect(pieces.mostHeld).toBe(1);
});

test('a piece still loading when due starts as it lands', () => {
  const { out, pieces, f, run } = setup(() => 0);
  pieces.instant = false;
  run(30);
  expect(out.of('basePlay')).toEqual([]);
  pieces.land(0);
  const landed = f.now;
  run(5);
  expect(out.of('basePlay').map((c) => [c.t, c.args[0]])).toEqual([[landed, 0]]);
});

test('with no pieces the base is silent and the maze plays', () => {
  const { out, pieces, f, run } = setup(seeded(2), day(0), 0);
  run(300);
  const out_ = f.now;
  run(10, { place: 'maze', zone: 1 });
  expect(pieces.wants).toEqual([]);
  expect(out.of('basePlay')).toEqual([]);
  expect(out.of('mazeMusic').map((c) => c.t)).toEqual(frames(out_ + PLACE_HOLD, f.now));
});

test('the title plays pieces at titleLevel with the same gaps, and a run carries the piece on', () => {
  {
    const { out, pieces, title } = setup(seeded(10));
    title(900);
    const plays = out.of('basePlay');
    expect(plays.length).toBeGreaterThanOrEqual(3);
    expect(plays[0]!.t).toBeGreaterThanOrEqual(MUSIC.firstMin);
    expect(plays[0]!.t).toBeLessThanOrEqual(MUSIC.firstMax + 1);
    for (let k = 1; k < plays.length; k++) {
      const gap = plays[k]!.t - (plays[k - 1]!.t + LENGTH);
      expect(gap).toBeGreaterThanOrEqual(MUSIC.gapMin);
      expect(gap).toBeLessThanOrEqual(MUSIC.gapMax + 1);
      expect(plays[k]!.args[0]).not.toBe(plays[k - 1]!.args[0]);
    }
    for (const p of plays) expect(p.args.slice(1)).toEqual([MUSIC.titleLevel, MUSIC.crossfade]);
    expect(out.of('baseLevel')).toEqual([]);
    expect(pieces.mostHeld).toBe(1);
  }
  // A run begun while a title piece plays: the yard by day takes it up to 1; no new piece until its gap is done.
  {
    const { out, f, run, title } = setup(() => 0);
    title(30); // piece 0 from 5 s at the title's level
    const start = f.now;
    run(200);
    expect(out.of('baseLevel', start)).toEqual([expect.objectContaining({ t: start, args: [1, MUSIC.crossfade] })]);
    expect(out.of('basePlay').map((c) => [c.t, c.args[0], c.args[1]])).toEqual([
      [MUSIC.firstMin, 0, MUSIC.titleLevel],
      [MUSIC.firstMin + LENGTH + MUSIC.gapMin, 1, 1],
    ]);
  }
});

test('after a run’s end the title starts afresh, with the duck given back', () => {
  const { out, pieces, director, f, run, title } = setup(() => 0, day(100));
  run(10); // piece 0 from 5 s
  run(5, { cutscene: true });
  const m = out.mark();
  director.stop();
  expect(out.after(m)).toEqual([['baseStop', MUSIC.offFade], ['mazeStop', MUSIC.offFade]]);
  expect(pieces.releases.map((r) => r.i)).toEqual([0]); // the piece cut off; the next is asked for on the title
  const back = f.now;
  title(30);
  expect(out.of('musicDuck', back).map((c) => c.args[0])).toEqual([1]);
  expect(out.of('basePlay', back).map((c) => [c.t, c.args[0], c.args[1]])).toEqual([[back + MUSIC.firstMin, 1, MUSIC.titleLevel]]);
});

test('a reload from the maze straight into the yard is a new run, not a homecoming', () => {
  const { out, director, f, run } = setup(() => 0, day(500));
  run(10, { place: 'maze', zone: 1 }); // out in the speed-up
  director.stop();
  const reload = f.now;
  run(30, { tp: day(500), place: 'base' }); // a load into the yard at the same hour
  expect(out.of('mazeResolve')).toEqual([]);
  expect(out.of('basePlay').map((c) => c.t)).toEqual([reload + MUSIC.firstMin]);
});

test('a homecoming’s quiet ends with its run: a title piece carries into a run begun at dusk', () => {
  const { out, director, f, run, title } = setup(() => 0, day(480));
  run(10, { place: 'maze', zone: 1 });
  run(10, { place: 'base' }); // home in the speed-up: no base piece for the rest of that day
  director.stop();
  title(30); // a title piece from 5 s in
  const start = f.now;
  run(5, { tp: dusk(10), place: 'base' });
  expect(out.of('baseStop', start)).toEqual([]);
  expect(out.of('basePlay', start)).toEqual([]);
  // The piece carries on, taken to the dusk's level, and follows the fade from there.
  const levels = out.of('baseLevel', start);
  expect(levels[0]).toMatchObject({ t: start, args: [ahead(dusk(10)), MUSIC.crossfade] });
  for (const c of levels.slice(1)) expect(c.args[0]).toBe(ahead(c.tp));
});

test('W-MU: the director says which base piece is playing, for the dev hook: null before one, through a gap and after music off', () => {
  const { out, director, run } = setup(() => 0);
  expect(director.playingPiece).toBeNull();
  run(4); // before the first piece (5 s in)
  expect(director.playingPiece).toBeNull();
  run(2);
  const first = out.of('basePlay')[0]!.args[0];
  expect(director.playingPiece).toBe(first);
  run(LENGTH); // played to its end: a gap of at least MUSIC.gapMin follows
  expect(director.playingPiece).toBeNull();
  run(MUSIC.gapMin + 1);
  expect(director.playingPiece).toBe(out.of('basePlay').at(-1)!.args[0]);
  director.setEnabled(false);
  expect(director.playingPiece).toBeNull();
});
