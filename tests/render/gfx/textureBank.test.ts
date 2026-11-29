import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { CACHE_OPEN_MS, CachedPainter, type PaintCache, type Painted } from '../../../src/render/gfx/paintCache';
import { PAINT_SIZE, paintAll, paintShape, type PaintKey, type PaintName } from '../../../src/render/gfx/painters';
import { SLICE_MS } from '../../../src/render/gfx/paintSlices';
import {
  PainterError, TextureBank, UPLOAD_WAIT_DRAWS, UPLOADS_PER_DRAW, UploadPacer, WORKER_CLOSE_MS, WORKER_PAINT_MS, WORKER_PATIENCE_MAX, WORKER_TURN_MS,
  pageBankDeps, paintWait, sessionBank, startPaintWorker, startSessionBank,
  type PaintWorker,
} from '../../../src/render/gfx/textureBank';
import type { PaintMessage, PaintRequest } from '../../../src/render/gfx/paintWorker';
import { markInPlay } from '../../../src/render/gfx/inPlay';
import { PINNED, fnv } from '../texturePins';

/**
 * The bank is tested on all seven legacy painters, in their order (stone, floor, grass, groove, burrow, vine, paper). The
 * page's warm list (PAINT_NAMES) leaves the legacy stone and floor out since s3 ledger 204; the bank does not care which.
 */
const LEGACY_NAMES = Object.keys(PAINT_SIZE) as PaintName[];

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
function memoryCache(records: Partial<Record<PaintKey, Uint8Array<ArrayBuffer>>> = {}) {
  const held = new Map<PaintKey, Uint8Array<ArrayBuffer>>(Object.entries(records) as [PaintKey, Uint8Array<ArrayBuffer>][]);
  const gets: PaintKey[] = [], puts: PaintKey[] = [];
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
  const n = { starts: 0, paints: [] as PaintKey[], closes: 0 };
  const worker = (): PaintWorker => {
    n.starts++;
    return { paint: async (name) => (n.paints.push(name), { data: paintAll(name), cached: false }), close: () => void n.closes++ };
  };
  return { worker, n };
}

/**
 * A worker that keeps `cache` as the paint worker keeps the browser's (its CachedPainter: a key is read there, else
 * painted and put in), counting its starts, paints and closes.
 */
function cachingWorker(cache: Promise<PaintCache | null>) {
  const n = { starts: 0, paints: [] as PaintKey[], closes: 0 };
  const worker = (): PaintWorker => {
    n.starts++;
    const painter = new CachedPainter(cache, (key) => (n.paints.push(key), paintAll(key)));
    return {
      paint: async (key) => (await painter.get(key)) ?? Promise.reject(new Error('the paint worker was closed')),
      close: () => (n.closes++, void painter.close()),
    };
  };
  return { worker, n };
}

test("from the worker's cache when it is there: every key is read there, none painted, nothing put", async () => {
  const { cache, gets, puts } = memoryCache(Object.fromEntries(LEGACY_NAMES.map((n) => [n, paintAll(n)])));
  const { worker, n } = cachingWorker(Promise.resolve(cache));
  const { now, rest, sliceLengths } = clock();
  const bank = new TextureBank({ worker, now, rest });
  await bank.prepare(LEGACY_NAMES);
  for (const name of LEGACY_NAMES) expect(fnv(bank.ready(name)!), name).toBe(PINNED[name]);
  expect(gets).toEqual(LEGACY_NAMES);
  expect(puts).toEqual([]);
  expect(n).toEqual({ starts: 1, paints: [], closes: 1 }); // started to read its cache, it painted nothing
  expect(sliceLengths).toEqual([]);
  expect(bank.from).toEqual({ cache: 7, worker: 0, slices: 0 });
  expect(bank.summary()).toMatch(/^7 cached \(\d+ ms\)$/);
});

test('painted by the worker, then put in its cache', async () => {
  const { cache, held, puts } = memoryCache({ stone: paintAll('stone') });
  const { worker, n } = cachingWorker(Promise.resolve(cache));
  const { now, rest, sliceLengths } = clock();
  const bank = new TextureBank({ worker, now, rest });
  await bank.prepare(LEGACY_NAMES);
  for (const name of LEGACY_NAMES) expect(fnv(bank.ready(name)!), name).toBe(PINNED[name]);
  expect(n).toEqual({ starts: 1, paints: LEGACY_NAMES.slice(1), closes: 1 }); // one worker, painting the six not cached, closed when done
  await new Promise((done) => setTimeout(done, 5)); // the last write is made a task after its answer
  expect(puts).toEqual(LEGACY_NAMES.slice(1));
  for (const name of LEGACY_NAMES) expect(fnv(held.get(name)!), name).toBe(PINNED[name]);
  expect(sliceLengths).toEqual([]); // nothing painted on this thread
  expect(bank.from).toEqual({ cache: 1, worker: 6, slices: 0 });
  expect(bank.summary()).toMatch(/^1 cached, 6 painted in a worker \(\d+ ms\)$/);
});

test('Review Focus 4: no Worker, a worker that throws on start, and one whose paint rejects all fall back to slices', async () => {
  const wrongLength = () => ({ paint: async () => ({ data: new Uint8Array(16), cached: false }), close() {} });
  for (const worker of [
    null,
    () => { throw new Error('blocked'); },
    () => ({ paint: () => Promise.reject(new Error('died')), close() {} }),
    wrongLength,
  ]) {
    const { now, rest, sliceLengths } = clock();
    const bank = new TextureBank({ worker, now, rest });
    await bank.prepare(['grass']);
    expect(fnv(bank.ready('grass')!)).toBe(PINNED.grass);
    expect(Math.max(...sliceLengths)).toBeLessThanOrEqual(SLICE_MS);
    expect(sliceLengths.length).toBeGreaterThan(10);
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 1 });
  }
});

