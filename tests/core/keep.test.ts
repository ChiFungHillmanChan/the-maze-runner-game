import { expect, test } from 'vitest';
import {
  KEEP_KEYS, NAMES_KEY, PLAYED_KEY, ROOM_KEY, TEST_KEY, beginTest, emptyRoom, learnName, loadKeep, loadNames, loadPlayed, loadRoom,
  loadTest, mergeKeep, mergeNames, mergeRooms, mergeTests, noteEnding, readKeep, readNames, readPlayed, readRoom, readTest, saveNames,
  savePlayed, savePlaced, saveRoom, saveTest, shelveKeepsake, testLabel, type Keep, everyoneCredits, keepEveryoneCredits,
} from '../../src/core/keep';
import { ENDINGS_KEY, clearSlot, exportSlot, exportText, importSave, saveSlot, slotKey, type KV } from '../../src/core/save';
import { startSave } from '../../src/game/runFlow';
import { MAX_TEST } from '../../src/story/book';
import { runCredits } from '../../src/story/runCredits';

// What survives a Reinstall besides the endings book (beta stage 01): the names book, the room, the test record and the
// last time played, each under its own key, read leniently, and carried by Export and Import.

const mem = (): KV & { all: Map<string, string> } => {
  const all = new Map<string, string>();
  return { all, getItem: (k) => all.get(k) ?? null, setItem: (k, v) => void all.set(k, v), removeItem: (k) => void all.delete(k) };
};
const refusing = (): KV => ({ getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); }, removeItem: () => {} });

test('the keys: one each, with the shiftwall prefix, apart from the book and the slots', () => {
  expect([...KEEP_KEYS]).toEqual(['shiftwall.names.v1', 'shiftwall.room.v1', 'shiftwall.test.v1', 'shiftwall.played.v1']);
  expect([NAMES_KEY, ROOM_KEY, TEST_KEY, PLAYED_KEY]).toEqual([...KEEP_KEYS]);
  for (const k of KEEP_KEYS) expect([ENDINGS_KEY, slotKey(1), slotKey(2), slotKey(3)]).not.toContain(k);
});

test('the names book: ids learned in order, each once; a damaged one keeps what reads', () => {
  expect(readNames(null)).toEqual({ learned: [] });
  expect(readNames({ learned: ['rook', 'Rook', 'mara', 3, 'rook', '', 'a'.repeat(40)] })).toEqual({ learned: ['rook', 'mara'] });
  const b = learnName(learnName(readNames(null), 'rook'), 'kit');
  expect(b).toEqual({ learned: ['rook', 'kit'] });
  expect(learnName(b, 'rook')).toBe(b);
  expect(learnName(b, 'Not An Id')).toBe(b);
  expect(mergeNames(b, { learned: ['kit', 'sol'] })).toEqual({ learned: ['rook', 'kit', 'sol'] });
});

test('the room: keepsakes of the twenty on the shelf, each once, in the order found; placed things that read', () => {
  expect(readRoom('junk')).toEqual(emptyRoom());
  const raw = {
    shelf: ['sunset', 'late', 'sunset', 'nope', 7, 'crash'],
    placed: [{ item: 'lamp', gx: 1, gz: -2, turn: 3 }, { item: 'chair', gx: 0.5, gz: 0 }, { item: 'rug', gx: 0, gz: 0 }, { item: 'x', gx: 999, gz: 0 }],
  };
  expect(readRoom(raw)).toEqual({ shelf: ['sunset', 'crash'], placed: [{ item: 'lamp', gx: 1, gz: -2, turn: 3 }, { item: 'rug', gx: 0, gz: 0, turn: 0 }] });
  const r = shelveKeepsake(emptyRoom(), 'idle');
  expect(r.shelf).toEqual(['idle']);
  expect(shelveKeepsake(r, 'idle')).toBe(r);
  const placed = [{ item: 'lamp', gx: 0, gz: 0, turn: 0 as const }];
  expect(mergeRooms({ shelf: ['idle'], placed }, { shelf: ['dc'], placed: [] })).toEqual({ shelf: ['idle', 'dc'], placed });
  expect(mergeRooms({ shelf: [], placed }, { shelf: [], placed: [{ item: 'rug', gx: 1, gz: 1, turn: 1 }] }).placed).toEqual([{ item: 'rug', gx: 1, gz: 1, turn: 1 }]);
});

