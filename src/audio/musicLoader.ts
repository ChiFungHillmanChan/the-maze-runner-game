// The base pieces' loader: four recorded pieces of about 2 minutes (AAC .m4a), fetched and decoded one at a time, and
// only once the game arms it (a few seconds into a run, or on the title's first tap), so the first frames never wait on
// a download. A run's start holds it again (hold) until its own arm, so its build and first frames never share the
// network or the decoder with a piece. A decoded 2-minute stereo piece is about 46 MB, so the director holds one at a
// time, asking for the next once it has let the last go (ruling R37); MAX_HELD is a cap above that. A piece that cannot
// be fetched or decoded (offline, a 404, a codec the browser lacks) is marked failed and is not asked for again this
// session: the director skips it. Free of WebAudio and the DOM beyond AudioBuffer and fetch.

/**
 * The most decoded pieces held at once: a cap. The director wants one at a time (R37: the next only after the last
 * is released), so this only bounds a caller that asks for more.
 */
export const MAX_HELD = 2;

/** What the director asks for pieces: want(i) to have one ready, buffer(i) to play it, release(i) once it ends. */
export interface PieceSource {
  readonly count: number;
  /** The decoded piece, or null while it is not loaded (not wanted yet, still loading, released or failed). */
  buffer(i: number): AudioBuffer | null;
  /** True once the piece could not be fetched or decoded; it is never asked for again this session. */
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

/** The file's bytes, or a rejection: the network failed, or the server answered with an error status. */
const fetchWhole = (url: string): Promise<ArrayBuffer> =>
  fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url} answered ${r.status}`))));

export class PieceLoader implements PieceSource {
  private readonly held = new Map<number, AudioBuffer>();
  private readonly bad = new Set<number>();
  /** Wanted pieces not started yet, oldest first. */
  private queue: number[] = [];
  /** The piece being fetched or decoded, if any, and whether it was released meanwhile (its result is then dropped). */
  private inFlight: number | null = null;
  private dropped = false;
  private armed = false;
  /** Each piece's last load's stamps (stamps()): written as its bytes and its decode land, never a frame. */
  private readonly stamped = new Map<number, { fetchedAt: number | null; decodedAt: number | null }>();

  /** `now` stamps the loads (performance.now() ms; a test's own clock). */
  constructor(
    private readonly urls: readonly string[],
    private readonly decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>,
    private readonly fetchBytes: (url: string) => Promise<ArrayBuffer> = fetchWhole,
    private readonly now: () => number = () => performance.now(),
  ) {}

  get count(): number { return this.urls.length; }

  buffer(i: number): AudioBuffer | null { return this.held.get(i) ?? null; }

  failed(i: number): boolean { return this.bad.has(i); }

  /** When piece `i`'s last load got its bytes and its decode (PieceStamps), as it stands: nothing is made to read it. */
  stamps(i: number): PieceStamps { return this.stamped.get(i) ?? UNSTAMPED; }

  want(i: number): void {
    if (!this.known(i) || this.bad.has(i) || this.held.has(i)) return;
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
  }

  private known(i: number): boolean { return Number.isInteger(i) && i >= 0 && i < this.urls.length; }

  /** Starts the oldest waiting want if armed, nothing is in flight and there is room for another piece. */
  private pump(): void {
    if (!this.armed || this.inFlight !== null || this.held.size >= MAX_HELD) return;
    const i = this.queue.shift();
    if (i === undefined) return;
    this.inFlight = i;
    this.dropped = false;
    void this.load(i).then(
      (buf) => this.land(i, buf),
      () => this.land(i, null), // offline, an error status, a codec the browser lacks: skipped for the session
    );
  }

  private async load(i: number): Promise<AudioBuffer> {
    const at: { fetchedAt: number | null; decodedAt: number | null } = { fetchedAt: null, decodedAt: null };
    this.stamped.set(i, at); // a new load: the last one's stamps go
    const bytes = await this.fetchBytes(this.urls[i]!);
    at.fetchedAt = this.now();
    const buf = await this.decode(bytes);
    at.decodedAt = this.now();
    return buf;
  }

  private land(i: number, buf: AudioBuffer | null): void {
    if (buf === null) this.bad.add(i);
    else if (!this.dropped) this.held.set(i, buf);
    this.inFlight = null;
    this.dropped = false;
    this.pump();
  }
}