test("a worker that fails once is closed and not asked again; what is painted here instead is not cached (its put would be this thread's clone)", async () => {
  const { cache, gets, puts } = memoryCache();
  const n = { starts: 0, paints: 0, closes: 0 };
  const worker = (): PaintWorker => {
    n.starts++;
    return { paint: () => (n.paints++, Promise.reject(new Error('died'))), close: () => void n.closes++ };
  };
  const { now, rest } = clock();
  const bank = new TextureBank({ worker, now, rest });
  await bank.prepare(['groove', 'paper']);
  expect(n).toEqual({ starts: 1, paints: 1, closes: 1 });
  expect(fnv(bank.ready('groove')!)).toBe(PINNED.groove);
  expect(fnv(bank.ready('paper')!)).toBe(PINNED.paper);
  expect([gets, puts]).toEqual([[], []]); // the cache is the worker's: this thread neither reads nor writes it
  expect(bank.summary()).toMatch(/^2 painted in slices on the page's thread \(\d+ ms\)$/);
});

test('a worker that never answers (its script stalled on a poor network) is given up after WORKER_PAINT_MS: closed, never asked again, and the rest painted in slices', async () => {
  vi.useFakeTimers();
  try {
    const n = { starts: 0, paints: 0, closes: 0 };
    const worker = (): PaintWorker => {
      n.starts++;
      return { paint: () => (n.paints++, new Promise<never>(() => {})), close: () => void n.closes++ };
    };
    const { now, rest } = clock();
    const bank = new TextureBank({ worker, now, rest });
    let done = false;
    void bank.prepare(['groove', 'paper', 'grass']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS - 1);
    expect(bank.ready('groove')).toBeNull(); // still waiting on the worker
    expect(n).toEqual({ starts: 1, paints: 1, closes: 0 });
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true); // the rest went to slices at once: one wait in all, not one a texture
    expect(n).toEqual({ starts: 1, paints: 1, closes: 1 });
    for (const name of ['groove', 'paper', 'grass'] as const) expect(fnv(bank.ready(name)!), name).toBe(PINNED[name]);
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
      paint: (name) => new Promise((done) => setTimeout(() => done({ data: paintAll(name), cached: false }), WORKER_PAINT_MS - 10)),
      close() {},
    });
    const { now, rest } = clock();
    const bank = new TextureBank({ worker, now, rest });
    const preparing = bank.prepare(['groove', 'paper']);
    await vi.advanceTimersByTimeAsync(2 * (WORKER_PAINT_MS - 10));
    await preparing;
    expect(bank.from).toEqual({ cache: 0, worker: 2, slices: 0 });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

/**
 * A worker whose answers the test gives, in the order it was asked: `answer(i)` answers the i-th ask, with `data` or its
 * painted bytes (read from its cache when `cached`), and `fail(i)` fails it.
 */
function heldWorker() {
  const n = { starts: 0, paints: [] as PaintKey[], closes: 0 };
  const asked: { name: PaintKey; done: (got: Painted) => void; fail: (e: Error) => void }[] = [];
  const worker = (): PaintWorker => {
    n.starts++;
    return {
      paint: (name) => new Promise((done, fail) => {
        n.paints.push(name);
        asked.push({ name, done, fail });
      }),
      close: () => void n.closes++,
    };
  };
  const answer = (i: number, data?: Uint8Array<ArrayBuffer>, cached = false) => asked[i]?.done({ data: data ?? paintAll(asked[i].name), cached });
  const fail = (i: number) => asked[i]?.fail(new Error('the paint worker failed'));
  return { worker, n, asked, answer, fail };
}

test("the failure of 27 Nov: a page held up 47 s, the worker's answer waiting since 1 s, keeps its worker; every texture is painted there", async () => {
  vi.useFakeTimers();
  try {
    const { worker, n, asked, answer } = heldWorker();
    let rests = 0;
    const bank = new TextureBank({ worker, now: () => Date.now(), rest: async () => void rests++ });
    const heard: PaintName[] = [];
    for (const name of LEGACY_NAMES) bank.whenReady(name, (d) => fnv(d) === PINNED[name] && heard.push(name));
    let done = false;
    void bank.prepare(LEGACY_NAMES).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.length).toBe(1); // the first texture is asked of the worker
    // The page's thread is held up for 47 s (the first frame's build on a slow machine). The worker answered at 1 s;
    // when the page is free again its answer is waiting, but the page's first turn back goes to a timer.
    vi.setSystemTime(Date.now() + 47_000);
    vi.advanceTimersToNextTimer();
    answer(0);
    // The rest are each answered 1 s after they are asked, the page free.
    for (let i = 1; i < LEGACY_NAMES.length; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      answer(i);
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(bank.from).toEqual({ cache: 0, worker: LEGACY_NAMES.length, slices: 0 });
    expect(n).toEqual({ starts: 1, paints: LEGACY_NAMES, closes: 1 }); // kept for every texture, closed when done
    expect(rests).toBe(0); // nothing painted on the page's thread
    for (const name of LEGACY_NAMES) expect(fnv(bank.ready(name)!), name).toBe(PINNED[name]);
    expect(heard).toEqual(LEGACY_NAMES); // each texture's pixels landed once
    expect(bank.summary()).toBe('7 painted in a worker (53100 ms)'); // the bank's own clock saw the 47 s
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("a set of three 512 x 512 maps keeps its worker through the failure of 27 Nov, and through 89 turns each held up 47 s: its late answer lands once", async () => {
  vi.useFakeTimers();
  try {
    expect(paintWait('check@512')).toBe(3 * WORKER_PAINT_MS);
    const keys: PaintKey[] = ['check@512', 'groove', 'paper'];
    const want = new Map(keys.map((k) => [k, fnv(paintAll(k))]));
    for (const holds of [1, paintWait('check@512') / WORKER_TURN_MS - 1]) {
      const { worker, n, asked, answer } = heldWorker();
      let rests = 0;
      const bank = new TextureBank({ worker, now: () => Date.now(), rest: async () => void rests++ });
      const heard: PaintKey[] = [];
      for (const key of keys) bank.whenReady(key, (d) => fnv(d) === want.get(key) && heard.push(key));
      let done = false;
      void bank.prepare(keys).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(asked.length).toBe(1); // the set is asked of the worker
      // The page's thread is held up 47 s before each of `holds` turns, the worker's answer waiting all the while.
      for (let t = 0; t < holds; t++) {
        vi.setSystemTime(Date.now() + 47_000);
        await vi.advanceTimersToNextTimerAsync();
      }
      expect(n.closes, `${holds} held`).toBe(0); // still waited for: its wait is ninety turns, not thirty
      expect(bank.ready('check@512'), `${holds} held`).toBeNull();
      answer(0);
      // The rest are each answered 1 s after they are asked, the page free.
      for (let i = 1; i < keys.length; i++) {
        await vi.advanceTimersByTimeAsync(1000);
        answer(i);
      }
      await vi.advanceTimersByTimeAsync(0);
      expect(done, `${holds} held`).toBe(true);
      expect(bank.from, `${holds} held`).toEqual({ cache: 0, worker: keys.length, slices: 0 });
      expect(n, `${holds} held`).toEqual({ starts: 1, paints: keys, closes: 1 }); // kept for every texture, closed when done
      expect(rests, `${holds} held`).toBe(0); // nothing painted on the page's thread
      expect(heard, `${holds} held`).toEqual(keys); // each landed once, the set's bytes its own
      expect(vi.getTimerCount()).toBe(0);
    }
  } finally {
    vi.useRealTimers();
  }
});

test("a worker that never answers is given up after WORKER_PAINT_MS of the page's free time: thirty turns, whether each came on time or after the page was held up 47 s", async () => {
  vi.useFakeTimers();
  try {
    expect(WORKER_PAINT_MS / WORKER_TURN_MS).toBe(30);
    for (const held of [false, true]) {
      const { worker, n } = heldWorker();
      const { now, rest } = clock();
      const bank = new TextureBank({ worker, now, rest });
      let done = false;
      void bank.prepare(['groove', 'paper', 'grass']).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(0);
      for (let turn = 1; turn <= WORKER_PAINT_MS / WORKER_TURN_MS; turn++) {
        expect(done, `held ${held}, turn ${turn}`).toBe(false); // still waiting on the worker
        expect(n.closes).toBe(0);
        expect(bank.ready('groove')).toBeNull();
        if (held) {
          vi.setSystemTime(Date.now() + 47_000);
          await vi.advanceTimersToNextTimerAsync();
        } else {
          await vi.advanceTimersByTimeAsync(WORKER_TURN_MS);
        }
      }
      await vi.advanceTimersByTimeAsync(0);
      expect(done, `held ${held}`).toBe(true); // the rest went to slices at once
      expect(n).toEqual({ starts: 1, paints: ['groove'], closes: 1 });
      for (const name of ['groove', 'paper', 'grass'] as const) expect(fnv(bank.ready(name)!), name).toBe(PINNED[name]);
      expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 3 });
      expect(vi.getTimerCount()).toBe(0);
    }
  } finally {
    vi.useRealTimers();
  }
});

/** A rest for the page's idle moments, one each 16 ms of the fake timers, counting how many were asked for. */
function timedRest() {
  const r = { asked: 0, rest: () => new Promise<void>((done) => (r.asked++, setTimeout(done, 16))) };
  return r;
}

test('an answer that comes after the worker was given up, while its texture is painted in slices, is used: the slices stop, it is settled once, and the worker that came back is asked for the next', async () => {
  vi.useFakeTimers();
  try {
    const { worker, n, answer } = heldWorker();
    const { now } = clock();
    const r = timedRest();
    const bank = new TextureBank({ worker, now, rest: r.rest });
    const heard: Uint8Array[] = [];
    bank.whenReady('grass', (d) => heard.push(d));
    let done = false;
    void bank.prepare(['grass', 'groove']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS); // given up: 'grass' is painted in slices now
    await vi.advanceTimersByTimeAsync(3 * 16);
    expect(r.asked).toBe(4); // three slices in, the fourth waiting for its idle moment
    expect(bank.ready('grass')).toBeNull();
    expect(n.closes).toBe(0); // kept open for its answer
    const late = paintAll('grass');
    const restsBefore = r.asked;
    answer(0, late);
    await vi.advanceTimersByTimeAsync(0);
    expect(bank.ready('grass')).toBe(late); // the worker's own bytes, not the slices'
    expect(heard).toEqual([late]);
    expect(n.closes).toBe(0); // it fit: the worker was only slow, and is kept for the next texture
    expect(bank.from).toEqual({ cache: 0, worker: 1, slices: 0 });
    expect(bank.summary()).toMatch(/^1 painted in a worker, the worker came back 1 time after a slow paint \(\d+ ms\)$/);
    expect(n.paints).toEqual(['grass', 'groove']); // asked for 'groove': it came back
    answer(1);
    await vi.runAllTimersAsync();
    expect(done).toBe(true);
    expect(n).toEqual({ starts: 1, paints: ['grass', 'groove'], closes: 1 }); // closed when the run ended
    expect(bank.from).toEqual({ cache: 0, worker: 2, slices: 0 });
    expect(bank.revived).toBe(1);
    expect(fnv(bank.ready('groove')!)).toBe(PINNED.groove);
    expect(bank.ready('grass')).toBe(late); // settled once: the slices' bytes, had they finished, were not put in
    expect(heard).toEqual([late]);
    // The slices for 'grass' stopped, and 'groove' was never sliced: no idle moment was asked for after its answer.
    expect(r.asked - restsBefore).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('a late answer of the wrong length or a failure is dropped, and the worker is closed as it comes', async () => {
  vi.useFakeTimers();
  try {
    for (const when of ['of the wrong length', 'a failure'] as const) {
      const { worker, n, answer, fail } = heldWorker();
      const { now } = clock();
      const r = timedRest();
      const bank = new TextureBank({ worker, now, rest: r.rest });
      const heard: Uint8Array[] = [];
      bank.whenReady('grass', (d) => heard.push(d));
      let done = false;
      void bank.prepare(['grass', 'groove']).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS); // given up: 'grass' is painted in slices now
      await vi.advanceTimersByTimeAsync(3 * 16);
      if (when === 'of the wrong length') answer(0, new Uint8Array(16));
      else fail(0); // the worker fails after it was given up
      const sliced = bank.ready('grass');
      expect(n.closes, when).toBe(0);
      await vi.advanceTimersByTimeAsync(0);
      expect(n.closes, when).toBe(1); // its answer is in: closed now, while prepare goes on
      expect(done, when).toBe(false);
      expect(bank.ready('grass'), when).toBe(sliced); // the answer was not put in
      await vi.runAllTimersAsync();
      expect(done, when).toBe(true);
      expect(n, when).toEqual({ starts: 1, paints: ['grass'], closes: 1 });
      expect(bank.from, when).toEqual({ cache: 0, worker: 0, slices: 2 });
      for (const name of ['grass', 'groove'] as const) expect(fnv(bank.ready(name)!), `${when}: ${name}`).toBe(PINNED[name]);
      expect(heard.length, when).toBe(1); // settled once
      expect(heard[0], when).toBe(bank.ready('grass'));
    }
  } finally {
    vi.useRealTimers();
  }
});

// A worker that was only slow comes back: its late answer fits, and the next key is asked of it, with more patience.

test('a worker that answers late, before the next key begins, comes back: the next key is painted there, and the count is one', async () => {
  vi.useFakeTimers();
  try {
    const { worker, n, asked, answer } = heldWorker();
    const r = timedRest();
    const bank = new TextureBank({ worker, now: clock().now, rest: r.rest });
    let done = false;
    void bank.prepare(['grass', 'groove']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS + 3 * 16); // 'grass' missed its wait and is in slices
    expect(asked.length).toBe(1);
    expect(bank.revived).toBe(0);
    answer(0); // slow, not broken
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.map((a) => a.name)).toEqual(['grass', 'groove']); // 'groove' goes to the worker, not to slices
    const slicesAsked = r.asked;
    await vi.advanceTimersByTimeAsync(1000);
    answer(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(r.asked).toBe(slicesAsked); // none painted on this thread for 'groove'
    expect(fnv(bank.ready('groove')!)).toBe(PINNED.groove);
    expect(bank.from).toEqual({ cache: 0, worker: 2, slices: 0 }); // 'grass' by its late answer, 'groove' by the worker
    expect(bank.revived).toBe(1);
    expect(n).toEqual({ starts: 1, paints: ['grass', 'groove'], closes: 1 }); // closed once, at the run's end
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('a late answer that comes after its texture was painted in slices is dropped (settled once), and the worker still comes back for the next key to begin', async () => {
  vi.useFakeTimers();
  try {
    const { worker, n, asked, answer } = heldWorker();
    const r = timedRest();
    const bank = new TextureBank({ worker, now: clock().now, rest: r.rest });
    const heard: Uint8Array[] = [];
    bank.whenReady('grass', (d) => heard.push(d));
    let done = false;
    void bank.prepare(['grass', 'groove', 'paper']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS);
    while (!bank.ready('grass')) await vi.advanceTimersByTimeAsync(16);
    const sliced = bank.ready('grass')!;
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 1 });
    expect(n.closes).toBe(0);
    // 'groove' began at once, in slices (no answer yet); the late answer for 'grass' comes while they paint it.
    answer(0, paintAll('grass'));
    await vi.advanceTimersByTimeAsync(0);
    expect(bank.ready('grass')).toBe(sliced); // the late bytes were dropped
    expect(n.closes).toBe(0); // and the worker not closed
    while (!bank.ready('groove')) await vi.advanceTimersByTimeAsync(16);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.map((a) => a.name)).toEqual(['grass', 'paper']); // 'paper', the next to begin, is asked of it
    answer(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(bank.ready('grass')).toBe(sliced);
    expect(heard).toEqual([sliced]); // settled once
    expect(bank.from).toEqual({ cache: 0, worker: 1, slices: 2 });
    expect(bank.revived).toBe(1);
    expect(n).toEqual({ starts: 1, paints: ['grass', 'paper'], closes: 1 });
  } finally {
    vi.useRealTimers();
  }
});

test('a worker that never answers stays given up: the rest are sliced, nothing comes back, and it is closed at the run\'s end', async () => {
  vi.useFakeTimers();
  try {
    const { worker, n } = heldWorker();
    const bank = new TextureBank({ worker, now: clock().now, rest: timedRest().rest });
    let done = false;
    void bank.prepare(['groove', 'paper', 'grass']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS);
    expect(n.closes).toBe(0);
    await vi.runAllTimersAsync();
    expect(done).toBe(true);
    expect(n).toEqual({ starts: 1, paints: ['groove'], closes: 1 });
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 3 });
    expect(bank.revived).toBe(0);
    expect(bank.summary()).toMatch(/^3 painted in slices on the page's thread \(\d+ ms\)$/);
  } finally {
    vi.useRealTimers();
  }
});

test('a worker whose answer after its wait is a failure or of the wrong length is closed and not asked again: the next keys are sliced', async () => {
  vi.useFakeTimers();
  try {
    for (const when of ['of the wrong length', 'a failure'] as const) {
      const { worker, n, asked, answer, fail } = heldWorker();
      const r = timedRest();
      const bank = new TextureBank({ worker, now: clock().now, rest: r.rest });
      let done = false;
      void bank.prepare(['grass', 'groove', 'paper']).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS + 3 * 16);
      if (when === 'of the wrong length') answer(0, new Uint8Array(16));
      else fail(0);
      await vi.advanceTimersByTimeAsync(0);
      expect(n.closes, when).toBe(1); // as the answer came
      await vi.runAllTimersAsync();
      expect(done, when).toBe(true);
      expect(asked.length, when).toBe(1); // never asked again
      expect(n, when).toEqual({ starts: 1, paints: ['grass'], closes: 1 });
      expect(bank.from, when).toEqual({ cache: 0, worker: 0, slices: 3 });
      expect(bank.revived, when).toBe(0);
    }
    // A painter that threw still throws, and its worker is well: it is asked the rest at ×1, as before.
    const n = { paints: [] as PaintKey[], closes: 0 };
    const threw = (): PaintWorker => ({
      paint: async (key) => (n.paints.push(key), key === 'paper' ? Promise.reject(new PainterError('paper threw')) : { data: paintAll(key), cached: false }),
      close: () => void n.closes++,
    });
    const bank = new TextureBank({ worker: threw, now: clock().now, rest: timedRest().rest });
    const preparing = bank.prepare(['paper', 'groove']);
    await vi.runAllTimersAsync();
    await preparing;
    expect(bank.ready('paper')).toBeNull();
    expect(n).toEqual({ paints: ['paper', 'groove'], closes: 1 });
    expect(bank.revived).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('patience grows with each comeback: the waits are x1, x2, x4, x8, then stay at x8; a new run starts at x1 again', async () => {
  vi.useFakeTimers();
  try {
    expect(WORKER_PATIENCE_MAX).toBe(8);
    const keys = LEGACY_NAMES.slice(0, 6);
    const { worker, n, asked, answer } = heldWorker();
    const r = timedRest();
    const bank = new TextureBank({ worker, now: clock().now, rest: r.rest });
    let done = false;
    void bank.prepare(keys).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    const times = [1, 2, 4, 8, 8, 8];
    for (let i = 0; i < keys.length; i++) {
      expect(asked.length, `key ${i}`).toBe(i + 1);
      const wait = WORKER_PAINT_MS * times[i];
      const slices = r.asked;
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(r.asked, `key ${i} still waited for at ${times[i]}x`).toBe(slices); // no slice yet
      await vi.advanceTimersByTimeAsync(1);
      expect(r.asked, `key ${i} given up at ${times[i]}x`).toBeGreaterThan(slices); // its slices begin
      answer(i); // slow, then fit
      await vi.advanceTimersByTimeAsync(0);
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(bank.revived).toBe(keys.length - 1); // the last key's comeback found no key to ask
    expect(bank.from).toEqual({ cache: 0, worker: keys.length, slices: 0 });
    expect(n.closes).toBe(1);
    // A new run (a prepare after the last ended) has a fresh worker at x1.
    const slices = r.asked;
    void bank.prepare([LEGACY_NAMES[6]]);
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS - 1);
    expect(n.paints.length).toBe(keys.length + 1);
    expect(r.asked).toBe(slices);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.asked).toBeGreaterThan(slices);
    answer(keys.length);
    await vi.runAllTimersAsync();
    expect(bank.revived).toBe(keys.length - 1);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("no double ask: while a worker's late answer is outstanding the next key goes to slices, and the worker is not asked until it has answered", async () => {
  vi.useFakeTimers();
  try {
    const { worker, n, asked, answer } = heldWorker();
    const r = timedRest();
    const bank = new TextureBank({ worker, now: clock().now, rest: r.rest });
    let done = false;
    void bank.prepare(['grass', 'groove', 'paper']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS);
    while (!bank.ready('groove')) await vi.advanceTimersByTimeAsync(16); // 'grass' and then 'groove' sliced, no answer yet
    expect(asked.length).toBe(1); // never asked for 'groove' while 'grass' was outstanding
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 2 });
    answer(0, paintAll('grass')); // 'paper' is in slices by now: it is not interrupted
    await vi.runAllTimersAsync();
    expect(done).toBe(true);
    expect(n).toEqual({ starts: 1, paints: ['grass'], closes: 1 });
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 3 });
    expect(bank.revived).toBe(0); // it came back too late for any key
  } finally {
    vi.useRealTimers();
  }
});

test("a worker's cache whose read fails, or that will not open, is passed by (the key is painted there); prepare never rejects", async () => {
  const failing: PaintCache = { get: () => Promise.reject(new Error('gone')), put: () => Promise.reject(new Error('gone')) };
  const { now, rest } = clock();
  const a = new TextureBank({ worker: cachingWorker(Promise.resolve(failing)).worker, now, rest });
  await expect(a.prepare(['groove'])).resolves.toBeUndefined();
  expect(fnv(a.ready('groove')!)).toBe(PINNED.groove);
  expect(a.from).toEqual({ cache: 0, worker: 1, slices: 0 });
  const b = new TextureBank({ worker: cachingWorker(Promise.reject(new Error('never'))).worker, now, rest });
  await expect(b.prepare(['groove'])).resolves.toBeUndefined();
  expect(fnv(b.ready('groove')!)).toBe(PINNED.groove);
  expect(b.from).toEqual({ cache: 0, worker: 1, slices: 0 });
  // A name no painter knows (a bug) leaves that one unpainted, and the rest go on.
  const c = new TextureBank({ worker: null, now, rest });
  await expect(c.prepare(['bogus' as PaintName, 'groove'])).resolves.toBeUndefined();
  expect(c.ready('bogus' as PaintName)).toBeNull();
  expect(fnv(c.ready('groove')!)).toBe(PINNED.groove);
});

test('whenReady answers at once for bytes in hand, later for bytes still being painted', async () => {
  const { now, rest } = clock();
  let release: () => void = () => {};
  const held = new Promise<void>((done) => (release = done));
  const worker = (): PaintWorker => ({ paint: async (name) => (await held, { data: paintAll(name), cached: false }), close() {} });
  const bank = new TextureBank({ worker, now, rest });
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
  const b = new TextureBank({ worker: () => ({ paint: async (n) => ({ data: again(n), cached: false }), close() {} }), now, rest });
  await b.prepare(['groove']);
  await b.prepare(['groove']);
  expect(again).toHaveBeenCalledTimes(1);
});

test('a key asked for twice is painted once: twice in one list, in two prepares at once, or again once it is in hand', async () => {
  const { cache, gets, puts } = memoryCache();
  const { worker, n } = cachingWorker(Promise.resolve(cache));
  const { now, rest } = clock();
  const bank = new TextureBank({ worker, now, rest });
  const heard: number[] = [];
  bank.whenReady('check@64', (d) => heard.push(d.length));
  await Promise.all([bank.prepare(['check@64', 'groove', 'check@64']), bank.prepare(['groove', 'check@64'])]);
  await bank.prepare(['check@64', 'groove']);
  await new Promise((done) => setTimeout(done, 5)); // the last write is made a task after its answer
  expect(n).toEqual({ starts: 1, paints: ['check@64', 'groove'], closes: 1 });
  expect(gets).toEqual(['check@64', 'groove']);
  expect(puts).toEqual(['check@64', 'groove']);
  expect(heard).toEqual([64 * 64 * 4 * 3]); // its whole set, once
  expect(fnv(bank.ready('check@64')!)).toBe(fnv(paintAll('check@64')));
  expect(fnv(bank.ready('groove')!)).toBe(PINNED.groove);
  expect(bank.from).toEqual({ cache: 0, worker: 2, slices: 0 });
});

test("a set's bytes are checked against its whole shape: an answer of one map only, painted or read, is refused", async () => {
  const { length } = paintAll('check@32');
  const { now, rest } = clock();
  const bank = new TextureBank({ worker: () => ({ paint: async () => ({ data: new Uint8Array(32 * 32 * 4), cached: true }), close() {} }), now, rest });
  await bank.prepare(['check@32']);
  expect(bank.ready('check@32')!.length).toBe(length);
  expect(length).toBe(32 * 32 * 4 * 3);
  expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 1 });
});

test('the worker gets longer for more bytes', () => {
  expect(paintWait('stone')).toBe(WORKER_PAINT_MS);
  expect(paintWait('check@64')).toBe(WORKER_PAINT_MS); // never less
  expect(paintWait('bigprobe@1024' as PaintKey, { w: 1024, h: 1024, maps: 3 })).toBe(WORKER_PAINT_MS * 12);
  expect(paintWait('check@512')).toBe(WORKER_PAINT_MS * 3); // three maps of 512 x 512
  expect(paintWait('check@256')).toBe(WORKER_PAINT_MS); // three of 256 x 256: under one of 512 x 512
  for (const name of LEGACY_NAMES) expect(paintWait(name), name).toBe(WORKER_PAINT_MS); // none of the seven is over 512 x 512
});

test("a big set's worker is waited for in proportion, in the page's free time: kept when it answers within, given up after", async () => {
  vi.useFakeTimers();
  try {
    const wait = paintWait('check@512');
    expect(wait / WORKER_TURN_MS).toBe(90);
    // It answers at 2.5 waits of a texture: its own wait is three, so it is kept.
    const kept = heldWorker();
    const a = new TextureBank({ worker: kept.worker, ...clock() });
    let doneA = false;
    void a.prepare(['check@512']).then(() => (doneA = true));
    await vi.advanceTimersByTimeAsync(2.5 * WORKER_PAINT_MS);
    expect(kept.n.closes).toBe(0);
    kept.answer(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(doneA).toBe(true);
    expect(a.from).toEqual({ cache: 0, worker: 1, slices: 0 });
    expect(vi.getTimerCount()).toBe(0);
    // It never answers: given up on the ninetieth turn, and painted in slices.
    const silent = heldWorker();
    const b = new TextureBank({ worker: silent.worker, ...clock() });
    let doneB = false;
    void b.prepare(['check@512']).then(() => (doneB = true));
    await vi.advanceTimersByTimeAsync(wait - 1);
    expect(doneB).toBe(false);
    expect(silent.n.closes).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await vi.runAllTimersAsync();
    expect(doneB).toBe(true);
    expect(silent.n).toEqual({ starts: 1, paints: ['check@512'], closes: 1 });
    expect(b.from).toEqual({ cache: 0, worker: 0, slices: 1 });
    expect(b.ready('check@512')!.length).toBe(paintShape('check@512').w * paintShape('check@512').h * 4 * 3);
  } finally {
    vi.useRealTimers();
  }
});

/** Lets every promise and timer of the moment run: the bank's awaits, a worker's answer. */
const settle = (): Promise<void> => new Promise((done) => setImmediate(done));

test('a cancelled whenReady never fires; the others for that key still do, and a cancel twice or after it fired does nothing', async () => {
  const { worker } = countingWorker();
  const bank = new TextureBank({ worker, ...clock() });
  const heard: string[] = [];
  const cancelA = bank.whenReady('groove', () => heard.push('a'));
  bank.whenReady('groove', () => heard.push('b'));
  const cancelC = bank.whenReady('groove', () => heard.push('c'));
  cancelA();
  cancelA();
  await bank.prepare(['groove']);
  expect(heard).toEqual(['b', 'c']);
  cancelC(); // after it fired
  const cancelD = bank.whenReady('groove', () => heard.push('d')); // in hand: at once
  expect(heard).toEqual(['b', 'c', 'd']);
  cancelD();
  expect(heard).toEqual(['b', 'c', 'd']);
});

test("one bank, one worker (P18): a prepare while another is at work is painted by that worker, after its keys, and waits for its own; one after it is done starts a worker again, never two at once", async () => {
  const held = heldWorker();
  let open = 0, most = 0;
  const worker = (): PaintWorker => {
    const w = held.worker();
    most = Math.max(most, ++open);
    return { paint: w.paint, close: () => (open--, w.close()) };
  };
  const bank = new TextureBank({ worker, ...clock() });
  const done: string[] = [];
  void bank.prepare(LEGACY_NAMES).then(() => done.push('legacy')); // main.ts, at the page's start
  await settle();
  void bank.prepare(['check@64', 'groove']).then(() => done.push('sets')); // groove is the first prepare's
  void bank.prepare(['groove']).then(() => done.push('groove'));
  for (let i = 0; i < LEGACY_NAMES.length; i++) {
    await settle();
    expect(held.asked.length).toBe(i + 1); // one at a time
    held.answer(i);
  }
  await settle();
  expect(done).toEqual(['groove', 'legacy']); // groove's own prepare waited for it, though another asked first
  held.answer(LEGACY_NAMES.length);
  await settle();
  expect(done).toEqual(['groove', 'legacy', 'sets']);
  expect(held.n).toEqual({ starts: 1, paints: [...LEGACY_NAMES, 'check@64'], closes: 1 });
  expect(fnv(bank.ready('check@64')!)).toBe(fnv(paintAll('check@64')));
  const later = bank.prepare(['check@32']);
  await settle();
  held.answer(LEGACY_NAMES.length + 1);
  await later;
  expect(held.n.starts).toBe(2);
  expect(most).toBe(1);
  expect(open).toBe(0);
});

test('free lets a key go: its bytes, a paint not yet begun, or one in the worker as it lands; asked again it is got again; one a whenReady waits for is kept', async () => {
  const { worker, n, asked, answer } = heldWorker();
  const bank = new TextureBank({ worker, ...clock() });
  const all = bank.prepare(['groove', 'paper', 'grass']);
  await settle();
  answer(0);
  await settle();
  expect(bank.ready('groove')).not.toBeNull();
  bank.free('groove');
  expect(bank.ready('groove')).toBeNull();
  expect(asked.map((a) => a.name)).toEqual(['groove', 'paper']); // paper in the worker, grass not begun
  bank.free('grass');
  bank.free('paper');
  answer(1);
  await all; // nothing left to wait for
  await settle();
  expect(bank.ready('paper')).toBeNull(); // dropped as it landed
  expect(bank.ready('grass')).toBeNull();
  expect(n.paints).toEqual(['groove', 'paper']); // grass never begun
  const again = bank.prepare(['groove']); // asked again: of the worker, which has it in its cache by now
  await settle();
  answer(2, undefined, true);
  await again;
  expect(fnv(bank.ready('groove')!)).toBe(PINNED.groove);
  expect(bank.from.cache).toBe(1);
  const heard: number[] = [];
  bank.whenReady('stone', (d) => heard.push(d.length));
  const stone = bank.prepare(['stone']);
  await settle();
  bank.free('stone'); // someone waits for it: kept
  answer(3);
  await stone;
  expect(heard).toEqual([512 * 512 * 4]);
  expect(bank.ready('stone')).not.toBeNull();
  bank.free('nosuch' as PaintName); // a key never asked for: nothing
});

test('withdraw drops a queued key nothing asks for: never begun, its prepare resolves, and asked again it is got again', async () => {
  const { worker, n, answer } = heldWorker();
  const bank = new TextureBank({ worker, ...clock() });
  let first = false, second = false;
  void bank.prepare(['groove']).then(() => (first = true)); // in the worker
  await settle();
  void bank.prepare(['paper', 'grass']).then(() => (second = true)); // queued behind it
  expect(bank.withdraw('paper')).toBe(true);
  expect(bank.withdraw('paper')).toBe(false); // gone: a second withdraw does nothing
  answer(0);
  await settle();
  expect(first).toBe(true);
  expect(n.paints).toEqual(['groove', 'grass']); // paper never begun: grass is next
  expect(second).toBe(false); // grass still to come
  answer(1);
  await settle();
  expect(second).toBe(true);
  expect(bank.ready('paper')).toBeNull();
  const again = bank.prepare(['paper']);
  await settle();
  answer(2);
  await again;
  expect(n.paints).toEqual(['groove', 'grass', 'paper']);
  expect(fnv(bank.ready('paper')!)).toBe(PINNED.paper);
});

test('withdraw never touches a key at work, one a whenReady waits for, one in hand, or one never asked', async () => {
  const { worker, n, answer } = heldWorker();
  const bank = new TextureBank({ worker, ...clock() });
  const heard: number[] = [];
  bank.whenReady('paper', (d) => heard.push(d.length));
  void bank.prepare(['groove', 'paper', 'grass']);
  await settle();
  expect(bank.withdraw('groove')).toBe(false); // started: it finishes and is kept
  expect(bank.withdraw('paper')).toBe(false); // queued, but a whenReady asks for it
  answer(0);
  await settle();
  expect(fnv(bank.ready('groove')!)).toBe(PINNED.groove);
  expect(bank.withdraw('groove')).toBe(false); // in hand
  answer(1);
  await settle();
  expect(heard).toEqual([paintAll('paper').length]); // painted for its whenReady
  answer(2);
  await settle();
  expect(n.paints).toEqual(['groove', 'paper', 'grass']);
  expect(bank.withdraw('stone')).toBe(false); // never asked for
  expect(bank.withdraw('nosuch' as PaintName)).toBe(false);
});

test("withdraw of a key a whenReady gave up on (cancelled) drops it: a cancelled ask is no ask", async () => {
  const { worker, n, answer } = heldWorker();
  const bank = new TextureBank({ worker, ...clock() });
  void bank.prepare(['groove']);
  await settle();
  const cancel = bank.whenReady('paper', () => undefined);
  void bank.prepare(['paper']);
  cancel();
  expect(bank.withdraw('paper')).toBe(true);
  answer(0);
  await settle();
  expect(n.paints).toEqual(['groove']);
});

test("a painter that throws fails its key alone (P18): its whenReady hears so, prepare resolves, the worker paints the rest, and the key is not tried again", async () => {
  const n = { starts: 0, paints: [] as PaintKey[], closes: 0 };
  const worker = (): PaintWorker => {
    n.starts++;
    return {
      paint: async (key) => {
        n.paints.push(key);
        if (key === 'paper') throw new PainterError('paper: a painter threw');
        return { data: paintAll(key), cached: false };
      },
      close: () => void n.closes++,
    };
  };
  const { now, rest, sliceLengths } = clock();
  const bank = new TextureBank({ worker, now, rest });
  const heard: string[] = [];
  bank.whenReady('paper', () => heard.push('painted'), () => heard.push('failed'));
  await expect(bank.prepare(['groove', 'paper', 'grass'])).resolves.toBeUndefined();
  expect(heard).toEqual(['failed']);
  expect(bank.ready('paper')).toBeNull();
  expect(n).toEqual({ starts: 1, paints: ['groove', 'paper', 'grass'], closes: 1 }); // the worker was kept
  expect(sliceLengths).toEqual([]); // and nothing was painted on the page's thread
  expect(bank.from).toEqual({ cache: 0, worker: 2, slices: 0 });
  await bank.prepare(['paper']);
  bank.whenReady('paper', () => heard.push('painted'), () => heard.push('failed again'));
  expect(heard).toEqual(['failed', 'failed again']); // at once
  expect(n.paints.length).toBe(3);
  // On the page's thread, a key no painter knows fails the same way.
  const here = new TextureBank({ worker: null, ...clock() });
  const failed = vi.fn();
  here.whenReady('bogus' as PaintName, () => {}, failed);
  await here.prepare(['bogus' as PaintName, 'groove']);
  expect(failed).toHaveBeenCalledTimes(1);
  expect(fnv(here.ready('groove')!)).toBe(PINNED.groove);
});

test("the dev console's line counts a run's time as each key is in: the textures' prepare sees theirs while a set still paints on its worker", async () => {
  // A worker that has the seven in its cache, and holds the set until answered.
  const held = heldWorker();
  const legacyNames: readonly PaintKey[] = LEGACY_NAMES;
  const worker = (): PaintWorker => {
    const w = held.worker();
    return { ...w, paint: (key) => (legacyNames.includes(key) ? Promise.resolve({ data: paintAll(key), cached: true }) : w.paint(key)) };
  };
  const answer = held.answer;
  let t = 0;
  const bank = new TextureBank({ worker, now: () => (t += 5), rest: async () => {} });
  const ms = (line: string): number => Number(/\((\d+) ms\)$/.exec(line)![1]);
  let line = '';
  const legacy = bank.prepare(LEGACY_NAMES).then(() => (line = bank.summary())); // main.ts's line
  const sets = bank.prepare(['check@64']); // joins the same run, held in the worker
  await legacy;
  expect(line).toMatch(/^7 cached \(\d+ ms\)$/);
  expect(ms(line)).toBeGreaterThan(0);
  await settle();
  answer(0);
  await sets;
  expect(ms(bank.summary())).toBeGreaterThan(ms(line));
});

test("the session's bank: none until one is started", () => {
  expect(sessionBank()).toBeNull();
  const { now, rest } = clock();
  const bank = startSessionBank({ worker: null, now, rest });
  expect(sessionBank()).toBe(bank);
});

/**
 * A renderer in miniature for the pacer: textures released to it wait for a draw, and a draw uploads every waiting one
 * the scene shows (three calls Texture.onUpdate as it uploads one). Frames come only when `frame()` runs them; a draw
 * comes only when `draw()` is called, as the game's frame-rate limit or a held view decides.
 */
function stage() {
  const frames: (() => void)[] = [];
  let draws = 0;
  const waiting: { name: string; uploaded: () => void }[] = [];
  const hidden = new Set<string>(), released: string[] = [], uploads: number[] = [];
  const pacer = new UploadPacer(() => draws, (fn) => frames.push(fn));
  return {
    pacer, hidden, released, uploads, frames,
    add(name: string, cost?: number) {
      pacer.add((uploaded) => {
        released.push(name);
        waiting.push({ name, uploaded });
      }, cost);
    },
    frame() {
      for (const fn of frames.splice(0)) fn();
    },
    draw() {
      draws++;
      let n = 0;
      for (let i = waiting.length - 1; i >= 0; i--) {
        if (hidden.has(waiting[i].name)) continue;
        waiting[i].uploaded();
        waiting.splice(i, 1);
        n++;
      }
      uploads.push(n);
    },
  };
}

test('the constants of the pacing', () => {
  expect(UPLOADS_PER_DRAW).toBe(2);
  expect(UPLOAD_WAIT_DRAWS).toBe(3);
});

test('the pacer spends at most UPLOADS_PER_DRAW of cost a draw; a dearer one goes alone', () => {
  const s = stage();
  for (let i = 0; i < 9; i++) s.add(`q${i}`, 0.25);
  s.add('big', 3);
  s.add('one', 1.5);
  s.add('two', 1);
  s.add('half', 0.5);
  s.add('plain'); // cost 1, as every legacy texture
  const draws: string[][] = [];
  for (let f = 0; f < 20 && s.frames.length > 0; f++) {
    const from = s.released.length;
    s.frame();
    s.draw();
    if (s.released.length > from) draws.push(s.released.slice(from));
  }
  expect(draws).toEqual([
    ['q0', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'], ['q8'], ['big'], ['one'], ['two', 'half'], ['plain'],
  ]);
  expect(s.frames).toEqual([]);
});

test('uploads are paced by draws, not frames: at most two on any draw when the game draws every other frame', () => {
  for (const drawFirst of [false, true]) {
    const s = stage();
    for (const name of LEGACY_NAMES) s.add(name);
    expect(s.released).toEqual([]); // nothing before a frame
    for (let f = 1; f <= 40; f++) {
      const draws = f % 2 === 0; // a 30 fps limit on a 60 Hz display
      if (draws && drawFirst) s.draw();
      s.frame();
      if (draws && !drawFirst) s.draw();
    }
    expect(s.released).toEqual(LEGACY_NAMES);
    expect(Math.max(...s.uploads)).toBe(UPLOADS_PER_DRAW);
    expect(s.uploads.reduce((a, b) => a + b, 0)).toBe(7);
    expect(s.frames).toEqual([]); // no frame asked for once all are up
  }
});

test('a texture nothing draws holds the ones after it back for UPLOAD_WAIT_DRAWS draws, no more', () => {
  const s = stage();
  s.hidden.add('paper').add('burrow'); // no page in view, no burrows
  for (const name of LEGACY_NAMES) s.add(name);
  let f = 0;
  while (s.frames.length > 0 && f < 100) {
    s.frame();
    s.draw();
    f++;
  }
  expect(s.released).toEqual(LEGACY_NAMES);
  expect(Math.max(...s.uploads)).toBeLessThanOrEqual(UPLOADS_PER_DRAW);
  expect(s.uploads.reduce((a, b) => a + b, 0)).toBe(5); // the two nothing draws are still waiting for a draw to show them
  // Pairs: stone+floor, grass+groove, burrow+vine (burrow unseen: 3 draws), paper (unseen: 3 draws).
  expect(f).toBeLessThanOrEqual(4 + UPLOAD_WAIT_DRAWS * 2);
});

test('a held view that does not draw gets no more than the first pair until it draws again', () => {
  const s = stage();
  for (const name of LEGACY_NAMES) s.add(name);
  for (let f = 0; f < 50; f++) s.frame(); // paused: frames, no draws
  expect(s.released).toEqual(['stone', 'floor']);
  for (let f = 0; f < 20; f++) {
    s.draw(); // now and then a redraw
    for (let k = 0; k < 5; k++) s.frame();
  }
  expect(s.released).toEqual(LEGACY_NAMES);
  expect(Math.max(...s.uploads)).toBe(UPLOADS_PER_DRAW);
  expect(s.frames).toEqual([]);
});

test('without a draw count (Node), each frame counts as a draw; one that throws does not hold up the rest', () => {
  const frames: (() => void)[] = [];
  const pacer = new UploadPacer(null, (fn) => frames.push(fn));
  const taken: number[] = [];
  pacer.add(() => {
    throw new Error('upload');
  });
  for (let i = 1; i <= 3; i++) pacer.add(() => taken.push(i));
  expect(() => frames.shift()!()).toThrow('upload');
  expect(taken).toEqual([1]);
  let f = 0;
  while (frames.length > 0 && f < 20) {
    frames.shift()!();
    f++;
  }
  expect(taken).toEqual([1, 2, 3]); // nothing uploaded them: each pair went ahead after UPLOAD_WAIT_DRAWS frames
  expect(f).toBe(2 * UPLOAD_WAIT_DRAWS);
});

test('while held, no texture is released however many draws go by, and the frame keeps being asked for', () => {
  const s = stage();
  let held = true;
  s.pacer.holdWhile(() => held);
  for (const name of LEGACY_NAMES) s.add(name);
  for (let f = 0; f < 4 * UPLOAD_WAIT_DRAWS; f++) {
    s.frame();
    s.draw();
  }
  expect(s.released).toEqual([]); // draws advanced by well over UPLOAD_WAIT_DRAWS: nothing went
  expect(s.frames).toHaveLength(1); // still asking for the next frame
  held = false;
  s.frame();
  expect(s.released).toEqual(['stone', 'floor']);
});

test('after the hold lifts the queue goes on in order, at most UPLOADS_PER_DRAW of cost a draw', () => {
  const s = stage();
  let held = true;
  s.pacer.holdWhile(() => held);
  for (const name of LEGACY_NAMES) s.add(name);
  for (let f = 0; f < 5; f++) {
    s.frame();
    s.draw();
  }
  held = false;
  for (let f = 0; f < 40 && s.frames.length > 0; f++) {
    s.frame();
    s.draw();
  }
  expect(s.released).toEqual(LEGACY_NAMES);
  expect(Math.max(...s.uploads)).toBe(UPLOADS_PER_DRAW);
  expect(s.uploads.reduce((a, b) => a + b, 0)).toBe(7);
  expect(s.frames).toEqual([]);
});

test('a pair released just before the hold is still waited for after it: the draws during the hold do not count', () => {
  const s = stage();
  let held = false;
  s.pacer.holdWhile(() => held);
  s.hidden.add('stone').add('floor'); // nothing draws the first pair, so it is never uploaded
  for (const name of LEGACY_NAMES) s.add(name);
  s.frame();
  expect(s.released).toEqual(['stone', 'floor']);
  held = true;
  for (let f = 0; f < 4 * UPLOAD_WAIT_DRAWS; f++) {
    s.draw();
    s.frame();
  }
  expect(s.released).toEqual(['stone', 'floor']);
  held = false;
  // The pair has had no draw since the hold lifted: the next ones wait UPLOAD_WAIT_DRAWS draws, not go at once.
  for (let f = 0; f < UPLOAD_WAIT_DRAWS - 1; f++) {
    s.draw();
    s.frame();
    expect(s.released).toEqual(['stone', 'floor']);
  }
  s.draw();
  s.frame();
  expect(s.released).toEqual(['stone', 'floor', 'grass', 'groove']);
});

test('Test again mid-run holds uploads too: the same predicate the game gives, the flow\'s testing, is read live', () => {
  const s = stage();
  let testing: Promise<boolean> | null = null;
  s.pacer.holdWhile(() => testing !== null);
  for (const name of LEGACY_NAMES) s.add(name);
  s.frame();
  s.draw();
  s.frame();
  const before = s.released.length;
  testing = Promise.resolve(false); // Settings' Test again begins
  for (let f = 0; f < 3 * UPLOAD_WAIT_DRAWS; f++) {
    s.draw();
    s.frame();
  }
  expect(s.released).toHaveLength(before);
  testing = null;
  s.frame();
  expect(s.released.length).toBeGreaterThan(before);
});

test('holdUploadsWhile on the session bank reaches its pacer', () => {
  const frames: (() => void)[] = [];
  const bank = new TextureBank({ worker: null, now: () => 0, rest: () => Promise.resolve(), draws: () => 0, frame: (fn) => frames.push(fn) });
  let held = true;
  bank.holdUploadsWhile(() => held);
  const taken: number[] = [];
  bank.uploads.add(() => taken.push(1));
  for (let f = 0; f < 4 * UPLOAD_WAIT_DRAWS; f++) frames.splice(0).forEach((fn) => fn());
  expect(taken).toEqual([]);
  held = false;
  frames.splice(0).forEach((fn) => fn());
  expect(taken).toEqual([1]);
});

/** A stand-in for the browser's Worker: answers each request as the paint worker would, or fails as told. */
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message?: string; preventDefault(): void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly sent: PaintMessage[] = [];
  terminated = false;
  constructor(readonly url: URL, readonly options: WorkerOptions) {
    FakeWorker.made.push(this);
  }
  postMessage(msg: PaintMessage): void {
    this.sent.push(msg);
  }
  /** Answers the i-th paint asked (the start and close messages are not counted): read from its cache, or painted. */
  answer(i: number, cached = false): void {
    const { id, name } = this.sent.filter((m): m is PaintRequest => 'id' in m)[i];
    this.onmessage?.({ data: { id, data: paintAll(name), cached } });
  }
  terminate(): void {
    this.terminated = true;
  }
}

test('the worker: a module worker of paintWorker.ts, told first whether to keep the cache, each answer matched to its question by id', async () => {
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
  const w = startPaintWorker(true);
  const fake = FakeWorker.made[0];
  expect(fake.url.pathname).toMatch(/\/src\/render\/gfx\/paintWorker\.ts$/);
  expect(fake.options).toEqual({ type: 'module' });
  const a = w.paint('groove'), b = w.paint('paper');
  expect(fake.sent).toEqual([{ cache: true }, { id: 0, name: 'groove' }, { id: 1, name: 'paper' }]);
  fake.answer(1, true);
  fake.answer(0);
  const [ga, gb] = [await a, await b];
  expect(fnv(ga.data)).toBe(PINNED.groove);
  expect(ga.cached).toBe(false); // painted there
  expect(fnv(gb.data)).toBe(PINNED.paper);
  expect(gb.cached).toBe(true); // read from its cache
  // A worker's own error answer rejects that paint only.
  const c = w.paint('grass');
  fake.onmessage?.({ data: { id: 2, error: 'no such texture' } });
  await expect(c).rejects.toThrow('no such texture');
  await expect(c).rejects.toBeInstanceOf(PainterError); // the worker is well: its painter threw
  w.close();
  await expect(w.paint('grass')).rejects.toThrow();
  // Without the cache (?nocache=1) it is told so.
  const off = startPaintWorker(false);
  void off.paint('stone');
  expect(FakeWorker.made[1].sent).toEqual([{ cache: false }, { id: 0, name: 'stone' }]);
});

test('the worker: an error (a script that will not load, a crash) rejects every paint waiting, and every one after', async () => {
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
  const w = startPaintWorker(true);
  const fake = FakeWorker.made[0];
  const a = w.paint('groove'), b = w.paint('paper');
  const prevented = vi.fn();
  fake.onerror?.({ preventDefault: prevented });
  await expect(a).rejects.toThrow();
  await expect(b).rejects.toThrow();
  await expect(w.paint('grass')).rejects.toThrow();
  expect(prevented).toHaveBeenCalled();
  await expect(a).rejects.not.toBeInstanceOf(PainterError); // the worker itself failed
  const w2 = startPaintWorker(true);
  const p = w2.paint('groove');
  FakeWorker.made[1].onmessageerror?.();
  await expect(p).rejects.toThrow();
});

test('close lets the worker finish its cache writes: it is told to, and ended once it says it has, or after WORKER_CLOSE_MS; a broken one, or one with a paint still out, is ended at once', async () => {
  vi.useFakeTimers();
  try {
    FakeWorker.made = [];
    vi.stubGlobal('Worker', FakeWorker);
    const w = startPaintWorker(true);
    const fake = FakeWorker.made[0];
    const asked = w.paint('groove');
    fake.answer(0);
    await asked;
    w.close(); // nothing out: its last write may still be going in
    expect(fake.sent.at(-1)).toEqual({ close: true });
    expect(fake.terminated).toBe(false); // its last write may still be going in
    fake.onmessage?.({ data: { closed: true } });
    expect(fake.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    // One that never says so (busy, or its script never came) is ended after WORKER_CLOSE_MS.
    const w2 = startPaintWorker(true);
    w2.close();
    w2.close(); // twice: told once
    expect(FakeWorker.made[1].sent.filter((m) => 'close' in m)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(WORKER_CLOSE_MS - 1);
    expect(FakeWorker.made[1].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeWorker.made[1].terminated).toBe(true);
    // A broken one (its script failed, it crashed) is ended at once, and told nothing.
    const w3 = startPaintWorker(true);
    FakeWorker.made[2].onerror?.({ preventDefault() {} });
    w3.close();
    expect(FakeWorker.made[2].terminated).toBe(true);
    expect(FakeWorker.made[2].sent.some((m) => 'close' in m)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    // One with a paint still out (given up on, still painting) is ended at once, and told nothing: what it paints is
    // not wanted (what was asked is given up, as before), and it is not let finish a paint and its write.
    const w4 = startPaintWorker(true);
    const out = w4.paint('stone');
    w4.close();
    await expect(out).rejects.toThrow();
    expect(FakeWorker.made[3].terminated).toBe(true);
    expect(FakeWorker.made[3].sent.some((m) => 'close' in m)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("a run that ends with its worker's paint still out (given up for slowness, its key sliced here) ends that worker at once: not let finish the paint and its write", async () => {
  vi.useFakeTimers();
  try {
    FakeWorker.made = [];
    vi.stubGlobal('Worker', FakeWorker);
    const bank = new TextureBank({ worker: () => startPaintWorker(true), now: clock().now, rest: timedRest().rest });
    let done = false;
    void bank.prepare(['grass']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS + 2 * CACHE_OPEN_MS); // no answer in its wait: 'grass' in slices
    const fake = FakeWorker.made[0];
    expect(fake.terminated).toBe(false); // kept, for its late answer, while the slices paint
    while (!done) await vi.advanceTimersByTimeAsync(16);
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 1 });
    expect(fake.terminated).toBe(true); // ended as the run ended, its paint still out
    expect(fake.sent.some((m) => 'close' in m)).toBe(false); // not told to finish
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("the worker's cache: a key it read is counted cached, one it painted painted in a worker, and the bank keeps no cache of its own", async () => {
  const cached = new Set<PaintKey>(['stone', 'groove']);
  const n = { starts: 0, paints: [] as PaintKey[], closes: 0 };
  const worker = (): PaintWorker => {
    n.starts++;
    return { paint: async (key) => (n.paints.push(key), { data: paintAll(key), cached: cached.has(key) }), close: () => void n.closes++ };
  };
  const { now, rest, sliceLengths } = clock();
  const bank = new TextureBank({ worker, now, rest });
  await bank.prepare(LEGACY_NAMES);
  for (const name of LEGACY_NAMES) expect(fnv(bank.ready(name)!), name).toBe(PINNED[name]);
  expect(n).toEqual({ starts: 1, paints: LEGACY_NAMES, closes: 1 }); // every key asked of the one worker, which owns the cache
  expect(sliceLengths).toEqual([]);
  expect(bank.from).toEqual({ cache: 2, worker: 5, slices: 0 });
  expect(bank.summary()).toMatch(/^2 cached, 5 painted in a worker \(\d+ ms\)$/);
  // All of them in its cache: a reload's line.
  cached.clear();
  for (const name of LEGACY_NAMES) cached.add(name);
  const reload = new TextureBank({ worker, ...clock() });
  await reload.prepare(LEGACY_NAMES);
  expect(reload.from).toEqual({ cache: 7, worker: 0, slices: 0 });
  expect(reload.summary()).toMatch(/^7 cached \(\d+ ms\)$/);
});

test("the page's thread never asks IndexedDB for a texture: the page's deps open nothing, the worker is told to keep the cache, and a hit lands as a paint does", async () => {
  const asked: string[] = [];
  // Any use of IndexedDB on this thread is noted (and fails).
  vi.stubGlobal('indexedDB', new Proxy({}, { get: (_, p) => (asked.push(String(p)), () => { throw new Error('the page asked IndexedDB'); }) }));
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
  for (const [search, cache] of [['', true], ['?nocache=1', false]] as const) {
    const bank = new TextureBank(pageBankDeps(async () => {}, () => 0, search));
    const heard: Uint8Array[] = [];
    bank.whenReady('groove', (d) => heard.push(d));
    const preparing = bank.prepare(['groove']);
    await settle();
    const fake = FakeWorker.made.at(-1)!;
    expect(fake.sent, search).toEqual([{ cache }, { id: 0, name: 'groove' }]);
    fake.answer(0, cache); // with the cache: read from it
    await preparing;
    expect(fnv(heard[0]), search).toBe(PINNED.groove); // through the same whenReady as a paint
    expect(bank.from, search).toEqual(cache ? { cache: 1, worker: 0, slices: 0 } : { cache: 0, worker: 1, slices: 0 });
    expect(fake.sent.at(-1), search).toEqual({ close: true }); // the run's end: it finishes its writes, then ends
  }
  expect(asked).toEqual([]);
  // Nor does the bank's module name it: the cache is opened, read and written in the worker only.
  const src = readFileSync(new URL('../../../src/render/gfx/textureBank.ts', import.meta.url), 'utf8');
  expect(src).not.toMatch(/openPaintCache|indexedDB|IDBFactory|\bPaintCache\b/);
});

test("a worker with a cache is waited for its look-up too: its lookupMs on top of its paint's wait, in the page's free time", async () => {
  vi.useFakeTimers();
  try {
    const held = heldWorker();
    const worker = (): PaintWorker => ({ ...held.worker(), lookupMs: 2 * CACHE_OPEN_MS });
    const bank = new TextureBank({ worker, ...clock() });
    let done = false;
    void bank.prepare(['groove']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS + 2 * CACHE_OPEN_MS - 1);
    expect(held.n.closes).toBe(0); // still waited for
    expect(bank.ready('groove')).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await vi.runAllTimersAsync();
    expect(done).toBe(true); // given up, and painted in slices
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 1 });
    // startPaintWorker's: two of CACHE_OPEN_MS (its open, then a read) with the cache, none without.
    vi.stubGlobal('Worker', FakeWorker);
    expect(startPaintWorker(true).lookupMs).toBe(2 * CACHE_OPEN_MS);
    expect(startPaintWorker(false).lookupMs).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("a late answer the worker read from its cache, while its key is in slices, is the key's and counted cached", async () => {
  vi.useFakeTimers();
  try {
    const { worker, answer } = heldWorker();
    const bank = new TextureBank({ worker, now: clock().now, rest: timedRest().rest });
    let done = false;
    void bank.prepare(['grass']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS + 3 * 16); // given up: in slices
    const late = paintAll('grass');
    answer(0, late, true);
    await vi.runAllTimersAsync();
    expect(done).toBe(true);
    expect(bank.ready('grass')).toBe(late);
    expect(bank.from).toEqual({ cache: 1, worker: 0, slices: 0 });
  } finally {
    vi.useRealTimers();
  }
});

test("the page's deps: a worker where there is one, with the cache unless the dev server's ?nocache=1; ?noworker=1 turns the worker off", async () => {
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
  const rest = async () => {};
  const draws = () => 7;
  const on = pageBankDeps(rest, draws, '');
  expect(on.rest).toBe(rest);
  expect(on.draws).toBe(draws);
  expect(typeof on.now()).toBe('number');
  expect(FakeWorker.made).toEqual([]); // started only once a texture is asked for
  void on.worker!().paint('groove');
  expect(FakeWorker.made[0].sent[0]).toEqual({ cache: true });
  void pageBankDeps(rest, draws, '?nocache=1').worker!().paint('groove');
  expect(FakeWorker.made[1].sent[0]).toEqual({ cache: false });
  expect(pageBankDeps(rest, draws, '?nocache=1&noworker=1').worker).toBeNull();
  // A browser with no Worker: no worker, and so no cache (the slices on this thread keep none: see the bank's doc).
  vi.unstubAllGlobals();
  vi.stubGlobal('Worker', undefined);
  expect(pageBankDeps(rest, draws, '').worker).toBeNull();
});

// Ledger 168 (jank-yard): during a run the bank never paints on the page's thread. It waits for the worker, or keeps
// the stand-in colour; the slices here are the title's alone, in its idle moments.

test('ledger 168: a worker given up on during a run is not replaced by slices: its late answer is waited for, and the worker that came back paints the next', async () => {
  vi.useFakeTimers();
  try {
    const { worker, n, answer } = heldWorker();
    const { now } = clock();
    const r = timedRest();
    const play = { on: true };
    const bank = new TextureBank({ worker, now, rest: r.rest, playing: () => play.on });
    let done = false;
    void bank.prepare(['grass', 'groove', 'paper']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS); // given up, as before
    await vi.advanceTimersByTimeAsync(20 * WORKER_PAINT_MS); // a slow worker under load: a minute on
    expect(r.asked).toBe(0); // not one idle moment asked for: no slice on this thread in play
    expect(bank.ready('grass')).toBeNull(); // the stand-in colour meanwhile
    expect(n.paints).toEqual(['grass']); // and no second ask while its answer is out
    answer(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(fnv(bank.ready('grass')!)).toBe(PINNED.grass);
    expect(n.paints).toEqual(['grass', 'groove']); // it came back
    answer(1);
    await vi.advanceTimersByTimeAsync(0);
    answer(2);
    await vi.runAllTimersAsync();
    expect(done).toBe(true);
    expect(bank.from).toEqual({ cache: 0, worker: 3, slices: 0 });
    expect(r.asked).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('ledger 168: a key after a give-up waits for the late answer in play, where it went to slices at once before; a late failure leaves it to the title', async () => {
  vi.useFakeTimers();
  try {
    const { worker, n, fail } = heldWorker();
    const { now } = clock();
    const r = timedRest();
    const play = { on: true };
    const bank = new TextureBank({ worker, now, rest: r.rest, playing: () => play.on });
    let done = false;
    void bank.prepare(['grass', 'groove']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(WORKER_PAINT_MS);
    fail(0); // the late answer is a failure: the worker is closed
    await vi.advanceTimersByTimeAsync(10 * WORKER_PAINT_MS);
    expect([r.asked, n.closes, n.paints]).toEqual([0, 1, ['grass']]);
    expect([bank.ready('grass'), bank.ready('groove')]).toEqual([null, null]); // both keep their stand-in colours in play
    play.on = false; // the run is over: the title
    await vi.runAllTimersAsync();
    expect(done).toBe(true);
    expect(fnv(bank.ready('grass')!)).toBe(PINNED.grass);
    expect(fnv(bank.ready('groove')!)).toBe(PINNED.groove);
    expect(bank.from).toEqual({ cache: 0, worker: 0, slices: 2 }); // painted here, on the title
  } finally {
    vi.useRealTimers();
  }
});

test('ledger 168: no worker at all, a run in play: no slice until it is over; then slices in idle moments, as ever', async () => {
  vi.useFakeTimers();
  try {
    const { now } = clock();
    const r = timedRest();
    const play = { on: true };
    const bank = new TextureBank({ worker: null, now, rest: r.rest, playing: () => play.on });
    let done = false;
    void bank.prepare(['grass']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(60_000);
    expect([r.asked, bank.ready('grass'), done]).toEqual([0, null, false]);
    play.on = false;
    await vi.runAllTimersAsync();
    expect([done, bank.from.slices]).toEqual([true, 1]);
    expect(r.asked).toBeGreaterThan(10);
  } finally {
    vi.useRealTimers();
  }
});

test('ledger 168: an idle moment that comes after a run began (asked for on the title, given after the click) paints no slice: the slices wait for the run to end', async () => {
  vi.useFakeTimers();
  try {
    const { now } = clock();
    const play = { on: false };
    let slicesInPlay = 0, painted = 0;
    const later: (() => void)[] = [];
    const rest = (): Promise<void> => new Promise<void>((done) => later.push(done));
    const t = { now: () => (painted++, play.on && slicesInPlay++, now()) };
    const bank = new TextureBank({ worker: null, now: t.now, rest, playing: () => play.on });
    let done = false;
    void bank.prepare(['groove']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(later).toHaveLength(1); // the first slice's idle moment, asked for on the title
    play.on = true; // New Game: the run builds and plays
    slicesInPlay = 0;
    later.shift()!(); // the idle moment comes now, in play
    await vi.advanceTimersByTimeAsync(5_000);
    expect(slicesInPlay).toBe(0);
    expect(bank.ready('groove')).toBeNull();
    play.on = false;
    for (let i = 0; i < 10_000 && !done; i++) {
      await vi.advanceTimersByTimeAsync(WORKER_TURN_MS);
      while (later.length > 0) later.shift()!();
    }
    expect(done).toBe(true);
    expect(slicesInPlay).toBe(0);
    expect(fnv(bank.ready('groove')!)).toBe(PINNED.groove);
  } finally {
    vi.useRealTimers();
  }
});

test("ledger 168: the page's deps say a run is in play while the Finish has a scene bound (inPlay), and never otherwise", () => {
  const deps = pageBankDeps(async () => {}, () => 0, '');
  const by = {};
  expect(deps.playing!()).toBe(false);
  markInPlay(by, true);
  expect(deps.playing!()).toBe(true);
  markInPlay(by, false);
  expect(deps.playing!()).toBe(false);
});
