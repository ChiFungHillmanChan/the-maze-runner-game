import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { loadSlot, saveSlot, type KV, type SaveData } from '../../src/core/save';
import { chapterSave } from '../../src/game/chapterStart';
import { startSave } from '../../src/game/runFlow';
import { burntFlag } from '../../src/people/breakables';
import { CAST } from '../../src/people/cast';
import { mapStage } from '../../src/people/runner';
import { F, heard, mission, outcomeFlag, type ChapterNo } from '../../src/story/ids';
import { actFor, openMissions } from '../../src/story/missions';
import { suggestName } from '../../src/story/names';
import { RIGHT_ROOT } from '../../src/story/rootWalls';

// The save a New Game writes for a later chapter (Decision 16): every earlier chapter done the day before its start day.

const SEED = 7;

function memKv(): KV {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

const trustUp = (s: SaveData, by: number): void => {
  for (const d of CAST) expect(s.people.trust[d.id], d.id).toBe(Math.min(CONFIG.TRUST.max, d.trustStart + by));
};

test('chapter 1 is a New Game', () => {
  expect(chapterSave(1, SEED)).toEqual(startSave(SEED));
});

test('chapter 2: the trial passed and a map, the first run next', () => {
  const s = chapterSave(2, SEED);
  const flags = s.people.story.flags;
  expect(s.cycle).toBe(7);
  expect(openMissions(flags, 8)).toEqual(['firstrun']);
  for (const id of ['trailer', 'arrival', 'night1', 'place', 'test'] as const) expect(flags[mission(id)], id).toBe(7);
  for (const f of [F.rules, F.test, F.named]) expect(flags[f], f).toBe(7);
  for (const d of CAST) {
    const met = d.arrivesOn === undefined || d.arrivesOn <= 8;
    expect(flags[`met.${d.id}`], d.id).toBe(met ? 7 : undefined);
  }
  expect(Object.keys(flags).filter((f) => f.startsWith('came.'))).toEqual([]);
  expect(s.runner.passedOn).toBe(7);
  expect(mapStage(s.runner, s.coreDoorOpen)).toBe(1);
  expect(s.story?.name).toBe(suggestName(SEED));
  trustUp(s, 10);
  expect(s.people.story.act).toBe(2);
});

test('chapter 3: Ivo home and the forecast, Tove come and met, the whisperers next', () => {
  const s = chapterSave(3, SEED);
  const flags = s.people.story.flags;
  expect(s.cycle).toBe(19);
  expect(openMissions(flags, 20)).toEqual(['whisper']);
  for (const f of [outcomeFlag('rescue', 'home'), F.found, F.helped, F.home, F.help]) expect(flags[f], f).toBe(19);
  expect(flags['m.forecast']).toBeUndefined();
  expect(flags[mission('maptube')]).toBeUndefined();
  for (const f of ['came.tove', 'met.tove', mission('meettove')]) expect(flags[f], f).toBe(18);
  for (const f of ['came.arlo', 'met.arlo', mission('meetarlo')]) expect(flags[f], f).toBeUndefined();
  expect(s.runner.forecast).toBe(CONFIG.MAP.forecast.rescue);
  expect(mapStage(s.runner, s.coreDoorOpen)).toBe(2);
  trustUp(s, 20);
  expect(s.people.story.act).toBe(3);
});

test('chapter 4: the code and the way out found, the council next', () => {
  const s = chapterSave(4, SEED);
  const flags = s.people.story.flags;
  expect(s.cycle).toBe(39);
  expect(openMissions(flags, 40)).toEqual(['council']);
  expect(actFor(flags, 40, true)).toBe(4);
  for (const f of ['came.tove', 'met.tove', mission('meettove')]) expect(flags[f], f).toBe(18);
  for (const f of ['came.arlo', 'met.arlo', mission('meetarlo')]) expect(flags[f], f).toBe(34);
  const heards = Array.from({ length: CONFIG.OVERHEAR.needed }, (_, i) => heard(i + 1));
  for (const f of [F.tip, ...heards, F.pageDace, F.pageWren, F.fire, F.built]) expect(flags[f], f).toBe(39);
  expect(s.pages.every(Boolean)).toBe(true);
  expect(s.coreDoorOpen).toBe(true);
  expect(mapStage(s.runner, s.coreDoorOpen)).toBe(3);
  trustUp(s, 30);
});

test('chapter 4 (stage 6): the box set and opened, the whisper as trust, the right root wall burnt, the council open on day 40', () => {
  const s = chapterSave(4, SEED);
  const flags = s.people.story.flags;
  for (const f of [F.boxSet, mission('box'), outcomeFlag('whisper', 'trust'), burntFlag(RIGHT_ROOT)]) expect(flags[f], f).toBe(39);
  expect(s.coreDoorOpen).toBe(true);
  expect(openMissions(flags, 40)).toContain('council');
});

test('chapter 3 (stage 6): the box set at the trial, not yet opened', () => {
  const flags = chapterSave(3, SEED).people.story.flags;
  expect(flags[F.boxSet]).toBe(19);
  expect(flags[mission('box')]).toBeUndefined();
  expect(flags[burntFlag(RIGHT_ROOT)]).toBeUndefined();
});

describe.each([1, 2, 3, 4] as ChapterNo[])('chapter %i', (ch) => {
  test('survives a save and a load unchanged', () => {
    const kv = memKv();
    const s = chapterSave(ch, SEED);
    expect(saveSlot(kv, 3, s, [])).toBe(true);
    expect(loadSlot(kv, 3)).toEqual(s);
  });

  test('holds no feat (Review Focus 4)', () => {
    const flags = chapterSave(ch, SEED).people.story.flags;
    for (const id of ['allnight', 'unseen', 'quickfeet', 'earlyout', 'everyname'] as const) expect(flags[mission(id)], id).toBeUndefined();
  });

  test('holds no memory: nobody has asked, nothing is held, no memory mission is done (stage 5)', () => {
    const flags = chapterSave(ch, 7).people.story.flags;
    expect(Object.keys(flags).filter((f) => /^(ask\.|held\.|m\.mem|m\.everyname)/.test(f))).toEqual([]);
  });
});
