// The base pieces' loader: the recorded pieces (now one, of about 2 minutes, AAC .m4a), fetched and decoded one at a time, and
// only once the game arms it (a few seconds into a run, or on the title's first tap), so the first frames never wait on
// a download. A run's start holds it again (hold) until its own arm, so its build and first frames never share the
// network or the decoder with a piece; so does the graphics test (holdDuring). A decoded 2-minute stereo piece is about
// 46 MB, so the director holds one at a time, asking for the next once it has let the last go (ruling R37); MAX_HELD is
// a cap above that. A piece that fails is marked failed, and the director skips it (ruling R45): one that cannot be
// decoded (a codec the browser lacks) for the session, one that cannot be fetched (offline, a 404, no answer in
// FETCH_TIMEOUT_MS) for FETCH_RETRY_MS, as a network comes back; and after a failed fetch none starts for FETCH_REST_MS,
// so an offline session asks seldom. Free of WebAudio and the DOM beyond AudioBuffer, fetch and AbortController.

/**
 * The most decoded pieces held at once: a cap. The director wants one at a time (R37: the next only after the last
 * is released), so this only bounds a caller that asks for more.
 */
export const MAX_HELD = 2;

/** After a fetch fails, no fetch starts for this long (ms): a want waits (ruling R45). */
export const FETCH_REST_MS = 45_000;
/** A piece whose fetch failed counts as failed for this long (ms) from its failure, then may be asked for again. */
export const FETCH_RETRY_MS = 300_000;
/** A fetch not settled after this long (ms) is called off (aborted), and counts as a failed fetch. */
export const FETCH_TIMEOUT_MS = 30_000;

/** What the director asks for pieces: want(i) to have one ready, buffer(i) to play it, release(i) once it ends. */
export interface PieceSource {
  readonly count: number;
  /** The decoded piece, or null while it is not loaded (not wanted yet, still loading, released or failed). */
  buffer(i: number): AudioBuffer | null;
  /**
   * True while the piece is out: its decode failed (for the session), or its fetch failed less than FETCH_RETRY_MS ago.
   * It is not asked for while it is.
   */
  failed(i: number): boolean;
  /** Asks for the piece to be loaded: it waits for arm() and for room (a release) if need be. */
  want(i: number): void;
  /** Lets the piece's buffer go (or drops it as it lands, or takes it off the queue). */
  release(i: number): void;
  /** Lets loading begin. Before it, nothing is fetched. */
  arm(): void;
}

/** What armWhenReady reads of the sound (AudioEngine): whether its graph is built, and its state ('unavailable' without WebAudio). */
export interface SoundReady {
  readonly ready: boolean;
  readonly state: string;
}

/**
 * The session's arm, asked by the title's ticks and by a run from a few seconds in: arms `loader` once the sound's graph
 * is built, as a decode before it fails and the piece is skipped for the session (ruling R24), and again at every ask, so
 * the run's ask lifts the hold its start put on (ruling R33). Says whether to stop asking: true once armed, or without
 * WebAudio, where no graph ever comes.
 */
export function armWhenReady(loader: Pick<PieceSource, 'arm'>, sound: SoundReady): boolean {
  if (sound.ready) loader.arm();
  return sound.ready || sound.state === 'unavailable';
}

/**
 * When a piece's last load got its bytes (`fetchedAt`) and when its decode resolved (`decodedAt`), as performance.now()
 * ms; null until then, and both null again while a new load of it is in flight. The dev read's (window.__music, W-MU).
 */
export interface PieceStamps {
  readonly fetchedAt: number | null;
  readonly decodedAt: number | null;
}

const UNSTAMPED: PieceStamps = { fetchedAt: null, decodedAt: null };

