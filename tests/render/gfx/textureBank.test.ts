import { afterEach, expect, test, vi } from 'vitest';
import type { PaintCache } from '../../../src/render/gfx/paintCache';
import { PAINT_NAMES, paintAll, type PaintName } from '../../../src/render/gfx/painters';
import { SLICE_MS } from '../../../src/render/gfx/paintSlices';
import {
  TextureBank, UPLOADS_PER_FRAME, WORKER_PAINT_MS, pageBankDeps, paceUpload, sessionBank, startPaintWorker, startSessionBank, type PaintWorker,
} from '../../../src/render/gfx/textureBank';
import { PINNED, fnv } from '../texturePins';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A fake clock that each call moves on by 1.5 ms (one call per painted unit in slices), and a rest that notes each slice. */
function clock() {
  let t = 0, from = 0;
  const sliceLengths: number[] = [];
  return {
    now: () => (t += 1.5),
    rest: async () => {
      sliceLengths.push(t - from);
      await Promise.resolve();
      from = t;
    },
    sliceLengths,
  };
}

/** A cache in memory: what was asked of it, and what was put. */
function memoryCache(records: Partial<Record<PaintName, Uint8Array<ArrayBuffer>>> = {}) {
  const held = new Map<PaintName, Uint8Array<ArrayBuffer>>(Object.entries(records) as [PaintName, Uint8Array<ArrayBuffer>][]);
  const gets: PaintName[] = [], puts: PaintName[] = [];
  const cache: PaintCache = {
    get: async (name) => {
      gets.push(name);
      return held.get(name) ?? null;
    },
    put: async (name, data) => {
      puts.push(name);
      held.set(name, data.slice());
    },
  };
  return { cache, held, gets, puts };
}

/** A worker that paints at once, counting its starts, paints and closes. */
function countingWorker() {
  const n = { starts: 0, paints: [] as PaintName[], closes: 0 };
  const worker = (): PaintWorker => {
    n.starts++;
    return { paint: async (name) => (n.paints.push(name), paintAll(name)), close: () => void n.closes++ };
  };
  return { worker, n };
}

test('from the cache when it is there: the worker is never started', async () => {
  const { cache, gets, puts } = memoryCache(Object.fromEntries(PAINT_NAMES.map((n) => [n, paintAll(n)])));
  const { worker, n } = countingWorker();
  const { now, rest, sliceLengths } = clock();
  const bank = new TextureBank({ cache: Promise.resolve(cache), worker, now, rest });
  await bank.prepare(PAINT_NAMES);
  for (const name of PAINT_NAMES) expect(fnv(bank.ready(name)!), name).toBe(PINNED[name]);
  expect(gets).toEqual(PAINT_NAMES);
  expect(puts).toEqual([]);
  expect(n.starts).toBe(0);
  expect(sliceLengths).toEqual([]);
  expect(bank.from).toEqual({ cache: 7, worker: 0, slices: 0 });
  expect(bank.summary()).toMatch(/^7 cached \(\d+ ms\)$/);
});

test('painted by the worker, then put in the cache', async () => {
  const { cache, held, puts } = memoryCache({ stone: paintAll('stone') });
  const { worker, n } = countingWorker();
  const { now, rest, sliceLengths } = clock();
  const bank = new TextureBank({ cache: Promise.resolve(cache), worker, now, rest });
  await bank.prepare(PAINT_NAMES);
  for (const name of PAINT_NAMES) expect(fnv(bank.ready(name)!), name).toBe(PINNED[name]);
  expect(n).toEqual({ starts: 1, paints: PAINT_NAMES.slice(1), closes: 1 }); // one worker, for the six not cached, closed when done
  expect(puts).toEqual(PAINT_NAMES.slice(1));
  for (const name of PAINT_NAMES) expect(fnv(held.get(name)!), name).toBe(PINNED[name]);
  expect(sliceLengths).toEqual([]); // nothing painted on this thread
  expect(bank.from).toEqual({ cache: 1, worker: 6, slices: 0 });
  expect(bank.summary()).toMatch(/^1 cached, 6 painted in a worker \(\d+ ms\)$/);
});

