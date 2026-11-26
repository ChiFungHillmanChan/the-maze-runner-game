import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT } from '../../src/core/grid';
import type { Stroke } from '../../src/core/mapMarks';
import { mulberry32 } from '../../src/core/rng';
import {
  LEGACY_SAVE_KEY, MAX_COUNT, MAX_IMPORT_CHARS, SETTINGS_KEY, SLOTS, clearSlot, deathSave, decodeRuns, defaultSettings, encodeRuns, exportSlot, exportText, hasLegacySave,
  importSave, loadSettings, loadSlot, loadSlotMarks, saveSettings, saveSlot, saveSlotMarks, shouldAutosave, slotKey, slotMarksKey, slotSummaries, slotSummary, type KV,
  type SaveData, type Settings,
} from '../../src/core/save';

const mem = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };
/** Every key a store holds. */
const keysOf = (kv: KV): string[] => { const keys: string[] = []; for (const k of ['shiftwall.save.v1', 'shiftwall.marks.v1', SETTINGS_KEY, ...[1, 2, 3].flatMap(s => [slotKey(s), slotMarksKey(s)])]) if (kv.getItem(k) !== null) keys.push(k); return keys; };
// The brief's fixture, with `seen` padded to a full map: ruling T14 rejects a seen array that is not one entry per cell.
const data: SaveData = { v: 2, seed: 7, cycle: 3, pages: [true, false, false, false, false, false], caught: 1, nightsOutside: 1, seen: [-1, 0, 2, ...new Array<number>(CELL_COUNT - 3).fill(-1)], coreDoorOpen: false };
/** The test's own run-length encoder, so the loader is checked against more than encodeRuns: [value, count, ...]. */
const rle = (a: readonly unknown[]): unknown[] => { const out: unknown[] = []; for (const v of a) { if (out.length && out[out.length - 2] === v) (out[out.length - 1] as number)++; else out.push(v, 1); } return out; };
const boomKv = (): KV => ({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} });

test('round trip in a slot', () => { const kv = mem(); expect(saveSlot(kv, 1, data, [])).toBe(true); expect(loadSlot(kv, 1)).toEqual(data); });
test('bad saves load as null (Review Focus 3)', () => {
  const kv = mem(); kv.setItem(slotKey(1), '{not json'); expect(loadSlot(kv, 1)).toBeNull();
  kv.setItem(slotKey(1), JSON.stringify({ ...data, seen: rle(data.seen), v: 1 })); expect(loadSlot(kv, 1)).toBeNull();
  kv.setItem(slotKey(1), JSON.stringify({ ...data, seen: rle(data.seen), v: 0 })); expect(loadSlot(kv, 1)).toBeNull();
  kv.setItem(slotKey(1), JSON.stringify({ v: 2, seed: 'x' })); expect(loadSlot(kv, 1)).toBeNull();
  const boom = boomKv();
  expect(loadSlot(boom, 1)).toBeNull(); expect(saveSlot(boom, 1, data, [])).toBe(false); expect(loadSlot(null, 1)).toBeNull();
});

test('only slots 1 to 3 exist', () => {
  const kv = mem();
  for (const slot of [0, 4, 1.5, -1]) {
    expect(saveSlot(kv, slot, data, [])).toBe(false);
    expect(loadSlot(kv, slot)).toBeNull();
    expect(exportSlot(kv, slot)).toBeNull();
  }
  expect(keysOf(kv)).toEqual([]);
  expect(SLOTS).toBe(3);
});

test('the player\'s spot round-trips; a save without one (older) still loads, without it (M9)', () => {
  const kv = mem();
  const withPos: SaveData = { ...data, pos: { x: 12.5, z: -40.25, yaw: 2.1 } };
  saveSlot(kv, 1, withPos, []);
  expect(loadSlot(kv, 1)).toEqual(withPos);
  saveSlot(kv, 1, data, []);
  const old = loadSlot(kv, 1)!;
  expect(old).toEqual(data);
  expect('pos' in old).toBe(false);
});

const stored = (patch: Record<string, unknown>): KV => {
  const kv = mem();
  kv.setItem(slotKey(1), JSON.stringify({ ...data, seen: rle(data.seen), ...patch }));
  return kv;
};
/** A stored save with `seen` given cell by cell: the helper run-length encodes it as the slot holds it. */
const storedSeen = (seen: readonly unknown[], patch: Record<string, unknown> = {}): KV => stored({ ...patch, seen: rle(seen) });

