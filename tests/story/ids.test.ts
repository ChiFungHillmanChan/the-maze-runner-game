import { expect, test } from 'vitest';
import { CAST } from '../../src/people/cast';
import { isFlagName } from '../../src/people/state';
import { CLIP_NAMES } from '../../src/render/characters';
import {
  askFlag, F, GATE_PAIRS, GATE_SCENES, heard, heldFlag, MEMORY_IDS, MEMORY_PEOPLE, memoryId, MISSION_IDS, mission, remembers,
  SCENE_IDS, SCENE_MOTIONS, STORY_PROPS, STORY_SOUNDS, TALK_SETS, type Need,
} from '../../src/story/ids';
import { MOVIE_IDS } from '../../src/story/movies';

test('SCENE_MOTIONS equals the keys of CLIP_NAMES', () => {
  expect([...SCENE_MOTIONS].sort()).toEqual(Object.keys(CLIP_NAMES).sort());
  expect(SCENE_MOTIONS).toHaveLength(19);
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
  expect(SCENE_IDS).toHaveLength(74); // 48, the beta's 21 ending scenes (beta stage 01), the lift's three (beta stage 07), and No Walls' morning and White's other take (beta stage 11)
  // Found replaces the trailer and the arrival: you wake in the maze, and there is no cage.
  expect(SCENE_IDS[0]).toBe('found');
  for (const gone of ['trailer', 'arrival']) expect(SCENE_IDS as readonly string[]).not.toContain(gone);
  for (const id of GATE_SCENES) expect(SCENE_IDS).toContain(id);
  expect(GATE_PAIRS).toHaveLength(GATE_SCENES.length);
});

test('stage 3: the missions in graph order, flag needs, Ivo hurt and the map tube prop', () => {
  expect(MISSION_IDS).toEqual([
    'trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue', 'maptube', 'whisper', 'ready', 'kill', 'code', 'exit',
    'box', 'council', 'final', 'end',
    'meettove', 'meetarlo',
    ...MEMORY_IDS, 'oldcamp',
    'truck', 'drivelesson',
    'allnight', 'unseen', 'quickfeet', 'earlyout', 'everyname',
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

test('stage 5: the memory ids, their flags, remembers, and the keepsake prop', () => {
  expect([...MEMORY_PEOPLE]).toEqual(CAST.map((d) => d.id));
  expect([...MEMORY_IDS]).toEqual(MEMORY_PEOPLE.map(memoryId));
  expect(memoryId('tamsin')).toBe('memtamsin');
  expect(askFlag('tamsin')).toBe('ask.tamsin');
  expect(heldFlag('oldcamp')).toBe('held.oldcamp');
  for (const npc of MEMORY_PEOPLE) for (const f of [askFlag(npc), heldFlag(npc)]) expect(isFlagName(f), f).toBe(true);
  expect(isFlagName(heldFlag('oldcamp'))).toBe(true);
  expect(remembers({}, 'lio')).toBe(false);
  expect(remembers({ 'm.memlio': 9 }, 'lio')).toBe(true);
  expect(MISSION_IDS.slice(19, 38)).toEqual([...MEMORY_IDS]);
  expect(MISSION_IDS[38]).toBe('oldcamp');
  expect(MISSION_IDS.slice(-5)).toEqual(['allnight', 'unseen', 'quickfeet', 'earlyout', 'everyname']);
  expect(STORY_PROPS).toContain('keepsake');
});

test('stage 9: the truck\'s two rows right after the old camp, and the part prop', () => {
  expect(MISSION_IDS).toHaveLength(46);
  const camp = MISSION_IDS.indexOf('oldcamp');
  expect(MISSION_IDS.indexOf('truck')).toBe(camp + 1);
  expect(MISSION_IDS.indexOf('drivelesson')).toBe(MISSION_IDS.indexOf('truck') + 1);
  expect(MISSION_IDS.slice(-5)).toEqual(['allnight', 'unseen', 'quickfeet', 'earlyout', 'everyname']);
  expect(STORY_PROPS).toContain('part');
});

test('stage 6: the box mission after the exit, the box scenes, the roots and box props, and the new flags', () => {
  expect(MISSION_IDS).toHaveLength(46);
  expect(MISSION_IDS.indexOf('box')).toBe(MISSION_IDS.indexOf('exit') + 1);
  expect(SCENE_IDS).toContain('boxSet');
  expect(SCENE_IDS).toContain('boxOpen');
  expect(STORY_PROPS).toContain('roots');
  expect(STORY_PROPS).toContain('box');
  for (const flag of [F.boxSet, 'burnt.root.3', 'm.whisper.confront']) expect(isFlagName(flag), flag).toBe(true);
  expect(F.boxSet).toBe('box.set');
  expect('tonight' in F).toBe(false);
  expect(TALK_SETS.rook).toEqual([F.rules, F.tour, F.council, F.tomorrow]);
  expect(TALK_SETS.ewan).toEqual([F.fire, { signal: 'makeBrand' }]);
});

test("stage 6, Task 8: the exit's shot among the story's own sounds, after the glow", () => {
  expect(STORY_SOUNDS).toContain('shot');
  expect(STORY_SOUNDS.indexOf('shot')).toBe(STORY_SOUNDS.indexOf('glow') + 1);
});

test('stage 7, and beta stage 01: the false name and giving it back are retired; the memories follow the newcomers; the stolen gun\'s scenes stay', () => {
  expect(MISSION_IDS).toHaveLength(46);
  expect(MISSION_IDS).not.toContain('falsename' as never);
  expect(MISSION_IDS).not.toContain('giveback' as never);
  expect(MISSION_IDS.indexOf('memrook')).toBe(MISSION_IDS.indexOf('meetarlo') + 1);
  expect(SCENE_IDS).toContain('wrongCode');
  expect(SCENE_IDS).toContain('gunTaken');
});

test("stage 10: giving it back after the false name, the endings' scenes (the beta's 21 last), the deep's props and its toast flags", () => {
  for (const id of MOVIE_IDS) expect(SCENE_IDS, id).toContain(id);
  expect(SCENE_IDS).toContain('end6'); // the old line's scenes, kept for the dev bench (story/oldMovies)
  expect(SCENE_IDS.slice(-21)).toEqual([...MOVIE_IDS]);
  for (const prop of ['burrow', 'sleeper', 'heart', 'house', 'garden', 'sap', 'route']) expect(STORY_PROPS as readonly string[], prop).toContain(prop);
  expect([F.kitChalk, F.solNote, F.fenTrack, F.pellWay]).toEqual(['kit.chalk', 'sol.note', 'fen.track', 'pell.way']);
  for (const flag of [F.kitChalk, F.solNote, F.fenTrack, F.pellWay, 'm.giveback']) expect(isFlagName(flag), flag).toBe(true);
});
