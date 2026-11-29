import { CACHE_OPEN_MS, type Painted } from './paintCache';
import { paintJob, paintShape, type PaintKey, type PaintShape } from './painters';
import { inPlay } from './inPlay';
import { paintSliced } from './paintSlices';
import type { PaintMessage, PaintReply } from './paintWorker';

// The session's painted textures and texture sets, each by its key, got ready from page start so a run's start never
// paints (makeTextures and the Surfaces read them here). Each texture is asked of a worker, which reads it from the
// browser's cache if it is there, else paints it and puts it in the cache for the next start (paintWorker); else (no
// worker, or one that fails) it is painted on this thread in short slices, in the page's idle moments, and not cached:
// the cache is the worker's alone, as IndexedDB clones a texture on the thread that reads or writes it (70-80 ms for
// High's attire set at 4x CPU throttling), and the slices are there for a page that cannot spare a frame. Whatever
// fails, prepare() goes on to the next way, and never rejects. A worker slow to answer is waited for in the page's free
// time, not the wall clock's, and an answer that comes after it was given up is still used; a worker whose late answer
// fits was only slow, and is asked again from the next texture on, with more patience each time (WORKER_PATIENCE_MAX).
// Every prepare's keys join one queue, got ready one at a time by one worker: a prepare while another is at work (the
// Surfaces' sets while main.ts's textures paint) never starts a second.

export interface PaintWorker {
  /** The key's bytes: read from the worker's cache when it holds them (`cached`), else painted there and put in it. */
  paint(key: PaintKey): Promise<Painted>;
  /**
   * How much longer than its paint an answer may take: its cache's look-up first (the open, then a read, each given up
   * after CACHE_OPEN_MS). Added to each paint's wait (paintWait); none for a worker that keeps no cache.
   */
  readonly lookupMs?: number;
  /** Paints nothing more: what is asked fails at once; the worker finishes the cache writes it has begun, then ends. */
  close(): void;
}

export interface BankDeps {
  /** Starts a worker; null where there is none. Started once a run has a key to get: the cache is the worker's. */
  worker: (() => PaintWorker) | null;
  now(): number;
  /** Resolves at the page's next idle moment: a slice painted on this thread runs after each. */
  rest(): Promise<void>;
  /**
   * The renderer's draws so far (main.ts: renderer.info.render.frame, one a frame however many passes it takes), which
   * the uploads are paced by. Without it (Node) each animation frame counts as a draw.
   */
  draws?(): number;
  /** Runs `fn` on the next animation frame, for the uploads: requestAnimationFrame by default (a test gives its own). */
  frame?(fn: () => void): void;
  /**
   * Whether a run is in play (main.ts: a scene bound to the Finish, gfx/inPlay): then nothing is painted on this
   * thread, and a worker given up on is waited for instead (ledger 168). Without it, never.
   */
  playing?(): boolean;
}

/**
 * Why a worker's paint failed when the worker is well and its painter threw (its own error answer): that key alone
 * fails, as it would on this thread, and the worker paints the rest.
 */
export class PainterError extends Error {
  override name = 'PainterError';
}

/**
 * How long one paint of up to 512 × 512 texels may take in the worker, its script's download included, before the
 * worker is given up and the textures still to come are painted in slices here: a worker that never answers (a fetch
 * stalled on a poor network) would otherwise hold every texture at its stand-in colour. It is the page's free time,
 * counted in turns (WORKER_TURN_MS), not the wall clock's. A bigger texture set is given longer, in proportion
 * (paintWait).
 */
export const WORKER_PAINT_MS = 3000;

/**
 * The most that one turn of the page's adds to a paint's wait (WORKER_PAINT_MS). While the page's thread is held up (a
 * first frame's build took 47 s on a slow machine) the worker's answer cannot be read, and a wall-clock timer then
 * fires first and gives up a worker that had answered at 1 s. So the wait counts only the time the page is handed
 * back: the gaps between its turns, each capped at this, and a 47 s hold-up uses one turn's worth, not the whole wait.
 * The turns are a chain of timers this long. A timer never fires early, so each gap, capped, is exactly this, and no
 * clock need be read: thirty turns make the wait.
 *
 * The cost: where timers run slow, a worker that never answers is given up later than 3 s of the wall clock. A hidden
 * tab throttles timers (to about one a second, so the wait takes about 30 s or more), and a page whose frames run over
 * 100 ms gets fewer turns. That is meant: nothing is drawn while the tab is hidden, and once it is in view the turns
 * left come every 100 ms again. A ceiling on the wall clock would bring back what this fixes: a held-up page giving up
 * a healthy worker.
 */