test('Review Focus 4: no Worker, a worker that throws on start, and one whose paint rejects all fall back to slices', async () => {
  const wrongLength = () => ({ paint: async () => new Uint8Array(16), close() {} });
  for (const worker of [
    null,
    () => { throw new Error('blocked'); },
    () => ({ paint: () => Promise.reject(new Error('died')), close() {} }),
    wrongLength,
  ]) {
    const { now, rest, sliceLengths } = clock();
    const bank = new TextureBank({ cache: Promise.resolve(null), worker, now, rest });
    await bank.prepare(['grass']);
    expect(fnv(bank.ready('grass')!)).toBe(PINNED.grass);
    expect(Math.max(...sliceLengths)).toBeLessThanOrEqual(SLICE_MS);
    expect(sliceLengths.length).toBeGreaterThan(10);
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 1 });
  }
});

test('a worker that fails once is closed and not asked again; what it could not paint is still cached', async () => {
  const { cache, puts } = memoryCache();
  const n = { starts: 0, paints: 0, closes: 0 };
  const worker = (): PaintWorker => {
    n.starts++;
    return { paint: () => (n.paints++, Promise.reject(new Error('died'))), close: () => void n.closes++ };
  };
  const { now, rest } = clock();
  const bank = new TextureBank({ cache: Promise.resolve(cache), worker, now, rest });
  await bank.prepare(['groove', 'paper']);
  expect(n).toEqual({ starts: 1, paints: 1, closes: 1 });
  expect(fnv(bank.ready('groove')!)).toBe(PINNED.groove);
  expect(fnv(bank.ready('paper')!)).toBe(PINNED.paper);
  expect(puts).toEqual(['groove', 'paper']);
  expect(bank.summary()).toMatch(/^2 painted in slices on the page's thread \(\d+ ms\)$/);
});

test('a worker that never answers (its script stalled on a poor network) is given up after WORKER_PAINT_MS: closed, never asked again, and the rest painted in slices', async () => {
  vi.useFakeTimers();
  try {
    const { cache, puts } = memoryCache();
    const n = { starts: 0, paints: 0, closes: 0 };
    const worker = (): PaintWorker => {
      n.starts++;
      return { paint: () => (n.paints++, new Promise<never>(() => {})), close: () => void n.closes++ };
    };
    const { now, rest } = clock();
    const bank = new TextureBank({ cache: Promise.resolve(cache), worker, now, rest });
    let done = false;
    void bank.prepare(['groove', 'paper', 'grass']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS - 1);
    expect(bank.ready('groove')).toBeNull(); // still waiting on the worker
    expect(n).toEqual({ starts: 1, paints: 1, closes: 0 });
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true); // the rest went to slices at once: one wait in all, not one a texture
    expect(n).toEqual({ starts: 1, paints: 1, closes: 1 });
    for (const name of ['groove', 'paper', 'grass'] as const) expect(fnv(bank.ready(name)!), name).toBe(PINNED[name]);
    expect(puts).toEqual(['groove', 'paper', 'grass']);
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 3 });
    expect(WORKER_PAINT_MS).toBe(3000);
  } finally {
    vi.useRealTimers();
  }
});

