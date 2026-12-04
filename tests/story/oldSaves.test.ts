import { describe, expect, test } from 'vitest';
import { CELL_COUNT } from '../../src/core/grid';
import { encodeRuns, loadSlot, slotKey, type KV, type SaveData } from '../../src/core/save';
import { isAlive } from '../../src/people/lives';
import { MAPTUBE_DONE, newRunner } from '../../src/people/runner';
import { newPeople, setFlag } from '../../src/people/state';
import { mission } from '../../src/story/ids';
import { openMissions } from '../../src/story/missions';
import { readStory } from '../../src/story/state';

// Old saves in the new world (spec 15, Review Focus 1): a v4 save from before stage 3 loads with Ivo alive and hurt where
// he had died in the rescue, Pell's forecast mission turned into his map tube, and nothing refused.

const mem = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

const data: SaveData = {
  v: 4, seed: 7, cycle: 3, pages: [true, false, false, false, false, false], caught: 1, nightsOutside: 1,
  seen: new Array<number>(CELL_COUNT).fill(-1), coreDoorOpen: false, people: newPeople(), runner: newRunner(),
};

const BEFORE_RESCUE = ['trailer', 'arrival', 'night1', 'place', 'test', 'firstrun'];

/** A v4 save string as the game wrote it before stage 3: these flags set, a story block with no pin, outRow or tube. */
function oldSave(cycle: number, flags: Record<string, number>): string {
  const people = newPeople();
  for (const [name, d] of Object.entries(flags)) setFlag(people, name, d);
  const story = { name: 'Ada', gateBlocks: 0, rescue: null, trap: null, core: null, items: { traps: 0, swings: 0 }, final: null };
  return JSON.stringify({ ...data, cycle, people, story, seen: encodeRuns(data.seen) });
}

function load(cycle: number, flags: Record<string, number>): SaveData {
  const kv = mem();
  kv.setItem(slotKey(3), oldSave(cycle, flags));
  const back = loadSlot(kv, 3);
  expect(back).not.toBeNull(); // nothing is refused
  return back!;
}

const done = (day: number): Record<string, number> => Object.fromEntries(BEFORE_RESCUE.map((id) => [`m.${id}`, day]));

describe('old saves (stage 3)', () => {
  test('(a) Ivo lost and dead, Pell\'s forecast read: he is alive and hurt, and the forecast is his map tube, done', () => {
    const back = load(19, { ...done(10), 'm.rescue': 16, rescue: 16, 'rescue.lost': 16, 'dead.ivo': 16, 'm.forecast': 18 });
    const flags = back.people.story.flags;
    expect(flags['dead.ivo']).toBeUndefined();
    expect(flags['ivo.hurt']).toBe(16);
    expect(isAlive(back.people, 'ivo')).toBe(true);
    expect(flags['m.rescue.hurt']).toBe(16);
    expect(flags[mission('maptube')]).toBe(18);
    expect(flags['m.forecast']).toBeUndefined();
    expect(openMissions(flags, 20)).toEqual(['whisper']);
    expect(back.story!.tube).toBeNull();
  });

  test('(b) Ivo left and dead, no forecast yet: his map tube is open', () => {
    const back = load(16, { ...done(10), 'm.rescue': 16, rescue: 16, 'rescue.left': 16, 'dead.ivo': 16 });
    const flags = back.people.story.flags;
    expect(flags['dead.ivo']).toBeUndefined();
    expect(flags['ivo.hurt']).toBe(16);
    expect(isAlive(back.people, 'ivo')).toBe(true);
    expect(openMissions(flags, 17)).toEqual(['maptube', 'whisper']);
  });

  test('(c) Ivo home, the forecast done: the forecast goes, and there is no map tube', () => {
    const back = load(16, { ...done(10), 'm.rescue': 16, rescue: 16, 'rescue.home': 16, 'm.forecast': 16 });
    const flags = back.people.story.flags;
    expect(flags['m.forecast']).toBeUndefined();
    expect(flags[mission('maptube')]).toBeUndefined();
    expect(flags['m.rescue.home']).toBe(16);
    expect(openMissions(flags, 17)).toEqual(['whisper']);
  });

  test('(SE-3) Ivo left two dawns and home alone, no forecast yet: the rescue is hurt, so his map tube opens and Pell\'s forecast can still be earned', () => {
    const back = load(17, { ...done(10), 'm.rescue': 17, rescue: 17, 'rescue.home': 17, 'rescue.alone': 17 });
    const flags = back.people.story.flags;
    expect(flags['m.rescue.hurt']).toBe(17);
    expect(flags['m.rescue.home']).toBeUndefined();
    expect(isAlive(back.people, 'ivo')).toBe(true);
    expect(flags['ivo.hurt']).toBeUndefined(); // he came back unhurt
    expect(openMissions(flags, 18)).toEqual(['maptube', 'whisper']);
  });

  test('(SE-3) home alone with the old forecast read: the forecast is his map tube, done', () => {
    const back = load(19, { ...done(10), 'm.rescue': 17, rescue: 17, 'rescue.home': 17, 'rescue.alone': 17, 'm.forecast': 18 });
    const flags = back.people.story.flags;
    expect(flags['m.rescue.hurt']).toBe(17);
    expect(flags[mission('maptube')]).toBe(18);
    expect(flags['m.forecast']).toBeUndefined();
    expect(openMissions(flags, 20)).toEqual(['whisper']);
  });

  test('a dead Ivo with no rescue lost or left stays as he was', () => {
    const back = load(30, { ...done(10), 'dead.ivo': 25 });
    expect(back.people.story.flags['dead.ivo']).toBe(25);
    expect(back.people.story.flags['ivo.hurt']).toBeUndefined();
  });

  test('(d) readStory keeps a good tube and drops a bad or missing one', () => {
    expect(readStory({ tube: { cell: 5, carried: true } }).tube).toEqual({ cell: 5, carried: true });
    expect(readStory({ tube: { cell: -1 } }).tube).toBeNull();
    expect(readStory({ tube: { cell: CELL_COUNT, carried: false } }).tube).toBeNull();
    expect(readStory({ tube: { cell: 5 } }).tube).toBeNull();
    expect(readStory({ name: 'Ada' }).tube).toBeNull();
  });

  test("MAPTUBE_DONE is the map tube's done flag", () => {
    expect(MAPTUBE_DONE).toBe(mission('maptube'));
  });
});

describe('old saves (stage 6)', () => {
  test('a save past the whisperers, the trial and the council loads with their new marks, each on its day', () => {
    const back = load(42, {
      ...done(5), 'm.test': 6, 'm.rescue': 16, 'rescue.home': 16, 'm.whisper': 24, 'confront.dace': 23, 'm.exit': 33, 'm.council': 41,
    });
    const flags = back.people.story.flags;
    expect(flags['m.whisper.confront']).toBe(24);
    expect(flags['m.whisper.trust']).toBeUndefined();
    expect(flags['box.set']).toBe(6);
    expect(flags[mission('box')]).toBe(41);
  });

  test('a save with no confrontation trusts; one short of the trial sets no box', () => {
    const back = load(25, { 'm.trailer': 1, 'm.whisper': 24 });
    const flags = back.people.story.flags;
    expect(flags['m.whisper.trust']).toBe(24);
    expect(flags['box.set']).toBeUndefined();
    expect(flags[mission('box')]).toBeUndefined();
  });
});
