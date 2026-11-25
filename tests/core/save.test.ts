import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT } from '../../src/core/grid';
import { MARKS_KEY, SAVE_KEY, SETTINGS_KEY, clearSave, defaultSettings, loadGame, loadMarks, loadSettings, saveGame, saveMarks, saveRun, saveSettings, shouldAutosave, type KV, type SaveData, type Settings } from '../../src/core/save';

const mem = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };
// The brief's fixture, with `seen` padded to a full map: ruling T14 rejects a seen array that is not one entry per cell.
const data: SaveData = { v: 1, seed: 7, cycle: 3, pages: [true, false, false, false, false, false], caught: 1, nightsOutside: 1, seen: [-1, 0, 2, ...new Array<number>(CELL_COUNT - 3).fill(-1)] };
test('round trip', () => { const kv = mem(); expect(saveGame(kv, data)).toBe(true); expect(loadGame(kv)).toEqual(data); });
test('bad saves load as null (Review Focus 3)', () => {
  const kv = mem(); kv.setItem('shiftwall.save.v1', '{not json'); expect(loadGame(kv)).toBeNull();
  kv.setItem('shiftwall.save.v1', JSON.stringify({ ...data, v: 0 })); expect(loadGame(kv)).toBeNull();
  kv.setItem('shiftwall.save.v1', JSON.stringify({ v: 1, seed: 'x' })); expect(loadGame(kv)).toBeNull();
  const boom: KV = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
  expect(loadGame(boom)).toBeNull(); expect(saveGame(boom, data)).toBe(false); expect(loadGame(null)).toBeNull();
});

test('the player\'s spot round-trips; a save without one (older) still loads, without it (M9)', () => {
  const kv = mem();
  const withPos: SaveData = { ...data, pos: { x: 12.5, z: -40.25, yaw: 2.1 } };
  saveGame(kv, withPos);
  expect(loadGame(kv)).toEqual(withPos);
  saveGame(kv, data);
  const old = loadGame(kv)!;
  expect(old).toEqual(data);
  expect('pos' in old).toBe(false);
});

test('a bad spot makes the whole save invalid: not finite numbers, or off the grid (M9)', () => {
  const kv = mem();
  const edge = (CONFIG.GRID * CONFIG.CELL) / 2;
  const bad: unknown[] = [
    null, 'here', [1, 2, 3], { x: 1, z: 2 }, { x: 1, z: 2, yaw: 'n' }, { x: Number.NaN, z: 0, yaw: 0 },
    { x: 0, z: Infinity, yaw: 0 }, { x: 0, z: 0, yaw: -Infinity }, { x: edge + 0.1, z: 0, yaw: 0 }, { x: 0, z: -edge - 0.1, yaw: 0 },
  ];
  for (const pos of bad) {
    kv.setItem(SAVE_KEY, JSON.stringify({ ...data, pos }));
    expect(loadGame(kv)).toBeNull();
  }
  kv.setItem(SAVE_KEY, JSON.stringify({ ...data, pos: { x: edge - 0.1, z: 1 - edge, yaw: -3, extra: 1 } }));
  expect(loadGame(kv)?.pos).toEqual({ x: edge - 0.1, z: 1 - edge, yaw: -3 });
});

const stored = (patch: Record<string, unknown>): KV => {
  const kv = mem();
  kv.setItem(SAVE_KEY, JSON.stringify({ ...data, ...patch }));
  return kv;
};

test('the keys are shiftwall.save.v1 and shiftwall.settings.v1', () => {
  expect(SAVE_KEY).toBe('shiftwall.save.v1');
  expect(SETTINGS_KEY).toBe('shiftwall.settings.v1');
});

test('a cycle below 1, or not a whole day, loads as null; overtime cycles load', () => {
  for (const cycle of [0, -1, 2.5, Number.NaN, '3', null]) expect(loadGame(stored({ cycle }))).toBeNull();
  for (const cycle of [1, CONFIG.DAYS - 1, CONFIG.DAYS, CONFIG.DAYS + 1, 50]) expect(loadGame(stored({ cycle }))?.cycle).toBe(cycle);
});

test('a cycle above 9999 loads as null: a huge one would spend minutes planning walls on resume', () => {
  expect(loadGame(stored({ cycle: 9999 }))?.cycle).toBe(9999);
  expect(loadGame(stored({ cycle: 10000 }))).toBeNull();
});

test('pages must be one boolean per page', () => {
  expect(loadGame(stored({ pages: [true, false, false, false, false] }))).toBeNull();
  expect(loadGame(stored({ pages: [true, false, false, false, false, false, false] }))).toBeNull();
  expect(loadGame(stored({ pages: [1, 0, 0, 0, 0, 0] }))).toBeNull();
  expect(loadGame(stored({ pages: 'TFFFFF' }))).toBeNull();
  expect(loadGame(stored({ pages: { length: 6 } }))).toBeNull();
});

