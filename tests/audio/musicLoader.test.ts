import { expect, test, vi } from 'vitest';
import { MusicDirector, type MusicOut } from '../../src/audio/musicDirector';
import { FETCH_REST_MS, FETCH_RETRY_MS, FETCH_TIMEOUT_MS, PieceLoader, armWhenReady } from '../../src/audio/musicLoader';

/** A promise settled by hand, so a test decides when a fetch or a decode lands. */
interface Deferred<T> { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void }
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** Lets every settled promise run its continuations. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

const URLS = ['a.m4a', 'b.m4a', 'c.m4a', 'd.m4a'] as const;

/**
 * A clock and timers the test moves by hand, for the loader's `now` and `later`, so a cool-down takes no real time:
 * advance(ms) lets promises settle, then fires each timer due on the way at its own time, letting them settle after each.
 */
function fakeTime() {
  let t = 0;
  const timers: { at: number; fn: () => void; live: boolean }[] = [];
  const now = (): number => t;
  const later = (fn: () => void, ms: number): (() => void) => {
    const timer = { at: t + ms, fn, live: true };
    timers.push(timer);
    return () => void (timer.live = false);
  };
  const advance = async (ms: number): Promise<void> => {
    await settle(); // what is due now runs at now
    const to = t + ms;
    for (;;) {
      let next: (typeof timers)[number] | null = null;
      for (const x of timers) if (x.live && x.at <= to && (next === null || x.at < next.at)) next = x;
      if (next === null) break;
      next.live = false;
      t = next.at;
      next.fn();
      await settle();
    }
    t = to;
    await settle();
  };
  /** How many timers are still set. */
  const pending = (): number => timers.filter((x) => x.live).length;
  return { now, later, advance, pending };
}
type FakeTime = ReturnType<typeof fakeTime>;

/**
 * A loader whose fetches and decodes wait for the test: `fetches[n]` and `decodes[n]` are the nth calls' handles. `now`:
 * its clock for the stamps and the failures (performance.now() without one); `time`: its timers (they fire only as the
 * test advances them).
 */
function rig(now?: () => number, time: FakeTime = fakeTime()) {
  const fetches: { url: string; d: Deferred<ArrayBuffer>; signal: AbortSignal }[] = [];
  const decodes: { bytes: ArrayBuffer; d: Deferred<AudioBuffer> }[] = [];
  const fetchBytes = vi.fn((url: string, signal: AbortSignal) => {
    const d = deferred<ArrayBuffer>();
    fetches.push({ url, d, signal });
    return d.promise;
  });
  const decode = vi.fn((bytes: ArrayBuffer) => {
    const d = deferred<AudioBuffer>();
    decodes.push({ bytes, d });
    return d.promise;
  });
  const loader = new PieceLoader(URLS, decode, fetchBytes, now, time.later);
  /** Lands the oldest unanswered fetch and its decode, so the piece is held. */
  const land = async (n: number): Promise<AudioBuffer> => {
    fetches[n]!.d.resolve(new ArrayBuffer(n + 1));
    await settle();
    const buf = { tag: `buffer ${n}` } as unknown as AudioBuffer;
    decodes[n]!.d.resolve(buf);
    await settle();
    return buf;
  };
  return { loader, fetches, decodes, fetchBytes, decode, land, time };
}

/** rig() on the fake time's own clock. */
function timed() {
  const time = fakeTime();
  return rig(time.now, time);
}

test('it knows how many pieces it was given', () => {
  expect(rig().loader.count).toBe(4);
});

test('nothing is fetched before arm()', async () => {
  const { loader, fetchBytes } = rig();
  loader.want(0);
  await settle();
  expect(fetchBytes).not.toHaveBeenCalled();
  loader.arm();
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  expect(fetchBytes).toHaveBeenCalledWith('a.m4a', expect.any(AbortSignal));
});

test("while held (a run's build and first frames: ruling R33), a want starts no fetch; arm() lifts the hold and starts it", async () => {
  const { loader, fetchBytes } = rig();
  loader.arm(); // the title armed it
  loader.hold(); // a run starts
  loader.want(0);
  await settle();
  expect(fetchBytes).not.toHaveBeenCalled();
  loader.arm(); // the run's own arm, a few seconds in
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  expect(fetchBytes).toHaveBeenCalledWith('a.m4a', expect.any(AbortSignal));
});

