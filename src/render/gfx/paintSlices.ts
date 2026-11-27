import type { PaintJob } from './painters';

// Painting on the page's own thread, where there is no worker: a texture's job run in short slices, each in a turn the
// page gives it, so no slice holds the page up. Pure: the clock and the rest come in from the caller.

/** No slice runs longer than this, as long as one unit of a job (a row) takes under SLICE_MS - SLICE_STOP_MS. */
export const SLICE_MS = 8, SLICE_STOP_MS = 6;

/**
 * Paints `job` to the end in slices: each one waits for `rest()` (an idle moment of the page's), then steps the job
 * until it is done or SLICE_STOP_MS of `now()` have gone. The first slice waits too, so nothing is painted in the task
 * that asks.
 */
export async function paintSliced(job: PaintJob, now: () => number, rest: () => Promise<void>): Promise<Uint8Array<ArrayBuffer>> {
  for (;;) {
    await rest();
    const from = now();
    let more: boolean;
    do more = job.step();
    while (more && now() - from < SLICE_STOP_MS);
    if (!more) return job.out;
  }
}
