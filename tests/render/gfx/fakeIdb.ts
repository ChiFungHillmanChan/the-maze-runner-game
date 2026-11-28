import { expect } from 'vitest';
import { TEXTURE_STORE } from '../../../src/render/gfx/paintCache';

/**
 * A small in-memory IndexedDB: one database holding one store, with the requests, transactions and events the cache
 * uses, each answering a microtask later as the real one answers a task later. A put takes its structured clone as it
 * is called, as the real one does (so the bytes may be transferred once put returns); a get clones its answer out.
 * `log.ops` lists what was asked of the store, in order: `get <record>`, `put <record>`, `delete <record>`, `getAllKeys`.
 */
export function fakeIdb(records: Record<string, unknown> = {}, opts: { refusePuts?: boolean; hangReads?: boolean } = {}) {
  const store = new Map<string, unknown>(Object.entries(records));
  let hasStore = Object.keys(records).length > 0;
  const log = { opens: 0, closes: 0, upgrades: 0, names: [] as string[], ops: [] as string[] };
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
      get: (key: string) => (log.ops.push(`get ${key}`), request(() => structuredClone(store.get(key)), opts.hangReads)),
      put: (value: unknown, key: string) => {
        log.ops.push(`put ${key}`);
        const copy = structuredClone(value); // at the call, as the real put clones: a detached buffer throws here
        return request(() => {
          if (opts.refusePuts) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
          store.set(key, copy);
        });
      },
      delete: (key: string) => (log.ops.push(`delete ${key}`), request(() => void store.delete(key))),
      getAllKeys: () => (log.ops.push('getAllKeys'), request(() => [...store.keys()])),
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
