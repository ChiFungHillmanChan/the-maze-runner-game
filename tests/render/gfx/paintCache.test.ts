import { afterEach, expect, test, vi } from 'vitest';
import { CACHE_OPEN_MS, TEXTURE_DB, TEXTURE_STORE, cacheKey, openPaintCache } from '../../../src/render/gfx/paintCache';
import { PAINT_NAMES, paintAll } from '../../../src/render/gfx/painters';
import { PINNED, fnv } from '../texturePins';

afterEach(() => {
  vi.useRealTimers();
});

/**
 * A small in-memory IndexedDB: one database holding one store, with the requests, transactions and events the cache
 * uses, each answering a microtask later as the real one answers a task later. Values are structured-cloned in and out.
 */
function fakeIdb(records: Record<string, unknown> = {}, opts: { refusePuts?: boolean; hangReads?: boolean } = {}) {
  const store = new Map<string, unknown>(Object.entries(records));
  let hasStore = Object.keys(records).length > 0;
  const log = { opens: 0, closes: 0, upgrades: 0, names: [] as string[] };
  const later = (fn: () => void) => void Promise.resolve().then(fn);

  function transaction(): unknown {
    const tx = {
      oncomplete: null as (() => void) | null, onerror: null as (() => void) | null, onabort: null as (() => void) | null,
      error: null as unknown, objectStore: () => objectStore,
    };
    let pending = 0, ended = false;
    const settle = () => later(() => {
      if (ended || pending > 0) return;
      ended = true;
      tx.oncomplete?.();
    });
    const request = (work: () => unknown, hang = false) => {
      const req = { onsuccess: null as (() => void) | null, onerror: null as (() => void) | null, result: undefined as unknown, error: null as unknown };
      if (hang) return req;
      pending++;
      later(() => {
        try {
          req.result = work();
          req.onsuccess?.();
        } catch (e) {
          req.error = tx.error = e;
          req.onerror?.();
          if (!ended) {
            ended = true;
            tx.onerror?.();
            tx.onabort?.();
          }
        }
        pending--;
        settle();
      });
      return req;
    };
    const objectStore = {
      get: (key: string) => request(() => structuredClone(store.get(key)), opts.hangReads),
      put: (value: unknown, key: string) => request(() => {
        if (opts.refusePuts) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        store.set(key, structuredClone(value));
      }),
      delete: (key: string) => request(() => void store.delete(key)),
      getAllKeys: () => request(() => [...store.keys()]),
    };
    settle();
    return tx;
  }

  let closed = false;
  const db = {
    objectStoreNames: { contains: (name: string) => hasStore && name === TEXTURE_STORE },
    createObjectStore: (name: string) => {
      expect(name).toBe(TEXTURE_STORE);
      hasStore = true;
    },
    transaction: (name: string) => {
      if (closed) throw new DOMException('The database connection is closing.', 'InvalidStateError');
      if (!hasStore || name !== TEXTURE_STORE) throw new DOMException('No such store.', 'NotFoundError');
      return transaction();
    },
    close: () => {
      closed = true;
      log.closes++;
    },
    onversionchange: null as (() => void) | null,
  };
  const idb = {
    open: (name: string) => {
      log.opens++;
      log.names.push(name);
      closed = false;
      const req = {
        onsuccess: null as (() => void) | null, onerror: null as (() => void) | null, onupgradeneeded: null as (() => void) | null,
        onblocked: null as (() => void) | null, result: db,
      };
      later(() => {
        if (!hasStore) {
          log.upgrades++;
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      });
      return req;
    },
  } as unknown as IDBFactory;
  return { idb, store, log, db };
}

test('the database, the store and the key, as the plan names them', () => {
  expect(TEXTURE_DB).toBe('shiftwall-textures');
  expect(TEXTURE_STORE).toBe('painted');
  expect(CACHE_OPEN_MS).toBe(1500);
  expect(cacheKey('stone')).toBe('stone@512x512@v1');
  expect(cacheKey('vine')).toBe('vine@256x512@v1');
  expect(cacheKey('groove')).toBe('groove@128x128@v1');
});

test('a texture put in the cache is read back, the same bytes, by this load and the next', async () => {
  const { idb, store, log } = fakeIdb();
  const cache = await openPaintCache(idb);
  expect(cache).not.toBeNull();
  expect(log).toMatchObject({ opens: 1, upgrades: 1, names: [TEXTURE_DB] });
  expect(await cache!.get('grass')).toBeNull();
  await cache!.put('grass', paintAll('grass'));
  expect([...store.keys()]).toEqual(['grass@256x256@v1']);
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
    'stone@512x512@v1': new ArrayBuffer(16), // the wrong length
    'floor@512x512@v1': 'not bytes', // the wrong kind
    'paper@256x256@v0': old, // an older version's
    'paper@128x128@v0': new ArrayBuffer(128 * 128 * 4),
    'grass@256x256@v1': paintAll('grass').buffer, // this version's: kept
  });
  const cache = (await openPaintCache(idb))!;
  expect(await cache.get('stone')).toBeNull();
  expect(await cache.get('floor')).toBeNull();
  expect(await cache.get('paper')).toBeNull();
  // The old version's records are gone after open; this version's stay, whatever they hold.
  expect([...store.keys()].sort()).toEqual(['floor@512x512@v1', 'grass@256x256@v1', 'stone@512x512@v1']);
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
  const { idb } = fakeIdb({ 'groove@128x128@v1': paintAll('groove').buffer }, { hangReads: true });
  const cache = (await openPaintCache(idb))!;
  vi.useFakeTimers();
  let answer: unknown = 'not yet';
  void cache.get('groove').then((d) => (answer = d));
  await vi.advanceTimersByTimeAsync(CACHE_OPEN_MS);
  expect(answer).toBeNull();
});

test('after one read has timed out, the cache is gone: the next reads give none at once, and puts store nothing', async () => {
  const { idb, store } = fakeIdb({ 'groove@128x128@v1': paintAll('groove').buffer }, { hangReads: true });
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
  expect([...store.keys()]).toEqual(['groove@128x128@v1']); // nothing put after it went
  expect(vi.getTimerCount()).toBe(0);
});
