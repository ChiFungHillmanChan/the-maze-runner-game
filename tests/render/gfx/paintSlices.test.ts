import { expect, test } from 'vitest';
import { paintJob, type PaintJob } from '../../../src/render/gfx/painters';
import { SLICE_MS, SLICE_STOP_MS, paintSliced } from '../../../src/render/gfx/paintSlices';
import { PINNED, fnv } from '../texturePins';

/** A fake clock that each of the job's steps moves on by `stepMs`, and a rest that notes how long the slice before it ran. */
function timed(job: PaintJob, stepMs: number) {
  let t = 0, sliceFrom = 0, inRest = false;
  const sliceLengths: number[] = [];
  let rests = 0;
  const stepped: PaintJob = {
    out: job.out,
    step() {
      expect(inRest).toBe(false); // nothing paints while the page has its turn
      t += stepMs;
      return job.step();
    },
  };
  const rest = async (): Promise<void> => {
    sliceLengths.push(t - sliceFrom);
    rests++;
    inRest = true;
    await Promise.resolve();
    inRest = false;
    sliceFrom = t;
  };
  return { job: stepped, now: () => t, rest, sliceLengths, rests: () => rests, end: () => sliceLengths.push(t - sliceFrom) };
}

test('the slice lengths, as the brief has them', () => {
  expect(SLICE_MS).toBe(8);
  expect(SLICE_STOP_MS).toBe(6);
});

test('no slice runs 8 ms: it rests once 6 ms have gone', async () => {
  const { job, now, rest, sliceLengths, rests, end } = timed(paintJob('stone'), 1.5);
  const data = await paintSliced(job, now, rest);
  end();
  expect(Math.max(...sliceLengths)).toBeLessThanOrEqual(SLICE_MS);
  expect(rests()).toBeGreaterThan(10);
  expect(fnv(data)).toBe(PINNED.stone);
  // 1.5 ms steps: four to a slice (6 ms), so 512 rows take 128 slices.
  expect(sliceLengths.filter((ms) => ms > 0).every((ms) => ms === 6)).toBe(true);
  expect(rests()).toBe(128);
});

test('the first slice waits for a rest: nothing is painted in the task that asks', async () => {
  const { job, now, rest } = timed(paintJob('groove'), 1);
  const painting = paintSliced(job, now, rest);
  expect(job.out.every((b) => b === 0)).toBe(true);
  expect(fnv(await painting)).toBe(PINNED.groove);
});

test('a step longer than the stop is a slice of its own; the ivy is painted whole as well', async () => {
  const { job, now, rest, sliceLengths, end } = timed(paintJob('vine'), 7);
  const data = await paintSliced(job, now, rest);
  end();
  expect(fnv(data)).toBe(PINNED.vine);
  expect(Math.max(...sliceLengths)).toBe(7); // one unit per slice, never two
});

test('a job may come as what makes it: made once, after the first rest, so nothing of it is made in the task that asks (jtidy)', async () => {
  const { job, now, rest, rests } = timed(paintJob('groove'), 1);
  let made = 0, restsAtMaking = -1;
  const painting = paintSliced(() => (made++, (restsAtMaking = rests()), job), now, rest);
  expect(made).toBe(0);
  expect(fnv(await painting)).toBe(PINNED.groove);
  expect([made, restsAtMaking]).toEqual([1, 1]);
});
