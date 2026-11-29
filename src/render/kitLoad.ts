import { lateKitMs } from '../dev/lateKit';
import type { BodyId } from '../people/bodies';
import type { CharacterKit } from './characters';
import { KitError, decodeKitSteps } from './kitFile';

// The page's people: the one baked kit file (render/kitFile, written by npm run bake:kit), downloaded off the main
// thread and decoded in short steps, with a turn for the browser each time KIT_SLICE_MS of work has passed (not after
// every step: the whole decode is about 9 ms of work, and a frame's wait after each of its 29 steps held the people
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

/** The kit file's bytes, or a KitError naming `url`: it could not be downloaded, or it answered with an error status. */
async function download(url: string): Promise<ArrayBuffer> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new KitError(`could not be downloaded (${messageOf(e)})`, url);
  }
  if (!res.ok) throw new KitError(`answered ${res.status}`, url);
  try {
    return await res.arrayBuffer();
  } catch (e) {
    throw new KitError(`could not be downloaded (${messageOf(e)})`, url); // cut off mid-way
  }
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