test('the test record: a number that counts tests from 0, and the last ending; begun, it counts one up, to MAX_TEST', () => {
  expect(readTest(undefined)).toEqual({ n: 0, last: null });
  expect(readTest({ n: 4, last: 'ship' })).toEqual({ n: 4, last: 'ship' });
  expect(readTest({ n: 4.5, last: 'nope' })).toEqual({ n: 0, last: null });
  expect(readTest({ n: -1, last: 'late' })).toEqual({ n: 0, last: 'late' });
  expect(beginTest({ n: 0, last: null })).toEqual({ n: 1, last: null });
  expect(beginTest({ n: MAX_TEST, last: 'ship' })).toEqual({ n: MAX_TEST, last: 'ship' });
  expect(mergeTests({ n: 3, last: 'dc' }, { n: 5, last: 'ship' })).toEqual({ n: 5, last: 'ship' });
  expect(mergeTests({ n: 6, last: 'dc' }, { n: 5, last: 'ship' })).toEqual({ n: 6, last: 'dc' });
  expect([testLabel(1), testLabel(42), testLabel(1234)]).toEqual(['001', '042', '1234']);
});

test('the time played: a whole positive number of ms; stored, never moved back', () => {
  expect([readPlayed(null), readPlayed(-5), readPlayed(1.5), readPlayed('9'), readPlayed(1700000000000)]).toEqual([null, null, null, null, 1700000000000]);
  const kv = mem();
  expect(loadPlayed(kv)).toBeNull();
  expect(savePlayed(kv, 2000)).toBe(true);
  expect(savePlayed(kv, 1000)).toBe(true);
  expect(loadPlayed(kv)).toBe(2000);
  expect(savePlayed(kv, 3000.4)).toBe(true);
  expect(loadPlayed(kv)).toBe(3000);
});

test('stored: each key written alone, merged with what is there; storage refused or missing answers false and never throws', () => {
  const kv = mem();
  expect(saveNames(kv, { learned: ['rook'] })).toBe(true);
  expect(saveNames(kv, { learned: ['kit'] })).toBe(true); // another tab's name is kept
  expect(loadNames(kv)).toEqual({ learned: ['rook', 'kit'] });
  expect(saveRoom(kv, { shelf: ['dc'], placed: [] })).toBe(true);
  expect(saveRoom(kv, { shelf: ['idle'], placed: [] })).toBe(true);
  expect(loadRoom(kv).shelf).toEqual(['dc', 'idle']);
  expect(saveTest(kv, { n: 2, last: 'dc' })).toBe(true);
  expect(loadTest(kv)).toEqual({ n: 2, last: 'dc' });
  expect([...kv.all.keys()].sort()).toEqual([NAMES_KEY, ROOM_KEY, TEST_KEY].sort());
  for (const bad of [refusing(), null]) {
    expect([saveNames(bad, { learned: ['rook'] }), saveRoom(bad, emptyRoom()), saveTest(bad, { n: 1, last: null }), savePlayed(bad, 5)]).toEqual([false, false, false, false]);
    expect(loadKeep(bad)).toEqual(readKeep(null));
  }
  kv.all.set(ROOM_KEY, '{not json');
  expect(loadRoom(kv)).toEqual(emptyRoom());
});

test('a slot written or cleared touches none of them', () => {
  const kv = mem();
  saveNames(kv, { learned: ['rook'] });
  saveTest(kv, { n: 3, last: 'ship' });
  const before = new Map(kv.all);
  saveSlot(kv, 2, startSave(5), []);
  clearSlot(kv, 2);
  for (const k of KEEP_KEYS) expect(kv.all.get(k)).toBe(before.get(k));
});

test('noteEnding: the last ending is written; the first time one of the twenty is found its keepsake goes on the shelf, never the egg', () => {
  const kv = mem();
  saveTest(kv, { n: 4, last: null });
  expect(noteEnding(kv, 'sunset', true)).toBe(true);
  expect([loadTest(kv), loadRoom(kv).shelf]).toEqual([{ n: 4, last: 'sunset' }, ['sunset']]);
  expect(noteEnding(kv, 'crash', false)).toBe(true); // seen before: its keepsake is already there, or was taken off by hand
  expect([loadTest(kv).last, loadRoom(kv).shelf]).toEqual(['crash', ['sunset']]);
  expect(noteEnding(kv, 'late', true)).toBe(true);
  expect([loadTest(kv).last, loadRoom(kv).shelf]).toEqual(['late', ['sunset']]);
  expect(noteEnding(refusing(), 'dc', true)).toBe(false);
});

