import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase } from '../../src/core/clock';
import { mixHex, skyAt, type Sky } from '../../src/render/sky';

const rgb = (hex: number): [number, number, number] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const at = (phase: Phase, t: number, day = 1): Sky => skyAt({ day, phase, t });

test('sky phases', () => {
  expect(skyAt({ day: 1, phase: 'day', t: 120 }).sunDir.y).toBeGreaterThan(0.5);
  expect(skyAt({ day: 1, phase: 'day', t: 120 }).fogFar).toBe(110); // the 30 m walls' world is seen 110 m out by day
  const n = skyAt({ day: 1, phase: 'night', t: 60 }); expect(n.isMoon).toBe(true); expect(n.fogFar).toBe(25);
});

describe('sky', () => {
  test('the day sun rises in the east (+x), sets in the west (-x) and stays above the horizon', () => {
    expect(at('day', 0).sunDir.x).toBeGreaterThan(0.5);
    expect(at('day', CONFIG.DAY).sunDir.x).toBeLessThan(-0.5);
    let lastX = Infinity;
    for (let t = 0; t <= CONFIG.DAY; t += 10) {
      const s = at('day', t);
      expect(s.isMoon).toBe(false);
      expect(s.fogFar).toBe(CONFIG.FOG_DAY);
      expect(s.sunDir.y).toBeGreaterThan(0);
      expect(Math.hypot(s.sunDir.x, s.sunDir.y, s.sunDir.z)).toBeCloseTo(1);
      expect(s.sunDir.x).toBeLessThan(lastX);
      lastX = s.sunDir.x;
    }
  });

  test('dusk is low, in the west and red-orange', () => {
    for (const t of [5, 20, 35]) {
      const s = at('dusk', t);
      expect(s.isMoon).toBe(false);
      expect(s.sunDir.y).toBeGreaterThan(0);
      expect(s.sunDir.y).toBeLessThan(0.35);
      expect(s.sunDir.x).toBeLessThan(-0.8);
      const [r, g, b] = rgb(s.sunColor);
      expect(r).toBeGreaterThan(200);
      expect(g).toBeLessThan(r * 0.8);
      expect(b).toBeLessThan(g);
      const [fr, , fb] = rgb(s.fogColor);
      expect(fr).toBeGreaterThan(fb);
    }
  });

  test('night is a cold blue moon arcing east to west, with close fog', () => {
    for (const t of [0, 40, 75, 110, 149]) {
      const s = at('night', t);
      expect(s.isMoon).toBe(true);
      expect(s.fogFar).toBe(CONFIG.FOG_NIGHT);
      expect(s.sunDir.y).toBeGreaterThan(0);
      for (const hex of [s.sunColor, s.fogColor, s.background]) {
        const [r, , b] = rgb(hex);
        expect(b).toBeGreaterThan(r);
      }
    }
    expect(at('night', 10).sunDir.x).toBeGreaterThan(0.5);
    expect(at('night', 140).sunDir.x).toBeLessThan(-0.5);
    expect(at('night', 75).sunIntensity).toBeLessThan(at('day', 120).sunIntensity / 2);
    expect(at('night', 75).ambient).toBeLessThan(at('day', 120).ambient / 2);
  });

  test('dawn blends from the night look into the next morning', () => {
    const night = at('night', CONFIG.NIGHT);
    const dawn0 = at('dawn', 0);
    expect(dawn0.fogFar).toBeCloseTo(night.fogFar);
    expect(dawn0.background).toBe(night.background);
    const mid = at('dawn', CONFIG.DAWN / 2);
    expect(mid.fogFar).toBeGreaterThan(CONFIG.FOG_NIGHT);
    expect(mid.fogFar).toBeLessThan(CONFIG.FOG_DAY);
    expect(mid.isMoon).toBe(false);
    expect(mid.sunDir.x).toBeGreaterThan(0.5); // the sun comes up in the east
    const end = at('dawn', CONFIG.DAWN, 1), morning = at('day', 0, 2);
    expect(end.fogFar).toBeCloseTo(morning.fogFar);
    expect(end.background).toBe(morning.background);
    expect(end.sunDir.x).toBeCloseTo(morning.sunDir.x);
    expect(end.sunDir.y).toBeCloseTo(morning.sunDir.y);
  });

  test('day hands over to dusk without a jump', () => {
    const a = at('day', CONFIG.DAY), b = at('dusk', 0);
    expect(b).toEqual({ ...a, sunDir: expect.any(Object) });
    expect(b.sunDir.x).toBeCloseTo(a.sunDir.x);
    expect(b.sunDir.y).toBeCloseTo(a.sunDir.y);
  });

  test('the light is dim where the sun hands over to the moon, so the shadow flip is not seen', () => {
    expect(at('dusk', CONFIG.DUSK).sunIntensity).toBeLessThan(0.2);
    expect(at('night', 0).sunIntensity).toBeLessThan(0.2);
    expect(at('night', CONFIG.NIGHT).sunIntensity).toBeLessThan(0.2);
    expect(at('dawn', 0).sunIntensity).toBeLessThan(0.2);
  });

  test('skyAt stays a pure module: sky.ts imports three for types only', () => {
    const src = readFileSync('src/render/sky.ts', 'utf8');
    expect(src).not.toMatch(/^import (?!type )[^;]*from 'three'/m);
  });

  test('mixHex blends each channel', () => {
    expect(mixHex(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(mixHex(0x102030, 0xa0b0c0, 0)).toBe(0x102030);
    expect(mixHex(0x102030, 0xa0b0c0, 1)).toBe(0xa0b0c0);
    expect(mixHex(0xff0000, 0x0000ff, 0.25)).toBe(0xbf0040);
  });
});
