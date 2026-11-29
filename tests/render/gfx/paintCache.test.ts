import { afterEach, expect, test, vi } from 'vitest';
import {
  CACHE_OPEN_MS, CachedPainter, TEXTURE_DB, TEXTURE_STORE, cacheKey, openPaintCache, type PaintCache, type Painted,
} from '../../../src/render/gfx/paintCache';
import { PAINT_NAMES, PAINT_SIZE, PAINT_VERSION, paintAll, type PaintKey } from '../../../src/render/gfx/painters';
import { PINNED, fnv } from '../texturePins';
import { fakeIdb } from './fakeIdb';

afterEach(() => {
  vi.useRealTimers();
});

/** This version's key suffix, and an older one's: the records' keys are pinned in these terms, never a number. */
const V = `@v${PAINT_VERSION}`, OLD = `@v${PAINT_VERSION - 1}`;

test('the database, the store and the key, as the plan names them', () => {
  expect(TEXTURE_DB).toBe('shiftwall-textures');
  expect(TEXTURE_STORE).toBe('painted');
  expect(CACHE_OPEN_MS).toBe(1500);
  expect(cacheKey('stone')).toBe(`stone@512x512${V}`);
  expect(cacheKey('vine')).toBe(`vine@256x512${V}`);
  expect(cacheKey('groove')).toBe(`groove@128x128${V}`);
});

test('a texture put in the cache is read back, the same bytes, by this load and the next', async () => {
  const { idb, store, log } = fakeIdb();
  const cache = await openPaintCache(idb);
  expect(cache).not.toBeNull();
  expect(log).toMatchObject({ opens: 1, upgrades: 1, names: [TEXTURE_DB] });
  expect(await cache!.get('grass')).toBeNull();
  await cache!.put('grass', paintAll('grass'));
  expect([...store.keys()]).toEqual([`grass@256x256${V}`]);
  expect(fnv((await cache!.get('grass'))!)).toBe(PINNED.grass);
  // The next load: the store is there already.
  const next = await openPaintCache(idb);
  expect(log.upgrades).toBe(1);
  const bytes = (await next!.get('grass'))!;
  expect(fnv(bytes)).toBe(PINNED.grass);
  expect(bytes.byteLength).toBe(bytes.buffer.byteLength);
});

test('a view into a larger buffer is stored as its own bytes only', async () => {
  const { idb } = fakeIdb();
  const cache = (await openPaintCache(idb))!;
  const groove = paintAll('groove');
  const wide = new Uint8Array(groove.length + 64);
  wide.set(groove, 32);
  await cache.put('groove', wide.subarray(32, 32 + groove.length));
  expect(fnv((await cache.get('groove'))!)).toBe(PINNED.groove);
});

test('Review Focus 4: no IndexedDB, an open that throws, and an open that never answers all give null', async () => {
  const throwing = { open: () => { throw new DOMException('The operation is insecure.', 'SecurityError'); } } as unknown as IDBFactory;
  const hanging = { open: () => ({}) } as unknown as IDBFactory;
  expect(await openPaintCache(undefined)).toBeNull();
  expect(await openPaintCache(throwing)).toBeNull();
  vi.useFakeTimers();
  let answer: unknown = 'not yet';
  void openPaintCache(hanging).then((c) => (answer = c));
  await vi.advanceTimersByTimeAsync(CACHE_OPEN_MS - 1);
  expect(answer).toBe('not yet');
  await vi.advanceTimersByTimeAsync(1);
  expect(answer).toBeNull();
});