export const WORKER_TURN_MS = 100;

/**
 * How long the worker is waited for on one texture: WORKER_PAINT_MS for every 512 × 512 texels of its maps, and never
 * less than that (a set of three 512 × 512 maps, three times as long). Like WORKER_PAINT_MS, the page's free time.
 */
export function paintWait(key: PaintKey, shape: PaintShape = paintShape(key)): number {
  return WORKER_PAINT_MS * Math.max(1, (shape.w * shape.h * shape.maps) / (512 * 512));
}

/**
 * The most a worker's wait (paintWait) is multiplied by. A worker given up for being slow that then answers fit bytes
 * comes back, and each such comeback doubles the waits of its later paints (x1, x2, x4, x8), up to this: a worker
 * under steady load, missing every wait, would otherwise be replaced by slices on the game's thread and come back, over
 * and over. A run's first worker starts at x1 (each prepare run starts its own).
 */
export const WORKER_PATIENCE_MAX = 8;

/** A worker's answer to one paint: its bytes, or null for a failure or bytes of the wrong length. Never rejects. */
type Answer = Promise<Painted | null>;

/** What within() gives once the time ran out first. */
const NO_ANSWER = Symbol('no answer');

/** The answer, or NO_ANSWER once the page has had `ms` of free time (turns of WORKER_TURN_MS) without it. */
function within(answer: Answer, ms: number): Promise<Painted | null | typeof NO_ANSWER> {
  return new Promise((done) => {
    let left = ms;
    const turn = (): void => {
      left -= WORKER_TURN_MS;
      if (left > 0) timer = setTimeout(turn, WORKER_TURN_MS);
      else done(NO_ANSWER);
    };
    let timer = setTimeout(turn, WORKER_TURN_MS);
    void answer.then((data) => {
      clearTimeout(timer);
      done(data);
    });
  });
}

/** A whenReady's two ways to hear: the bytes, or that the key failed. */
interface Listener {
  readonly ready: (data: Uint8Array<ArrayBuffer>) => void;
  readonly failed: (() => void) | undefined;
}

/**
 * A worker given up for no answer in its wait, whose one outstanding paint is still to come. `back` is set once that
 * answer arrives with bytes that fit (it was only slow); a failure or wrong bytes close it instead.
 */
interface Lent {
  readonly worker: PaintWorker;
  readonly close: () => void;
  back: boolean;
  /** Settles once its answer has come, whatever it is. */
  readonly heard: Promise<void>;
}

/** A key being got ready: `done` resolves once it is in hand, has failed, or was let go (free). */
interface Pending {
  readonly done: Promise<void>;
  readonly finish: () => void;
}

function pending(): Pending {
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  return { done, finish };
}

const NOTHING = (): void => {};

/** Whether bytes are a whole texture of that shape: w · h · 4 for each of its maps. */
const fits = (data: Uint8Array, { w, h, maps }: PaintShape): boolean => data.length === w * h * 4 * maps;

/** `worker.close`, which closes it the first time only (a worker given up on is closed by its answer or by prepare's end). */
function closeOnce(worker: PaintWorker): () => void {
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    worker.close();
  };
}

export class TextureBank {
  /** How many textures came from each way, for the dev console's line: the worker's cache, its paints, slices here. */
  readonly from = { cache: 0, worker: 0, slices: 0 };
  /** The keys in hand. */
  private readonly bytes = new Map<PaintKey, Uint8Array<ArrayBuffer>>();
  /** The keys whose painter threw: not tried again, unless let go (free) and asked for anew. */
  private readonly failed = new Set<PaintKey>();
  /** The keys asked for and not yet in hand: queued, or at work. */
  private readonly pending = new Map<PaintKey, Pending>();
  private revivedCount = 0;
  /** The keys still to begin, in the order they were asked for. */
  private readonly queue: PaintKey[] = [];
  private pumping = false;
  private readonly waiting = new Map<PaintKey, Listener[]>();
  /** Textures that started in their stand-in colour take their pixels through this, a few a draw by their cost (UploadPacer). */
  readonly uploads: UploadPacer;
  private tookMs = 0;

