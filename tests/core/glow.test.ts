import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase } from '../../src/core/clock';
import { GLOW, glowLevel, glowStart, rootPulse } from '../../src/core/glow';

const night = (day: number, t: number, phase: Phase = 'night') => ({ day, phase, t });

/** The first day with a glow for `seed`, and its start. */
function firstGlow(seed: number): { day: number; start: number } {
  for (let day = 1; day <= 400; day++) {
    const start = glowStart(seed, day);
    if (start !== null) return { day, start };
  }
  throw new Error(`no glow for seed ${seed}`);
}

test('the window: the glow comes after the Husks have risen and ends inside the night', () => {
  expect(GLOW.earliest).toBeGreaterThanOrEqual(CONFIG.NIGHTS.riseAt + CONFIG.HUSK.emerge);
  expect(GLOW.latest + GLOW.seconds).toBeLessThanOrEqual(CONFIG.NIGHT);
});

test('the glow\'s nights belong to the seed', () => {
  for (let d = 1; d <= 40; d++) expect(glowStart(7, d)).toBe(glowStart(7, d));
  let differ = false;
  for (let d = 1; d <= 40; d++) if (glowStart(1, d) !== glowStart(2, d)) differ = true;
  expect(differ).toBe(true);
  expect(glowStart(1, 0)).toBeNull();
  expect(glowStart(1, 2.5)).toBeNull();
  expect(glowStart(1, -3)).toBeNull();
});

test('about one night in four, each starting on a whole second in [15, 100]', () => {
  for (let seed = 1; seed <= 5; seed++) {
    let glows = 0;
    for (let d = 1; d <= 400; d++) {
      const s = glowStart(seed, d);
      if (s === null) continue;
      glows++;
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(15);
      expect(s).toBeLessThanOrEqual(100);
    }
    expect(glows / 400).toBeGreaterThanOrEqual(0.2);
    expect(glows / 400).toBeLessThanOrEqual(0.3);
  }
});

test('the level fades in over 2 s and out over the last 3 s, only at night', () => {
  const { day, start: S } = firstGlow(1);
  const at = (t: number, phase: Phase = 'night') => glowLevel(1, night(day, t, phase));
  expect(at(S - 0.01)).toBe(0);
  expect(at(S + 1)).toBeCloseTo(0.5, 9);
  expect(at(S + 2)).toBe(1);
  expect(at(S + 20)).toBe(1);
  expect(at(S + 43.5)).toBeCloseTo(0.5, 9);
  expect(at(S + 45)).toBe(0);
  for (const phase of ['dusk', 'dawn', 'day'] as const) {
    for (const t of [S + 1, S + 2, S + 20, S + 43.5]) expect(at(t, phase)).toBe(0);
  }
});

test('once a night: the lit steps form one run, at most 45 s long', () => {
  for (let seed = 1; seed <= 5; seed++) {
    for (let day = 1; day <= 40; day++) {
      const lit: number[] = [];
      for (let i = 0; i <= 300; i++) if (glowLevel(seed, night(day, i * 0.5)) > 0) lit.push(i);
      if (glowStart(seed, day) === null) { expect(lit).toEqual([]); continue; }
      expect(lit.length).toBeGreaterThan(0);
      for (let k = 1; k < lit.length; k++) expect(lit[k]).toBe(lit[k - 1] + 1);
      expect((lit[lit.length - 1] - lit[0]) * 0.5).toBeLessThanOrEqual(GLOW.seconds);
    }
  }
});

test('the roots pulse with the level', () => {
  expect(rootPulse(0, 7)).toBe(0);
  expect(rootPulse(1, 0)).toBeCloseTo(0.6, 9);
  expect(rootPulse(1, 0.5)).toBeCloseTo(1, 9);
  expect(rootPulse(1, 1.5)).toBeCloseTo(0.2, 9);
});