test('a fetch in flight when hold() comes still lands and is kept; nothing more starts, a release neither, until arm()', async () => {
  const { loader, fetchBytes, land } = rig();
  loader.arm();
  loader.want(0);
  loader.want(1);
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  loader.hold();
  const buf = await land(0); // it cannot be called off: it lands as ever
  expect(loader.buffer(0)).toBe(buf);
  expect(fetchBytes).toHaveBeenCalledTimes(1); // the next want waits
  loader.release(0); // room made under the hold starts nothing
  await settle();
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  loader.arm();
  expect(fetchBytes).toHaveBeenCalledTimes(2);
  expect(fetchBytes).toHaveBeenLastCalledWith('b.m4a', expect.any(AbortSignal));
});

test("armWhenReady arms only once the sound's graph is built, again at every ask (so a run's ask lifts its start's hold), and says to stop asking once armed or where there is no WebAudio", async () => {
  const { loader, fetchBytes, land } = rig();
  const sound = { ready: false, state: 'locked' };
  loader.want(0);
  expect(armWhenReady(loader, sound)).toBe(false); // the tap's own tick: a decode now would fail (ruling R24)
  await settle();
  expect(fetchBytes).not.toHaveBeenCalled();
  Object.assign(sound, { ready: true, state: 'running' });
  expect(armWhenReady(loader, sound)).toBe(true);
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  await land(0);
  loader.hold(); // a run starts
  loader.want(1);
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  expect(armWhenReady(loader, sound)).toBe(true); // armed before: armed again, never short-cut
  expect(fetchBytes).toHaveBeenCalledTimes(2);
  // Without WebAudio no graph ever comes: nothing is armed, and there is nothing to wait for.
  const bare = rig();
  bare.loader.want(0);
  expect(armWhenReady(bare.loader, { ready: false, state: 'unavailable' })).toBe(true);
  await settle();
  expect(bare.fetchBytes).not.toHaveBeenCalled();
});

test('one fetch at a time', async () => {
  const { loader, fetchBytes, decode, fetches, decodes } = rig();
  loader.arm();
  loader.want(0);
  loader.want(1);
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  // The first piece's bytes are in, but its decode has not settled: still one in flight.
  fetches[0]!.d.resolve(new ArrayBuffer(8));
  await settle();
  expect(decode).toHaveBeenCalledTimes(1);
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  decodes[0]!.d.resolve({} as AudioBuffer);
  await settle();
  expect(fetchBytes).toHaveBeenCalledTimes(2);
  expect(fetchBytes).toHaveBeenLastCalledWith('b.m4a', expect.any(AbortSignal));
});

test('what the fetch returns is what gets decoded, and the decoded buffer is held', async () => {
  const { loader, decodes, land } = rig();
  loader.arm();
  loader.want(2);
  expect(loader.buffer(2)).toBeNull();
  const got = await land(0);
  expect(decodes[0]!.bytes.byteLength).toBe(1);
  expect(loader.buffer(2)).toBe(got);
  expect(loader.failed(2)).toBe(false);
});

test('at most two pieces are held: a third want waits for a release', async () => {
  const { loader, fetchBytes, land, fetches } = rig();
  loader.arm();
  loader.want(0);
  loader.want(1);
  loader.want(2);
  await land(0);
  await land(1);
  await settle();
  expect(fetchBytes).toHaveBeenCalledTimes(2); // c is not fetched while a and b are held
  expect(loader.buffer(0)).not.toBeNull();
  expect(loader.buffer(1)).not.toBeNull();
  expect(loader.buffer(2)).toBeNull();
  loader.release(0);
  expect(fetchBytes).toHaveBeenCalledTimes(3);
  expect(fetches[2]!.url).toBe('c.m4a');
});

test('release() lets a buffer go', async () => {
  const { loader, land } = rig();
  loader.arm();
  loader.want(0);
  await land(0);
  expect(loader.buffer(0)).not.toBeNull();
  loader.release(0);
  expect(loader.buffer(0)).toBeNull();
});

test('a piece whose fetch failed is marked failed, and no want fetches it again while it is', async () => {
  const { loader, fetchBytes, fetches, time } = timed();
  loader.arm();
  loader.want(0);
  fetches[0]!.d.reject(new Error('offline'));
  await settle();
  expect(loader.failed(0)).toBe(true);
  expect(loader.buffer(0)).toBeNull();
  loader.want(0);
  loader.release(0);
  loader.want(0);
  await time.advance(FETCH_RETRY_MS - 1);
  loader.want(0);
  await settle();
  expect(loader.failed(0)).toBe(true);
  expect(fetchBytes).toHaveBeenCalledTimes(1);
});