test('an open that fails, or is blocked, gives null; one that answers too late is closed again', async () => {
  const answering = (event: 'onerror' | 'onblocked') => ({
    open: () => {
      const req: Record<string, (() => void) | null> = {};
      void Promise.resolve().then(() => req[event]?.());
      return req;
    },
  }) as unknown as IDBFactory;
  expect(await openPaintCache(answering('onerror'))).toBeNull();
  expect(await openPaintCache(answering('onblocked'))).toBeNull();

  vi.useFakeTimers();
  let req: { onsuccess?: () => void; result: { close(): void } } | null = null;
  let closes = 0;
  const slow = { open: () => (req = { result: { close: () => void closes++ } }) } as unknown as IDBFactory;
  let answer: unknown = 'not yet';
  void openPaintCache(slow).then((c) => (answer = c));
  await vi.advanceTimersByTimeAsync(CACHE_OPEN_MS);
  expect(answer).toBeNull();
  req!.onsuccess!(); // the answer comes after all
  expect(closes).toBe(1); // and its connection is not left open
});

test('Review Focus 4: a record of the wrong length, or from an older version, reads as none', async () => {
  const old = paintAll('paper').buffer;
  const { idb, store } = fakeIdb({
    [`stone@512x512${V}`]: new ArrayBuffer(16), // the wrong length
    [`floor@512x512${V}`]: 'not bytes', // the wrong kind
    [`paper@256x256${OLD}`]: old, // an older version's
    [`paper@128x128${OLD}`]: new ArrayBuffer(128 * 128 * 4),
    [`grass@256x256${V}`]: paintAll('grass').buffer, // this version's: kept
  });
  const cache = (await openPaintCache(idb))!;
  expect(await cache.get('stone')).toBeNull();
  expect(await cache.get('floor')).toBeNull();
  expect(await cache.get('paper')).toBeNull();
  // The old version's records are gone after open; this version's stay, whatever they hold.
  expect([...store.keys()].sort()).toEqual([`floor@512x512${V}`, `grass@256x256${V}`, `stone@512x512${V}`]);
  expect(fnv((await cache.get('grass'))!)).toBe(PINNED.grass);
  // A record put again replaces the bad one.
  await cache.put('stone', paintAll('stone'));
  expect(fnv((await cache.get('stone'))!)).toBe(PINNED.stone);
});

test('a put that the quota refuses is swallowed', async () => {
  const { idb, store } = fakeIdb({}, { refusePuts: true });
  const cache = (await openPaintCache(idb))!;
  await expect(cache.put('groove', paintAll('groove'))).resolves.toBeUndefined();
  expect(store.size).toBe(0);
  expect(await cache.get('groove')).toBeNull();
});

test('a connection that has closed under the cache reads as none and puts nothing, without throwing', async () => {
  const { idb, db } = fakeIdb();
  const cache = (await openPaintCache(idb))!;
  db.close();
  await expect(cache.put('groove', paintAll('groove'))).resolves.toBeUndefined();
  expect(await cache.get('groove')).toBeNull();
});

test('a read that never answers reads as none after CACHE_OPEN_MS', async () => {
  const { idb } = fakeIdb({ [`groove@128x128${V}`]: paintAll('groove').buffer }, { hangReads: true });
  const cache = (await openPaintCache(idb))!;
  vi.useFakeTimers();
  let answer: unknown = 'not yet';
  void cache.get('groove').then((d) => (answer = d));
  await vi.advanceTimersByTimeAsync(CACHE_OPEN_MS);
  expect(answer).toBeNull();
});

test('after one read has timed out, the cache is gone: the next reads give none at once, and puts store nothing', async () => {
  const { idb, store } = fakeIdb({ [`groove@128x128${V}`]: paintAll('groove').buffer }, { hangReads: true });
  const cache = (await openPaintCache(idb))!;
  vi.useFakeTimers();
  // As prepare() would: a read, then the put of what was painted instead, for each of the seven in turn.
  let finished = false;
  void (async () => {
    for (const name of PAINT_NAMES) {
      expect(await cache.get(name)).toBeNull();
      await cache.put(name, paintAll(name));
    }
    finished = true;
  })();
  await vi.advanceTimersByTimeAsync(CACHE_OPEN_MS);
  expect(finished).toBe(true); // one wait of CACHE_OPEN_MS in all, not one a texture (about 10.5 s of stand-ins)
  expect([...store.keys()]).toEqual([`groove@128x128${V}`]); // nothing put after it went
  expect(vi.getTimerCount()).toBe(0);
});

