// Two endings' sounds (beta stage 11), synthesised as everything else is (no samples):
// - Not Responding's stuck buffer: the game freezes and one short slice of its mix repeats, the crashed game's buzz. A
//   harsh chord of detuned saw-ish tones, a kick caught mid-hit and a little hiss, worked out into one ~120 ms buffer
//   that loops. AudioEngine.stuck() hushes everything else under it.
// - The First Game's tune: the credits of MAZE!!, a 2009 kid's game, in a General-MIDI toy's voice: a square-wave lead
//   over a triangle bass, an original six-bar tune in C, about 11 s. AudioEngine.tune() plays it.

/** One note of the tune: `pitch` a MIDI number (null for a rest), from beat `at` for `beats` beats, in `voice`. */
export interface Note {
  readonly pitch: number | null;
  readonly at: number;
  readonly beats: number;
  readonly voice: 'lead' | 'bass';
}

/** A sound playing: stop(at) fades it out from audio time `at` and stops its sources once silent. Again does nothing. */
export interface Playing {
  stop(at: number): void;
}

/** The tune's tempo: a bouncy 4/4 for a kid's game. */
export const TUNE_BPM = 128;

/** [pitch, beat, beats] of each voice, a bar a line. C | F | Am G | C | F G | G C. */
const LEAD: readonly (readonly [number | null, number, number])[] = [
  [72, 0, 0.5], [76, 0.5, 0.5], [79, 1, 0.5], [81, 1.5, 0.5], [79, 2, 1], [76, 3, 0.5], [79, 3.5, 0.5],
  [77, 4, 0.5], [81, 4.5, 0.5], [84, 5, 1], [81, 6, 0.5], [79, 6.5, 0.5], [77, 7, 1],
  [76, 8, 0.5], [81, 8.5, 0.5], [84, 9, 0.5], [81, 9.5, 0.5], [83, 10, 0.5], [86, 10.5, 0.5], [83, 11, 0.5], [79, 11.5, 0.5],
  [84, 12, 1.5], [79, 13.5, 0.5], [76, 14, 1], [null, 15, 1],
  [81, 16, 0.5], [79, 16.5, 0.5], [77, 17, 0.5], [81, 17.5, 0.5], [79, 18, 0.5], [83, 18.5, 0.5], [86, 19, 0.5], [83, 19.5, 0.5],
  [79, 20, 0.5], [83, 20.5, 0.5], [84, 21, 3],
];
/** Root and fifth on the beat, short, so it bounces; the last bar walks G to C and holds. */
const BASS: readonly (readonly [number | null, number, number])[] = [
  [48, 0, 0.5], [55, 1, 0.5], [60, 2, 0.5], [55, 3, 0.5],
  [41, 4, 0.5], [48, 5, 0.5], [53, 6, 0.5], [48, 7, 0.5],
  [45, 8, 0.5], [52, 9, 0.5], [43, 10, 0.5], [50, 11, 0.5],
  [48, 12, 0.5], [55, 13, 0.5], [60, 14, 0.5], [55, 15, 0.5],
  [41, 16, 0.5], [48, 17, 0.5], [43, 18, 0.5], [50, 19, 0.5],
  [43, 20, 0.5], [50, 20.5, 0.5], [48, 21, 3],
];

/** Both voices, in order of their start (the lead first on a shared beat). */
export const TUNE: readonly Note[] = [
  ...LEAD.map(([pitch, at, beats]): Note => ({ pitch, at, beats, voice: 'lead' })),
  ...BASS.map(([pitch, at, beats]): Note => ({ pitch, at, beats, voice: 'bass' })),
].sort((a, b) => a.at - b.at || (a.voice === b.voice ? 0 : a.voice === 'lead' ? -1 : 1));

/** The tune's length in seconds: to the end of its last note. */
export function tuneLength(): number {
  let end = 0;
  for (const n of TUNE) end = Math.max(end, n.at + n.beats);
  return (end * 60) / TUNE_BPM;
}

/** The frequency of MIDI note `n` (A4 = 69 = 440 Hz). */
export function midiHz(n: number): number {
  return 440 * 2 ** ((n - 69) / 12);
}

/**
 * Each voice: its wave, its peak level, the share of its note it sounds for (`gate`, so notes part), and the level it
 * decays to (a share of the peak) with time constant `decay` s.
 */
const VOICE = {
  lead: { type: 'square', level: 0.07, gate: 0.85, sustain: 0.6, decay: 0.15 },
  bass: { type: 'triangle', level: 0.2, gate: 0.8, sustain: 0.75, decay: 0.2 },
} as const satisfies Record<Note['voice'], { type: OscillatorType; level: number; gate: number; sustain: number; decay: number }>;
/** A note's attack (s) and its release's time constant (s); its oscillator stops TAIL s after its release starts. */
const ATTACK = 0.005;
const RELEASE = 0.012;
const TAIL = 8 * RELEASE;
/** A restart's new tune starts this long after the old one's fade starts, once that is silent. */
export const TUNE_GAP = 0.06;

/**
 * Plays the tune from audio time `t0` into `dest` at `level` (1 as made), every note scheduled now. stop(at) fades the
 * whole tune out quickly and stops every note still to end, those still to start too.
 */
