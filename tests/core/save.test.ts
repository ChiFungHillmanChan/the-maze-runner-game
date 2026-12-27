import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { CELL_COUNT } from '../../src/core/grid';
import { MapMemory } from '../../src/core/mapMemory';
import type { Stroke } from '../../src/core/mapMarks';
import { mulberry32 } from '../../src/core/rng';
import { continueTime } from '../../src/game/runFlow';
import { npcDef } from '../../src/people/cast';
import { mergeBooks, readBook } from '../../src/story/book';
import { mission } from '../../src/story/ids';
import { actFor, openMissions } from '../../src/story/missions';
import { migrateStory, newStory, type StorySave } from '../../src/story/state';
import { absentAt, cameFlag } from '../../src/people/lives';
import { cycleSeconds } from '../../src/people/routine';
import { becomeRunner, grantForecast, mapStage, newRunner, runnerStatusOn, type RunnerSave } from '../../src/people/runner';
import { LAST_DAY, livePeople, newPeople, setFlag, snapshotPeople, sprintScaleOn } from '../../src/people/state';
import { hudDay } from '../../src/ui/hud';
import { readKeep } from '../../src/core/keep';
import {
  ENDINGS_KEY, LEGACY_SAVE_KEY, MAX_COUNT, MAX_CYCLE, MAX_IMPORT_CHARS, SETTINGS_KEY, SLOTS, clearHeard, clearSlot, loadHeard, saveHeard, deathSave, decodeRuns, defaultSettings, encodeRuns, exportSlot, exportText, hasLegacySave,
  importSave, loadBook, loadSettings, loadSlot, loadSlotMarks, saveBody, saveBook, saveSettings, saveSlot, saveSlotMarks, shouldAutosave, slotKey, slotMarksKey, slotSummaries, slotSummary, type KV,
  type SaveData, type Settings,
} from '../../src/core/save';

/** What an export of an empty browser keeps besides the book (core/keep): nothing learned, placed, shelved or played. */
const KEPT = readKeep(null);

const mem = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) }; };
/** Every key a store holds. */
const keysOf = (kv: KV): string[] => { const keys: string[] = []; for (const k of ['shiftwall.save.v1', 'shiftwall.marks.v1', SETTINGS_KEY, ENDINGS_KEY, ...[1, 2, 3].flatMap(s => [slotKey(s), slotMarksKey(s)])]) if (kv.getItem(k) !== null) keys.push(k); return keys; };
// The brief's fixture, with `seen` padded to a full map: ruling T14 rejects a seen array that is not one entry per cell.
const data: SaveData = { v: 4, seed: 7, cycle: 3, pages: [true, false, false, false, false, false], caught: 1, nightsOutside: 1, seen: [-1, 0, 2, ...new Array<number>(CELL_COUNT - 3).fill(-1)], coreDoorOpen: false, people: newPeople(), runner: newRunner() };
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
  expect(importSave(text)).toEqual({ save: withPos, marks, book: {}, keep: KEPT, heard: null }); // a real export round-trips equal
  const file = JSON.parse(text) as { kind: string; v: number; save: Record<string, unknown>; marks: unknown };
  expect(file.kind).toBe('shiftwall-save');
  expect(file.v).toBe(4);
  const edit = (patch: Record<string, unknown>) => JSON.stringify({ ...file, ...patch });
  const refused = [
    '', '{', 'null', '[]', '"shiftwall-save"', // not a save file at all
    edit({ kind: 'other-game' }), edit({ kind: undefined }), // another game's file
    edit({ v: 1 }), edit({ v: 5 }), edit({ save: { ...file.save, v: 1 } }), edit({ save: { ...file.save, v: 5 } }), // another version
    edit({ v: 2 }), edit({ v: 3 }), edit({ save: { ...file.save, v: 2 } }), edit({ save: { ...file.save, v: 3 } }), // a file and its save of two versions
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
  expect(exportText(save, marks, {}, KEPT)).toBe(exportSlot(kv, 2)); // one format, whether from memory or from the slot
  expect(importSave(exportText(save, marks))).toEqual({ save, marks, book: null, keep: null, heard: null });
  expect(slotSummary(2, save)).toEqual({ slot: 2, day: 14, seed: data.seed });
  expect(slotSummaries(kv)[1]).toEqual(slotSummary(2, save));
});

describe('deathSave: a death resumes the run\'s own last save, never trusting storage for it', () => {
  const lastDawn: SaveData = { ...data, cycle: 5, caught: 2, pages: [true, true, false, false, false, false], pos: { x: 3, z: 4, yaw: 1 } };
  const marks: Stroke[] = [[2, 2, 3, 3]];

  test('caught + 1, from the save in memory, and written to the slot', () => {
    const kv = mem();
    const { save: out, stored } = deathSave(kv, 1, lastDawn, marks);
    expect(stored).toBe(true);
    expect(out).toEqual({ ...lastDawn, caught: 3 });
    expect(loadSlot(kv, 1)).toEqual(out);
    expect(loadSlotMarks(kv, 1, lastDawn.seed)).toEqual(marks);
    expect(lastDawn.caught).toBe(2); // the held save is not changed in place
  });

  test('the save in memory wins over storage: a refused dawn write left an older dawn in the slot', () => {
    const kv = mem();
    saveSlot(kv, 1, { ...lastDawn, cycle: 2, caught: 0 }, []); // the last dawn storage took
    const out = deathSave(kv, 1, lastDawn, marks).save;
    expect(out.cycle).toBe(5);
    expect(out.caught).toBe(3);
    expect(loadSlot(kv, 1)?.cycle).toBe(5); // and the slot is brought up to it
  });

  test('a slot that no longer reads back is not replaced by day 1', () => {
    const kv = mem();
    kv.setItem(slotKey(1), '{garbage');
    const out = deathSave(kv, 1, lastDawn, marks).save;
    expect(out.cycle).toBe(5);
    expect(loadSlot(kv, 1)).toEqual(out);
  });

  test('storage blocked or refusing: the last dawn still, not day 1, and the count carries on in memory', () => {
    const blocked = deathSave(null, 1, lastDawn, marks);
    expect(blocked).toEqual({ save: { ...lastDawn, caught: 3 }, stored: false });
    const refusing: KV = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); }, removeItem: () => {} };
    const once = deathSave(refusing, 1, lastDawn, marks).save;
    const twice = deathSave(refusing, 1, once, marks); // the next run holds `once`, so its death counts on from it
    expect(twice).toEqual({ save: { ...lastDawn, caught: 4 }, stored: false });
    expect(deathSave(boomKv(), 1, lastDawn, marks)).toEqual({ save: { ...lastDawn, caught: 3 }, stored: false });
  });

  test('deathSave says whether storage took it (R18)', () => {
    const throwing: KV = { ...mem(), setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } };
    expect(deathSave(throwing, 1, lastDawn, marks)).toEqual({ save: { ...lastDawn, caught: lastDawn.caught + 1 }, stored: false });
    expect(deathSave(mem(), 1, lastDawn, marks).stored).toBe(true);
    // The people the run held at that dawn come back with it.
    const people = livePeople(newPeople());
    setFlag(people, 'met.bram', 4);
    const withPeople: SaveData = { ...lastDawn, people: snapshotPeople(people) };
    const kv = mem();
    expect(deathSave(kv, 1, withPeople, marks).save.people).toEqual(withPeople.people);
    expect(loadSlot(kv, 1)?.people.story.flags).toEqual({ 'met.bram': 4 });
  });

  test('a death before the first dawn resumes the New Game save, cycle 0 (Review Focus 2)', () => {
    const start: SaveData = { ...data, cycle: 0, caught: 0, nightsOutside: 0, pages: new Array<boolean>(CONFIG.PAGES).fill(false), seen: new Array<number>(CELL_COUNT).fill(-1) };
    expect(deathSave(null, 3, start, []).save).toEqual({ ...start, caught: 1 });
  });
});