test('seen must hold one whole state index (or -1) per cell, up to the dawn of its cycle', () => {
  expect(loadGame(stored({ seen: [-1, 0, 2] }))).toBeNull();
  expect(loadGame(stored({ seen: new Array(CELL_COUNT + 1).fill(-1) }))).toBeNull();
  const bad = (v: unknown) => { const seen: unknown[] = new Array(CELL_COUNT).fill(-1); seen[500] = v; return stored({ seen }); };
  const dawn = data.cycle * CONFIG.WAVE_TIMES.length;
  for (const v of [-2, dawn + 1, 1.5, '3', null, true]) expect(loadGame(bad(v))).toBeNull();
  expect(loadGame(bad(dawn))?.seen[500]).toBe(dawn);
});

test('caught and nightsOutside must be whole numbers, zero or more', () => {
  for (const n of [-1, 0.5, Number.NaN, '1', null]) {
    expect(loadGame(stored({ caught: n }))).toBeNull();
    expect(loadGame(stored({ nightsOutside: n }))).toBeNull();
  }
  expect(loadGame(stored({ caught: 0, nightsOutside: 0 }))).toMatchObject({ caught: 0, nightsOutside: 0 });
});

test('the seed must be a 32-bit unsigned whole number', () => {
  for (const seed of [-1, 2 ** 32, 1.5, '7', null]) expect(loadGame(stored({ seed }))).toBeNull();
  expect(loadGame(stored({ seed: 2 ** 32 - 1 }))?.seed).toBe(2 ** 32 - 1);
});

test('JSON that is not an object loads as null, and stray fields are dropped', () => {
  const kv = mem();
  for (const raw of ['null', '7', '"save"', '[]', '']) {
    kv.setItem(SAVE_KEY, raw);
    expect(loadGame(kv)).toBeNull();
  }
  expect(loadGame(stored({ extra: 'x' }))).toEqual(data);
});

test('clearSave removes the save and never throws', () => {
  const kv = mem();
  saveGame(kv, data);
  clearSave(kv);
  expect(loadGame(kv)).toBeNull();
  expect(() => clearSave(null)).not.toThrow();
  expect(() => clearSave({ getItem: () => null, setItem: () => {}, removeItem: () => { throw new Error('blocked'); } })).not.toThrow();
  expect(saveGame(null, data)).toBe(false);
});

const DEFAULTS = { sensitivity: CONFIG.SETTINGS.sensitivity, invertY: CONFIG.SETTINGS.invertY, volume: CONFIG.SETTINGS.volume, quality: CONFIG.SETTINGS.quality };

test('settings round trip under their own key', () => {
  const kv = mem();
  const s: Settings = { sensitivity: 1.75, invertY: true, volume: 0.3, quality: 'low' };
  expect(saveSettings(kv, s)).toBe(true);
  expect(JSON.parse(kv.getItem(SETTINGS_KEY)!)).toEqual(s);
  expect(loadSettings(kv)).toEqual(s);
  expect(kv.getItem(SAVE_KEY)).toBeNull();
});

test('missing, bad or blocked settings fall back to the CONFIG defaults, field by field', () => {
  expect(loadSettings(null)).toEqual(DEFAULTS);
  const kv = mem();
  expect(loadSettings(kv)).toEqual(DEFAULTS);
  kv.setItem(SETTINGS_KEY, '{oops');
  expect(loadSettings(kv)).toEqual(DEFAULTS);
  kv.setItem(SETTINGS_KEY, 'null');
  expect(loadSettings(kv)).toEqual(DEFAULTS);
  const [lo, hi] = CONFIG.SETTINGS.sensitivityRange;
  kv.setItem(SETTINGS_KEY, JSON.stringify({ sensitivity: hi + 1, invertY: 'yes', volume: 0.5 }));
  expect(loadSettings(kv)).toEqual({ ...DEFAULTS, volume: 0.5 });
  kv.setItem(SETTINGS_KEY, JSON.stringify({ sensitivity: lo, invertY: true, volume: 2 }));
  expect(loadSettings(kv)).toEqual({ ...DEFAULTS, sensitivity: lo, invertY: true });
  const boom: KV = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
  expect(loadSettings(boom)).toEqual(DEFAULTS);
  expect(saveSettings(boom, DEFAULTS)).toBe(false);
});

test('graphics setting defaults to auto and round-trips', () => {
  expect(CONFIG.SETTINGS.quality).toBe('auto');
  expect(defaultSettings().quality).toBe('auto');
  const kv = mem();
  expect(loadSettings(kv).quality).toBe('auto');
  for (const quality of ['high', 'low', 'auto'] as const) {
    expect(saveSettings(kv, { ...DEFAULTS, quality })).toBe(true);
    expect(JSON.parse(kv.getItem(SETTINGS_KEY)!).quality).toBe(quality);
    expect(loadSettings(kv).quality).toBe(quality);
  }
  for (const quality of ['medium', 'HIGH', '', 1, null, true, ['low'], { tier: 'low' }]) {
    kv.setItem(SETTINGS_KEY, JSON.stringify({ sensitivity: 2, invertY: true, volume: 0.4, quality }));
    expect(loadSettings(kv)).toEqual({ sensitivity: 2, invertY: true, volume: 0.4, quality: 'auto' }); // only that field defaults
  }
  kv.setItem(SETTINGS_KEY, JSON.stringify({ sensitivity: 2, invertY: true, volume: 0.4 })); // saved before the setting existed
  expect(loadSettings(kv)).toEqual({ sensitivity: 2, invertY: true, volume: 0.4, quality: 'auto' });
});