  constructor(private readonly deps: BankDeps) {
    this.uploads = new UploadPacer(deps.draws ? () => deps.draws!() : null, deps.frame ? (fn) => deps.frame!(fn) : nextFrame);
  }

  /** How many times a worker given up for being slow came back (its late answer fit) and was asked again. */
  get revived(): number {
    return this.revivedCount;
  }

  /** Uploads wait while `held()` is true (main.ts: the graphics test measuring), so none is timed as a frame (UploadPacer.holdWhile). */
  holdUploadsWhile(held: () => boolean): void {
    this.uploads.holdWhile(held);
  }

  /**
   * Gets each key ready that no prepare has been given yet: they join the one queue, got ready in order by one run (the
   * worker, from its cache or painted, then slices on this thread), which a prepare while it is at work adds to.
   * Resolves once every key in the list is in hand, has failed, or was let go: a key another prepare asked for is
   * waited for, not painted again. Never rejects.
   */
  prepare(keys: readonly PaintKey[]): Promise<void> {
    const waits: Promise<void>[] = [];
    for (const key of keys) {
      let job = this.pending.get(key);
      if (!job && !this.bytes.has(key) && !this.failed.has(key)) {
        job = pending();
        this.pending.set(key, job);
        this.queue.push(key);
      }
      if (job) waits.push(job.done);
    }
    if (this.queue.length > 0 && !this.pumping) void this.pump();
    return Promise.all(waits).then(NOTHING);
  }

  /**
   * Gets the queue's keys ready, one at a time, until it is empty: the keys a prepare adds while it runs go on the same
   * worker, which is started with the run's first key and closed when the queue is done.
   */
  private async pump(): Promise<void> {
    this.pumping = true;
    let since = this.deps.now(); // the run's time is counted as each key is in, so a prepare that resolves sees its own
    try {
      await undefined; // the run begins a microtask on: a prepare never hears its keys settle or fail before it returns
      let worker: PaintWorker | null | undefined; // undefined until the first key; null once it cannot help
      let lent: Lent | null = null; // a worker given up on, with its answer still to come: it comes back, or is closed
      let patience = 1; // what the worker's waits are multiplied by: doubled by each comeback, to WORKER_PATIENCE_MAX
      for (let key = this.queue.shift(); key !== undefined; key = this.queue.shift()) {
        const job = this.pending.get(key);
        if (!job) continue; // let go before its turn
        let data: Uint8Array<ArrayBuffer> | null = null;
        try {
          const shape = paintShape(key); // a key no painter knows (a bug) throws here, and asks nothing of the worker
          let late: Answer | null = null;
          // In play, a worker given up on is waited for (its answer, or the run's end), not passed by for slices here.
          if (worker === null && lent !== null && !lent.back && this.playing()) await this.offPlay(lent.heard);
          if (worker === undefined) {
            worker = this.startWorker();
          } else if (worker === null && lent?.back) {
            // The worker given up on answered, in the right length: it was slow, not broken. Its one paint is over, so
            // it is asked this key and no other is outstanding (it is asked one at a time, as ever): had its answer not
            // come, `back` is not set, and this key goes to slices without asking.
            worker = lent.worker;
            lent = null;
            patience = Math.min(WORKER_PATIENCE_MAX, patience * 2);
            this.revivedCount++;
          }
          if (worker) {
            let threw = false; // the worker is well; its painter threw
            const answer: Answer = worker.paint(key).then(
              (got) => (fits(got.data, shape) ? got : null),
              (e: unknown) => ((threw = e instanceof PainterError), null),
            );
            const heard = await within(answer, paintWait(key, shape) * patience + (worker.lookupMs ?? 0));
            if (heard && heard !== NO_ANSWER) {
              data = heard.data;
              this.from[heard.cached ? 'cache' : 'worker']++;
            } else if (threw) {
              throw new Error(`${key}: its painter threw in the worker`); // painted here it would throw the same
            } else {
              // Not asked again for now. A failure or an answer of the wrong length closes it. With no answer in its
              // wait it is kept open for that one, which this texture still takes if it comes while the slices paint
              // it: if it fits, the worker was only slow and comes back for a later key (`back`); else it is closed as
              // the answer comes. A worker that never answers is closed when the run ends.
              if (heard === NO_ANSWER) {
                late = answer;
                const heard = answer.then((got) => {
                  if (got) one.back = true;
                  else one.close();
                });
                const one: Lent = { worker, close: closeOnce(worker), back: false, heard };
                lent = one;
              } else {
                worker.close();
              }
              worker = null;
            }
          }
          // Painted here, it is not cached: a put on this thread is the clone the worker's cache keeps off it.
          if (!data) data = await this.paintHere(key, late);
        } catch {
          data = null; // a painter that throws (a bug): that texture keeps its stand-in colour, and the rest go on
        }
        if (this.pending.get(key) === job) {
          // Still wanted (not let go while it painted): in hand, or failed.
          this.pending.delete(key);
          if (data) this.settle(key, data);
          else this.fail(key);
        }
        const now = this.deps.now();
        this.tookMs += now - since;
        since = now;
        job.finish();
      }
      worker?.close();
      lent?.close(); // a worker still out, or back too late for a key
    } finally {
      this.tookMs += this.deps.now() - since;
      this.pumping = false;
    }
  }