test('a day-60 save with 300 flags fits in 200 kB', () => {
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
  // And a long game's people: 300 flags of the longest names, every store and field full.
  const people = livePeople(newPeople());
  for (let i = 0; i < 300; i++) setFlag(people, `story.${String(i).padStart(3, '0')}.${'x'.repeat(30)}`, 1 + (i % 60));
  Object.assign(people.stores, { seeds: 9999, crops: 9999, meals: 9999, logs: 9999, resin: 9999, herbs: 9999, cloth: 9999 });
  for (const b of people.beds) Object.assign(b, { stage: 'sown', growth: 2, wateredOn: 59 });
  const save: SaveData = {
    ...data, cycle, seen, pos: { x: 1.234567, z: -7.654321, yaw: 2.5 }, pages: new Array<boolean>(CONFIG.PAGES).fill(true), caught: 30, nightsOutside: 40,
    people: snapshotPeople(people),
  };
  expect(Object.keys(save.people.story.flags)).toHaveLength(300);
  expect(Object.keys(save.people.story.flags).every((f) => f.length === 40)).toBe(true);
  expect(saveSlot(kv, 1, save, marks)).toBe(true);
  expect(slotSummaries(kv)[0]).toMatchObject({ day: 60 });
  const text = exportSlot(kv, 1)!;
  expect(text.length).toBeLessThan(200_000);
  expect(importSave(text)).toEqual({ save, marks, book: {}, keep: KEPT, heard: null });
});

/** `save` as a v2 build stored it: no people block and no runner block, `seen` run-length encoded. */
const v2Stored = (save: SaveData): Record<string, unknown> => {
  const { people: _, runner: __, ...rest } = save;
  return { ...rest, v: 2, seen: rle(save.seen) };
};
/** `save` as a v3 build stored it: its people block but no runner block, `seen` run-length encoded. */
const v3Stored = (save: SaveData): Record<string, unknown> => {
  const { runner: _, ...rest } = save;
  return { ...rest, v: 3, seen: rle(save.seen) };
};