test('a bad spot makes the whole save invalid: not finite numbers, or off the grid (M9)', () => {
  const edge = (CONFIG.GRID * CONFIG.CELL) / 2;
  const bad: unknown[] = [
    null, 'here', [1, 2, 3], { x: 1, z: 2 }, { x: 1, z: 2, yaw: 'n' }, { x: Number.NaN, z: 0, yaw: 0 },
    { x: 0, z: Infinity, yaw: 0 }, { x: 0, z: 0, yaw: -Infinity }, { x: edge + 0.1, z: 0, yaw: 0 }, { x: 0, z: -edge - 0.1, yaw: 0 },
  ];
  for (const pos of bad) expect(loadSlot(stored({ pos }), 1)).toBeNull();
  expect(loadSlot(stored({ pos: { x: edge - 0.1, z: 1 - edge, yaw: -3, extra: 1 } }), 1)?.pos).toEqual({ x: edge - 0.1, z: 1 - edge, yaw: -3 });
});

test('the keys: three v2 slots with their marks beside them; settings and the v1 key as they were', () => {
  expect([1, 2, 3].map(slotKey)).toEqual(['shiftwall.save.v2.slot1', 'shiftwall.save.v2.slot2', 'shiftwall.save.v2.slot3']);
  expect([1, 2, 3].map(slotMarksKey)).toEqual(['shiftwall.marks.v2.slot1', 'shiftwall.marks.v2.slot2', 'shiftwall.marks.v2.slot3']);
  expect(SETTINGS_KEY).toBe('shiftwall.settings.v1');
  expect(LEGACY_SAVE_KEY).toBe('shiftwall.save.v1');
  const kv = mem();
  saveSlot(kv, 2, data, [[1, 1]]);
  expect(keysOf(kv)).toEqual([slotKey(2), slotMarksKey(2)]);
});

test('a cycle below 0, or not a whole day, loads as null; cycle 0 (the New Game save) and late cycles load', () => {
  for (const cycle of [-1, 2.5, Number.NaN, '3', null]) expect(loadSlot(stored({ cycle }), 1)).toBeNull();
  const fresh = new Array<number>(CELL_COUNT).fill(-1);
  expect(loadSlot(storedSeen(fresh, { cycle: 0 }), 1)?.cycle).toBe(0);
  for (const cycle of [1, 6, 7, 8, 50]) expect(loadSlot(stored({ cycle }), 1)?.cycle).toBe(cycle);
});

test('M3: a cycle above 1000 loads as null: a hand-edited huge one would spend a long while planning walls on resume', () => {
  // 1000 nights is about 190 hours of play, far past the 24 to 48 a run is meant to take.
  expect(loadSlot(stored({ cycle: 1000 }), 1)?.cycle).toBe(1000);
  expect(loadSlot(stored({ cycle: 1001 }), 1)).toBeNull();
  expect(loadSlot(stored({ cycle: 9999 }), 1)).toBeNull();
  expect(importSave(exportText({ ...data, cycle: 1000 }, []))?.save.cycle).toBe(1000);
  expect(importSave(exportText({ ...data, cycle: 1001 }, []))).toBeNull();
});

test('pages must be one boolean per page', () => {
  expect(loadSlot(stored({ pages: [true, false, false, false, false] }), 1)).toBeNull();
  expect(loadSlot(stored({ pages: [true, false, false, false, false, false, false] }), 1)).toBeNull();
  expect(loadSlot(stored({ pages: [1, 0, 0, 0, 0, 0] }), 1)).toBeNull();
  expect(loadSlot(stored({ pages: 'TFFFFF' }), 1)).toBeNull();
  expect(loadSlot(stored({ pages: { length: 6 } }), 1)).toBeNull();
});

test('seen must hold one whole state index (or -1) per cell, up to the dawn of its cycle', () => {
  expect(loadSlot(storedSeen([-1, 0, 2]), 1)).toBeNull();
  expect(loadSlot(storedSeen(new Array(CELL_COUNT + 1).fill(-1)), 1)).toBeNull();
  const bad = (v: unknown) => { const seen: unknown[] = new Array(CELL_COUNT).fill(-1); seen[500] = v; return storedSeen(seen); };
  const dawn = data.cycle * CONFIG.WAVE_TIMES.length;
  for (const v of [-2, dawn + 1, 1.5, '3', null, true]) expect(loadSlot(bad(v), 1)).toBeNull();
  expect(loadSlot(bad(dawn), 1)?.seen[500]).toBe(dawn);
});

