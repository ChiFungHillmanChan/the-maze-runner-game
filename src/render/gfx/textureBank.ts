import { openPaintCache, type PaintCache } from './paintCache';
import { PAINT_SIZE, paintJob, type PaintName } from './painters';
import { paintSliced } from './paintSlices';
import type { PaintReply, PaintRequest } from './paintWorker';

// The session's painted textures, got ready from page start so a run's start never paints (makeTextures reads them
// here). Each texture comes from the browser's cache if it is there; else a worker paints it, and it is put in the
// cache for the next start; else (no worker, or one that fails) it is painted on this thread in short slices, in the
// page's idle moments. Whatever fails, prepare() goes on to the next way, and never rejects.

export interface PaintWorker {
  paint(name: PaintName): Promise<Uint8Array<ArrayBuffer>>;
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
 * How long one paint may take in the worker, its script's download included, before the worker is given up for the
 * session and the textures are painted in slices here: a worker that never answers (a fetch stalled on a poor network)
 * would otherwise hold every texture at its stand-in colour.
 */
export const WORKER_PAINT_MS = 3000;

/** `p`'s answer, or a rejection once `ms` have gone without one. */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`no answer in ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        done(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        fail(e);
      },
    );
  });
}

/** Whether bytes are a whole texture of `name`'s size. */
const fits = (data: Uint8Array, name: PaintName): boolean => data.length === PAINT_SIZE[name].w * PAINT_SIZE[name].h * 4;

export class TextureBank {
  /** How many textures came from each way, for the dev console's line. */
  readonly from = { cache: 0, worker: 0, slices: 0 };
  private readonly bytes = new Map<PaintName, Uint8Array<ArrayBuffer>>();
  private readonly waiting = new Map<PaintName, ((data: Uint8Array<ArrayBuffer>) => void)[]>();
  /** Textures that started in their stand-in colour take their pixels through this, a pair to a draw (UploadPacer). */
  readonly uploads: UploadPacer;
  private tookMs = 0;

  constructor(private readonly deps: BankDeps) {
    this.uploads = new UploadPacer(deps.draws ? () => deps.draws!() : null);
  }

  /** Gets each texture ready, one at a time: the cache, then the worker, then slices on this thread. Never rejects. */
  async prepare(names: readonly PaintName[]): Promise<void> {
    const started = this.deps.now();
    const cache = await this.deps.cache.catch(() => null);
    let worker: PaintWorker | null | undefined; // undefined until a texture needs it; null once it cannot help
    for (const name of names) {
      if (this.bytes.has(name)) continue;
      try {
        let data = cache ? await cache.get(name).catch(() => null) : null;
        if (data && fits(data, name)) {
          this.from.cache++;
        } else {
          data = null;
          if (worker === undefined) worker = this.startWorker();
          if (worker) {
            // A failure, an answer of the wrong length or none in WORKER_PAINT_MS: the worker is closed, not asked again.
            data = await within(worker.paint(name), WORKER_PAINT_MS).then((d) => (fits(d, name) ? d : null), () => null);
            if (data) this.from.worker++;
            else {
              worker.close();
              worker = null;
            }
          }
          if (!data) {
            data = await paintSliced(paintJob(name), this.deps.now, this.deps.rest);
            this.from.slices++;
          }
          cache?.put(name, data).catch(() => undefined);
        }
        this.settle(name, data);
      } catch {
        // A painter that throws (a bug): that texture keeps its stand-in colour, and the rest go on.
      }
    }
    worker?.close();
    this.tookMs += this.deps.now() - started;
  }

  /** The texture's bytes, when they are in hand. */
  ready(name: PaintName): Uint8Array<ArrayBuffer> | null {
    return this.bytes.get(name) ?? null;
  }

  /** Calls `fn` with the texture's bytes: now, when they are in hand, else once they are. */
  whenReady(name: PaintName, fn: (data: Uint8Array<ArrayBuffer>) => void): void {
    const data = this.bytes.get(name);
    if (data) return fn(data);
    const list = this.waiting.get(name);
    if (list) list.push(fn);
    else this.waiting.set(name, [fn]);
  }

  /** What prepare did, for the dev console: "7 cached (3 ms)". */
  summary(): string {
    const parts: string[] = [];
    if (this.from.cache > 0) parts.push(`${this.from.cache} cached`);
    if (this.from.worker > 0) parts.push(`${this.from.worker} painted in a worker`);
    if (this.from.slices > 0) parts.push(`${this.from.slices} painted in slices on the page's thread`);
    return `${parts.join(', ') || 'none'} (${Math.round(this.tookMs)} ms)`;
  }

  private startWorker(): PaintWorker | null {
    try {
      return this.deps.worker ? this.deps.worker() : null;
    } catch {
      return null; // blocked, or a module worker this browser cannot start
    }
  }

  private settle(name: PaintName, data: Uint8Array<ArrayBuffer>): void {
    this.bytes.set(name, data);
    const list = this.waiting.get(name);
    if (!list) return;
    this.waiting.delete(name);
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
    paint: (name) => new Promise((done, fail) => {
      if (broken) return fail(broken);
      const id = next++;
      asked.set(id, { done, fail });
      worker.postMessage({ id, name } satisfies PaintRequest);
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
