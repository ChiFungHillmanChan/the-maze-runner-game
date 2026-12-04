// The sound effects' loader: a few small recorded files (the Husk's roars, about 40 KB each; a ground's footsteps, 5–10 KB
// each), fetched and decoded all at once, and only once the game arms it, so the first frames never wait on a download.
// It is armed through armWhenReady, as the music is, once the sound's graph is built (a decode before it rejects: ruling
// R24); unlike the music it does not care whether Music is on, as these are effects. It arms once: later asks do nothing.
// A file that cannot be fetched or decoded is left out and the rest still land; if none does, nothing is handed over and
// the engine keeps its sound made in code (the roar, the step). Free of WebAudio and the DOM beyond AudioBuffer and fetch.

/** The file's bytes, or a rejection: the network failed or the server answered with an error status. */
const fetchWhole = (url: string): Promise<ArrayBuffer> =>
  fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url} answered ${r.status}`))));

export class SampleLoader {
  private armed = false;

  /**
   * `urls` are the files, `decode` the sound's (AudioEngine.decode), and `loaded` is told once, with the buffers that
   * came through in the order of `urls`, if at least one did. `fetchBytes` is a test's own fetch.
   */
  constructor(
    private readonly urls: readonly string[],
    private readonly decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>,
    private readonly loaded: (buffers: readonly AudioBuffer[]) => void,
    private readonly fetchBytes: (url: string) => Promise<ArrayBuffer> = fetchWhole,
  ) {}

  /** Lets loading begin: every file is asked for at once. A second arm does nothing. */
  arm(): void {
    if (this.armed) return;
    this.armed = true;
    void this.loadAll();
  }

  private async loadAll(): Promise<void> {
    const results = await Promise.all(this.urls.map((url) => this.loadOne(url)));
    const buffers = results.filter((b): b is AudioBuffer => b !== null);
    if (buffers.length > 0) this.loaded(buffers);
  }

  /** One file's buffer, or null (with one warning naming it) if its fetch or its decode failed: it never rejects. */
  private async loadOne(url: string): Promise<AudioBuffer | null> {
    try {
      return await this.decode(await this.fetchBytes(url));
    } catch (e) {
      console.warn(`[shiftwall] sound effect ${url} not loaded:`, e);
      return null;
    }
  }
}
