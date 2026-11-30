import { expect, test } from 'vitest';
import { isFlagName } from '../../src/people/state';
import { CLIP_NAMES } from '../../src/render/characters';
import {
  F, GATE_PAIRS, GATE_SCENES, heard, MISSION_IDS, mission, SCENE_IDS, SCENE_MOTIONS, STORY_PROPS, STORY_SOUNDS, TALK_SETS, type Need,
} from '../../src/story/ids';

test('SCENE_MOTIONS equals the keys of CLIP_NAMES', () => {
  expect([...SCENE_MOTIONS].sort()).toEqual(Object.keys(CLIP_NAMES).sort());
  expect(SCENE_MOTIONS).toHaveLength(12);
});

test('every flag in F, every heard(1..6) and every mission flag matches FLAG_NAME', () => {
  for (const flag of Object.values(F)) expect(isFlagName(flag), flag).toBe(true);
  for (let n = 1; n <= 6; n++) {
    expect(heard(n)).toBe(`heard.${n}`);
    expect(isFlagName(heard(n)), heard(n)).toBe(true);
  }
  for (const id of MISSION_IDS) {
    expect(mission(id)).toBe(`m.${id}`);
    expect(isFlagName(mission(id)), id).toBe(true);
  }
});

test('every TALK_SETS flag is in F', () => {
  const flags = new Set<string>(Object.values(F));
  let n = 0;
  for (const set of Object.values(TALK_SETS)) {
    for (const entry of set) {
      if (typeof entry === 'string') { expect(flags.has(entry), entry).toBe(true); n++; }
    }
  }
  expect(n).toBeGreaterThan(10);
});

test('the lists have no duplicates, and the gate scenes are scenes', () => {
  expect(new Set(SCENE_IDS).size).toBe(SCENE_IDS.length);
  expect(new Set(MISSION_IDS).size).toBe(MISSION_IDS.length);
  expect(new Set(Object.values(F)).size).toBe(Object.values(F).length);
  expect(SCENE_IDS).toHaveLength(24);
  // Found replaces the trailer and the arrival: you wake in the maze, and there is no cage.
  expect(SCENE_IDS[0]).toBe('found');
  for (const gone of ['trailer', 'arrival']) expect(SCENE_IDS as readonly string[]).not.toContain(gone);
  for (const id of GATE_SCENES) expect(SCENE_IDS).toContain(id);
  expect(GATE_PAIRS).toHaveLength(GATE_SCENES.length);
});

test('stage 3: the missions in graph order, flag needs, Ivo hurt and the map tube prop', () => {
  expect(MISSION_IDS).toEqual([
    'trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue', 'maptube', 'whisper', 'ready', 'kill', 'code', 'exit',
    'council', 'final', 'end',
    'meettove', 'meetarlo',
    'allnight', 'unseen', 'quickfeet', 'earlyout',
  ]);
  const need: Need = 'flag:came.tove';
  expect(need).toBe('flag:came.tove');
  expect(F.hurt).toBe('ivo.hurt');
  expect(STORY_PROPS).toContain('tube');
});

test('stage 4: the glow\'s drone among the story\'s own sounds, and the twenty-first\'s prop', () => {
  expect(STORY_SOUNDS.indexOf('glow')).toBe(STORY_SOUNDS.indexOf('swing') + 1);
  expect(STORY_PROPS).toContain('husk21');
});
