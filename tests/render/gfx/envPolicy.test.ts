import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  ENV_HEMI, ENV_JUMP, ENV_LEVEL, ENV_LIVE_MS, ENV_MIN_GAP_MS, ENV_SUN_DEG, ENV_TRUST_MS, SKY_LIGHT_MS, envDue, envForced, envKey, envMode,
  envMoved, envMovedSince, heldIntensity, heldMap, type EnvKey,
} from '../../../src/render/gfx/envPolicy';
import { skyAt, type Sky } from '../../../src/render/sky';

/** A key toward `d` (a unit vector), no night, a white sun. */
const key = (d: { x: number; y: number; z: number } | Sky): EnvKey => {
  if ('sunDir' in d) return envKey(d, blank());
  return { x: d.x, y: d.y, z: d.z, night: 0, r: 1, g: 1, b: 1 };
};
const blank = (): EnvKey => ({ x: 0, y: 0, z: 0, night: 0, r: 0, g: 0, b: 0 });
/** `a`'s direction turned `deg` degrees about the up axis. */
const rotate = (a: EnvKey, deg: number): { x: number; y: number; z: number } => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return { x: a.x * c - a.z * s, y: a.y, z: a.x * s + a.z * c };
};
const a = key({ x: 1, y: 0, z: 0 }), turned = key(rotate(a, 3)), barely = key(rotate(a, 1));

test('the numbers', () => {
  expect([ENV_LIVE_MS, ENV_MIN_GAP_MS, ENV_SUN_DEG, ENV_LEVEL, ENV_JUMP]).toEqual([8, 4000, 3, 0.04, 4]);
});

test('on passes, a bake of 8 ms or less runs live; a dearer one is held', () => {
  expect(envMode(6, 'passes')).toBe('live'); expect(envMode(8, 'passes')).toBe('live');
  expect(envMode(8.1, 'passes')).toBe('held'); expect(envMode(Infinity, 'passes')).toBe('held');
});

test('R5-15: the fail-safe defaults: no route given is the direct one, and a median under 0.5 ms is not trusted', () => {
  expect(envMode(6)).toBe('held'); // the route defaults to 'direct'
  expect(ENV_TRUST_MS).toBe(0.5);
  expect(envMode(0.49, 'passes')).toBe('held'); // a read that synced nothing: the bake was not timed at all
  expect(envMode(0, 'passes')).toBe('held');
  expect(envMode(0.5, 'passes')).toBe('live');
  expect(envMode(NaN, 'passes')).toBe('held');
});

test('R5-13: envMovedSince reads the Sky as envMoved reads its key, with no key written; the throttle is 100 ms', () => {
  expect(SKY_LIGHT_MS).toBe(100);
  const out = blank();
  const phases = [['dawn', 15], ['day', 600], ['dusk', 60], ['night', 150]] as const;
  const skies = phases.flatMap(([phase, len]) => Array.from({ length: 12 }, (_, i) => skyAt({ day: 1, phase, t: (len * i) / 12 })));
  for (const from of skies.filter((_, i) => i % 5 === 0)) {
    const last = envKey(from, blank());
    for (const sky of skies) expect(envMovedSince(last, sky)).toBeCloseTo(envMoved(last, envKey(sky, out)), 12);
  }
});

test('R5-3: the direct route (Low, or no half-float targets) is held however cheap the bake; the passes route by the bake', () => {
  expect(envMode(1, 'direct')).toBe('held');
  expect(envMode(0, 'direct')).toBe('held');
  expect(envMode(6, 'passes')).toBe('live');
  expect(envMode(9, 'passes')).toBe('held');
});

test('the sky has moved enough to show after 3° of sun, or 0.04 of night or colour', () => {
  expect(envMoved(a, turned)).toBeGreaterThanOrEqual(1); expect(envMoved(a, barely)).toBeLessThan(1);
  expect(envMoved(a, { ...a, night: a.night + 0.04 })).toBeGreaterThanOrEqual(1);
  expect(envMoved(a, a)).toBe(0);
  // Each colour channel on its own, and the largest of the measures is the one that counts.
  for (const c of ['r', 'g', 'b'] as const) {
    expect(envMoved(a, { ...a, [c]: a[c] - 0.04 })).toBeCloseTo(1, 9);
    expect(envMoved(a, { ...a, [c]: a[c] - 0.02 })).toBeCloseTo(0.5, 9);
  }
  expect(envMoved(a, { ...key(rotate(a, 1.5)), night: 0.08 })).toBeCloseTo(2, 9);
  expect(envMoved(a, key(rotate(a, 6)))).toBeCloseTo(2, 9);
  expect(envMoved(a, key(rotate(a, 180)))).toBeCloseTo(60, 6); // the far side: no NaN from a dot of -1
});

