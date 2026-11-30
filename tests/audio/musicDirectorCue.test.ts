import { expect, test, vi } from 'vitest';
import { musicCue, musicCueInto, type MusicCue } from '../../src/audio/musicCue';
import { MusicDirector, type MusicFrame, type MusicOut } from '../../src/audio/musicDirector';
import type { PieceSource } from '../../src/audio/musicLoader';
import type { Phase } from '../../src/core/clock';

// Review M4: the director's update makes no cue object a frame. The cue module is the real one, watched: musicCue (a
// fresh cue each call) is never called by update, and musicCueInto always writes into the same scratch cue.
vi.mock('../../src/audio/musicCue', async (actual) => {
  const real = await actual<typeof import('../../src/audio/musicCue')>();
  return { ...real, musicCue: vi.fn(real.musicCue), musicCueInto: vi.fn(real.musicCueInto) };
});

const none = (): void => {};
const out: MusicOut = { basePlay: none, baseLevel: none, baseStop: none, mazeMusic: none, mazeStop: none, mazeResolve: none, musicDuck: none };
const pieces: PieceSource = { count: 4, buffer: () => null, failed: () => false, want: none, release: none, arm: none };

test("the director's update writes each frame's cue into one scratch cue: no new cue a frame", () => {
  const director = new MusicDirector(out, pieces, () => 0.5);
  const f: MusicFrame = { now: 0, tp: { day: 1, phase: 'day', t: 0 }, place: 'base', zone: 0, talking: false, cutscene: false };
  const phases: readonly Phase[] = ['day', 'dusk', 'night', 'dawn'];
  let frames = 0;
  for (const phase of phases) {
    for (const place of ['base', 'maze', 'base'] as const) {
      for (let k = 0; k < 20; k++, frames++) {
        f.now += 0.1;
        f.tp = { day: 1, phase, t: k };
        f.place = place;
        f.zone = k % 6;
        director.update(f);
      }
    }
  }
  expect(musicCue).not.toHaveBeenCalled();
  const calls = vi.mocked(musicCueInto).mock.calls;
  expect(calls).toHaveLength(frames);
  const scratch = new Set<MusicCue>(calls.map((c) => c[0]));
  expect(scratch.size).toBe(1);
});
