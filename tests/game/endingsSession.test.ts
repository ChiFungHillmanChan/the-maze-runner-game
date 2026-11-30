import { describe, expect, test } from 'vitest';
import { ENDINGS_KEY, clearSlot, loadBook, loadSlot, saveBook, saveSlot, type KV } from '../../src/core/save';
import { followStorage, sessionBook } from '../../src/game/endingsSession';
import { startSave } from '../../src/game/runFlow';

/** A storage held in a map. */
function mem(): KV {
  const store = new Map<string, string>();
  return { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
}

describe('the session book (sessionBook)', () => {
  test('storage that refuses every write: the book lives on in memory, so the second time is not the first (Review Focus 1)', () => {
    const refusing: KV = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); }, removeItem: () => {} };
    const s = sessionBook(refusing);
    expect(s.record(10, 2)).toBe(true);
    expect(s.record(10, 3)).toBe(false);
    expect(s.get()).toEqual({ 10: { firstDay: 2, times: 2 } });
  });

  test('no storage at all works the same way', () => {
    const s = sessionBook(null);
    expect(s.record(10, 2)).toBe(true);
    expect(s.record(10, 3)).toBe(false);
  });

  test('it loads what is stored and writes each ending through', () => {
    const kv = mem();
    saveBook(kv, { 9: { firstDay: 5, times: 1 } });
    const s = sessionBook(kv);
    expect(s.get()).toEqual({ 9: { firstDay: 5, times: 1 } });
    expect(s.record(9, 8)).toBe(false);
    expect(s.record(10, 6)).toBe(true);
    expect(loadBook(kv)).toEqual({ 9: { firstDay: 5, times: 2 }, 10: { firstDay: 6, times: 1 } });
    expect(kv.getItem(ENDINGS_KEY)).not.toBeNull();
  });

  test('an ending another tab recorded since is not the first time here, and is kept (Review Focus 4)', () => {
    const kv = mem();
    const s = sessionBook(kv);
    saveBook(kv, { 10: { firstDay: 3, times: 1 } }); // the other tab
    expect(s.record(10, 4)).toBe(false); // a record reads storage first, whatever the book in memory held
    expect(s.get()).toEqual({ 10: { firstDay: 3, times: 2 } });
    expect(loadBook(kv)).toEqual({ 10: { firstDay: 3, times: 2 } });
  });

  test('get() is the book in memory and reads no storage, however often a run asks (GM-4); refresh() reads it, and takes in what another tab wrote', () => {
    const kv = mem();
    let reads = 0;
    const counted: KV = { ...kv, getItem: (k) => (reads++, kv.getItem(k)) };
    saveBook(kv, { 9: { firstDay: 5, times: 1 } });
    const s = sessionBook(counted);
    const loaded = reads;
    for (let i = 0; i < 120; i++) s.get(); // a second of play: twice a step
    expect(reads).toBe(loaded);
    expect(s.get()).toBe(s.get()); // the same book until it changes
    saveBook(kv, { 10: { firstDay: 3, times: 1 } }); // the other tab
    expect(s.get()).toEqual({ 9: { firstDay: 5, times: 1 } });
    expect(reads).toBe(loaded);
    expect(s.refresh()).toEqual({ 9: { firstDay: 5, times: 1 }, 10: { firstDay: 3, times: 1 } });
    expect(reads).toBe(loaded + 1);
    expect(s.get()).toEqual({ 9: { firstDay: 5, times: 1 }, 10: { firstDay: 3, times: 1 } });
    // What this page holds and storage lost (another tab cleared it) is never dropped by a refresh.
    kv.removeItem(ENDINGS_KEY);
    expect(s.refresh()).toEqual({ 9: { firstDay: 5, times: 1 }, 10: { firstDay: 3, times: 1 } });
  });

  test("the window's storage event keeps the book up with another tab (followStorage): the endings key, or a clear; no other key reads anything", () => {
    const kv = mem();
    let reads = 0;
    const s = sessionBook({ ...kv, getItem: (k) => (reads++, kv.getItem(k)) });
    const heard: ((e: { key: string | null }) => void)[] = [];
    followStorage(s, { addEventListener: (type: string, fn: (e: { key: string | null }) => void) => void (type === 'storage' && heard.push(fn)) });
    expect(heard).toHaveLength(1);
    saveBook(kv, { 13: { firstDay: 8, times: 1 } }); // the other tab reaches an ending
    const before = reads;
    heard[0]({ key: 'some.other.key' });
    expect([reads, s.get()]).toEqual([before, {}]);
    heard[0]({ key: ENDINGS_KEY });
    expect(s.get()).toEqual({ 13: { firstDay: 8, times: 1 } });
    saveBook(kv, { 2: { firstDay: 44, times: 1 } });
    heard[0]({ key: null }); // storage.clear() elsewhere tells no key
    expect(s.get()).toEqual({ 2: { firstDay: 44, times: 1 }, 13: { firstDay: 8, times: 1 } });
  });

  test('the book survives a New Game (spec 10.2): a slot cleared and a start save written leave it as it was, in memory and in storage', () => {
    const kv = mem();
    const s = sessionBook(kv);
    s.record(20, 44); // a final ending: the slot is cleared, and the next play is a New Game
    clearSlot(kv, 1);
    expect(saveSlot(kv, 1, startSave(7), [])).toBe(true);
    expect(loadSlot(kv, 1)?.cycle).toBe(0);
    expect(s.get()).toEqual({ 20: { firstDay: 44, times: 1 } });
    expect(s.refresh()).toEqual({ 20: { firstDay: 44, times: 1 } });
    expect(loadBook(kv)).toEqual({ 20: { firstDay: 44, times: 1 } });
    expect(sessionBook(kv).get()).toEqual({ 20: { firstDay: 44, times: 1 } }); // and the next page load
  });

  test('merge never removes an ending, and writes the merged book through', () => {
    const kv = mem();
    const s = sessionBook(kv);
    s.record(10, 3);
    s.merge({});
    expect(s.get()).toEqual({ 10: { firstDay: 3, times: 1 } });
    s.merge({ 9: { firstDay: 5, times: 1 }, 10: { firstDay: 7, times: 4 } });
    expect(s.get()).toEqual({ 9: { firstDay: 5, times: 1 }, 10: { firstDay: 3, times: 4 } });
    expect(loadBook(kv)).toEqual(s.get());
  });

  test('merge with storage refusing every write still keeps the merged book in memory', () => {
    const refusing: KV = { getItem: () => null, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
    const s = sessionBook(refusing);
    s.record(10, 2);
    s.merge({ 9: { firstDay: 5, times: 1 } });
    expect(s.get()).toEqual({ 9: { firstDay: 5, times: 1 }, 10: { firstDay: 2, times: 1 } });
  });
});