test('a small move waits out the gap; nothing moves, nothing bakes', () => {
  expect(envDue(a, turned, 1000)).toBe(false); expect(envDue(a, turned, 4000)).toBe(true); expect(envDue(a, a, 1e9)).toBe(false);
  expect(envDue(a, barely, 1e9)).toBe(false); // under a threshold, however long it waits
  expect(envDue(a, key(rotate(a, 3 * ENV_JUMP)), 0)).toBe(true); // a jump goes at once
  expect(envDue(a, key(rotate(a, 3 * ENV_JUMP - 0.3)), 0)).toBe(false);
});

test('Review Focus 3: a jump (a debug time key, sleeping to dawn, the ending\'s light) bakes at once', () =>
  expect(envDue(key(skyAt({ day: 1, phase: 'night', t: 60 })), key(skyAt({ day: 1, phase: 'day', t: 0 })), 0)).toBe(true));

test('held: the day map by sun, the night map by moon', () => {
  expect(heldMap(skyAt({ day: 1, phase: 'dusk', t: 50 }))).toBe('day'); expect(heldMap(skyAt({ day: 1, phase: 'night', t: 1 }))).toBe('night');
  expect(heldMap(skyAt({ day: 1, phase: 'dawn', t: 0 }))).toBe('day');
});

test('the held maps swap where the light is least: env 0.15 at the sun and moon hand-over', () => {
  for (const tp of [{ day: 1, phase: 'dusk', t: 60 }, { day: 1, phase: 'night', t: 0 }, { day: 1, phase: 'night', t: 150 }, { day: 2, phase: 'dawn', t: 0 }] as const) {
    expect(skyAt(tp).env).toBeCloseTo(0.15, 9);
  }
});

test('envKey: the light\'s direction, the night amount and the sun\'s colour 0..1, written into `out`', () => {
  const sky = skyAt({ day: 1, phase: 'dusk', t: 20 }), out = blank();
  expect(envKey(sky, out)).toBe(out);
  expect(out).toEqual({
    x: sky.sunDir.x, y: sky.sunDir.y, z: sky.sunDir.z, night: sky.night,
    r: ((sky.sunColor >> 16) & 255) / 255, g: ((sky.sunColor >> 8) & 255) / 255, b: (sky.sunColor & 255) / 255,
  });
});

test('the dev server\'s ?env=live|held|off, and nothing else', () => {
  expect(envForced('?env=live')).toBe('live');
  expect(envForced('?shots=1&env=held')).toBe('held');
  expect(envForced('?env=off')).toBe('off');
  expect(envForced('?env=none')).toBeUndefined();
  expect(envForced('')).toBeUndefined();
});

test('R5-8: held\'s intensity is the Sky\'s env times the sky\'s light over its map\'s; its light is env x the sky\'s light', () => {
  expect(heldIntensity(0.15, 1, 1)).toBe(0.15);
  expect(heldIntensity(0.05, 0.3, 1.2)).toBeCloseTo(0.0125, 15);
  for (const [env, light, from] of [[0.6, 0.007, 0.007], [0.15, 0.007, 1.13], [0.05, 0.2, 0.007]]) {
    expect(heldIntensity(env, light, from) * from).toBeCloseTo(env * light, 15);
  }
  expect(heldIntensity(0.15, 1, 0)).toBe(0); // a black map's sky: nothing, not Infinity
});

test('R5-10: ENV_HEMI is a positive, finite share', () => {
  expect(ENV_HEMI).toBeGreaterThan(0);
  expect(Number.isFinite(ENV_HEMI)).toBe(true);
});

test('envPolicy stays pure: no three, no DOM', () => {
  const src = readFileSync('src/render/gfx/envPolicy.ts', 'utf8');
  expect(src).not.toMatch(/from 'three'/);
  expect(src).not.toMatch(/\b(document|window|performance)\./);
});