test('seen is stored run-length encoded; a plain per-cell array, or runs that are not whole, positive and exact, load as null', () => {
  const kv = mem();
  saveSlot(kv, 1, data, []);
  expect(JSON.parse(kv.getItem(slotKey(1))!).seen).toEqual([-1, 1, 0, 1, 2, 1, -1, CELL_COUNT - 3]);
  const runs: unknown[] = [
    data.seen, // not encoded
    [-1, CELL_COUNT - 1], [-1, CELL_COUNT + 1], [-1, CELL_COUNT, 0], // short, long, odd length
    [-1, 0, -1, CELL_COUNT], [-1, -1, -1, CELL_COUNT + 1], [-1, 0.5, -1, CELL_COUNT - 0.5], [-1, '5', -1, CELL_COUNT - 5],
    [-1, Infinity], [-1, 1e12], 'runs', null, { length: 2 },
  ];
  for (const seen of runs) expect(loadSlot(stored({ seen }), 1)).toBeNull();
});

test('caught and nightsOutside must be whole numbers, zero up to MAX_COUNT', () => {
  for (const n of [-1, 0.5, Number.NaN, '1', null, MAX_COUNT + 1, 1e300]) {
    expect(loadSlot(stored({ caught: n }), 1)).toBeNull();
    expect(loadSlot(stored({ nightsOutside: n }), 1)).toBeNull();
  }
  expect(loadSlot(stored({ caught: 0, nightsOutside: 0 }), 1)).toMatchObject({ caught: 0, nightsOutside: 0 });
  expect(loadSlot(stored({ caught: MAX_COUNT, nightsOutside: MAX_COUNT }), 1)).toMatchObject({ caught: MAX_COUNT, nightsOutside: MAX_COUNT });
  expect(MAX_COUNT).toBeGreaterThanOrEqual(99_999); // room for a very long run's deaths
});

test('the seed must be a 32-bit unsigned whole number', () => {
  for (const seed of [-1, 2 ** 32, 1.5, '7', null]) expect(loadSlot(stored({ seed }), 1)).toBeNull();
  expect(loadSlot(stored({ seed: 2 ** 32 - 1 }), 1)?.seed).toBe(2 ** 32 - 1);
});

test('the core door: open or shut round-trips, and anything but a boolean loads as null', () => {
  const kv = mem();
  saveSlot(kv, 1, { ...data, coreDoorOpen: true }, []);
  expect(loadSlot(kv, 1)?.coreDoorOpen).toBe(true);
  for (const coreDoorOpen of [undefined, 1, 'true', null]) expect(loadSlot(stored({ coreDoorOpen }), 1)).toBeNull();
});

test('JSON that is not an object loads as null, and stray fields are dropped', () => {
  const kv = mem();
  for (const raw of ['null', '7', '"save"', '[]', '']) {
    kv.setItem(slotKey(1), raw);
    expect(loadSlot(kv, 1)).toBeNull();
  }
  expect(loadSlot(stored({ extra: 'x' }), 1)).toEqual(data);
});

test('clearSlot removes the save and its marks and never throws', () => {
  const kv = mem();
  saveSlot(kv, 1, data, [[1, 2, 3, 4]]);
  expect(loadSlotMarks(kv, 1, data.seed)).toHaveLength(1);
  clearSlot(kv, 1);
  expect(loadSlot(kv, 1)).toBeNull();
  expect(loadSlotMarks(kv, 1, data.seed)).toEqual([]);
  expect(keysOf(kv)).toEqual([]);
  expect(() => clearSlot(null, 1)).not.toThrow();
  expect(() => clearSlot({ getItem: () => null, setItem: () => {}, removeItem: () => { throw new Error('blocked'); } }, 1)).not.toThrow();
  expect(saveSlot(null, 1, data, [])).toBe(false);
});

