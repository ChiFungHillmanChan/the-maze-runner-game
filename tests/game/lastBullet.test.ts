import { expect, onTestFinished, test, vi } from 'vitest';
import { END_AFTER, SHOT_AFTER, lastBullet, type LastBulletParts } from '../../src/game/lastBullet';
import { Blackout, type BlackoutOpts } from '../../src/ui/overlays';

// Ending 6 is never shown (spec 10.6): black at once, everything shut and silent, one shot, then the end screen.

function parts(active = false) {
  const log: string[] = [];
  const started: { fadeOut: number; work: () => void; caption: string | null; opts: BlackoutOpts }[] = [];
  const p: LastBulletParts = {
    blackout: {
      active,
      start(fadeOut, work, caption = null, opts = {}) {
        log.push('start');
        started.push({ fadeOut, work, caption, opts });
        return true;
      },
    },
    endTalk: () => void log.push('endTalk'),
    closeOverlays: () => void log.push('closeOverlays'),
    silence: () => void log.push('silence'),
    shot: () => void log.push('shot'),
    end: () => void log.push('end'),
  };
  return { p, log, started };
}

test('the talk ends, the overlays shut and the sound stops, then the blackout cuts to black and stays, with no caption', () => {
  const { p, log, started } = parts();
  expect(lastBullet(p)).toBe(true);
  expect(log).toEqual(['endTalk', 'closeOverlays', 'silence', 'start']);
  expect(started).toHaveLength(1);
  const s = started[0];
  expect([SHOT_AFTER, END_AFTER]).toEqual([1.5, 2.5]);
  expect([s.fadeOut, s.caption]).toEqual([1.5, null]);
  expect(s.opts).toEqual({ cut: true, stay: true, then: { after: 2.5, work: expect.any(Function) } });
  // Under the black: the one shot, then the end screen, and nothing else.
  log.length = 0;
  s.work();
  expect(log).toEqual(['shot']);
  s.opts.then!.work();
  expect(log).toEqual(['shot', 'end']);
});

/** The console's warnings, kept off the test's output: each call's first word. */
function warnings(): () => unknown[] {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  return () => warn.mock.calls.map((c) => c[0]);
}

test("a blackout already running: nothing is done, so no sound stops for good under a black that would refuse this one, and the console says so. The run never comes here under one (Game's gate keeps the ending for a black that lifts)", () => {
  const said = warnings();
  const { p, log } = parts(true);
  expect(lastBullet(p)).toBe(false);
  expect(log).toEqual([]);
  expect(said()).toEqual(['[shiftwall] ending 6 was begun under a black: it is ignored']);
});

test('on the real blackout: black from the first frame, the shot at 1.5 s, the end at 4 s, and the black never lifts', () => {
  const levels: number[] = [];
  const captions: (string | null)[] = [];
  const blackout = new Blackout({ set: (l) => void levels.push(l), caption: (t) => void captions.push(t) });
  const { p, log } = parts();
  p.blackout = blackout;
  expect(lastBullet(p)).toBe(true);
  expect(levels).toEqual([1]); // before any step
  const run = (frames: number): void => {
    for (let i = 0; i < frames; i++) blackout.step(0.1);
  };
  run(14); // 1.4 s
  expect(log).toEqual(['endTalk', 'closeOverlays', 'silence']);
  run(2); // 1.6 s
  expect(log.slice(3)).toEqual(['shot']);
  run(23); // 3.9 s
  expect(log.slice(3)).toEqual(['shot']);
  run(2); // 4.1 s
  expect(log.slice(3)).toEqual(['shot', 'end']);
  blackout.step(600);
  expect(blackout.active).toBe(true);
  expect(new Set(levels)).toEqual(new Set([1])); // never anything but black
  expect(captions.every((c) => c === null)).toBe(true); // and never a word on it
  const said = warnings();
  expect(lastBullet(p)).toBe(false); // it cannot run twice
  expect(said()).toHaveLength(1);
  expect(log.slice(3)).toEqual(['shot', 'end']);
});