test('a worker that answers in time is waited for, and its timer does not outlive the answer', async () => {
  vi.useFakeTimers();
  try {
    const worker = (): PaintWorker => ({
      paint: (name) => new Promise((done) => setTimeout(() => done(paintAll(name)), WORKER_PAINT_MS - 10)),
      close() {},
    });
    const { now, rest } = clock();
    const bank = new TextureBank({ cache: Promise.resolve(null), worker, now, rest });
    const preparing = bank.prepare(['groove', 'paper']);
    await vi.advanceTimersByTimeAsync(2 * (WORKER_PAINT_MS - 10));
    await preparing;
    expect(bank.from).toEqual({ cache: 0, worker: 2, slices: 0 });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('a cache whose read fails, or that will not open, is passed by; prepare never rejects', async () => {
  const failing: PaintCache = { get: () => Promise.reject(new Error('gone')), put: () => Promise.reject(new Error('gone')) };
  const { worker } = countingWorker();
  const { now, rest } = clock();
  const a = new TextureBank({ cache: Promise.resolve(failing), worker, now, rest });
  await expect(a.prepare(['groove'])).resolves.toBeUndefined();
  expect(fnv(a.ready('groove')!)).toBe(PINNED.groove);
  const b = new TextureBank({ cache: Promise.reject(new Error('never')), worker, now, rest });
  await expect(b.prepare(['groove'])).resolves.toBeUndefined();
  expect(fnv(b.ready('groove')!)).toBe(PINNED.groove);
  // A name no painter knows (a bug) leaves that one unpainted, and the rest go on.
  const c = new TextureBank({ cache: Promise.resolve(null), worker: null, now, rest });
  await expect(c.prepare(['bogus' as PaintName, 'groove'])).resolves.toBeUndefined();
  expect(c.ready('bogus' as PaintName)).toBeNull();
  expect(fnv(c.ready('groove')!)).toBe(PINNED.groove);
});

test('whenReady answers at once for bytes in hand, later for bytes still being painted', async () => {
  const { now, rest } = clock();
  let release: () => void = () => {};
  const held = new Promise<void>((done) => (release = done));
  const worker = (): PaintWorker => ({ paint: async (name) => (await held, paintAll(name)), close() {} });
  const bank = new TextureBank({ cache: Promise.resolve(null), worker, now, rest });
  const heard: string[] = [];
  const preparing = bank.prepare(['groove', 'paper']);
  expect(bank.ready('groove')).toBeNull();
  bank.whenReady('groove', (d) => heard.push(`groove ${fnv(d) === PINNED.groove}`));
  bank.whenReady('paper', (d) => heard.push(`paper ${fnv(d) === PINNED.paper}`));
  await Promise.resolve();
  expect(heard).toEqual([]);
  release();
  await preparing;
  expect(heard).toEqual(['groove true', 'paper true']);
  bank.whenReady('groove', () => heard.push('at once'));
  expect(heard).toEqual(['groove true', 'paper true', 'at once']);
  // A texture already in hand is not painted again.
  const again = vi.fn(paintAll);
  const b = new TextureBank({ cache: Promise.resolve(null), worker: () => ({ paint: async (n) => again(n), close() {} }), now, rest });
  await b.prepare(['groove']);
  await b.prepare(['groove']);
  expect(again).toHaveBeenCalledTimes(1);
});

test("the session's bank: none until one is started", () => {
  expect(sessionBank()).toBeNull();
  const { now, rest } = clock();
  const bank = startSessionBank({ cache: Promise.resolve(null), worker: null, now, rest });
  expect(sessionBank()).toBe(bank);
});

test('at most two textures take their pixels in one animation frame', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => frames.push(fn));
  expect(UPLOADS_PER_FRAME).toBe(2);
  const done: number[] = [];
  for (let i = 0; i < 5; i++) paceUpload(() => done.push(i));
  expect(done).toEqual([]);
  expect(frames.length).toBe(1); // one frame asked for, however many wait
  frames.shift()!(0);
  expect(done).toEqual([0, 1]);
  frames.shift()!(16);
  expect(done).toEqual([0, 1, 2, 3]);
  paceUpload(() => done.push(5));
  expect(frames.length).toBe(1);
  frames.shift()!(32);
  expect(done).toEqual([0, 1, 2, 3, 4, 5]);
  expect(frames.length).toBe(0); // none asked for once none wait
  // One that throws does not hold up the rest.
  paceUpload(() => { throw new Error('upload'); });
  paceUpload(() => done.push(6));
  paceUpload(() => done.push(7));
  expect(() => frames.shift()!(48)).toThrow('upload');
  expect(frames.length).toBe(1);
  frames.shift()!(64);
  expect(done).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
});

/** A stand-in for the browser's Worker: answers each message as the paint worker would, or fails as told. */
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message?: string; preventDefault(): void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly sent: { id: number; name: PaintName }[] = [];
  terminated = false;
  constructor(readonly url: URL, readonly options: WorkerOptions) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: { id: number; name: PaintName }): void {
    this.sent.push(msg);
  }
  answer(i: number): void {
    const { id, name } = this.sent[i];
    this.onmessage?.({ data: { id, data: paintAll(name) } });
  }
  terminate(): void {
    this.terminated = true;
  }
}