/** The file's bytes, or a rejection: the network failed, the server answered with an error status, or `signal` aborted. */
const fetchWhole = (url: string, signal: AbortSignal): Promise<ArrayBuffer> =>
  fetch(url, { signal }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url} answered ${r.status}`))));

/** `fn` after `ms` (setTimeout); returns a cancel. */
const laterByTimeout = (fn: () => void, ms: number): (() => void) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

export class PieceLoader implements PieceSource {
  private readonly held = new Map<number, AudioBuffer>();
  /** The pieces whose decode failed: out for the session. */
  private readonly bad = new Set<number>();
  /** When each piece's last fetch failed (now() ms): out for FETCH_RETRY_MS from then. */
  private readonly lostAt = new Map<number, number>();
  /** A fetch failed less than FETCH_REST_MS ago: none starts. */
  private resting = false;
  /** How many holds there have been, so a graphics test's end re-arms only if none came after its own (holdDuring). */
  private holds = 0;
  /** Wanted pieces not started yet, oldest first. */
  private queue: number[] = [];
  /** The piece being fetched or decoded, if any, and whether it was released meanwhile (its result is then dropped). */
  private inFlight: number | null = null;
  private dropped = false;
  private armed = false;
  /** Each piece's last load's stamps (stamps()): written as its bytes and its decode land, never a frame. */
  private readonly stamped = new Map<number, { fetchedAt: number | null; decodedAt: number | null }>();

  /**
   * `now` stamps the loads and times the failures (performance.now() ms), and `later` sets the cool-down's and the
   * timeout's timers (setTimeout); a test's own clock and timers.
   */
  constructor(
    private readonly urls: readonly string[],
    private readonly decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>,
    private readonly fetchBytes: (url: string, signal: AbortSignal) => Promise<ArrayBuffer> = fetchWhole,
    private readonly now: () => number = () => performance.now(),
    private readonly later: (fn: () => void, ms: number) => () => void = laterByTimeout,
  ) {}

  get count(): number { return this.urls.length; }

  buffer(i: number): AudioBuffer | null { return this.held.get(i) ?? null; }

  failed(i: number): boolean { return this.bad.has(i) || this.now() - (this.lostAt.get(i) ?? -Infinity) < FETCH_RETRY_MS; }

  /** When piece `i`'s last load got its bytes and its decode (PieceStamps), as it stands: nothing is made to read it. */
  stamps(i: number): PieceStamps { return this.stamped.get(i) ?? UNSTAMPED; }

  want(i: number): void {
    if (!this.known(i) || this.failed(i) || this.held.has(i)) return;
    if (this.inFlight === i) {
      this.dropped = false; // released and wanted again before it landed: keep it
      return;
    }
    if (!this.queue.includes(i)) this.queue.push(i);
    this.pump();
  }

  release(i: number): void {
    this.held.delete(i);
    this.queue = this.queue.filter((q) => q !== i);
    if (this.inFlight === i) this.dropped = true;
    this.pump(); // a held piece let go makes room for a waiting want
  }

  /** Lets loading begin, or go on after a hold(). */
  arm(): void {
    this.armed = true;
    this.pump();
  }

  /**
   * Holds the loading until the next arm() (a run's build and first frames, ruling R33): no fetch starts meanwhile. One
   * already in flight cannot be called off: it lands as ever, and what it brings is kept.
   */
  hold(): void {
    this.armed = false;
    this.holds++;
  }

  /**
   * Holds the loading while `test` runs (the graphics test, whose frames are timed: ruling R49), and puts it back as it
   * was however the test ends (done, cut short, stopped by Play or a hidden page, or failed): armed again if it was
   * armed, unless a hold() came meanwhile (a run's start, whose own arm lifts it: R33). As with hold(), a load already
   * in flight lands as ever. Settles as `test` does.
   */
  holdDuring<T>(test: () => Promise<T>): Promise<T> {
    const wasArmed = this.armed;
    this.hold();
    const mine = this.holds;
    const back = (): void => {
      if (wasArmed && this.holds === mine) this.arm();
    };
    let running: Promise<T>;
    try {
      running = test();
    } catch (e) {
      back();
      return Promise.reject(e);
    }
    return running.finally(back);
  }

  private known(i: number): boolean { return Number.isInteger(i) && i >= 0 && i < this.urls.length; }

  /**
   * Starts the oldest waiting want if armed, no fetch failed in the last FETCH_REST_MS, nothing is in flight and there
   * is room for another piece.
   */
  private pump(): void {
    if (!this.armed || this.resting || this.inFlight !== null || this.held.size >= MAX_HELD) return;
    const i = this.queue.shift();
    if (i === undefined) return;
    this.inFlight = i;
    this.dropped = false;
    void this.load(i);
  }

  /**
   * Fetches and decodes piece `i`, and lands what came of it. A fetch that fails (offline, an error status, no answer
   * in FETCH_TIMEOUT_MS) puts the piece out for FETCH_RETRY_MS and rests the loading FETCH_REST_MS; a decode that
   * fails (a codec the browser lacks) puts it out for the session.
   */
  private async load(i: number): Promise<void> {
    const at: { fetchedAt: number | null; decodedAt: number | null } = { fetchedAt: null, decodedAt: null };
    this.stamped.set(i, at); // a new load: the last one's stamps go
    let bytes: ArrayBuffer;
    try {
      bytes = await this.fetchWithin(this.urls[i]!);
    } catch {
      this.lostAt.set(i, this.now());
      this.resting = true;
      this.later(() => {
        this.resting = false;
        this.pump();
      }, FETCH_REST_MS);
      return this.land(i, null);
    }
    at.fetchedAt = this.now();
    let buf: AudioBuffer;
    try {
      buf = await this.decode(bytes);
    } catch {
      this.bad.add(i);
      return this.land(i, null);
    }
    at.decodedAt = this.now();
    this.land(i, buf);
  }

  /**
   * `url`'s bytes, or a rejection: the fetch failed, or had not settled FETCH_TIMEOUT_MS on and was aborted (a timer
   * and an AbortController: AbortSignal.timeout is not in every browser). A late answer after that is dropped.
   */
  private fetchWithin(url: string): Promise<ArrayBuffer> {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const abort = new AbortController();
      const cancel = this.later(() => {
        abort.abort();
        reject(new Error(`${url} had not answered in ${FETCH_TIMEOUT_MS} ms`));
      }, FETCH_TIMEOUT_MS);
      try {
        this.fetchBytes(url, abort.signal).then(
          (bytes) => {
            cancel();
            resolve(bytes);
          },
          (e: unknown) => {
            cancel();
            reject(e);
          },
        );
      } catch (e) {
        cancel();
        reject(e);
      }
    });
  }

  /** Piece `i`'s load is over: its buffer is held (unless it was released meanwhile), or null if it failed. */
  private land(i: number, buf: AudioBuffer | null): void {
    if (buf !== null && !this.dropped) this.held.set(i, buf);
    this.inFlight = null;
    this.dropped = false;
    this.pump();
  }
}
