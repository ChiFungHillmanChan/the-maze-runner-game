import { expect, test, vi } from 'vitest';
import { PieceLoader, armWhenReady } from '../../src/audio/musicLoader';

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
 * A loader whose fetches and decodes wait for the test: `fetches[n]` and `decodes[n]` are the nth calls' handles. `now`:
 * its clock for the stamps (performance.now() without one).
 */
function rig(now?: () => number) {
  const fetches: { url: string; d: Deferred<ArrayBuffer> }[] = [];
  const decodes: { bytes: ArrayBuffer; d: Deferred<AudioBuffer> }[] = [];
  const fetchBytes = vi.fn((url: string) => {
    const d = deferred<ArrayBuffer>();
    fetches.push({ url, d });
    return d.promise;
  });
  const decode = vi.fn((bytes: ArrayBuffer) => {
    const d = deferred<AudioBuffer>();
    decodes.push({ bytes, d });
    return d.promise;
  });
  const loader = new PieceLoader(URLS, decode, fetchBytes, now);
  /** Lands the oldest unanswered fetch and its decode, so the piece is held. */
  const land = async (n: number): Promise<AudioBuffer> => {
    fetches[n]!.d.resolve(new ArrayBuffer(n + 1));
    await settle();
    const buf = { tag: `buffer ${n}` } as unknown as AudioBuffer;
    decodes[n]!.d.resolve(buf);
    await settle();
    return buf;
  };
  return { loader, fetches, decodes, fetchBytes, decode, land };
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
  expect(fetchBytes).toHaveBeenCalledWith('a.m4a');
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
  expect(fetchBytes).toHaveBeenCalledWith('a.m4a');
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
  expect(fetchBytes).toHaveBeenLastCalledWith('b.m4a');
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
  expect(fetchBytes).toHaveBeenLastCalledWith('b.m4a');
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

test('a failed piece is marked failed and never fetched again this session', async () => {
  const { loader, fetchBytes, fetches } = rig();
  loader.arm();
  loader.want(0);
  fetches[0]!.d.reject(new Error('offline'));
  await settle();
  expect(loader.failed(0)).toBe(true);
  expect(loader.buffer(0)).toBeNull();
  loader.want(0);
  loader.release(0);
  loader.want(0);
  await settle();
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
  expect(fetchBytes).toHaveBeenLastCalledWith('b.m4a');
  const got = await land(1);
  expect(loader.buffer(1)).toBe(got);
  expect(loader.failed(1)).toBe(false);
});

test('a fetch that throws at once, or answers with an error, is a failed piece too', async () => {
  const decode = vi.fn(async () => ({}) as AudioBuffer);
  const fetchBytes = vi.fn((url: string): Promise<ArrayBuffer> => {
    if (url === 'a.m4a') throw new Error('no network');
    return Promise.reject(new Error('404'));
  });
  const loader = new PieceLoader(URLS, decode, fetchBytes);
  loader.arm();
  loader.want(0);
  loader.want(1);
  await settle();
  expect(loader.failed(0)).toBe(true);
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