  /** The texture's bytes, when they are in hand. */
  ready(key: PaintKey): Uint8Array<ArrayBuffer> | null {
    return this.bytes.get(key) ?? null;
  }

  /**
   * Calls `fn` with the texture's bytes: now, when they are in hand, else once they are; or `failed` (now, or once it
   * is so) if its painter throws. Returns a function that cancels it: neither is called after.
   */
  whenReady(key: PaintKey, fn: (data: Uint8Array<ArrayBuffer>) => void, failed?: () => void): () => void {
    const data = this.bytes.get(key);
    if (data) {
      fn(data);
      return NOTHING;
    }
    if (this.failed.has(key)) {
      failed?.();
      return NOTHING;
    }
    const one: Listener = { ready: fn, failed };
    const list = this.waiting.get(key);
    if (list) list.push(one);
    else this.waiting.set(key, [one]);
    return () => {
      const now = this.waiting.get(key);
      const at = now ? now.indexOf(one) : -1;
      if (at < 0) return;
      now!.splice(at, 1);
      if (now!.length === 0) this.waiting.delete(key);
    };
  }

  /**
   * Lets a key go, the other size of a set once a Texture quality change is in: its bytes, or its failure; a paint not
   * yet begun is not begun, and one at work is dropped as it lands (the worker still writes its cache record). Asked
   * for again, it is got again, from the worker's cache if it is there. Kept while a whenReady waits for it.
   */
  free(key: PaintKey): void {
    if (this.waiting.has(key)) return;
    this.bytes.delete(key);
    this.failed.delete(key);
    const job = this.pending.get(key);
    if (!job) return;
    this.pending.delete(key);
    job.finish();
  }

  /**
   * Takes back a prepare of `key` that is still queued, not begun, when nothing asks for it any more (no whenReady
   * waits for it): it is never begun, and the prepares waiting for it resolve, as for a key let go. True when it was
   * withdrawn. A key at work (asked of the worker, for its cache read or its paint) finishes and is kept, as is one in
   * hand, failed, or waited for. Asked for again, it is queued anew. followTextureQuality withdraws the old quality's
   * sets when the chosen quality changes, so a weak first start that goes to Low never paints High's first.
   */
  withdraw(key: PaintKey): boolean {
    const job = this.pending.get(key);
    if (!job || this.waiting.has(key) || !this.queue.includes(key)) return false;
    for (let at = this.queue.indexOf(key); at >= 0; at = this.queue.indexOf(key)) this.queue.splice(at, 1);
    this.pending.delete(key);
    job.finish();
    return true;
  }