describe('the people block, and v2 saves migrating (Review Focus 1)', () => {
  test('a save round-trips with its people', () => {
    const kv = mem();
    const p = livePeople(newPeople());
    setFlag(p, 'met.bram', 2); setFlag(p, 'story.bram.1', 3); setFlag(p, 'spied.dace', 3);
    p.trust.bram = 61; p.story.act = 2;
    Object.assign(p.stores, { seeds: 0, crops: 12, meals: 5, logs: 1, resin: 3, herbs: 0, cloth: 7 });
    p.beds[0] = { stage: 'bare', growth: 0, wateredOn: 0 };
    p.beds[3] = { stage: 'sown', growth: 2, wateredOn: 3 };
    Object.assign(p, { felled: 3, fedFor: 4, hands: 'meal' });
    const save: SaveData = { ...data, people: snapshotPeople(p) };
    expect(saveSlot(kv, 1, save, [])).toBe(true);
    expect(JSON.parse(kv.getItem(slotKey(1))!).v).toBe(4);
    const back = loadSlot(kv, 1)!;
    expect(back).toEqual(save);
    expect('today' in back.people).toBe(false);
    expect(importSave(exportSlot(kv, 1)!)).toEqual({ save, marks: [], book: {}, keep: KEPT, heard: null });
  });

  test('a v3 save from before the kept sprint bonus loads, its bonus read from fedFor as before', () => {
    const kv = mem();
    expect(saveSlot(kv, 1, { ...data, people: { ...newPeople(), fedFor: 4 } }, [])).toBe(true);
    const stored = JSON.parse(kv.getItem(slotKey(1))!);
    delete stored.people.sprintOn; // as a build before it wrote the block
    kv.setItem(slotKey(1), JSON.stringify(stored));
    const back = loadSlot(kv, 1)!;
    expect(back.people).toMatchObject({ fedFor: 4, sprintOn: 0 });
    expect([3, 4, 5].map((d) => sprintScaleOn(back.people, d))).toEqual([1, CONFIG.MEALS.sprintBonus, 1]);
    // Writes are v4 now, so the same block as a v3 build stored it too: no sprintOn, and no runner block.
    const v3 = v3Stored({ ...data, people: { ...newPeople(), fedFor: 4 } });
    delete (v3.people as Record<string, unknown>).sprintOn;
    kv.setItem(slotKey(1), JSON.stringify(v3));
    const back3 = loadSlot(kv, 1)!;
    expect(back3.runner).toEqual(newRunner());
    expect(back3.people).toMatchObject({ fedFor: 4, sprintOn: 0 });
    expect([3, 4, 5].map((d) => sprintScaleOn(back3.people, d))).toEqual([1, CONFIG.MEALS.sprintBonus, 1]);
  });

  test('a v2 save migrates through v3 to v4: default people, a new runner block, the slot reads Day 40', () => {
    const kv = mem();
    const seen = new Array<number>(CELL_COUNT).fill(-1); seen[100] = 117; seen[101] = 3;
    // Exactly as a v2 build wrote it at the dawn of cycle 39.
    const v2 = {
      v: 2, seed: 4242, cycle: 39, pages: [true, true, false, true, false, false], caught: 7, nightsOutside: 5,
      seen: rle(seen), pos: { x: 4.5, z: -3.25, yaw: 1.5 }, coreDoorOpen: true,
    };
    kv.setItem(slotKey(2), JSON.stringify(v2));
    kv.setItem(slotMarksKey(2), JSON.stringify({ seed: 4242, strokes: [[1, 2, 3, 4]] }));
    const save = loadSlot(kv, 2)!;
    expect(save).toEqual({ ...v2, v: 4, seen, people: newPeople(), runner: newRunner() });
    expect(save.people).toEqual(newPeople());
    expect(slotSummaries(kv)).toEqual([null, { slot: 2, day: 40, seed: 4242 }, null]);
    // Writes and exports are v4; the export loads back as the same save, marks and all.
    const file = JSON.parse(exportSlot(kv, 2)!);
    expect(file.v).toBe(4);
    expect(file.save.v).toBe(4);
    expect(file.save.people).toEqual(newPeople());
    expect(file.save.runner).toEqual(newRunner());
    expect(importSave(exportSlot(kv, 2)!)).toEqual({ save, marks: [[1, 2, 3, 4]], book: {}, keep: KEPT, heard: null });
    expect(saveSlot(kv, 2, save, [[1, 2, 3, 4]])).toBe(true);
    expect(JSON.parse(kv.getItem(slotKey(2))!).v).toBe(4);
    expect(loadSlot(kv, 2)).toEqual(save);
    // Both newcomers were due long before day 40: once their coming is set (came.<id>, the newcomers' catch-up), they
    // are in the base from the resumed dawn on.
    const people = JSON.parse(JSON.stringify(save.people));
    const resumed = continueTime(save.cycle);
    for (const id of ['tove', 'arlo'] as const) {
      setFlag(people, cameFlag(id), npcDef(id).arrivesOn!);
      expect(absentAt(people, id, resumed.day, cycleSeconds(resumed))).toBe(false);
      expect(absentAt(people, id, 40, 0)).toBe(false);
    }
    // A v2 save is read as strictly as ever, and a people or runner block it holds is not its own: it is ignored.
    expect(loadSlot(stored({ ...v2Stored(data), people: { trust: { rook: 99 } } }), 1)?.people).toEqual(newPeople());
    expect(loadSlot(stored({ ...v2Stored(data), runner: { passedOn: 6, best: 25, forecast: 1 } }), 1)?.runner).toEqual(newRunner());
    expect(loadSlot(stored({ ...v2Stored(data), caught: -1 }), 1)).toBeNull();
    expect(loadSlot(stored({ ...v2Stored(data), seen: data.seen }), 1)).toBeNull();
  });

  test('a v2 export still imports', () => {
    const marks: Stroke[] = [[2, 3, 4, 5]];
    const withPos: SaveData = { ...data, cycle: 12, pos: { x: 3, z: -4, yaw: 1 } };
    const text = JSON.stringify({ kind: 'shiftwall-save', v: 2, save: v2Stored(withPos), marks });
    expect(importSave(text)).toEqual({ save: { ...withPos, people: newPeople(), runner: newRunner() }, marks, book: null, keep: null, heard: null });
    // An import goes into a slot as v4.
    const kv = mem();
    const got = importSave(text)!;
    expect(saveSlot(kv, 1, got.save, got.marks)).toBe(true);
    expect(JSON.parse(kv.getItem(slotKey(1))!).v).toBe(4);
    expect(loadSlot(kv, 1)).toEqual(got.save);
  });

  test('a damaged people block clamps; it never makes the save unreadable', () => {
    const good = newPeople();
    const damaged = {
      trust: { ...good.trust, rook: 250, mara: -4, ivo: 33.6, cass: 'lots', bob: 40 },
      story: { act: 2, flags: { 'met.bram': 2, 'Bad Flag!': 3, 'met.kit': 0, 'met.fen': LAST_DAY + 1, 'met.sol': '4', 'met.ivo': 2.5, ['a'.repeat(41)]: 2, 'met.juno': LAST_DAY } },
      stores: { ...good.stores, seeds: -3, crops: 10_000, meals: 1.5, logs: '4', herbs: 9999 },
      beds: good.beds.slice(0, 2),
      felled: -1, fedFor: 'x', hands: 'axe',
    };
    const kv = stored({ people: damaged });
    const save = loadSlot(kv, 1);
    expect(save).not.toBeNull();
    const p = save!.people;
    expect(p.trust.rook).toBe(CONFIG.TRUST.max);
    expect(p.trust.mara).toBe(0);
    expect(p.trust.ivo).toBe(34);
    expect(p.trust.cass).toBe(npcDef('cass').trustStart);
    expect('bob' in p.trust).toBe(false);
    expect(Object.keys(p.trust)).toEqual(Object.keys(good.trust));
    expect(p.story).toEqual({ act: 2, flags: { 'met.bram': 2, 'met.juno': LAST_DAY } });
    expect(p.stores).toEqual({ ...good.stores, herbs: 9999 });
    expect(p.beds).toEqual(good.beds);
    expect(p).toMatchObject({ felled: 0, fedFor: 0, hands: null });
    expect(slotSummaries(kv)[0]).toEqual({ slot: 1, day: data.cycle + 1, seed: data.seed });
    // Whatever the block holds, the save loads.
    const junk: unknown[] = ['x', 7, null, [], true, { trust: null, story: 'act 4', stores: [], beds: {} }, { story: { act: 9, flags: ['met.rook'] } }];
    for (const people of junk) expect(loadSlot(stored({ people }), 1)?.people, JSON.stringify(people)).toEqual(newPeople());
    expect(loadSlot(stored({ people: undefined }), 1)?.people).toEqual(newPeople()); // a save with no block at all
    // A bed is kept only when all four are sound.
    const oneBad = good.beds.map((b, i) => (i === 2 ? { ...b, stage: 'burnt' } : b));
    for (const beds of [oneBad, [...good.beds, good.beds[0]], good.beds.map((b) => ({ ...b, growth: -1 })), good.beds.map((b) => ({ ...b, wateredOn: 1.5 }))]) {
      expect(loadSlot(stored({ people: { ...good, beds } }), 1)?.people.beds).toEqual(good.beds);
    }
    const sound = good.beds.map((b) => ({ ...b, stage: 'tilled', wateredOn: 9 }));
    expect(loadSlot(stored({ people: { ...good, beds: sound } }), 1)?.people.beds).toEqual(sound);
    // Acts 1..4 load; anything else is act 1. A prototype key never reaches the state.
    for (const act of [1, 2, 3, 4]) expect(loadSlot(stored({ people: { ...good, story: { act, flags: {} } } }), 1)?.people.story.act).toBe(act);
    for (const act of [0, 5, 2.5, '2']) expect(loadSlot(stored({ people: { ...good, story: { act, flags: {} } } }), 1)?.people.story.act).toBe(1);
    kv.setItem(slotKey(1), JSON.stringify({ ...data, seen: rle(data.seen) }).replace('"flags":{}', '"flags":{"__proto__":{"x":1},"met.rook":3}'));
    const proto = loadSlot(kv, 1)!.people;
    expect(proto.story.flags).toEqual({ 'met.rook': 3 });
    expect(Object.getPrototypeOf(proto.story.flags)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  test('unreadable stays unreadable', () => {
    const kv = mem();
    const v5 = JSON.stringify({ ...data, seen: rle(data.seen), v: 5 });
    const v1 = JSON.stringify({ ...v2Stored(data), v: 1 });
    const badSeen = JSON.stringify({ ...data, seen: data.seen }); // v4, but seen not run-length encoded
    kv.setItem(slotKey(1), v5);
    kv.setItem(slotKey(2), v1);
    kv.setItem(slotKey(3), badSeen);
    expect(slotSummaries(kv)).toEqual([1, 2, 3].map((slot) => ({ slot, unreadable: true })));
    for (const slot of [1, 2, 3]) {
      expect(loadSlot(kv, slot)).toBeNull();
      expect(exportSlot(kv, slot)).toBeNull();
    }
    // Reading never rewrites or clears them.
    expect([1, 2, 3].map((slot) => kv.getItem(slotKey(slot)))).toEqual([v5, v1, badSeen]);
    // A v2 save is as strict as before: a damaged one is unreadable too, never a fresh day 1.
    kv.setItem(slotKey(1), JSON.stringify({ ...v2Stored(data), pages: [true] }));
    expect(slotSummaries(kv)[0]).toEqual({ slot: 1, unreadable: true });
  });

  test('the last cycle a save can name, and the last day a flag can hold', () => {
    expect(MAX_CYCLE).toBe(1000);
    expect(LAST_DAY).toBe(MAX_CYCLE + 1); // the day the latest save resumes in
  });
});

describe('save v4: the runner block, and v3 saves migrating (Review Focus 1)', () => {
  /** A runner who passed on day 6 in 24.2 s and holds Pell's forecast. */
  const charted = (): RunnerSave => {
    const r = newRunner();
    becomeRunner(r, 6, 24.2);
    grantForecast(r, 'pell');
    return r;
  };

  test('a v4 save round-trips its runner block', () => {
    const kv = mem();
    const save: SaveData = { ...data, cycle: 30, runner: charted() };
    expect(saveSlot(kv, 1, save, [])).toBe(true);
    const raw = JSON.parse(kv.getItem(slotKey(1))!);
    expect(raw.v).toBe(4);
    expect(raw.runner).toEqual(charted());
    const back = loadSlot(kv, 1)!;
    expect(back).toEqual(save);
    expect(mapStage(back.runner, back.coreDoorOpen)).toBe(2);
    expect(runnerStatusOn(back.runner, back.cycle + 1)).toBe('runs');
    expect(importSave(exportSlot(kv, 1)!)).toEqual({ save, marks: [], book: {}, keep: KEPT, heard: null });
  });

  test('a day-40 v3 save migrates to v4: its seed, day, map memory and people kept, a new runner block, the slot reads Day 40', () => {
    const kv = mem();
    const cycle = 39; // its dawn opens day 40
    const top = cycle * CONFIG.WAVE_TIMES.length;
    // A well-walked map: most cells seen, at states up to that dawn's.
    const seen = Array.from({ length: CELL_COUNT }, (_, c) => (c % 7 === 0 ? -1 : c % (top + 1)));
    const p = livePeople(newPeople());
    setFlag(p, 'met.pell', 3); setFlag(p, 'story.bram.1', 12);
    p.trust.pell = 55; p.trust.bram = 70; p.story.act = 2;
    Object.assign(p.stores, { seeds: 3, crops: 20, meals: 8 });
    Object.assign(p, { felled: 4, fedFor: 40 });
    const people = snapshotPeople(p);
    // Exactly as a v3 build wrote it at the dawn of cycle 39.
    const v3 = {
      v: 3, seed: 4242, cycle, pages: [true, true, false, true, false, false], caught: 7, nightsOutside: 5,
      seen: rle(seen), pos: { x: 4.5, z: -3.25, yaw: 1.5 }, coreDoorOpen: true, people,
    };
    kv.setItem(slotKey(2), JSON.stringify(v3));
    kv.setItem(slotMarksKey(2), JSON.stringify({ seed: 4242, strokes: [[1, 2, 3, 4]] }));
    const save = loadSlot(kv, 2)!;
    expect(save).toEqual({ ...v3, v: 4, seen, runner: newRunner() });
    // The seed and the day: the same maze, resumed at the dawn that opens day 40.
    expect(save.seed).toBe(4242);
    expect(slotSummaries(kv)).toEqual([null, { slot: 2, day: 40, seed: 4242 }, null]);
    expect(hudDay(continueTime(save.cycle))).toBe(40);
    // The map memory: every cell as it was last seen.
    expect(new MapMemory(save.seen).toJSON()).toEqual(seen);
    // The people, as they stood.
    expect(save.people).toEqual(people);
    // A new runner block: no map until the test is passed, though the core door is open, and the test open at once.
    expect(save.runner).toEqual(newRunner());
    expect(mapStage(save.runner, save.coreDoorOpen)).toBe(0);
    expect(runnerStatusOn(save.runner, 40)).toBe('none');
    // Its marks come with it, and the next write is v4.
    expect(loadSlotMarks(kv, 2, 4242)).toEqual([[1, 2, 3, 4]]);
    expect(saveSlot(kv, 2, save, [[1, 2, 3, 4]])).toBe(true);
    expect(JSON.parse(kv.getItem(slotKey(2))!)).toMatchObject({ v: 4, runner: newRunner() });
    expect(loadSlot(kv, 2)).toEqual(save);
    // A v3 save is read as strictly as ever, and a runner block it holds is not its own: it is ignored.
    expect(loadSlot(stored({ ...v3Stored(data), runner: charted() }), 1)?.runner).toEqual(newRunner());
    expect(loadSlot(stored({ ...v3Stored(data), caught: -1 }), 1)).toBeNull();
    expect(loadSlot(stored({ ...v3Stored(data), seen: data.seen }), 1)).toBeNull();
  });

  test('export writes v4; import takes v2, v3 and v4 exports', () => {
    const marks: Stroke[] = [[2, 3, 4, 5]];
    const p = livePeople(newPeople());
    setFlag(p, 'met.pell', 2);
    p.trust.pell = 60;
    const save: SaveData = { ...data, cycle: 25, pos: { x: 3, z: -4, yaw: 1 }, people: snapshotPeople(p), runner: charted() };
    expect(JSON.parse(exportText(save, marks))).toMatchObject({ kind: 'shiftwall-save', v: 4, save: { v: 4, runner: charted() } });
    const file = (v: number, inner: Record<string, unknown>): string => JSON.stringify({ kind: 'shiftwall-save', v, save: inner, marks });
    const v4 = exportText(save, marks);
    const v3 = file(3, v3Stored(save));
    const v2 = file(2, v2Stored(save));
    expect(importSave(v4)).toEqual({ save, marks, book: null, keep: null, heard: null });
    expect(importSave(v3)).toEqual({ save: { ...save, runner: newRunner() }, marks, book: null, keep: null, heard: null }); // its people kept
    expect(importSave(v2)).toEqual({ save: { ...save, people: newPeople(), runner: newRunner() }, marks, book: null, keep: null, heard: null });
    // A file and its save say the same version, one this build reads.
    expect(importSave(file(4, v3Stored(save)))).toBeNull();
    expect(importSave(file(3, { ...v3Stored(save), v: 4 }))).toBeNull();
    expect(importSave(file(5, { ...v3Stored(save), v: 5 }))).toBeNull();
    // Each one goes into a slot as v4.
    const kv = mem();
    for (const text of [v4, v3, v2]) {
      const got = importSave(text)!;
      expect(saveSlot(kv, 1, got.save, got.marks)).toBe(true);
      expect(JSON.parse(kv.getItem(slotKey(1))!).v).toBe(4);
      expect(loadSlot(kv, 1)).toEqual(got.save);
    }
  });

  test('a damaged runner block reads as safe values; it never makes the save unreadable', () => {
    for (const runner of [{ passedOn: -4, best: 'x', forecast: 99 }, null, 'runner', 7, [], true, undefined]) {
      const kv = stored({ runner });
      expect(loadSlot(kv, 1)?.runner, String(JSON.stringify(runner))).toEqual(newRunner());
      expect(slotSummaries(kv)[0]).toEqual({ slot: 1, day: data.cycle + 1, seed: data.seed });
    }
    // Field by field: what is sound is kept.
    const { rescue } = CONFIG.MAP.forecast;
    expect(loadSlot(stored({ runner: { passedOn: 6, best: -1, forecast: rescue } }), 1)?.runner).toEqual({ passedOn: 6, best: null, forecast: rescue });
    // An export with a damaged block imports the same way.
    const text = JSON.stringify({ kind: 'shiftwall-save', v: 4, save: { ...data, seen: rle(data.seen), runner: { passedOn: 0 } }, marks: [] });
    expect(importSave(text)).toEqual({ save: data, marks: [], book: null, keep: null, heard: null });
  });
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

const DEFAULTS = {
  sensitivity: CONFIG.SETTINGS.sensitivity, invertY: CONFIG.SETTINGS.invertY, volume: CONFIG.SETTINGS.volume, quality: CONFIG.SETTINGS.quality,
  guideTrail: CONFIG.SETTINGS.guideTrail, musicOn: CONFIG.SETTINGS.musicOn, music: CONFIG.SETTINGS.music, devVoice: CONFIG.SETTINGS.devVoice, view: 'third' as const,
  reducedMotion: false, instantText: CONFIG.SETTINGS.instantText, language: 'en' as const,
};

test('settings round trip under their own key', () => {
  const kv = mem();
  const s: Settings = { sensitivity: 1.75, invertY: true, volume: 0.3, quality: 'low', guideTrail: false, musicOn: false, music: 0.25, devVoice: 0.4, view: 'third', reducedMotion: true, instantText: true, language: 'zh-Hant' };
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
    expect(loadSettings(kv)).toEqual({ ...DEFAULTS, sensitivity: 2, invertY: true, volume: 0.4, quality: 'auto' }); // only that field defaults
  }
  kv.setItem(SETTINGS_KEY, JSON.stringify({ sensitivity: 2, invertY: true, volume: 0.4 })); // saved before the setting existed
  expect(loadSettings(kv)).toEqual({ ...DEFAULTS, sensitivity: 2, invertY: true, volume: 0.4, quality: 'auto' });
});

test('camera motion follows the system for new, old and malformed settings until a saved choice overrides it', () => {
  const kv = mem();
  expect(defaultSettings().reducedMotion).toBe(false);
  expect(loadSettings(null, [], true).reducedMotion).toBe(true);
  for (const reducedMotion of [undefined, null, 1, 'false', [false]]) {
    kv.setItem(SETTINGS_KEY, JSON.stringify({ reducedMotion, view: 'first' }));
    expect(loadSettings(kv, ['zh-TW'], true)).toMatchObject({ reducedMotion: true, view: 'first', language: 'zh-Hant' });
    expect(loadSettings(kv, [], false).reducedMotion).toBe(false);
  }
  for (const reducedMotion of [true, false]) {
    expect(saveSettings(kv, { ...DEFAULTS, reducedMotion })).toBe(true);
    expect(loadSettings(kv, [], !reducedMotion).reducedMotion).toBe(reducedMotion);
  }
});

test("instant text (beta §17.1) defaults to off and round-trips; anything not a boolean is off; older settings load it off", () => {
  expect(CONFIG.SETTINGS.instantText).toBe(false);
  expect(defaultSettings().instantText).toBe(false);
  const kv = mem();
  for (const instantText of [true, false]) {
    expect(saveSettings(kv, { ...DEFAULTS, instantText })).toBe(true);
    expect(JSON.parse(kv.getItem(SETTINGS_KEY)!).instantText).toBe(instantText);
    expect(loadSettings(kv).instantText).toBe(instantText);
  }
  for (const instantText of ['on', 1, null, [true]]) {
    kv.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULTS, instantText }));
    expect(loadSettings(kv)).toEqual(DEFAULTS);
  }
  const { instantText: _, ...before } = DEFAULTS;
  kv.setItem(SETTINGS_KEY, JSON.stringify(before));
  expect(loadSettings(kv)).toEqual(DEFAULTS);
});

test('the language round-trips; with none stored a first start takes the browser\'s, else English; a bad value is ignored', () => {
  expect(defaultSettings().language).toBe('en');
  const kv = mem();
  expect(loadSettings(kv).language).toBe('en');
  expect(loadSettings(kv, ['zh-TW', 'en']).language).toBe('zh-Hant');
  expect(loadSettings(kv, ['zh-CN']).language).toBe('zh-Hans');
  expect(loadSettings(kv, ['fr-FR', 'de']).language).toBe('fr');
  expect(loadSettings(kv, ['it-IT', 'nl']).language).toBe('en');
  for (const language of ['en', 'zh-Hant', 'zh-Hans', 'ja', 'pt-BR', 'th'] as const) {
    expect(saveSettings(kv, { ...DEFAULTS, language })).toBe(true);
    expect(JSON.parse(kv.getItem(SETTINGS_KEY)!).language).toBe(language);
    expect(loadSettings(kv, ['zh-HK']).language).toBe(language); // a stored choice beats the browser
  }
  const { language: _, ...before } = DEFAULTS; // settings saved before languages
  kv.setItem(SETTINGS_KEY, JSON.stringify(before));
  expect(loadSettings(kv, ['zh-Hans-CN']).language).toBe('zh-Hans');
  for (const language of ['zh', 'it', 'pt', 1, null]) {
    kv.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULTS, language }));
    expect(loadSettings(kv).language).toBe('en');
  }
});

