import { existsSync, statSync } from 'node:fs';
import { expect, test } from 'vitest';
import { REEL_SCENES, REEL_SECONDS, reelPlays, sceneAt } from '../../src/ui/titleReel';

// The title's reel: which scene is playing at a moment of it, who gets the video at all, and what its files weigh.

test('the reel shows the maze, the people and the night, in that order, each with a line', () => {
  expect(REEL_SCENES.map((s) => s.id)).toEqual(['maze', 'people', 'night']);
  expect(REEL_SCENES.map((s) => s.name)).toEqual(['The maze', 'The people', 'The night']);
  for (const s of REEL_SCENES) expect(s.line.length, s.id).toBeGreaterThan(20);
  // Each scene starts after the one before it, inside the reel, and its tile seeks to a moment that is already its own.
  expect(REEL_SCENES[0].from).toBe(0);
  for (let i = 1; i < REEL_SCENES.length; i++) expect(REEL_SCENES[i].from).toBeGreaterThan(REEL_SCENES[i - 1].from);
  for (const s of REEL_SCENES) {
    expect(s.seek).toBeGreaterThanOrEqual(s.from);
    expect(s.seek).toBeLessThan(REEL_SECONDS);
  }
});

test('sceneAt names the scene playing, and wraps as the loop does', () => {
  expect(sceneAt(0)).toBe(0);
  expect(sceneAt(8.2)).toBe(0);
  expect(sceneAt(8.25)).toBe(1);
  expect(sceneAt(17.2)).toBe(1);
  expect(sceneAt(17.25)).toBe(2);
  expect(sceneAt(REEL_SECONDS - 0.01)).toBe(2);
  expect(sceneAt(REEL_SECONDS)).toBe(0);
  expect(sceneAt(REEL_SECONDS + 9)).toBe(1);
  expect(sceneAt(-1)).toBe(2);
  // A tile's own seek lands in its own scene.
  REEL_SCENES.forEach((s, i) => expect(sceneAt(s.seek), s.id).toBe(i));
});

test('the video plays for nobody who asked for less motion or less data', () => {
  expect(reelPlays({ reducedMotion: false, saveData: false })).toBe(true);
  expect(reelPlays({ reducedMotion: true, saveData: false })).toBe(false);
  expect(reelPlays({ reducedMotion: false, saveData: true })).toBe(false);
});

test('the files stay light: the reel under 4 MB, each still under 260 kB, each tile under 12 kB', () => {
  const size = (name: string): number => {
    const file = new URL(`../../src/ui/title/${name}`, import.meta.url);
    expect(existsSync(file), name).toBe(true);
    return statSync(file).size;
  };
  expect(size('reel.mp4')).toBeLessThan(4_000_000);
  for (const s of REEL_SCENES) {
    expect(size(`${s.id}.webp`), s.id).toBeLessThan(260_000);
    expect(size(`${s.id}-small.webp`), s.id).toBeLessThan(12_000);
  }
});
