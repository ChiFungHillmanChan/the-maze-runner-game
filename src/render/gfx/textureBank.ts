import { openPaintCache, type PaintCache } from './paintCache';
import { paintJob, paintShape, type PaintKey, type PaintShape } from './painters';
import { paintSliced } from './paintSlices';
import type { PaintReply, PaintRequest } from './paintWorker';

// The session's painted textures and texture sets, each by its key, got ready from page start so a run's start never
// paints (makeTextures reads them here). Each texture comes from the browser's cache if it is there; else a worker
// paints it, and it is put in the cache for the next start; else (no worker, or one that fails) it is painted on this
// thread in short slices, in the page's idle moments. Whatever fails, prepare() goes on to the next way, and never
// rejects. A worker slow to answer is waited for in the page's free time, not the wall clock's, and an answer that comes
// after it was given up is still used.

export interface PaintWorker {
  paint(key: PaintKey): Promise<Uint8Array<ArrayBuffer>>;
  close(): void;
}

export interface BankDeps {
  cache: Promise<PaintCache | null>;
  /** Starts a worker; null where there is none. Started only once a texture is not in the cache. */
  worker: (() => PaintWorker) | null;
  now(): number;
  /** Resolves at the page's next idle moment: a slice painted on this thread runs after each. */
  rest(): Promise<void>;
  /**
   * The renderer's draws so far (main.ts: renderer.info.render.frame, one a frame however many passes it takes), which
   * the uploads are paced by. Without it (Node) each animation frame counts as a draw.
   */
  draws?(): number;
}

/**
 * How long one paint of up to 512 × 512 texels may take in the worker, its script's download included, before the
 * worker is given up for the session and the textures are painted in slices here: a worker that never answers (a fetch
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

/** A worker's answer to one paint: its bytes, or null for a failure or bytes of the wrong length. Never rejects. */
type Answer = Promise<Uint8Array<ArrayBuffer> | null>;

/** What within() gives once the time ran out first. */
const NO_ANSWER = Symbol('no answer');

