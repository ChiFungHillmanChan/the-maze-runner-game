import { describe, expect, test } from 'vitest';
import { CELL_COUNT } from '../../src/core/grid';
import { deathSave, encodeRuns, exportText, importSave, loadSlot, saveSlot, slotKey, type KV, type SaveData } from '../../src/core/save';
import { newRunner } from '../../src/people/runner';
import { newPeople } from '../../src/people/state';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';

// The dev's memory (story/devlog) rides on the save as an optional block: every slot write, death reload, export and
// import carries it; a save from before the beta has none; a damaged one never loses the run.

const mem = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const data: SaveData = {
  v: 4, seed: 7, cycle: 3, pages: [true, false, false, false, false, false], caught: 1, nightsOutside: 1,
  seen: [-1, 0, 2, ...new Array<number>(CELL_COUNT - 3).fill(-1)], coreDoorOpen: false, people: newPeople(), runner: newRunner(),
};
const dev = (): DevSave => {
  const d = newDev(5);
  appendEntry(d, entryAt(d, { day: 3, phase: 'day', t: 40 }, 'talk', 'rook', undefined, 4));
  appendEntry(d, entryAt(d, { day: 3, phase: 'night', t: 10 }, 'vault', '1'));
  d.notes.push({ day: 3, build: 1, lines: [{ id: 'patch.vault', text: 'FIXED    Vault open too long.', mine: true, rule: 'P9' }] });
  d.tonight = { day: 3, ids: ['vault'] };
  return d;
};

describe('the dev block on a save', () => {
  test('round-trips through a slot, still v4', () => {
    const kv = mem();
    const save: SaveData = { ...data, dev: dev() };
    expect(saveSlot(kv, 1, save, [])).toBe(true);
    expect(loadSlot(kv, 1)).toEqual(save);
  });

  test('a save from before the beta reads with none', () => {
    const kv = mem();
    saveSlot(kv, 1, data, []);
    expect('dev' in loadSlot(kv, 1)!).toBe(false);
  });

  test('a damaged block reads as an empty memory, never losing the run', () => {
    const kv = mem();
    for (const junk of ['x', 7, null, [], { v: 1, log: 'lots' }]) {
      kv.setItem(slotKey(1), JSON.stringify({ ...data, dev: junk, seen: encodeRuns(data.seen) }));
      const back = loadSlot(kv, 1);
      expect(back).not.toBeNull();
      expect(back!.dev).toEqual(newDev());
    }
  });

  test('a death reload keeps it, with the catch', () => {
    const kv = mem();
    const last: SaveData = { ...data, dev: dev() };
    const { save } = deathSave(kv, 2, last, []);
    expect(save.dev).toEqual(last.dev);
    expect(save.caught).toBe(2);
    expect(loadSlot(kv, 2)!.dev).toEqual(last.dev);
  });

  test('an export carries it, and an import brings it back', () => {
    const save: SaveData = { ...data, dev: dev() };
    expect(importSave(exportText(save, []))!.save).toEqual(save);
  });
});
