import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MUSIC } from '../../src/audio/musicCue';
import { MusicDirector, type MusicFrame, type MusicOut } from '../../src/audio/musicDirector';
import type { PieceSource } from '../../src/audio/musicLoader';
import { PHASE_LENGTH, type Phase, type TimePoint } from '../../src/core/clock';

// Ruling R55: the decoded song is not held through the silence between plays. The next piece is asked for MUSIC.preload s
// before it is due (nextAt - preload), not when the last one ends, and only where a base piece could start: not in the
// maze, not at night, not through dusk's fade or a homecoming's quiet. Anything that makes a piece due now asks at once.
// The harness is the main director test's own (a recorder for the engine, a loader stand-in), cut down. The draws are
// fixed at 0: the day's first piece 5 s in, a piece of LENGTH s, and a gap of gapMin s.

const LENGTH = 120;
const FRAME = 0.5;
const PRELOAD = 20;
const PHASES: readonly Phase[] = ['day', 'dusk', 'night', 'dawn'];
const day = (t: number, d = 1): TimePoint => ({ day: d, phase: 'day', t });

/** `tp` run on by `dt` s through the phases, as the clock does. */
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

const BUFFERS = [0, 1, 2, 3].map((i) => ({ duration: LENGTH, piece: i }) as unknown as AudioBuffer);

class Recorder implements MusicOut {
  now = 0;
  readonly plays: { t: number; piece: number }[] = [];
  basePlay(buffer: AudioBuffer) { this.plays.push({ t: this.now, piece: BUFFERS.indexOf(buffer) }); }
  baseLevel() {}
  baseStop() {}
  mazeMusic() {}
  mazeStop() {}
  mazeResolve() {}
  musicDuck() {}
}

/** The loader's stand-in: what is wanted is held (at once, or once land() says) until it is released. */
class Pieces implements PieceSource {
  instant = true;
  readonly wants: { t: number; i: number }[] = [];
  readonly releases: { t: number; i: number }[] = [];
  private readonly asked = new Set<number>();
  private readonly ready = new Set<number>();
  constructor(private readonly clock: { now: number }, readonly count: number) {}
  /** How many decoded buffers are held now. */
  get held() { return this.ready.size; }
  buffer(i: number) { return this.ready.has(i) ? BUFFERS[i]! : null; }
  failed() { return false; }
  want(i: number) {
    this.wants.push({ t: this.clock.now, i });
    this.asked.add(i);
    if (this.instant) this.land(i);
  }
  land(i: number) { if (this.asked.has(i)) this.ready.add(i); }
  release(i: number) {
    this.releases.push({ t: this.clock.now, i });
    this.asked.delete(i);
    this.ready.delete(i);
  }
  arm() {}
}

function setup(start: TimePoint = day(0), count = 4) {
  const out = new Recorder();
  const pieces = new Pieces(out, count);
  const director = new MusicDirector(out, pieces, () => 0);
  const f: MusicFrame = { now: 0, tp: start, place: 'base', zone: 0, talking: false, cutscene: false };
  /** `seconds` of run frames, with `over` set first. */
  const run = (seconds: number, over: Partial<MusicFrame> = {}) => {
    Object.assign(f, over);
    for (let i = Math.round(seconds / FRAME); i > 0; i--) {
      out.now = f.now;
      director.update({ ...f });
      f.now += FRAME;
      f.tp = later(f.tp, FRAME);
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
  return { out, pieces, director, f, run, title };
}

test('the preload is 20 s', () => {
  expect(MUSIC.preload).toBe(PRELOAD);
});

test('after a piece plays to its end nothing is held, and the next is asked for only preload s before it is due (R55)', () => {
  const { out, pieces, run } = setup();
  run(10);
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }]); // the day's first piece, due in 5 s: asked for at once
  expect(out.plays).toEqual([{ t: 5, piece: 0 }]);
  run(115.5); // frames to 125 s: it ends and is let go
  expect(pieces.releases).toEqual([{ t: 125, i: 0 }]);
  // Due at 125 + gapMin = 185 s, so asked for at 165 s. Until then nothing is asked for and nothing is held.
  run(39.5); // frames to 164.5 s
  expect(pieces.wants).toHaveLength(1);
  expect(pieces.held).toBe(0);
  run(FRAME);
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }, { t: 165, i: 1 }]);
  run(100);
  expect(pieces.wants).toHaveLength(2); // asked for once
  expect(out.plays.map((p) => [p.t, p.piece])).toEqual([[5, 0], [185, 1]]);
});