/** The answer, or NO_ANSWER once the page has had `ms` of free time (turns of WORKER_TURN_MS) without it. */
function within(answer: Answer, ms: number): Promise<Uint8Array<ArrayBuffer> | null | typeof NO_ANSWER> {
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
  /** How many textures came from each way, for the dev console's line. */
  readonly from = { cache: 0, worker: 0, slices: 0 };
  private readonly bytes = new Map<PaintKey, Uint8Array<ArrayBuffer>>();
  private readonly waiting = new Map<PaintKey, ((data: Uint8Array<ArrayBuffer>) => void)[]>();
  /** Every key a prepare has been given: each is got ready once, however often it is asked for. */
  private readonly asked = new Set<PaintKey>();
  /** Textures that started in their stand-in colour take their pixels through this, a pair to a draw (UploadPacer). */
  readonly uploads: UploadPacer;
  private tookMs = 0;

  constructor(private readonly deps: BankDeps) {
    this.uploads = new UploadPacer(deps.draws ? () => deps.draws!() : null);
  }

  /**
   * Gets each texture ready, one at a time: the cache, then the worker, then slices on this thread. A key asked for
   * already (earlier in the list, or by a prepare before, done or still at work) is passed by. Never rejects.
   */
  async prepare(keys: readonly PaintKey[]): Promise<void> {
    const mine: PaintKey[] = [];
    for (const key of keys) {
      if (this.asked.has(key)) continue;
      this.asked.add(key);
      mine.push(key);
    }
    if (mine.length === 0) return;
    const started = this.deps.now();
    const cache = await this.deps.cache.catch(() => null);
    let worker: PaintWorker | null | undefined; // undefined until a texture needs it; null once it cannot help
    let closeLate: (() => void) | null = null; // closes a worker given up on, once its answer is in or prepare ends
    for (const key of mine) {
      try {
        const shape = paintShape(key); // a key no painter knows (a bug) throws here, and asks nothing of the worker
        let data = cache ? await cache.get(key).catch(() => null) : null;
        if (data && fits(data, shape)) {
          this.from.cache++;
        } else {
          data = null;
          let late: Answer | null = null;
          if (worker === undefined) worker = this.startWorker();
          if (worker) {
            const answer: Answer = worker.paint(key).then((d) => (fits(d, shape) ? d : null), () => null);
            const heard = await within(answer, paintWait(key, shape));
            if (heard && heard !== NO_ANSWER) {
              data = heard;
              this.from.worker++;
            } else {
              // Not asked again. A failure or an answer of the wrong length closes it now. With no answer in its
              // wait it is kept open for that one, which this texture still takes if it comes while the slices paint
              // it (a worker that was only slow): closed once it is in, or when prepare ends.
              if (heard === NO_ANSWER) {
                late = answer;
                closeLate = closeOnce(worker);
                void answer.then(closeLate);
              } else {
                worker.close();
              }
              worker = null;
            }
          }
          if (!data) data = await this.paintHere(key, late);
          cache?.put(key, data).catch(() => undefined);
        }
        this.settle(key, data);
      } catch {
        // A painter that throws (a bug): that texture keeps its stand-in colour, and the rest go on.
      }
    }
    worker?.close();
    closeLate?.();
    this.tookMs += this.deps.now() - started;
  }

  /** The texture's bytes, when they are in hand. */
  ready(key: PaintKey): Uint8Array<ArrayBuffer> | null {
    return this.bytes.get(key) ?? null;
  }

  /** Calls `fn` with the texture's bytes: now, when they are in hand, else once they are. */
  whenReady(key: PaintKey, fn: (data: Uint8Array<ArrayBuffer>) => void): void {
    const data = this.bytes.get(key);
    if (data) return fn(data);
    const list = this.waiting.get(key);
    if (list) list.push(fn);
    else this.waiting.set(key, [fn]);
  }

  /** What prepare did, for the dev console: "7 cached (3 ms)". */
  summary(): string {
    const parts: string[] = [];
    if (this.from.cache > 0) parts.push(`${this.from.cache} cached`);
    if (this.from.worker > 0) parts.push(`${this.from.worker} painted in a worker`);
    if (this.from.slices > 0) parts.push(`${this.from.slices} painted in slices on the page's thread`);
    return `${parts.join(', ') || 'none'} (${Math.round(this.tookMs)} ms)`;
  }

  /**
   * Paints `key` in slices on this thread, counted in `from.slices`. `late` is the answer of a worker given up on for
   * this texture: should it come first, of the right length, it is the texture's (counted in `from.worker`) and the
   * slices stop (the one slice whose idle moment was already asked for still runs, and its work is dropped). Whichever
   * comes first is taken and the other dropped, so the texture is settled once.
   */
  private paintHere(key: PaintKey, late: Answer | null): Promise<Uint8Array<ArrayBuffer>> {
    const job = paintJob(key);
    return new Promise((done, fail) => {
      let over = false;
      const take = (data: Uint8Array<ArrayBuffer>, way: 'worker' | 'slices'): void => {
        if (over) return;
        over = true;
        this.from[way]++;
        done(data);
      };
      void late?.then((data) => {
        if (data) take(data, 'worker');
      });
      // Asked before each slice: once the answer is in, no more idle moments are asked for, and the slices end there.
      const rest = (): Promise<void> => (over ? Promise.reject(new Error('painted in the worker')) : this.deps.rest());
      paintSliced(job, this.deps.now, rest).then(
        (data) => take(data, 'slices'),
        (e: unknown) => {
          if (over) return; // the slices stopped for the worker's answer
          over = true;
          fail(e);
        },
      );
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
    const list = this.waiting.get(key);
    if (!list) return;
    this.waiting.delete(key);
    for (const fn of list) {
      try {
        fn(data);
      } catch (e) {
        queueMicrotask(() => {
          throw e; // reported as uncaught, and the other textures still take their bytes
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

/** A module worker running paintWorker.ts. A worker that errors (a script that will not load, a crash) fails every paint from then on. */
export function startPaintWorker(): PaintWorker {
  const worker = new Worker(new URL('./paintWorker.ts', import.meta.url), { type: 'module' });
  const asked = new Map<number, { done: (data: Uint8Array<ArrayBuffer>) => void; fail: (e: Error) => void }>();
  let next = 0;
  let broken: Error | null = null;
  const failAll = (e: Error) => {
    broken = e;
    for (const { fail } of asked.values()) fail(e);
    asked.clear();
  };
  worker.onmessage = ({ data: reply }: MessageEvent<PaintReply>) => {
    const one = asked.get(reply.id);
    if (!one) return;
    asked.delete(reply.id);
    if ('data' in reply) one.done(reply.data);
    else one.fail(new Error(reply.error));
  };
  worker.onerror = (e) => {
    e.preventDefault(); // the textures are painted here instead: not an error of the page's
    failAll(new Error(`the paint worker failed${e.message ? `: ${e.message}` : ''}`));
  };
  worker.onmessageerror = () => failAll(new Error('a painted texture could not be read from the paint worker'));
  return {
    paint: (key) => new Promise((done, fail) => {
      if (broken) return fail(broken);
      const id = next++;
      asked.set(id, { done, fail });
      worker.postMessage({ id, name: key } satisfies PaintRequest);
    }),
    close: () => {
      worker.terminate();
      failAll(new Error('the paint worker was closed'));
    },
  };
}

/** IndexedDB, or undefined where there is none or the browser will not even say (storage blocked). */
function browserIdb(): IDBFactory | undefined {
  try {
    return globalThis.indexedDB ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * The page's bank deps: the browser's IndexedDB and a module worker, where it has them, with the page's `rest` and the
 * renderer's `draws`. `devSearch`, the dev server's query string ('' in a build), can turn either off to try the ways
 * round them: ?nocache=1, ?noworker=1.
 */
export function pageBankDeps(rest: () => Promise<void>, draws: () => number, devSearch: string): BankDeps {
  const q = new URLSearchParams(devSearch);
  return {
    cache: openPaintCache(q.get('nocache') === '1' ? undefined : browserIdb()),
    worker: typeof Worker === 'function' && q.get('noworker') !== '1' ? startPaintWorker : null,
    now: () => performance.now(),
    rest,
    draws,
  };
}

/** At most this many of the bank's late textures are uploaded on one draw (§5.3). */
export const UPLOADS_PER_DRAW = 2;
/**
 * Draws a released texture may go without being uploaded before the next ones go ahead of it: nothing draws it (the
 * paper before any page is in view, the burrow's mark with no burrows), and it uploads on the draw that first shows it,
 * as every texture always has.
 */
export const UPLOAD_WAIT_DRAWS = 3;

/**
 * Lets textures take their pixels a pair at a time, in order: the next pair only once the last pair has been uploaded
 * (three calls Texture.onUpdate as the renderer uploads one, on a draw that shows it) or UPLOAD_WAIT_DRAWS draws have
 * gone without it. It counts draws, not animation frames: a capped frame rate draws on some frames only, and a held view
 * now and then, so a texture released on a frame with no draw waits for the next draw with no more than one other.
 * Checked once an animation frame while textures wait; nothing is allocated per frame.
 */
export class UploadPacer {
  private readonly queue: ((uploaded: () => void) => void)[] = [];
  /** Released and not uploaded yet. */
  private waiting = 0;
  /** Which release the waiting ones belong to: an upload heard after its pair was given up on counts for nothing. */
  private batch = 0;
  private releasedAt = 0;
  private ticks = 0;
  private asked = false;

  /** `draws`: the renderer's draws so far; null counts each frame as one. `frame`: runs a function on the next frame. */
  constructor(
    private readonly draws: (() => number) | null,
    private readonly frame: (fn: () => void) => void = nextFrame,
  ) {}

  /** Queues `take`, which puts a texture's pixels in, marks it for upload, and calls `uploaded` once it is uploaded. */
  add(take: (uploaded: () => void) => void): void {
    this.queue.push(take);
    if (this.asked) return;
    this.asked = true;
    this.frame(this.tick);
  }

  private drawn(): number {
    return this.draws ? this.draws() : this.ticks;
  }

  private readonly tick = (): void => {
    this.ticks++;
    let failed: { e: unknown } | null = null;
    if (this.waiting === 0 || this.drawn() - this.releasedAt >= UPLOAD_WAIT_DRAWS) {
      this.waiting = 0;
      const batch = ++this.batch;
      this.releasedAt = this.drawn();
      for (let n = 0; n < UPLOADS_PER_DRAW && this.queue.length > 0; n++) {
        this.waiting++;
        try {
          this.queue.shift()!(() => {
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