  /** What prepare did, for the dev console: "7 cached (3 ms)". */
  summary(): string {
    const parts: string[] = [];
    if (this.from.cache > 0) parts.push(`${this.from.cache} cached`);
    if (this.from.worker > 0) parts.push(`${this.from.worker} painted in a worker`);
    if (this.revivedCount > 0) parts.push(`the worker came back ${this.revivedCount} ${this.revivedCount === 1 ? 'time' : 'times'} after a slow paint`);
    if (this.from.slices > 0) parts.push(`${this.from.slices} painted in slices on the page's thread`);
    return `${parts.join(', ') || 'none'} (${Math.round(this.tookMs)} ms)`;
  }

  /**
   * Paints `key` in slices on this thread, counted in `from.slices`: its job too is made in the first slice, so no run
   * in play pays for it (jank-yard review, Minor 5). `late` is the answer of a worker given up on for this texture:
   * should it come first, of the right length, it is the texture's (counted in `from.worker`, or in `from.cache` when
   * the worker read it there) and the slices stop (the one slice whose idle moment was already asked for still runs,
   * and its work is dropped). Whichever comes first is taken and the other dropped, so the texture is settled once.
   */
  private paintHere(key: PaintKey, late: Answer | null): Promise<Uint8Array<ArrayBuffer>> {
    return new Promise((done, fail) => {
      let over = false;
      let taken: () => void = NOTHING;
      const answered = new Promise<void>((go) => (taken = go));
      const take = (data: Uint8Array<ArrayBuffer>, way: keyof TextureBank['from']): void => {
        if (over) return;
        over = true;
        taken();
        this.from[way]++;
        done(data);
      };
      void late?.then((got) => {
        if (got) take(got.data, got.cached ? 'cache' : 'worker');
      });
      // Asked before each slice: once the answer is in, no more idle moments are asked for, and the slices end there.
      // No slice in play (ledger 168): while a run plays they wait for its end (or the answer), and an idle moment
      // that comes once a run has begun (asked for on the title, given after the click) is passed by.
      const rest = async (): Promise<void> => {
        for (;;) {
          if (over) throw new Error('painted in the worker');
          if (this.playing()) {
            await this.offPlay(answered);
            continue;
          }
          await this.deps.rest();
          if (over) throw new Error('painted in the worker');
          if (!this.playing()) return;
        }
      };
      // The job (the texture's buffer, its painter's setup) is made after the first rest, which returns off play only.
      paintSliced(() => paintJob(key), this.deps.now, rest).then(
        (data) => take(data, 'slices'),
        (e: unknown) => {
          if (over) return; // the slices stopped for the worker's answer
          over = true;
          fail(e);
        },
      );
    });
  }

  /** Whether a run is in play (BankDeps.playing). */
  private playing(): boolean {
    return this.deps.playing?.() ?? false;
  }

  /**
   * Resolves once no run is in play, looked at every WORKER_TURN_MS (at once when none is), or once `heard` settles,
   * whichever is first; no timer outlives it.
   */
  private offPlay(heard: Promise<void>): Promise<void> {
    return new Promise((done) => {
      let over = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (): void => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        done();
      };
      const look = (): void => {
        if (!this.playing()) finish();
        else if (!over) timer = setTimeout(look, WORKER_TURN_MS);
      };
      void heard.then(finish, finish);
      look();
    });
  }

  private startWorker(): PaintWorker | null {
    try {
      return this.deps.worker ? this.deps.worker() : null;
    } catch {
      return null; // blocked, or a module worker this browser cannot start
    }
  }

  private settle(key: PaintKey, data: Uint8Array<ArrayBuffer>): void {
    this.bytes.set(key, data);
    this.tell(key, (one) => one.ready(data));
  }

  private fail(key: PaintKey): void {
    this.failed.add(key);
    this.tell(key, (one) => one.failed?.());
  }

  /** Tells everyone waiting for `key`, once: one that throws is reported as uncaught, and the others still hear. */
  private tell(key: PaintKey, how: (one: Listener) => void): void {
    const list = this.waiting.get(key);
    if (!list) return;
    this.waiting.delete(key);
    for (const one of list) {
      try {
        how(one);
      } catch (e) {
        queueMicrotask(() => {
          throw e;
        });
      }
    }
  }
}

let session: TextureBank | null = null;

/** The session's bank, once main.ts has started it; null in Node and on the dev line-up, where textures paint at once. */
export function sessionBank(): TextureBank | null {
  return session;
}