test('a decode failure counts as a failed piece, and the queue moves on to the next want', async () => {
  const { loader, fetchBytes, fetches, decodes, land } = rig();
  loader.arm();
  loader.want(0);
  loader.want(1);
  fetches[0]!.d.resolve(new ArrayBuffer(8));
  await settle();
  decodes[0]!.d.reject(new Error('codec'));
  await settle();
  expect(loader.failed(0)).toBe(true);
  expect(loader.buffer(0)).toBeNull();
  expect(fetchBytes).toHaveBeenCalledTimes(2);
  expect(fetchBytes).toHaveBeenLastCalledWith('b.m4a', expect.any(AbortSignal));
  const got = await land(1);
  expect(loader.buffer(1)).toBe(got);
  expect(loader.failed(1)).toBe(false);
});

test('a fetch that throws at once, or answers with an error, is a failed piece too', async () => {
  const time = fakeTime();
  const decode = vi.fn(async () => ({}) as AudioBuffer);
  const fetchBytes = vi.fn((url: string): Promise<ArrayBuffer> => {
    if (url === 'a.m4a') throw new Error('no network');
    return Promise.reject(new Error('404'));
  });
  const loader = new PieceLoader(URLS, decode, fetchBytes, time.now, time.later);
  loader.arm();
  loader.want(0);
  loader.want(1);
  await settle();
  expect(loader.failed(0)).toBe(true);
  expect(fetchBytes).toHaveBeenCalledTimes(1); // b waits out the cool-down
  await time.advance(FETCH_REST_MS);
  expect(loader.failed(1)).toBe(true);
  expect(decode).not.toHaveBeenCalled();
});

test('a want for a piece already held, in flight or queued does nothing', async () => {
  const { loader, fetchBytes, land } = rig();
  loader.arm();
  loader.want(0);
  loader.want(0); // in flight
  loader.want(1);
  loader.want(1); // queued
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  await land(0);
  loader.want(0); // held
  expect(fetchBytes).toHaveBeenCalledTimes(2); // b, once
  await land(1);
  await settle();
  expect(fetchBytes).toHaveBeenCalledTimes(2);
});

test('a release of a piece still in flight drops it when it lands', async () => {
  const { loader, fetchBytes, land } = rig();
  loader.arm();
  loader.want(0);
  loader.release(0);
  await land(0);
  expect(loader.buffer(0)).toBeNull();
  expect(loader.failed(0)).toBe(false);
  // It is not held, so it can be wanted again, and then it is fetched again.
  loader.want(0);
  expect(fetchBytes).toHaveBeenCalledTimes(2);
});

test('a want after a release, while the piece is still in flight, keeps it', async () => {
  const { loader, fetchBytes, land } = rig();
  loader.arm();
  loader.want(0);
  loader.release(0);
  loader.want(0);
  const got = await land(0);
  expect(loader.buffer(0)).toBe(got);
  expect(fetchBytes).toHaveBeenCalledTimes(1);
});

test('a release of a piece still queued takes it off the queue', async () => {
  const { loader, fetchBytes, land } = rig();
  loader.arm();
  loader.want(0);
  loader.want(1);
  loader.release(1);
  await land(0);
  await settle();
  expect(fetchBytes).toHaveBeenCalledTimes(1);
});

test('pieces out of range are ignored', async () => {
  const { loader, fetchBytes } = rig();
  loader.arm();
  loader.want(-1);
  loader.want(4);
  loader.want(1.5);
  loader.release(9);
  await settle();
  expect(fetchBytes).not.toHaveBeenCalled();
  expect(loader.buffer(9)).toBeNull();
  expect(loader.failed(9)).toBe(false);
});

test('arm() twice does not start a second fetch', () => {
  const { loader, fetchBytes } = rig();
  loader.want(0);
  loader.arm();
  loader.arm();
  expect(fetchBytes).toHaveBeenCalledTimes(1);
});