test('runs round-trip', () => {
  expect(encodeRuns([])).toEqual([]);
  expect(decodeRuns([], 0)).toEqual([]);
  expect(encodeRuns([-1, -1, -1, 4, 4, -1])).toEqual([-1, 3, 4, 2, -1, 1]);
  const rand = mulberry32(5);
  for (let n = 0; n < 30; n++) {
    // Long runs of never-seen cells with short stretches of seen ones, as a map fills in.
    const a: number[] = [];
    while (a.length < CELL_COUNT) {
      const run = 1 + Math.floor(rand() * (rand() < 0.5 ? 2000 : 6));
      const v = rand() < 0.5 ? -1 : Math.floor(rand() * 60);
      for (let i = 0; i < run && a.length < CELL_COUNT; i++) a.push(v);
    }
    const r = encodeRuns(a);
    expect(r.length % 2).toBe(0);
    for (let i = 0; i + 2 < r.length; i += 2) expect(r[i]).not.toBe(r[i + 2]); // each run as long as it goes
    expect(decodeRuns(r, CELL_COUNT)).toEqual(a);
    expect(decodeRuns(r, CELL_COUNT - 1)).toBeNull(); // a wrong total
    expect(decodeRuns(r, CELL_COUNT + 1)).toBeNull();
  }
  expect(decodeRuns([7, 2, 3], 2)).toBeNull(); // a value with no count
  expect(decodeRuns([7, 0, 3, 2], 2)).toBeNull(); // an empty run
});

test('M4: a slot holding something this version cannot read is "unreadable", not empty, and is never cleared by reading', () => {
  const kv = mem();
  const v1 = JSON.stringify({ ...data, seen: rle(data.seen), v: 1 }); // another version's save
  kv.setItem(slotKey(1), '{not json');
  kv.setItem(slotKey(2), v1);
  saveSlot(kv, 3, data, []);
  expect(slotSummaries(kv)).toEqual([{ slot: 1, unreadable: true }, { slot: 2, unreadable: true }, slotSummary(3, data)]);
  expect(kv.getItem(slotKey(1))).toBe('{not json'); // left exactly as it was
  expect(kv.getItem(slotKey(2))).toBe(v1);
  // Empty is only a slot with nothing in it, or storage that cannot be read at all.
  kv.removeItem(slotKey(1));
  expect(slotSummaries(kv)[0]).toBeNull();
  expect(slotSummaries(boomKv())).toEqual([null, null, null]);
});

test('slots are independent', () => {
  const kv = mem();
  const two: SaveData = { ...data, seed: 99, cycle: 13 };
  expect(saveSlot(kv, 2, two, [[4, 4]])).toBe(true);
  expect(loadSlot(kv, 1)).toBeNull();
  expect(loadSlot(kv, 3)).toBeNull();
  expect(loadSlot(kv, 2)).toEqual(two);
  expect(slotSummaries(kv)).toEqual([null, { slot: 2, day: two.cycle + 1, seed: 99 }, null]);
  // Each slot keeps its own marks, even on the same seed, and clearing one leaves the others.
  saveSlot(kv, 3, { ...two, cycle: 2 }, [[5, 5]]);
  expect(loadSlotMarks(kv, 2, 99)).toEqual([[4, 4]]);
  expect(loadSlotMarks(kv, 3, 99)).toEqual([[5, 5]]);
  clearSlot(kv, 2);
  expect(slotSummaries(kv)).toEqual([null, null, { slot: 3, day: 3, seed: 99 }]);
  expect(loadSlotMarks(kv, 3, 99)).toEqual([[5, 5]]);
  expect(slotSummaries(null)).toEqual([null, null, null]);
});

