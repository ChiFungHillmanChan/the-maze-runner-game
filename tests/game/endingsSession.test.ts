import { describe, expect, test } from 'vitest';
import { ENDINGS_KEY, loadBook, saveBook, type KV } from '../../src/core/save';
import { sessionBook } from '../../src/game/endingsSession';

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
    expect(s.get()).toEqual({ 10: { firstDay: 3, times: 1 } });
    expect(s.record(10, 4)).toBe(false);
    expect(loadBook(kv)).toEqual({ 10: { firstDay: 3, times: 2 } });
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

  test('freed: whose Husk was shot at the exit is kept with the endings, each once, and written through (SP-3)', () => {
    const kv = mem();
    const s = sessionBook(kv);
    s.record(2, 40);
    s.freed('cass');
    s.freed('you');
    s.freed('cass');
    expect(s.get()).toEqual({ 2: { firstDay: 40, times: 1 }, freed: ['you', 'cass'] });
    expect(loadBook(kv)).toEqual(s.get());
    // An ending after it keeps them, and a New Game is the same page and the same book: a new session reads them back.
    s.record(4, 41);
    expect(sessionBook(kv).get()).toEqual({ 2: { firstDay: 40, times: 1 }, 4: { firstDay: 41, times: 1 }, freed: ['you', 'cass'] });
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

  test('an imported book with no freed list takes none away, and one with a list adds to it', () => {
    const kv = mem();
    const s = sessionBook(kv);
    s.freed('mara');
    s.merge({ 10: { firstDay: 3, times: 1 } }); // an older Export's book
    expect(s.get()).toEqual({ 10: { firstDay: 3, times: 1 }, freed: ['mara'] });
    s.merge({ freed: ['you', 'mara', 'hollis'] });
    expect(s.get().freed).toEqual(['you', 'mara', 'hollis']);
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
