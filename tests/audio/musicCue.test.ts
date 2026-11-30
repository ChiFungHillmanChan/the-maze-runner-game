import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { baseDuskLevel, MUSIC, musicCue, musicCueInto, type MusicCue, urgencyAt } from '../../src/audio/musicCue';
import type { TimePoint } from '../../src/core/clock';

const day = (t: number): TimePoint => ({ day: 3, phase: 'day', t });
const dusk = (t: number): TimePoint => ({ day: 3, phase: 'dusk', t });
const night = (t: number): TimePoint => ({ day: 3, phase: 'night', t });
const dawn = (t: number): TimePoint => ({ day: 3, phase: 'dawn', t });

test('urgency is 0 until the runners are back, and 1 as the gates shut', () => {
  expect(urgencyAt(day(0))).toBe(0);
  expect(urgencyAt(day(CONFIG.RUNNERS.back))).toBe(0);
  expect(urgencyAt(dusk(CONFIG.DUSK))).toBe(1);
  expect(urgencyAt(night(10))).toBe(0);
  expect(urgencyAt(dawn(5))).toBe(0);
});

test('urgency only rises, and is clearly up by the start of dusk', () => {
  // Every 5 s from the runners' return to the last second of dusk: each step is at least the last.
  let last = urgencyAt(day(CONFIG.RUNNERS.back));
  for (let t = CONFIG.RUNNERS.back + 5; t < CONFIG.DAY; t += 5) {
    const u = urgencyAt(day(t));
    expect(u).toBeGreaterThanOrEqual(last);
    last = u;
  }
  for (let t = 0; t <= CONFIG.DUSK; t += 5) {
    const u = urgencyAt(dusk(t));
    expect(u).toBeGreaterThanOrEqual(last);
    last = u;
  }
  expect(urgencyAt(dusk(0))).toBeGreaterThanOrEqual(0.5);
});

test('the base music is full by day and gone by the gates’ last 15 s', () => {
  expect(baseDuskLevel(day(599))).toBe(1);
  expect(baseDuskLevel(dusk(0))).toBe(1);
  expect(baseDuskLevel(dusk(CONFIG.DUSK - CONFIG.GATE_CLOSE))).toBe(0);
  expect(baseDuskLevel(dusk(CONFIG.DUSK))).toBe(0);
  // Strictly falling from dusk 0 to the start of the gates' close.
  let last = baseDuskLevel(dusk(0));
  for (let t = 1; t <= CONFIG.DUSK - CONFIG.GATE_CLOSE; t++) {
    const level = baseDuskLevel(dusk(t));
    expect(level).toBeLessThan(last);
    last = level;
  }
  expect(baseDuskLevel(night(0))).toBe(0);
  expect(baseDuskLevel(dawn(0))).toBe(0);
});

test('the cue by phase and place', () => {
  expect(musicCue(day(100), 'base', 2)).toMatchObject({ kind: 'base', baseLevel: 1 });
  expect(musicCue(day(100), 'maze', 2)).toMatchObject({ kind: 'maze', urgency: 0, zone: 2 });
  expect(musicCue(dusk(59), 'maze', 4).urgency).toBeGreaterThan(0.9);
  expect(musicCue(night(1), 'maze', 0).kind).toBe('none');
  expect(musicCue(dawn(1), 'base', 0).kind).toBe('none');
});

test('the base cue carries the dusk fade, and the maze cue carries none', () => {
  const mid = dusk(20);
  expect(musicCue(mid, 'base', 1).baseLevel).toBe(baseDuskLevel(mid));
  expect(musicCue(mid, 'base', 1).baseLevel).toBeGreaterThan(0);
  expect(musicCue(mid, 'maze', 1).baseLevel).toBe(0);
  expect(musicCue(night(1), 'base', 1).baseLevel).toBe(0);
});

test('musicCueInto writes the cue into the one it is given and returns it: the same cue as musicCue, nothing made (review M4)', () => {
  const out: MusicCue = { kind: 'maze', urgency: 0.7, zone: 5, baseLevel: 0.4 };
  const points = [day(0), day(CONFIG.RUNNERS.back + 30), day(CONFIG.DAY - 1), dusk(0), dusk(CONFIG.DUSK - CONFIG.GATE_CLOSE / 2), dusk(CONFIG.DUSK - 1), night(5), dawn(5)];
  for (const tp of points) {
    for (const place of ['base', 'maze'] as const) {
      for (const zone of [0, 3]) {
        expect(musicCueInto(out, tp, place, zone)).toBe(out);
        expect(out, `${tp.phase} ${tp.t} ${place} ${zone}`).toEqual(musicCue(tp, place, zone));
      }
    }
  }
});

test('the music constants are the spec’s', () => {
  expect(MUSIC).toEqual({
    gapMin: 60, gapMax: 180, firstMin: 5, firstMax: 20, homeAfter: 60, crossfade: 3, closeFade: 1, resolve: 3,
    offFade: 1, talkDuck: 0.5, cutsceneDuck: 0, titleLevel: 0.6, preload: 20,
  });
});
