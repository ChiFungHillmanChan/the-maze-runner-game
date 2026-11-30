import { describe, expect, test } from 'vitest';
import { CELL_COUNT } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { exportText, importSave, loadSlot, saveSlot, type KV, type SaveData } from '../../src/core/save';
import { newPlayer } from '../../src/game/player';
import { dawnSave } from '../../src/game/runFlow';
import { BASE_BREAKABLES, lookOf } from '../../src/people/breakables';
import { newRunner } from '../../src/people/runner';
import { livePeople, newPeople, readPeople, setFlag } from '../../src/people/state';

// Stage 8 (Review Focus 3): what is broken lives in the people block's flags, so a dawn save, a load and an export keep
// it with no new field, and an old save reads as nothing broken.

const mem = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const BROKEN = { 'broke.pen.gate': 5, 'burnt.pen.gate': 5, 'broke.wreck': 7, 'ewan.mended': 6 };

/** A dawn save (day 8) of a run whose people hold `flags`. */
function saved(flags: Record<string, number>): SaveData {
  const people = livePeople(newPeople());
  for (const [f, day] of Object.entries(flags)) setFlag(people, f, day);
  return dawnSave(3, 8, newRun(), newPlayer(0), new Array<number>(CELL_COUNT).fill(-1), people, newRunner());
}

describe('saves keep what is broken', () => {
  test('a dawn save, put in a slot and loaded, keeps every flag at its day', () => {
    const kv = mem();
    expect(saveSlot(kv, 3, saved(BROKEN), [])).toBe(true);
    const back = loadSlot(kv, 3);
    expect(back).not.toBeNull();
    expect(back!.v).toBe(4);
    expect(back!.people.story.flags).toMatchObject(BROKEN);
    expect(lookOf(back!.people.story.flags, 'pen.gate')).toBe('burnt');
    expect(lookOf(back!.people.story.flags, 'wreck')).toBe('broken');
  });

  test('an export and its import keep them too', () => {
    const back = importSave(exportText(saved(BROKEN), []));
    expect(back).not.toBeNull();
    expect(back!.save.people.story.flags).toMatchObject(BROKEN);
  });

  test('an old save with no such flags reads as nothing broken', () => {
    const kv = mem();
    saveSlot(kv, 3, saved({}), []);
    const flags = loadSlot(kv, 3)!.people.story.flags;
    for (const { id } of BASE_BREAKABLES) expect(lookOf(flags, id), id).toBe('intact');
    expect(lookOf(flags, 'wreck')).toBe('intact');
  });

  test('a flag with a capital in it is dropped, and the piece stays intact', () => {
    const people = readPeople({ story: { act: 1, flags: { 'broke.Pen.gate': 5 } } });
    expect(Object.hasOwn(people.story.flags, 'broke.Pen.gate')).toBe(false);
    expect(lookOf(people.story.flags, 'pen.gate')).toBe('intact');
  });
});