test('importSave refuses wrong kind, wrong version, bad seen and oversize marks (Review Focus 3)', () => {
  const kv = mem();
  const marks: Stroke[] = [[1, 2, 3, 4], [5.5, 6.25]];
  const withPos: SaveData = { ...data, cycle: 12, pos: { x: 3, z: -4, yaw: 1 }, coreDoorOpen: true };
  saveSlot(kv, 3, withPos, marks);
  const text = exportSlot(kv, 3)!;
  expect(importSave(text)).toEqual({ save: withPos, marks }); // a real export round-trips equal
  const file = JSON.parse(text) as { kind: string; v: number; save: Record<string, unknown>; marks: unknown };
  expect(file.kind).toBe('shiftwall-save');
  expect(file.v).toBe(2);
  const edit = (patch: Record<string, unknown>) => JSON.stringify({ ...file, ...patch });
  const refused = [
    '', '{', 'null', '[]', '"shiftwall-save"', // not a save file at all
    edit({ kind: 'other-game' }), edit({ kind: undefined }), // another game's file
    edit({ v: 1 }), edit({ v: 3 }), edit({ save: { ...file.save, v: 1 } }), // another version
    JSON.stringify({ ...withPos, seen: rle(withPos.seen), v: 1 }), // a v1-style save, as it sat in the browser
    edit({ save: { ...file.save, seen: withPos.seen } }), // seen not run-length encoded
    edit({ save: { ...file.save, seen: [-1, CELL_COUNT - 1] } }), // seen short of the map
    edit({ save: { ...file.save, seen: rle([999, ...new Array(CELL_COUNT - 1).fill(-1)]) } }), // seen after its dawn
    edit({ save: undefined }), edit({ marks: undefined }), edit({ marks: 'none' }),
    edit({ marks: Array.from({ length: CONFIG.MARKS.maxStrokes + 1 }, () => [1, 1]) }), // too many strokes
    edit({ marks: [new Array<number>(CONFIG.MARKS.maxPoints * 2 + 2).fill(1)] }), // a stroke too long
    edit({ marks: [[1, Number.MAX_VALUE]] }), // off the map
  ];
  for (const t of refused) expect(importSave(t)).toBeNull();
  expect(importSave(' '.repeat(MAX_IMPORT_CHARS + 1))).toBeNull(); // far past any real export: not even parsed
  // An import goes into whichever slot takes it, and plays the same there.
  const got = importSave(text)!;
  saveSlot(kv, 1, got.save, got.marks);
  expect(loadSlot(kv, 1)).toEqual(withPos);
  expect(loadSlotMarks(kv, 1, withPos.seed)).toEqual(marks);
  expect(exportSlot(kv, 2)).toBeNull(); // nothing saved there
});

test('an export is the save and marks the run holds, named from that same save', () => {
  const kv = mem();
  const save: SaveData = { ...data, cycle: 13, pos: { x: 1, z: 2, yaw: 3 } };
  const marks: Stroke[] = [[1, 1, 2, 2]];
  saveSlot(kv, 2, save, marks);
  expect(exportText(save, marks)).toBe(exportSlot(kv, 2)); // one format, whether from memory or from the slot
  expect(importSave(exportText(save, marks))).toEqual({ save, marks });
  expect(slotSummary(2, save)).toEqual({ slot: 2, day: 14, seed: data.seed });
  expect(slotSummaries(kv)[1]).toEqual(slotSummary(2, save));
});

describe('deathSave: a death resumes the run\'s own last save, never trusting storage for it', () => {
  const lastDawn: SaveData = { ...data, cycle: 5, caught: 2, pages: [true, true, false, false, false, false], pos: { x: 3, z: 4, yaw: 1 } };
  const marks: Stroke[] = [[2, 2, 3, 3]];

  test('caught + 1, from the save in memory, and written to the slot', () => {
    const kv = mem();
    const out = deathSave(kv, 1, lastDawn, marks);
    expect(out).toEqual({ ...lastDawn, caught: 3 });
    expect(loadSlot(kv, 1)).toEqual(out);
    expect(loadSlotMarks(kv, 1, lastDawn.seed)).toEqual(marks);
    expect(lastDawn.caught).toBe(2); // the held save is not changed in place
  });

  test('the save in memory wins over storage: a refused dawn write left an older dawn in the slot', () => {
    const kv = mem();
    saveSlot(kv, 1, { ...lastDawn, cycle: 2, caught: 0 }, []); // the last dawn storage took
    const out = deathSave(kv, 1, lastDawn, marks);
    expect(out.cycle).toBe(5);
    expect(out.caught).toBe(3);
    expect(loadSlot(kv, 1)?.cycle).toBe(5); // and the slot is brought up to it
  });

  test('a slot that no longer reads back is not replaced by day 1', () => {
    const kv = mem();
    kv.setItem(slotKey(1), '{garbage');
    const out = deathSave(kv, 1, lastDawn, marks);
    expect(out.cycle).toBe(5);
    expect(loadSlot(kv, 1)).toEqual(out);
  });

  test('storage blocked or refusing: the last dawn still, not day 1, and the count carries on in memory', () => {
    const blocked = deathSave(null, 1, lastDawn, marks);
    expect(blocked).toEqual({ ...lastDawn, caught: 3 });
    const refusing: KV = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); }, removeItem: () => {} };
    const once = deathSave(refusing, 1, lastDawn, marks);
    const twice = deathSave(refusing, 1, once, marks); // the next run holds `once`, so its death counts on from it
    expect(twice).toEqual({ ...lastDawn, caught: 4 });
    expect(deathSave(boomKv(), 1, lastDawn, marks)).toEqual({ ...lastDawn, caught: 3 });
  });

  test('a death before the first dawn resumes the New Game save, cycle 0 (Review Focus 2)', () => {
    const start: SaveData = { ...data, cycle: 0, caught: 0, nightsOutside: 0, pages: new Array<boolean>(CONFIG.PAGES).fill(false), seen: new Array<number>(CELL_COUNT).fill(-1) };
    expect(deathSave(null, 3, start, [])).toEqual({ ...start, caught: 1 });
  });
});

