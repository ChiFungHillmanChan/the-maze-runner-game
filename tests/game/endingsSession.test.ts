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
    expect(s.record('crash', 2)).toBe(true);
    expect(s.record('crash', 3)).toBe(false);
    expect(s.get()).toEqual({ crash: { firstDay: 2, times: 2, movieOwed: true } }); // no movie has ended (NG-2)
  });

  test('no storage at all works the same way', () => {
    const s = sessionBook(null);
    expect(s.record('crash', 2)).toBe(true);
    expect(s.record('crash', 3)).toBe(false);
  });

  test('it loads what is stored and writes each ending through', () => {
    const kv = mem();
    saveBook(kv, { idle: { firstDay: 5, times: 1 } });
    const s = sessionBook(kv);
    expect(s.get()).toEqual({ idle: { firstDay: 5, times: 1 } });
    expect(s.record('idle', 8)).toBe(false);
    expect(s.record('crash', 6)).toBe(true);
    expect(loadBook(kv)).toEqual({ idle: { firstDay: 5, times: 2 }, crash: { firstDay: 6, times: 1, movieOwed: true } });
    expect(kv.getItem(ENDINGS_KEY)).not.toBeNull();
  });

  test("NG-2: an ending is in the book when reached and owes its movie until movieSeen, written through; a tab closed in the movie still owes it to the next session, and one that saw it does not", () => {
    const kv = mem();
    saveBook(kv, { idle: { firstDay: 5, times: 3 } }); // an old book: no flag, and no movie owed
    const s = sessionBook(kv);
    expect(s.record('white', 9)).toBe(true);
    expect(loadBook(kv).white).toEqual({ firstDay: 9, times: 1, movieOwed: true });
    // The tab is closed in the movie. The next session: reached again, it is not the first time, and still owed.
    const next = sessionBook(kv);
    expect(next.get().white).toEqual({ firstDay: 9, times: 1, movieOwed: true });
    expect(next.record('white', 11)).toBe(false);
    expect(loadBook(kv).white).toEqual({ firstDay: 9, times: 2, movieOwed: true });
    next.movieSeen('white');
    expect(next.get().white).toEqual({ firstDay: 9, times: 2 });
    expect(loadBook(kv).white).toEqual({ firstDay: 9, times: 2 }); // through to storage, over the owed one stored
    expect(next.record('white', 12)).toBe(false);
    // The old entry never owed one, and telling it seen writes nothing new.
    next.movieSeen('idle');
    expect(loadBook(kv).idle).toEqual({ firstDay: 5, times: 3 });
    // Another tab's stale memory still says owed: the storage it merges with says seen, and seen wins.
    expect(s.get().white).toEqual({ firstDay: 9, times: 1, movieOwed: true });
    expect(s.refresh().white).toEqual({ firstDay: 9, times: 3 });
    // With storage blocked it lives in memory as the rest does.
    const blocked = sessionBook(null);
    blocked.record('strike', 2);
    expect(blocked.get().strike).toEqual({ firstDay: 2, times: 1, movieOwed: true });
    blocked.movieSeen('strike');
    expect(blocked.get().strike).toEqual({ firstDay: 2, times: 1 });
  });

  test('an ending another tab recorded since is not the first time here, and is kept (Review Focus 4)', () => {
    const kv = mem();
    const s = sessionBook(kv);
    saveBook(kv, { crash: { firstDay: 3, times: 1 } }); // the other tab
    expect(s.record('crash', 4)).toBe(false); // a record reads storage first, whatever the book in memory held
    expect(s.get()).toEqual({ crash: { firstDay: 3, times: 2 } });
    expect(loadBook(kv)).toEqual({ crash: { firstDay: 3, times: 2 } });
  });

  test('get() is the book in memory and reads no storage, however often a run asks (GM-4); refresh() reads it, and takes in what another tab wrote', () => {
    const kv = mem();
    let reads = 0;
    const counted: KV = { ...kv, getItem: (k) => (reads++, kv.getItem(k)) };
    saveBook(kv, { idle: { firstDay: 5, times: 1 } });
    const s = sessionBook(counted);
    const loaded = reads;
    for (let i = 0; i < 120; i++) s.get(); // a second of play: twice a step
    expect(reads).toBe(loaded);
    expect(s.get()).toBe(s.get()); // the same book until it changes
    saveBook(kv, { crash: { firstDay: 3, times: 1 } }); // the other tab
    expect(s.get()).toEqual({ idle: { firstDay: 5, times: 1 } });
    expect(reads).toBe(loaded);
    expect(s.refresh()).toEqual({ idle: { firstDay: 5, times: 1 }, crash: { firstDay: 3, times: 1 } });
    expect(reads).toBe(loaded + 1);
    expect(s.get()).toEqual({ idle: { firstDay: 5, times: 1 }, crash: { firstDay: 3, times: 1 } });
    // What this page holds and storage lost (another tab cleared it) is never dropped by a refresh.
    kv.removeItem(ENDINGS_KEY);
    expect(s.refresh()).toEqual({ idle: { firstDay: 5, times: 1 }, crash: { firstDay: 3, times: 1 } });
  });

  test("the window's storage event keeps the book up with another tab (followStorage): the endings key, or a clear; no other key reads anything", () => {
    const kv = mem();
    let reads = 0;
    const s = sessionBook({ ...kv, getItem: (k) => (reads++, kv.getItem(k)) });
    const heard: ((e: { key: string | null }) => void)[] = [];
    followStorage(s, { addEventListener: (type: string, fn: (e: { key: string | null }) => void) => void (type === 'storage' && heard.push(fn)) });
    expect(heard).toHaveLength(1);
    saveBook(kv, { strike: { firstDay: 8, times: 1 } }); // the other tab reaches an ending
    const before = reads;
    heard[0]({ key: 'some.other.key' });
    expect([reads, s.get()]).toEqual([before, {}]);
    heard[0]({ key: ENDINGS_KEY });
    expect(s.get()).toEqual({ strike: { firstDay: 8, times: 1 } });
    saveBook(kv, { all: { firstDay: 44, times: 1 } });
    heard[0]({ key: null }); // storage.clear() elsewhere tells no key
    expect(s.get()).toEqual({ all: { firstDay: 44, times: 1 }, strike: { firstDay: 8, times: 1 } });
  });

  test('the book survives a New Game (spec 10.2): a slot cleared and a start save written leave it as it was, in memory and in storage', () => {
    const kv = mem();
    const s = sessionBook(kv);
    s.record('white', 44); // a final ending: the slot is cleared, and the next play is a New Game
    clearSlot(kv, 1);
    expect(saveSlot(kv, 1, startSave(7), [])).toBe(true);
    expect(loadSlot(kv, 1)?.cycle).toBe(0);
    expect(s.get()).toEqual({ white: { firstDay: 44, times: 1, movieOwed: true } });
    expect(s.refresh()).toEqual({ white: { firstDay: 44, times: 1, movieOwed: true } });
    expect(loadBook(kv)).toEqual({ white: { firstDay: 44, times: 1, movieOwed: true } });
    expect(sessionBook(kv).get()).toEqual({ white: { firstDay: 44, times: 1, movieOwed: true } }); // and the next page load
  });

  test('merge never removes an ending, and writes the merged book through', () => {
    const kv = mem();
    const s = sessionBook(kv);
    s.record('crash', 3);
    s.merge({});
    expect(s.get()).toEqual({ crash: { firstDay: 3, times: 1, movieOwed: true } });
    s.merge({ idle: { firstDay: 5, times: 1 }, crash: { firstDay: 7, times: 4 } });
    expect(s.get()).toEqual({ idle: { firstDay: 5, times: 1 }, crash: { firstDay: 3, times: 4 } });
    expect(loadBook(kv)).toEqual(s.get());
  });

  test('freed: whose Husk was shot at the exit is kept with the endings, each once, and written through (SP-3)', () => {
    const kv = mem();
    const s = sessionBook(kv);
    s.record('all', 40);
    s.freed('cass');
    s.freed('you');
    s.freed('cass');
    expect(s.get()).toEqual({ all: { firstDay: 40, times: 1, movieOwed: true }, freed: ['you', 'cass'] });
    expect(loadBook(kv)).toEqual(s.get());
    // An ending after it keeps them, and a New Game is the same page and the same book: a new session reads them back.
    s.record('coop', 41);
    expect(sessionBook(kv).get()).toEqual({
      all: { firstDay: 40, times: 1, movieOwed: true }, coop: { firstDay: 41, times: 1, movieOwed: true }, freed: ['you', 'cass'],
    });
  });

  test('freed with storage refusing every write lives on in memory, and what another tab freed is kept too', () => {
    const refusing: KV = { getItem: () => null, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
    const blocked = sessionBook(refusing);
    blocked.freed('rook');
    expect(blocked.get()).toEqual({ freed: ['rook'] });
    const kv = mem();
    const s = sessionBook(kv);
    s.freed('wren');
    saveBook(kv, { freed: ['mara'] }); // the other tab
    s.freed('tove');
    expect(s.get().freed).toEqual(['mara', 'wren', 'tove']);
    expect(loadBook(kv).freed).toEqual(['mara', 'wren', 'tove']);
  });

  test("the freed are in memory as the endings are (GM-4): get() reads no storage for them, and another tab's come in with refresh and the storage event", () => {
    const kv = mem();
    let reads = 0;
    const s = sessionBook({ ...kv, getItem: (k) => (reads++, kv.getItem(k)) });
    s.freed('cass');
    const after = reads;
    for (let i = 0; i < 120; i++) s.get(); // a second of play
    expect(reads).toBe(after);
    expect(s.get().freed).toEqual(['cass']);
    saveBook(kv, { freed: ['rook'] }); // the other tab
    expect(s.get().freed).toEqual(['cass']);
    expect(s.refresh().freed).toEqual(['rook', 'cass']);
    const heard: ((e: { key: string | null }) => void)[] = [];
    followStorage(s, { addEventListener: (type: string, fn: (e: { key: string | null }) => void) => void (type === 'storage' && heard.push(fn)) });
    saveBook(kv, { freed: ['you'] });
    heard[0]({ key: ENDINGS_KEY });
    expect(s.get().freed).toEqual(['you', 'rook', 'cass']);
    // A New Game: the slot cleared and started again, and the freed are as they were, in memory and in storage.
    clearSlot(kv, 1);
    expect(saveSlot(kv, 1, startSave(7), [])).toBe(true);
    expect(s.refresh().freed).toEqual(['you', 'rook', 'cass']);
    expect(sessionBook(kv).get().freed).toEqual(['you', 'rook', 'cass']);
  });

  test('an imported book with no freed list takes none away, and one with a list adds to it', () => {
    const kv = mem();
    const s = sessionBook(kv);
    s.freed('mara');
    s.merge({ crash: { firstDay: 3, times: 1 } }); // an older Export's book
    expect(s.get()).toEqual({ crash: { firstDay: 3, times: 1 }, freed: ['mara'] }); // an old book's ending has had its movie (NG-2)
    s.merge({ freed: ['you', 'mara', 'hollis'] });
    expect(s.get().freed).toEqual(['you', 'mara', 'hollis']);
    expect(loadBook(kv)).toEqual(s.get());
  });

  test('merge with storage refusing every write still keeps the merged book in memory', () => {
    const refusing: KV = { getItem: () => null, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
    const s = sessionBook(refusing);
    s.record('crash', 2);
    s.merge({ idle: { firstDay: 5, times: 1 } });
    expect(s.get()).toEqual({ idle: { firstDay: 5, times: 1 }, crash: { firstDay: 2, times: 1, movieOwed: true } });
  });
});