test('the guide trail setting defaults to on and round-trips; anything not a boolean is on', () => {
  expect(CONFIG.SETTINGS.guideTrail).toBe(true);
  expect(defaultSettings().guideTrail).toBe(true);
  const kv = mem();
  for (const guideTrail of [false, true]) {
    expect(saveSettings(kv, { ...DEFAULTS, guideTrail })).toBe(true);
    expect(JSON.parse(kv.getItem(SETTINGS_KEY)!).guideTrail).toBe(guideTrail);
    expect(loadSettings(kv).guideTrail).toBe(guideTrail);
  }
  for (const guideTrail of ['off', 0, null, [false]]) {
    kv.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULTS, guideTrail }));
    expect(loadSettings(kv)).toEqual(DEFAULTS);
  }
});

test('settings saved before music load with music on at its default', () => {
  const kv = mem();
  kv.setItem(SETTINGS_KEY, JSON.stringify({ sensitivity: 1, invertY: false, volume: 0.4, quality: 'auto' }));
  expect(CONFIG.SETTINGS.musicOn).toBe(true);
  expect(loadSettings(kv)).toMatchObject({ volume: 0.4, musicOn: true, music: CONFIG.SETTINGS.music });
  expect(defaultSettings()).toMatchObject({ musicOn: true, music: CONFIG.SETTINGS.music });
});