test('without a fetchBytes of its own it fetches the url and fails on an error status', async () => {
  const bytes = new ArrayBuffer(4);
  const fetchSpy = vi.fn(async (url: string) => (url === 'a.m4a'
    ? { ok: true, arrayBuffer: async () => bytes }
    : { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }));
  vi.stubGlobal('fetch', fetchSpy);
  try {
    const decode = vi.fn(async () => ({}) as AudioBuffer);
    const loader = new PieceLoader(URLS, decode);
    loader.arm();
    loader.want(0);
    loader.want(1);
    await settle();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledWith(bytes);
    expect(loader.buffer(0)).not.toBeNull();
    expect(loader.failed(1)).toBe(true);
    // Each fetch carries the signal its timeout calls it off by.
    expect(fetchSpy).toHaveBeenCalledWith('a.m4a', { signal: expect.any(AbortSignal) });
  } finally {
    vi.unstubAllGlobals();
  }
});

test('W-MU: each piece stamps when its bytes arrived and when its decode resolved; null until then, and a step that failed stays null', async () => {
  let clock = 100;
  const { loader, fetches, decodes } = rig(() => clock);
  expect(loader.stamps(0)).toEqual({ fetchedAt: null, decodedAt: null });
  loader.arm();
  loader.want(0);
  clock = 250;
  fetches[0]!.d.resolve(new ArrayBuffer(1));
  await settle();
  expect(loader.stamps(0)).toEqual({ fetchedAt: 250, decodedAt: null }); // decoding
  clock = 400;
  decodes[0]!.d.resolve({} as AudioBuffer);
  await settle();
  expect(loader.stamps(0)).toEqual({ fetchedAt: 250, decodedAt: 400 });
  expect(loader.stamps(0)).toBe(loader.stamps(0)); // read as it stands: nothing made to read it
  expect(loader.stamps(1)).toEqual({ fetchedAt: null, decodedAt: null });
  // A decode that fails: its bytes came, its decode never did.
  loader.want(1);
  clock = 500;
  fetches[1]!.d.resolve(new ArrayBuffer(2));
  await settle();
  clock = 600;
  decodes[1]!.d.reject(new Error('a codec the browser lacks'));
  await settle();
  expect(loader.failed(1)).toBe(true);
  expect(loader.stamps(1)).toEqual({ fetchedAt: 500, decodedAt: null });
  // A fetch that fails: neither.
  loader.want(2);
  clock = 700;
  fetches[2]!.d.reject(new Error('offline'));
  await settle();
  expect(loader.stamps(2)).toEqual({ fetchedAt: null, decodedAt: null });
  // Out of range: none, never a throw.
  expect(loader.stamps(-1)).toEqual({ fetchedAt: null, decodedAt: null });
  expect(loader.stamps(9)).toEqual({ fetchedAt: null, decodedAt: null });
});

test('W-MU: a piece loaded again after a release is stamped afresh: its stamps are its last load\'s, cleared while it is in flight', async () => {
  let clock = 0;
  const { loader, fetches, decodes } = rig(() => clock);
  loader.arm();
  loader.want(0);
  clock = 10;
  fetches[0]!.d.resolve(new ArrayBuffer(1));
  await settle();
  clock = 20;
  decodes[0]!.d.resolve({} as AudioBuffer);
  await settle();
  expect(loader.stamps(0)).toEqual({ fetchedAt: 10, decodedAt: 20 });
  loader.release(0);
  expect(loader.stamps(0)).toEqual({ fetchedAt: 10, decodedAt: 20 }); // let go: the last load's stamps stand
  loader.want(0);
  expect(loader.stamps(0)).toEqual({ fetchedAt: null, decodedAt: null }); // in flight again
  clock = 300;
  fetches[1]!.d.resolve(new ArrayBuffer(1));
  await settle();
  clock = 320;
  decodes[1]!.d.resolve({} as AudioBuffer);
  await settle();
  expect(loader.stamps(0)).toEqual({ fetchedAt: 300, decodedAt: 320 });
});

test('W-MU: without a clock of its own the stamps are performance.now() ms', async () => {
  const { loader, fetches, decodes } = rig();
  loader.arm();
  loader.want(0);
  const from = performance.now();
  fetches[0]!.d.resolve(new ArrayBuffer(1));
  await settle();
  decodes[0]!.d.resolve({} as AudioBuffer);
  await settle();
  const to = performance.now(), { fetchedAt, decodedAt } = loader.stamps(0);
  expect(fetchedAt).toBeGreaterThanOrEqual(from);
  expect(decodedAt).toBeGreaterThanOrEqual(fetchedAt!);
  expect(decodedAt).toBeLessThanOrEqual(to);
});