test('cache keys: a legacy name as before; a set by its side, then its whole shape', () => {
  expect(cacheKey('stone')).toBe(`stone@${PAINT_SIZE.stone.w}x${PAINT_SIZE.stone.h}@v${PAINT_VERSION}`);
  expect(cacheKey('check@64')).toBe(`check@64@64x64x3@v${PAINT_VERSION}`);
  expect(cacheKey('check@32')).toBe(`check@32@32x32x3@v${PAINT_VERSION}`);
});

test("a set is kept whole, its maps back to back; a record of one map's length, or an older version's, reads as none", async () => {
  const { idb, store } = fakeIdb({
    [`check@32@32x32x3${V}`]: new ArrayBuffer(32 * 32 * 4), // one map of three
    [`check@64@64x64x3${OLD}`]: paintAll('check@64').buffer,
  });
  const cache = (await openPaintCache(idb))!;
  expect(await cache.get('check@32')).toBeNull();
  expect(await cache.get('check@64')).toBeNull();
  expect([...store.keys()]).toEqual([`check@32@32x32x3${V}`]);
  const check = paintAll('check@64');
  await cache.put('check@64', check);
  expect(store.has(`check@64@64x64x3${V}`)).toBe(true);
  const back = (await cache.get('check@64'))!;
  expect(back.length).toBe(64 * 64 * 4 * 3);
  expect(fnv(back)).toBe(fnv(check));
  // A key no painter knows is no record, and is not stored: nothing throws.
  expect(await cache.get('nosuch@64')).toBeNull();
  await expect(cache.put('nosuch@64', check)).resolves.toBeUndefined();
  expect(store.size).toBe(2);
});

test('a key no painter knows opens no transaction: its record key is worked out first', async () => {
  const { idb, db } = fakeIdb();
  const cache = (await openPaintCache(idb))!;
  const opened = vi.spyOn(db, 'transaction');
  await expect(cache.put('nosuch@64', new Uint8Array(4))).resolves.toBeUndefined();
  expect(await cache.get('nosuch@64')).toBeNull();
  expect(opened).not.toHaveBeenCalled();
  await cache.put('groove', paintAll('groove'));
  expect(fnv((await cache.get('groove'))!)).toBe(PINNED.groove);
  expect(opened).toHaveBeenCalledTimes(2);
});

// The paint worker's own cache (CachedPainter, run in paintWorker.ts): the page's thread never clones a texture to or
// from IndexedDB, so every read and write of one is here.

/** A painter that notes each key it paints, in `ops` beside the store's own (the fake's log), and paints it. */
function notingPainter(ops: string[]) {
  const painted: PaintKey[] = [];
  const paint = (key: PaintKey) => {
    ops.push(`paint ${key}`);
    painted.push(key);
    return paintAll(key);
  };
  return { paint, painted };
}

/** Lets every promise of the moment run (the fake's answers, a microtask each). */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

test('the worker looks a key up before it paints it and puts it after; the next start reads it, and paints nothing', async () => {
  const { idb, store, log } = fakeIdb();
  const { paint, painted } = notingPainter(log.ops);
  const record = cacheKey('check@64');
  const first = new CachedPainter(openPaintCache(idb), paint);
  const got = (await first.get('check@64'))!;
  expect(got.cached).toBe(false);
  expect(fnv(got.data)).toBe(fnv(paintAll('check@64')));
  await first.close();
  expect(log.ops).toEqual(['getAllKeys', `get ${record}`, 'paint check@64', `put ${record}`]); // read, paint, write
  expect(fnv(new Uint8Array(store.get(record) as ArrayBuffer))).toBe(fnv(paintAll('check@64')));
  // The next start: another worker opens the cache, reads the set, and paints nothing.
  const next = new CachedPainter(openPaintCache(idb), paint);
  const hit = (await next.get('check@64'))!;
  expect(hit.cached).toBe(true);
  expect(fnv(hit.data)).toBe(fnv(paintAll('check@64')));
  expect(hit.data.byteLength).toBe(hit.data.buffer.byteLength); // its own buffer: whole, to transfer
  expect(painted).toEqual(['check@64']);
  expect(log.ops.slice(4)).toEqual(['getAllKeys', `get ${record}`]); // no paint, no put
  await next.close();
});