test('bad music values fall back to the defaults', () => {
  const kv = mem();
  for (const [musicOn, music] of [['yes', 2], [1, -0.1], [null, 'loud'], [[true], null], [undefined, 'NaN']] as const) {
    kv.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULTS, musicOn, music }));
    expect(loadSettings(kv)).toEqual(DEFAULTS);
  }
  kv.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULTS, musicOn: false, music: 2 })); // each field on its own
  expect(loadSettings(kv)).toEqual({ ...DEFAULTS, musicOn: false });
  kv.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULTS, musicOn: 'yes', music: 0 }));
  expect(loadSettings(kv)).toEqual({ ...DEFAULTS, music: 0 });
});

test('the music settings round-trip', () => {
  const kv = mem();
  expect(saveSettings(kv, { ...DEFAULTS, musicOn: false, music: 0.25 })).toBe(true);
  expect(JSON.parse(kv.getItem(SETTINGS_KEY)!)).toMatchObject({ musicOn: false, music: 0.25 });
  expect(loadSettings(kv)).toEqual({ ...DEFAULTS, musicOn: false, music: 0.25 });
});

/** `data` as storage holds it (seen run-length encoded), with `extra` fields on top: the raw v4 a save is read from. */
const rawV4 = (extra: Record<string, unknown> = {}): string => JSON.stringify({ ...data, seen: rle(data.seen), ...extra });