// ---- a fetch that fails: a cool-down, not a ban (ruling R45) ----

test('offline, four pieces wanted give four fetch failures FETCH_REST_MS apart, not four in a few frames', async () => {
  const time = fakeTime();
  const at: number[] = [];
  const fetchBytes = vi.fn((): Promise<ArrayBuffer> => {
    at.push(time.now());
    return Promise.reject(new Error('offline'));
  });
  const loader = new PieceLoader(URLS, vi.fn(), fetchBytes, time.now, time.later);
  loader.arm();
  for (let i = 0; i < URLS.length; i++) loader.want(i);
  await time.advance(100); // a few frames: the first fails at once, and the others wait, not failed
  expect(at).toEqual([0]);
  expect(URLS.map((_, i) => loader.failed(i))).toEqual([true, false, false, false]);
  await time.advance(FETCH_REST_MS - 101);
  expect(at).toEqual([0]);
  await time.advance(1);
  expect(at).toEqual([0, FETCH_REST_MS]);
  await time.advance(3 * FETCH_REST_MS);
  expect(at).toEqual([0, 1, 2, 3].map((k) => k * FETCH_REST_MS));
  expect(URLS.map((_, i) => loader.failed(i))).toEqual([true, true, true, true]);
  await time.advance(FETCH_RETRY_MS); // nothing is wanted now: nothing is fetched
  expect(at).toHaveLength(4);
});

test('a fetch-failed piece is wanted again FETCH_RETRY_MS after its failure, and is held once the network is back', async () => {
  const { loader, fetches, decodes, fetchBytes, time } = timed();
  loader.arm();
  loader.want(0);
  await time.advance(2000);
  fetches[0]!.d.reject(new Error('offline'));
  await settle();
  expect(loader.failed(0)).toBe(true);
  await time.advance(FETCH_RETRY_MS - 1); // one ms short of the failure's FETCH_RETRY_MS
  loader.want(0);
  await settle();
  expect(loader.failed(0)).toBe(true);
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  await time.advance(1);
  expect(loader.failed(0)).toBe(false);
  loader.want(0);
  expect(fetchBytes).toHaveBeenCalledTimes(2);
  expect(fetchBytes).toHaveBeenLastCalledWith('a.m4a', expect.any(AbortSignal));
  fetches[1]!.d.resolve(new ArrayBuffer(1)); // the network is back
  await settle();
  const buf = { tag: 'a again' } as unknown as AudioBuffer;
  decodes[0]!.d.resolve(buf);
  await settle();
  expect(loader.buffer(0)).toBe(buf);
  expect(loader.failed(0)).toBe(false);
});

test('a decode that fails, or throws at once, is failed for the session: never fetched again, and no cool-down', async () => {
  const time = fakeTime();
  const fetchBytes = vi.fn(async (url: string) => new ArrayBuffer(URLS.indexOf(url as (typeof URLS)[number]) + 1));
  const decode = vi.fn((bytes: ArrayBuffer): Promise<AudioBuffer> => {
    if (bytes.byteLength === 1) return Promise.reject(new Error('a codec the browser lacks'));
    if (bytes.byteLength === 2) throw new Error('a codec the browser lacks, at once');
    return Promise.resolve({ tag: 'c' } as unknown as AudioBuffer);
  });
  const loader = new PieceLoader(URLS, decode, fetchBytes, time.now, time.later);
  loader.arm();
  loader.want(0);
  loader.want(1);
  loader.want(2);
  await settle();
  expect(fetchBytes).toHaveBeenCalledTimes(3); // a decode's failure starts no cool-down: c is fetched at once
  expect([0, 1, 2].map((i) => loader.failed(i))).toEqual([true, true, false]);
  expect(loader.buffer(2)).not.toBeNull();
  await time.advance(2 * FETCH_RETRY_MS);
  loader.want(0);
  loader.want(1);
  await settle();
  expect(loader.failed(0)).toBe(true);
  expect(loader.failed(1)).toBe(true);
  expect(fetchBytes).toHaveBeenCalledTimes(3);
});