test('a day-60 save with a fully seen map fits in 200 kB', () => {
  const kv = mem();
  const cycle = 59; // its dawn opens day 60
  const top = cycle * CONFIG.WAVE_TIMES.length;
  const rand = mulberry32(60);
  // The worst case for the runs: every cell seen, at a different state from the cell before it.
  const seen: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) {
    let k = Math.floor(rand() * (top + 1));
    if (k === seen[c - 1]) k = (k + 1) % (top + 1);
    seen.push(k);
  }
  // And a well-used pen: 20 strokes of 100 points across the map.
  const marks: Stroke[] = Array.from({ length: 20 }, () => Array.from({ length: 200 }, () => Math.round(rand() * CONFIG.GRID * 100) / 100));
  const save: SaveData = { ...data, cycle, seen, pos: { x: 1.234567, z: -7.654321, yaw: 2.5 }, pages: new Array<boolean>(CONFIG.PAGES).fill(true), caught: 30, nightsOutside: 40 };
  expect(saveSlot(kv, 1, save, marks)).toBe(true);
  expect(slotSummaries(kv)[0]).toMatchObject({ day: 60 });
  const text = exportSlot(kv, 1)!;
  expect(text.length).toBeLessThan(200_000);
  expect(importSave(text)).toEqual({ save, marks });
});

test('legacy v1 save is noticed, not loaded or removed', () => {
  const kv = mem();
  expect(hasLegacySave(kv)).toBe(false);
  const v1 = JSON.stringify({ v: 1, seed: 7, cycle: 3, pages: data.pages, caught: 1, nightsOutside: 1, seen: data.seen });
  kv.setItem(LEGACY_SAVE_KEY, v1);
  kv.setItem('shiftwall.marks.v1', JSON.stringify({ seed: 7, strokes: [[1, 1]] }));
  expect(hasLegacySave(kv)).toBe(true);
  expect(slotSummaries(kv)).toEqual([null, null, null]); // it fills no slot
  for (const slot of [1, 2, 3]) expect(loadSlot(kv, slot)).toBeNull();
  // Saving, clearing and loading every slot leaves the v1 keys exactly as they were.
  for (const slot of [1, 2, 3]) { saveSlot(kv, slot, data, [[2, 2]]); loadSlot(kv, slot); exportSlot(kv, slot); clearSlot(kv, slot); }
  expect(kv.getItem(LEGACY_SAVE_KEY)).toBe(v1);
  expect(kv.getItem('shiftwall.marks.v1')).toBe(JSON.stringify({ seed: 7, strokes: [[1, 1]] }));
  kv.setItem(LEGACY_SAVE_KEY, '{garbage'); // anything at all there counts
  expect(hasLegacySave(kv)).toBe(true);
  expect(hasLegacySave(null)).toBe(false);
  expect(hasLegacySave(boomKv())).toBe(false);
});

const DEFAULTS = { sensitivity: CONFIG.SETTINGS.sensitivity, invertY: CONFIG.SETTINGS.invertY, volume: CONFIG.SETTINGS.volume, quality: CONFIG.SETTINGS.quality };

