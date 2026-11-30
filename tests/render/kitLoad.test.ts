import { readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { KIT_PATH } from '../../scripts/bakeKit';
import { printKit } from '../../scripts/kitPrint';
import { BODY_IDS } from '../../src/people/bodies';
import { CLIP_NAMES } from '../../src/render/characters';
import { KIT_MAGIC, KIT_VERSION, KitError, decodeKit } from '../../src/render/kitFile';
import { KIT_SLICE_MS, KIT_WORKER_WAIT_MS, loadKit, yieldToBrowser, type KitTiming } from '../../src/render/kitLoad';
import { codeOnly } from '../codeOnly';

// fflate with its two inflate functions swappable per test (the real ones by default): Node has no Worker, so only a mock
// can make the worker form call back late, with an error, or never.
type Gunzip = (data: Uint8Array, cb: (err: Error | null, data: Uint8Array) => void) => unknown;
type GunzipSync = (data: Uint8Array) => Uint8Array;
const fflateSwap = vi.hoisted(() => ({ gunzip: null as unknown, gunzipSync: null as unknown }));
vi.mock('three/examples/jsm/libs/fflate.module.js', async (original) => {
  const real = await original<typeof import('three/examples/jsm/libs/fflate.module.js')>();
  return {
    ...real,
    gunzip: (...a: unknown[]) => ((fflateSwap.gunzip ?? real.gunzip) as (...x: unknown[]) => unknown)(...a),
    gunzipSync: (...a: unknown[]) => ((fflateSwap.gunzipSync ?? real.gunzipSync) as (...x: unknown[]) => unknown)(...a),
  };
});

// The page loads the people as the one baked kit file: one fetch, then the decode in short steps, with a turn for the
// browser each time KIT_SLICE_MS of work has passed. Whatever answers instead of the kit is a KitError naming the URL, and nothing else is
// fetched: never a GLB (Review Focus 3).

const file = readFileSync(KIT_PATH);
/** The committed kit, as a fresh ArrayBuffer each time. */
const committed = (): ArrayBuffer => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;

/** A file with a kit's header and a checked index, whose index is `{}`: it gets past the header's checks, then breaks. */
function brokenIndex(): ArrayBuffer {
  const text = new TextEncoder().encode('{}      ');
  let h = 0x811c9dc5;
  for (const b of text) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  const out = new Uint8Array(20 + text.length);
  const view = new DataView(out.buffer);
  [KIT_MAGIC, KIT_VERSION, text.length, 0, h].forEach((v, i) => view.setUint32(4 * i, v, true));
  out.set(text, 20);
  return out.buffer;
}

let fetched: string[] = [];
let answer: () => Response | Promise<Response>;
beforeEach(() => {
  fetched = [];
  answer = () => new Response(committed());
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    fetched.push(String(input));
    return answer();
  });
});
afterEach(() => { vi.unstubAllGlobals(); fflateSwap.gunzip = null; fflateSwap.gunzipSync = null; });

test('the page fetches the kit and nothing else, and gets the kit the file holds', async () => {
  const kit = await loadKit('/k.bin', BODY_IDS, async () => {});
  expect(fetched).toEqual(['/k.bin']);
  expect(printKit(kit)).toEqual(printKit(decodeKit(committed(), BODY_IDS)));
});

// The build stores the kit gzipped (vite.config's kit-gzip plugin), so a host that does not compress .bin still sends 1.7 MB,
// not 3.7. The loader inflates what starts with gzip's magic, natively where DecompressionStream exists and with three's
// bundled fflate where it does not (older iPad and iPhone Safari); raw bytes (dev, tests) pass as they are.
const gzipped = (): Uint8Array => new Uint8Array(gzipSync(file, { level: 9 }));
const asBuffer = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

/** What a kit holds, small: its body ids, its clip names, and the printed kit (the deep-equal the raw bytes give). */
const summary = (kit: Awaited<ReturnType<typeof loadKit>>) => ({ bodies: [...kit.bodies.keys()].sort(), clips: [...kit.clips.keys()].sort(), printed: printKit(kit) });