test('a fetch not settled after FETCH_TIMEOUT_MS is called off and counts as a fetch failure; an answer after it is dropped', async () => {
  const { loader, fetches, decodes, fetchBytes, decode, time } = timed();
  loader.arm();
  loader.want(0);
  loader.want(1);
  await time.advance(FETCH_TIMEOUT_MS - 1);
  expect(fetches[0]!.signal.aborted).toBe(false);
  expect(loader.failed(0)).toBe(false);
  await time.advance(1);
  expect(fetches[0]!.signal.aborted).toBe(true); // the fetch itself is aborted, so its download stops
  expect(loader.failed(0)).toBe(true);
  expect(fetchBytes).toHaveBeenCalledTimes(1); // the next want waits out the cool-down, as after any fetch failure
  fetches[0]!.d.resolve(new ArrayBuffer(1)); // a late answer: nothing is decoded or held
  await settle();
  expect(decode).not.toHaveBeenCalled();
  expect(loader.buffer(0)).toBeNull();
  await time.advance(FETCH_REST_MS);
  expect(fetchBytes).toHaveBeenCalledTimes(2);
  // A fetch that settles in time: its timer goes with it. A decode in flight is left alone, however long it takes.
  fetches[1]!.d.resolve(new ArrayBuffer(2));
  await settle();
  expect(time.pending()).toBe(0);
  await time.advance(10 * FETCH_TIMEOUT_MS);
  expect(loader.failed(1)).toBe(false);
  const buf = { tag: 'b' } as unknown as AudioBuffer;
  decodes[0]!.d.resolve(buf);
  await settle();
  expect(loader.buffer(1)).toBe(buf);
});

test('a cool-down that ends under hold() starts nothing until arm()', async () => {
  const { loader, fetches, fetchBytes, time } = timed();
  loader.arm();
  loader.want(0);
  loader.want(1);
  fetches[0]!.d.reject(new Error('offline'));
  await settle();
  loader.hold(); // a run starts
  await time.advance(FETCH_REST_MS);
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  loader.arm();
  expect(fetchBytes).toHaveBeenCalledTimes(2);
  expect(fetchBytes).toHaveBeenLastCalledWith('b.m4a', expect.any(AbortSignal));
});

test("the director's title offline, then online: fetches FETCH_REST_MS apart at least, each piece again FETCH_RETRY_MS after its failure, and once the network is back a piece plays, and the next is another", async () => {
  const time = fakeTime();
  let online = false;
  const fetched: { at: number; i: number }[] = [];
  const fetchBytes = (url: string): Promise<ArrayBuffer> => {
    const i = URLS.indexOf(url as (typeof URLS)[number]);
    fetched.push({ at: time.now(), i });
    return online ? Promise.resolve(new ArrayBuffer(i + 1)) : Promise.reject(new Error('offline'));
  };
  const decode = async (bytes: ArrayBuffer) => ({ duration: 120, piece: bytes.byteLength - 1 }) as unknown as AudioBuffer;
  const loader = new PieceLoader(URLS, decode, fetchBytes, time.now, time.later);
  const plays: { at: number; i: number }[] = [];
  const out: MusicOut = {
    basePlay: (buffer) => void plays.push({ at: time.now(), i: (buffer as unknown as { piece: number }).piece }),
    baseLevel() {}, baseStop() {}, mazeMusic() {}, mazeStop() {}, mazeResolve() {}, musicDuck() {},
  };
  let r = 0.37;
  const director = new MusicDirector(out, loader, () => (r = (r * 7.3 + 0.11) % 1));
  loader.arm(); // the title's tap, the graph built
  /** The title's tick, once a second, for `seconds`. */
  const tick = async (seconds: number): Promise<void> => {
    for (let s = 0; s < seconds; s++) {
      director.updateTitle(time.now() / 1000);
      await time.advance(1000);
    }
  };
  await tick(610);
  expect(plays).toEqual([]);
  for (let k = 1; k < fetched.length; k++) expect(fetched[k]!.at - fetched[k - 1]!.at).toBeGreaterThanOrEqual(FETCH_REST_MS);
  for (let i = 0; i < URLS.length; i++) {
    const own = fetched.filter((f) => f.i === i).map((f) => f.at);
    expect(own.length).toBeGreaterThanOrEqual(2); // asked for again, not banned for the session
    for (let k = 1; k < own.length; k++) expect(own[k]! - own[k - 1]!).toBeGreaterThanOrEqual(FETCH_RETRY_MS);
  }
  expect(fetched.length).toBeLessThanOrEqual(12); // ten minutes offline: no retry storm
  online = true;
  const back = time.now();
  await tick(FETCH_RETRY_MS / 1000);
  expect(plays.length).toBeGreaterThanOrEqual(1);
  expect(plays[0]!.at - back).toBeLessThanOrEqual(FETCH_RETRY_MS);
  // The next is asked for 20 s (MUSIC.preload) before it is due, after the first has ended and rested (R55): not yet at its end.
  await tick(300); // past the first's end (120 s) and its longest gap (180 s) from where it began
  const after = fetched.filter((f) => f.at > plays[0]!.at);
  expect(after.length).toBeGreaterThanOrEqual(1);
  expect(after[0]!.i).not.toBe(plays[0]!.i); // never the same piece twice running
});

