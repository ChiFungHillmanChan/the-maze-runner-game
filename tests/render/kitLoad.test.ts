import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { KIT_PATH } from '../../scripts/bakeKit';
import { printKit } from '../../scripts/kitPrint';
import { BODY_IDS } from '../../src/people/bodies';
import { CLIP_NAMES } from '../../src/render/characters';
import { KIT_MAGIC, KIT_VERSION, KitError, decodeKit } from '../../src/render/kitFile';
import { loadKit, yieldToBrowser, type KitTiming } from '../../src/render/kitLoad';
import { codeOnly } from '../codeOnly';

// The page loads the people as the one baked kit file: one fetch, then the decode in short steps with a turn for the
// browser between every two. Whatever answers instead of the kit is a KitError naming the URL, and nothing else is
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
afterEach(() => vi.unstubAllGlobals());

test('the page fetches the kit and nothing else, and gets the kit the file holds', async () => {
  const kit = await loadKit('/k.bin', BODY_IDS, async () => {});
  expect(fetched).toEqual(['/k.bin']);
  expect(printKit(kit)).toEqual(printKit(decodeKit(committed(), BODY_IDS)));
});

test('it yields between every two steps and reports the longest', async () => {
  // The clock moves 1 ms each time it is read, and a yield moves it 1000 ms on: the steps are timed, not the turns.
  let clock = 0, yields = 0;
  let t: KitTiming | null = null;
  await loadKit('/k.bin', BODY_IDS, async () => { yields++; clock += 1000; }, (x) => (t = x), () => clock++);
  expect(t!.steps).toBe(1 + BODY_IDS.length + Object.keys(CLIP_NAMES).length);
  expect(yields).toBe(t!.steps - 1);
  expect(t!.longestMs).toBe(1);
  expect(t!.totalMs).toBeGreaterThanOrEqual(t!.longestMs);
  expect(t!.totalMs).toBe(t!.steps); // every step's 1 ms, in all
});

test.each([
  ['a 404', () => new Response('nope', { status: 404 }), /kit \/k\.bin: answered 404/],
  ['no network', () => Promise.reject(new TypeError('Failed to fetch')), /could not be downloaded \(Failed to fetch\)/],
  ['the SPA fallback page with 200', () => new Response('<!doctype html><html>'), /not a kit file/],
  ['an LFS pointer', () => new Response('version https://git-lfs.github.com/spec/v1'), /not a kit file/],
  ['a download cut off mid-way', () => new Response(new ReadableStream({ pull: (c) => c.error(new TypeError('network error')) })), /could not be downloaded \(network error\)/],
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

test('no source file loads a GLB', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => join('src', f));
  expect(files.length).toBeGreaterThan(100);
  expect(codeOnly("// a GLTFLoader for x.glb\nconst a = 1;", true)).not.toMatch(/GLTFLoader|\.glb\b/); // comments go
  expect(codeOnly("const u = `${base}anims.glb`;", true)).toMatch(/\.glb\b/); // strings stay: a URL is how one is loaded
  for (const f of files) expect(codeOnly(readFileSync(f, 'utf8'), true), f).not.toMatch(/GLTFLoader|FileLoader|\.glb\b/);
});