test("the answer does not wait on the write: the cache is written a task later, from a copy, so the bytes are the caller's to hand over at once", async () => {
  const { idb, store, log } = fakeIdb();
  const painter = new CachedPainter(openPaintCache(idb), paintAll);
  const got = (await painter.get('groove'))!;
  expect(log.ops).toEqual(['getAllKeys', `get ${cacheKey('groove')}`]); // answered: nothing put yet
  structuredClone(got.data.buffer, { transfer: [got.data.buffer] }); // transferred to the page: gone from the worker
  expect(got.data.byteLength).toBe(0);
  await painter.close(); // the write still comes, and close waits for it
  expect(log.ops.at(-1)).toBe(`put ${cacheKey('groove')}`);
  expect(fnv(new Uint8Array(store.get(cacheKey('groove')) as ArrayBuffer))).toBe(PINNED.groove);
});

test('a key the cache holds whole is read, never painted; a record of the wrong length is painted, and put over', async () => {
  const { idb, store, log } = fakeIdb({
    [cacheKey('grass')]: paintAll('grass').buffer,
    [cacheKey('stone')]: new ArrayBuffer(16),
  });
  const { paint, painted } = notingPainter(log.ops);
  const painter = new CachedPainter(openPaintCache(idb), paint);
  const grass = (await painter.get('grass'))!;
  expect(grass.cached).toBe(true);
  expect(fnv(grass.data)).toBe(PINNED.grass);
  const stone = (await painter.get('stone'))!;
  expect(stone.cached).toBe(false);
  expect(fnv(stone.data)).toBe(PINNED.stone);
  expect(painted).toEqual(['stone']);
  await painter.close();
  expect(fnv(new Uint8Array(store.get(cacheKey('stone')) as ArrayBuffer))).toBe(PINNED.stone);
});

test('a failed open falls back to painting: no IndexedDB, an open that throws, fails, is blocked, or never answers; nothing throws', async () => {
  const throwing = { open: () => { throw new DOMException('The operation is insecure.', 'SecurityError'); } } as unknown as IDBFactory;
  const answering = (event: 'onerror' | 'onblocked') => ({
    open: () => {
      const req: Record<string, (() => void) | null> = {};
      void Promise.resolve().then(() => req[event]?.());
      return req;
    },
  }) as unknown as IDBFactory;
  for (const [what, idb] of [['none', undefined], ['throws', throwing], ['fails', answering('onerror')], ['blocked', answering('onblocked')]] as const) {
    const painter = new CachedPainter(openPaintCache(idb), paintAll);
    const got = (await painter.get('groove'))!;
    expect(got.cached, what).toBe(false);
    expect(fnv(got.data), what).toBe(PINNED.groove);
    await expect(painter.close(), what).resolves.toBeUndefined();
  }
  // A cache whose reads and writes reject is passed by the same way.
  const failing: PaintCache = { get: () => Promise.reject(new Error('gone')), put: () => Promise.reject(new Error('gone')) };
  const passed = new CachedPainter(Promise.resolve(failing), paintAll);
  expect(fnv((await passed.get('groove'))!.data)).toBe(PINNED.groove);
  await expect(passed.close()).resolves.toBeUndefined();
  // An open that never answers: painted once CACHE_OPEN_MS has gone, and not before.
  vi.useFakeTimers();
  const hanging = { open: () => ({}) } as unknown as IDBFactory;
  const slow = new CachedPainter(openPaintCache(hanging), paintAll);
  let answer: Painted | null | 'not yet' = 'not yet';
  void slow.get('groove').then((p) => (answer = p));
  await vi.advanceTimersByTimeAsync(CACHE_OPEN_MS - 1);
  expect(answer).toBe('not yet');
  await vi.advanceTimersByTimeAsync(1);
  expect((answer as unknown as Painted).cached).toBe(false);
  expect(fnv((answer as unknown as Painted).data)).toBe(PINNED.groove);
});

