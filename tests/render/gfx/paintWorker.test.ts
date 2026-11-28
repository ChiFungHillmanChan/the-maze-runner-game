import { afterEach, expect, test, vi } from 'vitest';
import { cacheKey } from '../../../src/render/gfx/paintCache';
import { paintAll, type PaintKey, type PaintName } from '../../../src/render/gfx/painters';
import type { PaintMessage, PaintReply } from '../../../src/render/gfx/paintWorker';
import { PINNED, fnv } from '../texturePins';
import { fakeIdb } from './fakeIdb';

// The worker script itself (paintWorker.ts), run on a stand-in for its global scope: what it is told, what it answers,
// and what it asks of IndexedDB. Its postMessage transfers as the browser's does (the buffer is gone from the worker).

afterEach(() => {
  vi.unstubAllGlobals();
});

interface Posted {
  msg: PaintReply;
  transfer: Transferable[];
}

/** The worker script on a fresh scope (a new worker): `idb` is its IndexedDB; `send` hands it a message. */
async function workerScript(idb?: IDBFactory | (() => IDBFactory)) {
  const posted: Posted[] = [];
  let closes = 0;
  const scope: Record<string, unknown> & { onmessage: ((e: { data: PaintMessage }) => void) | null } = {
    onmessage: null,
    postMessage: (msg: PaintReply, transfer: Transferable[]) => {
      // As the browser's: the reply is cloned across, its transferred buffers moved (detached here).
      posted.push({ msg: structuredClone(msg, { transfer }), transfer });
    },
    close: () => void closes++,
  };
  if (typeof idb === 'function') Object.defineProperty(scope, 'indexedDB', { get: idb });
  else if (idb) scope.indexedDB = idb;
  vi.stubGlobal('self', scope);
  vi.resetModules();
  await import('../../../src/render/gfx/paintWorker');
  return { posted, send: (data: PaintMessage) => scope.onmessage!({ data }), closes: () => closes };
}

/** Lets every promise and timer of the moment run: the fake's answers, the worker's awaits. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

async function until(what: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !what(); i++) await settle();
  expect(what()).toBe(true);
}

const bytesOf = (p: Posted): Uint8Array => ('data' in p.msg ? p.msg.data : new Uint8Array(0));

test('told to keep the cache, the worker reads a key before it paints, writes it after, and hands the bytes over; the next worker reads them, and writes nothing', async () => {
  const { idb, store, log } = fakeIdb();
  const record = cacheKey('groove');
  const a = await workerScript(idb);
  a.send({ cache: true });
  a.send({ id: 4, name: 'groove' });
  await until(() => a.posted.length === 1);
  expect(a.posted[0].msg).toMatchObject({ id: 4, cached: false });
  expect(fnv(bytesOf(a.posted[0]))).toBe(PINNED.groove);
  expect(a.posted[0].transfer).toHaveLength(1); // its buffer, transferred rather than copied
  expect((a.posted[0].transfer[0] as ArrayBuffer).byteLength).toBe(0); // gone from the worker
  expect(log.ops).toEqual(['getAllKeys', `get ${record}`, `put ${record}`]); // read first, then the paint's write
  a.send({ close: true });
  await until(() => a.closes() === 1);
  expect(a.posted[1].msg).toEqual({ closed: true }); // its writes are in: it says so, and ends
  expect(fnv(new Uint8Array(store.get(record) as ArrayBuffer))).toBe(PINNED.groove); // the copy put before the transfer
  // The next start's worker: the same key comes from the cache, with no write.
  const b = await workerScript(idb);
  b.send({ cache: true });
  b.send({ id: 0, name: 'groove' });
  await until(() => b.posted.length === 1);
  expect(b.posted[0].msg).toMatchObject({ id: 0, cached: true });
  expect(fnv(bytesOf(b.posted[0]))).toBe(PINNED.groove);
  expect((b.posted[0].transfer[0] as ArrayBuffer).byteLength).toBe(0);
  expect(log.ops.slice(3)).toEqual(['getAllKeys', `get ${record}`]);
});

test("told not to keep the cache (?nocache=1), or never told, the worker paints and asks nothing of IndexedDB", async () => {
  for (const start of [[{ cache: false }], []] as PaintMessage[][]) {
    const { idb, log } = fakeIdb();
    const w = await workerScript(idb);
    for (const m of start) w.send(m);
    w.send({ id: 1, name: 'paper' });
    await until(() => w.posted.length === 1);
    expect(w.posted[0].msg).toMatchObject({ id: 1, cached: false });
    expect(fnv(bytesOf(w.posted[0]))).toBe(PINNED.paper);
    expect(log.opens).toBe(0);
    expect(log.ops).toEqual([]);
  }
});

test('a worker whose IndexedDB is refused (asking throws, or the open throws) paints without it, and never throws', async () => {
  const refused = () => { throw new DOMException('denied', 'SecurityError'); };
  const throwing = { open: () => { throw new DOMException('The operation is insecure.', 'SecurityError'); } } as unknown as IDBFactory;
  for (const idb of [refused, throwing, undefined]) {
    const w = await workerScript(idb);
    w.send({ cache: true });
    w.send({ id: 2, name: 'grass' });
    await until(() => w.posted.length === 1);
    expect(w.posted[0].msg).toMatchObject({ id: 2, cached: false });
    expect(fnv(bytesOf(w.posted[0]))).toBe(PINNED.grass);
  }
});

test('the worker script paints what it is asked, and hands the bytes over rather than copying them; a painter that throws is its error answer', async () => {
  const w = await workerScript();
  w.send({ id: 4, name: 'groove' });
  await until(() => w.posted.length === 1);
  expect(w.posted[0].msg).toMatchObject({ id: 4, cached: false });
  expect(fnv(bytesOf(w.posted[0]))).toBe(PINNED.groove);
  expect(w.posted[0].transfer).toHaveLength(1);
  w.send({ id: 5, name: 'bogus' as PaintName });
  await until(() => w.posted.length === 2);
  expect(w.posted[1].msg).toMatchObject({ id: 5 });
  expect(typeof (w.posted[1].msg as { error?: unknown }).error).toBe('string');
  expect(w.posted[1].transfer).toEqual([]);
});

test('the worker script paints a set: its maps back to back, handed over whole', async () => {
  const w = await workerScript();
  w.send({ id: 1, name: 'check@64' });
  await until(() => w.posted.length === 1);
  expect(bytesOf(w.posted[0]).length).toBe(64 * 64 * 4 * 3);
  expect(fnv(bytesOf(w.posted[0]))).toBe(fnv(paintAll('check@64')));
  expect(w.posted[0].transfer).toHaveLength(1);
  w.send({ id: 2, name: 'nosuch@64' as PaintKey });
  await until(() => w.posted.length === 2);
  expect(typeof (w.posted[1].msg as { error?: unknown }).error).toBe('string');
});

test('told to close, the worker paints nothing more, and ends once its writes are in', async () => {
  const { idb, store } = fakeIdb();
  const w = await workerScript(idb);
  w.send({ cache: true });
  w.send({ id: 0, name: 'groove' });
  w.send({ close: true }); // before 'groove' has even been looked up: it is not painted
  await until(() => w.closes() === 1);
  expect(w.posted.map((p) => p.msg)).toEqual([{ closed: true }]);
  expect(store.size).toBe(0);
});