test('one piece: the song is asked for again only preload s before it is due, and never held in the gap (R55)', () => {
  const { pieces, run } = setup(day(0), 1);
  for (let k = 0; k < 2 * 590; k++) { // day 1 in the yard
    run(FRAME);
    if (pieces.wants.length === pieces.releases.length) expect(pieces.held).toBe(0); // every piece asked for has been let go
  }
  expect(pieces.wants.length).toBeGreaterThanOrEqual(3);
  // Each ask after the first comes gapMin - preload s after the release that began its rest.
  for (const w of pieces.wants.slice(1)) expect(pieces.releases.some((r) => r.t === w.t - (MUSIC.gapMin - PRELOAD))).toBe(true);
});

test('the homecoming asks at once, and the piece starts as soon as it has loaded (R55)', () => {
  const { out, pieces, f, run } = setup();
  run(20); // piece 0 from 5 s
  run(280, { place: 'maze', zone: 2 }); // out to 300 s: it ended unheard at 125, and was due at 185
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }]); // nothing asked for in the maze, however long
  expect(pieces.held).toBe(0);
  pieces.instant = false;
  const home = f.now;
  run(5, { place: 'base' });
  const settled = home + 0.5; // PLACE_HOLD
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }, { t: settled, i: 1 }]); // the homecoming: one ask at once
  expect(out.plays).toHaveLength(1); // not loaded yet
  pieces.land(1);
  const landed = f.now;
  run(2);
  expect(out.plays.slice(1)).toEqual([{ t: landed, piece: 1 }]);
});

test('back home before the piece is due: asked for at nextAt - preload, not at the gate; back after it is due: asked for at once (R55)', () => {
  // Out at 110 s, so the piece ends unheard at 125 and is due at 185. Back at 150 s (40 s since heard: no homecoming).
  const { pieces, f, run } = setup();
  run(110);
  run(40, { place: 'maze', zone: 1 });
  expect(pieces.wants).toHaveLength(1);
  run(15, { place: 'base' }); // home from 150 s; the ask is due at 165 s
  expect(f.now).toBe(165);
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }]);
  run(FRAME);
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }, { t: 165, i: 1 }]);
  // Back in the maze at that moment with the due time passed: nothing more, until home again.
  const gone = setup();
  gone.run(110);
  gone.run(130, { place: 'maze', zone: 1 }); // to 240 s, past 185
  gone.run(20, { place: 'maze' });
  expect(gone.pieces.wants).toHaveLength(1);
  gone.run(5, { place: 'base' });
  expect(gone.pieces.wants.map((w) => w.i)).toEqual([0, 1]);
});

test('nothing is asked for while the cue is none (night, dawn), nor after a piece is cut at the gates, until the next day begins (R55)', () => {
  // Piece 0 from 565 s into the day plays on through the dusk, and is cut as the night begins (100 s in).
  const { out, pieces, f, run } = setup(day(560));
  run(10);
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }]);
  run(90.5); // frames to 100 s
  expect(pieces.releases).toEqual([{ t: 100, i: 0 }]);
  run(164); // frames to 264 s, the dawn's last second
  expect(f.tp.phase).toBe('dawn');
  expect(pieces.wants).toHaveLength(1);
  expect(pieces.held).toBe(0);
  run(FRAME);
  expect(pieces.wants).toHaveLength(1);
  run(FRAME); // day 2 begins at 265 s: its first piece is due within 5–20 s, so asked for at once
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }, { t: 265, i: 1 }]);
  expect(out.plays).toHaveLength(1);
  run(10);
  expect(out.plays.map((p) => [p.t, p.piece])).toEqual([[5, 0], [270, 1]]);
});

test('a piece due in dusk, after its fade has begun, is not asked for (R55)', () => {
  // Piece 0 from 445 s ends at 565 and is due at 625 s (dusk 25): its ask would fall at dusk 5, where none can start.
  const { pieces, f, run } = setup(day(440));
  run(10);
  run(CONFIG.DAY - 450 + CONFIG.DUSK - 1); // to dusk's last second
  expect(f.tp.phase).toBe('dusk');
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }]);
});