test("the keys and dropOtherVersions as before: the worker's open drops the other versions once, however many keys it gets", async () => {
  const { idb, store, log } = fakeIdb({
    [`paper@256x256${OLD}`]: paintAll('paper').buffer,
    [`check@64@64x64x3${OLD}`]: new ArrayBuffer(64 * 64 * 4 * 3),
    [`grass@256x256${V}`]: paintAll('grass').buffer,
  });
  const painter = new CachedPainter(openPaintCache(idb), paintAll);
  for (const key of ['grass', 'groove', 'check@32', 'paper'] as const) await painter.get(key);
  await painter.close();
  expect(log.opens).toBe(1);
  expect(log.ops.filter((op) => op === 'getAllKeys')).toHaveLength(1);
  expect(log.ops.filter((op) => op.startsWith('delete'))).toEqual([`delete paper@256x256${OLD}`, `delete check@64@64x64x3${OLD}`]);
  expect([...store.keys()].sort()).toEqual([`check@32@32x32x3${V}`, `grass@256x256${V}`, `groove@128x128${V}`, `paper@256x256${V}`]);
});

test('close: no key not yet painted is painted, and it resolves once the writes begun are in', async () => {
  // A key still waiting on the open when close comes is not painted.
  const { idb } = fakeIdb();
  const { paint, painted } = notingPainter([]);
  const early = new CachedPainter(openPaintCache(idb), paint);
  const asked = early.get('groove');
  await early.close();
  expect(await asked).toBeNull();
  expect(painted).toEqual([]);
  // A write due before close is waited for: one not yet made (it is made a task after the answer), and one at work.
  let stored: () => void = () => {};
  const puts: PaintKey[] = [];
  const slowPut: PaintCache = { get: async () => null, put: (key) => (puts.push(key), new Promise<void>((done) => (stored = done))) };
  const painter = new CachedPainter(Promise.resolve(slowPut), paintAll);
  expect((await painter.get('groove'))!.cached).toBe(false);
  expect(puts).toEqual([]); // not yet: the answer goes first
  let closed = false;
  void painter.close().then(() => (closed = true));
  await new Promise((done) => setTimeout(done, 0));
  expect(puts).toEqual(['groove']);
  await flush();
  expect(closed).toBe(false);
  stored();
  await flush();
  expect(closed).toBe(true);
  expect(await painter.get('paper')).toBeNull(); // asked after close: nothing painted
});

test('a copy that cannot be made (no memory for it) costs its write only: the painted bytes still go back, and nothing is put', async () => {
  const { idb, log } = fakeIdb();
  const painter = new CachedPainter(openPaintCache(idb), (key) => {
    const bytes = paintAll(key);
    if (key === 'groove') bytes.slice = () => { throw new RangeError('Array buffer allocation failed'); };
    return bytes;
  });
  const got = (await painter.get('groove'))!;
  expect(got.cached).toBe(false);
  expect(fnv(got.data)).toBe(PINNED.groove);
  expect((await painter.get('paper'))!.cached).toBe(false); // the next key is written as ever
  await painter.close();
  expect(log.ops.filter((op) => op.startsWith('put'))).toEqual([`put ${cacheKey('paper')}`]);
});

test('a painter that throws rejects its get alone, and nothing is put for it', async () => {
  const { idb, log } = fakeIdb();
  const painter = new CachedPainter(openPaintCache(idb), (key) => {
    if (key === 'paper') throw new Error('paper: a painter threw');
    return paintAll(key);
  });
  await expect(painter.get('paper')).rejects.toThrow('paper: a painter threw');
  expect((await painter.get('groove'))!.cached).toBe(false);
  await painter.close();
  expect(log.ops.filter((op) => op.startsWith('put'))).toEqual([`put ${cacheKey('groove')}`]);
});
