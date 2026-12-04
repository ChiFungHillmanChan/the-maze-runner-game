import { describe, expect, test } from 'vitest';
import { createWorld } from '../../src/core/world';
import type { Ending } from '../../src/story/beat';
import { exitSites } from '../../src/story/exitStand';
import { MEMORY_PEOPLE, SCENE_IDS } from '../../src/story/ids';
import { MOVIE_CAP, MOVIE_IDS, leadFirst, movieOf, movieSite, type OldEndingNo } from '../../src/story/oldMovies';
import { SCENES } from '../../src/story/scenes';
import { ENDINGS_IN_SCENES } from '../../src/story/scenes/endingsIn';
import { ENDINGS_OUT_SCENES } from '../../src/story/scenes/endingsOut';

// The old twenty endings' movies (stage 10, Task 1): which scene is whose and where it is filmed. Retired with their
// endings (beta stage 01), they stay as films the dev bench and the shots take (story/oldMovies).

const ENDING_NOS = Array.from({ length: 20 }, (_, i) => (i + 1) as OldEndingNo);

const world = createWorld(1);
const E: Ending = { out: ['mara', 'rook', 'hollis'], stayed: ['cass', 'rook'], lost: [] };
const S = { x: 4, z: -7, yaw: 0.5 };

describe('which movie', () => {
  test('ending n has end<n>: twenty of them, each a scene, each with its cap', () => {
    expect(movieOf(13)).toBe('end13');
    expect(movieOf(6)).toBe('end6');
    expect(MOVIE_IDS).toHaveLength(20);
    expect(ENDING_NOS.map(movieOf)).toEqual([...MOVIE_IDS]);
    for (const id of MOVIE_IDS) expect(SCENE_IDS, id).toContain(id);
    expect(Object.keys(MOVIE_CAP).sort()).toEqual([...MOVIE_IDS].sort());
    expect(MOVIE_CAP).toMatchObject({ end6: 16, end7: 18, end8: 20, end10: 11, end14: 18, end20: 30 });
    for (const id of MOVIE_IDS) expect(MOVIE_CAP[id] <= 16 || ['end7', 'end8', 'end14', 'end20'].includes(id), id).toBe(true);
  });

  test('every movie has a scene in the table, under its cap: the stubs until their tasks write them', () => {
    expect(ENDINGS_OUT_SCENES.map((s) => s.id)).toEqual(['end1', 'end2', 'end3', 'end4', 'end5', 'end6', 'end7', 'end8', 'end20']);
    expect(ENDINGS_IN_SCENES.map((s) => s.id)).toEqual(['end9', 'end10', 'end11', 'end12', 'end13', 'end14', 'end15', 'end16', 'end17', 'end18', 'end19']);
    for (const id of MOVIE_IDS) {
      const s = SCENES[id];
      expect(s?.id, id).toBe(id);
      expect(s!.length, id).toBeLessThanOrEqual(MOVIE_CAP[id]);
      expect(s!.letterbox, id).toBe(true);
      expect(s!.cues.some((c) => c.kind === 'card'), id).toBe(false); // no narrator
    }
  });
});

describe('leadFirst', () => {
  test('the lead comes first when among them, the rest in order', () => {
    expect(leadFirst(['mara', 'rook', 'ivo'], 'rook')).toEqual(['rook', 'mara', 'ivo']);
    expect(leadFirst(['mara'], 'rook')).toEqual(['mara']);
    expect(leadFirst([], 'rook')).toEqual([]);
  });
});

describe('movieSite', () => {
  test("the exit's endings are filmed at the door, with the people who really walked", () => {
    expect(movieSite(2, world, undefined, E)).toEqual({ ...exitSites(world.exit), crowd: E.out });
    expect(movieSite(8, world, undefined, E)).toEqual({ ...exitSites(world.exit), crowd: E.out });
    expect(movieSite(1, world, undefined, E).crowd).toEqual(['rook', 'mara', 'hollis']);
    expect(movieSite(3, world, undefined, E).crowd).toEqual(['rook', 'cass']);
    expect(movieSite(4, world, undefined, E).crowd).toEqual(['mara', 'rook']);
    for (const n of [1, 3, 4] as const) expect(movieSite(n, world, undefined, E)).toMatchObject(exitSites(world.exit));
  });

  test('ending 20 walks everyone out but Hollis, roll or none; 5 and 6 have the door and no crowd', () => {
    const all = MEMORY_PEOPLE.filter((id) => id !== 'hollis');
    expect(all).toHaveLength(18);
    expect(movieSite(20, world).crowd).toEqual(all);
    expect(movieSite(20, world, undefined, E).crowd).toEqual(all);
    expect(movieSite(20, world)).toMatchObject(exitSites(world.exit));
    for (const n of [5, 6] as const) {
      expect(movieSite(n, world)).toEqual(exitSites(world.exit));
      expect('crowd' in movieSite(n, world, undefined, E)).toBe(false);
    }
    expect('crowd' in movieSite(2, world)).toBe(false); // no roll, no crowd
  });

  test("every other ending has no defaults, and a cue's site lies over them", () => {
    expect(movieSite(13, world, { site: S })).toEqual({ site: S });
    expect('exit' in movieSite(13, world, { site: S })).toBe(false);
    for (const n of [7, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19] as const) expect(movieSite(n, world, undefined, E), String(n)).toEqual({});
    const X = { x: 1, z: 2, yaw: 3 };
    expect(movieSite(5, world, { exit: X }).exit).toEqual(X);
    expect(movieSite(5, world, { exit: X }).beyond).toEqual(exitSites(world.exit).beyond);
    expect(movieSite(17, world, { site: S, crowd: ['tove'] })).toEqual({ site: S, crowd: ['tove'] });
    expect(movieSite(20, world, { heart: S, burrow: X })).toMatchObject({ heart: S, burrow: X, ...exitSites(world.exit) });
  });
});