test('Export carries what is kept, and Import reads it leniently; an older file has none', () => {
  const kv = mem();
  saveSlot(kv, 1, startSave(5), []);
  saveNames(kv, { learned: ['rook'] });
  saveRoom(kv, { shelf: ['dc'], placed: [{ item: 'lamp', gx: 1, gz: 1, turn: 2 }] });
  saveTest(kv, { n: 7, last: 'dc' });
  savePlayed(kv, 1_700_000_000_000);
  const kept = loadKeep(kv);
  expect(kept).toEqual({ names: { learned: ['rook'] }, room: { shelf: ['dc'], placed: [{ item: 'lamp', gx: 1, gz: 1, turn: 2 }] }, test: { n: 7, last: 'dc' }, played: 1_700_000_000_000 });
  expect(importSave(exportSlot(kv, 1)!)?.keep).toEqual(kept);
  expect(importSave(exportText(startSave(5), []))?.keep).toBeNull();
  const file = JSON.parse(exportText(startSave(5), [])) as Record<string, unknown>;
  expect(importSave(JSON.stringify({ ...file, keep: 'junk' }))?.keep).toEqual(readKeep(null)); // a damaged keep never refuses the save
  expect(importSave(JSON.stringify({ ...file, keep: { test: { n: 2, last: 'ship' }, room: { shelf: ['ship', 'zzz'] } } }))?.keep).toEqual({
    ...readKeep(null), test: { n: 2, last: 'ship' }, room: { shelf: ['ship'], placed: [] },
  });
});

test("Import merges what a file kept into the browser's: names and keepsakes never lost, the higher test, the later time; the room's things stay where they are", () => {
  const kv = mem();
  saveNames(kv, { learned: ['kit'] });
  saveRoom(kv, { shelf: ['idle'], placed: [{ item: 'lamp', gx: 0, gz: 0, turn: 0 }] });
  saveTest(kv, { n: 9, last: 'idle' });
  savePlayed(kv, 5000);
  const file: Keep = {
    names: { learned: ['rook', 'kit'] }, room: { shelf: ['dc'], placed: [{ item: 'rug', gx: 2, gz: 2, turn: 1 }] }, test: { n: 4, last: 'dc' }, played: 9000,
  };
  expect(mergeKeep(kv, file)).toBe(true);
  expect(loadKeep(kv)).toEqual({
    names: { learned: ['kit', 'rook'] }, room: { shelf: ['idle', 'dc'], placed: [{ item: 'lamp', gx: 0, gz: 0, turn: 0 }] }, test: { n: 9, last: 'idle' }, played: 9000,
  });
  // Into an empty browser, the file's room comes in whole.
  const fresh = mem();
  expect(mergeKeep(fresh, file)).toBe(true);
  expect(loadKeep(fresh)).toEqual(file);
  expect(mergeKeep(refusing(), file)).toBe(false);
});

test('main.ts: a New Game begins a test, an ending updates the book, replay and keepsakes, Export and Import carry the rest, and the time played is kept', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
  expect(main).toContain('if (save === null && reload === null) saveTest(kv, beginTest(loadTest(kv)));');
  expect(main).toMatch(/onEnding: \(id, day\) => \{\s+const first = book\.record\(id, day, test\);\s+replay\.reached\(seed, id\);\s+noteEnding\(kv, id, first\);\s+return first;/);
  expect(main).toContain('exportText(save, game.ui.journal.marks, book.refresh(), loadKeep(kv), heard.toJSON())');
  // What was heard is the game's: emptied by a New Game, kept by a reload, counted on by a Back to Day 1 or a Reinstall.
  expect(main).toContain('if (reload === null) heard = heardIn(runSlot, save);');
  expect(main).toContain('if (save === null) clearHeard(kv, runSlot);');
  expect(main.match(/heard\.again\(\)/g)).toHaveLength(1);
  expect(main).toContain('if (got.keep) mergeKeep(kv, got.keep);');
  expect(main.match(/savePlayed\(kv, Date\.now\(\)\)/g)).toHaveLength(2); // a run's start, and the page put away mid-run
  const smoke = readFileSync(new URL('../../scripts/smoke.mjs', import.meta.url), 'utf8');
  for (const k of KEEP_KEYS) expect(smoke, k).toContain(`'${k}'`);
});

test("the Everyone keepsake's credits (§13, S12 all; beta 15a): kept on the room from the run as it ended, read back by everyoneCredits", () => {
  const save = startSave(7, undefined, 3);
  save.story!.name = 'Ada';
  const roll = runCredits(save, 'all')!;
  const kv = mem();
  expect(everyoneCredits(loadRoom(kv))).toBeNull();
  expect(keepEveryoneCredits(kv, roll)).toBe(true);
  expect(everyoneCredits(loadRoom(kv))).toEqual(roll);
  // The shelf and the placed things are kept beside them; a placing keeps them too.
  saveRoom(kv, shelveKeepsake(emptyRoom(), 'all'));
  savePlaced(kv, [{ item: 'all', gx: 1, gz: 2, turn: 0 }]);
  expect(loadRoom(kv).shelf).toEqual(['all']);
  expect(everyoneCredits(loadRoom(kv))).toEqual(roll);
  // A damaged store is no credits; an old room reads as none.
  expect(everyoneCredits(readRoom({ shelf: [], placed: [], credits: { title: 3 } }))).toBeNull();
  expect(readRoom({ shelf: [], placed: [] })).toEqual(emptyRoom());
});
