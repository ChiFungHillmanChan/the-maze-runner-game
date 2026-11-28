import { PAINT_VERSION, isPaintName, paintShape, type PaintKey } from './painters';

// The browser's cache of painted textures: one IndexedDB store of each texture's bytes (a set's maps back to back, in
// one record), keyed by its paint key, shape and painter version, so a later start reads them instead of painting.
// Nothing here throws or rejects: a browser that has no IndexedDB, refuses it (a private window, blocked storage), never
// answers, or is out of quota just has no cache, and the textures are painted as on a first start. A key no painter
// knows reads as no record and is not stored.

export const TEXTURE_DB = 'shiftwall-textures', TEXTURE_STORE = 'painted', CACHE_OPEN_MS = 1500;

/** The database's own version: the store's shape. PAINT_VERSION is in the keys, so a new painter needs no upgrade. */
const DB_VERSION = 1;

/**
 * A texture's record key: a legacy name with its size, `stone@512x512@v2`; a set's key with its shape,
 * `check@64@64x64x3@v2`. Throws for a key no painter knows.
 */
export function cacheKey(key: PaintKey): string {
  const { w, h, maps } = paintShape(key);
  return isPaintName(key) ? `${key}@${w}x${h}@v${PAINT_VERSION}` : `${key}@${w}x${h}x${maps}@v${PAINT_VERSION}`;
}

export interface PaintCache {
  /** The texture's bytes, or null when there is no good record of them (none, the wrong length, or unreadable). */
  get(key: PaintKey): Promise<Uint8Array<ArrayBuffer> | null>;
  /**
   * Keeps the bytes for the next start. Resolves when stored, or when the browser would not store them. Once a read has
   * gone unanswered, reads give null at once and puts store nothing.
   */
  put(key: PaintKey, data: Uint8Array): Promise<void>;
}

/**
 * The cache, or null when IndexedDB is absent, throws, fails, is blocked, or has not answered in CACHE_OPEN_MS. Opening
 * it first removes every record not of this PAINT_VERSION. Never rejects.
 */
export function openPaintCache(idb: IDBFactory | undefined): Promise<PaintCache | null> {
  return new Promise((done) => {
    if (!idb) return done(null);
    let settled = false;
    const settle = (cache: PaintCache | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(cache);
    };
    const timer = setTimeout(() => settle(null), CACHE_OPEN_MS);
    let req: IDBOpenDBRequest;
    try {
      req = idb.open(TEXTURE_DB, DB_VERSION);
    } catch {
      return settle(null);
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(TEXTURE_STORE)) db.createObjectStore(TEXTURE_STORE);
    };
    req.onerror = req.onblocked = () => settle(null);
    req.onsuccess = () => {
      const db = req.result;
      if (settled) return db.close(); // too late: the textures are being painted without it
      db.onversionchange = () => db.close(); // never stand in the way of a newer page's upgrade
      void dropOtherVersions(db).then(() => (settled ? db.close() : settle(cacheOn(db))));
    };
  });
}

/** Removes every record whose key is not of this PAINT_VERSION. Resolves however that goes. */
function dropOtherVersions(db: IDBDatabase): Promise<void> {
  const ours = `@v${PAINT_VERSION}`;
  return new Promise((done) => {
    try {
      const tx = db.transaction(TEXTURE_STORE, 'readwrite');
      const store = tx.objectStore(TEXTURE_STORE);
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        for (const key of keys.result) if (typeof key !== 'string' || !key.endsWith(ours)) store.delete(key);
      };
      tx.oncomplete = tx.onerror = tx.onabort = () => done();
    } catch {
      done();
    }
  });
}

function cacheOn(db: IDBDatabase): PaintCache {
  /** A read went CACHE_OPEN_MS without an answer: the cache is taken as gone, so no other texture waits on it. */
  let gone = false;
  return {
    get: (key) => new Promise((done) => {
      if (gone) return done(null);
      // A read that never answers is no record: the texture is painted instead.
      const timer = setTimeout(() => {
        gone = true;
        done(null);
      }, CACHE_OPEN_MS);
      const answer = (data: Uint8Array<ArrayBuffer> | null) => {
        clearTimeout(timer);
        done(data);
      };
      try {
        const record = cacheKey(key); // first: a key no painter knows throws here, before a transaction is opened
        const req = db.transaction(TEXTURE_STORE, 'readonly').objectStore(TEXTURE_STORE).get(record);
        req.onsuccess = () => answer(bytesOf(req.result, key));
        req.onerror = () => answer(null);
      } catch {
        answer(null);
      }
    }),
    put: (key, data) => new Promise((done) => {
      if (gone) return done();
      try {
        const record = cacheKey(key); // first: a key no painter knows throws here, before a transaction is opened
        const tx = db.transaction(TEXTURE_STORE, 'readwrite');
        tx.objectStore(TEXTURE_STORE).put(ownBuffer(data), record);
        tx.oncomplete = tx.onerror = tx.onabort = () => done(); // a full quota aborts the transaction: swallowed
      } catch {
        done();
      }
    }),
  };
}

/** A record's bytes, when it is an ArrayBuffer of the texture's whole length: w · h · 4 for each of its maps. */
function bytesOf(value: unknown, key: PaintKey): Uint8Array<ArrayBuffer> | null {
  const { w, h, maps } = paintShape(key);
  return value instanceof ArrayBuffer && value.byteLength === w * h * 4 * maps ? new Uint8Array(value) : null;
}

/** The bytes as an ArrayBuffer of their own (a view's, copied out of the larger buffer it looks into). */
function ownBuffer(data: Uint8Array): ArrayBuffer {
  return data.buffer instanceof ArrayBuffer && data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data.buffer : data.slice().buffer;
}