export function startSessionBank(deps: BankDeps): TextureBank {
  session = new TextureBank(deps);
  return session;
}

/**
 * How long a closed worker (PaintWorker.close) is given to finish the cache writes it has begun, and say so, before it
 * is ended: the last set's write, in the worker, to the disk. One that is busy (a paint given up on, still going) or
 * stalled (its script never came) is ended then, with what it had not written lost to the cache only.
 */
export const WORKER_CLOSE_MS = 10_000;

/**
 * A module worker running paintWorker.ts, told first whether it keeps the browser's cache (`cache`). A worker that
 * errors (a script that will not load, a crash) fails every paint from then on. Closed, it is told to finish its cache
 * writes and ended once it says it has (or after WORKER_CLOSE_MS), so the last texture painted is not lost to the next
 * start's cache; a worker that has errored, or still has a paint out (given up for slowness, so its key was painted
 * in slices), is ended at once: what it is painting is not wanted, and it is not let finish it and write it.
 */
export function startPaintWorker(cache: boolean): PaintWorker {
  const worker = new Worker(new URL('./paintWorker.ts', import.meta.url), { type: 'module' });
  const asked = new Map<number, { done: (got: Painted) => void; fail: (e: Error) => void }>();
  let next = 0;
  let broken: Error | null = null;
  let closed = false;
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  const end = (): void => {
    clearTimeout(endTimer);
    worker.terminate();
  };
  const failAll = (e: Error) => {
    broken = e;
    for (const { fail } of asked.values()) fail(e);
    asked.clear();
  };
  const post = (msg: PaintMessage): void => worker.postMessage(msg);
  worker.onmessage = ({ data: reply }: MessageEvent<PaintReply>) => {
    if ('closed' in reply) return end(); // closed, and its cache writes are in
    const one = asked.get(reply.id);
    if (!one) return;
    asked.delete(reply.id);
    if ('data' in reply) one.done({ data: reply.data, cached: reply.cached });
    else one.fail(new PainterError(reply.error)); // the worker's own answer: its painter threw, the worker is well
  };
  worker.onerror = (e) => {
    e.preventDefault(); // the textures are painted here instead: not an error of the page's
    failAll(new Error(`the paint worker failed${e.message ? `: ${e.message}` : ''}`));
    if (closed) end();
  };
  worker.onmessageerror = () => failAll(new Error('a painted texture could not be read from the paint worker'));
  post({ cache });
  return {
    paint: (key) => new Promise((done, fail) => {
      if (broken) return fail(broken);
      const id = next++;
      asked.set(id, { done, fail });
      post({ id, name: key });
    }),
    lookupMs: cache ? 2 * CACHE_OPEN_MS : 0,
    close: () => {
      if (closed) return;
      closed = true;
      const failed = broken !== null;
      const busy = asked.size > 0; // still painting what is now given up: not let finish it and its write
      failAll(new Error('the paint worker was closed'));
      if (failed || busy) return end();
      post({ close: true });
      endTimer = setTimeout(end, WORKER_CLOSE_MS);
    },
  };
}

/**
 * The page's bank deps: a module worker where the browser has one, keeping the browser's cache, with the page's `rest`
 * and the renderer's `draws`. `devSearch`, the dev server's query string ('' in a build), can turn either off to try
 * the ways round them: ?nocache=1 (the worker paints every key, and keeps no cache), ?noworker=1 (every key is
 * painted in slices here, which keep no cache). This thread never opens IndexedDB.
 */
export function pageBankDeps(rest: () => Promise<void>, draws: () => number, devSearch: string): BankDeps {
  const q = new URLSearchParams(devSearch);
  const cache = q.get('nocache') !== '1';
  return {
    worker: typeof Worker === 'function' && q.get('noworker') !== '1' ? () => startPaintWorker(cache) : null,
    now: () => performance.now(),
    rest,
    draws,
    playing: inPlay, // no slice on this thread while a run plays (ledger 168)
  };
}

/**
 * The most upload one draw takes of the bank's late textures (§5.3), in cost: a legacy texture costs 1, so two a draw;
 * a set's map costs max(0.25, w·h / 512²) (Surfaces' uploadCost), so two maps of 512 × 512 or eight of 256 × 256.
 */
