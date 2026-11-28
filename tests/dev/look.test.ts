import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { LOOK_DEVICE, LOOK_TIMES, LOOK_WAIT_MS, lookRoute, lookViews, lookWaitMs } from '../../src/dev/look';

test('a shots URL that asks for the look page is sent to it, once', () => {
  expect(lookRoute('/?shots=1&preset=high&only=check-dusk&look=1')).toBe('/baselook.html?shots=1&preset=high&only=check-dusk&look=1');
  expect(lookRoute('/?shots=1&preset=high')).toBeNull();
  expect(lookRoute('/baselook.html?look=1')).toBeNull();
  expect(lookRoute('/src/dev/look.ts?look=1')).toBeNull();
});

test('look=maze goes to the maze look page; look=1 still goes to the base one', () => {
  expect(lookRoute('/?shots=1&preset=low&look=maze')).toBe('/mazelook.html?shots=1&preset=low&look=maze');
  expect(lookRoute('/?look=1')).toBe('/baselook.html?look=1');
  expect(lookRoute('/mazelook.html?look=maze')).toBeNull();
  expect(lookRoute('/?look=nothing')).toBeNull();
  expect(lookRoute('/?x=overlook=1')).toBeNull(); // the server's prefilter lets it through; lookRoute reads the query's own keys
});

test('the dev server hands any look= request to lookRoute, not only look=1 (the rule stays lookRoute\'s)', () => {
  const config = readFileSync('vite.config.ts', 'utf8');
  expect(config).toMatch(/includes\('look='\)/);
  expect(config).not.toMatch(/includes\('look=1'\)/);
});

test('views are every exhibit at afternoon, dusk and night; only= picks some; an unknown name is an error', () => {
  expect(lookViews(['a', 'b'], null)).toEqual(['a-afternoon', 'a-dusk', 'a-night', 'b-afternoon', 'b-dusk', 'b-night']);
  expect(lookViews(['a', 'b'], 'b-night,a-dusk')).toEqual(['a-dusk', 'b-night']);
  expect(() => lookViews(['a'], 'c-dusk')).toThrow(/c-dusk/);
});

test('the look times are the game shots times', () => {
  expect(LOOK_TIMES).toEqual({
    afternoon: { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 },
    dusk: { day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 },
    night: { day: 1, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 },
  });
});

test('the look device is the desktop the scene kit means by a tier (scene.ts keeps its own copy private)', () => {
  const m = /const DESKTOP = \{ touch: (\w+), shortSide: (\d+) \} as const;/.exec(readFileSync('src/render/scene.ts', 'utf8'));
  expect(m).not.toBeNull();
  expect(LOOK_DEVICE).toEqual({ touch: m![1] === 'true', shortSide: Number(m![2]) });
});

test('?wait= is how many seconds the page waits for its textures: 30 by default, longer under load', () => {
  expect(LOOK_WAIT_MS).toBe(30_000);
  expect(lookWaitMs(null)).toBe(30_000);
  expect(lookWaitMs('600')).toBe(600_000);
  expect(lookWaitMs('2.5')).toBe(2_500);
  for (const bad of ['', ' ', '0', '-5', 'all', 'NaN', 'Infinity']) expect(() => lookWaitMs(bad), bad).toThrow(/wait/);
});