test('the worker: a module worker of paintWorker.ts, each answer matched to its question by id', async () => {
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
  const w = startPaintWorker();
  const fake = FakeWorker.made[0];
  expect(fake.url.pathname).toMatch(/\/src\/render\/gfx\/paintWorker\.ts$/);
  expect(fake.options).toEqual({ type: 'module' });
  const a = w.paint('groove'), b = w.paint('paper');
  expect(fake.sent).toEqual([{ id: 0, name: 'groove' }, { id: 1, name: 'paper' }]);
  fake.answer(1);
  fake.answer(0);
  expect(fnv(await a)).toBe(PINNED.groove);
  expect(fnv(await b)).toBe(PINNED.paper);
  // A worker's own error answer rejects that paint only.
  const c = w.paint('grass');
  fake.onmessage?.({ data: { id: 2, error: 'no such texture' } });
  await expect(c).rejects.toThrow('no such texture');
  w.close();
  expect(fake.terminated).toBe(true);
  await expect(w.paint('grass')).rejects.toThrow();
});

test('the worker: an error (a script that will not load, a crash) rejects every paint waiting, and every one after', async () => {
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
  const w = startPaintWorker();
  const fake = FakeWorker.made[0];
  const a = w.paint('groove'), b = w.paint('paper');
  const prevented = vi.fn();
  fake.onerror?.({ preventDefault: prevented });
  await expect(a).rejects.toThrow();
  await expect(b).rejects.toThrow();
  await expect(w.paint('grass')).rejects.toThrow();
  expect(prevented).toHaveBeenCalled();
  const w2 = startPaintWorker();
  const p = w2.paint('groove');
  FakeWorker.made[1].onmessageerror?.();
  await expect(p).rejects.toThrow();
});

test('the worker script paints what it is asked, and hands the bytes over rather than copying them', async () => {
  const posted: { msg: { id: number; data?: Uint8Array; error?: string }; transfer: Transferable[] }[] = [];
  const scope: { onmessage: ((e: { data: { id: number; name: PaintName } }) => void) | null; postMessage: (m: never, t: Transferable[]) => void } = {
    onmessage: null,
    postMessage: (msg, transfer) => posted.push({ msg, transfer }),
  };
  vi.stubGlobal('self', scope);
  vi.resetModules();
  await import('../../../src/render/gfx/paintWorker');
  scope.onmessage!({ data: { id: 4, name: 'groove' } });
  expect(posted[0].msg.id).toBe(4);
  expect(fnv(posted[0].msg.data!)).toBe(PINNED.groove);
  expect(posted[0].transfer).toEqual([posted[0].msg.data!.buffer]);
  scope.onmessage!({ data: { id: 5, name: 'bogus' as PaintName } });
  expect(posted[1].msg).toMatchObject({ id: 5 });
  expect(typeof posted[1].msg.error).toBe('string');
  expect(posted[1].transfer).toEqual([]);
});

test("the page's deps: IndexedDB and a worker where there are; the dev server's ?nocache=1 and ?noworker=1 turn them off", async () => {
  const opened: string[] = [];
  vi.stubGlobal('indexedDB', { open: (name: string) => (opened.push(name), {}) });
  vi.stubGlobal('Worker', FakeWorker);
  const rest = async () => {};
  const on = pageBankDeps(rest, '');
  expect(on.worker).toBe(startPaintWorker);
  expect(on.rest).toBe(rest);
  expect(typeof on.now()).toBe('number');
  expect(opened).toEqual(['shiftwall-textures']);
  const off = pageBankDeps(rest, '?nocache=1&noworker=1');
  expect(off.worker).toBeNull();
  await expect(off.cache).resolves.toBeNull();
  expect(opened.length).toBe(1);
  // A browser with neither.
  vi.unstubAllGlobals();
  vi.stubGlobal('Worker', undefined);
  vi.stubGlobal('indexedDB', undefined);
  const none = pageBankDeps(rest, '');
  expect(none.worker).toBeNull();
  await expect(none.cache).resolves.toBeNull();
  // One where even asking for IndexedDB throws (storage blocked).
  vi.unstubAllGlobals();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get: () => { throw new DOMException('denied', 'SecurityError'); } });
  try {
    await expect(pageBankDeps(rest, '').cache).resolves.toBeNull();
  } finally {
    delete (globalThis as { indexedDB?: unknown }).indexedDB;
  }
});