export function playTune(ctx: BaseAudioContext, dest: AudioNode, t0: number, level = 1): Playing {
  const spb = 60 / TUNE_BPM;
  const out = ctx.createGain();
  out.gain.value = level;
  out.connect(dest);
  const notes: { src: OscillatorNode; env: GainNode; end: number }[] = [];
  for (const n of TUNE) {
    if (n.pitch === null) continue;
    const v = VOICE[n.voice];
    const s = t0 + n.at * spb, e = s + n.beats * spb * v.gate;
    const o = ctx.createOscillator();
    o.type = v.type;
    o.frequency.value = midiHz(n.pitch);
    const env = ctx.createGain();
    env.gain.value = 0;
    o.connect(env).connect(out);
    env.gain.setValueAtTime(0, s);
    env.gain.linearRampToValueAtTime(v.level, s + ATTACK);
    env.gain.setTargetAtTime(v.level * v.sustain, s + ATTACK, v.decay);
    env.gain.setTargetAtTime(0, e, RELEASE);
    o.start(s);
    o.stop(e + TAIL);
    notes.push({ src: o, env, end: e + TAIL });
  }
  // Each note lets go of its envelope when it ends, and the last to end lets go of the tune's gain.
  let left = notes.length;
  for (const { src, env } of notes) {
    src.onended = () => {
      env.disconnect();
      if (--left === 0) out.disconnect();
    };
  }
  let stopped = false;
  return {
    stop(at: number): void {
      if (stopped) return;
      stopped = true;
      out.gain.cancelScheduledValues(at);
      out.gain.setTargetAtTime(0, at, RELEASE);
      for (const note of notes) {
        if (note.end <= at + TAIL) continue; // silent by then anyway
        note.end = at + TAIL;
        try {
          note.src.stop(at + TAIL);
        } catch {
          // already ended
        }
      }
    },
  };
}

// ---- the stuck buffer ----

/**
 * The stuck buffer: `length` s long, normalised to `peak`, looped at `level` (1 as made) with an `attack` s onset and a
 * `release` time constant (s). The rest of the mix goes under it with time constant `hush` s, and comes back with `back`.
 */
export const STUCK = { length: 0.12, peak: 0.9, level: 0.22, attack: 0.004, release: 0.012, hush: 0.008, back: 0.04 } as const;
/** The chord of the slice: [Hz, level] per tone, a G2 rubbing a semitone-sharp neighbour, a fifth, a tritone and more. */
const STUCK_CHORD: readonly (readonly [number, number])[] = [[98, 0.5], [104.3, 0.35], [147.6, 0.3], [196.9, 0.22], [276.5, 0.18], [466.8, 0.12]];
/** A kick caught mid-hit under the chord: Hz, level and decay (s); then the hiss, and how hard the sum is driven. */
const STUCK_THUMP = { hz: 58, level: 0.6, decay: 0.04 } as const;
const STUCK_HISS = 0.25;
const STUCK_DRIVE = 1.6;
/** Each end tapers over this many seconds, so the seam chops rather than cracks. */
const STUCK_EDGE = 0.0015;

/**
 * One slice of a mix, as a crashed game's sound card holds it: STUCK.length s of mono, the same every time (the hiss
 * comes from a fixed seed), its peak STUCK.peak.
 */
export function stuckBuffer(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate, n = Math.max(1, Math.round(STUCK.length * rate));
  const buf = ctx.createBuffer(1, n, rate);
  const d = buf.getChannelData(0);
  let seed = 0x2009;
  const hiss = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let x = 0;
    for (const [hz, a] of STUCK_CHORD) {
      const p = 2 * Math.PI * hz * t;
      x += a * (Math.sin(p) + Math.sin(2 * p) / 2 + Math.sin(3 * p) / 3); // a saw's first three partials
    }
    x += STUCK_THUMP.level * Math.sin(2 * Math.PI * STUCK_THUMP.hz * t) * Math.exp(-t / STUCK_THUMP.decay);
    x += STUCK_HISS * hiss();
    d[i] = Math.tanh(STUCK_DRIVE * x);
  }
  const edge = Math.min(n >> 2, Math.round(STUCK_EDGE * rate));
  for (let i = 0; i < edge; i++) {
    const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / edge);
    d[i] *= w;
    d[n - 1 - i] *= w;
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  const k = STUCK.peak / (peak || 1);
  for (let i = 0; i < n; i++) d[i] *= k;
  return buf;
}

/** The stuck buffer, looping from now into `dest` at STUCK.level times `level`, until stop(). */
export function startStuck(ctx: BaseAudioContext, dest: AudioNode, level = 1): Playing {
  const t = ctx.currentTime;
  const env = ctx.createGain();
  env.gain.value = 0;
  env.connect(dest);
  const src = ctx.createBufferSource();
  src.buffer = stuckBuffer(ctx);
  src.loop = true;
  src.connect(env);
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(STUCK.level * level, t + STUCK.attack);
  src.start(t);
  src.onended = () => env.disconnect();
  let stopped = false;
  return {
    stop(at: number): void {
      if (stopped) return;
      stopped = true;
      env.gain.cancelScheduledValues(at);
      env.gain.setTargetAtTime(0, at, STUCK.release);
      src.stop(at + 8 * STUCK.release);
    },
  };
}