test.each([
  ['DecompressionStream present', true],
  ['DecompressionStream absent (the fflate path)', false],
])('a gzipped kit file decodes the same kit as the raw bytes: %s', async (_, native) => {
  const Native = globalThis.DecompressionStream;
  let made = 0;
  if (native) {
    expect(typeof Native).toBe('function');
    vi.stubGlobal('DecompressionStream', class extends Native { constructor(f: CompressionFormat) { super(f); made++; } });
  } else {
    vi.stubGlobal('DecompressionStream', undefined);
  }
  answer = () => new Response(asBuffer(gzipped()));
  const kit = await loadKit('/k.bin', BODY_IDS, async () => {});
  expect(made).toBe(native ? 1 : 0);
  const raw = await (async () => { answer = () => new Response(committed()); return loadKit('/k.bin', BODY_IDS, async () => {}); })();
  expect(summary(kit)).toEqual(summary(raw));
  expect(summary(kit).clips.length).toBeGreaterThan(0);
  expect(summary(kit).bodies.length).toBe(BODY_IDS.length);
});

test.each([
  ['DecompressionStream present', true],
  ['DecompressionStream absent (the fflate path)', false],
])('a gzipped kit cut off half way rejects with a KitError naming the URL: %s', async (_, native) => {
  if (!native) vi.stubGlobal('DecompressionStream', undefined);
  const g = gzipped();
  answer = () => new Response(asBuffer(g.subarray(0, g.length >> 1)));
  const e = await loadKit('/k.bin', BODY_IDS, async () => {}).then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(KitError);
  expect((e as KitError).url).toBe('/k.bin');
  expect((e as KitError).reason).toMatch(/^is broken \(could not be inflated: .+\)$/);
  expect(fetched).toEqual(['/k.bin']);
});

// The worker form of fflate's gunzip calls back later, from a worker's message: a throw there is nobody's to catch, and a worker
// that fails without a message never calls back. Neither may leave the kit's load pending: it ends in the kit or a KitError.
test('a worker that reports an error, and a gunzipSync that fails too, rejects with a KitError naming the URL (it does not hang)', async () => {
  vi.stubGlobal('DecompressionStream', undefined);
  fflateSwap.gunzip = ((_d, cb) => { setTimeout(() => cb(new Error('unexpected EOF'), new Uint8Array(0)), 0); }) as Gunzip;
  fflateSwap.gunzipSync = (() => { throw new Error('unexpected EOF'); }) as GunzipSync;
  answer = () => new Response(asBuffer(gzipped()));
  const e = await loadKit('/k.bin', BODY_IDS, async () => {}).then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(KitError);
  expect((e as KitError).url).toBe('/k.bin');
  expect((e as KitError).reason).toBe('is broken (could not be inflated: unexpected EOF)');
});

test('a worker that reports an error, where gunzipSync inflates the file, decodes the kit', async () => {
  vi.stubGlobal('DecompressionStream', undefined);
  fflateSwap.gunzip = ((_d, cb) => { setTimeout(() => cb(new Error('worker failed'), new Uint8Array(0)), 0); }) as Gunzip;
  answer = () => new Response(asBuffer(gzipped()));
  const kit = await loadKit('/k.bin', BODY_IDS, async () => {});
  expect(printKit(kit)).toEqual(printKit(decodeKit(committed(), BODY_IDS)));
});

test('a worker that never calls back is given KIT_WORKER_WAIT_MS, then gunzipSync inflates the file; a late callback is ignored', async () => {
  vi.useFakeTimers();
  try {
    vi.stubGlobal('DecompressionStream', undefined);
    let late: (() => void) | null = null;
    fflateSwap.gunzip = ((_d, cb) => { late = () => cb(null, new Uint8Array(0)); }) as Gunzip;
    answer = () => new Response(asBuffer(gzipped()));
    let kit: unknown = null;
    void loadKit('/k.bin', BODY_IDS, async () => {}).then((k) => (kit = k));
    await vi.advanceTimersByTimeAsync(KIT_WORKER_WAIT_MS - 10);
    expect(kit).toBeNull();
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(0);
    expect(kit).not.toBeNull();
    expect(printKit(kit as Awaited<ReturnType<typeof loadKit>>)).toEqual(printKit(decodeKit(committed(), BODY_IDS)));
    late!(); // after the kit is in: nothing happens
  } finally {
    vi.useRealTimers();
  }
});

