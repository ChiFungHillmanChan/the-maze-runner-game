import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { PLAYED_KEY, savePlayed } from '../../src/core/keep';
import type { KV } from '../../src/core/save';
import { BUILDING_KEY, LATE_DAYS, brokenStart, clearBuilding, lastBuilding, markBuilding } from '../../src/game/buildGuard';

// The detectors a Continue reads (beta stage 10, §12): a build closed mid-way (Disconnected) and a week away (A Week Late).

const DAY = 86_400_000;

function memory(): KV & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

const refusing: KV = {
  getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('blocked'); },
};

test('the build mark: set with the run\'s slot and seed, read back, cleared; a damaged or blocked one reads as none', () => {
  const kv = memory();
  expect(lastBuilding(kv)).toBeNull();
  markBuilding(kv, 2, 77);
  expect(kv.map.get(BUILDING_KEY)).toBe('{"slot":2,"seed":77}');
  expect(lastBuilding(kv)).toEqual({ slot: 2, seed: 77 });
  clearBuilding(kv);
  expect(lastBuilding(kv)).toBeNull();
  kv.map.set(BUILDING_KEY, '{"slot":"2"');
  expect(lastBuilding(kv)).toBeNull();
  kv.map.set(BUILDING_KEY, '{"slot":2,"seed":1.5}');
  expect(lastBuilding(kv)).toBeNull();
  for (const store of [refusing, null]) {
    expect(() => markBuilding(store, 1, 1)).not.toThrow();
    expect(() => clearBuilding(store)).not.toThrow();
    expect(lastBuilding(store)).toBeNull();
  }
});

test('a Continue of the run that was mid-build opens on Disconnected; another run, a reload or a New Game does not', () => {
  const now = 50 * DAY;
  const at = (slot: number, seed: number, resumed: boolean): string | null => {
    const kv = memory();
    savePlayed(kv, now - DAY);
    markBuilding(kv, 1, 9);
    const out = brokenStart(kv, slot, seed, resumed, now);
    expect(lastBuilding(kv), 'the mark goes at every start').toBeNull();
    return out;
  };
  expect(at(1, 9, true)).toBe('dc');
  expect(at(2, 9, true)).toBeNull();
  expect(at(1, 10, true)).toBeNull();
  expect(at(1, 9, false)).toBeNull();
});

test(`${LATE_DAYS} days or more since the last play is A Week Late, which wins over a build's mark`, () => {
  const now = 50 * DAY;
  const gap = (days: number, marked = false): string | null => {
    const kv = memory();
    savePlayed(kv, now - days * DAY);
    if (marked) markBuilding(kv, 1, 9);
    return brokenStart(kv, 1, 9, true, now);
  };
  expect(gap(6.99)).toBeNull();
  expect(gap(7)).toBe('late');
  expect(gap(30, true)).toBe('late');
  expect(gap(1, true)).toBe('dc');
  // Never played before (no time stored): nothing to be late for.
  expect(brokenStart(memory(), 1, 9, true, now)).toBeNull();
  // A New Game a week later is a new game.
  const kv = memory();
  savePlayed(kv, 0);
  expect(brokenStart(kv, 1, 9, false, now)).toBeNull();
  expect(kv.map.has(PLAYED_KEY)).toBe(true);
});

test('main.ts reads the detectors before it writes this start\'s time played, and smoke clears the mark with the kept keys', () => {
  const main = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
  const read = main.indexOf('brokenStart(kv, runSlot, seed, save !== null && reload === null, Date.now())');
  const wrote = main.indexOf('savePlayed(kv, Date.now()); // the last time played (the egg');
  expect(read).toBeGreaterThan(0);
  expect(read).toBeLessThan(wrote);
  expect(main).toContain('buildRun(runSlot, seed, save, reload, body, broken)');
  const smoke = readFileSync(new URL('../../scripts/smoke.mjs', import.meta.url), 'utf8');
  expect(smoke).toContain(`building: '${BUILDING_KEY}'`);
  expect(smoke).toContain('[KEYS.building]: null');
});