export const UPLOADS_PER_DRAW = 2;
/**
 * Draws a released texture may go without being uploaded before the next ones go ahead of it: nothing draws it (the
 * paper before any page is in view, the burrow's mark with no burrows), and it uploads on the draw that first shows it,
 * as every texture always has.
 */
export const UPLOAD_WAIT_DRAWS = 3;

/**
 * Lets textures take their pixels a few at a time, in order, at most UPLOADS_PER_DRAW of cost a draw (one dearer than
 * that goes alone): the next few only once the last have been uploaded (three calls Texture.onUpdate as the renderer
 * uploads one, on a draw that shows it) or UPLOAD_WAIT_DRAWS draws have gone without it. It counts draws, not animation frames: a capped frame rate draws on some frames only, and a held view
 * now and then, so a texture released on a frame with no draw waits for the next draw with no more than one other.
 * Checked once an animation frame while textures wait; nothing is allocated per frame.
 *
 * While the hold (holdWhile) is on, a tick releases nothing and asks for the next frame, and the draws made meanwhile
 * count for nothing: a pair released before the hold is given up on only after UPLOAD_WAIT_DRAWS draws that were not held.
 * The game holds while the graphics test measures, whose own draws advance the count and must not be timed with uploads.
 */
export class UploadPacer {
  private readonly queue: { readonly take: (uploaded: () => void) => void; readonly cost: number }[] = [];
  /** Released and not uploaded yet. */
  private waiting = 0;
  /** Which release the waiting ones belong to: an upload heard after its pair was given up on counts for nothing. */
  private batch = 0;
  private releasedAt = 0;
  private ticks = 0;
  private asked = false;
  /** While it returns true nothing is released; null holds never. */
  private held: (() => boolean) | null = null;
  /** The draw count when the hold began, or -1 when it is not on. */
  private heldFrom = -1;

  /** `draws`: the renderer's draws so far; null counts each frame as one. `frame`: runs a function on the next frame. */
  constructor(
    private readonly draws: (() => number) | null,
    private readonly frame: (fn: () => void) => void = nextFrame,
  ) {}

  /**
   * Queues `take`, which puts a texture's pixels in, marks it for upload, and calls `uploaded` once it is uploaded.
   * `cost`: its share of a draw's UPLOADS_PER_DRAW (a texture of up to 512 × 512 is 1).
   */
  add(take: (uploaded: () => void) => void, cost = 1): void {
    this.queue.push({ take, cost });
    if (this.asked) return;
    this.asked = true;
    this.frame(this.tick);
  }

  /** Holds the queue while `held()` is true; read on each tick. */
  holdWhile(held: () => boolean): void {
    this.held = held;
  }

  private drawn(): number {
    return this.draws ? this.draws() : this.ticks;
  }

  private readonly tick = (): void => {
    this.ticks++;
    if (this.held !== null && this.held()) {
      if (this.heldFrom < 0) this.heldFrom = this.drawn();
      this.frame(this.tick); // asked for as long as anything waits, held or not
      return;
    }
    if (this.heldFrom >= 0) {
      this.releasedAt += this.drawn() - this.heldFrom; // the draws made while held count for nothing
      this.heldFrom = -1;
    }
    let failed: { e: unknown } | null = null;
    if (this.waiting === 0 || this.drawn() - this.releasedAt >= UPLOAD_WAIT_DRAWS) {
      this.waiting = 0;
      const batch = ++this.batch;
      this.releasedAt = this.drawn();
      let spent = 0;
      while (this.queue.length > 0) {
        const { take, cost } = this.queue[0];
        if (spent > 0 && spent + cost > UPLOADS_PER_DRAW) break;
        this.queue.shift();
        spent += cost;
        this.waiting++;
        try {
          take(() => {
            if (batch === this.batch && this.waiting > 0) this.waiting--;
          });
        } catch (e) {
          failed = { e }; // thrown once the next frame is asked for, so the rest still go
        }
      }
    }
    if (this.queue.length > 0 || this.waiting > 0) this.frame(this.tick);
    else this.asked = false;
    if (failed) throw failed.e;
  };
}

function nextFrame(fn: () => void): void {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fn);
  else setTimeout(fn, 16);
}
