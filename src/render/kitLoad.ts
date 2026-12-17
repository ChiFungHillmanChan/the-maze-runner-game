import { lateKitMs } from '../dev/lateKit';
import type { BodyId } from '../people/bodies';
import type { CharacterKit } from './characters';
import { KitError, decodeKitSteps } from './kitFile';

// The page's people: the one baked kit file (render/kitFile, written by npm run bake:kit), downloaded off the main
// thread and decoded in short steps, with a turn for the browser each time KIT_SLICE_MS of work has passed (not after
// every step: the whole decode is about 9 ms of work, and a frame's wait after each of its 36 steps held the people
// back half a second or more). Nothing is parsed, merged or built at load but the kit's own small index; the page
// never fetches a GLB.

/** Hands the browser a turn: resolves after the next frame (or a short while, where frames are held back). */
export type YieldNow = () => Promise<void>;

/** The browser's yield: the next animation frame, or 50 ms on if none comes (a hidden tab), or the next task without frames. */
export const yieldToBrowser: YieldNow = () =>
  new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    const timer = setTimeout(resolve, 50);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });

/** How much decode work (ms, the sum of the timed steps) `loadKit` does before it hands the browser a turn. */
export const KIT_SLICE_MS = 6;

/** What the title says once the people could not be loaded. */
export const PEOPLE_FAILED = 'The people could not be loaded. Reload the page to try again.';

/** How the decode went: its steps, the longest one, and all of them together, in ms (the turns between them not counted). */
export interface KitTiming { steps: number; longestMs: number; totalMs: number }

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** True for bytes that start with gzip's magic (1f 8b): the build stores the kit gzipped (vite.config's kit-gzip plugin). */
const isGzip = (b: Uint8Array): boolean => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

/** gzip bytes inflated by the browser itself (Chrome 80+, Safari 16.4+, Firefox 113+), off the main thread. */
const inflateNative = (bytes: Uint8Array): Promise<ArrayBuffer> =>
  new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

/** How long the fflate worker has to answer before the main thread inflates the kit instead: a worker that fails without a message (a blob worker a strict CSP blocks, in a browser that reports it as an event) never calls back. */
export const KIT_WORKER_WAIT_MS = 4000;

/**
 * gzip bytes inflated by three's bundled fflate (no new dependency), for browsers without DecompressionStream. It is
 * imported only here, so it is a chunk of its own that only these browsers fetch. The async gunzip runs in a worker, so
 * the main thread never inflates 3.7 MB in one task. Where that fails (no Worker, a blocked blob worker, an error from
 * the worker, or no answer in KIT_WORKER_WAIT_MS), gunzipSync does it on the main thread, once, at the kit's load; fflate
 * reports a corrupt file from either form, so a file the sync form also fails on is the broken one. The promise is
 * settled from inside the worker's callback (a throw there would be nobody's to catch), and only once: a later callback
 * is ignored. No path leaves the load pending.
 */
async function inflateFflate(bytes: Uint8Array): Promise<ArrayBuffer> {
  const { gunzip, gunzipSync } = await import('three/examples/jsm/libs/fflate.module.js');
  const out = await new Promise<Uint8Array>((resolve, reject) => {
    let settled = false;
    const settle = (run: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { run(); } catch (e) { reject(e); }
    };
    const sync = (): void => settle(() => resolve(gunzipSync(bytes)));
    const timer = setTimeout(sync, KIT_WORKER_WAIT_MS);
    try {
      gunzip(bytes, (err, data) => (err ? sync() : settle(() => resolve(data))));
    } catch {
      sync();
    }
  });
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

/**
 * A baked file's raw bytes: gzipped (the build's kit-gzip plugin: the kit and the props file), inflated off the main
 * thread; anything else as it is (dev, tests, a host that already decoded a transport encoding). Rejects on broken gzip.
 */
export async function inflateIfGzip(file: ArrayBuffer): Promise<ArrayBuffer> {
  const bytes = new Uint8Array(file);
  if (!isGzip(bytes)) return file;
  return typeof DecompressionStream === 'function' ? inflateNative(bytes) : inflateFflate(bytes);
}

/** The kit's raw bytes: a gzipped file inflated (a KitError, `is broken`, if it will not), anything else as it is (dev, tests, a host that already decoded a transport encoding). */
async function inflate(file: ArrayBuffer, url: string): Promise<ArrayBuffer> {
  try {
    return await inflateIfGzip(file);
  } catch (e) { // the native stream's own error can have no message at all
    throw new KitError(`is broken (could not be inflated: ${messageOf(e) || 'the gzip data is cut off or corrupt'})`, url);
  }
}

/** The kit file's bytes, or a KitError naming `url`: it could not be downloaded, or it answered with an error status, or its gzip is broken. */
async function download(url: string): Promise<ArrayBuffer> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new KitError(`could not be downloaded (${messageOf(e)})`, url);
  }
  if (!res.ok) throw new KitError(`answered ${res.status}`, url);
  let file: ArrayBuffer;
  try {
    file = await res.arrayBuffer();
  } catch (e) {
    throw new KitError(`could not be downloaded (${messageOf(e)})`, url); // cut off mid-way
  }
  return inflate(file, url);
}

/** The dev server's ?latekit=<ms> (dev/lateKit): that long, or at once without it. */
function heldBack(): Promise<void> {
  const ms = lateKitMs(globalThis.location?.search ?? '');
  return ms === null ? Promise.resolve() : new Promise((done) => setTimeout(done, ms));
}

/**
 * The people's kit from the kit file at `url`, holding `bodies` and every motion: one fetch, then decodeKitSteps a step
 * at a time. `yieldNow` is awaited after a step once the steps since the last yield have taken KIT_SLICE_MS (a single
 * longer step yields right after it), never after the last. `timed`, if given, hears how long the steps took by `now`. It
 * rejects only with a KitError naming `url`: a decoder's KitError keeps its reason, and anything else thrown on the
 * way is the file being broken.
 */
export async function loadKit(
  url: string, bodies: readonly BodyId[], yieldNow: YieldNow = yieldToBrowser, timed?: (t: KitTiming) => void,
  now: () => number = () => performance.now(),
): Promise<CharacterKit> {
  const file = await download(url);
  try {
    const steps = decodeKitSteps(file, bodies);
    let count = 0, longestMs = 0, totalMs = 0, sliceMs = 0;
    for (;;) {
      const start = now();
      const r = steps.next();
      const ms = now() - start;
      count++;
      totalMs += ms;
      sliceMs += ms;
      if (ms > longestMs) longestMs = ms;
      if (r.done) {
        timed?.({ steps: count, longestMs, totalMs });
        if (import.meta.env.DEV) await heldBack(); // dev: ?latekit=<ms> lands it late (dev/lateKit)
        return r.value;
      }
      if (sliceMs >= KIT_SLICE_MS) {
        sliceMs = 0;
        await yieldNow();
      }
    }
  } catch (e) {
    throw e instanceof KitError ? new KitError(e.reason, url) : new KitError(`is broken (${messageOf(e)})`, url);
  }
}
