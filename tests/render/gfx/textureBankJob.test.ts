import { expect, test, vi } from 'vitest';
import { paintJob } from '../../../src/render/gfx/painters';
import { TextureBank, WORKER_TURN_MS } from '../../../src/render/gfx/textureBank';
import { PINNED, fnv } from '../texturePins';

// The bank paints on the page's thread only off play (ledger 168), and makes a key's paint job there too: a job holds
// the texture's output buffer and its painter's setup (gfx/painters), page-thread work a run in play must not pay
// (jank-yard review, Minor 5). paintJob is the painters' own, watched.
vi.mock('../../../src/render/gfx/painters', async (orig) => {
  const real = await orig<typeof import('../../../src/render/gfx/painters')>();
  return { ...real, paintJob: vi.fn(real.paintJob) };
});

test('a key that falls to the page\'s thread during a run (no worker) has no paint job made until the run is over; then it is made once, after an idle moment, and painted', async () => {
  vi.useFakeTimers();
  try {
    let t = 0;
    const play = { on: true };
    let rests = 0;
    const rest = (): Promise<void> => new Promise<void>((done) => (rests++, setTimeout(done, 16)));
    const bank = new TextureBank({ worker: null, now: () => (t += 1.5), rest, playing: () => play.on });
    vi.mocked(paintJob).mockClear();
    let done = false;
    void bank.prepare(['grass']).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(60_000);
    expect([vi.mocked(paintJob).mock.calls.length, rests, done]).toEqual([0, 0, false]); // nothing of it in play
    play.on = false; // the title
    await vi.advanceTimersByTimeAsync(WORKER_TURN_MS); // the bank looks again, and asks for an idle moment
    expect(vi.mocked(paintJob)).not.toHaveBeenCalled(); // made after that moment, not in the task that saw play end
    await vi.runAllTimersAsync();
    expect(done).toBe(true);
    expect(vi.mocked(paintJob).mock.calls).toEqual([['grass']]);
    expect(fnv(bank.ready('grass')!)).toBe(PINNED.grass);
    expect(bank.from.slices).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});
