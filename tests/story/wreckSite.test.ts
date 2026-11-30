import { describe, expect, test } from 'vitest';
import { inSealed } from '../../src/core/sealed';
import { isYard } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
import { MAX_STORE, newPeople } from '../../src/people/state';
import { barredCells } from '../../src/story/sites';
import { lastWreck, salvage, wreckCell, wreckLook } from '../../src/story/wreckSite';

// The latest wreck's place, its look and its salvage (stage 8, Task 4).

describe('lastWreck', () => {
  test('the latest wreck day on or before the day', () => {
    expect(lastWreck(6)).toBeNull();
    expect(lastWreck(7)).toBe(7);
    expect(lastWreck(13)).toBe(7);
    expect(lastWreck(14)).toBe(14);
  });
});

describe('wreckCell', () => {
  test('out in the maze, never on a barred cell or a page', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const world = createWorld(seed);
      const c = wreckCell(world, seed, 7);
      expect(c, `seed ${seed}`).not.toBeNull();
      const cell = c as number;
      expect(isYard(cell)).toBe(false);
      expect(inSealed(world.base.sealed, cell)).toBe(false);
      expect(barredCells(world)(cell)).toBe(false);
      expect(world.pages.some((p) => p.cell === cell)).toBe(false);
      expect(wreckCell(world, seed, 7)).toBe(cell);
    }
  });
});

describe('wreckLook', () => {
  test('broken or burnt only for this wreck day', () => {
    expect(wreckLook({}, 7)).toBe('intact');
    expect(wreckLook({ 'broke.wreck': 7 }, 7)).toBe('broken');
    expect(wreckLook({ 'broke.wreck': 7 }, 14)).toBe('intact');
    expect(wreckLook({ 'broke.wreck': 7, 'burnt.wreck': 7 }, 7)).toBe('burnt');
  });
});

describe('salvage', () => {
  test('2 logs and 1 cloth, held to MAX_STORE', () => {
    const s = newPeople();
    salvage(s);
    expect(s.stores.logs).toBe(6);
    expect(s.stores.cloth).toBe(3);
    s.stores.logs = MAX_STORE;
    salvage(s);
    expect(s.stores.logs).toBe(MAX_STORE);
  });
});