test('a dawn autosaves while the run plays, in overtime too: the run has no last dawn', () => {
  for (const day of [1, CONFIG.DAYS - 1, CONFIG.DAYS, CONFIG.DAYS + 1, 40]) expect(shouldAutosave(day, 'playing')).toBe(true);
  expect(shouldAutosave(3, 'won')).toBe(false);
  expect(shouldAutosave(3, 'lost')).toBe(false);
});

test('loads a save from day 20 of overtime', () => {
  const seen = new Array<number>(CELL_COUNT).fill(-1); seen[10] = 60; seen[11] = 59;
  expect(loadGame(stored({ cycle: 20, seen }))).toEqual({ ...data, cycle: 20, seen });
});

test('rejects a seen index beyond its own dawn', () => {
  const seen = new Array<number>(CELL_COUNT).fill(-1); seen[10] = 10;
  expect(loadGame(stored({ cycle: 3, seen }))).toBeNull();
});

test('a save written before overtime still loads', () => {
  const seen = Array.from({ length: CELL_COUNT }, (_, c) => (c % 20) - 1); // -1..18
  expect(loadGame(stored({ cycle: 6, seen }))).toEqual({ ...data, cycle: 6, seen });
});

test('clearSave clears the marks too', () => {
  const kv = mem();
  saveGame(kv, data);
  saveMarks(kv, data.seed, [[1, 2, 3, 4]]);
  expect(loadMarks(kv, data.seed)).toHaveLength(1);
  clearSave(kv);
  expect(loadMarks(kv, data.seed)).toEqual([]);
  expect(loadGame(kv)).toBeNull();
});

test('the dawn save writes the marks after the run: a same-seed New Game that drew nothing brings back no old marks', () => {
  const kv = mem();
  // The old run on this seed, saved at a dawn with its marks.
  expect(saveRun(kv, data, [[1, 2, 3, 4], [5, 5]])).toBe(true);
  expect(loadMarks(kv, data.seed)).toEqual([[1, 2, 3, 4], [5, 5]]);
  // A New Game typed the same seed, drew nothing and reached its first dawn: its save carries its own (empty) marks.
  const fresh: SaveData = { ...data, cycle: 1, pages: new Array<boolean>(CONFIG.PAGES).fill(false), caught: 0, nightsOutside: 0 };
  expect(saveRun(kv, fresh, [])).toBe(true);
  expect(loadGame(kv)).toEqual(fresh);
  expect(loadMarks(kv, data.seed)).toEqual([]); // Continue starts blank, as the New Game did
  // A run on another seed: the marks follow its save, and the old seed's marks are gone with the old save.
  expect(saveRun(kv, { ...data, seed: 8 }, [[2, 2]])).toBe(true);
  expect(loadMarks(kv, 8)).toEqual([[2, 2]]);
  expect(loadMarks(kv, data.seed)).toEqual([]);
});

test('marks over quota never throw and never stop the game save', () => {
  // Storage that takes the run but refuses the marks (over quota).
  const m = new Map<string, string>();
  const quota: KV = {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      if (k === MARKS_KEY) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      m.set(k, v);
    },
    removeItem: (k) => void m.delete(k),
  };
  expect(() => saveMarks(quota, data.seed, [[1, 2]])).not.toThrow();
  expect(saveMarks(quota, data.seed, [[1, 2]])).toBe(false);
  expect(saveRun(quota, data, [[1, 2]])).toBe(true);
  expect(loadGame(quota)).toEqual(data);
  // Storage that refuses everything: nothing throws, the save reports the refusal, and the marks are not written
  // after a game save that did not land (they follow the save, which is still the old one).
  const full: KV = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); }, removeItem: () => {} };
  expect(() => saveRun(full, data, [[1, 2]])).not.toThrow();
  expect(saveRun(full, data, [[1, 2]])).toBe(false);
  expect(saveRun(null, data, [])).toBe(false);
  const kept = mem();
  saveRun(kept, { ...data, seed: 9 }, [[3, 3]]);
  const refusesSave: KV = { ...kept, setItem: (k, v) => { if (k === SAVE_KEY) throw new DOMException('full', 'QuotaExceededError'); kept.setItem(k, v); } };
  expect(saveRun(refusesSave, data, [])).toBe(false);
  expect(loadMarks(kept, 9)).toEqual([[3, 3]]); // the seed-9 save is still the one Continue loads, with its marks
});