test('the dev server\'s ?latekit=<ms> lands the kit that long after it is decoded, so a run started meanwhile gets it in play (C8, jtidy); without it, at once', async () => {
  vi.useFakeTimers();
  try {
    let kit: unknown = null;
    vi.stubGlobal('location', { search: '?latekit=3000' });
    void loadKit('/k.bin', BODY_IDS, async () => {}).then((k) => (kit = k));
    await vi.advanceTimersByTimeAsync(2990);
    expect(kit).toBeNull();
    await vi.advanceTimersByTimeAsync(10);
    expect(kit).not.toBeNull();
    vi.stubGlobal('location', { search: '' });
    kit = null;
    void loadKit('/k.bin', BODY_IDS, async () => {}).then((k) => (kit = k));
    await vi.advanceTimersByTimeAsync(0);
    expect(kit).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

/** A clock that reads `ms(i)` later at the end of step i than at its start, i counting from 0 (the loop reads it twice per step). */
function stepClock(ms: (i: number) => number): () => number {
  let reads = 0, t = 0;
  return () => (reads++ % 2 === 0 ? t : (t += ms(Math.floor(reads / 2) - 1)));
}

test('it yields once the steps since the last yield add up to KIT_SLICE_MS, and reports the longest', async () => {
  // Each step takes 1 ms, and a yield moves the clock 1000 ms on: the steps are timed, not the turns. The sum reaches
  // KIT_SLICE_MS after the 6th, 12th, ... step; the last step never yields, so with n steps the yields are
  // floor((n - 1) / KIT_SLICE_MS), here 4 of 29 (the 24th step's yield is the last; the 25th to 29th add up to 5 ms only).
  let clock = 0, yields = 0;
  let t: KitTiming | null = null;
  const base = stepClock(() => 1);
  await loadKit('/k.bin', BODY_IDS, async () => { yields++; clock += 1000; }, (x) => (t = x), () => base() + clock);
  expect(t!.steps).toBe(1 + BODY_IDS.length + Object.keys(CLIP_NAMES).length);
  expect(yields).toBe(Math.floor((t!.steps - 1) / KIT_SLICE_MS));
  expect(yields).toBeGreaterThan(0);
  expect(t!.longestMs).toBe(1);
  expect(t!.totalMs).toBeGreaterThanOrEqual(t!.longestMs);
  expect(t!.totalMs).toBe(t!.steps); // every step's 1 ms, in all
});

test('a step of KIT_SLICE_MS alone is followed by a yield, except the last, and the count starts again after it', async () => {
  let yields = 0;
  let t: KitTiming | null = null;
  await loadKit('/k.bin', BODY_IDS, async () => { yields++; }, (x) => (t = x), stepClock(() => KIT_SLICE_MS));
  expect(yields).toBe(t!.steps - 1); // each step is a whole slice, the last has no yield after it
  expect(t!.longestMs).toBe(KIT_SLICE_MS);

  // One long step (the 3rd, 10 ms) yields at once; the 26 steps after it (1 ms each) yield after their 6th, 12th, 18th
  // and 24th: the count began again after the long step's yield, and the 26th step is the last.
  yields = 0;
  await loadKit('/k.bin', BODY_IDS, async () => { yields++; }, (x) => (t = x), stepClock((i) => (i === 2 ? 10 : 1)));
  expect(t!.steps).toBe(29);
  expect(yields).toBe(1 + Math.floor((t!.steps - 3 - 1) / KIT_SLICE_MS));
  expect(t!.longestMs).toBe(10);
});

test.each([
  ['a 404', () => new Response('nope', { status: 404 }), /kit \/k\.bin: answered 404/],
  ['no network', () => Promise.reject(new TypeError('Failed to fetch')), /could not be downloaded \(Failed to fetch\)/],
  ['the SPA fallback page with 200', () => new Response('<!doctype html><html>'), /not a kit file/],
  ['an LFS pointer', () => new Response('version https://git-lfs.github.com/spec/v1'), /not a kit file/],
  ['a download cut off mid-way', () => new Response(new ReadableStream({ pull: (c) => c.error(new TypeError('network error')) })), /could not be downloaded \(network error\)/],
  ['an empty answer', () => new Response(new Uint8Array(0)), /not a kit file/],
  ['a 1-byte answer', () => new Response(new Uint8Array([0x1f])), /not a kit file/],
  ['a file cut short', () => new Response(committed().slice(0, 1000)), /kit \/k\.bin: cut short \(1000 of \d+ bytes\)/],
  ['a file that breaks past its header', () => new Response(brokenIndex()), /kit \/k\.bin: is broken \(.+\)/],
])('%s rejects with a KitError naming the URL, and nothing else is fetched (Review Focus 3)', async (_, answerWith, msg) => {
  answer = answerWith;
  const e = await loadKit('/k.bin', BODY_IDS, async () => {}).then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(KitError);
  expect((e as KitError).url).toBe('/k.bin');
  expect((e as KitError).message).toMatch(msg);
  expect((e as KitError).message).toMatch(/\(npm run bake:kit makes it\)$/);
  expect(fetched).toEqual(['/k.bin']);
});

test('a kit of other bodies keeps the decoder\'s reason, with the URL (Review Focus 5)', async () => {
  const e = await loadKit('/k.bin', BODY_IDS.slice(1), async () => {}).catch((x: unknown) => x);
  expect(e).toBeInstanceOf(KitError);
  expect((e as KitError).url).toBe('/k.bin');
  expect((e as KitError).reason).toMatch(/^holds bodies .+; this page wants .+$/);
});

test('the browser yield resolves, with or without animation frames', async () => {
  await expect(yieldToBrowser()).resolves.toBeUndefined(); // node has no requestAnimationFrame: a timeout
  const g = globalThis as { requestAnimationFrame?: (cb: () => void) => number };
  g.requestAnimationFrame = (cb) => setTimeout(cb, 0) as unknown as number;
  try {
    await expect(yieldToBrowser()).resolves.toBeUndefined();
  } finally {
    delete g.requestAnimationFrame;
  }
});

/**
 * The one source file that loads GLBs: the base look page's new people (ruling R10), a dev page the build leaves out
 * (it keeps only index.html). Only that page's exhibits may import it, and nothing outside the dev pages may import an
 * exhibit. The folders end in a separator, so a sibling such as src/dev/exhibits-x is not taken for them.
 */
const DEV_GLBS = join('src', 'dev', 'humanExhibit.ts');
const LOOK_EXHIBITS = join('src', 'dev', 'exhibits') + sep;
const DEV = join('src', 'dev') + sep;

test('no source file loads a GLB but the look page\'s new people, which only its exhibits import', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => join('src', f));
  expect(files.length).toBeGreaterThan(100);
  expect(files).toContain(DEV_GLBS);
  expect(codeOnly("// a GLTFLoader for x.glb\nconst a = 1;", true)).not.toMatch(/GLTFLoader|\.glb\b/); // comments go
  expect(codeOnly("const u = `${base}anims.glb`;", true)).toMatch(/\.glb\b/); // strings stay: a URL is how one is loaded
  for (const f of files) {
    const code = codeOnly(readFileSync(f, 'utf8'), true);
    if (f === DEV_GLBS) continue;
    expect(code, f).not.toMatch(/GLTFLoader|FileLoader|\.glb\b/);
    if (!f.startsWith(LOOK_EXHIBITS)) expect(code, f).not.toMatch(/humanExhibit/);
    if (!f.startsWith(DEV)) expect(code, f).not.toMatch(/\/exhibits\//);
  }
});