test('readSave keeps a valid body and drops anything else without refusing the save', () => {
  const kv = mem();
  kv.setItem(slotKey(1), rawV4({ body: 'woman' }));
  expect(loadSlot(kv, 1)!.body).toBe('woman');
  kv.setItem(slotKey(1), rawV4({ body: 'robot' }));
  const odd = loadSlot(kv, 1);
  expect(odd).not.toBeNull();
  expect('body' in odd!).toBe(false);
  kv.setItem(slotKey(1), rawV4());
  expect('body' in loadSlot(kv, 1)!).toBe(false); // an old v4 save: no body, still a save
});

test('a death keeps the body', () => {
  expect(deathSave(mem(), 3, { ...data, body: 'man' }, []).save.body).toBe('man');
});

test('saveBody writes the slot with its body and keeps its marks; a refused write still hands back the save with the body', () => {
  const kv = mem();
  const strokes: Stroke[] = [[1, 1, 2, 2]];
  saveSlot(kv, 3, data, strokes);
  expect(saveBody(kv, 3, data, 'woman').body).toBe('woman');
  expect(loadSlot(kv, 3)!.body).toBe('woman');
  expect(loadSlotMarks(kv, 3, data.seed)).toEqual(strokes);
  expect(saveBody(boomKv(), 3, data, 'man').body).toBe('man');
});