test('a piece due just after the day ends is not asked for in the day, so it is not held through dusk and the night (R55)', () => {
  // One piece, the day begun 60 s in: it plays at 5, 185 and 365 s (the audio clock), and its next is due at 545 s, which is
  // 605 s into the day, 5 s into dusk, where it could not start. Asked for at 525 s (585 into the day) it would be held
  // through dusk and the night.
  const { out, pieces, f, run } = setup(day(60), 1);
  run(539.5); // frames to 539 s: the day's last second
  expect(f.tp.phase).toBe('day');
  expect(pieces.wants.map((w) => w.t)).toEqual([0, 165, 345]);
  expect(pieces.held).toBe(0);
  run(225); // through dusk, night and dawn: frames to 764 s, the dawn's last second
  expect(f.tp.phase).toBe('dawn');
  expect(pieces.wants).toHaveLength(3);
  expect(pieces.held).toBe(0);
  run(FRAME + FRAME); // day 2 begins at 765 s: its first piece is asked for at once
  expect(pieces.wants.map((w) => w.t)).toEqual([0, 165, 345, 765]);
  run(10);
  expect(out.plays.map((p) => p.t)).toEqual([5, 185, 365, 770]);
});

test('off then on in the yard by day asks at once, as before (R23, R55)', () => {
  const { out, pieces, director, f, run } = setup();
  run(30); // piece 0 from 5 s
  director.setEnabled(false);
  run(10);
  pieces.instant = false;
  const wants = pieces.wants.length;
  director.setEnabled(true);
  expect(pieces.wants.slice(wants).map((w) => [w.t, w.i])).toEqual([[f.now - FRAME, 1]]);
  pieces.land(1);
  run(2);
  expect(out.plays.map((p) => p.piece)).toEqual([0, 1]);
  // And on in the gap, with the next not due for a minute: due now, asked at once.
  const rest = setup();
  rest.run(150); // the piece ended at 125; the next is due at 185
  rest.director.setEnabled(false);
  rest.run(5);
  const n = rest.pieces.wants.length;
  rest.director.setEnabled(true);
  expect(rest.pieces.wants.length).toBe(n + 1);
});

test('on in the maze asks for nothing until home (R23, R55)', () => {
  const { pieces, director, run } = setup();
  run(10);
  run(40, { place: 'maze', zone: 1 });
  director.setEnabled(false);
  run(5);
  const wants = pieces.wants.length;
  director.setEnabled(true);
  run(300);
  expect(pieces.wants).toHaveLength(wants);
  run(5, { place: 'base' });
  expect(pieces.wants.length).toBeGreaterThan(wants);
});

test('the title: the first piece is asked for at once, and after it ends the next only at nextAt - preload (R55)', () => {
  const { out, pieces, title } = setup();
  title(3);
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }]);
  title(10); // to 13 s: piece 0 played from 5 s
  expect(out.plays).toEqual([{ t: 5, piece: 0 }]);
  title(112); // to 125 s... the last tick at 124 s
  title(1);
  expect(pieces.releases).toEqual([{ t: 125, i: 0 }]);
  title(39); // ticks to 164 s
  expect(pieces.wants).toHaveLength(1);
  expect(pieces.held).toBe(0);
  title(1); // the tick at 165 s
  expect(pieces.wants).toEqual([{ t: 0, i: 0 }, { t: 165, i: 1 }]);
  title(40);
  expect(out.plays.map((p) => [p.t, p.piece])).toEqual([[5, 0], [185, 1]]);
});

test('after stop(), on before the next title tick asks for nothing (R55)', () => {
  const { pieces, director, run } = setup();
  run(10);
  run(300, { place: 'maze', zone: 1 }); // the piece ended unheard and is long due
  pieces.instant = false;
  run(5, { place: 'base' }); // home: asked for at once, not landed
  expect(pieces.wants).toHaveLength(2);
  director.stop();
  director.setEnabled(false); // lets the wanted piece go
  const wants = pieces.wants.length;
  director.setEnabled(true);
  expect(pieces.wants).toHaveLength(wants);
});
