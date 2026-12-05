// The dev's spoken lines (a test, owner 2026-12-05: "make voice"): the clips scripts/dev-voice.mjs made, in
// public/voice/dev/, fetched as a line needs them and kept once decoded. A line is asked for when it is queued (prepare),
// so its few small clips are in by the time it is typed; DevVoice waits a moment for one still loading, then types it
// silent. The silence at each end of a clip is trimmed once, at decode, so a name sits close to the words around it.
// story/voicePlan says which clips a line is. Free of the DOM beyond fetch and AudioBuffer.

import { voiceSteps } from '../story/voicePlan';

/** The sound as the speech uses it: AudioEngine's decode, speak and stopSpeech, and whether its graph is up. */
export interface SpeechSound {
  readonly ready: boolean;
  decode(bytes: ArrayBuffer): Promise<AudioBuffer>;
  speak(parts: readonly ({ buffer: AudioBuffer; from: number; to: number } | { gap: number })[]): number;
  stopSpeech(): void;
}

/** A line asked for: loading its clips, ready to be said, or none (a clip it needs was never made, or failed). */
export interface Utterance {
  readonly state: 'loading' | 'ready' | 'none';
}

/** A decoded clip, with where its sound starts and ends (s). */
interface Clip {
  buffer: AudioBuffer;
  from: number;
  to: number;
}

type Part = { clip: string } | { gap: number };

class Pending implements Utterance {
  state: 'loading' | 'ready' | 'none' = 'loading';
  parts: Part[] = [];
  constructor(readonly template: string) {}
}

/** The most lines `said` keeps. */
const SAID_KEPT = 50;

const fetchWhole = (url: string): Promise<ArrayBuffer> =>
  fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url} answered ${r.status}`))));

/** Below this level a sample is silence; this much is left either side of the sound. */
const QUIET = 0.01;
const PAD_IN = 0.02, PAD_OUT = 0.05;

/** Where `b`'s sound starts and ends (s): its silence either end left out, a little kept. */
export function soundSpan(b: Pick<AudioBuffer, 'getChannelData' | 'sampleRate' | 'duration'>): { from: number; to: number } {
  const d = b.getChannelData(0);
  let i = 0, j = d.length - 1;
  while (i < d.length && Math.abs(d[i]!) < QUIET) i++;
  while (j > i && Math.abs(d[j]!) < QUIET) j--;
  if (i >= j) return { from: 0, to: b.duration };
  return { from: Math.max(0, i / b.sampleRate - PAD_IN), to: Math.min(b.duration, j / b.sampleRate + PAD_OUT) };
}

export class DevSpeech {
  private manifest: Promise<Set<string>> | null = null;
  private readonly clips = new Map<string, Promise<Clip | null>>();
  private readonly done = new Map<string, Clip | null>();
  /** The templates said, newest last (SAID_KEPT at most): the browser smoke's read (window.__devVoice, dev only). */
  readonly said: string[] = [];

  /**
   * `base` is the clips' folder URL (ending in a slash); `deleted` says whether a fill's value is a name the delete tool
   * took (said as a silence); `fetchBytes` is a test's own fetch.
   */
  constructor(
    private readonly sound: SpeechSound,
    private readonly base: string,
    private readonly deleted: (value: string) => boolean = () => false,
    private readonly fetchBytes: (url: string) => Promise<ArrayBuffer> = fetchWhole,
  ) {}

  /** Starts loading what `template` (the English markup) with `fills` needs; the utterance says when it is ready. */
  prepare(template: string, fills: Readonly<Record<string, string | number>>): Utterance {
    const u = new Pending(template);
    if (!this.sound.ready) {
      u.state = 'none';
      return u;
    }
    void this.load(u, template, fills);
    return u;
  }

  /** Says `u` now, if it is ready: how long it lasts (s), else 0. */
  say(u: Utterance): number {
    if (!(u instanceof Pending) || u.state !== 'ready') return 0;
    const parts = u.parts.flatMap((p): (Clip | { gap: number })[] => {
      if ('gap' in p) return [p];
      const c = this.done.get(p.clip);
      return c ? [c] : [];
    });
    const length = this.sound.speak(parts);
    if (length > 0) {
      this.said.push(u.template);
      if (this.said.length > SAID_KEPT) this.said.shift();
    }
    return length;
  }

  /** Stops what is being said. */
  stop(): void {
    this.sound.stopSpeech();
  }

  private async load(u: Pending, template: string, fills: Readonly<Record<string, string | number>>): Promise<void> {
    try {
      const have = await this.loadManifest();
      const steps = voiceSteps(template, fills, (k) => have.has(k), this.deleted);
      if (steps === null) {
        u.state = 'none';
        return;
      }
      const clips = await Promise.all(steps.map((s) => ('clip' in s ? this.clip(s.clip) : Promise.resolve(null))));
      if (steps.some((s, i) => 'clip' in s && clips[i] === null)) {
        u.state = 'none';
        return;
      }
      u.parts = steps;
      u.state = 'ready';
    } catch {
      u.state = 'none';
    }
  }

  private loadManifest(): Promise<Set<string>> {
    this.manifest ??= this.fetchBytes(`${this.base}manifest.json`)
      .then((b) => new Set<string>((JSON.parse(new TextDecoder().decode(b)) as { clips?: string[] }).clips ?? []))
      .catch((e: unknown) => {
        console.warn('[shiftwall] the dev voice could not be loaded:', e);
        return new Set<string>();
      });
    return this.manifest;
  }

  private clip(key: string): Promise<Clip | null> {
    let p = this.clips.get(key);
    if (!p) {
      p = this.fetchBytes(`${this.base}${key}.mp3`)
        .then((bytes) => this.sound.decode(bytes))
        .then((buffer) => ({ buffer, ...soundSpan(buffer) }))
        .catch(() => null)
        .then((c) => {
          this.done.set(key, c);
          if (c === null) this.clips.delete(key); // a later line may try again
          return c;
        });
      this.clips.set(key, p);
    }
    return p;
  }
}