test('view defaults to third, survives a round trip, and a bad stored view falls back to the default', () => {
  expect(defaultSettings().view).toBe('third');
  const kv = mem();
  saveSettings(kv, { ...defaultSettings(), view: 'first' });
  expect(loadSettings(kv).view).toBe('first');
  kv.setItem(SETTINGS_KEY, JSON.stringify({ ...defaultSettings(), view: 'sideways' }));
  expect(loadSettings(kv).view).toBe('third');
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

describe('the story block and the dusk save (Phase 4, C26)', () => {
  const story: StorySave = {
    name: 'Ada', gateBlocks: 2, rescue: { day: 15, ivo: 10, cache: 20, slab: 30, phase: 'cached' }, trap: { cell: 40, lit: false },
    core: 'carried', items: { traps: 1, swings: 2 }, final: { day: 41, live: false, column: ['rook'], taken: [] }, pin: 'rescue',
    outRow: 2, tube: null, test: 0, idles: 0, opener: null,
    climb: { up: { x: 4, z: -69.5, y: 30, sit: true }, stacks: [{ cell: 9, n: 3 }], carry: 'log', gloves: true },
    climbKept: { stackCap: true, nowallPass: -1, bench: null },
    husks: { extra: ['pell'], catches: { ivo: 2 } },
    world: { sealed: [], doors: [], tool: false, raid: null },
    tool: { v: 1, taken: true, shots: 18, deleted: [{ who: 'kit', day: 3 }], locked: null },
    grey: { seen: ['jump', 'pal'], sat: false },
    lift: { v: 1, chain: 'thick', thickCut: false, glassBroken: true, axes: ['bram'], background: 'Grew up here.', door: true },
  };

  test('a story block and a dusk resume round-trip through a slot, still v4', () => {
    const kv = mem();
    const save: SaveData = { ...data, cycle: 41, story, resume: 'dusk' };
    expect(saveSlot(kv, 1, save, [])).toBe(true);
    const back = loadSlot(kv, 1)!;
    expect(back).toEqual(save);
    expect(back.v).toBe(4);
  });

  test("an old final run's dusk save, its night live and its column picked by trust: the night reads as not begun, nobody picked (E2E-5)", () => {
    const kv = mem();
    const old: SaveData = { ...data, cycle: 41, story: { ...story, final: { day: 41, live: true, column: ['rook'], taken: [] } }, resume: 'dusk' };
    expect(saveSlot(kv, 1, old, [])).toBe(true);
    const back = loadSlot(kv, 1)!;
    expect(back.resume).toBe('dusk'); // it still wakes at that dusk, where the exit night begins by today's rules
    expect(back.story!.final).toEqual({ day: 41, live: false, column: [], taken: [] });
  });

  test('a dusk save round-trips through exportText and importSave', () => {
    const save: SaveData = { ...data, cycle: 41, story, resume: 'dusk' };
    const back = importSave(exportText(save, []))!;
    expect(back.save).toEqual(save);
    expect(back.save.resume).toBe('dusk');
  });

  test('a damaged story block clamps; it never makes the save unreadable', () => {
    const kv = mem();
    const damaged = { ...data, story: { ...story, name: '<b>', rescue: { ...story.rescue, ivo: -7 }, items: { traps: 250, swings: 'x' }, gateBlocks: 99999 } };
    kv.setItem(slotKey(1), JSON.stringify({ ...damaged, seen: encodeRuns(data.seen) }));
    const back = loadSlot(kv, 1)!;
    expect(back).not.toBeNull();
    expect(back.story).toEqual({ ...story, name: null, rescue: null, items: { traps: 99, swings: 0 }, gateBlocks: 1000 });
    kv.setItem(slotKey(2), JSON.stringify({ ...damaged, story: 'junk', resume: 'noon', seen: encodeRuns(data.seen) }));
    expect(loadSlot(kv, 2)?.resume).toBeUndefined();
    expect(loadSlot(kv, 2)?.story).toEqual(newStory());
    kv.setItem(slotKey(3), JSON.stringify({ ...data, cycle: 0, resume: 'dusk', seen: encodeRuns(data.seen) }));
    expect(loadSlot(kv, 3)?.resume).toBeUndefined(); // no dusk before day 1 is over
  });

  test('a v4 save without a story block reads with none, and the version stays 4', () => {
    const kv = mem();
    saveSlot(kv, 1, data, []);
    const back = loadSlot(kv, 1)!;
    expect(back.v).toBe(4);
    expect('story' in back).toBe(false);
    expect('resume' in back).toBe(false);
  });

  test('a day-40 v3 save, read as v4, marks the opening done', () => {
    const kv = mem();
    const v3 = { ...data, v: 3, cycle: 40, seen: encodeRuns(data.seen) } as Record<string, unknown>;
    delete v3.runner;
    kv.setItem(slotKey(1), JSON.stringify(v3));
    const back = loadSlot(kv, 1)!;
    expect(back.v).toBe(4);
    expect(back.story).toBeUndefined();
    migrateStory(back.people, back.cycle, back.coreDoorOpen, back.runner);
    for (const id of ['trailer', 'arrival', 'night1'] as const) expect(back.people.story.flags[mission(id)]).toBeDefined();
  });

  test('a v4 save whose runner block has a pass counts place and test done', () => {
    const runner = newRunner();
    becomeRunner(runner, 6, 25);
    const back = importSave(exportText({ ...data, cycle: 9, runner }, []))!.save;
    migrateStory(back.people, back.cycle, back.coreDoorOpen, back.runner);
    expect(back.people.story.flags[mission('place')]).toBeDefined();
    expect(back.people.story.flags[mission('test')]).toBeDefined();
  });

  test('a save with the core door open counts ready and kill done', () => {
    const back = importSave(exportText({ ...data, cycle: 30, coreDoorOpen: true }, []))!.save;
    migrateStory(back.people, back.cycle, back.coreDoorOpen, back.runner);
    expect(back.people.story.flags[mission('ready')]).toBeDefined();
    expect(back.people.story.flags[mission('kill')]).toBeDefined();
  });

  test('the slot of a dusk save reads Day 41 · evening: day is the cycle, and it says evening', () => {
    const dusk: SaveData = { ...data, cycle: 41, resume: 'dusk' };
    expect(slotSummary(1, dusk)).toEqual({ slot: 1, day: 41, seed: data.seed, evening: true });
    expect(slotSummary(1, { ...data, cycle: 41 })).toEqual({ slot: 1, day: 42, seed: data.seed });
    expect(slotSummary(1, { ...data, cycle: 41 }).evening).toBeFalsy();
    const kv = mem();
    saveSlot(kv, 3, dusk, []);
    expect(slotSummaries(kv)[2]).toEqual({ slot: 3, day: 41, seed: data.seed, evening: true });
  });
});

describe('old saves, the pin and the nights out (stage 2, Review Focus 1)', () => {
  /** A v4 save string as the game wrote it before the mission graph: these missions done on `day`, a story block with no pin or outRow. */
  const oldSave = (cycle: number, done: readonly string[], day: number, extra: Record<string, number> = {}): string => {
    const people = newPeople();
    for (const id of done) setFlag(people, `m.${id}`, day);
    for (const [name, d] of Object.entries(extra)) setFlag(people, name, d);
    const story = { name: 'Ada', gateBlocks: 0, rescue: null, trap: null, core: null, items: { traps: 0, swings: 0 }, final: null };
    return JSON.stringify({ ...data, cycle, people, story, seen: encodeRuns(data.seen) });
  };
  const upToRescue = ['trailer', 'arrival', 'night1', 'place', 'test', 'firstrun', 'rescue'];

  test('an old save past the rescue lands on the right mission', () => {
    const kv = mem();
    kv.setItem(slotKey(3), oldSave(16, upToRescue, 16, { 'rescue.left': 16 }));
    const back = loadSlot(kv, 3)!;
    const flags = back.people.story.flags;
    expect(flags['m.rescue.hurt']).toBe(16);
    expect(flags['m.rescue']).toBe(16);
    expect(back.story!.pin).toBeNull();
    expect(back.story!.outRow).toBe(0);
    expect(openMissions(flags, 17)).toEqual(['maptube', 'whisper']);
    expect(actFor(flags, 17, true)).toBe(3);
  });

  test('an old save waiting on the rescue\'s window has the rescue open', () => {
    const kv = mem();
    kv.setItem(slotKey(3), oldSave(9, ['trailer', 'arrival', 'night1', 'place', 'test', 'firstrun'], 3));
    const back = loadSlot(kv, 3)!;
    expect(openMissions(back.people.story.flags, 10)).toEqual(['rescue']);
  });

  test('imports get their outcome flags too', () => {
    const file = JSON.stringify({ kind: 'shiftwall-save', v: 4, save: JSON.parse(oldSave(16, upToRescue, 16, { 'rescue.home': 16 })), marks: [] });
    expect(importSave(file)!.save.people.story.flags['m.rescue.home']).toBe(16);
  });

  test('Export and Import keep the pin and the nights out', () => {
    const save: SaveData = { ...data, story: { ...newStory(), pin: 'whisper', outRow: 5 } };
    const back = importSave(exportText(save, []))!.save;
    expect(back.story!.pin).toBe('whisper');
    expect(back.story!.outRow).toBe(5);
    expect(back).toEqual(save);
  });
});

describe('the endings book in storage, Export and Import (spec 10.2)', () => {
  test('ENDINGS_KEY keeps the shiftwall prefix, at v2 for the beta\'s endings by id (beta stage 01)', () => {
    expect(ENDINGS_KEY).toBe('shiftwall.endings.v2');
  });

  test('loadBook reads nothing stored as an empty book: no storage, throwing storage, bad JSON', () => {
    expect(loadBook(null)).toEqual({});
    expect(loadBook(boomKv())).toEqual({});
    const kv = mem();
    kv.setItem(ENDINGS_KEY, '{not json');
    expect(loadBook(kv)).toEqual({});
  });

  test("the alpha's numbered book under the v1 key is never read and never touched: the beta's book starts empty under v2 (beta stage 01)", () => {
    const kv = mem();
    const alpha = JSON.stringify({ 10: { firstDay: 3, times: 2 }, 2: { firstDay: 40, times: 1 }, freed: ['you'] });
    kv.setItem('shiftwall.endings.v1', alpha);
    expect(loadBook(kv)).toEqual({});
    expect(saveBook(kv, { crash: { firstDay: 3, times: 1 } })).toBe(true);
    expect(kv.getItem('shiftwall.endings.v1')).toBe(alpha);
    expect(loadBook(kv)).toEqual({ crash: { firstDay: 3, times: 1 } });
    // A numbered book in an old Export reads as empty too.
    expect(readBook(JSON.parse(alpha))).toEqual({ freed: ['you'] });
  });

  test('saveBook merges with what is already stored (Review Focus 4)', () => {
    const kv = mem();
    kv.setItem(ENDINGS_KEY, JSON.stringify({ crash: { firstDay: 3, times: 1 } }));
    expect(saveBook(kv, { idle: { firstDay: 5, times: 1 } })).toBe(true);
    expect(loadBook(kv)).toEqual({ crash: { firstDay: 3, times: 1 }, idle: { firstDay: 5, times: 1 } });
  });

  test('saveBook answers false and never throws when the write is refused', () => {
    const refusing: KV = { ...mem(), setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } };
    expect(saveBook(refusing, { crash: { firstDay: 3, times: 1 } })).toBe(false);
    expect(saveBook(boomKv(), { crash: { firstDay: 3, times: 1 } })).toBe(false);
    expect(saveBook(null, { crash: { firstDay: 3, times: 1 } })).toBe(false);
  });

  test('the book is kept apart from the slots', () => {
    const kv = mem();
    expect(saveBook(kv, { crash: { firstDay: 3, times: 1 } })).toBe(true);
    expect(keysOf(kv)).toEqual([ENDINGS_KEY]); // saveBook writes only its own key
    const before = kv.getItem(ENDINGS_KEY);
    saveSlot(kv, 3, data, [[1, 1]]);
    clearSlot(kv, 3);
    expect(kv.getItem(ENDINGS_KEY)).toBe(before);
    expect(keysOf(kv)).toEqual([ENDINGS_KEY]);
  });

  test('Export carries the book when given one, and has no book key otherwise', () => {
    const book = { crash: { firstDay: 3, times: 1 } };
    expect(JSON.parse(exportText(data, [], book))).toMatchObject({ book });
    expect('book' in JSON.parse(exportText(data, []))).toBe(false);
  });

  test('NG-2: Export and Import carry a movie still owed, and storage keeps it under the same key', () => {
    const book = { white: { firstDay: 9, times: 1, movieOwed: true as const }, crash: { firstDay: 3, times: 2 } };
    expect(JSON.parse(exportText(data, [], book)).book).toEqual(book);
    expect(importSave(exportText(data, [], book))?.book).toEqual(book);
    const kv = mem();
    expect(saveBook(kv, book)).toBe(true);
    expect(loadBook(kv)).toEqual(book);
    expect(JSON.parse(kv.getItem('shiftwall.endings.v2')!)).toEqual(book);
    // A book stored before the flag reads as it always did: nothing owed.
    kv.setItem('shiftwall.endings.v2', JSON.stringify({ white: { firstDay: 9, times: 1 } }));
    expect(loadBook(kv)).toEqual({ white: { firstDay: 9, times: 1 } });
  });

  test('Import: no book is null, a damaged book is empty, a good one reads as readBook reads it (Review Focus 3)', () => {
    const file = JSON.parse(exportText(data, [])) as Record<string, unknown>;
    expect(importSave(JSON.stringify(file))).toEqual({ save: data, marks: [], book: null, keep: null, heard: null });
    expect(importSave(JSON.stringify({ ...file, book: 'junk' }))).toEqual({ save: data, marks: [], book: {}, keep: null, heard: null });
    const raw = { crash: { firstDay: 3, times: 2 }, idle: { firstDay: 5 }, 21: { firstDay: 1, times: 1 }, end21: { firstDay: 1, times: 1 }, strike: { firstDay: 1002, times: 1 } };
    expect(importSave(JSON.stringify({ ...file, book: raw }))?.book).toEqual(readBook(raw));
    expect(importSave(JSON.stringify({ ...file, book: raw }))?.book).toEqual({ crash: { firstDay: 3, times: 2 }, idle: { firstDay: 5, times: 1 } });
  });

  test('exportSlot includes the book stored in the store', () => {
    const kv = mem();
    const book = { crash: { firstDay: 3, times: 1 }, idle: { firstDay: 5, times: 2 } };
    saveSlot(kv, 3, data, []);
    saveBook(kv, book);
    expect(JSON.parse(exportSlot(kv, 3)!).book).toEqual(book);
    expect(importSave(exportSlot(kv, 3)!)).toEqual({ save: data, marks: [], book, keep: KEPT, heard: null });
  });

  // Whose Husks were shot at the exit (`freed`, review SP-3) is kept in the same book, under the same key. It is
  // optional: a book from before it reads, merges and is written back exactly as it was.
  test('a stored book with no freed list reads and is written back as before; one with a list keeps it', () => {
    const kv = mem();
    const old = { crash: { firstDay: 3, times: 1 } };
    kv.setItem(ENDINGS_KEY, JSON.stringify(old));
    expect(loadBook(kv)).toEqual(old);
    expect('freed' in loadBook(kv)).toBe(false);
    expect(saveBook(kv, { idle: { firstDay: 5, times: 1 } })).toBe(true);
    // No freed key is written where nobody was freed.
    expect(JSON.parse(kv.getItem(ENDINGS_KEY)!)).toEqual({ idle: { firstDay: 5, times: 1 }, crash: { firstDay: 3, times: 1 } });
    expect(saveBook(kv, { freed: ['cass'] })).toBe(true);
    expect(saveBook(kv, { freed: ['you', 'cass'] })).toBe(true);
    expect(loadBook(kv)).toEqual({ idle: { firstDay: 5, times: 1 }, crash: { firstDay: 3, times: 1 }, freed: ['you', 'cass'] });
    // A later write without the list never drops it, and a list damaged by hand never refuses the book.
    expect(saveBook(kv, { all: { firstDay: 40, times: 1 } })).toBe(true);
    expect(loadBook(kv).freed).toEqual(['you', 'cass']);
    kv.setItem(ENDINGS_KEY, JSON.stringify({ ...old, freed: 'everyone' }));
    expect(loadBook(kv)).toEqual(old);
  });

  test('New Game keeps the freed: a slot cleared and started again leaves the book as it was', () => {
    const kv = mem();
    saveBook(kv, { all: { firstDay: 40, times: 1 }, freed: ['rook', 'hollis'] });
    const before = kv.getItem(ENDINGS_KEY);
    for (const slot of [1, 2, 3]) {
      clearSlot(kv, slot);
      saveSlot(kv, slot, data, []); // the New Game's own start save
    }
    expect(kv.getItem(ENDINGS_KEY)).toBe(before);
    expect(loadBook(kv)).toEqual({ all: { firstDay: 40, times: 1 }, freed: ['rook', 'hollis'] });
  });

  test('an Export from before the freed list imports cleanly and takes nothing away; a new Export carries the list', () => {
    const book = { crash: { firstDay: 3, times: 2 } };
    const file = JSON.parse(exportText(data, [], book)) as Record<string, unknown>;
    // The old file: its book has no list, and it reads as it always did.
    const old = importSave(JSON.stringify(file))!;
    expect(old).toEqual({ save: data, marks: [], book, keep: null, heard: null });
    // Merged into a browser's book that has a list (main's importFile: the session book's merge), the list is kept.
    expect(mergeBooks({ idle: { firstDay: 5, times: 1 }, freed: ['mara'] }, old.book!)).toEqual({
      idle: { firstDay: 5, times: 1 }, crash: { firstDay: 3, times: 2 }, freed: ['mara'],
    });
    // A new Export carries the list, and it reads back in Husk order.
    const kv = mem();
    saveSlot(kv, 3, data, []);
    saveBook(kv, { ...book, freed: ['wren', 'you'] });
    expect(JSON.parse(exportSlot(kv, 3)!).book).toEqual({ ...book, freed: ['you', 'wren'] });
    expect(importSave(exportSlot(kv, 3)!)).toEqual({ save: data, marks: [], book: { ...book, freed: ['you', 'wren'] }, keep: KEPT, heard: null });
    // A list damaged in the file never refuses the save: the names that can be read are kept.
    expect(importSave(JSON.stringify({ ...file, book: { ...book, freed: ['cass', 'nobody', 4] } }))).toEqual({
      save: data, marks: [], book: { ...book, freed: ['cass'] }, keep: null, heard: null,
    });
    expect(importSave(JSON.stringify({ ...file, book: { ...book, freed: 7 } }))?.book).toEqual(book);
  });
});

describe('what was heard in a game (story/heard)', () => {
  const heard = { v: 1 as const, starts: 2, keys: ['abc', 'x1'] };
  test('kept by slot, apart from the save; one slot never reads another; emptied with the slot', () => {
    const kv = mem();
    expect(loadHeard(kv, 1)).toBeNull();
    expect(saveHeard(kv, 1, heard)).toBe(true);
    expect(loadHeard(kv, 1)).toEqual(heard);
    expect(loadHeard(kv, 2)).toBeNull();
    saveSlot(kv, 1, data, []);
    deathSave(kv, 1, data, []);
    expect(loadHeard(kv, 1)).toEqual(heard); // a dawn and a catch leave it
    clearHeard(kv, 2);
    expect(loadHeard(kv, 1)).toEqual(heard);
    clearSlot(kv, 1);
    expect(loadHeard(kv, 1)).toBeNull();
    expect(saveHeard(kv, 9, heard)).toBe(false);
  });
  test('blocked storage never throws: nothing is kept', () => {
    const blocked: KV = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } };
    for (const kv of [null, blocked]) {
      expect(saveHeard(kv, 1, heard)).toBe(false);
      expect(loadHeard(kv, 1)).toBeNull();
      expect(() => clearHeard(kv, 1)).not.toThrow();
    }
  });
  test('it goes with an exported file; a damaged block never refuses the save', () => {
    const kv = mem();
    saveSlot(kv, 1, data, []);
    saveHeard(kv, 1, heard);
    const text = exportSlot(kv, 1)!;
    expect(importSave(text)?.heard).toEqual(heard);
    const file = JSON.parse(text) as Record<string, unknown>;
    expect(importSave(JSON.stringify({ ...file, heard: 'junk' }))).toMatchObject({ save: data, heard: null });
  });
});