// ---- the graphics test holds the loading (ruling R49) ----

/**
 * How a graphics test ends, as its probe's promise settles (render/gfx/probe: finish): measured, cut short at its time
 * cap, stopped by a hidden page or by Settings closing on its Test again (an abort), or failed.
 */
const ENDS: readonly [string, (p: Deferred<string[]>) => void][] = [
  ['done', (p) => p.resolve(['high 9.1 ms'])],
  ['cut short', (p) => p.resolve(['ultra 40 ms (cut short)'])],
  ['stopped by a hidden page', (p) => p.resolve([])],
  ['stopped by Settings closing', (p) => p.resolve(['high 9.1 ms'])],
  ['failed', (p) => p.reject(new Error('the test scene could not be built'))],
];

test.each(ENDS)('a graphics test holds the loading from its start; %s, the loading is armed again as it was before', async (_, end) => {
  const { loader, fetchBytes } = rig();
  loader.arm(); // the title armed it after a tap
  const probe = deferred<string[]>();
  const test = loader.holdDuring(() => probe.promise);
  loader.want(0); // the director's want meanwhile waits
  await settle();
  expect(fetchBytes).not.toHaveBeenCalled();
  end(probe);
  await test.catch(() => {});
  expect(fetchBytes).toHaveBeenCalledTimes(1);
  expect(fetchBytes).toHaveBeenCalledWith('a.m4a', expect.any(AbortSignal));
});

test('what the graphics test measured, or its failure, passes through the hold', async () => {
  const { loader } = rig();
  await expect(loader.holdDuring(async () => ['high 9.1 ms'])).resolves.toEqual(['high 9.1 ms']);
  await expect(loader.holdDuring(async () => Promise.reject(new Error('lost')))).rejects.toThrow('lost');
  const sync = loader.holdDuring((): Promise<string[]> => {
    throw new Error('no renderer');
  });
  await expect(sync).rejects.toThrow('no renderer');
});

test('a graphics test stopped by Play: the run started holds the loading on until its own arm (ruling R33), whichever comes first', async () => {
  for (const order of ['abort, then hold', 'hold, then abort'] as const) {
    const { loader, fetchBytes } = rig();
    loader.arm();
    const probe = deferred<string[]>();
    const test = loader.holdDuring(() => probe.promise);
    loader.want(0);
    // A run's start: the test is aborted and settles with what it had, and the loading is held, in one task, either way
    // round: enterRun's gesture holds, then stops the measuring (R22s); startRun stops the test, then holds.
    if (order === 'abort, then hold') {
      probe.resolve([]);
      loader.hold();
    } else {
      loader.hold();
      probe.resolve([]);
    }
    await test;
    await settle();
    expect(fetchBytes, order).not.toHaveBeenCalled();
    loader.arm(); // the run's own arm, a few seconds in
    expect(fetchBytes, order).toHaveBeenCalledTimes(1);
  }
});

test('a graphics test before the title armed the loading (no tap yet) leaves it unarmed at its end, however it ends', async () => {
  for (const [how, end] of ENDS) {
    const { loader, fetchBytes } = rig();
    loader.want(0);
    const probe = deferred<string[]>();
    const test = loader.holdDuring(() => probe.promise);
    end(probe);
    await test.catch(() => {});
    await settle();
    expect(fetchBytes, how).not.toHaveBeenCalled();
    loader.arm(); // the first tap
    expect(fetchBytes, how).toHaveBeenCalledTimes(1);
  }
});