test('settings round trip under their own key', () => {
  const kv = mem();
  const s: Settings = { sensitivity: 1.75, invertY: true, volume: 0.3, quality: 'low' };
  expect(saveSettings(kv, s)).toBe(true);
  expect(JSON.parse(kv.getItem(SETTINGS_KEY)!)).toEqual(s);
  expect(loadSettings(kv)).toEqual(s);
  expect(keysOf(kv)).toEqual([SETTINGS_KEY]);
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
  const boom = boomKv();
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

test('a dawn autosaves while the run plays, every dawn: the run has no last one', () => {
  for (const day of [1, 6, 7, 8, 40]) expect(shouldAutosave(day, 'playing')).toBe(true);
  expect(shouldAutosave(3, 'won')).toBe(false);
  expect(shouldAutosave(3, 'lost')).toBe(false);
});

test('loads a save from day 20', () => {
  const seen = new Array<number>(CELL_COUNT).fill(-1); seen[10] = 60; seen[11] = 59;
  expect(loadSlot(storedSeen(seen, { cycle: 20 }), 1)).toEqual({ ...data, cycle: 20, seen });
});

test('rejects a seen index beyond its own dawn', () => {
  const seen = new Array<number>(CELL_COUNT).fill(-1); seen[10] = 10;
  expect(loadSlot(storedSeen(seen, { cycle: 3 }), 1)).toBeNull();
});

test('a save from the first week still loads', () => {
  const seen = Array.from({ length: CELL_COUNT }, (_, c) => (c % 20) - 1); // -1..18
  expect(loadSlot(storedSeen(seen, { cycle: 6 }), 1)).toEqual({ ...data, cycle: 6, seen });
});

test('the dawn save writes the marks after the run: a same-seed New Game that drew nothing brings back no old marks', () => {
  const kv = mem();
  // The old run on this seed, saved at a dawn with its marks.
  expect(saveSlot(kv, 1, data, [[1, 2, 3, 4], [5, 5]])).toBe(true);
  expect(loadSlotMarks(kv, 1, data.seed)).toEqual([[1, 2, 3, 4], [5, 5]]);
  // A New Game typed the same seed into the same slot and drew nothing: its save carries its own (empty) marks.
  const fresh: SaveData = { ...data, cycle: 0, pages: new Array<boolean>(CONFIG.PAGES).fill(false), caught: 0, nightsOutside: 0, seen: new Array<number>(CELL_COUNT).fill(-1) };
  expect(saveSlot(kv, 1, fresh, [])).toBe(true);
  expect(loadSlot(kv, 1)).toEqual(fresh);
  expect(loadSlotMarks(kv, 1, data.seed)).toEqual([]); // Continue starts blank, as the New Game did
  // A run on another seed: the marks follow its save, and the old seed's marks are gone with the old save.
  expect(saveSlot(kv, 1, { ...data, seed: 8 }, [[2, 2]])).toBe(true);
  expect(loadSlotMarks(kv, 1, 8)).toEqual([[2, 2]]);
  expect(loadSlotMarks(kv, 1, data.seed)).toEqual([]);
});

test('marks over quota never throw and never stop the game save', () => {
  // Storage that takes the run but refuses the marks (over quota).
  const m = new Map<string, string>();
  const quota: KV = {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      if (k === slotMarksKey(1)) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      m.set(k, v);
    },
    removeItem: (k) => void m.delete(k),
  };
  expect(() => saveSlotMarks(quota, 1, data.seed, [[1, 2]])).not.toThrow();
  expect(saveSlotMarks(quota, 1, data.seed, [[1, 2]])).toBe(false);
  expect(saveSlot(quota, 1, data, [[1, 2]])).toBe(true);
  expect(loadSlot(quota, 1)).toEqual(data);
  // Storage that refuses everything: nothing throws, the save reports the refusal, and the marks are not written
  // after a game save that did not land (they follow the save, which is still the old one).
  const full: KV = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); }, removeItem: () => {} };
  expect(() => saveSlot(full, 1, data, [[1, 2]])).not.toThrow();
  expect(saveSlot(full, 1, data, [[1, 2]])).toBe(false);
  expect(saveSlot(null, 1, data, [])).toBe(false);
  const kept = mem();
  saveSlot(kept, 1, { ...data, seed: 9 }, [[3, 3]]);
  const refusesSave: KV = { ...kept, setItem: (k, v) => { if (k === slotKey(1)) throw new DOMException('full', 'QuotaExceededError'); kept.setItem(k, v); } };
  expect(saveSlot(refusesSave, 1, data, [])).toBe(false);
  expect(loadSlotMarks(kept, 1, 9)).toEqual([[3, 3]]); // the seed-9 save is still the one Continue loads, with its marks
});
