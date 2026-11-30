import { describe, expect, test } from 'vitest';
import { CELL_COUNT } from '../../src/core/grid';
import { deathSave, loadSlot, type KV, type SaveData } from '../../src/core/save';
import { newRunner } from '../../src/people/runner';
import { newPeople } from '../../src/people/state';

// Stage 3, Task 6: a death counts a catch, and an ordinary ending the story reached (17) reloads without one.

const mem = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const last: SaveData = {
  v: 4, seed: 7, cycle: 5, pages: [true, false, false, false, false, false], caught: 2, nightsOutside: 1,
  seen: new Array<number>(CELL_COUNT).fill(-1), coreDoorOpen: false, people: newPeople(), runner: newRunner(),
};

describe('deathSave counts a catch only when counted', () => {
  test('by default: one more catch, stored', () => {
    const kv = mem();
    const { save, stored } = deathSave(kv, 1, last, []);
    expect(save.caught).toBe(last.caught + 1);
    expect(stored).toBe(true);
    expect(loadSlot(kv, 1)?.caught).toBe(last.caught + 1);
  });

  test('counted false: the catches as they were, stored', () => {
    const kv = mem();
    const { save, stored } = deathSave(kv, 1, last, [], false);
    expect(save.caught).toBe(last.caught);
    expect(stored).toBe(true);
    expect(loadSlot(kv, 1)?.caught).toBe(last.caught);
    expect(save).toEqual(last);
  });
});
