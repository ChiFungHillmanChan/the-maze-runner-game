import { describe, expect, test } from 'vitest';
import { EDGE_COUNT } from '../../src/core/grid';
import { copyStory, newStory, readStory } from '../../src/story/state';
import { MAX_DOORS, copyWorldSave, newWorldSave, parseWallId, readWorldSave } from '../../src/story/worldSave';

describe("the world's save block (story/worldSave)", () => {
  test('a new story has a blank world block', () => {
    expect(newStory().world).toEqual({ sealed: [], doors: [], tool: false, raid: null });
  });

  test('wall ids parse as the tops name them', () => {
    expect(parseWallId('e12')).toEqual({ edge: 12 });
    expect(parseWallId('b400N')).toEqual({ cell: 400, side: 'N' });
    expect(parseWallId(`e${EDGE_COUNT}`)).toBeNull();
    expect(parseWallId('b400Q')).toBeNull();
    expect(parseWallId('s3')).toBeNull();
    expect(parseWallId('x')).toBeNull();
  });

  test('a save round-trips, and a damaged one reads blank piece by piece', () => {
    const w = { sealed: [5, 9], doors: ['e12', 'b400N'], tool: true, raid: { day: 3, said: false } };
    expect(readWorldSave(JSON.parse(JSON.stringify(w)))).toEqual(w);
    expect(readWorldSave(null)).toEqual(newWorldSave());
    expect(readWorldSave({ sealed: [5, 5, -1, 'x', 1.5], doors: ['e1', 'nope', 'e1', 3], tool: 'yes', raid: { day: 0, said: true } }))
      .toEqual({ sealed: [5], doors: ['e1'], tool: false, raid: null });
    const many = readWorldSave({ doors: Array.from({ length: 40 }, (_, i) => `e${i}`) });
    expect(many.doors).toHaveLength(MAX_DOORS);
    expect(many.doors.at(-1)).toBe('e39');
  });

  test('the story reads and copies it', () => {
    const s = newStory();
    s.world = { sealed: [7], doors: ['e3'], tool: true, raid: { day: 2, said: true } };
    const back = readStory(JSON.parse(JSON.stringify(s)));
    expect(back.world).toEqual(s.world);
    const c = copyStory(s);
    c.world.sealed.push(8);
    c.world.raid!.said = false;
    expect(s.world.sealed).toEqual([7]);
    expect(s.world.raid!.said).toBe(true);
    expect(copyWorldSave(s.world)).toEqual(s.world);
    expect(readStory({}).world).toEqual(newWorldSave());
  });
});
