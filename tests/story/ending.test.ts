import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CAST, type NpcId } from '../../src/people/cast';
import { cameFlag, killNpc } from '../../src/people/lives';
import type { NpcPose } from '../../src/people/routine';
import { newPeople, setFlag } from '../../src/people/state';
import type { StoryCtx } from '../../src/story/beat';
import { columnFor, endingFor, presentIds } from '../../src/story/ending';
import { newStory } from '../../src/story/state';

// The column and the roll call: who follows the player out, and where each of the cast ends up.

const { trustLevel: NEEDED } = CONFIG.FINAL;
const LEVELS = CONFIG.TRUST.levels;
/** A trust that reads as exactly level `n`. */
const trustFor = (n: number): number => (n === 0 ? 0 : LEVELS[n - 1]);
/** The day the final night is played on: Act 4's. */
const FINAL_DAY = 40;

const pose = (id: NpcId, over: Partial<NpcPose> = {}): NpcPose =>
  ({ id, x: 0, z: 0, yaw: 0, gait: 'still', activity: 'idle', place: 'campfire', onStage: true, ...over });

/** A context with everyone present, each at the trust level `levels` gives (0 for anyone not named). */
function ctxFor(levels: Partial<Record<NpcId, number>>, over: Partial<NpcPose> = {}): StoryCtx {
  const people = newPeople();
  for (const d of CAST) people.trust[d.id] = trustFor(levels[d.id] ?? 0);
  return { people, poses: CAST.map((d) => pose(d.id, over)), story: newStory(), tp: { day: FINAL_DAY, phase: 'dusk', t: 0 } } as unknown as StoryCtx;
}

describe('the column', () => {
  test('the column is the present, alive, at level 2, highest trust first', () => {
    const c = ctxFor({ rook: 3, mara: 2, ivo: 1, cass: 2, oren: 3, pell: 0, kit: 2 });
    // Oren and Rook tie at level 3 but not in trust: give Oren the higher raw trust.
    c.people.trust.oren = c.people.trust.rook + 5;
    c.people.trust.cass = c.people.trust.mara + 3;
    expect(columnFor(c)).toEqual(['oren', 'rook', 'cass', 'mara', 'kit']);
    // A death and an absence change the column.
    killNpc(c.people, 'oren', FINAL_DAY);
    c.poses = c.poses.filter((p) => p.id !== 'rook').map((p) => (p.id === 'cass' ? { ...p, activity: 'away' as const } : p));
    expect(columnFor(c)).toEqual(['mara', 'kit']);
  });

  test('someone asleep in their hut wakes and joins the column; someone away does not; the column and presentIds agree', () => {
    const c = ctxFor({ rook: 2, mara: 2, kit: 2 });
    c.poses = c.poses.map((p) => (p.id === 'mara' ? { ...p, activity: 'sleep' as const } : p.id === 'kit' ? { ...p, activity: 'away' as const } : p));
    expect(columnFor(c)).toEqual(['rook', 'mara']);
    expect(presentIds(c)).toEqual(CAST.map((d) => d.id).filter((id) => id !== 'kit'));
  });

  test('level 2 is the line: the config says so, and one below it stays', () => {
    expect(NEEDED).toBe(2);
    const c = ctxFor({ rook: NEEDED, mara: NEEDED - 1 });
    expect(columnFor(c)).toEqual(['rook']);
  });

  test('equal trust keeps the cast order, and nobody is listed twice', () => {
    const c = ctxFor({ juno: 2, bram: 2, tamsin: 2 });
    expect(columnFor(c)).toEqual(['juno', 'bram', 'tamsin']);
    c.poses = [...c.poses, pose('juno')];
    expect(columnFor(c)).toEqual(['juno', 'bram', 'tamsin']);
  });

  test('nobody to follow is an empty column', () => {
    expect(columnFor(ctxFor({}))).toEqual([]);
  });
});

describe('endingFor', () => {
  const finalOf = (column: NpcId[], taken: NpcId[] = []) => ({ ...newStory(), final: { day: FINAL_DAY, live: true, column, taken } });

  test('endingFor puts each of the cast in exactly one list', () => {
    const people = newPeople();
    for (const id of ['tove', 'arlo'] as const) setFlag(people, cameFlag(id), 20);
    killNpc(people, 'ivo', 20);
    killNpc(people, 'fen', FINAL_DAY);
    const story = finalOf(['rook', 'mara', 'fen', 'kit'], ['fen']);
    const e = endingFor(people, story);
    expect(e.out).toEqual(['rook', 'mara', 'kit']);
    expect(e.lost).toEqual(['ivo', 'fen']);
    const all = [...e.out, ...e.stayed, ...e.lost];
    expect(all.length).toBe(CAST.length);
    expect(new Set(all).size).toBe(CAST.length);
    const gone = new Set<NpcId>(['rook', 'mara', 'kit', 'ivo', 'fen']);
    expect(e.stayed).toEqual(CAST.map((d) => d.id).filter((id) => !gone.has(id)));
  });

  test('the dead stay out of the column and the living in it never appear in two lists', () => {
    const people = newPeople();
    killNpc(people, 'sol', 25);
    const e = endingFor(people, finalOf(['sol', 'rook']));
    expect(e.out).toEqual(['rook']);
    expect(e.lost).toEqual(['sol']);
    expect(e.stayed).not.toContain('sol');
    expect(e.stayed).not.toContain('rook');
  });

  test('a newcomer who has not come by the final day is in no list; one who came by then stays', () => {
    const final = (day: number) => ({ ...newStory(), final: { day, live: true, column: [], taken: [] } });
    const people = newPeople();
    const everywhere = (day: number) => {
      const e = endingFor(people, final(day));
      return [...e.out, ...e.stayed, ...e.lost];
    };
    expect(everywhere(40)).not.toContain('tove');
    setFlag(people, cameFlag('tove'), 12);
    expect(everywhere(11)).not.toContain('tove');
    expect(endingFor(people, final(12)).stayed).toContain('tove');
    expect(endingFor(people, final(40)).stayed).toContain('tove');
    expect(everywhere(40)).not.toContain('arlo');
  });

  test('with no final run the column is empty and everyone who has arrived stays', () => {
    const people = newPeople();
    const e = endingFor(people, newStory());
    expect(e.out).toEqual([]);
    expect(e.lost).toEqual([]);
    expect(e.stayed).toEqual(CAST.filter((d) => d.arrivesOn === undefined).map((d) => d.id));
    for (const id of ['tove', 'arlo'] as const) setFlag(people, cameFlag(id), 20);
    expect(endingFor(people, newStory()).stayed.length).toBe(CAST.length);
  });
});
