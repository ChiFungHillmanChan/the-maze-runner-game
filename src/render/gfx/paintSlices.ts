import type { PaintJob } from './painters';

// Painting on the page's own thread, where there is no worker: a texture's job run in short slices, each in a turn the
// page gives it, so no slice holds the page up. Pure: the clock and the rest come in from the caller.

/** No slice runs longer than this, as long as one unit of a job (a row) takes under SLICE_MS - SLICE_STOP_MS. */
export const SLICE_MS = 8, SLICE_STOP_MS = 6;

/**
 * Paints `job` to the end in slices: each one waits for `rest()` (an idle moment of the page's), then steps the job
 * until it is done or SLICE_STOP_MS of `now()` have gone. The first slice waits too, so nothing is painted in the task
 * that asks. `job` may come as what makes it, which is called once, after the first rest: then nothing of the job (its
 * output buffer, its painter's setup) is made in the task that asks either.
 */
export async function paintSliced(
  job: PaintJob | (() => PaintJob), now: () => number, rest: () => Promise<void>,
): Promise<Uint8Array<ArrayBuffer>> {
  let made: PaintJob | null = typeof job === 'function' ? null : job;
  for (;;) {
    await rest();
    made ??= (job as () => PaintJob)();
    const from = now();
    let more: boolean;
    do more = made.step();
    while (more && now() - from < SLICE_STOP_MS);
    if (!more) return made.out;
  }
}
